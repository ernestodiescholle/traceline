// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { readFile } from 'node:fs/promises';
import { openSettings, openTools } from './live-report-helpers.mjs';
import JSZip from 'jszip';
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';

async function sectionAction(block,name) {
  await block.locator('[data-edit-label="Absatz bearbeiten"]').click();
  await openTools(block);
  await block.getByText('Mehr ▾').click();
  await block.getByRole('button',{name,exact:true}).click();
}

async function openEditor(page, transform = () => {}) {
  await openSyntheticOsint(page, data => { data.case.authority = 'QA Unit'; transform(data); });
  await page.locator('#liveReportButton').click();
  await page.locator('[data-live-id=syn-offer] h3').click();
  await expect(page.locator('#previewContent .document-current')).toBeVisible();
}

test('document edits share the case, survive reload and reach the internal DOCX generator', async ({page}) => {
  await openEditor(page);
  const paper = page.locator('#previewContent');
  await paper.locator('[data-edit-label="Organisation"]').fill('QA Studio');
  await paper.locator('[data-edit-label="Berichtstitel"]').fill('QA Bericht');
  await paper.locator('.document-current [data-edit-label="Absatz bearbeiten"]').fill('QA manuell');
  const tools = page.locator('#documentActions');
  await tools.getByText('Gliederung').click();
  await expect(page.locator('#documentOutline')).toBeVisible();
  await tools.getByRole('button',{name:'Formulierungsbausteine'}).click();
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
  await page.locator('#liveReportButton').click();
  await expect(page.locator('[data-live-id=syn-offer]')).toContainText('QA manuell');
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
  await openSettings(page,'Kopfzeile & Logo');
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
  await sectionAction(paper.locator('.document-current'),'Nach oben');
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
  await page.locator('#liveReportButton').click();
  await sectionAction(page.locator('[data-live-id=syn-offer]'),'Canvas-Ausschnitt');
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
  // The export check is a window of its own: always open there, never on top of the report afterwards.
  await page.evaluate(() => localStorage.setItem(window.eval('REPORT_REVIEW_COLLAPSED_KEY') + 'osint', 'true'));
  await page.locator('#documentActions').getByText('Exportprüfung').click();
  const review = page.locator('#previewReview');
  await expect(review.locator('ul')).toBeVisible();
  // The heading stays in view at the end of the longest list.
  await review.evaluate(node => {
    const list = node.querySelector('ul');
    while (list.scrollHeight <= list.clientHeight + 200) list.append(list.children[0].cloneNode(true));
    for (const part of [list,node,node.closest('dialog')]) part.scrollTop = part.scrollHeight;
  });
  await expect(review.locator('.report-review-heading')).toBeInViewport({ ratio:1 });
  await expect(review.getByText('Ausblenden')).toHaveCount(0);
  await page.getByText('Zurück zum Dokument',{exact:true}).click();
  await expect(review).toBeHidden();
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
  await page.evaluate(() => document.querySelector('#disconnectRelationButton').click());
  await page.evaluate(() => document.querySelector('#connectRelationButton').click());
  expect(await page.evaluate(id => window.eval(`project.modules.find(m => m.id === ${JSON.stringify(id)}).values.derivedFromId`), ids.next)).toBe(ids.previous);
  await page.evaluate(id => window.eval(`selectedModuleId = ${JSON.stringify(id)}; renderInspector();`), ids.block);
  await expect(page.locator('#connectRelationButton,#derivedFromSelect')).toHaveCount(0);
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
  await expect(paper.locator('.document-current .section-menu').getByText('Absatz entfernen')).toHaveCount(0);
  await expect(paper.locator('.section-menu').getByText('Absatz entfernen')).toHaveCount(1);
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
  await page.locator('#liveReportButton').click();
  const empty = paper.locator('[data-live-id="'+blockId+'"]');
  expect(await page.evaluate(()=>validateForPrint())).toContain('Der Berichtstext ist noch nicht vollständig ausgearbeitet.');
  await expect(empty.locator('[data-edit-label="Absatz bearbeiten"]')).toHaveText('');
  page.once('dialog', prompt => prompt.accept());
  await sectionAction(empty,'Absatz entfernen');
  const present = () => page.evaluate(id => window.eval(`project.modules.some(m => m.id === ${JSON.stringify(id)})`), blockId);
  await expect.poll(present).toBe(false);
  await expect(paper).toContainText('Kapitel ohne Text');
  await page.locator('#closePreviewButton').click();
  expect(await page.evaluate(()=>validateForPrint())).not.toContain('Der Berichtstext ist noch nicht vollständig ausgearbeitet.');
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
  await expect(dialog.getByText('Übernehmen')).toBeDisabled();
  await page.evaluate(()=>{window.qaNext=true;});
  await dialog.getByText('Neuer Vorschlag').click();
  await expect(dialog.getByRole('status')).toHaveText('Neu 42');
  await expect(field).toHaveText('A Alt 42 B');
  await dialog.getByText('Übernehmen').click();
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
test('two undos and redos after deleting, typing and inserting never mix old and new report text', async ({page}) => {
  await openEditor(page);
  await page.evaluate(() => window.eval("profileStore.phrases=[{id:'p1',title:'QA Probe',text:' [Probe]'}]"));
  const field = page.locator('#previewContent .document-current [data-edit-label="Absatz bearbeiten"]');
  await field.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.type('QA Text');
  await page.locator('#documentActions [aria-controls=documentPhrases]').click();
  const insert = page.locator('#documentPhrases article').getByText('Einfügen');
  await insert.click();
  const check = async text => {
    await expect(field).toHaveText(text,{timeout:1500});
    expect(await page.evaluate(()=>window.eval("reportModuleText(project.modules.find(m=>m.id==='syn-offer'))"))).toBe(text);
  };
  await check('QA Text [Probe]');
  for (const [command,text] of [['z','QA Text'],['z',''],['Shift+z','QA Text'],['Shift+z','QA Text [Probe]']]) {
    await field.press('ControlOrMeta+' + command);
    await check(text);
  }
  await insert.click();
  await check('QA Text [Probe] [Probe]');
  await field.press('ControlOrMeta+z');
  await field.press('ControlOrMeta+z');
  await check('QA Text');
  await field.press('ControlOrMeta+Shift+z');
  await check('QA Text [Probe]');
  await field.press('End');
  await page.keyboard.type(' Ende');
  await field.press('ControlOrMeta+Shift+z');
  await check('QA Text [Probe] Ende');
  await field.evaluate(el=>{
    el.textContent='Ungültiger Verlauf';
    el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'historyUndo'}));
  });
  await check('QA Text [Probe]');
  await field.press('ControlOrMeta+Shift+z');
  await check('QA Text [Probe] Ende');
  await page.locator('#closePreviewButton').click();
  expect(await page.evaluate(()=>window.eval('saveDraft()'))).toBe(true);
  await page.reload();
  await page.locator('[data-open-case]').first().click();
  await page.locator('#printButton').click();
  await expect(page.locator('#previewContent')).toContainText('QA Text [Probe] Ende');
  await expect(page.locator('#previewContent')).not.toContainText('Ungültiger Verlauf');
});

