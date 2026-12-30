// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// TraceLine – inspector: relation and appearance controls, custom fields, type change and the details panel.
// Classic script, loaded before app.js; shares its global scope (moved unchanged from app.js).
function connectionLabelPresetButtons() {
  return `<div class="connection-label-presets"><span>Schnellauswahl</span><div>${connectionLabelPresets.map((label) => `<button type="button" data-connection-label-preset="${escapeHtml(label)}">${escapeHtml(label)}</button>`).join("")}</div></div>`;
}

function activeCustomRelationBasis(values) {
  return (values.customRelationBasis || []).filter((value, index) => value.trim() && values.customRelationBasisEnabled?.[index] !== false);
}

function renderCustomRelationBasis(values, extra = false) {
  return `<div class="form-stack" data-custom-basis-list="${extra ? 'extra' : 'primary'}" ${(values.customRelationBasis || []).length ? '' : 'hidden'}>${(values.customRelationBasis || []).length ? '<strong>Eigene Verknüpfungsmerkmale</strong>' : ''}
    ${(values.customRelationBasis || []).map((value, index) => `<div class="custom-field-row custom-basis-row"><label class="custom-basis-toggle"><input type="checkbox" aria-label="Eigenes Verknüpfungsmerkmal aktivieren" data-custom-basis-enabled="${index}" ${values.customRelationBasisEnabled?.[index] !== false ? 'checked' : ''}><span>Aktiv</span></label><div class="field custom-basis-value"><input aria-label="Eigenes Verknüpfungsmerkmal" data-custom-basis="${index}" value="${escapeHtml(value)}"></div><button type="button" class="icon-button danger" aria-label="Merkmal entfernen" data-remove-custom-basis="${index}">×</button></div>`).join('')}
    ${(values.customRelationBasis || []).length ? '<span class="hint">Angehakte eigene Merkmale mit Text fließen in den Berichtstext ein.</span>' : ''}</div>`;
}

function accountAssessmentLabel(label, status, values, sourceId, targetId, primary) {
  if (!accountHolderPair(sourceId, targetId, values.relationType || 'derived') || !['probable', 'definite'].includes(status)) return label;
  const grade = ReportWorkspace.relationGrade(project, values, sourceId, targetId, primary);
  if (grade.scope !== 'accountHolder' && grade.status === status) return `${label} (bisherige Bewertung)`;
  return status === 'definite' ? 'Eindeutig zugeordnet – dieselbe Person' : 'Sehr wahrscheinlich dieselbe Person';
}

function renderAccountHolderScope(values, sourceId, targetId, primary) {
  if (!accountHolderPair(sourceId, targetId, values.relationType || 'derived')) return '';
  const grade = ReportWorkspace.relationGrade(project, values, sourceId, targetId, primary);
  const pending = grade.scope !== 'accountHolder' && ['probable', 'definite'].includes(grade.status);
  return `<div class="form-stack" data-account-holder-scope>
    <span class="hint">Eine neue Zuordnungsbewertung bezieht sich bei diesen beiden Konten auf dieselbe Person dahinter, nicht auf eine namentlich bekannte Identität. Die ausgewählten Verknüpfungsmerkmale bilden die Grundlage. Ohne aktive Merkmale wird keine Kontenzuordnung formuliert.</span>
    ${pending ? `<span class="hint">Die bisherige Stufe bewertet nur den Zusammenhang. Bestehende Texte und Bewertungen werden nicht automatisch umgedeutet.</span><button class="button secondary small" type="button" data-confirm-account-holder>Als „${grade.status === 'definite' ? 'eindeutig dieselbe Person' : 'sehr wahrscheinlich dieselbe Person'}“ bestätigen</button>` : grade.scope === 'accountHolder' ? '<span class="hint">Bestätigte Bewertungsbedeutung: dieselbe Person hinter genau diesen beiden Konten. Berichtstexte ändern sich erst nach Übernahme eines Vorschlags.</span>' : ''}
  </div>`;
}

// Features of one connection: the chosen ones stay in view, further ones
// behind "Merkmal hinzufügen". A grade "wahrscheinlich"/"eindeutig" needs a
// feature to reach the report: then, without one, the list stays open.
function relationFeatureControls(values, extra, sourceId, targetId) {
  const grade = ReportWorkspace.relationGrade(project, values, sourceId, targetId, !extra).status;
  const needsFeature = ['probable', 'definite'].includes(grade) && !activeCustomRelationBasis(values).length;
  const attribute = extra ? "data-extra-relation-basis" : "data-relation-basis";
  const selected = Array.isArray(values.relationBasis) ? values.relationBasis : [];
  const option = item => `<label class="checkbox-field relation-feature"><input type="checkbox" ${attribute}="${item.key}" ${selected.includes(item.key) ? "checked" : ""} /> ${escapeHtml(item.label)}</label>`;
  const chosen = relationOptions.filter(item => selected.includes(item.key)), rest = relationOptions.filter(item => !selected.includes(item.key));
  return `<div class="relation-options relation-features" data-relation-features="${extra ? "extra" : "primary"}">
    <span>Merkmale, die das belegen</span>
    ${chosen.length ? `<div class="relation-feature-chosen">${chosen.map(option).join("")}</div>` : ""}
    <details class="relation-feature-more" ${!chosen.length && needsFeature ? "open" : ""}><summary>${chosen.length ? "Merkmal hinzufügen" : "Merkmal auswählen"}</summary>${rest.map(option).join("")}</details>
    ${renderCustomRelationBasis(values, extra)}
  </div>`;
}

function relationFindingControl(values, extra) {
  const value = extra ? values.finding : values.relationFinding;
  return `<div class="field relation-finding-field report-only">
    <label for="relationFindingInput">Was führte zu diesem Fund? <span class="hint">(optional, für den Bericht)</span></label>
    <textarea id="relationFindingInput" data-relation-finding="${extra ? "extra" : "primary"}" rows="2" maxlength="${RELATION_FINDING_MAX}" placeholder="Zum Beispiel: Die Kontowiederherstellung bei PayPal zeigte einen Kontohinweis zur E-Mail-Adresse.">${escapeHtml(value || "")}</textarea>
    <span class="hint">Steht wortgetreu direkt nach dem Satz zu dieser Verbindung.</span>
  </div>`;
}

// Report hints that concern exactly this connection (e.g. a relation type
// that claims more than a research clue), shown where the type is chosen.
const RELATION_TYPE_HINTS = ["TYPE_CLAIMS_MORE", "DIRECTION_UNUSUAL", "PERSON_SECONDARY"];
function relationEditorHints(module, relationId, aboutType) {
  if (!hasOsintReport()) return "";
  const plan = reportGraphCaches.get(project)?.plans.get(module.id);
  const hints = plan ? ReportText.graphInputHints(plan).filter(hint => hint.relationId === relationId && RELATION_TYPE_HINTS.includes(hint.code) === aboutType) : [];
  return hints.length ? `<div class="relation-editor-hints">${hints.map(hint => `<p class="hint ${hint.level === "warning" ? "warning" : ""}" data-relation-hint="${escapeHtml(hint.code)}">${escapeHtml(hint.message)}</p>`).join("")}</div>` : "";
}

function relationReportParagraphHint(module) {
  if (!hasOsintReport()) return "";
  return `<div class="relation-report-paragraph" data-relation-report-paragraph ${reportParagraphNeedsReview(module) ? "" : "hidden"}>
    <p role="status">${reportParagraphReviewMessage}</p>${reportParagraphJumpButton(module)}
  </div>`;
}

// Folded parts of the details panel stay open while the same card is edited.
let inspectorOpenParts = { moduleId: "", names: new Set() };
function inspectorPart(module, name) {
  const open = inspectorOpenParts.moduleId === module.id && inspectorOpenParts.names.has(name);
  return `data-inspector-part="${name}" ${open ? "open" : ""}`;
}
function bindInspectorParts(module) {
  // The click comes before the folding itself, so the wanted state is the opposite.
  elements.inspector.querySelectorAll("[data-inspector-part] > summary").forEach(summary => summary.addEventListener("click", () => {
    const part = summary.parentElement;
    if (inspectorOpenParts.moduleId !== module.id) inspectorOpenParts = { moduleId: module.id, names: new Set() };
    inspectorOpenParts.names[part.open ? "delete" : "add"](part.dataset.inspectorPart);
  }));
}

function relationStep(title, body, className = "") {
  return `<section class="relation-step ${className}"><h4>${title}</h4>${body}</section>`;
}

function relationMoreOptions(module, value, color, extra) {
  const id = extra ? "extraConnectionLabelInput" : "connectionLabelInput";
  const label = String(value || "").trim();
  return `<details class="relation-more" ${inspectorPart(module, "relation")}><summary>Weitere Optionen${label ? ` · Pfeil „${escapeHtml(label)}“` : ""}</summary>
    <button type="button" class="button secondary small" data-add-custom-basis>Eigenes Merkmal hinzufügen</button>
    <div class="arrow-appearance form-stack">
      <div class="field">
        <label for="${id}">Beschriftung am Pfeil</label>
        <input id="${id}" type="text" value="${escapeHtml(value || "")}" placeholder="Automatische Bezeichnung verwenden" />
        <span class="hint">Nur im Canvas. Leer lassen, um den Beziehungstyp anzuzeigen.</span>
      </div>
      ${connectionLabelPresetButtons()}
      ${edgeColorControl(color, extra)}
    </div>
    <button class="button danger small disconnect-relation-button" id="${extra ? "disconnectExtraRelationButton" : "disconnectRelationButton"}" type="button">${extra ? "Diese Verbindung lösen" : "Verbindung lösen"}</button>
  </details>`;
}

// Sentence starts under the note of a card (Quellenrolle while capturing):
// one click inserts at the cursor; optional, no extra field.
function renderNoteStarters(module) {
  const starters = InvestigationReport.noteStarters(module);
  return starters.length ? `<div class="card-note-starters" aria-label="Satzanfang einfügen"><span class="hint">Satzanfang:</span>${starters.map(text => `<button type="button" class="button secondary small" data-note-starter="${escapeHtml(text)}">${escapeHtml(text.trim())} …</button>`).join("")}</div>` : "";
}

function renderExtraConnectionControls(module) {
  const connection = project.canvas.connections.find((item) => item.id === selectedExtraConnectionId && item.targetId === module.id);
  if (!connection) return "";
  if (connection.personAssessment) return `<div class="relation-box extra-relation-box"><strong>Geprüfter Personenbezug</strong><p>${escapeHtml(connection.personAssessment.reason)}</p><p>Diese Bewertung gilt nur für dieses Paar. Berichtstexte bleiben unverändert.</p><button class="button secondary" id="editPersonAssessmentButton" type="button">Personenzuordnung prüfen / ändern</button><button class="button danger small" id="disconnectExtraRelationButton" type="button">Diese Bewertung entfernen</button></div>`;
  const source = project.modules.find((item) => item.id === connection.sourceId);
  if (isDocumentationCase() && (module.type === "person" || source?.type === "person")) {
    return `<div class="relation-box extra-relation-box">
      <strong>Verbindung: ${escapeHtml(source ? moduleTitle(source) : "Ausgangspunkt")} → ${escapeHtml(moduleTitle(module))}</strong>
      <button class="button danger small" id="disconnectExtraRelationButton" type="button">Diese Verbindung lösen</button>
    </div>`;
  }
  return `<div class="relation-box extra-relation-box">
    <strong>Verbindung: ${escapeHtml(source ? moduleTitle(source) : "Informationsgrundlage")} → ${escapeHtml(moduleTitle(module))}</strong>
    ${relationStep("Woher stammt der Fund?", `<div class="field"><label for="extraRelationTypeSelect">Beziehungstyp</label><select id="extraRelationTypeSelect">${relationTypes.map(item => `<option value="${item.key}" ${item.key === (connection.relationType || "derived") ? "selected" : ""}>${escapeHtml(item.label)}</option>`).join("")}</select></div>
      ${relationEditorHints(module, `extra:${connection.id}`, true)}`)}
    ${relationStep("Wie sicher ist der Zusammenhang?", `<div class="field"><label for="extraRelationStatusSelect">Bewertung dieser Verbindung</label><select id="extraRelationStatusSelect">${[["unresolved", "Nicht bewertet / bitte prüfen"], ["existenceOnly", "Nur Rechercheweg"], ["probable", "Hohe Wahrscheinlichkeit"], ["definite", "Eindeutiger Zusammenhang"]].map(([value, label]) => `<option value="${value}" ${value === (connection.attributionStatus || "unresolved") ? "selected" : ""}>${accountAssessmentLabel(label, value, connection, connection.sourceId, connection.targetId, false)}</option>`).join("")}</select></div>
      ${relationEditorHints(module, `extra:${connection.id}`, false)}
      ${relationFeatureControls(connection, true, connection.sourceId, connection.targetId)}
      ${accountHolderDetails(renderAccountHolderScope(connection, connection.sourceId, connection.targetId, false))}`)}
    ${relationStep("Was steht im Bericht?", `<div class="checkbox-field">
        <input id="extraConnectionReportCheckbox" type="checkbox" ${connection.includeInReport === true ? "checked" : ""} />
        <label for="extraConnectionReportCheckbox">Im Bericht berücksichtigen
          <small>Sonst bleibt diese Verbindung nur im Canvas.</small>
        </label>
      </div>
      ${relationFindingControl(connection, true)}
      ${relationReportParagraphHint(module)}`, "report-only")}
    ${relationMoreOptions(module, connection.connectionLabel, connection.color, true)}
  </div>`;
}

