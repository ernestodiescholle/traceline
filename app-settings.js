// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// TraceLine – settings: local language model (incl. documentation slot), overlays and theme.
// Classic script, loaded before app.js; shares its global scope (moved unchanged from app.js).
function parseLocalLlmStatus(value) {
  try { return typeof value === "string" ? JSON.parse(value) : value; } catch { return null; }
}

function renderLocalLlmSettings() {
  const model = textGenerationSettings.model;
  const status = textGenerationSettings.status || "missing";
  const labels = { missing: "Kein Modell eingerichtet", checking: "Datei wird geprüft", available: "Modell verfügbar", loading: "Modell wird geladen", ready: "Bereit", notFound: "Modell nicht gefunden", incompatible: "Modell nicht kompatibel", error: "Fehler beim Laden" };
  elements.textProviderSelect.value = textGenerationSettings.provider;
  elements.localModelStatusBadge.textContent = labels[status] || labels.error;
  elements.localModelStatusBadge.classList.toggle("ready", ["available", "ready"].includes(status));
  elements.localModelStatusBadge.classList.toggle("error", ["notFound", "incompatible", "error"].includes(status));
  elements.localModelName.textContent = model?.modelName || model?.fileName || "Kein Modell eingerichtet";
  elements.localModelFile.textContent = model ? `${model.fileName} · ${formatFileSize(model.size)}` : "Empfohlen: Gemma 4 12B GGUF – Q4_K_M";
  elements.localModelPath.textContent = model?.path || "";
  const usable = Boolean(model && ["available", "ready"].includes(status) && textGenerationSettings.runtimeAvailable);
  elements.testLocalModelButton.disabled = !usable;
  elements.removeLocalModelButton.disabled = !model;
  elements.selectLocalModelButton.textContent = model ? "Modell ändern" : "Modell auswählen";
  elements.selectLocalModelButton.disabled = !isDesktopApp || typeof desktopOpenDialog !== "function";
  if (!isDesktopApp) elements.localModelPath.textContent = "Die Modellverwaltung ist in der installierten Desktopversion verfügbar.";
  // Optional second model for documentation cases.
  const documentationModel = textGenerationSettings.documentationModel;
  const docName = document.querySelector("#documentationModelName"), docPath = document.querySelector("#documentationModelPath");
  if (docName) docName.textContent = documentationModel ? `${documentationModel.fileName}${documentationModel.status === "notFound" ? " – Datei nicht gefunden" : ` · ${formatFileSize(documentationModel.size)}`}` : "Nicht gewählt – es wird das Modell oben verwendet";
  if (docPath) docPath.textContent = documentationModel?.path || "";
  const selectDoc = document.querySelector("#selectDocumentationModelButton"), removeDoc = document.querySelector("#removeDocumentationModelButton");
  if (selectDoc) { selectDoc.disabled = !isDesktopApp || typeof desktopOpenDialog !== "function"; selectDoc.textContent = documentationModel ? "Dokumentationsmodell ändern" : "Dokumentationsmodell auswählen"; }
  if (removeDoc) removeDoc.disabled = !documentationModel;
}

