// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
"use strict";

// Beleggalerie: alle Bilder und Anlagen des geöffneten Vorgangs (OSINT und
// Dokumentation) an einem Ort. Reine Ansicht auf die vorhandenen Dateiverweise:
// Originaldateien, Zuordnung zur Karte und Berichtsauswahl bleiben unverändert.
// Klassisches Skript vor app.js; legt beim Laden nur eigene Konstanten an.

const EVIDENCE_GALLERY_GROUPS = Object.freeze([
  ["image", "Bilder"], ["pdf", "PDF"], ["sheet", "Tabellen"],
  ["document", "Dokumente und Texte"], ["media", "Audio und Video"], ["other", "Sonstige"],
]);
const EVIDENCE_KIND_LABELS = Object.freeze({
  pdf: "PDF", sheet: "Tabelle", word: "Dokument", rtf: "Dokument", text: "Text", html: "Webseite",
  slides: "Präsentation", audio: "Audio", video: "Video", file: "Datei",
});

let evidenceGalleryReturnFocus = null;
let evidenceGallerySelectedKey = "";

function evidenceGalleryEntries(item) {
  return (item?.modules || []).flatMap(module => [
    ...(module.images || []).map(file => ({ module, file, image: true })),
    ...(module.attachments || []).map(file => ({ module, file, image: false })),
  ]).map(entry => ({ ...entry, key: JSON.stringify([entry.module.id, entry.file.id]) }));
}

function evidenceGalleryKind(entry) {
  if (entry.image) return "image";
  const extension = attachmentExtension(entry.file.name);
  return ["csv", "tsv"].includes(extension) ? "sheet" : attachmentKind(entry.file);
}

function evidenceGalleryGroup(entry) {
  const kind = evidenceGalleryKind(entry);
  if (["image", "pdf", "sheet"].includes(kind)) return kind;
  if (["word", "rtf", "text", "html", "slides"].includes(kind)) return "document";
  if (["audio", "video"].includes(kind)) return "media";
  return "other";
}

function evidenceGalleryExtension(entry) {
  const name = String(entry.file.name || "");
  return name.includes(".") ? attachmentExtension(name).toUpperCase() : "";
}

function evidenceGalleryTypeLabel(entry) {
  const kind = evidenceGalleryKind(entry);
  const label = kind === "image" ? "Bild" : EVIDENCE_KIND_LABELS[kind] || "Datei";
  const extension = evidenceGalleryExtension(entry);
  return extension && extension !== label.toUpperCase() ? `${label} · ${extension}` : label;
}

// Source, URL and retrieval time belong to the card, not to the single file.
function evidenceGallerySource(entry) {
  const values = entry.module.values || {};
  const url = String(values.url || (typeof contentLinks === "function" ? contentLinks(entry.module)[0]?.url : "") || "").trim();
  return {
    source: String(values.source || "").trim(),
    url,
    accessed: values.accessed ? formatDate(String(values.accessed), true) : "",
    cardDate: entry.module.type === "docCard" && values.cardDate ? formatDate(String(values.cardDate)) : "",
  };
}

function evidenceGallerySearchText(entry) {
  const source = evidenceGallerySource(entry);
  const reportOnly = isDocumentBlock(entry.module) ? `Berichtsabschnitt Nur Bericht ${usedReportHeading(entry.module) || "Freier Absatz"}` : "";
  return [entry.file.name, moduleTitle(entry.module), moduleDisplayLabel(entry.module), evidenceGalleryTypeLabel(entry), source.source, source.url, reportOnly]
    .join(" ").toLocaleLowerCase("de-DE");
}

function evidenceGalleryFiltered(entries) {
  const query = String(document.querySelector("#evidenceGallerySearch")?.value || "").trim().toLocaleLowerCase("de-DE");
  const group = String(document.querySelector("#evidenceGalleryType")?.value || "");
  return entries.filter(entry => (!group || evidenceGalleryGroup(entry) === group)
    && (!query || query.split(/\s+/).every(word => evidenceGallerySearchText(entry).includes(word))));
}

function evidenceGalleryThumb(entry) {
  const source = entry.image && !entry.file.missing ? localAssetSource(entry.file.dataUrl || entry.file.source) : "";
  if (source) return `<img src="${escapeHtml(source)}" alt="" decoding="async">`;
  const badge = entry.image ? "BILD" : evidenceGalleryExtension(entry).slice(0, 4) || "DATEI";
  return `<span class="evidence-thumb-badge" data-evidence-group="${evidenceGalleryGroup(entry)}">${escapeHtml(badge)}</span>`;
}

