// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Synthetic probes share the desktop worker's bounded, local-only wire contract.
// This file never discovers/downloads a model or reads application settings.
import path from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';

export const MODEL_FRAME_MAGIC = Buffer.from('OSLLM001', 'ascii');
export const MODEL_INPUT_LIMIT = 512 * 1024;
export const MODEL_OUTPUT_LIMIT = 2 * 1024 * 1024;
const verifiedResponses = new WeakSet();
const requestKeys = ['protocol', 'requestId', 'modelPath', 'system', 'user', 'maxTokens', 'seed', 'topK'];
const responseKeys = ['protocol', 'requestId', 'status', 'finishReason', 'content'];

function fail(code) { throw Object.assign(new Error(code), {code}); }
function exactKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function validId(value) { return typeof value === 'string' && Buffer.byteLength(value) > 0 && Buffer.byteLength(value) <= 64; }

export function localModelTestEnvironment(extra = {}) {
  return Object.fromEntries(Object.entries({ ...process.env, ...extra }).filter(([key]) =>
    !/^(?:LLAMA_|GGML_|HF_|HUGGINGFACE_|HUGGING_FACE_|LD_|DYLD_)/iu.test(key)));
}

export function localModelWorkerPath() {
  const platform = process.platform === 'win32' ? 'windows-x64' : process.platform === 'linux' ? 'linux-x64' : 'macos-universal';
  return path.resolve('src-tauri/resources/llama', platform, process.platform === 'win32' ? 'osint-llm-worker.exe' : 'osint-llm-worker');
}

export function createModelRequest({modelPath, system, user, maxTokens = 768, seed = 42, topK = 20, requestId = randomUUID()}) {
  const request = {protocol: 1, requestId, modelPath, system, user, maxTokens, seed, topK};
  encodeModelRequestFrame(request);
  return request;
}

// For protocol fixtures, not marker searches within arbitrary process stdout.
export function encodeModelFrame(value, limit = MODEL_OUTPUT_LIMIT - 12) {
  const body = Buffer.from(JSON.stringify(value), 'utf8');
  if (!body.length || body.length > limit) fail('MODEL_FRAME_TOO_LARGE');
  const header = Buffer.alloc(12);
  MODEL_FRAME_MAGIC.copy(header);
  header.writeUInt32BE(body.length, 8);
  return Buffer.concat([header, body]);
}

export function encodeModelRequestFrame(request) {
  if (!exactKeys(request, requestKeys) || request.protocol !== 1 || !validId(request.requestId)
    || typeof request.modelPath !== 'string' || !request.modelPath || request.modelPath.includes('\0')
    || typeof request.system !== 'string' || typeof request.user !== 'string'
    || !Number.isInteger(request.maxTokens) || request.maxTokens < 32 || request.maxTokens > 768
    || !Number.isInteger(request.seed) || request.seed < 0 || request.seed > 0xffffffff
    || !Number.isInteger(request.topK) || request.topK < 1 || request.topK > 100) fail('MODEL_REQUEST_INVALID');
  return encodeModelFrame(request, MODEL_INPUT_LIMIT);
}

export function decodeModelResponseFrame(bytes, requestId) {
  if (!Buffer.isBuffer(bytes)) fail('MODEL_FRAME_INVALID');
  if (bytes.length < 12 || !bytes.subarray(0, 8).equals(MODEL_FRAME_MAGIC)) fail('MODEL_FRAME_INVALID');
  const length = bytes.readUInt32BE(8);
  if (!length || length > MODEL_OUTPUT_LIMIT - 12) fail('MODEL_FRAME_TOO_LARGE');
  if (bytes.length !== 12 + length) fail('MODEL_FRAME_LENGTH');
  let response, json;
  try { json = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes.subarray(12)); response = JSON.parse(json); }
  catch { fail('MODEL_FRAME_JSON'); }
  if (!exactKeys(response, responseKeys) || response.protocol !== 1 || !validId(response.requestId)
    || response.requestId !== requestId || !['ok', 'error'].includes(response.status)
    || !['eos', 'limit', 'error'].includes(response.finishReason) || typeof response.content !== 'string'
    || (response.status === 'error') !== (response.finishReason === 'error')
    || Buffer.from(response.content, 'utf8').toString('utf8') !== response.content) fail('MODEL_RESPONSE_INVALID');
  // JSON.parse otherwise silently accepts duplicate object fields, unlike the
  // native typed serde decoder. Walk JSON tokens, never strings inside content.
  let depth = 0, expectKey = false;
  const keys = new Set();
  for (const [token] of json.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\],:]/gu)) {
    if (token === '{' || token === '[') { depth++; expectKey = depth === 1; }
    else if (token === '}' || token === ']') depth--;
    else if (depth === 1 && token === ',') expectKey = true;
    else if (depth === 1 && expectKey && token.startsWith('"')) {
      const key = JSON.parse(token);
      if (keys.has(key)) fail('MODEL_RESPONSE_INVALID');
      keys.add(key); expectKey = false;
    }
  }
  Object.freeze(response);
  verifiedResponses.add(response);
  return response;
}

