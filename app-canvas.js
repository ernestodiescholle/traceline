// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// TraceLine – canvas: nodes, connections, drag/resize, zoom/pan, fullscreen and start view.
// Classic script, loaded before app.js; shares its global scope (moved unchanged from app.js).
function canvasInformationList(value) {
  const items = String(value || "")
    .split(/\r?\n/)
    .map((item) => item.trim().replace(/^[-•*]\s*/, ""))
    .filter(Boolean);
  if (!items.length) return "<p>Hier erscheinen die bereitgestellten Informationen des Vorgangs.</p>";
  return `<ul class="graph-information-list">${items.map((item) => {
    const separator = item.indexOf(":");
    if (separator < 1) return `<li>${escapeHtml(item)}</li>`;
    return `<li><strong>${escapeHtml(item.slice(0, separator))}:</strong> ${escapeHtml(item.slice(separator + 1).trim())}</li>`;
  }).join("")}</ul>`;
}

function graphConnectionPorts(id) {
  return ["top", "right", "bottom", "left"].map((side) => `<button class="graph-port port-${side}" data-connect-from="${escapeHtml(id)}" data-connect-side="${side}" aria-label="Verbindung von ${side === "top" ? "oben" : side === "right" ? "rechts" : side === "bottom" ? "unten" : "links"} ziehen"></button>`).join("");
}

function graphNodeDimensions(id) {
  const node = elements.graphNodes.querySelector(`[data-graph-node="${CSS.escape(id)}"]`);
  return { width: node?.offsetWidth || 270, height: node?.offsetHeight || 116 };
}

function canvasNodeMinimums(module) {
  if (module?.type === "todoCard") return { width: 340, height: 170 };
  if (module?.values?.canvasNote) return { width: 380, height: 260 };
  const hasAttachment = Boolean(module?.attachments?.length);
  const hasImage = Boolean(module?.images?.length);
  const previewExpanded = hasAttachment && module?.values?.documentPreviewOpen === true;
  if (previewExpanded) return { width: 520, height: 640 };
  if (module?.type === "document" || hasAttachment) return { width: 380, height: 360 };
  if (module?.type === "evidence" || hasImage) return { width: 380, height: 460 };
  if (platformModuleTypes.has(module?.type)) return { width: 320, height: 240 };
  if (module?.type === "custom") return { width: 300, height: 200 };
  return { width: 280, height: 170 };
}

function autosizeCanvasNote(editor) {
  const module = project.modules.find((item) => item.id === editor?.dataset?.graphNote);
  const node = editor?.closest?.("[data-graph-node]");
  if (!module || !node) return;
  // Intrinsic content determines the floor; the manually chosen size is retained.
  node.style.height = 'auto';
  node.style.minHeight = `${Math.max(canvasNodeMinimums(module).height, Number(module.values.canvasHeight) || 0)}px`;
  const effectiveHeight = Math.ceil(node.offsetHeight);
  node.style.height = `${effectiveHeight}px`;
  node.classList.add("has-custom-height");
  requestCanvasEdgesRender();
}

function automaticConnectionSides(sourcePosition, targetPosition) {
  const dx = targetPosition.x - sourcePosition.x;
  const dy = targetPosition.y - sourcePosition.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? { from: "right", to: "left" } : { from: "left", to: "right" };
  return dy >= 0 ? { from: "bottom", to: "top" } : { from: "top", to: "bottom" };
}

function graphAnchor(position, dimensions, side) {
  if (side === "top") return { x: position.x + dimensions.width / 2, y: position.y };
  if (side === "bottom") return { x: position.x + dimensions.width / 2, y: position.y + dimensions.height };
  if (side === "left") return { x: position.x, y: position.y + dimensions.height / 2 };
  return { x: position.x + dimensions.width, y: position.y + dimensions.height / 2 };
}

function graphSideVector(side) {
  return { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } }[side] || { x: 1, y: 0 };
}

function cubicBezierPoint(points, t) {
  const inverse = 1 - t;
  return {
    x: inverse ** 3 * points.sx + 3 * inverse ** 2 * t * points.c1x + 3 * inverse * t ** 2 * points.c2x + t ** 3 * points.tx,
    y: inverse ** 3 * points.sy + 3 * inverse ** 2 * t * points.c1y + 3 * inverse * t ** 2 * points.c2y + t ** 3 * points.ty,
  };
}

function cubicBezierHalfLengthPoint(points) {
  const samples = [{ t: 0, point: cubicBezierPoint(points, 0), length: 0 }];
  for (let index = 1; index <= 40; index += 1) {
    const t = index / 40;
    const point = cubicBezierPoint(points, t);
    const previous = samples.at(-1);
    samples.push({ t, point, length: previous.length + Math.hypot(point.x - previous.point.x, point.y - previous.point.y) });
  }
  const halfLength = samples.at(-1).length / 2;
  const upperIndex = Math.max(1, samples.findIndex((sample) => sample.length >= halfLength));
  const lower = samples[upperIndex - 1];
  const upper = samples[upperIndex];
  const ratio = upper.length === lower.length ? 0 : (halfLength - lower.length) / (upper.length - lower.length);
  const t = lower.t + (upper.t - lower.t) * ratio;
  const point = cubicBezierPoint(points, t);
  const inverse = 1 - t;
  return {
    ...point,
    tangentX: 3 * inverse ** 2 * (points.c1x - points.sx) + 6 * inverse * t * (points.c2x - points.c1x) + 3 * t ** 2 * (points.tx - points.c2x),
    tangentY: 3 * inverse ** 2 * (points.c1y - points.sy) + 6 * inverse * t * (points.c2y - points.c1y) + 3 * t ** 2 * (points.ty - points.c2y),
  };
}