// Both report modes use the same lookup and insert through the regular draft input.
const PHRASE_FAVORITES_KEY = "traceline.phrase-favorites.v1";
const phraseSort = new Intl.Collator("de", { sensitivity: "base", numeric: true });
const phraseSearchKey = value => String(value || "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("de");
const phraseTextKey = value => value.trim().replace(/\s+/gu, " ");
const phraseLabel = phrase => phrase.title || (phrase.text.length > 72 ? phrase.text.slice(0, 71) + "…" : phrase.text);

function phraseFavorites() {
  try {
    const data = JSON.parse(localStorage.getItem(PHRASE_FAVORITES_KEY) || "{}");
    const ids = Object.hasOwn(data || {}, activeWorkspaceId) ? data[activeWorkspaceId] : [];
    return new Set(Array.isArray(ids) ? ids : []);
  } catch { return new Set(); }
}

function savePhraseFavorite(id, selected) {
  try {
    const data = JSON.parse(localStorage.getItem(PHRASE_FAVORITES_KEY) || "{}") || {};
    const favorites = phraseFavorites();
    if (selected) favorites.add(id);
    else favorites.delete(id);
    localStorage.setItem(PHRASE_FAVORITES_KEY, JSON.stringify({ ...data, [activeWorkspaceId]: [...favorites] }));
    return true;
  } catch {
    showToast("Favorit konnte nicht gespeichert werden.");
    return false;
  }
}

function phraseCategories() {
  return [...new Set((profileStore.phrases || []).map(phrase => phrase.category).filter(Boolean))].sort(phraseSort.compare);
}

function bindPhraseCategoryFilter(select) {
  const categories = phraseCategories();
  const previous = select.selectedOptions[0]?.dataset.category;
  const uncategorized = select.value === "uncategorized";
  select.replaceChildren(new Option("Alle Kategorien", ""), new Option("Ohne Kategorie", "uncategorized"));
  for (const category of categories) {
    const option = new Option(category, String(select.options.length));
    option.dataset.category = category;
    select.add(option);
  }
  if (uncategorized) select.value = "uncategorized";
  else if (previous !== undefined) select.value = [...select.options].find(item => item.dataset.category === previous)?.value || "";
  return () => select.value === "uncategorized" ? "" : select.selectedOptions[0]?.dataset.category;
}

function findPhrases(query, category, favorites = new Set()) {
  const terms = phraseSearchKey(query).trim().split(/\s+/u).filter(Boolean);
  const matches = [];
  for (const phrase of profileStore.phrases || []) {
    if (category !== undefined && (phrase.category || "") !== category) continue;
    const title = phraseSearchKey(phrase.title);
    const labels = title + "\n" + phraseSearchKey(phrase.category);
    const all = labels + "\n" + phraseSearchKey(phrase.text);
    const rank = [title, labels, all].findIndex(field => terms.every(term => field.includes(term)));
    if (rank >= 0) matches.push({ phrase, rank });
  }
  return matches.sort((left, right) => left.rank - right.rank
    || Number(favorites.has(right.phrase.id)) - Number(favorites.has(left.phrase.id))
    || phraseSort.compare(phraseLabel(left.phrase), phraseLabel(right.phrase))).map(entry => entry.phrase);
}

function phraseRowContent(phrase) {
  return '<strong>' + escapeHtml(phraseLabel(phrase)) + '</strong>'
    + (phrase.category ? '<small>' + escapeHtml(phrase.category) + '</small>' : '');
}

function reportPhrasePicker(attribute) {
  return '<button type="button" class="button secondary small" ' + attribute + ' aria-haspopup="dialog">Baustein einfügen …</button>';
}

function bindReportPhrasePicker(button, resolveField, onInserted) {
  button?.addEventListener("click", () => {
    const field = resolveField();
    if (!field) return;
    const owner = project, view = workView;
    const { selectionStart: start, selectionEnd: end, value } = field;
    openReportPhraseDialog(phrase => {
      const current = resolveField();
      if (project !== owner || workView !== view || !current?.isConnected || current.value !== value) {
        showToast("Der Absatz hat sich geändert. Bitte wähle den Baustein erneut.");
        return;
      }
      const insert = (start && !/\s/u.test(value[start - 1]) ? " " : "") + phrase.text
        + (end < value.length && !/\s/u.test(value[end]) ? " " : "");
      current.setRangeText(insert, start, end, "end");
      current.focus({ preventScroll: true });
      current.dispatchEvent(new Event("input", { bubbles: true }));
      onInserted?.(start + insert.length);
    }, () => {
      if (!button.isConnected) resolveField()?.focus({ preventScroll: true });
    }, () => openPhraseLibrary({ create: true, returnFocus: button.isConnected ? button : resolveField() }));
  });
}

function openReportPhraseDialog(onInsert, onCancel, onCreate) {
  const empty = !profileStore.phrases?.length;
  let matches = [], selected = null, accepted = null, create = false;
  const dialog = smallCanvasDialog("Baustein einfügen", empty
    ? '<p>Noch keine Formulierungsbausteine vorhanden.</p><button type="button" class="button primary" data-first-phrase>Ersten Baustein anlegen</button>'
    : '<div class="phrase-filters"><label class="field">Suche<input type="search" data-phrase-search placeholder="Titel, Kategorie oder Text"></label>'
      + '<label class="field">Kategorie<select data-phrase-category aria-label="Kategorie"></select></label></div>'
      + '<div class="phrase-picker-grid"><div class="phrase-rows" role="group" aria-label="Suchergebnisse"></div>'
      + '<section class="phrase-preview" aria-label="Vorschau"><h3 data-preview-title></h3><p data-preview-text></p>'
      + '<button type="button" class="button secondary small" data-phrase-favorite aria-pressed="false">Favorit</button></section></div>'
      + '<p class="hint" role="status" data-phrase-count></p>', () => {
    if (!selected) return false;
    accepted = selected;
  });
  dialog.classList.add("phrase-picker-dialog");
  dialog.setAttribute("aria-label", "Baustein einfügen");
  const submit = dialog.querySelector('[type="submit"]');
  submit.textContent = "Einfügen";
  submit.hidden = empty;
  dialog.addEventListener("close", () => {
    if (accepted) onInsert(accepted);
    else if (create) onCreate();
    else onCancel();
  }, { once: true });
  if (empty) {
    const first = dialog.querySelector("[data-first-phrase]");
    first.onclick = () => { create = true; dialog.close(); };
    first.focus();
    return;
  }
  const search = dialog.querySelector("[data-phrase-search]");
  const filter = dialog.querySelector("[data-phrase-category]");
  const category = bindPhraseCategoryFilter(filter);
  const rows = dialog.querySelector(".phrase-rows");
  const preview = dialog.querySelector(".phrase-preview");
  const favorite = dialog.querySelector("[data-phrase-favorite]");
  const select = phrase => {
    selected = phrase;
    submit.disabled = !phrase;
    preview.hidden = !phrase;
    if (!phrase) return;
    for (const row of rows.querySelectorAll("button")) row.setAttribute("aria-pressed", String(row.dataset.phraseId === phrase.id));
    preview.querySelector("[data-preview-title]").textContent = phraseLabel(phrase);
    preview.querySelector("[data-preview-text]").textContent = phrase.text;
    const isFavorite = phraseFavorites().has(phrase.id);
    favorite.setAttribute("aria-pressed", String(isFavorite));
    favorite.textContent = isFavorite ? "★ Favorit" : "☆ Favorit";
  };
  const render = () => {
    const favorites = phraseFavorites();
    matches = findPhrases(search.value, category(), favorites);
    rows.innerHTML = matches.map(phrase => '<button type="button" class="phrase-row" data-phrase-id="' + escapeHtml(phrase.id) + '" aria-pressed="false">'
      + (favorites.has(phrase.id) ? '<span aria-label="Favorit">★ </span>' : '') + phraseRowContent(phrase) + '</button>').join("");
    dialog.querySelector("[data-phrase-count]").textContent = matches.length ? storageCount(matches.length, "Treffer", "Treffer") : "Keine passenden Bausteine.";
    select(matches.find(phrase => phrase.id === selected?.id) || matches[0] || null);
  };
  rows.onclick = event => {
    const row = event.target.closest("[data-phrase-id]");
    if (row) select(matches.find(phrase => phrase.id === row.dataset.phraseId));
  };
  favorite.onclick = () => {
    if (selected && savePhraseFavorite(selected.id, favorite.getAttribute("aria-pressed") !== "true")) render();
  };
  search.oninput = () => { selected = null; render(); };
  filter.onchange = () => { selected = null; render(); };
  dialog.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
      return;
    }
    if (!["ArrowDown", "ArrowUp"].includes(event.key) || (event.target !== search && !rows.contains(event.target)) || !matches.length) return;
    event.preventDefault();
    const index = matches.indexOf(selected);
    const next = event.target === search ? index : Math.max(0, Math.min(matches.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
    select(matches[next]);
    rows.children[next]?.focus();
  });
  render();
  search.focus();
}

