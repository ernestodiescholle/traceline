// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';

async function openEditor(page) {
  await openSyntheticOsint(page, data => { data.case.authority = 'QA Unit'; });
  await page.locator('[data-work-view="report"]').click();
  await page.locator('[data-module-id="syn-offer"] [data-focus-report-context]').click();
  await page.locator('[data-open-report-preview]').click();
  await expect(page.locator('#previewContent .document-current')).toBeVisible();
}

test('document edits share the case, survive reload and reach Word', async ({page}) => {
  await openEditor(page);
  const paper = page.locator('#previewContent');
  await paper.locator('[data-edit-label="Organisation"]').fill('QA Studio');
  await paper.locator('[data-edit-label="Berichtstitel"]').fill('QA Bericht');
  await paper.locator('.document-current [data-edit-label="Absatz bearbeiten"]').fill('QA manuell');
  const tools = page.locator('#documentActions');
  await tools.getByText('Gliederung').click();
  await expect(page.locator('#documentOutline')).toBeVisible();
  await tools.getByText('Canvas-Ausschnitt').click();
  await expect(page.locator('#documentContext .report-context-diagram')).toBeVisible();
  await tools.getByText('Einfügen').click();
  const dialog = page.locator('dialog[open]');
  await dialog.locator('[name=heading]').fill('QA Zusatz');
  await dialog.locator('[name=text]').fill('Eigener Text');
  await dialog.locator('summary').click();
  await dialog.locator('[value=syn-offer]').check();
  await dialog.getByText('Speichern').click();
  await expect(paper.locator('.document-current')).toContainText('Eigener Text');
  await expect(page.locator('#documentContext .report-context-diagram')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.locator('#wordExportButton').click();
  const zip = await JSZip.loadAsync(await readFile(await (await download).path()));
  const xml = await zip.file('word/document.xml').async('string');
  for (const text of ['QA Bericht','QA manuell','QA Zusatz','Eigener Text']) expect(xml).toContain(text);
  expect(await zip.file('word/header1.xml').async('string')).toContain('QA Studio');
  await page.locator('#closePreviewButton').click();
  await expect(page.locator('#reportCanvas [data-module-id="syn-offer"]')).toContainText('QA manuell');
  expect(await page.evaluate(() => window.eval('saveDraft()'))).toBe(true);
  await page.reload();
  await page.locator('[data-open-case]').first().click();
  await page.locator('#printButton').click();
  for (const text of ['QA Studio','QA Bericht','QA manuell','QA Zusatz','Eigener Text']) await expect(paper).toContainText(text);
});

test('image size, caption and inclusion are independent of evidence storage', async ({page}) => {
  await openEditor(page);
  const images = page.locator('#previewContent .document-current figure');
  const count = await images.count();
  await page.locator('#documentActions').getByText('Bild',{exact:true}).click();
  const dialog = page.locator('dialog[open]');
  await dialog.locator('input[type=file]').setInputFiles('assets/qa.png');
  await dialog.getByText('Speichern').click();
  await expect(images).toHaveCount(count + 1);
  const image = images.last();
  await image.locator('figcaption span').fill('QA Bild');
  await image.getByText('Mittel').click();
  await expect(image.locator('img')).toHaveAttribute('style', /65%/);
  await image.getByText('Aus Bericht nehmen').click();
  await expect(images).toHaveCount(count);
  expect(await page.evaluate(() => window.eval('project.modules.find(m=>m.id==="syn-offer").images.at(-1).caption'))).toBe('QA Bild');
});

test('chapter order, context details, header dialog and edited vector PDF', async ({page}) => {
  await openEditor(page);
  const paper = page.locator('#previewContent');
  const tools = page.locator('#documentActions');
  await tools.getByText('Kopfzeile & Logo').click();
  const dialog = page.locator('dialog[open]');
  await dialog.locator('[data-field=authority]').fill('QA Layout');
  await dialog.getByText('Speichern',{exact:true}).click();
  await expect(paper.locator('.report-office')).toContainText('QA Layout');
  await tools.getByText('Einfügen').click();
  await dialog.locator('[name=kind]').selectOption('chapter');
  await dialog.locator('[name=heading]').fill('Kapitel Alpha');
  await dialog.getByText('Speichern').click();
  await expect(paper.locator('.document-current h3')).toHaveText('Kapitel Alpha');
  const order = () => page.evaluate(() => window.eval('collectReportData().reportParagraphs.map(p => p.id)'));
  const chapterId = await page.evaluate(() => window.eval('DocumentEditor.selectedId()'));
  const before = (await order()).indexOf(chapterId);
  await paper.locator('.document-current').getByText('↑',{exact:true}).click();
  expect((await order()).indexOf(chapterId)).toBe(before - 1);
  await expect(paper.locator('.document-current + article')).toBeAttached();
  await paper.locator('.document-current [data-edit-label="Absatz bearbeiten"]').fill('Freier Testtext');
  const waiting = page.waitForEvent('download');
  await page.locator('#systemPrintButton').click();
  const pdf = await readFile(await (await waiting).path());
  const text = await page.evaluate(async bytes => {
    const pdfjs = await window.loadPdfJs();
    const loading = pdfjs.getDocument({data: Uint8Array.from(bytes)});
    const doc = await loading.promise;
    const pages = [];
    try {
      for (let i=1;i<=doc.numPages;i++) pages.push((await (await doc.getPage(i)).getTextContent()).items.map(item => item.str).join(''));
      return pages.join('').replace(/\s/g,'');
    } finally { await loading.destroy(); }
  }, [...pdf]);
  for (const value of ['QALayout','KapitelAlpha','FreierTesttext']) expect(text).toContain(value);
  expect(text).not.toContain('AusBerichtnehmen');
  await tools.getByText('Canvas-Ausschnitt').click();
  await expect(page.locator('#documentContext')).toContainText('keinen Canvas-Bezug');
  await paper.locator('.document-current + article h3').click();
  await page.locator('#documentContext .is-current').first().press('Enter');
  await expect(page.locator('.overview-entity-dialog')).toBeVisible();
  await dialog.locator('[data-popup-navigate]').click();
  await expect(page.locator('#previewOverlay')).toBeHidden();
});

test('gallery links a document-only image to its paragraph without creating a canvas card', async ({page}) => {
  await openEditor(page);
  const tools = page.locator('#documentActions');
  await tools.getByText('Einfügen').click();
  const dialog = page.locator('dialog[open]');
  await dialog.locator('[name=text]').fill('QA Galerie');
  await dialog.getByText('Speichern').click();
  await tools.getByText('Bild',{exact:true}).click();
  await dialog.locator('input[type=file]').setInputFiles('assets/qa.png');
  await dialog.getByText('Speichern').click();
  await expect(page.locator('#previewContent .document-current figure')).toHaveCount(1);
  await page.locator('#closePreviewButton').click();
  await page.locator('[data-work-view="canvas"]').click();
  await expect(page.locator('#graphNodes')).not.toContainText('QA Galerie');
  await page.getByRole('button', {name:'Beleggalerie öffnen'}).click();
  await page.locator('[data-evidence-card]').filter({hasText:'Zum Absatz'}).click();
  await expect(page.locator('#reportCanvas .report-context-selected')).toContainText('QA Galerie');
});

test('document paragraphs never become derivation sources, canvas export cards or person finds', async ({page}) => {
  await openEditor(page);
  await page.locator('#documentActions').getByText('Einfügen').click();
  const dialog = page.locator('dialog[open]');
  await dialog.locator('[name=text]').fill('QA Dokumentabsatz ohne Canvas');
  await dialog.getByText('Speichern').click();
  const ids = await page.evaluate(() => window.eval(`(() => { const i = project.modules.findIndex(m => m.values.documentOnly === true); return { block: project.modules[i].id, previous: project.modules[i - 1].id, next: project.modules[i + 1].id }; })()`));
  await page.locator('#closePreviewButton').click();
  await page.locator('[data-work-view="canvas"]').click();
  await page.evaluate(id => window.eval(`selectedModuleId = ${JSON.stringify(id)}; renderInspector();`), ids.next);
  await expect(page.locator(`#inspector option[value="${ids.block}"]`)).toHaveCount(0);
  const relation = value => page.evaluate(checked => { const box = document.querySelector('#relationEnabledCheckbox'); box.checked = checked; box.dispatchEvent(new Event('change', { bubbles: true })); }, value);
  await relation(false);
  await relation(true);
  expect(await page.evaluate(id => window.eval(`project.modules.find(m => m.id === ${JSON.stringify(id)}).values.derivedFromId`), ids.next)).toBe(ids.previous);
  await page.evaluate(id => window.eval(`selectedModuleId = ${JSON.stringify(id)}; renderInspector();`), ids.block);
  await expect(page.locator('#relationEnabledCheckbox')).toHaveCount(0);
  const exported = await page.evaluate(() => window.eval('buildCanvasHtmlView({ onlyReport: true })'));
  expect(String(exported)).not.toContain('QA Dokumentabsatz ohne Canvas');
});

test('chapter headings need no text and an emptied paragraph stays until it is removed', async ({page}) => {
  await openEditor(page);
  const paper = page.locator('#previewContent');
  const tools = page.locator('#documentActions');
  const dialog = page.locator('dialog[open]');
  await tools.getByText('Einfügen').click();
  await dialog.locator('[name=kind]').selectOption('chapter');
  await dialog.locator('[name=heading]').fill('Kapitel ohne Text');
  await dialog.getByText('Speichern').click();
  await expect(paper.locator('.document-current h3')).toHaveText('Kapitel ohne Text');
  expect(await page.evaluate(() => window.eval('validateForPrint()'))).not.toContain('Der Berichtstext ist noch nicht vollständig ausgearbeitet.');
  await tools.getByText('Einfügen').click();
  await dialog.locator('[name=text]').fill('Wird gleich geleert');
  await dialog.getByText('Speichern').click();
  const blockId = await page.evaluate(() => window.eval('DocumentEditor.selectedId()'));
  await paper.locator('.document-current [data-edit-label="Absatz bearbeiten"]').fill('');
  expect(await page.evaluate(id => window.eval(`project.modules.find(m => m.id === ${JSON.stringify(id)}).narrative`), blockId)).toBe('');
  await page.locator('#closePreviewButton').click();
  await expect(page.locator('.report-workspace-toolbar [role=status]')).toHaveText('Recherchegrundlage geändert – Berichtstexte prüfen');
  await page.locator('[data-open-report-preview]').click();
  const empty = paper.locator('.document-current');
  await expect(empty.locator('[data-edit-label="Absatz bearbeiten"]')).toHaveText('');
  page.once('dialog', prompt => prompt.accept());
  await empty.getByRole('button', {name:'Absatz entfernen'}).click();
  const present = () => page.evaluate(id => window.eval(`project.modules.some(m => m.id === ${JSON.stringify(id)})`), blockId);
  await expect.poll(present).toBe(false);
  await expect(paper).toContainText('Kapitel ohne Text');
  await page.locator('#closePreviewButton').click();
  await expect(page.locator('.report-workspace-toolbar [role=status]')).toHaveText('Berichtstexte aktuell');
  await page.evaluate(() => window.eval('undoProject()'));
  await expect.poll(present).toBe(true);
});
