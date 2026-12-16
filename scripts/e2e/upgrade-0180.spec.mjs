// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

const CASE_KEY = 'osint-berichtsbaukasten.cases.v2';
const PROFILE_KEY = 'osint-berichtsbaukasten.profiles.v1';
const IMAGE_DATA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const TEXT_DATA = 'data:text/plain;base64,U3ludGhldGlzY2hlciBCZWxlZyBmw7xyIGRlbiBVcGdyYWRlLVRlc3Qu';

function betaFixture() {
  const project = {
    id: 'beta-0180-upgrade',
    version: 6,
    createdAt: '2026-09-14T08:00:00.000Z',
    updatedAt: '2026-09-14T09:00:00.000Z',
    archived: false,
    case: {
      caseNumber: 'QA-BETA-0180',
      subject: 'Synthetischer Upgrade-Fall',
      caseOfficer: 'QA Bearbeitung',
      author: 'QA Recherche',
      authority: 'Testredaktion',
      reportProfileId: 'beta-profile',
    },
    report: {
      intro: { text: 'Manuelle Einleitung aus der bisherigen Beta.', provider: 'manual' },
      conclusion: { text: 'Manueller Abschluss aus der bisherigen Beta.', provider: 'manual' },
      includeEvidenceAppendix: true,
      includeConfidenceScores: true,
      transitions: [],
      legacyTransitions: [],
    },
    modules: [
      {
        id: 'beta-person', type: 'person', autoText: false,
        narrative: 'Manueller Personentext bleibt unverändert.',
        values: { name: 'Erika Beispiel', birthDate: '1985-11-07', includeInReport: true, internalNotes: 'Interne Personen-Notiz' },
        images: [], attachments: [],
      },
      {
        id: 'beta-profile-node', type: 'facebook', autoText: false,
        narrative: 'Manueller Profiltext bleibt unverändert.',
        values: {
          profileName: 'Beispielprofil', profileId: 'QA-43454334', url: 'https://example.invalid/profil',
          derivedFromId: 'beta-person', relationType: 'assignedTo', relationBasis: ['identifier'],
          attributionStatus: 'probable', includeInReport: true,
          customFields: Array.from({ length: 25 }, (_, index) => ({ id: `legacy-field-${index}`, key: `Altfeld ${index + 1}`, value: `Altwert ${index + 1}` })),
        },
        images: [{ id: 'beta-image', name: 'synthetisches-bild.png', type: 'image/png', size: 68, sha256: 'a'.repeat(64), storageRef: { kind: 'indexeddb', key: 'beta-0180-upgrade/beta-image' } }],
        attachments: [{ id: 'beta-file', name: 'synthetischer-beleg.txt', type: 'text/plain', size: 43, sha256: 'b'.repeat(64), storageRef: { kind: 'indexeddb', key: 'beta-0180-upgrade/beta-file' } }],
      },
      {
        id: 'beta-note', type: 'freeText', autoText: false, narrative: '',
        values: { canvasNote: true, text: 'Unformatierte Beta-Notiz\nmit zweiter Zeile.', url: 'https://legacy.invalid/notiz', customColor: '#f0d58a', includeInReport: false },
        images: [], attachments: [],
      },
    ],
    canvas: {
      coordinateVersion: 2,
      positions: { 'beta-person': { x: -400, y: 120 }, 'beta-profile-node': { x: 260, y: 120 }, 'beta-note': { x: 260, y: 720 } },
      connections: [{ id: 'beta-edge', sourceId: 'beta-person', targetId: 'beta-profile-node', fromSide: 'right', toSide: 'left', relationType: 'assignedTo', relationBasis: ['identifier'], connectionLabel: 'Synthetischer Bezug' }],
      groups: [{ id: 'beta-group', title: 'Bestehende Gruppe', color: '#315e94', x: -500, y: 20, width: 1400, height: 1200, members: ['beta-person', 'beta-profile-node', 'beta-note'] }],
      rootColor: '#315e94', textScale: 1,
    },
  };
  const second = {
    id: 'beta-0180-archived', version: 6, createdAt: '2026-09-13T08:00:00.000Z', updatedAt: '2026-09-13T09:00:00.000Z', archived: true,
    case: { caseNumber: 'QA-BETA-ARCHIV', subject: 'Archivierter synthetischer Vorgang' }, modules: [], canvas: { coordinateVersion: 2, positions: {}, connections: [], groups: [] },
  };
  const profiles = {
    version: 2, defaultProfileId: 'beta-profile', profiles: [{
      id: 'beta-profile', name: 'Bestehendes Beta-Profil', values: {
        authority: 'Testredaktion', author: 'QA Recherche',
        logo: { name: 'synthetisches-logo.png', type: 'image/png', dataUrl: IMAGE_DATA, width: 1, height: 1 },
      },
    }],
  };
  return { caseStore: { version: 6, activeCaseId: project.id, cases: [project, second] }, profiles };
}

async function seedPreviousBeta(page) {
  await page.goto('/');
  const fixture = betaFixture();
  await page.evaluate(async ({ fixture, caseKey, profileKey, imageData, textData }) => {
    // Reject an invalid historical fixture before it can look like an upgrade loss.
    fixture.caseStore.cases.forEach(item => window.normalizeProject(item));
    localStorage.clear();
    localStorage.setItem(caseKey, JSON.stringify(fixture.caseStore));
    localStorage.setItem(profileKey, JSON.stringify(fixture.profiles));
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase('osint-berichtsbaukasten-assets');
      request.onsuccess = request.onblocked = () => resolve();
      request.onerror = () => reject(request.error);
    });
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('osint-berichtsbaukasten-assets', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('assets');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const transaction = database.transaction('assets', 'readwrite');
      transaction.objectStore('assets').put(imageData, 'beta-0180-upgrade/beta-image');
      transaction.objectStore('assets').put(textData, 'beta-0180-upgrade/beta-file');
      transaction.oncomplete = resolve;
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
    database.close();
    // The already-loaded empty app would otherwise publish its in-memory store
    // during this test-only navigation and overwrite the historical fixture.
    window.removeEventListener('beforeunload', window.saveDraft);
  }, { fixture, caseKey: CASE_KEY, profileKey: PROFILE_KEY, imageData: IMAGE_DATA, textData: TEXT_DATA });
  await page.reload();
  await page.waitForFunction(() => !document.body.inert);
}

