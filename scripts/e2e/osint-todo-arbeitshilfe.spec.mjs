// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

// A To-do card in an OSINT case is a pure work aid: no report switch, no
// export check item, no export content and no "Recherchefunde" count.
const privateText = /QA-Arbeitsliste|QA interne Aufgabe|QA zweite Aufgabe/u;
const fixture = {
  id: 'qa-osint-todo-aid', version: 6, mode: 'osint', case: { caseNumber: 'QA-OSINT-AID' },
  modules: [
    { id: 'qa-account', type: 'genericAccount', values: { platform: 'QA Dienst', username: 'qa_konto', derivedFromId: 'case-information-root' } },
    { id: 'qa-todo', type: 'todoCard', autoText: false, narrative: 'QA interne Aufgabe als alter Berichtstext.', values: {
      title: 'QA-Arbeitsliste', includeInReport: true,
      items: [{ text: 'QA interne Aufgabe', done: true }, { text: 'QA zweite Aufgabe', done: false }],
    } },
  ],
  canvas: { coordinateVersion: 2, positions: { 'qa-account': { x: -280, y: -90 }, 'qa-todo': { x: 240, y: -90 } } },
};

test('OSINT-Checkliste bleibt Arbeitshilfe: fester Hinweis, keine Exportprüfung, kein Recherchefund', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#projectFileInput').setInputFiles({
    name: 'qa.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)),
  });

  // Dashboard: only the account counts as a research finding.
  const caseCard = page.locator('.case-card').filter({ hasText: 'QA-OSINT-AID' });
  await expect(caseCard.locator('.case-card-meta > div').first()).toHaveText(/Recherchefunde\s*1/u);
  await caseCard.locator('[data-open-case]').click();
  await expect(page.locator('#graphViewport')).toBeVisible();

  // Canvas: fixed "Nur Canvas" on the To-do card, the regular switch elsewhere.
  const todoNode = page.locator('.graph-node[data-graph-node="qa-todo"]');
  await expect(todoNode.locator('[data-toggle-node-report]')).toHaveCount(0);
  const badge = todoNode.locator('.graph-report-fixed');
  await expect(badge).toHaveText('○ Nur Canvas');
  await expect(page.locator('.graph-node[data-graph-node="qa-account"] [data-toggle-node-report]')).toHaveText('✓ Im Bericht');
  await badge.click();
  await expect(page.locator('#toast')).not.toContainText('im Bericht ausgegeben');
  await expect(todoNode.locator('[data-todo-progress]')).toHaveText('1/2');

  // Inspector offers no report switch for the card either.
  await page.evaluate(() => { selectedModuleId = 'qa-todo'; renderInspector(); });
  await expect(page.locator('#inspector .inspector-title h3')).toHaveText('Checkliste');
  await expect(page.locator('[data-inspector-tab="report"]')).toHaveCount(0);
  await expect(page.locator('#inspector .report-visibility-field')).toHaveAttribute('hidden', '');
  await page.evaluate(() => { selectedModuleId = 'qa-account'; renderInspector(); });
  await expect(page.locator('[data-inspector-tab="report"]')).toHaveCount(1);
  await expect(page.locator('#inspector .report-visibility-field')).not.toHaveAttribute('hidden', '');

  // Loading resets the saved flag (normalizeProject). A v252 session could
  // switch it on in memory, so report, export check and export content must
  // leave the card out regardless of the flag.
  const loaded = await page.evaluate(() => {
    const todo = project.modules.find(module => module.id === 'qa-todo');
    const flag = todo.values.includeInReport;
    Object.assign(todo, { autoText: false, narrative: 'QA interne Aufgabe als alter Berichtstext.' });
    todo.values.includeInReport = true;
    return flag;
  });
  expect(loaded).toBe(false);
  const result = await page.evaluate(() => {
    renderPreviewReview();
    return {
      review: document.querySelector('#previewReview').textContent,
      issues: buildReportAnalysis().issues.map(item => item.code),
      print: validateForPrint().join(' | '),
      included: reportIncludedModules().map(module => module.id),
      data: JSON.stringify(collectReportData()),
    };
  });
  expect(result.included).toEqual(['qa-account']);
  expect(result.issues).not.toContain('incomplete-modules');
  expect(result.review).not.toMatch(/leer und werden nicht ausgegeben/u);
  expect(result.review).toContain('1 Recherchebaustein(e) werden ausgegeben');
  expect(result.print).not.toMatch(/leer/u);
  expect(result.data).not.toMatch(privateText);

  // Progress and tasks stay usable in the research overview.
  await page.locator('#canvasOverviewSelect').selectOption('research');
  const overview = page.locator('.research-overview-dialog[open]');
  await expect(overview).toContainText('QA-Arbeitsliste');
  await expect(overview).toContainText('1/2 erledigt');
});
