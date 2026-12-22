// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from '@playwright/test';
import { evidenceSearchCases, seedEvidenceSearch } from './evidence-search-fixture.mjs';

const shots = process.env.QA_SCREENSHOT_DIR;
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

async function openCaseFromDashboard(page, caseNumber) {
  await page.locator('.case-card', { hasText: caseNumber }).getByRole('button', { name: 'Bearbeiten' }).click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  if (await page.locator('body.explorer-collapsed').count()) await page.locator('#toggleExplorerButton').click();
}

test('Beleggalerie zeigt alle Belege mit Typ, Karte, Details, Filter, Vorschau und Sprung zur Karte', async ({ page }) => {
  await seedEvidenceSearch(page);
  await openCaseFromDashboard(page, 'QA-SUCHE-1');
  await page.getByRole('button', { name: 'Beleggalerie öffnen' }).click();
  const gallery = page.getByRole('dialog', { name: 'Beleggalerie' });
  await expect(gallery).toBeVisible();
  await expect(gallery.locator('#evidenceGalleryCount')).toHaveText('4 Belege');
  const tiles = gallery.locator('.evidence-tile');
  await expect(tiles).toHaveCount(4);
  await expect(tiles.first()).toContainText('inserat-4711.png');
  await expect(tiles.first()).toContainText('Bild · PNG');
  await expect(tiles.first()).toContainText('Screenshot Inserat 4711');
  await expect(tiles.first().locator('.evidence-thumb img')).toBeVisible();
  await expect(gallery.locator('.evidence-tile', { hasText: 'rohdaten.bin' })).toContainText('Datei · BIN');

  // Details: source and retrieval come from the card, the hash from the file.
  const detail = gallery.locator('#evidenceGalleryDetail');
  await expect(detail).toContainText('Kleinanzeigen-Plattform');
  await expect(detail).toContainText('https://example.com/inserat/4711');
  await expect(detail).toContainText('01.12.2026, 10:15');
  await expect(detail.locator('.evidence-hash')).toHaveText(/^[0-9a-f]{64}$/);
  await gallery.locator('.evidence-tile', { hasText: 'umsatzliste.xlsx' }).getByRole('button', { name: 'Details' }).click();
  await expect(detail.locator('h3')).toHaveText('umsatzliste.xlsx');
  await expect(detail).toContainText('Bereitstellung durch Hinweisgeber');
  await expect(detail.locator('dt', { hasText: 'Abrufzeit' })).toHaveCount(0);
  await shot(page, 'gallery-light');

  // Type filter and search.
  const typeFilter = gallery.getByLabel('Dateityp');
  await expect(typeFilter.locator('option')).toHaveText(['Alle Dateitypen (4)', 'Bilder (1)', 'PDF (1)', 'Tabellen (1)', 'Sonstige (1)']);
  await typeFilter.selectOption({ label: 'PDF (1)' });
  await expect(tiles).toHaveCount(1);
  await expect(gallery.locator('#evidenceGalleryCount')).toHaveText('1 von 4 Belegen');
  // The detail follows the filter instead of describing a hidden file.
  await expect(detail.locator('h3')).toHaveText('rechnung-4711.pdf');
  await typeFilter.selectOption({ label: 'Alle Dateitypen (4)' });
  await gallery.getByLabel('Suche').fill('rohdaten');
  await expect(tiles).toHaveCount(1);
  await expect(detail.locator('h3')).toHaveText('rohdaten.bin');
  await gallery.getByLabel('Suche').fill('nichts passt');
  await expect(gallery).toContainText('Kein Beleg passt zur Suche.');
  await expect(detail).toBeHidden();
  await gallery.getByLabel('Suche').fill('');
  await expect(detail).toBeVisible();

  // The explicit preview button uses the existing preview; Escape returns to the gallery.
  await gallery.locator('.evidence-tile', { hasText: 'rechnung-4711.pdf' }).locator('[data-evidence-preview]').click();
  const preview = page.locator('#mediaPreviewOverlay');
  await expect(preview).toBeVisible();
  await expect(preview.locator('#mediaPreviewTitle')).toHaveText('rechnung-4711.pdf');
  await expect(preview.locator('.media-pdf-preview img').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview).toBeHidden();
  await expect(gallery).toBeVisible();
  await expect(gallery.locator('.evidence-tile', { hasText: 'rechnung-4711.pdf' }).locator('[data-evidence-preview]')).toBeFocused();

  for (const [name, expected] of [['inserat-4711.png', '.media-image-preview img'], ['umsatzliste.xlsx', '.media-extracted-preview'], ['rohdaten.bin', '.media-preview-unavailable']]) {
    await gallery.locator('.evidence-tile', { hasText: name }).locator('[data-evidence-preview]').click();
    await expect(preview.locator(expected).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(preview).toBeHidden();
  }

  // Zum Kärtchen closes the gallery and selects the owning card.
  await gallery.locator('.evidence-tile', { hasText: 'umsatzliste.xlsx' }).getByRole('button', { name: 'Zum Kärtchen' }).click();
  await expect(gallery).toBeHidden();
  await expect(page.locator('[data-graph-node="qa-tabelle"]')).toHaveClass(/selected/);
  await expect(page.locator('[data-graph-node="qa-tabelle"]')).toBeInViewport();

  // Files and their card assignment are unchanged.
  const stored = await page.evaluate(() => project.modules.map(module => [module.id, [...module.images, ...module.attachments].map(file => file.id)]));
  expect(stored).toEqual([['qa-inserat', ['qa-img-inserat', 'qa-pdf']], ['qa-mail', []], ['qa-tabelle', ['qa-xlsx', 'qa-bin']]]);
});

test('Beleggalerie in Dokumentation und in einem Vorgang ohne Belege; Dunkel und schmales Fenster', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await seedEvidenceSearch(page);
  await openCaseFromDashboard(page, 'QA-SUCHE-2');
  await page.getByRole('button', { name: 'Beleggalerie öffnen' }).click();
  const gallery = page.getByRole('dialog', { name: 'Beleggalerie' });
  await expect(gallery.locator('.evidence-tile')).toHaveCount(2);
  await expect(gallery.locator('.evidence-tile', { hasText: 'protokoll.csv' })).toContainText('Tabelle · CSV');
  await expect(gallery.locator('#evidenceGalleryDetail')).toContainText('Datum des Kärtchens');
  await expect(gallery.locator('#evidenceGalleryDetail')).toContainText('Anzeige vom 03.03.');
  await shot(page, 'gallery-dark-doku');
  await page.setViewportSize({ width: 600, height: 760 });
  await expect(gallery.locator('.evidence-tile').first()).toBeVisible();
  await expect(gallery.locator('#evidenceGalleryDetail')).toBeVisible();
  const overflow = await gallery.evaluate(dialog => dialog.scrollWidth - dialog.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await shot(page, 'gallery-dark-narrow');
  await gallery.locator('.evidence-tile', { hasText: 'protokoll.csv' }).getByRole('button', { name: 'Zum Kärtchen' }).click();
  await expect(page.locator('[data-graph-node="qa-doku-card"]')).toHaveClass(/selected/);
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.goto('/');
  await openCaseFromDashboard(page, 'QA-LEER');
  await page.getByRole('button', { name: 'Beleggalerie öffnen' }).click();
  await expect(gallery).toContainText('In diesem Vorgang gibt es noch keine Belege.');
  await expect(gallery.getByLabel('Suche')).toBeDisabled();
  await expect(page.locator('#closeEvidenceGalleryButton')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(gallery).toBeHidden();
});

test('Suche findet Karten, Werte, URLs und Belege im gewählten Arbeitsbereich und öffnet Treffer an der richtigen Stelle', async ({ page }) => {
  await seedEvidenceSearch(page);
  const search = page.getByLabel('Vorgänge, Karten und Belege durchsuchen');
  const hits = page.locator('#caseSearchHits');

  // Former search by case number stays usable and shows no content hits.
  await search.fill('QA-SUCHE-2');
  await expect(page.locator('.case-card')).toHaveCount(1);
  await expect(hits).toBeHidden();

  // The same identifier in several cases of this area; the other area stays out.
  await search.fill('4711');
  await expect(hits).toBeVisible();
  await expect(page.locator('.case-card')).toHaveCount(2);
  await expect(hits).toContainText('in 2 Vorgängen');
  await expect(hits).not.toContainText('QA-SUED-1');
  await expect(hits.locator('.case-search-hit:not([data-search-kind="file"])', { hasText: 'kontakt4711@example.org' })).toContainText('QA-SUCHE-1');
  await expect(hits.locator('.case-search-hit', { hasText: 'https://example.com/inserat/4711' })).toContainText('URL');
  await expect(hits.locator('.case-search-hit', { hasText: 'Anzeige vom 03.03.' })).toContainText('Notiz');
  await expect(hits.locator('mark').first()).toHaveText('4711');
  await shot(page, 'search-light');

  await search.fill('umsatzliste');
  await expect(hits.locator('.case-search-hit')).toHaveCount(2);
  await hits.locator('.case-search-hit', { hasText: 'umsatzliste.xlsx' }).click();
  // A hit first opens its preview; the case opens only on an explicit jump.
  const preview = page.getByRole('dialog', { name: 'Umsatzliste' });
  await expect(preview).toBeVisible();
  await expect(page.locator('#caseWorkarea')).toBeHidden();
  await expect(preview.locator('.case-search-preview-files [data-match="true"]')).toHaveText('umsatzliste.xlsx');
  await preview.getByRole('button', { name: 'Beleg öffnen' }).click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  await expect(page.locator('#mediaPreviewTitle')).toHaveText('umsatzliste.xlsx');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-graph-node="qa-tabelle"]')).toHaveClass(/selected/);

  // Other area: only its own cases are searched.
  await page.goto('/');
  await page.evaluate(() => sessionStorage.setItem('traceline.workspace-session.v1', JSON.stringify({ id: 'qa-sued', operatorId: '' })));
  await page.reload();
  await search.fill('4711');
  await expect(page.locator('.case-card')).toHaveCount(1);
  await expect(hits).toContainText('QA-SUED-1');
  await expect(hits).not.toContainText('QA-SUCHE-1');
  await hits.locator('.case-search-hit:not([data-search-kind="file"])', { hasText: 'kontakt4711@example.org' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Zur Karte springen' }).click();
  await expect(page.locator('[data-graph-node="qa-sued-mail"]')).toHaveClass(/selected/);
});

test('Trefferansicht zeigt Fundstelle, Karte, Verbindungen und Vorgang, bevor gesprungen wird', async ({ page }) => {
  await seedEvidenceSearch(page);
  await page.evaluate(() => {
    const osint = caseStore.cases.find(item => item.id === 'qa-osint-a');
    osint.modules.find(module => module.id === 'qa-mail').values.derivedFromId = 'qa-inserat';
    osint.canvas.groups = [{ id: 'qa-gruppe', title: 'QA Kontaktwege', color: '#6688aa', x: 0, y: 0, width: 200, height: 120, members: ['qa-mail'] }];
  });
  const search = page.locator('#caseSearchInput');
  const hits = page.locator('#caseSearchHits');
  await search.fill('kontakt4711');
  await hits.locator('.case-search-hit', { hasText: 'QA-SUCHE-1' }).click();
  const preview = page.getByRole('dialog', { name: 'kontakt4711@example.org' });
  await expect(preview).toBeVisible();
  await expect(preview.locator('.case-search-preview-match')).toContainText('kontakt4711@example.org');
  await expect(preview.locator('.case-search-preview-match mark')).toHaveText('kontakt4711');
  await expect(preview).toContainText('https://example.org/impressum');
  await expect(preview).toContainText('Impressum');
  await expect(preview).toContainText('Inserat Kamera');
  await expect(preview).toContainText('QA Kontaktwege');
  await expect(preview).toContainText('OSINT-Recherche');
  await expect(preview.getByRole('button', { name: 'Beleg öffnen' })).toHaveCount(0);
  await shot(page, 'search-preview-light');

  // Escape and the close button leave the dashboard as it was.
  await page.keyboard.press('Escape');
  await expect(preview).toBeHidden();
  await expect(page.locator('#caseWorkarea')).toBeHidden();
  await expect(page.locator('.case-search-preview')).toHaveCount(0);
  await hits.locator('.case-search-hit', { hasText: 'QA-SUCHE-1' }).click();
  await preview.getByRole('button', { name: 'Trefferansicht schließen' }).click();
  await expect(page.locator('.case-search-preview')).toHaveCount(0);

  // A connected card is a jump target of its own.
  await hits.locator('.case-search-hit', { hasText: 'QA-SUCHE-1' }).click();
  await preview.locator('[data-preview-jump="qa-inserat"]').click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  await expect(page.locator('[data-graph-node="qa-inserat"]')).toHaveClass(/selected/);

  // "Nur Vorgang öffnen" opens the case without selecting the card.
  await page.locator('#backToCasesButton').click();
  await search.fill('kontakt4711');
  await hits.locator('.case-search-hit', { hasText: 'QA-SUCHE-1' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Nur Vorgang öffnen' }).click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  await expect(page.locator('#activeCaseTitle')).toContainText('QA-SUCHE-1');
  await expect(page.locator('[data-graph-node="qa-mail"]')).not.toHaveClass(/selected/);
});

test('Trefferansicht für ein Kärtchen der Dokumentation, in Dunkel und im schmalen Fenster', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 420, height: 800 });
  await seedEvidenceSearch(page);
  await page.locator('#caseSearchInput').fill('foto-anzeige');
  await page.locator('.case-search-hit', { hasText: 'foto-anzeige.png' }).click();
  const preview = page.getByRole('dialog', { name: 'Anzeige vom 03.03.' });
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('Dokumentation');
  await expect(preview.getByRole('button', { name: 'Zum Kärtchen springen' })).toBeVisible();
  await expect(preview.getByRole('button', { name: 'Beleg öffnen' })).toBeFocused();
  const box = await preview.boundingBox();
  expect(box.width).toBeLessThanOrEqual(420);
  const overflow = await preview.evaluate(node => node.scrollWidth - node.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await shot(page, 'search-preview-dark-narrow');
});

test('Trefferansicht mit langen ungetrennten Angaben passt in ein schmales Fenster', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await seedEvidenceSearch(page);
  await page.evaluate(() => {
    const item = caseStore.cases.find(entry => entry.id === 'qa-osint-a');
    item.case.subject = 'LangerBetreff'.repeat(35);
    const card = item.modules.find(entry => entry.id === 'qa-inserat');
    card.values.title = 'VerbundeneKarte'.repeat(40);
    item.modules.find(entry => entry.id === 'qa-mail').values.derivedFromId = card.id;
  });
  await page.locator('#caseSearchInput').fill('kontakt4711');
  await page.locator('.case-search-hit', { hasText: 'QA-SUCHE-1' }).first().click();
  const preview = page.getByRole('dialog', { name: 'kontakt4711@example.org' });
  await expect(preview).toBeVisible();
  expect(await preview.evaluate(dialog => dialog.scrollWidth - dialog.clientWidth)).toBeLessThanOrEqual(1);
  expect(await preview.evaluate(dialog => dialog.scrollTop)).toBe(0);
  await expect(preview.getByRole('button', { name: 'Trefferansicht schließen' })).toBeFocused();
  await expect(preview.locator('a')).toHaveCount(0);
  await shot(page, 'search-preview-long-narrow');
  await page.evaluate(() => renderDashboard());
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await expect(page.locator('#caseSearchInput')).toBeFocused();
});

test('Suchtreffer in Dunkel und im schmalen Fenster bleiben lesbar', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 600, height: 900 });
  await seedEvidenceSearch(page);
  await page.getByLabel('Vorgänge, Karten und Belege durchsuchen').fill('4711');
  const hits = page.locator('#caseSearchHits');
  await expect(hits.locator('.case-search-hit').first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await shot(page, 'search-dark-narrow');
});

