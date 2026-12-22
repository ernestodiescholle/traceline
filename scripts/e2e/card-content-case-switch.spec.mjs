// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from '@playwright/test';
import { seedEvidenceSearch } from './evidence-search-fixture.mjs';

// Reading the text of a Dokumentation file can outlast the open case. A result
// for a case that was left must not change it: only the open case is saved, so
// the change would reach just the overview cache and block the next desktop start.

const contentStates = page => page.evaluate(() => window.eval(`(() => {
  const item = caseStore.cases.find(entry => entry.id === 'qa-doku-a');
  return item.modules[0].images.concat(item.modules[0].attachments).map(asset => asset.content?.status || 'none');
})()`));

async function openCaseFromDashboard(page, caseNumber) {
  // The dashboard itself or an open case: whichever button is shown there.
  await page.locator('#casesButton, #backToCasesButton').filter({ visible: true }).click();
  await page.locator('.case-card', { hasText: caseNumber }).getByRole('button', { name: 'Bearbeiten' }).click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
}

test('Dateiinhalt eines verlassenen Dokumentationsvorgangs wird verworfen und beim Wiederöffnen erneut gelesen', async ({ page }) => {
  await seedEvidenceSearch(page);
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(() => window.eval(`window.qaReads = [];
    readAssetContent = asset => new Promise(resolve => window.qaReads.push({ name: asset.name,
      finish: () => resolve({ status: 'ok', kind: 'text', parts: [{ label: 'Text', page: null, ocr: false, text: 'QA gelesen ' + asset.name }] }) }));`));

  await openCaseFromDashboard(page, 'QA-SUCHE-2');
  await expect.poll(() => page.evaluate(() => window.qaReads.length)).toBe(1);
  await openCaseFromDashboard(page, 'QA-SUCHE-1');
  await page.evaluate(() => window.qaReads[0].finish());
  await page.waitForTimeout(600);

  // The left case keeps its saved state; the second file is not started.
  expect(await page.evaluate(() => window.qaReads.length)).toBe(1);
  expect(await contentStates(page)).toEqual(['pending', 'none']);
  const cached = await page.evaluate(() => JSON.parse(localStorage.getItem('osint-berichtsbaukasten.cases.v2')).cases
    .find(entry => entry.id === 'qa-doku-a').modules[0].images[0].content?.status);
  expect(cached).toBe('pending');

  // Reopening reads the pending and the unread file.
  await openCaseFromDashboard(page, 'QA-SUCHE-2');
  for (let index = 1; index <= 2; index += 1) {
    await expect.poll(() => page.evaluate(() => window.qaReads.length)).toBe(index + 1);
    await page.evaluate(index => window.qaReads[index].finish(), index);
  }
  await expect.poll(() => contentStates(page)).toEqual(['ok', 'ok']);
  expect(await page.evaluate(() => window.qaReads.map(read => read.name))).toEqual(['foto-anzeige.png', 'foto-anzeige.png', 'protokoll.csv']);
});

test('Startprüfung: abweichender gelesener Dateiinhalt sperrt die Ablage nicht, andere Abweichungen weiterhin', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  const result = await page.evaluate(() => window.eval(`(() => {
    const base = normalizeProject({ id: 'qa-cache', version: 6, mode: 'documentationReport', updatedAt: '2026-12-08T10:00:00.000Z', case: { caseNumber: 'QA-CACHE' },
      modules: [{ id: 'qa-card', type: 'docCard', values: { title: 'QA Karte' }, images: [],
        attachments: [{ id: 'qa-file', name: 'qa.csv', type: 'text/csv', storageRef: { kind: 'desktop-file', path: 'Belege/qa-file_qa.csv' }, content: { status: 'pending' } }] }] });
    const read = JSON.parse(JSON.stringify(base));
    read.modules[0].attachments[0].content = { status: 'ok', kind: 'text', parts: [{ label: 'Text', text: 'QA' }], readAt: '2026-12-08T10:00:05.000Z' };
    const edited = JSON.parse(JSON.stringify(base));
    edited.modules[0].values.title = 'QA Karte geändert';
    const outcome = (cached, native) => { try { assertCompatibleDesktopCache(cached, native); return 'ok'; } catch (error) { return error.code; } };
    return [outcome(read, base), outcome(edited, base)];
  })()`));
  expect(result).toEqual(['ok', 'STORAGE_CACHE_DIVERGENCE']);
});

test('Desktop-Start akzeptiert nur automatisch ergänzte Positionen reiner Berichtsblöcke', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  const result = await page.evaluate(() => window.eval(`(() => {
    const disk = normalizeProject({ id: 'qa-report', version: 6, updatedAt: '2026-12-19T10:00:00Z',
      modules: ['card', 'paragraph', 'chapter', 'sub'].map((id, i) => ({
        id, type: 'freeText', values: { documentOnly: i > 0, documentKind: id }, narrative: 'Test'
      })) });
    ensureCanvasPositions(disk);
    const cached = structuredClone(disk);
    for (const id of ['paragraph', 'chapter', 'sub']) delete disk.canvas.positions[id];
    const before = JSON.stringify([cached, disk]);
    const compare = (a, b) => {
      try { assertCompatibleDesktopCache(a, b); return 'ok'; } catch (error) { return error.code; }
    };
    const accepted = compare(cached, disk);
    const unchanged = before === JSON.stringify([cached, disk]);
    const edited = structuredClone(cached);
    edited.modules[1].narrative = 'Neue Fassung';
    const moved = structuredClone(cached);
    moved.canvas.positions.sub.x++;
    const card = structuredClone(disk);
    delete card.canvas.positions.card;
    const saved = structuredClone(disk);
    saved.canvas.positions.paragraph = { x: 8, y: 12 };
    return [accepted, unchanged, compare(edited, disk), compare(moved, disk), compare(cached, card), compare(cached, saved)];
  })()`));
  expect(result).toEqual(['ok', true, ...Array(4).fill('STORAGE_CACHE_DIVERGENCE')]);
});
