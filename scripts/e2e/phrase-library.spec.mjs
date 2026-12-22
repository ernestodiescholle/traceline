// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { expect, test } from './workspace-test-fixture.mjs';

const phrases = [
  { id: 'qa-body', title: 'Bankbeleg', category: 'Dateien', text: 'Die Überweisung erfolgte am [Datum].' },
  { id: 'qa-title', title: 'Überweisung prüfen', category: 'Auswertung', text: 'Der Kontoumsatz wurde mit dem Beleg abgeglichen.' },
  { id: 'qa-old', text: 'Vor Jahren gespeicherter Baustein ohne Titel.' },
  ...Array.from({ length: 80 }, (_, index) => ({
    id: 'qa-long-' + index, title: 'Weitere Vorlage ' + index,
    text: 'Ein synthetischer Volltext für Nummer ' + index + '.',
  })),
];

async function seed(page) {
  await page.addInitScript(phrases => {
    const key = 'osint-berichtsbaukasten.profiles.v1';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      profiles: [], phrases, workspaces: [{ id: 'qa-other-workspace', kind: 'person', name: 'QA Andere Person', color: '#335577' }],
    }));
  }, phrases);
  await page.goto('/');
  await expect(page.locator('body')).not.toHaveAttribute('inert');
}

test('Verwaltung filtert, benennt Alteinträge und warnt bei gleichem Text', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => openPhraseLibrary());
  const settings = page.locator('.phrase-section');
  const list = settings.locator('#phraseList');
  await expect(list.locator('[data-phrase-id]')).toHaveCount(83);
  await expect(list.locator('[data-phrase-id]').first()).toContainText('Bankbeleg');
  await settings.getByLabel('Kategorie', { exact: true }).selectOption({ label: 'Auswertung' });
  await expect(list.locator('[data-phrase-id]')).toHaveCount(1);
  await expect(list.locator('[data-phrase-id]').first()).toContainText('Überweisung prüfen');
  await settings.getByLabel('Kategorie', { exact: true }).selectOption({ label: 'Alle Kategorien' });
  await settings.getByRole('searchbox').fill('Jahren gespeicherter');
  await list.getByRole('button', { name: /^Vor Jahren/ }).click();
  const edit = page.getByRole('dialog', { name: 'Baustein bearbeiten' });
  await expect(edit.getByRole('textbox', { name: 'Text' })).toHaveValue(phrases[2].text);
  await edit.getByRole('textbox', { name: 'Titel' }).fill('Frühere Feststellung');
  await edit.getByLabel('Kategorie (optional)').fill('Altbestand');
  await edit.getByRole('button', { name: 'Speichern' }).click();
  await expect(list.getByRole('button', { name: /^Frühere Feststellung.*Altbestand/ })).toBeVisible();

  await settings.getByRole('button', { name: 'Neuer Baustein' }).click();
  const editor = page.getByRole('dialog', { name: 'Neuer Baustein' });
  await editor.getByRole('textbox', { name: 'Titel' }).fill('Wiederholter Text');
  await editor.getByRole('textbox', { name: 'Text' }).fill(phrases[0].text.replace(' ', '  '));
  await editor.getByRole('button', { name: 'Speichern' }).click();
  await expect(editor.getByRole('status')).toContainText('bereits als „Bankbeleg“');
  await editor.getByRole('button', { name: 'Abbrechen' }).click();
  await page.reload();
  await page.evaluate(() => openPhraseLibrary());
  await expect(list.getByRole('button', { name: /^Frühere Feststellung/ })).toBeVisible();
  expect(await page.evaluate(() => profileStore.phrases.find(item => item.id === 'qa-old'))).toEqual({
    ...phrases[2], title: 'Frühere Feststellung', category: 'Altbestand',
  });
});

