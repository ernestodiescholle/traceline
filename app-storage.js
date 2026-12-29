// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// TraceLine – undo/redo, saving, case export, full backup/restore and import.
// Classic script, loaded before app.js; shares its global scope (moved unchanged from app.js).
function projectHistorySnapshot() {
  return serializeWithoutBinaries({ ...project, updatedAt: "" });
}

function assetStorageSignature(asset) {
  const ref = asset?.storageRef;
  if (!ref || typeof ref !== "object") return "";
  return `${String(ref.kind || "")}\0${String(ref.path || "")}\0${String(ref.key || "")}`;
}

function sameAssetBinaryIdentity(a, b) {
  if (!a || !b || !a.id || a.id !== b.id) return false;
  const hashA = String(a.sha256 || "").trim();
  const hashB = String(b.sha256 || "").trim();
  if (hashA || hashB) {
    if (!hashA || !hashB || hashA !== hashB) return false;
  }
  const refA = assetStorageSignature(a);
  const refB = assetStorageSignature(b);
  if (refA && refB && refA !== refB) return false;
  if (a.size != null && b.size != null && Number(a.size) !== Number(b.size)) return false;
  if (a.type && b.type && String(a.type) !== String(b.type)) return false;
  if (!hashA && !hashB) {
    // Legacy assets without checksums: require matching storageRef or matching metadata.
    if (refA || refB) return Boolean(refA && refA === refB);
    return String(a.name || "") === String(b.name || "")
      && a.size != null && b.size != null && Number(a.size) === Number(b.size)
      && String(a.addedAt || "") === String(b.addedAt || "");
  }
  return true;
}

function mergeHydratedAssets(target, source) {
  if (!target || !source || !target.id || target.id !== source.id) return target;
  if (String(target.workspaceId || "") !== String(source.workspaceId || "")) return target;
  const sourceAssets = new Map(projectAssets(source).map(({ asset }) => [asset.id, asset]));
  projectAssets(target).forEach(({ asset }) => {
    const existing = sourceAssets.get(asset.id);
    if (!existing || !sameAssetBinaryIdentity(asset, existing)) return;
    if (existing.dataUrl && !asset.dataUrl) asset.dataUrl = existing.dataUrl;
    if (!asset.storageRef && existing.storageRef) asset.storageRef = existing.storageRef;
  });
  return target;
}

function normalizeImportedProject(candidate) {
  const imported = normalizeProject(candidate);
  projectAssets(imported).forEach(({ asset }) => {
    if (asset.dataUrl) delete asset.storageRef;
  });
  return imported;
}

function updateHistoryButtons() {
  [elements.undoButton, elements.fullscreenUndoButton].filter(Boolean).forEach((button) => { button.disabled = undoStack.length === 0; });
  [elements.redoButton, elements.fullscreenRedoButton].filter(Boolean).forEach((button) => { button.disabled = redoStack.length === 0; });
}

function resetHistory() {
  undoStack = [];
  redoStack = [];
  historySnapshot = projectHistorySnapshot();
  lastHistoryAt = 0;
  updateHistoryButtons();
}

function recordHistoryChange() {
  if (applyingHistory) return;
  const current = projectHistorySnapshot();
  if (!historySnapshot || current === historySnapshot) return;
  const now = Date.now();
  if (!lastHistoryAt || now - lastHistoryAt > 700) {
    undoStack.push(historySnapshot);
    if (undoStack.length > 25) undoStack.shift();
  }
  historySnapshot = current;
  lastHistoryAt = now;
  redoStack = [];
  updateHistoryButtons();
}

async function restoreHistory(snapshot, actionLabel) {
  applyingHistory = true;
  try {
    project = mergeHydratedAssets(normalizeProject(JSON.parse(snapshot)), project);
    await hydrateProjectAssets(project);
    project.updatedAt = new Date().toISOString();
    projectIsDetached = false;
    caseStore.activeCaseId = project.id;
    const index = caseStore.cases.findIndex((item) => item.id === project.id);
    if (index >= 0) caseStore.cases[index] = project;
    else caseStore.cases.push(project);
    selectedCanvasNodeIds.clear();
    if (!project.modules.some((module) => module.id === selectedModuleId)) selectedModuleId = project.modules[0]?.id || null;
    connectingFromId = null;
    selectedEdgeTargetId = null;
    selectedExtraConnectionId = null;
    historySnapshot = projectHistorySnapshot();
    renderAll();
    await persistCaseStore().catch(() => {});
    if (typeof DualReport !== "undefined") DualReport.notifyHostHistoryRestored();
    showToast(actionLabel);
  } finally {
    applyingHistory = false;
    updateHistoryButtons();
  }
}

async function undoProject() {
  if (applyingHistory) return;
  const snapshot = undoStack.pop();
  if (!snapshot) return;
  redoStack.push(projectHistorySnapshot());
  await restoreHistory(snapshot, "Änderung rückgängig gemacht");
}

async function redoProject() {
  if (applyingHistory) return;
  const snapshot = redoStack.pop();
  if (!snapshot) return;
  undoStack.push(projectHistorySnapshot());
  await restoreHistory(snapshot, "Änderung wiederholt");
}

function scheduleNoteSave() {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    elements.saveStatus.textContent = "Übertrage an Hauptfenster …";
    DualReport.queuePatch(false);
    return;
  }
  elements.saveStatus.textContent = 'Ungesicherte Änderung …';
  clearTimeout(noteSaveTimer);
  noteSaveTimer = setTimeout(flushNoteSave, 300);
}

function flushNoteSave() {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    DualReport.flushNow();
    return;
  }
  if (!noteSaveTimer) return;
  clearTimeout(noteSaveTimer);
  noteSaveTimer = null;
  scheduleSave();
}

function scheduleSave() {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    syncReportGraph({ notify: false });
    if (typeof DocumentEditor !== "undefined") DocumentEditor.saved?.();
    DualReport.queuePatch(false);
    return;
  }
  clearTimeout(noteSaveTimer);
  noteSaveTimer = null;
  syncReportGraph({ notify: true });
  recordHistoryChange();
  if (typeof DocumentEditor !== "undefined") DocumentEditor.saved?.();
  if (typeof DualReport !== "undefined") DualReport.notifyHostSaved();
  elements.saveStatus.textContent = "Ungesicherte Änderung …";
  updateCaseContext();
  if (!projectIsDetached) {
    caseStore.activeCaseId = project.id;
    const existingIndex = caseStore.cases.findIndex((item) => item.id === project.id);
    if (existingIndex >= 0) caseStore.cases[existingIndex] = project;
    else caseStore.cases.push(project);
  }
  try { writeCaseStore(); } catch { /* Der asynchrone Speicherlauf meldet einen konkreten Fehler. */ }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveDraft, 350);
}

async function persistCaseStore() {
  if (typeof DualReport !== "undefined" && DualReport.isClient) return;
  assertStorageWritable();
  if (!projectIsDetached) {
    caseStore.activeCaseId = project.id;
    const existingIndex = caseStore.cases.findIndex((item) => item.id === project.id);
    if (existingIndex >= 0) caseStore.cases[existingIndex] = project;
    else caseStore.cases.push(project);
    await persistProjectData(project);
  }
  writeCaseStore();
}

function saveDraft() {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    DualReport.flushNow();
    return Promise.resolve(true);
  }
  if (caseArchiveInFlight) return Promise.resolve(false);
  flushNoteSave();
  clearTimeout(saveTimer);
  saveTimer = null;
  if (saveInFlight) {
    saveQueued = true;
    return saveInFlight;
  }
  project.updatedAt = new Date().toISOString();
  saveInFlight = (async () => {
    try {
      do {
        saveQueued = false;
        await persistCaseStore();
      } while (saveQueued);
      elements.saveStatus.textContent = "Lokal gespeichert";
      return true;
    } catch (error) {
      elements.saveStatus.textContent = "Speichern fehlgeschlagen";
      showToast(`Lokales Speichern fehlgeschlagen: ${errorText(error)}`);
      return false;
    }
  })().finally(() => {
    saveInFlight = null;
    saveQueued = false;
  });
  return saveInFlight;
}

async function portableProjectSnapshot(item) {
  // Work on a snapshot: navigation and hydration must not mix two cases or alter
  // the live asset cache while a backup is being assembled.
  const snapshot = JSON.parse(JSON.stringify(item));
  await hydrateProjectAssets(snapshot);
  for (const { asset } of projectAssets(snapshot)) {
    if (asset.dataUrl && !asset.dataUrl.startsWith("data:")) await normalizeAssetDataUrl(asset);
  }
  if (projectAssets(snapshot).some(({ asset }) => !asset.dataUrl || asset.missing)) {
    throw new Error("Mindestens eine Anlage fehlt. Es wurde keine unvollständige Sicherung erstellt.");
  }
  return snapshot;
}