// "Dieselbe Person hinter beiden Konten" stays an explicit decision for this
// pair, one click away instead of permanently open.
function accountHolderDetails(markup) {
  if (!markup) return "";
  const pending = markup.includes("data-confirm-account-holder");
  return `<details class="account-holder-details" ${pending ? "open" : ""}><summary>Dieselbe Person hinter beiden Konten?</summary>${markup}</details>`;
}

function renderRelationControls(module, assessmentMarkup = "") {
  if (isDocumentBlock(module)) return "";
  if (project.canvas.connections.some(edge => edge.id === selectedExtraConnectionId && edge.targetId === module.id)) return "";
  const relationEnabled = Boolean(module.values.derivedFromId);
  const sourceOptions = `<option value="${CASE_ROOT_ID}" ${module.values.derivedFromId === CASE_ROOT_ID ? "selected" : ""}>Informationsgrundlage des Vorgangs</option>` + project.modules
    .filter(item => item.id !== module.id && item.type !== 'todoCard' && !isDocumentBlock(item))
    .map((item) => `<option value="${escapeHtml(item.id)}" ${module.values.derivedFromId === item.id ? "selected" : ""}>${escapeHtml(moduleDisplayLabel(item))} – ${escapeHtml(moduleTitle(item))}</option>`)
    .join("");
  if (!relationEnabled) return `<div class="relation-box" data-primary-relation>
    <p>Diese Karte ist noch mit keinem anderen Fund verknüpft.</p>
    <button type="button" class="button primary small" id="connectRelationButton">Mit einem Fund verknüpfen</button>
    ${assessmentMarkup ? `<details class="relation-more" ${inspectorPart(module, "relation")}><summary>Einordnung ohne Verbindung</summary>${assessmentMarkup}</details>` : ""}
    ${relationReportParagraphHint(module)}
  </div>`;
  const selectedRelationType = module.values.relationType || "derived";
  const source = project.modules.find((item) => item.id === module.values.derivedFromId);
  const relationStartsAtCaseRoot = module.values.derivedFromId === CASE_ROOT_ID;
  const sourceLabel = module.values.derivedFromId === CASE_ROOT_ID ? "Informationsgrundlage" : source ? moduleTitle(source) : "Ausgangspunkt";
  return `<div class="relation-box" data-primary-relation>
    <strong>Verbindung: ${escapeHtml(sourceLabel)} → ${escapeHtml(moduleTitle(module))}</strong>
    ${relationStep("Woher stammt der Fund?", `<div class="field">
        <label for="derivedFromSelect">Entstanden aus</label>
        <select id="derivedFromSelect">${sourceOptions}</select>
      </div>
      <div class="field">
        <label for="relationTypeSelect">Beziehungstyp</label>
        <select id="relationTypeSelect" ${relationStartsAtCaseRoot ? "disabled" : ""}>${relationTypes.map((item) => `<option value="${item.key}" ${selectedRelationType === item.key ? "selected" : ""}>${escapeHtml(item.label)}</option>`).join("")}</select>
        ${relationStartsAtCaseRoot ? '<span class="hint">Von der Informationsgrundlage aus ist die Verbindung immer der Ausgangspunkt.</span>' : ""}
      </div>
      ${relationEditorHints(module, `primary:${module.id}`, true)}`)}
    ${relationStep("Wie sicher ist der Zusammenhang?", `${assessmentMarkup}
      ${relationEditorHints(module, `primary:${module.id}`, false)}
      ${relationFeatureControls(module.values, false, module.values.derivedFromId, module.id)}
      ${accountHolderDetails(renderAccountHolderScope(module.values, module.values.derivedFromId, module.id, true))}`)}
    ${relationStep("Was steht im Bericht?", `<label class="checkbox-field"><input id="primaryRelationReportCheckbox" type="checkbox" ${module.values.relationIncludeInReport !== false ? 'checked' : ''} />Im Bericht berücksichtigen</label>
      ${relationFindingControl(module.values, false)}
      ${relationReportParagraphHint(module)}`, "report-only")}
    ${relationMoreOptions(module, module.values.connectionLabel, module.values.edgeColor, false)}
  </div>`;
}

function renderCanvasAppearanceControls(module) {
  const defaultColor = module.values.canvasNote ? "#8a742c" : "#123c66";
  const minimums = canvasNodeMinimums(module);
  return `<div class="canvas-appearance-box">
    <strong>Canvas-Darstellung</strong>
    <div class="field"><label for="researchOverviewVisibility">In Rechercheübersicht anzeigen</label>
      <select id="researchOverviewVisibility" data-field="researchOverviewVisibility">
        ${[['auto', 'Auto'], ['yes', 'Ja'], ['no', 'Nein']].map(([value, label]) => `<option value="${value}" ${(module.values.researchOverviewVisibility || 'auto') === value ? 'selected' : ''}>${label}</option>`).join('')}
      </select><span class="hint">Nur die Übersicht: ausgeblendete Zwischenschritte unterbrechen den Rechercheweg nicht.</span>
    </div>
    <div class="canvas-appearance-grid">
      <div class="field"><label for="canvasColorInput">${module.values.canvasNote ? 'Notizfarbe' : 'Farbe'}</label>${module.values.canvasNote ? `<select id="canvasColorInput">${!Object.values(NoteEditor.colors).includes(module.values.canvasColor || NoteEditor.colors.yellow) ? `<option value="${escapeHtml(module.values.canvasColor)}" selected>Bisherige Farbe</option>` : ''}${Object.entries(NoteEditor.colors).map(([key, color]) => `<option value="${color}" ${(module.values.canvasColor || NoteEditor.colors.yellow) === color ? 'selected' : ''}>${NoteEditor.labels[key]}</option>`).join('')}</select>` : `<input id="canvasColorInput" type="color" value="${escapeHtml(canvasNodeAppearance(module).color || defaultColor)}" />`}</div>
      <div class="field"><label for="canvasWidthInput">Breite</label><input id="canvasWidthInput" type="number" min="${minimums.width}" max="900" step="10" value="${escapeHtml(module.values.canvasWidth || "")}" placeholder="Automatisch" /></div>
      ${module.type === "todoCard" ? "" : `<div class="field"><label for="canvasHeightInput">Höhe</label><input id="canvasHeightInput" type="number" min="${minimums.height}" max="900" step="10" value="${escapeHtml(module.values.canvasHeight || "")}" placeholder="Automatisch" /></div>`}
    </div>
    <button class="button secondary small" id="resetCanvasAppearanceButton" type="button">Darstellung zurücksetzen</button>
    <span class="hint">Mindestgröße für diesen Inhalt: ${minimums.width} × ${minimums.height} px. Die Größe kann zusätzlich am Griff unten rechts direkt im Canvas verändert werden.</span>
  </div>`;
}

function pendingSourceState(module) {
  const entry = project.report?.graph?.sections?.[module.id];
  const pending = Boolean(entry && entry.acceptedInputFingerprint !== entry.currentInputFingerprint);
  const accepted = pending && typeof entry.acceptedSource === "string" ? entry.acceptedSource.trim() : null;
  const current = typeof rawReportSourceText === "function"
    ? rawReportSourceText({ ...module, printSource: undefined })
    : String(module.values?.url || "").trim() || String(module.values?.source || "").trim();
  const differs = accepted !== null && accepted !== current;
  return { pending, accepted, current, differs };
}

function moduleHasSourceCapability(module) {
  if (!module || !moduleTypes[module.type]) return false;
  if (module.type === "contentEntry") return true;
  return moduleDataFields(module).some((field) => field.key === "source" || field.key === "url");
}

function pendingSourceHintText(accepted, current) {
  if (accepted && !current) {
    return `Im Bericht steht wegen einer offenen Änderung weiterhin die bisherige Quelle „${accepted}“ (aktuelles Feld ist leer).`;
  }
  if (accepted && current) {
    return `Im Bericht steht wegen einer offenen Änderung weiterhin die bisherige Quelle „${accepted}“ (neuer Stand: „${current}“).`;
  }
  return `Die neue Quelle „${current}“ erscheint erst nach Freigabe der offenen Änderung im Bericht.`;
}

function renderSourceVisibilityControl(module) {
  if (!hasOsintReport() || !moduleHasSourceCapability(module)) return "";
  const { accepted, current, differs } = pendingSourceState(module);
  const hiddenInReport = module.values.includeSource === false;
  const visible = Boolean(current || hiddenInReport || (differs && (accepted || current)));
  const showPendingHint = differs && !hiddenInReport;
  return `<div class="source-visibility-box" data-source-visibility-box ${visible ? "" : "hidden"}>
    <div class="checkbox-field">
      <input id="includeSourceCheckbox" type="checkbox" ${hiddenInReport ? "" : "checked"} />
      <label for="includeSourceCheckbox">Quelle im Bericht anzeigen
        <small>Deaktivieren, um die Quelle intern zu dokumentieren, aber im Bericht und PDF auszublenden.</small>
      </label>
    </div>
    <div class="pending-source-hint" data-pending-source-hint ${showPendingHint ? "" : "hidden"}>
      <span data-pending-source-text>${showPendingHint ? escapeHtml(pendingSourceHintText(accepted, current)) : ""}</span>
      <span class="pending-source-hint-actions">
        <button class="button primary small" type="button" data-apply-pending-source>${accepted && !current ? "Entfernung übernehmen" : "Quelle übernehmen"}</button>
        <button class="button secondary small" type="button" data-review-pending-source>Änderung prüfen</button>
      </span>
    </div>
  </div>`;
}

function updateSourceVisibilityControl(module) {
  const box = elements.inspector.querySelector("[data-source-visibility-box]");
  if (!box) return;
  const { accepted, current, differs } = pendingSourceState(module);
  const hiddenInReport = module.values.includeSource === false;
  box.hidden = !(current || hiddenInReport || (differs && (accepted || current)));
  const checkbox = box.querySelector("#includeSourceCheckbox");
  if (checkbox) checkbox.checked = !hiddenInReport;
  const hint = box.querySelector("[data-pending-source-hint]");
  const text = box.querySelector("[data-pending-source-text]");
  const applyBtn = box.querySelector("[data-apply-pending-source]");
  const showPendingHint = differs && !hiddenInReport;
  if (hint) hint.hidden = !showPendingHint;
  if (text) text.textContent = showPendingHint ? pendingSourceHintText(accepted, current) : "";
  if (applyBtn) applyBtn.textContent = accepted && !current ? "Entfernung übernehmen" : "Quelle übernehmen";
}

function renderAccessTimeControl(module) {
  return `<div class="access-time-box">
    <div class="checkbox-field">
      <input id="includeAccessedCheckbox" type="checkbox" ${module.values.includeAccessed === true ? "checked" : ""} />
      <label for="includeAccessedCheckbox">Abrufzeitpunkt im Bericht ausgeben
        <small>Optional. Bei einer Quelle oder URL erscheint der Zeitpunkt in der Quellenzeile; andernfalls im Fließtext.</small>
      </label>
    </div>
    <div class="field" ${module.values.includeAccessed === true ? "" : "hidden"}>
      <label for="module-accessed-${escapeHtml(module.id)}">Abrufzeitpunkt</label>
      <input id="module-accessed-${escapeHtml(module.id)}" data-field="accessed" type="datetime-local" value="${escapeHtml(module.values.accessed || "")}" />
    </div>
  </div>`;
}

const MAX_CUSTOM_FIELDS = 20;
// Field names already used in this case: the same entity type first, then the
// most frequent ones. Names this entity already has are left out.
function usedCustomFieldNames(module) {
  const key = name => name.toLocaleLowerCase("de-DE"), names = new Map();
  const own = new Set((module.values.customFields || []).map(field => key(String(field?.key || "").trim())));
  for (const item of project.modules) for (const field of Array.isArray(item.values.customFields) ? item.values.customFields : []) {
    const name = String(field?.key || "").trim();
    if (!name || name.length > 60 || own.has(key(name))) continue;
    const entry = names.get(key(name)) || { name, same: 0, count: 0 };
    entry.count++; if (item.type === module.type) entry.same++;
    names.set(key(name), entry);
  }
  return [...names.values()].sort((a, b) => b.same - a.same || b.count - a.count || a.name.localeCompare(b.name, "de")).slice(0, 6).map(entry => entry.name);
}