export function extractBoundedModelOutput(response) {
  if (!verifiedResponses.has(response)) fail('MODEL_RESPONSE_UNVERIFIED');
  if (response.status !== 'ok' || response.finishReason !== 'eos') return '';
  const text = response.content.trim();
  if (text.includes('\0')) return '';
  for (const tag of ['berichtstext', 'bericht']) {
    const open = `<${tag}>`, close = `</${tag}>`;
    if (!text.startsWith(open) || !text.endsWith(close)) continue;
    const body = text.slice(open.length, -close.length).trim();
    return body && !/<\/?bericht(?:stext)?>/u.test(body) ? body : '';
  }
  return '';
}

export async function runModelWorker(request, {runtime = localModelWorkerPath(), timeoutMs = 240000, signal, onSpawn, spawnProcess = spawn} = {}) {
  const input = encodeModelRequestFrame(request);
  if (signal?.aborted) fail('MODEL_CANCELLED');
  return new Promise((resolve, reject) => {
    let child, timer, failure = null, outputBytes = 0, errorBytes = 0;
    const chunks = [];
    const stop = code => {
      failure ||= code;
      if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    };
    const cancelled = () => stop('MODEL_CANCELLED');
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancelled); };
    try {
      child = spawnProcess(runtime, ['--stdio-v1', '--offline'], {
        cwd: path.dirname(runtime),
        env: localModelTestEnvironment(),
        stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
      });
    } catch { reject(Object.assign(new Error('MODEL_SPAWN_FAILED'), {code: 'MODEL_SPAWN_FAILED'})); return; }
    timer = setTimeout(() => stop('MODEL_TIMEOUT'), timeoutMs);
    signal?.addEventListener('abort', cancelled, {once: true});
    if (signal?.aborted) cancelled();
    child.stdout.on('data', data => {
      outputBytes += data.length;
      if (outputBytes > MODEL_OUTPUT_LIMIT) stop('MODEL_OUTPUT_LIMIT');
      else chunks.push(data);
    });
    // Drain independently but never retain or expose raw native diagnostics.
    child.stderr.on('data', data => { errorBytes += data.length; if (errorBytes > MODEL_OUTPUT_LIMIT) stop('MODEL_DIAGNOSTIC_LIMIT'); });
    child.stdout.on('error', () => stop('MODEL_OUTPUT_IO'));
    child.stderr.on('error', () => stop('MODEL_DIAGNOSTIC_IO'));
    child.stdin.on('error', () => stop('MODEL_INPUT_IO'));
    child.on('error', () => { failure ||= 'MODEL_SPAWN_FAILED'; });
    child.on('close', code => {
      cleanup();
      try {
        if (failure) fail(failure);
        if (code !== 0) fail('MODEL_PROCESS_FAILED');
        const response = decodeModelResponseFrame(Buffer.concat(chunks), request.requestId);
        if (response.status !== 'ok') fail('MODEL_WORKER_ERROR');
        if (response.finishReason !== 'eos') fail('MODEL_OUTPUT_INCOMPLETE');
        resolve(response);
      } catch (error) { reject(error); }
    });
    child.once('spawn', () => {
      try { onSpawn?.(child); } catch { stop('MODEL_OBSERVER_FAILED'); }
    });
    // Async pipe writes keep timeout/cancel live even if a child never reads.
    child.stdin.end(input);
  });
}
