// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const sourcePin = Object.freeze({
  version: "b10516",
  commit: "b95502ba9aa0eb73a2f4fc8878d7fbe6a847a0b9",
  sha256: "c2ec2a837346b7ecb2a0ff4e2ac343667067b02dd795f296573d50bdf11cc37f",
});
export const workerVersion = `osint-llm-worker protocol=1 llama=${sourcePin.version}`;
const root = path.resolve(import.meta.dirname, "..");
const workerSource = path.join(root, "native", "llm-worker");
const cache = path.join(root, ".runtime-cache", `llama-${sourcePin.version}`);
const resources = path.join(root, "src-tauri", "resources", "llama");
const sha256 = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const digest = async file => sha256(await fs.readFile(file));

export function runtimeTarget(platform, arch) {
  if (platform === "darwin" && ["arm64", "x64"].includes(arch)) return { folder: "macos-universal", binary: "osint-llm-worker", architectures: "arm64;x86_64" };
  if (platform === "win32" && arch === "x64") return { folder: "windows-x64", binary: "osint-llm-worker.exe", architectures: "x86_64" };
  if (platform === "linux" && arch === "x64") return { folder: "linux-x64", binary: "osint-llm-worker", architectures: "x86_64" };
  throw new Error("Worker-Build nur für macOS Universal, Windows x64 und Linux x64 eingerichtet.");
}