async function exportProject() {
  if (isDesktopApp) return;
  try {
    const snapshot = await portableProjectSnapshot(project);
    const name = `OSINT-Bericht_${sanitizeFilename(snapshot.case.caseNumber || snapshot.case.subject || "Entwurf")}.json`;
    downloadBlob(new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" }), name);
    showToast("Vorgangsdatei mit Anlagen erstellt");
  } catch (error) {
    showToast(errorText(error, "Vorgangssicherung fehlgeschlagen"));
  }
}

async function exportCaseArchive() {
  try {
    const cases = [];
    const snapshots = caseStore.cases.map((item) => JSON.parse(JSON.stringify(item)));
    for (const item of snapshots) cases.push(await portableProjectSnapshot(item));
    const archive = { kind: "osint-case-archive", version: 1, exportedAt: new Date().toISOString(), cases };
    const date = new Date().toISOString().slice(0, 10);
    downloadBlob(new Blob([JSON.stringify(archive, null, 2)], { type: "application/json" }), `OSINT-Gesamtablage_${date}.json`);
    showToast(`${cases.length} Vorgang/Vorgänge gesichert`);
  } catch (error) {
    showToast(errorText(error, "Gesamtsicherung fehlgeschlagen"));
  }
}

let fullBackupActive = false;
let activeReportExports = 0;
const DESKTOP_GENERATION_KEY = "osint-berichtsbaukasten.desktop-generation.v1";

async function showStorageMessage(message) {
  // Tauri's window.alert returns immediately. Await the native IPC response so
  // a reload cannot orphan an open dialog or release the storage lock early.
  if (isDesktopApp) await desktopInvoke("plugin:dialog|message", { message: String(message), title: "TraceLine" });
  else alert(message);
}

async function confirmAction(message) {
  // Use the current permitted message command. The plugin's injected legacy
  // window.confirm targets plugin:dialog|confirm, which is not in dialog:default.
  if (isDesktopApp) {
    return await desktopInvoke("plugin:dialog|message", {
      message: String(message), title: "TraceLine", kind: "warning",
      buttons: { OkCancelCustom: ["OK", "Abbrechen"] },
    }) === "OK";
  }
  return window.confirm(message);
}

async function portableProfileSnapshot(store = profileStore) {
  const snapshot = JSON.parse(JSON.stringify(store));
  for (const profile of snapshot.profiles) {
    const logo = profile.values?.logo;
    if (logo?.source && !logo.dataUrl) {
      const response = await fetchLocalAsset(logo.source);
      if (!response.ok) throw new Error("Ein Profil-Logo fehlt. Sicherung wurde nicht erstellt.");
      logo.dataUrl = await readBlobAsDataUrl(await response.blob());
      delete logo.source;
    }
  }
  return snapshot;
}

async function exportFullBackup() {
  if (!isDesktopApp) return exportCaseArchive();
  if (typeof DualReport !== "undefined" && DualReport.isHostOpen()) {
    if (!await DualReport.ensureSynced("Vollsicherung erstellen")) return;
  }
  if (fullBackupActive || importInFlight || localLlmGenerationActive || activeReportExports || activeAssetImports) { showToast("Bitte den laufenden Vorgang zuerst beenden."); return; }
  fullBackupActive = true;
  document.body.inert = true;
  try {
    assertStorageWritable();
    const filePath = await desktopSaveDialog({ defaultPath: `TraceLine-Vollsicherung_${new Date().toISOString().replace(/[:.]/g,"-")}.zip`, filters: [{ name: "Vollsicherung (ZIP)", extensions: ["zip"] }] });
    if (!filePath) return;
    if (!await saveDraft()) throw new Error("Der aktuelle Stand konnte nicht gespeichert werden.");
    for (const item of caseStore.cases) await persistProjectData(item);
    await persistProfiles();
    const profiles = await portableProfileSnapshot();
    elements.saveStatus.textContent = "ZIP sichern und vollständig prüfen …";
    const result = JSON.parse(await desktopInvoke("create_full_backup", { filePath, profilesJson: JSON.stringify(profiles), knownModuleTypes: Object.keys(moduleTypes) }));
    elements.saveStatus.textContent = "Vollsicherung geprüft";
    showToast(`${result.cases} Vorgänge und ${result.files} Dateien einschließlich Profile, Checklisten-Vorlagen und verwalteter Exporte gesichert.`);
  } catch (error) {
    elements.saveStatus.textContent = "Vollsicherung fehlgeschlagen";
    await showStorageMessage(errorText(error));
  } finally { fullBackupActive = false; document.body.inert = false; }
}

function confirmStorageChange(title, details, word, action) {
  return new Promise(resolve => {
    let confirmation = null;
    const dialog = smallCanvasDialog(title, `${details}<label class="field">
      Zur Bestätigung ${escapeHtml(word)} eingeben
      <input name="confirmation" autocomplete="off" spellcheck="false" required>
    </label>`, data => {
      if (data.get("confirmation") !== word) return false;
      confirmation = word;
    });
    dialog.setAttribute("aria-label", title);
    const input = dialog.querySelector('[name="confirmation"]');
    const submit = dialog.querySelector('[type="submit"]');
    submit.className = "button danger";
    submit.textContent = action;
    submit.disabled = true;
    input.addEventListener("input", () => { submit.disabled = input.value !== word; });
    dialog.addEventListener("close", () => resolve(confirmation), { once: true });
  });
}

function storageCount(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function storageDate(ms) {
  const date = new Date(ms);
  return Number.isFinite(ms) && Number.isFinite(date.getTime()) ? formatDate(date.toISOString(), true) : "";
}

function storageUsageMarkup(usage) {
  const gib = 1024 ** 3;
  const size = usage.bytes >= gib ? `${(usage.bytes / gib).toFixed(1)} GB` : formatFileSize(usage.bytes);
  return `<span class="storage-path">${escapeHtml(usage.path)}</span> · ${escapeHtml(size || "0 B")}`;
}

async function showSafetyStorage() {
  const button = document.querySelector("#storageUsageButton");
  button.disabled = true;
  const platform = navigator.userAgentData?.platform || navigator.platform || "";
  const reveal = /mac/i.test(platform) ? "Im Finder zeigen" : /win/i.test(platform) ? "Im Explorer zeigen" : "Im Dateimanager zeigen";
  try {
    const dialog = smallCanvasDialog("Papierkorb und automatische Sicherungen", '<div data-storage-usage></div>', () => {});
    dialog.setAttribute("aria-label", "Papierkorb und automatische Sicherungen");
    dialog.querySelector('[type="submit"]').remove();
    dialog.querySelector('[data-dialog-cancel]').textContent = "Schließen";
    const closed = new Promise(resolve => dialog.addEventListener("close", resolve, { once: true }));
    const body = dialog.querySelector("[data-storage-usage]");
    async function refresh() {
      body.textContent = "Speicherbelegung wird ermittelt …";
      const usage = JSON.parse(await desktopInvoke("desktop_safety_storage"));
      const groups = [["backup", "Automatische Sicherungen vor ZIP-Wiederherstellungen", usage.backups],
        ["fallback", "Rückfallordner früherer ZIP-Wiederherstellungen", usage.fallback]];
      body.innerHTML = `<p><strong>Papierkorb</strong><br>${storageUsageMarkup(usage.trash)}</p>
        ${groups.filter(([, , data]) => data).map(([kind, title, data]) => `
          <section><p><strong>${title}</strong>${kind === "fallback" ? ` · ${storageCount(data.count, "Ordner", "Ordner")}` : ""}<br>${storageUsageMarkup(data)}</p>
          ${(data.entries || []).map((entry, index) => `
            <div class="storage-retention" data-storage-kind="${kind}" data-storage-index="${index}">
              <p><strong>${escapeHtml(entry.name)}</strong><br>${escapeHtml(storageDate(entry.createdAtMs))}<br>${storageUsageMarkup(entry)}</p>
              <div class="inspector-actions"><button class="button secondary small" type="button" data-storage-reveal>${reveal}</button>
                <button class="button danger small" type="button" data-storage-purge>Endgültig löschen</button></div>
            </div>`).join("")}</section>`).join("")}
        <p>TraceLine löscht diese Daten nie automatisch.</p><p data-storage-error role="status" hidden></p>`;
      for (const row of body.querySelectorAll("[data-storage-kind]")) {
        const { storageKind: kind, storageIndex } = row.dataset;
        const entry = groups.find(group => group[0] === kind)[2].entries[Number(storageIndex)];
        async function act(action) {
          const error = body.querySelector("[data-storage-error]");
          error.hidden = true;
          const controls = [...dialog.querySelectorAll("button")];
          controls.forEach(control => { control.disabled = true; });
          try { await action(); }
          catch (cause) {
            const status = body.querySelector("[data-storage-error]") || body;
            status.textContent = cause?.message || String(cause);
            status.hidden = false;
          } finally { controls.forEach(control => { control.disabled = false; }); }
        }
        row.querySelector("[data-storage-reveal]").onclick = () => act(
          () => desktopInvoke("reveal_storage_retention", { kind, name: entry.name }));
        row.querySelector("[data-storage-purge]").onclick = () => act(async () => {
          const confirmation = await confirmStorageChange("Sicherung endgültig löschen",
            `<p>${storageUsageMarkup(entry)}</p>`, "LÖSCHEN", "Endgültig löschen");
          if (!confirmation) return;
          await desktopInvoke("purge_storage_retention", { kind, name: entry.name, confirmation });
          await refresh();
          dialog.querySelector("[data-dialog-cancel]").focus();
        });
      }
    }
    dialog.addEventListener("cancel", event => {
      if (dialog.querySelector("[data-dialog-cancel]").disabled) event.preventDefault();
    });
    try { await refresh(); }
    catch (cause) { body.textContent = cause?.message || String(cause); }
    await closed;
  } finally { button.disabled = false; button.closest("details")?.querySelector("summary")?.focus(); }
}

function backupPreviewMarkup(preview) {
  const created = storageDate(preview.createdAtMs);
  const fileDate = storageDate(preview.fileDateMs);
  const date = created || (fileDate ? `Dateidatum der Altsicherung: ${fileDate}` : "Datum nicht hinterlegt");
  const overlap = (entries, singular, plural, field) => entries.length
    ? `<details><summary>${storageCount(entries.length, singular, plural)}</summary><ul>${entries.map(entry => {
      const matches = [entry.sameId ? "interne ID" : "", entry.sameLabel ? field : ""].filter(Boolean).join(" und ");
      return `<li>${escapeHtml(entry.label)} (${escapeHtml(matches)})</li>`;
    }).join("")}</ul></details>`
    : `<p>0 ${plural}</p>`;
  const comparison = preview.comparison;
  return `<p><strong>Sicherungsdatei</strong><br><span class="storage-path">${escapeHtml(preview.source)}</span></p>
    <p>TraceLine ${escapeHtml(preview.applicationVersion)} · ${escapeHtml(date)}</p>
    <p><strong>In der ZIP</strong> · ${storageCount(preview.cases, "Vorgang", "Vorgänge")}, ${storageCount(preview.profiles, "Profil", "Profile")}</p>
    ${comparison ? `<p><strong>Aktueller Bestand</strong> · ${storageCount(comparison.currentCases, "Vorgang", "Vorgänge")}, ${storageCount(comparison.currentProfiles, "Profil", "Profile")}</p>
      ${overlap(comparison.caseOverlaps, "übereinstimmender Vorgang", "übereinstimmende Vorgänge", "Referenznummer / Vorgangsnummer")}
      ${overlap(comparison.profileOverlaps, "übereinstimmendes Profil", "übereinstimmende Profile", "Profilname")}`
      : "<p>Der aktuelle Bestand konnte für den Vergleich nicht vollständig gelesen werden.</p>"}
    <p>Beim Öffnen als Arbeitsbereich werden die Vorgänge aus der ZIP als Kopien hinzugefügt.</p>`;
}

const BROWSER_TRASH_KEY = "osint-berichtsbaukasten.trash.v1";

function browserTrash() {
  const active = new Set(caseStore.cases.map(item => item.id));
  // A browser exit between two localStorage writes leaves the case at the
  // location indicated by the active-store commit.
  return JSON.parse(localStorage.getItem(BROWSER_TRASH_KEY) || "[]").filter(entry =>
    !(entry.pendingMove && active.has(entry.project.id)) && !active.has(entry.restoringTo));

}

function saveBrowserTrash(entries) {
  localStorage.setItem(BROWSER_TRASH_KEY, serializeWithoutBinaries(entries));
}

function cacheCaseList(cases, activeCaseId = caseStore.activeCaseId) {
  localStorage.setItem(CASE_STORE_KEY, serializeWithoutBinaries({ ...caseStore, cases, activeCaseId }));
  caseStore.cases = cases;
  caseStore.activeCaseId = activeCaseId;
}

function moveBrowserCaseToTrash(item) {
  const entries = browserTrash();
  const entry = { token: createId(), deletedAtMs: Date.now(), deletedBy: workspaceActor(), project: item };
  saveBrowserTrash([...entries, { ...entry, pendingMove: true }]);
  cacheCaseList(caseStore.cases.filter(candidate => candidate.id !== item.id));
  try { saveBrowserTrash([...entries, entry]); } catch { /* Die aktive Liste bestätigt den Papierkorb-Eintrag. */ }
}

async function restoreBrowserCase(token, activate = false) {
  const entries = browserTrash();
  const entry = entries.find(item => item.token === token);
  if (!entry) throw new Error("Der Vorgang ist nicht mehr im Papierkorb.");
  const restored = normalizeProject(entry.project);
  const copied = caseStore.cases.some(item => item.id === restored.id);
  if (copied) {
    const copyId = `restored-${token}`;
    if (caseStore.cases.some(item => item.id === copyId)) {
      throw new Error("Eine Kopie dieses Papierkorbeintrags wurde bereits wiederhergestellt.");
    }
    await hydrateProjectAssets(restored);
    for (const { asset } of projectAssets(restored)) {
      if (asset.storageRef && !asset.dataUrl) throw new Error(`Anlage „${asset.name}“ konnte nicht gelesen werden.`);
      delete asset.storageRef;
    }
    restored.id = copyId;
    restored.case.subject = `${restored.case.subject || restored.case.caseNumber || "Vorgang"} (wiederhergestellte Kopie)`;
    await persistProjectAssets(restored);
  }
  saveBrowserTrash(entries.map(item => item.token === token ? { ...item, restoringTo: restored.id } : item));
  cacheCaseList([...caseStore.cases, restored], activate ? restored.id : caseStore.activeCaseId);
  try { saveBrowserTrash(entries.filter(item => item.token !== token)); } catch { /* Die aktive Liste bestätigt die Wiederherstellung. */ }
  return { project: restored, copied };
}

async function readCaseTrash() {
  return isDesktopApp ? JSON.parse(await desktopInvoke("list_case_trash")) ?? [] : browserTrash();
}

async function restoreStoredCase(token, activate = false) {
  return isDesktopApp
    ? JSON.parse(await desktopInvoke("restore_trashed_case", { token }))
    : restoreBrowserCase(token, activate);
}

async function purgeBrowserTrash(tokens) {
  const entries = browserTrash();
  const remaining = entries.filter(item => !tokens.has(item.token));
  const assetKeys = projects => projects.flatMap(item => projectAssets(item)
    .map(({ asset }) => asset.storageRef?.kind === "indexeddb" ? asset.storageRef.key : "").filter(Boolean));
  const retained = new Set(assetKeys([...caseStore.cases, ...remaining.map(item => item.project)]));
  const remove = new Set(assetKeys(entries.filter(item => tokens.has(item.token)).map(item => item.project))
    .filter(key => !retained.has(key)));
  saveBrowserTrash(remaining);
  if (!remove.size) return;
  try {
    const database = await openAssetDatabase();
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(ASSET_DB_STORE, "readwrite");
      const store = transaction.objectStore(ASSET_DB_STORE);
      for (const key of remove) store.delete(key);
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onabort = () => { database.close(); reject(transaction.error || new Error("Belege konnten nicht gelöscht werden.")); };
    });
  } catch (error) {
    saveBrowserTrash(entries);
    throw error;
  }
}

