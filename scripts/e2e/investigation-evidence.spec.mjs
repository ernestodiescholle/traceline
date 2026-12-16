// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { jsPDF } from 'jspdf';

async function loadEvidenceCase(page) {
  await page.goto('/');
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  const pdf = new jsPDF();
  for (let number = 1; number <= 40; number++) {
    if (number > 1) pdf.addPage();
    pdf.setFillColor(219, 231, 243);
    pdf.rect(15, 20, 180, 32, 'F');
    pdf.setFontSize(22);
    pdf.text(`Synthetische Originalseite ${number}`, 21, 42);
    pdf.setFontSize(13);
    pdf.text('Pruefzeile: Buchungsposition B-037, Betrag 47,00 EUR', 34, 101);
    pdf.text('Weitere Angaben der Musteranlage', 34, 131);
  }
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 900; canvas.height = 500;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#d9e9f6'; ctx.fillRect(0, 0, 900, 500);
    ctx.fillStyle = '#53677a'; ctx.fillRect(250, 120, 415, 265);
    ctx.fillStyle = '#fff'; ctx.font = '30px Arial'; ctx.fillText('Synthetisches Belegbild', 290, 245);
    return canvas.toDataURL();
  });
  const source = (id, name, type, dataUrl) => ({id,name,type,dataUrl});
  const doc = (id, values, attachments) => ({id,type:'docCard',values,attachments,images:[]});
  const fixture = {
    id:'evidence-qa', version:6, mode:'documentationReport',
    case:{caseNumber:'ANLAGEN-QA', subject:'Synthetischer Testfall'},
    canvas:{coordinateVersion:2,positions:{first:{x:0,y:0},second:{x:600,y:0}}},
    modules:[
      doc('first',{title:'Erstaufnahme', cardNote:'Eine Buchung wurde dokumentiert.'}, [
        source('pdf','Langbeleg.pdf','application/pdf',`data:application/pdf;base64,${Buffer.from(pdf.output('arraybuffer')).toString('base64')}`),
        source('picture','Pruefbild.png','image/png',image),
      ]),
      doc('second',{title:'Anschlussvermerk',derivedFromId:'first',cardNote:'Der Vorgang wurde ausgewertet.'}, []),
    ],
  };
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#projectFileInput').setInputFiles({ name:'evidence-qa.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(fixture)) });
  await openReport(page);
}

async function openReport(page) {
  const entry = page.locator('[data-open-case]').first();
  await expect(entry).toBeVisible();
  await entry.click();
  await page.locator('[data-work-view="report"]').click();
  await expect(page.locator('[data-investigation-card]')).toHaveCount(2);
}

async function selectEvidence(paragraph) {
  await paragraph.getByRole('button', {name:'Anlage auswählen'}).click();
  const dialog = paragraph.page().getByRole('dialog', {name:/Anlagen zu Absatz/});
  await expect(dialog).toBeVisible();
  return dialog;
}

async function accept(paragraph) {
  await paragraph.locator('[data-investigation-accept]').click();
  if (await paragraph.locator('[data-investigation-accept]').count()) await paragraph.locator('[data-investigation-accept]').click();
  await expect(paragraph).toHaveAttribute('data-status','accepted');
}

async function setPercentages(dialog, values) {
  await dialog.locator('[data-evidence-coordinates] input').evaluateAll((fields, values) => {
    fields.forEach((field, index) => { field.value = values[index]; });
  }, values);
  await dialog.getByRole('button', {name:'Bereich setzen'}).click();
}

function visiblePreviewCenter(preview, selector) {
  return preview.evaluate((viewport, selector) => {
    const frame = viewport.getBoundingClientRect();
    const content = viewport.querySelector(selector).getBoundingClientRect();
    const left = frame.left + viewport.clientLeft;
    const top = frame.top + viewport.clientTop;
    return [
      ((Math.max(left, content.left) + Math.min(left + viewport.clientWidth, content.right)) / 2 - content.left) / content.width,
      ((Math.max(top, content.top) + Math.min(top + viewport.clientHeight, content.bottom)) / 2 - content.top) / content.height,
    ];
  }, selector);
}