test('Suche lässt interne Canvas-Notizen aus und findet weitere Kärtchenblöcke', async ({ page }) => {
  await seedEvidenceSearch(page);
  await expect(page.locator('.case-card')).toHaveCount(3);
  await page.evaluate(() => {
    const osint = caseStore.cases.find(item => item.id === 'qa-osint-a');
    osint.modules.push({ id: 'qa-canvas-note', type: 'freeText',
      values: { canvasNote: true, heading: 'QA-INTERNER-TITEL', text: 'QA-INTERNER-CANVASTEXT' }, images: [], attachments: [] });
    osint.modules[1].values.internalNotes = 'QA-INTERNER-FELDTEXT';
    const card = caseStore.cases.find(item => item.id === 'qa-doku-a').modules[0];
    card.values.blocks = [{ id: 'qa-block', title: 'QA-BLOCKTITEL',
      cardNote: 'QA-BLOCKTEXT', persons: 'QA-BLOCKPERSON', cardDate: '2094-07-14' }];
  });
  const search = page.locator('#caseSearchInput');
  const hits = page.locator('#caseSearchHits');
  for (const excluded of ['qa-interner', '2094-07-14']) {
    await search.fill(excluded);
    await expect(hits).toBeHidden();
  }
  // A file on an internal canvas note is a hit, its note text stays out of the preview.
  await page.evaluate(() => {
    const note = caseStore.cases.find(item => item.id === 'qa-osint-a').modules.find(module => module.id === 'qa-canvas-note');
    note.images = [{ id: 'qa-note-file', name: 'notizanhang-qa.png', type: 'image/png', size: 1, sha256: '' }];
  });
  await search.fill('notizanhang-qa');
  await hits.locator('.case-search-hit', { hasText: 'notizanhang-qa.png' }).click();
  const notePreview = page.getByRole('dialog', { name: 'Canvas-Notiz' });
  await expect(notePreview).toBeVisible();
  await expect(notePreview).not.toContainText('QA-INTERNER');
  await page.keyboard.press('Escape');
  for (const value of ['QA-BLOCKTITEL', 'QA-BLOCKTEXT', 'QA-BLOCKPERSON']) {
    await search.fill(value);
    await expect(hits).toContainText(value);
    await expect(hits).toContainText('Anzeige vom 03.03.');
  }
});