test('Berichtssuche priorisiert Titel, zeigt Volltext und speichert Favoriten je Arbeitsbereich', async ({ page }) => {
  await seed(page);
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#projectFileInput').setInputFiles({
    name: 'qa.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
      id: 'qa-phrase-report', version: 6, mode: 'documentationReport', case: { caseNumber: 'QA' },
      modules: [{ id: 'a', type: 'docCard', values: { title: 'QA Fassung' } },
        { id: 'b', type: 'docCard', values: { title: 'QA Folgekarte', derivedFromId: 'a' } }],
    })),
  });
  await page.locator('[data-open-case]').first().click();
  await page.locator('[data-work-view="report"]').click();
  const paragraph = page.locator('[data-investigation-card="a"]');
  await paragraph.locator('[data-investigation-edit] > summary').click();
  const trigger = paragraph.getByRole('button', { name: 'Baustein einfügen …' });
  const dialog = page.getByRole('dialog', { name: 'Baustein einfügen' });
  const results = dialog.getByRole('group', { name: 'Suchergebnisse' });
  const preview = dialog.getByRole('region', { name: 'Vorschau' });
  for (const theme of ['light', 'dark', 'system']) {
    await page.locator('#themeSelect').selectOption(theme);
    if (theme === 'dark') await page.setViewportSize({ width: 620, height: 800 });
    await trigger.click();
    await expect(dialog.getByRole('searchbox')).toBeFocused();
    await dialog.getByRole('searchbox').fill('uberweisung');
    await expect(results.getByRole('button')).toHaveCount(2);
    await expect(results.getByRole('button').first()).toContainText('Überweisung prüfen');
    await expect(preview).toContainText(phrases[1].text);
    await dialog.getByRole('searchbox').press('ArrowDown');
    await results.getByRole('button').first().press('ArrowDown');
    await expect(preview).toContainText(phrases[0].text);
    if (theme === 'dark') {
      await preview.getByRole('button', { name: /Favorit/ }).click();
      await expect(preview.getByRole('button', { name: /Favorit/ })).toHaveAttribute('aria-pressed', 'true');
      const fits = await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1);
      expect(fits).toBe(true);
    }
    await dialog.getByRole('searchbox').press('Escape');
    await expect(dialog).toHaveCount(0);
  }
  await trigger.click();
  await expect(results.getByRole('button').first()).toContainText('Bankbeleg');
  await dialog.getByLabel('Kategorie', { exact: true }).selectOption({ label: 'Auswertung' });
  await expect(results.getByRole('button')).toHaveCount(1);
  await expect(preview).toContainText(phrases[1].text);
  const favorites = await page.evaluate(() => {
    const current = [...phraseFavorites()];
    const owner = activeWorkspaceId;
    activeWorkspaceId = 'qa-other-workspace';
    const other = [...phraseFavorites()];
    activeWorkspaceId = owner;
    return { current, other };
  });
  expect(favorites).toEqual({ current: ['qa-body'], other: [] });
  // Inserting marks the paragraph as an own, not yet accepted change.
  await dialog.getByRole('button', { name: 'Einfügen' }).click();
  await expect(dialog).toHaveCount(0);
  const field = paragraph.locator('[data-investigation-text]');
  await expect(field).toHaveValue(new RegExp(phrases[1].text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'));
  await expect(paragraph.locator('.investigation-status')).toHaveText('Manueller Entwurf');
  await expect(paragraph.locator('[data-investigation-new-version]')).toContainText('eigene Änderung');
  await expect(paragraph.locator('[data-investigation-in-report]')).toContainText('Noch nicht im Bericht');
  // The cursor stays right after the inserted phrase, in the focused field.
  expect(await field.evaluate((node, text) => [node === document.activeElement, node.value.slice(0, node.selectionStart).trimEnd().endsWith(text.trim())], phrases[1].text)).toEqual([true, true]);
});

