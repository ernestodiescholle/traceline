// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { once } from 'node:events';

const temp = await mkdtemp(join(tmpdir(), 'osint-server-test-'));
const root = join(temp, 'root');
const port = 4207;
let server;
try {
  await mkdir(root);
  await mkdir(join(temp, 'root-other'));
  await writeFile(join(root, 'index.html'), 'synthetic');
  await writeFile(join(temp, 'root-other', 'outside.txt'), 'must not be served');
  // Directory junctions do not require Windows developer-mode symlink privileges.
  await symlink(join(temp, 'root-other'), join(root, 'escape'), 'junction');
  server = spawn(process.execPath, [fileURLToPath(new URL('../serve.mjs', import.meta.url))], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw new Error('Test server failed to start'); })]);
  const status = (path, host = `127.0.0.1:${port}`) => new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, path, headers: { Host: host } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end();
  });
  assert.equal(await status('/'), 200);
  assert.equal(await status('/', 'rebind.invalid'), 404);
  assert.equal(await status('/%2e%2e%2froot-other/outside.txt'), 404);
  assert.equal(await status('/escape/outside.txt'), 404);
  console.log('Local server: valid origin, Host validation, sibling-prefix traversal and symlink boundary: ok');
} finally {
  if (server && server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
  await rm(temp, { recursive: true, force: true });
}
