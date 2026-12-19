// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// TraceLine – documentation cases: card contents, documentation example, Recherchebericht view and text outputs.
// Classic script, loaded before app.js; shares its global scope (moved unchanged from app.js).
// Concept step 2: the content of each card file is read once in the background.
// Desktop: native reader with OS OCR for scanned pages and images. Browser:
// plain text and RTF only. The result is stored with the asset ("content").
const CARD_CONTENT_TEXT_LIMIT = 150000;
const BROWSER_READABLE_EXTENSIONS = new Set(["txt", "text", "md", "csv", "tsv", "log", "json", "xml", "rtf"]);
const cardContentJobs = new Set();
const cardAssets = module => [...(module.images || []), ...(module.attachments || [])];

// A hint names "Absatz 7" or "Anlage 4": both become links – to the paragraph
// (scrolled to and highlighted) and to the evidence (opened in the preview).
function investigationIssueList(issues, outline) {
  if (!issues.length) return "";
  const paragraph = number => outline.entries.find(entry => entry.number === number)?.card.id;
  const attachment = number => outline.attachments.find(item => String(item.number) === number)?.cardId;
  const link = (kind, id, label) => id ? `<button type="button" class="investigation-issue-link" data-investigation-${kind}="${escapeHtml(id)}">${label}</button>` : label;
  const linked = message => escapeHtml(message)
    .replace(/\b(Absatz|Absätze) (\d+(?:, \d+)*)/gu, (_, word, numbers) => `${word} ${numbers.split(", ").map(number => link("goto", paragraph(number), number)).join(", ")}`)
    .replace(/\b(Anlagen?) (\d+(?:(?:, | und )\d+)*)/gu, (_, word, numbers) => `${word} ${numbers.replace(/\d+/gu, number => link("evidence", attachment(number), number))}`);
  return `<ul class="investigation-issues">${issues.map(issue => `<li>△ ${linked(issue.message)}</li>`).join("")}</ul>`;
}

// Word-level comparison for "Neue Fassung": added words are marked, dropped
// ones struck through (longest common subsequence; paragraphs are short).
function investigationWordDiff(before, after, separate = false) {
  const a = String(before || "").split(/(\s+)/u).filter(Boolean), b = String(after || "").split(/(\s+)/u).filter(Boolean);
  if (a.length * b.length > 250000) {
    if (!separate) return escapeHtml(after);
    // Keep comparisons bounded for very long selections.
    let left = 0, right = 0;
    while (left < a.length && a[left] === b[left]) left++;
    while (right < Math.min(a.length,b.length)-left && a.at(-right-1) === b.at(-right-1)) right++;
    return [a,b].map(parts => escapeHtml(parts.slice(0,left).join("")) +
      "<mark>" + escapeHtml(parts.slice(left,parts.length-right).join("")) + "</mark>" +
      escapeHtml(parts.slice(parts.length-right).join("")));
  }
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  if (separate) {
    // Preserve each side verbatim, including whitespace, for the editor.
    const sides = ["", ""];
    const mark = word => /\S/u.test(word) ? "<mark>" + escapeHtml(word) + "</mark>" : word;
    let i = 0, j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && a[i] === b[j]) {
        sides[0] += escapeHtml(a[i++]);
        sides[1] += escapeHtml(b[j++]);
      } else if (j < b.length && (i === a.length || table[i][j+1] >= table[i+1][j])) {
        sides[1] += mark(b[j++]);
      } else sides[0] += mark(a[i++]);
    }
    return sides;
  }
  // Each changed stretch reads as "old (struck) → new (marked)", not word by word interleaved.
  let html = "", i = 0, j = 0, removed = [], added = [];
  const flush = () => {
    const words = list => list.join("").trim();
    if (removed.length && words(removed)) html += `${html && !/\s$/u.test(html) ? " " : ""}<del class="investigation-del">${escapeHtml(words(removed))}</del> `;
    if (added.length && words(added)) html += `${html && !/\s$/u.test(html) ? " " : ""}<ins class="investigation-ins">${escapeHtml(words(added))}</ins> `;
    removed = []; added = [];
  };
  while (i < a.length || j < b.length) {
    // A shared space inside a changed stretch belongs to it; only a shared word ends the stretch.
    if (i < a.length && j < b.length && a[i] === b[j] && !/\S/u.test(a[i]) && (removed.length || added.length)) { removed.push(a[i]); added.push(b[j]); i++; j++; }
    else if (i < a.length && j < b.length && a[i] === b[j]) { flush(); html += escapeHtml(b[j]); i++; j++; }
    else if (j < b.length && (i >= a.length || table[i][j + 1] >= table[i + 1][j])) { added.push(b[j]); j++; }
    else { removed.push(a[i]); i++; }
  }
  flush();
  return html;
}

// A click right after typing must reach its button: leaving the field
// re-renders the paragraph, which used to replace the button under the
// pointer and swallow the click ("Neu vorschlagen" did nothing). While a
// pointer is down, that render waits until the click has run.
let investigationPointerDown = false;
let investigationRenderAfterPointer = false;
function investigationPointerChanged(down) {
  investigationPointerDown = down;
  if (down || !investigationRenderAfterPointer) return;
  investigationRenderAfterPointer = false;
  setTimeout(() => { if (workView === "report" && isDocumentationCase()) renderInvestigationReport(); }, 0);
}

function revealInvestigationParagraph(id) {
  const article = [...elements.reportCanvas.querySelectorAll("[data-investigation-card]")].find(item => item.dataset.investigationCard === id);
  if (!article) return;
  article.scrollIntoView({ block: "center", behavior: "smooth" });
  article.classList.remove("investigation-flash");
  void article.offsetWidth;
  article.classList.add("investigation-flash");
  article.querySelector("[data-focus-report-context], header button, header")?.focus?.({ preventScroll: true });
  selectReportContext(id);
}

function cardContentText(module) {
  return cardAssets(module).flatMap(asset => asset.content?.parts || []).map(part => part.text).join("\n");
}

function cardContentState(asset) {
  const content = asset.content;
  if (!content || content.status === "pending") return { tone: "pending", label: "Inhalt wird gelesen …" };
  if (content.status === "ok") {
    const count = content.parts?.length || 0;
    const ocr = content.parts?.some(part => part.ocr);
    const unit = content.kind === "pdf" ? (count === 1 ? "Seite" : "Seiten") : count === 1 ? "Abschnitt" : "Abschnitte";
    return { tone: ocr ? "ocr" : "file", label: `${count} ${unit} · ${ocr ? "per OCR erkannt" : "aus Datei gelesen"}${content.truncated ? " · gekürzt" : ""}` };
  }
  if (content.status === "desktopOnly") return { tone: "muted", label: "Inhalt nur in der Desktop-App lesbar" };
  return { tone: "warning", label: "Inhalt nicht lesbar – bitte den relevanten Inhalt in die Notiz übertragen" };
}

async function readAssetContent(asset, caseId) {
  if (isDesktopApp && asset.storageRef?.kind === "desktop-file") {
    return JSON.parse(await desktopInvoke("extract_case_asset_text", { caseId, relativePath: asset.storageRef.path, fileName: asset.name || "anlage" }));
  }
  const extension = attachmentExtension(asset.name);
  if (!BROWSER_READABLE_EXTENSIONS.has(extension)) return { status: "desktopOnly" };
  await hydrateAsset(asset, caseId);
  const base64 = String(asset.dataUrl || "").split(",")[1];
  if (!base64) return { status: "error", reason: "unreadable" };
  const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
  const decoded = extension === "rtf" ? AttachmentText.rtf(AttachmentText.decode(bytes)) : AttachmentText.decode(bytes);
  const text = decoded.replace(/\u0000/g, "").trim();
  return text
    ? { status: "ok", kind: "text", truncated: text.length > CARD_CONTENT_TEXT_LIMIT, parts: [{ label: "Text", page: null, ocr: false, text: text.slice(0, CARD_CONTENT_TEXT_LIMIT) }] }
    : { status: "empty", kind: "text", parts: [] };
}

async function readCardContents(module, owner = project, { force = false } = {}) {
  if (module?.type !== "docCard") return;
  for (const asset of cardAssets(module)) {
    // Only the open case is saved. A result for a case that was left meanwhile
    // would reach just the overview cache and block the next desktop start
    // ("Ablage geschützt"). Its pending entries are read again on reopening.
    if (project !== owner) return;
    if (!force && asset.content && asset.content.status !== "pending") continue;
    const key = `${owner.id}/${asset.id}`;
    if (cardContentJobs.has(key)) continue;
    cardContentJobs.add(key);
    asset.content = { status: "pending" };
    refreshModuleAfterInput(module);
    let content;
    try {
      content = await readAssetContent(asset, owner.id);
    } catch {
      content = { status: "error", reason: "unreadable" };
    } finally {
      cardContentJobs.delete(key);
    }
    if (project !== owner) return;
    content.readAt = new Date().toISOString();
    asset.content = content;
    if (owner.modules.includes(module)) {
      refreshModuleAfterInput(module);
      if (selectedModuleId === module.id) renderInspector();
      scheduleSave();
    }
  }
}

function readPendingCardContents(owner = project) {
  if (!isDocumentationCase(owner)) return;
  for (const module of owner.modules) readCardContents(module, owner);
}

function renderCardContentSection(module) {
  const assets = cardAssets(module);
  if (!assets.length) return "";
  return `<section class="card-content-box"><div class="research-notes-heading"><strong>Dateiinhalt</strong><button type="button" class="button secondary small" data-card-content-reread>Erneut lesen</button></div>${assets.map(asset => {
    const state = cardContentState(asset);
    const parts = asset.content?.status === "ok" ? asset.content.parts || [] : [];
    return `<div class="card-content-asset"><div><strong>${escapeHtml(asset.name || "Datei")}</strong><span class="card-content-badge" data-tone="${state.tone}">${escapeHtml(state.label)}</span></div>${parts.map(part => `<details><summary>${escapeHtml(part.label || "Text")}${part.ocr ? " · OCR" : ""}</summary><p class="card-content-text">${escapeHtml(part.text)}</p></details>`).join("")}</div>`;
  }).join("")}<p class="hint">Herkunft: „aus Datei gelesen“ stammt aus dem Textinhalt der Datei, „per OCR erkannt“ aus der Texterkennung – Zahlen und Namen dort bitte prüfen. Eigene Angaben gehören in die Notiz.</p></section>`;
}