function bindReportPhraseLibrary() {
  elements.reportCanvas.querySelector("[data-report-phrase-settings]")?.addEventListener("click", event => openPhraseLibrary({ returnFocus: event.currentTarget }));
}

function renderPhraseLibrary(refreshCategories = true) {
  const list = document.querySelector("#phraseList");
  if (!list) return;
  const filter = document.querySelector("#phraseCategory");
  const search = document.querySelector("#phraseSearch");
  if (refreshCategories) bindPhraseCategoryFilter(filter);
  const category = filter.value === "uncategorized" ? "" : filter.selectedOptions[0]?.dataset.category;
  const phrases = findPhrases(search.value, category);
  const favorites = phraseFavorites();
  list.innerHTML = phrases.length ? phrases.map(phrase => `<div class="phrase-library-row" data-library-phrase="${escapeHtml(phrase.id)}">
    <button type="button" class="phrase-row" data-phrase-id="${escapeHtml(phrase.id)}" aria-haspopup="dialog">${phraseRowContent(phrase)}</button>
    <button type="button" class="button secondary small" data-library-favorite
      aria-label="Favorit für ${escapeHtml(phraseLabel(phrase))}" aria-pressed="${favorites.has(phrase.id)}">${favorites.has(phrase.id) ? "★" : "☆"}</button></div>`).join("")
    : '<p class="hint">' + (profileStore.phrases?.length ? "Keine passenden Bausteine." : "Noch keine Bausteine.") + '</p>';
  list.onclick = event => {
    const row = event.target.closest("[data-library-phrase]");
    if (!row) return;
    const id = row.dataset.libraryPhrase;
    const star = event.target.closest("[data-library-favorite]");
    if (!star) { openPhraseEditor(phrases.find(phrase => phrase.id === id)); return; }
    const selected = star.getAttribute("aria-pressed") !== "true";
    if (savePhraseFavorite(id, selected)) {
      star.setAttribute("aria-pressed", String(selected));
      star.textContent = selected ? "★" : "☆";
    }
  };
  search.oninput = filter.onchange = () => renderPhraseLibrary(false);
}

