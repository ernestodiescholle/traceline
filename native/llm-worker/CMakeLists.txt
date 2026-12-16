# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Ernst Schollenberger
# This file is part of TraceLine by Scholle.
cmake_minimum_required(VERSION 3.20)
project(osint_llm_worker LANGUAGES C CXX)

if(NOT DEFINED LLAMA_SOURCE_DIR OR NOT EXISTS "${LLAMA_SOURCE_DIR}/include/llama.h")
    message(FATAL_ERROR "LLAMA_SOURCE_DIR must point to the verified, pinned llama.cpp source tree")
endif()

# This is a standalone one-request stdio executable, not an upstream CLI/server.
# Explicitly override cached options so no build preset can enable RPC or tools.
foreach(option_name IN ITEMS BUILD_SHARED_LIBS LLAMA_BUILD_SERVER LLAMA_BUILD_TOOLS
        LLAMA_BUILD_EXAMPLES LLAMA_BUILD_APP LLAMA_BUILD_UI LLAMA_USE_PREBUILT_UI
        LLAMA_BUILD_TESTS LLAMA_BUILD_MTMD LLAMA_SUBPROCESS LLAMA_OPENSSL LLAMA_CURL
        LLAMA_LLGUIDANCE GGML_RPC GGML_BACKEND_DL GGML_NATIVE GGML_CPU_ALL_VARIANTS
        GGML_VIRTGPU GGML_VIRTGPU_BACKEND GGML_CUDA GGML_HIP GGML_VULKAN GGML_OPENCL
        GGML_SYCL GGML_CANN GGML_OPENVINO GGML_ZENDNN GGML_HEXAGON)
    set(${option_name} OFF CACHE BOOL "Disabled for the isolated OSINT worker" FORCE)
endforeach()
set(LLAMA_BUILD_COMMON ON CACHE BOOL "GGUF chat template support" FORCE)
set(GGML_CPU ON CACHE BOOL "Portable local CPU backend" FORCE)
set(GGML_BACKEND_DIR "" CACHE PATH "No external backend discovery" FORCE)
set(GGML_METAL_EMBED_LIBRARY ON CACHE BOOL "No separately loaded Metal shader file" FORCE)
set(LLAMA_BUILD_NUMBER 10516 CACHE STRING "Pinned upstream build" FORCE)
set(LLAMA_BUILD_COMMIT b95502ba9aa0eb73a2f4fc8878d7fbe6a847a0b9 CACHE STRING "Pinned upstream commit" FORCE)

add_subdirectory("${LLAMA_SOURCE_DIR}" "${CMAKE_BINARY_DIR}/llama" EXCLUDE_FROM_ALL)
add_executable(osint-llm-worker worker.cpp)
target_link_libraries(osint-llm-worker PRIVATE llama llama-common)
target_compile_features(osint-llm-worker PRIVATE cxx_std_17)
set_target_properties(osint-llm-worker PROPERTIES
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin")
foreach(configuration IN ITEMS DEBUG RELEASE RELWITHDEBINFO MINSIZEREL)
    set_target_properties(osint-llm-worker PROPERTIES
        RUNTIME_OUTPUT_DIRECTORY_${configuration} "${CMAKE_BINARY_DIR}/bin")
endforeach()
if(MSVC)
    target_compile_options(osint-llm-worker PRIVATE /W4 /utf-8)
else()
    target_compile_options(osint-llm-worker PRIVATE -Wall -Wextra -Wpedantic)
endif()

# Optional separate executable: no test hooks or modes in the production worker.
option(OSINT_WORKER_TESTS "Build weight-free worker template regression tests" OFF)
if(OSINT_WORKER_TESTS)
    enable_testing()
    add_executable(osint-llm-template-tests templates-test.cpp)
    target_link_libraries(osint-llm-template-tests PRIVATE llama llama-common)
    target_compile_features(osint-llm-template-tests PRIVATE cxx_std_17)
    target_compile_definitions(osint-llm-template-tests PRIVATE
        OSINT_TEST_TEMPLATE_DIR="${LLAMA_SOURCE_DIR}/models/templates")
    add_test(NAME osint-worker-templates COMMAND osint-llm-template-tests)
endif()
