// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
#include "chat.h"
#include "ggml.h"
#include "llama.h"
#include "log.h"
#include "nlohmann/json.hpp"

#include <algorithm>
#include <array>
#include <cerrno>
#include <cctype>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <limits>
#include <memory>
#include <set>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <fcntl.h>
#include <io.h>
#include <windows.h>
#else
#include <fcntl.h>
#include <unistd.h>
#endif

namespace {
using json = nlohmann::ordered_json;
constexpr std::array<unsigned char, 8> magic = {'O', 'S', 'L', 'L', 'M', '0', '0', '1'};
constexpr size_t max_input = 512 * 1024;
constexpr size_t max_output = 2 * 1024 * 1024;
constexpr size_t max_text = 1024 * 1024;
// 16k since 19.11.2026: room for ~38,000 characters of Rechercheverlauf in one summary.
constexpr uint32_t context_size = 16384;
constexpr size_t batch_size = 512;

// Categories are fixed source strings: exceptions can contain prompt/template data.
struct failure { const char * category; };
void require(bool condition, const char * category) { if (!condition) throw failure{category}; }
void silent_log(enum ggml_log_level, const char *, void *) {}

int fd_close(int fd) {
#ifdef _WIN32
    return _close(fd);
#else
    return close(fd);
#endif
}
int fd_read(int fd, void * bytes, size_t count) {
#ifdef _WIN32
    return _read(fd, bytes, static_cast<unsigned int>(count));
#else
    return static_cast<int>(read(fd, bytes, count));
#endif
}
int fd_write(int fd, const void * bytes, size_t count) {
#ifdef _WIN32
    return _write(fd, bytes, static_cast<unsigned int>(count));
#else
    return static_cast<int>(write(fd, bytes, count));
#endif
}
struct response_channel {
    int fd = -1;
    response_channel() {
        std::fflush(stdout);
#ifdef _WIN32
        require(_setmode(_fileno(stdin), _O_BINARY) != -1, "io_setup");
        require(_setmode(_fileno(stdout), _O_BINARY) != -1, "io_setup");
        fd = _dup(_fileno(stdout));
        require(fd != -1, "io_setup");
        if (!SetHandleInformation(reinterpret_cast<HANDLE>(_get_osfhandle(fd)), HANDLE_FLAG_INHERIT, 0)
            || _dup2(_fileno(stderr), _fileno(stdout)) != 0) {
            fd_close(fd); fd = -1; throw failure{"io_setup"};
        }
#else
        fd = dup(STDOUT_FILENO);
        require(fd != -1, "io_setup");
        if (fcntl(fd, F_SETFD, FD_CLOEXEC) == -1 || dup2(STDERR_FILENO, STDOUT_FILENO) == -1) {
            fd_close(fd); fd = -1; throw failure{"io_setup"};
        }
#endif
    }
    ~response_channel() { if (fd != -1) fd_close(fd); }
    response_channel(const response_channel &) = delete;
    response_channel & operator=(const response_channel &) = delete;
    void write_all(const void * bytes, size_t count) const {
        const auto * cursor = static_cast<const unsigned char *>(bytes);
        while (count) {
            const int written = fd_write(fd, cursor, count);
            if (written < 0 && errno == EINTR) continue;
            require(written > 0, "response_write");
            cursor += written; count -= static_cast<size_t>(written);
        }
    }
    void send(const json & response) const {
        const std::string payload = response.dump(); // strict UTF-8, never replacements
        require(payload.size() <= max_output - 12, "response_size");
        const auto size = static_cast<uint32_t>(payload.size());
        const std::array<unsigned char, 4> length = {
            static_cast<unsigned char>(size >> 24), static_cast<unsigned char>(size >> 16),
            static_cast<unsigned char>(size >> 8), static_cast<unsigned char>(size)};
        write_all(magic.data(), magic.size());
        write_all(length.data(), length.size());
        write_all(payload.data(), payload.size());
    }
};

void read_exact(void * bytes, size_t count) {
    auto * cursor = static_cast<unsigned char *>(bytes);
    while (count) {
        const int got = fd_read(0, cursor, count);
        if (got < 0 && errno == EINTR) continue;
        require(got > 0, "request_incomplete");
        cursor += got; count -= static_cast<size_t>(got);
    }
}
json read_request() {
    std::array<unsigned char, 12> header{};
    read_exact(header.data(), header.size());
    require(std::equal(magic.begin(), magic.end(), header.begin()), "request_magic");
    const uint32_t size = (uint32_t(header[8]) << 24) | (uint32_t(header[9]) << 16)
        | (uint32_t(header[10]) << 8) | uint32_t(header[11]);
    require(size > 0 && size <= max_input, "request_size");
    std::string payload(size, '\0');
    read_exact(payload.data(), payload.size());
    unsigned char trailing = 0;
    int got;
    do { got = fd_read(0, &trailing, 1); } while (got < 0 && errno == EINTR);
    require(got == 0, "request_trailing_data"); // exactly one frame and EOF

    std::vector<std::set<std::string>> keys;
    auto callback = [&keys](int depth, json::parse_event_t event, json & value) {
        require(depth <= 3, "request_structure");
        if (event == json::parse_event_t::object_start) keys.emplace_back();
        if (event == json::parse_event_t::key) {
            require(!keys.empty() && keys.back().insert(value.get<std::string>()).second, "request_duplicate_key");
        }
        if (event == json::parse_event_t::object_end) keys.pop_back();
        return true;
    };
    return json::parse(payload, callback);
}
uint32_t read_uint(const json & request, const char * key, uint32_t minimum, uint32_t maximum) {
    require(request.at(key).is_number_unsigned(), "request_number");
    const uint64_t value = request.at(key).get<uint64_t>();
    require(value >= minimum && value <= maximum, "request_number");
    return static_cast<uint32_t>(value);
}
void validate_request(const json & request) {
    const std::set<std::string> expected = {"protocol", "requestId", "modelPath", "system", "user", "maxTokens", "seed", "topK"};
    require(request.is_object() && request.size() == expected.size(), "request_fields");
    for (const auto & entry : request.items()) require(expected.count(entry.key()) != 0, "request_fields");
    require(read_uint(request, "protocol", 1, 1) == 1, "request_protocol");
    for (const auto * key : {"requestId", "modelPath", "system", "user"}) {
        require(request.at(key).is_string(), "request_string");
    }
    const auto & request_id = request.at("requestId").get_ref<const std::string &>();
    require(!request_id.empty() && request_id.size() <= 64, "request_id");
    const auto & path = request.at("modelPath").get_ref<const std::string &>();
    require(!path.empty() && path.size() <= 32768 && path.find('\0') == std::string::npos, "model_path");
    read_uint(request, "maxTokens", 32, 768);
    read_uint(request, "seed", 0, std::numeric_limits<uint32_t>::max());
    read_uint(request, "topK", 1, 100);
}

struct backend_guard {
    backend_guard() {
        // Static CPU/Metal registration only. No directory/plugin discovery path.
        require(ggml_backend_reg_count() > 0, "backend_missing");
        llama_backend_init();
    }
    ~backend_guard() { llama_backend_free(); }
};
using model_ptr = std::unique_ptr<llama_model, decltype(&llama_model_free)>;
using context_ptr = std::unique_ptr<llama_context, decltype(&llama_free)>;
using sampler_ptr = std::unique_ptr<llama_sampler, decltype(&llama_sampler_free)>;

void decode(llama_context * context, const llama_token * tokens, size_t count, llama_pos start) {
    require(count > 0 && count <= batch_size, "batch_size");
    std::array<llama_token, batch_size> token_ids{};
    std::array<llama_pos, batch_size> positions{};
    std::array<int32_t, batch_size> sequence_counts{};
    std::array<llama_seq_id, batch_size> sequence_ids{};
    std::array<llama_seq_id *, batch_size> sequences{};
    std::array<int8_t, batch_size> logits{};
    for (size_t index = 0; index < count; ++index) {
        token_ids[index] = tokens[index];
        positions[index] = start + static_cast<llama_pos>(index);
        sequence_counts[index] = 1;
        sequences[index] = &sequence_ids[index];
    }
    logits[count - 1] = 1;
    llama_batch batch{static_cast<int32_t>(count), token_ids.data(), nullptr, positions.data(),
        sequence_counts.data(), sequences.data(), logits.data()};
    require(llama_decode(context, batch) == 0, "decode_failed");
}

common_chat_templates_inputs template_inputs(const json & request) {
    common_chat_templates_inputs inputs;
    for (const auto * role : {"system", "user"}) {
        common_chat_msg message;
        message.role = role;
        message.content = request.at(role).get<std::string>();
        if (!message.content.empty()) inputs.messages.push_back(std::move(message));
    }
    require(!inputs.messages.empty(), "request_empty");
    inputs.use_jinja = true;
    inputs.add_generation_prompt = true;
    inputs.enable_thinking = false;
    inputs.chat_template_kwargs["enable_thinking"] = "false";
    inputs.reasoning_format = COMMON_REASONING_FORMAT_DEEPSEEK;
    inputs.tool_choice = COMMON_CHAT_TOOL_CHOICE_NONE;
    return inputs;
}

std::string generated_content(const common_chat_params & chat, const std::string & generated, bool eos) {
    require(!eos || !generated.empty(), "output_empty");
    require(!chat.parser.empty(), "model_output_parser");
    common_chat_parser_params parser(chat);
    parser.parser.load(chat.parser);
    parser.reasoning_format = COMMON_REASONING_FORMAT_DEEPSEEK;
    parser.reasoning_in_content = false;
    parser.parse_tool_calls = false;
    parser.echo = false;
    parser.debug = false;
    const auto answer = common_chat_parse(generated, !eos, parser);
    require(answer.tool_calls.empty() && answer.content.size() <= max_text, "output_parse");
    // The upstream parser prepends generation_prompt. Only sampled bytes may
    // become an answer; a template/prefill must never supply response content.
    require(answer.content.empty() || generated.find(answer.content) != std::string::npos, "output_non_generated");
    require(!eos || !answer.content.empty(), "output_empty");
    return answer.content;
}

json infer(const json & request) {
    const auto & path_text = request.at("modelPath").get_ref<const std::string &>();
    const auto path = std::filesystem::u8path(path_text);
    std::error_code file_error;
    require(path.is_absolute() && std::filesystem::is_regular_file(path, file_error) && !file_error, "model_file");
    std::string extension = path.extension().u8string();
    std::transform(extension.begin(), extension.end(), extension.begin(), [](unsigned char c) { return char(std::tolower(c)); });
    require(extension == ".gguf", "model_file");
    std::ifstream file(path, std::ios::binary);
    std::array<char, 4> model_magic{};
    require(bool(file.read(model_magic.data(), model_magic.size())) && std::memcmp(model_magic.data(), "GGUF", 4) == 0, "model_magic");
    file.close();

    backend_guard backend;
    auto model_params = llama_model_default_params();
    model_params.n_gpu_layers = -1;
    model_params.progress_callback = [](float, void *) { return true; };
    model_ptr model(llama_model_load_from_file(path_text.c_str(), model_params), llama_model_free);
    require(bool(model), "model_load");
    require(llama_model_has_decoder(model.get()) && !llama_model_has_encoder(model.get()), "model_architecture");
    const auto * template_source = llama_model_chat_template(model.get(), nullptr);
    require(template_source && std::strlen(template_source) > 0 && std::strlen(template_source) <= 256 * 1024, "model_template");
    auto templates = common_chat_templates_init(model.get(), "");
    require(common_chat_templates_was_explicit(templates.get()), "model_template");

    const auto chat = common_chat_templates_apply(templates.get(), template_inputs(request));
    require(!chat.prompt.empty() && chat.prompt.size() <= max_text && chat.generation_prompt.size() <= max_text, "template_size");
    require(!chat.parser.empty(), "model_output_parser");
    const auto * vocab = llama_model_get_vocab(model.get());
    // The common Jinja path removes BOS/EOS when the GGUF vocabulary requests
    // automatic special tokens; tokenization must restore them exactly once.
    const int32_t needed = llama_tokenize(vocab, chat.prompt.data(), static_cast<int32_t>(chat.prompt.size()), nullptr, 0, true, true);
    require(needed < 0 && needed != std::numeric_limits<int32_t>::min(), "tokenize_failed");
    const uint32_t token_count = static_cast<uint32_t>(-needed);
    const auto max_tokens = request.at("maxTokens").get<uint32_t>();
    require(token_count > 0 && token_count + max_tokens <= context_size, "context_limit");
    std::vector<llama_token> tokens(token_count);
    require(llama_tokenize(vocab, chat.prompt.data(), static_cast<int32_t>(chat.prompt.size()), tokens.data(),
        static_cast<int32_t>(tokens.size()), true, true) == static_cast<int32_t>(token_count), "tokenize_failed");

    auto context_params = llama_context_default_params();
    // Reserve only what this request needs (prompt + answer, in 1,024-token
    // steps, at least the former 8,192): an ordinary paragraph uses no more
    // memory than before; only a long summary takes the larger window.
    const uint32_t needed_context = ((token_count + max_tokens + 1023) / 1024) * 1024;
    context_params.n_ctx = std::min(context_size, std::max<uint32_t>(8192, needed_context));
    context_params.n_batch = batch_size;
    context_params.n_ubatch = batch_size;
    context_params.n_seq_max = 1;
    context_params.n_threads = static_cast<int32_t>(std::clamp(std::thread::hardware_concurrency(), 1u, 8u));
    context_params.n_threads_batch = context_params.n_threads;
    context_params.no_perf = true;
    context_ptr context(llama_init_from_model(model.get(), context_params), llama_free);
    require(bool(context), "context_load");
    auto sampler_params = llama_sampler_chain_default_params();
    sampler_params.no_perf = true;
    sampler_ptr sampler(llama_sampler_chain_init(sampler_params), llama_sampler_free);
    require(bool(sampler), "sampler_load");
    const auto add_sampler = [&sampler](llama_sampler * value) {
        require(value != nullptr, "sampler_load");
        llama_sampler_chain_add(sampler.get(), value);
    };
    add_sampler(llama_sampler_init_top_k(request.at("topK").get<int32_t>()));
    add_sampler(llama_sampler_init_top_p(0.8f, 1));
    add_sampler(llama_sampler_init_min_p(0.05f, 1)); // preserve the previous runtime default
    add_sampler(llama_sampler_init_temp(0.1f));
    add_sampler(llama_sampler_init_dist(request.at("seed").get<uint32_t>()));
    for (size_t offset = 0; offset < tokens.size(); offset += batch_size) {
        decode(context.get(), tokens.data() + offset, std::min(batch_size, tokens.size() - offset), static_cast<llama_pos>(offset));
    }

    // Only sampled tokens enter this string. Prompt, logs and template prefix never do.
    std::string generated;
    bool eos = false;
    for (uint32_t index = 0; index < max_tokens; ++index) {
        const llama_token token = llama_sampler_sample(sampler.get(), context.get(), -1);
        require(token != LLAMA_TOKEN_NULL, "sample_failed");
        if (llama_vocab_is_eog(vocab, token)) { eos = true; break; }
        std::array<char, 4096> piece{};
        int32_t length = llama_token_to_piece(vocab, token, piece.data(), static_cast<int32_t>(piece.size()), 0, true);
        require(length >= 0, "token_piece_size");
        require(generated.size() + static_cast<size_t>(length) <= max_text, "output_size");
        generated.append(piece.data(), static_cast<size_t>(length));
        for (const auto & stop : chat.additional_stops) {
            if (!stop.empty() && generated.size() >= stop.size()
                && generated.compare(generated.size() - stop.size(), stop.size(), stop) == 0) {
                generated.resize(generated.size() - stop.size()); eos = true; break;
            }
        }
        if (eos) break;
        if (index + 1 < max_tokens) decode(context.get(), &token, 1, static_cast<llama_pos>(token_count + index));
    }
    return json{{"protocol", 1}, {"requestId", request.at("requestId")}, {"status", "ok"},
        {"finishReason", eos ? "eos" : "limit"}, {"content", generated_content(chat, generated, eos)}};
}
} // namespace