function chooseBackupAction(preview) {
  const name = (String(preview.source).split(/[\\/]/u).at(-1) || "ZIP").replace(/\.zip$/iu, "").trim();
  const suggested = `Sicherung · ${name}`.slice(0, 100).trim();
  return new Promise(resolve => {
    let choice = null;
    const title = "ZIP-Wiederherstellung prüfen";
    const dialog = smallCanvasDialog(title, `${backupPreviewMarkup(preview)}
      <label class="field">Name des neuen Arbeitsbereichs<input name="workspaceName" value="${escapeHtml(suggested)}" maxlength="100" required></label>`, data => {
      const name = String(data.get("workspaceName") || "").trim();
      if (!ProfileStore.validWorkspaceName(name)) return false;
      choice = { action: "import", name };
    });
    dialog.setAttribute("aria-label", title);
    const submit = dialog.querySelector('[type="submit"]');
    submit.textContent = "Als Arbeitsbereich öffnen";
    if (storageLoadFailed) submit.disabled = true;
    const replace = document.createElement("button");
    replace.className = "button secondary";
    replace.type = "button";
    replace.textContent = "Gesamtbestand ersetzen …";
    replace.onclick = () => { choice = { action: "replace" }; dialog.close(); };
    submit.after(replace);
    dialog.addEventListener("close", () => resolve(choice), { once: true });
  });
}

async function restoreFullBackup() {
  if (!isDesktopApp) { elements.projectFileInput.click(); return; }
  if (fullBackupActive || importInFlight || localLlmGenerationActive || activeReportExports || activeAssetImports) { showToast("Bitte den laufenden Vorgang zuerst beenden."); return; }
  fullBackupActive = true;
  document.body.inert = true;
  let reload = false;
  const previousStatus = elements.saveStatus.textContent;
  try {
    const filePath = await desktopOpenDialog({ multiple: false, directory: false, filters: [{ name: "Vollsicherung (ZIP)", extensions: ["zip"] }] });
    if (!filePath) return;
    elements.saveStatus.textContent = "ZIP-Vorschau wird geladen …";
    const preview = JSON.parse(await desktopInvoke("preview_full_backup", { filePath }));
    const choice = await chooseBackupAction(preview);
    if (!choice) return;
    if (choice.action === "import") {
      assertStorageWritable();
      if (!await saveDraft()) throw new Error("Der aktuelle Stand konnte nicht gespeichert werden. ZIP-Import abgebrochen.");
      await persistProfiles();
      clearTimeout(saveTimer);
      storageLoadFailed = true;
      reload = true;
      elements.saveStatus.textContent = "ZIP prüfen und als eigenen Arbeitsbereich öffnen …";
      const result = JSON.parse(await desktopInvoke("import_backup_workspace", {
        filePath, name: choice.name, fingerprint: preview.fingerprint, knownModuleTypes: Object.keys(moduleTypes),
      }));
      rememberWorkspace(result.workspace.id);
      await showStorageMessage(`„${result.workspace.name}“ wurde mit ${storageCount(result.cases, "Vorgang", "Vorgängen")} geöffnet.`);
      return;
    }
    const confirmation = await confirmStorageChange("Gesamtbestand ersetzen", `<p>Alle aktiven Vorgänge, Arbeitsbereiche samt Aufgaben und Notizen, Berichtsprofile und Checklisten-Vorlagen werden durch die ZIP ersetzt. TraceLine erstellt vorher eine automatische Sicherung des aktuellen Bestands.</p><p>${escapeHtml(preview.source)}</p>`, "ERSETZEN", "Bestand ersetzen");
    if (!confirmation) return;
    let profilesJson = null;
    if (!storageLoadFailed) {
      if (!await saveDraft()) throw new Error("Der aktuelle Stand konnte nicht gespeichert werden. Wiederherstellung abgebrochen.");
      await persistProfiles();
      profilesJson = JSON.stringify(await portableProfileSnapshot());
    }
    clearTimeout(saveTimer);
    storageLoadFailed = true; // No stale frontend write may follow the native switch.
    reload = true;
    elements.saveStatus.textContent = "ZIP prüfen, Bestand sichern und wiederherstellen …";
    const result = JSON.parse(await desktopInvoke("restore_full_backup", { filePath, knownModuleTypes: Object.keys(moduleTypes), fingerprint: preview.fingerprint, confirmation, profilesJson }));
    await showStorageMessage(`${storageCount(result.cases, "Vorgang", "Vorgänge")} wiederhergestellt. Automatische Sicherung des vorherigen Bestands:\n${result.backupPath}\n\nRückfallordner:\n${result.previousPath}\n\nDas lokale Modell bei einem Gerätewechsel erneut auswählen.`);
  } catch (error) { await showStorageMessage(errorText(error)); }
  finally {
    fullBackupActive = false;
    if (reload) location.reload();
    else {
      elements.saveStatus.textContent = previousStatus;
      document.body.inert = false;
    }
  }
}

async function reconcileDesktopGeneration() {
  const generation = await desktopInvoke("desktop_storage_generation");
  if (typeof generation !== "string") throw new Error("Die Ablagegeneration konnte nicht geprüft werden.");
  if (!generation || localStorage.getItem(DESKTOP_GENERATION_KEY) === generation) return;
  // These are caches, not the native files. Clear them BEFORE acknowledging the token.
  for (const key of [CASE_STORE_KEY, PROFILE_STORE_KEY, STORAGE_KEY]) localStorage.removeItem(key);
  caseStore = { version: 2, activeCaseId: "", cases: [] };
  profileStore = { version: 2, defaultProfileId: "", profiles: [], phrases: [] };
  project = defaultProject(); projectIsDetached = true;
  selectedProfileId = ""; storageLoadFailed = false;
  localStorage.setItem(DESKTOP_GENERATION_KEY, generation);
}