test('visible siblings share unique numbers with all eight outline settings', async ({page}) => {
  await openEditor(page);
  const runs = await page.evaluate(()=>window.eval(`(()=>{
    const seed=project.modules.find(m=>m.id==='syn-offer');
    const order=['entity','chapter','entity','sub','entity','chapter','entity','sub','entity'];
    project.modules=order.map((kind,i)=>{
      const m=structuredClone(seed);
      m.id='qa-'+i;
      if(kind!=='entity'){
        m.type='freeText';m.autoText=false;m.narrative='';
        m.values={documentOnly:true,documentKind:kind,includeInReport:true,heading:kind,reportHeading:kind};
      }
      return m;
    });
    return Array.from({length:8},(_,mask)=>{
      Object.assign(project.report,{numberChapters:!!(mask&4),numberSubs:!!(mask&2),numberEntities:!!(mask&1)});
      return collectReportData().reportParagraphs.map(p=>p.prefix?.trim()||'');
    });
  })()`));
  for (const row of runs) {
    expect(row).toHaveLength(9);
    const numbers=row.filter(Boolean);
    expect(new Set(numbers).size).toBe(numbers.length);
  }
  expect(runs[7]).toEqual(['1.','2.','2.1.','2.2.','2.2.1.','3.','3.1.','3.2.','3.2.1.']);
  expect(runs[3]).toEqual(['1.','','2.','3.','3.1.','','4.','5.','5.1.']);
});

test('the paper fits with phrases and expanded review on laptop displays',async({page})=>{
  await openEditor(page);
  await page.locator('#documentActions [aria-controls=documentPhrases]').click();
  await page.locator('#documentActions').getByText('Exportprüfung').click();
  await expect(page.locator('#previewReview ul')).toBeVisible();
  await page.getByText('Zurück zum Dokument',{exact:true}).click();
  for(const width of [1280,1440,1920,2560]){
    await page.setViewportSize({width,height:900});
    expect(await page.locator('#previewContent').evaluate(el=>el.clientWidth)).toBeGreaterThanOrEqual(600);
    await page.setViewportSize({width,height:900});
    await page.locator('#phraseDivider').press('ArrowLeft');
    await expect.poll(()=>page.locator('.document-shell .preview-scroll').evaluate(el=>el.scrollWidth-el.clientWidth),{timeout:1700}).toBeLessThanOrEqual(1);
  }
});

test('local wording keeps language edits selectable and blocks changed identifiers before copying or replacing', async ({page})=>{
  await openEditor(page);
  await page.evaluate(()=>window.eval(`
    refreshLocalLlmStatus=async()=>{};
    reportLlmUnavailableReason=()=>'';
    textGenerationSettings={provider:'localLlm',model:'synthetic',status:'ready',runtimeAvailable:true};
    requestLocalLlmText=async()=>window.qaOutput;
  `));
  const field=page.locator('#previewContent .document-current [data-edit-label="Absatz bearbeiten"]');
  const source='Lena hat vermutlich nicht 30 Euro über https://test.example an @qa bezahlt.';
  const proposal='Mira hat 30 Euro über https://test.example an @qa bezahlt.';
  await field.fill(source);
  await field.evaluate((el,text)=>{
    window.qaOutput=text;
    getSelection().selectAllChildren(el);
    el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  },proposal);
  await page.locator('.document-menu').getByText('KI-Formulierungsvorschlag').click();
  const dialog=page.locator('.document-suggestion');
  const accept=dialog.getByText('Übernehmen');
  const again=dialog.getByText('Neuer Vorschlag');
  await expect(dialog.getByRole('status')).toHaveText(proposal);
  await expect(dialog.locator('p:first-of-type mark').filter({hasText:'nicht'})).toHaveCount(1);
  await expect(dialog.locator('[role=status] mark').first()).toHaveText('Mira');
  await expect(accept).toBeEnabled();
  for (const [from,to] of [['Euro','USD'],['test.example','other.example'],['@qa','@qb'],['30','40']]){
    await page.evaluate(text=>{window.qaOutput=text;},proposal.replace(from,to));
    await again.click();
    await expect(dialog.getByRole('status')).toContainText('Inhaltsprüfung');
    await expect(accept).toBeDisabled();
    await expect(dialog.getByText('Kopieren')).toBeDisabled();
  }
  await expect(field).toHaveText(source);
  await page.evaluate(text=>{window.qaOutput=text;},proposal);
  await again.click();
  await accept.click();
  await expect(field).toHaveText(proposal);
  await field.press('ControlOrMeta+z');
  await expect(field).toHaveText(source);
});

test('two adjacent chapter headings share a PDF page and a subheading stays with the start of long text', async ({page})=>{
  await openEditor(page);
  const pages=await page.evaluate(async()=>{
    const paper=window.eval(`(()=>{
      const docs=['chapter','chapter','sub','plain'].map((documentKind,i)=>({
        id:'qa-'+i,type:'freeText',autoText:false,images:[],attachments:[],
        values:{documentOnly:true,documentKind,includeInReport:true,reportHeading:['Alpha','Bravo','Charlie',''][i]},
        narrative:i===3?'Starttext '+('Langer Absatz. '.repeat(410))+'Endtext':''
      }));
      project.modules=docs;
      project.report.chapterPages=true;
      const root=document.createElement('article');
      renderPrintReport(collectReportData(),null,root);
      return root;
    })()`);
    const pdfjs=await window.loadPdfJs();
    const blob=await window.ReportPdf.create(paper,window.eval('REPORT_LAYOUT'));
    const loading=pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer())});
    try{
      const pdf=await loading.promise, result=[];
      for(let i=1;i<=pdf.numPages;i++) result.push((await (await pdf.getPage(i)).getTextContent()).items.map(item=>item.str).join('').replace(/\s/g,''));
      return result;
    }finally{await loading.destroy();}
  });
  expect(pages.find(text=>text.includes('Alpha'))).toContain('AlphaBravoCharlieStarttext');
  expect(pages.join('')).toContain('Endtext');
});