function openPhraseEditor(phrase = null) {
  let saveInFlight = false, changed = false, deletionArmed = false;
  const caption = phrase ? "Baustein bearbeiten" : "Neuer Baustein";
  const dialog = smallCanvasDialog(caption,
    '<div class="phrase-editor-labels"><label class="field">Titel<input name="title" required maxlength="80" value="' + escapeHtml(phrase?.title || "") + '"></label>'
    + '<label class="field">Kategorie (optional)<input name="category" maxlength="60" list="phraseCategorySuggestions" value="' + escapeHtml(phrase?.category || "") + '"></label>'
    + '<datalist id="phraseCategorySuggestions">' + phraseCategories().map(name => '<option value="' + escapeHtml(name) + '"></option>').join("") + '</datalist></div>'
    + '<label class="field">Text<textarea id="newPhraseInput" name="text" data-phrase-text rows="7" required maxlength="1000">' + escapeHtml(phrase?.text || "") + '</textarea></label>'
    + '<p data-phrase-editor-message class="hint" role="status" hidden></p>', data => {
      if (saveInFlight) return false;
      const text = String(data.get("text")).trim();
      const title = String(data.get("title")).trim();
      const category = String(data.get("category")).trim();
      const all = profileStore.phrases || [];
      if (!text || !title) return message("Bitte Titel und Text eingeben.");
      const duplicate = all.find(item => item.id !== phrase?.id && phraseTextKey(item.text) === phraseTextKey(text));
      if (duplicate && (!phrase || phraseTextKey(phrase.text) !== phraseTextKey(text))) {
        return message("Diesen Text gibt es bereits als „" + phraseLabel(duplicate) + "“.");
      }
      const labels = { title, ...(category ? { category } : {}) };
      const entry = { id: phrase?.id || createId(), text, ...labels };
      const next = phrase ? all.map(item => item.id === phrase.id ? entry : item) : [...all, entry];
      void save(next);
      return false;
    });
  dialog.classList.add("phrase-editor-dialog");
  dialog.setAttribute("aria-label", caption);
  const message = text => {
    const feedback = dialog.querySelector("[data-phrase-editor-message]");
    feedback.hidden = false;
    feedback.textContent = text;
    return false;
  };
  const save = async list => {
    saveInFlight = true;
    const controls = [...dialog.querySelectorAll("input, textarea, button")];
    controls.forEach(control => { control.disabled = true; });
    try {
      const next = ProfileStore.normalizeStore({ ...profileStore, phrases: list }, createId);
      await persistProfiles(next);
      profileStore = next;
      changed = true;
      dialog.close();
    } catch (error) {
      message(errorText(error));
    } finally {
      saveInFlight = false;
      controls.forEach(control => { control.disabled = false; });
    }
  };
  dialog.addEventListener("cancel", event => { if (saveInFlight) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    if (changed) {
      renderPhraseLibrary();
      document.querySelector("#phraseSearch").focus({ preventScroll: true });
    }
  });
  if (phrase) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "button danger";
    remove.textContent = "Löschen";
    dialog.querySelector(".inspector-actions").prepend(remove);
    remove.onclick = () => {
      if (deletionArmed) void save(profileStore.phrases.filter(item => item.id !== phrase.id));
      else {
        deletionArmed = true;
        remove.textContent = "Endgültig löschen";
        message("Der Baustein ist in allen Arbeitsbereichen verfügbar. Löschen bestätigen.");
      }
    };
  }
  dialog.querySelector('[name="title"]').focus();
}