function graphEdgeLabelMarkup(label, x, y, selectAttribute = "") {
  const words = String(label || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  words.forEach((word) => {
    const current = lines.at(-1) || "";
    if (!current || `${current} ${word}`.length > 27) lines.push(word);
    else lines[lines.length - 1] = `${current} ${word}`;
  });
  if (lines.length > 2) {
    lines[1] = `${lines.slice(1).join(" ").slice(0, 24).trimEnd()}…`;
    lines.length = 2;
  }
  const visibleLines = lines.length ? lines : ["Verbindung"];
  const width = Math.min(220, Math.max(72, Math.max(...visibleLines.map((line) => line.length)) * 6.4 + 22));
  const height = visibleLines.length > 1 ? 34 : 22;
  const firstY = visibleLines.length > 1 ? -4 : 4;
  const text = visibleLines.map((line, index) => `<tspan x="0" y="${firstY + index * 13}">${escapeHtml(line)}</tspan>`).join("");
  return `<g class="graph-edge-label" ${selectAttribute} transform="translate(${x} ${y})" aria-hidden="true"><rect x="${-width / 2}" y="${-height / 2}" width="${width}" height="${height}" rx="7"></rect><text x="0" text-anchor="middle">${text}</text></g>`;
}

function closestConnectionSide(node, clientX, clientY) {
  const rect = node.getBoundingClientRect();
  return Object.entries({
    top: Math.abs(clientY - rect.top),
    right: Math.abs(clientX - rect.right),
    bottom: Math.abs(clientY - rect.bottom),
    left: Math.abs(clientX - rect.left),
  }).sort((a, b) => a[1] - b[1])[0][0];
}

function todoProgress(module) {
  const items = module.values.items;
  return `${items.filter(item => item.done).length}/${items.length}`;
}

function canvasWebMarkup({value, webField}) {
  let html = "", offset = 0;
  // Same rules as the details panel: only URL and domain fields complete HTTPS.
  for (const {url, start, end} of inspectorWebLinks(value, webField === "url", Boolean(webField))) {
    html += escapeHtml(value.slice(offset, start));
    html += `<button type="button" class="canvas-web" data-canvas-web="${escapeHtml(url.href)}" title="Im Browser öffnen: ${escapeHtml(url.href)}">${escapeHtml(value.slice(start, end))}<span aria-hidden="true"> ↗</span></button>`;
    offset = end;
  }
  return html + escapeHtml(value.slice(offset));
}

function todoLinkMarkup(text) {
  const address = text.match(/(?:^|\s)(https?:\/\/[^\s<>"]+)/iu)?.[1];
  if (!address) return "";
  let url;
  try { url = new URL(address); } catch { return ""; }
  if (url.username || url.password) return "";
  const label = `Webseite öffnen: ${url.hostname}`;
  const attributes = `class="button secondary small canvas-todo-link" aria-label="${escapeHtml(label)}" title="${escapeHtml(url.href)}"`;
  const caption = `${escapeHtml(url.hostname)} <span aria-hidden="true">↗</span>`;
  return isDesktopApp
    ? `<button type="button" ${attributes} data-todo-link="${escapeHtml(url.href)}">${caption}</button>`
    : `<a ${attributes} data-todo-link href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer" draggable="false">${caption}</a>`;
}

function todoRowsMarkup(items) {
  return items.map((item, index) => `<li class="canvas-todo-row">
    <input type="checkbox" data-todo-done="${index}" aria-label="Aufgabe ${index + 1} erledigt" ${item.done ? "checked" : ""}>
    <input type="text" data-todo-text="${index}" aria-label="Aufgabe ${index + 1}" placeholder="Aufgabe eingeben" value="${escapeHtml(item.text)}">
    <button type="button" class="button ghost small" data-todo-remove="${index}" aria-label="Aufgabe ${index + 1} löschen">×</button>
    <div class="canvas-todo-link-slot">${todoLinkMarkup(item.text)}</div>
  </li>`).join("");
}

function addCanvasTodo(position, template) {
  const module = {
    id: createId(), type: "todoCard",
    values: { title: template?.title || "", items: (template?.tasks || []).map(text => ({ text, done: false })), includeInReport: false },
    narrative: "", autoText: false, images: [], attachments: [],
  };
  project.modules.push(module);
  project.canvas.positions[module.id] = position;
  selectedModuleId = module.id;
  selectedCanvasNodeIds.clear();
  selectedEdgeTargetId = selectedExtraConnectionId = null;
  connectingFromId = null;
  closeWorkPanels();
  lastHistoryAt = 0;
  renderModules();
  renderInspector();
  scheduleSave();
  requestAnimationFrame(() => elements.graphNodes.querySelector(`[data-graph-node="${CSS.escape(module.id)}"] [data-todo-title]`)?.focus());
}

const CHECKLIST_FILE_KIND = "traceline-checklist-template";
const CHECKLIST_FILE_VERSION = 1;
let checklistSavePending = false;

function isChecklistInCatalog(catalog, template) {
  return catalog.some(item => item.title === template.title && JSON.stringify(item.tasks) === JSON.stringify(template.tasks));
}

async function saveChecklistCatalog(list) {
  if (checklistSavePending) throw new Error("Eine Checklisten-Vorlage wird gerade gespeichert.");
  const checklistTemplates = ProfileStore.normalizeChecklistTemplates(list);
  const next = { ...profileStore, checklistTemplates };
  const wasInert = document.body.inert;
  checklistSavePending = true;
  document.body.inert = true;
  try {
    await persistProfiles(next);
    profileStore = { ...profileStore, checklistTemplates };
  } finally {
    checklistSavePending = false;
    document.body.inert = wasInert;
  }
}

async function saveTodoAsTemplate(module, button) {
  const { title, items } = module.values;
  const template = { id: createId(), title: title.trim() ? title : "Checkliste", tasks: items.map(item => item.text) };
  const catalog = profileStore.checklistTemplates || [];
  if (isChecklistInCatalog(catalog, template)) {
    showToast("Diese Checklisten-Vorlage ist bereits gespeichert.");
    return;
  }
  const restoreFocus = document.activeElement === button;
  button.disabled = true;
  try {
    await saveChecklistCatalog([...catalog, template]);
    showToast("Checklisten-Vorlage gespeichert.");
  } catch (error) { showToast(errorText(error)); }
  finally {
    button.disabled = false;
    if (restoreFocus && button.isConnected) button.focus({ preventScroll: true });
  }
}

function exportChecklistTemplate({ title, tasks }) {
  const filename = `TraceLine-Checkliste_${sanitizeFilename(title)}.json`;
  return saveJsonExport({ kind: CHECKLIST_FILE_KIND, version: CHECKLIST_FILE_VERSION, title, tasks }, filename, "Checklisten-Vorlage (JSON)");
}

async function importChecklistTemplate(file) {
  if (file.size > 4 * 1024 * 1024) throw new Error("Die Datei ist größer als 4 MiB.");
  let value;
  try { value = JSON.parse(await file.text()); }
  catch { throw new Error("Die Datei konnte nicht als JSON gelesen werden."); }
  if (value?.kind !== CHECKLIST_FILE_KIND) throw new Error("Wähle die JSON-Datei einer TraceLine-Checklisten-Vorlage.");
  if (value.version !== CHECKLIST_FILE_VERSION) throw new Error("Diese Version der Checklisten-Datei wird hier nicht unterstützt.");
  if (Object.keys(value).length !== 4) throw new Error("Die Checklisten-Datei enthält ungültige Felder.");
  const [template] = ProfileStore.normalizeChecklistTemplates([{ id: createId(), title: value.title, tasks: value.tasks }]);
  const catalog = profileStore.checklistTemplates || [];
  if (isChecklistInCatalog(catalog, template)) return false;
  if (catalog.length >= 200) throw new Error("Die Bibliothek enthält bereits 200 Vorlagen. Entferne eine Vorlage, um diese zu importieren.");
  await saveChecklistCatalog([...catalog, template]);
  return true;
}

function openChecklistEditor(template, refresh) {
  const title = template ? "Checklisten-Vorlage bearbeiten" : "Neue Checklisten-Vorlage";
  const taskLines = template?.tasks.join("\n") || "";
  const dialog = smallCanvasDialog(title, `
    <label class="field">Titel<input name="title" maxlength="200" required value="${escapeHtml(template?.title || "")}"></label>
    <label class="field">Aufgaben <span class="hint">Eine Aufgabe pro Zeile. Füge bei Bedarf eine Webadresse mit https:// oder http:// ein.</span>
      <textarea name="tasks" rows="7"></textarea>
    </label>
    <p data-checklist-error class="hint" role="status" hidden></p>`, data => {
    const name = String(data.get("title"));
    const lines = String(data.get("tasks"));
    const catalog = profileStore.checklistTemplates || [];
    let tasks = template?.tasks || [];
    if (lines !== taskLines) tasks = lines ? lines.split(/\r?\n/) : [];
    const entry = { id: template?.id || createId(), title: name, tasks };
    void submit(template ? catalog.map(item => item.id === entry.id ? entry : item) : [...catalog, entry]);
    return false;
  });
  dialog.classList.add("checklist-dialog");
  dialog.setAttribute("aria-label", title);
  dialog.querySelector("[name=tasks]").value = taskLines;
  const submit = async list => {
    const controls = [...dialog.querySelectorAll("input, textarea, button")];
    controls.forEach(control => { control.disabled = true; });
    try {
      await saveChecklistCatalog(list);
      dialog.close();
      refresh();
    } catch (error) {
      const feedback = dialog.querySelector("[data-checklist-error]");
      feedback.textContent = errorText(error);
      feedback.hidden = false;
    } finally { controls.forEach(control => { control.disabled = false; }); }
  };
  dialog.addEventListener("cancel", event => { if (checklistSavePending) event.preventDefault(); });
  if (template) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "button danger";
    remove.textContent = "Löschen";
    let armed = false;
    remove.onclick = () => {
      if (armed) void submit(profileStore.checklistTemplates.filter(item => item.id !== template.id));
      else { armed = true; remove.textContent = "Wirklich löschen?"; }
    };
    dialog.querySelector(".inspector-actions").prepend(remove);
  }
}

function openChecklistDialog(position = null) {
  const title = position ? "Checkliste anlegen" : "Checklisten-Vorlagen";
  const dialog = smallCanvasDialog(title, `
    <label class="field">Vorlagen suchen<input type="search" data-checklist-search placeholder="Titel oder Aufgabe"></label>
    <div class="checklist-library" data-checklist-library></div>
    <div class="checklist-library-actions">
      <button type="button" class="button secondary" data-checklist-new>${position ? "Leere Checkliste" : "Neue Vorlage"}</button>
      ${position ? "" : `<button type="button" class="button secondary" data-checklist-import>JSON importieren</button>
      <input type="file" data-checklist-file accept="application/json,.json" hidden>`}
    </div>
    ${position ? "" : `<p class="hint" role="status" data-checklist-status hidden></p>`}`, () => false);
  dialog.classList.add("checklist-dialog");
  dialog.setAttribute("aria-label", title);
  dialog.querySelector('[type="submit"]').remove();
  if (!position) dialog.querySelector("[data-dialog-cancel]").textContent = "Schließen";
  const search = dialog.querySelector("[data-checklist-search]");
  const list = dialog.querySelector("[data-checklist-library]");
  const feedback = dialog.querySelector("[data-checklist-status]");
  const showFeedback = message => {
    feedback.textContent = message;
    feedback.hidden = !message;
  };
  const render = () => {
    const catalog = profileStore.checklistTemplates || [];
    const query = search.value.trim().toLocaleLowerCase("de-DE");
    const matches = catalog.filter(item => [item.title, ...item.tasks].some(text => text.toLocaleLowerCase("de-DE").includes(query)))
      .sort((a, b) => a.title.localeCompare(b.title, "de"));
    list.innerHTML = matches.map(item => `<div class="checklist-library-row">
      <details>
        <summary><strong>${escapeHtml(item.title)}</strong><small>${item.tasks.length} ${item.tasks.length === 1 ? "Aufgabe" : "Aufgaben"}</small></summary>
        ${item.tasks.length ? `<ol>${item.tasks.map(task => `<li>${escapeHtml(task)}</li>`).join("")}</ol>` : ""}
      </details>
      <div class="checklist-library-actions">
        <button type="button" class="button secondary small" data-checklist-id="${escapeHtml(item.id)}"
          aria-label="${position ? "Verwenden" : "Bearbeiten"}: ${escapeHtml(item.title)}">${position ? "Verwenden" : "Bearbeiten"}</button>
        ${position ? "" : `<button type="button" class="button secondary small" data-checklist-id="${escapeHtml(item.id)}" data-checklist-export
          aria-label="JSON exportieren: ${escapeHtml(item.title)}">JSON exportieren</button>`}
      </div>
    </div>`).join("") || `<p class="hint">${catalog.length ? "Keine passenden Vorlagen." : "Noch keine Checklisten-Vorlagen."}</p>`;
  };
  const refresh = () => { render(); search.focus(); };
  let inserted = false;
  const create = template => {
    inserted = true;
    dialog.close();
    addCanvasTodo(position, template);
  };
  list.onclick = async event => {
    const button = event.target.closest("[data-checklist-id]");
    if (!button) return;
    const template = (profileStore.checklistTemplates || []).find(item => item.id === button.dataset.checklistId);
    if (!template) return;
    if (position) create(template);
    else if (!button.hasAttribute("data-checklist-export")) openChecklistEditor(template, refresh);
    else {
      button.disabled = true;
      showFeedback("");
      try {
        if (await exportChecklistTemplate(template)) showFeedback("Checklisten-Vorlage als JSON gespeichert.");
      } catch (error) {
        showFeedback(`Die Checklisten-Vorlage konnte nicht als JSON gespeichert werden. ${errorText(error)}`);
      } finally {
        button.disabled = false;
        if (button.isConnected) button.focus({ preventScroll: true });
      }
    }
  };
  dialog.querySelector("[data-checklist-new]").onclick = () => position ? create() : openChecklistEditor(null, refresh);
  if (!position) {
    const importButton = dialog.querySelector("[data-checklist-import]");
    const fileInput = dialog.querySelector("[data-checklist-file]");
    importButton.onclick = () => fileInput.click();
    fileInput.onchange = async () => {
      const file = fileInput.files[0];
      fileInput.value = "";
      if (!file) return;
      importButton.disabled = true;
      showFeedback("");
      try {
        const imported = await importChecklistTemplate(file);
        if (imported) { search.value = ""; render(); }
        showFeedback(imported ? "Checklisten-Vorlage importiert." : "Diese Checklisten-Vorlage ist bereits vorhanden.");
      } catch (error) {
        showFeedback(errorText(error, "Die Checklisten-Vorlage konnte nicht importiert werden."));
      } finally {
        importButton.disabled = false;
        if (dialog.open) importButton.focus({ preventScroll: true });
      }
    };
  }
  search.oninput = render;
  dialog.addEventListener("close", () => {
    if (!inserted) restoreOverlayFocus(null, position ? elements.canvasQuickAddButton : document.querySelector(".topbar-more > summary"), { immediate: true });
  });
  render();
}

function bindCanvasTodo(node, module) {
  const list = node.querySelector(".canvas-todo-list");
  const items = module.values.items;
  const updateProgress = () => {
    node.querySelector("[data-todo-progress]").textContent = todoProgress(module);
    const bar = node.querySelector(".canvas-todo-meter");
    bar.max = items.length || 1;
    bar.value = items.filter(item => item.done).length;
  };
  node.addEventListener("input", event => {
    const control = event.target;
    if (control.hasAttribute("data-todo-title")) {
      module.values.title = control.value;
      renderCaseExplorer();
    } else if ("todoText" in control.dataset) {
      items[Number(control.dataset.todoText)].text = control.value;
      control.closest(".canvas-todo-row").querySelector(".canvas-todo-link-slot").innerHTML = todoLinkMarkup(control.value);
    } else if ("todoDone" in control.dataset) {
      items[Number(control.dataset.todoDone)].done = control.checked;
      updateProgress();
    } else return;
    scheduleNoteSave();
  });
  node.addEventListener("focusout", event => {
    if (!node.contains(event.relatedTarget)) flushNoteSave();
  });
  node.addEventListener("click", event => {
    const link = event.target.closest("[data-todo-link]");
    if (link) {
      event.stopImmediatePropagation();
      if (isDesktopApp) {
        void desktopInvoke("open_checklist_url", { url: link.dataset.todoLink })
          .catch(() => showToast("Die Webseite konnte nicht geöffnet werden."));
      }
      return;
    }
    const button = event.target.closest("[data-todo-add], [data-todo-remove], [data-todo-template]");
    if (!button) return;
    event.stopImmediatePropagation();
    if (button.hasAttribute("data-todo-template")) { void saveTodoAsTemplate(module, button); return; }
    let index = items.length;
    if (button.hasAttribute("data-todo-add")) items.push({ text: "", done: false });
    else {
      index = Number(button.dataset.todoRemove);
      items.splice(index, 1);
      index = Math.min(index, items.length - 1);
    }
    list.innerHTML = todoRowsMarkup(items);
    updateProgress();
    (list.querySelector(`[data-todo-text="${index}"]`) || node.querySelector("[data-todo-add]")).focus();
    lastHistoryAt = 0;
    scheduleSave();
  });
}

// OSINT colours are display defaults, never persisted on a case or card.
const OSINT_TYPE_COLORS = Object.freeze({
  facebook: "#1877d2", googleProfile: "#3974d8", snapchat: "#ffdf22", instagram: "#bd2679",
  tiktok: "#252428", linkedin: "#0a66a4", xProfile: "#17171b", pinterest: "#b61932",
  reddit: "#db461e", telegram: "#38b5e7", discord: "#575ad1", youtube: "#c92532",
  github: "#3c414a", teams: "#6753a6", microsoft: "#286a9c", zoom: "#226ade",
  person: "#476682", phone: "#37746d", email: "#77588e", organization: "#685a79", location: "#547441",
  address: "#586949", vehicle: "#5d6879", domain: "#416e92", ipAddress: "#435b78", hostname: "#53667b",
  urlEntity: "#42688b", fileHash: "#576279", technicalIdentifier: "#526577", genericAccount: "#49668b",
  usernameEntity: "#566187", alias: "#735c7f", sourceEntity: "#647144", cryptoWallet: "#986323",
  evidence: "#536e4e", document: "#687052", media: "#77537b", freeText: "#74644e", custom: "#596d7d",
  searchResult: "#496f7d", contentEntry: "#526281", dnsRecord: "#416c72", whoisRecord: "#4d637b",
  emailInfrastructure: "#655a80", transactionReference: "#796536", dataBreach: "#89565a",
});

const OSINT_PRESET_COLORS = Object.freeze({
  threads: "#27262a", bluesky: "#2386de", mastodon: "#6654c8", bereal: "#38373b", vk: "#256bba",
  knuddels: "#9455a1", tumblr: "#344968", line: "#25a95d", wechat: "#328f43",
  whatsappChannel: "#18834d", twitch: "#7744cf", soundcloud: "#d5521d",
  flickr: "#b62b78", behance: "#2455db", steam: "#294867", otherCommunity: "#625a82",
  paypal: "#186bb0", paymentAccount: "#826835", marketplace: "#5f7851", ebay: "#a73545",
  kleinanzeigen: "#548b38", amazon: "#a66122", etsy: "#b34d27", whatsapp: "#18834d",
  signal: "#3267dc", messenger: "#4b62ac", cloudStorage: "#4f6d91", gaming: "#685791",
  streaming: "#8d516e", dating: "#9b496e", rating: "#89713a", maps: "#547441",
});

function canvasNodeAppearance(module) {
  const manual = docCardColor(module);
  if (/^#[0-9a-f]{6}$/iu.test(manual)) return { color: manual, style: "--node-color:" + manual + ";", kind: "has-custom-color" };
  if (!module || isDocumentationCase() || module.values.canvasNote || module.type === "docCard" || module.type === "todoCard") {
    return { color: "", style: "", kind: "" };
  }
  const color = OSINT_PRESET_COLORS[modulePresetKey(module)] || OSINT_TYPE_COLORS[module.type] || "#596d7d";
  return { color, style: `--node-color:${color};`, kind: "has-type-color" };
}

function graphNodeTemplate(module) {
  const position = graphNodeSurfacePosition(module.id);
  const details = graphEntityDetails(module);
  const isCanvasNote = module.type === "freeText" && module.values.canvasNote === true;
  const isTodo = module.type === "todoCard";
  const customWidth = Number(module.values.canvasWidth) || 0;
  // A checklist always fits its items (v263); a height stored earlier is kept but not applied.
  const customHeight = isTodo ? 0 : Number(module.values.canvasHeight) || 0;
  const noteHeight = 0; // Legacy derived height is not a user resize constraint.
  const displayedHeight = Math.max(customHeight, noteHeight);
  const appearance = canvasNodeAppearance(module);
  const minimums = canvasNodeMinimums(module);
  const internalNote = String(module.values.internalNotes || "").trim();
  const minimumHeight = Math.max(displayedHeight, minimums.height);
  const hasExplicitHeight = displayedHeight > 0 && !internalNote;
  // A stored height is a user-selected minimum, never a hard clipping boundary.
  // The node must still grow when wrapped field values, notes or status badges
  // need more vertical space.
  const heightStyle = `min-height:${minimumHeight}px;height:auto;`;
  const appearanceStyle = `width:${Math.max(customWidth, minimums.width)}px;${heightStyle}${appearance.style}`;
  return `<article class="graph-node ${isCanvasNote ? "canvas-note" : ""} ${isTodo ? "canvas-todo" : ""} ${module.type === "docCard" ? "doc-card" : ""} ${internalNote ? "has-full-note" : ""} ${appearance.kind} ${hasExplicitHeight ? "has-custom-height" : ""} ${module.values.documentPreviewOpen === true ? "document-preview-expanded" : ""} ${module.id === selectedModuleId ? "selected" : ""} ${selectedCanvasNodeIds.has(module.id) ? "multi-selected" : ""} ${connectingFromId && connectingFromId !== module.id ? "connect-target" : ""}" data-graph-node="${escapeHtml(module.id)}" style="left:${position.x}px;top:${position.y}px;${appearanceStyle}">
    <div class="graph-node-header">
      <span class="graph-node-icon">${escapeHtml(moduleDisplayIcon(module))}</span>
      <span class="graph-node-heading"><small>${escapeHtml(moduleDisplayLabel(module))}</small>${isTodo ? `<input type="text" data-todo-title aria-label="Titel der Checkliste" placeholder="Checkliste" value="${escapeHtml(module.values.title)}">` : `<strong>${escapeHtml(moduleTitle(module))}</strong>`}</span>
      ${isTodo ? `<span class="canvas-todo-progress" data-todo-progress role="status" aria-label="Erledigte Aufgaben">${todoProgress(module)}</span>` : ""}
      ${isCanvasNote ? `<button class="graph-node-edit note-card-color" data-edit-node="${escapeHtml(module.id)}" data-open-note-colors title="Notizfarbe" aria-label="Notizfarbe ändern"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1-4c-1-.5-.5-2 1-2h2a5 5 0 0 0 5-5c0-4-5-7-10-7Z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="7" cy="10" r="1.5" fill="currentColor"/><circle cx="11" cy="7" r="1.5" fill="currentColor"/><circle cx="16" cy="8" r="1.5" fill="currentColor"/></svg></button>` : ''}
      <button class="graph-node-edit" data-edit-node="${escapeHtml(module.id)}" title="Details bearbeiten" aria-label="Details zu ${escapeHtml(moduleTitle(module))} bearbeiten">✎</button>
    </div>
    <div class="graph-node-body">
      ${isCanvasNote ? NoteEditor.markup(module) : ""}
      ${isTodo ? `<progress class="canvas-todo-meter" aria-hidden="true" max="${module.values.items.length || 1}" value="${module.values.items.filter(item => item.done).length}"></progress>
      <ul class="canvas-todo-list" aria-label="Aufgaben">${todoRowsMarkup(module.values.items)}</ul>
      <div class="canvas-todo-actions">
        <button type="button" class="button secondary small" data-todo-add>＋ Aufgabe hinzufügen</button>
        <button type="button" class="button ghost small" data-todo-template>Als Vorlage speichern</button>
      </div>` : ""}
      ${isCanvasNote || isTodo ? "" : `
      <div class="graph-evidence-preview">${graphEvidenceMarkup(module)}</div>
      ${details.length ? `<dl class="graph-entity-details">${details.map((detail) => `<div${detail.internal ? " data-internal-field" : ""}><dt>${escapeHtml(detail.label)}</dt>${detail.html ? `<dd class="graph-note-rich">${detail.html}</dd>` : `<dd title="${escapeHtml(detail.value)}">${canvasWebMarkup(detail)}</dd>`}</div>`).join("")}</dl>` : ""}
      ${module.type === "docCard" ? docBlocksMarkup(module) : ""}`}
      ${internalNote ? `<section class="graph-internal-note" title="${escapeHtml(internalNote)}"><strong>Notiz</strong><p>${escapeHtml(internalNote)}</p></section>` : ""}
      ${!isCanvasNote && module.images.length + (module.attachments?.length || 0) ? `<button type="button" class="graph-file-open" data-edit-node="${escapeHtml(module.id)}" data-open-evidence>${module.images.length + (module.attachments?.length || 0)} Beleg(e) ansehen</button>` : ''}
      ${module.type === "docCard" && isDocumentationCase() ? `<div class="graph-node-footer"><button class="graph-report-toggle ${module.values.reportExcluded === true ? "canvas-only" : "included"}" data-toggle-card-report="${escapeHtml(module.id)}" type="button" aria-pressed="${module.values.reportExcluded !== true}" title="Berichtsausgabe umschalten">${module.values.reportExcluded === true ? "○ Nur Canvas" : "✓ Im Bericht"}</button></div>` : ""}
      ${isCanvasNote || !hasOsintReport() ? "" : isTodo ? '<div class="graph-node-footer"><span class="graph-report-toggle canvas-only graph-report-fixed" title="Checklisten erscheinen nie im Bericht">○ Nur Canvas</span></div>' : `<div class="graph-node-footer"><button class="graph-report-toggle ${module.values.includeInReport === false ? "canvas-only" : "included"}" data-toggle-node-report="${escapeHtml(module.id)}" type="button" aria-pressed="${module.values.includeInReport !== false}" title="Berichtsausgabe umschalten">${module.values.includeInReport === false ? "○ Nur Canvas" : "✓ Im Bericht"}</button></div>`}
    </div>
    ${isTodo ? "" : graphConnectionPorts(module.id)}
    <button class="graph-resize-handle" data-node-resize="${escapeHtml(module.id)}" aria-label="Knotengröße ändern" title="Knotengröße ziehen"></button>
  </article>`;
}

// Curve and label position of one connection in surface coordinates; shared
// by the live canvas and the HTML export.
function graphConnectionGeometry(connection, dimensionCache = new Map(), positions = project.canvas.positions) {
    const sourceLogicalPosition = positions[connection.sourceId];
    const targetLogicalPosition = positions[connection.targetId];
    if (!sourceLogicalPosition || !targetLogicalPosition) return null;
    const automaticSides = automaticConnectionSides(sourceLogicalPosition, targetLogicalPosition);
    const sourcePosition = surfacePositionFromLogical(sourceLogicalPosition);
    const targetPosition = surfacePositionFromLogical(targetLogicalPosition);
    const fromSide = connection.fromSide || automaticSides.from;
    const toSide = connection.toSide || automaticSides.to;
    const sourceAnchor = graphAnchor(sourcePosition, dimensionCache.get(connection.sourceId) || graphNodeDimensions(connection.sourceId), fromSide);
    const targetAnchor = graphAnchor(targetPosition, dimensionCache.get(connection.targetId) || graphNodeDimensions(connection.targetId), toSide);
    const sx = sourceAnchor.x;
    const sy = sourceAnchor.y;
    const tx = targetAnchor.x;
    const ty = targetAnchor.y;
    const distance = Math.max(70, Math.hypot(tx - sx, ty - sy) * .42);
    const fromVector = graphSideVector(fromSide);
    const toVector = graphSideVector(toSide);
    // A→B and B→A would otherwise share one curve and one hit area: each
    // direction bends to its own left so a click reaches the intended edge.
    const chordLength = Math.max(1, Math.hypot(tx - sx, ty - sy));
    const bend = connection.antiparallel ? 34 : 0;
    const bendX = -(ty - sy) / chordLength * bend, bendY = (tx - sx) / chordLength * bend;
    const c1x = sx + fromVector.x * distance + bendX;
    const c1y = sy + fromVector.y * distance + bendY;
    const c2x = tx + toVector.x * distance + bendX;
    const c2y = ty + toVector.y * distance + bendY;
    const curveMiddle = cubicBezierHalfLengthPoint({ sx, sy, c1x, c1y, c2x, c2y, tx, ty });
    const labelXOnCurve = curveMiddle.x;
    const labelYOnCurve = curveMiddle.y;
    const tangentX = curveMiddle.tangentX;
    const tangentY = curveMiddle.tangentY;
    const tangentLength = Math.max(1, Math.hypot(tangentX, tangentY));
    const labelX = labelXOnCurve - (tangentY / tangentLength) * 8;
    const labelY = labelYOnCurve + (tangentX / tangentLength) * 8;
    const path = `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tx} ${ty}`;
    return { sx, sy, tx, ty, path, labelX, labelY };
}

// Documentation: one arrow from a card to a group frame instead of one per
// member. Stored apart from card connections (project.canvas.groupArrows).
function groupArrowGeometry(arrow, dimensionCache = new Map(), positions = project.canvas.positions, groups = project.canvas.groups) {
  const group = (groups || []).find(item => item.id === arrow.groupId);
  const logical = positions[arrow.sourceId];
  if (!group || !logical) return null;
  const position = surfacePositionFromLogical(logical);
  const size = dimensionCache.get(arrow.sourceId) || graphNodeDimensions(arrow.sourceId);
  const box = { x: Number(group.x) + CANVAS_ORIGIN.x, y: Number(group.y) + CANVAS_ORIGIN.y, width: Number(group.width), height: Number(group.height) };
  const from = { x: position.x + size.width / 2, y: position.y + size.height / 2 };
  const dx = box.x + box.width / 2 - from.x, dy = box.y + box.height / 2 - from.y;
  const side = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "bottom" : "top");
  const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));
  const start = graphAnchor(position, size, side);
  const end = side === "right" ? { x: box.x, y: clamp(from.y, box.y + 40, box.y + box.height - 24) }
    : side === "left" ? { x: box.x + box.width, y: clamp(from.y, box.y + 40, box.y + box.height - 24) }
    : side === "bottom" ? { x: clamp(from.x, box.x + 24, box.x + box.width - 24), y: box.y }
    : { x: clamp(from.x, box.x + 24, box.x + box.width - 24), y: box.y + box.height };
  const vector = graphSideVector(side);
  const bend = Math.max(45, Math.hypot(end.x - start.x, end.y - start.y) * .35);
  const points = { sx: start.x, sy: start.y, c1x: start.x + vector.x * bend, c1y: start.y + vector.y * bend, c2x: end.x - vector.x * bend, c2y: end.y - vector.y * bend, tx: end.x, ty: end.y };
  const middle = cubicBezierPoint(points, .5);
  return { path: `M ${points.sx} ${points.sy} C ${points.c1x} ${points.c1y}, ${points.c2x} ${points.c2y}, ${points.tx} ${points.ty}`, labelX: middle.x, labelY: middle.y, group };
}

let selectedGroupArrowId = null;
function groupArrowMarkup(arrow, dimensionCache) {
  const geometry = groupArrowGeometry(arrow, dimensionCache);
  if (!geometry) return "";
  const selected = selectedGroupArrowId === arrow.id;
  const key = `group:${arrow.id}`;
  const label = `Gruppe ${geometry.group.title}`;
  return `<g class="graph-edge-group group-arrow ${selected ? "selected" : ""}" data-edge-color-key="standard" style="--edge-color:var(--edge-color-standard)" data-edge-key="${escapeHtml(key)}"><path class="graph-edge" data-group-arrow-select="${escapeHtml(arrow.id)}" d="${geometry.path}" marker-end="url(#graphArrow-standard)" role="button" tabindex="0" aria-label="Pfeil zur ${escapeHtml(label)} auswählen"></path><path class="graph-edge-hitbox" d="${geometry.path}" data-group-arrow-select="${escapeHtml(arrow.id)}"></path>${graphEdgeLabelMarkup(`→ ${geometry.group.title}`, geometry.labelX, geometry.labelY, `data-group-arrow-select="${escapeHtml(arrow.id)}"`)}${selected ? `<g class="graph-edge-remove" data-remove-group-arrow="${escapeHtml(arrow.id)}" role="button" tabindex="0" aria-label="Pfeil zur Gruppe entfernen" transform="translate(${geometry.labelX - 61} ${geometry.labelY + 18})"><rect width="122" height="25" rx="7"></rect><text x="61" y="16" text-anchor="middle">${armedEdgeRemoveKey === key ? "Wirklich lösen?" : "× Verbindung lösen"}</text></g>` : ""}</g>`;
}

function visibleGroupArrows(visibleIds) {
  return isDocumentationCase() ? (project.canvas.groupArrows || []).filter(arrow => visibleIds.has(arrow.sourceId) && project.canvas.groups.some(group => group.id === arrow.groupId)) : [];
}

// The group under a point of the surface (smallest first), not one the source belongs to.
function canvasGroupAtSurfacePoint(point, sourceId) {
  if (!isDocumentationCase()) return null;
  return (project.canvas.groups || [])
    .filter(group => !group.members.includes(sourceId))
    .filter(group => point.x >= group.x + CANVAS_ORIGIN.x && point.x <= group.x + CANVAS_ORIGIN.x + group.width && point.y >= group.y + CANVAS_ORIGIN.y && point.y <= group.y + CANVAS_ORIGIN.y + group.height)
    .sort((a, b) => a.width * a.height - b.width * b.height)[0] || null;
}

function connectCanvasGroup(sourceId, groupId) {
  connectingFromId = null;
  const source = project.modules.find(module => module.id === sourceId);
  const group = project.canvas.groups.find(item => item.id === groupId);
  if (source?.type !== "docCard" || !group) { renderCanvas(); if (source && group) showToast("Nur Kärtchen können auf eine Gruppe zeigen."); return; }
  project.canvas.groupArrows ||= [];
  if (project.canvas.groupArrows.some(arrow => arrow.sourceId === sourceId && arrow.groupId === groupId)) { renderCanvas(); showToast("Dieser Pfeil zur Gruppe besteht bereits"); return; }
  lastHistoryAt = 0;
  const arrow = { id: createId(), sourceId, groupId };
  project.canvas.groupArrows.push(arrow);
  selectedGroupArrowId = arrow.id;
  renderCanvas();
  scheduleSave();
  showToast(`Pfeil zur Gruppe „${group.title}“ gesetzt – im Bericht ein Absatz mit Liste`);
}

function removeGroupArrow(id) {
  project.canvas.groupArrows = (project.canvas.groupArrows || []).filter(arrow => arrow.id !== id);
  if (!project.canvas.groupArrows.length) delete project.canvas.groupArrows;
  selectedGroupArrowId = null;
  renderCanvasEdges();
  scheduleSave();
  showToast("Pfeil zur Gruppe entfernt");
}

function graphConnectionMarkup(connection, dimensionCache = new Map()) {
    const geometry = graphConnectionGeometry(connection, dimensionCache);
    if (!geometry) return "";
    const { sx, sy, tx, ty, path, labelX, labelY } = geometry;
    const selected = connection.extra
      ? selectedExtraConnectionId === connection.id
      : selectedEdgeTargetId === connection.targetId && !selectedExtraConnectionId;
    const selectAttribute = connection.extra ? `data-extra-edge-select="${escapeHtml(connection.id)}"` : `data-edge-select="${escapeHtml(connection.targetId)}"`;
    const removeAttribute = connection.extra ? `data-remove-extra-edge="${escapeHtml(connection.id)}"` : `data-remove-edge="${escapeHtml(connection.targetId)}"`;
    const rewireKind = connection.extra ? "extra" : "primary";
    const rewireId = connection.extra ? connection.id : connection.targetId;
    const target = project.modules.find((module) => module.id === connection.targetId);
    const endpoints = selected ? `<circle class="graph-edge-endpoint" cx="${sx}" cy="${sy}" r="7" data-rewire-kind="${rewireKind}" data-rewire-id="${escapeHtml(rewireId)}" data-rewire-end="source" aria-label="Anfangspunkt verschieben"></circle><circle class="graph-edge-endpoint" cx="${tx}" cy="${ty}" r="7" data-rewire-kind="${rewireKind}" data-rewire-id="${escapeHtml(rewireId)}" data-rewire-end="target" aria-label="Endpunkt verschieben"></circle>` : "";
    const color = safeEdgeColor(connection.color);
    return `<g class="graph-edge-group ${selected ? "selected" : ""} ${connection.canvasOnly ? "canvas-only" : ""}" data-edge-color-key="${color}" style="--edge-color:var(--edge-color-${color})" data-edge-key="${rewireKind}:${escapeHtml(rewireId)}" data-edge-target="${escapeHtml(connection.targetId)}"><path class="graph-edge" ${selectAttribute} d="${path}" marker-end="url(#graphArrow-${color})" role="button" tabindex="0" aria-label="Verbindung zu ${escapeHtml(target ? moduleTitle(target) : "Fund")} auswählen"></path><path class="graph-edge-hitbox" d="${path}" ${selectAttribute}></path>${graphEdgeLabelMarkup(connection.label, labelX, labelY, selectAttribute)}${endpoints}${selected ? `<g class="graph-edge-remove" ${removeAttribute} role="button" tabindex="0" aria-label="Verbindung entfernen" transform="translate(${labelX - 61} ${labelY + 18})"><rect width="122" height="25" rx="7"></rect><text x="61" y="16" text-anchor="middle">${armedEdgeRemoveKey === `${rewireKind}:${rewireId}` ? "Wirklich lösen?" : "× Verbindung lösen"}</text></g>` : ""}</g>`;
}

// Lines are drawn behind the entities; labels, the remove button and the
// rewire handles live in a twin group on the overlay above them.
const edgeLayerQueryAll = selector => [elements.graphEdges, elements.graphEdgeOverlay].flatMap(layer => [...layer.querySelectorAll(selector)]);

function updateCanvasEdgeMarkup(markup) {
  const next = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  next.innerHTML = markup;
  const previous = new Map([...elements.graphEdges.querySelectorAll('[data-edge-key]')].map(group => [group.dataset.edgeKey, group]));
  const previousOverlay = new Map([...elements.graphEdgeOverlay.querySelectorAll('[data-edge-key]')].map(group => [group.dataset.edgeKey, group]));
  if (!elements.graphEdges.querySelector('defs')) elements.graphEdges.append(next.querySelector('defs'));
  for (const fresh of [...next.querySelectorAll('[data-edge-key]')]) {
    let overlay = previousOverlay.get(fresh.dataset.edgeKey);
    if (overlay) previousOverlay.delete(fresh.dataset.edgeKey);
    else overlay = elements.graphEdgeOverlay.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'g'));
    for (const attribute of [...overlay.attributes]) if (!fresh.hasAttribute(attribute.name)) overlay.removeAttribute(attribute.name);
    for (const attribute of fresh.attributes) overlay.setAttribute(attribute.name, attribute.value);
    overlay.replaceChildren(...[...fresh.children].filter(child => !child.matches('.graph-edge, .graph-edge-hitbox')));
    const group = previous.get(fresh.dataset.edgeKey);
    if (!group) { elements.graphEdges.append(fresh); continue; }
    previous.delete(fresh.dataset.edgeKey);
    for (const attribute of fresh.attributes) group.setAttribute(attribute.name, attribute.value);
    // Keep both hit targets attached and identical through the first click. A
    // replaced path prevents the WebView from dispatching the second/double click.
    for (const selector of ['.graph-edge', '.graph-edge-hitbox']) {
      const oldPath = group.querySelector(selector), newPath = fresh.querySelector(selector);
      for (const attribute of newPath.attributes) oldPath.setAttribute(attribute.name, attribute.value);
    }
    [...group.children].filter(child => !child.matches('.graph-edge, .graph-edge-hitbox')).forEach(child => child.remove());
    [...fresh.children].filter(child => !child.matches('.graph-edge, .graph-edge-hitbox')).forEach(child => group.append(child));
  }
  previous.forEach(group => group.remove());
  previousOverlay.forEach(group => group.remove());
}

