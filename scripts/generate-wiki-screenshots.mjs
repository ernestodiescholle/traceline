// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// Render illustrated walkthroughs and focused real UI screenshots in an isolated offline session.
// Synthetic test data only; no real cases, profiles, or external network access.
import http from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium } from "@playwright/test";
import { syntheticOsintCase, withCanvasGroups } from "./e2e/synthetic-osint-fixture.mjs";

const root = resolve(import.meta.dirname, "..");
const outDir = resolve(root, "assets/wiki");
await mkdir(outDir, { recursive: true });

// 1) Workflow SVG diagrams (01..09) driven directly from app-wiki.js.
const wikiCode = await readFile(resolve(root, "app-wiki.js"), "utf8");
const figures = Array.from(
  wikiCode.matchAll(/src: "(assets\/wiki\/[\w-]+\.png)",\s*caption: "[^"]+",\s*steps: (\[[\s\S]*?\n        \]),/g),
  ([, path, steps]) => ({ path, steps: JSON.parse(steps) }),
);
if (figures.length !== 9) throw new Error(`Expected 9 workflow figures, found ${figures.length}.`);

const icons = {
  folder: '<path fill="white" d="M7 17h17l6 7h27v29H7z"/><path fill="#94e4d6" d="M7 53l5-23h49l-5 23z"/><path d="M33 36v11m-5-5h10"/>',
  graph: '<path d="M12 32C32 32 28 13 48 13M12 32C32 32 28 51 48 51"/><circle fill="#94e4d6" cx="12" cy="32" r="8"/><rect x="41" y="6" width="18" height="14" rx="4" fill="white"/><rect x="41" y="44" width="18" height="14" rx="4" fill="#ffd491"/>',
  pen: '<path fill="white" d="M10 7h34v50H10z"/><path d="M18 18h18M18 26h11M18 47h8"/><path fill="#ffd491" d="M29 43l2-11L52 11l9 9-21 21zM46 17l9 9"/>',
  pdf: '<path fill="white" d="M13 5h25l13 13v41H13z"/><path d="M38 5v13h13M19 48h23"/><rect x="6" y="22" width="44" height="20" rx="4" fill="#ffb5a5"/><path d="M15 37V27h5q5 5 0 5h-5m12-5v10q13-5 0-10m11 10V27h6m-6 5h4" stroke-width="2"/>',
  search: '<circle cx="27" cy="27" r="19" fill="white"/><path d="M40 40l16 16" stroke-width="8"/><path d="M17 27h19M17 20h12M17 34h14" stroke="#14867f"/>',
  filter: '<path d="M7 15h50M7 32h50M7 49h50"/><g fill="white"><circle cx="21" cy="15" r="6"/><circle cx="45" cy="32" r="6"/><circle cx="30" cy="49" r="6" fill="#ffd491"/></g>',
  person: '<rect x="4" y="11" width="56" height="42" rx="6" fill="white"/><circle cx="21" cy="27" r="6" fill="#94e4d6"/><path d="M11 43q10-16 20 0M36 22h15M36 31h11M36 40h14"/>',
  pin: '<path d="M10 55l20-21"/><path fill="#ffd491" d="M16 27l9-1 16-12-2-4 5-5 16 16-5 5-4-2-12 16-1 10z"/>',
  photo: '<rect x="6" y="10" width="52" height="44" rx="5" fill="white"/><circle cx="42" cy="22" r="6" fill="#ffd491"/><path d="M7 46l15-19 13 15 7-7 15 15v3H7z" fill="#94e4d6"/>',
  link: '<path d="M25 42l-4 4a9 9 0 0 1-13-13l13-13q7-7 14 0m4 2 4-4a9 9 0 0 1 13 13L43 44q-7 7-14 0M21 43l22-22" stroke-width="5"/>',
  eye: '<path d="M3 32q29-40 58 0-29 40-58 0z" fill="white"/><circle cx="32" cy="32" r="11" fill="#94e4d6"/><circle cx="32" cy="32" r="3" fill="#173751"/>',
  list: '<rect x="11" y="6" width="42" height="52" rx="5" fill="white"/><path d="M28 20h16M28 32h12M28 44h16"/><path d="M20 20h1m-1 12h1m-1 12h1" stroke="#14867f" stroke-width="5"/>',
  check: '<circle cx="32" cy="32" r="24" fill="#94e4d6"/><path d="M19 32l9 9 17-19" stroke-width="5"/>',
  monitor: '<rect x="4" y="8" width="56" height="39" rx="4" fill="white"/><path d="M32 47v9M20 56h24M14 18h35M14 27h21M14 36h27"/>',
  windows: '<rect x="4" y="7" width="40" height="33" rx="4" fill="#94e4d6"/><rect x="20" y="23" width="40" height="33" rx="4" fill="white"/><path d="M21 32h38M31 40h17m-17 8h12"/>',
  sync: '<path d="M11 30a21 21 0 0 1 39-9l-1-12m1 12H38M53 34a21 21 0 0 1-39 9l1 12m-1-12h12" stroke-width="4"/>',
};