function evidenceGalleryTile(entry) {
  const selected = entry.key === evidenceGallerySelectedKey;
  const size = formatFileSize(Number(entry.file.size));
  const meta = [evidenceGalleryTypeLabel(entry), size].filter(Boolean).join(" · ");
  const reportOnly = isDocumentBlock(entry.module);
  const cardLabel = reportOnly ? `Berichtsabschnitt · ${usedReportHeading(entry.module) || "Freier Absatz"}` : moduleTitle(entry.module);
  return `<li class="evidence-tile ${selected ? "selected" : ""}" data-evidence-key="${escapeHtml(entry.key)}"${reportOnly ? ' data-evidence-report-only="true"' : ""}>
    <button type="button" class="evidence-tile-preview" data-evidence-details aria-pressed="${selected}" aria-controls="evidenceGalleryDetail" title="Klick für Details, Doppelklick für Vorschau: ${escapeHtml(entry.file.name || "Anlage")}">
      <span class="visually-hidden">Details anzeigen für </span><span class="evidence-thumb">${evidenceGalleryThumb(entry)}</span>
      <span class="evidence-tile-text"><strong>${escapeHtml(entry.file.name || "Unbenannte Datei")}</strong><small>${escapeHtml(meta)}</small><small class="evidence-tile-card">${reportOnly ? '<span class="evidence-report-only-badge">Nur Bericht</span> ' : ""}${escapeHtml(cardLabel)}</small></span>
      ${entry.file.missing ? '<span class="evidence-missing">Datei fehlt</span>' : ""}
    </button>
    <div class="evidence-tile-actions">
      <button type="button" class="button secondary small" data-evidence-preview>Vorschau</button>
      <button type="button" class="button secondary small" data-evidence-card>${reportOnly ? "Zum Absatz" : "Zum Kärtchen"}</button>
    </div>
  </li>`;
}

