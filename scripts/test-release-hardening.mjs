// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { lockedBuildArgs, releasePlatform, sameIdentity, sourceIdentity, payloadHashes, hashBytes, buildReceiptPath, verifyBuildReceipt, verifyCollectedArtifacts, targetDirectory, bundleDirectory } from './release-provenance.mjs';

assert.deepEqual(lockedBuildArgs(['--bundles', 'nsis']), ['--bundles', 'nsis', '--', '--locked']);
assert.deepEqual(lockedBuildArgs(['--bundles', 'nsis', '--', '--offline']), ['--bundles', 'nsis', '--', '--offline', '--locked']);
assert.deepEqual(lockedBuildArgs(['--', '--locked']), ['--', '--locked']);
for (const args of [['--debug'], ['--runner', 'synthetic'], ['--runner=synthetic'], ['--', '--profile', 'dev'], ['--', '--manifest-path=x']]) assert.throws(() => lockedBuildArgs(args));
assert.equal(releasePlatform('darwin'), 'macos');
assert.equal(releasePlatform('win32'), 'windows');
assert.equal(releasePlatform('linux'), 'linux');
assert.equal(releasePlatform('unknown'), undefined);
const identity = { commit: 'a'.repeat(40), sourceSha256: 'b'.repeat(64) };
assert.equal(sameIdentity(identity, { ...identity }), true);
assert.equal(sameIdentity(identity, { ...identity, sourceSha256: 'c'.repeat(64) }), false);
assert.equal(sameIdentity(identity, { ...identity, commit: 'c'.repeat(40) }), false);
assert.equal(sameIdentity({}, {}), false);
const syntheticRoot = path.resolve(os.tmpdir(), 'synthetic source'), syntheticTarget = path.resolve(os.tmpdir(), 'synthetic external target');
assert.equal(targetDirectory(syntheticRoot, {}), path.join(syntheticRoot, 'src-tauri/target'));
assert.equal(targetDirectory(syntheticRoot, { CARGO_TARGET_DIR: syntheticTarget }), syntheticTarget);
assert.equal(targetDirectory(syntheticRoot, { CARGO_TARGET_DIR: '../tmp/target' }), path.join(syntheticRoot, 'tmp/target'));
assert.equal(bundleDirectory(syntheticRoot, ['--target', 'universal-apple-darwin'], 'macos', syntheticTarget), path.join(syntheticTarget, 'universal-apple-darwin/release/bundle'));
assert.throws(() => bundleDirectory(syntheticRoot, [], 'windows', path.parse(syntheticRoot).root));

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'osint-release-provenance-'));
try {
  const bundle = path.join(temporary, 'src-tauri/target/release/bundle');
  await fs.mkdir(path.join(bundle, 'nsis'), { recursive: true });
  await fs.writeFile(path.join(bundle, 'nsis/synthetic.exe'), 'synthetic installer');
  if (process.platform !== 'win32') {
    // No Windows privilege assumption for creating symlinks in a test runner.
    await fs.symlink('nonexistent-external-target', path.join(bundle, 'synthetic-link'));
    assert.deepEqual((await payloadHashes(bundle)).find(row => row[0] === 'synthetic-link'), ['synthetic-link', 'symlink', 'nonexistent-external-target']);
  }
  const receipt = { schema: 1, platform: 'windows', identity, args: ['--bundles', 'nsis', '--', '--locked'], targetDirectory: path.join(temporary, 'src-tauri/target'), payload: await payloadHashes(bundle) };
  await fs.writeFile(buildReceiptPath(temporary, 'windows'), JSON.stringify(receipt));
  assert.deepEqual(await verifyBuildReceipt(temporary, 'windows', identity), { ...receipt, directory: bundle });
  await assert.rejects(verifyBuildReceipt(temporary, 'windows', { ...identity, sourceSha256: 'c'.repeat(64) }), /Quellstand/);
  await fs.writeFile(buildReceiptPath(temporary, 'windows'), JSON.stringify({ ...receipt, args: ['--bundles', 'app'] }));
  await assert.rejects(verifyBuildReceipt(temporary, 'windows', identity), /Bundlearten/);
  await fs.writeFile(buildReceiptPath(temporary, 'windows'), JSON.stringify(receipt));
  await fs.writeFile(path.join(bundle, 'nsis/synthetic.exe'), 'changed installer');
  await assert.rejects(verifyBuildReceipt(temporary, 'windows', identity), /Buildpayload/);
  await fs.writeFile(buildReceiptPath(temporary, 'windows'), JSON.stringify({ schema: 1, state: 'building', identity }));
  await assert.rejects(verifyBuildReceipt(temporary, 'windows', identity), /Quellstand/);

  const collected = path.join(temporary, 'release/windows');
  await fs.mkdir(collected, { recursive: true });
  await fs.writeFile(path.join(collected, 'synthetic.exe'), 'synthetic installer');
  const manifest = { schema: 1, identity, platform: 'windows', version: '0.18.0', artifacts: { 'synthetic.exe': hashBytes(Buffer.from('synthetic installer')) } };
  await fs.writeFile(path.join(collected, 'BUILD_PROVENANCE.json'), JSON.stringify(manifest));
  await verifyCollectedArtifacts(collected, identity, 'windows', '0.18.0');
  await assert.rejects(verifyCollectedArtifacts(collected, { ...identity, commit: 'c'.repeat(40) }, 'windows', '0.18.0'), /Quellstand/);
  await assert.rejects(verifyCollectedArtifacts(collected, identity, 'windows', '0.17.0'), /Quellstand/);
  await fs.writeFile(path.join(collected, 'stale.exe'), 'old same-version artifact');
  await assert.rejects(verifyCollectedArtifacts(collected, identity, 'windows', '0.18.0'), /Dateiliste/);
  await fs.unlink(path.join(collected, 'stale.exe'));
  await fs.writeFile(path.join(collected, 'synthetic.exe'), 'changed installer');
  await assert.rejects(verifyCollectedArtifacts(collected, identity, 'windows', '0.18.0'), /weicht/);
} finally { await fs.rm(temporary, { recursive: true, force: true }); }

