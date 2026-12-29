// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
const CACHE_NAME = "osint-bericht-v318";
const ASSETS = ["./","./index.html","./styles.css?v=318","./profile-store.js?v=318","./report-text.js?v=318","./report-review.js?v=318","./investigation-report.js?v=318","./canvas-viewport.js?v=318","./local-llm-provider.js?v=318","./report-workspace.js?v=318","./app-settings.js?v=318","./app-documentation.js?v=318","./app-investigation-spreadsheet.js?v=318","./app-investigation-evidence.js?v=318","./app-canvas.js?v=318","./app-overview.js?v=318","./app-report-workspace.js?v=318","./app-inspector.js?v=318","./app-storage.js?v=318","./app-workspaces.js?v=318","./app-workspace-desk.js?v=318","./app-evidence-gallery.js?v=318","./app-case-search.js?v=318","./app-report-export.js?v=318","./app-document-editor.js?v=318","./app-dual-report.js?v=318","./app.js?v=318","./vendor/docx.iife.js","./vendor/mammoth.browser.min.js","./vendor/html2pdf.bundle.min.js","./vendor/html2pdf.bundle.min.js.LICENSE.txt","./vendor/pdf.mjs","./vendor/pdf.worker.mjs","./assets/app-icon.svg",];

const CURRENT_ASSETS = [...ASSETS, "./canvas-organization.js?v=318"];

CURRENT_ASSETS.push("./canvas-export.js?v=318", "./attachment-text.js?v=318", "./note-editor.js?v=318", './report-pdf.js?v=318', './vendor/jspdf.umd.min.js', './vendor/jspdf.LICENSE', './vendor/LiberationSans-Regular.ttf', './vendor/LiberationSans-Bold.ttf', './vendor/LICENSE_LIBERATION', './LICENSE', './THIRD_PARTY_NOTICES.md', './licenses/THIRD_PARTY_LICENSES.txt');


self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(CURRENT_ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request).catch(() => caches.match("./index.html")));
    return;
  }
  event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)));
});
