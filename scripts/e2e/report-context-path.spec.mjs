import {sectionTool,outline} from './live-report-helpers.mjs';
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticDocumentation } from './synthetic-documentation-fixture.mjs';

// The report Canvas excerpt shows how a card was reached on the Canvas,
// independent of which cards are in the report (v240).
const tiktok = (id, username, derivedFromId, includeInReport = true) => ({ id, type: 'tiktok', values: { username, displayName: username, includeInReport, attributionStatus: 'unresolved', derivedFromId }, narrative: `Auf TikTok wurde ${username} gefunden. Die Zuordnung bleibt offen.`, autoText: false, images: [], attachments: [] });
const fixture = { id: 'context-path-qa', version: 6, case: { caseNumber: 'CONTEXT-PATH-QA' }, canvas: {}, modules: [
  tiktok('qa-start', 'qa_start', 'case-information-root'),
  tiktok('qa-middle', 'qa_middle', 'qa-start', false),
  tiktok('qa-target', 'qa_target', 'qa-middle'),
] };

test('OSINT excerpt: direct predecessor by default, full Canvas path on request, excluded cards faded', async ({ page }) => {
  await page.addInitScript(({ fixture }) => {
    window.__TAURI__ = { core: { invoke: async (command) => {
      if (command === 'desktop_storage_generation') return '';
      if (command === 'load_case_projects') return [JSON.stringify(fixture)];
      if (command === 'plugin:dialog|message') return 'OK';
      return null;
    } } };
  }, { fixture });
  await page.goto('/');
  await page.locator('[data-open-case]').click();
  await page.locator('#liveReportButton').click();
  await (await outline(page)).locator('[data-outline-filter=all]').click();
  await sectionTool(page,'qa-target','Canvas-Ausschnitt');
  const context = page.locator('#reportContext');
  const direct = context.locator('[data-report-context-path="direct"]');
  const path = context.locator('[data-report-context-path="path"]');
  const edges = () => context.locator('.report-context-edge').evaluateAll(items => items.map(edge => `${edge.dataset.reportContextSource}>${edge.dataset.reportContextTarget}`).sort());
  await expect(direct).toHaveAttribute('aria-pressed', 'true');
  await expect(path).toHaveAttribute('aria-pressed', 'false');
  // The predecessor is not in the report and is shown anyway.
  await expect.poll(edges).toEqual(['qa-middle>qa-target']);
  const middle = context.locator('[data-report-context-node="qa-middle"]');
  await expect(middle).toHaveClass(/is-excluded/u);
  await expect(middle).toContainText('Nicht im Bericht');
  await expect(context.locator('[data-report-context-node="qa-target"]')).not.toHaveClass(/is-excluded/u);
  await expect(context).not.toContainText('keine Verbindung');

  await path.click();
  await expect(path).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(edges).toEqual(['case-information-root>qa-start', 'qa-middle>qa-target', 'qa-start>qa-middle']);
  await expect(context.locator('[data-report-context-node="case-information-root"]')).not.toHaveClass(/is-excluded/u);
  await expect(context.locator('.report-context-node.is-excluded')).toHaveCount(1);

  await direct.click();
  await expect.poll(edges).toEqual(['qa-middle>qa-target']);
  // The report itself still follows the report selection.
  const paragraphs = await page.evaluate(() => collectReportData().reportParagraphs.map(paragraph => paragraph.text).join(' '));
  expect(paragraphs).not.toContain('qa_middle');

  // A card without any predecessor on the Canvas says so.
  await page.evaluate(() => { project.modules[0].values.derivedFromId = ''; renderModules(); });
  await sectionTool(page,'qa-start','Canvas-Ausschnitt');
  await expect(context).toContainText('Für dieses Kärtchen ist im Canvas kein Vorgänger verbunden.');
});

// Restored with the synthetic fixtures (scripts/e2e/synthetic-*-fixture.mjs).
test('documentation excerpt keeps its direct view and offers the full Canvas path too', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await page.locator('[data-work-view="report"]').click();
  const context = page.locator('#reportContext');
  await page.locator('[data-investigation-card="syn-dok-bank"]').getByRole('button', { name: /Bankauskunft/ }).click();
  await expect(context.locator('.report-context-node.is-current')).toHaveAttribute('data-report-context-node', 'syn-dok-bank');
  const edges = () => context.locator('.report-context-edge').evaluateAll(items => items.map(edge => `${edge.dataset.reportContextSource}>${edge.dataset.reportContextTarget}`).sort());
  const directEdges = await edges();
  expect(directEdges).toEqual(expect.arrayContaining(['syn-dok-chat>syn-dok-bank', 'syn-dok-konto>syn-dok-bank']));
  await expect(context.locator('[data-report-context-path="direct"]')).toHaveAttribute('aria-pressed', 'true');
  await context.locator('[data-report-context-path="path"]').click();
  await expect.poll(async () => (await edges()).length).toBeGreaterThan(directEdges.length);
  const full = await edges();
  expect(full).toEqual(expect.arrayContaining(directEdges));
  // Every further arrow leads (indirectly) to the selected card.
  const targets = new Set(full.map(edge => edge.split('>')[1]));
  for (const edge of full) expect(targets.has(edge.split('>')[1])).toBe(true);
  await expect(context.locator('.report-context-node.is-excluded')).toHaveCount(0);
  await context.locator('[data-report-context-path="direct"]').click();
  await expect.poll(edges).toEqual(directEdges);
});