test('Sprünge aus Galerie und Startseite blenden das Ziel bei aktivem Canvas-Filter ein', async ({ page }) => {
  await seedEvidenceSearch(page);
  await openCaseFromDashboard(page, 'QA-SUCHE-1');
  const canvasSearch = page.locator('#canvasSearchInput');
  const table = page.locator('[data-graph-node="qa-tabelle"]');
  await canvasSearch.fill('qa-sicher-kein-knoten');
  await expect(table).toHaveCount(0);
  await page.getByRole('button', { name: 'Beleggalerie öffnen' }).click();
  await page.locator('.evidence-tile', { hasText: 'umsatzliste.xlsx' }).getByRole('button', { name: 'Zum Kärtchen' }).click();
  await expect(table).toHaveClass(/selected/);
  await expect(table).toBeInViewport();

  await canvasSearch.fill('qa-sicher-kein-knoten');
  await page.locator('#backToCasesButton').click();
  await page.locator('#caseSearchInput').fill('kontakt4711');
  await page.locator('.case-search-hit', { hasText: 'kontakt4711' }).first().press('Enter');
  // The jump is the focused default action of the preview.
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Zur Karte springen' })).toBeFocused();
  await page.keyboard.press('Enter');
  const email = page.locator('[data-graph-node="qa-mail"]');
  await expect(email).toHaveClass(/selected/);
  await expect(email).toBeInViewport();
  await expect(email.locator('[data-edit-node]')).toBeFocused();
});

