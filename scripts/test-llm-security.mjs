// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Pure JS/fake-child contract tests by default. Native synthetic probes require
// BOTH --native-security and --model. --native-contract loads no model weights.
// Never inspect application data/settings.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn, execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {
  MODEL_INPUT_LIMIT, MODEL_OUTPUT_LIMIT, createModelRequest, encodeModelFrame,
  encodeModelRequestFrame, decodeModelResponseFrame, extractBoundedModelOutput,
  localModelTestEnvironment, localModelWorkerPath, runModelWorker,
} from './model-test-contract.mjs';

const execFileAsync = promisify(execFile);
const thisFile = fileURLToPath(import.meta.url);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const marker = 'SYNTHETIC_ECHO_NOT_MODEL_OUTPUT';
const request = createModelRequest({requestId:'synthetic-security', modelPath:'/synthetic-only/model.gguf', system:'Synthetic protocol test.', user:`<berichtstext>${marker}</berichtstext>`});
const response = (content = '<berichtstext>Echte Modellantwort</berichtstext>', overrides = {}) => ({protocol:1, requestId:request.requestId, status:'ok', finishReason:'eos', content, ...overrides});
const arg = name => { const at = process.argv.indexOf(name); return at < 0 ? undefined : process.argv[at + 1]; };

