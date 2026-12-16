// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//
// Builds licenses/THIRD_PARTY_LICENSES.txt: the full license texts and
// copyright notices of every component that ends up in a desktop package.
//   node scripts/build-third-party-licenses.mjs          write the file
//   node scripts/build-third-party-licenses.mjs --check  fail if it is stale
// Needs the Rust toolchain and the crate sources (cargo fetch --locked); it
// runs offline and never contacts the network itself.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "licenses/THIRD_PARTY_LICENSES.txt");
const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n").trim();

// Desktop targets of the published packages; the union is listed, so one file
// covers macOS, Windows and Linux.
const TARGETS = ["aarch64-apple-darwin", "x86_64-apple-darwin", "x86_64-pc-windows-msvc", "x86_64-unknown-linux-gnu"];
// JavaScript libraries copied into vendor/ (see scripts/build-desktop-assets.mjs).
const VENDOR_ROOTS = ["jspdf", "html2pdf.js", "docx", "mammoth", "pdfjs-dist"];
const LICENSE_FILE = /^(licen[cs]e|copying|notice|copyright|unlicense)([-._].*)?$/iu;

const MIT = (holders) => `MIT License

Copyright (c) ${holders}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const BSD3 = (holders) => `BSD 3-Clause License

Copyright (c) ${holders}

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

const BSD2 = (holders) => `BSD 2-Clause License

Copyright (c) ${holders}

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

const ZLIB_NSIS = `zlib/libpng License

Copyright (C) 1999-2025 Nullsoft and Contributors

This software is provided 'as-is', without any express or implied
warranty. In no event will the authors be held liable for any damages
arising from the use of this software.

Permission is granted to anyone to use this software for any purpose,
including commercial applications, and to alter it and redistribute it
freely, subject to the following restrictions:

1. The origin of this software must not be misrepresented; you must not
   claim that you wrote the original software. If you use this software
   in a product, an acknowledgment in the product documentation would be
   appreciated but is not required.
2. Altered source versions must be plainly marked as such, and must not be
   misrepresented as being the original software.
3. This notice may not be removed or altered from any source distribution.`;

// --- Rust -------------------------------------------------------------------
const tauriDir = resolve(root, "src-tauri");
const lock = read(resolve(tauriDir, "Cargo.lock"));
const localCrates = new Set([...lock.matchAll(/\[\[package\]\]\nname = "([^"]+)"\nversion = "[^"]+"\n(?!source)/gu)].map((match) => match[1]));
const crates = new Map();
for (const target of TARGETS) {
  const tree = execFileSync("cargo", ["tree", "--offline", "--locked", "-e", "normal", "--target", target, "--prefix", "none", "--format", "{p}"], { cwd: tauriDir, encoding: "utf8" });
  for (const line of tree.split("\n")) {
    const match = line.match(/^(\S+) v(\S+)/u);
    if (match && !localCrates.has(match[1])) crates.set(`${match[1]} ${match[2]}`, { name: match[1], version: match[2] });
  }
}
// Cargo resolves proc-macro dependencies for the build host. Include the
// macOS tauri-utils Swift bridge in the shared notices even on Windows.
const swift = lock.split("[[package]]").find(block => /^\s*name = "swift-rs"$/mu.test(block));
assert.ok(swift, "Swift-Abhängigkeiten für die Lizenzliste prüfen");
const swiftVersion = swift.match(/^version = "([^"]+)"$/mu)?.[1];
const base64Version = swift.match(/^\s*"base64 ([^"]+)",$/mu)?.[1];
assert.ok(swiftVersion && base64Version, "Swift-Abhängigkeiten in Cargo.lock prüfen");
for (const [name, version] of [["swift-rs", swiftVersion], ["base64", base64Version]]) {
  crates.set(`${name} ${version}`, { name, version });
}
assert.ok(crates.size > 200, "cargo tree lieferte zu wenige Pakete");
const registries = (() => {
  const base = join(process.env.CARGO_HOME || join(homedir(), ".cargo"), "registry", "src");
  return existsSync(base) ? readdirSync(base).map((name) => join(base, name)) : [];
})();
const tomlString = (toml, key) => toml.match(new RegExp(`^${key} = "((?:[^"\\\\]|\\\\.)*)"`, "mu"))?.[1];
const tomlAuthors = (toml) => [...(toml.match(/^authors = \[([\s\S]*?)\]/mu)?.[1] || "").matchAll(/"((?:[^"\\]|\\.)*)"/gu)].map((match) => match[1]);