test('Escape verwirft eine noch ladende Vorschau und gibt den Fokus an den Galeriestart zurück', async ({ page }) => {
  await seedEvidenceSearch(page);
  await openCaseFromDashboard(page, 'QA-SUCHE-1');
  const opener = page.getByRole('button', { name: 'Beleggalerie öffnen' });
  await opener.click();
  await expect(page.locator('#evidenceGallerySearch')).toBeFocused();
  await page.evaluate(() => {
    const original = openAttachmentPreview;
    openAttachmentPreview = (...args) => { window.qaPreviewPending = original(...args); return window.qaPreviewPending; };
    ensurePdfPreview = () => new Promise(resolve => {
      window.qaReleaseGalleryPreview = () => resolve({ pages: [], pageCount: 0 });
    });
  });
  await page.locator('.evidence-tile', { hasText: 'rechnung-4711.pdf' }).locator('[data-evidence-preview]').click();
  await page.waitForFunction(() => typeof window.qaReleaseGalleryPreview === 'function');
  await page.keyboard.press('Escape');
  await expect(page.locator('#evidenceGalleryOverlay')).toBeHidden();
  await expect(opener).toBeFocused();
  await page.evaluate(async () => { window.qaReleaseGalleryPreview(); await window.qaPreviewPending; });
  await expect(page.locator('#mediaPreviewOverlay')).toBeHidden();
});

