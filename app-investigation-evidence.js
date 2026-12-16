// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Selected report excerpts reference the original file and its SHA-256.
// Preview and export open local bytes in isolation from the live asset cache.
const REPORT_EVIDENCE_PIXELS = 2000;

function reportEvidenceKind(asset) {
  const ext = attachmentExtension(asset.name);
  const type = String(asset.type || "").toLowerCase();
  if (["xlsx", "xls", "ods"].includes(ext)) return "table";
  if (type === "application/pdf" || ext === "pdf") return "pdf";
  if (/^image\/(?:png|jpeg|webp|gif|bmp|avif)$/u.test(type) || /^(?:png|jpe?g|webp|gif|bmp|avif)$/u.test(ext)) return "image";
  return "";
}

async function openReportEvidenceDocument(asset, caseId) {
  const kind = reportEvidenceKind(asset);
  if (!["pdf", "image"].includes(kind) || asset.includeInReport === false) throw new Error("Die Datei ist für Bildanlagen nicht verfügbar.");
  const copy = { ...asset };
  await hydrateAsset(copy, caseId);
  const response = await fetchLocalAsset(copy.dataUrl || copy.source);
  if (!response.ok) throw new Error("Originaldatei konnte nicht gelesen werden.");
  const blob = await response.blob();
  const bytes = await blob.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const sha256 = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  if (asset.sha256 && asset.sha256.toLowerCase() !== sha256) throw new Error("Die Originaldatei weicht von ihrer dokumentierten Prüfsumme ab.");

  if (kind === "pdf") {
    const pdfjs = await loadPdfJs();
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
    let pdf;
    try { pdf = await task.promise; }
    catch (error) { await task.destroy(); throw error; }
    return {
      sha256, pageCount: pdf.numPages,
      async render(number, pixels) {
        if (!Number.isSafeInteger(number) || number < 1 || number > pdf.numPages) throw new Error("Originalseite fehlt.");
        const page = await pdf.getPage(number);
        try {
          const base = page.getViewport({ scale: 1 });
          if (!(base.width > 0 && base.height > 0)) throw new Error("Ungültige Größe der Originalseite.");
          const viewport = page.getViewport({ scale: Math.min(3, pixels / Math.max(base.width, base.height)) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.ceil(viewport.width));
          canvas.height = Math.max(1, Math.ceil(viewport.height));
          await page.render({ canvasContext: canvas.getContext("2d", { alpha: false }), viewport }).promise;
          return canvas;
        } finally { page.cleanup(); }
      },
      close: () => task.destroy(),
    };
  }

  const bitmap = await createImageBitmap(blob);
  return {
    sha256, pageCount: null,
    async render(page, pixels) {
      if (page !== null) throw new Error("Die Originaldatei ist ein Bild ohne Seiten.");
      const scale = Math.min(1, pixels / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d", { alpha: false });
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas;
    },
    close: () => bitmap.close(),
  };
}

function reportEvidenceIntersection(a, b) {
  if (!a || !b) return a;
  const x = Math.max(a[0], b[0]), y = Math.max(a[1], b[1]);
  const right = Math.min(a[0] + a[2], b[0] + b[2]), bottom = Math.min(a[1] + a[3], b[1] + b[3]);
  return right > x && bottom > y ? [x, y, right - x, bottom - y] : null;
}

function renderReportEvidenceImage(source, item) {
  const units = InvestigationReport.EVIDENCE_UNITS;
  const [x, y, w, h] = item.crop || [0, 0, units, units];
  const xScale = source.width / units, yScale = source.height / units;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * xScale));
  canvas.height = Math.max(1, Math.round(h * yScale));
  const ctx = canvas.getContext("2d", { alpha: false });
  ctx.drawImage(source, x * xScale, y * yScale, w * xScale, h * yScale, 0, 0, canvas.width, canvas.height);
  if (item.mark) {
    const [mx, my, mw, mh] = item.mark;
    const bounds = [(mx - x) * xScale, (my - y) * yScale, mw * xScale, mh * yScale];
    ctx.fillStyle = "rgba(255, 198, 37, .27)";
    ctx.fillRect(...bounds);
    ctx.strokeStyle = "#6b3b00";
    ctx.lineWidth = Math.max(2, Math.min(canvas.width, canvas.height) / 200);
    ctx.strokeRect(...bounds);
  }
  return canvas.toDataURL("image/jpeg", .94);
}

