// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';

async function openEditor(page, transform = () => {}) {
  await openSyntheticOsint(page, data => { data.case.authority = 'QA Unit'; transform(data); });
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
  await tools.getByText('Formulierungsbausteine').click();
  await expect(page.locator('#documentPhrases')).toBeVisible();
  await tools.getByText('Einfügen').click();
  const dialog = page.locator('dialog[open]');
  await dialog.locator('[name=kind]').selectOption('sub');
  await dialog.locator('[name=heading]').fill('QA Zusatz');
  await dialog.locator('[name=text]').fill('Eigener Text');
  await dialog.getByText('Speichern').click();
  await expect(paper.locator('.document-current')).toContainText('Eigener Text');
  await expect(tools.getByText('Canvas-Ausschnitt')).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.evaluate(() => window.eval('exportDocxReport()'));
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

test('the document edits image captions only; images stay with their card', async ({page}) => {
  const dataUrl = `data:image/png;base64,${(await readFile('assets/qa.png')).toString('base64')}`;
  await openEditor(page, data => {
    data.modules.find(m => m.id === 'syn-offer').images.push({ id: 'qa-doc-image', name: 'qa.png', caption: '', dataUrl, type: 'image/png', size: 10223, sha256: '' });
  });
  const stored = () => page.evaluate(() => window.eval('JSON.stringify(project.modules.find(m => m.id === "syn-offer").images.map(i => [i.id, i.includeInReport ?? null, i.reportWidth ?? null]))'));
  const before = await stored();
  await expect(page.locator('#documentActions').getByText('Bild', {exact: true})).toHaveCount(0);
  const figure = page.locator('#previewContent .document-current figure').last();
  await expect(figure).toBeVisible();
  await figure.hover();
  await expect(figure.getByRole('button')).toHaveCount(0);
  await figure.locator('figcaption span').fill('QA Bild');
  expect(await page.evaluate(() => window.eval('project.modules.find(m => m.id === "syn-offer").images.find(i => i.id === "qa-doc-image").caption'))).toBe('QA Bild');
  expect(await stored()).toBe(before);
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
  await page.locator('#closePreviewButton').click();
  await expect(tools.getByText('Canvas-Ausschnitt')).toHaveCount(0);
  await page.locator('[data-module-id="syn-offer"] [data-focus-report-context]').click();
  await page.locator('#reportContext .is-current').first().press('Enter');
  await expect(page.locator('.overview-entity-dialog')).toBeVisible();
  await dialog.locator('[data-popup-navigate]').click();
  await expect(page.locator('#previewOverlay')).toBeHidden();
});

test('inserting shows the place, adds no canvas link and leaves the Canvas untouched', async ({page}) => {
  await openEditor(page);
  const paper = page.locator('#previewContent');
  const canvasBefore = await page.evaluate(() => window.eval('JSON.stringify({ c: project.canvas.connections, p: project.canvas.positions })'));
  const current = paper.locator('.document-current');
  await expect(current).toHaveCSS('background-color', 'rgb(242, 247, 253)');
  // A collapsed export check stays above the report instead of covering it while scrolling.
  const review = page.locator('#previewReview');
  await expect(review).toHaveCSS('position', 'sticky');
  await review.getByText('Ausblenden').click();
  await expect(review).toHaveCSS('position', 'static');
  const anchorId = await page.evaluate(() => window.eval('DocumentEditor.selectedId()'));
  await page.locator('#documentActions').getByText('Einfügen').click();
  const dialog = page.locator('dialog[open]');
  await expect(dialog.locator('.document-insert-place')).toContainText('Wird eingefügt nach');
  await expect(paper.locator('.document-insert-marker')).toHaveCount(1);
  await expect(dialog.getByText('Canvas-Bezug hinzufügen')).toHaveCount(0);
  await expect(dialog.locator('[name=links]')).toHaveCount(0);
  await dialog.locator('[name=text]').fill('QA nur im Dokument');
  await dialog.getByText('Speichern').click();
  await expect(paper.locator('.document-insert-marker')).toHaveCount(0);
  await expect(paper.locator('.document-current')).toContainText('QA nur im Dokument');
  const stored = await page.evaluate(anchor => window.eval(`(() => { const i = project.modules.findIndex(m => m.values.text === 'QA nur im Dokument'); const m = project.modules[i]; return { links: m.values.documentLinks ?? null, previous: project.modules[i - 1].id === ${JSON.stringify(anchor)} }; })()`), anchorId);
  expect(stored).toEqual({ links: null, previous: true });
  expect(await page.evaluate(() => window.eval('JSON.stringify({ c: project.canvas.connections, p: project.canvas.positions })'))).toBe(canvasBefore);
  await page.locator('#closePreviewButton').click();
  await page.locator('[data-work-view="canvas"]').click();
  await expect(page.locator('#graphNodes')).not.toContainText('QA nur im Dokument');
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
  const exported = await page.evaluate(() => window.eval('buildCanvasHtmlView({ onlyReport: true })').then(view => JSON.stringify(view)));
  expect(exported).toContain(await page.evaluate(id => window.eval(`moduleTitle(project.modules.find(m => m.id === ${JSON.stringify(id)}))`), ids.previous));
  expect(exported).not.toContain('QA Dokumentabsatz ohne Canvas');
});

test('older links to a document paragraph are ignored, and only real paragraphs can be removed', async ({page}) => {
  // Synthetic 0.24 test data from before the fix: a report paragraph chosen as source and person find,
  // plus a research card that wrongly carries the paragraph flag.
  await openEditor(page, data => {
    const index = data.modules.findIndex(m => m.id === 'syn-offer');
    data.modules.splice(index + 1, 0, { id: 'qa-legacy-block', type: 'freeText', autoText: false, narrative: 'QA alter Absatz', images: [], attachments: [],
      values: { documentOnly: true, documentKind: 'plain', includeInReport: true, text: 'QA alter Absatz', heading: '', reportHeading: '', narrativeProvider: 'manual', attributionStatus: 'definite' } });
    data.modules.find(m => m.id === 'syn-seller').values.derivedFromId = 'qa-legacy-block';
    data.canvas.connections.push({ id: 'qa-legacy-edge', sourceId: 'syn-trader', targetId: 'qa-legacy-block', relationType: 'uses', includeInReport: false });
    data.modules.find(m => m.id === 'syn-offer').values.documentOnly = true;
  });
  const result = await page.evaluate(() => window.eval(`(() => {
    const seller = project.modules.find(m => m.id === 'syn-seller');
    const block = 'qa-legacy-block';
    return {
      relations: CanvasOrganization.relations(project).filter(e => e.sourceId === block || e.targetId === block).length,
      finds: CanvasOrganization.personEntries(project, 'syn-trader').some(e => e.module.id === block),
      pinned: CanvasOrganization.normalizePinnedFinds([block, 'syn-shop'], project.modules, 'syn-trader'),
      source: reportFactFromModule(seller).source?.id ?? null,
      stored: seller.values.derivedFromId,
    };
  })()`));
  expect(result).toEqual({ relations: 0, finds: false, pinned: ['syn-shop'], source: null, stored: 'qa-legacy-block' });
  const paper = page.locator('#previewContent');
  await expect(paper.locator('.document-current')).toContainText('Verkaufsanzeige');
  await expect(paper.locator('.document-current [aria-label="Absatz entfernen"]')).toHaveCount(0);
  await expect(paper.locator('[aria-label="Absatz entfernen"]')).toHaveCount(1);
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

test('phrase search keeps the caret and supports favorites and recent inserts', async ({page}) => {
  await openEditor(page);
  await page.evaluate(() => window.eval("profileStore.phrases=[{id:'p1',title:'QA Probe',category:'Tests',text:'Antwort'}]"));
  const field = page.locator('#previewContent .document-current [data-edit-label="Absatz bearbeiten"]');
  await page.setViewportSize({width:1800,height:950});
  await field.fill('AB');
  await field.press('End');
  await field.press('ArrowLeft');
  await page.locator('#documentActions [aria-controls=documentPhrases]').click();
  const panel = page.locator('#documentPhrases');
  const initialWidth = (await panel.boundingBox()).width;
  await page.locator('#phraseDivider').press('ArrowLeft');
  expect((await panel.boundingBox()).width).toBeGreaterThan(initialWidth);
  await page.locator('#documentActions [aria-controls=documentOutline]').click();
  expect((await page.locator('.document-shell .preview-scroll').boundingBox()).width).toBeGreaterThan(793);
  await panel.locator('input').fill('Probe');
  await panel.getByLabel('Als Favorit markieren').click();
  await panel.getByText('Favoriten',{exact:true}).click();
  await panel.getByText('Einfügen').click();
  await expect(field).toHaveText('AAntwortB');
  await panel.getByText('Zuletzt').click();
  await expect(panel.locator('article p')).toHaveText('Antwort');
});

test('one local rewrite uses only the selection, blocks changed numbers, and can be undone', async ({page}) => {
  await openEditor(page);
  await page.evaluate(() => window.eval(`
    refreshLocalLlmStatus=async()=>{};
    reportLlmUnavailableReason=()=>'';
    generateLocalReportBlock=async(task,{sourceText})=>{
      window.qaInput=[task,sourceText];
      return {text: window.qaNext ? 'Neu 42' : 'Neu 43'};
    }`));
  const field = page.locator('#previewContent .document-current [data-edit-label="Absatz bearbeiten"]');
  await field.fill('A Alt 42 B');
  await field.evaluate(el => {
    getSelection().setBaseAndExtent(el.firstChild,2,el.firstChild,8);
    el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:200,clientY:240}));
  });
  await page.locator('.document-menu').getByText('KI-Formulierungsvorschlag').click();
  const dialog = page.locator('.document-suggestion');
  await expect(dialog.getByRole('status')).toContainText('Inhaltsprüfung');
  expect(await page.evaluate(()=>window.qaInput)).toEqual(['rewrite','Alt 42']);
  await expect(dialog.getByText('Markierten Text ersetzen')).toBeDisabled();
  await page.evaluate(()=>{window.qaNext=true;});
  await dialog.getByText('Neuer Vorschlag').click();
  await expect(dialog.getByRole('status')).toHaveText('Neu 42');
  await expect(field).toHaveText('A Alt 42 B');
  await dialog.getByText('Markierten Text ersetzen').click();
  await expect(field).toHaveText('A Neu 42 B');
  await field.press('ControlOrMeta+z');
  await expect(field).toHaveText('A Alt 42 B');
  await field.press('ControlOrMeta+Shift+z');
  await expect(field).toHaveText('A Neu 42 B');
  await field.press('ControlOrMeta+z');
  await expect(field).toHaveText('A Alt 42 B');
});

