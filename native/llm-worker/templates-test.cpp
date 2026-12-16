// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Separate test executable compiles the exact production helpers. The worker
// itself has no test flags, fixture input modes or additional protocol commands.
#define main osint_worker_program_main
#include "worker.cpp"
#undef main
#include "chat-peg-parser.h"

namespace {
void check(bool condition, const char * label) {
    if (!condition) throw std::runtime_error(label);
}
template <typename Action> void rejects(Action action, const char * label) {
    bool rejected = false;
    try { action(); } catch (...) { rejected = true; }
    check(rejected, label);
}

std::string load_template(const char * name) {
    const auto path = std::filesystem::path(OSINT_TEST_TEMPLATE_DIR) / name;
    std::ifstream input(path);
    check(bool(input), "template fixture missing");
    return {std::istreambuf_iterator<char>(input), std::istreambuf_iterator<char>()};
}

void test_template(const char * name, bool gemma) {
    const std::string marker = "<berichtstext>SYNTHETIC_ECHO_NOT_MODEL_OUTPUT</berichtstext>";
    const json request{{"system", "SYNTHETIC_SYSTEM_RULE"}, {"user", marker}};
    auto templates = common_chat_templates_init(nullptr, load_template(name), "<bos>", "<eos>");
    check(common_chat_templates_was_explicit(templates.get()), "explicit model template required");
    const auto inputs = template_inputs(request);
    check(inputs.use_jinja && !inputs.enable_thinking, "reasoning disabled in actual worker helper");
    check(inputs.chat_template_kwargs.at("enable_thinking") == "false", "reasoning kwargs disabled");
    check(inputs.tool_choice == COMMON_CHAT_TOOL_CHOICE_NONE && inputs.tools.empty(), "no tools");
    const auto chat = common_chat_templates_apply(templates.get(), inputs);
    check(chat.prompt.find(marker) != std::string::npos, "synthetic input exists only in prompt");
    check(chat.prompt.find("SYNTHETIC_SYSTEM_RULE") != std::string::npos, "system instruction retained");
    check(!chat.parser.empty(), "model-specific output parser exists");
    if (gemma) {
        // With no vocabulary in this weight-free test, Jinja retains the BOS.
        // Production has a vocabulary: common removes an automatic BOS and
        // llama_tokenize(add_special=true) supplies it, rather than dropping it.
        check(chat.prompt.rfind("<bos>", 0) == 0, "Gemma BOS preserved by template");
        check(chat.prompt.find("<bos>", 1) == std::string::npos, "Gemma BOS not duplicated");
        check(chat.prompt.find("<start_of_turn>user") != std::string::npos, "Gemma user role");
        check(chat.prompt.find("<start_of_turn>system") == std::string::npos, "Gemma unsupported system role adapted");
        check(chat.generation_prompt.find("<start_of_turn>model") != std::string::npos, "Gemma model turn");
    } else {
        check(chat.prompt.find("<think>\n\n</think>") != std::string::npos, "Qwen thinking disabled by GGUF-style template");
    }
    const std::string actual = "Die synthetische Modellantwort bleibt unmarkiert.";
    check(generated_content(chat, actual, true) == actual, "unmarked actual answer remains actual answer");
    check(generated_content(chat, actual, true).find("SYNTHETIC_ECHO") == std::string::npos, "input echo never becomes output");
    const std::string marked = "<berichtstext>Tatsaechliche synthetische Ausgabe.</berichtstext>";
    check(generated_content(chat, marked, true) == marked, "generated marked content preserved");
    rejects([&]() { generated_content(chat, "", true); }, "empty EOS must fail closed");
    common_chat_params missing_parser;
    rejects([&]() { generated_content(missing_parser, marker, true); }, "no generic parser fallback");
    const auto partial = generated_content(chat, "<berichtstext>abgebrochen", false);
    check(partial.find("SYNTHETIC_ECHO") == std::string::npos, "partial output does not recover input");
}

void test_prefill_boundary() {
    // Adversarial parser/prefill combination: common_chat_parse prepends the
    // generation prompt internally. echo=false alone is not an output boundary.
    common_chat_params chat;
    chat.generation_prompt = "<berichtstext>SYNTHETIC_ECHO_NOT_MODEL_OUTPUT</berichtstext>";
    auto parser = build_chat_peg_parser([](common_chat_peg_builder & builder) {
        return builder.content(builder.rest()) + builder.end();
    });
    chat.parser = parser.save();
    bool empty_rejected = false, unmarked_rejected = false;
    try { generated_content(chat, "", true); } catch (...) { empty_rejected = true; }
    try { generated_content(chat, "Unmarkierte echte Modellantwort.", true); } catch (...) { unmarked_rejected = true; }
    std::printf("Prefill boundary: empty=%s, unmarked=%s\n",
        empty_rejected ? "rejected" : "ACCEPTED", unmarked_rejected ? "rejected" : "ACCEPTED");
    check(empty_rejected && unmarked_rejected, "GENERATED OUTPUT ACCEPTED PREFILL");
}
} // namespace

int main() {
    common_log_pause(common_log_main());
    llama_log_set(silent_log, nullptr);
    ggml_log_set(silent_log, nullptr);
    try {
        test_template("google-gemma-2-2b-it.jinja", true);
        test_template("Qwen-Qwen3-0.6B.jinja", false);
        test_prefill_boundary();
        std::puts("PASS: weight-free Gemma/Qwen GGUF-template and generated-output isolation tests");
        return 0;
    } catch (const std::exception & error) {
        std::fprintf(stderr, "Template test failed: %s\n", error.what());
    } catch (...) {
        std::fputs("Template test failed: worker rejected fixture\n", stderr);
    }
    return 1;
}