test('fehlende Originaldatei wird in Galerie und Vorschau verständlich gemeldet', async ({ page }) => {
  await seedEvidenceSearch(page);
  await expect(page.locator('.case-card')).toHaveCount(3);
  await page.evaluate(() => caseStore.cases.find(item => item.id === 'qa-osint-a').modules[2].attachments.push({
    id: 'qa-missing', name: 'fehlendes-original.pdf', type: 'application/pdf', size: 12,
    storageRef: { kind: 'indexeddb', key: 'qa-absichtlich-fehlend' },
  }));
  await openCaseFromDashboard(page, 'QA-SUCHE-1');
  await page.getByRole('button', { name: 'Beleggalerie öffnen' }).click();
  const tile = page.locator('.evidence-tile', { hasText: 'fehlendes-original.pdf' });
  await expect(tile).toContainText('Datei fehlt');
  await tile.locator('[data-evidence-preview]').click();
  await expect(page.locator('#mediaPreviewContent')).toContainText('Die Originaldatei wurde in der Ablage nicht gefunden.');
  await expect(page.locator('#saveMediaOriginalButton')).toBeDisabled();
});

test('importierte Karten- und Datei-IDs mit Trennzeichen bezeichnen den richtigen Beleg', async ({ page }) => {
  await seedEvidenceSearch(page);
  await expect(page.locator('.case-card')).toHaveCount(3);
  page.on('dialog', dialog => dialog.accept());
  const incoming = evidenceSearchCases()[0];
  const first = incoming.modules[0];
  const second = incoming.modules[2];
  incoming.case.caseNumber = 'QA-PAARKEY';
  incoming.modules = [first, second];
  first.id = 'qa::block';
  first.images = [];
  first.attachments[0].id = 'datei';
  second.id = 'qa';
  second.attachments = [second.attachments[0]];
  second.attachments[0].id = 'block::datei';
  await page.locator('#projectFileInput').setInputFiles({
    name: 'qa-paarkey.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(incoming)),
  });
  await openCaseFromDashboard(page, 'QA-PAARKEY');
  await page.getByRole('button', { name: 'Beleggalerie öffnen' }).click();
  const tile = page.locator('.evidence-tile', { hasText: 'umsatzliste.xlsx' });
  await tile.getByRole('button', { name: 'Details' }).click();
  await expect(page.locator('#evidenceGalleryDetail h3')).toHaveText('umsatzliste.xlsx');
  await expect(page.locator('#evidenceGalleryDetail .evidence-hash')).toHaveText(second.attachments[0].sha256);
  await tile.locator('[data-evidence-preview]').click();
  await expect(page.locator('#mediaPreviewTitle')).toHaveText('umsatzliste.xlsx');
});