async function chooseDocumentationModel() {
  if (!isDesktopApp || typeof desktopOpenDialog !== "function") return;
  const selected = await desktopOpenDialog({ multiple: false, directory: false, filters: [{ name: "GGUF-Sprachmodell", extensions: ["gguf"] }] });
  if (!selected || Array.isArray(selected)) return;
  try {
    const status = parseLocalLlmStatus(await desktopInvoke("local_llm_set_model", { modelPath: selected, slot: "documentation" }));
    textGenerationSettings = { ...textGenerationSettings, ...status };
    showToast("Dokumentationsmodell eingerichtet – gilt nur für Dokumentationsfälle");
  } catch (error) { showToast(errorText(error, "Die Modelldatei konnte nicht geprüft werden.")); }
  renderLocalLlmSettings();
}

async function removeDocumentationModel() {
  if (!isDesktopApp) return;
  await desktopInvoke("local_llm_remove_model", { slot: "documentation" });
  textGenerationSettings.documentationModel = null;
  renderLocalLlmSettings();
}

async function refreshLocalLlmStatus() {
  if (!isDesktopApp) { renderLocalLlmSettings(); return; }
  try {
    const status = parseLocalLlmStatus(await desktopInvoke("local_llm_status"));
    if (status) textGenerationSettings = { ...textGenerationSettings, ...status };
  } catch (error) {
    textGenerationSettings.status = "error";
    console.error("Status des lokalen Sprachmodells konnte nicht geladen werden");
  }
  renderLocalLlmSettings();
}

let settingsReturnFocus = null;
let phraseLibraryReturnFocus = null;
let profileReturnFocus = null;
let mediaReturnFocus = null;