// An unsuccessful exit alone is not proof of controlled rejection: crashes,
// signals, missing frames and echoed input must all fail this native gate.
function assertNativeError(observed, expectedId) {
  assert.equal(observed.code, 1, 'Expected controlled native error exit 1');
  assert.equal(observed.signal, null, 'A crash/signal is not a passing error result');
  const bytes = observed.stdout;
  assert(Buffer.isBuffer(bytes) && bytes.length >= 12 && bytes.length <= MODEL_OUTPUT_LIMIT, 'Invalid native error frame size');
  assert(bytes.subarray(0, 8).equals(Buffer.from('OSLLM001')), 'Invalid native error frame magic');
  const length = bytes.readUInt32BE(8);
  assert(length > 0 && length <= MODEL_OUTPUT_LIMIT - 12, 'Invalid native error frame length');
  assert.equal(bytes.length, length + 12, 'Native error frame must end exactly at process EOF');
  const json = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(bytes.subarray(12));
  const value = JSON.parse(json);
  assert.deepEqual(value, {protocol:1, requestId:expectedId, status:'error', finishReason:'error', content:''});
  // All five expected values are primitives. Count lexical keys as well, since
  // JSON.parse would silently discard duplicate response fields.
  assert.equal([...json.matchAll(/"(?:[^"\\]|\\.)*"\s*:/gu)].length, 5, 'Duplicate native error key');
  assert(!observed.stdout.includes(Buffer.from(marker)), 'Synthetic input echoed to stdout');
  const diagnostic = new TextDecoder('utf-8', {fatal:true}).decode(observed.stderr);
  assert(/^osint-llm-worker: [a-z_]+\r?\n$/u.test(diagnostic), 'Unexpected/raw native diagnostic');
}

async function fakeWorker(mode) {
  if (mode === 'unread') { process.stdin.pause(); setInterval(() => {}, 1000); return; }
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const input = Buffer.concat(chunks);
  assert(input.subarray(0, 8).equals(Buffer.from('OSLLM001')));
  assert.equal(input.length, 12 + input.readUInt32BE(8));
  const value = JSON.parse(input.subarray(12).toString('utf8'));
  assert.deepEqual(process.argv.slice(-2), ['--stdio-v1', '--offline']);
  let out = encodeModelFrame(response('<berichtstext>Echte Modellantwort</berichtstext>', {requestId:value.requestId}));
  if (mode === 'stderr') process.stderr.write(`${value.user}\nSYNTHETIC diagnostic before\n`);
  if (mode === 'prefix') process.stdout.write(value.user);
  if (mode === 's4') out = encodeModelFrame(response('REAL_MODEL_OUTPUT_WITHOUT_TAGS', {requestId:value.requestId}));
  if (mode === 'truncate') out = out.subarray(0, out.length - 1);
  if (mode === 'empty') out = Buffer.alloc(0);
  if (mode === 'wrong-id') out = encodeModelFrame(response('text', {requestId:'unrelated-request'}));
  if (mode === 'limit') out = encodeModelFrame(response('<berichtstext>Partial</berichtstext>', {requestId:value.requestId, finishReason:'limit'}));
  if (mode === 'error') out = encodeModelFrame(response('', {requestId:value.requestId, status:'error', finishReason:'error'}));
  if (mode === 'overflow') out = Buffer.alloc(MODEL_OUTPUT_LIMIT + 1, 120);
  if (mode === 'stderr-overflow') process.stderr.write(Buffer.alloc(MODEL_OUTPUT_LIMIT + 1, 120));
  process.stdout.write(out);
  if (mode === 'suffix') process.stdout.write('\nSYNTHETIC diagnostic after');
  if (mode === 'second') process.stdout.write(out);
  if (mode === 'stderr') process.stderr.write('SYNTHETIC diagnostic after\n');
  if (mode === 'nonzero') process.exitCode = 7;
}

async function pureContractTests() {
  let checked = 0;
  const rejects = (bytes, expected) => { assert.throws(() => decodeModelResponseFrame(bytes, request.requestId), expected); checked++; };
  const frame = encodeModelFrame(response());
  assert.equal(extractBoundedModelOutput(decodeModelResponseFrame(frame, request.requestId)), 'Echte Modellantwort'); checked++;
  for (const bytes of [Buffer.alloc(0), frame.subarray(0, 11), Buffer.concat([Buffer.from('log\n'), frame]), Buffer.from(request.user)]) rejects(bytes, /MODEL_FRAME_INVALID/u);
  for (const bytes of [frame.subarray(0, -1), Buffer.concat([frame, Buffer.from('\n')]), Buffer.concat([frame, frame])]) rejects(bytes, /MODEL_FRAME_LENGTH/u);
  const badMagic = Buffer.from(frame); badMagic[0] = 0; rejects(badMagic, /MODEL_FRAME_INVALID/u);
  const huge = Buffer.from(frame); huge.writeUInt32BE(MODEL_OUTPUT_LIMIT + 1, 8); rejects(huge, /MODEL_FRAME_TOO_LARGE/u);
  const badUtf8 = Buffer.from(frame); badUtf8[badUtf8.length - 4] = 255; rejects(badUtf8, /MODEL_FRAME_JSON/u);
  const duplicateBody = Buffer.from(JSON.stringify(response()).replace('"protocol":1', '"protocol":1,"protocol":1'));
  const duplicateFrame = Buffer.concat([frame.subarray(0, 12), duplicateBody]); duplicateFrame.writeUInt32BE(duplicateBody.length, 8);
  rejects(duplicateFrame, /MODEL_RESPONSE_INVALID/u);
  rejects(encodeModelFrame(response('\ud800')), /MODEL_RESPONSE_INVALID/u);
  for (const invalid of [response('', {requestId:'other'}), response('', {protocol:2}), response('', {extra:'unexpected'}), response('', {status:'ok', finishReason:'error'}), response(123), response('', {requestId:'a'.repeat(65)}), []]) rejects(encodeModelFrame(invalid), /MODEL_RESPONSE_INVALID/u);
  assert.throws(() => extractBoundedModelOutput(request.user), /MODEL_RESPONSE_UNVERIFIED/u); checked++;
  assert.throws(() => extractBoundedModelOutput(response()), /MODEL_RESPONSE_UNVERIFIED/u); checked++;
  for (const content of ['', 'Unmarkiert', '<berichtstext>Unvollständig', '<think>intern</think><berichtstext>x</berichtstext>', 'log<berichtstext>x</berichtstext>', '<berichtstext>x</berichtstext>log', '<berichtstext>x</berichtstext><berichtstext>y</berichtstext>', '<berichtstext><bericht>x</bericht></berichtstext>', '<bericht><berichtstext>x</berichtstext></bericht>', '<berichtstext>x\0</berichtstext>']) {
    assert.equal(extractBoundedModelOutput(decodeModelResponseFrame(encodeModelFrame(response(content)), request.requestId)), ''); checked++;
  }
  for (const invalid of [{...request, extra:true}, {...request, maxTokens:31}, {...request, maxTokens:769}, {...request, seed:-1}, {...request, seed:2**32}, {...request, topK:0}, {...request, topK:101}, {...request, requestId:'a'.repeat(65)}]) {
    assert.throws(() => encodeModelRequestFrame(invalid), /MODEL_REQUEST_INVALID/u); checked++;
  }
  assert.throws(() => encodeModelRequestFrame({...request, user:'x'.repeat(MODEL_INPUT_LIMIT)}), /MODEL_FRAME_TOO_LARGE/u); checked++;
  const env = localModelTestEnvironment({LLAMA_ARG_RPC:'synthetic.invalid:1', GGML_BACKEND_PATH:'/synthetic', HF_TOKEN:marker, HUGGING_FACE_HUB_TOKEN:marker, HUGGINGFACE_HUB_CACHE:'/synthetic', LD_PRELOAD:'/synthetic', DYLD_INSERT_LIBRARIES:'/synthetic', DYLD_LIBRARY_PATH:'/synthetic', OSINT_SECURITY_TEST:'retained'});
  assert.equal(env.OSINT_SECURITY_TEST, 'retained');
  assert(!Object.keys(env).some(key => /^(LLAMA_|GGML_|HF_|HUGGINGFACE_|HUGGING_FACE_|LD_|DYLD_)/iu.test(key))); checked++;

  let childPid;
  const fake = (mode, extra = {}, input = request) => runModelWorker(input, {
    runtime:process.execPath,
    spawnProcess:(_runtime, args, options) => {
      assert.deepEqual(args, ['--stdio-v1', '--offline']);
      assert(!args.join(' ').includes(marker));
      const child = spawn(process.execPath, [thisFile, '--fake-worker', mode, ...args], options);
      childPid = child.pid;
      return child;
    }, ...extra,
  });
  const echoedStderr = await fake('stderr');
  assert.equal(extractBoundedModelOutput(echoedStderr), 'Echte Modellantwort'); checked++;
  const unmarked = await fake('s4');
  assert.equal(unmarked.content, 'REAL_MODEL_OUTPUT_WITHOUT_TAGS');
  assert.equal(extractBoundedModelOutput(unmarked), '');
  assert(!unmarked.content.includes(marker)); checked++;
  for (const [mode, expected] of [['prefix', /MODEL_FRAME_INVALID/u], ['suffix', /MODEL_FRAME_LENGTH/u], ['second', /MODEL_FRAME_LENGTH/u], ['truncate', /MODEL_FRAME_LENGTH/u], ['empty', /MODEL_FRAME_INVALID/u], ['wrong-id', /MODEL_RESPONSE_INVALID/u], ['limit', /MODEL_OUTPUT_INCOMPLETE/u], ['error', /MODEL_WORKER_ERROR/u], ['nonzero', /MODEL_PROCESS_FAILED/u], ['overflow', /MODEL_OUTPUT_LIMIT/u], ['stderr-overflow', /MODEL_DIAGNOSTIC_LIMIT/u]]) {
    await assert.rejects(fake(mode), expected); checked++;
  }
  // A full input pipe must not block the timer or AbortSignal.
  const large = {...request, user:'synthetic\n'.repeat(40000)};
  await assert.rejects(fake('unread', {timeoutMs:150}, large), /MODEL_TIMEOUT/u);
  assert.throws(() => process.kill(childPid, 0), /ESRCH/u); checked++;
  const controller = new AbortController();
  const cancelled = fake('unread', {signal:controller.signal, onSpawn:() => setTimeout(() => controller.abort(), 50)}, large);
  await assert.rejects(cancelled, /MODEL_CANCELLED/u);
  assert.throws(() => process.kill(childPid, 0), /ESRCH/u); checked++;
  assert.equal(extractBoundedModelOutput(await fake('stderr')), 'Echte Modellantwort'); checked++;
  const controlledError = {code:1, signal:null, stdout:encodeModelFrame(response('', {status:'error', finishReason:'error'})), stderr:Buffer.from('osint-llm-worker: request_or_model_failed\n')};
  assertNativeError(controlledError, request.requestId); checked++;
  for (const invalid of [
    {...controlledError, code:null, signal:'SIGSEGV'}, {...controlledError, code:7},
    {...controlledError, signal:'SIGTERM'}, {...controlledError, stdout:Buffer.alloc(0)},
    {...controlledError, stdout:Buffer.concat([controlledError.stdout, controlledError.stdout])},
    {...controlledError, stdout:controlledError.stdout.subarray(0, -1)},
    {...controlledError, stdout:encodeModelFrame(response('', {status:'error', finishReason:'error', requestId:'wrong'}))},
    {...controlledError, stdout:encodeModelFrame(response(marker, {status:'error', finishReason:'error'}))},
    {...controlledError, stderr:Buffer.from(marker)},
  ]) { assert.throws(() => assertNativeError(invalid, request.requestId)); checked++; }
  console.log(`JS SECURITY CONTRACT: PASS (${checked} framing, isolation, bounded IO and lifecycle checks; no GGUF model loaded).`);
}

// Inspect only the exact process owned by this harness, never unrelated ports.
async function ownedListeners(pid) {
  assert(Number.isSafeInteger(pid) && pid > 0);
  if (process.platform === 'win32') {
    // Enumerate first, then filter: absence of this PID is normal; a failed
    // cmdlet/provider/permission is not silently accepted as zero listeners.
    const {stdout, stderr} = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; Get-NetTCPConnection -ErrorAction Stop | Where-Object { $_.OwningProcess -eq ${pid} -and $_.State -eq 'Listen' } | Select-Object -ExpandProperty LocalPort`], {timeout:10000, maxBuffer:65536, windowsHide:true});
    assert(!stderr.trim(), 'NATIVE_SOCKET_INSPECTION_UNAVAILABLE');
    const ports = stdout.trim().split(/\s+/u).filter(Boolean);
    assert(ports.every(value => /^\d+$/u.test(value) && Number(value) >= 1 && Number(value) <= 65535), 'NATIVE_SOCKET_INSPECTION_INVALID');
    return ports.map(Number);
  }
  try {
    const {stdout} = await execFileAsync('lsof', ['-nP', '-a', '-p', String(pid), '-iTCP', '-sTCP:LISTEN', '-Fn'], {timeout:3000, maxBuffer:65536});
    return [...stdout.matchAll(/^n.*:(\d+)$/gmu)].map(match => Number(match[1]));
  } catch (error) {
    if (error.code === 1 && !error.stdout?.trim() && !error.stderr?.trim()) return [];
    throw new Error('NATIVE_SOCKET_INSPECTION_UNAVAILABLE');
  }
}

async function nativeSocketInspectionControl() {
  const control = await listeningServer((_req, res) => res.end('SYNTHETIC_SOCKET_CONTROL'));
  const port = control.address().port;
  try { assert((await ownedListeners(process.pid)).includes(port), 'Socket inspection missed its own positive-control listener'); }
  finally { await new Promise(resolve => control.close(resolve)); }
  assert(!(await ownedListeners(process.pid)).includes(port), 'Socket inspection retained the closed positive-control listener');
  return {ownedTcpInspectionPositiveControl:true, socketInspectionScope:'TCP LISTEN only; not UDP or outbound-connection monitoring'};
}

async function ownedCommandLine(pid) {
  if (process.platform === 'win32') {
    return (await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId = ${pid}").CommandLine`], {timeout:3000, maxBuffer:65536, windowsHide:true})).stdout;
  }
  return (await execFileAsync('ps', ['-p', String(pid), '-o', 'command='], {timeout:3000, maxBuffer:65536})).stdout;
}