// 2) Local static server on 127.0.0.1:0 for real UI screenshots (offline only).
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    const rel = reqUrl.pathname === "/" ? "index.html" : decodeURIComponent(reqUrl.pathname.slice(1));
    const filePath = resolve(root, rel);
    if (!filePath.startsWith(root + sep)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    const body = await readFile(filePath);
    res.writeHead(200, { "Content-Type": MIME[extname(filePath)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end("Not Found");
  }
});

await new Promise((done) => server.listen(0, "127.0.0.1", done));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const browser = await chromium.launch();
const pinReport = {};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

async function measureAndCapture(page, file, clip, pinSpecs) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const vp = page.viewportSize();
  const rect = clip ? {
    x: clamp(Math.floor(clip.x), 0, vp.width - 10),
    y: clamp(Math.floor(clip.y), 0, vp.height - 10),
    width: Math.min(Math.ceil(clip.width), vp.width - Math.max(0, Math.floor(clip.x))),
    height: Math.min(Math.ceil(clip.height), vp.height - Math.max(0, Math.floor(clip.y))),
  } : { x: 0, y: 0, width: vp.width, height: vp.height };

  const pins = [];
  for (let i = 0; i < pinSpecs.length; i += 1) {
    const spec = pinSpecs[i];
    const box = await page.evaluate(({ selector, text, anchor }) => {
      let candidates = [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length > 0);
      if (text) {
        const needle = text.toLocaleLowerCase("de-DE");
        candidates = candidates.filter((el) => (el.textContent || "").toLocaleLowerCase("de-DE").includes(needle));
      }
      const el = candidates[0];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, anchor: anchor || "right" };
    }, spec);
    if (!box) {
      console.warn(`Pin target not found in ${file}: ${spec.selector} (${spec.text || ""})`);
      continue;
    }
    let px = box.x + box.w / 2;
    let py = box.y + box.h / 2;
    if (box.anchor === "right") { px = box.x + box.w - 10; py = box.y + box.h / 2; }
    else if (box.anchor === "left") { px = box.x + 12; py = box.y + box.h / 2; }
    else if (box.anchor === "top-right") { px = box.x + box.w - 6; py = box.y + 8; }
    else if (box.anchor === "top") { px = box.x + box.w / 2; py = box.y + 8; }
    else if (box.anchor === "bottom-right") { px = box.x + box.w - 10; py = box.y + box.h - 10; }
    pins.push({
      n: i + 1,
      x: Number(clamp(((px - rect.x) / rect.width) * 100, 3, 97).toFixed(1)),
      y: Number(clamp(((py - rect.y) / rect.height) * 100, 5, 95).toFixed(1)),
      title: spec.title,
      label: spec.label,
    });
  }
  await page.screenshot({ path: resolve(outDir, file), clip: rect });
  pinReport[`assets/wiki/${file}`] = pins;
}

