// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Personal tasks are part of the workspace catalog. Only the panel visibility is a device preference.
const WORKSPACE_DESK_VISIBILITY_KEY = "traceline.workspace-desk.visibility.v1";
let workspaceDeskWide;
const workspaceNoteDrafts = new Map();
const workspaceTaskDrafts = new Map();
let workspaceDeskUndo = null;
let workspaceDeskUndoTimer;

const deskFor = workspace => workspace.desk || { tasks: [], notes: [] };
const WORKSPACE_DESK_NOTE_LIMIT = 200;

function workspaceDeskVisibility() {
  try { return JSON.parse(localStorage.getItem(WORKSPACE_DESK_VISIBILITY_KEY)) || {}; }
  catch { return {}; }
}

function toggleWorkspaceDesk() {
  const { workspaceDeskToggle: toggle, workspaceDesk: panel } = elements;
  const visible = panel.hidden;
  try {
    localStorage.setItem(WORKSPACE_DESK_VISIBILITY_KEY, JSON.stringify({ ...workspaceDeskVisibility(), [activeWorkspaceId]: visible }));
  } catch { /* The in-memory choice still applies on this device. */ }
  toggle.dataset.visible = String(visible);
  toggle.dataset.workspaceId = activeWorkspaceId;
  renderWorkspaceDesk();
  if (visible && !workspaceDeskWide.matches) panel.querySelector("h2")?.focus();
  else toggle.focus({ preventScroll: true });
}

