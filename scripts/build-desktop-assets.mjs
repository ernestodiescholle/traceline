// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { cp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "dist");
const files = ["index.html", "app.js", "app-wiki.js", "app-settings.js", "app-documentation.js", "app-investigation-evidence.js", "app-investigation-spreadsheet.js", "app-canvas.js", "app-overview.js", "app-report-workspace.js", "app-inspector.js", "app-storage.js", "app-workspaces.js", "app-workspace-desk.js", "app-evidence-gallery.js", "app-case-search.js", "app-report-export.js", "app-document-editor.js", "app-dual-report.js", "note-editor.js", "attachment-text.js", "profile-store.js", "report-text.js", "report-review.js", "investigation-report.js", "report-workspace.js", "report-pdf.js", "canvas-viewport.js", "canvas-organization.js", "canvas-export.js", "local-llm-provider.js", "styles.css", "manifest.webmanifest", "assets/app-icon.svg", "assets/wiki/01-dashboard.png", "assets/wiki/02-workspaces.png", "assets/wiki/03-canvas.png", "assets/wiki/04-inspector.png", "assets/wiki/05-evidence-gallery.png", "assets/wiki/06-report-editor.png", "assets/wiki/07-dual-monitor.png", "assets/wiki/08-settings.png", "assets/wiki/09-documentation.png", "assets/wiki/ui-dashboard-mehr.png", "assets/wiki/ui-canvas-uebersichten.png", "assets/wiki/ui-details-quelle.png", "assets/wiki/ui-beleggalerie.png", "assets/wiki/ui-exporteinstellungen.png", "assets/wiki/ui-dual-monitor.png", "assets/wiki/ui-einstellungen.png", "assets/wiki/ui-profile.png", "assets/wiki/ui-dokumentation.png", "assets/wiki/ui-html-export.png", "THIRD_PARTY_NOTICES.md", "LICENSE", "licenses/GPL-3.0.txt", "licenses/llama.cpp.txt", "licenses/nlohmann-json.txt", "licenses/mammoth.txt", "licenses/docx.txt", "licenses/html2pdf.js.txt", "licenses/pdfjs-dist.txt", "licenses/MPL-2.0.txt", "licenses/THIRD_PARTY_LICENSES.txt", "licenses/cpp-httplib.txt", "licenses/subprocess-h.txt", "licenses/dependencies.json"];

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await Promise.all(files.map((file) => cp(resolve(root, file), resolve(output, file))));
// Package only reviewed product assets, never arbitrary files placed in assets/.
await mkdir(resolve(output, "vendor"), { recursive: true });
await cp(resolve(root, 'node_modules/jspdf/dist/jspdf.umd.min.js'), resolve(output, 'vendor/jspdf.umd.min.js'));
await cp(resolve(root, 'node_modules/jspdf/LICENSE'), resolve(output, 'vendor/jspdf.LICENSE'));
for (const name of ['LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf', 'LICENSE_LIBERATION']) await cp(resolve(root, 'node_modules/pdfjs-dist/standard_fonts', name), resolve(output, 'vendor', name));
await cp(resolve(root, "node_modules", "docx", "dist", "index.iife.js"), resolve(output, "vendor", "docx.iife.js"));
await cp(resolve(root, "node_modules", "mammoth", "mammoth.browser.min.js"), resolve(output, "vendor", "mammoth.browser.min.js"));
await cp(resolve(root, "node_modules", "html2pdf.js", "dist", "html2pdf.bundle.min.js"), resolve(output, "vendor", "html2pdf.bundle.min.js"));
await cp(resolve(root, "node_modules", "html2pdf.js", "dist", "html2pdf.bundle.min.js.LICENSE.txt"), resolve(output, "vendor", "html2pdf.bundle.min.js.LICENSE.txt"));
await cp(resolve(root, "node_modules", "pdfjs-dist", "build", "pdf.mjs"), resolve(output, "vendor", "pdf.mjs"));
await cp(resolve(root, "node_modules", "pdfjs-dist", "build", "pdf.worker.mjs"), resolve(output, "vendor", "pdf.worker.mjs"));

console.log(`Desktop-Dateien erstellt: ${output}`);