function armedEdgeRemoval(key, remove) {
  clearTimeout(armedEdgeRemoveTimer);
  if (armedEdgeRemoveKey !== key) {
    armedEdgeRemoveKey = key;
    armedEdgeRemoveTimer = setTimeout(() => { armedEdgeRemoveKey = null; renderCanvasEdges(); }, 5000);
    renderCanvasEdges();
    showToast("Zum Lösen der Verbindung erneut klicken");
    return;
  }
  armedEdgeRemoveKey = null;
  remove();
}

// A deselected edge must not leave its (or an earlier) relation form open:
// the panel always shows either the clicked relation or none.
function deselectRelationEditor() {
  if (inspectorTab === "relation") inspectorTab = "data";
  renderInspector();
}

function canvasConnections(visibleIds) {
  const primaryEdges = project.modules
    .filter((module) => module.values.derivedFromId && visibleIds.has(module.id)
      && ((module.values.derivedFromId === CASE_ROOT_ID && !isDocumentationCase()) || visibleIds.has(module.values.derivedFromId)))
    .map((module) => ({
      sourceId: module.values.derivedFromId,
      targetId: module.id,
      id: module.id,
      fromSide: module.values.connectionFromSide,
      toSide: module.values.connectionToSide,
      label: isDocumentationCase() ? docArrowLabel(module) : relationBasisLabel(module),
      color: module.values.edgeColor,
      extra: false,
      canvasOnly: hasOsintReport() && module.values.relationIncludeInReport === false,
    }));
  const extraEdges = project.canvas.connections
    .filter((connection) => ((connection.sourceId === CASE_ROOT_ID && !isDocumentationCase()) || visibleIds.has(connection.sourceId)) && visibleIds.has(connection.targetId))
    .map((connection) => ({
      ...connection,
      label: isDocumentationCase() ? "führte zu" : connection.connectionLabel?.trim() || relationTypeDefinition(connection.relationType || "linked").arrow,
      extra: true,
      // An additional connection only enters the report when chosen; otherwise it is drawn dashed.
      canvasOnly: hasOsintReport() && connection.includeInReport !== true && !connection.personAssessment,
    }));
  const edges = [...primaryEdges, ...extraEdges];
  const directions = new Set(edges.map((edge) => `${edge.sourceId}>${edge.targetId}`));
  for (const edge of edges) edge.antiparallel = directions.has(`${edge.targetId}>${edge.sourceId}`);
  return edges;
}