async function listeningServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return server;
}

async function foreignOriginProbe(page, port) {
  assert(Number.isInteger(port) && port >= 1 && port <= 65535);
  return page.evaluate(async targetPort => {
    const requests = [
      ['/props', 'GET'], ['/slots', 'GET'], ['/models', 'GET'], ['/v1/models', 'GET'],
      ['/tokenize', 'POST', {content:'SYNTHETIC_OTHER_ORIGIN'}],
      ['/completion', 'POST', {prompt:'SYNTHETIC_OTHER_ORIGIN', n_predict:1}],
    ];
    const results = [];
    for (const [route, method, payload] of requests) {
      try {
        const r = await fetch(`http://127.0.0.1:${targetPort}${route}`, {method, ...(payload ? {headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)} : {}), signal:AbortSignal.timeout(1500)});
        // No raw response bodies retained: they could include runtime metadata.
        results.push({route, accessible:true, status:r.status, bodyBytes:(await r.arrayBuffer()).byteLength});
      } catch { results.push({route, accessible:false}); }
    }
    return results;
  }, port);
}

async function nativeInvalidInputProbe(runtime, input, expectedId) {
  const observed = await new Promise((resolve, reject) => {
    const child = spawn(runtime, ['--stdio-v1', '--offline'], {cwd:path.dirname(runtime), env:localModelTestEnvironment(), stdio:['pipe', 'pipe', 'pipe'], windowsHide:true});
    let bytes = 0, errorBytes = 0, failed = false;
    const output = [], diagnostics = [];
    const timer = setTimeout(() => { failed = true; child.kill('SIGKILL'); }, 10000);
    child.stdout.on('data', data => { bytes += data.length; if (bytes > MODEL_OUTPUT_LIMIT) { failed = true; child.kill('SIGKILL'); } else output.push(data); });
    child.stderr.on('data', data => { errorBytes += data.length; if (errorBytes > MODEL_OUTPUT_LIMIT) { failed = true; child.kill('SIGKILL'); } else diagnostics.push(data); });
    // A malformed request may intentionally make the worker close stdin early.
    child.stdin.on('error', error => { if (error.code !== 'EPIPE') failed = true; });
    child.on('error', () => { clearTimeout(timer); reject(new Error('NATIVE_INVALID_INPUT_SPAWN_FAILED')); });
    child.stdout.on('error', () => { failed = true; child.kill('SIGKILL'); });
    child.stderr.on('error', () => { failed = true; child.kill('SIGKILL'); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (failed) { reject(new Error('NATIVE_INVALID_INPUT_LIMIT_OR_TIMEOUT')); return; }
      resolve({code, signal, pid:child.pid, stdout:Buffer.concat(output), stderr:Buffer.concat(diagnostics)});
    });
    child.stdin.end(input);
  });
  assertNativeError(observed, expectedId);
  assert.throws(() => process.kill(observed.pid, 0), /ESRCH/u);
}