function assertCompatibleDesktopCache(cached, native, rawCache = cached, rawNative = native) {
  const fingerprint = (item, compareCache = false) => {
    const snapshot = cloneWithoutBinaries(item);
    // Opening the canvas may fill in positions for report-only blocks after
    // the native save. Ignore only exact cache defaults on the comparison copy.
    if (compareCache && snapshot.canvas?.coordinateVersion === 2) {
      const positions = snapshot.canvas.positions;
      snapshot.modules.forEach((card, index) => {
        const saved = native.modules[index];
        const point = positions[card.id];
        if (!point || Object.hasOwn(native.canvas.positions, card.id)
          || !isDocumentBlock(card) || !isDocumentBlock(saved) || saved.id !== card.id) return;
        const expected = defaultCanvasPosition(index);
        if (point.x === expected.x && point.y === expected.y) delete positions[card.id];
      });
    }
    // v264 synthesized probableMatch on read, and a grade when both fields
    // were absent. Only undo that exact cache default on a comparison copy.
    if (compareCache) snapshot.modules.forEach((card, index) => {
      const disk = rawNative.modules?.[index];
      const cache = rawCache.modules?.[index];
      if (card.type === "todoCard" || card.id !== disk?.id || card.id !== cache?.id
        || card.type !== disk.type || card.type !== cache.type
        || cache.values?.probableMatch !== true || Object.hasOwn(disk.values || {}, "probableMatch")) return;
      const persisted = native.modules[index];
      if (persisted?.id !== card.id || persisted.type !== card.type) return;
      if (!Object.hasOwn(disk.values || {}, "attributionStatus")
        && cache.values.attributionStatus === "probable" && persisted.values.attributionStatus === "unresolved") {
        card.values.attributionStatus = persisted.values.attributionStatus;
      }
      delete card.values.probableMatch;
    });
    delete snapshot.updatedAt;
    // normalizeProject falls back to the current time without either timestamp.
    // On the next start the cache may already contain that generated value.
    if ((!rawNative.createdAt && !rawNative.updatedAt) || (!rawCache.createdAt && !rawCache.updatedAt)) {
      delete snapshot.createdAt;
    }
    // A legacy field without a disk ID gets a fresh ID on every load. Match
    // normalizeProject's field order, keeping keys, values and stored IDs.
    snapshot.modules.forEach((card, index) => {
      const disk = rawNative.modules?.[index];
      if (card.type !== "custom" || disk?.type !== "custom" || card.id !== disk.id
        || !Array.isArray(disk.values?.customFields)) return;
      const fields = disk.values.customFields.filter(field => field && typeof field === "object");
      card.values.customFields.forEach((field, position) => {
        if (fields[position] && !fields[position].id) delete field.id;
      });
    });
    // Read file text is derived and read again while pending; up to v260 a case
    // switch could leave such a result only in the cache (fixed in v261).
    projectAssets(snapshot).forEach(({ asset }) => { delete asset.missing; delete asset.content; });
    const canonical = value => Array.isArray(value) ? value.map(canonical)
      : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
    return JSON.stringify(canonical(snapshot));
  };
  if (fingerprint(cached, true) === fingerprint(native)) return;
  const savedTime = raw => typeof raw.updatedAt === "string" ? Date.parse(raw.updatedAt) : NaN;
  const cachedTime = savedTime(rawCache), nativeTime = savedTime(rawNative);
  // scheduleSave caches an edit immediately, before the delayed native save
  // increments updatedAt. Equal timestamps can therefore contain unsaved text.
  if (Number.isFinite(cachedTime) && Number.isFinite(nativeTime) && nativeTime > cachedTime) return;
  const error = new Error("Der lokale Zwischenstand enthält möglicherweise noch nicht nativ gespeicherte Änderungen. Beide Fassungen bleiben geschützt.");
  error.code = "STORAGE_CACHE_DIVERGENCE";
  throw error;
}

function sanitizeFilename(value) {
  return String(value).trim().replace(/[^a-zA-Z0-9äöüÄÖÜß_-]+/g, "_").slice(0, 80) || "Entwurf";
}

async function saveJsonExport(value, filename, label) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  if (!isDesktopApp) {
    downloadBlob(blob, filename);
    return true;
  }
  const filePath = await chooseDesktopExportPath(filename, "json", label);
  if (!filePath) return false;
  await desktopInvoke("save_export_to_path", { filePath, base64Data: await blobToBase64(blob) });
  return true;
}

async function exportRecoveryCache(filename) {
  try {
    const saved = await saveJsonExport({
      casesRaw: localStorage.getItem(CASE_STORE_KEY),
      profilesRaw: localStorage.getItem(PROFILE_STORE_KEY),
      legacyRaw: localStorage.getItem(STORAGE_KEY),
    }, filename, "Zwischenstand als Rohdaten");
    if (saved && isDesktopApp) showToast("Zwischenstand als Rohdaten gespeichert");
  } catch (error) {
    showToast(`Rohdaten konnten nicht gespeichert werden. ${errorText(error)}`);
  }
}

function downloadBlob(blob, filename) {
  if (isDesktopApp) throw new Error("In der Desktop-App ist ein nativer Speicherdialog erforderlich.");
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function validateImportCandidate(candidate) {
  validatePersistedProject(candidate);
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)
    || !candidate.case || typeof candidate.case !== "object" || Array.isArray(candidate.case)
    || !Array.isArray(candidate.modules) || candidate.modules.length > 5000
    || (candidate.version != null && (!Number.isInteger(candidate.version) || candidate.version > 6))) {
    throw new Error("Unbekannte oder ungültige Vorgangsstruktur; Import ohne Änderungen abgebrochen.");
  }
  const ids = new Set(), assets = new Set();
  for (const module of candidate.modules) {
    if (!module || typeof module.id !== "string" || !module.id || ids.has(module.id)
      || !Object.hasOwn(moduleTypes, module.type) || !module.values || typeof module.values !== "object" || Array.isArray(module.values)) {
      throw new Error("Unbekannter Bausteintyp, ungültige Felder oder doppelte Baustein-ID.");
    }
    ids.add(module.id);
    for (const field of ["images", "attachments"]) {
      if (module[field] != null && !Array.isArray(module[field])) throw new Error("Ungültige Anlagenliste.");
      for (const asset of module[field] || []) {
        if (!asset || typeof asset.id !== "string" || !asset.id || assets.has(asset.id) || !localAssetSource(asset.dataUrl)) {
          throw new Error("Anlage fehlt, ist doppelt oder verweist auf eine unzulässige Quelle. Bitte eine vollständige Vorgangssicherung verwenden.");
        }
        assets.add(asset.id);
      }
    }
  }
}

async function prepareImport(raw, requireAssetHashes = false) {
  const candidates = raw?.kind === "osint-case-archive" ? raw.cases : [raw];
  if (!Array.isArray(candidates) || !candidates.length || candidates.length > 500) throw new Error("Die Sicherung muss 1 bis 500 Vorgänge enthalten.");
  candidates.forEach(validateImportCandidate);
  const imported = candidates.map(candidate => {
    const item = normalizeImportedProject(candidate);
    // Every import is an isolated copy, including its attachment namespace.
    item.id = createId();
    item.workspaceId = activeWorkspaceId;
    return item;
  });
  for (const item of imported) for (const { asset } of projectAssets(item)) {
    await normalizeAssetDataUrl(asset);
    // Validate embedded bytes before either native or IndexedDB publication.
    // Do not silently replace the documented evidence hash on mismatch.
    const response = await fetchLocalAsset(asset.dataUrl);
    if (!response.ok) throw new Error("Importierte Anlage konnte nicht gelesen werden.");
    const bytes = await response.arrayBuffer();
    if (requireAssetHashes && !asset.sha256) throw new Error(`Anlage „${asset.name || asset.id}“ hat keine SHA-256-Prüfsumme. Bitte den Vorgang erneut weitergeben.`);
    if (asset.sha256) {
      const actual = await sha256Hex(bytes);
      if (actual !== String(asset.sha256).toLowerCase()) throw new Error(`Anlage „${asset.name || asset.id}“ weicht von ihrem dokumentierten SHA-256 ab.`);
    }
  }
  return imported;
}

let importInFlight = false;

// hand a case to another computer as one file and recognise it when
// it comes back. A content hash marks the state at the last hand-over; a case
// that was not changed here since then is replaced (the old version goes to
// the trash), otherwise both versions are kept. Nothing is merged.
const CASE_HANDOVER_KIND = "traceline-case-handover";
const ZIP_HANDOVER_KIND = "traceline-case-handover-zip";
const CASE_HANDOVER_SEEN = 50;
const HANDOVER_HASH = /^[0-9a-f]{64}$/u;
const HANDOVER_LIMIT_BYTES = 250 * 1024 * 1024;

function validHandoverHash(value) {
  return typeof value === "string" && HANDOVER_HASH.test(value);
}

function handoverAuthor(value) {
  if (typeof value !== "string") return "";
  return value.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, " ").trim().slice(0, 100).replace(/[\uD800-\uDBFF]$/u, "").trimEnd();
}

function validHandoverHistory(value) {
  return Array.isArray(value) && value.length <= CASE_HANDOVER_SEEN && value.every(validHandoverHash);
}

function validCaseHandover(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value)
    && ProfileStore.validWorkspaceId(value.lineageId) && validHandoverHash(value.base) && validHandoverHistory(value.seen)
    && (value.parallelFrom == null || typeof value.parallelFrom === "string" && value.parallelFrom.length <= 100 && !/\p{Cc}/u.test(value.parallelFrom)));
}

// Case content without local bookkeeping: IDs, workspace, storage references,
// timestamps and transient flags differ between computers and are left out.
// So are values TraceLine derives by itself when a case is opened (report
// proposal metadata, canvas coordinate migration); accepted report texts stay in.
function canonicalHandoverValue(value) {
  return Array.isArray(value) ? value.map(canonicalHandoverValue)
    : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort()
      .filter(key => !["dataUrl", "storageRef", "missing"].includes(key)).map(key => [key, canonicalHandoverValue(value[key])]))
    : value;
}

function caseHandoverContent(item, { legacyCoordinates = false } = {}) {
  const { id, workspaceId, handover, templateId, updatedAt, archived, onboarding, ...content } = normalizeProject(JSON.parse(serializeWithoutBinaries(item)));
  if (content.report) content.report = { ...content.report, graph: undefined };
  if (!legacyCoordinates) ensureCanvasPositions(content);
  delete content.canvas.coordinateVersion;
  return JSON.stringify(canonicalHandoverValue(content));
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}

function hashHandoverContent(content) {
  return sha256Hex(new TextEncoder().encode(content));
}

function caseHandoverHash(item) {
  return hashHandoverContent(caseHandoverContent(item));
}

function caseHandoverHashes(item, options) {
  const content = caseHandoverContent(item, options);
  const hashes = [hashHandoverContent(content)];
  if (isDocumentationCase(item)) {
    // v227 included the original mode in the digest. Reproduce its digest
    // for exactly the same content, without reintroducing the old case mode.
    const legacy = JSON.parse(content);
    legacy.mode = "documentation";
    hashes.push(hashHandoverContent(JSON.stringify(legacy)));
  }
  return Promise.all(hashes);
}

async function fillHandoverAssetHashes(item) {
  for (const { asset } of projectAssets(item)) {
    if (asset.sha256) continue;
    await hydrateAsset(asset, item.id);
    const response = await fetchLocalAsset(asset.dataUrl || asset.source);
    if (!response.ok) throw new Error(`Anlage „${asset.name || asset.id}“ konnte nicht gelesen werden.`);
    asset.sha256 = await sha256Hex(await response.arrayBuffer());
  }
}

function caseHandoverSeen(...lists) {
  return [...new Set(lists.flat().filter(validHandoverHash).reverse())].slice(0, CASE_HANDOVER_SEEN).reverse();
}