// An open overlay is modal for keyboard and assistive technology as well:
// everything else on the page becomes inert, so Tab and Shift+Tab stay inside
// it (Berichtsvorschau, Härtetest 18.11.). The topmost open overlay wins; the
// toast stays outside so its messages are still announced.
function appOverlayStack() {
  return [[elements.mediaPreviewOverlay, closeAttachmentPreview], [elements.wikiOverlay, closeWiki], [elements.evidenceGalleryOverlay, closeEvidenceGallery], [elements.phraseLibraryOverlay, closePhraseLibrary],
    [elements.aboutOverlay, closeAbout], [elements.settingsOverlay, closeSettings], [elements.profileOverlay, closeProfileManager], [elements.previewOverlay, closePreview]];
}

function syncOverlayInert() {
  const top = appOverlayStack().find(([overlay]) => !overlay.hidden)?.[0];
  for (const child of document.body.children) {
    if (child.id === "toast" || child.tagName === "SCRIPT") continue;
    child.inert = Boolean(top) && child !== top;
  }
}

function lockBackgroundForOverlay() {
  document.body.style.overflow = "hidden";
}

function unlockBackgroundAfterOverlay() {
  if (appOverlayStack().every(([overlay]) => overlay.hidden)) {
    document.body.style.overflow = "";
  }
}

function restoreOverlayFocus(target, fallback = null, { immediate = false } = {}) {
  const restore = () => {
    const candidate = target?.isConnected && !target.closest("[hidden]") && target.getClientRects().length ? target : fallback;
    if (candidate?.isConnected && !candidate.closest("[hidden]") && candidate.getClientRects().length) candidate.focus({ preventScroll: true });
  };
  if (immediate) restore();
  else requestAnimationFrame(restore);
}

async function openSettings() {
  settingsReturnFocus = document.activeElement;
  elements.settingsOverlay.hidden = false;
  lockBackgroundForOverlay();
  elements.localModelTestResult.hidden = true;
  await refreshLocalLlmStatus();
  requestAnimationFrame(() => {
    if (!elements.settingsOverlay.hidden && elements.phraseLibraryOverlay.hidden) document.querySelector("#closeSettingsButton").focus({ preventScroll: true });
  });
}

function openPhraseLibrary({ create = false, returnFocus = document.activeElement } = {}) {
  phraseLibraryReturnFocus = returnFocus;
  elements.phraseLibraryOverlay.hidden = false;
  lockBackgroundForOverlay();
  renderPhraseLibrary();
  requestAnimationFrame(() => {
    if (elements.phraseLibraryOverlay.hidden) return;
    if (create) openPhraseEditor();
    else document.querySelector("#phraseSearch").focus({ preventScroll: true });
  });
}

function closePhraseLibrary() {
  elements.phraseLibraryOverlay.hidden = true;
  // Release inert and restore now, so a later frame cannot interrupt typing.
  syncOverlayInert();
  unlockBackgroundAfterOverlay();
  restoreOverlayFocus(phraseLibraryReturnFocus, document.querySelector(".topbar-more > summary"), { immediate: true });
}