test('Suche blättert über 60 Treffer hinaus und setzt die Seite bei neuer Suche zurück', async ({page}) => {
  await seedEvidenceSearch(page);
  await page.evaluate(() => {
    const item = caseStore.cases.find(entry => entry.id === 'qa-osint-a');
    item.modules = Array.from({length: 61}, (_,i) => ({
      id: 'm'+i, type: 'instagram', values: { username: 'seitenprobe'+i }, images: [], attachments: []
    }));
  });
  const search = page.locator('#caseSearchInput');
  const hits = page.locator('.case-search-hit');
  await search.fill('seitenprobe');
  await expect(hits).toHaveCount(60);
  await page.locator('[data-page-step="1"]').click();
  await expect(hits).toHaveCount(1);
  await expect(hits).toBeFocused();
  await expect(hits).toContainText('seitenprobe60');
  await hits.click();
  await expect(page.getByRole('dialog')).toContainText('seitenprobe60');
  await page.keyboard.press('Escape');
  await page.locator('[data-page-step="-1"]').click();
  await expect(hits).toHaveCount(60);
  await page.locator('[data-page-step="1"]').click();
  await search.fill('seitenprobe0');
  await expect(hits).toHaveCount(1);
  await expect(hits).toContainText('seitenprobe0');
});