function normalizeHandoverExtras(raw, rawLabels) {
  if (raw == null && rawLabels == null) return null;
  const invalid = () => { throw new Error("Ungültige Vorlagen oder Formulierungsbausteine in der Weitergabe."); };
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).some(key => !["template", "phrases"].includes(key))) invalid();
  const phrases = raw.phrases ?? [];
  const ids = new Set();
  if (!Array.isArray(phrases) || phrases.length > 300 || !phrases.every(item => item && Object.keys(item).length === 2
    && ProfileStore.validWorkspaceId(item.id) && !ids.has(item.id) && ids.add(item.id)
    && typeof item.text === "string" && item.text.length <= 1000 && item.text.trim()
    && !/[\p{Cf}\p{Cs}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(item.text))) invalid();
  let template = null;
  if (raw.template != null) {
    if (Object.hasOwn(raw.template, "workspaceId")) invalid();
    [template] = ProfileStore.normalizeCaseTemplates([{ ...raw.template, workspaceId: "" }], []);
  }
  const labels = new Map();
  if (rawLabels != null) {
    if (!Array.isArray(rawLabels) || rawLabels.length > phrases.length) invalid();
    for (const entry of rawLabels) {
      if (!entry || !ids.has(entry.id) || labels.has(entry.id)
        || Object.keys(entry).some(key => !["id", "title", "category"].includes(key))) invalid();
      const normalized = ProfileStore.normalizePhraseLabels(entry);
      const keys = Object.keys(normalized);
      if (!keys.length || Object.keys(entry).length !== keys.length + 1 || !keys.every(key => entry[key] === normalized[key])) invalid();
      labels.set(entry.id, normalized);
    }
  }
  return template || phrases.length ? { template, phrases: phrases.map(phrase => ({ ...phrase, ...labels.get(phrase.id) })) } : null;
}

// Short collections need no search. Every phrase starts unselected; the full
// text stays in the label and is only clipped visually.
const HANDOVER_PHRASE_TOOLS_FROM = 6;

function handoverPhraseChoices(phrases) {
  const rows = phrases.map(phrase => `<div class="handover-phrase" data-handover-phrase="${escapeHtml(phrase.id)}">
      <label><input type="checkbox" name="phrase" value="${escapeHtml(phrase.id)}">
        <span>${phrase.title ? `<strong>${escapeHtml(phrase.title)}</strong> ` : ""}${phrase.category ? `<small>${escapeHtml(phrase.category)}</small> ` : ""}<span class="handover-phrase-text">${escapeHtml(phrase.text)}</span></span></label>
      <button type="button" class="button secondary small" data-phrase-expand aria-expanded="false" hidden>Ganzer Text</button>
    </div>`).join("");
  return `<section class="handover-phrases" role="group" aria-labelledby="handoverPhrasesTitle">
      <div><h3 id="handoverPhrasesTitle">Formulierungsbausteine mitgeben</h3>
        <p class="hint">Optional. Ohne Auswahl werden keine Bausteine mitgegeben.</p></div>
      ${phrases.length < HANDOVER_PHRASE_TOOLS_FROM ? "" : `<div class="handover-phrase-tools">
        <input type="search" data-handover-search aria-label="Bausteine suchen" placeholder="Titel, Kategorie oder Text suchen …">
        <button type="button" class="button secondary small" data-handover-all>Alle auswählen</button>
        <button type="button" class="button secondary small" data-handover-none>Auswahl aufheben</button>
      </div>`}
      <div class="handover-phrase-list">${rows}<p class="hint" data-handover-empty hidden>Keine passenden Bausteine.</p></div>
    </section>`;
}

function bindHandoverPhraseChoices(dialog, phrases) {
  const list = dialog.querySelector(".handover-phrase-list");
  const rows = [...list.querySelectorAll("[data-handover-phrase]")];
  const box = row => row.querySelector("input");
  const search = dialog.querySelector("[data-handover-search]");
  const all = dialog.querySelector("[data-handover-all]"), none = dialog.querySelector("[data-handover-none]");
  const status = document.createElement("p");
  status.className = "handover-phrase-count";
  status.setAttribute("role", "status");
  dialog.querySelector(".inspector-actions").prepend(status);
  const update = () => {
    const chosen = rows.filter(row => box(row).checked);
    const concealed = chosen.filter(row => row.hidden).length;
    status.textContent = `${chosen.length} von ${storageCount(phrases.length, "Baustein", "Bausteinen")} ausgewählt`
      + (concealed ? ` · ${concealed} davon außerhalb der Suche` : "");
    if (!search) return;
    const shown = rows.filter(row => !row.hidden);
    all.textContent = search.value.trim() ? "Treffer auswählen" : "Alle auswählen";
    all.disabled = shown.every(row => box(row).checked);
    none.disabled = !chosen.length;
  };
  // Offer the full text only where the preview really cuts something off.
  const measure = () => {
    const clipped = rows.map(row => {
      const text = row.querySelector(".handover-phrase-text");
      return row.classList.contains("is-expanded") || text.scrollHeight > text.clientHeight + 1;
    });
    rows.forEach((row, index) => { if (!row.hidden) row.querySelector("[data-phrase-expand]").hidden = !clipped[index]; });
  };
  list.addEventListener("change", update);
  list.addEventListener("click", event => {
    const button = event.target.closest("[data-phrase-expand]");
    if (!button) return;
    const expanded = button.closest("[data-handover-phrase]").classList.toggle("is-expanded");
    button.setAttribute("aria-expanded", String(expanded));
    button.textContent = expanded ? "Weniger" : "Ganzer Text";
  });
  if (search) {
    search.addEventListener("input", () => {
      const matches = new Set(findPhrases(search.value).map(phrase => phrase.id));
      for (const row of rows) row.hidden = !matches.has(row.dataset.handoverPhrase);
      list.querySelector("[data-handover-empty]").hidden = matches.size > 0;
      list.scrollTop = 0;
      measure();
      update();
    });
    // Enter confirms a search term here, never the export.
    search.addEventListener("keydown", event => { if (event.key === "Enter") event.preventDefault(); });
    const select = checked => {
      for (const row of rows) if (!checked || !row.hidden) box(row).checked = checked;
      update();
      search.focus();
    };
    all.addEventListener("click", () => select(true));
    none.addEventListener("click", () => select(false));
  }
  const observer = new ResizeObserver(measure);
  observer.observe(list);
  dialog.addEventListener("close", () => observer.disconnect(), { once: true });
  update();
}

