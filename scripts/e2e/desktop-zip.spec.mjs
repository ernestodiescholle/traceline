// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

const caseKey = 'osint-berichtsbaukasten.cases.v2';
const profileKey = 'osint-berichtsbaukasten.profiles.v1';
const legacyKey = 'osint-berichtsbaukasten.project.v1';
const fixture = { id: 'qa-desktop-zip', version: 6, case: { caseNumber: 'QA-ZIP' }, modules: [], canvas: {} };
const profiles = { version: 2, defaultProfileId: 'qa', profiles: [{ id: 'qa', name: 'QA-Profil', values: {} }] };
const raw = {
  casesRaw: JSON.stringify({ version: 2, cases: [fixture] }, null, 2),
  profilesRaw: JSON.stringify(profiles, null, 2),
  legacyRaw: JSON.stringify(fixture, null, 2),
};

async function desktop(page, locked = false) {
  await page.addInitScript(({ caseKey, profileKey, legacyKey, fixture, profiles, raw, locked }) => {
    if (locked) {
      localStorage.setItem('osint-berichtsbaukasten.desktop-generation.v1', 'qa-zip-only');
      localStorage.setItem(caseKey, raw.casesRaw);
      localStorage.setItem(profileKey, raw.profilesRaw);
      localStorage.setItem(legacyKey, raw.legacyRaw);
    }
    window.qa = { calls: [], messages: [], opens: [], saves: [], writes: [], anchors: 0 };
    HTMLAnchorElement.prototype.click = () => { window.qa.anchors++; };
    window.__TAURI__ = {
      dialog: {
        open: async options => { window.qa.opens.push(options); return window.qa.openPath || null; },
        save: async options => { window.qa.saves.push(options); return window.qa.savePath || null; },
      },
      core: { invoke: async (command, args) => {
        window.qa.calls.push(command);
        if (command === 'load_case_projects') {
          if (locked) throw new Error('Ablage nicht lesbar');
          return [JSON.stringify(fixture)];
        }
        if (command === 'load_profiles') return JSON.stringify(profiles);
        if (command === 'desktop_storage_generation') return 'qa-zip-only';
        if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: false });
        if (command === 'plugin:dialog|message') window.qa.messages.push(args.message);
        if (command === 'save_export_to_path') {
          window.qa.writes.push(args);
          if (window.qa.failure) throw new Error('Kein Speicherplatz');
          await new Promise(resolve => { window.qa.finishWrite = resolve; });
        }
        return null;
      } },
    };
  }, { caseKey, profileKey, legacyKey, fixture, profiles, raw, locked });
  await page.goto('/');
  await expect(page.locator('body')).not.toHaveAttribute('inert');
}

