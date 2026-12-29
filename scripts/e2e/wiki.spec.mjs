// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';

test('integrated offline Wiki: topbar button, F1, all 12 chapters, images, search, pins & lightbox', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);

  // Open via topbar button
  await page.locator('#openWikiButton').click();
  await expect(page.locator('#wikiOverlay')).toBeVisible();
  await expect(page.locator('#wikiNav [data-wiki-chapter]')).toHaveCount(12);

  // Walk through all 12 chapters: every figure image loads and every chapter has reference rows
  const chapterIds = await page.locator('#wikiNav [data-wiki-chapter]').evaluateAll((nodes) =>
    nodes.map((node) => node.dataset.wikiChapter),
  );
  expect(chapterIds.length).toBe(12);
  for (const id of chapterIds) {
    await page.locator(`#wikiNav [data-wiki-chapter="${id}"]`).click();
    await expect(page.locator('#wikiContent .wiki-table tbody tr').first()).toBeVisible();
    const imgCount = await page.locator('#wikiContent .wiki-figure img').count();
    for (let i = 0; i < imgCount; i += 1) {
      const img = page.locator('#wikiContent .wiki-figure img').nth(i);
      await expect(img).toBeVisible();
      const loaded = await img.evaluate(async (el) => {
        if (!el.complete) {
          await new Promise((resolve) => {
            el.addEventListener('load', resolve, { once: true });
            el.addEventListener('error', resolve, { once: true });
          });
        }
        return el.complete && el.naturalWidth > 0;
      });
      expect(loaded, `Image failed in chapter ${id}`).toBe(true);
    }
  }

  // Test pin & legend sync and lightbox + two-stage Escape
  await page.locator('#wikiNav [data-wiki-chapter="schnelleinstieg"]').click();
  await page.locator('#wikiContent [data-wiki-pin="4"]').click();
  await expect(page.locator('#wikiContent [data-wiki-pin="4"]')).toHaveClass(/is-active/);
  await expect(page.locator('#wikiContent [data-wiki-legend="4"]')).toHaveClass(/is-active/);

  await page.locator('#wikiContent [data-wiki-zoom]').click();
  await expect(page.locator('#wikiLightbox')).toBeVisible();
  // First Escape closes only the lightbox
  await page.keyboard.press('Escape');
  await expect(page.locator('#wikiLightbox')).toBeHidden();
  await expect(page.locator('#wikiOverlay')).toBeVisible();
  // Second Escape closes the Wiki and returns focus
  await page.keyboard.press('Escape');
  await expect(page.locator('#wikiOverlay')).toBeHidden();
  await expect(page.locator('#openWikiButton')).toBeFocused();

  // Open via F1 and test search queries
  await page.keyboard.press('F1');
  await expect(page.locator('#wikiOverlay')).toBeVisible();
  for (const term of ['Zweimonitor', 'SHA-256', 'Vorgangsordner', 'Quelle ausblenden']) {
    await page.locator('#wikiSearchInput').fill(term);
    await expect(page.locator('#wikiContent .wiki-search-results .wiki-search-hit').first()).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('#wikiOverlay')).toBeHidden();
});

test('Wiki context help buttons open the right chapter without closing underlying dialogs or Dual-Report window', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);

  // Dashboard context button -> uebersicht
  await page.locator('.wiki-heading-row [data-wiki-topic="uebersicht"]').click();
  await expect(page.locator('#wikiOverlay')).toBeVisible();
  await expect(page.locator('#wikiNav [data-wiki-chapter="uebersicht"]')).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(page.locator('#wikiOverlay')).toBeHidden();

  // Settings context button -> einstellungen (Settings stays open on Escape)
  await page.locator('.topbar-more > summary').click();
  await page.locator('#openSettingsButton').click();
  await expect(page.locator('#settingsOverlay')).toBeVisible();
  await page.locator('#settingsOverlay .settings-dialog-header [data-wiki-topic="einstellungen"]').click();
  await expect(page.locator('#wikiOverlay')).toBeVisible();
  await expect(page.locator('#wikiNav [data-wiki-chapter="einstellungen"]')).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(page.locator('#wikiOverlay')).toBeHidden();
  await expect(page.locator('#settingsOverlay')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#settingsOverlay')).toBeHidden();

  // Open synthetic OSINT case: Canvas context button -> canvas
  await openSyntheticOsint(page);
  await page.locator('#graphToolbar [data-wiki-topic="canvas"]').click();
  await expect(page.locator('#wikiOverlay')).toBeVisible();
  await expect(page.locator('#wikiNav [data-wiki-chapter="canvas"]')).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(page.locator('#wikiOverlay')).toBeHidden();

  // Live Report Editor context button -> bericht (Preview stays open on Escape)
  await page.locator('#liveReportButton').click();
  await expect(page.locator('#previewOverlay')).toBeVisible();
  await page.locator('#documentActions [data-wiki-topic="bericht"]').click();
  await expect(page.locator('#wikiOverlay')).toBeVisible();
  await expect(page.locator('#wikiNav [data-wiki-chapter="bericht"]')).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(page.locator('#wikiOverlay')).toBeHidden();
  await expect(page.locator('#previewOverlay')).toBeVisible();

  // Dual-Monitor Report popup window -> Wiki opens above previewOverlay and closes cleanly
  const popupPromise = page.waitForEvent('popup');
  await page.locator('#openDualReportWindow').click();
  const report = await popupPromise;
  await expect(report.locator('#documentActions [data-wiki-topic="zweimonitor"]')).toBeVisible({ timeout: 10000 });
  await report.locator('#documentActions [data-wiki-topic="zweimonitor"]').click();
  await expect(report.locator('#wikiOverlay')).toBeVisible();
  await expect(report.locator('#wikiNav [data-wiki-chapter="zweimonitor"]')).toHaveAttribute('aria-current', 'page');
  await report.keyboard.press('Escape');
  await expect(report.locator('#wikiOverlay')).toBeHidden();
  await expect(report.locator('#previewOverlay')).toBeVisible();
  await report.close();
});
