// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { workerConfigureArgs, runtimeTarget, runtimeFingerprint, runtimePackageMatches, publishRuntime, sourcePin, workerVersion, signMacWorker, assertNoWorkerBuildPaths } from './prepare-local-llm-runtime.mjs';

// Configuration/cache/publication tests only. Never download or build a worker,
// start a model, alter bundled resources or consume hosted runner minutes.
for (const platform of ['darwin', 'linux', 'win32']) {
  const args = workerConfigureArgs('/synthetic source', '/synthetic build', '/synthetic tmp', platform, '/synthetic worker');
  for (const flag of ['BUILD_SHARED_LIBS=OFF', 'GGML_NATIVE=OFF', 'GGML_OPENMP=OFF', 'GGML_BACKEND_DL=OFF', 'GGML_RPC=OFF', 'GGML_BLAS=OFF',
    'LLAMA_BUILD_SERVER=OFF', 'LLAMA_BUILD_COMMON=ON', 'LLAMA_BUILD_TOOLS=OFF', 'LLAMA_BUILD_EXAMPLES=OFF', 'LLAMA_BUILD_TESTS=OFF',
    'LLAMA_BUILD_UI=OFF', 'LLAMA_BUILD_APP=OFF', 'LLAMA_BUILD_MTMD=OFF', 'LLAMA_SUBPROCESS=OFF', 'LLAMA_OPENSSL=OFF', 'OSINT_WORKER_TESTS=OFF']) {
    assert.ok(args.includes(`-D${flag}`), `${platform}: ${flag}`);
  }
  assert.equal(args[1], '/synthetic worker');
  assert.ok(args.includes('-DLLAMA_SOURCE_DIR=/synthetic source'));
  if (platform === 'win32') {
    assert.ok(args.includes('-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded'));
    assert.equal(args[args.indexOf('-A') + 1], 'x64');
    for (const language of ['C', 'CXX']) {
      assert.ok(args.includes(`-DCMAKE_${language}_FLAGS_INIT=/experimental:deterministic "/pathmap:/synthetic tmp=Z:\\llama-source"`));
      assert.ok(!args.some(arg => arg.startsWith(`-DCMAKE_${language}_FLAGS=`)), 'Preserve MSVC platform defaults, especially C++ exception unwinding.');
    }
  } else assert.ok(args.includes('-DCMAKE_CXX_FLAGS=-ffile-prefix-map=/synthetic tmp=/llama-source'));
  if (platform === 'darwin') {
    assert.ok(args.includes('-DGGML_METAL_EMBED_LIBRARY=ON'));
    assert.ok(args.includes('-DCMAKE_OSX_ARCHITECTURES=arm64'));
    assert.ok(workerConfigureArgs('/source', '/build', '/tmp', platform, '/worker', 'x86_64').includes('-DCMAKE_OSX_ARCHITECTURES=x86_64'));
  }
}
const privateBuildPath = 'C:\\Users\\Synthetic Ä\\build tmp';
const windowsArgs = workerConfigureArgs('source', 'build', privateBuildPath, 'win32');
assert.ok(windowsArgs.includes(`-DCMAKE_CXX_FLAGS_INIT=/experimental:deterministic "/pathmap:${privateBuildPath}=Z:\\llama-source"`));
assert.throws(() => workerConfigureArgs('source', 'build', 'bad"path', 'win32'), /Compilerpfad/);
for (const directory of [privateBuildPath, '/Users/synthetic/build tmp']) {
  for (const spelling of [directory, directory.replaceAll('\\', '/'), directory.replaceAll('/', '\\'), directory.toUpperCase()]) {
    for (const encoding of ['utf8', 'utf16le']) {
      const bytes = Buffer.from(`${spelling}/source.cpp`, encoding);
      assert.throws(() => assertNoWorkerBuildPaths(bytes, [directory]), /Compilerpfade/);
      assert.throws(() => assertNoWorkerBuildPaths(Buffer.concat([Buffer.from([0]), bytes]), [directory]), /Compilerpfade/);
    }
  }
}
assert.doesNotThrow(() => assertNoWorkerBuildPaths(Buffer.from('Z:\\llama-source\\source\\model.cpp'), [privateBuildPath]));
assert.equal(runtimeTarget('darwin', 'arm64').architectures, 'arm64;x86_64');
assert.deepEqual(runtimeTarget('darwin', 'arm64'), runtimeTarget('darwin', 'x64'));
assert.equal(runtimeTarget('win32', 'x64').binary, 'osint-llm-worker.exe');
assert.throws(() => runtimeTarget('linux', 'arm64'));
assert.throws(() => runtimeTarget('win32', 'arm64'));
assert.equal(sourcePin.sha256, 'c2ec2a837346b7ecb2a0ff4e2ac343667067b02dd795f296573d50bdf11cc37f');
assert.equal(workerVersion, 'osint-llm-worker protocol=1 llama=b10516');
const signingCalls = [];
signMacWorker('/synthetic worker', (command, args) => signingCalls.push([command, args]));
assert.deepEqual(signingCalls, [
  ['codesign', ['--force', '--sign', '-', '--timestamp=none', '/synthetic worker']],
  ['codesign', ['--verify', '--strict', '--all-architectures', '/synthetic worker']],
]);
assert.throws(() => signMacWorker('/synthetic worker', () => { throw new Error('signing failed'); }), /signing failed/);