const root = path.resolve(import.meta.dirname, '..');
const current = await sourceIdentity(root);
assert.match(current.commit, /^[a-f0-9]{40}$/);
assert.match(current.sourceSha256, /^[a-f0-9]{64}$/);
const workflow = await fs.readFile(path.join(root, 'scripts/build-windows.yml.example'), 'utf8');
const uses = [...workflow.matchAll(/uses:\s*([^\s]+)\s*#/g)].map(match => match[1]);
assert.equal(uses.length, 6, 'Every external action occurrence has an immutable SHA plus a readable version comment.');
for (const value of uses) assert.match(value, /^[\w/-]+@[a-f0-9]{40}$/);
assert.match(workflow, /persist-credentials: false/);
assert.ok(workflow.indexOf('git config --global core.autocrlf false') < workflow.indexOf('uses: actions/checkout@'));
assert.match(workflow, /permissions:\n  contents: read/);
assert.doesNotMatch(workflow, /write-all|contents: write|id-token: write|pull_request_target/);
assert.match(workflow, /options: \[windows-linux, windows, linux, all\]/);
assert.match(workflow, /default: windows-linux/);
assert.match(workflow, /github\.event_name == 'push' \|\| inputs\.platform == 'all'/);
const matrixJSON = [...workflow.matchAll(/'(\[\{"os":.*?\}\])'/g)].map(match => JSON.parse(match[1]));
assert.deepEqual(matrixJSON.map(rows => rows.map(row => row.os)), [
  ['windows-latest', 'macos-latest', 'ubuntu-22.04'], ['windows-latest'], ['ubuntu-22.04'], ['windows-latest', 'ubuntu-22.04'],
]);
assert.match(workflow, /node scripts\/test-llm-security\.mjs --native-contract/);
assert.ok(workflow.indexOf('--native-contract') > workflow.indexOf('npm run desktop:runtime'));
console.log('Release hardening: locked Cargo runner, source/build/collection provenance, stale artifact rejection, immutable minimal-permission actions and bounded platform selection passed. No builds or CI runs.');