int main(int argc, char ** argv) {
    if (argc == 2 && std::strcmp(argv[1], "--version") == 0) {
        std::puts("osint-llm-worker protocol=1 llama=b10516");
        return 0;
    }
    const bool valid_arguments = argc == 3 && (
        (std::strcmp(argv[1], "--stdio-v1") == 0 && std::strcmp(argv[2], "--offline") == 0)
        || (std::strcmp(argv[1], "--offline") == 0 && std::strcmp(argv[2], "--stdio-v1") == 0));
    if (!valid_arguments) {
        std::fputs("osint-llm-worker: invalid_arguments\n", stderr);
        return 2;
    }
    try {
        response_channel output;
        // Keep the protocol FD private before any llama/common initialization.
        common_log_pause(common_log_main());
        llama_log_set(silent_log, nullptr);
        ggml_log_set(silent_log, nullptr);
        json response{{"protocol", 1}, {"requestId", ""}, {"status", "error"}, {"finishReason", "error"}, {"content", ""}};
        const char * error = nullptr;
        try {
            const auto request = read_request();
            validate_request(request);
            response["requestId"] = request.at("requestId");
            auto completed = infer(request); // all model/context resources cleaned before send
            // Reject invalid UTF-8/JSON expansion before publishing even the frame header.
            require(completed.dump().size() <= max_output - 12, "response_size");
            response = std::move(completed);
        } catch (const failure & caught) { error = caught.category;
        } catch (...) { error = "request_or_model_failed"; }
        if (error) std::fprintf(stderr, "osint-llm-worker: %s\n", error);
        output.send(response);
        return error ? 1 : 0;
    } catch (...) {
        std::fputs("osint-llm-worker: io_failed\n", stderr);
        return 2;
    }
}
