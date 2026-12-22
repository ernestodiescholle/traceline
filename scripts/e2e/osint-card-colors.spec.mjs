import {sectionTool,outline} from './live-report-helpers.mjs';
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

test('Einheitliche Kartenköpfe mit Farbakzent in Canvas, Bericht und HTML', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  const coverage = await page.evaluate(() => {
    const card = (id, type, values) => ({ id, type, values: { username: id, includeInReport: true, ...values }, narrative: 'Synthetisch.', autoText: false });
    project = normalizeProject({ id: 'qa-colors', version: 6, mode: 'osint', case: { caseNumber: 'QA Farben' },
      modules: [
        card('snap', 'snapchat', { derivedFromId: 'case-information-root' }),
        card('tok', 'tiktok', { derivedFromId: 'snap' }),
        card('chat', 'genericAccount', { ...entityPresets.whatsapp.values, derivedFromId: 'tok' }),
        card('override', 'facebook', { canvasColor: '#456789', derivedFromId: 'chat' }),
      ],
      canvas: { positions: { snap: { x: 110, y: 55 }, tok: { x: 470, y: 55 }, chat: { x: 110, y: 320 }, override: { x: 470, y: 320 } } },
    });
    showWorkarea();
    renderCanvas();
    fitCanvasToView('auto');
    return {
      types: Object.keys(moduleTypes).filter(type => !['docCard', 'todoCard'].includes(type)).every(type => Boolean(OSINT_TYPE_COLORS[type])),
      presets: Object.keys(entityPresets).every(key => Boolean(OSINT_PRESET_COLORS[key])),
    };
  });
  expect(coverage).toEqual({ types: true, presets: true });

  const header = id => page.locator(`[data-graph-node="${id}"] .graph-node-header`);
  for (const theme of ['light', 'dark']) {
    await page.locator('#themeSelect').selectOption(theme);
    const neutral = await header('snap').evaluate(el => getComputedStyle(el).backgroundColor);
    const ink = await header('snap').evaluate(el => getComputedStyle(el).color);
    for (const [id, accent] of Object.entries({ snap:'rgb(255, 223, 34)', tok:'rgb(37, 36, 40)', chat:'rgb(24, 131, 77)', override:'rgb(69, 103, 137)' })) {
      await expect(header(id)).toHaveCSS('border-top-color', accent);
      await expect(header(id)).toHaveCSS('border-top-width', '8px');
      await expect(header(id)).toHaveCSS('background-color', neutral);
      await expect(header(id)).toHaveCSS('color', ink);
      expect(neutral).not.toBe(accent);
      const card = page.locator('[data-graph-node="' + id + '"]');
      const radius = await card.evaluate(el => getComputedStyle(el).borderBottomLeftRadius);
      expect(parseFloat(radius)).toBeGreaterThan(0);
      for (const side of ['left','right']) await expect(card.locator('.graph-node-body')).toHaveCSS('border-bottom-' + side + '-radius', radius);
    }
    await expect(header('tok')).toHaveCSS('color', await page.locator('.graph-node-body').first().evaluate(el => getComputedStyle(el).color));
    if (theme === 'dark') expect(await page.locator('[data-graph-node="tok"]').evaluate(card => getComputedStyle(card).borderTopColor))
      .not.toBe('rgb(37, 36, 40)');
    if (testInfo.project.name === 'chromium') await page.locator('#graphViewport').screenshot({ path: testInfo.outputPath(`canvas-${theme}.png`) });
  }
  expect(await page.evaluate(() => project.modules.map(module => module.values.canvasColor || null))).toEqual([null, null, null, '#456789']);

  await page.locator('#liveReportButton').click();
  await sectionTool(page,'tok','Canvas-Ausschnitt');
  const excerpt = page.locator('#reportContext');
  await expect(excerpt.locator('.context-checks, .report-graph-hints')).toHaveCount(0);
  await expect(excerpt.locator('[data-report-context-node="snap"]')).toHaveCSS('border-top-color', 'rgb(255, 223, 34)');
  await expect(excerpt.locator('[data-report-context-node="tok"]')).toHaveCSS('border-top-color', 'rgb(37, 36, 40)');
  if (testInfo.project.name === 'chromium') await excerpt.screenshot({ path: testInfo.outputPath('report-dark.png') });

  await page.locator('#closePreviewButton').click();
  const html = await page.evaluate(async () => CanvasExport.render(await buildCanvasHtmlView(), sha256Base64));
  const exported = await page.context().newPage();
  await exported.setContent(html);
  const exportedHeader = id => exported.locator(`[data-graph-node="${id}"] .graph-node-header`);
  await expect(exportedHeader('snap')).toHaveCSS('border-top-color', 'rgb(255, 223, 34)');
  await expect(exportedHeader('snap')).toHaveCSS('background-color', await exportedHeader('override').evaluate(el => getComputedStyle(el).backgroundColor));
  await expect(exportedHeader('override')).toHaveCSS('border-top-color', 'rgb(69, 103, 137)');
});

test('Canvas uses the same 8px accent for documents, notes and tasks in both themes', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(() => {
    project = normalizeProject({ id: 'qa-document-colors', version: 6, mode: 'documentationReport',
      case: { caseNumber: 'QA Akzent' }, modules: [
        createDocCard({ title: 'Dokumentation' }),
        { id: 'note', type: 'freeText', values: { canvasNote: true, heading: 'Notiz', text: 'QA' } },
        { id: 'todo', type: 'todoCard', values: { title: 'Liste', items: [{ text: 'Offen', done: false }] } },
      ] });
    showWorkarea();
    renderCanvas();
  });
  for (const theme of ['light', 'dark']) {
    await page.locator('#themeSelect').selectOption(theme);
    for (const kind of ['doc-card', 'canvas-note', 'canvas-todo']) {
      await expect(page.locator('.graph-node.' + kind + ' .graph-node-header')).toHaveCSS('border-top-width', '8px');
    }
  }
});
