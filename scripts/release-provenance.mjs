// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstat, readFile, readdir, readlink } from 'node:fs/promises';
import path from 'node:path';

export const hashBytes = bytes => createHash('sha256').update(bytes).digest('hex');
export const releasePlatform = value => ({ darwin: 'macos', win32: 'windows', linux: 'linux' })[value];

export function lockedBuildArgs(args) {
  if (args.includes('--debug') || args.some(arg => arg === '--runner' || arg.startsWith('--runner=') || arg === '-r')) {
    throw new Error('Releasebuilds benötigen den unveränderten Cargo-Produktionsrunner.');
  }
  const split = args.indexOf('--');
  const tauri = split < 0 ? args : args.slice(0, split);
  const cargo = split < 0 ? [] : args.slice(split + 1);
  if (cargo.some(arg => arg === '--profile' || arg.startsWith('--profile=') || arg === '--manifest-path' || arg.startsWith('--manifest-path='))) {
    throw new Error('Releaseprofil und Cargo-Manifest dürfen nicht umgeleitet werden.');
  }
  return [...tauri, '--', ...cargo, ...(cargo.includes('--locked') ? [] : ['--locked'])];
}

export async function sourceIdentity(root) {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  // Include new source files but no ignored artifacts, models or app data.
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const input = [];
  for (const name of [...new Set(files)].sort()) {
    if (!/^(?:[^/]+\.(?:js|json|html|css)|src-tauri\/(?:Cargo\.(?:toml|lock)|build\.rs|src\/|crates\/|capabilities\/|tauri.*\.json)|native\/|scripts\/|assets\/|vendor\/|licenses\/|LICENSE$|THIRD_PARTY_NOTICES\.md$)/.test(name)) continue;
    const file = path.join(root, name), info = await lstat(file);
    if (!info.isFile()) throw new Error(`Releasequelle ist keine reguläre Datei: ${name}`);
    input.push([name, hashBytes(await readFile(file))]);
  }
  return { commit: head, sourceSha256: hashBytes(JSON.stringify(input)) };
}

export function sameIdentity(a, b) {
  return !!a && !!b && /^[a-f0-9]{40}$/.test(a.commit) && /^[a-f0-9]{64}$/.test(a.sourceSha256)
    && a.commit === b.commit && a.sourceSha256 === b.sourceSha256;
}

export async function payloadHashes(directory, prefix = '') {
  const records = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = `${prefix}${entry.name}`, file = path.join(directory, entry.name);
    // Tauri AppImage staging and macOS frameworks may contain legitimate links.
    // Record the link itself, never traverse it into an external filesystem.
    if (entry.isSymbolicLink()) records.push([relative, 'symlink', await readlink(file)]);
    else if (entry.isDirectory()) records.push(...await payloadHashes(file, `${relative}/`));
    else if (entry.isFile()) records.push([relative, hashBytes(await readFile(file))]);
    else throw new Error('Buildpayload enthält einen unerwarteten Dateityp.');
  }
  return records;
}

export function buildReceiptPath(root, platform) {
  return path.join(root, 'src-tauri', 'target', `.osint-release-${platform}.json`);
}

export function targetDirectory(root, environment = process.env) {
  // Cargo resolves a relative CARGO_TARGET_DIR against its manifest directory.
  return environment.CARGO_TARGET_DIR ? path.resolve(root, 'src-tauri', environment.CARGO_TARGET_DIR) : path.join(root, 'src-tauri', 'target');
}

export function bundleDirectory(root, args, platform, target = targetDirectory(root)) {
  const index = args.indexOf('--target');
  const architecture = index >= 0 ? args[index + 1] : args.find(arg => arg.startsWith('--target='))?.slice(9);
  if (architecture && !/^[a-zA-Z0-9_-]+$/.test(architecture)) throw new Error('Ungültiges Releaseziel.');
  if (platform === 'macos' && architecture !== 'universal-apple-darwin') return null; // local native app build, not a release collection
  if (!path.isAbsolute(target) || path.parse(target).root === target) throw new Error('Ungültiges Cargo-Zielverzeichnis.');
  return path.join(target, ...(architecture ? [architecture] : []), 'release', 'bundle');
}

export async function verifyBuildReceipt(root, platform, identity) {
  const receipt = JSON.parse(await readFile(buildReceiptPath(root, platform), 'utf8'));
  if (receipt.schema !== 1 || receipt.platform !== platform || !sameIdentity(receipt.identity, identity)) throw new Error('Kein erfolgreicher Releasebuild dieses Quellstands nachgewiesen. Neu bauen, keine Altartefakte sammeln.');
  const bundlesIndex = receipt.args.indexOf('--bundles');
  const bundles = (bundlesIndex >= 0 ? receipt.args[bundlesIndex + 1] : receipt.args.find(arg => arg.startsWith('--bundles='))?.slice(10) || '').split(',');
  const expected = platform === 'macos' ? ['app', 'dmg'] : platform === 'windows' ? ['nsis'] : ['appimage', 'deb'];
  if (receipt.args.includes('--no-bundle') || !expected.every(bundle => bundles.includes(bundle))) throw new Error('Alle zu sammelnden Bundlearten müssen in demselben Releasebuild ausdrücklich erzeugt worden sein.');
  const directory = bundleDirectory(root, receipt.args, platform, receipt.targetDirectory);
  if (!directory || JSON.stringify(await payloadHashes(directory)) !== JSON.stringify(receipt.payload)) throw new Error('Buildpayload weicht vom erfolgreichen Releasebuild ab.');
  return { ...receipt, directory };
}

export async function verifyCollectedArtifacts(directory, identity, platform, version) {
  const entries = await readdir(directory, { withFileTypes: true });
  if (entries.some(entry => !entry.isFile())) throw new Error('Releaseverzeichnis enthält unerwartete Dateitypen.');
  const manifest = JSON.parse(await readFile(path.join(directory, 'BUILD_PROVENANCE.json'), 'utf8'));
  if (manifest.schema !== 1 || !sameIdentity(manifest.identity, identity) || manifest.platform !== platform || manifest.version !== version) throw new Error('Vorhandene Artefakte stammen nicht aus diesem Quellstand. Historischen Releaseordner separat erhalten.');
  const artifacts = entries.map(entry => entry.name).filter(name => name !== 'BUILD_PROVENANCE.json').sort();
  if (!artifacts.length || artifacts.some(name => !/\.(dmg|zip|exe|AppImage|deb)$/.test(name)) || JSON.stringify(artifacts) !== JSON.stringify(Object.keys(manifest.artifacts || {}).sort())) throw new Error('Release-Dateiliste stimmt nicht mit der Buildprovenienz überein.');
  for (const name of artifacts) if (hashBytes(await readFile(path.join(directory, name))) !== manifest.artifacts[name]) throw new Error('Releaseartefakt weicht von seiner Buildprovenienz ab.');
  return manifest;
}
