// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import "../profile-store.js";
import assert from "node:assert/strict";

let sequence = 0;
const createId = () => `new-${++sequence}`;
const logo = { name: "Logo", type: "image/png", dataUrl: "data:image/png;base64,AAAA", width: 120, height: 40 };
const original = {
  version: 2,
  defaultProfileId: "profile-a",
  profiles: [
    { id: "profile-a", name: "Organisation A", values: { organization: "Organisation A", logo } },
    { id: "profile-b", name: "Organisation B", values: { department: "Einheit B", logo: { name: "Demo-Asset", type: "image/png", source: "assets/qa.png", width: 214, height: 69 } } },
  ],
};

const backup = ProfileStore.createBackup(original, "2026-08-31T10:00:00.000Z");
assert.equal(backup.kind, "osint-profile-backup");
assert.equal(backup.store.profiles[0].values.logo.dataUrl, logo.dataUrl);
assert.equal(backup.store.profiles[1].values.logo.source, "assets/qa.png");

const restored = ProfileStore.importBackup({ version: 2, defaultProfileId: "", profiles: [] }, backup, createId);
assert.equal(restored.importedCount, 2);
assert.equal(restored.store.defaultProfileId, "profile-a");
assert.equal(restored.store.profiles[0].values.logo.width, 120);
assert.equal(restored.store.profiles[1].values.logo.height, 69);

const merged = ProfileStore.importBackup(original, backup, createId);
assert.equal(merged.conflictCount, 2);
assert.equal(merged.store.profiles.length, 4);
assert.equal(merged.store.defaultProfileId, "profile-a");
assert.ok(merged.store.profiles.slice(2).every((profile) => profile.name.includes("importiert")));

const legacy = ProfileStore.importBackup({ version: 2, defaultProfileId: "", profiles: [] }, { version: 1, defaultProfileId: "legacy", profiles: [{ id: "legacy", name: "Altes Profil", values: { organization: "Alt" } }] }, createId);
assert.equal(legacy.store.profiles[0].name, "Altes Profil");
assert.equal(legacy.store.defaultProfileId, "legacy");

assert.throws(() => ProfileStore.importBackup(original, { kind: "wrong", version: 1 }, createId), /keine unterstützte/);
for (const candidate of [
  { ...original, version: 3 },
  { ...original, profiles: [null] },
  { ...original, profiles: [{ id: 'bad', values: [] }] },
  { ...original, profiles: [{ id: 'bad', name: { text: 'not a profile name' }, values: {} }] },
  { ...original, profiles: [original.profiles[0], original.profiles[0]] },
]) assert.throws(() => ProfileStore.normalizeStore(candidate, createId), /Profil/);
const missingLegacyFields = ProfileStore.normalizeStore({ profiles: [{ name: 'Legacy' }] }, createId);
assert.equal(missingLegacyFields.profiles[0].name, 'Legacy');
assert.ok(missingLegacyFields.profiles[0].id);
assert.equal(original.profiles.length, 2, 'Rejected stores never mutate existing profiles');
// Formulierungsbausteine live in the store, survive normalising and merge by text on import.
{
  const withPhrases = ProfileStore.normalizeStore({ version: 2, profiles: [], phrases: [{ id: 'p1', text: '  Die Rohdaten liegen gesichert vor. ' }] }, createId);
  assert.deepEqual(withPhrases.phrases, [{ id: 'p1', text: 'Die Rohdaten liegen gesichert vor.' }]);
  assert.deepEqual(ProfileStore.normalizeStore({ version: 2, profiles: [] }, createId).phrases, [], 'older stores have no phrases');
  for (const phrases of [[{ id: 'x', text: '' }], [{ text: 5 }], 'text', [{ id: 'd', text: 'a' }, { id: 'd', text: 'b' }]]) {
    assert.throws(() => ProfileStore.normalizeStore({ version: 2, profiles: [], phrases }, createId), /Formulierungsbaust/);
  }
  const backup = ProfileStore.createBackup({ version: 2, profiles: [], phrases: [{ id: 'p1', text: 'Die Rohdaten liegen gesichert vor.' }, { id: 'p2', text: 'Neu aus der Sicherung.' }] });
  const merged = ProfileStore.importBackup(withPhrases, backup, createId).store.phrases;
  assert.deepEqual(merged.map(phrase => phrase.text), ['Die Rohdaten liegen gesichert vor.', 'Neu aus der Sicherung.'], 'no duplicates, nothing replaced');
  const labeled = { id: 'p3', text: 'Die Rohdaten liegen gesichert vor.', title: 'Rohdaten', category: 'Sicherung' };
  const labeledBackup = ProfileStore.createBackup({ profiles: [], phrases: [labeled] });
  assert.deepEqual(ProfileStore.importBackup(withPhrases, labeledBackup, createId).store.phrases.at(-1), labeled);
  assert.deepEqual(ProfileStore.importBackup(labeledBackup.store, backup, createId).store.phrases[0], labeled);
  for (const invalid of [{ title: 'a'.repeat(81) }, { category: 'a'.repeat(61) }, { category: '\u202e' }, { title: 42 }]) {
    assert.throws(() => ProfileStore.normalizeStore({ profiles: [], phrases: [{ ...labeled, ...invalid }] }, createId), /Titel oder ungültige Kategorie/);
  }
}
// The catalog travels with the full store. Profile-only imports leave the
// workspace assignment of the installation alone.
const workspace = { id: 'qa-area', name: 'QA', color: '#23669e', kind: 'person' };
const withWorkspaces = { ...original, workspaces: [workspace] };
assert.deepEqual(ProfileStore.normalizeStore(withWorkspaces, createId).workspaces, [workspace]);
assert.equal(ProfileStore.createBackup(withWorkspaces).store.workspaces, undefined);
assert.deepEqual(ProfileStore.importBackup(withWorkspaces, backup, createId).store.workspaces, [workspace]);
assert.throws(() => ProfileStore.normalizeStore({ ...original, workspaces: [workspace, workspace] }, createId), /Arbeitsbereich/);

