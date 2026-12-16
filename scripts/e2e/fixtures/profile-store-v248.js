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
      return { id, text: phrase.text.trim() };
    });
  }

  const validWorkspaceId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,96}$/u.test(id);
  const validWorkspaceName = name => typeof name === "string" && name === name.trim()
    && name.length > 0 && name.length <= 100 && !/[\u0000-\u001f\u007f-\u009f]/u.test(name);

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
      return { id: item.id, name: item.name, kind: item.kind, color: item.color, ...(item.closed ? { closed: true } : {}) };
    });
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
    return { version: 2, defaultProfileId, profiles, phrases: normalizePhrases(source.phrases, createId),
      ...(workspaces.length ? { workspaces } : {}) };
  }

  function createBackup(store, exportedAt = new Date().toISOString()) {
    const normalized = normalizeStore(store, () => "");
    delete normalized.workspaces;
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
        // Phrases are merged by text; nothing existing is replaced.
        phrases: [...current.phrases, ...incoming.phrases.filter((phrase) => !current.phrases.some((existing) => existing.text === phrase.text))
          .map((phrase) => ({ ...phrase, id: current.phrases.some((existing) => existing.id === phrase.id) ? createId() : phrase.id }))],
      },
      importedCount: imported.length,
      conflictCount,
      importedIds: imported.map((profile) => profile.id),
    };
  }

  root.ProfileStore = Object.freeze({ BACKUP_KIND, BACKUP_VERSION, createBackup, importBackup, normalizeStore, validWorkspaceId, validWorkspaceName });
})(globalThis);
