// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
(function attachProfileStore(root) {
  "use strict";

  const BACKUP_KIND = "osint-profile-backup";
  const BACKUP_VERSION = 1;

  function normalizedLogo(logo) {
    if (!logo || typeof logo !== "object") return null;
    const source = String(logo.dataUrl || logo.source || "").trim();
    if (!source || (!source.startsWith("data:image/") && !/^(?:\.\/)?assets\//.test(source))) return null;
    return {
      name: String(logo.name || "Organisationslogo"),
      type: String(logo.type || "image/jpeg"),
      ...(source.startsWith("data:") ? { dataUrl: source } : { source: source.replace(/^\.\//, "") }),
      width: Math.max(0, Number(logo.width) || 0),
      height: Math.max(0, Number(logo.height) || 0),
    };
  }

  function normalizeProfile(profile, createId) {
    if (!profile || typeof profile !== "object") return null;
    const values = profile.values && typeof profile.values === "object" ? profile.values : {};
    return {
      id: String(profile.id || createId()),
      name: String(profile.name || "Unbenanntes Profil").trim() || "Unbenanntes Profil",
      values: { ...values, logo: normalizedLogo(values.logo) },
    };
  }

  // Formulierungsbausteine: own sentences for reports, shared by all cases.
  // They live in the profile store, so they travel with profiles.json in the
  // ZIP backup; older versions simply ignore the field.
  const PHRASE_LIMIT = 300, PHRASE_TEXT_LIMIT = 1000;
  const PHRASE_LABEL_LIMITS = { title: 80, category: 60 };
  function normalizePhraseLabels(phrase) {
    const labels = {};
    for (const [field, limit] of Object.entries(PHRASE_LABEL_LIMITS)) {
      const value = phrase[field];
      if (value == null) continue;
      if (typeof value !== "string" || value.length > limit || /[\p{Cc}\p{Cs}\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(value)) {
        throw new Error("Ungültiger Titel oder ungültige Kategorie eines Formulierungsbausteins.");
      }
      if (value.trim()) labels[field] = value.trim();
    }
    return labels;
  }

  // An old transfer has only a text. An explicitly labelled variant can
  // coexist with it without changing another user's entry.
  function samePhrase(existing, incoming) {
    return existing.text === incoming.text && ((!incoming.title && !incoming.category)
      || (existing.title || "") === (incoming.title || "") && (existing.category || "") === (incoming.category || ""));
  }

  function normalizePhrases(list, createId) {
    if (list == null) return [];
    if (!Array.isArray(list) || list.length > PHRASE_LIMIT) throw new Error("Ungültige Formulierungsbausteine. Originaldaten bleiben unverändert.");
    const ids = new Set();
    return list.map((phrase) => {
      if (!phrase || typeof phrase !== "object" || typeof phrase.text !== "string" || !phrase.text.trim() || phrase.text.length > PHRASE_TEXT_LIMIT
        || (phrase.id != null && (typeof phrase.id !== "string" || ids.has(phrase.id)))) {
        throw new Error("Ungültiger Formulierungsbaustein. Originaldaten bleiben unverändert.");
      }
      const id = phrase.id || createId();
      ids.add(id);
      return { id, text: phrase.text.trim(), ...normalizePhraseLabels(phrase) };
    });
  }

  const validWorkspaceId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,96}$/u.test(id);
  const validWorkspaceName = name => typeof name === "string" && name === name.trim()
    && name.length > 0 && name.length <= 100 && !/[\u0000-\u001f\u007f-\u009f]/u.test(name);

  function validWorkspaceDueDate(value) {
    if (value === "") return true;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith("0000")) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  // Notes are sections ({id, text, createdAt, updatedAt}) since v262. The single
  // `note` of v259–v261 becomes the first section; output is always {tasks, notes}.
  const WORKSPACE_NOTE_LIMIT = 200;
  const validWorkspaceNoteText = value => typeof value === "string" && value.length <= 4000
    && !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\p{Cs}]/u.test(value);
  const validWorkspaceTimestamp = value => value === ""
    || typeof value === "string"
      && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{3})?Z$/u.test(value)
      && validWorkspaceDueDate(value.slice(0, 10));

  function normalizeWorkspaceDesk(value) {
    const ids = new Set();
    const noteIds = new Set();
    const keys = value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value) : [];
    const shape = ["tasks", "note", "notes"];
    if (!keys.includes("tasks") || !keys.every(key => shape.includes(key))
      || (Object.hasOwn(value, "note") && !validWorkspaceNoteText(value.note))
      || (Object.hasOwn(value, "notes") && !templateList(value.notes, WORKSPACE_NOTE_LIMIT, note => {
        if (!templateShape(note, ["id", "text", "createdAt", "updatedAt"]) || !validWorkspaceId(note.id) || noteIds.has(note.id)
          || !validWorkspaceNoteText(note.text) || !note.text.trim()
          || !validWorkspaceTimestamp(note.createdAt) || !validWorkspaceTimestamp(note.updatedAt)) return false;
        noteIds.add(note.id);
        return true;
      }))
      || !templateList(value.tasks, 400, task => {
        if (!templateShape(task, ["id", "text", "done", "dueDate", "caseId"]) || !validWorkspaceId(task.id) || ids.has(task.id)
          || typeof task.text !== "string" || task.text.length > 300 || !task.text.trim() || /[\p{Cc}\p{Cs}]/u.test(task.text)
          || typeof task.done !== "boolean" || !validWorkspaceDueDate(task.dueDate)
          || !(task.caseId === "" || validWorkspaceId(task.caseId))) return false;
        ids.add(task.id);
        return true;
      })) {
      throw new Error("Ungültige Aufgaben oder Notiz. Originaldaten bleiben erhalten.");
    }
    const notes = structuredClone(value.notes || []);
    if (value.note?.trim()) {
      if (notes.length >= WORKSPACE_NOTE_LIMIT) throw new Error("Ungültige Aufgaben oder Notiz. Originaldaten bleiben erhalten.");
      let id = "legacy-note";
      for (let index = 2; noteIds.has(id); index += 1) id = `legacy-note-${index}`;
      notes.unshift({ id, text: value.note, createdAt: "", updatedAt: "" });
    }
    return { tasks: structuredClone(value.tasks), notes };
  }

  function normalizeWorkspaces(list) {
    if (list == null) return [];
    if (!Array.isArray(list) || list.length > 1000) throw new Error("Ungültige Arbeitsbereichsliste.");
    const ids = new Set();
    return list.map(item => {
      if (!item || !validWorkspaceId(item.id) || ids.has(item.id)
        || !validWorkspaceName(item.name) || !["person", "backup"].includes(item.kind)
        || (item.closed != null && (typeof item.closed !== "boolean" || item.closed && item.kind !== "backup"))
        || typeof item.color !== "string" || !/^#[0-9a-fA-F]{6}$/u.test(item.color)) {
        throw new Error("Ungültiger Arbeitsbereich. Originaldaten bleiben erhalten.");
      }
      ids.add(item.id);
      const workspace = { id: item.id, name: item.name, kind: item.kind, color: item.color, ...(item.closed ? { closed: true } : {}) };
      if (item.desk != null) {
        if (item.kind !== "person") throw new Error("Ungültiger Arbeitsbereich für Aufgaben und Notiz.");
        workspace.desk = normalizeWorkspaceDesk(item.desk);
      }
      if (item.savedDesks != null) {
        if (item.kind !== "backup" || !templateList(item.savedDesks, 1000, entry => templateShape(entry, ["name", "desk"]) && validWorkspaceName(entry.name))) {
          throw new Error("Ungültige Arbeitsaufgaben aus der Sicherung.");
        }
        workspace.savedDesks = item.savedDesks.map(entry => ({ name: entry.name, desk: normalizeWorkspaceDesk(entry.desk) }));
      }
      return workspace;
    });
  }

  const templateText = (value, limit) => typeof value === "string" && value.length <= limit && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value);
  const templatePoint = value => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 10_000_000;
  const templateSide = value => ["", "left", "right", "top", "bottom"].includes(value);
  const templateColor = value => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
  const templateList = (value, limit, check) => Array.isArray(value) && value.length <= limit && value.every(check);
  const templateShape = (value, keys) => value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

  function validTemplateStructure(value) {
    if (!templateShape(value, ["cards", "connections", "groups", "groupArrows", "steps", "arrows"])) return false;
    const { cards, connections, groups, groupArrows, steps, arrows } = value;
    const index = (value, list) => Number.isInteger(value) && value >= 0 && value < list.length;
    const vocab = (list, steps) => {
      const seen = new Set();
      return templateList(list, 500, item => {
        if (!templateShape(item, steps ? ["id", "label", "color"] : ["id", "label"])
          || !validWorkspaceId(item.id) || item.id.length > 80 || seen.has(item.id) || !templateText(item.label, 60) || !item.label.trim()
          || (steps && !templateColor(item.color))) return false;
        seen.add(item.id);
        return true;
      });
    };
    if (!vocab(steps, true) || !vocab(arrows, false)) return false;
    const word = (key, list) => templateText(key, 86) && (!key.startsWith("eigen:") || list.some(item => item.id === key.slice(6)));
    if (!templateList(cards, 500, (card, i) => templateShape(card, ["type", "title", "x", "y", "stepKind", "arrowWording", "parent", "fromSide", "toSide", "tasks"])
      && ["docCard", "todoCard"].includes(card.type) && templateText(card.title, 200)
      && templatePoint(card.x) && templatePoint(card.y) && word(card.stepKind, steps) && word(card.arrowWording, arrows)
      && (card.parent === null || index(card.parent, cards) && card.parent !== i) && templateSide(card.fromSide) && templateSide(card.toSide)
      && templateList(card.tasks, 200, task => templateText(task, 500))
      && (card.type === "docCard" ? !card.tasks.length : card.parent === null && !card.stepKind && !card.arrowWording))) return false;
    if (cards.some(card => card.parent !== null && cards[card.parent].type !== "docCard")) return false;
    const grouped = new Set();
    return templateList(groups, 200, group => templateShape(group, ["title", "color", "x", "y", "width", "height", "members"])
      && templateText(group.title, 120) && templateColor(group.color)
      && [group.x, group.y, group.width, group.height].every(templatePoint) && group.width >= 240 && group.height >= 160
      && templateList(group.members, 500, member => {
        if (!index(member, cards) || grouped.has(member)) return false;
        grouped.add(member);
        return true;
      }))
      && templateList(connections, 2000, edge => templateShape(edge, ["from", "to", "fromSide", "toSide", "label"])
        && index(edge.from, cards) && index(edge.to, cards) && edge.from !== edge.to
        && [edge.from, edge.to].every(i => cards[i].type === "docCard")
        && templateSide(edge.fromSide) && templateSide(edge.toSide) && templateText(edge.label, 200))
      && templateList(groupArrows, 1000, edge => templateShape(edge, ["from", "to"])
        && index(edge.from, cards) && cards[edge.from].type === "docCard" && index(edge.to, groups)
        && !groups[edge.to].members.includes(edge.from));
  }

  function normalizeCaseTemplates(list, workspaces) {
    if (list == null) return [];
    const ids = new Set(), workspacesById = new Set(["", ...workspaces.map(item => item.id)]);
    if (!templateList(list, 200, item => {
      if (!templateShape(item, ["id", "workspaceId", "name", "structure"])
        || !validWorkspaceId(item.id) || ids.has(item.id) || !workspacesById.has(item.workspaceId)
        || !validWorkspaceName(item.name) || !validTemplateStructure(item.structure)) return false;
      ids.add(item.id);
      return true;
    }) || JSON.stringify(list).length > 2_000_000) throw new Error("Ungültige oder zu große Vorgangsvorlagen. Originaldaten bleiben erhalten.");
    return structuredClone(list);
  }

  function normalizeChecklistTemplates(list) {
    if (list == null) return [];
    const ids = new Set();
    const validLine = (line, limit) => typeof line === "string" && line.length <= limit && !/[\p{Cc}\p{Cs}]/u.test(line);
    if (!templateList(list, 200, item => {
      if (!templateShape(item, ["id", "title", "tasks"]) || !validWorkspaceId(item.id) || ids.has(item.id)
        || !validLine(item.title, 200) || !item.title.trim()
        || !templateList(item.tasks, 500, task => validLine(task, 2000))) return false;
      ids.add(item.id);
      return true;
    }) || JSON.stringify(list).length > 2_000_000) {
      throw new Error("Ungültige oder zu große Checklisten-Vorlagen. Originaldaten bleiben erhalten.");
    }
    return structuredClone(list);
  }

  function normalizeStore(candidate, createId) {
    const source = candidate?.kind === BACKUP_KIND ? candidate.store : candidate;
    const record = value => value && typeof value === "object" && !Array.isArray(value);
    if (!record(source) || !Array.isArray(source.profiles)
      || (source.version != null && ![1, 2].includes(source.version))
      || (candidate?.kind && (candidate.kind !== BACKUP_KIND || candidate.version !== BACKUP_VERSION))) {
      throw new Error("Nicht unterstützter oder beschädigter Profilbestand. Originaldaten bleiben unverändert.");
    }
    const ids = new Set();
    for (const profile of source.profiles) {
      if (!record(profile) || (profile.values != null && !record(profile.values))
        || (profile.name != null && typeof profile.name !== "string")
        || (profile.id != null && (typeof profile.id !== "string" || !profile.id || ids.has(profile.id)))) {
        throw new Error("Ungültiges Profil oder doppelte Profil-ID. Originaldaten bleiben unverändert.");
      }
      if (profile.id) ids.add(profile.id);
    }
    // Never filter invalid records or downgrade future stores during startup.
    const profiles = source.profiles.map((profile) => normalizeProfile(profile, createId));
    const defaultProfileId = profiles.some((profile) => profile.id === source?.defaultProfileId)
      ? String(source.defaultProfileId)
      : "";
    const workspaces = normalizeWorkspaces(source.workspaces);
    const caseTemplates = normalizeCaseTemplates(source.caseTemplates, workspaces);
    const checklistTemplates = normalizeChecklistTemplates(source.checklistTemplates);
    return { version: 2, defaultProfileId, profiles, phrases: normalizePhrases(source.phrases, createId),
      ...(workspaces.length ? { workspaces } : {}), ...(caseTemplates.length ? { caseTemplates } : {}),
      ...(checklistTemplates.length ? { checklistTemplates } : {}) };
  }

  function createBackup(store, exportedAt = new Date().toISOString()) {
    const normalized = normalizeStore(store, () => "");
    delete normalized.workspaces;
    delete normalized.caseTemplates;
    delete normalized.checklistTemplates;
    return { kind: BACKUP_KIND, version: BACKUP_VERSION, exportedAt, store: normalized };
  }

  function importBackup(currentStore, candidate, createId) {
    const wrappedBackup = candidate?.kind === BACKUP_KIND && [1].includes(Number(candidate.version));
    const legacyStore = !candidate?.kind && Array.isArray(candidate?.profiles) && [1, 2].includes(Number(candidate.version || 1));
    if (!wrappedBackup && !legacyStore) {
      throw new Error("Die Datei ist keine unterstützte Profilsicherung.");
    }
    const current = normalizeStore(currentStore, createId);
    const incoming = normalizeStore(candidate, createId);
    if (!incoming.profiles.length && !incoming.phrases.length) throw new Error("Die Profilsicherung enthält keine Profile.");
    const usedIds = new Set(current.profiles.map((profile) => profile.id));
    const usedNames = new Set(current.profiles.map((profile) => profile.name.toLocaleLowerCase("de-DE")));
    const idMap = new Map();
    let conflictCount = 0;
    const imported = incoming.profiles.map((profile) => {
      const originalId = profile.id;
      let id = originalId;
      let name = profile.name;
      if (!id || usedIds.has(id) || usedNames.has(name.toLocaleLowerCase("de-DE"))) {
        conflictCount += 1;
        id = createId();
        const baseName = `${name} – importiert`;
        name = baseName;
        let suffix = 2;
        while (usedNames.has(name.toLocaleLowerCase("de-DE"))) name = `${baseName} ${suffix++}`;
      }
      usedIds.add(id);
      usedNames.add(name.toLocaleLowerCase("de-DE"));
      idMap.set(originalId, id);
      return { ...profile, id, name, values: { ...profile.values, logo: normalizedLogo(profile.values.logo) } };
    });
    const importedDefaultId = idMap.get(incoming.defaultProfileId) || "";
    return {
      store: {
        version: 2,
        defaultProfileId: current.defaultProfileId || importedDefaultId,
        profiles: [...current.profiles, ...imported],
        ...(current.workspaces ? { workspaces: current.workspaces } : {}),
        ...(current.caseTemplates ? { caseTemplates: current.caseTemplates } : {}),
        ...(current.checklistTemplates ? { checklistTemplates: current.checklistTemplates } : {}),
        phrases: mergePhrases(current.phrases, incoming.phrases, createId),
      },
      importedCount: imported.length,
      conflictCount,
      importedIds: imported.map((profile) => profile.id),
    };
  }

  function mergePhrases(current, incoming, createId) {
    const merged = [...current];
    for (const phrase of incoming) {
      if (merged.some(existing => samePhrase(existing, phrase))) continue;
      merged.push({ ...phrase, id: merged.some(existing => existing.id === phrase.id) ? createId() : phrase.id });
    }
    return normalizePhrases(merged, createId);
  }

  root.ProfileStore = Object.freeze({ BACKUP_KIND, BACKUP_VERSION, createBackup, importBackup, normalizeStore, validWorkspaceId,
    validWorkspaceName, normalizeWorkspaceDesk, normalizeCaseTemplates, normalizeChecklistTemplates, validTemplateStructure, normalizePhraseLabels, samePhrase });
})(globalThis);
