// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Arbeitsbereiche ordnen die gemeinsame Ablage. Die Auswahl lebt nur in
// diesem Fenster, die Namen und Zuordnungen liegen im bestehenden Backup.
const WORKSPACE_SESSION_KEY = "traceline.workspace-session.v1";
const LEGACY_WORKSPACE = Object.freeze({ id: "", name: "Bisherige Vorgänge", color: "#69717c", kind: "legacy" });
const WORKSPACE_COLORS = ["#23669e", "#9a5130", "#367252", "#744697", "#a9475e", "#24717a", "#735d27"];
let activeWorkspaceId = "";
let workspaceOperatorId = "";

const workspaceList = () => profileStore.workspaces || [];
const workspaceById = id => workspaceList().find(item => item.id === id) || LEGACY_WORKSPACE;
const caseWorkspaceId = item => workspaceById(item.workspaceId).id;
const activeWorkspace = () => workspaceById(activeWorkspaceId);

function workspaceActor() {
  const operator = workspaceById(workspaceOperatorId);
  return operator.kind === "person" ? { id: operator.id, name: operator.name } : null;
}

function rememberWorkspace(id) {
  const workspace = workspaceById(id);
  if (workspace.kind === "person") workspaceOperatorId = workspace.id;
  try { sessionStorage.setItem(WORKSPACE_SESSION_KEY, JSON.stringify({ id, operatorId: workspaceOperatorId })); }
  catch { /* Die aktuelle Wahl bleibt in diesem Fenster nutzbar. */ }
}

function initializeWorkspace() {
  let selection;
  try { selection = JSON.parse(sessionStorage.getItem(WORKSPACE_SESSION_KEY) || "null"); }
  catch { /* Ohne Sitzung die Namensliste öffnen. */ }
  if (selection && typeof selection.id === "string" && workspaceById(selection.id).id === selection.id) {
    workspaceOperatorId = workspaceById(selection.operatorId).kind === "person" ? selection.operatorId : "";
    const id = workspaceById(selection.id).closed ? workspaceOperatorId : selection.id;
    if (id !== selection.id) rememberWorkspace(id);
    applyWorkspaceSelection(id);
  } else {
    applyWorkspaceSelection("");
    openWorkspacePicker(true);
  }
}

function renderWorkspaceButtons() {
  const workspace = activeWorkspace();
  for (const button of document.querySelectorAll("[data-workspace-picker]")) {
    button.querySelector("[data-workspace-name]").textContent = workspace.name;
    const operator = workspace.kind === "person" ? null : workspaceActor();
    const operatorLabel = button.querySelector("[data-workspace-actor]");
    if (operatorLabel) {
      operatorLabel.textContent = operator ? `· ${operator.name}` : "";
      operatorLabel.hidden = !operator;
    }
    button.style.setProperty("--workspace-color", workspace.color);
    button.setAttribute("aria-label", `Arbeitsbereich wechseln · ${workspace.name}${operator ? ` · ${operator.name}` : ""}`);
  }
}

function applyWorkspaceSelection(id) {
  activeWorkspaceId = workspaceById(id).id;
  const visible = caseStore.cases.filter(item => caseWorkspaceId(item) === activeWorkspaceId);
  project = visible.find(item => item.id === caseStore.activeCaseId) || visible[0] || defaultProject();
  projectIsDetached = !visible.length;
  caseStore.activeCaseId = projectIsDetached ? "" : project.id;
  selectedModuleId = project.modules[0]?.id || null;
  connectingFromId = null;
  selectedEdgeTargetId = null;
  selectedExtraConnectionId = null;
  resetHistory();
  if (typeof DualReport !== "undefined" && DualReport.isHostOpen()) {
    DualReport.notifyHostCaseSwitched({ closed: true });
  }
  renderWorkspaceButtons();
  renderDashboard();
}

function workspaceActionBusy() {
  return fullBackupActive || importInFlight || localLlmGenerationActive
    || activeAssetImports || activeReportExports || caseArchiveInFlight || trashMutationActive;
}

async function persistBackupWorkspaceState(id, closed) {
  const before = profileStore;
  profileStore = { ...before, workspaces: workspaceList().map(item => {
    if (item.id !== id || item.kind !== "backup") return item;
    const workspace = { ...item };
    if (closed) workspace.closed = true;
    else delete workspace.closed;
    return workspace;
  }) };
  try { await persistProfiles(); }
  catch (cause) { profileStore = before; throw cause; }
}

async function chooseWorkspace(id) {
  if (workspaceActionBusy()) {
    showToast("Bitte den laufenden Vorgang zuerst beenden.");
    return false;
  }
  if (!elements.caseWorkarea.hidden) {
    if (activeWorkspaceId === id) return true;
    await showDashboard();
    if (!elements.caseWorkarea.hidden) return false;
  }
  if (workspaceById(id).closed) await persistBackupWorkspaceState(id, false);
  dashboardArchiveView = false;
  dashboardTrashView = false;
  elements.caseSearchInput.value = "";
  elements.caseModeFilter.value = "";
  rememberWorkspace(id);
  applyWorkspaceSelection(id);
  return true;
}

async function closeBackupWorkspace(id) {
  if (workspaceActionBusy() || workspaceById(id).kind !== "backup") return false;
  if (activeWorkspaceId === id && !await chooseWorkspace(workspaceOperatorId)) return false;
  await persistBackupWorkspaceState(id, true);
  showToast("Sicherung geschlossen. Du kannst sie unter „Geschlossene Sicherungen“ wieder öffnen.");
  return true;
}

function checkWorkspaceName(name, exceptId = null) {
  if (!ProfileStore.validWorkspaceName(name)) throw new Error("Bitte einen gültigen Namen eingeben.");
  const key = name.toLocaleLowerCase("de-DE");
  if ([LEGACY_WORKSPACE, ...workspaceList()].some(item => item.id !== exceptId && item.name.toLocaleLowerCase("de-DE") === key)) {
    throw new Error("Dieser Name ist bereits in der Liste.");
  }
}