async function seedAndOpenOsint(page, { transform = null } = {}) {
  await page.goto(baseUrl);
  await page.waitForFunction(() => !document.body.inert);
  const data = syntheticOsintCase();
  if (transform) transform(data);
  await page.evaluate((payload) => {
    window.eval(`project=normalizeProject(${JSON.stringify(payload)});projectIsDetached=false;workView='canvas';showWorkarea();resetHistory();saveDraft();`);
  }, data);
  await page.waitForSelector("#caseWorkarea:not([hidden])");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function seedDocumentation(page) {
  const pdf = (await readFile(resolve(root, "scripts/e2e/fixtures/qa.pdf"))).toString("base64");
  const png = (await readFile(resolve(root, "assets/qa.png"))).toString("base64");
  await page.goto(baseUrl);
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(async ({ pdf, png }) => {
    const createDocCard = window.eval("createDocCard");
    const createAttachment = window.eval("createAttachment");
    const readAsDataUrl = window.eval("readAsDataUrl");
    const hashFile = window.eval("hashFile");
    const lastModified = Date.UTC(2026, 2, 21);
    const binary = (name, type, b64) => new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type, lastModified });
    const c1 = createDocCard({
      title: "Anzeige eingegangen",
      cardDate: "2026-03-03",
      stepKind: "anzeige",
      persons: "Petra Prüffall",
      cardNote: "Eingang der synthetischen Anzeige wegen nicht geliefertem Fahrrad.",
    });
    c1.id = "wiki-dok-1";
    c1.attachments.push(await createAttachment(binary("Anzeige_Beispiel.pdf", "application/pdf", pdf)));
    const c2 = createDocCard({
      title: "Auskunft eingetroffen",
      cardDate: "2026-03-10",
      derivedFromId: "wiki-dok-1",
      stepKind: "auskunft",
      arrowWording: "anfrage",
      persons: "Jonas Testlauf",
      cardNote: "Rückmeldung zur synthetischen Anfrage als Bildanlage beigefügt.",
    });
    c2.id = "wiki-dok-2";
    const imgFile = binary("Auskunft_Scan.png", "image/png", png);
    const [dataUrl, sha256] = await Promise.all([readAsDataUrl(imgFile), hashFile(imgFile)]);
    c2.images.push({ id: "wiki-dok-2-img", name: imgFile.name, caption: "Beispiel-Scan", dataUrl, addedAt: "2026-03-10T10:00:00.000Z", type: imgFile.type, size: imgFile.size, lastModified, sha256 });
    const item = window.eval("normalizeProject")({
      id: "wiki-dok-case",
      version: 6,
      mode: "documentationReport",
      case: { caseNumber: "QA-DOK-2026", subject: "Fahrradkauf (synthetisch)", caseOfficer: "M. Muster" },
      modules: [c1, c2],
      canvas: { coordinateVersion: 2, positions: { "wiki-dok-1": { x: 40, y: 120 }, "wiki-dok-2": { x: 600, y: 120 } }, connections: [] },
    });
    window.eval("(item => { project = item; projectIsDetached = false; workView = 'canvas'; showWorkarea(); resetHistory(); saveDraft(); })")(item);
  }, { pdf, png });
  await page.waitForSelector("#caseWorkarea:not([hidden])");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function seedSyntheticProfile(page) {
  const logoDataUrl = `data:image/png;base64,${(await readFile(resolve(root, "assets/qa.png"))).toString("base64")}`;
  await page.evaluate(async (logoDataUrl) => {
    const store = window.eval("profileStore");
    store.profiles = [{
      id: "wiki-profil-1",
      name: "Referat Beispiel",
      values: {
        organization: "Musterdienststelle",
        department: "Sachgebiet Beispiel",
        author: "M. Muster",
        caseOfficer: "M. Muster",
        phone: "030-0000",
        headerLine1: "Musterdienststelle",
        headerLine2: "Sachgebiet Beispiel",
        logo: { name: "muster-logo.png", type: "image/png", dataUrl: logoDataUrl },
      },
    }];
    store.defaultProfileId = "wiki-profil-1";
    window.eval("selectedProfileId = 'wiki-profil-1';");
    await window.eval("persistProfiles()");
  }, logoDataUrl);
}