function renderCardSuggestions(module) {
  const suggestion = InvestigationReport.suggestKeyData(module);
  const passages = InvestigationReport.relevantPassages(module, { limit: 4 });
  const dateOffer = suggestion.date && suggestion.date !== module.values.cardDate;
  if (!dateOffer && !suggestion.persons.length && !passages.length) return "";
  return `<section class="card-content-box card-suggestions"><div class="research-notes-heading"><strong>Vorschläge aus der Datei</strong><span>ein Klick übernimmt</span></div>
    ${dateOffer ? `<div><button type="button" class="button secondary small" data-card-suggest-date="${escapeHtml(suggestion.date)}">Datum ${escapeHtml(InvestigationReport.germanDate(suggestion.date))} übernehmen</button></div>` : ""}
    ${suggestion.persons.length ? `<div class="card-suggest-persons">${suggestion.persons.map(name => `<button type="button" class="button secondary small" data-card-suggest-person="${escapeHtml(name)}">＋ ${escapeHtml(name)}</button>`).join("")}</div>` : ""}
    ${passages.length ? `<div class="card-passages"><span class="hint">Passende Stellen zur Notiz:</span>${passages.map(line => `<p><small>${escapeHtml(line.file)} · ${escapeHtml(line.label)}${line.ocr ? " · OCR" : ""}</small>${escapeHtml(line.text)}</p>`).join("")}</div>` : ""}
  </section>`;
}

// Card note: formatted on the canvas, plain text for the report. The formatted
// version only counts while it still matches the plain note (cardNote is what
// every report path reads); otherwise the plain note is shown.
function docNoteText(html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const lines = [];
  let inline = "";
  const finishLine = () => {
    if (inline) lines.push(inline);
    inline = "";
  };
  const visit = node => {
    if (node.nodeType === Node.TEXT_NODE) { inline += node.data; return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.localName === "br") { inline += "\n"; return; }

    const block = ["p", "h1", "h2", "li", "ul", "ol"].includes(node.localName);
    if (block) finishLine();
    for (const child of node.childNodes) {
      // A lone br is an intentional blank block. A trailing br after
      // text is the caret placeholder WebKit leaves, e.g. in list items.
      if (block && child === node.lastChild && child.localName === "br") {
        if (child === node.firstChild) lines.push("");
        break;
      }
      visit(child);
    }
    if (block) finishLine();
  };
  template.content.childNodes.forEach(visit);
  finishLine();
  return lines.join("\n").split("\n").map(line => line.trimEnd()).join("\n").replace(/^\n+|\n+$/g, "");
}
function docNoteHtml(module) {
  if (typeof module.values.cardNoteHtml !== "string") return "";
  const html = NoteEditor.sanitize(module.values.cardNoteHtml);
  const text = docNoteText(html);
  const plain = String(module.values.cardNote || "");
  // Earlier versions stripped blank lines from the plain copy of a rich note.
  return text === plain || text.replace(/\n{2,}/g, "\n") === plain ? html : "";
}

function renderDocNoteEditor(module) {
  return `<div class="field doc-note-field"><label id="docNoteLabel">Notiz</label>${NoteEditor.markup(module, { html: docNoteHtml(module) || NoteEditor.plain(module.values.cardNote), attribute: "data-doc-note" })}<span class="hint">Formatierung gilt nur im Canvas – der Bericht übernimmt den reinen Text.</span></div>`;
}

function bindDocNoteEditor(module) {
  const editor = elements.inspector.querySelector("[data-doc-note]");
  if (!editor) return;
  editor.setAttribute("aria-labelledby", "docNoteLabel");
  NoteEditor.bind(editor, (html, text) => {
    const plainOnly = !/<(strong|em|h1|h2|ul|ol|span)\b/u.test(html) && !/<\/p><p>/u.test(html);
    if (plainOnly) delete module.values.cardNoteHtml; else module.values.cardNoteHtml = html;
    module.values.cardNote = docNoteText(html);
    refreshModuleAfterInput(module);
    scheduleNoteSave();
  }, () => {}, () => scheduleSave());
}

// Further blocks of one card (Titel, Art, Notiz, Datum, Personen), e.g.
// several flats of one person without many cards. Canvas: alternating boxes
// below the card's own data. Report: told in order within the card's paragraph.
const DOC_BLOCK_FIELDS = ["title", "stepKind", "cardNote", "cardDate", "persons"];
const germanDocDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? value.split("-").reverse().join(".") : String(value || "").trim();
function docBlockLabel(block) {
  return docStepLabel({ values: { stepKind: block.stepKind || "" } });
}
function docBlocksMarkup(module) {
  const blocks = InvestigationReport.cardBlocks(module);
  if (!blocks.length) return "";
  return `<div class="doc-card-blocks">${blocks.map((block, index) => {
    const color = docStepColor({ values: { stepKind: block.stepKind || "" } });
    const facts = [germanDocDate(block.cardDate) && ["Datum", germanDocDate(block.cardDate)], String(block.persons || "").trim() && ["Personen", String(block.persons).trim()]].filter(Boolean);
    return `<section class="doc-card-block" data-block-tone="${index % 2}"${color ? ` style="--block-color:${color}"` : ""}>
      <header>${docBlockLabel(block) ? `<small>${escapeHtml(docBlockLabel(block))}</small>` : ""}<strong>${escapeHtml(String(block.title || "").trim() || "Weiterer Block")}</strong></header>
      ${facts.length ? `<dl>${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>` : ""}
      ${String(block.cardNote || "").trim() ? `<p>${escapeHtml(String(block.cardNote).trim())}</p>` : ""}
    </section>`;
  }).join("")}</div>`;
}