const input = { platform: 'linux', arch: 'x64', scriptHash: 'script-A', workerFiles: { 'worker.cpp': 'source-A', 'CMakeLists.txt': 'cmake-A' } };
const fingerprint = runtimeFingerprint(input);
assert.equal(fingerprint, runtimeFingerprint({ ...input, workerFiles: { 'CMakeLists.txt': 'cmake-A', 'worker.cpp': 'source-A' } }));
for (const changed of [
  { ...input, scriptHash: 'script-B' },
  { ...input, workerFiles: { ...input.workerFiles, 'worker.cpp': 'source-B' } },
  { ...input, workerFiles: { ...input.workerFiles, 'CMakeLists.txt': 'cmake-B' } },
  { ...input, environment: { CXXFLAGS: '-DCHANGED' } },
  { ...input, platform: 'win32' },
]) assert.notEqual(fingerprint, runtimeFingerprint(changed));

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'osint-worker-build-test-'));
try {
  const output = path.join(temporary, 'output'), stage = path.join(temporary, 'stage'), previous = path.join(temporary, 'previous');
  await fs.mkdir(output);
  await fs.writeFile(path.join(output, 'legacy-marker'), 'old-runtime');
  await fs.mkdir(stage);
  await fs.writeFile(path.join(stage, 'new-marker'), 'new-runtime');
  await assert.rejects(publishRuntime(stage, output, previous, { ...fs, async rename(from, to) {
    if (from === stage) throw Object.assign(new Error('synthetic publication failure'), { code: 'EACCES' });
    return fs.rename(from, to);
  } }), /synthetic publication failure/);
  assert.equal(await fs.readFile(path.join(output, 'legacy-marker'), 'utf8'), 'old-runtime', 'Failed publication must restore the previous runtime.');
  assert.equal(await fs.readFile(path.join(stage, 'new-marker'), 'utf8'), 'new-runtime');
  await publishRuntime(stage, output, previous);
  assert.equal(await fs.readFile(path.join(output, 'new-marker'), 'utf8'), 'new-runtime');
  assert.equal(await fs.stat(previous).catch(() => null), null);

  const bundle = path.join(temporary, 'package');
  await fs.mkdir(bundle);
  const binary = 'osint-llm-worker';
  const files = {};
  for (const name of [binary, 'LICENSE', 'RUNTIME_VERSION.txt']) {
    const bytes = Buffer.from(`synthetic ${name}`);
    await fs.writeFile(path.join(bundle, name), bytes);
    files[name] = crypto.createHash('sha256').update(bytes).digest('hex');
  }
  await fs.writeFile(path.join(bundle, 'RUNTIME_BUILD.json'), JSON.stringify({ schema: 1, fingerprint, binary, files }));
  assert.equal(await runtimePackageMatches(bundle, fingerprint, binary), true);
  assert.equal(await runtimePackageMatches(bundle, 'different-source-fingerprint', binary), false);
  await fs.writeFile(path.join(bundle, 'llama-cli'), 'obsolete');
  assert.equal(await runtimePackageMatches(bundle, fingerprint, binary), false, 'Legacy CLI artifacts invalidate the package cache.');
  await fs.unlink(path.join(bundle, 'llama-cli'));
  await fs.writeFile(path.join(bundle, 'ggml-rpc.dll'), 'obsolete');
  assert.equal(await runtimePackageMatches(bundle, fingerprint, binary), false, 'RPC libraries must not be packaged.');
  await fs.unlink(path.join(bundle, 'ggml-rpc.dll'));
  await fs.writeFile(path.join(bundle, binary), 'changed binary');
  assert.equal(await runtimePackageMatches(bundle, fingerprint, binary), false, 'Changed binary bytes invalidate the build cache.');
} finally { await fs.rm(temporary, { recursive: true, force: true }); }

const script = await fs.readFile(new URL('./prepare-local-llm-runtime.mjs', import.meta.url), 'utf8');
assert.match(script, /"--target", "osint-llm-worker"/);
assert.match(script, /"lipo", \["-create", \.\.\.binaries/);
assert.match(script, /"lipo", \[binary, "-verify_arch", "arm64", "x86_64"\]/);
assert.doesNotMatch(script, /bin-macos|bin-win|LLAMA_BUILD_SERVER=ON|"--target", "llama-cli"/);
assert.ok(script.indexOf('checkWorker(binary);') >= 0 && script.indexOf('checkWorker(binary);') < script.indexOf('await publishRuntime(stage, output'), 'Smoke-check staged worker before publication.');
assert.ok(script.indexOf('signMacWorker(binary);') < script.indexOf('files[name] = await digest'), 'Manifest must hash signed worker bytes.');
console.log('Pinned stdio worker: three-platform static configuration, universal slices, source-aware cache, package integrity and publication rollback passed. No native build performed.');