function renderCustomFieldsEditor(module) {
  // Every OSINT entity may carry own fields; working papers have their own editors.
  if (module.type !== "custom" && (["freeText", "docCard", "todoCard"].includes(module.type) || isDocumentationCase())) return "";
  const fields = Array.isArray(module.values.customFields) ? module.values.customFields : [];
  const reported = field => module.type === "custom" ? field.report !== false : field.report === true;
  const names = fields.length < MAX_CUSTOM_FIELDS ? usedCustomFieldNames(module) : [];
  return `<div class="custom-fields-editor">
    <div class="custom-fields-heading"><strong>Eigene Datenfelder</strong><button class="button secondary small" id="addCustomFieldButton" type="button" ${fields.length >= MAX_CUSTOM_FIELDS ? 'disabled' : ''}>＋ Feld hinzufügen</button></div>
    <p class="hint">${fields.length} / ${MAX_CUSTOM_FIELDS} Felder${fields.length >= MAX_CUSTOM_FIELDS ? ' · Grenze erreicht. Vorhandene Felder bleiben bearbeitbar.' : ''}</p>
    ${fields.length ? fields.map((field, index) => `<div class="custom-field-row" data-custom-field-row="${index}">
      <div class="field"><input data-custom-field-key="${index}" value="${escapeHtml(field.key || "")}" placeholder="Feldname" aria-label="Name des eigenen Feldes" />
      <input data-custom-field-value="${index}" value="${escapeHtml(field.value || "")}" placeholder="Wert" aria-label="Wert des eigenen Feldes" /></div>
      <label class="custom-field-report"><input data-custom-field-report="${index}" type="checkbox" ${reported(field) ? "checked" : ""} />Im Bericht ausgeben</label>
      <button class="icon-button danger" data-remove-custom-field="${index}" type="button" title="Eigenes Feld entfernen" aria-label="Eigenes Feld entfernen">×</button>
    </div>`).join("") : '<p class="hint">Zum Beispiel „Gerätenummer“, „Forum“, „Status“ oder andere fallspezifische Angaben.</p>'}
    ${names.length ? `<div class="custom-field-names"><span>Schon verwendet:</span>${names.map(name => `<button class="button secondary small" type="button" data-add-custom-field-name="${escapeHtml(name)}">＋ ${escapeHtml(name)}</button>`).join("")}</div>` : ""}
  </div>`;
}

// Removes values that only describe the previous kind of entity and are still
// exactly as the app created them. Anything the user entered stays.
function dropStaleTypeDefaults(module, nextType) {
  const values = module.values;
  const previousPreset = entityPresets[modulePresetKey(module)];
  if (previousPreset) for (const [key, value] of Object.entries(previousPreset.values)) if (values[key] === value) delete values[key];
  const keeps = key => moduleTypes[nextType].fields.some(field => field.key === key);
  if ([DROPPED_FILE_PLACEHOLDERS.image, DROPPED_FILE_PLACEHOLDERS.video, DROPPED_FILE_PLACEHOLDERS.document].includes(values.description) && !["evidence", "media", "document"].includes(nextType)) delete values.description;
  if (values.source === DROPPED_FILE_PLACEHOLDERS.source && !["evidence", "media", "document"].includes(nextType)) delete values.source;
  const fileTitles = [...(module.images || []), ...(module.attachments || [])].map(file => String(file.name || "").replace(/\.[^.]+$/, ""));
  if (values.title && fileTitles.includes(values.title) && !keeps("title")) delete values.title;
}

function changeModuleType(module, selection) {
  const presetKey = String(selection || "").startsWith("preset:") ? String(selection).slice(7) : "";
  const preset = entityPresets[presetKey];
  const nextType = preset?.type || selection;
  if (!moduleTypes[nextType] || (module.type === nextType && modulePresetKey(module) === presetKey)) return;
  const previousType = module.type;
  const previousTitle = moduleTitle(module);
  dropStaleTypeDefaults(module, nextType);
  if (preset) Object.assign(module.values, preset.values);
  delete module.values.needsClassification;
  module.type = nextType;
  // Own fields keep their place in the report when a "Weitere Angabe" is classified.
  if (previousType === "custom" && nextType !== "custom" && Array.isArray(module.values.customFields)) {
    if (module.values.customFields.length) module.values.customFields.forEach(field => { field.report = field.report !== false; });
    else delete module.values.customFields;
  }
  if (nextType === "custom") {
    module.values.customFields ||= [];
    module.values.customColor ||= module.values.canvasColor || "#123c66";
    module.values.canvasColor ||= module.values.customColor;
  }
  if (platformModuleTypes.has(nextType)) {
    module.values.profileId ||= module.values.accountId || "";
    module.values.internalNotes ||= "";
  }
  if (nextType === "dataBreach") module.values.internalNotes ||= "";
  if (nextType === "freeText") {
    module.values.heading ||= previousTitle;
    module.values.text ||= module.narrative || "Rechercheunterlage im Fall-Canvas.";
  } else {
    if (previousType === "freeText") module.values.includeInReport = true;
    delete module.values.heading;
    delete module.values.text;
    module.values.attributionStatus ||= "unresolved";
  }
  if (["email", "evidence"].includes(nextType)) module.values.includeInReport = false;
  if (module.autoText) module.narrative = generateNarrative(module);
  syncReportGraph({ notify: true });
  renderModules();
  renderInspector();
  scheduleSave();
  showToast(`Entität als ${moduleDisplayLabel(module)} eingeordnet`);
}

function inspectorNarrativeSourceFingerprint(module) {
  return ReportWorkspace.sourceFingerprint({ projectId: project.id, moduleId: module.id,
    graphInput: syncReportGraph()?.plans.get(module.id)?.inputFingerprint,
    legacyAssessment: module.values.attributionStatus, relationEvaluation: module.values.relationEvaluation,
    text: String(module.narrative || ""), instruction: String(module.values.localLlmInstruction || "").trim(),
    note: String(module.values.internalNotes || ""), fact: LocalLlmProvider.safeFact(reportFactFromModule(module)),
    provider: textGenerationSettings.provider, model: textGenerationSettings.model });
}

function renderInspectorNarrativeProposal(module) {
  const proposal = inspectorNarrativeProposal;
  if (!proposal || proposal.projectId !== project.id || proposal.moduleId !== module.id) return "";
  const stale = proposal.sourceFingerprint !== inspectorNarrativeSourceFingerprint(module);
  if (proposal.operation === "rejected") return `<details class="inspector-narrative-proposal" open>
    <summary>Beanstandeter KI-Text</summary>
    <p class="hint">${escapeHtml(proposal.reason)}</p>
    <label for="rejectedNarrativeText">Entwurf zur manuellen Bearbeitung</label>
    <textarea id="rejectedNarrativeText" rows="6">${escapeHtml(proposal.text)}</textarea>
    <div class="inspector-actions">
      <button class="button secondary small" id="applyRejectedNarrativeButton" type="button" ${stale ? "disabled" : ""}>Als manuelle Fassung übernehmen</button>
      <button class="button secondary small" id="discardNarrativeProposalButton" type="button">Verwerfen</button>
    </div>
  </details>`;
  const noteMerge = proposal.operation === "noteMerge";
  const ruleBasedFallback = proposal.operation === "ruleBasedFallback";
  return `<section class="inspector-narrative-proposal ${stale ? "stale" : ""}" aria-label="${ruleBasedFallback ? "Regelbasierter Vorschlag" : "Vorschlag des lokalen Modells"}">
    <div class="research-notes-heading"><strong>${noteMerge ? "Vorschlag – zusammengeführter Berichtstext" : ruleBasedFallback ? "Sicherer regelbasierter Vorschlag" : "Vorschlag"}</strong><span>${stale ? "Ausgangstext geändert" : "noch nicht übernommen"}</span></div>
    <p>${escapeHtml(proposal.text)}</p>
    ${ruleBasedFallback ? '<p class="hint">Der Modellvorschlag wurde von der fachlichen Prüfung abgelehnt. Stattdessen wird eine ausschließlich aus den strukturierten Falldaten erzeugte Fassung zur bewussten Übernahme angeboten.</p>' : ""}
    ${LocalLlmProvider.requestsSummary(proposal.instruction) ? '<p class="hint">Zusammenfassung angefordert: Beschreibungsdetails dürfen entfallen. Bitte vor der Übernahme vergleichen.</p>' : ""}
    ${stale ? '<p class="hint">Text oder Auftrag wurden inzwischen geändert. Erstelle einen neuen Vorschlag.</p>' : `<div class="inspector-actions">
      <button class="button primary small" id="acceptNarrativeProposalButton" type="button">${noteMerge ? "In Berichtstext einarbeiten" : ruleBasedFallback ? "Regelbasierte Fassung übernehmen" : "Vorschlag übernehmen"}</button>
      <button class="button secondary small" id="discardNarrativeProposalButton" type="button">Verwerfen</button>
    </div>`}
  </section>`;
}

function refreshCanvasNote(module) {
  const node = elements.graphNodes.querySelector(`[data-graph-node="${CSS.escape(module.id)}"]`);
  if (!node) return;
  node.style.setProperty('--node-color', module.values.canvasColor || NoteEditor.colors.yellow);
  node.style.width = `${Math.max(canvasNodeMinimums(module).width, Number(module.values.canvasWidth) || 0)}px`;
  node.querySelector('.graph-node-heading strong').textContent = moduleTitle(module);
  autosizeCanvasNote(node.querySelector('[data-graph-note]'));
}

const pendingInspectorModules = new Map();
let inspectorModuleFrame = 0;
function refreshModuleAfterInput(module) {
  pendingInspectorModules.set(module, project);
  if (inspectorModuleFrame) return;
  inspectorModuleFrame = requestAnimationFrame(() => {
    inspectorModuleFrame = 0;
    const changed = [...pendingInspectorModules].filter(([item, owner]) => owner === project && project.modules.includes(item));
    pendingInspectorModules.clear();
    if (!changed.length) return;
    const selected = changed.find(([item]) => item.id === selectedModuleId);
    if (selected) updateInspectorHeading(selected[0]);
    if (workView !== 'canvas') { renderModules(); return; }
    for (const [item] of changed) {
      if (item.values.canvasNote) { refreshCanvasNote(item); continue; }
      const node = elements.graphNodes.querySelector(`[data-graph-node="${CSS.escape(item.id)}"]`);
      if (!node || !canvasModuleVisible(item)) { requestCanvasRender(); continue; }
      // Reuse the canonical template, but preserve node listeners and active
      // media/editor DOM. Only passive text/appearance changes while typing.
      const template = document.createElement('template');
      template.innerHTML = graphNodeTemplate(item);
      const fresh = template.content.firstElementChild;
      node.className = fresh.className;
      node.style.cssText = fresh.style.cssText;
      for (const selector of ['.graph-node-heading', '.graph-node-icon', '.graph-entity-details', '.doc-card-blocks', '.graph-internal-note']) {
        const old = node.querySelector(selector), replacement = fresh.querySelector(selector);
        if (old && replacement) old.replaceWith(replacement);
        else if (old) old.remove();
        else if (replacement) {
          // Without a report footer (documentation cards) insert in template order.
          const body = node.querySelector('.graph-node-body');
          const after = selector === '.graph-entity-details' ? body?.querySelector('.graph-evidence-preview') : null;
          const before = body?.querySelector('.graph-file-open, .graph-node-footer');
          if (after) after.after(replacement); else if (before) before.before(replacement); else body?.append(replacement);
        }
      }
    }
    requestCanvasEdgesRender();
  });
}

