// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { lockedBuildArgs, releasePlatform, sourceIdentity, sameIdentity, payloadHashes, bundleDirectory, buildReceiptPath, targetDirectory } from './release-provenance.mjs';

const root = resolve(import.meta.dirname, "..");
const args = lockedBuildArgs(process.argv.slice(2));
const platform = releasePlatform(process.platform);
if (!platform) throw new Error('Nicht unterstützte Release-Plattform.');
// The bundled frontend is dist/: regenerate it from the sources and verify it,
// so a release can never ship an older interface (happened with test build v191).
for (const script of ["scripts/build-desktop-assets.mjs", "scripts/check-release.mjs"]) {
  const step = spawnSync(process.execPath, [resolve(root, script)], { cwd: root, stdio: "inherit" });
  if (step.error) throw step.error;
  if (step.status !== 0) throw new Error(`${script} fehlgeschlagen – kein Release-Build.`);
}
const identity = await sourceIdentity(root);
const cargoTarget = targetDirectory(root);
const receipt = buildReceiptPath(root, platform);
await mkdir(resolve(root, 'src-tauri/target'), { recursive: true });
// Invalidate old successful receipts even if this invocation subsequently fails.
await writeFile(receipt, JSON.stringify({ schema: 1, state: 'building', identity }) + '\n');
const inherited = process.env.CARGO_ENCODED_RUSTFLAGS !== undefined
  ? process.env.CARGO_ENCODED_RUSTFLAGS.split("\x1f").filter(Boolean)
  : (process.env.RUSTFLAGS || "").split(/\s+/).filter(Boolean);
// Encoded flags preserve spaces in checkout/user paths on macOS and Windows.
const flags = [...inherited,
  `--remap-path-prefix=${homedir()}=/build-user`,
  `--remap-path-prefix=${process.env.CARGO_HOME || resolve(homedir(), ".cargo")}=/cargo`,
  `--remap-path-prefix=${root}=/source/osint-berichtsbaukasten`,
];
const result = spawnSync(process.execPath, [resolve(root, "node_modules/@tauri-apps/cli/tauri.js"), "build", ...args], {
  cwd: root, stdio: "inherit",
  env: { ...process.env, CARGO_TARGET_DIR: cargoTarget, CARGO_ENCODED_RUSTFLAGS: flags.join("\x1f") },
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
if (!sameIdentity(identity, await sourceIdentity(root))) throw new Error('Quellen während des Builds verändert. Kein Release-Nachweis erstellt.');
const bundle = bundleDirectory(root, args, platform, cargoTarget);
if (bundle) await writeFile(receipt, JSON.stringify({ schema: 1, platform, identity, args, targetDirectory: cargoTarget, payload: await payloadHashes(bundle) }, null, 2) + '\n');
