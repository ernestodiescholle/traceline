// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
"use strict";

// Vorgangsübergreifende Suche auf der Startseite „Vorgänge“. Durchsucht lokal die
// gespeicherten strukturierten Daten der Vorgänge im gewählten Arbeitsbereich:
// Kartentitel, Feldwerte, Quellen-URLs und Belegnamen. Interne Notizen,
// Dateiinhalte und Berichtstexte gehören nicht dazu. Klassisches Skript vor
// app.js; legt beim Laden nur eigene Konstanten an.

const CASE_SEARCH_MIN_CONTENT_LENGTH = 2;
const CASE_SEARCH_HIT_LIMIT = 60;
const CASE_SEARCH_HITS_PER_CARD = 4;
const CASE_SEARCH_SKIPPED_FIELD_TYPES = new Set(["color", "date", "datetime-local", "select"]);
const CASE_SEARCH_SKIPPED_FIELDS = new Set(["customIcon", "customColor", "internalNotes"]);

function caseSearchNormalize(value) {
  return String(value ?? "").toLowerCase();
}

function caseSearchMetaMatches(item, query) {
  return [item.case.caseNumber, item.case.subject, item.case.caseOfficer, item.case.author]
    .some(value => caseSearchNormalize(value).includes(query));
}

function caseSearchCardFields(module) {
  const values = module.values || {};
  const definitions = (moduleTypes[module.type]?.fields || [])
    .filter(field => !CASE_SEARCH_SKIPPED_FIELD_TYPES.has(field.type) && !CASE_SEARCH_SKIPPED_FIELDS.has(field.key));
  const blocks = module.type === "docCard" ? InvestigationReport.cardBlocks(module) : [];
  const fields = [values, ...blocks].flatMap(part => definitions.map(field => ({
    kind: field.type === "url" ? "url" : "value",
    label: part === values ? field.label : `${field.label} (Block)`,
    value: part[field.key],
  })));
  const links = module.type === "contentEntry" && Array.isArray(values.links)
    ? values.links.map(link => ({ kind: "url", label: "Link", value: link?.url })) : [];
  const custom = Array.isArray(values.customFields)
    ? values.customFields.map(field => ({ kind: "value", label: String(field?.key || "").trim() || "Eigenes Feld", value: field?.value })) : [];
  return [...fields, ...links, ...custom]
    .filter(entry => (typeof entry.value === "string" || typeof entry.value === "number") && String(entry.value).trim());
}

// One hit per matching value; a card title that equals a field value is shown once.
function caseSearchModuleHits(item, module, query) {
  const hits = [];
  const internalNote = module.type === "freeText" && module.values?.canvasNote === true;
  const title = internalNote ? "Canvas-Notiz" : String(moduleTitle(module) || "");
  const cardWord = module.type === "docCard" ? "Kärtchen" : "Karte";
  const seen = new Set();
  if (!internalNote && caseSearchNormalize(title).includes(query)) {
    hits.push({ kind: "card", label: module.type === "docCard" ? "Titel des Kärtchens" : "Kartentitel", value: title });
    seen.add(caseSearchNormalize(title));
  }
  for (const field of internalNote ? [] : caseSearchCardFields(module)) {
    if (hits.length >= CASE_SEARCH_HITS_PER_CARD) break;
    const value = String(field.value).trim();
    const normalized = caseSearchNormalize(value);
    if (!normalized.includes(query) || seen.has(normalized)) continue;
    seen.add(normalized);
    hits.push({ kind: field.kind, label: field.label, value });
  }
  const cardHits = hits.map(hit => ({ ...hit, caseId: item.id, moduleId: module.id, fileId: "", target: title, cardWord }));
  const fileHits = [...(module.images || []), ...(module.attachments || [])]
    .filter(file => caseSearchNormalize(file.name).includes(query))
    .map(file => ({ kind: "file", label: `Beleg an ${cardWord} „${title}“`, value: String(file.name || ""), caseId: item.id, moduleId: module.id, fileId: String(file.id || ""), target: String(file.name || ""), cardWord }));
  return [...cardHits, ...fileHits];
}

function caseContentSearch(cases, rawQuery, offset = 0) {
  const query = caseSearchNormalize(rawQuery).trim();
  const hits = [], caseIds = new Set();
  let total = 0;
  if (query.length < CASE_SEARCH_MIN_CONTENT_LENGTH) return { hits, caseIds, total };
  for (const item of cases) {
    for (const module of item.modules || []) {
      const matches = caseSearchModuleHits(item, module, query);
      if (!matches.length) continue;
      caseIds.add(item.id);
      const start = Math.max(0, offset - total);
      total += matches.length;
      if (start < matches.length && hits.length < CASE_SEARCH_HIT_LIMIT) {
        hits.push(...matches.slice(start, start + CASE_SEARCH_HIT_LIMIT - hits.length));
      }
    }
  }
  return { hits, caseIds, total };
}