test('optional hierarchical numbering stays outside editable headings', async ({page}) => {
  await openEditor(page);
  await page.evaluate(()=>window.eval('Object.assign(project.report,{numberChapters:true,numberSubs:true,chapterPages:true})'));
  for (const [kind,label,prefix] of [['chapter','QA Haupt','1.'],['sub','QA Unter','1.1.']]) {
    await page.locator('#documentActions').getByText('Einfügen').click();
    const dialog = page.locator('dialog[open]');
    await dialog.locator('[name=kind]').selectOption(kind);
    await dialog.locator('[name=heading]').fill(label);
    await dialog.getByText('Speichern').click();
    const block = page.locator('#previewContent .document-current');
    await expect(block.locator('.document-number')).toHaveText(prefix);
    await expect(block.locator('.document-heading')).toHaveText(label);
    if (kind==='chapter') await expect(block).toHaveClass(/document-page-break/);
  }
  await expect(page.locator('#wordExportButton')).toHaveCount(0);
  const waiting = page.waitForEvent('download');
  await page.locator('#systemPrintButton').click();
  const pdf = await readFile(await (await waiting).path());
  const pages = await page.evaluate(async bytes => {
    const pdfjs = await window.loadPdfJs();
    const loading = pdfjs.getDocument({data: Uint8Array.from(bytes)});
    const doc = await loading.promise;
    const texts = [];
    try {
      for (let i=1;i<=doc.numPages;i++) texts.push((await (await doc.getPage(i)).getTextContent()).items.map(item => item.str).join('').replace(/\s/g,''));
      return texts;
    } finally { await loading.destroy(); }
  }, [...pdf]);
  expect(pages[0]).not.toContain('QAHaupt');
  expect(pages.slice(1).join('')).toContain('1.QAHaupt1.1.QAUnter');

});
