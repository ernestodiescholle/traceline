// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Full dual-monitor report window: the main window stays the single authoritative
// owner of caseStore, project, undo/redo, persistence and native IPC. The second
// window loads the exact same report editor UI with persistence disabled and
// exchanges compact, binary-free, revision-checked diffs over BroadcastChannel.
const DualReport = (() => {
  const params = new URLSearchParams(location.search);
  const clientChannel = params.get("dual") === "report" ? params.get("channel") || "" : "";
  const isClient = /^[a-f0-9]{32}$/.test(clientChannel);
  const DELETE_MARK = { __tlDelete: true };
  const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
  const SELECTION_SYNC_KEY = "traceline.dual-selection-sync.v1";

  let host = null;
  let client = null;
  let suppressSelectBroadcast = false;
  let suppressLocalSync = false;

  function loadSelectionSync() {
    try {
      const saved = localStorage.getItem(SELECTION_SYNC_KEY);
      return saved === null ? true : saved === "true";
    } catch { return true; }
  }

  function saveSelectionSync(value) {
    try { localStorage.setItem(SELECTION_SYNC_KEY, String(Boolean(value))); } catch {}
  }

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function isDeleteMark(value) {
    return isPlainObject(value) && value.__tlDelete === true && Object.keys(value).length === 1;
  }

  function deepClone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function sameValue(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false;
      return true;
    }
    const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
    const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) if (!Object.hasOwn(b, key) || !sameValue(a[key], b[key])) return false;
    return true;
  }

  function stripBinaries(item) {
    return JSON.parse(serializeWithoutBinaries(item));
  }

  function diffObject(base, next) {
    if (sameValue(base, next)) return undefined;
    if (!isPlainObject(base) || !isPlainObject(next)) return deepClone(next);
    const patch = {};
    let changed = false;
    for (const key of Object.keys(base)) {
      if (UNSAFE_KEYS.has(key)) continue;
      if (!Object.hasOwn(next, key) || next[key] === undefined) {
        patch[key] = { ...DELETE_MARK };
        changed = true;
      }
    }
    for (const key of Object.keys(next)) {
      if (UNSAFE_KEYS.has(key) || next[key] === undefined) continue;
      if (!Object.hasOwn(base, key) || base[key] === undefined) {
        patch[key] = deepClone(next[key]);
        changed = true;
      } else {
        const sub = diffObject(base[key], next[key]);
        if (sub !== undefined) {
          patch[key] = sub;
          changed = true;
        }
      }
    }
    return changed ? patch : undefined;
  }

  function applyObjectPatch(target, patch) {
    if (!isPlainObject(target) || !isPlainObject(patch)) return;
    for (const [key, value] of Object.entries(patch)) {
      if (UNSAFE_KEYS.has(key)) continue;
      if (isDeleteMark(value)) delete target[key];
      else if (isPlainObject(value) && isPlainObject(target[key])) applyObjectPatch(target[key], value);
      else target[key] = deepClone(value);
    }
  }

  function projectToPatchShape(snap) {
    const modules = {};
    const order = [];
    for (const mod of Array.isArray(snap.modules) ? snap.modules : []) {
      modules[mod.id] = mod;
      order.push(mod.id);
    }
    return {
      case: snap.case || {},
      report: snap.report || {},
      canvas: snap.canvas || { positions: {}, connections: [], groups: [] },
      moduleOrder: order,
      modules,
    };
  }

  function buildProjectDelta(baseSnap, nextSnap) {
    const base = projectToPatchShape(baseSnap);
    const next = projectToPatchShape(nextSnap);
    const delta = {};
    const touchedPaths = [];
    const labels = new Map();

    const casePatch = diffObject(base.case, next.case);
    if (casePatch) {
      delta.case = casePatch;
      for (const key of Object.keys(casePatch)) {
        const path = `case:${key}`;
        touchedPaths.push(path);
        labels.set(path, `Falldaten (${key})`);
      }
    }

    const reportPatch = diffObject(base.report, next.report);
    if (reportPatch) {
      delta.report = reportPatch;
      for (const key of Object.keys(reportPatch)) {
        if (key === "graph" && isPlainObject(reportPatch.graph?.sections)) {
          for (const secId of Object.keys(reportPatch.graph.sections)) {
            const path = `report:graph:${secId}`;
            touchedPaths.push(path);
            labels.set(path, `Berichtsstand (${secId})`);
          }
        } else if (key === "formats" && isPlainObject(reportPatch.formats)) {
          for (const fKey of Object.keys(reportPatch.formats)) {
            const path = `report:formats:${fKey}`;
            touchedPaths.push(path);
            labels.set(path, `Formatierung (${fKey})`);
          }
        } else {
          const path = `report:${key}`;
          touchedPaths.push(path);
          labels.set(path, `Bericht (${key})`);
        }
      }
    }

    const canvasPatch = diffObject(base.canvas, next.canvas);
    if (canvasPatch) {
      delta.canvas = canvasPatch;
      for (const key of Object.keys(canvasPatch)) {
        const path = `canvas:${key}`;
        touchedPaths.push(path);
        labels.set(path, `Canvas (${key})`);
      }
    }

    if (!sameValue(base.moduleOrder, next.moduleOrder)) {
      delta.moduleOrder = next.moduleOrder;
      touchedPaths.push("moduleOrder");
      labels.set("moduleOrder", "Reihenfolge der Abschnitte");
    }

    const modPatches = {};
    const allIds = new Set([...Object.keys(base.modules), ...Object.keys(next.modules)]);
    for (const id of allIds) {
      const oldMod = base.modules[id];
      const newMod = next.modules[id];
      if (!newMod) {
        modPatches[id] = { ...DELETE_MARK };
        const path = `module:${id}:__deleted`;
        touchedPaths.push(path);
        labels.set(path, `Entität entfernt (${oldMod?.values?.reportHeading || oldMod?.type || id})`);
        continue;
      }
      if (!oldMod) {
        modPatches[id] = { __added: true, module: deepClone(newMod) };
        const path = `module:${id}:__added`;
        touchedPaths.push(path);
        labels.set(path, `Entität hinzugefügt (${newMod.values?.reportHeading || newMod.type || id})`);
        continue;
      }
      const modDiff = diffObject(oldMod, newMod);
      if (!modDiff) continue;
      modPatches[id] = modDiff;
      const displayName = newMod.values?.reportHeading || oldMod.values?.reportHeading || newMod.values?.email || newMod.values?.title || newMod.type || id;
      for (const key of Object.keys(modDiff)) {
        if (key === "values" && isPlainObject(modDiff.values)) {
          for (const vKey of Object.keys(modDiff.values)) {
            const path = `module:${id}:values:${vKey}`;
            touchedPaths.push(path);
            labels.set(path, `${displayName} · ${vKey}`);
          }
        } else {
          const path = `module:${id}:${key}`;
          touchedPaths.push(path);
          labels.set(path, `${displayName} · ${key}`);
        }
      }
    }
    if (Object.keys(modPatches).length) delta.modules = modPatches;
    return { delta, touchedPaths, labels, hasChanges: touchedPaths.length > 0 };
  }

  function getValueAtPath(target, path) {
    const parts = path.split(":");
    if (parts[0] === "case") return target.case?.[parts[1]];
    if (parts[0] === "report") {
      if (parts[1] === "graph") return target.report?.graph?.sections?.[parts[2]];
      if (parts[1] === "formats") return target.report?.formats?.[parts.slice(2).join(":")];
      return target.report?.[parts[1]];
    }
    if (parts[0] === "canvas") return target.canvas?.[parts[1]];
    if (parts[0] === "moduleOrder") return target.modules.map((m) => m.id);
    if (parts[0] === "module") {
      const mod = target.modules.find((m) => m.id === parts[1]);
      if (!mod) return undefined;
      if (parts[2] === "__deleted" || parts[2] === "__added") return mod;
      if (parts[2] === "values") return mod.values?.[parts[3]];
      return mod[parts[2]];
    }
    return undefined;
  }

  function extractPatchValueForPath(delta, path) {
    const parts = path.split(":");
    if (parts[0] === "case") return delta.case?.[parts[1]];
    if (parts[0] === "report") {
      if (parts[1] === "graph") return delta.report?.graph?.sections?.[parts[2]];
      if (parts[1] === "formats") return delta.report?.formats?.[parts.slice(2).join(":")];
      return delta.report?.[parts[1]];
    }
    if (parts[0] === "canvas") return delta.canvas?.[parts[1]];
    if (parts[0] === "moduleOrder") return delta.moduleOrder;
    if (parts[0] === "module") {
      const mp = delta.modules?.[parts[1]];
      if (!mp) return undefined;
      if (isDeleteMark(mp)) return { ...DELETE_MARK };
      if (mp.__added) return mp.module;
      if (parts[2] === "values") return mp.values?.[parts[3]];
      return mp[parts[2]];
    }
    return undefined;
  }

  function assetCacheKey(caseId, workspaceId, asset) {
    const hash = String(asset?.sha256 || "").trim();
    if (!caseId || !asset?.id || !hash) return "";
    const sig = typeof assetStorageSignature === "function" ? assetStorageSignature(asset) : "";
    return `${String(workspaceId || "")}\0${caseId}\0${asset.id}\0${hash}\0${sig}`;
  }

  function mergeAssetBinaries(targetAssets, existingMap) {
    if (!Array.isArray(targetAssets)) return [];
    return targetAssets.map((asset) => {
      const prev = existingMap.get(asset.id);
      const next = deepClone(asset);
      const matches = prev && (typeof sameAssetBinaryIdentity === "function"
        ? sameAssetBinaryIdentity(next, prev)
        : Boolean(next.sha256 && prev.sha256 && next.sha256 === prev.sha256));
      if (matches) {
        if (prev.dataUrl && !next.dataUrl) next.dataUrl = prev.dataUrl;
        if (!next.storageRef && prev.storageRef) next.storageRef = prev.storageRef;
      }
      return next;
    });
  }

  function assetLookup(proj) {
    const map = new Map();
    if (!proj?.modules) return map;
    for (const mod of proj.modules) {
      for (const a of [...(mod.images || []), ...(mod.attachments || [])]) {
        if (a?.id) map.set(a.id, a);
      }
    }
    return map;
  }

  function applyProjectDelta(target, delta, { preservedAssets = assetLookup(target), keepModuleIds = null } = {}) {
    if (!delta || !target) return { removedIds: [], addedIds: [], changedIds: [] };
    const removedIds = [];
    const addedIds = [];
    const changedIds = [];
    if (delta.case) applyObjectPatch(target.case, delta.case);
    if (delta.report) {
      target.report ||= normalizeReportDocument({});
      if (isPlainObject(delta.report.graph?.sections)) {
        target.report.graph ||= { version: 1, sections: Object.create(null) };
        target.report.graph.sections ||= Object.create(null);
      }
      applyObjectPatch(target.report, delta.report);
    }
    if (delta.canvas) applyObjectPatch(target.canvas, delta.canvas);
    if (delta.modules) {
      for (const [id, modPatch] of Object.entries(delta.modules)) {
        if (UNSAFE_KEYS.has(id)) continue;
        if (isDeleteMark(modPatch)) {
          const idx = target.modules.findIndex((m) => m.id === id);
          if (idx >= 0) { target.modules.splice(idx, 1); removedIds.push(id); }
          continue;
        }
        if (modPatch?.__added && isPlainObject(modPatch.module)) {
          if (!target.modules.some((m) => m.id === id)) {
            const added = deepClone(modPatch.module);
            added.images = mergeAssetBinaries(added.images, preservedAssets);
            added.attachments = mergeAssetBinaries(added.attachments, preservedAssets);
            target.modules.push(added);
            addedIds.push(id);
          }
          continue;
        }
        if (keepModuleIds?.has(id)) continue;
        const mod = target.modules.find((m) => m.id === id);
        if (!mod) continue;
        const oldImages = Array.isArray(modPatch.images) ? mergeAssetBinaries(modPatch.images, preservedAssets) : null;
        const oldAttachments = Array.isArray(modPatch.attachments) ? mergeAssetBinaries(modPatch.attachments, preservedAssets) : null;
        const copy = { ...modPatch };
        delete copy.images;
        delete copy.attachments;
        applyObjectPatch(mod, copy);
        if (oldImages) mod.images = oldImages;
        if (oldAttachments) mod.attachments = oldAttachments;
        changedIds.push(id);
      }
    }
    if (Array.isArray(delta.moduleOrder)) {
      const byId = new Map(target.modules.map((m) => [m.id, m]));
      const ordered = [];
      for (const id of delta.moduleOrder) {
        const mod = byId.get(id);
        if (mod) { ordered.push(mod); byId.delete(id); }
      }
      for (const rest of byId.values()) ordered.push(rest);
      target.modules = ordered;
    }
    return { removedIds, addedIds, changedIds };
  }

  function preserveActiveField(target, delta, activeField) {
    if (!activeField || !delta?.modules?.[activeField.id]) return delta;
    const copy = deepClone(delta);
    const mp = copy.modules[activeField.id];
    if (!isPlainObject(mp) || isDeleteMark(mp) || mp.__added) return copy;
    if (activeField.key === "narrative") delete mp.narrative;
    else if (activeField.key === "reportHeading" && mp.values) {
      delete mp.values.reportHeading;
      if (!Object.keys(mp.values).length) delete mp.values;
    }
    if (!Object.keys(mp).length) delete copy.modules[activeField.id];
    if (!Object.keys(copy.modules).length) delete copy.modules;
    return copy;
  }
  function removePathFromDelta(delta, path) {
    const parts = path.split(":");
    if (parts[0] === "case" && delta.case) { delete delta.case[parts[1]]; if (!Object.keys(delta.case).length) delete delta.case; }
    else if (parts[0] === "report" && delta.report) {
      if (parts[1] === "graph" && delta.report.graph?.sections) {
        delete delta.report.graph.sections[parts[2]];
        if (!Object.keys(delta.report.graph.sections).length) delete delta.report.graph;
      } else if (parts[1] === "formats" && delta.report.formats) {
        delete delta.report.formats[parts.slice(2).join(":")];
        if (!Object.keys(delta.report.formats).length) delete delta.report.formats;
      } else {
        delete delta.report[parts[1]];
      }
      if (!Object.keys(delta.report).length) delete delta.report;
    } else if (parts[0] === "canvas" && delta.canvas) { delete delta.canvas[parts[1]]; if (!Object.keys(delta.canvas).length) delete delta.canvas; }
    else if (parts[0] === "moduleOrder") delete delta.moduleOrder;
    else if (parts[0] === "module" && delta.modules) {
      const mp = delta.modules[parts[1]];
      if (!mp) return;
      if (parts[2] === "__deleted" || parts[2] === "__added" || isDeleteMark(mp) || mp.__added) {
        delete delta.modules[parts[1]];
      } else if (parts[2] === "values" && mp.values) {
        delete mp.values[parts[3]];
        if (!Object.keys(mp.values).length) delete mp.values;
      } else {
        delete mp[parts[2]];
      }
      if (mp && !Object.keys(mp).length) delete delta.modules[parts[1]];
      if (!Object.keys(delta.modules).length) delete delta.modules;
    }
  }

  function updateHostButtons() {
    const btn = document.getElementById("dualReportButton");
    if (btn) {
      const open = Boolean(host);
      btn.hidden = isClient || !hasOsintReport() || typeof BroadcastChannel === "undefined";
      btn.textContent = open ? "Berichtsfenster zeigen" : "Bericht in eigenem Fenster öffnen";
      btn.title = open ? "Geöffnetes Berichtsfenster in den Vordergrund holen" : "Vollständigen Berichtseditor in eigenem Fenster öffnen";
      btn.setAttribute("aria-pressed", String(open));
    }
  }

  function applyDualHostUI(open) {
    document.body.classList.toggle("dual-host-active", Boolean(open));
    updateHostButtons();
  }

  // ==================== HOST (MAIN WINDOW) ====================
  async function openHost({ focusId = null } = {}) {
    if (isClient || !hasOsintReport() || typeof BroadcastChannel === "undefined") return false;
    if (host) {
      if (isDesktopApp) await desktopInvoke("companion_report_focus").catch(() => {});
      else host.popup?.focus?.();
      if (focusId) selectFromCanvas(focusId);
      return true;
    }
    const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    const bus = new BroadcastChannel("tl-report-" + key);
    const snapshot = stripBinaries(project);
    const state = {
      key,
      bus,
      caseId: project.id,
      workspaceId: String(project.workspaceId || ""),
      revision: 1,
      baseSnap: snapshot,
      fieldVersions: new Map(),
      selectionSync: loadSelectionSync(),
      popup: null,
      tick: null,
      flushWaiters: [],
      activeFlushes: new Map(),
      dirtyFlushIds: new Set(),
      pendingFocusId: focusId || selectedModuleId || null,
      clientConnected: false,
      startupTimer: null,
      closed: false,
      lastSeen: Date.now(),
    };
    host = state;
    applyDualHostUI(true);

    // Return main window to full Canvas if report overlay was open.
    if (!elements.previewOverlay.hidden) {
      closePreview({ restoreFocus: false });
    }
    if (workView !== "canvas") setWorkView("canvas", false);
    renderCanvas();

    function send(message) {
      if (host !== state || state.closed) return;
      try { state.bus.postMessage({ sessionId: state.key, ...message }); } catch (e) { console.error("DualReport host send failed:", e); }
    }

    function sendSnapshot(reason, extra = {}) {
      state.caseId = project?.id || "";
      state.baseSnap = project ? stripBinaries(project) : null;
      send({
        type: "snapshot",
        reason,
        caseId: state.caseId,
        revision: state.revision,
        snapshot: state.baseSnap,
        selectionSync: state.selectionSync,
        focusId: state.pendingFocusId,
        ...extra,
      });
      state.pendingFocusId = null;
    }

    function recordFieldVersions(paths, rev) {
      for (const p of paths) state.fieldVersions.set(p, rev);
    }

    function handleClientPatch(data) {
      const workspaceMismatch = data.workspaceId !== undefined && String(data.workspaceId || "") !== String(state.workspaceId || "");
      if (!state.caseId || !project || data.caseId !== state.caseId || data.caseId !== project.id || workspaceMismatch) {
        const linkedCase = data.caseId
          ? caseStore?.cases?.find?.((c) => c.id === data.caseId && !c.trashed && caseWorkspaceId(c) === activeWorkspaceId && (data.workspaceId === undefined || String(c.workspaceId || "") === String(data.workspaceId || "")))
          : null;
        send({
          type: "case-mismatch",
          opId: data.opId,
          rejectedCaseId: data.caseId || "",
          rejectedWorkspaceId: String(data.workspaceId ?? ""),
          expectedCaseId: state.caseId || "",
          expectedWorkspaceId: String(state.workspaceId || ""),
          canOpenLinkedCase: Boolean(linkedCase && linkedCase.mode !== "documentation"),
          revision: state.revision,
        });
        return { ok: false, mismatch: true, revision: state.revision };
      }
      const patch = data.changes;
      if (!isPlainObject(patch)) {
        send({ type: "ack", opId: data.opId, revision: state.revision, applied: false });
        return { ok: true, applied: false, conflicts: [], revision: state.revision };
      }
      const baseRevision = Number.isInteger(data.baseRevision) ? data.baseRevision : 0;
      const force = data.force === true;
      const { delta: workingDelta } = { delta: deepClone(patch) };
      const conflicts = [];

      // Collect all candidate paths in this patch.
      const paths = [];
      if (isPlainObject(workingDelta.case)) {
        for (const k of Object.keys(workingDelta.case)) paths.push({ path: `case:${k}`, label: `Falldaten (${k})` });
      }
      if (isPlainObject(workingDelta.report)) {
        for (const k of Object.keys(workingDelta.report)) {
          if (k === "graph" && isPlainObject(workingDelta.report.graph?.sections)) {
            for (const sid of Object.keys(workingDelta.report.graph.sections)) paths.push({ path: `report:graph:${sid}`, label: `Berichtsstand (${sid})` });
          } else if (k === "formats" && isPlainObject(workingDelta.report.formats)) {
            for (const fk of Object.keys(workingDelta.report.formats)) paths.push({ path: `report:formats:${fk}`, label: `Formatierung (${fk})` });
          } else {
            paths.push({ path: `report:${k}`, label: `Bericht (${k})` });
          }
        }
      }
      if (isPlainObject(workingDelta.canvas)) {
        for (const k of Object.keys(workingDelta.canvas)) paths.push({ path: `canvas:${k}`, label: `Canvas (${k})` });
      }
      if (Array.isArray(workingDelta.moduleOrder)) {
        paths.push({ path: "moduleOrder", label: "Reihenfolge der Abschnitte" });
      }
      if (isPlainObject(workingDelta.modules)) {
        for (const [id, mp] of Object.entries(workingDelta.modules)) {
          const mod = project.modules.find((m) => m.id === id);
          const name = mod ? (moduleTitle(mod) || moduleDisplayLabel(mod)) : id;
          if (isDeleteMark(mp)) { paths.push({ path: `module:${id}:__deleted`, label: `${name} (entfernt)` }); continue; }
          if (mp?.__added) { paths.push({ path: `module:${id}:__added`, label: `${name} (neu)` }); continue; }
          if (!mod) {
            // Entity was deleted on host while report edited it. Protect deletion and inform report!
            conflicts.push({
              path: `module:${id}:__deleted`,
              kind: "deleted",
              label: `Entität „${id}“ wurde im Canvas entfernt`,
              localValue: null,
              remoteValue: mp,
            });
            delete workingDelta.modules[id];
            continue;
          }
          for (const key of Object.keys(mp)) {
            if (key === "values" && isPlainObject(mp.values)) {
              for (const vKey of Object.keys(mp.values)) paths.push({ path: `module:${id}:values:${vKey}`, label: `${name} · ${vKey}` });
            } else {
              paths.push({ path: `module:${id}:${key}`, label: `${name} · ${key}` });
            }
          }
        }
      }

      if (!force) {
        for (const { path, label } of paths) {
          // Ignore graph metadata conflicts when text/source itself didn't conflict.
          if (path.startsWith("report:graph:")) continue;
          const lastRev = state.fieldVersions.get(path) || 0;
          if (lastRev > baseRevision) {
            const localValue = getValueAtPath(project, path);
            const remoteValue = extractPatchValueForPath(workingDelta, path);
            if (!sameValue(localValue, remoteValue)) {
              conflicts.push({ path, kind: "modified", label, localValue: deepClone(localValue), remoteValue: deepClone(remoteValue) });
              removePathFromDelta(workingDelta, path);
            }
          }
        }
      }

      const backup = stripBinaries(project);
      const preserved = assetLookup(project);
      const touched = [];
      let applied = false;
      try {
        const hasRemaining = Object.keys(workingDelta).some((k) => {
          const v = workingDelta[k];
          return Array.isArray(v) ? true : (isPlainObject(v) ? Object.keys(v).length > 0 : v !== undefined);
        });
        if (hasRemaining) {
          applyProjectDelta(project, workingDelta, { preservedAssets: preserved });
          // Normalize report graph sections null-prototype safely.
          validatePersistedProject(project);
          const nextSnap = stripBinaries(project);
          const diffInfo = buildProjectDelta(state.baseSnap, nextSnap);
          if (diffInfo.hasChanges) {
            applied = true;
            state.revision++;
            recordFieldVersions(diffInfo.touchedPaths, state.revision);
            state.baseSnap = nextSnap;
            touched.push(...diffInfo.touchedPaths);
            suppressLocalSync = true;
            try {
              scheduleSave();
              if (data.saveImmediate === true) void saveDraft();
            } finally {
              suppressLocalSync = false;
            }
            // Refresh main canvas / inspector without losing canvas typing focus.
            const caseFormEditing = document.hasFocus() && elements.caseForm?.contains(document.activeElement);
            const inspectorEditing = document.hasFocus() && elements.inspector?.contains(document.activeElement);
            if (workingDelta.case && !caseFormEditing) renderCaseForm?.();
            renderModules?.();
            if (!inspectorEditing && selectedModuleId && project.modules.some((m) => m.id === selectedModuleId)) {
              renderInspector?.();
            } else if (selectedModuleId && !project.modules.some((m) => m.id === selectedModuleId)) {
              selectedModuleId = null;
              renderInspector?.();
            }
          }
        }
      } catch (error) {
        // Roll back invalid patch cleanly without losing existing assets.
        const restored = mergeHydratedAssets(normalizeProject(backup), project);
        project = restored;
        const msg = errorText(error, "Änderung konnte nicht übernommen werden.");
        send({ type: "error", opId: data.opId, message: msg, revision: state.revision });
        return { ok: false, error: msg, conflicts, revision: state.revision };
      }

      if (applied) {
        // Notify report of committed revision (and any normalized fields like graph).
        send({
          type: "ack",
          opId: data.opId,
          revision: state.revision,
          applied: true,
          snapshotSync: touched.some((p) => p.startsWith("report:graph:")),
        });
        // Re-sync report graph entry back if main updated it.
        const afterSnap = stripBinaries(project);
        const postDiff = buildProjectDelta(state.baseSnap, afterSnap);
        if (postDiff.hasChanges) {
          state.baseSnap = afterSnap;
          send({ type: "delta", caseId: project.id, revision: state.revision, originOpId: data.opId, changes: postDiff.delta });
        }
      } else {
        send({ type: "ack", opId: data.opId, revision: state.revision, applied: false });
      }

      if (conflicts.length) {
        send({
          type: "conflict",
          opId: data.opId,
          caseId: project.id,
          revision: state.revision,
          conflicts,
        });
      }
      return { ok: conflicts.length === 0, applied, conflicts, revision: state.revision };
    }

    async function handleRpc(data) {
      const reply = (result) => send({ ...result, type: "rpc-result", requestId: data.requestId });
      try {
        switch (data.method) {
          case "getAsset": {
            const hostWorkspace = String(project?.workspaceId || "");
            if (!project || data.caseId !== project.id || String(data.workspaceId || "") !== hostWorkspace) {
              return reply({ ok: false, error: "Beleg gehört nicht zum aktuell geöffneten Vorgang." });
            }
            const target = project.modules?.flatMap((m) => [...(m.images || []), ...(m.attachments || [])]).find((a) => a.id === data.assetId);
            if (!target) return reply({ ok: false, error: "Beleg nicht gefunden." });
            const reqHash = String(data.sha256 || "").trim();
            const curHash = String(target.sha256 || "").trim();
            if ((reqHash || curHash) && reqHash !== curHash) {
              return reply({ ok: false, error: "Beleg-Prüfsumme weicht ab." });
            }
            if (!target.dataUrl) await hydrateProjectAssets(project);
            if (!target.dataUrl) return reply({ ok: false, error: "Belegdaten nicht verfügbar." });
            return reply({
              ok: true,
              caseId: project.id,
              workspaceId: hostWorkspace,
              assetId: target.id,
              sha256: curHash,
              dataUrl: target.dataUrl,
              mimeType: target.type || "",
              name: target.name || "",
            });
          }
          case "addModuleAssets": {
            const hostWorkspace = String(project?.workspaceId || "");
            if (!project || data.caseId !== project.id || String(data.workspaceId || "") !== hostWorkspace) {
              return reply({ ok: false, error: "Vorgang wurde gewechselt – Bild wurde nicht dem falschen Vorgang zugeordnet." });
            }
            const targetMod = project.modules.find((m) => m.id === data.moduleId);
            if (!targetMod) return reply({ ok: false, error: "Zielabschnitt wurde nicht gefunden." });
            const sanitizeAssets = (list) => (Array.isArray(list) ? list : []).filter((a) =>
              a && typeof a === "object" && typeof a.id === "string" && a.id
              && typeof a.dataUrl === "string" && /^data:/i.test(a.dataUrl)
              && (!a.size || Number(a.size) <= 50 * 1024 * 1024)
            ).map((a) => ({
              id: a.id,
              name: String(a.name || "Bild"),
              caption: String(a.caption || ""),
              dataUrl: a.dataUrl,
              addedAt: typeof a.addedAt === "string" ? a.addedAt : new Date().toISOString(),
              type: String(a.type || ""),
              size: Number(a.size) || 0,
              lastModified: Number(a.lastModified) || 0,
              sha256: String(a.sha256 || ""),
              ...(a.includeInReport !== undefined ? { includeInReport: Boolean(a.includeInReport) } : {}),
            }));
            const newImages = sanitizeAssets(data.images);
            const newAttachments = sanitizeAssets(data.attachments);
            targetMod.images ||= [];
            targetMod.attachments ||= [];
            const existingImgIds = new Set(targetMod.images.map((i) => i.id));
            const existingAttIds = new Set(targetMod.attachments.map((i) => i.id));
            const addedImgs = newImages.filter((i) => !existingImgIds.has(i.id));
            const addedAtts = newAttachments.filter((i) => !existingAttIds.has(i.id));
            targetMod.images.push(...addedImgs);
            targetMod.attachments.push(...addedAtts);
            if (addedImgs.length || addedAtts.length) {
              try { await persistProjectAssets(project); } catch (e) { console.error("persistProjectAssets failed:", e); }
              state.revision++;
              state.baseSnap = stripBinaries(project);
              suppressLocalSync = true;
              try {
                scheduleSave();
              } finally {
                suppressLocalSync = false;
              }
              renderModules?.();
              if (selectedModuleId === targetMod.id && !elements.inspector?.contains(document.activeElement)) {
                renderInspector?.();
              }
              if (elements.evidenceGalleryOverlay && !elements.evidenceGalleryOverlay.hidden) {
                renderEvidenceGallery?.();
              }
            }
            return reply({ ok: true, revision: state.revision, added: addedImgs.length + addedAtts.length });
          }
          case "exportPdf": {
            if (!project || data.caseId !== project.id || (data.workspaceId !== undefined && String(data.workspaceId || "") !== String(project.workspaceId || ""))) {
              return reply({ ok: false, error: "Vorgang wurde gewechselt. Bitte den Export erneut starten." });
            }
            if (data.changes) {
              const patchRes = handleClientPatch({ sessionId: state.key, caseId: data.caseId, baseRevision: data.baseRevision ?? state.revision, opId: data.opId || createId(), changes: data.changes });
              if (patchRes?.mismatch) return reply({ ok: false, error: "Vorgang wurde gewechselt. Export wurde angehalten." });
              if (patchRes?.error) return reply({ ok: false, error: "Export angehalten: " + patchRes.error });
              if (patchRes?.conflicts?.length) return reply({ ok: false, error: "Export angehalten: Gleichzeitige Änderung erkannt – bitte zuerst den Konflikt im Berichtsfenster klären." });
            }
            if (Number.isInteger(data.expectedRevision) && state.revision < data.expectedRevision) {
              return reply({ ok: false, error: "Export angehalten: Der Stand im Hauptfenster ist noch nicht vollständig synchronisiert. Bitte erneut versuchen." });
            }
            notifyHostBusy(true);
            try {
              const res = await exportPdfReport();
              return reply({ ok: true, revision: state.revision, ...(res && typeof res === "object" ? res : {}) });
            } finally {
              notifyHostBusy(false);
            }
          }
          case "exportDocx": {
            if (!project || data.caseId !== project.id || (data.workspaceId !== undefined && String(data.workspaceId || "") !== String(project.workspaceId || ""))) {
              return reply({ ok: false, error: "Vorgang wurde gewechselt. Bitte den Export erneut starten." });
            }
            if (data.changes) {
              const patchRes = handleClientPatch({ sessionId: state.key, caseId: data.caseId, baseRevision: data.baseRevision ?? state.revision, opId: data.opId || createId(), changes: data.changes });
              if (patchRes?.mismatch) return reply({ ok: false, error: "Vorgang wurde gewechselt. Export wurde angehalten." });
              if (patchRes?.error) return reply({ ok: false, error: "Export angehalten: " + patchRes.error });
              if (patchRes?.conflicts?.length) return reply({ ok: false, error: "Export angehalten: Gleichzeitige Änderung erkannt – bitte zuerst den Konflikt im Berichtsfenster klären." });
            }
            if (Number.isInteger(data.expectedRevision) && state.revision < data.expectedRevision) {
              return reply({ ok: false, error: "Export angehalten: Der Stand im Hauptfenster ist noch nicht vollständig synchronisiert. Bitte erneut versuchen." });
            }
            notifyHostBusy(true);
            try {
              const res = await exportDocxReport();
              return reply({ ok: true, revision: state.revision, ...(res && typeof res === "object" ? res : {}) });
            } finally {
              notifyHostBusy(false);
            }
          }
          case "saveProfiles": {
            if (!isPlainObject(data.store) || !Array.isArray(data.store.profiles)) return reply({ ok: false, error: "Ungültiger Profilbestand." });
            profileStore = ProfileStore.normalizeStore(data.store, createId);
            await persistProfiles(profileStore);
            send({ type: "profiles-updated", profileStore: deepClone(profileStore) });
            return reply({ ok: true });
          }
          case "openProfileManager": {
            openProfileManager();
            return reply({ ok: true });
          }
          case "llmStatus": {
            if (isDesktopApp) await refreshLocalLlmStatus();
            return reply({ ok: true, settings: deepClone(textGenerationSettings), available: Boolean(isDesktopApp) });
          }
          case "llmGenerate": {
            if (!isDesktopApp) return reply({ ok: false, error: "Lokales Sprachmodell nur in der Desktop-App verfügbar." });
            const output = await desktopInvoke("local_llm_generate", {
              ...data.payload,
              slot: typeof isDocumentationCase === "function" && isDocumentationCase() ? "documentation" : "default",
            });
            return reply({ ok: true, output });
          }
          case "llmCancel": {
            if (isDesktopApp) await desktopInvoke("local_llm_cancel").catch(() => {});
            return reply({ ok: true });
          }
          case "openUrl": {
            if (isDesktopApp && typeof data.url === "string") {
              await desktopInvoke("open_checklist_url", { url: data.url });
              return reply({ ok: true });
            }
            return reply({ ok: false, error: "Nur in der Desktop-App verfügbar." });
          }
          default:
            return reply({ ok: false, error: "Unbekannte Anfrage." });
        }
      } catch (error) {
        return reply({ ok: false, error: errorText(error) });
      }
    }

    bus.onmessage = async ({ data }) => {
      try {
      if (!data || host !== state || state.closed) return;
      state.lastSeen = Date.now();
      if (data.sessionId !== state.key) return;
      if (data.type === "client-ready") {
        state.clientConnected = true;
        clearTimeout(state.startupTimer);
        state.startupTimer = null;
        if (!project || !hasOsintReport() || !state.caseId) {
          state.caseId = "";
          send({ type: "case-closed" });
          return;
        }
        send({
          type: "init",
          caseId: project.id,
          revision: state.revision,
          snapshot: stripBinaries(project),
          profileStore: deepClone(profileStore),
          selectionSync: state.selectionSync,
          isDesktopHost: Boolean(isDesktopApp),
          textGenerationSettings: deepClone(textGenerationSettings),
          focusId: state.pendingFocusId,
        });
        state.pendingFocusId = null;
        return;
      }
      if (!state.clientConnected) return;
      switch (data.type) {
        case "ping":
          send({ type: "pong", revision: state.revision, caseId: state.caseId || "" });
          if (!data.inFlight && state.caseId && project && data.caseId === state.caseId && data.caseId === project.id && Number.isInteger(data.clientRevision) && data.clientRevision < state.revision) {
            sendSnapshot("resync");
          }
          break;
        case "patch":
          handleClientPatch(data);
          break;
        case "flush-dirty": {
          if (data.flushId) state.dirtyFlushIds.add(data.flushId);
          break;
        }
        case "flushed": {
          const waiter = data.flushId ? state.activeFlushes.get(data.flushId) : null;
          if (!waiter) break;
          state.activeFlushes.delete(data.flushId);
          clearTimeout(waiter.timer);
          if (!state.caseId) {
            if (!data.caseId && !data.hasChanges && !data.hasOpenConflict) {
              send({ type: "flush-confirmed", flushId: data.flushId, caseId: "", revision: state.revision, keepLocked: Boolean(waiter.keepLocked) });
              waiter.resolve({ ok: true, reason: "no-case", revision: state.revision });
              break;
            }
            waiter.resolve({
              ok: false,
              reason: "mismatch",
              clientCaseId: data.caseId || "",
              clientWorkspaceId: String(data.workspaceId ?? ""),
              message: "Der Vorgang im Berichtsfenster stimmt nicht mehr mit dem Hauptfenster überein.",
            });
            break;
          }
          if (data.caseId !== state.caseId || String(data.workspaceId ?? "") !== String(state.workspaceId || "")) {
            waiter.resolve({
              ok: false,
              reason: "mismatch",
              clientCaseId: data.caseId || "",
              clientWorkspaceId: String(data.workspaceId ?? ""),
              message: "Der Vorgang im Berichtsfenster stimmt nicht mehr mit dem Hauptfenster überein.",
            });
            break;
          }
          if (data.hasOpenConflict) {
            waiter.resolve({ ok: false, reason: "conflict", message: "Im Berichtsfenster ist noch ein offener Konflikt zu klären." });
            break;
          }
          if (data.changes) {
            const patchRes = handleClientPatch({ ...data, opId: data.opId || createId() });
            if (patchRes?.mismatch) {
              waiter.resolve({ ok: false, reason: "mismatch", message: "Änderung gehörte zu einem anderen Vorgang und wurde abgewiesen." });
              break;
            }
            if (patchRes?.error) {
              waiter.resolve({ ok: false, reason: "error", message: patchRes.error });
              break;
            }
            if (patchRes?.conflicts?.length) {
              waiter.resolve({ ok: false, reason: "conflict", message: "Gleichzeitige Änderung erkannt – bitte zuerst den Konflikt im Berichtsfenster klären." });
              break;
            }
          }
          let saved = false;
          try {
            saved = Boolean(await Promise.race([
              saveDraft(),
              new Promise((resolve) => setTimeout(() => resolve(false), 15000)),
            ]));
          } catch { saved = false; }
          if (!saved) {
            waiter.resolve({ ok: false, reason: "save-failed", message: "Die Änderungen konnten im Hauptfenster nicht gespeichert werden." });
            break;
          }
          if (state.dirtyFlushIds.delete(data.flushId)) {
            waiter.resolve({ ok: false, reason: "dirty", message: "Während des Speicherns gab es weitere Eingaben im Berichtsfenster." });
            break;
          }
          send({ type: "flush-confirmed", flushId: data.flushId, caseId: project.id, revision: state.revision, keepLocked: Boolean(waiter.keepLocked) });
          waiter.resolve({ ok: true, reason: "ok", revision: state.revision });
          break;
        }
        case "history": {
          const workspaceMismatch = data.workspaceId !== undefined && String(data.workspaceId || "") !== String(state.workspaceId || "");
          if (!state.caseId || !project || data.caseId !== state.caseId || data.caseId !== project.id || workspaceMismatch) {
            const linkedCase = data.caseId
              ? caseStore?.cases?.find?.((c) => c.id === data.caseId && !c.trashed && caseWorkspaceId(c) === activeWorkspaceId && (data.workspaceId === undefined || String(c.workspaceId || "") === String(data.workspaceId || "")))
              : null;
            send({
              type: "case-mismatch",
              rejectedCaseId: data.caseId || "",
              rejectedWorkspaceId: String(data.workspaceId ?? ""),
              expectedCaseId: state.caseId || "",
              expectedWorkspaceId: String(state.workspaceId || ""),
              canOpenLinkedCase: Boolean(linkedCase && linkedCase.mode !== "documentation"),
              revision: state.revision,
            });
            return;
          }
          if (applyingHistory) return;
          if (data.action === "undo") await undoProject();
          else if (data.action === "redo") await redoProject();
          state.revision++;
          state.fieldVersions.clear();
          sendSnapshot("history");
          break;
        }
        case "open-linked-case": {
          const requestedCaseId = String(data.caseId || "");
          const linkedCase = requestedCaseId
            ? caseStore?.cases?.find?.((c) => c.id === requestedCaseId && !c.trashed && caseWorkspaceId(c) === activeWorkspaceId && (data.workspaceId === undefined || String(c.workspaceId || "") === String(data.workspaceId || "")) && c.mode !== "documentation")
            : null;
          if (!linkedCase) {
            send({
              type: "linked-case-unavailable",
              caseId: requestedCaseId,
              workspaceId: String(data.workspaceId ?? ""),
              message: "Der verknüpfte Vorgang ist im aktuellen Arbeitsbereich nicht mehr verfügbar.",
            });
            break;
          }
          const alreadyOpen = !elements.caseWorkarea?.hidden && project?.id === linkedCase.id;
          const opened = alreadyOpen ? true : await openCase(linkedCase.id, { skipDualSync: true, skipDualNotify: true });
          if (opened && host === state && !state.closed && project?.id === linkedCase.id) {
            state.caseId = project.id;
            state.workspaceId = String(project.workspaceId || "");
            state.baseSnap = stripBinaries(project);
            state.fieldVersions.clear();
            state.revision++;
            send({
              type: "linked-case-reopened",
              caseId: project.id,
              workspaceId: state.workspaceId,
              revision: state.revision,
            });
            showToast("Verknüpfter Vorgang geöffnet. Änderungen im Berichtsfenster bleiben erhalten.");
          } else if (host === state && !state.closed) {
            send({
              type: "linked-case-unavailable",
              caseId: requestedCaseId,
              workspaceId: String(data.workspaceId ?? ""),
              message: "Der verknüpfte Vorgang konnte im Hauptfenster nicht geöffnet werden.",
            });
          }
          break;
        }
        case "select": {
          const isForce = data.force === true;
          if (!isForce) {
            state.selectionSync = data.selectionSync !== false;
            saveSelectionSync(state.selectionSync);
          }
          const canvasEditing = document.hasFocus()
            && (elements.inspector?.contains(document.activeElement) || elements.caseForm?.contains(document.activeElement))
            && document.activeElement?.matches("input,textarea,select,[contenteditable]");
          if ((isForce || (state.selectionSync && !canvasEditing)) && data.caseId === project?.id && data.id) {
            const exists = project.modules.some((m) => m.id === data.id && !isDocumentBlock(m));
            if (exists) {
              suppressSelectBroadcast = true;
              try {
                if (workView === "canvas") {
                  if ((isForce || selectedModuleId !== data.id) && typeof focusCanvasNode === "function") {
                    focusCanvasNode(data.id, { fitTarget: isForce });
                  }
                } else if (typeof showReportCardOnCanvas === "function") {
                  showReportCardOnCanvas(data.id);
                }
              } finally {
                suppressSelectBroadcast = false;
              }
            }
          }
          break;
        }
        case "request-close-window":
          send({ type: "close-ack" });
          void handleNativeReportCloseRequest();
          break;
        case "selection-sync":
          state.selectionSync = Boolean(data.enabled);
          saveSelectionSync(state.selectionSync);
          break;
        case "rpc":
          await handleRpc(data);
          break;
        case "client-closing":
          if (data.changes) handleClientPatch({ ...data, opId: data.opId || createId() });
          if (saveTimer || noteSaveTimer) saveDraft();
          closeHost(false);
          break;
        case "client-closed":
          closeHost(false);
          break;
        default:
          break;
      }
      } catch (error) {
        console.error("DualReport host message error:", error);
        showToast("Fehler bei der Synchronisierung: " + errorText(error));
      }
    };

    window.addEventListener("pagehide", handleMainPageHide);
    try {
      if (isDesktopApp) {
        await desktopInvoke("companion_report", { channel: key });
        state.startupTimer = setTimeout(() => {
          if (host === state && !state.closed && !state.clientConnected) {
            showToast("Das Berichtsfenster konnte nicht geöffnet werden. Bitte erneut versuchen.");
            closeHost(true);
          }
        }, 8000);
      } else {
        const popup = window.open("index.html?dual=report&channel=" + key, "traceline-report", "popup,width=1360,height=900");
        if (!popup) throw new Error("Zweites Fenster bitte im Browser erlauben.");
        state.popup = popup;
        state.tick = setInterval(() => {
          if (popup.closed) closeHost(false);
        }, 500);
      }
    } catch (error) {
      if (host !== state || state.clientConnected) return host === state;
      closeHost(false);
      showToast(errorText(error));
      return false;
    }
    return true;
  }

  function handleMainPageHide() {
    closeHost(true);
  }

  function closeHost(notify = true) {
    if (!host) return;
    const state = host;
    host = null;
    state.closed = true;
    clearInterval(state.tick);
    clearTimeout(state.startupTimer);
    state.startupTimer = null;
    window.removeEventListener("pagehide", handleMainPageHide);
    const waiters = state.flushWaiters.splice(0);
    waiters.forEach((resolve) => resolve());
    for (const [, waiter] of state.activeFlushes) {
      clearTimeout(waiter.timer);
      waiter.resolve({ ok: false, reason: "closed", message: "Das Berichtsfenster wurde geschlossen." });
    }
    state.activeFlushes.clear();
    if (notify) {
      try { state.bus.postMessage({ type: "host-closing", sessionId: state.key }); } catch {}
      if (isDesktopApp) desktopInvoke("companion_report", { channel: "" }).catch(() => {});
      else try { state.popup?.close(); } catch {}
    }
    try { state.bus.close(); } catch {}
    applyDualHostUI(false);
  }

  function notifyHostSaved() {
    if (!host || suppressLocalSync || isClient || !project) return;
    if (project.id !== host.caseId) return;
    const nextSnap = stripBinaries(project);
    const { delta, touchedPaths, hasChanges } = buildProjectDelta(host.baseSnap, nextSnap);
    if (!hasChanges) return;
    host.revision++;
    for (const p of touchedPaths) host.fieldVersions.set(p, host.revision);
    host.baseSnap = nextSnap;
    try {
      host.bus.postMessage({
        type: "delta",
        sessionId: host.key,
        caseId: project.id,
        revision: host.revision,
        changes: delta,
      });
    } catch {}
  }

  function notifyHostHistoryRestored() {
    if (!host?.clientConnected || isClient || !project) return;
    host.caseId = project.id;
    host.revision++;
    host.fieldVersions.clear();
    host.baseSnap = stripBinaries(project);
    try {
      host.bus.postMessage({
        type: "snapshot",
        reason: "history",
        sessionId: host.key,
        caseId: project.id,
        revision: host.revision,
        snapshot: host.baseSnap,
        selectionSync: host.selectionSync,
      });
    } catch {}
  }

  async function requestClientFlush(options = {}) {
    const { timeoutMs = 6000, reason = "", keepLocked = false } = typeof options === "number" ? { timeoutMs: options } : (options || {});
    if (!host || isClient) return { ok: true, reason: "no-host" };
    if (host.popup?.closed) {
      closeHost(false);
      return { ok: false, reason: "closed", message: "Das Berichtsfenster ist nicht mehr erreichbar." };
    }
    const state = host;
    const flushId = createId();
    const caseId = state.caseId || "";
    const workspaceId = state.workspaceId || "";
    return await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (!state.activeFlushes.delete(flushId)) return;
        resolve({
          ok: false,
          reason: "timeout",
          flushId,
          message: "Das Berichtsfenster hat noch nicht alle Änderungen übertragen. Der aktuelle Vorgang bleibt geöffnet, damit keine Eingaben verloren gehen.",
        });
      }, timeoutMs);
      state.activeFlushes.set(flushId, { resolve, timer, keepLocked });
      try {
        state.bus.postMessage({ type: "request-flush", sessionId: state.key, flushId, caseId, workspaceId, reason });
      } catch {
        clearTimeout(timer);
        state.activeFlushes.delete(flushId);
        resolve({ ok: false, reason: "error", flushId, message: "Das Berichtsfenster konnte nicht erreicht werden." });
      }
    });
  }

  function unlockClientFlush() {
    if (!host || isClient) return;
    try { host.bus.postMessage({ type: "flush-aborted", sessionId: host.key }); } catch {}
  }

  function focusReportWindow() {
    if (!host || isClient) return;
    if (isDesktopApp) desktopInvoke("companion_report_focus").catch(() => {});
    else host.popup?.focus?.();
  }

  function showFlushRecoveryDialog(result, actionLabel) {
    return new Promise((resolve) => {
      document.getElementById("dualFlushDialog")?.remove();
      const dialog = document.createElement("dialog");
      dialog.id = "dualFlushDialog";
      dialog.className = "dual-flush-dialog";
      const heading = document.createElement("h3");
      heading.textContent = result.reason === "conflict"
        ? "Offener Konflikt im Berichtsfenster"
        : result.reason === "save-failed"
          ? "Speichern fehlgeschlagen"
          : "Änderungen werden noch gespeichert";
      const body = document.createElement("p");
      body.textContent = result.message || "Das Berichtsfenster hat noch nicht alle Änderungen übertragen. Der aktuelle Vorgang bleibt geöffnet, damit keine Eingaben verloren gehen.";
      const actions = document.createElement("div");
      actions.className = "dual-conflict-actions";
      const finish = (choice) => { dialog.close(); dialog.remove(); resolve(choice); };
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "button primary small";
      retryBtn.textContent = "Erneut versuchen";
      retryBtn.onclick = () => finish("retry");
      const focusBtn = document.createElement("button");
      focusBtn.type = "button";
      focusBtn.className = "button secondary small";
      focusBtn.textContent = "Zum Bericht";
      focusBtn.onclick = () => { focusReportWindow(); finish("focus"); };
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "button secondary small";
      cancelBtn.textContent = "Abbrechen";
      cancelBtn.onclick = () => finish("cancel");
      actions.append(retryBtn, focusBtn, cancelBtn);
      if (result.reason === "mismatch" && result.clientCaseId) {
        const alreadyOpen = !elements.caseWorkarea?.hidden && project?.id === result.clientCaseId && host?.caseId === result.clientCaseId;
        const linkedCase = !alreadyOpen && caseStore?.cases?.find?.((c) => c.id === result.clientCaseId && !c.trashed && caseWorkspaceId(c) === activeWorkspaceId);
        if (linkedCase) {
          const openLinkedBtn = document.createElement("button");
          openLinkedBtn.type = "button";
          openLinkedBtn.className = "button secondary small";
          openLinkedBtn.textContent = "Verknüpften Vorgang öffnen";
          openLinkedBtn.onclick = () => finish("open-client-case");
          actions.append(openLinkedBtn);
        }
      }
      if (result.reason === "timeout" || result.reason === "closed" || result.reason === "mismatch") {
        const forceBtn = document.createElement("button");
        forceBtn.type = "button";
        forceBtn.className = "button danger small";
        forceBtn.textContent = "Ohne Berichtsfenster fortfahren";
        forceBtn.onclick = async () => {
          const warning = result.reason === "mismatch"
            ? `Der Vorgang im Berichtsfenster stimmt nicht mit dem Hauptfenster überein. Möchtest du „${actionLabel}“ wirklich ohne Bestätigung aus dem Berichtsfenster fortsetzen? Nicht übertragene Eingaben im Berichtsfenster können verloren gehen.`
            : `Das Berichtsfenster reagiert nicht. Möchtest du „${actionLabel}“ wirklich ohne Bestätigung aus dem Berichtsfenster fortsetzen? Nicht übertragene Eingaben im Berichtsfenster können verloren gehen.`;
          const ok = await confirmAction(warning);
          if (ok) finish("force");
        };
        actions.append(forceBtn);
      }
      dialog.addEventListener("cancel", (e) => { e.preventDefault(); finish("cancel"); });
      dialog.append(heading, body, actions);
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  async function ensureSynced(actionLabel = "Vorgangswechsel", { timeoutMs = 6000, interactive = true, keepLocked = false } = {}) {
    if (!host || isClient) return true;
    if (!host.clientConnected) {
      closeHost(true);
      if (!project || projectIsDetached) return true;
      let saved = false;
      try {
        saved = Boolean(await saveDraft());
      } catch { saved = false; }
      if (!saved) {
        showToast("Ausstehende Änderungen im Hauptfenster konnten nicht gespeichert werden.");
        return false;
      }
      return true;
    }
    let dirtyRetries = 0;
    while (host) {
      const result = await requestClientFlush({ timeoutMs, reason: actionLabel, keepLocked });
      if (result.ok) return true;
      if (result.reason === "dirty" && dirtyRetries < 5) {
        dirtyRetries++;
        continue;
      }
      unlockClientFlush();
      if (!interactive) return false;
      const choice = await showFlushRecoveryDialog(result, actionLabel);
      if (choice === "retry") continue;
      if (choice === "open-client-case" && result.clientCaseId) {
        const opened = await openCase(result.clientCaseId, { skipDualSync: true, skipDualNotify: true });
        if (opened && host && project) {
          host.caseId = project.id;
          host.workspaceId = String(project.workspaceId || "");
          host.baseSnap = stripBinaries(project);
          host.fieldVersions.clear();
          host.revision++;
          try {
            host.bus.postMessage({
              type: "linked-case-reopened",
              sessionId: host.key,
              caseId: project.id,
              workspaceId: host.workspaceId,
              revision: host.revision,
            });
          } catch {}
          showToast("Verknüpfter Vorgang geöffnet. Änderungen im Berichtsfenster bleiben erhalten.");
        }
        return false;
      }
      if (choice === "force") {
        closeHost(true);
        return true;
      }
      return false;
    }
    return true;
  }

  let nativeCloseBusy = false;
  async function handleNativeReportCloseRequest() {
    if (nativeCloseBusy) return;
    nativeCloseBusy = true;
    try {
      if (!host || isClient) {
        if (isDesktopApp) await desktopInvoke("companion_report", { channel: "" }).catch(() => {});
        return;
      }
      const ok = await ensureSynced("Berichtsfenster schließen", { keepLocked: true });
      if (ok) closeHost(true);
    } finally { nativeCloseBusy = false; }
  }

  async function handleNativeMainCloseRequest() {
    if (isClient || nativeCloseBusy) return;
    nativeCloseBusy = true;
    try {
      const ok = host ? await ensureSynced("TraceLine beenden", { keepLocked: true }) : await saveDraft();
      if (!ok) return;
      if (host) closeHost(true);
      else if (isDesktopApp) await desktopInvoke("companion_report", { channel: "" }).catch(() => {});
      if (isDesktopApp) await desktopInvoke("companion_main_confirm_close").catch(() => {});
    } finally { nativeCloseBusy = false; }
  }

  if (!isClient && typeof window !== "undefined") {
    const bindNativeClose = () => {
      const listen = window.__TAURI__?.event?.listen;
      if (typeof listen !== "function") return;
      listen("dual-report-close-requested", () => { void handleNativeReportCloseRequest(); }).catch(() => {});
      listen("dual-main-close-requested", () => { void handleNativeMainCloseRequest(); }).catch(() => {});
      listen("dual-report-destroyed", () => { closeHost(false); }).catch(() => {});
    };
    if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", bindNativeClose, { once: true });
    else bindNativeClose();
  }

  function notifyHostCaseSwitched({ closed = false } = {}) {
    if (!host?.clientConnected || isClient) return;
    const noOpenCase = closed || Boolean(elements.caseWorkarea?.hidden) || projectIsDetached || !project || !hasOsintReport();
    if (noOpenCase) {
      host.caseId = "";
      host.workspaceId = String(activeWorkspaceId || "");
      host.baseSnap = null;
      host.fieldVersions.clear();
      try { host.bus.postMessage({ type: "case-closed", sessionId: host.key }); } catch {}
      return;
    }
    host.caseId = project.id;
    host.workspaceId = String(project.workspaceId || "");
    host.revision++;
    host.fieldVersions.clear();
    host.baseSnap = stripBinaries(project);
    try {
      host.bus.postMessage({
        type: "case-switched",
        sessionId: host.key,
        caseId: project.id,
        workspaceId: host.workspaceId,
        revision: host.revision,
        snapshot: host.baseSnap,
        selectionSync: host.selectionSync,
      });
    } catch {}
  }

  let hostBusyCount = 0;
  function notifyHostBusy(busy) {
    if (isClient) return;
    hostBusyCount = busy ? hostBusyCount + 1 : Math.max(0, hostBusyCount - 1);
    if (!host) return;
    try {
      host.bus.postMessage({
        type: "host-busy",
        sessionId: host.key,
        busy: hostBusyCount > 0,
      });
    } catch {}
  }

  function notifyHostProfilesUpdated() {
    if (!host || isClient) return;
    try {
      host.bus.postMessage({
        type: "profiles-updated",
        sessionId: host.key,
        profileStore: deepClone(profileStore),
      });
    } catch {}
  }

  function selectFromCanvas(id) {
    if (!host || isClient || suppressSelectBroadcast || !host.selectionSync || !id || !project) return;
    try {
      host.bus.postMessage({ type: "select", origin: "canvas", sessionId: host.key, caseId: project.id, id });
    } catch {}
  }

  // ==================== CLIENT (REPORT WINDOW) ====================
  function showClientBanner(text, isError = false, action = null) {
    let banner = document.getElementById("dualClientBanner");
    if (!text) {
      if (client?.mismatchProtected && typeof client.openMismatchRecoveryDialog === "function") {
        if (banner?.dataset.mode === "mismatch") return;
        showClientBanner(
          "Der Vorgang im Hauptfenster wurde gewechselt – ungesicherte Änderungen bleiben hier geschützt.",
          true,
          {
            mode: "mismatch",
            label: "Vorgang wiederherstellen",
            onClick: () => client.openMismatchRecoveryDialog(client.mismatchInfo || {}),
          },
        );
        return;
      }
      banner?.remove();
      return;
    }
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "dualClientBanner";
      banner.setAttribute("role", "status");
      document.body.prepend(banner);
    }
    banner.dataset.mode = action?.mode || "transient";
    banner.classList.toggle("error", isError);
    banner.replaceChildren();
    const span = document.createElement("span");
    span.textContent = text;
    banner.append(span);
    const effectiveAction = action?.suppressMismatchAction
      ? null
      : (action || (client?.mismatchProtected && typeof client.openMismatchRecoveryDialog === "function"
        ? {
          label: "Vorgang wiederherstellen",
          onClick: () => client.openMismatchRecoveryDialog(client.mismatchInfo || {}),
        }
        : null));
    if (effectiveAction && typeof effectiveAction.onClick === "function" && effectiveAction.label) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "button secondary small";
      btn.textContent = effectiveAction.label;
      btn.onclick = effectiveAction.onClick;
      banner.append(btn);
    }
  }

  function showConflictDialog(conflicts, revision) {
    document.getElementById("dualConflictDialog")?.remove();
    const dialog = document.createElement("dialog");
    dialog.id = "dualConflictDialog";
    dialog.className = "dual-conflict-dialog";
    const heading = document.createElement("h3");
    heading.textContent = "Gleichzeitige Änderung erkannt";
    const intro = document.createElement("p");
    intro.textContent = "Mindestens ein Feld wurde sowohl im Canvas als auch im Bericht geändert. Beide Fassungen sind geschützt – bitte wählen, welche Fassung übernommen werden soll.";
    dialog.append(heading, intro);

    const list = document.createElement("div");
    list.className = "dual-conflict-list";
    const stringify = (v) => v === undefined ? "(leer)" : typeof v === "string" ? (v || "(leer)") : JSON.stringify(v, null, 2);
    for (const c of conflicts) {
      const card = document.createElement("section");
      card.className = "dual-conflict-item";
      const title = document.createElement("strong");
      title.textContent = c.label || c.path;
      card.append(title);
      if (c.kind === "deleted") {
        const msg = document.createElement("p");
        msg.textContent = "Diese Entität wurde im Canvas entfernt und wird nicht automatisch wiederhergestellt.";
        card.append(msg);
      } else {
        const cols = document.createElement("div");
        cols.className = "dual-conflict-cols";
        const left = document.createElement("div");
        left.innerHTML = `<small>Aktuell im Canvas (gespeichert)</small><pre></pre>`;
        left.querySelector("pre").textContent = stringify(c.localValue);
        const right = document.createElement("div");
        right.innerHTML = `<small>Deine Fassung im Bericht</small><pre></pre>`;
        right.querySelector("pre").textContent = stringify(c.remoteValue);
        cols.append(left, right);
        card.append(cols);
        const actions = document.createElement("div");
        actions.className = "dual-conflict-actions";
        const keepCanvas = document.createElement("button");
        keepCanvas.type = "button";
        keepCanvas.className = "button secondary small";
        keepCanvas.textContent = "Canvas-Fassung behalten";
        keepCanvas.onclick = () => {
          applyPathToProject(project, c.path, c.localValue);
          client.baseSnap = stripBinaries(project);
          card.remove();
          DocumentEditor.syncRemote?.();
          if (!list.children.length) dialog.close();
        };
        const takeReport = document.createElement("button");
        takeReport.type = "button";
        takeReport.className = "button primary small";
        takeReport.textContent = "Berichtsfassung übernehmen";
        takeReport.onclick = () => {
          const forceDelta = buildSinglePathDelta(c.path, c.remoteValue);
          sendPatchImmediate(forceDelta, { force: true, baseRevision: revision });
          card.remove();
          if (!list.children.length) dialog.close();
        };
        actions.append(keepCanvas, takeReport);
        card.append(actions);
      }
      list.append(card);
    }
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "button secondary";
    closeBtn.textContent = "Schließen";
    closeBtn.onclick = () => dialog.close();
    dialog.append(list, closeBtn);
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  }

  function applyPathToProject(target, path, value) {
    const parts = path.split(":");
    if (parts[0] === "case") {
      if (value === undefined) delete target.case[parts[1]];
      else target.case[parts[1]] = deepClone(value);
    } else if (parts[0] === "report") {
      if (parts[1] === "graph") {
        target.report.graph ||= { version: 1, sections: Object.create(null) };
        if (value === undefined) delete target.report.graph.sections[parts[2]];
        else target.report.graph.sections[parts[2]] = deepClone(value);
      } else if (parts[1] === "formats") {
        target.report.formats ||= {};
        const key = parts.slice(2).join(":");
        if (value === undefined) delete target.report.formats[key];
        else target.report.formats[key] = deepClone(value);
      } else {
        if (value === undefined) delete target.report[parts[1]];
        else target.report[parts[1]] = deepClone(value);
      }
    } else if (parts[0] === "canvas") {
      if (value === undefined) delete target.canvas[parts[1]];
      else target.canvas[parts[1]] = deepClone(value);
    } else if (parts[0] === "moduleOrder" && Array.isArray(value)) {
      applyProjectDelta(target, { moduleOrder: value });
    } else if (parts[0] === "module") {
      const mod = target.modules.find((m) => m.id === parts[1]);
      if (!mod) return;
      if (parts[2] === "values") {
        if (value === undefined) delete mod.values[parts[3]];
        else mod.values[parts[3]] = deepClone(value);
      } else {
        if (value === undefined) delete mod[parts[2]];
        else mod[parts[2]] = deepClone(value);
      }
    }
  }

  function buildSinglePathDelta(path, value) {
    const parts = path.split(":");
    const v = value === undefined ? { ...DELETE_MARK } : deepClone(value);
    if (parts[0] === "case") return { case: { [parts[1]]: v } };
    if (parts[0] === "report") {
      if (parts[1] === "graph") return { report: { graph: { sections: { [parts[2]]: v } } } };
      if (parts[1] === "formats") return { report: { formats: { [parts.slice(2).join(":")]: v } } };
      return { report: { [parts[1]]: v } };
    }
    if (parts[0] === "canvas") return { canvas: { [parts[1]]: v } };
    if (parts[0] === "moduleOrder") return { moduleOrder: v };
    if (parts[0] === "module") {
      if (parts[2] === "values") return { modules: { [parts[1]]: { values: { [parts[3]]: v } } } };
      return { modules: { [parts[1]]: { [parts[2]]: v } } };
    }
    return {};
  }

  function sendPatchImmediate(delta, { force = false, baseRevision = client?.revision } = {}) {
    if (!client || !project || client.mismatchProtected) return;
    const opId = createId();
    client.inFlightOp = opId;
    try {
      client.bus.postMessage({
        type: "patch",
        sessionId: client.key,
        caseId: project.id,
        workspaceId: client.workspaceId,
        baseRevision: baseRevision ?? client.revision,
        opId,
        force,
        changes: delta,
      });
    } catch {}
  }

  function startClient() {
    if (!isClient) return;
    document.body.classList.add("dual-report-client");
    document.title = "TraceLine · Bericht";
    elements.previewOverlay.hidden = false;
    elements.previewContent.textContent = "Verbindung zum Hauptfenster wird hergestellt …";
    elements.saveStatus.textContent = "Mit Hauptfenster verbunden";

    const BUSY_WARN_MS = 180000;
    const bus = new BroadcastChannel("tl-report-" + clientChannel);
    client = {
      key: clientChannel,
      bus,
      caseId: "",
      workspaceId: "",
      loadGeneration: 0,
      revision: 0,
      baseSnap: null,
      inFlightOp: null,
      inFlightDeltaPaths: null,
      pendingFlush: false,
      pendingFlushRequests: [],
      pendingFlushSnaps: new Map(),
      flushLocked: false,
      flushLockId: "",
      flushLockTimer: null,
      mismatchProtected: false,
      mismatchInfo: null,
      discardAuthorized: false,
      patchTimer: null,
      assetCache: new Map(),
      rpcWaiters: new Map(),
      selectionSync: loadSelectionSync(),
      isDesktopHost: false,
      hostBusy: false,
      activeLongRpcs: 0,
      lastSyncError: "",
      lastPong: Date.now(),
      pingTimer: null,
    };

    function send(msg) {
      try { client.bus.postMessage({ sessionId: client.key, ...msg }); } catch (e) { console.error("DualReport client send failed:", e); }
    }

    function stripTouchedPaths(rawDelta, excludedPaths) {
      if (!isPlainObject(rawDelta) || !excludedPaths?.size) return rawDelta;
      const out = deepClone(rawDelta);
      if (isPlainObject(out.case)) {
        for (const k of Object.keys(out.case)) if (excludedPaths.has(`case:${k}`)) delete out.case[k];
        if (!Object.keys(out.case).length) delete out.case;
      }
      if (isPlainObject(out.report)) {
        for (const k of Object.keys(out.report)) {
          if (k === "graph" && isPlainObject(out.report.graph?.sections)) {
            for (const sid of Object.keys(out.report.graph.sections)) {
              if (excludedPaths.has(`report:graph:${sid}`)) delete out.report.graph.sections[sid];
            }
            if (!Object.keys(out.report.graph.sections).length) delete out.report.graph;
          } else if (k === "formats" && isPlainObject(out.report.formats)) {
            for (const fk of Object.keys(out.report.formats)) {
              if (excludedPaths.has(`report:formats:${fk}`)) delete out.report.formats[fk];
            }
            if (!Object.keys(out.report.formats).length) delete out.report.formats;
          } else if (excludedPaths.has(`report:${k}`)) {
            delete out.report[k];
          }
        }
        if (!Object.keys(out.report).length) delete out.report;
      }
      if (isPlainObject(out.canvas)) {
        for (const k of Object.keys(out.canvas)) if (excludedPaths.has(`canvas:${k}`)) delete out.canvas[k];
        if (!Object.keys(out.canvas).length) delete out.canvas;
      }
      if (Array.isArray(out.moduleOrder) && excludedPaths.has("moduleOrder")) {
        delete out.moduleOrder;
      }
      if (isPlainObject(out.modules)) {
        for (const [id, modPatch] of Object.entries(out.modules)) {
          if (excludedPaths.has(`module:${id}:__deleted`) || excludedPaths.has(`module:${id}:__added`)) {
            delete out.modules[id];
            continue;
          }
          if (!isPlainObject(modPatch) || modPatch.__added || isDeleteMark(modPatch)) continue;
          for (const key of Object.keys(modPatch)) {
            if (key === "values" && isPlainObject(modPatch.values)) {
              for (const vKey of Object.keys(modPatch.values)) {
                if (excludedPaths.has(`module:${id}:values:${vKey}`)) delete modPatch.values[vKey];
              }
              if (!Object.keys(modPatch.values).length) delete modPatch.values;
            } else if (excludedPaths.has(`module:${id}:${key}`)) {
              delete modPatch[key];
            }
          }
          if (!Object.keys(modPatch).length) delete out.modules[id];
        }
        if (!Object.keys(out.modules).length) delete out.modules;
      }
      return out;
    }

    function hasUnsavedLocalDraft() {
      return Boolean(
        project && client?.baseSnap && client.caseId && project.id === client.caseId
        && buildProjectDelta(client.baseSnap, stripBinaries(project)).hasChanges
      );
    }

    function closeMismatchDialog() {
      document.getElementById("dualMismatchDialog")?.remove();
    }

    function showMismatchRecoveryDialog(info = {}) {
      if (!client) return;
      client.mismatchProtected = true;
      client.mismatchInfo = {
        expectedCaseId: info.expectedCaseId ?? client.mismatchInfo?.expectedCaseId ?? "",
        canOpenLinkedCase: info.canOpenLinkedCase !== undefined
          ? Boolean(info.canOpenLinkedCase)
          : (client.mismatchInfo?.canOpenLinkedCase !== false),
        unavailableMessage: info.unavailableMessage || "",
      };
      showClientBanner(
        "Der Vorgang im Hauptfenster wurde gewechselt – ungesicherte Änderungen bleiben hier geschützt.",
        true,
        {
          mode: "mismatch",
          label: "Vorgang wiederherstellen",
          onClick: () => showMismatchRecoveryDialog(client.mismatchInfo || {}),
        },
      );
      closeMismatchDialog();
      const dialog = document.createElement("dialog");
      dialog.id = "dualMismatchDialog";
      dialog.className = "dual-flush-dialog";
      const heading = document.createElement("h3");
      heading.textContent = "Vorgang im Hauptfenster gewechselt";
      const body = document.createElement("p");
      body.textContent = client.mismatchInfo.unavailableMessage
        ? client.mismatchInfo.unavailableMessage + " Deine noch nicht gespeicherten Änderungen bleiben hier geschützt."
        : "Der Vorgang im Berichtsfenster stimmt nicht mehr mit dem Hauptfenster überein. Deine noch nicht gespeicherten Änderungen bleiben hier geschützt und wurden nicht auf einen anderen Vorgang angewendet.";
      const actions = document.createElement("div");
      actions.className = "dual-conflict-actions";
      if (client.mismatchInfo.canOpenLinkedCase && client.caseId) {
        const openLinkedBtn = document.createElement("button");
        openLinkedBtn.type = "button";
        openLinkedBtn.className = "button primary small";
        openLinkedBtn.textContent = "Verknüpften Vorgang öffnen";
        let resetTimer = null;
        openLinkedBtn.onclick = () => {
          openLinkedBtn.disabled = true;
          clearTimeout(resetTimer);
          resetTimer = setTimeout(() => {
            if (openLinkedBtn.isConnected) openLinkedBtn.disabled = false;
          }, 5000);
          send({
            type: "open-linked-case",
            caseId: client.caseId,
            workspaceId: client.workspaceId,
          });
        };
        actions.append(openLinkedBtn);
      }
      const stayBtn = document.createElement("button");
      stayBtn.type = "button";
      stayBtn.className = "button secondary small";
      stayBtn.textContent = "Im Bericht bleiben";
      stayBtn.onclick = () => {
        dialog.close();
        dialog.remove();
      };
      const discardBtn = document.createElement("button");
      discardBtn.type = "button";
      discardBtn.className = "button danger small";
      discardBtn.textContent = "Entwurf verwerfen und aktuellen Vorgang laden";
      discardBtn.onclick = async () => {
        const ok = await confirmAction("Möchtest du die noch nicht gespeicherten Änderungen im Berichtsfenster wirklich verwerfen und den aktuellen Vorgang aus dem Hauptfenster laden?");
        if (!ok || !client) return;
        client.mismatchProtected = false;
        client.mismatchInfo = null;
        client.discardAuthorized = true;
        client.lastSyncError = "";
        closeMismatchDialog();
        showClientBanner("");
        send({ type: "client-ready" });
      };
      actions.append(stayBtn, discardBtn);
      dialog.addEventListener("cancel", (e) => {
        e.preventDefault();
        dialog.close();
        dialog.remove();
      });
      dialog.append(heading, body, actions);
      document.body.append(dialog);
      dialog.showModal();
    }
    client.openMismatchRecoveryDialog = (info) => showMismatchRecoveryDialog(info);

    function sendQueuedPatch({ saveImmediate = false } = {}) {
      if (!client || !project || !client.baseSnap || project.id !== client.caseId || client.mismatchProtected) return;
      clearTimeout(client.patchTimer);
      client.patchTimer = null;
      if (client.inFlightOp) {
        client.pendingFlush = true;
        return;
      }
      const nextSnap = stripBinaries(project);
      const { delta, touchedPaths, hasChanges } = buildProjectDelta(client.baseSnap, nextSnap);
      if (!hasChanges) {
        client.pendingFlush = false;
        return;
      }
      client.pendingFlush = false;
      client.optimisticSnap = nextSnap;
      client.inFlightDeltaPaths = new Set(touchedPaths);
      const opId = createId();
      client.inFlightOp = opId;
      send({
        type: "patch",
        caseId: client.caseId,
        workspaceId: client.workspaceId,
        baseRevision: client.revision,
        opId,
        saveImmediate,
        changes: delta,
      });
    }

    function setClientFlushLock(locked, flushId = "") {
      if (!client) return;
      clearTimeout(client.flushLockTimer);
      client.flushLockTimer = null;
      client.flushLocked = Boolean(locked);
      client.flushLockId = locked ? flushId : "";
      if (elements.previewOverlay) elements.previewOverlay.inert = Boolean(locked);
      if (locked) {
        if (document.activeElement && elements.previewOverlay?.contains(document.activeElement)) {
          document.activeElement.blur?.();
        }
        client.flushLockTimer = setTimeout(() => setClientFlushLock(false), 15000);
      }
    }

    function fulfillPendingFlushRequests() {
      if (!client || client.inFlightOp || !client.pendingFlushRequests.length) return;
      const queued = client.pendingFlushRequests.splice(0);
      for (const req of queued) {
        clearTimeout(client.patchTimer);
        client.patchTimer = null;
        setClientFlushLock(true, req.flushId);
        const snap = project && client.baseSnap && project.id === client.caseId ? stripBinaries(project) : null;
        const diff = snap ? buildProjectDelta(client.baseSnap, snap) : { hasChanges: false };
        if (diff.hasChanges && req.flushId) client.pendingFlushSnaps.set(req.flushId, snap);
        send({
          type: "flushed",
          flushId: req.flushId,
          caseId: client.caseId,
          workspaceId: client.workspaceId,
          baseRevision: client.revision,
          opId: createId(),
          hasChanges: diff.hasChanges,
          changes: diff.hasChanges ? diff.delta : null,
          hasOpenConflict: Boolean(document.getElementById("dualConflictDialog")),
        });
      }
    }
    client.queuePatch = (immediate = false) => {
      clearTimeout(client.patchTimer);
      if (client?.mismatchProtected) return;
      if (client?.flushLocked && client.flushLockId) {
        send({ type: "flush-dirty", flushId: client.flushLockId, caseId: client.caseId });
      }
      if (immediate) sendQueuedPatch();
      else client.patchTimer = setTimeout(sendQueuedPatch, 80);
    };

    client.flushNow = () => {
      clearTimeout(client.patchTimer);
      client.patchTimer = null;
      sendQueuedPatch();
    };

    async function syncBeforeExport(timeoutMs = 15000) {
      if (!client || !project || !client.baseSnap || project.id !== client.caseId) {
        throw new Error("Kein aktiver Vorgang zum Exportieren verbunden.");
      }
      if (document.getElementById("dualConflictDialog")) {
        throw new Error("Export angehalten: Bitte zuerst den offenen Konflikt im Berichtsfenster klären.");
      }
      if (client.mismatchProtected || document.getElementById("dualMismatchDialog")) {
        throw new Error("Export angehalten: Der Vorgang im Hauptfenster wurde gewechselt. Bitte zuerst die Verknüpfung wiederherstellen oder den Vorgangswechsel klären.");
      }
      const expectedCaseId = project.id;
      const expectedWorkspaceId = String(project.workspaceId || "");
      const expectedGen = client.loadGeneration;
      client.lastSyncError = "";
      const deadline = Date.now() + timeoutMs;
      while (true) {
        if (
          !client || !project || !client.baseSnap
          || project.id !== expectedCaseId
          || String(project.workspaceId || "") !== expectedWorkspaceId
          || client.loadGeneration !== expectedGen
        ) {
          throw new Error("Export angehalten: Der Vorgang wurde gewechselt.");
        }
        if (document.getElementById("dualConflictDialog")) {
          throw new Error("Export angehalten: Gleichzeitige Änderung erkannt – bitte zuerst den Konflikt klären.");
        }
        if (client.lastSyncError) {
          throw new Error("Export angehalten: " + client.lastSyncError);
        }
        if (client.patchTimer) {
          clearTimeout(client.patchTimer);
          client.patchTimer = null;
        }
        if (!client.inFlightOp) {
          const { hasChanges } = buildProjectDelta(client.baseSnap, stripBinaries(project));
          if (hasChanges || client.pendingFlush) {
            sendQueuedPatch();
          } else {
            return {
              ok: true,
              caseId: expectedCaseId,
              workspaceId: expectedWorkspaceId,
              revision: client.revision,
            };
          }
        }
        if (Date.now() >= deadline) {
          throw new Error("Export angehalten: Die letzten Änderungen wurden vom Hauptfenster noch nicht bestätigt. Dein Entwurf bleibt erhalten – bitte kurz warten und den Export erneut versuchen.");
        }
        await new Promise((r) => setTimeout(r, 25));
      }
    }

    client.rpc = (method, payload = {}) => {
      const isExport = method === "exportPdf" || method === "exportDocx";
      const isLong = isExport || method === "llmGenerate";
      const dispatch = (syncInfo = null) => new Promise((resolve, reject) => {
        const requestId = createId();
        const extra = {};
        if (syncInfo) {
          extra.workspaceId = syncInfo.workspaceId;
          extra.expectedRevision = syncInfo.revision;
        }
        if (isExport && !client.inFlightOp && project && client.baseSnap && project.id === client.caseId) {
          const diff = buildProjectDelta(client.baseSnap, stripBinaries(project));
          if (diff.hasChanges) {
            extra.changes = diff.delta;
            extra.baseRevision = client.revision;
            extra.opId = createId();
          }
        }
        if (isLong) {
          client.activeLongRpcs++;
          client.lastPong = Date.now();
          showClientBanner("");
        }
        const finish = () => {
          if (isLong && client) {
            client.activeLongRpcs = Math.max(0, client.activeLongRpcs - 1);
            client.lastPong = Date.now();
          }
        };
        const timer = setTimeout(() => {
          client.rpcWaiters.delete(requestId);
          finish();
          if (isExport && client) client.hostBusy = false;
          reject(new Error("Zeitüberschreitung bei der Antwort vom Hauptfenster."));
        }, method === "llmGenerate" ? 180000 : isExport ? 900000 : 15000);
        client.rpcWaiters.set(requestId, {
          resolve: (res) => {
            finish();
            resolve(res);
          },
          reject: (err) => {
            finish();
            reject(err);
          },
          timer,
        });
        send({ type: "rpc", requestId, method, ...payload, ...extra });
      });
      if (isExport) {
        const timeoutMs = Number.isFinite(payload.syncTimeoutMs) && payload.syncTimeoutMs > 0
          ? payload.syncTimeoutMs
          : 15000;
        return syncBeforeExport(timeoutMs).then((syncInfo) => dispatch(syncInfo));
      }
      return dispatch();
    };

    client.hydrateAssets = async (owner = project) => {
      if (!owner?.modules || owner.id !== client.caseId) return;
      const expectedGen = client.loadGeneration;
      const expectedCaseId = owner.id;
      const expectedWorkspaceId = String(owner.workspaceId || "");
      const missing = [];
      for (const mod of owner.modules) {
        for (const asset of [...(mod.images || []), ...(mod.attachments || [])]) {
          if (!asset?.id) continue;
          const cacheKey = assetCacheKey(expectedCaseId, expectedWorkspaceId, asset);
          if (!asset.dataUrl && cacheKey && client.assetCache.has(cacheKey)) {
            asset.dataUrl = client.assetCache.get(cacheKey);
          }
          if (!asset.dataUrl && !asset.missing) missing.push({ asset, cacheKey });
        }
      }
      await Promise.all(missing.map(async ({ asset, cacheKey }) => {
        try {
          const result = await client.rpc("getAsset", {
            assetId: asset.id,
            caseId: expectedCaseId,
            workspaceId: expectedWorkspaceId,
            sha256: String(asset.sha256 || "").trim(),
          });
          if (
            !result?.dataUrl
            || client.loadGeneration !== expectedGen
            || project !== owner
            || client.caseId !== expectedCaseId
            || client.workspaceId !== expectedWorkspaceId
            || result.caseId !== expectedCaseId
            || String(result.workspaceId || "") !== expectedWorkspaceId
            || result.assetId !== asset.id
          ) return;
          const expectedHash = String(asset.sha256 || "").trim();
          const replyHash = String(result.sha256 || "").trim();
          if ((expectedHash || replyHash) && expectedHash !== replyHash) return;
          asset.dataUrl = result.dataUrl;
          if (cacheKey) client.assetCache.set(cacheKey, result.dataUrl);
        } catch { /* Asset stays unavailable without breaking the report. */ }
      }));
    };

    async function loadSnapshotIntoEditor(snapshot, caseId, revision, { focusId = null, reason = "init" } = {}) {
      showClientBanner("");
      if (snapshot?.profiles) profileStore = ProfileStore.normalizeStore(snapshot.profiles, createId);
      const normalized = normalizeProject(snapshot);
      const nextWorkspaceId = String(normalized.workspaceId || "");
      const sameCaseAndWorkspace = Boolean(
        project
        && project.id === normalized.id
        && String(project.workspaceId || "") === nextWorkspaceId
        && reason !== "switch"
      );
      if (!sameCaseAndWorkspace) {
        client.assetCache.clear();
        // Immediately clear previous case DOM, images and previews BEFORE waiting on new assets (P2-1).
        DocumentEditor.close();
        if (elements.mediaPreviewOverlay && !elements.mediaPreviewOverlay.hidden) {
          elements.mediaPreviewOverlay.hidden = true;
          elements.mediaPreviewContent?.replaceChildren();
        }
        elements.previewOverlay.hidden = false;
        elements.previewReview?.replaceChildren();
        elements.printReport?.replaceChildren();
        elements.previewContent.textContent = "Vorgang wird geladen …";
      }
      if (sameCaseAndWorkspace && reason === "resync" && DocumentEditor.direct()) {
        const expectedGen = client.loadGeneration;
        client.revision = Math.max(client.revision, revision);
        const serverSnap = stripBinaries(normalized);
        const diff = buildProjectDelta(stripBinaries(project), serverSnap);
        client.baseSnap = serverSnap;
        if (diff.hasChanges) {
          const preserved = assetLookup(project);
          const activeField = DocumentEditor.activeEditField?.();
          const safeDelta = activeField ? preserveActiveField(project, diff.delta, activeField) : diff.delta;
          const result = applyProjectDelta(project, safeDelta, { preservedAssets: preserved });
          await client.hydrateAssets(project);
          if (client.loadGeneration !== expectedGen) return;
          syncReportGraph({ notify: false });
          if (result.removedIds.length) DocumentEditor.handleRemovedModules?.(result.removedIds);
          DocumentEditor.syncRemote?.(result);
        }
        // If an active edit (or unsent local change) was preserved, re-queue it against the new server baseSnap.
        if (client.baseSnap && buildProjectDelta(client.baseSnap, stripBinaries(project)).hasChanges) {
          client.queuePatch(false);
        }
        return;
      }
      client.loadGeneration++;
      const expectedGen = client.loadGeneration;
      project = sameCaseAndWorkspace ? mergeHydratedAssets(normalized, project) : normalized;
      for (const a of project.modules.flatMap((m) => [...(m.images || []), ...(m.attachments || [])])) {
        const cacheKey = assetCacheKey(project.id, nextWorkspaceId, a);
        if (!a.dataUrl && cacheKey && client.assetCache.has(cacheKey)) a.dataUrl = client.assetCache.get(cacheKey);
      }
      caseStore = { version: 6, activeCaseId: project.id, cases: [project] };
      client.caseId = project.id;
      client.workspaceId = nextWorkspaceId;
      client.revision = revision;
      client.baseSnap = stripBinaries(project);
      client.inFlightOp = null;
      client.pendingFlush = false;
      client.optimisticSnap = null;
      setClientFlushLock(false);
      await client.hydrateAssets(project);
      if (client.loadGeneration !== expectedGen) return;
      if (sameCaseAndWorkspace && reason === "history" && DocumentEditor.direct()) {
        DocumentEditor.syncOwner?.(project);
        return;
      }
      const printBtn = document.getElementById("systemPrintButton");
      if (printBtn) printBtn.hidden = false;
      if (elements.previewReview) elements.previewReview.hidden = false;
      await loadReportPreview(focusId, true);
    }

    bus.onmessage = async ({ data }) => {
      try {
      if (!data || !client) return;
      if (data.sessionId && data.sessionId !== client.key) return;
      client.lastPong = Date.now();
      switch (data.type) {
        case "init": {
          if (data.profileStore) profileStore = ProfileStore.normalizeStore(data.profileStore, createId);
          client.isDesktopHost = Boolean(data.isDesktopHost);
          if (data.textGenerationSettings) textGenerationSettings = data.textGenerationSettings;
          if (typeof data.selectionSync === "boolean") {
            client.selectionSync = data.selectionSync;
            saveSelectionSync(data.selectionSync);
          }
          const incomingWorkspaceId = String(data.workspaceId ?? data.snapshot?.workspaceId ?? "");
          const differs = Boolean(client.caseId && (data.caseId !== client.caseId || incomingWorkspaceId !== client.workspaceId));
          if (!client.discardAuthorized && differs && (client.mismatchProtected || hasUnsavedLocalDraft())) {
            showMismatchRecoveryDialog({ expectedCaseId: data.caseId || "", canOpenLinkedCase: true });
            break;
          }
          client.discardAuthorized = false;
          client.mismatchProtected = false;
          client.mismatchInfo = null;
          closeMismatchDialog();
          await loadSnapshotIntoEditor(data.snapshot, data.caseId, data.revision, { focusId: data.focusId, reason: "init" });
          break;
        }
        case "case-switched": {
          const incomingWorkspaceId = String(data.workspaceId ?? data.snapshot?.workspaceId ?? "");
          const differs = Boolean(client.caseId && (data.caseId !== client.caseId || incomingWorkspaceId !== client.workspaceId));
          if (!client.discardAuthorized && differs && (client.mismatchProtected || hasUnsavedLocalDraft())) {
            showMismatchRecoveryDialog({ expectedCaseId: data.caseId || "", canOpenLinkedCase: true });
            break;
          }
          client.discardAuthorized = false;
          client.mismatchProtected = false;
          client.mismatchInfo = null;
          closeMismatchDialog();
          await loadSnapshotIntoEditor(data.snapshot, data.caseId, data.revision, { reason: "switch" });
          showToast("Vorgang im Hauptfenster gewechselt.");
          break;
        }
        case "case-closed":
          if (!client.discardAuthorized && (client.mismatchProtected || hasUnsavedLocalDraft())) {
            showMismatchRecoveryDialog({ expectedCaseId: "", canOpenLinkedCase: true });
            break;
          }
          client.discardAuthorized = false;
          client.mismatchProtected = false;
          client.mismatchInfo = null;
          closeMismatchDialog();
          showClientBanner("");
          setClientFlushLock(false);
          client.loadGeneration++;
          client.assetCache.clear();
          project = null;
          client.caseId = "";
          client.workspaceId = "";
          client.baseSnap = null;
          DocumentEditor.close();
          if (elements.mediaPreviewOverlay && !elements.mediaPreviewOverlay.hidden) {
            elements.mediaPreviewOverlay.hidden = true;
            elements.mediaPreviewContent?.replaceChildren();
          }
          elements.previewReview?.replaceChildren();
          elements.printReport?.replaceChildren();
          elements.previewOverlay.hidden = false;
          const closeBtn = document.getElementById("closePreviewButton");
          if (closeBtn) closeBtn.textContent = "Fenster schließen";
          const titleEl = document.getElementById("previewTitle");
          if (titleEl) titleEl.textContent = "Berichtsfenster";
          const hintEl = document.getElementById("documentHint");
          if (hintEl) hintEl.textContent = " Kein OSINT-Vorgang geöffnet";
          const printBtn = document.getElementById("systemPrintButton");
          if (printBtn) printBtn.hidden = true;
          if (elements.previewReview) elements.previewReview.hidden = true;
          elements.previewContent.textContent = "Im Hauptfenster ist derzeit kein OSINT-Vorgang geöffnet.";
          break;
        case "snapshot": {
          const incomingWorkspaceId = String(data.workspaceId ?? data.snapshot?.workspaceId ?? "");
          const differs = Boolean(client.caseId && (data.caseId !== client.caseId || incomingWorkspaceId !== client.workspaceId));
          if (!client.discardAuthorized && differs && (client.mismatchProtected || hasUnsavedLocalDraft())) {
            showMismatchRecoveryDialog({ expectedCaseId: data.caseId || "", canOpenLinkedCase: true });
            break;
          }
          if (client.mismatchProtected && !differs) break;
          client.discardAuthorized = false;
          await loadSnapshotIntoEditor(data.snapshot, data.caseId, data.revision, { reason: data.reason || "snapshot" });
          break;
        }
        case "ack":
          if (data.opId === client.inFlightOp) {
            client.inFlightOp = null;
            client.inFlightDeltaPaths = null;
            if (data.applied && client.optimisticSnap) {
              client.baseSnap = client.optimisticSnap;
            }
            client.optimisticSnap = null;
            client.revision = Math.max(client.revision, data.revision || client.revision);
            if (client.pendingFlushRequests.length) fulfillPendingFlushRequests();
            else if (client.pendingFlush) sendQueuedPatch();
          }
          break;
        case "delta": {
          if (data.caseId !== client.caseId || !project) return;
          client.revision = Math.max(client.revision, data.revision || client.revision);
          const preserved = assetLookup(project);
          const activeField = data.originOpId !== client.inFlightOp ? DocumentEditor.activeEditField?.() : null;
          const safeDelta = activeField ? preserveActiveField(project, data.changes, activeField) : data.changes;
          const result = applyProjectDelta(project, safeDelta, { preservedAssets: preserved });
          // Update baseSnap and optimisticSnap for non-overlapping paths so an in-flight ack cannot drop a host delta.
          const nonInFlightDelta = client.inFlightDeltaPaths?.size ? stripTouchedPaths(safeDelta, client.inFlightDeltaPaths) : safeDelta;
          const applyToSnap = (snap) => {
            if (!snap || !isPlainObject(nonInFlightDelta) || !Object.keys(nonInFlightDelta).length) return;
            const holder = { case: snap.case || {}, report: snap.report || {}, canvas: snap.canvas || {}, modules: snap.modules || [] };
            applyProjectDelta(holder, nonInFlightDelta);
            snap.case = holder.case;
            snap.report = holder.report;
            snap.canvas = holder.canvas;
            snap.modules = holder.modules;
          };
          applyToSnap(client.baseSnap);
          applyToSnap(client.optimisticSnap);
          await client.hydrateAssets(project);
          syncReportGraph({ notify: false });
          if (result.removedIds.length) DocumentEditor.handleRemovedModules?.(result.removedIds);
          if (data.originOpId !== undefined) return;
          const logoChanged = Boolean(data.changes?.case && (Object.hasOwn(data.changes.case, "logo") || Object.hasOwn(data.changes.case, "reportProfileId")));
          if (logoChanged && typeof availableReportLogo === "function") {
            result.logo = await availableReportLogo(project.case);
          }
          DocumentEditor.syncRemote?.(result);
          break;
        }
        case "conflict":
          client.inFlightOp = null;
          client.inFlightDeltaPaths = null;
          client.optimisticSnap = null;
          client.revision = Math.max(client.revision, data.revision || client.revision);
          if (Array.isArray(data.conflicts) && data.conflicts.length) {
            showConflictDialog(data.conflicts, data.revision);
          }
          fulfillPendingFlushRequests();
          break;
        case "case-mismatch":
          client.inFlightOp = null;
          client.inFlightDeltaPaths = null;
          client.optimisticSnap = null;
          clearTimeout(client.patchTimer);
          client.patchTimer = null;
          client.pendingFlush = false;
          client.lastSyncError = "Der Vorgang wurde im Hauptfenster gewechselt.";
          if (!hasUnsavedLocalDraft() && !client.mismatchProtected) {
            client.pendingFlushRequests.length = 0;
            client.pendingFlushSnaps.clear();
            showToast("Der Vorgang wurde im Hauptfenster gewechselt. Ansicht wird aktualisiert.");
            send({ type: "client-ready" });
            break;
          }
          client.mismatchProtected = true;
          if (client.pendingFlushRequests.length) {
            fulfillPendingFlushRequests();
          } else {
            showMismatchRecoveryDialog(data);
          }
          break;
        case "linked-case-reopened":
          if (data.caseId !== client.caseId || String(data.workspaceId || "") !== String(client.workspaceId || "")) break;
          client.discardAuthorized = false;
          client.mismatchProtected = false;
          client.mismatchInfo = null;
          client.lastSyncError = "";
          closeMismatchDialog();
          showClientBanner("");
          client.revision = Math.max(client.revision, data.revision || client.revision);
          sendQueuedPatch({ saveImmediate: true });
          showToast("Verbindung zum Vorgang wiederhergestellt. Änderungen werden gespeichert.");
          break;
        case "linked-case-unavailable":
          client.mismatchProtected = true;
          showMismatchRecoveryDialog({
            expectedCaseId: client.mismatchInfo?.expectedCaseId || "",
            canOpenLinkedCase: false,
            unavailableMessage: data.message || "Der verknüpfte Vorgang ist im aktuellen Arbeitsbereich nicht mehr verfügbar.",
          });
          break;
        case "request-flush": {
          clearTimeout(client.closeFallbackTimer);
          client.closeFallbackTimer = null;
          clearTimeout(client.patchTimer);
          client.patchTimer = null;
          setClientFlushLock(true, data.flushId || "");
          client.pendingFlushRequests.push({ flushId: data.flushId || "", caseId: data.caseId || "" });
          if (!client.inFlightOp) fulfillPendingFlushRequests();
          break;
        }
        case "close-ack":
          clearTimeout(client.closeFallbackTimer);
          client.closeFallbackTimer = null;
          break;
        case "flush-confirmed": {
          clearTimeout(client.closeFallbackTimer);
          client.closeFallbackTimer = null;
          const confirmedSnap = data.flushId ? client.pendingFlushSnaps.get(data.flushId) : null;
          if (data.flushId) client.pendingFlushSnaps.delete(data.flushId);
          if (confirmedSnap && data.caseId === client.caseId) {
            client.baseSnap = confirmedSnap;
          }
          client.revision = Math.max(client.revision, data.revision || client.revision);
          if (!data.keepLocked) setClientFlushLock(false);
          break;
        }
        case "flush-aborted": {
          clearTimeout(client.closeFallbackTimer);
          client.closeFallbackTimer = null;
          setClientFlushLock(false);
          break;
        }
        case "profiles-updated":
          if (data.profileStore) {
            profileStore = ProfileStore.normalizeStore(data.profileStore, createId);
            DocumentEditor.syncRemote?.();
          }
          break;
        case "select":
          if (client.selectionSync && data.origin === "canvas" && data.caseId === client.caseId && data.id) {
            suppressSelectBroadcast = true;
            try {
              DocumentEditor.selectFromHost?.(data.id);
            } finally {
              suppressSelectBroadcast = false;
            }
          }
          break;
        case "pong":
          showClientBanner("");
          break;
        case "host-busy":
          client.hostBusy = Boolean(data.busy);
          client.lastPong = Date.now();
          showClientBanner("");
          break;
        case "host-closing":
          showClientBanner("Das Hauptfenster wurde geschlossen. Änderungen können nicht mehr gespeichert werden.", true, { mode: "host-closing", suppressMismatchAction: true });
          break;
        case "rpc-result": {
          const waiter = client.rpcWaiters.get(data.requestId);
          if (!waiter) return;
          clearTimeout(waiter.timer);
          client.rpcWaiters.delete(data.requestId);
          if (data.ok) waiter.resolve(data);
          else waiter.reject(new Error(data.error || "Anfrage im Hauptfenster fehlgeschlagen."));
          break;
        }
        case "error":
          client.inFlightOp = null;
          client.inFlightDeltaPaths = null;
          client.optimisticSnap = null;
          client.lastSyncError = data.message || "Synchronisierung fehlgeschlagen.";
          showToast(data.message || "Fehler bei der Synchronisierung.");
          break;
        default:
          break;
      }
      } catch (error) {
        console.error("DualReport client message error:", error);
        showClientBanner("Fehler bei der Synchronisierung: " + errorText(error), true);
      }
    };

    client.pingTimer = setInterval(() => {
      if (!client) return;
      send({
        type: "ping",
        clientRevision: client.revision,
        caseId: client.caseId,
        inFlight: Boolean(client.inFlightOp || client.patchTimer || client.pendingFlush),
      });
      const elapsed = Date.now() - client.lastPong;
      if (client.hostBusy || client.activeLongRpcs > 0) {
        if (elapsed > BUSY_WARN_MS) {
          showClientBanner("Hauptfenster antwortet derzeit nicht (möglicherweise ist noch ein Speicherdialog offen oder die Verbindung wurde unterbrochen). Dein Entwurf bleibt erhalten – bitte Hauptfenster prüfen.", false);
        }
      } else if (elapsed > 12000) {
        showClientBanner("Verbindung zum Hauptfenster unterbrochen – bitte Hauptfenster prüfen.", true);
      }
    }, 3000);

    document.addEventListener("visibilitychange", () => {
      if (!client || document.hidden) return;
      send({
        type: "ping",
        clientRevision: client.revision,
        caseId: client.caseId,
        inFlight: Boolean(client.inFlightOp || client.patchTimer || client.pendingFlush),
      });
    });

    window.addEventListener("pagehide", () => {
      if (!client) return;
      clearInterval(client.pingTimer);
      clearTimeout(client.patchTimer);
      const snap = project && client.baseSnap && project.id === client.caseId ? stripBinaries(project) : null;
      const diff = snap ? buildProjectDelta(client.baseSnap, snap) : { hasChanges: false };
      send({
        type: "client-closing",
        caseId: client.caseId,
        workspaceId: client.workspaceId,
        baseRevision: client.revision,
        changes: diff.hasChanges ? diff.delta : null,
      });
      try { client.bus.close(); } catch {}
    });

    send({ type: "client-ready" });
  }

  function showInCanvas(id) {
    if (!client || !id || !project) return;
    try {
      client.bus.postMessage({
        type: "select",
        origin: "report",
        force: true,
        sessionId: client.key,
        caseId: project.id,
        id,
        selectionSync: client.selectionSync,
      });
    } catch {}
  }

  function selectFromReport(id) {
    if (!client || suppressSelectBroadcast || !client.selectionSync || !id || !project) return;
    try {
      client.bus.postMessage({
        type: "select",
        origin: "report",
        sessionId: client.key,
        caseId: project.id,
        id,
        selectionSync: client.selectionSync,
      });
    } catch {}
  }

  function setSelectionSync(enabled) {
    const value = Boolean(enabled);
    saveSelectionSync(value);
    if (client) {
      client.selectionSync = value;
      try { client.bus.postMessage({ type: "selection-sync", sessionId: client.key, enabled: value }); } catch {}
    } else if (host) {
      host.selectionSync = value;
    }
  }

  function requestHistory(redo) {
    if (!client || !project) return;
    if (client.mismatchProtected) {
      client.openMismatchRecoveryDialog?.(client.mismatchInfo || {});
      return;
    }
    client.flushNow();
    try {
      client.bus.postMessage({
        type: "history",
        action: redo ? "redo" : "undo",
        sessionId: client.key,
        caseId: project.id,
        workspaceId: client.workspaceId,
        baseRevision: client.revision,
      });
    } catch {}
  }

  function requestCloseFromClient() {
    if (!client) {
      window.close();
      return;
    }
    clearTimeout(client.patchTimer);
    client.patchTimer = null;
    clearTimeout(client.closeFallbackTimer);
    client.closeFallbackTimer = null;
    try {
      client.bus.postMessage({
        type: "request-close-window",
        sessionId: client.key,
        caseId: client.caseId,
      });
    } catch {}
    // Fallback ONLY if host never responds (unreachable/dead); preserve unsaved draft.
    client.closeFallbackTimer = setTimeout(() => {
      client.closeFallbackTimer = null;
      if (window.closed) return;
      const hasUnsaved = Boolean(
        project && client?.baseSnap && project.id === client.caseId
        && buildProjectDelta(client.baseSnap, stripBinaries(project)).hasChanges
      );
      if (hasUnsaved) {
        showClientBanner("Das Hauptfenster reagiert nicht. Das Berichtsfenster bleibt geöffnet, damit ungesicherte Eingaben erhalten bleiben.", true);
        return;
      }
      try { window.__TAURI__?.window?.getCurrentWindow?.()?.close?.(); } catch {}
      try { window.close(); } catch {}
    }, 1500);
  }

  async function addModuleAssets(module, { images = [], attachments = [] } = {}) {
    if (!client || !project || !module) throw new Error("Kein Hauptfenster verbunden.");
    const expectedCaseId = project.id;
    const expectedWorkspaceId = String(project.workspaceId || "");
    const expectedGen = client.loadGeneration;
    for (const a of [...images, ...attachments]) {
      const key = assetCacheKey(expectedCaseId, expectedWorkspaceId, a);
      if (key && a.dataUrl) client.assetCache.set(key, a.dataUrl);
    }
    const stripped = stripBinaries({
      case: {},
      report: {},
      canvas: { positions: {}, connections: [], groups: [] },
      modules: [{ id: module.id, images: deepClone(images), attachments: deepClone(attachments) }],
    }).modules[0];
    const res = await client.rpc("addModuleAssets", {
      caseId: expectedCaseId,
      workspaceId: expectedWorkspaceId,
      moduleId: module.id,
      images,
      attachments,
    });
    if (
      !client || !project
      || project.id !== expectedCaseId
      || String(project.workspaceId || "") !== expectedWorkspaceId
      || client.loadGeneration !== expectedGen
    ) {
      return res;
    }
    if (res?.revision) client.revision = Math.max(client.revision, res.revision);
    // Merge ONLY the confirmed assets into baseSnap so concurrent unsent text edits stay dirty!
    const baseMod = client.baseSnap?.modules?.find((m) => m.id === module.id);
    if (baseMod && stripped) {
      baseMod.images ||= [];
      baseMod.attachments ||= [];
      const seenImg = new Set(baseMod.images.map((i) => i.id));
      const seenAtt = new Set(baseMod.attachments.map((a) => a.id));
      for (const img of stripped.images || []) if (!seenImg.has(img.id)) baseMod.images.push(img);
      for (const att of stripped.attachments || []) if (!seenAtt.has(att.id)) baseMod.attachments.push(att);
    }
    // If the user typed concurrently while the image RPC was in flight, ensure those edits get queued.
    if (client.baseSnap && buildProjectDelta(client.baseSnap, stripBinaries(project)).hasChanges) {
      client.queuePatch(false);
    }
    return res;
  }

  return {
    isClient,
    isHostOpen: () => Boolean(host),
    isDesktopHost: () => Boolean(client?.isDesktopHost),
    canUseLocalLlm: () => Boolean(isDesktopApp || client?.isDesktopHost),
    openHost,
    closeHost,
    startClient,
    requestCloseFromClient,
    addModuleAssets,
    queuePatch: (immediate = false) => client?.queuePatch?.(immediate),
    flushNow: () => client?.flushNow?.(),
    hydrateAssets: (owner) => client?.hydrateAssets?.(owner),
    rpc: (method, payload) => client ? client.rpc(method, payload) : Promise.reject(new Error("Kein Hauptfenster verbunden.")),
    notifyHostSaved,
    notifyHostHistoryRestored,
    notifyHostCaseSwitched,
    notifyHostProfilesUpdated,
    notifyHostBusy,
    requestClientFlush,
    ensureSynced,
    unlockClientFlush,
    focusReportWindow,
    selectFromCanvas,
    selectFromReport,
    showInCanvas,
    getSelectionSync: () => client ? client.selectionSync : (host ? host.selectionSync : loadSelectionSync()),
    setSelectionSync,
    requestHistory,
    updateHostButtons,
  };
})();