async function reportEvidenceFigures(entries, caseId) {
  // Group by original to open large documents once. Only selected pages are
  // rasterized and only one source document stays open at a time.
  const groups = new Map();
  const images = new Map();
  for (const item of entries) {
    if (!groups.has(item.assetId)) groups.set(item.assetId, []);
    groups.get(item.assetId).push(item);
  }
  for (const items of groups.values()) {
    const file = items[0].asset;
    let source;
    try {
      source = await openReportEvidenceDocument(file, caseId);
      const pages = new Map();
      for (const item of items) {
        if (item.sha256 !== source.sha256) throw new Error("Die Originaldatei hat sich seit der Auswahl geändert.");
        if (!pages.has(item.page)) pages.set(item.page, []);
        pages.get(item.page).push(item);
      }
      for (const [page, selections] of pages) {
        const canvas = await source.render(page, REPORT_EVIDENCE_PIXELS);
        for (const item of selections) images.set(item, renderReportEvidenceImage(canvas, item));
        canvas.width = canvas.height = 0;
      }
    } catch (error) {
      throw new Error(`Anlage „${file.name || "Datei"}“ konnte nicht übernommen werden. ${errorText(error)}`);
    } finally { await source?.close(); }
  }
  return entries.map(item => `<figure class="evidence-figure investigation-export-figure">
    <img alt="Anlage ${item.number}" src="${images.get(item)}">
    <figcaption>${escapeHtml(InvestigationReport.evidenceLine(item))}</figcaption>
  </figure>`).join("");
}

function zoomEvidenceViewport(viewport, content, scale) {
  const before = content?.getBoundingClientRect();
  const frame = viewport.getBoundingClientRect();
  const visibleCenter = (start, size, edge, length) =>
    (Math.max(start, edge) + Math.min(start + size, edge + length)) / 2;
  const x = before && visibleCenter(before.left, before.width, frame.left + viewport.clientLeft, viewport.clientWidth);
  const y = before && visibleCenter(before.top, before.height, frame.top + viewport.clientTop, viewport.clientHeight);
  viewport.style.setProperty("--attachment-zoom", String(scale));
  if (scale === 1) { viewport.scrollTo(0, 0); return; }
  if (!before?.width || !before.height) return;
  const after = content.getBoundingClientRect();
  viewport.scrollBy(after.left + (x - before.left) * after.width / before.width - x,
    after.top + (y - before.top) * after.height / before.height - y);
}