function evidenceGalleryDetail(entry) {
  if (!entry) return `<p class="evidence-detail-empty">Wähle einen Beleg aus, um Quelle, Abrufzeit und Prüfsumme zu sehen.</p>`;
  const source = evidenceGallerySource(entry);
  const reportOnly = isDocumentBlock(entry.module);
  const rows = [
    ["Dateityp", evidenceGalleryTypeLabel(entry)],
    ["Größe", formatFileSize(Number(entry.file.size))],
    ...(reportOnly
      ? [
        ["Zuordnung", "Berichtsabschnitt (nur im Bericht, nicht im Canvas)"],
        ["Abschnitt", usedReportHeading(entry.module) || "Freier Absatz"],
      ]
      : [[entry.module.type === "docCard" ? "Kärtchen" : "Karte", `${moduleTitle(entry.module)} (${moduleDisplayLabel(entry.module)})`]]),
    ["Quelle", source.source],
    ["Quellen-URL", source.url],
    ["Abrufzeit", source.accessed],
    ["Datum des Kärtchens", source.cardDate],
    ["Hinzugefügt", entry.file.addedAt ? formatDate(String(entry.file.addedAt), true) : ""],
    ["SHA-256", entry.file.sha256],
  ].filter(([, value]) => String(value || "").trim());
  return `<h3>${escapeHtml(entry.file.name || "Unbenannte Datei")}</h3>
    ${entry.file.missing ? '<p class="evidence-missing-note">Die Originaldatei wurde in der Ablage nicht gefunden.</p>' : ""}
    <dl>${rows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd${label === "SHA-256" ? ' class="evidence-hash"' : ""}>${escapeHtml(value)}</dd></div>`).join("")}</dl>
    ${source.source || source.url || source.accessed ? '<p class="evidence-detail-hint">Quelle und Abrufzeit stammen aus der zugehörigen Karte.</p>' : ""}
    <div class="evidence-detail-actions">
      <button type="button" class="button primary small" data-evidence-detail-preview>Vorschau öffnen</button>
      <button type="button" class="button secondary small" data-evidence-detail-card>${reportOnly ? "Zum Absatz" : "Zum Kärtchen"}</button>
    </div>`;
}

function renderEvidenceGalleryFilterOptions(entries) {
  const select = document.querySelector("#evidenceGalleryType");
  const current = select.value;
  const counts = new Map();
  entries.forEach(entry => counts.set(evidenceGalleryGroup(entry), (counts.get(evidenceGalleryGroup(entry)) || 0) + 1));
  select.innerHTML = `<option value="">Alle Dateitypen (${entries.length})</option>${EVIDENCE_GALLERY_GROUPS
    .filter(([group]) => counts.has(group))
    .map(([group, label]) => `<option value="${group}">${escapeHtml(label)} (${counts.get(group)})</option>`).join("")}`;
  select.value = counts.has(current) ? current : "";
  select.disabled = !entries.length;
  document.querySelector("#evidenceGallerySearch").disabled = !entries.length;
}

function renderEvidenceGallery() {
  const entries = evidenceGalleryEntries(project);
  const shown = evidenceGalleryFiltered(entries);
  const list = document.querySelector("#evidenceGalleryList");
  const detail = document.querySelector("#evidenceGalleryDetail");
  const count = document.querySelector("#evidenceGalleryCount");
  document.querySelector("#evidenceGalleryCase").textContent = caseDisplayTitle(project);
  // The detail always belongs to a visible tile; a filter moves it to the first hit.
  if (shown.length && !shown.some(entry => entry.key === evidenceGallerySelectedKey)) evidenceGallerySelectedKey = shown[0].key;
  if (!entries.length) {
    count.textContent = "Keine Belege";
    list.innerHTML = `<li class="evidence-gallery-empty"><strong>In diesem Vorgang gibt es noch keine Belege.</strong><span>Dateien hängst du an eine Karte oder legst sie über „Dateien ablegen“ auf dem Canvas ab.</span></li>`;
    detail.hidden = true;
    return;
  }
  count.textContent = shown.length === entries.length
    ? `${entries.length} ${entries.length === 1 ? "Beleg" : "Belege"}`
    : `${shown.length} von ${entries.length} Belegen`;
  list.innerHTML = shown.length ? shown.map(evidenceGalleryTile).join("")
    : `<li class="evidence-gallery-empty"><strong>Kein Beleg passt zur Suche.</strong><span>Suchbegriff oder Dateityp ändern.</span></li>`;
  detail.hidden = !shown.length;
  detail.innerHTML = shown.length ? evidenceGalleryDetail(shown.find(entry => entry.key === evidenceGallerySelectedKey)) : "";
}

function evidenceGalleryEntry(key) {
  return evidenceGalleryEntries(project).find(entry => entry.key === key);
}

function openEvidenceGallery(event) {
  if (!elements.evidenceGalleryOverlay.hidden) return;
  evidenceGalleryReturnFocus = event?.currentTarget || document.activeElement;
  document.querySelector("#evidenceGallerySearch").value = "";
  document.querySelector("#evidenceGalleryType").value = "";
  evidenceGallerySelectedKey = "";
  renderEvidenceGalleryFilterOptions(evidenceGalleryEntries(project));
  renderEvidenceGallery();
  elements.evidenceGalleryOverlay.hidden = false;
  lockBackgroundForOverlay();
  requestAnimationFrame(() => {
    if (elements.evidenceGalleryOverlay.hidden) return;
    const search = document.querySelector("#evidenceGallerySearch");
    (search.disabled ? document.querySelector("#closeEvidenceGalleryButton") : search).focus({ preventScroll: true });
  });
}

function closeEvidenceGallery({ restoreFocus = true } = {}) {
  if (elements.evidenceGalleryOverlay.hidden) return;
  mediaPreviewToken++;
  elements.evidenceGalleryOverlay.hidden = true;
  document.querySelector("#evidenceGalleryList").innerHTML = "";
  syncOverlayInert();
  unlockBackgroundAfterOverlay();
  if (restoreFocus) restoreOverlayFocus(evidenceGalleryReturnFocus, elements.toggleExplorerButton, { immediate: true });
}

function goToEvidenceCard(key) {
  const entry = evidenceGalleryEntry(key);
  if (!entry) return;
  closeEvidenceGallery({ restoreFocus: false });
  if (isDocumentBlock(entry.module)) return showReportDocumentBlock(entry.module.id);
  focusCanvasLinkTarget(entry.module.id);
}

function previewEvidence(key, trigger = null) {
  const entry = evidenceGalleryEntry(key);
  if (!entry) return;
  // WebKit does not focus a clicked button; focus it so closing the preview returns here.
  trigger?.focus({ preventScroll: true });
  openAttachmentPreview(entry.module.id, entry.file.id)
    .catch(error => showToast(`Die Vorschau konnte nicht geöffnet werden. ${errorText(error)}`));
}

function handleEvidenceGalleryClick(event) {
  const button = event.target.closest("button");
  if (!button || !elements.evidenceGalleryOverlay.contains(button)) return;
  const key = button.closest("[data-evidence-key]")?.dataset.evidenceKey || evidenceGallerySelectedKey;
  if ("evidenceCard" in button.dataset || "evidenceDetailCard" in button.dataset) return goToEvidenceCard(key);
  if ("evidenceDetailPreview" in button.dataset) return previewEvidence(key, button);
  if (!("evidenceDetails" in button.dataset || "evidencePreview" in button.dataset)) return;

  // Keep the tile mounted between clicks so double-click, focus and scroll position survive.
  const tile = button.closest("[data-evidence-key]");
  if (key !== evidenceGallerySelectedKey) {
    const entry = evidenceGalleryEntry(key);
    if (!entry) return;
    const previous = document.querySelector("#evidenceGalleryList .selected");
    previous?.classList.remove("selected");
    previous?.querySelector("[data-evidence-details]").setAttribute("aria-pressed", "false");
    evidenceGallerySelectedKey = key;
    tile.classList.add("selected");
    tile.querySelector("[data-evidence-details]").setAttribute("aria-pressed", "true");
    const detail = document.querySelector("#evidenceGalleryDetail");
    detail.innerHTML = evidenceGalleryDetail(entry);
    detail.scrollTop = 0;
  }
  if ("evidencePreview" in button.dataset || event.detail === 2) return previewEvidence(key, button);
  button.focus({ preventScroll: true });
  document.querySelector("#evidenceGalleryDetail").scrollIntoView({ block: "nearest" });
}

function trapEvidenceGalleryTab(event) {
  if (event.key !== "Tab") return;
  const controls = [...elements.evidenceGalleryOverlay.querySelectorAll("button, input, select")]
    .filter(control => !control.disabled && control.getClientRects().length);
  const first = controls[0], last = controls.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
