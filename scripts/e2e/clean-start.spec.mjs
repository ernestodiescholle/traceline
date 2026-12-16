// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

for (const mode of ['osint', 'documentationReport']) {
  test('Clean first start and blank case in ' + mode, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/');
    await page.waitForFunction(() => !document.body.inert && typeof createNewProject === 'function');
    await expect(page.locator('#sampleMenu')).toHaveCount(0);
    expect(await page.evaluate(() => window.eval('[caseStore.cases.length,profileStore.profiles.length,browserTrash().length]'))).toEqual([0,0,0]);
    const data = await page.evaluate(async mode => {
      await window.createNewProject(mode);
      return window.eval('project.case');
    }, mode);
    const {date, ...fields} = data;
    expect(date).toBe(await page.evaluate(() => new Date().toLocaleDateString('sv-SE')));
    for (const [name,value] of Object.entries(fields)) expect(value, name).toBe(name === 'logo' ? null : '');
    expect(errors).toEqual([]);
  });
}
test('An imported case retains its own organisation and assignment', async ({page}) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  const result = await page.evaluate(() => {
    const saved = window.eval('defaultProject()');
    saved.case.department = 'QA Nord';
    saved.case.standardAssignment = 'QA Aufgabe';
    return window.eval('normalizeProject')(saved).case;
  });
  expect(result).toMatchObject({department:'QA Nord', standardAssignment:'QA Aufgabe'});
});
test('"Über TraceLine" shows the copyright, the GPL notice and the bundled license texts', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.locator('.topbar-more > summary').click();
  await page.getByRole('button', { name: 'Über TraceLine' }).click();
  const about = page.getByRole('dialog', { name: 'TraceLine by Scholle' });
  await expect(about).toBeVisible();
  await expect(about).toContainText('Copyright © 2026 Ernst Schollenberger');
  await expect(about).toContainText('GNU General Public License, Version 3 oder (nach deiner Wahl) jeder späteren Version');
  await expect(about).toContainText('ohne jede Gewährleistung');
  const text = about.locator('#aboutDocument');
  await about.getByRole('button', { name: 'Lizenztext (GPL-3.0)' }).click();
  await expect(text).toContainText('GNU GENERAL PUBLIC LICENSE');
  await expect(text).toContainText('Version 3, 29 June 2007');
  await about.getByRole('button', { name: 'Lizenzen der Drittanbieter' }).click();
  await expect(text).toContainText('Rust-Pakete der Desktop-App');
  await expect(text).toContainText('jszip 3.10.1');
  await expect(text).toContainText('Liberation Sans');
  await page.keyboard.press('Escape');
  await expect(about).toBeHidden();
  await expect(page.locator('.topbar-more > summary')).toBeFocused();
});