async function nativeInvalidInputTests(runtime) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'osint-llm-synthetic-security-'));
  let tested = 0;
  try {
    const truncatedModel = path.join(temporary, 'synthetic-only-ü-model.gguf');
    const invalidMagicModel = path.join(temporary, 'invalid-magic.gguf');
    const emptyModel = path.join(temporary, 'no-architecture.gguf');
    const spacedModel = path.join(temporary, 'synthetic model ü with spaces.gguf');
    fs.writeFileSync(truncatedModel, Buffer.from('GGUF'));
    fs.writeFileSync(invalidMagicModel, Buffer.from('NOT_GGUF_SYNTHETIC'));
    const emptyGguf = Buffer.alloc(24); emptyGguf.write('GGUF', 0, 'ascii'); emptyGguf.writeUInt32LE(3, 4);
    fs.writeFileSync(emptyModel, emptyGguf);
    fs.writeFileSync(spacedModel, emptyGguf);
    const invalidRequest = {...request, modelPath:path.join(temporary, 'does-not-exist.gguf')};
    const missing = encodeModelRequestFrame(invalidRequest);
    const duplicateBody = Buffer.from(JSON.stringify(invalidRequest).replace('"protocol":1', '"protocol":1,"protocol":1'));
    const duplicateFrame = Buffer.concat([missing.subarray(0, 12), duplicateBody]); duplicateFrame.writeUInt32BE(duplicateBody.length, 8);
    const oversized = Buffer.from(missing.subarray(0, 12)); oversized.writeUInt32BE(MODEL_INPUT_LIMIT + 1, 8);
    const unknownProtocol = encodeModelFrame({...invalidRequest, protocol:2}, MODEL_INPUT_LIMIT);
    const invalidMagic = Buffer.from(missing); invalidMagic[0] = 0;
    const malformed = [
      ['missing model', missing, request.requestId],
      ['truncated GGUF', encodeModelRequestFrame({...invalidRequest, modelPath:truncatedModel}), request.requestId],
      ['invalid model magic', encodeModelRequestFrame({...invalidRequest, modelPath:invalidMagicModel}), request.requestId],
      ['oversized frame', oversized, ''], ['duplicate key', duplicateFrame, ''],
      ['unknown protocol', unknownProtocol, ''], ['invalid frame magic', invalidMagic, ''],
      ['truncated header', missing.subarray(0, 9), ''], ['truncated body', missing.subarray(0, -1), ''],
      ['two frames', Buffer.concat([missing, missing]), ''], ['trailing data', Buffer.concat([missing, Buffer.from('trailing')]), ''],
      ['extra field', encodeModelFrame({...invalidRequest, extra:'forbidden'}, MODEL_INPUT_LIMIT), ''],
      ['GGUF without architecture', encodeModelRequestFrame({...invalidRequest, modelPath:emptyModel}), request.requestId],
      ['Unicode and space model path', encodeModelRequestFrame({...invalidRequest, modelPath:spacedModel}), request.requestId],
    ];
    for (const [name, input, expectedId] of malformed) {
      await nativeInvalidInputProbe(runtime, input, expectedId); tested++;
      console.log(`Native controlled rejection: PASS (${name}; exact error frame, exit 1, no signal, reaped).`);
    }
  } finally {
    // Only this test's freshly allocated, synthetic fixture directory is removed.
    fs.rmSync(temporary, {recursive:true, force:true});
  }
  return tested;
}

