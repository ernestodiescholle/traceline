// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { sourceIdentity, verifyBuildReceipt, verifyCollectedArtifacts, hashBytes } from './release-provenance.mjs';

const root = resolve(import.meta.dirname, "..");
const { version } = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const output = join(root, "release", version);
const hashesOnly = process.argv.includes("--hashes-only");
const platform = process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : process.platform === "linux" ? "linux" : "";
if (!platform) throw new Error("Nicht unterstützte Release-Plattform.");
const identity = await sourceIdentity(root);
// Never silently combine existing assets from an older commit or dirty source
// state merely because their package version has stayed the same.
for (const name of ['macos', 'windows', 'linux']) {
  const existing = join(output, name);
  const names = await readdir(existing).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  if (!names.length) continue;
  await verifyCollectedArtifacts(existing, identity, name, version);
}
async function checkBuildPaths(binary) {
  const bytes = await readFile(binary);
  const paths = [root, homedir(), process.env.CARGO_HOME].filter(Boolean);
  for (const path of paths.flatMap((value) => [value, value.replaceAll("\\", "/")])) {
    for (const encoding of ["utf8", "utf16le"]) {
      if (bytes.includes(Buffer.from(path, encoding))) throw new Error("Ein persönlicher oder Checkout-Buildpfad ist in der Anwendungsdatei enthalten.");
    }
  }
}
// Tauri names bundles after productName; distributed files use dashes instead of spaces.
const productName = JSON.parse(await readFile(join(root, "src-tauri/tauri.conf.json"), "utf8")).productName;
const fileStem = productName.replaceAll(" ", "-");
if (!hashesOnly) {
  const receipt = await verifyBuildReceipt(root, platform, identity);
  const destination = join(output, platform);
  await mkdir(destination, { recursive: true });
  if (platform === "macos") {
    const bundle = receipt.directory;
    const appName = `${productName}.app`;
    const app = join(bundle, "macos", appName);
    await checkBuildPaths(join(app, "Contents/MacOS/osint-berichtsbaukasten"));
    const actualVersion = execFileSync("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleShortVersionString", join(app, "Contents/Info.plist")], { encoding: "utf8" }).trim();
    if (actualVersion !== version) throw new Error("Die gebaute App hat nicht die Release-Version.");
    const expectedId = JSON.parse(await readFile(join(root, 'src-tauri/tauri.conf.json'), 'utf8')).identifier;
    const actualId = execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIdentifier', join(app, 'Contents/Info.plist')], { encoding: 'utf8' }).trim();
    if (actualId !== expectedId) throw new Error('Testvarianten dürfen nicht als Produktrelease gesammelt werden.');
    execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" });
    const dmgName = `${productName}_${version}_universal.dmg`;
    execFileSync("hdiutil", ["verify", join(bundle, "dmg", dmgName)], { stdio: "inherit" });
    await cp(join(bundle, "dmg", dmgName), join(destination, `${fileStem}_${version}_universal.dmg`));
    // ditto preserves bundle symlinks and executable permissions in the archive.
    execFileSync("ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", app, join(destination, `${fileStem}_${version}_universal.app.zip`)]);
  } else if (platform === "linux") {
    await checkBuildPaths(join(receipt.directory, '../osint-berichtsbaukasten'));
    for (const [folder, extension] of [["appimage", ".AppImage"], ["deb", ".deb"]]) {
      const directory = join(receipt.directory, folder);
      const files = (await readdir(directory)).filter((name) => name.includes(`_${version}_`) && name.endsWith(extension));
      if (files.length !== 1) throw new Error(`Genau ein aktuelles ${extension}-Artefakt erwartet.`);
      const file = join(directory, files[0]);
      if (extension === ".deb") {
        const actual = execFileSync("dpkg-deb", ["-f", file, "Version"], { encoding: "utf8" }).trim();
        if (actual !== version) throw new Error("Falsche DEB-Version.");
      } else if (!(await readFile(file)).subarray(0, 4).equals(Buffer.from([127, 69, 76, 70]))) {
        throw new Error("AppImage ist kein ELF-Artefakt.");
      }
      await cp(file, join(destination, files[0]));
    }
  } else {
    await checkBuildPaths(join(receipt.directory, '../osint-berichtsbaukasten.exe'));
    const bundle = join(receipt.directory, 'nsis');
    const name = `${productName}_${version}_x64-setup.exe`;
    const bytes = await readFile(join(bundle, name));
    if (bytes.toString("ascii", 0, 2) !== "MZ") throw new Error("Kein Windows-PE-Installer.");
    await cp(join(bundle, name), join(destination, `${fileStem}_${version}_x64-setup.exe`));
  }
  const artifacts = {};
  for (const name of (await readdir(destination)).sort()) {
    if (!/\.(dmg|zip|exe|AppImage|deb)$/.test(name)) continue;
    artifacts[name] = hashBytes(await readFile(join(destination, name)));
  }
  await writeFile(join(destination, 'BUILD_PROVENANCE.json'), JSON.stringify({ schema: 1, identity, platform, version, artifacts }, null, 2) + '\n');
}
const sums = [];
for (const name of ["macos", "windows", "linux"]) {
  const directory = join(output, name);
  const entries = await readdir(directory).catch((error) => { if (error.code === "ENOENT") return []; throw error; });
  if (!entries.length) continue;
  const provenance = JSON.parse(await readFile(join(directory, 'BUILD_PROVENANCE.json'), 'utf8'));
  for (const file of entries.sort()) {
    if (!/\.(dmg|zip|exe|AppImage|deb)$/.test(file)) continue;
    const path = join(directory, file);
    if (!(await stat(path)).isFile()) throw new Error(`Kein Artefakt: ${file}`);
    const hash = createHash("sha256").update(await readFile(path)).digest("hex");
    if (hash !== provenance.artifacts?.[file]) throw new Error(`Artefakt hat keine passende Buildprovenienz: ${name}/${file}`);
    sums.push(`${hash}  ${name}/${file}`);
  }
  if (Object.keys(provenance.artifacts || {}).some(file => !entries.includes(file))) throw new Error(`Ein dokumentiertes ${name}-Artefakt fehlt.`);
}
if (!sums.length) throw new Error("Keine fertigen Release-Artefakte vorhanden.");
await writeFile(join(output, "SHA256SUMS.txt"), `${sums.join("\n")}\n`);
console.log(sums.join("\n"));
