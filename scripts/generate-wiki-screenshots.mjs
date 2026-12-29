// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { spawn } from "node:child_process";
import { mkdir, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { openSyntheticOsint, syntheticOsintCase, withCanvasGroups } from "./e2e/synthetic-osint-fixture.mjs";
import { openSyntheticDocumentation } from "./e2e/synthetic-documentation-fixture.mjs";

const root = resolve(import.meta.dirname, "..");
const outDir = resolve(root, "assets/wiki");
const port = 4391;
const baseUrl = `http://127.0.0.1:${port}`;
const VIEWPORT = { width: 1280, height: 760 };

function startServer() {
  return new Promise((resolveReady, reject) => {
    const child = spawn(process.execPath, ["serve.mjs"], {
      cwd: root,
      env: { ...process.env, PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const timer = setTimeout(() => reject(new Error(`Server start timeout: ${output}`)), 10000);
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
      if (output.includes(String(port))) {
        clearTimeout(timer);
        resolveReady(child);
      }
    });
    child.stderr.on("data", (chunk) => {
      output += chunk.toString();
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early (${code}): ${output}`));
    });
  });
}

async function measurePins(page, specs) {
  const results = [];
  for (const spec of specs) {
    const loc = page.locator(spec.selector).nth(spec.index || 0);
    let box = null;
    try {
      if ((await loc.count()) > 0 && (await loc.isVisible())) {
        box = await loc.boundingBox();
      }
    } catch {
      box = null;
    }
    if (!box || (box.width === 0 && box.height === 0)) {
      results.push({ n: spec.n, label: spec.label, x: 50, y: 50, missing: true });
      continue;
    }
    const cx = Math.min(VIEWPORT.width - 14, Math.max(14, box.x + box.width / 2 + (spec.offsetX || 0)));
    const cy = Math.min(VIEWPORT.height - 14, Math.max(14, box.y + box.height / 2 + (spec.offsetY || 0)));
    results.push({
      n: spec.n,
      label: spec.label,
      x: Math.round((cx / VIEWPORT.width) * 1000) / 10,
      y: Math.round((cy / VIEWPORT.height) * 1000) / 10,
    });
  }
  return results;
}

async function waitFrames(page, count = 4) {
  await page.evaluate(async (n) => {
    for (let i = 0; i < n; i += 1) {
      await new Promise((r) => requestAnimationFrame(r));
    }
  }, count);
}

async function capture(page, fileName, pinSpecs = []) {
  await waitFrames(page, 4);
  const fullPath = resolve(outDir, fileName);
  await page.screenshot({ path: fullPath, type: "png", animations: "disabled" });
  const pins = pinSpecs.length ? await measurePins(page, pinSpecs) : [];
  const info = await stat(fullPath);
  console.log(`${fileName}: ${Math.round(info.size / 1024)} KB`);
  return pins;
}

await mkdir(outDir, { recursive: true });
const server = await startServer();
const browser = await chromium.launch();
const measured = {};

try {
  const context = await browser.newContext({ baseURL: baseUrl, viewport: VIEWPORT, locale: "de-DE", colorScheme: "light" });
  await context.addInitScript(() => {
    localStorage.setItem("osint-berichtsbaukasten.theme.v1", "light");
    const key = "traceline.workspace-session.v1";
    if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, '{"id":"","operatorId":""}');
  });
  const page = await context.newPage();

  // Seed two synthetic cases (OSINT + Dokumentation) for rich dashboard screenshots.
  await page.goto(baseUrl);
  await page.waitForFunction(() => !document.body.inert);
  const osintCase = syntheticOsintCase();
  withCanvasGroups(osintCase);
  await page.evaluate((data) => {
    const store = window.eval("caseStore");
    const norm = window.eval("normalizeProject");
    const normalized = norm(data);
    const docDemo = norm({
      id: "syn-doku-demo",
      version: 6,
      mode: "documentationReport",
      createdAt: "2026-09-02T09:00:00.000Z",
      updatedAt: "2026-09-03T11:30:00.000Z",
      archived: false,
      onboarding: false,
      case: { caseNumber: "QA-SYN-DOKU", subject: "Anlagendokumentation (synthetisch)", date: "2026-09-02", caseOfficer: "QA Bearbeitung" },
      canvas: { coordinateVersion: 2, textScale: 1, positions: {}, groups: [], connections: [] },
      modules: [],
    });
    store.cases = [normalized, docDemo];
    window.eval("writeCaseStore")();
    window.eval("renderDashboard")();
  }, osintCase);
  await waitFrames(page, 6);

  // 01: Dashboard & Topbar
  measured["01-dashboard.png"] = await capture(page, "01-dashboard.png", [
    { n: 1, selector: ".theme-control", label: "Darstellung (System / Hell / Dunkel)" },
    { n: 2, selector: "#casesButton", label: "Vorgänge" },
    { n: 3, selector: "#newProjectButton", label: "Neuer Vorgang" },
    { n: 4, selector: "#openWikiButton", label: "? Hilfe (F1)" },
    { n: 5, selector: ".topbar-more > summary", label: "Mehr-Menü" },
    { n: 6, selector: ".topbar-actions [data-workspace-picker]", label: "Arbeitsbereich" },
  ]);

  // 02: Dashboard details, filters & case card
  measured["02-workspaces.png"] = await capture(page, "02-workspaces.png", [
    { n: 1, selector: "#manageMenu > summary", label: "Verwalten (Profile & Backups)" },
    { n: 2, selector: "#dashboardNewCaseButton", label: "+ Neuen Vorgang anlegen" },
    { n: 3, selector: "#caseSearchInput", label: "Volltextsuche (Vorgang, Karte, URL, Datei)" },
    { n: 4, selector: "#caseModeFilter", label: "Modusfilter (Alle / OSINT / Dokumentation)" },
    { n: 5, selector: "#caseSort", label: "Sortierung" },
    { n: 6, selector: ".case-views", label: "Statusfilter (Aktiv / Archiviert / Papierkorb)" },
    { n: 7, selector: ".case-card-actions [data-open-case]", index: 0, label: "Vorgang öffnen (Bearbeiten)" },
    { n: 8, selector: ".case-actions-menu > summary", index: 0, label: "Vorgangsaktionen (•••)" },
  ]);

  // 08: Settings dialog
  await page.locator(".topbar-more > summary").click();
  await page.locator("#openSettingsButton").click();
  await page.locator("#settingsOverlay").waitFor({ state: "visible" });
  measured["08-settings.png"] = await capture(page, "08-settings.png", [
    { n: 1, selector: "#textProviderSelect", label: "Textgenerierung (Regelbasiert / Lokales Modell)" },
    { n: 2, selector: "#localModelStatusBadge", label: "Modellstatus-Anzeige" },
    { n: 3, selector: "#selectLocalModelButton", label: "Modell auswählen" },
    { n: 4, selector: "#testLocalModelButton", label: "Modell testen" },
    { n: 5, selector: "#removeLocalModelButton", label: "Modell entfernen" },
    { n: 6, selector: "#documentationModelCard", label: "Dokumentationsmodell (optional)" },
  ]);
  await page.locator("#closeSettingsButton").click();
  await page.locator("#settingsOverlay").waitFor({ state: "hidden" });

  // Open a compact 5-node synthetic cluster ONLY for 03-canvas.png so cards, group & arrows fill 1280×760 crisply.
  const compactCanvas = syntheticOsintCase();
  const keepIds = new Set(["syn-complaint", "syn-offer", "syn-email", "syn-handle1"]);
  compactCanvas.id = "syn-canvas-demo";
  compactCanvas.case.caseNumber = "QA-DEMO-CANVAS";
  compactCanvas.modules = compactCanvas.modules.filter((m) => keepIds.has(m.id));
  for (const m of compactCanvas.modules) {
    m.values.canvasWidth = 280;
    if (m.id === "syn-complaint") {
      m.images = [];
      m.attachments = [];
      m.values.derivedFromId = "case-information-root";
    }
    if (m.id === "syn-offer") {
      m.images = [];
      m.attachments = [];
    }
  }
  compactCanvas.canvas.connections = [];
  compactCanvas.canvas.positions = {
    "case-information-root": { x: -430, y: -90 },
    "syn-complaint": { x: -90, y: -155 },
    "syn-offer": { x: 255, y: -155 },
    "syn-email": { x: 255, y: 120 },
    "syn-handle1": { x: -90, y: 120 },
  };
  compactCanvas.canvas.groups = [
    { id: "syn-demo-group", title: "Ausgangslage & Spuren", color: "#526c78", x: -125, y: -205, width: 700, height: 520, members: ["syn-complaint", "syn-offer", "syn-email", "syn-handle1"] },
  ];
  await page.evaluate((data) => {
    const store = window.eval("caseStore");
    const norm = window.eval("normalizeProject");
    const normalized = norm(data);
    store.cases.push(normalized);
    window.eval("writeCaseStore")();
    return window.eval("openCase('syn-canvas-demo')");
  }, compactCanvas);
  await page.locator("#caseWorkarea").waitFor({ state: "visible" });
  await page.evaluate(() => {
    if (document.body.classList.contains("case-panel-open")) document.getElementById("closeCasePanelButton")?.click();
    if (document.body.classList.contains("inspector-panel-open")) document.getElementById("closeInspectorPanelButton")?.click();
    const explorer = document.getElementById("caseExplorer");
    if (explorer && !explorer.hidden && getComputedStyle(explorer).display !== "none") {
      document.getElementById("closeExplorerButton")?.click();
    }
    window.eval("selectedModuleId=null; selectedCanvasNodeIds=new Set(); renderModules(); fitCanvasToView('instant');");
  });
  await page.locator('[data-graph-node="syn-offer"]').waitFor({ state: "visible", timeout: 10000 });
  await waitFrames(page, 6);
  const offerBox = await page.locator('[data-graph-node="syn-offer"]').boundingBox();
  console.log("03-canvas syn-offer boundingBox:", JSON.stringify(offerBox));
  if (!offerBox || offerBox.x + offerBox.width / 2 < 0 || offerBox.x + offerBox.width / 2 > VIEWPORT.width || offerBox.y + offerBox.height / 2 < 0 || offerBox.y + offerBox.height / 2 > VIEWPORT.height) {
    throw new Error(`syn-offer out of viewport: ${JSON.stringify(offerBox)}`);
  }
  measured["03-canvas.png"] = await capture(page, "03-canvas.png", [
    { n: 1, selector: "#backToCasesButton", label: "← Vorgänge" },
    { n: 2, selector: "#toggleCasePanelButton", label: "Falldaten" },
    { n: 3, selector: "#toggleInspectorPanelButton", label: "Details" },
    { n: 4, selector: ".view-switch", label: "Ansichten: Recherche-Canvas | Bericht" },
    { n: 5, selector: "#dualReportButton", label: "Bericht in eigenem Fenster öffnen" },
    { n: 6, selector: "#toggleExplorerButton", label: "Vorgangsstruktur" },
    { n: 7, selector: "#undoButton", label: "Rückgängig / Wiederholen (↶ / ↷)" },
    { n: 8, selector: "#addCanvasFilesButton", label: "Dateien ablegen" },
    { n: 9, selector: "#openCanvasFullscreenButton", label: "⛶ Vollbild öffnen" },
    { n: 10, selector: "#canvasQuickAddButton", label: "＋ Schnell hinzufügen" },
  ]);

  // Open full synthetic OSINT case directly for Inspector / Gallery / Report / Dual.
  await page.evaluate(() => window.eval("openCase('syn-osint')"));
  await page.locator("#caseWorkarea").waitFor({ state: "visible" });
  await waitFrames(page, 6);

  // 04: Inspector + Falldaten open with email entity selected
  await page.locator("#toggleCasePanelButton").click();
  await page.evaluate(() => {
    window.eval("selectedModuleId='syn-email'; selectedCanvasNodeIds=new Set(['syn-email']); renderModules(); renderInspector(); focusCanvasNode('syn-email');");
  });
  await waitFrames(page, 4);
  if (!(await page.locator("#inspector").isVisible())) {
    await page.locator("#toggleInspectorPanelButton").click();
  }
  await page.locator("#inspector").waitFor({ state: "visible" });
  await page.locator("#inspector [data-inspector-tab='data']").click();
  await waitFrames(page, 6);
  measured["04-inspector.png"] = await capture(page, "04-inspector.png", [
    { n: 1, selector: "#toggleCasePanelButton", label: "Falldaten-Seitenleiste öffnen" },
    { n: 2, selector: "#deleteModuleButton", label: "Entfernen (Zweistufen-Schutz)" },
    { n: 3, selector: ".inspector-tabs", label: "Reiter: Daten | Verknüpfung | Bericht | Belege | Canvas" },
    { n: 4, selector: "#includeSourceCheckbox", label: "Quelle im Bericht anzeigen" },
    { n: 5, selector: ".inspector-panel .wiki-context-button", label: "? Hilfe zu Details" },
    { n: 6, selector: "#closeInspectorPanelButton", label: "Details schließen (×)" },
  ]);

  // 05: Evidence Gallery (add one synthetic report-only image first so badge shows)
  await page.evaluate(async () => {
    const p = window.eval("project");
    const src = p.modules.find((m) => m.id === "syn-offer")?.images?.[0];
    if (src) {
      p.modules.push({
        id: "syn-free-note",
        type: "freeText",
        narrative: "Synthetischer freier Abschnitt mit eigenem Bild.",
        autoText: false,
        values: { includeInReport: true, reportHeading: "Ergänzende Abbildung", documentBlock: true, documentKind: "paragraph", source: "" },
        images: [{ ...src, id: "syn-report-only-img", name: "bericht-grafik.png", caption: "Nur Bericht – Beispielgrafik", reportOnly: true, includeInReport: true }],
        attachments: [],
      });
    }
    window.eval("openEvidenceGallery()");
  });
  await page.locator("#evidenceGalleryOverlay").waitFor({ state: "visible" });
  await waitFrames(page, 6);
  measured["05-evidence-gallery.png"] = await capture(page, "05-evidence-gallery.png", [
    { n: 1, selector: "#evidenceGallerySearch", label: "Suche (Dateiname, Karte, Quelle)" },
    { n: 2, selector: "#evidenceGalleryType", label: "Dateityp-Filter" },
    { n: 3, selector: "#evidenceGalleryCount", label: "Trefferzähler" },
    { n: 4, selector: "#evidenceGalleryList .evidence-tile-preview", index: 0, label: "Belegkachel (Klick: Details · Doppelklick: Vorschau)" },
    { n: 5, selector: "#evidenceGalleryDetail [data-evidence-detail-preview]", label: "Vorschau öffnen" },
    { n: 6, selector: "#evidenceGalleryDetail [data-evidence-detail-card]", label: "Zum Kärtchen / Zum Absatz" },
  ]);
  await page.locator("#closeEvidenceGalleryButton").click();
  await page.locator("#evidenceGalleryOverlay").waitFor({ state: "hidden" });

  // 06: Live Report Editor
  await page.locator("#liveReportButton").click();
  await page.locator("#previewOverlay").waitFor({ state: "visible" });
  await waitFrames(page, 6);
  // Open Outline and hover first entity heading so section-strip is visible!
  await page.locator("#documentActions button", { hasText: "Gliederung" }).click();
  await page.locator('[data-live-id="syn-offer"] h3').click();
  await waitFrames(page, 6);
  measured["06-report-editor.png"] = await capture(page, "06-report-editor.png", [
    { n: 1, selector: "#closePreviewButton", label: "‹ Zum Canvas" },
    { n: 2, selector: '#documentActions button:has-text("Gliederung")', label: "Gliederung" },
    { n: 3, selector: "#openDualReportWindow", label: "In eigenem Fenster" },
    { n: 4, selector: '#documentActions button:has-text("Einfügen")', label: "＋ Einfügen" },
    { n: 5, selector: '#documentActions button[aria-label="Formulierungsbausteine"]', label: "Bausteine" },
    { n: 6, selector: '#documentActions button:has-text("KI-Redaktion")', label: "KI-Redaktion" },
    { n: 7, selector: '#documentActions button:has-text("Exportprüfung")', label: "Exportprüfung" },
    { n: 8, selector: '#documentActions button:has-text("Änderungen")', label: "Änderungen" },
    { n: 9, selector: "#systemPrintButton", label: "PDF speichern (.pdf)" },
  ]);

  // 07: Dual-Monitor Report Popup window
  const popupPromise = page.waitForEvent("popup");
  await page.locator("#openDualReportWindow").click();
  const popup = await popupPromise;
  await popup.setViewportSize(VIEWPORT);
  await popup.locator('[data-live-id="syn-offer"]').waitFor({ state: "visible", timeout: 10000 });
  await popup.locator("#documentActions button", { hasText: "Gliederung" }).click();
  await waitFrames(popup, 6);
  measured["07-dual-monitor.png"] = await capture(popup, "07-dual-monitor.png", [
    { n: 1, selector: "#closePreviewButton", label: "Fenster schließen" },
    { n: 2, selector: ".dual-selection-sync", label: "☑ Auswahl synchronisieren" },
    { n: 3, selector: '#documentActions [data-wiki-topic="zweimonitor"]', label: "? Hilfe zum Zweimonitorbetrieb" },
    { n: 4, selector: '#documentActions button:has-text("KI-Redaktion")', label: "KI-Redaktion" },
    { n: 5, selector: "#systemPrintButton", label: "PDF speichern (.pdf)" },
    { n: 6, selector: '[data-live-id="syn-offer"] h3', label: "Live-Dokumentfläche" },
  ]);
  await popup.close();
  await waitFrames(page, 4);

  // Close report preview before switching to Documentation case (openHost may already have closed it).
  if (await page.locator("#previewOverlay").isVisible()) {
    await page.locator("#closePreviewButton").click();
    await page.locator("#previewOverlay").waitFor({ state: "hidden" });
  }

  // 09: Documentation Mode (separate context so it holds its own storage lock)
  const docContext = await browser.newContext({ baseURL: baseUrl, viewport: VIEWPORT, locale: "de-DE", colorScheme: "light" });
  await docContext.addInitScript(() => {
    localStorage.setItem("osint-berichtsbaukasten.theme.v1", "light");
    const key = "traceline.workspace-session.v1";
    if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, '{"id":"","operatorId":""}');
  });
  const docPage = await docContext.newPage();
  await openSyntheticDocumentation(docPage);
  await docPage.evaluate(() => {
    if (document.body.classList.contains("case-panel-open")) document.getElementById("closeCasePanelButton")?.click();
    const explorer = document.getElementById("caseExplorer");
    if (explorer && !explorer.hidden && getComputedStyle(explorer).display !== "none") {
      document.getElementById("closeExplorerButton")?.click();
    }
    window.eval("fitCanvasToView('instant')");
  });
  await docPage.evaluate(() => {
    window.eval("selectedModuleId='syn-dok-bank'; selectedCanvasNodeIds=new Set(['syn-dok-bank']); renderModules(); renderInspector();");
  });
  await waitFrames(docPage, 6);
  if (!(await docPage.locator("#inspector #docCardReportCheckbox").isVisible())) {
    await docPage.locator("#toggleInspectorPanelButton").click();
    await waitFrames(docPage, 4);
  }
  measured["09-documentation.png"] = await capture(docPage, "09-documentation.png", [
    { n: 1, selector: "#activeCaseMode", label: "Modus-Kennzeichnung „Dokumentation“" },
    { n: 2, selector: '[data-graph-node="syn-dok-anzeige"]', offsetY: -120, label: "Dokumentations-Kärtchen" },
    { n: 3, selector: "#docCardReportCheckbox", label: "Im Bericht ausgeben (Kärtchen)" },
    { n: 4, selector: ".inspector-tabs", label: "Reiter: Daten | Belege | Canvas" },
    { n: 5, selector: ".note-toolbar", label: "Formatierte Kärtchen-Notiz & Blöcke" },
  ]);
  await docContext.close();

  console.log("\nMEASURED_PINS_JSON");
  console.log(JSON.stringify(measured, null, 2));
} finally {
  await browser.close();
  server.kill("SIGTERM");
}