async function chooseHandoverExportExtras(item) {
  const template = caseTemplatesFor(caseWorkspaceId(item)).find(entry => entry.id === item.templateId);
  const phrases = [...(profileStore.phrases || [])].sort((left, right) => (left.title || left.text).localeCompare(right.title || right.text, "de"));
  if (!template && !phrases.length) return {};
  return new Promise(resolve => {
    let result = null;
    const dialog = smallCanvasDialog("Zusatzdaten für die Weitergabe", `
      ${template ? `<label class="handover-template"><input type="checkbox" name="template" checked> <span>Zugehörige Vorlage mitgeben · ${escapeHtml(template.name)}</span></label>` : ""}
      ${phrases.length ? handoverPhraseChoices(phrases) : ""}`, data => {
      const selected = new Set(data.getAll("phrase"));
      const sanitizedPhrases = phrases.filter(phrase => selected.has(phrase.id)).map(phrase => ({
        id: ProfileStore.validWorkspaceId(phrase.id) ? phrase.id : createId(),
        ...ProfileStore.normalizePhraseLabels(phrase),
        text: phrase.text.replace(/[\p{Cf}\p{Cs}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/gu, "").trim(),
      })).filter(phrase => phrase.text);
      const { workspaceId, ...portableTemplate } = template || {};
      const phraseLabels = sanitizedPhrases.filter(phrase => phrase.title || phrase.category).map(({ text, ...labels }) => labels);
      const extras = { ...(data.has("template") ? { template: portableTemplate } : {}),
        ...(sanitizedPhrases.length ? { phrases: sanitizedPhrases.map(({ id, text }) => ({ id, text })) } : {}) };
      // Keep the original extras payload readable by v249/v250.
      result = { ...(Object.keys(extras).length ? { extras } : {}), ...(phraseLabels.length ? { phraseLabels } : {}) };
    });
    dialog.classList.add("handover-extras-dialog");
    dialog.setAttribute("aria-label", "Zusatzdaten für die Weitergabe");
    dialog.querySelector('[type="submit"]').textContent = "Weiter zum Export";
    if (phrases.length) bindHandoverPhraseChoices(dialog, phrases);
    dialog.addEventListener("close", () => resolve(result), { once: true });
  });
}

function handoverTemplateMatch(template, workspaceId) {
  return caseTemplatesFor(workspaceId).find(item => sameTemplateName(item.name, template.name)
    && JSON.stringify(canonicalHandoverValue(item.structure)) === JSON.stringify(canonicalHandoverValue(template.structure)));
}

function handoverPhraseDescription(phrase) {
  const labels = [phrase.title, phrase.category].filter(Boolean).map(escapeHtml).join(" · ");
  return (labels ? '<strong>' + labels + '</strong><br>' : '') + escapeHtml(phrase.text);
}

function renderHandoverExtraChoices(extras, workspaceId) {
  if (!extras) return "";
  const { template, phrases } = extras;
  const same = template && handoverTemplateMatch(template, workspaceId);
  const occupied = template && caseTemplatesFor(workspaceId).find(item => sameTemplateName(item.name, template.name));
  const counts = item => `${item.structure.cards.length} Kärtchen · ${item.structure.groups.length} Gruppen · ${item.structure.connections.length + item.structure.groupArrows.length} zusätzliche Verbindungen`;
  const templateMarkup = same ? `<p>Vorlage vorhandenen Eintrag zugeordnet · ${escapeHtml(same.name)}</p>`
    : template ? `<label><input type="checkbox" name="import-template" ${occupied ? "" : "checked"}>
      ${occupied ? "Als Kopie übernehmen" : "Vorlage übernehmen"} · ${escapeHtml(template.name)}</label>
      ${occupied ? `<p>Bei dir · ${counts(occupied)}<br>In der ZIP · ${counts(template)}</p>` : ""}` : "";
  return `<fieldset><legend>Mitgegebene Vorlagen und Formulierungsbausteine · ${escapeHtml(workspaceById(workspaceId).name)}</legend>${templateMarkup}
    <div class="handover-import-list">${phrases.map(item => {
      const identical = (profileStore.phrases || []).some(old => ProfileStore.samePhrase(old, item));
      const previous = (profileStore.phrases || []).find(old => old.id === item.id || old.text === item.text
        || (item.title && old.title?.toLocaleLowerCase("de") === item.title.toLocaleLowerCase("de")));
      if (identical) return `<p>Vorhandener Baustein · ${handoverPhraseDescription(item)}</p>`;
      return `<p><label><input name="import-phrase" type="checkbox" value="${escapeHtml(item.id)}">
        ${previous ? "Als Kopie übernehmen · " : ""}${handoverPhraseDescription(item)}</label>
        ${previous ? `<br>Bei dir · ${handoverPhraseDescription(previous)}` : ""}</p>`;
    }).join("")}</div></fieldset>`;
}

function readHandoverExtraChoices(extras, data, workspaceId) {
  if (!extras) return null;
  const selected = new Set(data.getAll("import-phrase"));
  return { template: extras.template, acceptTemplate: data.has("import-template"),
    phrases: extras.phrases.filter(item => selected.has(item.id)), workspaceId };
}

function planHandoverExtras(choice) {
  if (!choice) return { templateId: "", template: null, phrases: [] };
  const { workspaceId } = choice;
  let template = null;
  let templateId = "";
  if (choice.template) {
    const entries = caseTemplatesFor(workspaceId);
    const existing = handoverTemplateMatch(choice.template, workspaceId);
    if (existing) templateId = existing.id;
    else if (choice.acceptTemplate) {
      const { id, name, structure } = choice.template;
      const occupied = value => entries.some(item => sameTemplateName(item.name, value));
      let label = name;
      for (let index = 1; occupied(label); index++) {
        const suffix = index === 1 ? " (Kopie)" : ` (Kopie ${index})`;
        label = templateLine(name, 100 - suffix.length) + suffix;
      }
      templateId = (profileStore.caseTemplates || []).some(item => item.id === id) ? createId() : id;
      template = { id: templateId, workspaceId, name: label, structure };
    }
  }
  const phrases = [];
  const previous = profileStore.phrases || [];
  for (const phrase of choice.phrases) {
    if ([...previous, ...phrases].some(item => ProfileStore.samePhrase(item, phrase))) continue;
    phrases.push({ ...phrase, id: [...previous, ...phrases].some(item => item.id === phrase.id) ? createId() : phrase.id });
  }
  ProfileStore.normalizeStore({ ...profileStore, caseTemplates: [...(profileStore.caseTemplates || []), ...(template ? [template] : [])],
    phrases: [...previous, ...phrases] }, createId);
  return { templateId, template, phrases };
}

async function saveHandoverExtras(choice) {
  const plan = planHandoverExtras(choice);
  if (!plan.template && !plan.phrases.length) return;
  const next = { ...profileStore, ...(plan.template ? { caseTemplates: [...(profileStore.caseTemplates || []), plan.template] } : {}),
    phrases: [...(profileStore.phrases || []), ...plan.phrases] };
  await persistProfiles(next);
  profileStore = next;
  showToast("Zusatzdaten übernommen");
}

async function exportCaseHandover(id) {
  if (fullBackupActive || importInFlight || activeAssetImports || activeReportExports || caseArchiveInFlight || trashMutationActive) { showToast("Bitte den laufenden Vorgang zuerst beenden."); return; }
  activeReportExports++;
  try {
    assertStorageWritable();
    if (!await saveDraft()) return;
    const item = caseStore.cases.find(candidate => candidate.id === id);
    if (!item) return;
    const snapshot = isDesktopApp
      ? JSON.parse(await desktopInvoke("prepare_case_handover", { caseId: id }))
      : await portableProjectSnapshot(item);
    if (!isDesktopApp) {
      await fillHandoverAssetHashes(snapshot);
      ensureCanvasPositions(snapshot);
    }
    const lineageId = item.handover?.lineageId || (ProfileStore.validWorkspaceId(item.id) ? item.id : createId());
    const contentHash = await caseHandoverHash(snapshot);
    const profile = profileStore.profiles.find(candidate => candidate.id === snapshot.case.reportProfileId) || null;
    const author = workspaceActor()?.name || (activeWorkspace().kind === "person" ? activeWorkspace().name : "");
    const createdAt = new Date().toISOString();
    const ancestors = caseHandoverSeen(item.handover?.seen || [], [item.handover?.base]).filter(hash => hash !== contentHash);
    const metadata = { kind: isDesktopApp ? ZIP_HANDOVER_KIND : CASE_HANDOVER_KIND, version: 1, createdAt,
      from: handoverAuthor(author), lineageId, contentHash, baseHash: ancestors.at(-1) || null, ancestors };
    const extension = isDesktopApp ? "zip" : "json";
    const fileName = `TraceLine-Weitergabe_${sanitizeFilename(snapshot.case.caseNumber || snapshot.case.subject || "Vorgang")}_${createdAt.slice(0, 16).replace(/[:T]/gu, "-")}.${extension}`;
    let size;
    if (isDesktopApp) {
      const additions = await chooseHandoverExportExtras(item);
      if (!additions) return;
      Object.assign(metadata, additions);
      const path = await chooseDesktopExportPath(fileName, extension, "TraceLine-Weitergabe (ZIP)");
      if (!path) return;
      const portable = profile ? (await portableProfileSnapshot({profiles:[profile]})).profiles[0] : null;
      const result = JSON.parse(await desktopInvoke("create_case_handover", { filePath: path, projectJson: JSON.stringify(snapshot),
        metadataJson: JSON.stringify(metadata), profileJson: JSON.stringify(portable), knownModuleTypes: Object.keys(moduleTypes) }));
      size = result.bytes;
    } else {
      delete snapshot.handover;
      const blob = new Blob([JSON.stringify({ ...metadata, profile, case: snapshot })], { type: "application/json" });
      if (blob.size > HANDOVER_LIMIT_BYTES) throw new Error("Der Vorgang ist mit allen Anlagen größer als 250 MiB. Bitte für die ZIP-Weitergabe die Desktop-App verwenden.");
      size = blob.size;
      downloadBlob(blob, fileName);
    }
    // Remember the handed-over state only after the file exists.
    const current = caseStore.cases.find(candidate => candidate.id === id);
    if (current) {
      const handover = { ...current.handover, lineageId, base: contentHash, seen: caseHandoverSeen(ancestors, [contentHash]) };
      // Serialize the metadata write with saveDraft. On error, leave the file
      // available but restore the previous local handover metadata.
      if (saveInFlight && !await saveInFlight) throw new Error("Weitergabedatei gespeichert. Der lokale Weitergabestand konnte nicht gespeichert werden.");
      const previous = current.handover;
      current.handover = handover;
      try {
        if (project === current) {
          if (!await saveDraft()) throw new Error("Lokales Speichern fehlgeschlagen.");
        } else if (isDesktopApp) await persistProjectData(current);
        writeCaseStore();
      } catch {
        if (previous) current.handover = previous;
        else delete current.handover;
        try { writeCaseStore(); } catch { /* Der vorherige Speicherfehler ist maßgeblich. */ }
        throw new Error("Weitergabedatei gespeichert. Der lokale Weitergabestand konnte nicht gespeichert werden.");
      }
    }
    showToast(`Weitergabedatei gespeichert (${formatFileSize(size)})`);
  } catch (error) { showToast(errorText(error, "Weitergabe fehlgeschlagen.")); }
  finally { activeReportExports--; }
}

function caseHandoverDecision(raw, incomingHashes, locals, localHashes) {
  const identical = localHashes.findIndex(hashes => hashes.some(hash => incomingHashes.includes(hash)));
  if (identical >= 0) return { action: "same", local: locals[identical] };
  if (!locals.length) return { action: "new" };
  if (locals.length > 1) return { action: "conflict", local: locals[0] };
  const [local] = locals, [hashes] = localHashes;
  if (incomingHashes.some(hash => local.handover?.seen?.includes(hash))) return { action: "older", local };
  if (hashes.includes(local.handover?.base)
    && hashes.some(hash => raw.baseHash === hash || raw.ancestors?.includes(hash))) return { action: "update", local };
  return { action: "conflict", local };
}

// The same canonical projection as the lineage hash, with changes grouped by
// editor feature. Compare asset digests, never local paths or embedded bytes.
function compareCaseHandover(local, incoming) {
  const before = JSON.parse(caseHandoverContent(local)), after = JSON.parse(caseHandoverContent(incoming));
  const states = { added: "In der ZIP hinzugekommen", changed: "Geändert", missing: "Bei dir vorhanden, in der ZIP fehlt es" };
  const rows = [];
  const compare = (category, a, b) => {
    const old = new Map(a), next = new Map(b);
    for (const [id, item] of old) {
      const incoming = next.get(id);
      if (!incoming) rows.push({ category, state: "missing", local: item.label });
      else if (JSON.stringify(item.value) !== JSON.stringify(incoming.value)) {
        const changed = Object.keys({ ...item.value?.values, ...incoming.value?.values }).filter(key =>
          JSON.stringify(item.value.values?.[key]) !== JSON.stringify(incoming.value.values?.[key]));
        const labels = { cardNote: "Notiz", cardNoteHtml: "Formatierung", blocks: "Weitere Blöcke",
          reportExcluded: "Nur im Canvas", items: "Aufgaben", stepKind: "Art des Schritts", arrowWording: "Pfeiltext" };
        const details = [...new Set(changed.map(key => labels[key] || "Kartendaten"))].join(", ");
        rows.push({ category, state: "changed", local: item.label, incoming: incoming.label, details });
      }
    }
    for (const [id, item] of next) if (!old.has(id)) rows.push({ category, state: "added", incoming: item.label });
  };
  const titles = new Map([...before.modules, ...after.modules].map(module => [module.id, moduleTitle(module)]));
  const title = id => titles.get(id) || (id === CASE_ROOT_ID ? "Ausgangsinformation" : "Kärtchen");
  const cards = owner => owner.modules.map(module => {
    const { derivedFromId, connectionFromSide, connectionToSide, connectionLabel, relationBasis, relationType, ...values } = module.values;
    return [module.id, { label: moduleTitle(module), value: { type: module.type, values } }];
  });
  const attachments = owner => owner.modules.flatMap(module => [...module.images, ...module.attachments].map(asset => [asset.id, {
    label: `${asset.name || "Anlage"} · ${moduleTitle(module)}`, value: [module.id, asset.sha256?.toLowerCase(), asset.name, asset.caption, asset.includeInReport !== false],
  }]));
  const connections = owner => {
    const groups = new Map(owner.canvas.groups.map(group => [group.id, group.title]));
    return [
      ...owner.modules.filter(module => module.values.derivedFromId).map(module => {
        const v = module.values;
        return [`primary:${module.id}`, { label: `${title(v.derivedFromId)} → ${title(module.id)}`,
          value: [v.derivedFromId, v.connectionFromSide, v.connectionToSide, v.connectionLabel, v.relationBasis, v.relationType] }];
      }),
      ...owner.canvas.connections.map(edge => [`edge:${edge.id}`, { label: `${title(edge.sourceId)} → ${title(edge.targetId)}`, value: edge }]),
      ...(owner.canvas.groupArrows || []).map(edge => [`group:${edge.id}`, { label: `${title(edge.sourceId)} → ${groups.get(edge.groupId) || "Gruppe"}`, value: edge }]),
    ];
  };
  const groups = owner => owner.canvas.groups.map(({ id, title, x, y, width, height, ...value }) => [id, { label: title, value: { title, ...value } }]);
  const words = owner => ["steps", "arrows"].flatMap(kind => (owner.investigation?.vocabulary?.[kind] || [])
    .map(item => [`${kind}:${item.id}`, { label: item.label, value: item }]));
  const excerpt = (label, text) => text ? `${label} · ${text.slice(0, 180)}${text.length > 180 ? "…" : ""}` : label;
  const texts = owner => isDocumentationCase(owner) ? [
    ...Object.entries(owner.investigation.paragraphs).map(([id, { text, status }]) => [id, { label: excerpt(title(id), text), value: [text, status] }]),
    ...(owner.investigation.results ? [["results", { label: excerpt("Ergebnisse", owner.investigation.results), value: owner.investigation.results }]] : []),
  ] : owner.modules.filter(item => item.narrative).map(item => [item.id, { label: excerpt(moduleTitle(item), item.narrative), value: item.narrative }]);
  const layout = owner => new Map([
    ...Object.entries(owner.canvas.positions).map(([id, point]) => [`card:${id}`, [point.x, point.y]]),
    ...owner.canvas.groups.map(group => [`group:${group.id}`, [group.x, group.y, group.width, group.height]]),
  ]);

  compare("Kärtchen und Entitäten", cards(before), cards(after));
  compare("Belege", attachments(before), attachments(after));
  compare("Verbindungen", connections(before), connections(after));
  compare("Gruppen", groups(before), groups(after));
  compare("Eigene Schrittarten und Pfeiltexte", words(before), words(after));
  compare("Berichtstexte", texts(before), texts(after));
  const afterLayout = layout(after);
  const arranged = [...layout(before)].some(([id, point]) => afterLayout.has(id) && JSON.stringify(point) !== JSON.stringify(afterLayout.get(id)));
  if (arranged) rows.push({ category: "Canvas", state: "changed", details: "Anordnung geändert" });
  if (JSON.stringify(before.case) !== JSON.stringify(after.case)) rows.push({ category: "Falldaten", state: "changed", details: "Falldaten geändert" });
  const missing = rows.some(row => row.state === "missing" && ["Kärtchen und Entitäten", "Belege"].includes(row.category));
  return { rows, states, missing };
}

const CASE_HANDOVER_PAGE_SIZE = 100;

function caseHandoverComparisonMarkup({ rows, states, missing }, limit = CASE_HANDOVER_PAGE_SIZE) {
  if (!rows.length) return "<p>In den angezeigten Bereichen gibt es keine Unterschiede.</p>";
  const counts = Object.entries(states).flatMap(([state, label]) => {
    const count = rows.filter(item => item.state === state).length;
    return count ? [`${count} · ${label}`] : [];
  });
  return `${missing ? '<p role="status"><strong>In der ZIP fehlen Kärtchen oder Belege, die bei dir vorhanden sind.</strong></p>' : ""}
    <details open><summary>${escapeHtml(counts.join(" · "))}</summary>
    <table class="storage-table"><thead><tr><th>Bereich</th><th>Änderung</th><th>Bei dir</th><th>In der ZIP</th></tr></thead><tbody>${rows.slice(0, limit).map(row =>
      `<tr data-handover-change="${row.state}"><td>${escapeHtml(row.category)}</td><td>${escapeHtml(row.details || states[row.state])}</td><td>${escapeHtml(row.local || "—")}</td><td>${escapeHtml(row.incoming || "—")}</td></tr>`).join("")}</tbody></table>
    ${rows.length > CASE_HANDOVER_PAGE_SIZE ? `<p tabindex="-1" data-handover-count>${Math.min(limit, rows.length)} von ${rows.length} Änderungen angezeigt.</p>` : ""}
    ${rows.length > limit ? '<button type="button" class="button secondary small" data-handover-more>Weitere Änderungen anzeigen</button>' : ""}</details>`;
}

function chooseCaseHandoverAction(raw, decision, desktop = null) {
  const title = caseDisplayTitle(raw.case);
  const created = storageDate(Date.parse(raw.createdAt));
  const texts = {
    new: ["Diesen Vorgang gibt es auf diesem Rechner noch nicht. Er wird übernommen.", "Übernehmen"],
    update: [`Hier wurde seit der letzten Weitergabe nichts geändert. Die Datei enthält einen neueren Stand. Die bisherige Fassung kommt in den Papierkorb und lässt sich zurückholen.`, "Neuere Fassung übernehmen"],
    conflict: ["Die Datei lässt sich keinem eindeutig neueren Stand zuordnen. Beide Fassungen können erhalten bleiben. Die Fassung aus der Datei erhält den Hinweis „parallel bearbeitet“.", "Beide Fassungen behalten"],
    same: ["Genau dieser Stand ist hier schon vorhanden. Es gibt nichts zu übernehmen.", ""],
    older: ["Die Datei enthält einen älteren Stand, den dieser Rechner schon kannte. Die Fassung hier ist aktueller und bleibt unverändert.", ""],
  };
  const [text, defaultLabel] = texts[decision.action];
  const label = desktop && decision.action === "same" ? "Vorhandenen Vorgang öffnen"
    : desktop && decision.action === "older" ? "Schließen" : defaultLabel;
  const localLabel = item => `${caseDisplayTitle(item)} · ${workspaceById(item.workspaceId).name} · ${storageDate(Date.parse(item.updatedAt))}`;
  return new Promise(resolve => {
    let choice = null, local = decision.local;
    const extrasWorkspace = () => local ? caseWorkspaceId(local) : activeWorkspaceId;
    const selectedExtras = data => desktop ? readHandoverExtraChoices(desktop.extras, data, extrasWorkspace()) : null;
    const finish = (action, data) => { choice = { action, local, extras: selectedExtras(data) }; };
    const dialog = smallCanvasDialog("Weitergabe öffnen", `<p><strong>${escapeHtml(title)}</strong></p>
      ${desktop && raw.case.case.subject?.trim() && raw.case.case.subject.trim() !== title ? `<p>${escapeHtml(raw.case.case.subject)}</p>` : ""}
      <p>Von ${escapeHtml(raw.from || "anderem Rechner")}${created ? ` · erstellt ${escapeHtml(created)}` : ""}</p>
      ${desktop ? `<p>${storageCount(raw.case.modules.length, "Kärtchen oder Entität", "Kärtchen und Entitäten")} · ${storageCount(projectAssets(raw.case).length, "Beleg", "Belege")}</p>` : ""}
      ${desktop?.locals.length > 1 && decision.action === "conflict"
        ? `<label class="field">Lokale Vergleichsfassung<select data-handover-local>${desktop.locals.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(localLabel(item))}</option>`).join("")}</select></label>`
        : local ? `<p>Lokale Vergleichsfassung · ${escapeHtml(localLabel(local))}</p>` : ""}
      <p role="status">${escapeHtml(text)}</p>
      ${desktop && local && decision.action !== "same" ? '<div data-handover-comparison></div>' : ""}
      ${desktop?.extras ? `<div data-handover-extras>${renderHandoverExtraChoices(desktop.extras, extrasWorkspace())}</div>` : ""}`, data => {
      if (desktop && decision.action === "older") return;
      finish(desktop && decision.action === "same" ? "open" : defaultLabel ? decision.action : "conflict", data);
    });
    dialog.setAttribute("aria-label", "Weitergabe öffnen");
    if (desktop) dialog.classList.add("case-handover-dialog");
    const submit = dialog.querySelector('[type="submit"]'), cancel = dialog.querySelector("[data-dialog-cancel]");
    submit.textContent = label || "Trotzdem als Kopie übernehmen";
    if (!label) submit.className = "button secondary";
    if (decision.action === "same" || decision.action === "older") cancel.textContent = "Schließen";
    if (desktop && decision.action === "older") cancel.hidden = true;
    const actions = submit.parentElement;
    const addAction = (name, action) => {
      const button = document.createElement("button");
      button.type = "button"; button.className = "button secondary"; button.textContent = name;
      actions.insertBefore(button, cancel);
      button.onclick = () => { finish(action, new FormData(dialog.querySelector("form"))); dialog.close(); };
      return button;
    };
    const copy = desktop && (decision.action === "update" || decision.action === "older")
      ? addAction(decision.action === "older" ? "Als Kopie importieren" : "Beide Fassungen behalten", "copy") : null;
    if (desktop && (decision.action === "same" || decision.action === "older") && desktop.extras) addAction("Nur Zusatzdaten übernehmen", "extras");
    const comparisonBox = dialog.querySelector("[data-handover-comparison]");
    let comparison = null, displayLimit = CASE_HANDOVER_PAGE_SIZE;
    const update = () => {
      if (!comparisonBox || !local) return;
      comparison = compareCaseHandover(desktop.snapshots.get(local.id) || local, desktop.incoming);
      displayLimit = CASE_HANDOVER_PAGE_SIZE;
      comparisonBox.innerHTML = caseHandoverComparisonMarkup(comparison, displayLimit);
      if (copy && decision.action === "update") copy.hidden = !comparison.missing;
    };
    comparisonBox?.addEventListener("click", event => {
      if (!event.target.closest("[data-handover-more]")) return;
      displayLimit += CASE_HANDOVER_PAGE_SIZE;
      comparisonBox.innerHTML = caseHandoverComparisonMarkup(comparison, displayLimit);
      comparisonBox.querySelector("[data-handover-count]").focus();
    });
    dialog.querySelector("[data-handover-local]")?.addEventListener("change", event => {
      const previousWorkspace = extrasWorkspace();
      local = desktop.locals.find(item => item.id === event.target.value);
      const extraFields = dialog.querySelector("[data-handover-extras]");
      if (extraFields && previousWorkspace !== extrasWorkspace()) {
        const selected = new Set(new FormData(dialog.querySelector("form")).getAll("import-phrase"));
        extraFields.innerHTML = renderHandoverExtraChoices(desktop.extras, extrasWorkspace());
        extraFields.querySelectorAll('[name="import-phrase"]').forEach(input => { input.checked = selected.has(input.value); });
      }
      update();
    });
    update();
    dialog.addEventListener("close", () => resolve(choice), { once: true });
  });
}

async function importCaseHandover(raw, zipPath = "") {
  if (raw.version !== 1 || !ProfileStore.validWorkspaceId(raw.lineageId) || !validHandoverHash(raw.contentHash)
    || (raw.baseHash != null && !validHandoverHash(raw.baseHash)) || (raw.ancestors != null && !validHandoverHistory(raw.ancestors))
    || !raw.case || typeof raw.case !== "object" || Array.isArray(raw.case)) {
    throw new Error("Die Weitergabedatei ist unvollständig oder stammt aus einer neueren TraceLine-Version.");
  }
  raw.from = handoverAuthor(raw.from);
  const prepared = zipPath ? normalizeProject(raw.case) : (await prepareImport(raw.case, true))[0];
  const incomingHashes = await caseHandoverHashes(prepared);
  if (!incomingHashes.includes(raw.contentHash)) {
    if (zipPath || raw.ancestors != null
      || !(await caseHandoverHashes(prepared, { legacyCoordinates: true })).includes(raw.contentHash)) {
      throw new Error("Die Weitergabedatei wurde nach dem Erstellen verändert. Es wurde nichts übernommen.");
    }
    // v219 files could hash old coordinates. Treat the verified wire hash as an alias.
    incomingHashes.push(raw.contentHash);
  }
  ensureCanvasPositions(prepared);
  const locals = caseStore.cases.filter(item => item.handover?.lineageId === raw.lineageId || item.id === raw.lineageId);
  const before = new Map(locals.map(item => [item.id, caseHandoverContent(item)]));
  const snapshots = new Map();
  const hashes = await Promise.all(locals.map(async item => {
    if (projectAssets(item).every(({ asset }) => asset.sha256)) return caseHandoverHashes(item);
    try {
      if (isDesktopApp) {
        const snapshot = JSON.parse(await desktopInvoke("prepare_case_handover", { caseId: item.id }));
        snapshots.set(item.id, snapshot);
        return await caseHandoverHashes(snapshot);
      }
      const copy = structuredClone(item);
      await fillHandoverAssetHashes(copy);
      return await caseHandoverHashes(copy);
    } catch { return []; } // An unreadable local original cannot be replaced automatically.
  }));
  const decision = caseHandoverDecision(raw, incomingHashes, locals, hashes);
  const choice = await chooseCaseHandoverAction(raw, decision, zipPath
    ? { locals, snapshots, incoming: prepared, extras: normalizeHandoverExtras(raw.extras, raw.phraseLabels) } : null);
  if (!choice) return;
  const { action, local, extras } = choice;
  if (action === "open" || action === "extras") {
    await saveHandoverExtras(extras);
    if (action === "open" && local) await openCase(local.id);
    return;
  }
  const wasInert = document.body.inert;
  document.body.inert = true;
  try { await publishCaseHandover(raw, incomingHashes[0], prepared, local, action, before.get(local?.id), zipPath, extras); }
  finally { document.body.inert = wasInert; }
}

async function publishCaseHandover(raw, canonicalHash, prepared, local, action, previousContent, zipPath, extras) {
  // Leave an open case first, so its last edits are saved before anything moves.
  if (!elements.caseWorkarea.hidden) { await showDashboard(); if (!elements.caseWorkarea.hidden) return; }
  prepared.workspaceId = local ? (zipPath ? caseWorkspaceId(local) : local.workspaceId) : activeWorkspaceId;
  if (!prepared.workspaceId) delete prepared.workspaceId;
  prepared.archived = action === "update" && local.archived;
  const parallelFrom = action === "conflict" ? raw.from || "anderem Rechner" : local?.handover?.parallelFrom;
  // Native ZIP import verifies base against the original wire digest. Remember
  // the verified v227 digest so a v227 sender can recognise the return trip.
  prepared.handover = { lineageId: raw.lineageId, base: zipPath ? raw.contentHash : canonicalHash,
    seen: caseHandoverSeen(action === "update" ? local.handover.seen : [], raw.ancestors || [],
      [raw.baseHash, raw.contentHash, canonicalHash]),
    ...(parallelFrom ? { parallelFrom } : {}) };
  // Profile of the report: added when missing here; an existing one is never overwritten.
  if (!zipPath && raw.profile && typeof raw.profile.id === "string" && raw.profile.id && raw.profile.id === prepared.case.reportProfileId
    && !profileStore.profiles.some(profile => profile.id === raw.profile.id)) {
    const [incoming] = ProfileStore.normalizeStore({ version: 2, profiles: [raw.profile] }, createId).profiles;
    if (incoming && incoming.id === raw.profile.id) {
      if (profileStore.profiles.some(profile => profile.name.toLocaleLowerCase("de-DE") === incoming.name.toLocaleLowerCase("de-DE"))) incoming.name = `${incoming.name} (Weitergabe)`;
      const previousProfiles = profileStore;
      profileStore = { ...profileStore, profiles: [...profileStore.profiles, incoming] };
      try { await persistProfiles(); }
      catch (error) { profileStore = previousProfiles; throw error; }
    }
  }
  let [published] = [prepared];
  if (zipPath) {
    const { workspaceId, archived, handover } = prepared;
    const extraPlan = planHandoverExtras(extras);
    const result = JSON.parse(await desktopInvoke("import_case_handover", { filePath: zipPath,
      fingerprint: raw.fingerprint, overridesJson: JSON.stringify({ workspaceId, archived, handover, extraPlan }), knownModuleTypes: Object.keys(moduleTypes) }));
    profileStore = ProfileStore.normalizeStore(result.profiles, createId);
    try { localStorage.setItem(PROFILE_STORE_KEY, JSON.stringify(profileStore)); } catch { /* Maßgeblich ist der native Import. */ }
    published = normalizeProject(result.case);
  } else await persistProjectAssets(published);
  const next = { ...caseStore, cases: [...caseStore.cases, published] };
  try { localStorage.setItem(CASE_STORE_KEY, serializeWithoutBinaries(next)); }
  catch (error) { if (!isDesktopApp) throw error; }
  caseStore = next;
  let message = action === "conflict" ? "Beide Fassungen bleiben erhalten. Die Fassung aus der Datei ist als „parallel bearbeitet“ gekennzeichnet."
    : action === "copy" ? "Fassung als Kopie übernommen."
    : action === "update" ? "Neuere Fassung übernommen. Die bisherige liegt im Papierkorb." : "Vorgang übernommen.";
  if (action === "update") {
    // The new version is stored; only now does the old one move to the trash.
    try {
      const current = caseStore.cases.find(item => item.id === local.id);
      if (!current || current.archived !== prepared.archived || caseHandoverContent(current) !== previousContent) {
        throw new Error("Die lokale Fassung hat sich während der Übernahme geändert.");
      }
      if (isDesktopApp) {
        await desktopInvoke("trash_case", { caseId: local.id, deletedBy: workspaceActor(), expectedUpdatedAt: current.updatedAt });
        caseStore.cases = caseStore.cases.filter(item => item.id !== local.id);
      } else moveBrowserCaseToTrash(current);
      if (project.id === local.id) { project = published; projectIsDetached = false; selectedModuleId = published.modules[0]?.id || null; resetHistory(); }
      caseStore.activeCaseId = projectIsDetached ? "" : project.id;
      try { writeCaseStore(); } catch { /* Die Desktop-Ablage ist maßgeblich. */ }
    } catch (error) {
      message = `Neuere Fassung übernommen. Die bisherige Fassung konnte nicht in den Papierkorb verschoben werden und bleibt daneben erhalten. ${errorText(error, "")}`.trim();
    }
  }
  const destination = workspaceById(published.workspaceId);
  if (destination.closed) message += ` Gespeichert in der geschlossenen Sicherung „${destination.name}“.`;
  else if (destination.id !== activeWorkspaceId) rememberWorkspace(destination.id);
  dashboardArchiveView = !destination.closed && published.archived === true;
  dashboardTrashView = false;
  applyWorkspaceSelection(destination.closed ? activeWorkspaceId : destination.id);
  updateCaseContext();
  showToast(message);
}

async function openProjectImport() {
  if (!isDesktopApp) { elements.projectFileInput.click(); return; }
  try {
    if (typeof desktopOpenDialog !== "function") throw new Error("Der native Öffnen-Dialog ist nicht verfügbar.");
    const path = await desktopOpenDialog({ multiple: false, directory: false,
      filters: [{ name: "Weitergabe (ZIP)", extensions: ["zip"] }] });
    if (path) await importProject(path);
  } catch (error) { await showStorageMessage(errorText(error)); }
}

async function importProject(file) {
  if (isDesktopApp && (typeof file !== "string" || !/\.zip$/iu.test(file))) {
    await showStorageMessage("Die Desktop-App öffnet nur ZIP-Weitergaben. Alte JSON-Dateien lassen sich nur mit älteren TraceLine-Versionen importieren.");
    return;
  }
  if (importInFlight || fullBackupActive || activeReportExports || activeAssetImports || localLlmGenerationActive || caseArchiveInFlight || trashMutationActive) {
    showToast("Bitte den laufenden Vorgang zuerst beenden."); return;
  }
  importInFlight = true;
  try {
    assertStorageWritable();
    if (file.size > HANDOVER_LIMIT_BYTES) throw new Error("Sicherung größer als 250 MiB. Bitte Vorgänge einzeln importieren.");
    if (!await saveDraft()) return;
    if (isDesktopApp) {
      const preview = JSON.parse(await desktopInvoke("preview_case_handover", { filePath: file }));
      if (preview.kind !== ZIP_HANDOVER_KIND || !validHandoverHash(preview.fingerprint)) throw new Error("Ungültige ZIP-Weitergabe.");
      await importCaseHandover(preview, file);
      return;
    }
    const raw = JSON.parse(await file.text(), (key, value) => {
      if (["__proto__", "constructor", "prototype"].includes(key)) throw new Error("Unzulässiger JSON-Schlüssel.");
      return value;
    });
    if (raw?.kind === CASE_HANDOVER_KIND) { await importCaseHandover(raw); return; }
    const imported = await prepareImport(raw);
    if (!await confirmAction(`${imported.length} Vorgang/Vorgänge als neue Kopien importieren? Bestehende Vorgänge bleiben unverändert. Profile werden separat importiert.`)) return;
    for (const item of imported) await persistProjectAssets(item);
    const next = { ...caseStore, cases: [...caseStore.cases, ...imported] };
    // Publish the browser cases together after their assets have been saved.
    localStorage.setItem(CASE_STORE_KEY, serializeWithoutBinaries(next));
    caseStore = next;
    renderDashboard();
    showToast(`${imported.length} neue Vorgangskopie(n) importiert. In der Übersicht öffnen.`);
  } catch (error) {
    await showStorageMessage(errorText(error, "Import fehlgeschlagen. Bestehende Vorgänge bleiben unverändert."));
  } finally { importInFlight = false; }
}
