// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

assert.equal(process.env.CI, 'true', 'Nur auf einem wegwerfbaren CI-Runner ausführen.');
assert.equal(process.platform, 'linux');
const root = path.resolve(import.meta.dirname, '..');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'osint linux smoke ü '));
const bundle = path.join(root, 'src-tauri/target/release/bundle');
const version = JSON.parse(await fs.readFile(path.join(root, 'package.json'))).version;
const exec = (file, args, options = {}) => execFileSync(file, args, {encoding:'utf8', timeout:120000, maxBuffer:2 * 1024 * 1024, killSignal:'SIGKILL', ...options});
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function artifact(folder, suffix) {
  const names = (await fs.readdir(path.join(bundle, folder))).filter(name => name.includes(`_${version}_`) && name.endsWith(suffix));
  assert.equal(names.length, 1, `Genau ein aktuelles ${suffix}-Artefakt erforderlich.`);
  const file = path.join(bundle, folder, names[0]);
  console.log(`${names[0]} SHA-256: ${createHash('sha256').update(await fs.readFile(file)).digest('hex')}`);
  return file;
}
async function findFiles(directory, name) {
  const matches = [];
  for (const item of await fs.readdir(directory, {withFileTypes: true})) {
    const file = path.join(directory, item.name);
    if (item.isFile() && item.name === name) matches.push(file);
    if (item.isDirectory()) matches.push(...await findFiles(file, name));
  }
  return matches;
}
async function checkWorker(worker) {
  assert.equal(exec(worker, ['--version'], {timeout:15000}).trim(), 'osint-llm-worker protocol=1 llama=b10516');
  assert.deepEqual((await fs.readdir(path.dirname(worker))).sort(), ['LICENSE', 'RUNTIME_BUILD.json', 'RUNTIME_VERSION.txt', 'osint-llm-worker'].sort(), 'Worker-Paket enthält unerwartete Komponenten.');
  console.log(`Installierter Worker SHA-256: ${createHash('sha256').update(await fs.readFile(worker)).digest('hex')}`);
  console.log(exec(process.execPath, [path.join(root, 'scripts/test-llm-security.mjs'), '--native-contract', '--runtime', worker], {timeout:180000}));
}
async function startSmoke(executable, label, cwd) {
  const env = {...process.env, XDG_DATA_HOME: path.join(temporary, label, 'data'), XDG_CONFIG_HOME: path.join(temporary, label, 'config'), XDG_CACHE_HOME: path.join(temporary, label, 'cache')};
  const child = spawn('xvfb-run', ['-a', executable], {cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe']});
  let log = '', bytes = 0, failed = null;
  const signalGroup = signal => {
    if (!child.pid) return;
    try { process.kill(-child.pid, signal); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  };
  const receive = data => {
    bytes += data.length;
    if (bytes > 1024 * 1024) { failed ||= new Error('Diagnosegrenze überschritten'); signalGroup('SIGKILL'); }
    else log += data;
  };
  child.stdout.on('data', receive);
  child.stderr.on('data', receive);
  const closed = new Promise(resolve => {
    child.on('error', error => { failed ||= error; });
    child.on('close', (code, signal) => resolve({code, signal}));
  });
  try {
    const earlyExit = await Promise.race([closed, pause(8000).then(() => null)]);
    assert.equal(failed, null);
    assert.equal(earlyExit, null, `${label}: vorzeitiges Ende: ${log}`);
    console.log(`${label}: Xvfb/App-Start acht Sekunden aktiv; kein vollständiger UI-/Modell-/Exportnachweis.`);
  } finally {
    signalGroup('SIGTERM');
    await Promise.race([closed, pause(3000)]);
    // Also terminate descendants if the wrapper has already exited. This is
    // solely the detached process group created above, never a global kill.
    signalGroup('SIGKILL');
    assert(await Promise.race([closed.then(() => true), pause(3000).then(() => false)]), `${label}: eigener Startprozess nicht beendet`);
  }
}
const deb = await artifact('deb', '.deb');
let previous = '';
try { previous = exec('dpkg-query', ['-W', '-f=${Status}', 'osint-berichtsbaukasten']); }
catch (error) { if (error.status !== 1) throw error; }
assert(!previous.includes('install ok installed'), 'Keine vorhandene Installation auf diesem Runner überschreiben.');
try {
  exec('sudo', ['-n', 'apt-get', 'install', '-y', deb], {stdio:'inherit', timeout:300000});
  const installed = exec('dpkg-query', ['-L', 'osint-berichtsbaukasten']).trim().split('\n');
  const workers = installed.filter(file => file.endsWith('/linux-x64/osint-llm-worker'));
  assert.equal(workers.length, 1, 'Genau ein gebündelter stdio-Worker im DEB erforderlich.');
  await checkWorker(workers[0]);
  assert.ok(!installed.some(file => /\/(?:llama-cli|llama-server|.*ggml-rpc.*)$|\.gguf$/u.test(file)), 'Veraltete CLI-/Server-/RPC-Komponenten oder Modell im DEB.');
  await startSmoke('/usr/bin/osint-berichtsbaukasten', 'deb', temporary);
} finally {
  exec('sudo', ['-n', 'apt-get', 'remove', '-y', 'osint-berichtsbaukasten'], {stdio:'inherit', timeout:300000});
  await assert.rejects(fs.access('/usr/bin/osint-berichtsbaukasten'), {code:'ENOENT'});
}
const appimage = await artifact('appimage', '.AppImage');
await fs.chmod(appimage, 0o755);
exec(appimage, ['--appimage-extract'], {cwd:temporary, stdio:'ignore'});
const appdir = path.join(temporary, 'squashfs-root');
const bundledWorkers = await findFiles(appdir, 'osint-llm-worker');
assert.equal(bundledWorkers.length, 1, 'Genau ein gebündelter stdio-Worker im AppImage erforderlich.');
await checkWorker(bundledWorkers[0]);
assert.deepEqual(await findFiles(appdir, 'llama-cli'), [], 'Veraltete CLI im AppImage.');
assert.deepEqual(await findFiles(appdir, 'llama-server'), [], 'Server im AppImage.');
await startSmoke(path.join(appdir, 'AppRun'), 'appimage-extracted', appdir);
let fuseAvailable = false;
try { await fs.access('/dev/fuse', fs.constants.R_OK | fs.constants.W_OK); fuseAvailable = true; }
catch (error) { if (!['ENOENT', 'EACCES', 'EPERM'].includes(error.code)) throw error; }
if (fuseAvailable) await startSmoke(appimage, 'appimage-fuse', temporary);
else console.log('AppImage-FUSE-Start: NOT RUN (/dev/fuse nicht zugänglich); Extraktion ist kein Mount-Nachweis.');
console.log('DEB-Installation/Deinstallation, AppImage-Extraktion, begrenzte Prozessstarts und installierte Worker-Fehlerframes geprüft. Kein interaktiver UI-, echter Modell-, Export-, Restore- oder versionsübergreifender Upgrade-Nachweis.');
