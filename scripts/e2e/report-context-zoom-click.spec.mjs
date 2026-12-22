import {sectionTool,outline} from './live-report-helpers.mjs';
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

for (const mode of ['osint', 'documentationReport']) {
  test(`${mode} – Doppelklick auf eine gezoomte Karte öffnet ihre Details`, async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !document.body.inert);
    page.on('dialog', dialog => dialog.accept());
    const card = (id, title, derivedFromId) => ({
      id, type: mode === 'osint' ? 'person' : 'docCard',
      values: { title, name: title, derivedFromId, includeInReport: true },
      narrative: title, autoText: false, images: [], attachments: [],
    });
    const fixture = { id: 'qa-zoom', version: 6, mode, case: { caseNumber: 'QA' },
      modules: [card('source', 'QA Quelle', mode === 'osint' ? 'case-information-root' : ''), card('target', 'QA Ziel', 'source')],
      canvas: { positions: { source: { x: 100, y: 20 }, target: { x: 880, y: 20 } } } };
    await page.locator('#projectFileInput').setInputFiles({
      name: 'qa.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)),
    });
    await page.locator('[data-open-case]').first().click();
    await page.locator(mode==='osint'?'#liveReportButton':'[data-work-view="report"]').click();
    if(mode === 'osint') await sectionTool(page,'source','Canvas-Ausschnitt');
    const panel = page.locator('#reportContext');
    const zoom = panel.locator('[data-report-context-zoom="1"]');
    for (let step = 0; step < 4; step++) await zoom.click();
    const node = panel.locator('[data-report-context-node="source"]');
    const point = await node.evaluate(card => {
      const viewport = card.closest('.report-context-viewport');
      const v = viewport.getBoundingClientRect(), box = card.getBoundingClientRect();
      viewport.scrollBy(box.x + box.width / 2 - (v.x + v.width / 2), box.y + box.height / 2 - (v.y + v.height / 2));
      const positioned = card.getBoundingClientRect();
      return {
        x: (Math.max(v.left, positioned.left) + Math.min(v.right, positioned.right)) / 2,
        y: (Math.max(v.top, positioned.top) + Math.min(v.bottom, positioned.bottom)) / 2,
      };
    });
    expect(await panel.locator('.report-context-viewport').evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    // Real pointer events exercise hit testing and pointer capture.
    await page.mouse.dblclick(point.x, point.y);
    const details = page.getByRole('button', { name: 'Zurück zum Bericht' }).first();
    await expect(details).toBeVisible({ timeout: 3000 });
    await expect(page.locator('dialog[open]').last()).toContainText('QA Quelle');
    // Dragging the zoomed excerpt still pans it (capture now starts on movement).
    await details.click();
    await expect(details).toHaveCount(0);
    const viewport = panel.locator('.report-context-viewport');
    const before = await viewport.evaluate(el => [el.scrollLeft, el.scrollTop]);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    for (let step = 1; step <= 6; step++) await page.mouse.move(point.x - step * 15, point.y - step * 10);
    await page.mouse.up();
    const after = await viewport.evaluate(el => [el.scrollLeft, el.scrollTop]);
    expect(after[0]).toBeGreaterThan(before[0] + 40);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  });
}
