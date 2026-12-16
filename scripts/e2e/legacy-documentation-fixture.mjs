// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { createHash } from 'node:crypto';
import { expect } from './workspace-test-fixture.mjs';

const text = 'Synthetischer Beleg aus dem alten Dokumentationsmodus.';
export const legacyDocumentationAsset = {
  id: 'alt-beleg', name: 'Vermerk.txt', type: 'text/plain', size: Buffer.byteLength(text),
  sha256: createHash('sha256').update(text).digest('hex'),
  dataUrl: `data:text/plain;base64,${Buffer.from(text).toString('base64')}`,
  content: { status:'ok', kind:'text', truncated:false, readAt:'2026-01-02T12:00:00.000Z',
    parts:[{ label:'Text', page:null, ocr:false, text }] },
};
export const legacyDocumentationCase = {
  id: 'alt-dok-qa', version: 6, mode: 'documentation', createdAt: '2026-01-02T12:00:00.000Z',
  case: { caseNumber: 'QA-ALT-DOK', subject: 'Ausgangsstand', date: '2026-01-02' },
  modules: [
    { id: 'anzeige', type: 'docCard', values: { title: 'Anzeige', cardNote: 'Synthetische Anzeige', cardDate: '2026-01-02' },
      attachments: [legacyDocumentationAsset] },
    { id: 'auswertung', type: 'docCard', values: { title: 'Auswertung', cardNote: 'Synthetischer Folgeschritt', derivedFromId: 'anzeige' } },
    { id: 'quelle', type: 'docCard', values: { title: 'Weitere Quelle' } },
  ],
  canvas: {
    coordinateVersion: 2, positions: { anzeige: { x: 15, y: 20 }, auswertung: { x: 470, y: 110 },
      quelle: { x: -471, y: 215 }, 'case-information-root': { x: -135, y: -58 } },
    connections: [{ id: 'hinweis', sourceId: 'quelle', targetId: 'auswertung', relationType: 'derived', includeInReport: true }],
  },
};

export async function expectMigratedDocumentation(page) {
  await expect(page.locator('.case-card .case-mode-chip')).toHaveText('Dokumentation');
  await page.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Canvas', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#activeCaseMode')).toHaveText('Dokumentation');

  const { mode, positions, connections, cards, asset, investigation } = await page.evaluate(() => ({
    mode: project.mode, positions: project.canvas.positions, connections: project.canvas.connections,
    cards: project.modules.map(card => [card.id, card.values.title, card.values.derivedFromId || '']),
    asset: project.modules[0].attachments[0], investigation: project.investigation,
  }));
  expect(mode).toBe('documentationReport');
  expect(positions).toEqual(legacyDocumentationCase.canvas.positions);
  expect(connections).toMatchObject(legacyDocumentationCase.canvas.connections);
  expect(cards).toEqual([['anzeige','Anzeige',''], ['auswertung','Auswertung','anzeige'], ['quelle','Weitere Quelle','']]);
  expect(asset).toMatchObject(legacyDocumentationAsset);
  expect(investigation).toEqual({ paragraphs: {}, results: '', assessment: '' });

  await expect(page.locator('#printButton')).toBeHidden();
  await page.getByRole('tab', { name: 'Bericht' }).click();
  await expect(page.locator('[data-investigation-in-report]')).toHaveText(Array(3).fill('Noch nicht im Bericht'));
  await expect(page.getByRole('button', { name: /kopieren/u })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Als Textdatei sichern', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
}
