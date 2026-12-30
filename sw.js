// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
const CACHE_NAME = "osint-bericht-v323";
const ASSETS = ["./","./index.html","./styles.css?v=323","./profile-store.js?v=323","./report-text.js?v=323","./report-review.js?v=323","./investigation-report.js?v=323","./canvas-viewport.js?v=323","./local-llm-provider.js?v=323","./report-workspace.js?v=323","./app-settings.js?v=323","./app-documentation.js?v=323","./app-investigation-spreadsheet.js?v=323","./app-investigation-evidence.js?v=323","./app-canvas.js?v=323","./app-overview.js?v=323","./app-report-workspace.js?v=323","./app-inspector.js?v=323","./app-storage.js?v=323","./app-workspaces.js?v=323","./app-workspace-desk.js?v=323","./app-evidence-gallery.js?v=323","./app-case-search.js?v=323","./app-report-export.js?v=323","./app-document-editor.js?v=323","./app-dual-report.js?v=323","./app-wiki.js?v=323","./app.js?v=323","./vendor/docx.iife.js","./vendor/mammoth.browser.min.js","./vendor/html2pdf.bundle.min.js","./vendor/html2pdf.bundle.min.js.LICENSE.txt","./vendor/pdf.mjs","./vendor/pdf.worker.mjs","./assets/app-icon.svg",];

const CURRENT_ASSETS = [...ASSETS, "./canvas-organization.js?v=323"];

CURRENT_ASSETS.push("./canvas-export.js?v=323", "./attachment-text.js?v=323", "./note-editor.js?v=323", './report-pdf.js?v=323', './assets/wiki/01-dashboard.png', './assets/wiki/02-workspaces.png', './assets/wiki/03-canvas.png', './assets/wiki/04-inspector.png', './assets/wiki/05-evidence-gallery.png', './assets/wiki/06-report-editor.png', './assets/wiki/07-dual-monitor.png', './assets/wiki/08-settings.png', './assets/wiki/09-documentation.png', './assets/wiki/ui-dashboard-mehr.png', './assets/wiki/ui-canvas-uebersichten.png', './assets/wiki/ui-details-quelle.png', './assets/wiki/ui-beleggalerie.png', './assets/wiki/ui-exporteinstellungen.png', './assets/wiki/ui-dual-monitor.png', './assets/wiki/ui-einstellungen.png', './assets/wiki/ui-profile.png', './assets/wiki/ui-dokumentation.png', './assets/wiki/ui-html-export.png', './vendor/jspdf.umd.min.js', './vendor/jspdf.LICENSE', './vendor/LiberationSans-Regular.ttf', './vendor/LiberationSans-Bold.ttf', './vendor/LICENSE_LIBERATION', './LICENSE', './THIRD_PARTY_NOTICES.md', './licenses/THIRD_PARTY_LICENSES.txt');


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