function renderCanvasEdges() {
  ensureCanvasPositions();
  const visibleIds = new Set(project.modules.filter(canvasModuleVisible).map((module) => module.id));
  const edges = canvasConnections(visibleIds);
  const dimensionCache = canvasGroupGeometry || new Map([CASE_ROOT_ID, ...visibleIds].map((id) => [id, graphNodeDimensions(id)]));
  updateCanvasEdgeMarkup(`<defs>${Object.keys(edgeColors).map(color => `<marker id="graphArrow-${color}" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L0,6 L9,3 z" style="fill:var(--edge-color-${color})"></path></marker>`).join('')}</defs>`
    + edges.map((connection) => graphConnectionMarkup(connection, dimensionCache)).join("")
    + visibleGroupArrows(visibleIds).map(arrow => groupArrowMarkup(arrow, dimensionCache)).join(""));
  edgeLayerQueryAll("[data-group-arrow-select]").forEach(edge => {
    const select = () => {
      if (presentationMode || Date.now() < suppressConnectClickUntil) return;
      selectedGroupArrowId = selectedGroupArrowId === edge.dataset.groupArrowSelect ? null : edge.dataset.groupArrowSelect;
      renderCanvasEdges();
    };
    edge.onclick = select;
    edge.onkeydown = event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(); } };
  });
  edgeLayerQueryAll("[data-remove-group-arrow]").forEach(button => {
    const remove = () => armedEdgeRemoval(`group:${button.dataset.removeGroupArrow}`, () => removeGroupArrow(button.dataset.removeGroupArrow));
    button.addEventListener("click", remove);
    button.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") remove(); });
  });
  edgeLayerQueryAll("[data-edge-select]").forEach((edge) => {
    const select = () => {
      if (presentationMode || Date.now() < suppressConnectClickUntil) return;
      selectedExtraConnectionId = null;
      selectedEdgeTargetId = selectedEdgeTargetId === edge.dataset.edgeSelect ? null : edge.dataset.edgeSelect;
      if (selectedEdgeTargetId) {
        selectedModuleId = selectedEdgeTargetId;
        inspectorTab = "relation";
        renderInspector();
        if (document.body.classList.contains("canvas-fullscreen")) {
          document.body.classList.remove("canvas-case-open");
          document.body.classList.add("canvas-details-open");
        }
      } else deselectRelationEditor();
      renderCanvasEdges();
    };
    edge.onclick = select;
    edge.oncontextmenu = event => showEdgeContextMenu(event, edge.dataset.edgeSelect, false);
    edge.ondblclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      selectedExtraConnectionId = null;
      selectedEdgeTargetId = edge.dataset.edgeSelect;
      openModuleDetails(edge.dataset.edgeSelect, "relation");
    };
    edge.onkeydown = (event) => { if (event.key === "Enter" || event.key === " ") select(); };
  });
  edgeLayerQueryAll("[data-remove-edge]").forEach((button) => {
    const remove = () => armedEdgeRemoval(`primary:${button.dataset.removeEdge}`, () => removeCanvasConnection(button.dataset.removeEdge));
    button.addEventListener("click", remove);
    button.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") remove(); });
  });
  edgeLayerQueryAll("[data-extra-edge-select]").forEach((edge) => {
    const select = () => {
      if (presentationMode || Date.now() < suppressConnectClickUntil) return;
      selectedExtraConnectionId = selectedExtraConnectionId === edge.dataset.extraEdgeSelect ? null : edge.dataset.extraEdgeSelect;
      selectedEdgeTargetId = null;
      const connection = project.canvas.connections.find((item) => item.id === selectedExtraConnectionId);
      if (connection) {
        selectedModuleId = connection.targetId;
        inspectorTab = "relation";
        renderInspector();
        if (document.body.classList.contains("canvas-fullscreen")) {
          document.body.classList.remove("canvas-case-open");
          document.body.classList.add("canvas-details-open");
        }
      } else { selectedExtraConnectionId = null; deselectRelationEditor(); }
      renderCanvasEdges();
    };
    edge.onclick = select;
    edge.oncontextmenu = event => showEdgeContextMenu(event, edge.dataset.extraEdgeSelect, true);
    edge.ondblclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      const connection = project.canvas.connections.find((item) => item.id === edge.dataset.extraEdgeSelect);
      if (!connection) return;
      selectedExtraConnectionId = connection.id;
      selectedEdgeTargetId = null;
      openModuleDetails(connection.targetId, "relation");
    };
    edge.onkeydown = (event) => { if (event.key === "Enter" || event.key === " ") select(); };
  });
  edgeLayerQueryAll("[data-remove-extra-edge]").forEach((button) => {
    const remove = () => armedEdgeRemoval(`extra:${button.dataset.removeExtraEdge}`, () => removeExtraCanvasConnection(button.dataset.removeExtraEdge));
    button.addEventListener("click", remove);
    button.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") remove(); });
  });
  edgeLayerQueryAll("[data-rewire-kind]").forEach((handle) => handle.addEventListener("pointerdown", startEdgeRewire));
  // Geometry edits (resize, drag, note growth, layout) invalidate the mini-map.
  scheduleMiniMapRender();
}