async function removePersonWorkspace(person, destination) {
  if (storageLoadFailed || workspaceActionBusy()) throw new Error("Bitte den laufenden Vorgang zuerst beenden.");
  if (elements.caseWorkarea.hidden) {
    if (!await saveDraft()) throw new Error("Der aktuelle Vorgang konnte nicht gespeichert werden.");
  } else {
    await showDashboard();
    if (!elements.caseWorkarea.hidden) throw new Error("Der aktuelle Vorgang konnte nicht gespeichert werden.");
  }
  const resetSession = activeWorkspaceId === person.id || workspaceOperatorId === person.id;
  const updatedAt = new Date().toISOString();
  caseArchiveInFlight = true;
  try {
    await profileSaveQueue;
    if (isDesktopApp) {
      const result = JSON.parse(await desktopInvoke("remove_person_workspace", {
        workspaceId: person.id, destination, updatedAt,
      }));
      profileStore = ProfileStore.normalizeStore(result.profiles, createId);
      const moved = new Set(result.moved);
      caseStore.cases = caseStore.cases.map(item => moved.has(item.id) ? { ...item, workspaceId: destination, updatedAt } : item);
      try {
        localStorage.setItem(PROFILE_STORE_KEY, JSON.stringify(profileStore));
        writeCaseStore();
      } catch { /* Die native Ablage ist maßgeblich. */ }
    } else {
      const current = caseStore.cases;
      if (destination === null && current.some(item => item.workspaceId === person.id)) throw new Error("Bitte einen Zielarbeitsbereich auswählen.");
      const next = current.map(item => item.workspaceId === person.id ? { ...item, workspaceId: destination, updatedAt } : item);
      const profiles = { ...profileStore, workspaces: workspaceList().filter(item => item.id !== person.id),
        ...(profileStore.caseTemplates ? { caseTemplates: profileStore.caseTemplates.map(item => item.workspaceId === person.id ? { ...item, workspaceId: destination || "" } : item) } : {}) };
      cacheCaseList(next);
      try { localStorage.setItem(PROFILE_STORE_KEY, JSON.stringify(profiles)); }
      catch (error) {
        cacheCaseList(current);
        throw error;
      }
      profileStore = profiles;
    }
    if (resetSession) {
      workspaceOperatorId = "";
      sessionStorage.removeItem(WORKSPACE_SESSION_KEY);
      dashboardArchiveView = false;
      dashboardTrashView = false;
    }
    applyWorkspaceSelection(resetSession ? "" : activeWorkspaceId);
    return resetSession;
  } finally { caseArchiveInFlight = false; }
}