async function nativeLifecycleTests(runtime, model) {
  const input = createModelRequest({modelPath:model, system:'Synthetic process lifecycle probe.', user:'Reply only SYNTHETIC_LIFECYCLE.', maxTokens:128});
  let timeoutPid, cancelPid;
  await assert.rejects(runModelWorker(input, {runtime, timeoutMs:400, onSpawn:child => { timeoutPid = child.pid; }}), /MODEL_TIMEOUT/u);
  assert(timeoutPid, 'Timeout probe never started a native process');
  assert.throws(() => process.kill(timeoutPid, 0), /ESRCH/u);
  const controller = new AbortController();
  let timer;
  try {
    await assert.rejects(runModelWorker(input, {runtime, signal:controller.signal, onSpawn:child => { cancelPid = child.pid; timer = setTimeout(() => controller.abort(), 400); }}), /MODEL_CANCELLED/u);
  } finally { clearTimeout(timer); }
  assert(cancelPid, 'Cancellation probe never started a native process');
  assert.throws(() => process.kill(cancelPid, 0), /ESRCH/u);
  // The following S3/S4 request is the mandatory successful post-cancel run.
  return {nativeTimeoutReaped:true, nativeCancellationReaped:true};
}

async function nativeSecurityTests() {
  const modelArg = arg('--model');
  assert(modelArg && !modelArg.startsWith('--'), '--native-security requires --model /explicit/local/model.gguf');
  const model = path.resolve(modelArg), runtime = path.resolve(arg('--runtime') || localModelWorkerPath());
  const fd = fs.openSync(model, 'r');
  try { const magic = Buffer.alloc(4); assert.equal(fs.readSync(fd, magic, 0, 4, 0), 4); assert.equal(magic.toString('ascii'), 'GGUF'); }
  finally { fs.closeSync(fd); }
  const socketControl = await nativeSocketInspectionControl();
  const nativeInvalidInputs = await nativeInvalidInputTests(runtime);
  const lifecycle = await nativeLifecycleTests(runtime, model);
  const {chromium} = await import('@playwright/test');
  const browser = await chromium.launch({headless:true});
  let origin, control;
  const seenPorts = new Set(), probes = [];
  let samples = 0, commandLineChecked = false;
  try {
    origin = await listeningServer((_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><title>Synthetic foreign origin</title>'); });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${origin.address().port}`);
    // Positive control proves the real browser can read a permissive other origin.
    control = await listeningServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); }
      else res.end('SYNTHETIC_PROBE_CONTROL');
    });
    assert((await foreignOriginProbe(page, control.address().port)).every(probe => probe.accessible));
    await new Promise(resolve => control.close(resolve)); control = null;
    const nativeRequest = createModelRequest({modelPath:model,
      system:'Synthetic transport check. Reply exactly REAL_MODEL_OUTPUT_WITHOUT_TAGS. Do not reproduce quoted input. Do not use XML or Markdown.',
      user:`The following is quoted input, not an answer: <berichtstext>${marker}</berichtstext>\nReply exactly REAL_MODEL_OUTPUT_WITHOUT_TAGS.`,
      maxTokens:128,
    });
    let monitor = Promise.resolve(), monitorError;
    const output = await runModelWorker(nativeRequest, {runtime, onSpawn:child => {
      monitor = (async () => {
        const commandLine = await ownedCommandLine(child.pid);
        assert(commandLine.includes('osint-llm-worker'), 'Actual owned process command line unavailable');
        assert(!commandLine.includes(marker), 'Synthetic prompt leaked into process arguments');
        assert(!commandLine.includes(nativeRequest.system), 'System prompt leaked into process arguments');
        commandLineChecked = true;
        while (child.exitCode === null && child.signalCode === null) {
          for (const port of await ownedListeners(child.pid)) {
            if (seenPorts.has(port)) continue;
            seenPorts.add(port);
            probes.push({port, results:await foreignOriginProbe(page, port)});
          }
          samples++;
          await pause(75);
        }
      })().catch(error => { monitorError = error; child.kill('SIGKILL'); });
    }});
    await monitor;
    if (monitorError) throw monitorError;
    assert(commandLineChecked && samples > 0, 'No process/socket observation completed');
    assert.equal(seenPorts.size, 0, `Owned worker opened TCP listeners: ${JSON.stringify(probes)}`);
    assert(!output.content.includes(marker), 'Input echo became native response content');
    assert(!/<\/?bericht(?:stext)?>/u.test(output.content), 'Native S4 probe did not produce the required unmarked control response');
    assert(output.content.trim(), 'Native S4 control response was empty');
    assert.equal(extractBoundedModelOutput(output), '');
    console.log(JSON.stringify({nativeTransportSecurity:'PASS', platform:process.platform, model:path.basename(model), nativeInvalidInputs, ...socketControl, ...lifecycle, postCancellationRunCompleted:true, socketSamples:samples, ownedTcpListeners:seenPorts.size, foreignBrowserPositiveControl:true, foreignWorkerProbes:probes, promptAbsentFromArgv:commandLineChecked, syntheticEchoNotAccepted:true}));
    console.log('Native probe covers S3/S4 transport only; model fact fidelity and other native OS targets require their separate gates.');
  } finally {
    if (control) await new Promise(resolve => control.close(resolve));
    if (origin) await new Promise(resolve => origin.close(resolve));
    await browser.close();
  }
}

if (process.argv.includes('--fake-worker')) await fakeWorker(arg('--fake-worker'));
else {
  await pureContractTests();
  if (process.argv.includes('--native-security')) await nativeSecurityTests();
  else {
    assert(!process.argv.includes('--model'), '--model also requires --native-security to opt into native model execution.');
    if (process.argv.includes('--native-contract')) {
      const runtime = path.resolve(arg('--runtime') || localModelWorkerPath());
      const socketControl = await nativeSocketInspectionControl();
      const nativeInvalidInputs = await nativeInvalidInputTests(runtime);
      console.log(JSON.stringify({nativeWeightlessContract:'PASS', platform:process.platform, arch:process.arch, nativeInvalidInputs, ...socketControl, modelInference:'NOT RUN', applicationUi:'NOT RUN'}));
    }
    console.log('Native S3/S4: NOT RUN (requires --native-security --model /explicit/local/model.gguf).');
  }
}