const checklist = { id: "qa-checklist", title: "E-Mail-Recherche", tasks: ["Quelle notieren", "Beleg zuordnen"] };
const withChecklist = { ...original, checklistTemplates: [checklist] };
assert.deepEqual(ProfileStore.normalizeStore(withChecklist, createId).checklistTemplates, [checklist]);
assert.deepEqual(ProfileStore.importBackup(withChecklist, backup, createId).store.checklistTemplates, [checklist]);
assert.equal(ProfileStore.createBackup(withChecklist).store.checklistTemplates, undefined);
for (const checklistTemplates of [[{ ...checklist, done: true }], [checklist, checklist], [{ ...checklist, tasks: [true] }]]) {
  assert.throws(() => ProfileStore.normalizeStore({ ...original, checklistTemplates }, createId), /Checklisten-Vorlagen/);
}

const task = { id: "qa-task", text: "QA prüfen", done: false, dueDate: "2028-02-29", caseId: "qa-case" };
const note = { id: "qa-note", text: "Erste Zeile\nZweite Zeile", createdAt: "2028-02-29T10:15:00.000Z", updatedAt: "" };
const desk = { tasks: [task], notes: [note] };
const withDesk = { ...original, workspaces: [{ ...workspace, desk }] };
assert.deepEqual(ProfileStore.normalizeStore(withDesk, createId).workspaces[0].desk, desk);
assert.deepEqual(ProfileStore.importBackup(withDesk, backup, createId).store.workspaces[0].desk, desk);
// A single desk note from v259–v261 becomes the first section; it is never dropped.
const legacyDesk = { tasks: [task], note: "Alte Notiz" };
assert.deepEqual(ProfileStore.normalizeWorkspaceDesk(legacyDesk), { tasks: [task], notes: [{ id: "legacy-note", text: "Alte Notiz", createdAt: "", updatedAt: "" }] });
assert.deepEqual(ProfileStore.normalizeWorkspaceDesk({ tasks: [], note: "Alt", notes: [{ ...note, id: "legacy-note" }] }).notes.map(entry => entry.id), ["legacy-note-2", "legacy-note"]);
assert.deepEqual(ProfileStore.normalizeWorkspaceDesk({ tasks: [], note: "" }), { tasks: [], notes: [] });
for (const badNote of [{ ...note, text: "  " }, { ...note, id: "../qa" }, { ...note, createdAt: "gestern" }, { ...note, extra: true }]) {
  assert.throws(() => ProfileStore.normalizeWorkspaceDesk({ tasks: [], notes: [badNote] }), /Aufgaben oder Notiz/);
}
assert.throws(() => ProfileStore.normalizeWorkspaceDesk({ tasks: [], notes: [note, note] }), /Aufgaben oder Notiz/);
for (const createdAt of ["2026-02-30T10:00:00Z", "2026-12-08T24:00:00Z", "0000-01-01T10:00:00Z"]) {
  assert.throws(() => ProfileStore.normalizeWorkspaceDesk({ tasks: [], notes: [{ ...note, createdAt }] }), /Aufgaben oder Notiz/, createdAt);
}
assert.deepEqual(ProfileStore.normalizeWorkspaceDesk(desk), desk, "canonical normalization is idempotent");
assert.equal(ProfileStore.createBackup(withDesk).store.workspaces, undefined);
for (const badTask of [{ ...task, dueDate: "2026-02-29" }, { ...task, caseId: "../qa" }, { ...task, done: "ja" }]) {
  assert.throws(() => ProfileStore.normalizeWorkspaceDesk({ ...desk, tasks: [badTask] }), /Aufgaben oder Notiz/);
}
assert.throws(() => ProfileStore.normalizeWorkspaceDesk({ ...desk, tasks: [task, task] }), /Aufgaben oder Notiz/);
console.log("Profile backup and conflict-safe import: ok");