export function workerConfigureArgs(source, build, temporary, platform = process.platform, worker = workerSource, architecture = "arm64") {
  // Build our stdio entry point, never upstream CLI/server tooling. All llama
  // libraries are static; only platform system libraries/frameworks may remain.
  const args = ["-S", worker, "-B", build, `-DLLAMA_SOURCE_DIR=${source}`, "-DCMAKE_BUILD_TYPE=Release",
    "-DBUILD_SHARED_LIBS=OFF", "-DGGML_NATIVE=OFF", "-DGGML_OPENMP=OFF", "-DGGML_BACKEND_DL=OFF", "-DGGML_RPC=OFF", "-DGGML_BLAS=OFF",
    "-DLLAMA_BUILD_COMMON=ON", "-DLLAMA_BUILD_TESTS=OFF", "-DLLAMA_BUILD_EXAMPLES=OFF", "-DLLAMA_BUILD_TOOLS=OFF",
    "-DLLAMA_BUILD_SERVER=OFF", "-DLLAMA_BUILD_APP=OFF", "-DLLAMA_BUILD_UI=OFF", "-DLLAMA_BUILD_MTMD=OFF",
    "-DLLAMA_OPENSSL=OFF", "-DLLAMA_SUBPROCESS=OFF", "-DOSINT_WORKER_TESTS=OFF", "-DLLAMA_BUILD_NUMBER=10516", "-DLLAMA_BUILD_COMMIT=b95502ba"];
  if (platform === "win32") {
    // MSVC ignores /pathmap without deterministic compilation. Quote the whole
    // option so a temporary directory containing spaces remains one argument.
    if (/["\r\n]/u.test(temporary)) throw new Error("Ungültiger temporärer Compilerpfad.");
    const flags = `/experimental:deterministic "/pathmap:${temporary}=Z:\\llama-source"`;
    // INIT extends the platform defaults, including C++ /EHsc exception
    // unwinding. Replacing CMAKE_CXX_FLAGS would silently remove those defaults.
    args.push("-A", "x64", "-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded", `-DCMAKE_C_FLAGS_INIT=${flags}`, `-DCMAKE_CXX_FLAGS_INIT=${flags}`);
  }
  else args.push(`-DCMAKE_C_FLAGS=-ffile-prefix-map=${temporary}=/llama-source`, `-DCMAKE_CXX_FLAGS=-ffile-prefix-map=${temporary}=/llama-source`);
  if (platform === "darwin") {
    if (!["arm64", "x86_64"].includes(architecture)) throw new Error("Unbekannte macOS-Zielarchitektur.");
    args.push(`-DCMAKE_OSX_ARCHITECTURES=${architecture}`, "-DCMAKE_OSX_DEPLOYMENT_TARGET=12.0", "-DGGML_METAL=ON", "-DGGML_METAL_EMBED_LIBRARY=ON");
  }
  else args.push("-DGGML_METAL=OFF");
  return args;
}

export function runtimeFingerprint({ platform, arch, workerFiles, scriptHash, environment = {} }) {
  const target = runtimeTarget(platform, arch);
  const compilerEnvironment = Object.fromEntries(["CC", "CXX", "CFLAGS", "CXXFLAGS", "LDFLAGS", "SDKROOT", "CMAKE_GENERATOR", "CMAKE_TOOLCHAIN_FILE"].map(key => [key, environment[key] || ""]));
  return sha256(JSON.stringify({ schema: 1, sourcePin, target, platform, scriptHash, compilerEnvironment,
    configure: target.architectures.split(";").map(architecture => workerConfigureArgs("<llama-source>", "<build>", "<temporary>", platform, "<worker>", architecture)),
    workerFiles: Object.fromEntries(Object.entries(workerFiles).sort(([a], [b]) => a.localeCompare(b))),
  }));
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.status !== 0 || result.error) throw new Error(`${path.basename(command)}: ${result.error?.code || (result.signal ? `Signal ${result.signal}` : `Exit ${result.status}`)}. Ausgabe des Buildschritts prüfen.`);
  return result;
}

function checkWorker(binary) {
  const result = run(binary, ["--version"], { stdio: "pipe", encoding: "utf8", timeout: 15000, maxBuffer: 65536 });
  if (result.stdout.trim() !== workerVersion) throw new Error("Unbekanntes Worker-Protokoll; Runtime wird nicht veröffentlicht.");
}

export function assertNoWorkerBuildPaths(bytes, directories) {
  // Inspect UTF-8 diagnostics and UTF-16 PE strings; do not print private paths
  // in an error. Both separator forms can occur in compiler-generated strings.
  const texts = [bytes.toString("utf8").toLowerCase(), bytes.toString("utf16le").toLowerCase(), bytes.subarray(1).toString("utf16le").toLowerCase()];
  for (const directory of directories.filter(Boolean)) {
    const normalized = directory.replace(/[\\/]+$/u, "");
    if (normalized.length < 3) continue;
    const variants = [normalized.replaceAll("\\", "/"), normalized.replaceAll("/", "\\")];
    if (variants.some(value => texts.some(text => text.includes(value.toLowerCase())))) throw new Error("Worker enthält lokale Compilerpfade; Runtime wird nicht veröffentlicht.");
  }
}

export function signMacWorker(binary, runner = run) {
  // A lipo output needs its own signature on BOTH slices. This is explicitly
  // ad-hoc, not Developer ID / notarization. Hash only the final signed bytes.
  runner("codesign", ["--force", "--sign", "-", "--timestamp=none", binary]);
  runner("codesign", ["--verify", "--strict", "--all-architectures", binary]);
}

async function sourceArchive() {
  await fs.mkdir(cache, { recursive: true });
  // Local audited archives avoid a second download, but never bypass the pin.
  if (process.env.OSINT_LLAMA_SOURCE_ARCHIVE) {
    const supplied = path.resolve(process.env.OSINT_LLAMA_SOURCE_ARCHIVE);
    if (await digest(supplied) !== sourcePin.sha256) throw new Error("Prüfsumme des lokalen llama-Quellarchivs stimmt nicht.");
    return supplied;
  }
  const destination = path.join(cache, `llama-${sourcePin.version}-source.tar.gz`);
  try { if (await digest(destination) === sourcePin.sha256) return destination; } catch {}
  const response = await fetch(`https://codeload.github.com/ggml-org/llama.cpp/tar.gz/${sourcePin.commit}`);
  if (!response.ok) throw new Error(`Quellcode-Download fehlgeschlagen: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== sourcePin.sha256) throw new Error("Prüfsumme des llama-Quellarchivs stimmt nicht.");
  const staged = `${destination}.${crypto.randomUUID()}.tmp`;
  try { await fs.writeFile(staged, bytes, { flag: "wx" }); await fs.rename(staged, destination); }
  finally { await fs.rm(staged, { force: true }); }
  return destination;
}

async function workerSourceSnapshot(directory = workerSource, prefix = "") {
  const result = {};
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const name = `${prefix}${entry.name}`, file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error("Worker-Quellen dürfen keine symbolischen Links enthalten.");
    if (entry.isDirectory()) Object.assign(result, await workerSourceSnapshot(file, `${name}/`));
    else if (entry.isFile()) result[name] = await fs.readFile(file);
  }
  return result;
}

export async function runtimePackageMatches(output, fingerprint, binary) {
  try {
    const entries = await fs.readdir(output, { withFileTypes: true });
    const allowed = [binary, "LICENSE", "RUNTIME_VERSION.txt", "RUNTIME_BUILD.json"].sort();
    if (entries.some(entry => !entry.isFile()) || JSON.stringify(entries.map(entry => entry.name).sort()) !== JSON.stringify(allowed)) return false;
    const manifest = JSON.parse(await fs.readFile(path.join(output, "RUNTIME_BUILD.json"), "utf8"));
    if (manifest.schema !== 1 || manifest.fingerprint !== fingerprint || manifest.binary !== binary) return false;
    for (const file of [binary, "LICENSE", "RUNTIME_VERSION.txt"]) if (await digest(path.join(output, file)) !== manifest.files?.[file]) return false;
    return true;
  } catch { return false; }
}

export async function publishRuntime(stage, output, previous, io = fs) {
  let moved = false;
  try { await io.rename(output, previous); moved = true; }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  try { await io.rename(stage, output); }
  catch (error) {
    if (moved) await io.rename(previous, output);
    throw error;
  }
  // Rollback copies stay outside the bundled tree, including on cleanup error.
  if (moved) await io.rm(previous, { recursive: true, force: true });
}

async function prepareRuntime() {
  const target = runtimeTarget(process.platform, process.arch);
  const output = path.join(resources, target.folder);
  await fs.mkdir(cache, { recursive: true });
  const lock = path.join(cache, "worker-build.lock");
  try { await fs.mkdir(lock); }
  catch (error) { if (error.code === "EEXIST") throw new Error(`Ein Worker-Build läuft bereits (oder wurde unterbrochen): ${lock}`); throw error; }
  let temporary = null, stage = null;
  try {
    const workerBytes = await workerSourceSnapshot();
    const workerFiles = Object.fromEntries(Object.entries(workerBytes).map(([name, bytes]) => [name, sha256(bytes)]));
    const fingerprint = runtimeFingerprint({ platform: process.platform, arch: process.arch, workerFiles, scriptHash: await digest(import.meta.filename), environment: process.env });
    if (await runtimePackageMatches(output, fingerprint, target.binary)) {
      assertNoWorkerBuildPaths(await fs.readFile(path.join(output, target.binary)), [root, os.homedir(), os.tmpdir()]);
      if (process.platform === "darwin") run("codesign", ["--verify", "--strict", "--all-architectures", path.join(output, target.binary)]);
      checkWorker(path.join(output, target.binary));
      console.log(`Geprüfter stdio-Worker unverändert: ${target.folder}`);
      return;
    }
    const cmake = process.env.OSINT_CMAKE || "cmake";
    run(cmake, ["--version"]);
    temporary = await fs.mkdtemp(path.join(os.tmpdir(), "osint-stdio-build-"));
    const source = path.join(temporary, "source");
    const stagedWorker = path.join(temporary, "worker");
    // Compile exactly the worker bytes that contributed to the fingerprint,
    // even if the developer edits the working tree while CMake is running.
    for (const [name, bytes] of Object.entries(workerBytes)) {
      const destination = path.join(stagedWorker, name);
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.writeFile(destination, bytes);
    }
    await fs.mkdir(source);
    run("tar", ["-xzf", await sourceArchive(), "--strip-components=1", "-C", source]);
    const jobs = Number(process.env.OSINT_LLM_BUILD_JOBS || 2);
    if (!Number.isInteger(jobs) || jobs < 1 || jobs > 16) throw new Error("OSINT_LLM_BUILD_JOBS muss zwischen 1 und 16 liegen.");
    const binaries = [];
    // Pinned ggml selects CPU kernels from one architecture, not a universal
    // list. Build both macOS slices independently and combine only at the end.
    for (const architecture of target.architectures.split(";")) {
      const build = path.join(temporary, `build-${architecture}`);
      run(cmake, workerConfigureArgs(source, build, temporary, process.platform, stagedWorker, architecture));
      run(cmake, ["--build", build, "--config", "Release", "--target", "osint-llm-worker", "--parallel", String(jobs)]);
      binaries.push(path.join(build, "bin", target.binary));
    }
    await fs.mkdir(resources, { recursive: true });
    stage = await fs.mkdtemp(path.join(resources, `.${target.folder}-worker-stage-`));
    const binary = path.join(stage, target.binary);
    if (process.platform === "darwin") run("lipo", ["-create", ...binaries, "-output", binary]);
    else await fs.copyFile(binaries[0], binary);
    if (process.platform !== "win32") await fs.chmod(binary, 0o755);
    if (process.platform === "darwin") {
      run("lipo", [binary, "-verify_arch", "arm64", "x86_64"]);
      signMacWorker(binary);
    }
    assertNoWorkerBuildPaths(await fs.readFile(binary), [temporary, root, os.homedir(), os.tmpdir()]);
    checkWorker(binary);
    await fs.copyFile(path.join(source, "LICENSE"), path.join(stage, "LICENSE"));
    await fs.writeFile(path.join(stage, "RUNTIME_VERSION.txt"), `${workerVersion}\ncommit ${sourcePin.commit}\n${target.folder}\n`);
    const files = {};
    for (const name of [target.binary, "LICENSE", "RUNTIME_VERSION.txt"]) files[name] = await digest(path.join(stage, name));
    await fs.writeFile(path.join(stage, "RUNTIME_BUILD.json"), JSON.stringify({ schema: 1, fingerprint, binary: target.binary, sourcePin, files }, null, 2) + "\n");
    if (!await runtimePackageMatches(stage, fingerprint, target.binary)) throw new Error("Worker-Paketprüfung fehlgeschlagen.");
    await publishRuntime(stage, output, path.join(cache, `.previous-worker-${crypto.randomUUID()}`));
    stage = null;
    console.log(`Geprüfter stdio-Worker veröffentlicht: ${target.folder}`);
  } finally {
    if (stage) await fs.rm(stage, { recursive: true, force: true });
    if (temporary && process.env.OSINT_LLM_KEEP_BUILD === "1") console.log(`Isoliertes Buildverzeichnis für lokale Nachprüfungen erhalten: ${temporary}`);
    else if (temporary) await fs.rm(temporary, { recursive: true, force: true });
    await fs.rmdir(lock);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) await prepareRuntime();