// infer: URL, domain and link fields only. Free text needs http(s):// or www.
function inspectorWebAddress(value, infer = false) {
  let address = value.trim();
  if (/[\s\\\x00-\x1f\x7f]/u.test(address)) return null;
  if (!/^https?:\/\/[^/?#]/iu.test(address)) {
    // Infer HTTPS only for domain names, never for mail, local paths or other schemes.
    // A capitalised ending ("Hr.Meier") or a file extension ("Notiz.md") is no domain.
    const host = address.split(/[/?#]/u, 1)[0].replace(/:\d+$/u, "");
    if (!infer && !/^www\./iu.test(host)) return null;
    if (!/^(?:[\p{L}\d](?:[\p{L}\d-]{0,61}[\p{L}\d])?\.)+\p{Ll}{2,63}$/u.test(host)
      || /\.(?:pdf|txt|rtf|md|docx?|xlsx?|pptx?|od[tsp]|pages|numbers|key|csv|json|xml|ya?ml|log|jpe?g|png|gif|bmp|tiff?|heic|heif|webp|svg|raw|dng|psd|mp[34]|m4[av]|mov|avi|mkv|wav|aac|zip|rar|7z|gz|tar|dmg|iso|exe|msi|apk|eml|msg|vcf|ics|html?|js|css|db|sqlite)$/iu.test(host)) return null;
    address = "https://" + address;
  }
  try {
    const url = new URL(address);
    return url.hostname && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function inspectorWebLinks(text, urlField, infer = urlField) {
  const wholeUrl = inspectorWebAddress(text, infer);
  if (wholeUrl) {
    const start = text.indexOf(text.trim());
    return [{ url: wholeUrl, start, end: start + text.trim().length }];
  }
  if (urlField) return [];

  const links = [];
  for (const match of text.matchAll(/(?:^|[\s(\[{<„“‚‘«"'])((?:https?:\/\/|www\.)[^\s<>"'„“”‘’»]*)/giu)) {
    let address = match[1].replace(/[.,;!?…]+$/u, "");
    for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]]) {
      while (address.endsWith(close) && address.split(close).length > address.split(open).length) {
        address = address.slice(0, -1).replace(/[.,;!?…]+$/u, "");
      }
    }
    const url = inspectorWebAddress(address);
    if (!url) continue;
    const start = match.index + match[0].length - match[1].length;
    links.push({ url, start, end: start + address.length });
  }
  return links;
}

function inspectorLinkSelectionStart(control) {
  if (!control.isContentEditable) return control.selectionStart;

  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const { startContainer, startOffset } = selection.getRangeAt(0);
  if (!control.contains(startContainer) || startContainer.nodeType !== Node.TEXT_NODE
    || startOffset === startContainer.length) return null;

  const prefix = document.createRange();
  prefix.selectNodeContents(control);
  // Include one character of the selection so a preceding line break is kept.
  prefix.setEnd(startContainer, startOffset + 1);
  const template = document.createElement("template");
  template.content.append(prefix.cloneContents());
  return NoteEditor.text(template.innerHTML).length - 1;
}

function openInspectorWebLink(url) {
  if (typeof DualReport !== "undefined" && DualReport.isClient && DualReport.isDesktopHost()) {
    void DualReport.rpc("openUrl", { url: url.href }).catch(() => showToast("Die Webseite konnte nicht geöffnet werden."));
    return;
  }
  if (isDesktopApp) {
    void desktopInvoke("open_checklist_url", { url: url.href })
      .catch(() => showToast("Die Webseite konnte nicht geöffnet werden."));
    return;
  }
  window.open(url.href, "_blank", "noopener,noreferrer");
}

function bindInspectorWebLinks() {
  const controls = elements.inspector.querySelectorAll(
    '[data-inspector-panel="data"] :is(input[type="url"], [data-field="source"], [data-field="domain"], #internalNotesInput, [data-custom-field-value], [data-doc-note], [data-block-field="cardNote"])'
  );
  for (const control of controls) {
    const urlField = control.type === "url";
    const actions = document.createElement("div");
    actions.className = "inspector-web-links";
    if (urlField) {
      const row = document.createElement("div");
      row.className = "inspector-url-row";
      control.replaceWith(row);
      row.append(control, actions);
    } else {
      (control.closest("label") || control).after(actions);
    }

    // Domains without a scheme are completed only in URL and domain fields.
    const infer = urlField || control.dataset.field === "domain";
    let links, value;
    const update = () => {
      value = control.isContentEditable ? NoteEditor.text(control.innerHTML) : control.value;
      links = inspectorWebLinks(value, urlField, infer);
      const urls = new Map(links.map(({ url }) => [url.href, url]));
      actions.replaceChildren(...Array.from(urls.values(), url => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "button secondary small";
        button.textContent = urlField ? "↗" : `↗ ${url.host}${url.pathname}${url.search}${url.hash}`;
        button.title = `Im Browser öffnen: ${url.href}`;
        button.setAttribute("aria-label", button.title);
        button.addEventListener("click", event => {
          if (event.detail < 2) openInspectorWebLink(url);
        });
        return button;
      }));
    };
    control.addEventListener("input", update);
    control.addEventListener("dblclick", () => {
      const offset = inspectorLinkSelectionStart(control);
      const link = urlField ? links[0] : links.find(({ start, end }) => offset !== null && offset >= start && offset < end);
      // Double-click selects words. Only an address written with http(s):// opens.
      if (link && /^https?:\/\//iu.test(value.slice(link.start, link.end))) openInspectorWebLink(link.url);
    });
    update();
  }
}

// Names the opened research entity instead of a generic caption.
function updateInspectorHeading(module) {
  const heading = document.querySelector("#inspectorHeading");
  if (!heading) return;
  const name = module && !isDocumentationCase() && !["freeText", "todoCard"].includes(module.type) ? String(moduleTitle(module) || "").trim() : "";
  heading.textContent = name && name !== moduleDisplayLabel(module) ? name : isDocumentationCase() ? "Kärtchen bearbeiten" : "Baustein bearbeiten";
  heading.title = name;
}

let moreFieldsOpen = false;
function renderInspector() {
  syncReportGraph({ notify: true });
  const module = project.modules.find((item) => item.id === selectedModuleId);
  if (!module) {
    updateInspectorHeading(null);
    elements.inspector.innerHTML = `<div class="inspector-empty"><div class="empty-icon">✎</div><p>Wähle einen Recherchebaustein aus, um seine Angaben und den Berichtstext zu bearbeiten.</p></div>`;
    return;
  }

  if (!["data", "relation", "report", "evidence", "appearance"].includes(inspectorTab)) inspectorTab = "data";
  const isCanvasNote = module.type === 'freeText' && module.values.canvasNote === true;
  const isDocCard = module.type === 'docCard';
  const isTodo = module.type === 'todoCard';
  const isDocumentationPerson = module.type === 'person' && isDocumentationCase();
  if ((isCanvasNote || isTodo) && inspectorTab === 'evidence') inspectorTab = 'data';
  const showReport = hasOsintReport() && !isDocCard && !isTodo;
  if (!showReport && inspectorTab === "report") inspectorTab = "data";
  const definition = moduleTypes[module.type];
  const localLlmEnabled = textGenerationSettings.provider === "localLlm";
  const relationAssessmentSource = project.modules.find((item) => item.id === module.values.derivedFromId);
  const gradesResearchRelation = Boolean(relationAssessmentSource && relationAssessmentSource.type !== "person");
  const selectedExtra = project.canvas.connections.find(edge => edge.id === selectedExtraConnectionId && edge.targetId === module.id);
  const isPersonArrow = isDocumentationCase() && selectedExtra
    && (isDocumentationPerson || project.modules.some(item => item.id === selectedExtra.sourceId && item.type === "person"));
  const showRelation = !isTodo && (!isDocCard || isPersonArrow);
  if (!showRelation && inspectorTab === "relation") inspectorTab = "data";
  const inReport = showReport && module.values.includeInReport !== false && isModuleComplete(module);
  const reportEntry = project.report.graph?.sections[module.id];
  const openChange = inReport && Boolean((reportEntry?.proposal && !paragraphReviewed(module, reportEntry)) || reportParagraphNeedsReview(module));
  const formatted = project.report.formats && reportStyles(module.narrative || "", project.report.formats["module:" + module.id]).some(Boolean);
  // Research entities start with their data; type and pinned finds follow below.
  const isEntity = hasOsintReport() && !["freeText", "docCard", "todoCard"].includes(module.type);
  const entitySettings = `<div class="field entity-type-field" ${isCanvasNote || isDocCard || isTodo || isDocumentationPerson ? 'hidden' : ''}>
          <label for="entityTypeSelect">Entität / Bausteintyp</label>
          <select id="entityTypeSelect">${entityTypeSelectOptions(module)}</select>
          <span class="hint">Eine abgelegte Datei kann als Profil, Bild, Beleg oder Dokument eingeordnet werden.</span>
        </div>
        <div class="checkbox-field report-visibility-field report-only" ${isTodo ? "hidden" : ""}>
          <input id="includeInReportDataCheckbox" type="checkbox" ${module.values.includeInReport !== false ? "checked" : ""} />
          <label for="includeInReportDataCheckbox">Im Bericht ausgeben
            <small>Deaktivieren, wenn diese Entität nur den Rechercheweg im Canvas visualisiert.</small>
          </label>
        </div>`;
  const renderField = field => (isDocCard && field.key === "cardNote" ? renderDocNoteEditor(module) : fieldTemplate(field, field.key === "customColor" ? (module.values.canvasColor || module.values.customColor) : module.values[field.key], "module", module.id))
          + (isDocCard && field.key === "cardNote" ? renderNoteStarters(module) : "")
          + (isDocCard && ["stepKind", "arrowWording"].includes(field.key) ? renderDocCustomEntry(module, field.key) : "");
  const dataFields = moduleDataFields(module).filter((field) => field.key !== "accessed" && !(module.type === 'contentEntry' && field.key === 'url') && !(isCanvasNote && ['url', 'text'].includes(field.key)));
  // The first fields identify the entity. Further empty ones are folded away,
  // unless nothing has been entered yet or only one would be hidden. Values a
  // preset filled in ("WhatsApp") are not an entry of the user.
  const presetValues = entityPresets[modulePresetKey(module)]?.values || {};
  const hasValue = field => Boolean(String(module.values[field.key] || "").trim());
  const ownEntry = field => field.type !== "color" && hasValue(field) && module.values[field.key] !== presetValues[field.key];
  const leading = dataFields.filter(field => !(hasValue(field) && !ownEntry(field))).slice(0, 3);
  const emptyFields = isEntity && dataFields.some(ownEntry)
    ? dataFields.filter(field => !leading.includes(field) && !["select", "color"].includes(field.type) && !hasValue(field)) : [];
  const moreFields = emptyFields.length > 1 ? emptyFields : [];
  const mainFields = dataFields.filter(field => !moreFields.includes(field));
  updateInspectorHeading(module);
  elements.inspector.innerHTML = `
    <div class="inspector-title"><h3>${escapeHtml(moduleDisplayLabel(module))}</h3><div class="inspector-title-actions"><button class="button danger small ${armedModuleDeleteId === module.id ? "delete-armed" : ""}" id="deleteModuleButton">${armedModuleDeleteId === module.id ? "Wirklich entfernen?" : "Entfernen"}</button></div></div>
    <div class="inspector-tabs" role="tablist" aria-label="Bausteindetails">
      ${[
        ["data", "Daten"], ["relation", "Verknüpfung"], ["report", "Bericht"], ["evidence", "Belege"], ["appearance", "Canvas"],
      ].filter(([key]) => (!(isCanvasNote || isTodo) || key !== 'evidence') && (showRelation || key !== 'relation') && (showReport || key !== 'report')).map(([key, label]) => `<button type="button" role="tab" data-inspector-tab="${key}" aria-selected="${inspectorTab === key}" class="${inspectorTab === key ? "active" : ""}">${label}</button>`).join("")}
    </div>
    <div class="inspector-tab-panel form-stack" data-inspector-panel="data" ${inspectorTab === "data" ? "" : "hidden"}>
        ${module.values.needsClassification ? `<div class="quick-classify-box">
          <strong>Was zeigt die Datei?</strong>
          <span>Entität auswählen – Vorschau und Dateiangaben bleiben erhalten.</span>
          <div><select id="quickEntityTypeSelect">${entityTypeSelectOptions(module)}</select><button class="button primary small" id="quickEntityConfirmButton" type="button">Übernehmen</button></div>
        </div>` : ""}
        ${isEntity ? '' : entitySettings}
        ${isDocCard && isDocumentationCase() ? `<div class="checkbox-field">
          <input id="docCardReportCheckbox" type="checkbox" ${module.values.reportExcluded !== true ? "checked" : ""} />
          <label for="docCardReportCheckbox">Im Bericht ausgeben
            <small>Abgeschaltet bleibt das Kärtchen nur im Canvas. Pfeile über das Kärtchen hinweg führen im Bericht direkt zum nächsten Kärtchen.</small>
          </label>
        </div>` : ""}
        ${mainFields.map(renderField).join("")}
        ${isCanvasNote ? '<p class="hint">Die Notiz direkt im Canvas schreiben und formatieren. Kartenfarbe und Größe unter „Canvas“ ändern.</p>' : ''}
        ${isTodo ? '<p class="hint">Titel und Aufgaben direkt auf der Checkliste im Canvas bearbeiten.</p>' : ''}
        ${isDocCard ? renderDocBlocksEditor(module) : ""}
        ${renderContentLinks(module)}
        ${renderSourceVisibilityControl(module)}
        ${isEntity ? renderCustomFieldsEditor(module) : ''}
        ${moreFields.length ? `<details class="inspector-disclosure more-fields" ${moreFieldsOpen ? "open" : ""}><summary>Weitere Angaben<span>${moreFields.length} leer</span></summary><div class="form-stack">${moreFields.map(renderField).join("")}</div></details>` : ""}
        ${isDocCard && cardAssets(module).length ? `<details class="card-file-details" ${cardFileDetailsOpen ? "open" : ""}><summary>Datei: ${escapeHtml(cardAssets(module).map(asset => asset.name || "Datei").join(", "))}<span>${escapeHtml(cardContentState(cardAssets(module)[0]).label)}</span></summary>${renderCardSuggestions(module)}${renderCardContentSection(module)}</details>` : ''}
        ${isCanvasNote || isDocCard || isTodo ? '' : renderResearchObjectRole(module)}
        ${isCanvasNote || isDocCard || isTodo ? '' : renderResearchNotesControls(module, "notes")}
        ${isEntity ? entitySettings + (module.type === 'person' ? personPinsControls(module) : '') : renderCustomFieldsEditor(module)}
    </div>
    <div class="inspector-tab-panel form-stack" data-inspector-panel="relation" ${inspectorTab === "relation" ? "" : "hidden"}>
        ${renderExtraConnectionControls(module)}
        ${isDocumentationPerson ? (selectedExtra ? "" : '<p class="hint">Verbindungen im Canvas zeichnen oder einen vorhandenen Pfeil auswählen.</p>') : renderRelationControls(module, !selectedExtra && module.type !== "freeText" ? `<div class="field" data-primary-assessment>
          <label for="attributionStatusSelect">Bewertung dieser Verbindung</label>
          <select id="attributionStatusSelect">
            <option value="existenceOnly" ${module.values.attributionStatus === "existenceOnly" ? "selected" : ""}>${gradesResearchRelation ? "Nur Rechercheweg / Fund dokumentiert" : "Nur Existenz oder Registrierung festgestellt"}</option>
            ${module.values.attributionStatus === "unresolved" ? '<option value="unresolved" selected disabled hidden>Keine belastbare Zuordnung</option>' : ""}
            <option value="probable" ${module.values.attributionStatus === "probable" ? "selected" : ""}>${accountAssessmentLabel(gradesResearchRelation ? "Zusammenhang mit hoher Wahrscheinlichkeit" : "Zuordnung mit hoher Wahrscheinlichkeit", 'probable', module.values, module.values.derivedFromId, module.id, true)}</option>
            <option value="definite" ${module.values.attributionStatus === "definite" ? "selected" : ""}>${accountAssessmentLabel(gradesResearchRelation ? "Eindeutig dem vorherigen Fund zugeordnet" : "Eindeutig zugeordnet", 'definite', module.values, module.values.derivedFromId, module.id, true)}</option>
          </select>
          ${module.values.attributionStatus === "unresolved" ? '<span class="hint">Wähle eine Bewertung erst nach fachlicher Prüfung.</span>' : ""}
        </div>` : "")}
    </div>
    <div class="inspector-tab-panel form-stack" data-inspector-panel="report" ${inspectorTab === "report" ? "" : "hidden"}>
        <div class="checkbox-field">
          <input id="includeInReportCheckbox" type="checkbox" ${module.values.includeInReport !== false ? "checked" : ""} />
          <label for="includeInReportCheckbox">Im Bericht ausgeben
            <small>Deaktivieren, wenn der Knoten nur der visuellen Fallarbeit dient.</small>
          </label>
        </div>
        ${openChange ? reportGraphPanel(module, { compact: true, compare: true }) : ""}
        <div class="field">
          <label for="module-report-heading">Überschrift im Bericht</label>
          <input id="module-report-heading" type="text" value="${escapeHtml(module.values.reportHeading || "")}" placeholder="${escapeHtml(usedReportHeading(module))}" />
        </div>
        <div class="field narrative-editor-field">
          <label for="module-narrative">Text im Bericht</label>
          <div class="narrative-editor-shell">
            <textarea id="module-narrative" rows="10">${escapeHtml(module.narrative)}</textarea>
            <div class="narrative-loading" id="narrativeLoading" role="status" aria-live="polite" hidden>
              <span class="loading-spinner" aria-hidden="true"></span>
              <strong>Lokales Modell wird geladen und formuliert …</strong>
              <span>Der erste Text kann je nach Modell und Gerät etwas länger dauern.</span>
              <span class="loading-elapsed">Vergangene Zeit: <b data-generation-elapsed>0 Sekunden</b></span>
            </div>
          </div>
          ${formatted ? '<p class="hint" data-format-warning>Dieser Absatz enthält Formatierungen (z. B. Fett oder Marker). Sie gehen verloren, wenn du den Text hier änderst. Im Dokument bleiben sie erhalten.</p>' : ""}
          <div class="inspector-actions narrative-text-actions">
            ${reportPhrasePicker("data-inspector-phrase")}
            ${inReport && !DocumentEditor.direct() ? `<button class="button secondary small" type="button" data-open-report-paragraph="${escapeHtml(module.id)}" data-report-case="${escapeHtml(project.id)}">Im Dokument öffnen</button>` : ""}
          </div>
        </div>
        ${openChange ? "" : reportGraphPanel(module)}
        ${localLlmEnabled ? `<details class="local-llm-refine-box" ${inspectorNarrativeProposal?.projectId === project.id && inspectorNarrativeProposal.moduleId === module.id ? 'data-inspector-part="ai" open' : inspectorPart(module, "ai")}>
          <summary>Mit KI bearbeiten</summary>
          <div class="field">
            <label for="localLlmInstructionInput">Änderungsauftrag</label>
            <textarea id="localLlmInstructionInput" maxlength="2000" placeholder="Zum Beispiel: direkter formulieren, den Rechercheweg zuerst erklären oder zwei kurze Absätze bilden.">${escapeHtml(module.values.localLlmInstruction || "")}</textarea>
            <span class="hint">Das lokale Modell formuliert den sichtbaren Berichtstext um. Neue Tatsachen oder eine stärkere Zuordnung darf es nicht ergänzen.</span>
          </div>
          <div class="narrative-preset-actions" aria-label="Schnellaufträge">
            <button class="button secondary small" type="button" data-narrative-preset="Formuliere den Text flüssiger und menschlicher. Variiere den Satzanfang. Erhalte alle Fakten und Einschränkungen.">Flüssiger</button>
            <button class="button secondary small" type="button" data-narrative-preset="Formuliere den Text sachlich, klar und fachlich präzise. Erhalte alle Fakten und Einschränkungen.">Sachlicher</button>
            <button class="button secondary small" type="button" data-narrative-preset="Vermeide Wiederholungen und variiere die Satzanfänge. Erhalte alle Fakten und Einschränkungen.">Wiederholungen vermeiden</button>
          </div>
          <div class="inspector-actions local-llm-refine-actions">
            <button class="button secondary small narrative-action-button" id="refineNarrativeButton" type="button">Vorschlag erstellen</button>
            <button class="button secondary small narrative-action-button" id="noteToNarrativeButton" type="button" ${String(module.values.internalNotes || "").trim() ? "" : "disabled"}>Notiz als Berichtstext formulieren</button>
          </div>
          <p class="hint">Die Recherche-Notiz gelangt nur über „Notiz als Berichtstext formulieren“ in den Text, zuerst als Vorschlag.</p>
          ${renderInspectorNarrativeProposal(module)}
        </details>` : ""}
        <div class="inspector-actions"><button class="button secondary small narrative-action-button" id="regenerateButton">Text aus den Falldaten neu erzeugen</button></div>
        <div class="narrative-generation-status" id="narrativeGenerationStatus" role="status" aria-live="polite" hidden></div>
    </div>
    ${isCanvasNote || isTodo ? '' : `<div class="inspector-tab-panel form-stack" data-inspector-panel="evidence" ${inspectorTab === "evidence" ? "" : "hidden"}>
      ${renderAccessTimeControl(module)}
      <div class="field"><label>Abbildungen und Dokumente</label>${renderFileList(module)}</div>
      <div class="dropzone" id="imageDropzone"><strong>Bilder, Videos oder Dokumente hier hineinziehen</strong><br /><label for="imageInput">oder Dateien auswählen</label><input id="imageInput" type="file" accept="image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v,.pdf,.html,.htm,.doc,.docx,.odt,.rtf,.xls,.xlsx,.ods,.ppt,.pptx,.odp,.txt,.md,.csv,.json,.xml,.log" multiple /></div>
    </div>`}
    <div class="inspector-tab-panel form-stack" data-inspector-panel="appearance" ${inspectorTab === "appearance" ? "" : "hidden"}>
      ${renderCanvasAppearanceControls(module)}
    </div>
    `;

  // Bind the whole relation panel to its exact storage object and endpoints.
  // Capture runs before all field handlers, including closures in detached DOM.
  const relationPanel = elements.inspector.querySelector('[data-inspector-panel="relation"]');
  const reportParagraphHint = relationPanel.querySelector("[data-relation-report-paragraph]");
  reportParagraphHint?.querySelector("[data-open-report-paragraph]").addEventListener("click", (event) => {
    openReportParagraph(event.currentTarget);
  });
  const relationOwner = project;
  const relationValues = selectedExtra || module.values;
  const binding = { caseId: project.id, kind: selectedExtra ? 'extra' : 'primary',
    id: selectedExtra?.id || module.id, sourceId: selectedExtra?.sourceId || module.values.derivedFromId || '', targetId: module.id };
  const relationRevision = () => ReportWorkspace.inputFingerprint(Object.fromEntries([
    'derivedFromId', 'sourceId', 'targetId', 'relationType', 'relationBasis', 'customRelationBasis', 'customRelationBasisEnabled',
    'connectionLabel', 'relationEvaluation', 'attributionStatus', 'includeInReport', 'relationIncludeInReport', 'color', 'edgeColor', 'relationFinding', 'finding',
  ].map(key => [key, relationValues[key]])));
  let revision = relationRevision();
  const renderedEdgeTargetId = selectedEdgeTargetId;
  relationPanel.dataset.relationId = `${binding.kind}:${binding.id}`;
  const liveBinding = () => relationPanel.isConnected && project === relationOwner && project.id === binding.caseId
    && selectedModuleId === binding.targetId && project.modules.includes(module)
    && (selectedExtra ? selectedExtraConnectionId === binding.id && project.canvas.connections.includes(selectedExtra)
      && selectedExtra.sourceId === binding.sourceId && selectedExtra.targetId === binding.targetId
      : !selectedExtraConnectionId && selectedEdgeTargetId === renderedEdgeTargetId && module.values === relationValues && (module.values.derivedFromId || '') === binding.sourceId)
    && revision === relationRevision();
  for (const type of ['click', 'input', 'change']) {
    relationPanel.addEventListener(type, event => {
      if (!liveBinding()) {
        event.preventDefault(); event.stopImmediatePropagation();
        if (relationPanel.isConnected) {
          inspectorTab = 'data'; selectedExtraConnectionId = null; selectedEdgeTargetId = null;
          renderInspector(); showToast('Die Verbindung wurde geändert. Bitte den gewünschten Pfeil erneut auswählen.');
        }
        return;
      }
      lastHistoryAt = 0;
    }, true);
    relationPanel.addEventListener(type, () => {
      revision = relationRevision();
      if (reportParagraphHint?.isConnected) reportParagraphHint.hidden = !reportParagraphNeedsReview(module);
    });
  }
  if (selectedExtra) {
    const select = relationPanel.querySelector('#extraRelationStatusSelect');
    if (select) select.value = ReportWorkspace.relationGrade(project, selectedExtra, selectedExtra.sourceId, selectedExtra.targetId, false).status;
  }
  // An explicit chooser also makes incoming edges discoverable from entity details.
  const incomingChoices = [
    ...(module.values.derivedFromId ? [{id:`primary:${module.id}`,sourceId:module.values.derivedFromId}] : []),
    ...project.canvas.connections.filter(edge => edge.targetId === module.id).map(edge => ({id:`extra:${edge.id}`,sourceId:edge.sourceId})),
  ];
  if (incomingChoices.length > 1) {
    const chooser = document.createElement('label'); chooser.className = 'field';
    chooser.textContent = 'Verbindungen zu diesem Fund';
    const select = document.createElement('select'); select.id = 'relationEditorChoice';
    for (const choice of incomingChoices) {
      const source = project.modules.find(item => item.id === choice.sourceId);
      const edge = choice.id.startsWith('extra:') ? project.canvas.connections.find(item => `extra:${item.id}` === choice.id) : null;
      const inReport = edge ? edge.includeInReport === true && !edge.personAssessment : module.values.relationIncludeInReport !== false;
      const type = relationTypeDefinition(edge ? edge.relationType || 'derived' : module.values.relationType || 'derived').arrow;
      select.add(new Option(`${source ? moduleTitle(source) : 'Informationsgrundlage'} → ${type} → ${moduleTitle(module)}${hasOsintReport() ? (inReport ? ' · im Bericht' : ' · nur im Canvas') : ''}`, choice.id));
    }
    select.value = `${binding.kind}:${binding.id}`; chooser.append(select); relationPanel.prepend(chooser);
    select.addEventListener('change', () => {
      const extra = select.value.startsWith('extra:');
      selectedExtraConnectionId = extra ? select.value.slice(6) : null;
      selectedEdgeTargetId = extra ? null : module.id;
      renderCanvasEdges(); renderInspector();
    });
  }
  if (!selectedExtra) {
    const grade = ReportWorkspace.relationGrade(project, module.values, module.values.derivedFromId, module.id, true);
    const select = relationPanel.querySelector('#attributionStatusSelect');
    if (select) {
      if (![...select.options].some(option => option.value === grade.status)) select.add(new Option('Altbewertung mehrdeutig – bitte prüfen', grade.status));
      select.value = grade.status;
    }
  }

  elements.inspector.querySelector("#entityTypeSelect").addEventListener("change", (event) => changeModuleType(module, event.target.value));
  bindReportGraphPanels(elements.inspector);
  bindInspectorParts(module);
  elements.inspector.querySelector("[data-inspector-panel='report'] [data-open-report-paragraph]")?.addEventListener("click", event => openReportParagraph(event.currentTarget));
  elements.inspector.querySelector("#quickEntityConfirmButton")?.addEventListener("click", () => {
    const nextType = elements.inspector.querySelector("#quickEntityTypeSelect").value;
    delete module.values.needsClassification;
    module.values.includeInReport = nextType !== "evidence";
    if (nextType === module.type && !modulePresetKey(module)) {
      renderInspector();
      if (isCanvasNote) refreshCanvasNote(module); else renderCanvas();
      scheduleSave();
      showToast("Bild als Beleg übernommen");
      return;
    }
    changeModuleType(module, nextType);
  });
  elements.inspector.querySelectorAll("[data-inspector-tab]").forEach((button) => button.addEventListener("click", () => {
    inspectorTab = button.dataset.inspectorTab;
    renderInspector();
  }));

  const updateNoteUrlAction = () => {
    const button = elements.inspector.querySelector("#promoteNoteUrlButton");
    if (!button) return;
    const url = firstHttpUrl(module.values.internalNotes, module.values.canvasNote ? module.values.text : "");
    button.hidden = !url;
    button.dataset.noteUrl = url;
  };
  elements.inspector.querySelectorAll('[data-person-pins]').forEach(button => { button.onclick = () => openPersonPins(button.dataset.personPins); });
  const updateStructuredLists = (rerender = false) => {
    syncReportGraph({ notify: true });
    updateSourceVisibilityControl(module);
    refreshModuleAfterInput(module); scheduleNoteSave();
    if (rerender) renderInspector();
  };
  elements.inspector.querySelectorAll('[data-custom-basis-list]').forEach(list => {
    const values = list.dataset.customBasisList === 'extra'
      ? project.canvas.connections.find(item => item.id === selectedExtraConnectionId) : module.values;
    if (!values) return;
    const enabled = () => (values.customRelationBasis || []).map((_, index) => values.customRelationBasisEnabled?.[index] !== false);
    relationPanel.querySelector('[data-add-custom-basis]').onclick = () => {
      values.customRelationBasisEnabled = [...enabled(), true];
      (values.customRelationBasis ||= []).push('');
      updateStructuredLists(true);
      [...elements.inspector.querySelectorAll('[data-custom-basis]')].at(-1)?.focus();
    };
    list.querySelectorAll('[data-custom-basis-enabled]').forEach(input => { input.onchange = () => { values.customRelationBasisEnabled = enabled(); values.customRelationBasisEnabled[Number(input.dataset.customBasisEnabled)] = input.checked; updateStructuredLists(); }; });
    list.querySelectorAll('[data-custom-basis]').forEach(input => { input.oninput = () => { values.customRelationBasis[Number(input.dataset.customBasis)] = input.value; updateStructuredLists(); }; });
    list.querySelectorAll('[data-remove-custom-basis]').forEach(button => { button.onclick = () => { const index = Number(button.dataset.removeCustomBasis); values.customRelationBasisEnabled = enabled(); values.customRelationBasisEnabled.splice(index, 1); values.customRelationBasis.splice(index, 1); updateStructuredLists(true); }; });
  });
  if (module.type === 'contentEntry') {
    module.values.links = contentLinks(module);
    const updateLinks = (rerender = false) => { module.values.url = module.values.links[0]?.url || ''; updateStructuredLists(rerender); };
    elements.inspector.querySelector('[data-add-content-link]').onclick = () => { module.values.links.push({ url: '', label: '' }); updateLinks(true); };
    elements.inspector.querySelectorAll('[data-content-url], [data-content-label]').forEach(input => { input.oninput = () => {
      const key = input.hasAttribute('data-content-url') ? 'url' : 'label';
      module.values.links[Number(input.dataset.contentUrl ?? input.dataset.contentLabel)][key] = input.value;
      updateLinks();
    }; });
    elements.inspector.querySelectorAll('[data-remove-content-link]').forEach(button => { button.onclick = () => { module.values.links.splice(Number(button.dataset.removeContentLink), 1); updateLinks(true); }; });
  }

  elements.inspector.querySelector("#internalNotesInput")?.addEventListener("input", (event) => {
    module.values.internalNotes = event.target.value;
    updateNoteUrlAction();
    refreshModuleAfterInput(module);
    scheduleNoteSave();
  });
  elements.inspector.querySelector("#promoteNoteUrlButton")?.addEventListener("click", (event) => {
    createWebEntityFromModuleNotes(module, event.currentTarget.dataset.noteUrl);
  });
  const canvasColorInput = elements.inspector.querySelector("#canvasColorInput");
  const canvasWidthInput = elements.inspector.querySelector("#canvasWidthInput");
  const canvasHeightInput = elements.inspector.querySelector("#canvasHeightInput");
  const updateAppearance = () => {
    if (isCanvasNote) refreshCanvasNote(module); else renderCanvas();
  };
  canvasColorInput.addEventListener("input", () => {
    module.values.canvasColor = canvasColorInput.value;
    if (module.type === "custom") module.values.customColor = canvasColorInput.value;
    updateAppearance();
    scheduleSave();
  });
  [canvasWidthInput, canvasHeightInput].filter(Boolean).forEach((control) => control.addEventListener("input", () => {
    const key = control === canvasWidthInput ? "canvasWidth" : "canvasHeight";
    const rawValue = Number(control.value);
    if (control.value && Number.isFinite(rawValue)) {
      module.values[key] = Math.max(Number(control.min), Math.min(Number(control.max), rawValue));
      control.value = String(module.values[key]);
    }
    else delete module.values[key];
    updateAppearance();
    scheduleSave();
  }));
  elements.inspector.querySelector("#resetCanvasAppearanceButton").addEventListener("click", () => {
    delete module.values.canvasColor;
    if (module.type === "custom") module.values.customColor = "#123c66";
    delete module.values.canvasWidth;
    delete module.values.canvasHeight;
    renderInspector();
    updateAppearance();
    scheduleSave();
  });

  elements.inspector.querySelector(".more-fields")?.addEventListener("toggle", event => { moreFieldsOpen = event.currentTarget.open; });
  elements.inspector.querySelector(".card-file-details")?.addEventListener("toggle", event => { cardFileDetailsOpen = event.currentTarget.open; });
  elements.inspector.querySelector("[data-card-content-reread]")?.addEventListener("click", () => readCardContents(module, project, { force: true }));
  elements.inspector.querySelector("[data-card-suggest-date]")?.addEventListener("click", event => { module.values.cardDate = event.currentTarget.dataset.cardSuggestDate; renderInspector(); refreshModuleAfterInput(module); scheduleSave(); });
  elements.inspector.querySelectorAll("[data-card-suggest-person]").forEach(button => button.addEventListener("click", () => {
    module.values.persons = [String(module.values.persons || "").trim(), button.dataset.cardSuggestPerson].filter(Boolean).join(", ");
    renderInspector(); refreshModuleAfterInput(module); scheduleSave();
  }));
  elements.inspector.querySelectorAll("[data-note-starter]").forEach(button => button.addEventListener("click", () => {
    const editor = elements.inspector.querySelector("[data-doc-note]");
    if (editor) {
      // Inserted at the caret (or at the end), as typed text: the editor reports the change.
      const selection = getSelection();
      if (!selection.rangeCount || !editor.contains(selection.anchorNode)) { editor.focus(); const end = document.createRange(); end.selectNodeContents(editor.lastElementChild || editor); end.collapse(false); selection.removeAllRanges(); selection.addRange(end); }
      const before = selection.getRangeAt(0).cloneRange(); before.setStart(editor, 0);
      const typed = before.toString();
      const gap = typed.trim() && !/\s$/.test(typed) ? (/[.!?]$/.test(typed) ? " " : ". ") : "";
      document.execCommand("insertText", false, gap + button.dataset.noteStarter);
      return;
    }
    const note = elements.inspector.querySelector('[data-field="cardNote"]');
    if (!note) return;
    const start = note.selectionStart ?? note.value.length, end = note.selectionEnd ?? start;
    const before = note.value.slice(0, start), after = note.value.slice(end);
    const gap = before && !/\s$/.test(before) ? (/[.!?]$/.test(before) ? " " : ". ") : "";
    note.value = before + gap + button.dataset.noteStarter + after;
    const caret = (before + gap + button.dataset.noteStarter).length;
    note.focus(); note.setSelectionRange(caret, caret);
    note.dispatchEvent(new Event("input", { bubbles: true }));
  }));
  if (isDocCard) { bindDocCustomEntries(module); bindDocNoteEditor(module); bindDocBlocksEditor(module); }
  bindInspectorWebLinks();
  elements.inspector.querySelectorAll("[data-field]").forEach((control) => {
    control.addEventListener("input", () => {
      // "Eigene Art …" / "Eigener Text …" opens the small entry form; the card keeps its value.
      if (isDocCard && control.value === DOC_NEW_ENTRY) { control.value = module.values[control.dataset.field] || ""; openDocCustomEntry(control.dataset.field); return; }
      module.values[control.dataset.field] = control.value;
      if (isDocCard && ["stepKind", "arrowWording"].includes(control.dataset.field)) { renderInspector(); refreshModuleAfterInput(module); scheduleSave(); return; }
      if (isCanvasNote) { updateAppearance(); scheduleNoteSave(); return; }
      if (control.dataset.field === 'researchOverviewVisibility') { scheduleSave(); return; }
      if (control.dataset.field === "arrowWording") requestCanvasEdgesRender();
      if (control.dataset.field === "text") updateNoteUrlAction();
      if (module.type === "custom" && control.dataset.field === "customColor") module.values.canvasColor = control.value;
      const relationSource = module.type === "docCard" ? null : project.modules.find((item) => item.id === module.values.derivedFromId);
      if (relationSource) {
        module.values.relationBasis = [...new Set([
          ...(module.values.relationBasis || []),
          ...suggestRelationBasis(relationSource, module),
        ])];
        elements.inspector.querySelectorAll("[data-relation-basis]").forEach((checkbox) => {
          checkbox.checked = module.values.relationBasis.includes(checkbox.dataset.relationBasis);
        });
      }
      if (module.autoText) {
        syncReportGraph({ notify: true });
        elements.inspector.querySelector("#module-narrative").value = module.narrative;
      } else if (control.dataset.field === "source" || control.dataset.field === "url") {
        syncReportGraph({ notify: true });
      }
      if (control.dataset.field === "source" || control.dataset.field === "url") {
        updateSourceVisibilityControl(module);
      }
      refreshModuleAfterInput(module);
      scheduleNoteSave();
    });
  });

  const addCustomField = (key = "") => {
    if (!Array.isArray(module.values.customFields)) module.values.customFields = [];
    if (module.values.customFields.length >= MAX_CUSTOM_FIELDS) return;
    module.values.customFields.push({ id: createId(), key, value: "", ...(module.type === "custom" ? {} : { report: true }) });
    const index = module.values.customFields.length - 1;
    renderInspector();
    elements.inspector.querySelector(key ? `[data-custom-field-value="${index}"]` : `[data-custom-field-key="${index}"]`)?.focus();
    scheduleSave();
  };
  elements.inspector.querySelector("#addCustomFieldButton")?.addEventListener("click", () => addCustomField());
  elements.inspector.querySelectorAll("[data-add-custom-field-name]").forEach(button => button.addEventListener("click", () => addCustomField(button.dataset.addCustomFieldName)));
  elements.inspector.querySelectorAll("[data-custom-field-key], [data-custom-field-value]").forEach((control) => {
    control.addEventListener("input", () => {
      const index = Number(control.dataset.customFieldKey ?? control.dataset.customFieldValue);
      const field = module.values.customFields?.[index];
      if (!field) return;
      field[control.hasAttribute("data-custom-field-key") ? "key" : "value"] = control.value;
      syncReportGraph({ notify: true });
      refreshModuleAfterInput(module);
      scheduleNoteSave();
    });
  });
  elements.inspector.querySelectorAll("[data-custom-field-report]").forEach((control) => {
    control.addEventListener("change", () => {
      const field = module.values.customFields?.[Number(control.dataset.customFieldReport)];
      if (!field) return;
      if (module.type === "custom" && control.checked) delete field.report;
      else field.report = control.checked;
      syncReportGraph({ notify: true });
      refreshModuleAfterInput(module);
      scheduleSave();
    });
  });
  elements.inspector.querySelectorAll("[data-remove-custom-field]").forEach((button) => {
    button.addEventListener("click", () => {
      module.values.customFields.splice(Number(button.dataset.removeCustomField), 1);
      if (!module.values.customFields.length && module.type !== "custom") delete module.values.customFields;
      syncReportGraph({ notify: true });
      renderInspector();
      if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
      scheduleSave();
    });
  });

  const attributionStatusSelect = elements.inspector.querySelector("#attributionStatusSelect");
  attributionStatusSelect?.addEventListener("change", () => {
    if (module.values.derivedFromId) module.values.relationEvaluation = explicitRelationEvaluation(module.values.derivedFromId, module.id, attributionStatusSelect.value, module.values.relationType);
    else module.values.attributionStatus = attributionStatusSelect.value;
    syncReportGraph({ notify: true });
    renderInspector();
    if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
    scheduleSave();
    if (typeof DocumentEditor !== "undefined") DocumentEditor.saved?.(true);
  });

  relationPanel.querySelector('[data-confirm-account-holder]')?.addEventListener('click', () => {
    // The panel's capture guard validates this exact object, pair and revision.
    const sourceId = selectedExtra?.sourceId || module.values.derivedFromId;
    const grade = ReportWorkspace.relationGrade(project, relationValues, sourceId, module.id, !selectedExtra);
    if (!['probable', 'definite'].includes(grade.status) || !accountHolderPair(sourceId, module.id, relationValues.relationType || 'derived')) return;
    relationValues.relationEvaluation = explicitRelationEvaluation(sourceId, module.id, grade.status, relationValues.relationType);
    syncReportGraph({notify: true}); renderInspector(); renderCanvasEdges(); scheduleSave();
  });

  const includeAccessedCheckbox = elements.inspector.querySelector("#includeAccessedCheckbox");
  includeAccessedCheckbox?.addEventListener("change", () => {
    module.values.includeAccessed = includeAccessedCheckbox.checked;
    syncReportGraph({ notify: true });
    renderInspector();
    if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
    scheduleSave();
    if (typeof DocumentEditor !== "undefined") DocumentEditor.saved?.(true);
  });

  const reportCheckboxes = [
    elements.inspector.querySelector("#includeInReportCheckbox"),
    elements.inspector.querySelector("#includeInReportDataCheckbox"),
  ].filter(Boolean);
  reportCheckboxes.forEach((checkbox) => checkbox.addEventListener("change", () => {
    module.values.includeInReport = checkbox.checked;
    reportCheckboxes.forEach((item) => { item.checked = checkbox.checked; });
    lastHistoryAt = 0;
    renderWorkContent();
    scheduleSave();
    if (typeof DocumentEditor !== "undefined") DocumentEditor.saved?.(true);
  }));

  elements.inspector.querySelector("#docCardReportCheckbox")?.addEventListener("change", event => setDocCardInReport(module, event.target.checked));

  const includeSourceCheckbox = elements.inspector.querySelector("#includeSourceCheckbox");
  includeSourceCheckbox?.addEventListener("change", () => {
    if (includeSourceCheckbox.checked) delete module.values.includeSource;
    else module.values.includeSource = false;
    lastHistoryAt = 0;
    updateSourceVisibilityControl(module);
    if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
    scheduleSave();
    if (typeof DocumentEditor !== "undefined") DocumentEditor.saved?.(true);
  });
  elements.inspector.querySelector("[data-apply-pending-source]")?.addEventListener("click", () => {
    lastHistoryAt = 0;
    if (typeof applyCurrentReportExportMeta === "function" && applyCurrentReportExportMeta(module, "source")) {
      updateSourceVisibilityControl(module);
      renderModules();
      scheduleSave();
      if (typeof DocumentEditor !== "undefined" && DocumentEditor.direct()) DocumentEditor.changed("source");
      showToast("Quellenstand für Bericht und PDF übernommen.");
    }
  });
  elements.inspector.querySelector("[data-review-pending-source]")?.addEventListener("click", () => {
    if (typeof DocumentEditor !== "undefined" && DocumentEditor.direct()) DocumentEditor.reviewChange(module.id);
    else { inspectorTab = "report"; renderInspector(); }
  });

  elements.inspector.querySelector("#extraConnectionLabelInput")?.addEventListener("input", (event) => {
    const connection = selectedExtra;
    if (!connection) return;
    connection.connectionLabel = event.target.value;
    const target = project.modules.find((item) => item.id === connection.targetId);
    syncReportGraph({ notify: true });
    renderCanvasEdges();
    if (connection.includeInReport === true) if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
    scheduleSave();
  });
  for (const [selector, key] of [["#extraRelationTypeSelect", "relationType"], ["#extraRelationStatusSelect", "attributionStatus"]]) {
    elements.inspector.querySelector(selector)?.addEventListener("change", event => {
      const edge = project.canvas.connections.find(item => item.id === selectedExtraConnectionId);
      if (!edge) return;
      edge[key] = event.target.value;
      if (key === 'attributionStatus') edge.relationEvaluation = explicitRelationEvaluation(edge.sourceId, edge.targetId, event.target.value, edge.relationType);
      syncReportGraph({ notify: true }); renderInspector(); renderCanvasEdges(); scheduleSave();
    });
  }
  elements.inspector.querySelectorAll("[data-extra-relation-basis]").forEach(checkbox => checkbox.addEventListener("change", () => {
    const edge = project.canvas.connections.find(item => item.id === selectedExtraConnectionId);
    if (!edge) return;
    edge.relationBasis = [...elements.inspector.querySelectorAll("[data-extra-relation-basis]:checked")].map(item => item.dataset.extraRelationBasis);
    syncReportGraph({ notify: true }); scheduleSave();
  }));
  elements.inspector.querySelector("#extraConnectionReportCheckbox")?.addEventListener("change", (event) => {
    const connection = project.canvas.connections.find((item) => item.id === selectedExtraConnectionId);
    if (!connection) return;
    connection.includeInReport = event.target.checked;
    const target = project.modules.find((item) => item.id === connection.targetId);
    syncReportGraph({ notify: true });
    if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
    scheduleSave();
    if (typeof DocumentEditor !== "undefined") DocumentEditor.saved?.(true);
  });
  elements.inspector.querySelector("#disconnectExtraRelationButton")?.addEventListener("click", () => removeExtraCanvasConnection(selectedExtraConnectionId));
  elements.inspector.querySelector('#editPersonAssessmentButton')?.addEventListener('click', () => {
    const edge = project.canvas.connections.find(e => e.id === selectedExtraConnectionId);
    if (edge) openPersonAssessment(edge.sourceId, edge.targetId, renderInspector);
  });

  elements.inspector.querySelector('#primaryRelationReportCheckbox')?.addEventListener('change', event => {
    module.values.relationIncludeInReport = event.target.checked;
    syncReportGraph({notify:true}); renderCanvasEdges(); scheduleSave();
  });
  const connectRelationButton = elements.inspector.querySelector("#connectRelationButton");
  connectRelationButton?.addEventListener("click", () => {
    let sourceIndex = project.modules.findIndex((item) => item.id === module.id) - 1;
    while (sourceIndex >= 0 && isDocumentBlock(project.modules[sourceIndex])) sourceIndex--;
    const source = project.modules[sourceIndex];
    module.values.derivedFromId = source?.id || CASE_ROOT_ID;
    module.values.relationEvaluation = {version:1,sourceId:module.values.derivedFromId,targetId:module.id,status:'existenceOnly'};
    module.values.relationBasis = source ? suggestRelationBasis(source, module) : ["other"];
    module.values.relationType = suggestRelationType(source, module);
    syncReportGraph({ notify: true });
    renderInspector();
    if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
    scheduleSave();
    if (typeof DocumentEditor !== "undefined") DocumentEditor.saved?.(true);
    elements.inspector.querySelector("#derivedFromSelect")?.focus();
  });

  const derivedFromSelect = elements.inspector.querySelector("#derivedFromSelect");
  derivedFromSelect?.addEventListener("change", () => {
    retireRelationEvaluation(module.values, module.values.derivedFromId, module.id, derivedFromSelect.value, module.id);
    module.values.derivedFromId = derivedFromSelect.value;
    delete module.values.connectionFromSide;
    delete module.values.connectionToSide;
    const source = project.modules.find((item) => item.id === derivedFromSelect.value);
    module.values.relationBasis = source ? suggestRelationBasis(source, module) : ["other"];
    module.values.relationType = suggestRelationType(source, module);
    syncReportGraph({ notify: true });
    renderInspector();
    if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
    scheduleSave();
    if (typeof DocumentEditor !== "undefined") DocumentEditor.saved?.(true);
  });
  elements.inspector.querySelector("#relationTypeSelect")?.addEventListener("change", (event) => {
    module.values.relationType = event.target.value;
    syncReportGraph({ notify: true });
    renderInspector();
    if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
    scheduleSave();
    if (typeof DocumentEditor !== "undefined") DocumentEditor.saved?.(true);
  });
  elements.inspector.querySelector("#connectionLabelInput")?.addEventListener("input", (event) => {
    module.values.connectionLabel = event.target.value;
    if (module.autoText) {
      syncReportGraph({ notify: true });
      elements.inspector.querySelector("#module-narrative").value = module.narrative;
    }
    renderCanvasEdges();
    scheduleSave();
  });
  elements.inspector.querySelectorAll('[data-edge-color]').forEach(select => select.addEventListener('change', () => {
    const extra = select.dataset.edgeColor === 'extra';
    setEdgeColor(extra ? selectedExtraConnectionId : module.id, extra, select.value);
  }));
  elements.inspector.querySelectorAll("[data-connection-label-preset]").forEach((button) => {
    button.addEventListener("click", () => {
      const label = button.dataset.connectionLabelPreset;
      if (button.closest(".extra-relation-box")) {
        const connection = project.canvas.connections.find((item) => item.id === selectedExtraConnectionId);
        if (!connection) return;
        connection.connectionLabel = label;
        const input = elements.inspector.querySelector("#extraConnectionLabelInput");
        if (input) input.value = label;
        const target = project.modules.find((item) => item.id === connection.targetId);
        if (connection.includeInReport === true && target?.autoText) {
          syncReportGraph({ notify: true });
          if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
        }
      } else {
        module.values.connectionLabel = label;
        const input = elements.inspector.querySelector("#connectionLabelInput");
        if (input) input.value = label;
        if (module.autoText) {
          syncReportGraph({ notify: true });
          elements.inspector.querySelector("#module-narrative").value = module.narrative;
        }
      }
      renderCanvasEdges();
      scheduleSave();
    });
  });
  elements.inspector.querySelector("#disconnectRelationButton")?.addEventListener("click", () => removeCanvasConnection(module.id));
  // "Was führte zu diesem Fund?": saved debounced while typing (like notes);
  // only the proposal follows, the used report text never changes by itself.
  const findingInput = elements.inspector.querySelector("[data-relation-finding]");
  if (findingInput) {
    const holder = () => findingInput.dataset.relationFinding === "extra" ? project.canvas.connections.find(item => item.id === selectedExtraConnectionId) : module.values;
    const key = findingInput.dataset.relationFinding === "extra" ? "finding" : "relationFinding";
    findingInput.addEventListener("input", () => {
      const target = holder(); if (!target) return;
      const value = findingInput.value.slice(0, RELATION_FINDING_MAX);
      if (value.trim()) target[key] = value; else delete target[key];
      scheduleNoteSave();
    });
    findingInput.addEventListener("change", () => {
      const target = holder(); if (!target) return;
      normalizeRelationFinding(target, key);
      syncReportGraph({ notify: true });
      if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
      scheduleSave();
    });
  }
  elements.inspector.querySelectorAll("[data-relation-basis]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      module.values.relationBasis = [...elements.inspector.querySelectorAll("[data-relation-basis]:checked")]
        .map((item) => item.dataset.relationBasis);
      if (module.autoText) {
        syncReportGraph({ notify: true });
        elements.inspector.querySelector("#module-narrative").value = module.narrative;
      }
      if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
      scheduleSave();
    });
  });

  const narrativeField = elements.inspector.querySelector("#module-narrative");
  // Without a chosen position a phrase is added at the end.
  narrativeField.setSelectionRange(narrativeField.value.length, narrativeField.value.length);
  bindReportPhrasePicker(elements.inspector.querySelector("[data-inspector-phrase]"), () => selectedModuleId === module.id ? elements.inspector.querySelector("#module-narrative") : null);
  elements.inspector.querySelector("#module-report-heading").addEventListener("input", (event) => {
    if (event.target.value.trim()) module.values.reportHeading = event.target.value;
    else delete module.values.reportHeading;
    refreshModuleAfterInput(module);
    scheduleNoteSave();
  });
  narrativeField.addEventListener("input", (event) => {
    setReportModuleText(module, event.target.value, "manual");
    if (inspectorNarrativeProposal?.moduleId === module.id) {
      inspectorNarrativeProposal = null;
      elements.inspector.querySelector(".inspector-narrative-proposal")?.remove();
    }
    refreshModuleAfterInput(module);
    scheduleNoteSave();
  });
  elements.inspector.querySelector("#localLlmInstructionInput")?.addEventListener("input", (event) => {
    module.values.localLlmInstruction = event.target.value;
    if (inspectorNarrativeProposal?.moduleId === module.id) {
      inspectorNarrativeProposal = null;
      elements.inspector.querySelector(".inspector-narrative-proposal")?.remove();
    }
    scheduleSave();
  });
  elements.inspector.querySelectorAll("[data-narrative-preset]").forEach((button) => button.addEventListener("click", () => {
    const input = elements.inspector.querySelector("#localLlmInstructionInput");
    input.value = button.dataset.narrativePreset;
    module.values.localLlmInstruction = input.value;
    inspectorNarrativeProposal = null;
    elements.inspector.querySelector(".inspector-narrative-proposal")?.remove();
    input.focus();
    scheduleSave();
  }));
  const runNarrativeAction = async (action, successMessage) => {
    const owner = project;
    const fingerprint = inspectorNarrativeSourceFingerprint(module);
    const status = elements.inspector.querySelector("#narrativeGenerationStatus");
    if (status) { status.hidden = true; status.classList.remove("error"); }
    try {
      const result = await action();
      renderInspector();
      if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
      scheduleSave();
      showToast(successMessage || (result.previewOnly ? "Vorschlag bereit – der Berichtstext wurde noch nicht verändert" : "Text regelbasiert neu erzeugt"));
    } catch (error) {
      if (error?.rejectedText && project === owner && project.modules.includes(module) && inspectorNarrativeSourceFingerprint(module) === fingerprint) {
        inspectorNarrativeProposal = { projectId: owner.id, moduleId: module.id, sourceFingerprint: fingerprint,
          operation: "rejected", text: error.rejectedText, reason: errorText(error) };
        if (selectedModuleId === module.id) renderInspector();
        showToast("KI-Text beanstandet – Entwurf zur manuellen Prüfung verfügbar");
        return;
      }
      const currentStatus = elements.inspector.querySelector("#narrativeGenerationStatus");
      if (currentStatus) {
        currentStatus.textContent = errorText(error);
        currentStatus.classList.add("error");
        currentStatus.hidden = false;
      }
      showToast("Text wurde nicht verändert");
    }
  };
  elements.inspector.querySelector("#regenerateButton").addEventListener("click", async () => {
    if (!project.modules.includes(module)) return;
    runNarrativeAction(() => regenerateNarrative(module));
  });
  elements.inspector.querySelector("#refineNarrativeButton")?.addEventListener("click", () => {
    const instruction = String(module.values.localLlmInstruction || "").trim();
    runNarrativeAction(async () => {
      if (!instruction) throw new Error("Bitte gib zuerst einen Änderungsauftrag ein.");
      if (!String(module.narrative || "").trim()) throw new Error("Es ist noch kein Berichtstext vorhanden, der überarbeitet werden kann.");
      const sourceText = String(module.narrative);
      return generateLocalNarrative(module, { task: "rewrite", sourceText, instruction });
    }, "Vorschlag bereit – der Berichtstext wurde noch nicht verändert");
  });
  elements.inspector.querySelector("#noteToNarrativeButton")?.addEventListener("click", () => {
    const sourceText = String(reportModuleText(module)).trim();
    const noteText = String(module.values.internalNotes || "").trim();
    const requestedStyle = String(module.values.localLlmInstruction || "").trim();
    const instruction = `Arbeite die zusätzliche Recherche-Notiz in den vorhandenen Berichtstext ein. Erhalte alle vorhandenen relevanten Aussagen, vermeide Wiederholungen und gib den vollständigen zusammengeführten Berichtstext aus.${requestedStyle ? ` Zusätzlicher Formulierungswunsch: ${requestedStyle}` : ""}`;
    runNarrativeAction(() => {
      if (!noteText) throw new Error("Für diese Entität ist noch keine Recherche-Notiz hinterlegt.");
      return generateLocalNarrative(module, { task: "noteMerge", sourceText, noteText, instruction });
    }, "Zusammengeführter Vorschlag bereit – der Berichtstext wurde noch nicht verändert");
  });
  elements.inspector.querySelector("#acceptNarrativeProposalButton")?.addEventListener("click", () => {
    const proposal = inspectorNarrativeProposal;
    if (!proposal || proposal.projectId !== project.id || proposal.moduleId !== module.id
      || proposal.sourceFingerprint !== inspectorNarrativeSourceFingerprint(module)) {
      showToast("Text oder Auftrag wurden geändert. Bitte einen neuen Vorschlag erstellen.");
      return;
    }
    setReportModuleText(module, proposal.text, proposal.provider === "ruleBased" ? "ruleBased" : "localLlm", proposal.operation === "noteMerge" ? {
      operation: "noteMerge", noteSourceText: proposal.noteText, reportSourceText: proposal.sourceText,
    } : proposal.operation === "ruleBasedFallback" ? {} : { operation: "transform" });
    inspectorNarrativeProposal = null;
    renderInspector();
    if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
    scheduleSave();
    if (typeof DocumentEditor !== "undefined") DocumentEditor.saved?.(true);
    showToast(proposal.operation === "noteMerge" ? "Notiz wurde in den Berichtstext eingearbeitet" : proposal.operation === "ruleBasedFallback" ? "Regelbasierte Fassung übernommen" : "Vorschlag übernommen");
  });
  elements.inspector.querySelector("#discardNarrativeProposalButton")?.addEventListener("click", () => {
    inspectorNarrativeProposal = null;
    renderInspector();
    showToast("Vorschlag verworfen");
  });
  elements.inspector.querySelector("#applyRejectedNarrativeButton")?.addEventListener("click", async () => {
    const proposal = inspectorNarrativeProposal;
    const text = elements.inspector.querySelector("#rejectedNarrativeText")?.value.trim();
    if (!text || proposal?.operation !== "rejected" || proposal.moduleId !== module.id || proposal.projectId !== project.id
      || proposal.sourceFingerprint !== inspectorNarrativeSourceFingerprint(module)) return;
    const approved = await confirmAction("Der KI-Text wurde fachlich beanstandet. Hast du den Entwurf geprüft und möchtest ihn als manuelle Fassung übernehmen?");
    if (!approved || inspectorNarrativeProposal !== proposal || proposal.projectId !== project.id
      || proposal.sourceFingerprint !== inspectorNarrativeSourceFingerprint(module)) return;
    setReportModuleText(module, text, "manual");
    inspectorNarrativeProposal = null;
    renderInspector();
    renderModules();
    scheduleSave();
  });
  elements.inspector.querySelector("#deleteModuleButton").addEventListener("click", () => {
    if (!armModuleDeletion(module.id, () => { if (selectedModuleId === module.id) renderInspector(); })) return;
    deleteCanvasModule(module.id);
  });

  const dropzone = elements.inspector.querySelector("#imageDropzone");
  const input = elements.inspector.querySelector("#imageInput");
  input?.addEventListener("change", () => addModuleFiles(module, [...input.files]));
  dropzone?.addEventListener("dragover", (event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; dropzone.classList.add("dragover"); });
  dropzone?.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
  dropzone?.addEventListener("drop", (event) => {
    event.preventDefault();
    dropzone.classList.remove("dragover");
    addModuleFiles(module, [...(event.dataTransfer?.files || [])]);
  });
  elements.inspector.querySelectorAll("[data-image-caption]").forEach((control) => {
    control.addEventListener("input", () => {
      const image = module.images.find((item) => item.id === control.dataset.imageCaption);
      if (image) image.caption = control.value;
      scheduleSave();
    });
  });
  elements.inspector.querySelectorAll('[data-view-evidence]').forEach(button => { button.onclick = () => openAttachmentPreview(module.id, button.dataset.viewEvidence).catch(error => showToast(`Dateivorschau nicht verfügbar: ${errorText(error)}`)); });
  elements.inspector.querySelectorAll('[data-evidence-report]').forEach(control => control.addEventListener("change", () => {
    const file = [...module.images, ...(module.attachments || [])].find(item => item.id === control.dataset.evidenceReport);
    if (!file) return;
    file.includeInReport = control.checked;
    scheduleSave();
    // The internal evidence preview and the original binary stay untouched.
  }));
  elements.inspector.querySelectorAll('[data-attachment-caption]').forEach(input => { input.oninput = () => {
    const attachment = module.attachments.find(item => item.id === input.dataset.attachmentCaption);
    if (attachment) { attachment.caption = input.value; scheduleSave(); }
  }; });
  elements.inspector.querySelectorAll("[data-delete-image]").forEach((button) => {
    button.addEventListener("click", () => {
      module.images = module.images.filter((image) => image.id !== button.dataset.deleteImage);
      renderInspector();
      if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
      scheduleSave();
    });
  });
  elements.inspector.querySelectorAll("[data-delete-attachment]").forEach((button) => {
    button.addEventListener("click", () => {
      module.attachments = (module.attachments || []).filter((attachment) => attachment.id !== button.dataset.deleteAttachment);
      renderInspector();
      if (module.type === "freeText" && module.values.canvasNote && workView === "canvas") refreshCanvasNote(module); else renderModules();
      scheduleSave();
    });
  });
}

function renderFileList(module) {
  const attachments = module.attachments || [];
  const reportToggle = file => `<label class="checkbox-field evidence-report-toggle"><input type="checkbox" data-evidence-report="${escapeHtml(file.id)}" ${file.includeInReport !== false ? "checked" : ""}>Im Bericht anzeigen</label>`;
  if (!module.images.length && !attachments.length) return '<div class="hint">Noch keine Dateien hinzugefügt.</div>';
  return `<div class="image-list">${module.images.map((image) => `
    <div class="image-item">
      <button type="button" class="icon-button" data-view-evidence="${escapeHtml(image.id)}" aria-label="${escapeHtml(image.name)} öffnen"><img src="${escapeHtml(localAssetSource(image.dataUrl || image.source))}" alt="Vorschau" /></button>
      <div class="image-meta"><div class="image-name" title="${escapeHtml(image.name)}">${escapeHtml(image.name)}</div><div class="image-technical">${escapeHtml(image.type || "Bilddatei")}${image.size ? ` · ${formatFileSize(image.size)}` : ""}${image.sha256 ? ` · SHA-256 ${escapeHtml(image.sha256.slice(0, 12))}…` : " · ohne Prüfwert"}</div><input class="image-caption" data-image-caption="${escapeHtml(image.id)}" value="${escapeHtml(image.caption || "")}" placeholder="Bildunterschrift" /></div>
      <button class="icon-button" data-delete-image="${escapeHtml(image.id)}" title="Abbildung entfernen">×</button>${reportToggle(image)}
    </div>`).join("")}${attachments.map((attachment) => `
    <div class="image-item">
      <button type="button" class="icon-button attachment-list-icon" data-view-evidence="${escapeHtml(attachment.id)}" aria-label="${escapeHtml(attachment.name)} öffnen">${escapeHtml(attachmentExtension(attachment.name).toLocaleUpperCase("de-DE").slice(0, 5))}</button>
      <div class="image-meta"><button type="button" class="button secondary small" data-view-evidence="${escapeHtml(attachment.id)}">${escapeHtml(attachment.name)}</button><div class="image-technical">${escapeHtml(attachment.type || "Dokumentdatei")}${attachment.size ? ` · ${formatFileSize(attachment.size)}` : ""}${attachment.sha256 ? ` · SHA-256 ${escapeHtml(attachment.sha256.slice(0, 12))}…` : " · ohne Prüfwert"}</div><input data-attachment-caption="${escapeHtml(attachment.id)}" value="${escapeHtml(attachment.caption || '')}" placeholder="Belegbeschreibung" aria-label="Belegbeschreibung"></div>
      <button class="icon-button" data-delete-attachment="${escapeHtml(attachment.id)}" title="Datei entfernen">×</button>${reportToggle(attachment)}
    </div>`).join("")}</div>`;
}