let armedDocBlockRemove = "";
function renderDocBlocksEditor(module) {
  const blocks = Array.isArray(module.values.blocks) ? module.values.blocks : [];
  const options = docStepOptions().filter(([key]) => key !== DOC_NEW_ENTRY);
  return `<section class="doc-blocks-editor" aria-label="Weitere Blöcke">
    <div class="research-notes-heading"><strong>Weitere Blöcke</strong><span>z. B. mehrere Wohnungen einer Person</span></div>
    ${blocks.map((block, index) => `<fieldset class="doc-block-editor" data-doc-block="${escapeHtml(block.id)}" data-block-tone="${index % 2}">
      <legend>Block ${index + 2}</legend>
      <label class="field">Titel<input data-block-field="title" value="${escapeHtml(block.title)}" placeholder="z. B. Wohnung Süd" /></label>
      <label class="field">Art des Schritts<select data-block-field="stepKind">${options.map(([key, label]) => `<option value="${escapeHtml(key)}" ${key === (block.stepKind || "") ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}</select></label>
      <label class="field">Notiz<textarea data-block-field="cardNote" rows="3">${escapeHtml(block.cardNote)}</textarea></label>
      <div class="doc-block-row"><label class="field">Datum<input type="date" data-block-field="cardDate" value="${escapeHtml(block.cardDate)}" /></label>
      <label class="field">Beteiligte Personen<input data-block-field="persons" value="${escapeHtml(block.persons)}" placeholder="Namen, durch Komma getrennt" /></label></div>
      <div class="inspector-actions">
        <button type="button" class="button secondary small" data-block-move="-1" ${index ? "" : "disabled"} aria-label="Block ${index + 2} nach oben">↑</button>
        <button type="button" class="button secondary small" data-block-move="1" ${index < blocks.length - 1 ? "" : "disabled"} aria-label="Block ${index + 2} nach unten">↓</button>
        <button type="button" class="button danger small ${armedDocBlockRemove === `${project.id}:${block.id}` ? "delete-armed" : ""}" data-block-remove>${armedDocBlockRemove === `${project.id}:${block.id}` ? "Wirklich entfernen?" : "Block entfernen"}</button>
      </div>
    </fieldset>`).join("")}
    <button type="button" class="button secondary small" data-block-add>＋ Block hinzufügen</button>
    <span class="hint">Jeder Block erscheint im Canvas als eigener Abschnitt und im Bericht im selben Absatz, in dieser Reihenfolge.</span>
  </section>`;
}

function bindDocBlocksEditor(module) {
  const section = elements.inspector.querySelector(".doc-blocks-editor");
  if (!section) return;
  const changed = () => { refreshModuleAfterInput(module); scheduleNoteSave(); };
  section.querySelector("[data-block-add]").addEventListener("click", () => {
    const block = { id: createId(), ...Object.fromEntries(DOC_BLOCK_FIELDS.map(key => [key, ""])) };
    (module.values.blocks ||= []).push(block);
    armedDocBlockRemove = "";
    renderInspector(); scheduleSave();
    requestAnimationFrame(() => elements.inspector.querySelector(`[data-doc-block="${CSS.escape(block.id)}"] [data-block-field="title"]`)?.focus());
  });
  section.querySelectorAll("[data-doc-block]").forEach(fieldset => {
    const blocks = module.values.blocks || [];
    const index = blocks.findIndex(block => block.id === fieldset.dataset.docBlock);
    const block = blocks[index];
    if (!block) return;
    fieldset.querySelectorAll("[data-block-field]").forEach(control => control.addEventListener("input", () => { block[control.dataset.blockField] = control.value; changed(); }));
    fieldset.querySelectorAll("[data-block-move]").forEach(button => button.addEventListener("click", () => {
      const target = index + Number(button.dataset.blockMove);
      if (target < 0 || target >= blocks.length) return;
      [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
      renderInspector(); changed();
      elements.inspector.querySelector(`[data-doc-block="${CSS.escape(block.id)}"] [data-block-move="${button.dataset.blockMove}"]:not([disabled])`)?.focus();
    }));
    fieldset.querySelector("[data-block-remove]").addEventListener("click", () => {
      if (armedDocBlockRemove !== `${project.id}:${block.id}`) { armedDocBlockRemove = `${project.id}:${block.id}`; renderInspector(); return; }
      armedDocBlockRemove = "";
      blocks.splice(index, 1);
      if (!blocks.length) delete module.values.blocks;
      renderInspector(); changed(); showToast("Block entfernt");
    });
  });
}

function createDocCard(values = {}) {
  return { id: createId(), type: "docCard", values: { title: "", cardNote: "", cardDate: "", persons: "", includeInReport: false, relationBasis: [], canvasWidth: 290, ...values }, narrative: "", autoText: false, images: [], attachments: [] };
}

// "Im Bericht" / "Nur Canvas" for one card: the card stays on the canvas,
// the report leaves it out and bridges arrows through it.
function setDocCardInReport(module, included) {
  if (included) delete module.values.reportExcluded; else module.values.reportExcluded = true;
  if (workView === "report") renderInvestigationReport(); else renderCanvas();
  if (selectedModuleId === module.id) renderInspector();
  scheduleSave();
  showToast(included ? "Kärtchen wird im Bericht ausgegeben" : "Kärtchen bleibt nur im Canvas");
}

function addDocCard(logicalPosition = null) {
  const module = createDocCard();
  project.modules.push(module);
  const index = project.modules.length - 1;
  project.canvas.positions[module.id] = logicalPosition ? { x: logicalPosition.x, y: logicalPosition.y } : { x: 220 + (index % 3) * 315, y: -60 + Math.floor(index / 3) * 280 };
  selectedModuleId = module.id;
  inspectorTab = "data";
  renderWorkContent();
  openModuleDetails(module.id);
  scheduleSave();
  requestAnimationFrame(() => { if (selectedModuleId === module.id) elements.inspector.querySelector("[data-inspector-panel='data'] [data-field='title']")?.focus(); });
  showToast("Kärtchen hinzugefügt");
  return module;
}

// Optional Recherchebericht for documentation cases. Each card
// gets a rule-based paragraph proposal (InvestigationReport); only an explicit
// "Übernehmen" stores text. Changes to a card mark its paragraph as stale.
function validInvestigation(value) {
  const record = item => item && typeof item === "object" && !Array.isArray(item);
  if (!record(value) || (value.paragraphs != null && !record(value.paragraphs))) return false;
  for (const paragraph of Object.values(value.paragraphs || {})) {
    if (!record(paragraph) || !["accepted", "rejected"].includes(paragraph.status) || typeof paragraph.fingerprint !== "string"
      || (paragraph.text != null && typeof paragraph.text !== "string") || (paragraph.confirmedIssues != null && typeof paragraph.confirmedIssues !== "boolean")
      || (paragraph.bound != null && typeof paragraph.bound !== "boolean")) return false;
  }
  if (value.evidence != null && !InvestigationReport.validEvidence(value.evidence)) return false;
  for (const list of [value.vocabulary?.steps, value.vocabulary?.arrows]) {
    if (!Array.isArray(list)) continue;
    const ids = list.filter(validDocVocabularyEntry).map(docVocabularyId);
    if (new Set(ids).size !== ids.length) return false;
  }
  const basis = value.resultsBasis;
  if (basis != null && !(record(basis) && basis.version === 1 && typeof basis.fingerprint === "string"
    && Number.isInteger(basis.used) && Number.isInteger(basis.total) && basis.used >= 0 && basis.used <= basis.total)) return false;
  return ["results", "assessment"].every(key => value[key] == null || typeof value[key] === "string");
}

// "Art des Schritts" and "Pfeil hierher": the fixed lists plus the officer's own
// entries, kept per case for reuse. Own entries show on the canvas only; the
// report words them neutrally (InvestigationReport treats unknown keys as "").
const DOC_CUSTOM_PREFIX = "eigen:";
const DOC_NEW_ENTRY = "__eigen";
// Automatic card colour per step; a colour chosen under "Canvas" wins.
const DOC_STEP_COLORS = { anzeige: "#9a3b3b", vernehmung: "#2b6a8c", auskunft: "#5f4f98", datentraeger: "#2f7552", chat: "#21767d", foto: "#9a5f22", sicherstellung: "#7a4630", vermerk: "#5d6340" };
const DOC_CUSTOM_COLOR = "#4f5b93";
const docColor = value => /^#[0-9a-f]{6}$/i.test(String(value || "")) ? String(value).toLowerCase() : "";
const validDocVocabularyEntry = item => item && typeof item.id === "string" && item.id && typeof item.label === "string" && item.label.trim();
const docVocabularyId = item => item.id.slice(0, 80);
function normalizeDocVocabulary(value) {
  const entries = (list, withColor) => (Array.isArray(list) ? list : [])
    .filter(validDocVocabularyEntry)
    .map(item => ({ id: docVocabularyId(item), label: item.label.replace(/\s+/g, " ").trim().slice(0, 60), ...(withColor ? { color: docColor(item.color) || DOC_CUSTOM_COLOR } : {}) }));
  const steps = entries(value?.steps, true), arrows = entries(value?.arrows, false);
  return steps.length || arrows.length ? { steps, arrows } : null;
}
function docVocabulary(owner = project) { return owner?.investigation?.vocabulary || { steps: [], arrows: [] }; }
function docCustomEntry(kind, key, owner = project) {
  if (!String(key || "").startsWith(DOC_CUSTOM_PREFIX)) return null;
  return docVocabulary(owner)[kind].find(item => item.id === key.slice(DOC_CUSTOM_PREFIX.length)) || null;
}
const docStepOptions = () => [...InvestigationReport.STEP_KINDS, ...docVocabulary().steps.map(item => [DOC_CUSTOM_PREFIX + item.id, item.label]), [DOC_NEW_ENTRY, "Eigene Art …"]];
const docArrowOptions = () => [...InvestigationReport.ARROW_WORDINGS, ...docVocabulary().arrows.map(item => [DOC_CUSTOM_PREFIX + item.id, item.label]), [DOC_NEW_ENTRY, "Eigener Text …"]];
function docStepLabel(module) {
  const key = module?.values?.stepKind || "";
  return docCustomEntry("steps", key)?.label || InvestigationReport.STEP_KINDS.find(([item]) => item === key && item)?.[1] || "";
}
function docArrowLabel(module) {
  return docCustomEntry("arrows", module?.values?.arrowWording)?.label || InvestigationReport.arrowLabel(module);
}
function docStepColor(module) {
  const key = module?.values?.stepKind || "";
  return docCustomEntry("steps", key)?.color || DOC_STEP_COLORS[key] || "";
}
// The colour a card is drawn with: its own, otherwise the colour of its step.
function docCardColor(module) {
  return module?.type === "docCard" ? docColor(module.values.canvasColor) || docStepColor(module) : module?.values?.canvasColor || "";
}
// Adds an own entry (or reuses one with the same name) and returns its key.
function addDocVocabularyEntry(kind, label, color = "") {
  const text = String(label || "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!text) return "";
  const vocabulary = project.investigation.vocabulary ||= { steps: [], arrows: [] };
  const same = vocabulary[kind].find(item => item.label.toLocaleLowerCase("de-DE") === text.toLocaleLowerCase("de-DE"));
  if (same) { if (kind === "steps" && docColor(color)) same.color = docColor(color); return DOC_CUSTOM_PREFIX + same.id; }
  const entry = { id: createId(), label: text, ...(kind === "steps" ? { color: docColor(color) || DOC_CUSTOM_COLOR } : {}) };
  vocabulary[kind].push(entry);
  return DOC_CUSTOM_PREFIX + entry.id;
}

function renderDocCustomEntry(module, key) {
  const kind = key === "stepKind" ? "steps" : "arrows";
  const entry = docCustomEntry(kind, module.values[key]);
  const placeholder = kind === "steps" ? "Eigene Art, z. B. Wohnungsdurchsuchung" : "Eigener Text, z. B. Weiterer Hinweis";
  return `<div class="doc-custom-entry" data-doc-custom="${key}" hidden>
      <input type="text" data-doc-custom-label maxlength="60" placeholder="${placeholder}" aria-label="${kind === "steps" ? "Eigene Art des Schritts" : "Eigener Pfeiltext"}" />
      ${kind === "steps" ? `<input type="color" data-doc-custom-color value="${DOC_CUSTOM_COLOR}" aria-label="Farbe der eigenen Art" title="Farbe" />` : ""}
      <button type="button" class="button primary small" data-doc-custom-add>Hinzufügen</button><button type="button" class="button secondary small" data-doc-custom-cancel>Abbrechen</button>
    </div>
    ${entry ? `<div class="doc-custom-current" data-doc-custom-current="${key}">${kind === "steps" ? `<label>Farbe dieser Art <input type="color" data-doc-step-color value="${escapeHtml(entry.color)}" /></label>` : ""}
      <button type="button" class="button secondary small" data-doc-custom-rename>Umbenennen</button>
      <button type="button" class="button danger small ${armedDocVocabularyRemove === `${project.id}:${module.values[key]}` ? "delete-armed" : ""}" data-doc-custom-remove>${armedDocVocabularyRemove === `${project.id}:${module.values[key]}` ? `Wirklich löschen? (${docVocabularyUsage(kind, module.values[key])} ${docVocabularyUsage(kind, module.values[key]) === 1 ? "Kärtchen" : "Kärtchen"})` : "Löschen"}</button>
      <div class="doc-custom-entry" data-doc-custom-rename-form hidden><input type="text" data-doc-custom-rename-label maxlength="60" value="${escapeHtml(entry.label)}" aria-label="Neuer Name" /><button type="button" class="button primary small" data-doc-custom-rename-save>Speichern</button><button type="button" class="button secondary small" data-doc-custom-rename-cancel>Abbrechen</button></div>
    </div>` : ""}`;
}

// Own entries can be renamed (everywhere in the case) or deleted; cards that
// used a deleted entry fall back to "Allgemein" / "führte zu".
let armedDocVocabularyRemove = "";
function docVocabularyUsage(kind, key) {
  const field = kind === "steps" ? "stepKind" : "arrowWording";
  return project.modules.filter(card => card.type === "docCard"
    && (card.values[field] === key || (kind === "steps" && (card.values.blocks || []).some(block => block.stepKind === key)))).length;
}
function renameDocVocabularyEntry(kind, key, label) {
  const entry = docCustomEntry(kind, key);
  const text = String(label || "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!entry || !text) return "empty";
  if (docVocabulary()[kind].some(item => item !== entry && item.label.toLocaleLowerCase("de-DE") === text.toLocaleLowerCase("de-DE"))) return "taken";
  entry.label = text;
  return "ok";
}
function removeDocVocabularyEntry(kind, key) {
  const vocabulary = project.investigation.vocabulary;
  if (!vocabulary) return;
  vocabulary[kind] = vocabulary[kind].filter(item => DOC_CUSTOM_PREFIX + item.id !== key);
  const field = kind === "steps" ? "stepKind" : "arrowWording";
  for (const card of project.modules.filter(item => item.type === "docCard")) {
    if (card.values[field] === key) delete card.values[field];
    if (kind === "steps") for (const block of card.values.blocks || []) if (block.stepKind === key) block.stepKind = "";
  }
  if (!vocabulary.steps.length && !vocabulary.arrows.length) delete project.investigation.vocabulary;
}
function refreshDocCards() {
  for (const card of project.modules) if (card.type === "docCard") refreshModuleAfterInput(card);
  requestCanvasEdgesRender();
}

function openDocCustomEntry(key) {
  const form = elements.inspector.querySelector(`[data-doc-custom="${key}"]`);
  if (!form) return;
  form.hidden = false;
  form.querySelector("[data-doc-custom-label]").focus();
}

function bindDocCustomEntries(module) {
  elements.inspector.querySelectorAll("[data-doc-custom]").forEach(form => {
    const key = form.dataset.docCustom, kind = key === "stepKind" ? "steps" : "arrows";
    const input = form.querySelector("[data-doc-custom-label]");
    const add = () => {
      const value = addDocVocabularyEntry(kind, input.value, form.querySelector("[data-doc-custom-color]")?.value);
      if (!value) { showToast("Bitte zuerst einen Text eingeben."); input.focus(); return; }
      module.values[key] = value;
      renderInspector(); refreshModuleAfterInput(module); scheduleSave();
      showToast(kind === "steps" ? "Eigene Art gespeichert – für diesen Vorgang wählbar" : "Eigener Pfeiltext gespeichert – für diesen Vorgang wählbar");
    };
    form.querySelector("[data-doc-custom-add]").addEventListener("click", add);
    input.addEventListener("keydown", event => {
      if (event.key === "Enter") { event.preventDefault(); add(); }
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); form.hidden = true; }
    });
    form.querySelector("[data-doc-custom-cancel]").addEventListener("click", () => { form.hidden = true; input.value = ""; });
  });
  elements.inspector.querySelectorAll("[data-doc-custom-current]").forEach(box => {
    const field = box.dataset.docCustomCurrent, kind = field === "stepKind" ? "steps" : "arrows", key = module.values[field];
    const form = box.querySelector("[data-doc-custom-rename-form]"), input = box.querySelector("[data-doc-custom-rename-label]");
    box.querySelector("[data-doc-custom-rename]").addEventListener("click", () => { form.hidden = false; input.focus(); input.select(); });
    const save = () => {
      const result = renameDocVocabularyEntry(kind, key, input.value);
      if (result === "empty") { showToast("Bitte einen Namen eingeben."); input.focus(); return; }
      if (result === "taken") { showToast("Diesen Namen gibt es schon – bitte einen anderen wählen."); input.focus(); return; }
      renderInspector(); refreshDocCards(); scheduleSave(); showToast("Umbenannt – gilt für alle Kärtchen im Vorgang");
    };
    box.querySelector("[data-doc-custom-rename-save]").addEventListener("click", save);
    input.addEventListener("keydown", event => {
      if (event.key === "Enter") { event.preventDefault(); save(); }
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); form.hidden = true; }
    });
    box.querySelector("[data-doc-custom-rename-cancel]").addEventListener("click", () => { form.hidden = true; });
    box.querySelector("[data-doc-custom-remove]").addEventListener("click", () => {
      // Bound to this case: a copy of the case shares the same keys.
      if (armedDocVocabularyRemove !== `${project.id}:${key}`) { armedDocVocabularyRemove = `${project.id}:${key}`; renderInspector(); return; }
      armedDocVocabularyRemove = "";
      removeDocVocabularyEntry(kind, key);
      renderInspector(); refreshDocCards(); scheduleSave();
      showToast(kind === "steps" ? "Eigene Art gelöscht – betroffene Kärtchen sind wieder „Allgemein“" : "Eigener Pfeiltext gelöscht – betroffene Pfeile heißen wieder „führte zu“");
    });
  });
  elements.inspector.querySelector("[data-doc-step-color]")?.addEventListener("input", event => {
    const entry = docCustomEntry("steps", module.values.stepKind);
    if (!entry || !docColor(event.target.value)) return;
    entry.color = docColor(event.target.value);
    for (const card of project.modules) if (card.type === "docCard" && card.values.stepKind === module.values.stepKind) refreshModuleAfterInput(card);
    scheduleSave();
  });
}

function normalizeInvestigation(value) {
  const paragraphs = {};
  for (const [id, paragraph] of Object.entries(value?.paragraphs || {})) paragraphs[id] = { ...paragraph };
  const basis = value?.resultsBasis;
  const evidence = (value?.evidence || []).map(({ paragraphId, sourceId, assetId, sha256, page, crop, mark, sheet, range, marks }) => ({
    paragraphId, sourceId, assetId, sha256, page, ...(crop ? { crop: [...crop] } : {}), ...(mark ? { mark: [...mark] } : {}),
    ...(sheet != null ? { sheet, range, ...(marks?.length ? { marks: [...marks] } : {}) } : {}),
  }));
  const vocabulary = normalizeDocVocabulary(value?.vocabulary);
  const paragraphOrder = Array.isArray(value?.paragraphOrder)
    ? [...new Set(value.paragraphOrder.filter(id => typeof id === "string" && id))] : [];
  return { paragraphs, ...(paragraphOrder.length ? { paragraphOrder } : {}), ...(evidence.length ? { evidence } : {}), ...(vocabulary ? { vocabulary } : {}), results: typeof value?.results === "string" ? value.results : "", assessment: typeof value?.assessment === "string" ? value.assessment : "",
    // Basis of an inserted summary (see InvestigationReport.resultsStatus); only kept when complete.
    ...(basis && typeof basis.fingerprint === "string" && Number.isInteger(basis.used) && Number.isInteger(basis.total)
      ? { resultsBasis: { version: 1, fingerprint: basis.fingerprint, used: basis.used, total: basis.total } } : {}) };
}

let cardFileDetailsOpen = false;
const investigationDrafts = new Map();
const investigationAiDrafts = new Set();
// A model answer that arrives after the officer kept working on the paragraph
// (typed, accepted or rejected it) is shown separately, never put in its place.
const investigationAiPending = new Map();
const investigationAiNotices = new Map();
const investigationWishes = new Map();
let investigationModelBusy = "";
let investigationSummary = null;
let investigationFlow = null;
let armedInvestigationAccept = "";
const investigationDraftSelections = new Map();
const investigationDraftKey = cardId => `${project.id}:${cardId}`;
// Words of the draft and of the own phrases are known; only other new wording is flagged.
const investigationBaseline = proposal => [proposal, ...(profileStore.phrases || []).map(phrase => phrase.text)].join("\n");

// Numbered references in unsaved drafts must still point to the same cards
// after a change of order. Resolve them only after the new outline is built.
function reorderInvestigation(sourceId, targetId, placement, reset = false) {
  const investigation = project.investigation;
  const before = InvestigationReport.buildOutline(project);
  const cards = before.entries.map(entry => entry.card);
  if (!reset && !ReportWorkspace.reorder(cards, sourceId, targetId, placement)) return false;

  const drafts = [];
  for (const entry of before.entries) {
    const id = entry.card.id;
    const record = investigation.paragraphs[id];
    // Before ID-bound references were introduced, accepted texts included
    // literal numbers. Never promote stale or unreviewed content.
    if (record && !record.bound && InvestigationReport.paragraphState(entry, record).status === "accepted") {
      Object.assign(record, InvestigationReport.acceptedRecord(entry, record.text));
    }
    const key = investigationDraftKey(id);
    for (const store of [investigationDrafts, investigationAiPending]) {
      if (store.has(key)) drafts.push({ store, key, text: InvestigationReport.bindNumbers(store.get(key), before) });
    }
  }
  if (reset) delete investigation.paragraphOrder;
  else {
    // Keep temporarily excluded cards in their slots. A new card joins at
    // the end of the manual sequence until the automatic order is restored.
    const ids = cards.map(card => card.id);
    const active = new Set(ids);
    const known = new Set([...project.modules, ...(project.canvas.groups || [])].map(item => item.id));
    const prior = (investigation.paragraphOrder || []).filter(id => known.has(id));
    let index = 0;
    investigation.paragraphOrder = prior.map(id => active.has(id) ? ids[index++] : id).concat(ids.slice(index));
  }
  if (drafts.length) {
    const after = InvestigationReport.buildOutline(project);
    for (const { store, key, text } of drafts) store.set(key, InvestigationReport.resolveNumbers(text, after));
  }
  armedInvestigationAccept = "";
  return true;
}

// Replacing the report removes a focused text field, whose "change" event asks
// for another render while the first is still writing innerHTML; the browser
// then aborts the first (seen while "Verlauf glätten" re-rendered during
// typing). A request during a render runs once right after it.
let investigationRendering = false, investigationRenderAgain = false;
function renderInvestigationReport() {
  if (investigationRendering) { investigationRenderAgain = true; return; }
  investigationRendering = true;
  try { renderInvestigationReportNow(); }
  finally { investigationRendering = false; }
  if (investigationRenderAgain) { investigationRenderAgain = false; renderInvestigationReport(); }
}

function investigationEvidenceLines(id, investigation, outline, plan) {
  const selections = (investigation.evidence || []).filter(item => item.paragraphId === id);
  const unresolved = selections.some(item => !InvestigationReport.evidenceSource(item, outline));
  const refs = InvestigationReport.evidenceReference(plan.byParagraph.get(id));
  return `<div class="investigation-evidence-actions">
    <button type="button" class="button secondary small" data-investigation-select-evidence>Anlage auswählen</button>
    ${refs ? `<p class="investigation-evidence-reference">${escapeHtml(refs)}</p>` : selections.length ? `<span class="hint">${storageCount(selections.length, "Anlage gewählt", "Anlagen gewählt")}</span>` : ""}
    ${unresolved ? '<p class="hint" role="status">Eine gewählte Anlage fehlt, wurde geändert oder ist ausgeschlossen. Auswahl prüfen.</p>' : ""}
  </div>`;
}

function investigationAttachmentTable(outline, plan) {
  const row = (number, title, date, details) => `<tr><td>${escapeHtml(number)}</td><td>${escapeHtml(title)}</td><td>${escapeHtml(date || "—")}</td><td>${details}</td></tr>`;
  const body = outline.attachments.map(item => row(item.number, item.title, item.date,
    item.files.map(file => escapeHtml(file.name)).join("<br>"))).join("")
    + plan.entries.map(item => row(item.number, InvestigationReport.cardTitle(item.card), InvestigationReport.germanDate(item.card.values?.cardDate),
      escapeHtml(`${item.asset.name || "Datei"} · ${InvestigationReport.evidenceDescription(item)}`))).join("");
  return `<table class="investigation-attachments"><thead><tr><th>Anlage</th><th>Bezeichnung</th><th>Datum</th><th>Datei / Fundstelle</th></tr></thead><tbody>${body}</tbody></table>`;
}

function renderInvestigationReportNow() {
  const outline = InvestigationReport.buildOutline(project);
  const investigation = project.investigation ||= normalizeInvestigation();
  const accepted = InvestigationReport.outputParagraphs(project, investigation, outline);
  const evidence = InvestigationReport.evidencePlan(outline, investigation, accepted);
  const openDetails = (selector) => new Set([...elements.reportCanvas.querySelectorAll(selector)]
    .map(details => details.closest("[data-investigation-card]")?.dataset.investigationCard));
  const openEditors = openDetails("[data-investigation-edit][open]");
  const openCards = openDetails("[data-investigation-open][open]");
  const statusLabels = { proposal: "Regelentwurf", accepted: "Verwendete Fassung", stale: "Grundlage geändert", rejected: "Abgelehnt" };
  const entryMarkup = entry => {
    const id = entry.card.id;
    const heading = reportContextHeading(`${entry.number}. ${InvestigationReport.cardTitle(entry.card)}`);
    const state = InvestigationReport.paragraphState(entry, investigation.paragraphs[id]);
    const proposal = InvestigationReport.proposeParagraph(entry, outline);
    const key = investigationDraftKey(id);
    if (state.status === "rejected") {
      return `<article class="investigation-paragraph" data-investigation-card="${escapeHtml(id)}" data-status="rejected"><header>${heading}<span class="investigation-status">${statusLabels.rejected}</span></header>${investigation.paragraphs[id]?.text ? `<details><summary>Abgelehnten Text anzeigen</summary><p class="investigation-reading">${escapeHtml(InvestigationReport.resolveNumbers(investigation.paragraphs[id].text, outline))}</p></details>` : ""}<div class="inspector-actions"><button type="button" class="button secondary small" data-investigation-restore>Wieder anbieten</button></div></article>`;
    }
    const draft = investigationDrafts.get(key);
    const text = draft ?? (state.status === "accepted" ? state.text : proposal);
    const issues = InvestigationReport.checkParagraph(text, entry, outline, investigationAiDrafts.has(investigationDraftKey(id)) ? { baseline: investigationBaseline(proposal) } : {});
    const armed = armedInvestigationAccept === id;
    const changed = state.status === "accepted" && text !== state.text;
    const isAi = investigationAiDrafts.has(key);
    const isManualDraft = draft != null && text !== (state.status === "accepted" ? state.text : proposal);
    // "Im Bericht" shows what the copied text contains; below it, only when
    // something differs, the new version with its changes marked.
    const pendingVersion = state.status !== "accepted" || changed;
    // Changes are marked against the report text, a stale paragraph's former text, or the rule draft.
    const diffBase = state.status === "accepted" || (state.status === "stale" && state.text) ? state.text : (isAi || isManualDraft) ? proposal : null;
    const empty = !text.trim();
    return `<article class="investigation-paragraph" data-investigation-card="${escapeHtml(id)}" data-status="${state.status}">
      <header>${heading}<span class="investigation-status" ${isAi ? "data-investigation-ai-status" : ""}>${isAi ? InvestigationReport.aiStatus(issues) : isManualDraft ? "Manueller Entwurf" : statusLabels[state.status]}</span></header>
      ${state.status === "accepted"
        ? `<div class="investigation-in-report" data-investigation-in-report><span class="investigation-block-label">Im Bericht</span><p class="investigation-reading" data-investigation-reading>${escapeHtml(state.text)}</p></div>`
        : state.status === "stale" && state.text
        ? `<div class="investigation-in-report is-stale" data-investigation-in-report><span class="investigation-block-label">Bisherige Fassung<small>${state.missingReference ? "Verweis nicht mehr auflösbar – bis zur Klärung nicht im Export" : "Grundlage geändert – bis zur Übernahme nicht im Export"}</small></span><p class="investigation-reading" data-investigation-reading>${escapeHtml(state.text)}</p></div>`
        : `<div class="investigation-in-report is-empty" data-investigation-in-report><span class="investigation-block-label">Noch nicht im Bericht</span></div>`}
      ${investigationAiNotices.has(key) ? `<p class="hint" role="status" data-investigation-ai-notice>${escapeHtml(investigationAiNotices.get(key))}</p>` : ""}
      ${pendingVersion ? `<div class="investigation-new-version${isAi || isManualDraft ? " is-changed" : ""}" data-investigation-new-version>
        <span class="investigation-block-label">${isAi ? `Neue Fassung · KI` : isManualDraft ? "Neue Fassung · eigene Änderung" : "Vorschlag · Regelentwurf"}<small>noch nicht übernommen</small></span>
        <p class="investigation-reading" data-investigation-draft>${empty ? '<em class="hint">Leer – mit „Vorschlag neu erzeugen“ neu füllen oder mit „Ablehnen“ aus dem Bericht nehmen.</em>' : diffBase != null && diffBase !== text ? investigationWordDiff(diffBase, text) : escapeHtml(text)}</p>
        ${investigationIssueList(issues.filter(issue => !(empty && issue.code === "empty")), outline)}
        <div class="inspector-actions"><button type="button" class="button ${armed ? "danger" : "primary"} small" data-investigation-accept ${empty ? "disabled" : ""}>${armed ? "Trotz Hinweis übernehmen" : "Übernehmen"}</button>${draft != null && (isAi || isManualDraft) ? `<button type="button" class="button secondary small" data-investigation-discard>Verwerfen</button>` : ""}</div>
      </div>` : ""}
      ${investigationAiPending.has(investigationDraftKey(id)) ? `<div class="investigation-bullets" data-investigation-ai-pending><strong>KI-Vorschlag zu einer früheren Fassung – dein Text bleibt unverändert</strong><p class="card-content-text">${escapeHtml(investigationAiPending.get(investigationDraftKey(id)))}</p><div class="inspector-actions"><button type="button" class="button secondary small" data-investigation-ai-insert>Einsetzen</button><button type="button" class="button secondary small" data-investigation-ai-dismiss>Verwerfen</button></div></div>` : ""}
      <details data-investigation-edit ${openEditors.has(id) ? "open" : ""}>
        <summary>Absatz bearbeiten</summary>
        <textarea data-investigation-text aria-label="Absatz ${entry.number}">${escapeHtml(text)}</textarea>
        <div class="inspector-actions">
        <button type="button" class="button secondary small" data-investigation-reset>Vorschlag neu erzeugen</button>
        <span class="investigation-ai"><input type="text" data-investigation-wish maxlength="200" placeholder="Wunsch, z. B. kürzer" aria-label="Wunsch an die Formulierung" value="${escapeHtml(investigationWishes.get(investigationDraftKey(id)) || "")}" /><button type="button" class="button secondary small" data-investigation-ai ${investigationModelBusy ? "disabled" : ""}>${investigationModelBusy === id ? "KI formuliert …" : "Mit KI formulieren"}</button></span>
        ${reportPhrasePicker("data-investigation-phrase")}
        <button type="button" class="button secondary small" data-investigation-reject>Ablehnen</button>
        </div>
      </details>
      ${investigationEvidenceLines(id, investigation, outline, evidence)}
      <details data-investigation-open ${openCards.has(id) ? "open" : ""}>
        <summary>Kärtchen öffnen</summary>
        <div class="investigation-hints">
          ${entry.card.values.cardNote ? `<p class="investigation-reading">${escapeHtml(entry.card.values.cardNote)}</p>` : ""}
          ${entry.predecessors.length ? `<p>Verknüpft mit ${escapeHtml(entry.predecessors.map(InvestigationReport.cardTitle).join(", "))}</p>` : ""}
          ${entry.card.members ? `<p>Gruppe mit ${entry.card.members.length} ${entry.card.members.length === 1 ? "Kärtchen" : "Kärtchen"}: ${escapeHtml(entry.card.members.map(InvestigationReport.cardTitle).join(", "))}</p><p class="hint">Ein Pfeil führt im Canvas zur ganzen Gruppe – deshalb ein Absatz mit Liste. Wird der Pfeil gelöst, erhält jedes Kärtchen wieder einen eigenen Absatz.</p>` : ""}
          <div class="inspector-actions">
            ${cardAssets(entry.card).map(asset => `<button type="button" class="button secondary small" data-investigation-asset="${escapeHtml(asset.id)}">${escapeHtml(asset.name)}</button>`).join("")}
            ${entry.card.members ? "" : `<button type="button" class="button secondary small" data-investigation-canvas>Im Canvas zeigen</button>
            <button type="button" class="button secondary small" data-investigation-exclude>Nicht in den Bericht</button>`}
          </div>
        </div>
      </details>
    </article>`;
  };
  const section = (heading, body, hint = "") => `<section class="investigation-section"><h3>${heading}</h3>${hint ? `<p class="hint">${hint}</p>` : ""}${body}</section>`;
  const empty = text => `<p class="hint">${text}</p>`;
  // Not part of the text: hints on cards that are not connected or not readable.
  const points = InvestigationReport.openPoints(project, outline);
  const pending = InvestigationReport.pendingCount(project, investigation);
  // Background updates (file reading, saves) must not steal focus while typing.
  const active = elements.reportCanvas.contains(document.activeElement) ? document.activeElement : null;
  const focusKey = active && ["data-investigation-text", "data-investigation-wish", "data-investigation-field"].find(name => active.hasAttribute(name));
  const focusCard = active?.closest("[data-investigation-card]")?.dataset.investigationCard || "";
  const focusField = active?.dataset.investigationField || "";
  const selection = focusKey && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
  const scrollTop = elements.reportCanvas.scrollTop;
  const summary = investigationSummary?.projectId === project.id ? investigationSummary : null;
  // A proposal with open hints says so on its button: inserting it stays a conscious decision.
  const summaryHints = summary ? summary.issues.length + (summary.cut ? 1 : 0) : 0;
  // Ergebnisse rest on the copied Rechercheverlauf; an inserted summary keeps its basis.
  const outputCount = accepted.length;
  const resultsStatus = InvestigationReport.resultsStatus(project, investigation, outline);
  const resultsStatusMarkup = resultsStatus && (resultsStatus.changed || resultsStatus.partial) ? `<div class="investigation-hints" data-investigation-results-status>
      <strong>Ergebnisse prüfen</strong><ul>
      ${resultsStatus.changed ? "<li>Grundlage geändert: Seit dem Einfügen der Zusammenfassung wurden übernommene Absätze geändert, ergänzt oder entfernt. Dein Text bleibt unverändert.</li>" : ""}
      ${resultsStatus.partial ? `<li>Die eingefügte Zusammenfassung beruht nur auf ${resultsStatus.used} von ${resultsStatus.total} Absätzen.</li>` : ""}
      </ul><div class="inspector-actions"><button type="button" class="button secondary small" data-investigation-results-checked>Geprüft – Hinweis ausblenden</button></div></div>` : "";
  elements.reportCanvas.innerHTML = `<div class="investigation-report">
    <div class="investigation-toolbar"><div><strong>Recherchebericht</strong><span>${pending ? `${pending} ${pending === 1 ? "Absatz" : "Absätze"} noch zu prüfen – fehl${pending === 1 ? "t" : "en"} im Export` : "Alle Absätze geprüft"}</span></div>
      <div class="inspector-actions"><button type="button" class="button secondary small" data-investigation-export>Als Textdatei sichern</button><button type="button" class="button primary small" data-investigation-pdf>Als PDF sichern</button></div></div>
    ${points.length ? `<div class="investigation-hints">${reportReviewDisclosure("documentation", "Hinweise – nicht Teil des Berichts",
      storageCount(points.length, "Hinweis", "Hinweise"), points.map(point => `<li>${escapeHtml(point)}</li>`).join(""))}</div>` : ""}
    ${section("Rechercheverlauf", `<button type="button" class="button secondary small" data-report-phrase-settings>Formulierungsbausteine</button>${outline.entries.length > 1 ? `<div class="inspector-actions investigation-flow">${investigationFlow ? `<span>KI glättet Absatz ${investigationFlow.done + 1} von ${investigationFlow.total} …</span><button type="button" class="button secondary small" data-investigation-flow-stop>Anhalten</button>` : `<button type="button" class="button secondary small" data-investigation-flow ${investigationModelBusy ? "disabled" : ""}>Verlauf glätten (KI)</button><span class="hint">Schlägt flüssigere Übergänge vor – jeder Absatz einzeln zu prüfen.</span>`}</div>` : ""}${outline.entries.map(entryMarkup).join("") || empty("Noch kein Verlauf: Kärtchen mit Pfeilen „führte zu“ verbinden.")}`, "Ein Absatz pro Kärtchen. Die Gliederung bestimmt die Reihenfolge. Erst „Übernehmen“ nimmt den Absatz in den Bericht auf.")}
    ${section("Ergebnisse", `<textarea data-investigation-field="results" aria-label="Ergebnisse">${escapeHtml(investigation.results)}</textarea>
      ${resultsStatusMarkup}
      <div class="inspector-actions"><button type="button" class="button secondary small" data-investigation-summary ${investigationModelBusy || !outputCount ? "disabled" : ""}>${investigationModelBusy === "summary" ? "KI fasst zusammen …" : "Zusammenfassung vorschlagen (KI)"}</button>
        <span class="hint" data-investigation-results-basis>${outputCount ? `Grundlage: ${outputCount} übernommene${outputCount === 1 ? "r Absatz" : " Absätze"} – derselbe Rechercheverlauf wie in Textdatei und PDF.${pending ? ` ${pending} noch nicht übernommene${pending === 1 ? "r fließt" : " fließen"} nicht ein.` : ""}` : "Erst übernommene Absätze bilden die Grundlage der Zusammenfassung."}</span></div>
      ${summary ? `<div class="investigation-bullets"><strong data-investigation-summary-status>${InvestigationReport.aiStatus(summary.issues)} – bitte prüfen</strong><p class="card-content-text">${escapeHtml(summary.text)}</p>${investigationIssueList(summary.issues, outline)}${summary.cut ? `<div class="investigation-hints warning" data-investigation-summary-partial role="note"><strong>Zusammenfassung unvollständig: ${summary.used} von ${summary.total} übernommenen Absätzen</strong><p>${summary.fallbackReason === "timeout"
        ? "Der lange Auftrag dauerte auf diesem Rechner zu lange und wurde abgebrochen. TraceLine hat es deshalb mit dem vorderen Teil des Rechercheverlaufs versucht."
        : summary.fallbackReason
        ? "Das Sprachmodell konnte den langen Auftrag auf diesem Rechner nicht ausführen – eine häufige Ursache ist zu wenig freier Arbeitsspeicher. TraceLine hat es deshalb mit dem vorderen Teil des Rechercheverlaufs versucht."
        : "Der Rechercheverlauf ist länger, als die KI auf einmal lesen kann. Sie hat deshalb nur den vorderen Teil gelesen."} Nicht berücksichtigt: Absatz ${escapeHtml(InvestigationReport.numberRanges(summary.omitted || []))} – was dort steht, fehlt in diesem Vorschlag, bitte selbst ergänzen.${summary.fallbackReason ? " Abhilfe: andere Programme schließen und erneut versuchen oder in den Einstellungen ein kleineres Sprachmodell wählen." : ""}</p></div>` : ""}<div class="inspector-actions"><button type="button" class="button ${summaryHints ? "danger" : "secondary"} small" data-investigation-summary-insert>${summaryHints ? `Trotz ${summaryHints} ${summaryHints === 1 ? "Hinweis" : "Hinweisen"} einfügen` : "In die Ergebnisse einfügen"}</button><button type="button" class="button secondary small" data-investigation-summary-dismiss>Verwerfen</button></div></div>` : ""}
      ${String(investigation.assessment || "").trim() ? `<div class="investigation-hints"><strong>Würdigung aus einer früheren Version</strong><p class="card-content-text">${escapeHtml(investigation.assessment)}</p><div class="inspector-actions"><button type="button" class="button secondary small" data-investigation-assessment-move>An die Ergebnisse anhängen</button></div></div>` : ""}`,
      "Die Ergebnisse in wenigen Sätzen. Kennzeichne Angaben aus Quellen und offene Zuordnungen.")}
    ${outline.excluded.length ? section("Nur im Canvas", `<ul class="investigation-excluded">${outline.excluded.map(card => `<li data-investigation-excluded="${escapeHtml(card.id)}"><span>${escapeHtml(InvestigationReport.cardTitle(card))}</span><button type="button" class="button secondary small" data-investigation-include>Wieder in den Bericht</button></li>`).join("")}</ul>`, "Diese Kärtchen stehen nicht im Bericht und erhalten keine Anlagennummer. Pfeile über sie hinweg führen direkt zum nächsten Kärtchen.") : ""}
    ${outline.attachments.length ? section(evidence.entries.length ? "Anlagenverzeichnis" : "Anlagen",
      investigationAttachmentTable(outline, evidence), evidence.entries.length ? "" : "Nummern vergibt der Bericht in seiner Reihenfolge. Die Liste steht auch in Textdatei und PDF.") : ""}
  </div>`;
  renderReportContext(outline);
  bindInvestigationReport(outline);
  elements.reportCanvas.scrollTop = scrollTop;
  if (focusKey) {
    const scope = focusCard ? elements.reportCanvas.querySelector(`[data-investigation-card="${CSS.escape(focusCard)}"]`) : elements.reportCanvas;
    const target = scope?.querySelector(focusField ? `[data-investigation-field="${CSS.escape(focusField)}"]` : `[${focusKey}]`);
    if (target) { target.focus({ preventScroll: true }); if (selection) target.setSelectionRange(...selection); }
  }
}

function bindInvestigationReport(outline) {
  bindReportPhraseLibrary();
  const investigation = project.investigation;
  elements.reportCanvas.querySelectorAll("[data-investigation-goto]").forEach(button => button.addEventListener("click", () => revealInvestigationParagraph(button.dataset.investigationGoto)));
  elements.reportCanvas.querySelectorAll("[data-investigation-evidence]").forEach(button => button.addEventListener("click", () => {
    const card = project.modules.find(module => module.id === button.dataset.investigationEvidence);
    const asset = card && cardAssets(card)[0];
    if (asset) openAttachmentPreview(card.id, asset.id).catch(error => showToast(errorText(error)));
    else revealInvestigationParagraph(button.dataset.investigationEvidence);
  }));
  elements.reportCanvas.querySelectorAll("[data-investigation-excluded]").forEach(item => item.querySelector("[data-investigation-include]").addEventListener("click", () => {
    const card = project.modules.find(module => module.id === item.dataset.investigationExcluded);
    if (card) setDocCardInReport(card, true);
  }));
  elements.reportCanvas.querySelectorAll("[data-investigation-card]").forEach(article => {
    const id = article.dataset.investigationCard, entry = outline.byId.get(id);
    if (!entry) return;
    article.querySelector("[data-investigation-exclude]")?.addEventListener("click", () => setDocCardInReport(entry.card, false));
    article.querySelector("[data-investigation-select-evidence]")?.addEventListener("click", () => openInvestigationEvidencePicker(id, outline));
    const textarea = article.querySelector("[data-investigation-text]");
    textarea?.addEventListener("input", () => { investigationDrafts.set(investigationDraftKey(id), textarea.value); const live = article.querySelector("[data-investigation-draft]"); if (live) live.textContent = textarea.value;
      investigationAiNotices.delete(investigationDraftKey(id)); article.querySelector("[data-investigation-ai-notice]")?.remove();
      armedInvestigationAccept = ""; });
    const draftKey = investigationDraftKey(id);
    if (textarea && investigationDraftSelections.has(draftKey)) textarea.setSelectionRange(...investigationDraftSelections.get(draftKey));
    textarea?.addEventListener("change", () => {
      investigationDraftSelections.set(draftKey, [textarea.selectionStart, textarea.selectionEnd]);
      if (investigationPointerDown) investigationRenderAfterPointer = true;
      else renderInvestigationReport();
    });
    bindReportPhrasePicker(article.querySelector("[data-investigation-phrase]"),
      () => elements.reportCanvas.querySelector(`[data-investigation-card="${CSS.escape(id)}"] [data-investigation-text]`),
      // Redraw so the paragraph shows "Manueller Entwurf" with the change marked; the cursor stays after the phrase.
      cursor => { investigationDraftSelections.set(draftKey, [cursor, cursor]); renderInvestigationReport(); });
    const wishInput = article.querySelector("[data-investigation-wish]");
    wishInput?.addEventListener("input", () => investigationWishes.set(investigationDraftKey(id), wishInput.value));
    article.querySelector("[data-investigation-accept]")?.addEventListener("click", () => {
      const text = textarea.value.trim();
      if (!text) return showToast("Ein leerer Absatz kann nicht übernommen werden.");
      const issues = InvestigationReport.checkParagraph(text, entry, outline, investigationAiDrafts.has(investigationDraftKey(id)) ? { baseline: investigationBaseline(InvestigationReport.proposeParagraph(entry, outline)) } : {});
      if (issues.length && armedInvestigationAccept !== id) { armedInvestigationAccept = id; renderInvestigationReport(); return; }
      investigation.paragraphs[id] = InvestigationReport.acceptedRecord(entry, text, { confirmedIssues: issues.length > 0 });
      investigationDrafts.delete(investigationDraftKey(id)); investigationAiDrafts.delete(investigationDraftKey(id));
      investigationAiNotices.delete(investigationDraftKey(id)); armedInvestigationAccept = "";
      renderInvestigationReport(); scheduleSave(); showToast("Absatz übernommen");
    });
    // "Verwerfen": the new version goes, the field shows what is in the report (or the rule draft) again.
    article.querySelector("[data-investigation-discard]")?.addEventListener("click", () => {
      const key = investigationDraftKey(id);
      investigationDrafts.delete(key); investigationAiDrafts.delete(key); investigationAiNotices.delete(key); armedInvestigationAccept = "";
      renderInvestigationReport();
    });
    // "Einsetzen" puts the separate proposal into the text field; "Übernehmen" stays the step into the report.
    article.querySelector("[data-investigation-ai-insert]")?.addEventListener("click", () => {
      const key = investigationDraftKey(id);
      investigationDrafts.set(key, investigationAiPending.get(key)); investigationAiDrafts.add(key); investigationAiPending.delete(key);
      armedInvestigationAccept = ""; renderInvestigationReport();
    });
    article.querySelector("[data-investigation-ai-dismiss]")?.addEventListener("click", () => { investigationAiPending.delete(investigationDraftKey(id)); renderInvestigationReport(); });
    article.querySelector("[data-investigation-reset]")?.addEventListener("click", () => { investigationDrafts.set(investigationDraftKey(id), InvestigationReport.proposeParagraph(entry, outline)); investigationAiDrafts.delete(investigationDraftKey(id)); investigationAiNotices.delete(investigationDraftKey(id)); armedInvestigationAccept = ""; renderInvestigationReport(); });
    article.querySelector("[data-investigation-ai]")?.addEventListener("click", async () => {
      const reason = reportLlmUnavailableReason();
      if (reason) return showToast(reason);
      const owner = project, key = investigationDraftKey(id), wish = investigationWishes.get(key) || "";
      const draftBefore = investigationDrafts.get(key), recordBefore = investigation.paragraphs[id];
      const sourceText = textarea.value;
      investigationAiNotices.delete(key);
      investigationModelBusy = id; renderInvestigationReport();
      try {
        const raw = await requestLocalLlmText(InvestigationReport.smoothMessages(entry, outline, sourceText, wish, profileStore.phrases || []), 512);
        const text = InvestigationReport.modelText(raw);
        if (project !== owner) return;
        if (!text) showToast("Das lokale Modell hat keinen vollständigen Absatz geliefert. Der bisherige Text bleibt.");
        else if (text.replace(/\s+/gu, " ").trim() === sourceText.replace(/\s+/gu, " ").trim()) {
          const notice = `${InvestigationReport.AI_STATUS.unchanged}: Die KI hat denselben Absatz zurückgegeben. Mit einem konkreten Formulierungswunsch kannst du es erneut versuchen.`;
          investigationAiNotices.set(key, notice);
          showToast("Die KI hat den Absatz unverändert zurückgegeben");
        } else if (investigationDrafts.get(key) !== draftBefore || owner.investigation.paragraphs[id] !== recordBefore) {
          investigationAiPending.set(key, text);
          showToast("Du hast inzwischen weitergearbeitet – der KI-Vorschlag steht unter dem Absatz zur Prüfung");
        }
        else { investigationDrafts.set(key, text); investigationAiDrafts.add(key); showToast("KI-Vorschlag eingesetzt – bitte prüfen, erst „Übernehmen“ speichert ihn"); }
      } catch (error) { showToast(errorText(error, "Lokale Formulierung fehlgeschlagen")); }
      finally { investigationModelBusy = ""; if (project === owner && workView === "report") renderInvestigationReport(); }
    });
    article.querySelector("[data-investigation-reject]")?.addEventListener("click", () => {
      investigation.paragraphs[id] = { ...InvestigationReport.rejectedRecord(entry), text: InvestigationReport.bindNumbers(textarea.value, outline) };
      investigationDrafts.delete(investigationDraftKey(id)); investigationAiDrafts.delete(investigationDraftKey(id)); renderInvestigationReport(); scheduleSave();
    });
    article.querySelector("[data-investigation-restore]")?.addEventListener("click", () => {
      const key = investigationDraftKey(id);
      const pending = investigationAiPending.get(key);
      const text = pending || investigation.paragraphs[id]?.text;
      if (text) investigationDrafts.set(key, InvestigationReport.resolveNumbers(text, outline));
      if (pending) investigationAiDrafts.add(key);
      investigationAiPending.delete(key);
      delete investigation.paragraphs[id];
      renderInvestigationReport();
      scheduleSave();
    });
    article.querySelectorAll("[data-investigation-asset]").forEach(button => button.addEventListener("click", () => {
      openAttachmentPreview(id, button.dataset.investigationAsset).catch(error => showToast(errorText(error)));
    }));
    article.querySelector("[data-investigation-canvas]")?.addEventListener("click", () => showReportCardOnCanvas(id));
  });
  elements.reportCanvas.querySelectorAll("[data-investigation-field]").forEach(field => field.addEventListener("input", () => { investigation[field.dataset.investigationField] = field.value; scheduleSave(); }));
  elements.reportCanvas.querySelector("[data-investigation-export]")?.addEventListener("click", exportInvestigationReport);
  elements.reportCanvas.querySelector("[data-investigation-pdf]")?.addEventListener("click", exportInvestigationPdf);
  elements.reportCanvas.querySelector("[data-investigation-flow-stop]")?.addEventListener("click", () => { if (investigationFlow) investigationFlow.stop = true; });
  elements.reportCanvas.querySelector("[data-investigation-flow]")?.addEventListener("click", async () => {
    const reason = reportLlmUnavailableReason();
    if (reason) return showToast(reason);
    const owner = project;
    // Current wording of every paragraph: open draft, accepted text or proposal.
    const textOf = entry => {
      const state = InvestigationReport.paragraphState(entry, investigation.paragraphs[entry.card.id]);
      return investigationDrafts.get(investigationDraftKey(entry.card.id)) ?? (state.status === "accepted" ? state.text : InvestigationReport.proposeParagraph(entry, outline));
    };
    const entries = outline.entries.filter(entry => InvestigationReport.paragraphState(entry, investigation.paragraphs[entry.card.id]).status !== "rejected");
    investigationFlow = { done: 0, total: Math.max(0, entries.length - 1), stop: false, proposals: 0 };
    investigationModelBusy = "flow"; renderInvestigationReport();
    try {
      for (let index = 1; index < entries.length && !investigationFlow.stop && project === owner; index++) {
        const entry = entries[index], key = investigationDraftKey(entry.card.id), current = textOf(entry);
        const draftBefore = investigationDrafts.get(key), recordBefore = investigation.paragraphs[entry.card.id];
        const text = InvestigationReport.modelText(await requestLocalLlmText(InvestigationReport.flowMessages(entry, outline, current, textOf(entries[index - 1]), profileStore.phrases || []), 512));
        if (project !== owner) return;
        // Typed, accepted or rejected meanwhile: the proposal waits beside the paragraph.
        if (text && text !== current && (investigationDrafts.get(key) !== draftBefore || investigation.paragraphs[entry.card.id] !== recordBefore)) { investigationAiPending.set(key, text); investigationFlow.proposals++; }
        else if (text && text !== current) { investigationDrafts.set(key, text); investigationAiDrafts.add(key); investigationFlow.proposals++; }
        investigationFlow.done++;
        if (workView === "report") renderInvestigationReport();
      }
      if (project === owner) showToast(investigationFlow.proposals ? `${investigationFlow.proposals} geglättete Absätze vorgeschlagen – bitte einzeln prüfen und übernehmen` : "Keine Änderungen vorgeschlagen");
    } catch (error) { showToast(errorText(error, "Glätten fehlgeschlagen")); }
    finally { investigationFlow = null; investigationModelBusy = ""; if (project === owner && workView === "report") renderInvestigationReport(); }
  });
  elements.reportCanvas.querySelector("[data-investigation-summary]")?.addEventListener("click", async () => {
    const reason = reportLlmUnavailableReason();
    if (reason) return showToast(reason);
    const owner = project;
    investigationModelBusy = "summary"; renderInvestigationReport();
    try {
      let messages = InvestigationReport.resultsMessages(owner, owner.investigation, outline);
      if (!messages.total) { showToast("Noch kein Absatz übernommen – die Ergebnisse beruhen auf dem übernommenen Rechercheverlauf."); return; }
      // Not even the first paragraph fits: no request with an empty Rechercheverlauf.
      const tooLong = source => `Absatz ${source.firstNumber} ist mit ${source.firstLength.toLocaleString("de-DE")} Zeichen länger, als die KI auf einmal lesen kann (höchstens etwa ${source.maxChars.toLocaleString("de-DE")}). Bitte den Absatz kürzen oder die Ergebnisse selbst schreiben.`;
      if (!messages.used) { showToast(tooLong(messages)); return; }
      let raw, fallbackReason = "";
      try { raw = await requestLocalLlmText({ systemPrompt: messages.systemPrompt, userPrompt: messages.userPrompt }, 384); }
      catch (error) {
        // A long summary may fail on a slower or smaller computer: one retry
        // with the former amount. Never after the officer cancelled it.
        const message = errorText(error);
        const reason = /abgebrochen|bereits einen Auftrag/iu.test(message) ? "" : /Zeitüberschreitung|TIMEOUT/iu.test(message) ? "timeout" : /keinen Text erzeugen|Arbeitsspeicher|PROCESS_FAILED|WORKER_ERROR/iu.test(message) ? "process" : "";
        const smaller = InvestigationReport.resultsMessages(owner, owner.investigation, outline, { maxChars: InvestigationReport.SUMMARY_FALLBACK_CHARS });
        if (!reason || project !== owner || smaller.used >= messages.used) throw error;
        if (!smaller.used) throw new Error(tooLong(smaller));
        messages = smaller; fallbackReason = reason;
        raw = await requestLocalLlmText({ systemPrompt: messages.systemPrompt, userPrompt: messages.userPrompt }, 384);
      }
      const text = InvestigationReport.modelText(raw);
      if (project !== owner) return;
      if (fallbackReason && text) showToast(`Der lange Auftrag ließ sich nicht ausführen – die KI hat ${messages.used} von ${messages.total} übernommenen Absätzen zusammengefasst.`);
      if (!text) showToast("Das lokale Modell hat keine vollständige Zusammenfassung geliefert.");
      // Checked against exactly the paragraphs the model was given; the basis travels with the proposal.
      else investigationSummary = { projectId: owner.id, text, cut: messages.cut, fallbackReason, omitted: messages.omitted, used: messages.used, total: messages.total, fingerprint: messages.fingerprint,
        issues: InvestigationReport.checkResults(text, owner, owner.investigation, outline, messages.paragraphs, messages.ids) };
    } catch (error) { showToast(errorText(error, "Zusammenfassung konnte nicht erstellt werden")); }
    finally { investigationModelBusy = ""; if (project === owner && workView === "report") renderInvestigationReport(); }
  });
  elements.reportCanvas.querySelector("[data-investigation-summary-insert]")?.addEventListener("click", () => {
    investigation.results = [investigation.results.trim(), investigationSummary.text].filter(Boolean).join("\n\n");
    investigation.resultsBasis = InvestigationReport.resultsBasisRecord(investigationSummary);
    investigationSummary = null; renderInvestigationReport(); scheduleSave();
  });
  // The officer has checked the Ergebnisse against the current Rechercheverlauf: the text stays, the hint goes.
  elements.reportCanvas.querySelector("[data-investigation-results-checked]")?.addEventListener("click", () => {
    investigation.resultsBasis = InvestigationReport.resultsBasisRecord(InvestigationReport.summarySource(project, investigation, outline), true);
    renderInvestigationReport(); scheduleSave();
  });
  elements.reportCanvas.querySelector("[data-investigation-summary-dismiss]")?.addEventListener("click", () => { investigationSummary = null; renderInvestigationReport(); });
  // Earlier versions had a Würdigung; its text is kept until the officer moves it.
  elements.reportCanvas.querySelector("[data-investigation-assessment-move]")?.addEventListener("click", () => {
    investigation.results = [investigation.results.trim(), investigation.assessment.trim()].filter(Boolean).join("\n\n");
    investigation.assessment = ""; renderInvestigationReport(); scheduleSave();
  });
}

// Only accepted paragraphs go into the report. With none accepted and no
// Ergebnisse, copying or saving would produce an empty report ("—"): explain
// instead what is missing. Returns true when the export may go on.
function investigationHasContent() {
  const investigation = project.investigation || {};
  if (InvestigationReport.outputParagraphs(project, investigation).length || String(investigation.results || "").trim()) return true;
  const pending = InvestigationReport.pendingCount(project, investigation);
  showToast(`Noch kein Absatz im Bericht${pending ? ` – ${pending} ${pending === 1 ? "Absatz wartet" : "Absätze warten"} auf „Übernehmen“` : ""}. Erst „Übernehmen“ nimmt einen Absatz auf.`);
  return false;
}

function assertInvestigationEvidenceAvailable(evidence) {
  if (evidence.missing.length) {
    throw new Error(`Gewählte Anlage in Absatz ${evidence.missing.join(", ")} fehlt, wurde geändert oder ist ausgeschlossen. Bitte die Auswahl prüfen.`);
  }
}

function investigationResultsExportWarning(owner, outline) {
  const investigation = owner.investigation;
  return investigation.results.trim() && InvestigationReport.resultsStatus(owner, investigation, outline)?.changed
    ? "Die Grundlage der Ergebnisse hat sich geändert. Bitte prüfen, ob alle Aussagen noch zum Rechercheverlauf passen. Bericht mit den vorhandenen Ergebnissen speichern?"
    : "";
}

function investigationExportWarning(snapshot, outline, format) {
  const pending = InvestigationReport.pendingCount(snapshot, snapshot.investigation);
  const results = investigationResultsExportWarning(snapshot, outline);
  if (!pending) return results;
  const count = pending === 1 ? "Ein offener Absatz fehlt" : `${pending} offene Absätze fehlen`;
  const target = format === "PDF" ? "im PDF" : "in der Textdatei";
  return `${count} ${target}. ${results || `Übernommene Fassung als ${format} sichern?`}`;
}

async function exportInvestigationReport() {
  if (fullBackupActive || activeReportExports || !investigationHasContent()) return;
  activeReportExports++;
  const fileName = `Recherchebericht_${sanitizeFilename(project.case.caseNumber || "Vorgang")}.txt`;
  try {
    const investigation = project.investigation;
    const outline = InvestigationReport.buildOutline(project);
    const paragraphs = InvestigationReport.outputParagraphs(project, investigation, outline);
    assertInvestigationEvidenceAvailable(InvestigationReport.evidencePlan(outline, investigation, paragraphs));
    const warning = investigationExportWarning(project, outline, "Textdatei");
    const blob = new Blob([InvestigationReport.plainText(project, investigation, { includeHeading: true })], { type: "text/plain;charset=utf-8" });
    if (warning && !await confirmAction(warning)) return;
    if (isDesktopApp) {
      const selectedPath = await chooseDesktopExportPath(fileName, "txt", "Textdatei");
      if (!selectedPath) return;
      await desktopInvoke("save_export_to_path", { filePath: selectedPath, base64Data: await blobToBase64(blob) });
    } else downloadBlob(blob, fileName);
    showToast("Recherchebericht gesichert – nur übernommene Absätze");
  } catch (error) { showToast(errorText(error, "Sichern fehlgeschlagen")); }
  finally { activeReportExports--; }
}

async function exportInvestigationPdf(event) {
  if (fullBackupActive || activeReportExports || !investigationHasContent()) return;
  const button = event.currentTarget;
  // Keep the export bound to the case and its accepted text at the click.
  const snapshot = JSON.parse(JSON.stringify(project));
  const outline = InvestigationReport.buildOutline(snapshot);
  const paragraphs = InvestigationReport.outputParagraphs(snapshot, snapshot.investigation, outline);
  const evidence = InvestigationReport.evidencePlan(outline, snapshot.investigation, paragraphs);
  const caseNumber = snapshot.case.caseNumber || "";
  const fileName = `Recherchebericht_${sanitizeFilename(caseNumber || "Vorgang")}.pdf`;
  const paper = document.createElement("article");
  const lines = value => value.split(/\r?\n/u).map(escapeHtml).join("<br>");
  paper.innerHTML = `<h1 class="report-main-title">Recherchebericht</h1>
    <p>${escapeHtml([caseNumber, snapshot.case.subject].filter(Boolean).join(" · "))}</p>
    <section class="report-section"><h2>Rechercheverlauf</h2>${paragraphs.map(item => {
      const reference = InvestigationReport.evidenceReference(evidence.byParagraph.get(item.id));
      return `<div class="investigation-export-paragraph"><p>${lines(item.line)}</p>
        ${reference ? `<p class="investigation-export-reference">${escapeHtml(reference)}</p>` : ""}</div>`;
    }).join("") || "<p>—</p>"}</section>
    <section class="report-section"><h2>Ergebnisse</h2><p>${lines(snapshot.investigation.results.trim() || "—")}</p></section>
    <div class="signature-block"><div class="signature-line">${escapeHtml(snapshot.case.author || "Bearbeitung")}</div></div>
    ${evidence.entries.length ? `<section class="report-section evidence-appendix investigation-export-index"><h2>Anlagenverzeichnis</h2>${investigationAttachmentTable(outline, evidence)}</section>`
      : outline.attachments.length ? `<section class="report-section"><h2>Anlagen</h2><ul>${outline.attachments.map(item => `<li>${escapeHtml(InvestigationReport.attachmentLine(item))}</li>`).join("")}</ul></section>` : ""}`;
  const buttonLabel = button.textContent;
  button.disabled = true;
  button.textContent = "PDF wird erstellt …";
  activeReportExports++;
  try {
    assertInvestigationEvidenceAvailable(evidence);
    const warning = investigationExportWarning(snapshot, outline, "PDF");
    if (warning && !await confirmAction(warning)) return;
    const path = isDesktopApp ? await chooseDesktopExportPath(fileName, "pdf", "PDF-Bericht") : null;
    if (isDesktopApp && !path) return;
    const images = evidence.entries.filter(item => item.sheet == null);
    const tables = evidence.entries.filter(item => item.sheet != null);
    if (images.length) {
      const figures = await reportEvidenceFigures(images, snapshot.id);
      paper.insertAdjacentHTML("beforeend", `<section class="report-section evidence-appendix"><h2>Bildanlagen</h2>${figures}</section>`);
    }
    if (tables.length) {
      const figures = await reportSpreadsheetFigures(tables, snapshot.id);
      paper.insertAdjacentHTML("beforeend", `<section class="report-section evidence-appendix"><h2>Tabellenanlagen</h2>${figures}</section>`);
    }
    const blob = await ReportPdf.create(paper, REPORT_LAYOUT);
    if (isDesktopApp) await desktopInvoke("save_export_to_path", { filePath: path, base64Data: await blobToBase64(blob) });
    else downloadBlob(blob, fileName);
    showToast("PDF-Bericht gespeichert");
  } catch (error) {
    showToast(errorText(error, "PDF-Bericht konnte nicht gespeichert werden"));
  } finally {
    activeReportExports--;
    button.disabled = false;
    button.textContent = buttonLabel;
  }
}