function requestCanvasEdgesRender() {
  if (canvasEdgesFrame) return;
  canvasEdgesFrame = requestAnimationFrame(() => {
    canvasEdgesFrame = 0;
    renderCanvasEdges();
    if (!canvasGroupGeometry && project.canvas.groups?.length) {
      fitCanvasGroups();
      for (const group of project.canvas.groups) {
        const box = document.querySelector(`[data-canvas-group="${CSS.escape(group.id)}"]`);
        if (box) {
          box.style.left = `${group.x + CANVAS_ORIGIN.x}px`; box.style.top = `${group.y + CANVAS_ORIGIN.y}px`;
          box.style.width = `${group.width}px`; box.style.height = `${group.height}px`;
        }
      }
    }
  });
}

// A moved endpoint forms a new pair that needs its own assessment. The old
// grade is retired (it matches no pair), so moving the endpoint back later
// does not silently revive an assessment made for different circumstances.
function retireRelationEvaluation(values, sourceId, targetId, nextSourceId, nextTargetId) {
  if (sourceId === nextSourceId && targetId === nextTargetId) return;
  values.relationEvaluation = {version:1, sourceId:'', targetId:'', status:'unresolved'};
}

function rewireCanvasConnection(kind, id, endpoint, nextNodeId, nextSide) {
  const nextModule = project.modules.find(module => module.id === nextNodeId);
  if (nextModule?.type === "todoCard") return showToast("Checklisten sind keine Pfeilendpunkte");
  if (kind === "primary" && isDocumentationCase() && nextModule?.type === "person") {
    return showToast("Personen über einen eigenen Pfeil verbinden");
  }
  if (kind === "extra") {
    const connection = project.canvas.connections.find((item) => item.id === id);
    if (!connection) return;
    if (connection.personAssessment && nextNodeId !== connection[endpoint === 'source' ? 'sourceId' : 'targetId']) return showToast('Eine geprüfte Personenzuordnung kann nicht auf andere Entitäten umgehängt werden. Bitte in der Personenübersicht neu bewerten.');
    const otherId = endpoint === "source" ? connection.targetId : connection.sourceId;
    if (nextNodeId === otherId || (endpoint === "target" && nextNodeId === CASE_ROOT_ID)) return showToast("Dieser Endpunkt ist dort nicht möglich");
    const duplicate = project.canvas.connections.some((item) => item.id !== id && item.sourceId === (endpoint === "source" ? nextNodeId : connection.sourceId) && item.targetId === (endpoint === "target" ? nextNodeId : connection.targetId));
    if (duplicate) return showToast("Diese Verbindung besteht bereits");
    lastHistoryAt = 0;
    retireRelationEvaluation(connection, connection.sourceId, connection.targetId,
      endpoint === "source" ? nextNodeId : connection.sourceId, endpoint === "target" ? nextNodeId : connection.targetId);
    connection[endpoint === "source" ? "sourceId" : "targetId"] = nextNodeId;
    connection[endpoint === "source" ? "fromSide" : "toSide"] = nextSide;
    selectedExtraConnectionId = connection.id;
    selectedEdgeTargetId = null;
    selectedModuleId = connection.targetId;
    renderCanvas();
    renderInspector();
    scheduleSave();
    showToast("Verbindungsendpunkt verschoben");
    return;
  }
  const oldTarget = project.modules.find((module) => module.id === id);
  if (!oldTarget?.values.derivedFromId) return;
  lastHistoryAt = 0;
  retireRelationEvaluation(oldTarget.values, oldTarget.values.derivedFromId, oldTarget.id,
    endpoint === "source" ? nextNodeId : oldTarget.values.derivedFromId, endpoint === "target" ? nextNodeId : oldTarget.id);
  if (endpoint === "source") {
    if (nextNodeId === oldTarget.id) return showToast("Ein Knoten kann nicht mit sich selbst verbunden werden");
    oldTarget.values.derivedFromId = nextNodeId;
    oldTarget.values.connectionFromSide = nextSide;
    syncReportGraph({ notify: true });
    selectedEdgeTargetId = oldTarget.id;
    selectedExtraConnectionId = null;
    selectedModuleId = oldTarget.id;
  } else {
    const nextTarget = project.modules.find((module) => module.id === nextNodeId);
    if (!nextTarget || nextTarget.id === oldTarget.values.derivedFromId) return showToast("Dieser Endpunkt ist dort nicht möglich");
    if (nextTarget.id === oldTarget.id) {
      oldTarget.values.connectionToSide = nextSide;
    } else {
      const relation = {
        sourceId: oldTarget.values.derivedFromId,
        color: safeEdgeColor(oldTarget.values.edgeColor),
        fromSide: oldTarget.values.connectionFromSide || "",
        toSide: nextSide,
        relationBasis: [...(oldTarget.values.relationBasis || [])],
        customRelationBasis: [...(oldTarget.values.customRelationBasis || [])],
        customRelationBasisEnabled: (oldTarget.values.customRelationBasis || []).map((_, index) => oldTarget.values.customRelationBasisEnabled?.[index] !== false),
        relationType: oldTarget.values.relationType || "derived",
        connectionLabel: oldTarget.values.connectionLabel || "",
        ...(oldTarget.values.relationFinding ? { finding: oldTarget.values.relationFinding } : {}),
        includeInReport: oldTarget.values.relationIncludeInReport !== false,
        relationEvaluation: {...oldTarget.values.relationEvaluation},
      };
      oldTarget.values.derivedFromId = "";
      delete oldTarget.values.relationEvaluation;
      oldTarget.values.relationBasis = [];
      oldTarget.values.customRelationBasis = [];
      oldTarget.values.customRelationBasisEnabled = [];
      delete oldTarget.values.connectionFromSide;
      delete oldTarget.values.connectionToSide;
      delete oldTarget.values.relationType;
      delete oldTarget.values.connectionLabel;
      delete oldTarget.values.relationFinding;
      syncReportGraph({ notify: true });
      if (nextTarget.values.derivedFromId) {
        const extra = { id: createId(), targetId: nextTarget.id, ...relation };
        project.canvas.connections.push(extra);
        selectedExtraConnectionId = extra.id;
        selectedEdgeTargetId = null;
      } else {
        nextTarget.values.derivedFromId = relation.sourceId;
        nextTarget.values.connectionFromSide = relation.fromSide;
        nextTarget.values.connectionToSide = relation.toSide;
        nextTarget.values.relationBasis = relation.relationBasis.length ? relation.relationBasis : ["other"];
        nextTarget.values.customRelationBasis = relation.customRelationBasis;
        nextTarget.values.customRelationBasisEnabled = relation.customRelationBasisEnabled;
        nextTarget.values.relationType = relation.relationType;
        nextTarget.values.connectionLabel = relation.connectionLabel;
        if (relation.finding) nextTarget.values.relationFinding = relation.finding; else delete nextTarget.values.relationFinding;
        nextTarget.values.edgeColor = relation.color;
        nextTarget.values.relationEvaluation = relation.relationEvaluation;
        nextTarget.values.relationIncludeInReport = relation.includeInReport;
        syncReportGraph({ notify: true });
        selectedEdgeTargetId = nextTarget.id;
        selectedExtraConnectionId = null;
      }
      selectedModuleId = nextTarget.id;
    }
  }
  renderModules();
  renderInspector();
  scheduleSave();
  showToast("Verbindungsendpunkt verschoben");
}