async function readPdf(page, file) {
  const stream = await file.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const base64 = Buffer.concat(chunks).toString('base64');
  return page.evaluate(async base64 => {
    const pdfjs = await window.loadPdfJs();
    const task = pdfjs.getDocument({data:Uint8Array.from(atob(base64), char => char.charCodeAt(0))});
    try {
      const pdf = await task.promise;
      const pages = [];
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        const text = (await page.getTextContent()).items.map(item => item.str).join(' ');
        const operators = await page.getOperatorList();
        const images = operators.fnArray.filter(fn => fn === pdfjs.OPS.paintImageXObject || fn === pdfjs.OPS.paintInlineImageXObject).length;
        pages.push({text,images});
      }
      return pages;
    } finally { await task.destroy(); }
  }, base64);
}

test('documentation selects high-numbered PDF pages and marked crops, saves them and prints real images', async ({ page }, info) => {
  await loadEvidenceCase(page);
  const first = page.locator('[data-investigation-card="first"]');
  const second = page.locator('[data-investigation-card="second"]');
  await accept(first);

  const dialog = await selectEvidence(first);
  const fileSelector = dialog.getByLabel('Originaldatei');
  await expect(dialog.getByText('von 40')).toBeVisible();
  await expect(dialog.locator('canvas')).toBeVisible();
  await dialog.getByText('Mehrere Seiten hinzufügen', {exact:true}).click();
  await dialog.getByLabel('PDF-Seiten', {exact:true}).fill('36–37');
  await dialog.getByRole('button', {name:'PDF-Seiten hinzufügen'}).click();
  await expect(dialog.locator('[data-evidence-selected] li')).toHaveCount(2);
  const pageSelector = dialog.getByLabel('PDF-Seite anzeigen');
  await pageSelector.fill('41');
  await pageSelector.press('Enter');
  await expect(pageSelector).toHaveValue('1');
  await expect(dialog.getByRole('status')).toHaveText('Eine PDF-Seite zwischen 1 und 40 eingeben.');
  await pageSelector.fill('37');
  await pageSelector.press('Enter');
  await expect(pageSelector).toBeEnabled();
  await expect(pageSelector).toHaveValue('37');
  await expect(dialog.locator('canvas')).toBeVisible();
  await dialog.getByRole('button', {name:'Ausschnitt',exact:true}).click();
  await dialog.getByText('Bereich in Prozent eingeben').click();
  await setPercentages(dialog, [12,20,76,34]);
  await dialog.getByRole('button', {name:'Markieren',exact:true}).click();
  await setPercentages(dialog, [14,30,72,9]);
  const mark = dialog.locator('[data-evidence-outline="mark"]');
  await expect(mark).toBeVisible();
  const preview = dialog.getByRole('region', { name:'Anlagenvorschau' });
  const baseMarkWidth = (await mark.boundingBox()).width;
  const enlarge = dialog.getByRole('button', { name:'Vorschau vergrößern' });
  for (let i = 0; i < 5; i++) await enlarge.click();
  await expect(dialog.getByText('225 %', { exact:true })).toBeVisible();
  expect((await mark.boundingBox()).width).toBeGreaterThan(baseMarkWidth * 2);
  expect(await preview.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await dialog.getByRole('button', { name:'Einpassen' }).click();
  await expect(dialog.getByRole('group', {name:'Vorschau-Zoom'}).getByText('100 %', { exact:true })).toBeVisible();
  await dialog.getByRole('button', {name:'Auswahl hinzufügen'}).click();
  await expect(dialog.locator('[data-evidence-selected] li')).toHaveCount(3);
  await page.screenshot({path:info.outputPath('Auswahl-PDF.png')});
  await fileSelector.selectOption({label:'Erstaufnahme · Pruefbild.png'});
  await expect(dialog.locator('canvas')).toBeVisible();
  await dialog.getByRole('button', {name:'Ausschnitt',exact:true}).click();
  for (let i = 0; i < 3; i++) await enlarge.click();
  const image = dialog.locator('[data-evidence-image] canvas');
  await preview.scrollIntoViewIfNeeded();
  expect(await preview.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  await preview.evaluate(el => el.scrollTo(160, 80));
  const box = await image.boundingBox();
  await page.mouse.move(box.x + box.width * .25, box.y + box.height * .25);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .48, box.y + box.height * .46, {steps:6});
  await page.mouse.up();
  await expect(dialog.locator('[data-evidence-outline="crop"]')).toBeVisible();
  await dialog.getByRole('button', {name:'Auswahl hinzufügen'}).click();
  await expect(dialog.locator('[data-evidence-selected] li')).toHaveCount(4);
  await dialog.getByRole('button', {name:'Fertig'}).click();
  await expect(first.locator('.investigation-evidence-reference')).toContainText('Anlage 1c (Originalseite 37)');
  await expect(first.locator('.investigation-evidence-reference')).toContainText('Anlage 1d (Bild)');

  // An unaccepted paragraph may prepare a different page. It is kept for
  // later review, but doesn't leak into the accepted export.
  const other = await selectEvidence(second);
  await expect(other.getByText('von 40')).toBeVisible();
  await other.getByText('Mehrere Seiten hinzufügen', {exact:true}).click();
  await other.getByLabel('PDF-Seiten', {exact:true}).fill('12');
  await other.getByRole('button', {name:'PDF-Seiten hinzufügen'}).click();
  await other.getByRole('button', {name:'Fertig'}).click();
  await expect(second).toContainText('1 Anlage gewählt');
  await page.evaluate(() => window.saveDraft());
  await page.reload();
  await openReport(page);
  await expect(first.locator('.investigation-evidence-reference')).toContainText('Originalseite 37');
  const selections = await page.evaluate(() => window.eval('project.investigation.evidence'));
  expect(selections).toHaveLength(5);
  expect(selections.find(item => item.assetId === 'pdf' && item.mark).mark).toEqual([1400,3000,7200,900]);
  selections.find(item => item.assetId === 'picture').crop.forEach((value, index) => {
    expect(Math.abs(value - [2500,2500,2300,2100][index])).toBeLessThan(20);
  });

  const original = await page.evaluate(() => window.eval('project.modules[0].attachments[0].dataUrl'));
  const textDownload = page.waitForEvent('download');
  await page.locator('[data-investigation-export]').click();
  const textFile = await textDownload;
  const textStream = await textFile.createReadStream();
  const chunks = [];
  for await (const chunk of textStream) chunks.push(chunk);
  expect(Buffer.concat(chunks).toString('utf8')).toContain('Siehe Anlage 1a (Originalseite 36)');
  const download = page.waitForEvent('download');
  await page.locator('[data-investigation-pdf]').click();
  const file = await download;
  await file.saveAs(info.outputPath('Recherchebericht_Anlagen.pdf'));
  const pages = await readPdf(page, file);
  expect(pages[0].text).toContain('Siehe Anlage 1a (Originalseite 36)');
  expect(pages.map(page => page.text).join(' ')).toContain('Anlagenverzeichnis');
  expect(pages.map(page => page.text).join(' ')).toContain('Originalseite 37, Ausschnitt, markiert');
  expect(pages.map(page => page.text).join(' ')).not.toContain('Originalseite 12');
  expect(pages.reduce((total,page) => total + page.images, 0)).toBe(4);
  expect(await page.evaluate(() => window.eval('project.modules[0].attachments[0].dataUrl'))).toBe(original);
});

test('a changed original stops export and the missing selection can be removed', async ({ page }) => {
  await loadEvidenceCase(page);
  const first = page.locator('[data-investigation-card="first"]');
  await accept(first);
  const dialog = await selectEvidence(first);
  await expect(dialog.locator('canvas')).toBeVisible();
  await dialog.getByRole('button', {name:'Auswahl hinzufügen'}).click();
  await dialog.getByRole('button', {name:'Fertig'}).click();
  await page.evaluate(() => {
    const asset = window.eval('project.modules[0].attachments[0]');
    // Change the bytes without changing the asset ID or its displayed metadata.
    const pdf = new window.jspdf.jsPDF();
    pdf.text('Synthetic replacement', 20, 25);
    asset.dataUrl = `data:application/pdf;base64,${pdf.output('datauristring').split(',').at(-1)}`;
  });
  let downloaded = false;
  page.on('download', () => { downloaded = true; });
  await page.locator('[data-investigation-pdf]').click();
  await expect(page.locator('#toast')).toContainText('seit der Auswahl geändert');
  expect(downloaded).toBe(false);
  const picker = await selectEvidence(first);
  await picker.getByRole('button', {name:'Entfernen'}).click();
  await picker.getByRole('button', {name:'Fertig'}).click();
  await expect(first.locator('.investigation-evidence-reference')).toHaveCount(0);
});

const tableHash = '2'.repeat(64);
const tableAsset = {
  id:'sheet', name:'Zahlungsabgleich.xlsx', type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  storageRef:{kind:'desktop-file', path:'Belege/sheet_Zahlungsabgleich.xlsx'}, sha256:tableHash,
};
const tableFixture = {
  id:'sheet-qa', version:6, mode:'documentationReport',
  case:{caseNumber:'TABELLE-QA',subject:'Synthetische Buchung'},
  canvas:{coordinateVersion:2,positions:{first:{x:0,y:0},second:{x:600,y:0}}},
  modules:[
    {id:'first',type:'docCard',values:{title:'Kontoauszug',cardNote:'Zahlungspositionen wurden erfasst.'},attachments:[tableAsset],images:[]},
    {id:'second',type:'docCard',values:{title:'Anschlussvermerk',derivedFromId:'first',cardNote:'Der Vorgang wurde ausgewertet.'},attachments:[],images:[]},
  ],
};

test('documentation selects two spreadsheet ranges, marks a cell, and exports the table as PDF text', async ({ page }, info) => {
  await page.addInitScript(({ fixture, hash }) => {
    window.sheetQA = { requests:[], exports:[], changed:false };
    window.__TAURI__ = {
      dialog:{save:async options => `/synthetic/${options.defaultPath}`},
      core:{invoke:async (command, args) => {
        if (command === 'desktop_storage_generation') return '';
        if (command === 'load_case_projects') return [sessionStorage.getItem('sheet-qa-saved') || JSON.stringify(fixture)];
        if (command === 'save_case_project') { sessionStorage.setItem('sheet-qa-saved', args.projectJson); return; }
        if (command === 'local_llm_status') return JSON.stringify({status:'unavailable'});
        if (command === 'plugin:dialog|message') return 'OK';
        if (command === 'save_export_to_path') { window.sheetQA.exports.push(args); return; }
        if (command !== 'extract_case_sheet_range') return null;
        window.sheetQA.requests.push(args);
        if (window.sheetQA.changed) throw new Error('Die Originaldatei hat sich seit der Auswahl geändert.');
        const data = window.eval('InvestigationReport.spreadsheetRange')(args.range);
        const cells = [];
        for (let row = data.from.row; row <= data.to.row; row++) {
          for (let column = data.from.column; column <= data.to.column; column++) {
            const text = row === 4 ? {2:'Synthetische Buchung',4:'01.03.2026',6:'1.250,00 EUR',8:'zweiter Zellbereich'}[column] : '';
            cells.push({row,column,text:text || '',...(row === 4 && [2,3].includes(column) && {merge:[4,2,4,3]})});
          }
        }
        return JSON.stringify({sheets:['Übersicht','Zahlungsabgleich'],sheet:args.sheet || 'Übersicht',hiddenRows:[5],hiddenColumns:[3],cells,sha256:hash});
      }},
    };
  }, {fixture:tableFixture, hash:tableHash});
  await page.goto('/');
  await openReport(page);
  const first = page.locator('[data-investigation-card="first"]');
  await accept(first);
  const dialog = await selectEvidence(first);
  const sheet = dialog.getByLabel('Tabellenblatt');
  await expect(sheet).toHaveValue('Übersicht');
  await sheet.selectOption('Zahlungsabgleich');
  const grid = dialog.getByRole('region', {name:'Tabellenvorschau'});
  await expect(grid.getByText('1.250,00 EUR')).toBeVisible();
  await expect(grid.getByText('ausgebl.', {exact:true})).toHaveCount(2);
  const tableZoom = dialog.getByRole('group', {name:'Tabellenzoom'}).getByRole('button',{name:'Vorschau vergrößern'});
  for (let i = 0; i < 3; i++) await tableZoom.click();
  await expect(dialog.getByText('175 %',{exact:true})).toBeVisible();
  await grid.evaluate(node => node.scrollTo(205, 235));
  const previous = await visiblePreviewCenter(grid, 'table');
  await tableZoom.click();
  const next = await visiblePreviewCenter(grid, 'table');
  expect(Math.abs(next[0] - previous[0])).toBeLessThan(.03);
  expect(Math.abs(next[1] - previous[1])).toBeLessThan(.03);
  await dialog.getByRole('button',{name:'Einpassen'}).click();

  const start = grid.locator('[data-sheet-cell="B4"]'), end = grid.locator('[data-sheet-cell="F5"]');
  await start.scrollIntoViewIfNeeded();
  await end.scrollIntoViewIfNeeded();
  const a = await start.boundingBox(), b = await end.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, {steps:6});
  await page.mouse.up();
  const input = dialog.getByLabel('Zellbereiche', {exact:true});
  await expect(input).toHaveValue('B4:F5');
  await expect(dialog.locator('[data-evidence-table-chips]')).toContainText('B4:F5');
  await dialog.getByLabel('Zellen gelb hervorheben').check();
  await grid.locator('[data-sheet-cell="F4"]').click();
  await expect(dialog.getByLabel('Hervorgehobene Zellen')).toHaveValue('F4');
  await dialog.getByText('Bereich eintippen').click();
  await input.fill('A1:Z200');
  await dialog.getByRole('button', {name:'Eingabe übernehmen'}).click();
  await expect(dialog.getByRole('status')).toContainText('2.000 Zellen');
  await input.fill('B4:F5, h4:h12');
  await dialog.getByRole('button', {name:'Eingabe übernehmen'}).click();
  await dialog.getByRole('button', {name:'Zum Absatz hinzufügen'}).click();
  await expect(dialog.locator('[data-evidence-selected] li')).toHaveCount(2);
  await page.screenshot({path:info.outputPath('Auswahl-Tabelle.png')});
  await dialog.getByRole('button', {name:'Fertig'}).click();
  await expect(first.locator('.investigation-evidence-reference')).toContainText('Siehe Anlage 1a (Tabelle Zahlungsabgleich, B4:F5)');
  await expect(page.locator('.investigation-attachments')).toContainText('Zahlungsabgleich.xlsx · Tabelle Zahlungsabgleich, H4:H12');
  await page.evaluate(() => window.saveDraft());
  await page.reload();
  await openReport(page);
  await expect(first.locator('.investigation-evidence-reference')).toContainText('Anlage 1b (Tabelle Zahlungsabgleich, H4:H12)');

  await page.locator('[data-investigation-export]').click();
  await expect(page.locator('#toast')).toContainText('Recherchebericht gesichert');
  const savedText = await page.evaluate(() => window.sheetQA.exports[0].base64Data);
  expect(Buffer.from(savedText,'base64').toString('utf8')).toContain('Siehe Anlage 1a (Tabelle Zahlungsabgleich, B4:F5)');
  await page.locator('[data-investigation-pdf]').click();
  await expect(page.locator('#toast')).toContainText('PDF-Bericht gespeichert');
  const savedPdf = await page.evaluate(() => window.sheetQA.exports[1].base64Data);
  const bytes = Buffer.from(savedPdf, 'base64');
  const {writeFile} = await import('node:fs/promises');
  await writeFile(info.outputPath('Recherchebericht_Tabellenanlagen.pdf'), bytes);
  const pages = await readPdf(page, {createReadStream:async () => [bytes]});
  const text = pages.map(page => page.text).join(' ');
  expect(text).toContain('Anlagenverzeichnis');
  expect(text).toContain('Tabellenanlagen');
  expect(text).toContain('Synthetische Buchung');
  expect(text).toContain('1.250,00 EUR');
  expect(text).toContain('zweiter Zellbereich');
  expect(pages.reduce((total, page) => total + page.images, 0)).toBe(0);
  expect(await page.evaluate(() => window.sheetQA.requests.at(-1).expectedSha256)).toBe(tableHash);

  await page.evaluate(() => { window.sheetQA.changed = true; });
  await page.locator('[data-investigation-pdf]').click();
  await expect(page.locator('#toast')).toContainText('seit der Auswahl geändert');
  expect(await page.evaluate(() => window.sheetQA.exports.length)).toBe(2);
});