async function inspectUpgradedState(page) {
  return page.evaluate(async () => {
    const snapshot = await window.portableProjectSnapshot(window.eval('project'));
    const stored = JSON.parse(localStorage.getItem('osint-berichtsbaukasten.cases.v2'));
    const profiles = JSON.parse(localStorage.getItem('osint-berichtsbaukasten.profiles.v1'));
    const profile = window.eval('profileStore.profiles.find(item => item.id === "beta-profile")');
    const person = snapshot.modules.find(item => item.id === 'beta-person');
    const account = snapshot.modules.find(item => item.id === 'beta-profile-node');
    const note = snapshot.modules.find(item => item.id === 'beta-note');
    return {
      projectId: snapshot.id,
      caseNumber: snapshot.case.caseNumber,
      report: snapshot.report,
      moduleIds: snapshot.modules.map(item => item.id),
      narratives: [person.narrative, account.narrative],
      customFields: account.values.customFields,
      image: account.images[0],
      attachment: account.attachments[0],
      note: { text: note.values.text, url: note.values.url, canvasColor: note.values.canvasColor, noteHtml: note.values.noteHtml },
      canvas: snapshot.canvas,
      storedCases: stored.cases.map(item => ({ id: item.id, archived: item.archived, caseNumber: item.case.caseNumber })),
      profile,
      cachedProfileCount: profiles.profiles.length,
    };
  });
}

test('0.18.0 beta data survives normalization, save, restart and portable backup', async ({ page }) => {
  await seedPreviousBeta(page);
  await expect(page.locator('[data-open-case="beta-0180-upgrade"]')).toBeVisible();
  await expect(page.locator('#archiveFilterButton')).toHaveText('Archiviert');
  await page.locator('[data-open-case="beta-0180-upgrade"]').click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();

  const first = await inspectUpgradedState(page);
  expect(first.projectId).toBe('beta-0180-upgrade');
  expect(first.caseNumber).toBe('QA-BETA-0180');
  expect(first.moduleIds).toEqual(['beta-person', 'beta-profile-node', 'beta-note']);
  expect(first.narratives).toEqual(['Manueller Personentext bleibt unverändert.', 'Manueller Profiltext bleibt unverändert.']);
  expect(first.report.intro.text).toBe('Manuelle Einleitung aus der bisherigen Beta.');
  expect(first.report.conclusion.text).toBe('Manueller Abschluss aus der bisherigen Beta.');
  expect(first.customFields).toHaveLength(25);
  expect(first.customFields.at(-1)).toMatchObject({ id: 'legacy-field-24', key: 'Altfeld 25', value: 'Altwert 25' });
  expect(first.image).toMatchObject({ id: 'beta-image', dataUrl: IMAGE_DATA, missing: false, includeInReport: true });
  expect(first.attachment).toMatchObject({ id: 'beta-file', dataUrl: TEXT_DATA, missing: false, includeInReport: true });
  expect(first.note.text).toBe('Unformatierte Beta-Notiz\nmit zweiter Zeile.');
  expect(first.note.url).toBe('https://legacy.invalid/notiz');
  expect(first.canvas.groups[0]).toMatchObject({ id: 'beta-group', members: ['beta-person', 'beta-profile-node', 'beta-note'] });
  expect(first.canvas.connections[0]).toMatchObject({ id: 'beta-edge', sourceId: 'beta-person', targetId: 'beta-profile-node' });
  expect(first.storedCases).toEqual([
    { id: 'beta-0180-upgrade', archived: false, caseNumber: 'QA-BETA-0180' },
    { id: 'beta-0180-archived', archived: true, caseNumber: 'QA-BETA-ARCHIV' },
  ]);
  expect(first.profile).toMatchObject({ id: 'beta-profile', name: 'Bestehendes Beta-Profil', values: { authority: 'Testredaktion' } });
  expect(first.profile.values.logo.dataUrl).toBe(IMAGE_DATA);
  expect(first.cachedProfileCount).toBe(1);

  await page.evaluate(async () => {
    window.eval('project.modules.find(item => item.id === "beta-note").values.text += "\\nNach dem Upgrade ergänzt."; projectIsDetached=false');
    if (!await window.eval('saveDraft()')) throw new Error('Synthetic upgrade save failed');
  });
  await page.reload();
  await page.waitForFunction(() => !document.body.inert);
  await page.locator('[data-open-case="beta-0180-upgrade"]').click();
  const second = await inspectUpgradedState(page);
  expect(second.note.text).toBe('Unformatierte Beta-Notiz\nmit zweiter Zeile.\nNach dem Upgrade ergänzt.');
  expect(second.narratives).toEqual(first.narratives);
  expect(second.customFields).toEqual(first.customFields);
  expect(second.image.dataUrl).toBe(IMAGE_DATA);
  expect(second.attachment.dataUrl).toBe(TEXT_DATA);
  expect(second.canvas.groups).toEqual(first.canvas.groups);
  expect(second.canvas.connections).toEqual(first.canvas.connections);
  expect(second.profile.values.logo.dataUrl).toBe(IMAGE_DATA);
  expect(second.storedCases).toEqual(first.storedCases);
});