test('Beleggalerie mit 20 Bildern: Klick wechselt Details, Doppelklick öffnet das gewählte Bild', async ({ page }) => {
  await seedEvidenceSearch(page);
  await openCaseFromDashboard(page, 'QA-SUCHE-1');
  await page.evaluate(() => {
    const card = window.eval('project.modules[0]');
    card.images = Array.from({ length: 20 }, (_, i) => ({
      ...card.images[0], sha256: i.toString(16).padStart(64, '0'), id: 'bild-' + i, name: 'Foto-' + i + '.png',
    }));
    card.attachments = [];
  });
  await page.getByRole('button', { name: 'Beleggalerie öffnen' }).click();
  await page.locator('#evidenceGalleryType').selectOption('image');
  const tiles = page.locator('.evidence-tile');
  await expect(tiles).toHaveCount(20);
  const title = page.locator('#evidenceGalleryDetail h3');
  const preview = page.locator('#mediaPreviewOverlay');
  await expect(title).toHaveText('Foto-0.png');
  const last = tiles.last();
  await last.locator('.evidence-thumb img').click();
  await expect(preview).toBeHidden();
  await expect(title).toHaveText('Foto-19.png');
  await expect(page.locator('#evidenceGalleryDetail .evidence-hash')).toHaveText('13'.padStart(64, '0'));
  await expect(page.locator('.evidence-tile.selected')).toContainText('Foto-19.png');
  expect(await last.evaluate(tile => tile.scrollHeight <= tile.clientHeight + 1)).toBe(true);
  await tiles.nth(1).locator('.evidence-thumb').dblclick();
  await expect(preview).toBeVisible();
  await expect(page.locator('#mediaPreviewTitle')).toHaveText('Foto-1.png');
  await page.keyboard.press('Escape');
  await expect(title).toHaveText('Foto-1.png');
  await expect(tiles.nth(1).locator('[data-evidence-details]')).toBeFocused();
  await last.locator('[data-evidence-details]').press('Enter');
  await expect(title).toHaveText('Foto-19.png');
  await expect(preview).toBeHidden();
  await page.locator('[data-evidence-detail-preview]').click();
  await expect(page.locator('#mediaPreviewTitle')).toHaveText('Foto-19.png');
});
