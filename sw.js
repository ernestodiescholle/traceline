// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
const CACHE_NAME = "osint-bericht-v319";
const ASSETS = ["./","./index.html","./styles.css?v=319","./profile-store.js?v=319","./report-text.js?v=319","./report-review.js?v=319","./investigation-report.js?v=319","./canvas-viewport.js?v=319","./local-llm-provider.js?v=319","./report-workspace.js?v=319","./app-settings.js?v=319","./app-documentation.js?v=319","./app-investigation-spreadsheet.js?v=319","./app-investigation-evidence.js?v=319","./app-canvas.js?v=319","./app-overview.js?v=319","./app-report-workspace.js?v=319","./app-inspector.js?v=319","./app-storage.js?v=319","./app-workspaces.js?v=319","./app-workspace-desk.js?v=319","./app-evidence-gallery.js?v=319","./app-case-search.js?v=319","./app-report-export.js?v=319","./app-document-editor.js?v=319","./app-dual-report.js?v=319","./app-wiki.js?v=319","./app.js?v=319","./vendor/docx.iife.js","./vendor/mammoth.browser.min.js","./vendor/html2pdf.bundle.min.js","./vendor/html2pdf.bundle.min.js.LICENSE.txt","./vendor/pdf.mjs","./vendor/pdf.worker.mjs","./assets/app-icon.svg",];

const CURRENT_ASSETS = [...ASSETS, "./canvas-organization.js?v=319"];

CURRENT_ASSETS.push("./canvas-export.js?v=319", "./attachment-text.js?v=319", "./note-editor.js?v=319", './report-pdf.js?v=319', './assets/wiki/01-dashboard.png', './assets/wiki/02-workspaces.png', './assets/wiki/03-canvas.png', './assets/wiki/04-inspector.png', './assets/wiki/05-evidence-gallery.png', './assets/wiki/06-report-editor.png', './assets/wiki/07-dual-monitor.png', './assets/wiki/08-settings.png', './assets/wiki/09-documentation.png', './vendor/jspdf.umd.min.js', './vendor/jspdf.LICENSE', './vendor/LiberationSans-Regular.ttf', './vendor/LiberationSans-Bold.ttf', './vendor/LICENSE_LIBERATION', './LICENSE', './THIRD_PARTY_NOTICES.md', './licenses/THIRD_PARTY_LICENSES.txt');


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
