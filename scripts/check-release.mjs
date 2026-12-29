// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFile(resolve(root, path), "utf8");
const json = async (path) => JSON.parse(await read(path));
const pkg = await json("package.json");
const lock = await json("package-lock.json");
const config = await json("src-tauri/tauri.conf.json");
assert.equal(lock.version, pkg.version);
assert.equal(lock.packages[""].version, pkg.version);
assert.equal(config.version, pkg.version);
assert.match(await read("src-tauri/Cargo.toml"), new RegExp(`version = "${pkg.version.replaceAll(".", "\\.")}"`));
assert.ok((await read("src-tauri/Cargo.lock")).replaceAll("\r\n", "\n").includes(`name = "${pkg.name}"\nversion = "${pkg.version}"`));
assert.equal(config.productName, "TraceLine by Scholle", "Eigener Produktname: Programmordner und Deinstallationseintrag dürfen andere TraceLine-Installationen nicht überschreiben");
assert.equal(pkg.license, "GPL-3.0-or-later");
assert.equal((await read("index.html")).match(/id="aboutVersion">([^<]+)</)?.[1], pkg.version, "Version unter „Über TraceLine“");
assert.equal(config.identifier, "org.traceline.community");
assert.equal(config.build.frontendDist, "../dist");
assert.ok(!config.build.devUrl);
assert.ok(config.app.windows.every((window) => window.devtools !== true));
// Windows/WebView2: keep wry's default switches (they are replaced, not merged,
// once additionalBrowserArgs is set) and switch off the engine's own background
// networking. The app itself never contacts the network (CSP: self/ipc only).
for (const window of config.app.windows) {
  const browserArgs = String(window.additionalBrowserArgs || "").split(/\s+/u);
  assert.ok(browserArgs.includes("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection"), "WebView2-Standardschalter fehlen");
  for (const flag of ["--disable-background-networking", "--disable-component-update", "--disable-domain-reliability", "--no-pings"]) assert.ok(browserArgs.includes(flag), `WebView2-Schalter fehlt: ${flag}`);
}
assert.deepEqual(config.bundle.targets, ["app", "dmg"]);
assert.deepEqual((await json("src-tauri/tauri.linux.conf.json")).bundle.targets, ["appimage", "deb"]);
assert.deepEqual(config.bundle.windows.nsis.languages, ["German"]);
assert.deepEqual(config.bundle.windows.webviewInstallMode, { type: "offlineInstaller", silent: true }, "Windows-Installer muss WebView2 offline enthalten");
assert.deepEqual((await json("src-tauri/capabilities/default.json")).permissions, ["core:default", "dialog:default"]);
for (const path of config.bundle.icon) assert.ok((await stat(resolve(root, "src-tauri", path))).size > 0);

const sourceFiles = ["index.html", "app.js", "app-wiki.js", "app-settings.js", "app-documentation.js", "app-canvas.js", "app-overview.js", "app-report-workspace.js", "app-inspector.js", "app-storage.js", "app-workspaces.js", "app-workspace-desk.js", "app-evidence-gallery.js", "app-case-search.js", "app-investigation-evidence.js", "app-investigation-spreadsheet.js", "app-report-export.js", "app-document-editor.js", "app-dual-report.js", "styles.css", "profile-store.js", "report-text.js", "report-review.js", "investigation-report.js", "report-workspace.js", "canvas-viewport.js", "canvas-organization.js", "local-llm-provider.js", "manifest.webmanifest", "assets/app-icon.svg", "assets/wiki/01-dashboard.png", "assets/wiki/02-workspaces.png", "assets/wiki/03-canvas.png", "assets/wiki/04-inspector.png", "assets/wiki/05-evidence-gallery.png", "assets/wiki/06-report-editor.png", "assets/wiki/07-dual-monitor.png", "assets/wiki/08-settings.png", "assets/wiki/09-documentation.png", "assets/wiki/ui-dashboard-mehr.png", "assets/wiki/ui-canvas-uebersichten.png", "assets/wiki/ui-details-quelle.png", "assets/wiki/ui-beleggalerie.png", "assets/wiki/ui-exporteinstellungen.png", "assets/wiki/ui-dual-monitor.png", "assets/wiki/ui-einstellungen.png", "assets/wiki/ui-profile.png", "assets/wiki/ui-dokumentation.png", "assets/wiki/ui-html-export.png", "THIRD_PARTY_NOTICES.md", "LICENSE", "licenses/GPL-3.0.txt", "licenses/llama.cpp.txt", "licenses/nlohmann-json.txt", "licenses/mammoth.txt", "licenses/docx.txt", "licenses/html2pdf.js.txt", "licenses/pdfjs-dist.txt", "licenses/MPL-2.0.txt", "licenses/THIRD_PARTY_LICENSES.txt", "licenses/cpp-httplib.txt", "licenses/subprocess-h.txt", "licenses/dependencies.json"];
const vendorFiles = ["docx.iife.js", "mammoth.browser.min.js", "html2pdf.bundle.min.js", "html2pdf.bundle.min.js.LICENSE.txt", "pdf.mjs", "pdf.worker.mjs"].map((name) => `vendor/${name}`);
sourceFiles.push('report-pdf.js', 'note-editor.js', 'attachment-text.js', 'canvas-export.js');
vendorFiles.push(...['jspdf.umd.min.js', 'jspdf.LICENSE', 'LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf', 'LICENSE_LIBERATION'].map(name => `vendor/${name}`));
async function filesBelow(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    assert.ok(!entry.isSymbolicLink(), `Unerwarteter Symlink: ${entry.name}`);
    const relative = `${prefix}${entry.name}`;
    if (entry.isDirectory()) files.push(...await filesBelow(resolve(directory, entry.name), `${relative}/`));
    else files.push(relative);
  }
  return files;
}
assert.deepEqual((await filesBelow(resolve(root, "dist"))).sort(), [...sourceFiles, ...vendorFiles].sort());
for (const path of sourceFiles) assert.deepEqual(await readFile(resolve(root, "dist", path)), await readFile(resolve(root, path)), `Abweichung im Bundle: ${path}`);
const index = await read("index.html");
const cache = (await read("sw.js")).match(/osint-bericht-v(\d+)/)?.[1];
assert.ok(cache);
for (const match of index.matchAll(/(?:src|href)="(?:\.\/)?[^"?]+\?v=(\d+)"/g)) assert.equal(match[1], cache);
for (const path of ["app-dual-report.js", "index.html", "app.js", "styles.css", "local-llm-provider.js", "src-tauri/tauri.conf.json"]) {
  assert.doesNotMatch(await read(path), /\/Users\/|C:\\\\Users\\\\|\/home\/[^/]+\//, `Entwicklerpfad: ${path}`);
}
// Check the existing documentation, including historical notes, without rewriting it.
const docs = ["README.md", "CONTRIBUTING.md", "SECURITY.md", "THIRD_PARTY_NOTICES.md", ...(await readdir(resolve(root, "docs"))).filter((name) => name.endsWith(".md")).map((name) => `docs/${name}`)];
let links = 0;
for (const doc of docs) {
  for (const match of (await read(doc)).matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = match[1].replace(/^<|>$/g, "").split("#")[0];
    if (!target || /^[a-z]+:/i.test(target)) continue;
    await stat(resolve(root, dirname(doc), decodeURIComponent(target)));
    links++;
  }
}
console.log(`Release ${pkg.version}: Versionen, Tauri-Konfiguration, Icons, ${sourceFiles.length + vendorFiles.length} Bundle-Dateien, ${links} lokale Dokumentationslinks geprüft.`);