function crateNotice({ name, version }) {
  const directory = registries.map((registry) => join(registry, `${name}-${version}`)).find((path) => existsSync(path));
  assert.ok(directory, `Quelle fehlt für ${name} ${version} – vorher \`cargo fetch --locked\` ausführen`);
  const toml = read(join(directory, "Cargo.toml"));
  const license = tomlString(toml, "license") || "siehe Lizenzdatei";
  const files = new Set(readdirSync(directory).filter((file) => LICENSE_FILE.test(file) && statSync(join(directory, file)).isFile()));
  const licenseFile = tomlString(toml, "license-file");
  if (licenseFile && existsSync(join(directory, licenseFile))) files.add(licenseFile);
  let texts = [...files].sort().map((file) => read(join(directory, file)));
  if (!texts.length) {
    // The crate ships no license file: use the standard text of the declared
    // license with the authors named in its manifest.
    const authors = tomlAuthors(toml).map((author) => author.replace(/\s*<[^>]*>/gu, "")).join(", ") || `the ${name} authors`;
    if (/\bMIT\b/u.test(license)) texts = [MIT(authors)];
    else if (/BSD-3-Clause/u.test(license)) texts = [BSD3(authors)];
    else if (/BSD-2-Clause/u.test(license)) texts = [BSD2(authors)];
    else if (/MPL-2\.0/u.test(license)) texts = [`Copyright: ${authors}\n\n${read(resolve(root, "licenses/MPL-2.0.txt"))}`];
    else assert.fail(`Keine Lizenzdatei und kein Standardtext für ${name} ${version} (${license})`);
  }
  return { label: `${name} ${version}`, license, text: texts.join("\n\n----\n\n") };
}

// --- JavaScript ---------------------------------------------------------------
const packageLock = JSON.parse(read(resolve(root, "package-lock.json")));
function resolvePackage(from, name) {
  // Node resolution inside package-lock: nearest node_modules upwards.
  const parts = from ? from.split("/node_modules/") : [];
  for (let index = parts.length; index >= 0; index--) {
    const base = parts.slice(0, index).join("/node_modules/");
    const key = base ? `${base}/node_modules/${name}` : `node_modules/${name}`;
    if (packageLock.packages[key]) return key;
  }
  assert.fail(`Paket ${name} nicht im package-lock.json`);
}
const npmPackages = new Map();
const pending = VENDOR_ROOTS.map((name) => resolvePackage("", name));
while (pending.length) {
  const key = pending.pop();
  if (npmPackages.has(key)) continue;
  const entry = packageLock.packages[key];
  npmPackages.set(key, entry);
  for (const dependency of Object.keys(entry.dependencies || {})) pending.push(resolvePackage(key, dependency));
}
function npmNotice(key) {
  const entry = npmPackages.get(key);
  const name = key.split("node_modules/").at(-1);
  const directory = resolve(root, key);
  const files = readdirSync(directory).filter((file) => LICENSE_FILE.test(file) && statSync(join(directory, file)).isFile()).sort();
  let texts = files.map((file) => read(join(directory, file)));
  if (!texts.length) {
    const manifest = JSON.parse(read(join(directory, "package.json")));
    const author = typeof manifest.author === "string" ? manifest.author : manifest.author?.name;
    const holder = (author || `the ${name} authors`).replace(/\s*[<(][^>)]*[>)]/gu, "");
    if (/\bMIT\b/u.test(entry.license || "")) texts = [MIT(holder)];
    else if (/BSD-2-Clause/u.test(entry.license || "")) texts = [BSD2(holder)];
    else if (/BSD-3-Clause/u.test(entry.license || "")) texts = [BSD3(holder)];
    else assert.fail(`Keine Lizenzdatei für npm-Paket ${name} (${entry.license})`);
  }
  return { label: `${name} ${entry.version}`, license: entry.license || "siehe Lizenzdatei", text: texts.join("\n\n----\n\n") };
}

// --- Output ---------------------------------------------------------------------
function section(title, intro, notices) {
  const groups = new Map();
  for (const notice of notices.sort((a, b) => a.label.localeCompare(b.label, "en"))) {
    const hash = createHash("sha256").update(notice.text).digest("hex");
    if (!groups.has(hash)) groups.set(hash, { text: notice.text, labels: [] });
    groups.get(hash).labels.push(notice.label);
  }
  const list = notices.map((notice) => `  ${notice.label} (${notice.license})`).join("\n");
  const texts = [...groups.values()].map((group) => `--- Gilt für: ${group.labels.join(", ")}\n\n${group.text}`).join("\n\n");
  return `${"=".repeat(78)}\n${title}\n${"=".repeat(78)}\n\n${intro}\n\n${list}\n\n${texts}`;
}