function workspaceDeskDateLabel(date) {
  if (!date) return "";
  const day = new Date(`${date}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  if (+day === +today) return "Heute";
  if (+day === +tomorrow) return "Morgen";
  return day.toLocaleDateString("de-DE");
}

function workspaceDeskCases(workspace) {
  return caseStore.cases.filter(item => caseWorkspaceId(item) === workspace.id && ProfileStore.validWorkspaceId(item.id));
}

function workspaceDeskTaskList(tasks, cases, editable) {
  if (!tasks.length) return '<p class="hint">Noch keine Aufgaben.</p>';
  const row = task => {
    const text = escapeHtml(task.text);
    const id = escapeHtml(task.id);
    const item = cases.find(entry => entry.id === task.caseId);
    const date = workspaceDeskDateLabel(task.dueDate);
    return `<li class="workspace-desk-task${task.done ? " is-done" : ""}">
      <label class="workspace-desk-check"><input type="checkbox" data-desk-check="${id}" ${task.done ? "checked" : ""} ${editable ? "" : "disabled"}>
        <span>${text}</span></label>
      ${date || task.caseId ? `<div class="workspace-desk-meta">
        ${date ? `<time datetime="${task.dueDate}">${date}</time>` : ""}
        ${item ? `<button type="button" class="workspace-desk-link" data-desk-case="${escapeHtml(item.id)}">${escapeHtml(caseDisplayTitle(item))}</button>`
          : task.caseId ? "<span>Vorgang nicht verfügbar</span>" : ""}
      </div>` : ""}
      ${editable ? `<details class="workspace-desk-actions"><summary aria-label="Optionen für ${text}">⋯</summary>
        <div><button type="button" class="button secondary small" data-desk-edit="${id}">Bearbeiten</button>
        <button type="button" class="button danger small" data-desk-delete="${id}">Löschen</button></div>
      </details>` : ""}
    </li>`;
  };
  return `<ul class="workspace-desk-tasks">${tasks.map(row).join("")}</ul>`;
}

function workspaceDeskNoteTime(note) {
  const at = note.updatedAt || note.createdAt;
  if (!at) return "Frühere Notiz";
  const label = new Date(at).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
  return note.updatedAt ? `${label} · bearbeitet` : label;
}

// Saved notes are sections like the blocks of a documentation card: newest last.
function workspaceDeskNoteList(notes, editable) {
  if (!notes.length) return "";
  return `<ul class="workspace-desk-notes">${notes.map((note, index) => {
    const id = escapeHtml(note.id);
    const time = escapeHtml(workspaceDeskNoteTime(note));
    return `<li class="workspace-desk-note-entry" data-note-tone="${index % 2}">
      <header>${note.createdAt ? `<time datetime="${escapeHtml(note.updatedAt || note.createdAt)}">${time}</time>` : `<span>${time}</span>`}</header>
      <p>${escapeHtml(note.text)}</p>
      ${editable ? `<details class="workspace-desk-actions"><summary aria-label="Optionen für Notiz ${time}">⋯</summary>
        <div><button type="button" class="button secondary small" data-desk-note-edit="${id}">Bearbeiten</button>
        <button type="button" class="button danger small" data-desk-note-delete="${id}">Löschen</button></div>
      </details>` : ""}
    </li>`;
  }).join("")}</ul>`;
}

function renderWorkspaceDesk() {
  const { workspaceDesk: panel, workspaceDeskToggle: toggle } = elements;
  const workspace = activeWorkspace();
  const editable = workspace.kind === "person";
  const saved = workspace.savedDesks || [];
  toggle.hidden = elements.caseDashboard.hidden || (!editable && !saved.length);
  const savedPreference = workspaceDeskVisibility()[workspace.id];
  const defaultVisibility = typeof savedPreference === "boolean" ? savedPreference : workspaceDeskWide?.matches ?? true;
  const preference = toggle.dataset.workspaceId === workspace.id ? toggle.dataset.visible === "true" : defaultVisibility;
  panel.hidden = toggle.hidden || !preference;
  toggle.setAttribute("aria-expanded", String(!panel.hidden));
  const desk = deskFor(workspace);
  const openCount = desk.tasks.filter(task => !task.done).length;
  toggle.textContent = editable ? `Meine Aufgaben${openCount ? ` · ${openCount} offen` : ""}` : "Gesicherte Aufgaben";
  if (panel.hidden) return;
  const cases = workspaceDeskCases(workspace);
  const undo = workspaceDeskUndo?.workspaceId === workspace.id ? workspaceDeskUndo : null;
  const heading = editable ? "Meine Aufgaben" : "Gesicherte Aufgaben";
  panel.innerHTML = `<header class="workspace-desk-heading">
    <div><h2 id="workspaceDeskTitle" tabindex="-1">${heading}</h2><p>${escapeHtml(workspace.name)}</p></div>
    ${editable ? `<span class="counter">${openCount} offen</span>` : ""}
    <button type="button" class="panel-close-button" data-desk-close aria-label="Aufgabenleiste ausblenden" title="Aufgabenleiste ausblenden">×</button>
  </header>
  ${undo ? `<div class="workspace-desk-undo"><span>${undo.message}</span><button type="button" class="button secondary small" data-desk-undo>Rückgängig</button></div>` : ""}
  ${editable ? `${workspaceDeskTaskList(desk.tasks, cases, true)}
    <form class="workspace-desk-add" data-desk-add>
      <input type="text" name="task" maxlength="300" required aria-label="Neue Aufgabe" placeholder="Aufgabe hinzufügen …">
      <button type="submit" class="button primary" aria-label="Aufgabe hinzufügen">＋</button>
    </form>
    <section class="workspace-desk-note" aria-labelledby="workspaceDeskNotesTitle">
      <h3 id="workspaceDeskNotesTitle">Notizen</h3>
      ${workspaceDeskNoteList(desk.notes, true)}
      <form class="workspace-desk-note-form" data-desk-note-form>
        <textarea id="workspaceDeskNote" data-desk-note maxlength="4000" rows="3" aria-label="Neue Notiz" placeholder="Kurze Notiz für den Arbeitsbereich …"></textarea>
        <div class="workspace-desk-note-actions">
          <button type="submit" class="button secondary small" data-desk-save-note>Notiz hinzufügen</button>
        </div>
      </form>
    </section>`
    : saved.map((entry, index) => `<details class="workspace-desk-saved" data-desk-saved="${index}">
      <summary>${escapeHtml(entry.name)}</summary><div data-desk-saved-content></div></details>`).join("")}`;
  if (editable) {
    panel.querySelector("[data-desk-add] [name=task]").value = workspaceTaskDrafts.get(workspace.id) ?? "";
    const textarea = panel.querySelector("[data-desk-note]");
    textarea.value = workspaceNoteDrafts.get(workspace.id) ?? "";
    syncWorkspaceNoteActions(textarea);
  }
}

function syncWorkspaceNoteActions(textarea) {
  textarea.form.querySelector("[data-desk-save-note]").disabled = !textarea.value.trim();
}

async function saveWorkspaceDesk(workspaceId, desk) {
  if (workspaceActionBusy() || workspaceById(workspaceId).kind !== "person") {
    throw new Error("Arbeitsaufgaben können gerade nicht gespeichert werden.");
  }
  const normalized = ProfileStore.normalizeWorkspaceDesk(desk);
  const next = { ...profileStore, workspaces: workspaceList().map(item => item.id === workspaceId
    ? { ...item, desk: normalized } : item) };
  const wasInert = document.body.inert;
  document.body.inert = true;
  try {
    await persistProfiles(next);
    profileStore = next;
  } finally { document.body.inert = wasInert; }
}

function clearWorkspaceDeskUndo() {
  clearTimeout(workspaceDeskUndoTimer);
  workspaceDeskUndo = null;
}

async function changeWorkspaceDesk(workspace, desk, { undo, focus } = {}) {
  try {
    await saveWorkspaceDesk(workspace.id, desk);
    if (undo) {
      clearWorkspaceDeskUndo();
      workspaceDeskUndo = { ...undo, workspaceId: workspace.id };
      workspaceDeskUndoTimer = setTimeout(() => {
        clearWorkspaceDeskUndo();
        const undoRow = elements.workspaceDesk.querySelector(".workspace-desk-undo");
        if (undoRow?.contains(document.activeElement)) elements.workspaceDesk.querySelector("[name=task]")?.focus();
        undoRow?.remove();
      }, 10000);
    }
    renderWorkspaceDesk();
    if (focus) elements.workspaceDesk.querySelector(focus)?.focus({ preventScroll: true });
    return true;
  } catch (error) {
    showToast(errorText(error));
    renderWorkspaceDesk();
    return false;
  }
}

function editWorkspaceDeskTask(workspace, task) {
  const cases = workspaceDeskCases(workspace);
  const dialog = smallCanvasDialog("Aufgabe bearbeiten", `
    <label class="field">Aufgabe<input name="task" maxlength="300" required value="${escapeHtml(task.text)}"></label>
    <label class="field">Fällig am<input type="date" name="dueDate" min="0001-01-01" max="9999-12-31" value="${task.dueDate}"></label>
    <label class="field">Vorgang<select name="caseId"><option value="">Ohne Vorgang</option>
      ${cases.map(item => `<option value="${escapeHtml(item.id)}"${task.caseId === item.id ? " selected" : ""}>${escapeHtml(caseDisplayTitle(item))}</option>`).join("")}
      ${task.caseId && !cases.some(item => item.id === task.caseId) ? `<option value="${escapeHtml(task.caseId)}" selected>Vorgang nicht verfügbar</option>` : ""}
    </select></label>`, data => {
    const text = String(data.get("task")).trim();
    if (!text) { showToast("Bitte eine Aufgabe eingeben."); return false; }
    const desk = deskFor(activeWorkspace());
    const next = { ...task, text, dueDate: String(data.get("dueDate")), caseId: String(data.get("caseId")) };
    const submit = dialog.querySelector('[type="submit"]');
    submit.disabled = true;
    void changeWorkspaceDesk(workspace, { ...desk, tasks: desk.tasks.map(item => item.id === task.id ? next : item) })
      .then(saved => { if (saved) dialog.close(); })
      .finally(() => { submit.disabled = false; });
    return false;
  });
  dialog.setAttribute("aria-labelledby", "workspaceDeskEditTitle");
  dialog.querySelector("h2").id = "workspaceDeskEditTitle";
  dialog.addEventListener("cancel", event => {
    if (dialog.querySelector('[type="submit"]').disabled) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    elements.workspaceDesk.querySelector(`[data-desk-check="${CSS.escape(task.id)}"]`)?.focus({ preventScroll: true });
  });
}

function editWorkspaceDeskNote(workspace, note) {
  const dialog = smallCanvasDialog("Notiz bearbeiten", `
    <label class="field">Notiz<textarea name="text" maxlength="4000" rows="6" required></textarea></label>`, data => {
    const text = String(data.get("text"));
    if (!text.trim()) { showToast("Bitte eine Notiz eingeben oder die Notiz löschen."); return false; }
    if (text === note.text) return true;
    const desk = deskFor(activeWorkspace());
    const next = { ...note, text, updatedAt: new Date().toISOString() };
    const submit = dialog.querySelector('[type="submit"]');
    const cancel = dialog.querySelector("[data-dialog-cancel]");
    const textarea = dialog.querySelector("textarea");
    submit.disabled = true;
    cancel.disabled = true;
    textarea.readOnly = true;
    void changeWorkspaceDesk(workspace, { ...desk, notes: desk.notes.map(item => item.id === note.id ? next : item) })
      .then(saved => { if (saved) dialog.close(); })
      .finally(() => {
        submit.disabled = false;
        cancel.disabled = false;
        textarea.readOnly = false;
        if (dialog.open) textarea.focus();
      });
    return false;
  });
  // Set as value: markup would drop a leading line break.
  dialog.querySelector("textarea").value = note.text;
  dialog.classList.add("workspace-desk-note-dialog");
  dialog.setAttribute("aria-labelledby", "workspaceDeskNoteEditTitle");
  dialog.querySelector("h2").id = "workspaceDeskNoteEditTitle";
  dialog.addEventListener("cancel", event => {
    if (dialog.querySelector('[type="submit"]').disabled) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    elements.workspaceDesk.querySelector(`[data-desk-note-edit="${CSS.escape(note.id)}"]`)?.closest("li")?.querySelector("summary")?.focus({ preventScroll: true });
  });
}

function bindWorkspaceDesk() {
  const { workspaceDesk: panel, workspaceDeskToggle: toggle } = elements;
  workspaceDeskWide = window.matchMedia("(min-width: 1080px)");
  toggle.addEventListener("click", toggleWorkspaceDesk);
  workspaceDeskWide.addEventListener("change", renderWorkspaceDesk);
  // The ⋯ menus behave like the top "Mehr" menu: a click elsewhere or Escape closes them,
  // and at most one is open.
  const closeDeskMenus = except => panel.querySelectorAll(".workspace-desk-actions[open]")
    .forEach(menu => { if (menu !== except) menu.removeAttribute("open"); });
  document.addEventListener("pointerdown", event => closeDeskMenus(event.target.closest?.(".workspace-desk-actions")));
  panel.addEventListener("toggle", event => {
    if (event.target.matches(".workspace-desk-actions") && event.target.open) closeDeskMenus(event.target);
  }, true);
  panel.addEventListener("keydown", event => {
    const menu = event.target.closest(".workspace-desk-actions[open]");
    if (event.key !== "Escape" || !menu) return;
    event.preventDefault();
    event.stopPropagation();
    menu.removeAttribute("open");
    menu.querySelector("summary").focus({ preventScroll: true });
  });
  panel.addEventListener("toggle", event => {
    const section = event.target;
    if (!section.matches("[data-desk-saved]")) return;
    const workspace = activeWorkspace();
    const desk = workspace.savedDesks?.[Number(section.dataset.deskSaved)]?.desk;
    section.querySelector("[data-desk-saved-content]").innerHTML = section.open && desk
      ? workspaceDeskTaskList(desk.tasks, workspaceDeskCases(workspace), false)
        + (desk.notes.length ? `<h3>Notizen</h3>${workspaceDeskNoteList(desk.notes, false)}` : "")
      : "";
  }, true);
  panel.addEventListener("input", event => {
    if (event.target.matches("[data-desk-add] [name=task]")) {
      if (event.target.value) workspaceTaskDrafts.set(activeWorkspaceId, event.target.value);
      else workspaceTaskDrafts.delete(activeWorkspaceId);
      return;
    }
    if (!event.target.matches("[data-desk-note]")) return;
    workspaceNoteDrafts.set(activeWorkspaceId, event.target.value);
    syncWorkspaceNoteActions(event.target);
  });
  panel.addEventListener("submit", event => {
    event.preventDefault();
    const workspace = activeWorkspace();
    const desk = deskFor(workspace);
    if (event.target.matches("[data-desk-add]")) {
      const text = new FormData(event.target).get("task").trim();
      if (!text) return;
      const task = { id: createId(), text, done: false, dueDate: "", caseId: "" };
      workspaceTaskDrafts.delete(workspace.id);
      void changeWorkspaceDesk(workspace, { ...desk, tasks: [...desk.tasks, task] }, { focus: "[name=task]" })
        .then(saved => {
          if (saved || workspaceTaskDrafts.has(workspace.id)) return;
          workspaceTaskDrafts.set(workspace.id, text);
          if (workspace.id === activeWorkspaceId) {
            renderWorkspaceDesk();
            panel.querySelector("[name=task]")?.focus();
          }
        });
    } else {
      const text = event.target.querySelector("[data-desk-note]").value;
      if (!text.trim()) return;
      if (desk.notes.length >= WORKSPACE_DESK_NOTE_LIMIT) {
        showToast(`Höchstens ${WORKSPACE_DESK_NOTE_LIMIT} Notizen je Arbeitsbereich. Bitte ältere Notizen löschen.`);
        return;
      }
      const note = { id: createId(), text, createdAt: new Date().toISOString(), updatedAt: "" };
      workspaceNoteDrafts.delete(workspace.id);
      void changeWorkspaceDesk(workspace, { ...desk, notes: [...desk.notes, note] }, { focus: "[data-desk-note]" })
        .then(saved => { if (!saved) { workspaceNoteDrafts.set(workspace.id, text); renderWorkspaceDesk(); } });
    }
  });
  panel.addEventListener("change", event => {
    if (!("deskCheck" in event.target.dataset)) return;
    const workspace = activeWorkspace();
    const desk = deskFor(workspace);
    const id = event.target.dataset.deskCheck;
    const tasks = desk.tasks.map(task => task.id === id ? { ...task, done: event.target.checked } : task);
    void changeWorkspaceDesk(workspace, { ...desk, tasks }, { focus: `[data-desk-check="${CSS.escape(id)}"]` });
  });
  panel.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    button.closest(".workspace-desk-actions")?.removeAttribute("open");
    const { dataset } = button;
    const workspace = activeWorkspace();
    const desk = deskFor(workspace);
    if ("deskClose" in dataset) toggleWorkspaceDesk();
    else if ("deskCase" in dataset) void openCase(dataset.deskCase);
    else if ("deskUndo" in dataset && workspaceDeskUndo?.workspaceId === workspace.id) {
      const undo = workspaceDeskUndo;
      void changeWorkspaceDesk(workspace, undo.restore(desk), { focus: undo.focus }).then(saved => {
        if (!saved || workspaceDeskUndo !== undo) return;
        clearWorkspaceDeskUndo();
        panel.querySelector(".workspace-desk-undo")?.remove();
      });
    } else if ("deskNoteDelete" in dataset) {
      const index = desk.notes.findIndex(note => note.id === dataset.deskNoteDelete);
      if (index < 0) return;
      const note = desk.notes[index];
      void changeWorkspaceDesk(workspace, { ...desk, notes: desk.notes.filter(item => item.id !== note.id) }, {
        focus: "[data-desk-undo]", undo: { message: "Notiz gelöscht.", focus: "[data-desk-note]",
          restore: current => current.notes.some(item => item.id === note.id) ? current
            : { ...current, notes: [...current.notes.slice(0, index), note, ...current.notes.slice(index)] } },
      });
    } else if ("deskNoteEdit" in dataset) {
      const note = desk.notes.find(item => item.id === dataset.deskNoteEdit);
      if (note) editWorkspaceDeskNote(workspace, note);
    } else if ("deskDelete" in dataset) {
      const index = desk.tasks.findIndex(task => task.id === dataset.deskDelete);
      if (index < 0) return;
      const task = desk.tasks[index];
      void changeWorkspaceDesk(workspace, { ...desk, tasks: desk.tasks.filter(item => item.id !== task.id) }, {
        focus: "[data-desk-undo]", undo: { message: "Aufgabe gelöscht.", focus: `[data-desk-check="${CSS.escape(task.id)}"]`,
          restore: current => ({ ...current, tasks: [...current.tasks.slice(0, index), task, ...current.tasks.slice(index)] }) },
      });
    } else if ("deskEdit" in dataset) {
      const task = desk.tasks.find(item => item.id === dataset.deskEdit);
      if (task) editWorkspaceDeskTask(workspace, task);
    }
  });
}
