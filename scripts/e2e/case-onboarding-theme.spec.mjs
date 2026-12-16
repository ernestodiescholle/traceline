// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

for (const { preference, system, resolved } of [
  { preference: 'light', system: 'dark', resolved: 'light' },
  { preference: 'dark', system: 'light', resolved: 'dark' },
  { preference: 'system', system: 'light', resolved: 'light' },
  { preference: 'system', system: 'dark', resolved: 'dark' },
]) {
  test(`case start action follows theme ${preference}, system ${system}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: system });
    await page.goto('/');
    await expect(page.locator('body')).not.toHaveAttribute('inert', '');
    await page.locator('#themeSelect').selectOption(preference);
    await expect(page.locator('html')).toHaveAttribute('data-theme', resolved);
    await page.locator('#dashboardNewCaseButton').click();
    await page.locator('.case-mode-dialog [data-case-mode-create]').click();
    const button = page.locator('#startResearchButton');
    await expect(button).toBeVisible();
    await page.locator('#caseForm [data-field="caseNumber"]').fill('QA-THEME-ÄÖÜ');
    const panel = page.locator('.case-panel');
    for (const position of ['start', 'end']) {
      await panel.evaluate((element, position) => {
        element.scrollTop = position === 'start' ? 0 : element.scrollHeight;
      }, position);
      await expect.poll(() => panel.evaluate((element, position) => position === 'start'
        ? element.scrollTop === 0
        : element.scrollTop + element.clientHeight >= element.scrollHeight - 1, position)).toBe(true);
      const surroundings = await page.locator('body.case-onboarding .workspace').evaluate(element => {
        const reference = document.createElement('span');
        reference.style.backgroundColor = 'var(--bg)';
        document.body.append(reference);
        const expected = getComputedStyle(reference).backgroundColor;
        // Compare the form with the shared panel style, including its existing dark-mode override.
        reference.style.removeProperty('background-color');
        reference.className = 'panel';
        const expectedPanel = getComputedStyle(reference).backgroundColor;
        reference.remove();
        const panel = element.querySelector('.case-panel');
        const panelRect = panel.getBoundingClientRect();
        const workspaceRect = element.getBoundingClientRect();
        const visibleBottom = Math.min(workspaceRect.bottom, window.innerHeight);
        const belowPanelY = (panelRect.bottom + visibleBottom) / 2;
        const belowPanel = document.elementFromPoint(workspaceRect.left + workspaceRect.width / 2, belowPanelY);
        return {
          expected,
          actual: getComputedStyle(element).backgroundColor,
          expectedPanel,
          actualPanel: getComputedStyle(panel).backgroundColor,
          visibleSpaceBelowPanel: visibleBottom - panelRect.bottom,
          belowPanelIsWorkspace: belowPanel === element,
          belowPanelColor: belowPanel && getComputedStyle(belowPanel).backgroundColor,
        };
      });
      // Cover the outer work surface, not only the button crop: it remains visible below the form.
      expect(surroundings.actual).toBe(surroundings.expected);
      expect(surroundings.actualPanel).toBe(surroundings.expectedPanel);
      expect(surroundings.visibleSpaceBelowPanel).toBeGreaterThan(1);
      expect(surroundings.belowPanelIsWorkspace).toBe(true);
      expect(surroundings.belowPanelColor).toBe(surroundings.expected);
      await page.screenshot({ path: testInfo.outputPath(`case-full-scroll-${position}.png`), fullPage: true });
    }
    await button.scrollIntoViewIfNeeded();

    const styles = await button.evaluate(element => {
      const reference = document.createElement('button');
      reference.className = 'button primary';
      reference.style.transition = 'none';
      document.body.append(reference);
      const expected = getComputedStyle(reference);
      const actual = getComputedStyle(element);
      const result = {
        actual: { color: actual.color, background: actual.backgroundImage, border: actual.borderColor },
        expected: { color: expected.color, background: expected.backgroundImage, border: expected.borderColor },
        height: element.getBoundingClientRect().height,
        actionBackground: getComputedStyle(element.parentElement).backgroundImage,
      };
      reference.style.background = 'var(--surface)';
      result.surface = getComputedStyle(reference).backgroundColor;
      reference.remove();
      return result;
    });
    // The sticky action strip must not introduce a hard-coded white panel in dark mode.
    expect(styles.actionBackground).toContain(styles.surface);
    expect(styles.actual).toEqual(styles.expected);
    expect(styles.height).toBeGreaterThanOrEqual(44);
    await page.locator('.case-start-actions').screenshot({ path: testInfo.outputPath('action-default.png') });

    await button.hover();
    await expect.poll(() => button.evaluate(element => {
      const reference = document.createElement('span');
      reference.style.backgroundColor = 'var(--accent-hover)';
      document.body.append(reference);
      const matches = getComputedStyle(element).backgroundColor === getComputedStyle(reference).backgroundColor;
      reference.remove();
      return matches;
    })).toBe(true);
    await page.locator('.case-start-actions').screenshot({ path: testInfo.outputPath('action-hover.png') });

    await page.keyboard.press('Tab');
    await button.focus();
    await expect(button).toBeFocused();
    await expect.poll(() => button.evaluate(element => element.matches(':focus-visible'))).toBe(true);
    await expect(button).toHaveCSS('outline-style', 'solid');
    await expect(button).toHaveCSS('outline-width', '2px');
    await page.locator('.case-start-actions').screenshot({ path: testInfo.outputPath('action-focus.png') });

    await page.keyboard.press('Enter');
    await expect(page.locator('body')).not.toHaveClass(/case-onboarding/);
    await expect(page.locator('#graphViewport')).toBeVisible();
    await expect(page.locator('#activeCaseTitle')).toHaveText('QA-THEME-ÄÖÜ');
  });
}