function openInvestigationEvidencePicker(paragraphId, outline) {
  const owner = project;
  const investigation = owner.investigation;
  const entry = outline.byId.get(paragraphId);
  const label = `Anlagen zu Absatz ${entry.number} auswählen`;
  const sources = [...outline.attachmentCards.values()].flatMap(card => cardAssets(card)
    .filter(asset => reportEvidenceKind(asset) && asset.includeInReport !== false)
    .map(asset => ({ card, asset })));
  // Own card and direct sources first; other evidence in the case is selectable.
  const ranking = card => card.id === paragraphId || entry.card.members?.includes(card) ? 0 : entry.predecessors.includes(card) ? 1 : 2;
  sources.sort((a, b) => ranking(a.card) - ranking(b.card));
  const dialog = document.createElement("dialog");
  dialog.className = "canvas-action-dialog investigation-evidence-dialog";
  dialog.setAttribute("aria-label", label);
  dialog.innerHTML = `<header class="investigation-evidence-header">
    <h2>${escapeHtml(label)}</h2>
    <button type="button" class="button secondary" data-evidence-done>Fertig</button>
    <p role="status" data-evidence-status></p>
  </header>
  ${sources.length ? `<div class="investigation-evidence-content">
    <div class="investigation-evidence-sidebar">
      <label class="field">Originaldatei<select data-evidence-source>
        ${sources.map(({ card, asset }, index) => `<option value="${index}">${escapeHtml(InvestigationReport.cardTitle(card))} · ${escapeHtml(asset.name || "Datei")}</option>`).join("")}
      </select></label>
      ${spreadsheetEvidenceControls()}
      <div data-evidence-pdf hidden>
        <label for="investigationEvidencePage">PDF-Seite anzeigen</label>
        <div class="investigation-evidence-controls investigation-evidence-pages">
          <button type="button" class="button secondary small" data-evidence-prev aria-label="Vorherige Seite">←</button>
          <input id="investigationEvidencePage" data-evidence-page type="number" step="1" min="1" value="1" required>
          <span data-evidence-total></span>
          <button type="button" class="button secondary small" data-evidence-next aria-label="Nächste Seite">→</button>
        </div>
        <details class="investigation-evidence-options">
          <summary>Mehrere Seiten hinzufügen</summary>
          <form data-evidence-pages-form class="investigation-evidence-controls">
            <label>PDF-Seiten <input data-evidence-pages placeholder="2, 4–6" required></label>
            <button type="submit" class="button secondary small">PDF-Seiten hinzufügen</button>
          </form>
        </details>
      </div>
      <div data-evidence-tools hidden>
        <div class="investigation-evidence-controls" role="group" aria-label="Werkzeuge">
          ${[["pan", "Verschieben"], ["crop", "Ausschnitt"], ["mark", "Markieren"]].map(([value, label]) =>
            `<button type="button" class="button secondary small" data-evidence-tool="${value}" aria-pressed="${value === "pan"}">${label}</button>`).join("")}
        </div>
        <p class="hint investigation-evidence-guide" data-evidence-guide></p>
        <details class="investigation-evidence-options" data-evidence-coordinate-panel hidden>
          <summary>Bereich in Prozent eingeben</summary>
          <form data-evidence-coordinates class="investigation-evidence-controls">
            ${["Links", "Oben", "Breite", "Höhe"].map((name, index) => `<label>${name} <input name="point${index}" type="number" min="${index < 2 ? 0 : .01}" max="100" step=".01" required></label>`).join("")}
            <button type="submit" class="button secondary small">Bereich setzen</button>
          </form>
        </details>
        <div class="investigation-evidence-controls">
          <button type="button" class="button primary small" data-evidence-add>Auswahl hinzufügen</button>
          <button type="button" class="button secondary small" data-evidence-clear hidden></button>
        </div>
      </div>
      <div data-evidence-selected></div>
    </div>
    <div class="investigation-evidence-preview">
      <div class="investigation-evidence-pane" data-evidence-visual hidden>
        <div class="attachment-zoom" data-evidence-zoom role="group" aria-label="Vorschau-Zoom">${attachmentZoomButtons()}</div>
        <div class="investigation-evidence-viewport" data-evidence-viewport role="region" aria-label="Anlagenvorschau" tabindex="0">
          <div class="investigation-evidence-sheet" data-evidence-sheet data-tool="pan">
            <div data-evidence-image></div>
            <span class="investigation-evidence-crop" data-evidence-outline="crop" hidden></span>
            <span class="investigation-evidence-mark" data-evidence-outline="mark" hidden></span>
          </div>
        </div>
      </div>
      ${spreadsheetEvidencePreview()}
    </div>
  </div>` : '<div class="investigation-evidence-sidebar"><p>Für Anlagen sind PDF-Dateien, Bilder und Tabellen verfügbar.</p><div data-evidence-selected></div></div>'}`;
  document.body.append(dialog);
  const get = name => dialog.querySelector(`[data-evidence-${name}]`);
  const say = message => { get("status").textContent = message; };
  const currentSelections = () => investigation.evidence || [];
  function renderSelected() {
    const selected = currentSelections().flatMap((item, index) => item.paragraphId === paragraphId ? [{ item, index }] : []);
    get("selected").innerHTML = selected.length ? `<h3>Gewählte Anlagen</h3><ul class="investigation-evidence-selected">${selected.map(({ item, index }) => {
      const source = InvestigationReport.evidenceSource(item, outline);
      const description = source ? `${source.asset.name} · ${InvestigationReport.evidenceDescription(item)}` : "Originaldatei fehlt, wurde geändert oder ist ausgeschlossen";
      return `<li><span>${escapeHtml(description)}</span><button type="button" class="button secondary small" data-evidence-remove="${index}">Entfernen</button></li>`;
    }).join("")}</ul>` : "";
    get("selected").querySelectorAll("[data-evidence-remove]").forEach(button => {
      button.onclick = () => {
        saveEvidence(currentSelections().filter((_, index) => index !== Number(button.dataset.evidenceRemove)));
        get("source")?.focus();
      };
    });
  }
  function saveEvidence(next) {
    if (project !== owner || project.investigation !== investigation) { dialog.close(); return false; }
    if (next.length > InvestigationReport.EVIDENCE_LIMIT) {
      say(`Höchstens ${InvestigationReport.EVIDENCE_LIMIT} Anlagen pro Bericht auswählen.`);
      return false;
    }
    if (next.length) investigation.evidence = next;
    else delete investigation.evidence;
    scheduleSave();
    renderSelected();
    renderInvestigationReport();
    return true;
  }

  let documentSource = null, generation = 0, previewNumber = null, drag = null;
  const areas = { crop: null, mark: null };
  let tool = "pan";
  function setTool(value) {
    tool = value;
    get("sheet").dataset.tool = value;
    for (const button of dialog.querySelectorAll("[data-evidence-tool]")) {
      button.setAttribute("aria-pressed", String(button.dataset.evidenceTool === value));
    }
    get("coordinate-panel").hidden = value === "pan";
    if (value === "pan") get("coordinate-panel").open = false;
    get("guide").textContent = ({
      pan: "Vorschau ziehen oder scrollen.",
      crop: "Ziehe einen Rahmen um den Ausschnitt für den Bericht.",
      mark: "Ziehe einen Rahmen um die Stelle, die du hervorheben willst.",
    })[value];
    paintAreas();
  }
  function paintAreas() {
    for (const kind of Object.keys(areas)) {
      const overlay = dialog.querySelector(`[data-evidence-outline="${kind}"]`);
      const rect = areas[kind];
      overlay.hidden = !rect;
      if (rect) {
        const [x, y, width, height] = rect.map(value => `${value / 100}%`);
        Object.assign(overlay.style, { left: x, top: y, width, height });
      }
    }
    const clear = get("clear");
    clear.hidden = tool === "pan" || !areas[tool];
    clear.textContent = tool === "crop" ? "Ausschnitt entfernen" : "Markierung entfernen";
    if (tool === "pan") return;
    const rect = areas[tool] || [0, 0, InvestigationReport.EVIDENCE_UNITS, InvestigationReport.EVIDENCE_UNITS];
    [...get("coordinates").querySelectorAll("input")].forEach((input, i) => { input.value = rect[i] / 100; });
  }
  function setArea(kind, rect) {
    areas[kind] = rect;
    areas.mark = reportEvidenceIntersection(areas.mark, areas.crop);
    paintAreas();
  }
  async function previewPage(number) {
    const source = documentSource;
    const token = ++generation;
    previewNumber = number;
    get("tools").hidden = true;
    const pdf = source.pageCount !== null;
    if (pdf) {
      get("prev").disabled = get("next").disabled = get("page").disabled = true;
      get("page").value = number;
    }
    say("Originalvorschau wird geladen …");
    try {
      const canvas = await source.render(number, 1600);
      if (!dialog.open || token !== generation) return;
      drag = null;
      areas.crop = areas.mark = null;
      get("sheet").style.setProperty("--preview-aspect", String(canvas.width / canvas.height));
      get("sheet").style.setProperty("--preview-natural-width", `${canvas.width}px`);
      get("image").replaceChildren(canvas);
      get("tools").hidden = get("visual").hidden = false;
      get("viewport").scrollTo(0, 0);
      paintAreas();
      say("");
    } catch (error) {
      if (dialog.open && token === generation) say(errorText(error));
    } finally {
      if (dialog.open && token === generation && pdf) {
        get("page").disabled = false;
        get("prev").disabled = number <= 1;
        get("next").disabled = number >= source.pageCount;
      }
    }
  }
  async function selectSource() {
    const token = ++generation;
    const previous = documentSource;
    tables.stop();
    documentSource = null;
    get("tools").hidden = get("pdf").hidden = get("visual").hidden = true;
    drag = null;
    areas.crop = areas.mark = null;
    setTool("pan");
    get("image").replaceChildren();
    resetZoom();
    say("Originaldatei wird geladen …");
    try {
      await previous?.close();
      if (!dialog.open || token !== generation) return;
      const source = get("source");
      source.title = source.selectedOptions[0].textContent;
      const { asset } = sources[Number(source.value)];
      if (reportEvidenceKind(asset) === "table") { await tables.select(asset, owner.id); return; }
      const document = await openReportEvidenceDocument(asset, owner.id);
      if (!dialog.open || token !== generation) { await document.close(); return; }
      documentSource = document;
      get("pdf").hidden = document.pageCount === null;
      if (document.pageCount !== null) {
        get("total").textContent = `von ${document.pageCount}`;
        get("page").max = document.pageCount;
        get("pages").value = "";
      }
      await previewPage(document.pageCount === null ? null : 1);
    } catch (error) {
      if (dialog.open && token === generation) say(errorText(error));
    }
  }

  function addSelections(pages, selection = {}) {
    if (!documentSource) return;
    saveSelections(documentSource.sha256, pages.map(page => ({ page, ...selection })));
  }

  function saveSelections(sha256, selections) {
    const { card, asset } = sources[Number(get("source").value)];
    const next = [...currentSelections()];
    const keys = new Set(next.filter(item => item.paragraphId === paragraphId).map(InvestigationReport.evidenceIdentity));
    for (const selection of selections) {
      const item = { paragraphId, sourceId: card.id, assetId: asset.id, sha256, ...selection };
      const key = InvestigationReport.evidenceIdentity(item);
      if (!keys.has(key)) { next.push(item); keys.add(key); }
    }
    if (next.length === currentSelections().length) { say("Diese Auswahl ist bereits enthalten."); return; }
    if (saveEvidence(next)) say("Auswahl hinzugefügt.");
  }

  function pointerPosition(event) {
    const box = get("image").getBoundingClientRect();
    const clamp = value => Math.round(Math.max(0, Math.min(1, value)) * InvestigationReport.EVIDENCE_UNITS);
    return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
  }

  let previewSize;
  get("done").onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    generation++;
    previewSize?.disconnect();
    tables?.stop();
    Promise.resolve(documentSource?.close()).catch(() => {});
    dialog.remove();
    if (project === owner) elements.reportCanvas.querySelector(
      `[data-investigation-card="${CSS.escape(paragraphId)}"] [data-investigation-select-evidence]`
    )?.focus({ preventScroll: true });
  }, { once: true });
  const tables = sources.length ? bindSpreadsheetEvidence(get, say, saveSelections) : null;
  dialog.showModal();
  renderSelected();
  if (!sources.length) return;
  const sheet = get("sheet");
  const viewport = get("viewport");
  previewSize = new ResizeObserver(() => {
    if (viewport.clientHeight) viewport.style.setProperty("--preview-height", `${viewport.clientHeight}px`);
  });
  previewSize.observe(viewport);
  const resetZoom = bindAttachmentZoom(get("zoom"), scale => zoomEvidenceViewport(viewport, sheet, scale));
  get("source").onchange = selectSource;
  get("page").onchange = () => {
    const value = Number(get("page").value);
    if (!get("page").checkValidity()) {
      get("page").value = previewNumber;
      say(`Eine PDF-Seite zwischen 1 und ${documentSource.pageCount} eingeben.`);
      return;
    }
    void previewPage(value);
  };
  get("page").onkeydown = event => { if (event.key === "Enter") get("page").blur(); };
  get("prev").onclick = () => previewPage(previewNumber - 1);
  get("next").onclick = () => previewPage(previewNumber + 1);
  get("pages-form").onsubmit = event => {
    event.preventDefault();
    try { addSelections(InvestigationReport.evidencePages(get("pages").value, documentSource.pageCount)); }
    catch (error) { say(errorText(error)); }
  };
  dialog.querySelectorAll("[data-evidence-tool]").forEach(button => {
    button.onclick = () => setTool(button.dataset.evidenceTool);
  });
  get("clear").onclick = () => setArea(tool, null);
  get("add").onclick = () => addSelections([previewNumber], { ...(areas.crop && { crop: areas.crop }), ...(areas.mark && { mark: areas.mark }) });
  get("coordinates").onsubmit = event => {
    event.preventDefault();
    const rect = [...get("coordinates").querySelectorAll("input")].map(input => Math.round(Number(input.value) * 100));
    if (!InvestigationReport.validEvidenceRect(rect)) { say("Der Bereich muss vollständig im Original liegen."); return; }
    if (tool !== "pan") setArea(tool, rect);
  };
  sheet.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0 || (tool === "pan" && event.pointerType === "touch")) return;
    event.preventDefault();
    drag = tool === "pan"
      ? { kind: tool, x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop }
      : { kind: tool, start: pointerPosition(event), previous: { ...areas } };
    drag.pointerId = event.pointerId;
    sheet.setPointerCapture(event.pointerId);
  };
  sheet.onpointermove = event => {
    if (drag?.pointerId !== event.pointerId) return;
    if (drag.kind === "pan") {
      viewport.scrollTo(drag.left + drag.x - event.clientX, drag.top + drag.y - event.clientY);
      return;
    }
    const [left, top] = drag.start, [x, y] = pointerPosition(event);
    const rect = [Math.min(left, x), Math.min(top, y), Math.abs(x - left), Math.abs(y - top)];
    if (!InvestigationReport.validEvidenceRect(rect)) return;
    Object.assign(areas, drag.previous);
    setArea(drag.kind, rect);
  };
  sheet.onpointerup = event => {
    if (drag?.pointerId !== event.pointerId) return;
    sheet.onpointermove(event);
    drag = null;
  };
  sheet.onpointercancel = sheet.onlostpointercapture = event => {
    if (drag?.pointerId !== event.pointerId) return;
    if (drag.previous) Object.assign(areas, drag.previous);
    drag = null;
    paintAreas();
  };
  void selectSource();
}