function* caseSearchRanges(text, query) {
  if (!query) return;
  const lowered = caseSearchNormalize(text);
  // Lowercasing can expand a character (for example İ). Map those offsets
  // back to the original string before inserting markup.
  const offsets = [];
  if (lowered.length !== text.length) {
    let start = 0;
    for (const character of text) {
      const end = start + character.length;
      for (let index = 0; index < character.toLowerCase().length; index++) offsets.push({ start, end });
      start = end;
    }
  }
  let previousEnd = 0;
  for (let index = lowered.indexOf(query); index >= 0; index = lowered.indexOf(query, index + query.length)) {
    const start = offsets[index]?.start ?? index;
    const end = offsets[index + query.length - 1]?.end ?? index + query.length;
    if (start < previousEnd) continue;
    yield { start, end };
    previousEnd = end;
  }
}

function caseSearchSnippet(value, rawQuery) {
  const text = String(value).replace(/\s+/g, " ").trim();
  const query = caseSearchNormalize(rawQuery).trim();
  const match = caseSearchRanges(text, query).next().value;
  if (!match) return escapeHtml(text.length > 90 ? `${text.slice(0, 89)}…` : text);
  const start = Math.max(0, match.start - 32);
  const end = Math.min(text.length, match.end + 48);
  return `${start ? "…" : ""}${escapeHtml(text.slice(start, match.start))}<mark>${escapeHtml(text.slice(match.start, match.end))}</mark>${escapeHtml(text.slice(match.end, end))}${end < text.length ? "…" : ""}`;
}

const CASE_SEARCH_KIND_LABELS = Object.freeze({ card: "Titel", value: "Wert", url: "URL", file: "Beleg" });

// Hits shown last; a click opens their preview instead of jumping straight into the case.
let caseSearchShown = { hits: [], query: "" };

function renderCaseSearchHits(container, { hits, caseIds, total }, rawQuery, cases, offset = 0) {
  caseSearchShown = { hits, query: rawQuery };
  if (!hits.length) {
    container.hidden = true;
    container.innerHTML = "";
    return;
  }
  const titles = new Map(cases.map(item => [item.id, caseDisplayTitle(item)]));
  const caseCount = caseIds.size;
  container.hidden = false;
  container.innerHTML = `<div class="case-search-hits-header"><h3>Treffer in Karten und Belegen</h3><span>${total} Treffer in ${caseCount} ${caseCount === 1 ? "Vorgang" : "Vorgängen"}</span></div>
    <ol class="case-search-hit-list">${hits.map((hit, index) => `<li><button type="button" class="case-search-hit" data-search-hit="${index}" data-search-kind="${hit.kind}" aria-haspopup="dialog" title="Treffer ansehen">
      <span class="case-search-hit-kind" data-kind="${hit.kind}">${CASE_SEARCH_KIND_LABELS[hit.kind]}</span>
      <span class="case-search-hit-main"><strong>${escapeHtml(hit.target || hit.value)}</strong><small>${escapeHtml(titles.get(hit.caseId) || "Vorgang")} · ${escapeHtml(hit.label)}</small></span>
      <span class="case-search-hit-value">${caseSearchSnippet(hit.value, rawQuery)}</span>
    </button></li>`).join("")}</ol>
    ${total > hits.length ? `<div class="case-search-more">
      <button type="button" class="button secondary small" data-page-step="-1" ${offset ? "" : "disabled"}>Zurück</button>
      <span>Treffer ${offset + 1}–${offset + hits.length} von ${total}</span>
      <button type="button" class="button secondary small" data-page-step="1" ${offset + hits.length < total ? "" : "disabled"}>Weiter</button>
    </div>` : ""}`;
  for (const button of container.querySelectorAll("[data-page-step]")) {
    button.addEventListener("click", () => {
      const next = offset + Number(button.dataset.pageStep) * CASE_SEARCH_HIT_LIMIT;
      renderCaseSearchHits(container, caseContentSearch(cases, rawQuery, next), rawQuery, cases, next);
      container.querySelector(".case-search-hit")?.focus();
    });
  }
}

// Every occurrence highlighted; the preview shows the whole value, not a snippet.
function caseSearchHighlight(value, rawQuery) {
  const text = String(value);
  const query = caseSearchNormalize(rawQuery).trim();
  let html = "", from = 0;
  for (const { start, end } of caseSearchRanges(text, query)) {
    html += `${escapeHtml(text.slice(from, start))}<mark>${escapeHtml(text.slice(start, end))}</mark>`;
    from = end;
  }
  return html + escapeHtml(text.slice(from));
}

