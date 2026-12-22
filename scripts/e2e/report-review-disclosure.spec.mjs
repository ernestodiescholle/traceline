// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

for (const mode of ['osint', 'documentationReport']) {
  test(`${mode} – Berichtshinweise lassen sich einklappen und merken den Zustand`, async ({ page }) => {
    const open = async () => {
      await page.goto('/');
      await page.waitForFunction(() => !document.body.inert);
      await page.evaluate(async mode => {
        project = normalizeProject({ id: 'qa-review', version: 6, mode,
          modules: mode === 'osint' ? [] : [1, 2, 3].map(i => ({ id: 'qa-' + i, type: 'docCard', values: { title: 'QA ' + i, derivedFromId: i === 3 ? 'qa-1' : '' } })) });
        showWorkarea();
        if (mode === 'osint') await printProject();
        else setWorkView('report');
      }, mode);
      if(mode==='osint') await page.locator('#documentActions').getByText('Exportprüfung').click();
    };
    const panel = mode === 'osint' ? page.locator('#previewReview') : page.locator('.investigation-hints').filter({ hasText: 'Hinweise – nicht Teil des Berichts' });
    const list = panel.locator('ul').first();
    const toggle = panel.locator('[data-review-toggle]');
    await open();
    await expect(list).toBeVisible();
    const summary = panel.locator('.report-review-actions > span');
    if (mode === 'osint') {
      await expect(summary).toContainText(/\d+ Fehler/);
      expect(await list.locator('.error').count()).toBeGreaterThan(0);
      await expect(panel.locator('.report-review-error')).toContainText('!');
    } else await expect(summary).toContainText(/\d+ Hinweis/);
    const report = mode === 'osint' ? page.locator('#previewContent') : page.locator('[data-investigation-card]').first();
    const snapshot = await report.innerHTML();
    const items = await list.locator('li').allTextContents();
    if (mode === 'osint') {
      const filters = panel.getByRole('group', {name:'Exportprüfung filtern'});
      await filters.getByRole('button', {name:'Fehler'}).click();
      await expect(list.locator('li:not(.error):visible')).toHaveCount(0);
      await expect(list.locator('.error').first()).toBeVisible();
      await filters.getByRole('button', {name:'Alle'}).click();
      await expect(list.locator('li:visible')).toHaveCount(items.length);
    }
    if (mode === 'osint') {
      // The check has its own window. It never opens folded, whatever an older version remembered.
      await expect(toggle).toHaveCount(0);
      await page.evaluate(() => localStorage.setItem(window.eval('REPORT_REVIEW_COLLAPSED_KEY') + 'osint','true'));
      await page.getByText('Zurück zum Dokument',{exact:true}).click();
      await expect(panel).toBeHidden();
      expect(await report.innerHTML()).toEqual(snapshot);
      await open();
      await expect(list).toBeVisible();
      expect(await list.locator('li').allTextContents()).toEqual(items);
      return;
    }
    await toggle.click();
    await expect(toggle).toHaveText('Einblenden');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(summary).toBeVisible();
    await expect(list).toBeHidden();
    expect(await report.innerHTML()).toEqual(snapshot);
    await open();
    await expect(toggle).toHaveText('Einblenden');
    await expect(list).toBeHidden();
    await toggle.press('Enter');
    await expect(list).toBeVisible();
    expect(await list.locator('li').allTextContents()).toEqual(items);
  });
}