try {
  // Generate 9 vector workflow diagrams.
  const svgPage = await browser.newPage({ offline: true, viewport: { width: 960, height: 212 }, deviceScaleFactor: 2 });
  for (const { path, steps } of figures) {
    const cards = steps.map(([icon, title], i) => {
      if (!icons[icon] || /[<&]/.test(title)) throw new Error(title);
      return `<section><div style="background:${["#d2e7fb", "#c7f1e7", "#ffebc5", "#d8e6ff"][i]}">
      <svg viewBox="0 0 64 64" width="60" height="60" stroke="#173751" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${icons[icon]}</svg></div>
      <b>${title}</b></section>`;
    }).join("");
    await svgPage.setContent(`<style>
      body{margin:0;display:flex;background:linear-gradient(112deg,#eef6ff,#f7fbff 50%,#edf9f5);font:20px system-ui;color:#173751}
      section{position:relative;flex:1;text-align:center;padding-top:18px}
      div{border-radius:26px;margin:auto auto 10px;width:84px;height:80px;display:grid;place-items:center}
      section:not(:last-child):after{content:"";position:absolute;top:57px;right:-33%;width:66%;height:2px;background:#a5c3d6}
      section:not(:last-child):before{content:"";position:absolute;top:52px;right:-33%;width:10px;height:10px;border:solid #537f99;border-width:2px 2px 0 0;transform:rotate(45deg);z-index:1}
      b{white-space:nowrap}body:before{content:"";position:absolute;top:169px;left:8%;width:84%;border-bottom:2px dotted #b1cadb}
    </style>${cards}`);
    if (await svgPage.evaluate(() => [...document.querySelectorAll("b")].some((b) => b.offsetWidth >= b.parentElement.clientWidth))) {
      throw new Error(`Label overflow in ${path}`);
    }
    await svgPage.screenshot({ path: resolve(root, path) });
  }
  await svgPage.close();

  // Create fresh isolated browser context for real UI screenshots.
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  await ctx.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(baseUrl) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
    return route.abort();
  });
  await ctx.addInitScript(() => {
    if (location.protocol === "http:" || location.protocol === "https:") {
      sessionStorage.setItem("traceline.workspace-session.v1", '{"id":"","operatorId":""}');
      localStorage.setItem("osint-berichtsbaukasten.theme.v1", "light");
    }
  });
  const page = await ctx.newPage();

  // UI 1: Dashboard header with open "Mehr" dropdown (including Hilfe & Wiki) and "Verwalten".
  await page.goto(baseUrl);
  await page.waitForFunction(() => !document.body.inert);
  await page.locator(".topbar-more > summary").click();
  await page.waitForTimeout(80);
  await measureAndCapture(page, "ui-dashboard-mehr.png", { x: 0, y: 0, width: 1280, height: 500 }, [
    { selector: ".topbar-more > summary", title: "Menü „Mehr“", label: "Bündelt Einstellungen, Bausteine, Vorlagen und das Offline-Wiki.", anchor: "top-right" },
    { selector: "#openSettingsButton", title: "Einstellungen", label: "Schaltet zwischen regelbasiertem Modus und lokalem Sprachmodell um.", anchor: "right" },
    { selector: "#openWikiButton", title: "Hilfe & Wiki (F1)", label: "Öffnet dieses Handbuch kontextsensitiv zur aktuellen Ansicht.", anchor: "right" },
    { selector: "#caseSearchInput", title: "Globale Suche", label: "Durchsucht Vorgänge, Karten, Werte, URLs und angehängte Belege.", anchor: "right" },
  ]);

  // UI 2: Synthetic OSINT Canvas with context bar, groups, and overview select.
  await seedAndOpenOsint(page, { transform: withCanvasGroups });
  await page.evaluate(() => {
    window.eval("closeWorkPanels(); fitCanvasToView('instant');");
  });
  await page.waitForTimeout(150);
  await measureAndCapture(page, "ui-canvas-uebersichten.png", { x: 0, y: 66, width: 1280, height: 540 }, [
    { selector: "#toggleCasePanelButton", title: "Falldaten", label: "Öffnet links Aktenzeichen, Gegen, Auftrag und Profil.", anchor: "top" },
    { selector: "#toggleInspectorPanelButton", title: "Details", label: "Öffnet rechts die vollständigen Angaben der gewählten Karte.", anchor: "top" },
    { selector: "#liveReportButton", title: "Bericht", label: "Wechselt direkt in den Live-Berichtseditor.", anchor: "top" },
    { selector: "#canvasOverviewSelect", title: "Übersichten …", label: "Startet Rechercheübersicht, Personenübersicht (Steckbrief) und HTML-Export.", anchor: "bottom-right" },
  ]);

  // UI 3: Details / Inspector for an email entity showing "Quelle" & "Quelle im Bericht anzeigen".
  await seedAndOpenOsint(page);
  await page.evaluate(() => {
    window.eval("openModuleDetails('syn-email', 'data');");
  });
  await page.waitForTimeout(150);
  await page.locator(".inspector-panel").evaluate((el) => {
    const src = el.querySelector('[data-field="source"]') || el.querySelector(".source-visibility-box");
    src?.scrollIntoView({ block: "center" });
  });
  const inspBox = await page.locator(".inspector-panel").boundingBox();
  await measureAndCapture(page, "ui-details-quelle.png", { x: Math.max(0, inspBox.x - 16), y: inspBox.y, width: inspBox.width + 16, height: Math.min(640, inspBox.height) }, [
    { selector: ".inspector-panel [data-inspector-tab='data']", title: "Reiter „Daten“", label: "Hier stehen Fachfelder, Quelle und eigene Zusatzfelder.", anchor: "top" },
    { selector: ".inspector-panel [data-inspector-tab='evidence']", title: "Reiter „Belege“", label: "Steuert Abrufdatum, Bilder und Berichtsausgabe pro Beleg.", anchor: "top" },
    { selector: ".inspector-panel [data-field='source']", title: "Quelle", label: "Leer = keine Ersatzquelle. Trage nur dokumentierte Quellen ein.", anchor: "right" },
    { selector: ".inspector-panel .source-visibility-box", title: "Quelle im Bericht anzeigen", label: "Blendet eine dokumentierte Quelle aus, ohne sie intern zu löschen.", anchor: "right" },
  ]);

  // UI 4: Evidence Gallery with search, type filter, tiles and SHA-256 detail pane.
  await page.evaluate(() => window.eval("openEvidenceGallery()"));
  await page.waitForSelector("#evidenceGalleryOverlay:not([hidden])");
  await page.locator("#evidenceGalleryList button").first().click();
  const galBox = await page.locator(".evidence-gallery-dialog").boundingBox();
  await measureAndCapture(page, "ui-beleggalerie.png", galBox, [
    { selector: "#evidenceGallerySearch", title: "Suche", label: "Filtert Belege sofort nach Dateiname, Karte oder Quelle.", anchor: "right" },
    { selector: "#evidenceGalleryType", title: "Dateityp", label: "Grenzt die Galerie auf Bilder, PDFs oder weitere Dateitypen ein.", anchor: "right" },
    { selector: "#evidenceGalleryList button", title: "Belegkachel", label: "Klick zeigt Details; Doppelklick öffnet die Dateivorschau.", anchor: "top-right" },
    { selector: "#evidenceGalleryDetail", title: "Belegdetails & SHA-256", label: "Zeigt Herkunft, Prüfsumme und den Sprung zur Karte oder zum Absatz.", anchor: "top-right" },
  ]);
  await page.keyboard.press("Escape");

  // UI 5: Live Report Editor with corrected toolbar & "Exporteinstellungen" sidebar open.
  await page.locator("#liveReportButton").click();
  await page.waitForSelector("#previewOverlay:not([hidden])");
  await page.locator("#documentActions button", { hasText: "Einstellungen ▾" }).click();
  await page.locator(".editor-menu-list button", { hasText: "Exporteinstellungen" }).click();
  await page.evaluate(() => document.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  await page.waitForTimeout(120);
  await measureAndCapture(page, "ui-exporteinstellungen.png", { x: 0, y: 0, width: 1280, height: 680 }, [
    { selector: "#documentActions [data-side='changes']", title: "Änderungen", label: "Bündelt Text-, Quellen- und Beschriftungsfreigaben.", anchor: "bottom-right" },
    { selector: "#documentActions button", text: "Exportprüfung", title: "Exportprüfung", label: "Prüft vor dem PDF-Export auf offene Hinweise und fehlende Angaben.", anchor: "bottom-right" },
    { selector: "#liveReportTools .report-output-options", title: "Exporteinstellungen", label: "Steuert Confidence, Änderungsprüfung, Nummerierung und Anlagenverzeichnis.", anchor: "top-right" },
    { selector: "#systemPrintButton", title: "PDF speichern (.pdf)", label: "Erzeugt die fertige PDF mit exakt diesem Stand.", anchor: "bottom-right" },
  ]);

  // UI 6: Dual-Monitor Report popup window showing corrected toolbar + Auswahl synchronisieren.
  const popupPromise = page.waitForEvent("popup");
  await page.locator("#openDualReportWindow").click();
  const report = await popupPromise;
  await report.setViewportSize({ width: 1120, height: 700 });
  await report.waitForSelector("#dualSelectionSync", { timeout: 10000 });
  await report.waitForTimeout(200);
  await measureAndCapture(report, "ui-dual-monitor.png", { x: 0, y: 0, width: 1120, height: 420 }, [
    { selector: "#closePreviewButton", title: "Fenster schließen", label: "Bestätigt offene Änderungen und schließt nur das Berichtsfenster.", anchor: "right" },
    { selector: "#dualSelectionSync", title: "Auswahl synchronisieren", label: "Koppelt Navigation; Daten bleiben auch ohne Haken immer live synchron.", anchor: "left" },
    { selector: "#documentActions [data-side='changes']", title: "Änderungen", label: "Offene Rechercheänderungen erscheinen live auf dem zweiten Monitor.", anchor: "bottom-right" },
    { selector: "#systemPrintButton", title: "PDF speichern (.pdf)", label: "Wartet vor dem Export auf die bestätigte Synchronisierung.", anchor: "bottom-right" },
  ]);
  await report.close();
  if (await page.locator("#closePreviewButton").isVisible()) await page.locator("#closePreviewButton").click();

  // UI 7: Settings dialog (rule-based vs. local LLM).
  await page.evaluate(() => window.eval("openSettings()"));
  await page.waitForSelector("#settingsOverlay:not([hidden])");
  const setBox = await page.locator("#settingsOverlay .settings-dialog").boundingBox();
  await measureAndCapture(page, "ui-einstellungen.png", setBox, [
    { selector: "#settingsOverlay select, #settingsOverlay input[name='textGenerationProvider']", title: "Textgenerierung", label: "Schaltet zwischen „Regelbasiert“ und „Lokales Sprachmodell“ um.", anchor: "right" },
    { selector: "#selectLocalLlmModelButton, #settingsOverlay button", text: "Modell auswählen", title: "Modell auswählen", label: "Bindet eine lokale GGUF-Datei vollständig offline ein.", anchor: "right" },
    { selector: "#testLocalLlmButton, #settingsOverlay button", text: "Modell testen", title: "Modell testen", label: "Prüft Erreichbarkeit und Antwortzeit des lokalen Workers.", anchor: "right" },
  ]);
  await page.keyboard.press("Escape");

  // UI 8: Profiles dialog with synthetic profile ("Referat Beispiel").
  await seedSyntheticProfile(page);
  await page.evaluate(() => window.eval("openProfileManager()"));
  await page.waitForSelector("#profileOverlay:not([hidden])");
  const profBox = await page.locator("#profileOverlay .profile-dialog").boundingBox();
  await measureAndCapture(page, "ui-profile.png", profBox, [
    { selector: "#profileList button, #profileList .profile-list-item", title: "Profil-Liste", label: "Wählt ein gespeichertes Profil für Briefkopf und Bearbeiterdaten.", anchor: "right" },
    { selector: "#profileOverlay input[name='organization'], #profileOverlay #profileNameInput", title: "Profilangaben", label: "Name, Organisation, Bearbeiter, Briefkopfzeilen und weiter unten das Logo pflegen.", anchor: "right" },
    { selector: "#profileOverlay button", text: "Profile exportieren", title: "Export / Import", label: "Sichert oder übernimmt Profile auf einen anderen Arbeitsplatz.", anchor: "top-right" },
  ]);
  await page.keyboard.press("Escape");

  // UI 9: Documentation mode with two linked synthetic cards and inspector.
  await seedDocumentation(page);
  await page.evaluate(() => {
    window.eval("openModuleDetails('wiki-dok-2', 'data'); fitCanvasToView('instant');");
  });
  await page.waitForTimeout(150);
  await measureAndCapture(page, "ui-dokumentation.png", { x: 0, y: 66, width: 1280, height: 600 }, [
    { selector: "#canvasOverviewSelect", title: "Vorgangsübersicht", label: "Öffnet den zeitlichen Verlauf und den PNG-Export.", anchor: "bottom-right" },
    { selector: "[data-graph-node='wiki-dok-1']", title: "Erstes Kärtchen", label: "Trägt Datum, Notiz und angehängte Originaldateien (Anlagennummer).", anchor: "top-right" },
    { selector: "[data-graph-node='wiki-dok-2']", title: "Folgekärtchen", label: "Über „führte zu“ bzw. einen eigenen Pfeiltext mit dem Vorgänger verknüpft.", anchor: "top-right" },
    { selector: ".inspector-panel", title: "Kärtchen-Details", label: "Steuert Datum, Kategorie, Blöcke und „Im Bericht ausgeben“.", anchor: "top-right" },
  ]);

  // UI 10: HTML Export dialog.
  await seedAndOpenOsint(page);
  await page.evaluate(() => window.eval("openCanvasHtmlExportDialog()"));
  await page.waitForSelector("dialog[open]");
  const htmlBox = await page.locator("dialog[open]").boundingBox();
  const htmlClip = {
    x: Math.max(0, htmlBox.x - 12),
    y: Math.max(0, htmlBox.y - 12),
    width: htmlBox.width + 24,
    height: htmlBox.height + 24,
  };
  await measureAndCapture(page, "ui-html-export.png", htmlClip, [
    { selector: "dialog[open] input[name='includeInternal']", title: "Interne Notizen einschließen", label: "Standardmäßig aus. Erst aktiviert landen Notizzettel & interne Felder im HTML.", anchor: "left" },
    { selector: "dialog[open] input[name='onlyReport']", title: "Nur Entitäten aus dem Bericht", label: "Beschränkt den Export auf Karten, die für den Bericht aktiviert sind.", anchor: "left" },
    { selector: "dialog[open] button", text: "Exportieren", title: "Exportieren", label: "Erzeugt eine einzelne offline lesbare HTML-Datei ohne Originaldateien.", anchor: "top" },
  ]);

  await ctx.close();
} finally {
  await browser.close();
  await new Promise((done) => server.close(done));
}

console.log(JSON.stringify(pinReport, null, 2));
