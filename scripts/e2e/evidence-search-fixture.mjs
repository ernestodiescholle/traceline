// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Synthetic cases for the evidence gallery and the case-wide search (v260).
// Two areas, the shared identifier "4711" in several cases, images, a PDF, a
// spreadsheet, a CSV, a file without preview and a case without any evidence.
const casesKey = 'osint-berichtsbaukasten.cases.v2';
const profilesKey = 'osint-berichtsbaukasten.profiles.v1';
export const teamNord = { id: 'qa-nord', name: 'QA Nord', kind: 'person', color: '#23669e' };
export const teamSued = { id: 'qa-sued', name: 'QA Süd', kind: 'person', color: '#367252' };

function asset(id, name, type, path, extra = {}) {
  const bytes = path ? readFileSync(new URL(`../../${path}`, import.meta.url)) : Buffer.from(extra.text || 'QA-Binärdatei ohne Vorschau\u0000\u0001', 'utf8');
  return { id, name, type, size: bytes.length, lastModified: 1796700000000, addedAt: '2026-12-01T09:00:00.000Z',
    sha256: createHash('sha256').update(bytes).digest('hex'), dataUrl: `data:${type};base64,${bytes.toString('base64')}` };
}

const base = (id, workspaceId, mode, caseNumber, subject, modules) => ({
  id, version: 6, mode, workspaceId, createdAt: '2026-12-01T08:00:00.000Z', updatedAt: `2026-12-0${id.length % 7 + 1}T08:00:00.000Z`,
  archived: false, case: { caseNumber, subject, caseOfficer: 'QA Bearbeitung' }, modules, canvas: {},
});

export function evidenceSearchCases() {
  return [
    base('qa-osint-a', teamNord.id, 'osint', 'QA-SUCHE-1', 'Inserat Kamera', [
      { id: 'qa-inserat', type: 'evidence', values: { title: 'Screenshot Inserat 4711', source: 'Kleinanzeigen-Plattform', url: 'https://example.com/inserat/4711', accessed: '2026-12-01T10:15' },
        images: [asset('qa-img-inserat', 'inserat-4711.png', 'image/png', 'assets/qa.png')],
        attachments: [asset('qa-pdf', 'rechnung-4711.pdf', 'application/pdf', 'scripts/e2e/fixtures/qa.pdf')] },
      { id: 'qa-mail', type: 'email', values: { email: 'kontakt4711@example.org', source: 'Impressum', url: 'https://example.org/impressum' }, images: [], attachments: [] },
      { id: 'qa-tabelle', type: 'document', values: { title: 'Umsatzliste', source: 'Bereitstellung durch Hinweisgeber' },
        images: [], attachments: [
          asset('qa-xlsx', 'umsatzliste.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'scripts/e2e/fixtures/qa.xlsx'),
          asset('qa-bin', 'rohdaten.bin', 'application/octet-stream', ''),
        ] },
    ]),
    base('qa-doku-a', teamNord.id, 'documentationReport', 'QA-SUCHE-2', 'Anzeige Fahrrad', [
      { id: 'qa-doku-card', type: 'docCard', values: { title: 'Anzeige vom 03.03.', cardNote: 'Kennung 4711 im Anzeigetext', cardDate: '2026-03-03', persons: 'Erika Beispiel' },
        images: [asset('qa-img-doku', 'foto-anzeige.png', 'image/png', 'assets/qa.png')],
        attachments: [asset('qa-csv', 'protokoll.csv', 'text/csv', '', { text: 'Datum;Betrag\n03.03.2026;47,11\n' })] },
    ]),
    base('qa-leer-a', teamNord.id, 'osint', 'QA-LEER', 'Vorgang ohne Belege', [
      { id: 'qa-leer-mail', type: 'email', values: { email: 'leer@example.net' }, images: [], attachments: [] },
    ]),
    base('qa-osint-b', teamSued.id, 'osint', 'QA-SUED-1', 'Südfall', [
      { id: 'qa-sued-mail', type: 'email', values: { email: 'kontakt4711@example.org', source: 'Südquelle' },
        images: [], attachments: [asset('qa-sued-pdf', 'sued-4711.pdf', 'application/pdf', 'scripts/e2e/fixtures/qa.pdf')] },
    ]),
  ];
}

export async function seedEvidenceSearch(page, { workspace = teamNord.id } = {}) {
  const cases = evidenceSearchCases();
  await page.addInitScript(({ casesKey, profilesKey, cases, workspaces, workspace }) => {
    if (location.protocol !== 'http:') return;
    if (!localStorage.getItem(casesKey)) localStorage.setItem(casesKey, JSON.stringify({ version: 6, cases }));
    if (!localStorage.getItem(profilesKey)) localStorage.setItem(profilesKey, JSON.stringify({ version: 2, profiles: [], workspaces }));
    const key = 'traceline.workspace-session.v1';
    if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, JSON.stringify({ id: workspace, operatorId: '' }));
  }, { casesKey, profilesKey, cases, workspaces: [teamNord, teamSued], workspace });
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
}