test('the browser explains that spreadsheet evidence needs the desktop app', async ({ page }) => {
  await page.addInitScript(fixture => {
    if (location.protocol !== 'http:') return;
    localStorage.setItem('osint-berichtsbaukasten.cases.v2', JSON.stringify({version:6,cases:[fixture]}));
  }, tableFixture);
  await page.goto('/');
  await openReport(page);
  const dialog = await selectEvidence(page.locator('[data-investigation-card="first"]'));
  await expect(dialog.getByRole('status')).toContainText('nur in der Desktop-App');
  await expect(dialog.getByLabel('Tabellenblatt')).toBeHidden();
});

test('PDF zoom holds the visible center and a compact picker keeps its header fixed', async ({ page }, info) => {
  await page.setViewportSize({width:1280,height:680});
  await loadEvidenceCase(page);
  const dialog = await selectEvidence(page.locator('[data-investigation-card="first"]'));
  const toolbar = dialog.getByRole('group', {name:'Vorschau-Zoom'});
  const preview = dialog.getByRole('region', {name:'Anlagenvorschau'});
  const header = dialog.locator('.investigation-evidence-header');
  await expect(preview.locator('canvas')).toBeVisible();
  await expect(dialog.getByRole('button', {name:'Verschieben'})).toHaveAttribute('aria-pressed', 'true');
  const headerBefore = await header.boundingBox();
  const zoom = toolbar.getByRole('button',{name:'Vorschau vergrößern'});
  for (let i = 0; i < 5; i++) await zoom.click();
  await expect.poll(() => preview.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(250);
  const visibleCenter = () => visiblePreviewCenter(preview, "canvas");
  let [x,y] = await visibleCenter();
  expect(Math.abs(x - .5)).toBeLessThan(.03);
  expect(Math.abs(y - .5)).toBeLessThan(.03);
  await preview.evaluate(viewport => viewport.scrollTo(viewport.scrollWidth * .17, viewport.scrollHeight * .27));
  [x,y] = await visibleCenter();
  await zoom.click();
  const next = await visibleCenter();
  expect(Math.abs(next[0] - x)).toBeLessThan(.02);
  expect(Math.abs(next[1] - y)).toBeLessThan(.02);
  expect((await header.boundingBox()).y).toBe(headerBefore.y);
  await expect(dialog.getByRole('button', {name:'Fertig'})).toBeInViewport();
  await expect(dialog.getByRole('button', {name:'Ausschnitt',exact:true})).toBeInViewport();
  await dialog.screenshot({path:info.outputPath('Anlagenwerkzeuge-kompakt.png')});
});

test('expanded PDFs scroll independently before and after visiting the report', async ({ page }) => {
  await loadEvidenceCase(page);
  await page.locator('[data-work-view="canvas"]').click();
  await page.evaluate(() => toggleDocumentPreview('first','pdf'));
  for (const visitReport of [false, true]) {
    if (visitReport) {
      await page.getByRole('tab', { name:'Bericht' }).click();
      await page.getByRole('tab', { name:'Canvas' }).click();
    }
    const pdf = page.locator('[data-graph-node="first"] .graph-inline-pdf');
    await expect(pdf.locator('img').first()).toBeAttached();
    await page.evaluate(() => {
      canvasZoom = 1; updateCanvasTransform();
      const position = graphNodeSurfacePosition('first');
      scrollCanvasTo({left:position.x - 100 + canvasViewportOffset.x,top:position.y - 20 + canvasViewportOffset.y});
    });
    await pdf.evaluate(node => { node.scrollTop = 0; });
    await pdf.hover({position:{x:110,y:95}});
    const canvas = page.locator('#graphViewport');
    const before = await canvas.evaluate(node => [node.scrollLeft, node.scrollTop]);
    await page.mouse.wheel(17, 130);
    await expect.poll(() => pdf.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    expect(await canvas.evaluate(node => [node.scrollLeft, node.scrollTop])).toEqual(before);
  }
});