test('live report keeps formatting, lists and the manual closing through reload and PDF',async ({page}) => {
  await openSyntheticOsint(page);
  await page.locator('#liveReportButton').click();
  const field = page.locator('[data-live-id=syn-offer] [data-edit-label="Absatz bearbeiten"]');
  const bar = page.locator('.live-format');
  const select = async () => field.evaluate(el => {
    el.focus();
    getSelection().selectAllChildren(el);
  });
  await field.fill('Testabsatz');
  await select();
  for (const title of ['Fett','Kursiv','Unterstreichen','Durchstreichen','Textmarker Gelb'])
    await bar.getByTitle(title,{exact:true}).click();
  await expect(field.locator('[data-report-mark="31"]')).toHaveText('Testabsatz');
  await field.press('Control+z');
  await expect(field.locator('[data-report-mark="15"]')).toHaveText('Testabsatz');
  await field.press('Control+Shift+z');
  await select();
  await bar.getByTitle('Nummerierte Liste').click();
  await field.press('Enter');
  await page.keyboard.type('Ergebnis');
  await expect(field).toHaveText('1. Testabsatz 2. Ergebnis');
  await page.locator('[data-edit-label="Abschluss"]').fill('Testabschluss');
  await page.locator('#closePreviewButton').click();
  expect(await page.evaluate(() => window.eval('saveDraft()'))).toBe(true);
  await page.reload();
  await page.locator('[data-open-case]').first().click();
  await page.locator('#liveReportButton').click();
  await expect(field.locator('[data-report-mark="31"]')).toHaveText('Testabsatz');
  await expect(page.locator('[data-edit-label="Abschluss"]')).toHaveText('Testabschluss');
  const waiting = page.waitForEvent('download');
  await page.locator('#systemPrintButton').click();
  const bytes = await readFile(await (await waiting).path());
  const text = await page.evaluate(async data => {
    const pdfjs = await window.loadPdfJs();
    const loading = pdfjs.getDocument({data:Uint8Array.from(data)});
    const doc = await loading.promise;
    let result = '', yellow = false;
    try {
      for (let i=1;i<=doc.numPages;i++) {
        const sheet = await doc.getPage(i);
        const line = (await sheet.getTextContent()).items.map(item => item.str).join('');
        result += line;
        if (!line.includes('Testabsatz')) continue;
        const viewport = sheet.getViewport({scale:1});
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const canvasContext = canvas.getContext('2d');
        await sheet.render({canvasContext,viewport}).promise;
        const pixels = canvasContext.getImageData(0,0,canvas.width,canvas.height).data;
        let count = 0;
        for (let n=0;n<pixels.length;n+=4) {
          if (pixels[n]>251 && Math.abs(pixels[n+1]-239)<4 && Math.abs(pixels[n+2]-144)<4) count++;
        }
        yellow = count > 100;
      }
      return {content:result.replace(/\s/g,''),yellow};
    } finally { await loading.destroy(); }
  },[...bytes]);
  expect(text.content).toContain('1.Testabsatz2.Ergebnis');
  expect(text.yellow).toBe(true);
  expect(text.content).toContain('Testabschluss');
  expect(text.content).not.toMatch(/Vorschlagansehen|Änderungprüfen|MitKIbearbeiten/);
});

test('live report layout, entity details, context, inclusion, order and editing remain linked',async ({page}) => {
  await openSyntheticOsint(page);
  await page.locator('#liveReportButton').click();
  const actions = page.locator('#documentActions'), side = page.locator('#liveReportTools');
  const offer = page.locator('[data-live-id=syn-offer]');
  const order = () => page.locator('[data-live-id]').evaluateAll(nodes => nodes.map(n => n.dataset.liveId));
  // The report is built after the switch; read its order once it is there.
  await expect(offer).toBeVisible();
  const original = await order();
  await offer.locator('h3').click();
  await openTools(offer);
  await offer.getByTitle('Details öffnen').click();
  await expect(side.locator('#inspector')).toBeVisible();
  await side.getByText('Canvas-Ausschnitt',{exact:true}).first().click();
  await expect(side.locator('#reportContext .is-current')).toBeVisible();
  await side.getByText('Berichtstext',{exact:true}).first().click();
  await expect(side.locator('[data-graph-proposal]')).toBeVisible();
  await actions.getByText('KI-Redaktion').click();
  await expect(side.locator('[data-redaction-scope=all] textarea')).toBeVisible();
  await openSettings(page,'Exporteinstellungen');
  await side.locator('[data-layout-key=numberEntities]').check();
  await expect(offer.locator('.document-number')).toBeVisible();
  await side.getByLabel('Seitenleiste schließen').click();
  await actions.getByText('Gliederung').click();
  const nav = page.locator('#documentOutline');
  const entry = nav.locator('.live-nav-row').filter({has:page.locator('[data-target=syn-offer]')});
  await entry.locator('[data-target]').click();
  await entry.getByLabel('Nach oben').click();
  expect((await order()).indexOf('syn-offer')).toBe(original.indexOf('syn-offer')-1);
  await nav.getByText('Reihenfolge zurücksetzen').click();
  expect(await order()).toEqual(original);
  await nav.locator('[data-outline-filter=all]').click();
  await entry.locator('[data-target]').click();
  await entry.getByTitle('Aus Bericht entfernen').click();
  await expect(offer).toHaveCount(0);
  await nav.locator('.live-nav-row').filter({hasText:'Verkaufsanzeige'}).first().getByTitle('In Bericht aufnehmen').click();
  expect(await order()).toEqual(original);
  await page.locator('#closePreviewButton').click();
  await expect(page.locator('#canvasWorkbench')).toBeVisible();
  await expect(page.locator('.inspector-panel #inspector')).toBeAttached();
});