function trapPhraseLibraryTab(event) {
  if (event.key !== "Tab") return;
  const controls = [...elements.phraseLibraryOverlay.querySelectorAll("button, input, select")]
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

// "Über TraceLine": copyright, the GPL notice and the license texts bundled
// with the app (GPL-3.0 section 5 d, appropriate legal notices).
let aboutReturnFocus = null;

function openAbout({ returnFocus = document.activeElement } = {}) {
  aboutReturnFocus = returnFocus;
  elements.aboutOverlay.hidden = false;
  lockBackgroundForOverlay();
  requestAnimationFrame(() => {
    if (!elements.aboutOverlay.hidden) document.querySelector("#closeAboutButton").focus({ preventScroll: true });
  });
}

function closeAbout() {
  elements.aboutOverlay.hidden = true;
  syncOverlayInert();
  unlockBackgroundAfterOverlay();
  restoreOverlayFocus(aboutReturnFocus, document.querySelector(".topbar-more > summary"), { immediate: true });
}

async function showAboutDocument(button) {
  const target = elements.aboutDocument;
  const path = button.dataset.aboutDocument;
  target.hidden = false;
  target.setAttribute("aria-label", button.textContent);
  target.textContent = "Wird geladen …";
  try {
    const response = await fetch(path);
    if (!response.ok) throw new Error(String(response.status));
    target.textContent = await response.text();
  } catch {
    target.textContent = `Die Datei ${path} liegt TraceLine bei, konnte hier aber nicht angezeigt werden.`;
  }
  target.scrollTop = 0;
}

function closeSettings() {
  elements.settingsOverlay.hidden = true;
  unlockBackgroundAfterOverlay();
  restoreOverlayFocus(settingsReturnFocus, document.querySelector(".topbar-more > summary"));
}

async function chooseLocalModel() {
  if (!isDesktopApp || typeof desktopOpenDialog !== "function") return;
  const selected = await desktopOpenDialog({ multiple: false, directory: false, filters: [{ name: "GGUF-Sprachmodell", extensions: ["gguf"] }] });
  if (!selected || Array.isArray(selected)) return;
  textGenerationSettings.status = "checking";
  renderLocalLlmSettings();
  try {
    const status = parseLocalLlmStatus(await desktopInvoke("local_llm_set_model", { modelPath: selected }));
    textGenerationSettings = { ...textGenerationSettings, ...status };
    renderLocalLlmSettings();
  } catch (error) {
    textGenerationSettings.status = "incompatible";
    renderLocalLlmSettings();
    elements.localModelTestResult.textContent = errorText(error, "Die Modelldatei konnte nicht geprüft werden.");
    elements.localModelTestResult.classList.add("error");
    elements.localModelTestResult.hidden = false;
  }
}

async function testLocalModel() {
  elements.localModelTestResult.hidden = false;
  elements.localModelTestResult.classList.remove("error");
  elements.localModelTestResult.textContent = "Das Modell wird mit synthetischen Daten lokal getestet …";
  elements.testLocalModelButton.disabled = true;
  textGenerationSettings.status = "loading";
  renderLocalLlmSettings();
  try {
    const output = await desktopInvoke("local_llm_test");
    const review = LocalLlmProvider.reviewOutput(output, {
      kind: "genericAccount", label: "ExampleNet", platform: "ExampleNet", status: "existenceOnly", style: "short",
      values: { username: "test_profil" }, relationBasis: [],
    });
    if (!review.ok) throw new Error("Das Modell hat den synthetischen Testtext nicht im erwarteten sicheren Format erzeugt.");
    textGenerationSettings.status = "ready";
    elements.localModelTestResult.textContent = "Lokales Sprachmodell ist einsatzbereit.";
  } catch (error) {
    textGenerationSettings.status = "error";
    elements.localModelTestResult.textContent = `Der lokale Modelltest ist fehlgeschlagen: ${errorText(error)}`;
    elements.localModelTestResult.classList.add("error");
  }
  renderLocalLlmSettings();
}

async function removeLocalModel() {
  if (!isDesktopApp) return;
  await desktopInvoke("local_llm_remove_model");
  textGenerationSettings.model = null;
  textGenerationSettings.status = "missing";
  textGenerationSettings.provider = "ruleBased";
  localStorage.setItem(TEXT_GENERATION_STORE_KEY, "ruleBased");
  renderLocalLlmSettings();
}

function normalizedThemePreference(value) {
  return ["light", "dark", "system"].includes(value) ? value : "system";
}

function effectiveTheme(preference) {
  return preference === "system" ? (systemThemeMedia.matches ? "dark" : "light") : preference;
}

function applyTheme(preference, { persist = false } = {}) {
  const normalized = normalizedThemePreference(preference);
  const theme = effectiveTheme(normalized);
  document.documentElement.dataset.themePreference = normalized;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  elements.themeSelect.value = normalized;
  document.querySelector("#themeColorMeta")?.setAttribute("content", theme === "dark" ? "#09090b" : "#f3f2ef");
  if (persist) localStorage.setItem(THEME_STORE_KEY, normalized);
}