function editPersonWorkspace(parent, person, remove, onChanged) {
  const count = caseStore.cases.filter(item => item.workspaceId === person.id).length;
  const targets = [LEGACY_WORKSPACE, ...workspaceList().filter(item => item.id !== person.id && item.kind === "person")];
  const title = remove ? "Arbeitsbereich entfernen" : "Arbeitsbereich umbenennen";
  const content = remove ? `<p>„${escapeHtml(person.name)}“ aus der Namensliste entfernen?</p>
    ${person.desk?.tasks.length || person.desk?.notes?.length ? "<p>Die Aufgaben und Notizen dieses Arbeitsbereichs werden dabei gelöscht.</p>" : ""}
    ${count ? `<p>${storageCount(count, "Vorgang", "Vorgänge")} werden samt archivierten Vorgängen übergeben.</p>
      <label class="field">Zielarbeitsbereich<select name="destination" required><option value="">Auswählen …</option>
      ${targets.map(item => `<option value="ws:${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("")}
      </select></label>` : ""}`
    : `<label class="field">Name<input name="name" value="${escapeHtml(person.name)}" maxlength="100" required autocomplete="off"></label>`;
  const dialog = smallCanvasDialog(title, `${content}<p data-edit-error role="status" hidden></p>`, data => {
    void submit(data);
    return false;
  });
  dialog.setAttribute("aria-label", title);
  const submitButton = dialog.querySelector('[type="submit"]');
  submitButton.textContent = remove ? (count ? "Übergeben und entfernen" : "Entfernen") : "Namen speichern";
  if (remove) submitButton.className = "button danger";
  dialog.addEventListener("cancel", event => { if (submitButton.disabled) event.preventDefault(); });
  async function submit(data) {
    const controls = [...dialog.querySelectorAll("button, input, select")];
    controls.forEach(control => { control.disabled = true; });
    const error = dialog.querySelector("[data-edit-error]");
    error.hidden = true;
    try {
      let reset = false;
      if (remove) {
        const selected = targets.find(item => `ws:${item.id}` === data.get("destination"));
        if (count && !selected) throw new Error("Bitte einen Zielarbeitsbereich auswählen.");
        reset = await removePersonWorkspace(person, selected?.id ?? null);
      } else {
        const name = String(data.get("name") || "").trim();
        checkWorkspaceName(name, person.id);
        const before = profileStore;
        profileStore = { ...before, workspaces: workspaceList().map(item => item.id === person.id ? { ...item, name } : item) };
        try { await persistProfiles(); }
        catch (cause) { profileStore = before; throw cause; }
        renderWorkspaceButtons();
        renderDashboard();
      }
      dialog.close();
      if (reset) {
        parent.addEventListener("close", () => openWorkspacePicker(true), { once: true });
        parent.close();
      } else onChanged();
    } catch (cause) {
      error.textContent = cause?.message || String(cause);
      error.hidden = false;
    } finally {
      controls.forEach(control => { control.disabled = false; });
    }
  }
}

function openWorkspacePicker(startup = false) {
  if (storageLoadFailed || workspaceActionBusy() || document.querySelector("[data-workspace-dialog]")) return;
  const dialog = document.createElement("dialog");
  dialog.className = "canvas-action-dialog workspace-dialog";
  dialog.dataset.workspaceDialog = "";
  const title = startup ? "Wer arbeitet?" : "Arbeitsbereich wechseln";
  dialog.setAttribute("aria-label", title);
  const people = workspaceList().filter(item => item.kind === "person");
  const button = item => `<button class="button secondary workspace-option" type="button" data-choose-workspace="${escapeHtml(item.id)}" style="--workspace-color:${escapeHtml(item.color)}"
    ${item.closed ? `aria-label="Sicherung „${escapeHtml(item.name)}“ wieder öffnen"` : ""}><span>${escapeHtml(item.name)}</span></button>`;
  const color = WORKSPACE_COLORS.find(color => !people.some(person => person.color === color)) || WORKSPACE_COLORS[people.length % WORKSPACE_COLORS.length];
  dialog.innerHTML = `<h2>${title}</h2><div class="workspace-options" data-workspace-people></div>
    <form class="form-stack workspace-create">
      <label class="field">Neuen Namen anlegen<input name="name" maxlength="100" required autocomplete="off"></label>
      <label class="workspace-color">Farbe<input name="color" type="color" value="${color}"></label>
      <button class="button primary" type="submit">Anlegen und öffnen</button>
      <p role="status" data-workspace-error hidden></p>
    </form>
    <div class="workspace-options">${button(LEGACY_WORKSPACE)}</div>
    <div data-workspace-backups></div>
    ${startup ? "" : '<div class="inspector-actions"><button class="button secondary" type="button" data-dialog-cancel>Abbrechen</button></div>'}`;
  document.body.append(dialog);
  const form = dialog.querySelector("form");
  const error = dialog.querySelector("[data-workspace-error]");
  const backupOptions = dialog.querySelector("[data-workspace-backups]");
  async function apply(action, onSuccess = () => dialog.close()) {
    dialog.querySelectorAll("button, input").forEach(node => { node.disabled = true; });
    error.hidden = true;
    try {
      if (await action()) onSuccess();
    } catch (cause) {
      error.textContent = cause?.message || String(cause);
      error.hidden = false;
    } finally {
      dialog.querySelectorAll("button, input").forEach(node => { node.disabled = false; });
    }
  }
  dialog.querySelectorAll("[data-choose-workspace]").forEach(option => {
    option.onclick = () => apply(() => chooseWorkspace(option.dataset.chooseWorkspace));
  });
  function renderPeople() {
    const list = dialog.querySelector("[data-workspace-people]");
    list.innerHTML = workspaceList().filter(item => item.kind === "person").map(person => `
      <div class="workspace-person-row">
        ${button(person)}
        <button class="button secondary small" type="button" data-rename-person="${escapeHtml(person.id)}" aria-label="„${escapeHtml(person.name)}“ umbenennen">Umbenennen</button>
        <button class="button secondary small" type="button" data-remove-person="${escapeHtml(person.id)}" aria-label="„${escapeHtml(person.name)}“ entfernen">Entfernen</button>
      </div>`).join("");
    list.querySelectorAll("[data-choose-workspace]").forEach(option => {
      option.onclick = () => apply(() => chooseWorkspace(option.dataset.chooseWorkspace));
    });
    list.querySelectorAll("[data-rename-person], [data-remove-person]").forEach(option => {
      const person = workspaceById(option.dataset.renamePerson || option.dataset.removePerson);
      option.onclick = () => editPersonWorkspace(dialog, person, option.hasAttribute("data-remove-person"), () => {
        renderPeople();
        list.querySelector("button")?.focus();
      });
    });
  }
  renderPeople();
  function renderBackups() {
    const backups = workspaceList().filter(item => item.kind === "backup");
    const visible = backups.filter(item => !item.closed);
    const closed = backups.filter(item => item.closed);
    backupOptions.innerHTML = `${visible.length ? `<div class="workspace-options"><strong>Geöffnete Sicherungen</strong>${visible.map(item =>
      `<div class="workspace-backup-row">${button(item)}
        <button class="button secondary small" type="button" data-close-backup="${escapeHtml(item.id)}" aria-label="Sicherung „${escapeHtml(item.name)}“ schließen"
          title="Aus der Liste der geöffneten Sicherungen nehmen">Schließen</button></div>`).join("")}</div>` : ""}
      ${closed.length ? `<details class="workspace-closed-backups"><summary>Geschlossene Sicherungen (${closed.length})</summary>
        <div class="workspace-options">${closed.map(button).join("")}</div></details>` : ""}`;
    backupOptions.querySelectorAll("[data-choose-workspace]").forEach(option => {
      option.onclick = () => apply(() => chooseWorkspace(option.dataset.chooseWorkspace));
    });
    backupOptions.querySelectorAll("[data-close-backup]").forEach(option => {
      option.onclick = () => apply(() => closeBackupWorkspace(option.dataset.closeBackup), () => {
        renderBackups();
        backupOptions.querySelector("summary")?.focus({ preventScroll: true });
      });
    });
  }
  renderBackups();
  dialog.querySelector("[data-dialog-cancel]")?.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => {
    if (startup || form.querySelector("button:disabled")) event.preventDefault();
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  form.onsubmit = event => {
    event.preventDefault();
    const data = new FormData(form);
    const name = String(data.get("name") || "").trim();
    void apply(async () => {
      checkWorkspaceName(name);
      if (workspaceList().length >= 1000) throw new Error("Die Liste der Arbeitsbereiche ist voll.");
      const workspace = { id: createId(), name, color: String(data.get("color")), kind: "person" };
      const before = profileStore;
      profileStore = { ...before, workspaces: [...workspaceList(), workspace] };
      try { await persistProfiles(); }
      catch (cause) { profileStore = before; throw cause; }
      renderPeople();
      return await chooseWorkspace(workspace.id);
    });
  };
  dialog.showModal();
}

function workspaceForNewCase() {
  return workspaceActor()?.id || activeWorkspaceId;
}

function openWorkspaceForNewCase(id) {
  if (id === activeWorkspaceId) return;
  activeWorkspaceId = id;
  rememberWorkspace(id);
  dashboardArchiveView = false;
  dashboardTrashView = false;
  renderWorkspaceButtons();
}

function openCaseTransfer(id) {
  if (storageLoadFailed || workspaceActionBusy()) return;
  const item = caseStore.cases.find(candidate => candidate.id === id && caseWorkspaceId(candidate) === activeWorkspaceId);
  if (!item) return;
  const destinations = [LEGACY_WORKSPACE, ...workspaceList()].filter(target => target.id !== activeWorkspaceId && target.kind !== "backup");
  if (!destinations.length) {
    showToast("Für eine Übergabe zuerst einen weiteren Arbeitsbereich anlegen.");
    return;
  }
  const dialog = smallCanvasDialog("Vorgang übergeben", `<p>${escapeHtml(caseDisplayTitle(item))} · bisher ${escapeHtml(activeWorkspace().name)}</p>
    <label class="field">Zielarbeitsbereich<select name="workspace" required><option value="">Auswählen …</option>
      ${destinations.map(target => `<option value="ws:${escapeHtml(target.id)}">${escapeHtml(target.name)}</option>`).join("")}
    </select></label>`, data => {
    const target = destinations.find(target => `ws:${target.id}` === data.get("workspace"));
    if (!target) return false;
    void transferCase(item, target);
  });
  dialog.setAttribute("aria-label", "Vorgang übergeben");
  dialog.querySelector('[type="submit"]').textContent = "Vorgang übergeben";
}

async function transferCase(item, target) {
  if (storageLoadFailed || workspaceActionBusy()) return;
  const flush = saveDraft();
  caseArchiveInFlight = true;
  document.body.inert = true;
  try {
    if (!await flush) return;
    const next = { ...item, workspaceId: target.id, updatedAt: new Date().toISOString() };
    const cases = caseStore.cases.map(candidate => candidate.id === item.id ? next : candidate);
    if (isDesktopApp) {
      await persistProjectData(next);
      caseStore.cases = cases;
      try { writeCaseStore(); } catch { /* Der native Vorgang wurde gespeichert. */ }
    } else cacheCaseList(cases);
    if (project.id === item.id) applyWorkspaceSelection(activeWorkspaceId);
    else renderDashboard();
    showToast(`Vorgang an „${target.name}“ übergeben`);
  } catch (cause) { showToast(cause?.message || "Vorgang konnte nicht übergeben werden."); }
  finally { caseArchiveInFlight = false; document.body.inert = false; }
}

// A template stores only an editable structure. References are indices, so
// applying it creates independent modules, vocabulary, edges and groups.
function templateLine(value, limit) {
  return String(value ?? "").replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, " ").trim().slice(0, limit).replace(/[\uD800-\uDBFF]$/u, "").trimEnd();
}

function captureCaseTemplate(owner) {
  ensureCanvasPositions(owner);
  const modules = owner.modules.filter(item => ["docCard", "todoCard"].includes(item.type));
  const index = new Map(modules.map((item, i) => [item.id, i]));
  const vocabulary = docVocabulary(owner);
  const side = value => ["left", "right", "top", "bottom"].includes(value) ? value : "";
  const word = (kind, value) => !value?.startsWith(DOC_CUSTOM_PREFIX) || docCustomEntry(kind, value, owner) ? value || "" : "";
  const cards = modules.map(item => {
    const v = item.values;
    const parent = owner.modules.find(module => module.id === v.derivedFromId && module.type === "docCard");
    const { x, y } = owner.canvas.positions[item.id];
    return {
      type: item.type, title: templateLine(moduleTitle(item), 200), x, y,
      stepKind: item.type === "docCard" ? word("steps", v.stepKind) : "",
      arrowWording: item.type === "docCard" ? word("arrows", v.arrowWording) : "",
      parent: item.type === "docCard" && parent && parent !== item ? index.get(parent.id) ?? null : null,
      fromSide: side(v.connectionFromSide), toSide: side(v.connectionToSide),
      tasks: item.type === "todoCard" ? v.items.map(task => templateLine(task.text, 500)) : [],
    };
  });
  const { groups, connections, groupArrows = [] } = owner.canvas;
  const groupIndex = new Map(groups.map((group, i) => [group.id, i]));
  const docIndex = id => modules[index.get(id)]?.type === "docCard";
  return {
    cards,
    connections: connections.filter(edge => docIndex(edge.sourceId) && docIndex(edge.targetId) && edge.sourceId !== edge.targetId)
      .map(edge => ({ from: index.get(edge.sourceId), to: index.get(edge.targetId), fromSide: side(edge.fromSide), toSide: side(edge.toSide), label: templateLine(edge.connectionLabel, 200) })),
    groups: groups.map(group => ({
      title: templateLine(group.title, 120), color: group.color, x: group.x, y: group.y, width: group.width, height: group.height,
      members: group.members.filter(id => index.has(id)).map(id => index.get(id)),
    })),
    groupArrows: groupArrows.filter(edge => docIndex(edge.sourceId) && groupIndex.has(edge.groupId)
      && !groups[groupIndex.get(edge.groupId)].members.includes(edge.sourceId))
      .map(edge => ({ from: index.get(edge.sourceId), to: groupIndex.get(edge.groupId) })),
    steps: vocabulary.steps.map(item => ({ id: item.id, label: templateLine(item.label, 60), color: item.color })),
    arrows: vocabulary.arrows.map(item => ({ id: item.id, label: templateLine(item.label, 60) })),
  };
}

function applyCaseTemplate(item, template) {
  const { cards, groups, connections, groupArrows, steps, arrows } = template.structure;
  const custom = {};
  for (const [kind, list] of [["steps", steps], ["arrows", arrows]]) {
    custom[kind] = new Map(list.map(entry => [entry.id, { ...entry, id: createId() }]));
  }
  const word = (kind, key) => key.startsWith(DOC_CUSTOM_PREFIX) ? DOC_CUSTOM_PREFIX + custom[kind].get(key.slice(6)).id : key;
  const ids = cards.map(() => createId()), groupIds = groups.map(() => createId());
  item.modules = cards.map((card, i) => {
    const { title, type } = card;
    if (type === "todoCard") return { id: ids[i], type, values: { title, items: card.tasks.map(text => ({ text, done: false })), includeInReport: false }, autoText: false, narrative: "", images: [], attachments: [] };
    const module = createDocCard({ title, stepKind: word("steps", card.stepKind), arrowWording: word("arrows", card.arrowWording),
      ...(card.parent === null ? {} : { derivedFromId: ids[card.parent], relationType: "derived", connectionFromSide: card.fromSide, connectionToSide: card.toSide }) });
    module.id = ids[i];
    return module;
  });
  item.canvas.positions = Object.fromEntries(cards.map(({ x, y }, i) => [ids[i], { x, y }]));
  item.canvas.groups = groups.map((group, i) => ({ ...group, id: groupIds[i], members: group.members.map(member => ids[member]) }));
  item.canvas.connections = connections.map(edge => ({ id: createId(), sourceId: ids[edge.from], targetId: ids[edge.to],
    fromSide: edge.fromSide, toSide: edge.toSide, relationType: "derived", connectionLabel: edge.label, includeInReport: true }));
  item.canvas.groupArrows = groupArrows.map(edge => ({ id: createId(), sourceId: ids[edge.from], groupId: groupIds[edge.to] }));
  item.investigation.vocabulary = { steps: [...custom.steps.values()], arrows: [...custom.arrows.values()] };
  item.templateId = template.id;
}

const caseTemplatesFor = workspaceId => (profileStore.caseTemplates || []).filter(item => item.workspaceId === workspaceId);
const sameTemplateName = (left, right) => left.toLocaleLowerCase("de-DE") === right.toLocaleLowerCase("de-DE");
const caseTemplateSaveError = '<p class="hint" data-template-save-error role="alert" hidden></p>';

async function saveCaseTemplates(list) {
  const caseTemplates = ProfileStore.normalizeCaseTemplates(list, workspaceList());
  const next = { ...profileStore, caseTemplates };
  await persistProfiles(next);
  profileStore = { ...profileStore, caseTemplates };
}

async function saveCaseTemplatesInDialog(dialog, list, control) {
  if (dialog.hasAttribute("aria-busy")) return false;
  const message = dialog.querySelector("[data-template-save-error]");
  message.hidden = true;
  const controls = dialog.querySelectorAll("button:enabled, input:enabled, select:enabled");
  dialog.setAttribute("aria-busy", "true");
  controls.forEach(element => { element.disabled = true; });
  try {
    await saveCaseTemplates(list);
    return true;
  } catch (error) {
    message.textContent = errorText(error);
    message.hidden = false;
    return false;
  } finally {
    controls.forEach(element => { element.disabled = false; });
    dialog.removeAttribute("aria-busy");
    control.focus();
  }
}

function openSaveCaseTemplate() {
  if (projectIsDetached || !isDocumentationCase()) return;
  const structure = captureCaseTemplate({ ...project, canvas: { ...project.canvas, positions: { ...project.canvas.positions } } });
  const workspaceId = activeWorkspaceId;
  const titles = (items, key, label, limit) => items.map((item, i) => `<label class="field">${label} ${i + 1}<input name="${key}-${i}" value="${escapeHtml(item.title)}" maxlength="${limit}"></label>`).join("");
  const dialog = smallCanvasDialog("Als Vorlage speichern", `<p>Eigene Vorlagen · ${escapeHtml(workspaceById(workspaceId).name)}</p>
    <label class="field">Vorlagenname<input name="name" required maxlength="100"></label>
    ${titles(structure.groups, "group", "Gruppe", 120)}${titles(structure.cards, "card", "Kärtchen", 200)}${caseTemplateSaveError}`, data => {
    if (dialog.hasAttribute("aria-busy")) return false;
    const name = templateLine(data.get("name"), 100);
    if (!name || caseTemplatesFor(workspaceId).some(item => sameTemplateName(item.name, name))) {
      showToast("Bitte einen freien Vorlagennamen eingeben.");
      return false;
    }
    const template = { id: createId(), workspaceId, name, structure };
    for (const [items, key, limit] of [[structure.groups, "group", 120], [structure.cards, "card", 200]]) {
      items.forEach((item, i) => { item.title = templateLine(data.get(`${key}-${i}`), limit); });
    }
    const submit = dialog.querySelector('[type="submit"]');
    void saveCaseTemplatesInDialog(dialog, [...(profileStore.caseTemplates || []), template], submit).then(saved => {
      if (saved) { dialog.close(); showToast("Vorlage gespeichert"); }
    });
    return false;
  });
  dialog.classList.add("case-template-dialog");
  dialog.addEventListener("cancel", event => {
    if (dialog.hasAttribute("aria-busy")) event.preventDefault();
  });
}

// Removes one card from a template structure and renumbers every index that
// points behind it (parents, arrows, group members, group arrows).
function removeTemplateCard(structure, removed) {
  const shift = i => i > removed ? i - 1 : i;
  return {
    ...structure,
    cards: structure.cards.filter((_, i) => i !== removed).map(card => card.parent === removed
      ? { ...card, parent: null, fromSide: "", toSide: "" }
      : { ...card, parent: card.parent === null ? null : shift(card.parent) }),
    connections: structure.connections.filter(edge => edge.from !== removed && edge.to !== removed)
      .map(edge => ({ ...edge, from: shift(edge.from), to: shift(edge.to) })),
    groups: structure.groups.map(group => ({ ...group, members: group.members.filter(member => member !== removed).map(shift) })),
    groupArrows: structure.groupArrows.filter(edge => edge.from !== removed).map(edge => ({ ...edge, from: shift(edge.from) })),
  };
}

function templateCardColor(structure, card) {
  if (card.type !== "docCard") return "";
  const key = card.stepKind || "";
  return key.startsWith(DOC_CUSTOM_PREFIX) ? structure.steps.find(item => item.id === key.slice(DOC_CUSTOM_PREFIX.length))?.color || ""
    : DOC_STEP_COLORS[key] || "";
}

// Reading order of the cards in the preview and the list: top to bottom, then left to right.
const templateCardOrder = structure => structure.cards.map((card, i) => i).sort((a, b) =>
  structure.cards[a].y - structure.cards[b].y || structure.cards[a].x - structure.cards[b].x || a - b);

// A simplified, read-only drawing of the stored arrangement: numbered boxes,
// groups and arrows. Numbers match the editable list below it.
function caseTemplatePreview(structure) {
  const order = templateCardOrder(structure), number = new Map(order.map((index, i) => [index, i + 1]));
  const box = card => ({ x: card.x, y: card.y, w: card.type === "todoCard" ? 340 : 270,
    h: card.type === "todoCard" ? 150 : 140 });
  const boxes = structure.cards.map(box);
  const groupBoxes = structure.groups.map(group => ({ x: group.x, y: group.y, w: group.width, h: group.height }));
  const areas = [...boxes, ...groupBoxes];
  if (!areas.length) return '<p class="hint">Diese Vorlage enthält keine Kärtchen.</p>';
  const left = Math.min(...areas.map(a => a.x)) - 40, top = Math.min(...areas.map(a => a.y)) - 80;
  const width = Math.max(...areas.map(a => a.x + a.w)) - left + 40, height = Math.max(...areas.map(a => a.y + a.h)) - top + 40;
  const span = Math.max(width, height), font = Math.min(34, Math.max(22, span / 55)), badge = font * 1.25;
  const center = b => [b.x + b.w / 2, b.y + b.h / 2];
  const borderOffset = (box, dx, dy) => 1 / Math.max(Math.abs(dx) / (box.w / 2), Math.abs(dy) / (box.h / 2));
  const line = (source, target, targetIsGroup = false) => {
    const [sx, sy] = center(source), [tx, ty] = center(target);
    const dx = tx - sx, dy = ty - sy;
    if (!dx && !dy) return "";
    const start = borderOffset(source, dx, dy), targetOffset = borderOffset(target, dx, dy);
    // Inside a group, point towards its opposite edge. Opaque, overlapping cards leave no visible span.
    const end = targetIsGroup && targetOffset >= 1 ? 1 + targetOffset : 1 - targetOffset;
    if (end <= start) return "";
    return `<line x1="${sx + dx * start}" y1="${sy + dy * start}" x2="${sx + dx * end}" y2="${sy + dy * end}" marker-end="url(#templatePreviewArrow)"/>`;
  };
  const groups = structure.groups.map(group => `<g class="template-preview-group" style="--group-color:${escapeHtml(group.color)}">
    <rect x="${group.x}" y="${group.y}" width="${group.width}" height="${group.height}" rx="24"/>
    ${group.title ? `<text x="${group.x + 12}" y="${group.y - 12}" font-size="${font}">${escapeHtml(group.title)}</text>` : ""}</g>`).join("");
  const edges = [
    ...structure.cards.map((card, i) => card.parent === null ? "" : line(boxes[card.parent], boxes[i])),
    ...structure.connections.map(edge => line(boxes[edge.from], boxes[edge.to])),
    ...structure.groupArrows.map(edge => line(boxes[edge.from], groupBoxes[edge.to], true)),
  ].join("");
  // Up to two lines of title below the number; longer titles end with an ellipsis.
  const wrap = (text, chars) => {
    const lines = [""];
    for (const word of text.split(/\s+/u)) {
      const last = lines.length - 1, joined = lines[last] ? `${lines[last]} ${word}` : word;
      if (joined.length <= chars) lines[last] = joined;
      else if (lines.length < 2 && lines[last]) lines.push(word);
      else { lines[last] = joined; break; }
    }
    return lines.map(line => line.length > chars ? `${line.slice(0, chars - 1)}…` : line);
  };
  const cards = structure.cards.map((card, i) => {
    const b = boxes[i], color = templateCardColor(structure, card), chars = Math.max(6, Math.floor((b.w - 32) / (font * 0.56)));
    const title = card.title || (card.type === "todoCard" ? "Checkliste" : "Ohne Titel");
    const lines = wrap(title, chars), textTop = b.y + badge * 1.7 + font * 0.7;
    return `<g class="template-preview-card ${card.type === "todoCard" ? "is-checklist" : ""}" ${color ? `style="--card-color:${escapeHtml(color)}"` : ""}>
      <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="14"/>
      <circle cx="${b.x + 16 + badge * 0.62}" cy="${b.y + 12 + badge * 0.62}" r="${badge * 0.62}"/>
      <text class="template-preview-number" x="${b.x + 16 + badge * 0.62}" y="${b.y + 12 + badge * 0.62}" font-size="${badge * 0.7}">${number.get(i)}</text>
      ${card.type === "todoCard" ? `<text x="${b.x + 24 + badge * 1.3}" y="${b.y + 12 + badge * 0.62}" font-size="${font * 0.85}">☑ ${card.tasks.length} ${card.tasks.length === 1 ? "Aufgabe" : "Aufgaben"}</text>` : ""}
      ${lines.map((line, l) => `<text x="${b.x + 16}" y="${textTop + l * font * 1.2}" font-size="${font}">${escapeHtml(line)}</text>`).join("")}</g>`;
  }).join("");
  return `<svg class="template-preview-svg" viewBox="${left} ${top} ${width} ${height}" role="img" aria-label="Vereinfachte Übersicht der Vorlage">
    <defs><marker id="templatePreviewArrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z"/></marker></defs>
    ${groups}<g class="template-preview-edges">${edges}</g>${cards}</svg>`;
}

function caseTemplateEditor(structure) {
  const order = templateCardOrder(structure);
  const steps = [...InvestigationReport.STEP_KINDS, ...structure.steps.map(item => [DOC_CUSTOM_PREFIX + item.id, item.label])];
  const cards = order.map((index, i) => {
    const card = structure.cards[index], n = i + 1, color = templateCardColor(structure, card);
    const isTodo = card.type === "todoCard";
    return `<li class="case-template-card" data-template-card="${index}">
      <span class="case-template-number ${isTodo ? "is-checklist" : ""}" ${color ? `style="--card-color:${escapeHtml(color)}"` : ""} aria-hidden="true">${n}</span>
      <div class="case-template-card-fields">
        <input data-card-title value="${escapeHtml(card.title)}" maxlength="200" placeholder="${isTodo ? "Checkliste" : "Titel"}" aria-label="${isTodo ? "Titel der Checkliste" : "Titel von Kärtchen"} ${n}">
        ${isTodo ? `<ul class="case-template-tasks">${card.tasks.map((task, t) => `<li><span aria-hidden="true">☐</span><input data-task="${t}" value="${escapeHtml(task)}" maxlength="500" aria-label="Aufgabe ${t + 1} in Checkliste ${n}"><button type="button" class="button secondary small" data-task-remove="${t}" aria-label="Aufgabe ${t + 1} entfernen">✕</button></li>`).join("")}</ul>
          <button type="button" class="button secondary small" data-task-add ${card.tasks.length >= 200 ? "disabled" : ""}>+ Aufgabe</button>`
        : `<select data-card-step aria-label="Art von Kärtchen ${n}">${steps.map(([key, label]) => `<option value="${escapeHtml(key)}" ${key === card.stepKind ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}</select>`}
      </div>
      <button type="button" class="button danger small" data-card-remove aria-label="${isTodo ? "Checkliste" : "Kärtchen"} ${n} entfernen">Entfernen</button></li>`;
  }).join("");
  const groups = structure.groups.map((group, i) => `<label class="field">Gruppe ${i + 1}<input data-group-title="${i}" value="${escapeHtml(group.title)}" maxlength="120"></label>`).join("");
  return `<div class="case-template-editor">
    <figure class="case-template-preview" data-template-preview>${caseTemplatePreview(structure)}</figure>
    <p class="hint">Vereinfachte Ansicht. Die Anordnung und die Pfeile bleiben wie gespeichert; Titel, Art und Aufgaben änderst du hier.</p>
    ${structure.cards.length ? `<ol class="case-template-cards">${cards}</ol>` : ""}
    ${groups ? `<div class="case-template-groups">${groups}</div>` : ""}
    <div class="case-template-editor-actions">
      <button type="button" class="button primary small" data-template-save>Änderungen speichern</button>
      <button type="button" class="button secondary small" data-template-discard>Verwerfen</button>
    </div></div>`;
}