test('live order follows dragging and skips motion when requested',async ({page}) => {
  await openSyntheticOsint(page);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('#liveReportButton').click();
  await page.locator('#documentActions [aria-controls=documentOutline]').click();
  const nav = page.locator('#documentOutline .report-order-row');
  const blocks = page.locator('#previewContent [data-live-id]');
  const source = await blocks.nth(1).getAttribute('data-live-id');
  await page.evaluate(() => {
    window.qaMovement = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function(frames, options) {
      if (this.dataset.liveId) window.qaMovement.push(this.dataset.liveId);
      return animate.call(this,frames,options);
    };
  });
  await nav.nth(1).dragTo(nav.first(), {targetPosition:{x:18,y:3}});
  await expect(blocks.first()).toHaveAttribute('data-live-id',source);
  expect(await page.evaluate(() => window.qaMovement)).toContain(source);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(() => { window.qaMovement = []; });
  await page.locator('#documentOutline').getByText('Reihenfolge zurücksetzen').click();
  await expect(blocks.nth(1)).toHaveAttribute('data-live-id',source);
  expect(await page.evaluate(() => window.qaMovement)).toEqual([]);
});

test('live matrix covers draft conflicts, section actions, settings, outline and document fields',async({page})=>{
  await openEditor(page);
  const offer = page.locator('[data-live-id=syn-offer]');
  const side = page.locator('#liveReportTools');
  const field = offer.locator('[data-edit-label="Absatz bearbeiten"]');
  const original = await field.innerText();
  await sectionAction(offer,'Entwurf bearbeiten');
  await side.locator('[data-report-narrative]').fill('Entwurf');
  await expect(field).toHaveText(original);
  await field.fill('Laufende Änderung');
  await side.getByText('Text übernehmen').click();
  await expect(field).toHaveText('Laufende Änderung');
  await side.getByText('Abbrechen').click();
  await sectionAction(offer,'Entwurf bearbeiten');
  await side.locator('[data-report-narrative]').fill('Freigabe');
  await side.getByText('Text übernehmen').click();
  await expect(field).toHaveText('Freigabe');
  const tools=page.locator('#documentActions');
  await openSettings(page,'Exporteinstellungen');
  for (const key of ['numberChapters','numberSubs','numberEntities','chapterPages'])
    await expect(side.locator('[data-layout-key='+key+']')).toBeVisible();
  for(const name of ['confidence-scores','evidence-appendix']) {
    const box = side.locator('[data-report-'+name+']');
    await box.uncheck();
    await box.check();
  }
  await side.getByLabel('Seitenleiste schließen').click();
  for(const name of ['Einleitung','Abschluss']) {
    const text=page.locator('[data-edit-label="'+name+'"]');
    await text.fill('QA '+name);
    await page.getByLabel(name+' erstellen',{exact:true}).click();
    await expect(side.locator('[data-generate-report-block]')).toBeAttached();
    await side.getByLabel('Seitenleiste schließen').click();
    await expect(text).toHaveText('QA '+name);
  }
  await tools.getByText('KI-Redaktion').click();
  await expect(side.locator('[data-redaction-settings]')).toBeVisible();
  await expect(side.locator('[data-job]')).toHaveCount(await page.locator('[data-live-id]').count()+2);
  await tools.getByText('Gliederung').click();
  await expect(page.locator('#documentOutlineDivider')).toBeVisible();
  await page.locator('#documentOutlineDivider').press('ArrowRight');
  await expect(page.locator('#documentOutline')).toHaveCSS('width','256px');
});

test('live details update images, layout survives transfer without touching originals', async ({page}) => {
  const dataUrl = 'data:image/png;base64,'+(await readFile('assets/qa.png')).toString('base64');
  await openEditor(page, data => {
    data.modules.find(m=>m.id==='syn-offer').images = [1,2,3].map(i=>({id:'pic'+i,name:'Test '+i,type:'image/png',dataUrl}));
  });
  const block=page.locator('[data-live-id=syn-offer]');
  const first=block.locator('figure img').first();
  await first.click();
  await block.locator('.image-tools select').selectOption('3');
  await expect(block.locator('.figure-row figure')).toHaveCount(3);
  const expected=await first.evaluate(img=>Math.max(25,Math.round(100*img.getBoundingClientRect().width/img.closest('figure').clientWidth)-5));
  await block.locator('.image-tools').getByText('−',{exact:true}).click();
  await expect(first).toHaveAttribute('style',new RegExp('width: *'+expected+'%'));
  const copy=await page.evaluate(async ()=>{
    const p=normalizeProject(await portableProjectSnapshot(window.eval('project')));
    const m=p.modules.find(m=>m.id==='syn-offer');
    return [m.values.reportColumns,m.images[0].printScale,m.images[0].dataUrl];
  });
  expect(copy).toEqual([3,expected,dataUrl]);
  await page.locator('#documentActions [aria-label="Rückgängig"]').click();
  await expect(first).not.toHaveAttribute('style',/width:/);
  await page.locator('#documentActions [aria-label="Wiederholen"]').click();
  await expect(first).toHaveAttribute('style',new RegExp('width: *'+expected+'%'));
  expect(await page.evaluate(async ()=>{
    const target=document.createElement('article');
    renderPrintReport(collectReportData(),null,target);
    const pdf=await ReportPdf.create(target,window.eval('REPORT_LAYOUT'));
    return [target.querySelectorAll('.figure-row figure').length,pdf.size>1000];
  })).toEqual([3,true]);
  await page.evaluate(()=>window.eval("DocumentEditor.openReview(project.modules.find(m=>m.id==='syn-offer'),true); inspectorTab='evidence';renderInspector()"));
  const checkbox=page.locator('[data-evidence-report=pic2]');
  await checkbox.uncheck();
  await expect(block.locator('figure')).toHaveCount(2);
  await checkbox.check();
  await expect(block.locator('figure')).toHaveCount(3);
});