const rustDoc = execFileSync("rustc", ["--print", "sysroot"], { encoding: "utf8" }).trim();
const rustLicenses = join(rustDoc, "share", "doc", "rust", "licenses");
const rustStd = ["MIT.txt", "Apache-2.0.txt", "Unicode-3.0.txt"].filter((file) => existsSync(join(rustLicenses, file)));
assert.equal(rustStd.length, 3, "Lizenztexte der Rust-Standardbibliothek fehlen in der Toolchain");

const parts = [
  `TraceLine by Scholle – Lizenzen der Komponenten von Drittanbietern

TraceLine selbst steht unter der GNU General Public License, Version 3 oder
(nach Wahl) jeder späteren Version, siehe LICENSE.
Copyright (C) 2026 Ernst Schollenberger

Diese Datei wird mit scripts/build-third-party-licenses.mjs aus den
Lockdateien erzeugt. Sie enthält die Komponenten aller Desktop-Pakete
(macOS, Windows, Linux); ein einzelnes Paket enthält nur einen Teil davon.
Bei Paketen mit Wahl zwischen mehreren Lizenzen nutzt TraceLine die
MIT-Lizenz, sonst die erstgenannte mit der GPL vereinbare Lizenz.`,
  section("Rust-Pakete der Desktop-App", `Quellen: https://crates.io/crates/<name>/<version>. Für die MPL-2.0-Pakete
(cssparser, cssparser-macros, dtoa-short, option-ext, selectors) ist der
unveränderte Quellcode dort erhältlich.`, [...crates.values()].map(crateNotice)),
  section("Rust-Standardbibliothek", "Statisch eingebunden. Copyright (c) The Rust Project Contributors.", rustStd.map((file) => ({ label: `Rust ${file.replace(".txt", "")}`, license: file.replace(".txt", ""), text: read(join(rustLicenses, file)) }))),
  section("JavaScript-Bibliotheken in vendor/", "Unverändert aus den npm-Paketen übernommen, einschließlich der darin gebündelten Pakete.", [...npmPackages.keys()].map(npmNotice)),
  section("Schrift", "Liberation Sans, aus pdfjs-dist/standard_fonts.", [{ label: "Liberation Sans", license: "OFL-1.1", text: read(resolve(root, "node_modules/pdfjs-dist/standard_fonts/LICENSE_LIBERATION")) }]),
  section("Lokaler Sprachmodell-Worker (native/llm-worker)", "Gebaut aus llama.cpp b10516 (Commit b95502ba9aa0eb73a2f4fc8878d7fbe6a847a0b9), https://github.com/ggml-org/llama.cpp.", [
    { label: "llama.cpp / ggml b10516", license: "MIT", text: read(resolve(root, "licenses/llama.cpp.txt")) },
    { label: "nlohmann/json 3.12.0", license: "MIT", text: read(resolve(root, "licenses/nlohmann-json.txt")) },
    { label: "cpp-httplib (llama.cpp vendor)", license: "MIT", text: read(resolve(root, "licenses/cpp-httplib.txt")) },
    { label: "subprocess.h (llama.cpp vendor)", license: "Unlicense", text: read(resolve(root, "licenses/subprocess-h.txt")) },
  ]),
  section("Windows-Installer", `Der Installer wird mit NSIS erstellt. Er enthält außerdem den Offline-Installer
der Microsoft Edge WebView2 Runtime; für diesen gelten die Lizenzbedingungen von
Microsoft: https://developer.microsoft.com/microsoft-edge/webview2/`, [{ label: "NSIS (Nullsoft Scriptable Install System)", license: "Zlib", text: ZLIB_NSIS }]),
];
const content = `${parts.join("\n\n\n")}\n`;

if (process.argv.includes("--check")) {
  assert.ok(existsSync(output), "licenses/THIRD_PARTY_LICENSES.txt fehlt");
  assert.equal(readFileSync(output, "utf8").replaceAll("\r\n", "\n"), content, "licenses/THIRD_PARTY_LICENSES.txt ist veraltet – Skript ohne --check ausführen");
  console.log(`Drittanbieter-Lizenzen aktuell: ${crates.size} Rust-Pakete, ${npmPackages.size} npm-Pakete.`);
} else {
  writeFileSync(output, content);
  console.log(`licenses/THIRD_PARTY_LICENSES.txt geschrieben: ${crates.size} Rust-Pakete, ${npmPackages.size} npm-Pakete, ${(content.length / 1024).toFixed(0)} KiB.`);
}