function openCaseTemplates(workspaceId) {
  let armed = "", editing = null, closeArmed = false;
  const dirty = () => {
    if (!editing) return false;
    const stored = caseTemplatesFor(workspaceId).find(item => item.id === editing.id);
    return Boolean(stored) && JSON.stringify(stored.structure) !== JSON.stringify(editing.draft);
  };
  const dialog = smallCanvasDialog("Eigene Vorlagen", `<div data-template-list></div>${caseTemplateSaveError}`, () => {
    if (dialog.hasAttribute("aria-busy")) return false;
    if (!dirty() || closeArmed) return true;
    closeArmed = true;
    submit.textContent = "Ohne Speichern schließen?";
    showToast("Die Änderungen an der Vorlage sind noch nicht gespeichert.");
    return false;
  });
  dialog.classList.add("case-template-dialog");
  const submit = dialog.querySelector('[type="submit"]');
  submit.textContent = "Schließen";
  dialog.querySelector("[data-dialog-cancel]").hidden = true;
  dialog.addEventListener("cancel", event => {
    if (dialog.hasAttribute("aria-busy")) { event.preventDefault(); return; }
    if (!dirty() || closeArmed) return;
    event.preventDefault();
    closeArmed = true;
    submit.textContent = "Ohne Speichern schließen?";
    showToast("Die Änderungen an der Vorlage sind noch nicht gespeichert.");
  });
  const list = dialog.querySelector("[data-template-list]");
  const disarmClose = () => { if (closeArmed) { closeArmed = false; submit.textContent = "Schließen"; } };
  const change = async (next, control, after = () => {}, focus = "") => {
    if (!await saveCaseTemplatesInDialog(dialog, next, control)) return;
    armed = "";
    after();
    render(focus);
  };
  const bindEditor = (row, focus = "") => {
    const editor = row.querySelector(".case-template-editor");
    const draft = () => editing.draft;
    const refreshPreview = () => { editor.querySelector("[data-template-preview]").innerHTML = caseTemplatePreview(draft()); disarmClose(); };
    const rerender = selector => {
      editor.outerHTML = caseTemplateEditor(draft());
      bindEditor(row, selector);
      disarmClose();
    };
    for (const item of editor.querySelectorAll("[data-template-card]")) {
      const index = Number(item.dataset.templateCard), card = draft().cards[index];
      item.querySelector("[data-card-title]").oninput = event => { card.title = event.target.value; refreshPreview(); };
      const step = item.querySelector("[data-card-step]");
      if (step) step.onchange = event => {
        card.stepKind = event.target.value;
        item.querySelector(".case-template-number").style.setProperty("--card-color", templateCardColor(draft(), card) || "");
        refreshPreview();
      };
      item.querySelectorAll("[data-task]").forEach(input => {
        input.oninput = event => { card.tasks[Number(input.dataset.task)] = event.target.value; disarmClose(); };
      });
      item.querySelectorAll("[data-task-remove]").forEach(button => {
        button.onclick = () => {
          const t = Number(button.dataset.taskRemove);
          card.tasks.splice(t, 1);
          rerender(card.tasks.length ? `[data-template-card="${index}"] [data-task="${Math.min(t, card.tasks.length - 1)}"]` : `[data-template-card="${index}"] [data-task-add]`);
        };
      });
      const add = item.querySelector("[data-task-add]");
      if (add) add.onclick = () => { card.tasks.push(""); rerender(`[data-template-card="${index}"] [data-task="${card.tasks.length - 1}"]`); };
      item.querySelector("[data-card-remove]").onclick = () => {
        editing.draft = removeTemplateCard(draft(), index);
        rerender(".case-template-cards [data-card-title]");
      };
    }
    editor.querySelectorAll("[data-group-title]").forEach(input => {
      input.oninput = event => { draft().groups[Number(input.dataset.groupTitle)].title = event.target.value; refreshPreview(); };
    });
    editor.querySelector("[data-template-discard]").onclick = () => {
      const stored = caseTemplatesFor(workspaceId).find(item => item.id === editing.id);
      editing.draft = structuredClone(stored.structure);
      rerender("[data-template-save]");
    };
    editor.querySelector("[data-template-save]").onclick = async event => {
      const control = event.currentTarget;
      const structure = structuredClone(draft());
      for (const card of structure.cards) {
        card.title = templateLine(card.title, 200);
        card.tasks = card.tasks.map(task => templateLine(task, 500)).filter(Boolean);
      }
      for (const group of structure.groups) group.title = templateLine(group.title, 120);
      const { id } = editing;
      await change(profileStore.caseTemplates.map(item => item.id === id ? { ...item, structure } : item), control, () => {
        editing.draft = structuredClone(caseTemplatesFor(workspaceId).find(item => item.id === id).structure);
        disarmClose();
        showToast("Vorlage gespeichert");
      }, `[data-template-row="${CSS.escape(id)}"] [data-template-save]`);
    };
    if (focus) row.closest("[data-template-list]").querySelector(focus)?.focus();
  };
  const render = (focus = "") => {
    const templates = caseTemplatesFor(workspaceId);
    // One quiet row per template: name field with its size below, actions beside it.
    const size = item => [`${item.structure.cards.filter(card => card.type === "docCard").length} Kärtchen`,
      item.structure.groups.length ? `${item.structure.groups.length} ${item.structure.groups.length === 1 ? "Gruppe" : "Gruppen"}` : "",
      item.structure.cards.some(card => card.type === "todoCard") ? "mit Checkliste" : ""].filter(Boolean).join(" · ");
    list.innerHTML = templates.length ? templates.map(item => `<div class="case-template-row" data-template-row="${escapeHtml(item.id)}">
      <label class="case-template-name"><span>Vorlagenname</span><input value="${escapeHtml(item.name)}" maxlength="100"><small>${escapeHtml(size(item))}</small></label>
      <div class="case-template-actions">
        <button type="button" class="button secondary small" data-template-edit aria-expanded="${editing?.id === item.id}">${editing?.id === item.id ? "Einklappen" : "Bearbeiten"}</button>
        <button type="button" class="button secondary small" data-template-rename>Umbenennen</button>
        <button type="button" class="button danger small ${armed === item.id ? "delete-armed" : ""}" data-template-remove>${armed === item.id ? "Wirklich löschen?" : "Löschen"}</button>
      </div>${editing?.id === item.id ? caseTemplateEditor(editing.draft) : ""}</div>`).join("") : '<p class="hint">Noch keine Vorlagen. Eine Vorlage legst du in einem Dokumentationsvorgang über Mehr → „Als Vorlage speichern …“ an.</p>';
    for (const row of list.querySelectorAll("[data-template-row]")) {
      const id = row.dataset.templateRow;
      row.querySelector("[data-template-edit]").onclick = () => {
        if (editing?.id === id) {
          if (dirty() && !row.querySelector("[data-template-edit]").classList.contains("delete-armed")) {
            const button = row.querySelector("[data-template-edit]");
            button.classList.add("delete-armed");
            button.textContent = "Änderungen verwerfen?";
            return;
          }
          editing = null;
        } else {
          if (dirty()) return showToast("Bitte zuerst die offenen Änderungen speichern oder verwerfen.");
          editing = { id, draft: structuredClone(templates.find(item => item.id === id).structure) };
        }
        disarmClose();
        render(`[data-template-row="${CSS.escape(id)}"] [data-template-edit]`);
      };
      if (editing?.id === id) bindEditor(row);
      row.querySelector("[data-template-rename]").onclick = event => {
        const name = templateLine(row.querySelector("input").value, 100);
        if (!name || templates.some(item => item.id !== id && sameTemplateName(item.name, name))) return showToast("Bitte einen freien Vorlagennamen eingeben.");
        change(profileStore.caseTemplates.map(item => item.id === id ? { ...item, name } : item), event.currentTarget);
      };
      row.querySelector("[data-template-remove]").onclick = event => {
        if (armed !== id) { armed = id; render(); list.querySelector(`[data-template-row="${CSS.escape(id)}"] [data-template-remove]`).focus(); return; }
        change(profileStore.caseTemplates.filter(item => item.id !== id), event.currentTarget, () => { if (editing?.id === id) editing = null; });
      };
    }
    if (focus) list.querySelector(focus)?.focus();
  };
  render();
}