test('Bausteinfenster öffnet aus Mehr und sperrt den Hintergrund', async ({ page }, testInfo) => {
  await seed(page);
  const more = page.locator('.topbar-more > summary');
  const library = page.getByRole('dialog', { name: 'Formulierungsbausteine', exact: true });
  const settings = page.locator('#settingsOverlay');
  await more.click();
  const entry = page.locator('#openPhraseLibraryButton');
  expect(await entry.evaluate(el => el.nextElementSibling.id)).toBe('openSettingsButton');
  await entry.click();
  await expect(library).toBeVisible();
  await expect(library.getByRole('searchbox')).toBeFocused();
  expect(await more.evaluate(el => Boolean(el.closest('[inert]')))).toBe(true);
  const star = library.getByRole('button', { name: 'Favorit für Bankbeleg' });
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  const close = library.getByRole('button', { name: 'Formulierungsbausteine schließen' });
  await close.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(library.getByRole('button', { name: 'Neuer Baustein' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(library).toBeHidden();
  await expect(more).toBeFocused();

  // Settings no longer carry a phrase section; the library lives under Mehr only.
  await more.click();
  await page.locator('#openSettingsButton').click();
  await expect(settings.locator('#phraseList')).toHaveCount(0);
  await expect(settings).not.toContainText('Formulierungsbausteine');
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await more.click();
  await entry.click();
  await expect(library.getByRole('searchbox')).toBeFocused();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  if (testInfo.project.name === 'chromium') await library.screenshot({ path: testInfo.outputPath('bausteine-hell.png') });
  await close.click();
  await expect(more).toBeFocused();

  await page.locator('#themeSelect').selectOption('dark');
  await more.click();
  await entry.click();
  await expect(library).toBeVisible();
  if (testInfo.project.name === 'chromium') await library.screenshot({ path: testInfo.outputPath('bausteine-dunkel.png') });
});

test('Bausteinfenster und Bearbeitung nutzen den Platz und halten die Aktionen sichtbar', async ({ page }) => {
  await seed(page);
  const library = page.getByRole('dialog', { name: 'Formulierungsbausteine', exact: true });
  const editor = page.getByRole('dialog', { name: 'Baustein bearbeiten' });
  const text = editor.getByRole('textbox', { name: 'Text' });
  for (const [width, height, theme] of [[1280, 620, 'light'], [1440, 900, 'dark'], [1920, 1080, 'light'], [2560, 1440, 'dark']]) {
    await page.locator('#themeSelect').selectOption(theme);
    await page.setViewportSize({ width, height });
    await page.evaluate(() => openPhraseLibrary());
    expect((await library.boundingBox()).width).toBeGreaterThanOrEqual(width >= 1920 ? 950 : 750);
    await expect(library.getByRole('searchbox')).toBeInViewport({ ratio: 1 });
    await expect(library.getByRole('button', { name: 'Neuer Baustein' })).toBeInViewport({ ratio: 1 });
    await library.locator('[data-phrase-id="qa-long-79"]').click();
    const box = await editor.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(width >= 1920 ? 950 : 750);
    expect(box.width).toBeLessThanOrEqual(960);
    // Even a text field dragged to its limit must not cover the actions.
    for (const size of ['', '3000px']) {
      await text.evaluate((node, size) => { node.style.height = size; }, size);
      for (const name of ['Löschen', 'Speichern', 'Abbrechen']) {
        const button = editor.getByRole('button', { name });
        await expect(button).toBeInViewport({ ratio: 1 });
        expect((await text.boundingBox()).y + (await text.boundingBox()).height).toBeLessThanOrEqual((await button.boundingBox()).y);
      }
    }
    expect(await text.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16);
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await library.getByRole('button', { name: 'Formulierungsbausteine schließen' }).click();
  }

  await page.evaluate(() => openPhraseLibrary());
  await library.getByRole('searchbox').fill('Vorlage 79');
  await library.locator('[data-phrase-id="qa-long-79"]').click();
  await expect(editor.getByRole('textbox', { name: 'Titel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(editor.getByLabel('Kategorie (optional)')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(text).toBeFocused();
  await text.fill('QA geänderter Text.\nZweite Zeile.');
  await editor.getByRole('button', { name: 'Speichern' }).click();
  await expect(editor).toHaveCount(0);
  expect(await page.evaluate(() => profileStore.phrases.find(item => item.id === 'qa-long-79').text)).toBe('QA geänderter Text.\nZweite Zeile.');
  await library.locator('[data-phrase-id="qa-long-79"]').click();
  await editor.getByRole('button', { name: 'Löschen' }).click();
  expect(await page.evaluate(() => profileStore.phrases.length)).toBe(83);
  await editor.getByRole('button', { name: 'Endgültig löschen' }).click();
  await expect(editor).toHaveCount(0);
  expect(await page.evaluate(() => profileStore.phrases.length)).toBe(82);
});