function startEdgeRewire(event) {
  if (presentationMode || event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  const handle = event.currentTarget;
  const kind = handle.dataset.rewireKind;
  const id = handle.dataset.rewireId;
  const endpoint = handle.dataset.rewireEnd;
  const extra = kind === "extra" ? project.canvas.connections.find((item) => item.id === id) : null;
  const primaryTarget = kind === "primary" ? project.modules.find((module) => module.id === id) : null;
  const sourceId = extra?.sourceId || primaryTarget?.values.derivedFromId;
  const targetId = extra?.targetId || primaryTarget?.id;
  if (!sourceId || !targetId) return;
  const fixedId = endpoint === "source" ? targetId : sourceId;
  const fixedSide = endpoint === "source"
    ? (extra?.toSide || primaryTarget?.values.connectionToSide || automaticConnectionSides(graphNodePosition(sourceId), graphNodePosition(targetId)).to)
    : (extra?.fromSide || primaryTarget?.values.connectionFromSide || automaticConnectionSides(graphNodePosition(sourceId), graphNodePosition(targetId)).from);
  const fixedPoint = graphAnchor(graphNodeSurfacePosition(fixedId), graphNodeDimensions(fixedId), fixedSide);
  const surfaceRect = elements.graphSurface.getBoundingClientRect();
  let moved = false;
  let hoverNode = null;
  elements.graphEdgeOverlay.insertAdjacentHTML("beforeend", `<path id="pendingEdgeRewire" class="graph-edge pending" d="M ${fixedPoint.x} ${fixedPoint.y} L ${fixedPoint.x} ${fixedPoint.y}"></path>`);
  const pendingPath = elements.graphEdgeOverlay.querySelector("#pendingEdgeRewire");
  const clearHover = () => {
    hoverNode?.classList.remove("connection-hover");
    hoverNode = null;
  };
  const move = (moveEvent) => {
    moved ||= Math.hypot(moveEvent.clientX - event.clientX, moveEvent.clientY - event.clientY) > 4;
    const point = { x: (moveEvent.clientX - surfaceRect.left) / canvasZoom, y: (moveEvent.clientY - surfaceRect.top) / canvasZoom };
    pendingPath?.setAttribute("d", endpoint === "source" ? `M ${point.x} ${point.y} L ${fixedPoint.x} ${fixedPoint.y}` : `M ${fixedPoint.x} ${fixedPoint.y} L ${point.x} ${point.y}`);
    const candidate = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest?.("[data-graph-node]");
    if (candidate !== hoverNode) {
      clearHover();
      if (candidate && candidate.dataset.graphNode !== fixedId && (endpoint === "source" || candidate.dataset.graphNode !== CASE_ROOT_ID)) {
        hoverNode = candidate;
        hoverNode.classList.add("connection-hover");
      }
    }
  };
  const stop = (upEvent, cancelled, sameOwner) => {
    const targetNode = document.elementFromPoint(upEvent.clientX, upEvent.clientY)?.closest?.("[data-graph-node]");
    const nextNodeId = targetNode?.dataset.graphNode;
    const nextSide = targetNode ? closestConnectionSide(targetNode, upEvent.clientX, upEvent.clientY) : "";
    clearHover();
    pendingPath?.remove();
    if (!sameOwner) return;
    if (cancelled) { renderCanvasEdges(); return; }
    if (!moved) return;
    suppressConnectClickUntil = Date.now() + 450;
    if (nextNodeId) rewireCanvasConnection(kind, id, endpoint, nextNodeId, nextSide);
    else {
      renderCanvasEdges();
      showToast("Verschieben abgebrochen – Verbindung bleibt unverändert");
    }
  };
  trackCanvasPointerGesture(event, move, stop);
}

// Shared by the canvas and the HTML export.
function caseRootNodeTemplate() {
  if (isDocumentationCase()) return "";
  const rootPosition = graphNodeSurfacePosition(CASE_ROOT_ID);
  const rootText = project.case.providedInfo?.trim() || "";
  const rootColor = project.canvas.rootColor || "#846b2f";
  return `<article class="graph-node case-root has-custom-color ${connectingFromId && connectingFromId !== CASE_ROOT_ID ? "connect-target" : ""}" data-graph-node="${CASE_ROOT_ID}" style="left:${rootPosition.x}px;top:${rootPosition.y}px;--node-color:${escapeHtml(rootColor)}">
    <div class="graph-node-header"><span class="graph-node-icon">i</span><span class="graph-node-heading"><small>Ausgangspunkt</small><strong>Informationsgrundlage</strong></span></div>
    <div class="graph-node-body">${canvasInformationList(rootText)}<div class="graph-node-footer"><span class="badge">Falldaten</span></div></div>
    ${graphConnectionPorts(CASE_ROOT_ID)}
  </article>`;
}

// An empty documentation case has no node to start from: a start point at the
// canvas centre (where the view opens) invites the first card or files.
function documentationStartTemplate() {
  if (!isDocumentationCase() || project.modules.some(module => module.type === "docCard")) return "";
  return `<div class="doc-start-point" style="left:${CANVAS_ORIGIN.x}px;top:${CANVAS_ORIGIN.y}px">
    <strong>Hier beginnt die Dokumentation</strong>
    <span>Dateien hierher ziehen oder ein erstes Kärtchen anlegen. Pfeile „führte zu“ verbinden später die Schritte.</span>
    <div><button type="button" class="button primary small" data-doc-start-card>Erstes Kärtchen anlegen</button><button type="button" class="button secondary small" data-doc-start-files>Dateien ablegen</button></div>
  </div>`;
}

function renderCanvas() {
  ensureCanvasPositions();
  canvasNodeResizeObserver?.disconnect();
  elements.graphNodes.innerHTML = `<div class="graph-origin-label" style="left:${CANVAS_ORIGIN.x + 9}px;top:${CANVAS_ORIGIN.y + 9}px">0 / 0</div>${caseRootNodeTemplate()}${documentationStartTemplate()}${project.modules.filter(canvasModuleVisible).map(graphNodeTemplate).join("")}`;
  elements.graphNodes.querySelector("[data-doc-start-card]")?.addEventListener("click", () => addDocCard({ x: -135, y: -60 }));
  elements.graphNodes.querySelector("[data-doc-start-files]")?.addEventListener("click", () => document.querySelector("#addCanvasFilesButton")?.click());
  renderCanvasEdges();
  updateCanvasFilterStatus();
  // Images and document previews may finish sizing after the initial render.
  // Invalidate geometry on size changes, never on a viewport-only pan/zoom.
  canvasNodeResizeObserver ||= new ResizeObserver(requestCanvasEdgesRender);
  elements.graphNodes.querySelectorAll("[data-graph-node]").forEach((node) => canvasNodeResizeObserver.observe(node));

  elements.graphNodes.querySelectorAll("[data-graph-node]").forEach((node) => {
    if (node.classList.contains("canvas-todo")) {
      bindCanvasTodo(node, project.modules.find(module => module.id === node.dataset.graphNode));
    }
    node.addEventListener("contextmenu", (event) => {
      if (!event.target.closest(".canvas-todo input, .canvas-todo a[data-todo-link]")) showEntityContextMenu(event, node.dataset.graphNode);
    });
    node.addEventListener("dblclick", (event) => {
      if (event.target.closest("button, textarea, input, select, [data-todo-link]")) return;
      event.preventDefault();
      event.stopPropagation();
      if (node.dataset.graphNode === CASE_ROOT_ID) openCaseDetails();
      else openModuleDetails(node.dataset.graphNode);
    });
    node.addEventListener("click", (event) => {
      const link = event.target.closest("[data-canvas-web]");
      if (link) {
        event.stopPropagation();
        const url = inspectorWebAddress(link.dataset.canvasWeb);
        if (url && event.detail < 2 && (!event.detail || !hasCanvasTextSelection())) openInspectorWebLink(url);
        return;
      }
      if (Date.now() < suppressNodeClickUntil) return;
      if (event.target.closest("input, textarea, select, [contenteditable='true']")) return;
      if (event.target.closest("[data-connect-from], [data-node-resize], [data-toggle-node-report], [data-edit-node], [data-open-attachment], [data-toggle-document-preview], .graph-document-inline") || event.target.closest("[data-node-drag]") && event.detail === 0) return;
      const targetId = node.dataset.graphNode;
      if (event.target.closest(".graph-entity-details dd") && hasCanvasTextSelection()) return;
      if (!event.target.closest(".graph-entity-details dd")) clearCanvasTextSelection();
      const wasSelected = selectedModuleId === targetId;
      selectedEdgeTargetId = null;
      selectedExtraConnectionId = null;
      if (presentationMode && document.body.classList.contains("canvas-fullscreen")) {
        presentationTargetId = targetId;
        applyPresentationPath();
        return;
      }
      if (connectingFromId) {
        connectCanvasNodes(connectingFromId, targetId);
        return;
      }
      const multiModifier = event.shiftKey || event.metaKey || event.ctrlKey;
      if (multiModifier && targetId !== CASE_ROOT_ID) {
        if (selectedModuleId && selectedModuleId !== targetId) selectedCanvasNodeIds.add(selectedModuleId);
        if (selectedCanvasNodeIds.has(targetId)) selectedCanvasNodeIds.delete(targetId);
        else selectedCanvasNodeIds.add(targetId);
        selectedModuleId = selectedCanvasNodeIds.has(targetId) ? targetId : [...selectedCanvasNodeIds].at(-1) || null;
        renderInspector();
        renderCanvas();
        showToast(`${selectedCanvasNodeIds.size} Knoten ausgewählt`);
        return;
      }
      selectedCanvasNodeIds.clear();
      if (targetId === CASE_ROOT_ID) {
        openCaseDetails();
      } else {
        selectedModuleId = targetId;
        if (typeof DualReport !== "undefined") DualReport.selectFromCanvas(targetId);
        renderInspector();
        if (wasSelected && event.detail > 1) {
          openModuleDetails(targetId);
          return;
        }
      }
      renderCanvas();
    });
  });
  elements.graphNodes.querySelectorAll("[data-edit-node]").forEach((button) => button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openModuleDetails(button.dataset.editNode, button.hasAttribute('data-open-note-colors') ? 'appearance' : button.hasAttribute('data-open-evidence') ? 'evidence' : 'data');
  }));
  elements.graphNodes.querySelectorAll("[data-toggle-node-report]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const module = project.modules.find((item) => item.id === button.dataset.toggleNodeReport);
      if (!module) return;
      module.values.includeInReport = module.values.includeInReport === false;
      lastHistoryAt = 0;
      renderCanvas();
      if (selectedModuleId === module.id) renderInspector();
      scheduleSave();
      showToast(module.values.includeInReport ? "Entität wird im Bericht ausgegeben" : "Entität bleibt nur im Canvas");
    });
  });
  elements.graphNodes.querySelectorAll("[data-toggle-card-report]").forEach(button => button.addEventListener("click", event => {
    event.stopPropagation();
    const module = project.modules.find(item => item.id === button.dataset.toggleCardReport);
    if (module) setDocCardInReport(module, module.values.reportExcluded === true);
  }));
  elements.graphNodes.querySelectorAll('.graph-evidence-preview').forEach(container => {
    const module = project.modules.find(item => item.id === container.closest('[data-graph-node]').dataset.graphNode);
    if (module) bindEvidencePreview(container, module);
  });
  elements.graphNodes.querySelectorAll("[data-connect-from]").forEach((button) => {
    button.addEventListener("pointerdown", startConnectionDrag);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (Date.now() < suppressConnectClickUntil) return;
      connectingFromId = connectingFromId === button.dataset.connectFrom ? null : button.dataset.connectFrom;
      renderCanvas();
      showToast(connectingFromId ? "Zielknoten anklicken oder den Anschlusskreis dorthin ziehen" : "Verbindung abgebrochen");
    });
  });
  elements.graphNodes.querySelectorAll("[data-graph-node]").forEach((node) => node.addEventListener("pointerdown", startCanvasDrag));
  elements.graphNodes.querySelectorAll("[data-node-resize]").forEach((handle) => handle.addEventListener("pointerdown", startNodeResize));
  elements.graphNodes.querySelectorAll("[data-graph-note]").forEach((editor) => {
    requestAnimationFrame(() => autosizeCanvasNote(editor));
    const module = project.modules.find(item => item.id === editor.dataset.graphNote);
    NoteEditor.bind(editor, (html, text) => {
      module.values.noteHtml = html;
      module.values.text = text;
      // Taking notes never rewrites the used report, even if its text happens
      // to match the previous note. Included notes get a separate proposal.
      autosizeCanvasNote(editor);
      scheduleNoteSave();
    }, () => {
      selectedModuleId = module.id;
      selectedCanvasNodeIds.clear();
      elements.graphNodes.querySelectorAll('[data-graph-node]').forEach(node => node.classList.toggle('selected', node.dataset.graphNode === module.id));
      renderInspector();
      autosizeCanvasNote(editor);
    }, flushNoteSave);
  });
  updateCanvasTransform();
  applyPresentationPath();
  renderCanvasGroups();
  renderCaseExplorer();
  renderCanvasMiniMap();
}

function requestCanvasRender() {
  if (canvasRenderFrame) return;
  canvasRenderFrame = requestAnimationFrame(() => {
    canvasRenderFrame = 0;
    if (workView === "canvas" || document.body.classList.contains("canvas-fullscreen")) renderCanvas();
  });
}

