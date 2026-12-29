// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';

async function openWikiFromMenu(page) {
  await page.locator('.topbar-more > summary').click();
  await page.locator('#openWikiButton').click();
}

test('integrated offline Wiki: Mehr menu entry, F1, all 12 chapters, 19 images, search, pins & lightbox', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);

  // Hilfe is tucked inside the Mehr dropdown rather than cluttering the topbar
  await expect(page.locator('#openWikiButton')).toBeHidden();
  await openWikiFromMenu(page);
  await expect(page.locator('#wikiOverlay')).toBeVisible();
  await expect(page.locator('#wikiNav [data-wiki-chapter]')).toHaveCount(12);

  // Walk through all 12 chapters: every workflow & UI screenshot loads and every chapter has reference rows
  const chapterIds = await page.locator('#wikiNav [data-wiki-chapter]').evaluateAll((nodes) =>
    nodes.map((node) => node.dataset.wikiChapter),
  );
  expect(chapterIds.length).toBe(12);
  let totalImages = 0;
  for (const id of chapterIds) {
    await page.locator(`#wikiNav [data-wiki-chapter="${id}"]`).click();
    await expect(page.locator('#wikiContent .wiki-table tbody tr').first()).toBeVisible();
    const imgCount = await page.locator('#wikiContent .wiki-figure img').count();
    totalImages += imgCount;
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
  expect(totalImages).toBe(19);

  // Test unified pin & legend colors, UI figure path hint, active toggle, and lightbox + two-stage Escape
  await page.locator('#wikiNav [data-wiki-chapter="schnelleinstieg"]').click();
  await expect(page.locator('#wikiContent .wiki-ui-figure .wiki-figure-path')).toBeVisible();
  const colors = await page.evaluate(() => ({
    pin: getComputedStyle(document.querySelector('#wikiContent [data-wiki-figure-ref="workflow"][data-wiki-pin="4"]')).backgroundColor,
    legend: getComputedStyle(document.querySelector('#wikiContent [data-wiki-figure-ref="workflow"][data-wiki-legend="4"] .wiki-legend-num')).backgroundColor,
  }));
  expect(colors.pin).toBe(colors.legend);
  await page.locator('#wikiContent [data-wiki-figure-ref="workflow"][data-wiki-pin="4"]').click();
  await expect(page.locator('#wikiContent [data-wiki-figure-ref="workflow"][data-wiki-pin="4"]')).toHaveClass(/is-active/);
  await expect(page.locator('#wikiContent [data-wiki-figure-ref="workflow"][data-wiki-legend="4"]')).toHaveClass(/is-active/);
  const activeColors = await page.evaluate(() => ({
    pin: getComputedStyle(document.querySelector('#wikiContent [data-wiki-figure-ref="workflow"][data-wiki-pin="4"]')).backgroundColor,
    legend: getComputedStyle(document.querySelector('#wikiContent [data-wiki-figure-ref="workflow"][data-wiki-legend="4"] .wiki-legend-num')).backgroundColor,
  }));
  expect(activeColors.pin).toBe(activeColors.legend);

  // UI screenshot pins & lightbox work independently from workflow pins
  const uiPin = page.locator('#wikiContent [data-wiki-figure-ref="ui-dashboard-mehr"][data-wiki-pin="3"]');
  await uiPin.click();
  await expect(uiPin).toHaveClass(/is-active/);
  await expect(page.locator('#wikiContent [data-wiki-figure-ref="ui-dashboard-mehr"][data-wiki-legend="3"]')).toHaveClass(/is-active/);
  await page.locator('#wikiContent [data-wiki-zoom="ui-dashboard-mehr"]').click();
  await expect(page.locator('#wikiLightbox')).toBeVisible();
  await expect(page.locator('#wikiLightboxCaption')).toContainText('Kopfleiste');
  // First Escape closes only the lightbox
  await page.keyboard.press('Escape');
  await expect(page.locator('#wikiLightbox')).toBeHidden();
  await expect(page.locator('#wikiOverlay')).toBeVisible();
  // Second Escape closes the Wiki and returns focus to Mehr summary
  await page.keyboard.press('Escape');
  await expect(page.locator('#wikiOverlay')).toBeHidden();
  await expect(page.locator('.topbar-more > summary')).toBeFocused();

  // Open via F1 and test search queries including v320 source release & docs
  await page.keyboard.press('F1');
  await expect(page.locator('#wikiOverlay')).toBeVisible();
  for (const term of ['Zweimonitor', 'SHA-256', 'Vorgangsordner', 'Quelle ausblenden', 'Entfernung übernehmen', 'Zellen gelb hervorheben', 'PDF-Seiten']) {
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

test('offline handbook: task shortcuts, step-by-step guides, dark mode, 1024px layout and offline reload', async ({ page, context, browserName }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openWikiFromMenu(page);
  const content = page.locator('#wikiContent');
  const start = page.locator('#wikiNav [data-wiki-chapter="schnelleinstieg"]');
  await start.click();
  const shortcuts = content.locator('.wiki-topics button');
  const sections = await shortcuts.evaluateAll((buttons) => buttons.map((b) => b.dataset.wikiJumpSection));
  expect(sections).toContain('steckbrief');
  expect(sections).toContain('html');
  for (const id of sections) {
    await start.click();
    await content.locator(`.wiki-topics [data-wiki-jump-section="${id}"]`).click();
    const target = content.locator(`[data-wiki-section-id="${id}"]`);
    await expect(target).toBeFocused();
    await expect(target.locator('h3')).toBeInViewport();
  }
  for (const [query, id, terms] of [
    ['Steckbrief', 'steckbrief', ['Funde hinzufügen / verwalten', 'Personenübersicht öffnen', 'Als PNG speichern']],
    ['HTML-Export', 'html', ['Nur Entitäten aus dem Bericht', 'Interne Notizen', 'Browser']],
    ['2 pro Reihe', 'bildpaar', ['3 pro Reihe']],
    ['Gruppe erstellen', 'gruppen-verbindungen', ['Umschalt', 'Gruppe auflösen']],
    ['PDF-Seiten', 'doku-anlagen', ['Ausschnitt', 'Markieren']],
    ['Zellen gelb hervorheben', 'doku-tabellen', ['Umschalttaste', 'Tabellenblatt']],
  ]) {
    await page.locator('#wikiSearchInput').fill(query);
    await content.locator(`.wiki-search-hit[data-wiki-jump-section="${id}"]`).first().click();
    const guide = content.locator(`[data-wiki-section-id="${id}"]`);
    await expect(guide).toBeFocused();
    for (const term of terms) await expect(guide).toContainText(term);
  }

  // Narrow viewport (1024×700) without horizontal overflow
  await page.setViewportSize({ width: 1024, height: 700 });
  await start.click();
  await expect(content.locator('[data-wiki-figure-ref="workflow"][data-wiki-pin]')).toHaveCount(4);
  expect(await content.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  // Dark mode readability check (no crash, dark theme applied)
  await page.keyboard.press('Escape');
  await page.locator('#themeSelect').selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await openWikiFromMenu(page);
  await expect(page.locator('#wikiOverlay')).toBeVisible();
  await page.keyboard.press('Escape');

  // Offline reload after Service Worker activation (Chromium)
  if (browserName === 'chromium') {
    await page.evaluate(async () => {
      if (!navigator.serviceWorker) return;
      await navigator.serviceWorker.ready;
    });
    await context.setOffline(true);
    try {
      await page.reload();
      await page.waitForFunction(() => !document.body.inert);
      await openWikiFromMenu(page);
      await expect(page.locator('#wikiOverlay')).toBeVisible();
      await expect(page.locator('#wikiNav [data-wiki-chapter]')).toHaveCount(12);
      const loaded = await page.locator('#wikiContent .wiki-figure img').first().evaluate((el) => el.complete && el.naturalWidth > 0);
      expect(loaded).toBe(true);
    } finally {
      await context.setOffline(false);
    }
  }
});