test('desktop hides JSON case export and rejects native or fallback JSON without persisting', async ({ page }) => {
  await desktop(page);
  await expect(page.locator('.case-card')).toHaveCount(1);
  const snapshot = () => page.evaluate(key => localStorage.getItem(key), caseKey);
  const before = await snapshot();
  await page.evaluate(() => { window.qa.calls = []; window.qa.openPath = '/test/Vorgang.json'; });
  await page.locator('.topbar-more summary').click();
  await expect(page.getByRole('button', { name: 'Vorgang sichern (.json)' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Vorgang importieren' }).click();
  expect(await page.evaluate(() => window.qa.opens[0].filters)).toEqual([{ name: 'Weitergabe (ZIP)', extensions: ['zip'] }]);
  await expect.poll(() => page.evaluate(() => window.qa.messages.length)).toBe(1);
  await page.locator('#projectFileInput').setInputFiles({ name: 'Vorgang.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)) });
  await expect.poll(() => page.evaluate(() => window.qa.messages.length)).toBe(2);
  await page.evaluate(() => window.eval('exportProject')());
  const { anchors, calls, messages } = await page.evaluate(() => window.qa);
  expect(messages).toEqual(Array(2).fill('Die Desktop-App öffnet nur ZIP-Weitergaben. Alte JSON-Dateien lassen sich nur mit älteren TraceLine-Versionen importieren.'));
  expect(anchors).toBe(0);
  expect(calls).toEqual(['plugin:dialog|message', 'plugin:dialog|message']);
  expect(await snapshot()).toBe(before);
  await expect(page.locator('.case-card')).toHaveCount(1);
});

for (const type of ['profiles', 'recovery']) {
  test(`desktop ${type} JSON honors cancel, errors and confirmed disk writes`, async ({ page }) => {
    const recovery = type === 'recovery';
    await desktop(page, recovery);
    if (recovery) {
      await expect(page.getByRole('heading', { name: 'Ablage geschützt' })).toBeVisible();
      expect(await page.evaluate(() => window.qa.calls)).toContain('load_case_projects');
    } else await page.evaluate(() => window.eval('openProfileManager')());
    const button = recovery ? page.locator('[data-recovery-cache]') : page.getByRole('button', { name: 'Profile exportieren' });
    const toast = page.locator('#toast');
    await page.evaluate(() => { document.querySelector('#toast').textContent = ''; window.qa.calls = []; });
    await button.click();
    await expect.poll(() => page.evaluate(() => window.qa.saves.length)).toBe(1);
    expect(await page.evaluate(() => window.qa.writes)).toHaveLength(0);
    await expect(toast).toHaveText('');
    await page.evaluate(() => { window.qa.savePath = '/test/Sicherung'; window.qa.failure = true; });
    await button.click();
    await expect(toast).toContainText('Kein Speicherplatz');
    await page.evaluate(() => { delete window.qa.failure; document.querySelector('#toast').textContent = ''; });
    await button.click();
    await expect.poll(() => page.evaluate(() => typeof window.qa.finishWrite)).toBe('function');
    await expect(toast).toHaveText('');
    const result = await page.evaluate(() => ({
      writes: window.qa.writes, calls: window.qa.calls, saves: window.qa.saves, anchors: window.qa.anchors,
    }));
    expect(result.writes).toHaveLength(2);
    expect(result.writes[1].filePath).toBe('/test/Sicherung.json');
    expect(result.saves[0].defaultPath).toMatch(recovery ? /^TraceLine-Zwischenstand-Recovery\.json$/ : /^OSINT-Profile_\d{4}-\d{2}-\d{2}\.json$/);
    expect(result.saves[0].filters[0].extensions).toEqual(['json']);
    expect(result.anchors).toBe(0);
    expect(result.calls).toEqual(['save_export_to_path', 'save_export_to_path']);
    const data = JSON.parse(Buffer.from(result.writes[1].base64Data, 'base64').toString('utf8'));
    if (recovery) expect(data).toEqual(raw);
    else {
      expect(data.kind).toBe('osint-profile-backup');
      expect(data.store.profiles.map(({ id, name }) => ({ id, name }))).toEqual([{ id: 'qa', name: 'QA-Profil' }]);
    }
    await page.evaluate(() => window.qa.finishWrite());
    await expect(toast).toContainText(recovery ? 'Zwischenstand als Rohdaten gespeichert' : '1 Profil(e) gesichert');
  });
}

test('browser saves a case as JSON and imports the downloaded file', async ({ page }, info) => {
  await page.addInitScript(({ key, fixture }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ version: 2, cases: [fixture] }));
  }, { key: caseKey, fixture });
  await page.goto('/');
  await expect(page.locator('.case-card')).toHaveCount(1);
  await page.locator('.case-card').getByRole('button', { name: 'Bearbeiten' }).click();
  await page.locator('.topbar-more summary').click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Vorgang sichern (.json)' }).click();
  const downloaded = await download;
  expect(downloaded.suggestedFilename()).toBe('OSINT-Bericht_QA-ZIP.json');
  const path = info.outputPath(downloaded.suggestedFilename());
  await downloaded.saveAs(path);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#projectFileInput').setInputFiles(path);
  await expect(page.locator('#toast')).toContainText('1 neue Vorgangskopie(n) importiert');
  await page.locator('#backToCasesButton').click();
  await expect(page.locator('.case-card', { hasText: 'QA-ZIP' })).toHaveCount(2);
});