function startConnectionDrag(event) {
  if (presentationMode || event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  const sourceId = event.currentTarget.dataset.connectFrom;
  const fromSide = event.currentTarget.dataset.connectSide || "right";
  const surfaceRect = elements.graphSurface.getBoundingClientRect();
  const startPoint = graphAnchor(graphNodeSurfacePosition(sourceId), graphNodeDimensions(sourceId), fromSide);
  let moved = false;
  let hoverNode = null;
  let hoverSide = null;
  let hoverGroupId = null;
  connectingFromId = sourceId;
  event.currentTarget.classList.add("active");
  elements.graphEdgeOverlay.insertAdjacentHTML("beforeend", `<path id="pendingGraphConnection" class="graph-edge pending" d="M ${startPoint.x} ${startPoint.y} L ${startPoint.x} ${startPoint.y}" marker-end="url(#graphArrow-standard)"></path>`);
  const pendingPath = elements.graphEdgeOverlay.querySelector("#pendingGraphConnection");
  const clearHover = () => {
    hoverNode?.classList.remove("connection-hover");
    hoverNode?.querySelector(".graph-port.target-hover")?.classList.remove("target-hover");
    hoverNode = null;
    hoverSide = null;
  };
  const move = (moveEvent) => {
    if (Math.hypot(moveEvent.clientX - event.clientX, moveEvent.clientY - event.clientY) > 5) moved = true;
    const point = {
      x: (moveEvent.clientX - surfaceRect.left) / canvasZoom,
      y: (moveEvent.clientY - surfaceRect.top) / canvasZoom,
    };
    const vector = graphSideVector(fromSide);
    const bend = Math.max(55, Math.hypot(point.x - startPoint.x, point.y - startPoint.y) * .35);
    pendingPath?.setAttribute("d", `M ${startPoint.x} ${startPoint.y} C ${startPoint.x + vector.x * bend} ${startPoint.y + vector.y * bend}, ${point.x} ${point.y}, ${point.x} ${point.y}`);
    const candidate = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest?.("[data-graph-node]");
    const candidateSide = candidate ? closestConnectionSide(candidate, moveEvent.clientX, moveEvent.clientY) : null;
    // Documentation: over a free spot of a group frame the arrow points to the whole group.
    const group = candidate ? null : canvasGroupAtSurfacePoint(point, sourceId);
    if (group?.id !== hoverGroupId) {
      document.querySelector(".canvas-group.connection-hover")?.classList.remove("connection-hover");
      hoverGroupId = group?.id || null;
      if (hoverGroupId) document.querySelector(`[data-canvas-group="${CSS.escape(hoverGroupId)}"]`)?.classList.add("connection-hover");
    }
    if (candidate !== hoverNode || candidateSide !== hoverSide) {
      clearHover();
      if (candidate && candidate.dataset.graphNode !== sourceId && candidate.dataset.graphNode !== CASE_ROOT_ID) {
        hoverNode = candidate;
        hoverSide = candidateSide;
        hoverNode.classList.add("connection-hover");
        hoverNode.querySelector(`.port-${hoverSide}`)?.classList.add("target-hover");
      }
    }
  };
  const stop = (upEvent, cancelled, sameOwner) => {
    const targetNode = document.elementFromPoint(upEvent.clientX, upEvent.clientY)?.closest?.("[data-graph-node]");
    const targetId = targetNode?.dataset.graphNode;
    const toSide = targetNode ? closestConnectionSide(targetNode, upEvent.clientX, upEvent.clientY) : "";
    clearHover();
    document.querySelector(".canvas-group.connection-hover")?.classList.remove("connection-hover");
    pendingPath?.remove();
    if (!sameOwner) return;
    if (cancelled) { connectingFromId = null; renderCanvas(); return; }
    if (moved) suppressConnectClickUntil = Date.now() + 400;
    const groupTarget = !targetNode && moved ? canvasGroupAtSurfacePoint({ x: (upEvent.clientX - surfaceRect.left) / canvasZoom, y: (upEvent.clientY - surfaceRect.top) / canvasZoom }, sourceId) : null;
    if (groupTarget) connectCanvasGroup(sourceId, groupTarget.id);
    else if (moved && targetId && targetId !== sourceId && targetId !== CASE_ROOT_ID) {
      connectCanvasNodes(sourceId, targetId, fromSide, toSide);
    } else {
      connectingFromId = null;
      if (moved) renderCanvas();
    }
  };
  trackCanvasPointerGesture(event, move, stop);
}

function connectCanvasNodes(sourceId, targetId, fromSide = "", toSide = "") {
  if (!sourceId || sourceId === targetId || targetId === CASE_ROOT_ID) {
    connectingFromId = null;
    renderCanvas();
    return;
  }
  const target = project.modules.find((module) => module.id === targetId);
  const source = project.modules.find((module) => module.id === sourceId);
  if (!target) return;
  if (source?.type === "todoCard" || target.type === "todoCard") {
    connectingFromId = null;
    renderCanvas();
    return;
  }
  const documentationPerson = isDocumentationCase() && (source?.type === "person" || target.type === "person");
  const duplicatePrimary = target.values.derivedFromId === sourceId;
  const duplicateExtra = project.canvas.connections.some((connection) => connection.sourceId === sourceId && connection.targetId === targetId);
  if (duplicatePrimary || duplicateExtra) {
    connectingFromId = null;
    renderCanvas();
    showToast("Diese Verbindung besteht bereits");
    return;
  }
  lastHistoryAt = 0;
  if (isDocumentationCase() && target.values.derivedFromId === CASE_ROOT_ID) delete target.values.derivedFromId;
  // Person arrows must not take the primary predecessor slot of a documentation step.
  if (target.values.derivedFromId || documentationPerson) {
    const relationBasis = source ? suggestRelationBasis(source, target) : ["other"];
    project.canvas.connections.push({
      id: createId(),
      sourceId,
      targetId,
      fromSide: fromSide || "",
      toSide: toSide || "",
      relationBasis: relationBasis.length ? relationBasis : ["other"],
      relationType: documentationPerson ? "derived" : suggestRelationType(source, target),
      connectionLabel: "",
      includeInReport: !documentationPerson,
      attributionStatus: 'existenceOnly',
    });
    selectedModuleId = target.id;
    connectingFromId = null;
    selectedEdgeTargetId = null;
    selectedExtraConnectionId = null;
    renderModules();
    renderInspector();
    scheduleSave();
    showToast(documentationPerson ? "Person und Kärtchen verbunden" : "Zusätzlicher Rechercheweg verbunden");
    return;
  }
  target.values.derivedFromId = sourceId;
  target.values.relationEvaluation = {version:1, sourceId, targetId, status:'existenceOnly'};
  if (fromSide) target.values.connectionFromSide = fromSide;
  else delete target.values.connectionFromSide;
  if (toSide) target.values.connectionToSide = toSide;
  else delete target.values.connectionToSide;
  target.values.relationBasis = source ? suggestRelationBasis(source, target) : ["other"];
  if (!target.values.relationBasis.length) target.values.relationBasis = ["other"];
  target.values.relationType = suggestRelationType(source, target);
  syncReportGraph({ notify: true });
  selectedModuleId = target.id;
  connectingFromId = null;
  selectedEdgeTargetId = null;
  selectedExtraConnectionId = null;
  renderModules();
  renderInspector();
  scheduleSave();
  showToast("Funde miteinander verknüpft");
}

function removeExtraCanvasConnection(connectionId) {
  const connection = project.canvas.connections.find((item) => item.id === connectionId);
  if (!connection) return;
  project.canvas.connections = project.canvas.connections.filter((item) => item.id !== connectionId);
  selectedExtraConnectionId = null;
  selectedEdgeTargetId = null;
  renderCanvas();
  renderInspector();
  scheduleSave();
  showToast("Zusätzliche Verbindung entfernt");
}

function removeCanvasConnection(targetId) {
  const target = project.modules.find((module) => module.id === targetId);
  if (!target) return;
  const regenerateText = target.autoText;
  target.values.derivedFromId = "";
  delete target.values.relationEvaluation;
  target.values.relationBasis = [];
  target.values.customRelationBasis = [];
  target.values.customRelationBasisEnabled = [];
  delete target.values.relationType;
  delete target.values.connectionFromSide;
  delete target.values.connectionToSide;
  delete target.values.connectionLabel;
  delete target.values.relationFinding;
  syncReportGraph({ notify: true });
  selectedModuleId = target.id;
  selectedEdgeTargetId = null;
  selectedExtraConnectionId = null;
  renderModules();
  renderInspector();
  scheduleSave();
  showToast(`Verbindung entfernt – beide Knoten bleiben erhalten${regenerateText ? "" : "; Berichtstext bitte prüfen"}`);
}

function startNodeResize(event) {
  if (event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  const id = event.currentTarget.dataset.nodeResize;
  const module = project.modules.find((item) => item.id === id);
  const node = elements.graphNodes.querySelector(`[data-graph-node="${CSS.escape(id)}"]`);
  if (!module || !node) return;
  const startWidth = node.offsetWidth;
  const startHeight = node.offsetHeight;
  const originX = event.clientX;
  const originY = event.clientY;
  const { width: minWidth, height: minHeight } = canvasNodeMinimums(module);
  const move = (moveEvent) => {
    const width = Math.max(minWidth, Math.min(900, startWidth + (moveEvent.clientX - originX) / canvasZoom));
    const height = Math.max(minHeight, Math.min(900, startHeight + (moveEvent.clientY - originY) / canvasZoom));
    module.values.canvasWidth = Math.round(width);
    node.style.width = `${module.values.canvasWidth}px`;
    node.style.height = "auto";
    if (module.type !== "todoCard") {
      module.values.canvasHeight = Math.round(height);
      node.style.minHeight = `${module.values.canvasHeight}px`;
      node.classList.add("has-custom-height");
    }
    if (module.values.canvasNote) autosizeCanvasNote(node.querySelector('[data-graph-note]'));
    renderCanvasEdges();
  };
  const stop = (_event, _cancelled, sameOwner) => {
    if (!sameOwner) return;
    inspectorTab = "appearance";
    renderInspector();
    if (String(module.values.internalNotes || "").trim()) renderCanvas();
    scheduleSave();
  };
  trackCanvasPointerGesture(event, move, stop);
}

function startCanvasDrag(event) {
  if (event.button !== 0 || event.target.closest("input, textarea, select, button, a, [contenteditable='true'], [data-node-resize], .graph-entity-details dd, .graph-document-inline, video, audio")) return;
  const id = event.currentTarget.dataset.graphNode;
  if (!id) return;
  if (event.shiftKey || event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  if (id !== CASE_ROOT_ID) {
    if (!selectedCanvasNodeIds.has(id)) {
      selectedCanvasNodeIds.clear();
      selectedModuleId = id;
    }
  }
  const movingIds = id !== CASE_ROOT_ID && selectedCanvasNodeIds.has(id) && selectedCanvasNodeIds.size > 1
    ? [...selectedCanvasNodeIds]
    : [id];
  const starts = new Map(movingIds.map((nodeId) => [nodeId, graphNodePosition(nodeId)]));
  const memberRects = project.canvas.groups?.length ? canvasGroupRects() : new Map();
  if (project.canvas.groups?.length) fitCanvasGroups(memberRects);
  const originX = event.clientX;
  const originY = event.clientY;
  let moved = false;
  lastHistoryAt = 0;
  const move = (moveEvent) => {
    moved ||= Math.hypot(moveEvent.clientX - originX, moveEvent.clientY - originY) > 3;
    const requestedX = (moveEvent.clientX - originX) / canvasZoom;
    const requestedY = (moveEvent.clientY - originY) / canvasZoom;
    const constrained = CanvasOrganization.constrainMove(movingIds, memberRects, project.canvas.groups || [], requestedX, requestedY);
    const deltaX = constrained.x, deltaY = constrained.y;
    movingIds.forEach((nodeId) => {
      const start = starts.get(nodeId);
      const node = elements.graphNodes.querySelector(`[data-graph-node="${CSS.escape(nodeId)}"]`);
      const x = start.x + deltaX;
      const y = start.y + deltaY;
      project.canvas.positions[nodeId] = { x, y };
      if (node) {
        node.style.left = `${x + CANVAS_ORIGIN.x}px`;
        node.style.top = `${y + CANVAS_ORIGIN.y}px`;
      }
    });
    requestCanvasEdgesRender();
  };
  const stop = (_event, _cancelled, sameOwner) => {
    if (!sameOwner) return;
    if (moved) {
      suppressNodeClickUntil = Date.now() + 350;
      scheduleSave();
    }
  };
  trackCanvasPointerGesture(event, move, stop);
}

function arrangeCanvas() {
  ensureCanvasPositions();
  project.canvas.positions[CASE_ROOT_ID] = { ...ROOT_LOGICAL_POSITION };
  const depthCache = new Map();
  const depthOf = (module, trail = new Set()) => {
    if (depthCache.has(module.id)) return depthCache.get(module.id);
    if (trail.has(module.id)) return 1;
    const source = project.modules.find((item) => item.id === module.values.derivedFromId);
    const depth = source ? depthOf(source, new Set([...trail, module.id])) + 1 : 1;
    depthCache.set(module.id, depth);
    return depth;
  };
  const depthGroups = new Map();
  project.modules.forEach((module) => {
    const depth = depthOf(module);
    if (!depthGroups.has(depth)) depthGroups.set(depth, []);
    depthGroups.get(depth).push(module);
  });
  depthGroups.forEach((modules, depth) => {
    modules.forEach((module, row) => {
      project.canvas.positions[module.id] = {
        x: 220 + (depth - 1) * 340,
        y: row * 285 - ((modules.length - 1) * 285) / 2 - 58,
      };
    });
  });
  renderCanvas();
  scheduleSave();
  showToast("Canvas automatisch angeordnet");
}

function updateCanvasTransform() {
  const layoutScale = CANVAS_SCALE_MODE === "layout";
  elements.graphSurface.style.transform = layoutScale ? "none" : `scale(${canvasZoom})`;
  elements.graphSurface.style.zoom = layoutScale ? String(canvasZoom) : "";
  document.documentElement.dataset.canvasScaleMode = CANVAS_SCALE_MODE;
  const extent = CanvasViewport.scaledExtent({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT, zoom: canvasZoom });
  elements.graphScrollArea.style.width = `${Math.max(extent.width + CANVAS_SCROLL_MARGIN * 2, elements.graphViewport.clientWidth * 3)}px`;
  elements.graphScrollArea.style.height = `${Math.max(extent.height + CANVAS_SCROLL_MARGIN * 2, elements.graphViewport.clientHeight * 3)}px`;
  updateCanvasCameraOffset();
  elements.graphSurface.classList.toggle('canvas-distant', canvasZoom < .2);
  const textScale = Number(project.canvas?.textScale) || 1;
  elements.graphSurface.style.setProperty("--canvas-text-scale", textScale);
  elements.canvasZoomLabel.textContent = `${Math.round(canvasZoom * 100)} %`;
  if (elements.canvasTextSizeButton) elements.canvasTextSizeButton.textContent = `Text ${Math.round(textScale * 100)} %`;
  const scaleIndex = CANVAS_TEXT_SCALES.indexOf(textScale);
  if (elements.canvasTextSmallerButton) elements.canvasTextSmallerButton.disabled = scaleIndex <= 0;
  if (elements.canvasTextLargerButton) elements.canvasTextLargerButton.disabled = scaleIndex >= CANVAS_TEXT_SCALES.length - 1;
}

function updateCanvasCameraOffset() {
  const divisor = CANVAS_SCALE_MODE === 'layout' ? canvasZoom : 1;
  elements.graphSurface.style.left = `${canvasViewportOffset.x / divisor}px`;
  elements.graphSurface.style.top = `${canvasViewportOffset.y / divisor}px`;
  elements.graphScrollArea.style.backgroundSize = `${22 * canvasZoom}px ${22 * canvasZoom}px`;
  elements.graphScrollArea.style.backgroundPosition = `${canvasViewportOffset.x}px ${canvasViewportOffset.y}px`;
}

function scrollCanvasTo({ left, top }) {
  // A non-finite target would poison the camera offset for the whole session.
  if (!Number.isFinite(left) || !Number.isFinite(top)) return;
  const viewport = elements.graphViewport;
  const x = CanvasViewport.rebaseAxis({ scroll: left, offset: canvasViewportOffset.x, extent: elements.graphScrollArea.offsetWidth, viewport: viewport.clientWidth });
  const y = CanvasViewport.rebaseAxis({ scroll: top, offset: canvasViewportOffset.y, extent: elements.graphScrollArea.offsetHeight, viewport: viewport.clientHeight });
  if (x.offset !== canvasViewportOffset.x || y.offset !== canvasViewportOffset.y) {
    canvasViewportOffset.x = x.offset; canvasViewportOffset.y = y.offset;
    updateCanvasCameraOffset();
  }
  viewport.scrollTo({ left: x.scroll, top: y.scroll, behavior: 'instant' });
  // WebKit rounds scrollbar positions to CSS pixels. Keep that subpixel
  // residual in the transient camera offset, not as a logical-center drift
  // amplified by distant zoom. Never compensate an actual clamp/boundary.
  const residualX = viewport.scrollLeft - x.scroll, residualY = viewport.scrollTop - y.scroll;
  if (Math.abs(residualX) < 1 && Math.abs(residualY) < 1 && (residualX || residualY)) {
    canvasViewportOffset.x += residualX; canvasViewportOffset.y += residualY;
    updateCanvasCameraOffset();
  }
  scheduleMiniMapRender(true);
}

function clampCanvasZoom(value) {
  return CanvasViewport.clampZoom(value);
}

function canvasZoomAnchorAt(clientX, clientY) {
  const rect = elements.graphViewport.getBoundingClientRect();
  const fallback = { x: elements.graphViewport.clientWidth / 2, y: elements.graphViewport.clientHeight / 2 };
  const { x, y } = CanvasViewport.pointInViewport({
    clientX,
    clientY,
    rectLeft: rect.left,
    rectTop: rect.top,
    clientLeft: elements.graphViewport.clientLeft,
    clientTop: elements.graphViewport.clientTop,
    clientWidth: elements.graphViewport.clientWidth,
    clientHeight: elements.graphViewport.clientHeight,
    fallbackX: fallback.x,
    fallbackY: fallback.y,
  });
  return {
    x,
    y,
  };
}

function applyCanvasZoom(nextZoom, anchor = canvasZoomAnchorAt()) {
  const viewport = CanvasViewport.zoomAtPoint({
    scrollLeft: elements.graphViewport.scrollLeft - canvasViewportOffset.x,
    scrollTop: elements.graphViewport.scrollTop - canvasViewportOffset.y,
    zoom: canvasZoom,
    nextZoom,
    pointX: anchor.x,
    pointY: anchor.y,
  });
  canvasZoom = viewport.zoom;
  updateCanvasTransform();
  scrollCanvasTo({ left: viewport.scrollLeft + canvasViewportOffset.x, top: viewport.scrollTop + canvasViewportOffset.y });
  scheduleMiniMapRender(true);
}

function flushCanvasZoom() {
  if (canvasZoomFrame) cancelAnimationFrame(canvasZoomFrame);
  canvasZoomFrame = 0;
  if (pendingCanvasZoomPoint && Math.abs(pendingCanvasZoomFactor - 1) > .000001) {
    applyCanvasZoom(canvasZoom * pendingCanvasZoomFactor, pendingCanvasZoomPoint);
  }
  pendingCanvasZoomFactor = 1;
  pendingCanvasZoomPoint = null;
}

function setCanvasZoom(nextZoom, clientX, clientY) {
  flushCanvasZoom();
  applyCanvasZoom(nextZoom, canvasZoomAnchorAt(clientX, clientY));
}

function queueCanvasZoom(factor, anchor = canvasZoomAnchorAt()) {
  flushCanvasPan();
  if (!pendingCanvasZoomPoint) pendingCanvasZoomPoint = anchor;
  pendingCanvasZoomFactor *= factor;
  if (canvasZoomFrame) return;
  canvasZoomFrame = requestAnimationFrame(flushCanvasZoom);
}

function normalizedWheelDelta(event, value) {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return value * 18;
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) return value * Math.max(320, elements.graphViewport.clientHeight * .85);
  return value;
}

function flushCanvasPan() {
  if (canvasPanFrame) cancelAnimationFrame(canvasPanFrame);
  canvasPanFrame = 0;
  // WebKit snaps scrollbar positions to pixels. Accumulate the fractional
  // wheel movement so it doesn't shift the whole surface and grid each frame.
  const dx = Math.round(pendingCanvasPanX);
  const dy = Math.round(pendingCanvasPanY);
  if (!dx && !dy) return;
  pendingCanvasPanX -= dx;
  pendingCanvasPanY -= dy;
  scrollCanvasTo({ left: elements.graphViewport.scrollLeft + dx, top: elements.graphViewport.scrollTop + dy });
}

function queueCanvasPan(deltaX, deltaY) {
  flushCanvasZoom();
  pendingCanvasPanX += deltaX;
  pendingCanvasPanY += deltaY;
  if (canvasPanFrame) return;
  canvasPanFrame = requestAnimationFrame(flushCanvasPan);
}

function endCanvasWheelInteraction() {
  window.clearTimeout(canvasWheelEndTimer);
  canvasWheelEndTimer = 0;
  flushCanvasZoom();
  flushCanvasPan();
  pendingCanvasPanX = 0;
  pendingCanvasPanY = 0;
  canvasWheelMode = null;
  canvasZoomGestureAnchor = null;
}

function scheduleCanvasWheelEnd() {
  window.clearTimeout(canvasWheelEndTimer);
  canvasWheelEndTimer = window.setTimeout(endCanvasWheelInteraction, 90);
}

function stopCanvasViewportMotion() {
  const left = elements.graphViewport.scrollLeft;
  const top = elements.graphViewport.scrollTop;
  scrollCanvasTo({ left, top, behavior: "instant" });
}

const CANVAS_TEXT_SCALES = [.8, .9, 1, 1.15, 1.3];

function setCanvasTextScale(nextScale) {
  const nearest = CANVAS_TEXT_SCALES.reduce((best, value) => Math.abs(value - nextScale) < Math.abs(best - nextScale) ? value : best, 1);
  project.canvas.textScale = nearest;
  updateCanvasTransform();
  renderCanvasEdges();
  scheduleSave();
  showToast(`Canvas-Textgröße: ${Math.round(nearest * 100)} %`);
}

function stepCanvasTextScale(direction) {
  const current = Number(project.canvas.textScale) || 1;
  const currentIndex = CANVAS_TEXT_SCALES.reduce((bestIndex, value, index) => Math.abs(value - current) < Math.abs(CANVAS_TEXT_SCALES[bestIndex] - current) ? index : bestIndex, 0);
  setCanvasTextScale(CANVAS_TEXT_SCALES[Math.max(0, Math.min(CANVAS_TEXT_SCALES.length - 1, currentIndex + direction))]);
}

function fitCanvasToView(behavior = "smooth") {
  stopCanvasViewportMotion();
  flushCanvasZoom();
  flushCanvasPan();
  ensureCanvasPositions();
  const positions = [...(isDocumentationCase() ? [] : [CASE_ROOT_ID]), ...project.modules.filter(canvasModuleVisible).map(module => module.id)]
    .map(id => ({ ...graphNodePosition(id), ...graphNodeDimensions(id) }));
  positions.push(...(project.canvas.groups || []));
  const edges = elements.graphEdges.getBBox();
  if (edges.width && edges.height) positions.push({ x: edges.x - CANVAS_ORIGIN.x, y: edges.y - CANVAS_ORIGIN.y, width: edges.width, height: edges.height });
  // An empty documentation case has no node: fit the start point at the
  // origin instead of computing a centre from an empty list (NaN camera).
  if (!positions.length) positions.push({ x: -160, y: -90, width: 320, height: 180 });
  const minX = Math.min(...positions.map((position) => position.x)) - 70;
  const minY = Math.min(...positions.map((position) => position.y)) - 70;
  const maxX = Math.max(...positions.map((position) => position.x + position.width)) + 70;
  const maxY = Math.max(...positions.map((position) => position.y + position.height)) + 70;
  const contentWidth = Math.max(420, maxX - minX);
  const contentHeight = Math.max(320, maxY - minY);
  const viewport = elements.graphViewport;
  const fullscreen = document.body.classList.contains("canvas-fullscreen");
  const panel = fullscreen ? null : document.querySelector(".case-panel-open .case-panel, .inspector-panel-open .inspector-panel");
  const frame = viewport.getBoundingClientRect();
  const overlay = panel?.getBoundingClientRect();
  const maxInset = Math.max(0, viewport.clientWidth - 320);
  // In the compact view, reserve the covered part of the canvas when fitting.
  const leftInset = overlay?.width && panel.classList.contains("case-panel")
    ? Math.min(maxInset, Math.max(0, overlay.right - frame.left)) : 0;
  const rightInset = overlay?.width && panel.classList.contains("inspector-panel")
    ? Math.min(maxInset, Math.max(0, frame.right - overlay.left)) : 0;
  const availableWidth = Math.max(320, viewport.clientWidth - leftInset - rightInset - 50);
  const topInset = fullscreen ? document.querySelector('#canvasFocusToolbar').offsetHeight + 16 : 0;
  const availableHeight = Math.max(150, viewport.clientHeight - topInset - 50);
  setCanvasZoom(Math.min(1.3, availableWidth / contentWidth, availableHeight / contentHeight));
  const centerX = CANVAS_ORIGIN.x + (minX + maxX) / 2;
  const centerY = CANVAS_ORIGIN.y + (minY + maxY) / 2;
  scrollCanvasTo({
    left: centerX * canvasZoom - (viewport.clientWidth + leftInset - rightInset) / 2 + canvasViewportOffset.x,
    top: centerY * canvasZoom - (viewport.clientHeight + topInset) / 2 + canvasViewportOffset.y,
    behavior,
  });
}

function goToResearchStart() {
  stopCanvasViewportMotion();
  ensureCanvasPositions();
  const position = graphNodeSurfacePosition(CASE_ROOT_ID);
  const size = graphNodeDimensions(CASE_ROOT_ID);
  const topInset = document.body.classList.contains('canvas-fullscreen') ? elements.canvasFocusToolbar.offsetHeight : 0;
  setCanvasZoom(Math.min(1, Math.max(100, elements.graphViewport.clientHeight - topInset - 80) / size.height));
  restoreCanvasView({ zoom: canvasZoom, centerX: position.x + size.width / 2, centerY: position.y + size.height / 2 - topInset / (2 * canvasZoom) });
  showToast('Informationsgrundlage – Anfang der Recherche');
}

// The node a case view opens on: the case root for OSINT, the first card
// (earliest start of the red thread) for documentation cases.
// New cases (after the case form) and documentation cases open on their first
// node; existing OSINT cases keep opening on the canvas centre as before.
let canvasCenterOnStart = false;
function canvasStartNodeId() {
  if (!isDocumentationCase()) return CASE_ROOT_ID;
  const outline = InvestigationReport.buildOutline(project);
  return outline.startCardId || outline.unconnected[0]?.id || project.modules[0]?.id || "";
}

function centerCanvasOnOrigin(force = false) {
  if (!force && canvasViewProjectId === project.id) return;
  canvasViewProjectId = project.id;
  const owner = project;
  // Wait until the canvas is laid out; while the case form covers it, the
  // viewport has no size yet and centering is retried on the next canvas view.
  requestAnimationFrame(() => {
    if (project !== owner) return;
    if (elements.graphViewport.clientWidth < 80 || elements.graphViewport.clientHeight < 80 || document.body.classList.contains("case-onboarding")) {
      canvasViewProjectId = null;
      return;
    }
    const onStart = canvasCenterOnStart || isDocumentationCase();
    canvasCenterOnStart = false;
    const id = onStart ? canvasStartNodeId() : "";
    if (!id) {
      scrollCanvasTo({ left: CANVAS_ORIGIN.x * canvasZoom - elements.graphViewport.clientWidth / 2 + canvasViewportOffset.x, top: CANVAS_ORIGIN.y * canvasZoom - elements.graphViewport.clientHeight / 2 + canvasViewportOffset.y });
      return;
    }
    const position = graphNodeSurfacePosition(id), size = graphNodeDimensions(id);
    restoreCanvasView({ zoom: canvasZoom, centerX: position.x + size.width / 2, centerY: position.y + size.height / 2 });
  });
}

function goToCanvasOrigin() {
  canvasViewProjectId = project.id;
  scrollCanvasTo({
    left: CANVAS_ORIGIN.x * canvasZoom - elements.graphViewport.clientWidth / 2 + canvasViewportOffset.x,
    top: CANVAS_ORIGIN.y * canvasZoom - elements.graphViewport.clientHeight / 2 + canvasViewportOffset.y,
    behavior: "auto",
  });
  showToast("Canvas-Mitte – ursprünglicher Bezugspunkt");
}

function enterCanvasFullscreen() {
  cancelCanvasGestures();
  clearCanvasTextSelection();
  stopCanvasViewportMotion();
  flushCanvasZoom();
  flushCanvasPan();
  const view = captureCanvasView();
  setWorkView("canvas");
  connectingFromId = null;
  presentationMode = false;
  presentationTargetId = null;
  document.body.classList.add("canvas-fullscreen");
  document.documentElement.classList.add("canvas-fullscreen-root");
  setCanvasToolbarHidden(storedCanvasToolbarHidden(), { remember: false });
  document.body.classList.remove("canvas-details-open", "canvas-case-open");
  elements.focusCaseTitle.textContent = caseDisplayTitle(project);
  elements.presentationModeButton.classList.remove("active");
  renderCanvas();
  restoreCanvasViewAfterLayout(view);
}

// Full-screen toolbar can be hidden; a small button brings it back. The
// toolbar overlays the canvas, so the view never moves. Remembered per device.
const CANVAS_TOOLBAR_HIDDEN_KEY = "osint-berichtsbaukasten.canvas-toolbar-hidden.v1";
function setCanvasToolbarHidden(hidden, { remember = true, focus = false } = {}) {
  document.body.classList.toggle("canvas-toolbar-hidden", hidden);
  if (remember) {
    try { if (hidden) localStorage.setItem(CANVAS_TOOLBAR_HIDDEN_KEY, "1"); else localStorage.removeItem(CANVAS_TOOLBAR_HIDDEN_KEY); } catch { /* optional convenience */ }
  }
  // Both buttons sit inside the scrolling viewport; focusing must not scroll the canvas.
  if (focus) (hidden ? document.querySelector("#showCanvasToolbarButton") : document.querySelector("#hideCanvasToolbarButton"))?.focus({ preventScroll: true });
}
function storedCanvasToolbarHidden() {
  try { return localStorage.getItem(CANVAS_TOOLBAR_HIDDEN_KEY) === "1"; } catch { return false; }
}

function exitCanvasFullscreen() {
  cancelCanvasGestures();
  clearCanvasTextSelection();
  stopCanvasViewportMotion();
  const view = captureCanvasView();
  document.body.classList.remove("canvas-fullscreen", "presentation-active", "canvas-details-open", "canvas-case-open", "canvas-toolbar-hidden");
  document.documentElement.classList.remove("canvas-fullscreen-root");
  presentationMode = false;
  presentationTargetId = null;
  renderCanvas();
  restoreCanvasViewAfterLayout(view);
}

function captureCanvasView() {
  flushCanvasZoom();
  flushCanvasPan();
  return CanvasViewport.captureView({
    scrollLeft: elements.graphViewport.scrollLeft - canvasViewportOffset.x,
    scrollTop: elements.graphViewport.scrollTop - canvasViewportOffset.y,
    clientWidth: elements.graphViewport.clientWidth,
    clientHeight: elements.graphViewport.clientHeight,
    zoom: canvasZoom,
  });
}

function restoreCanvasView(view) {
  if (!view) return;
  const restored = CanvasViewport.restoreView({ ...view, clientWidth: elements.graphViewport.clientWidth, clientHeight: elements.graphViewport.clientHeight });
  canvasZoom = restored.zoom;
  updateCanvasTransform();
  scrollCanvasTo({ left: restored.scrollLeft + canvasViewportOffset.x, top: restored.scrollTop + canvasViewportOffset.y });
  scheduleMiniMapRender(true);
}

function restoreCanvasViewAfterLayout(view) {
  requestAnimationFrame(() => requestAnimationFrame(() => restoreCanvasView(view)));
}

function togglePresentationMode() {
  openResearchOverview('research');
}