const CASE_SEARCH_PREVIEW_FIELD_LIMIT = 12;
const CASE_SEARCH_PREVIEW_LINK_LIMIT = 10;

// Cards directly connected to the hit: primary origin, derived cards and additional
// connections. Internal canvas notes stay out, as in the search itself.
function caseSearchConnectedCards(item, module) {
  const byId = new Map((item.modules || []).map(entry => [entry.id, entry]));
  const ids = new Set();
  if (module.values?.derivedFromId) ids.add(module.values.derivedFromId);
  for (const entry of item.modules || []) if (entry.values?.derivedFromId === module.id) ids.add(entry.id);
  for (const edge of item.canvas?.connections || []) {
    if (edge?.sourceId === module.id) ids.add(edge.targetId);
    if (edge?.targetId === module.id) ids.add(edge.sourceId);
  }
  ids.delete(module.id);
  return [...ids].map(id => byId.get(id))
    .filter(entry => entry && !(entry.type === "freeText" && entry.values?.canvasNote === true));
}

function caseSearchPreviewMarkup(hit, item, module, rawQuery) {
  const cardWord = module.type === "docCard" ? "Kärtchen" : "Karte";
  // Internal canvas notes keep their text private here too; only their files can be hits.
  const internalNote = module.type === "freeText" && module.values?.canvasNote === true;
  const title = internalNote ? "Canvas-Notiz" : String(moduleTitle(module) || "");
  const fields = internalNote ? [] : caseSearchCardFields(module);
  // The matched value is already shown above, also when the title repeats a field.
  const others = fields.filter(field => String(field.value).trim() !== hit.value);
  const shownFields = others.slice(0, CASE_SEARCH_PREVIEW_FIELD_LIMIT);
  const files = [...(module.images || []), ...(module.attachments || [])];
  const linked = caseSearchConnectedCards(item, module);
  const groups = (item.canvas?.groups || []).filter(group => group.members?.includes(module.id)).map(group => group.title);
  const caseRows = [
    ["Referenznummer / Vorgangsnummer", item.case.caseNumber], ["Betreff", item.case.subject], ["Verantwortliche Person", item.case.caseOfficer],
    ["Art", CASE_MODES[caseMode(item)]?.label], ["Status", item.archived ? "Archiviert" : ""],
    ["Gruppe", groups.join(", ")],
  ].filter(([, value]) => String(value || "").trim());
  const list = rows => `<dl class="case-search-preview-fields">${rows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
  return `<form method="dialog" class="case-search-preview-form">
    <header class="case-search-preview-header">
      <span class="case-search-hit-kind" data-kind="${hit.kind}">${CASE_SEARCH_KIND_LABELS[hit.kind]}</span>
      <div><h2 id="caseSearchPreviewTitle">${escapeHtml(title)}</h2><p>${escapeHtml(moduleDisplayLabel(module))} in ${escapeHtml(caseDisplayTitle(item))}</p></div>
      <button type="button" class="icon-button" data-preview-close aria-label="Trefferansicht schließen" title="Schließen">×</button>
    </header>
    <section class="case-search-preview-match" aria-label="Fundstelle"><h3>Fundstelle · ${escapeHtml(hit.label)}</h3><p>${caseSearchHighlight(hit.value, rawQuery)}</p></section>
    ${shownFields.length ? `<section><h3>Weitere Angaben ${cardWord === "Karte" ? "der Karte" : "des Kärtchens"}</h3>${list(shownFields.map(field => [field.label, escapeHtml(String(field.value).trim())]))}
      ${others.length > shownFields.length ? `<p class="hint">${others.length - shownFields.length} weitere Angaben ${cardWord === "Karte" ? "in der Karte" : "im Kärtchen"}.</p>` : ""}</section>` : ""}
    ${files.length ? `<section><h3>Belege (${files.length})</h3><ul class="case-search-preview-files">${files.map(file => `<li${String(file.id) === hit.fileId ? ' data-match="true"' : ""}>${caseSearchHighlight(file.name || "Ohne Namen", rawQuery)}</li>`).join("")}</ul></section>` : ""}
    ${linked.length ? `<section><h3>Verbunden mit</h3><ul class="case-search-preview-links">${linked.slice(0, CASE_SEARCH_PREVIEW_LINK_LIMIT).map(entry => `<li><button type="button" class="button secondary small" data-preview-jump="${escapeHtml(entry.id)}" title="${entry.type === "docCard" ? "Zu diesem Kärtchen" : "Zu dieser Karte"} springen"><strong>${escapeHtml(moduleTitle(entry))}</strong><small>${escapeHtml(moduleDisplayLabel(entry))}</small></button></li>`).join("")}</ul>
      ${linked.length > CASE_SEARCH_PREVIEW_LINK_LIMIT ? `<p class="hint">${linked.length - CASE_SEARCH_PREVIEW_LINK_LIMIT} weitere Verbindungen.</p>` : ""}</section>` : ""}
    <section><h3>Vorgang</h3>${list(caseRows.map(([label, value]) => [label, escapeHtml(String(value).trim())]))}</section>
    <div class="inspector-actions case-search-preview-actions">
      ${hit.fileId ? '<button type="button" class="button primary" data-preview-action="file">Beleg öffnen</button>' : ""}
      <button type="button" class="button ${hit.fileId ? "secondary" : "primary"}" data-preview-action="card">${cardWord === "Karte" ? "Zur Karte springen" : "Zum Kärtchen springen"}</button>
      <button type="button" class="button secondary" data-preview-action="case">Nur Vorgang öffnen</button>
      <button type="button" class="button secondary" data-preview-close>Schließen</button>
    </div>
  </form>`;
}

function caseSearchVisibleCase(caseId) {
  if (elements.caseDashboard.hidden || dashboardTrashView) return null;
  return caseStore.cases.find(item => item.id === caseId && caseWorkspaceId(item) === activeWorkspaceId
    && item.archived === dashboardArchiveView
    && (!elements.caseModeFilter?.value || caseMode(item) === elements.caseModeFilter.value));
}

function openCaseSearchPreview(trigger) {
  const hit = caseSearchShown.hits[Number(trigger.dataset.searchHit)];
  if (!hit) return;
  const item = caseSearchVisibleCase(hit.caseId);
  const module = item?.modules?.find(entry => entry.id === hit.moduleId);
  if (!item || !module) {
    showToast("Der Treffer ist nicht mehr vorhanden. Bitte erneut suchen.");
    return;
  }
  document.querySelector(".case-search-preview")?.close();
  const dialog = document.createElement("dialog");
  let returnFocus = true;
  dialog.className = "case-search-preview";
  dialog.setAttribute("aria-labelledby", "caseSearchPreviewTitle");
  dialog.innerHTML = caseSearchPreviewMarkup(hit, item, module, caseSearchShown.query);
  document.body.append(dialog);
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (returnFocus && !document.querySelector(".case-search-preview[open]")) {
      restoreOverlayFocus(trigger, elements.caseSearchInput);
    }
  });
  dialog.addEventListener("click", event => {
    if (event.target === dialog) { dialog.close(); return; }
    const button = event.target.closest("button");
    if (!button) return;
    if (button.matches("[data-preview-close]")) { dialog.close(); return; }
    const action = button.dataset.previewAction;
    const jump = button.dataset.previewJump;
    if (!action && !jump) return;
    if (!caseSearchVisibleCase(hit.caseId)) {
      dialog.close();
      showToast("Der Treffer ist in dieser Ansicht nicht mehr verfügbar. Bitte erneut suchen.");
      return;
    }
    returnFocus = false;
    dialog.close();
    if (action === "case") void openCaseSearchHit({ caseId: hit.caseId });
    else if (action === "file") void openCaseSearchHit({ caseId: hit.caseId, moduleId: hit.moduleId, fileId: hit.fileId });
    else void openCaseSearchHit({ caseId: hit.caseId, moduleId: jump || hit.moduleId });
  });
  dialog.showModal();
  const primary = dialog.querySelector("[data-preview-action]");
  const bounds = dialog.getBoundingClientRect();
  const target = primary.getBoundingClientRect();
  const start = target.top >= bounds.top && target.bottom <= bounds.bottom
    ? primary : dialog.querySelector("[data-preview-close]");
  start.focus({ preventScroll: true });
}

// Opens the case; with a card it focuses that card, with a file also its preview.
async function openCaseSearchHit({ caseId, moduleId = "", fileId = "" }) {
  if (!await openCase(caseId) || !moduleId) return;
  const owner = project;
  await new Promise(resolve => requestAnimationFrame(resolve));
  if (project !== owner || owner.id !== caseId || elements.caseWorkarea.hidden) return;
  const module = owner.modules.find(entry => entry.id === moduleId);
  if (!module) {
    showToast("Die Karte wurde in diesem Vorgang nicht mehr gefunden.");
    return;
  }
  if (isDocumentBlock(module)) showReportDocumentBlock(moduleId);
  else focusCanvasLinkTarget(moduleId);
  if (fileId) {
    if (![...(module.images || []), ...(module.attachments || [])].some(file => file.id === fileId)) {
      showToast("Der Beleg wurde an dieser Karte nicht mehr gefunden.");
      return;
    }
    await openAttachmentPreview(moduleId, fileId)
      .catch(error => showToast(`Die Vorschau konnte nicht geöffnet werden. ${errorText(error)}`));
  }
}