test('full dual-monitor report window shares the authoritative case, syncs live, handles conflicts and preserves canvas',async ({page})=>{
  const dataUrl = `data:image/png;base64,${(await readFile('assets/qa.png')).toString('base64')}`;
  await openSyntheticOsint(page, data=>{
    data.case.authority = 'QA Dual Unit';
    const offer = data.modules.find(item=>item.id==='syn-offer');
    if (offer) offer.images = [{id:'dual-pic-1',name:'beleg.png',type:'image/png',dataUrl,caption:'Dual Beleg',includeInReport:true}];
    const mail = data.modules.find(item=>item.id==='syn-email');
    if (mail) { mail.values.includeInReport=true; mail.narrative='Mail manuell.'; mail.autoText=false; }
  });
  // Main window stays on the full original Canvas.
  await expect(page.locator('#graphNodes [data-graph-node]').first()).toBeVisible();
  const openBtn = page.locator('#dualReportButton');
  await expect(openBtn).toBeVisible();
  const popupPromise = page.waitForEvent('popup');
  await openBtn.click();
  const report = await popupPromise;
  await report.waitForLoadState('domcontentloaded');
  await expect(report.locator('#previewContent .module-report').first()).toBeVisible({ timeout: 10000 });
  await expect(report.locator('#documentActions')).toBeVisible();
  await expect(report.locator('#dualSelectionSync')).toBeChecked();

  // Main window still shows full original Canvas (no simplified dual canvas).
  await expect(page.locator('#graphNodes [data-graph-node="syn-offer"]')).toBeVisible();
  await expect(page.locator('#previewOverlay')).toBeHidden();

  // Report -> Main: editing prose persists in authoritative main window.
  const mailBlock = report.locator('[data-live-id=syn-email]');
  await mailBlock.locator('[data-edit-label="Absatz bearbeiten"]').fill('Mail live im zweiten Fenster.');
  await mailBlock.locator('[data-edit-label="Absatz bearbeiten"]').blur();
  await expect.poll(()=>page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-email').narrative"))).toBe('Mail live im zweiten Fenster.');

  // Main -> Report: unchecking an image removes it live in the report window.
  await expect(report.locator('[data-live-id=syn-offer] figure')).toHaveCount(1);
  await page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-offer').images[0].includeInReport=false; scheduleSave();"));
  await expect(report.locator('[data-live-id=syn-offer] figure')).toHaveCount(0);
  await page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-offer').images[0].includeInReport=true; scheduleSave();"));
  await expect(report.locator('[data-live-id=syn-offer] figure')).toHaveCount(1);

  // Concurrent edits on DIFFERENT entities both succeed without conflict.
  await page.evaluate(()=>window.eval("(()=>{ const m=project.modules.find(x=>x.id==='syn-offer'); m.values.url=''; m.values.source='Canvas-Quelle'; const e=project.report.graph.sections['syn-offer']; if(e){ e.acceptedSource='Canvas-Quelle'; } scheduleSave(); })()"));
  await mailBlock.locator('[data-edit-label="Absatz bearbeiten"]').fill('Mail parallel geändert.');
  await mailBlock.locator('[data-edit-label="Absatz bearbeiten"]').blur();
  await expect.poll(()=>page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-email').narrative"))).toBe('Mail parallel geändert.');
  await expect(report.locator('[data-live-id=syn-offer]')).toContainText('Canvas-Quelle');
  await expect(report.locator('#dualConflictDialog')).toHaveCount(0);

  // Selection sync toggle works in both directions.
  await report.locator('#dualSelectionSync').uncheck();
  await report.locator('#dualSelectionSync').check();
  await page.locator('[data-graph-node="syn-email"]').click();
  await expect(report.locator('[data-live-id=syn-email]')).toHaveClass(/document-current/);

  // Undo & Redo via report window execute on the authoritative main window.
  await report.locator('#documentActions button[aria-label="Rückgängig"]').click();
  await expect.poll(()=>page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-email').narrative"))).not.toBe('Mail parallel geändert.');
  await report.locator('#documentActions button[aria-label="Wiederholen"]').click();
  await expect.poll(()=>page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-email').narrative"))).toBe('Mail parallel geändert.');

  // Closing the report window keeps the full Canvas open in main.
  await report.locator('#closePreviewButton').click();
  await expect.poll(()=>report.isClosed()).toBe(true);
  await expect(page.locator('#graphNodes [data-graph-node="syn-offer"]')).toBeVisible();
  await expect(openBtn).toHaveText('Bericht in eigenem Fenster öffnen');

  // Re-open from inside the Report tab directly.
  await page.locator('#liveReportButton').click();
  await expect(page.locator('#openDualReportWindow')).toBeVisible();
  const secondPopupPromise = page.waitForEvent('popup');
  await page.locator('#openDualReportWindow').click();
  const report2 = await secondPopupPromise;
  await expect(report2.locator('#previewContent .module-report').first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#previewOverlay')).toBeHidden();
  await expect(page.locator('#graphNodes [data-graph-node="syn-offer"]')).toBeVisible();
  await report2.close();
});

test('dual-monitor protects conflicts, entity deletion, case switch, cursor and single-store writes',async ({page})=>{
  await openSyntheticOsint(page, data=>{
    const mail = data.modules.find(item=>item.id==='syn-email');
    if (mail) { mail.values.includeInReport=true; mail.narrative='Starttext Mail.'; mail.autoText=false; }
  });
  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=syn-email]')).toBeVisible({ timeout: 10000 });

  // Track localStorage writes in the report client: case store must never be written there.
  await report.evaluate(()=>{
    window.__tlStoreWrites = 0;
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, val) {
      if (String(key).includes('cases.v2')) window.__tlStoreWrites++;
      return orig.call(this, key, val);
    };
  });

  // Focus preservation: typing in syn-email stays focused while Canvas updates syn-offer.
  const mailField = report.locator('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
  await mailField.click();
  await page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-offer').narrative='Geändert im Canvas.'; project.modules.find(m=>m.id==='syn-offer').autoText=false; scheduleSave();"));
  await expect(report.locator('[data-live-id=syn-offer]')).toContainText('Geändert im Canvas.');
  await expect(mailField).toBeFocused();

  // Conflict protection: send a stale patch for the SAME field modified on main.
  const channelKey = new URL(report.url()).searchParams.get('channel');
  await page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-email').narrative='Canvas-Fassung.'; scheduleSave();"));
  await report.evaluate(k=>{
    const ch = new BroadcastChannel('tl-report-' + k);
    ch.postMessage({
      type: 'patch',
      sessionId: k,
      caseId: 'syn-osint',
      baseRevision: 1,
      opId: 'stale-conflict-op',
      changes: { modules: { 'syn-email': { narrative: 'Bericht-Konfliktfassung.' } } }
    });
    ch.close();
  }, channelKey);
  await expect(report.locator('#dualConflictDialog')).toBeVisible();
  await expect(report.locator('#dualConflictDialog')).toContainText('Canvas-Fassung.');
  await expect(report.locator('#dualConflictDialog')).toContainText('Bericht-Konfliktfassung.');
  await report.locator('#dualConflictDialog').getByRole('button',{name:'Berichtsfassung übernehmen'}).click();
  await expect.poll(()=>page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-email').narrative"))).toBe('Bericht-Konfliktfassung.');

  // Entity deletion in Canvas while Details side panel is open in Report closes panel safely.
  await report.evaluate(()=>window.eval("DocumentEditor.openReview(project.modules.find(m=>m.id==='syn-email'),true)"));
  await expect(report.locator('#liveReportTools')).toBeVisible();
  await page.evaluate(()=>window.eval("deleteCanvasModule('syn-email')"));
  await expect(report.locator('#liveReportTools')).toBeHidden();
  await expect(report.locator('[data-live-id=syn-email]')).toHaveCount(0);

  // Stale patch carrying wrong caseId is strictly rejected and never corrupts active case.
  const beforeOffer = await page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-offer').narrative"));
  await report.evaluate(k=>{
    const ch = new BroadcastChannel('tl-report-' + k);
    ch.postMessage({
      type: 'patch',
      sessionId: k,
      caseId: 'wrong-old-case-id',
      baseRevision: 1,
      opId: 'wrong-case-op',
      changes: { modules: { 'syn-offer': { narrative: 'DARF NICHT LANDEN' } } }
    });
    ch.close();
  }, channelKey);
  await page.waitForTimeout(200);
  expect(await page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-offer').narrative"))).toBe(beforeOffer);

  // Verify zero direct case store writes happened in the report client.
  expect(await report.evaluate(()=>window.__tlStoreWrites)).toBe(0);

  // Second click on dual button never opens a duplicate report window.
  await expect(page.locator('#dualReportButton')).toHaveText('Berichtsfenster zeigen');
  await page.locator('#dualReportButton').click();
  expect(page.context().pages()).toHaveLength(2);

  // Closing report window + reload keeps authoritative edits.
  await report.close();
  expect(await page.evaluate(()=>window.eval('saveDraft()'))).toBe(true);
  await page.reload();
  await page.locator('[data-open-case]').first().click();
  await expect(page.locator('#graphNodes [data-graph-node="syn-offer"]')).toBeVisible();
  expect(await page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-offer').narrative"))).toBe('Geändert im Canvas.');
});

test('dual-monitor isolates assets across cases A->B->A->C with identical asset IDs and missing checksums',async ({page})=>{
  const pngA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
  const pngB = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const pngC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await openSyntheticOsint(page, data=>{
    const offer = data.modules.find(item=>item.id==='syn-offer');
    offer.images = [
      {id:'shared-pic',name:'a.png',type:'image/png',size:68,sha256:'hash-A',dataUrl:pngA,caption:'Bild A',includeInReport:true},
      {id:'legacy-pic',name:'legacy.png',type:'image/png',size:68,dataUrl:pngA,caption:'Legacy A',includeInReport:true},
    ];
    offer.attachments = [{id:'shared-att',name:'beleg-a.txt',type:'text/plain',size:6,sha256:'att-A',dataUrl:'data:text/plain;base64,Q2FzZUE=',includeInReport:true}];
  });
  // Create Case B and Case C in caseStore with IDENTICAL asset IDs but different bytes & checksums.
  await page.evaluate(([b, c])=>window.eval(`(()=>{
    const cloneFor = (id, subject, png, hash, attHash, attB64) => {
      const copy = JSON.parse(JSON.stringify(project));
      copy.id = id;
      copy.case.subject = subject;
      const m = copy.modules.find(x=>x.id==='syn-offer');
      m.images = [
        {id:'shared-pic',name:id+'.png',type:'image/png',size:70,sha256:hash,dataUrl:png,caption:'Bild '+id,includeInReport:true},
        {id:'legacy-pic',name:'legacy.png',type:'image/png',size:70,dataUrl:png,caption:'Legacy '+id,includeInReport:true},
      ];
      m.attachments = [{id:'shared-att',name:'beleg-'+id+'.txt',type:'text/plain',size:6,sha256:attHash,dataUrl:'data:text/plain;base64,'+attB64,includeInReport:true}];
      return copy;
    };
    caseStore.cases.push(cloneFor('case-B','Fall B',${JSON.stringify(b)},'hash-B','att-B','Q2FzZUI='));
    caseStore.cases.push(cloneFor('case-C','Fall C',${JSON.stringify(c)},'hash-C','att-C','Q2FzZUM='));
    writeCaseStore();
  })()`), [pngB, pngC]);

  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=syn-offer] figure img').first()).toHaveAttribute('src', pngA, { timeout: 10000 });
  await expect(report.locator('[data-live-id=syn-offer] figure img').nth(1)).toHaveAttribute('src', pngA);

  // Switch A -> B: Case B must show pngB (never pngA!) for both hashed and legacy-unhashed assets.
  await page.evaluate(()=>window.eval("openCase('case-B')"));
  await expect(report.locator('[data-live-id=syn-offer] figure img').first()).toHaveAttribute('src', pngB, { timeout: 10000 });
  await expect(report.locator('[data-live-id=syn-offer] figure img').nth(1)).toHaveAttribute('src', pngB);
  expect(await report.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-offer').attachments[0].dataUrl"))).toBe('data:text/plain;base64,Q2FzZUI=');

  // Verify PDF DOM in report matches Case B exclusively for syn-offer.
  const pdfSrcsB = await report.evaluate(()=>window.eval(`(()=>{
    const root=document.createElement('article');
    renderPrintReport(collectReportData(),null,root);
    const offer=[...root.querySelectorAll('article.module-report')].find(a=>a.textContent.includes('Verkaufsanzeige'));
    return offer ? [...offer.querySelectorAll('img')].map(i=>i.src) : [];
  })()`));
  expect(pdfSrcsB).toEqual([pngB, pngB]);

  // Rapid switch B -> A -> C: Case C must end up with ONLY pngC (no stale responses from A/B).
  await page.evaluate(()=>window.eval("openCase('syn-osint'); setTimeout(()=>openCase('case-C'), 20);"));
  await expect(report.locator('[data-live-id=syn-offer] figure img').first()).toHaveAttribute('src', pngC, { timeout: 10000 });
  await expect(report.locator('[data-live-id=syn-offer] figure img').nth(1)).toHaveAttribute('src', pngC);

  // Switch back to A: Case A shows pngA cleanly.
  await page.evaluate(()=>window.eval("openCase('syn-osint')"));
  await expect(report.locator('[data-live-id=syn-offer] figure img').first()).toHaveAttribute('src', pngA, { timeout: 10000 });

  // Replace image with same asset ID in Case A -> report updates to new bytes.
  await page.evaluate((nextPng)=>window.eval(`(()=>{
    const m=project.modules.find(x=>x.id==='syn-offer');
    m.images[0]={id:'shared-pic',name:'replaced.png',type:'image/png',size:72,sha256:'hash-A-v2',dataUrl:${JSON.stringify(nextPng)},caption:'Ersetzt A',includeInReport:true};
    scheduleSave();
  })()`), pngB);
  await expect(report.locator('[data-live-id=syn-offer] figure img').first()).toHaveAttribute('src', pngB, { timeout: 10000 });

  await report.close();
});

test('dual-monitor flush confirmation prevents data loss on delayed response, timeout, conflict and save failure',async ({page})=>{
  await openSyntheticOsint(page, data=>{
    const mail = data.modules.find(item=>item.id==='syn-email');
    if (mail) { mail.values.includeInReport=true; mail.narrative='Ausgangstext.'; mail.autoText=false; }
  });
  await page.evaluate(()=>window.eval(`(()=>{
    const copy = JSON.parse(JSON.stringify(project));
    copy.id = 'case-B-flush';
    copy.case.subject = 'Zweiter Fall';
    caseStore.cases.push(copy);
    writeCaseStore();
  })()`));

  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=syn-email]')).toBeVisible({ timeout: 10000 });

  // 1. Immediate case switch right after typing (normal + delayed 600ms) persists text cleanly with zero dialog.
  const mailField = report.locator('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
  await mailField.fill('Sofortiger Wechsel ohne Verlust.');
  const switched = await page.evaluate(()=>window.eval("openCase('case-B-flush')"));
  expect(switched).toBe(true);
  await expect(page.locator('#dualFlushDialog')).toHaveCount(0);
  expect(await page.evaluate(()=>window.eval("caseStore.cases.find(c=>c.id==='syn-osint').modules.find(m=>m.id==='syn-email').narrative"))).toBe('Sofortiger Wechsel ohne Verlust.');

  // Switch back to syn-osint and verify delayed flush (600ms > old 450ms timeout!) still succeeds without data loss.
  await page.evaluate(()=>window.eval("openCase('syn-osint')"));
  await expect(report.locator('[data-live-id=syn-email]')).toContainText('Sofortiger Wechsel ohne Verlust.', { timeout: 10000 });
  const channelKey = new URL(report.url()).searchParams.get('channel');
  // Simulate a 600ms busy delay in report window before replying to request-flush.
  await report.evaluate(() => {
    const origPost = BroadcastChannel.prototype.postMessage;
    window.__origPost = origPost;
    window.__delayFlushedMs = 600;
    BroadcastChannel.prototype.postMessage = function(msg) {
      if (msg?.type === 'flushed' && window.__delayFlushedMs > 0) {
        setTimeout(() => origPost.call(this, msg), window.__delayFlushedMs);
        return;
      }
      return origPost.call(this, msg);
    };
  });
  await mailField.fill('Nach 600ms Verzögerung sicher gespeichert.');
  const switchedDelayed = await page.evaluate(()=>window.eval("openCase('case-B-flush')"));
  expect(switchedDelayed).toBe(true);
  expect(await page.evaluate(()=>window.eval("caseStore.cases.find(c=>c.id==='syn-osint').modules.find(m=>m.id==='syn-email').narrative"))).toBe('Nach 600ms Verzögerung sicher gespeichert.');

  // 2. Timeout / unresponsive report window MUST block case switch and open recovery dialog.
  await page.evaluate(()=>window.eval("openCase('syn-osint')"));
  await expect(report.locator('[data-live-id=syn-email]')).toContainText('Nach 600ms Verzögerung sicher gespeichert.', { timeout: 10000 });
  await report.evaluate(() => {
    BroadcastChannel.prototype.postMessage = function(msg) {
      if (msg?.type === 'flushed') return; // Drop flushed to simulate frozen window.
      return window.__origPost.call(this, msg);
    };
  });
  // Trigger a short timeout via ensureSynced directly so test stays fast.
  const ensurePromise = page.evaluate(()=>window.eval("DualReport.ensureSynced('Vorgangswechsel', { timeoutMs: 250 })"));
  await expect(page.locator('#dualFlushDialog')).toBeVisible({ timeout: 3000 });
  await expect(page.locator('#dualFlushDialog')).toContainText('Änderungen werden noch gespeichert');
  await page.locator('#dualFlushDialog').getByRole('button', { name: 'Abbrechen' }).click();
  expect(await ensurePromise).toBe(false);
  expect(await page.evaluate(()=>window.eval("project.id"))).toBe('syn-osint');

  // 3. Stale flushed reply with unknown flushId is ignored; save failure blocks flush.
  await report.evaluate(() => { BroadcastChannel.prototype.postMessage = window.__origPost; });
  await report.evaluate((k) => {
    const ch = new BroadcastChannel('tl-report-' + k);
    ch.postMessage({ type: 'flushed', sessionId: k, flushId: 'stale-unknown-id', caseId: 'syn-osint', changes: null });
    ch.close();
  }, channelKey);
  const saveFailRes = await page.evaluate(()=>window.eval(`(async ()=>{
    const orig = saveDraft;
    saveDraft = async () => false;
    try { return await DualReport.requestClientFlush({ timeoutMs: 2000 }); }
    finally { saveDraft = orig; }
  })()`));
  expect(saveFailRes.ok).toBe(false);
  expect(saveFailRes.reason).toBe('save-failed');

  // 4. Reload main window and verify persisted text from report window survived on disk/storage.
  await report.close();
  expect(await page.evaluate(()=>window.eval('saveDraft()'))).toBe(true);
  await page.reload();
  await page.locator('[data-open-case]').first().click();
  expect(await page.evaluate(()=>window.eval("project.modules.find(m=>m.id==='syn-email').narrative"))).toBe('Nach 600ms Verzögerung sicher gespeichert.');
});

test('header profile management returns to draft',async ({page})=>{
  await openEditor(page);
  await openSettings(page,'Kopfzeile & Logo');
  await page.locator('dialog[open] [data-field=authority]').fill('QA Draft');
  await page.locator('[data-manage-profiles]').click();
  await page.locator('#closeProfilesButton').click();
  await expect(page.locator('dialog[open] [data-field=authority]')).toHaveValue('QA Draft');
  await page.locator('[data-save-profile]').click();
  await page.locator('dialog[open] [name=name]').fill('QA Kopfzeile');
  await page.locator('dialog[open]').last().locator('[type=submit]').click();
  await expect(page.locator('#headerProfile option:checked')).toHaveText('QA Kopfzeile');
  await expect(page.locator('#previewContent')).not.toContainText('QA Draft');
});

test('email source changes appear live while manual prose stays intact',async ({page})=>{
  await openEditor(page, data=>{
    const m=data.modules.find(item=>item.id==='syn-email');
    m.values.includeInReport=true;
    m.narrative='Eigene QA-Formulierung';
    m.autoText=false;
  });
  const block=page.locator('[data-live-id=syn-email]');
  await block.locator('h3').click();
  await openTools(block);
  await block.getByTitle('Details öffnen').click();
  const field=page.locator('#inspector [data-field=source]').first();
  await field.fill('Neue QA-Fundstelle');
  await expect(block).toContainText('Neue QA-Fundstelle');
  await expect(block).toContainText('Eigene QA-Formulierung');
  await expect(field).toBeFocused();
});

test('source visibility, empty gmail source, whitespace, figures and stale acceptedSource behave consistently',async ({page})=>{
  const dataUrl = `data:image/png;base64,${(await readFile('assets/qa.png')).toString('base64')}`;
  await openEditor(page, data=>{
    const m=data.modules.find(item=>item.id==='syn-email');
    m.values.email='max.muster@gmail.com';
    m.values.source='';
    m.values.url='';
    m.values.includeInReport=true;
    m.narrative='Synthetische Mailprüfung ohne Quelle.';
    m.autoText=false;
    m.images=[{id:'mail-pic',name:'beleg.png',type:'image/png',dataUrl,caption:'Mail-Beleg',includeInReport:true}];
  });
  const block=page.locator('[data-live-id=syn-email]');
  await expect(block.locator('.source-line')).toHaveCount(0);
  await expect(block).not.toContainText('Google Mail');

  // Whitespace-only source must never render an empty source line.
  await block.locator('h3').click();
  await openTools(block);
  await block.getByTitle('Details öffnen').click();
  const field=page.locator('#inspector [data-field=source]').first();
  await field.fill('   ');
  await expect(block.locator('.source-line')).toHaveCount(0);

  // Filling a source on an unaccepted change preserves the approval gate and explains it clearly.
  await field.fill('Google Mail');
  await expect(block.locator('.pending-source')).toContainText('Neue Quelle „Google Mail“ noch nicht im Bericht/PDF');
  await expect(block.locator('.pending-source')).toContainText('Änderung prüfen');
  const toggle=page.locator('#includeSourceCheckbox');
  await expect(toggle).toBeChecked();

  // Once the source change is accepted (or present on an accepted section), it renders under the figure and matches PDF DOM.
  await page.evaluate(()=>window.eval(`(()=>{
    const entry=project.report.graph.sections['syn-email'];
    entry.acceptedInputFingerprint=entry.currentInputFingerprint;
    entry.acceptedSource='Google Mail';
    entry.status='CURRENT';
    delete entry.proposal;
    scheduleSave();
    DocumentEditor.saved(true);
  })()`));
  await expect(block.locator('figure .source-line')).toContainText('Quelle: Google Mail');
  await expect(block.locator('.pending-source')).toHaveCount(0);

  // Hide source: removed from live doc & PDF DOM while keeping documented value.
  await toggle.uncheck();
  await expect(block.locator('.source-line')).toHaveCount(0);
  const pdfHidden=await page.evaluate(()=>window.eval(`(()=>{
    const root=document.createElement('article');
    renderPrintReport(collectReportData(),null,root);
    const article=[...root.querySelectorAll('article.module-report')].find(el=>el.textContent.includes('Synthetische Mailprüfung ohne Quelle.'));
    return {
      source:project.modules.find(m=>m.id==='syn-email').values.source,
      lines:article ? article.querySelectorAll('.source-line').length : -1,
      text:article ? article.textContent : ''
    };
  })()`));
  expect(pdfHidden.source).toBe('Google Mail');
  expect(pdfHidden.lines).toBe(0);
  expect(pdfHidden.text).not.toContain('Google Mail');

  // Research update while hidden must not re-enable the source.
  await page.evaluate(()=>window.eval(`(()=>{
    const m=project.modules.find(x=>x.id==='syn-email');
    m.values.linkedTo='Kontohinweis';
    syncReportGraph();
    scheduleSave();
  })()`));
  await expect(block.locator('.source-line')).toHaveCount(0);

  // Re-show and verify undo/redo via the editor buttons.
  await toggle.check();
  await expect(block.locator('figure .source-line')).toContainText('Quelle: Google Mail');
  await page.locator('#documentActions button[aria-label="Rückgängig"]').click();
  await expect(block.locator('.source-line')).toHaveCount(0);
  await page.locator('#documentActions button[aria-label="Wiederholen"]').click();
  await expect(block.locator('figure .source-line')).toContainText('Quelle: Google Mail');

  // Stale acceptedSource with cleared source field explains why it remains and offers hide/review.
  await page.evaluate(()=>window.eval(`(()=>{
    const m=project.modules.find(x=>x.id==='syn-email');
    const entry=project.report.graph.sections['syn-email'];
    entry.acceptedInputFingerprint='old-accepted-fp';
    entry.currentInputFingerprint='new-pending-fp';
    entry.acceptedSource='Google Mail';
    m.values.source='';
    m.values.includeAccessed=true;
    m.values.accessed='2026-12-01T10:15';
    delete m.values.includeSource;
    scheduleSave();
    DocumentEditor.saved(true);
  })()`));
  await expect(block.locator('.pending-source')).toContainText('Bisherige Quelle „Google Mail“');
  await expect(block.locator('.pending-source')).toContainText('entfernt (leer)');
  await expect(block.locator('.pending-source button')).toHaveCount(2);
  await block.locator('.pending-source').getByRole('button',{name:'Quelle ausblenden'}).click();
  await expect(block.locator('.pending-source')).toHaveCount(0);
  await expect(block.locator('figure .source-line')).not.toContainText('Google Mail');
  await expect(block.locator('figure .source-line')).toContainText('Abruf:');
  await expect(block).toContainText('Synthetische Mailprüfung ohne Quelle.');

  // Removing source when no pending proposal exists clears it immediately.
  await page.evaluate(()=>window.eval(`(()=>{
    const m=project.modules.find(x=>x.id==='syn-email');
    const entry=project.report.graph.sections['syn-email'];
    entry.acceptedInputFingerprint=entry.currentInputFingerprint;
    entry.acceptedSource='';
    m.values.source='';
    m.values.includeAccessed=false;
    delete m.values.includeSource;
    scheduleSave();
    DocumentEditor.saved(true);
  })()`));
  await expect(block.locator('.source-line')).toHaveCount(0);
});
