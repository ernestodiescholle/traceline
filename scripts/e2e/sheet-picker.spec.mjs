// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

// Excel-like range picker for spreadsheet evidence (v241): whole sheet in
// blocks, drag ranges, highlight cells, chips, reset, typed input for experts.
const hash = '3'.repeat(64);
const asset = { id:'sheet', name:'Kontoauszug.xlsx', type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  storageRef:{kind:'desktop-file', path:'Belege/sheet_Kontoauszug.xlsx'}, sha256:hash };
const fixture = { id:'sheet-picker-qa', version:6, mode:'documentationReport', case:{caseNumber:'TABELLE-AUSWAHL-QA'},
  canvas:{coordinateVersion:2,positions:{first:{x:0,y:0},second:{x:600,y:0}}},
  modules:[
    {id:'first',type:'docCard',values:{title:'Kontoauszug',cardNote:'Zahlungen wurden erfasst.'},attachments:[asset],images:[]},
    {id:'second',type:'docCard',values:{title:'Vermerk',derivedFromId:'first',cardNote:'Ausgewertet.'},attachments:[],images:[]},
  ] };
const headers = ['Datum', 'Empfänger', 'Betrag', 'Verwendungszweck'];

async function openPicker(page, { desktopExtent = false } = {}) {
  await page.addInitScript(({ fixture, hash, headers, desktopExtent }) => {
    window.sheetQA = { requests: [] };
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'desktop_storage_generation') return '';
      if (command === 'load_case_projects') return [JSON.stringify(fixture)];
      if (command === 'local_llm_status') return JSON.stringify({ status: 'unavailable' });
      if (command === 'plugin:dialog|message') return 'OK';
      if (command !== 'extract_case_sheet_range') return null;
      window.sheetQA.requests.push(args.range);
      const range = window.eval('InvestigationReport.spreadsheetRange')(args.range);
      if (!range) throw new Error('Einen gültigen Zellbereich mit höchstens 2.000 Zellen eingeben.');
      const cells = [];
      const notes = args.sheet === 'Notizen';
      for (let row = range.from.row; row <= range.to.row; row++) for (let column = range.from.column; column <= range.to.column; column++) {
        let text;
        if (notes) text = row === 2 && column === 3 ? 'VERBUND' : row === 1 && column === 1 ? 'Kopf' : (row === 1500 && column === 1) ? 'Spät' : '';
        else text = row === 1 ? headers[column - 1] || '' : row <= 150 && column <= 4 ? [`${String((row % 28) + 1).padStart(2, '0')}.03.2026`, `Empfänger ${row}`, `${row * 10},00 EUR`, `Buchung ${row}`][column - 1] : '';
        const merge = notes && row >= 2 && row <= 3 && column >= 3 && column <= 4 ? { merge: [2, 3, 3, 4] } : {};
        cells.push({ row, column, text, ...merge });
      }
      const extent = desktopExtent ? (notes ? { usedRows: 1500, usedColumns: 4 } : { usedRows: 150, usedColumns: 4 }) : {};
      return JSON.stringify({ sheets: ['Umsätze', 'Notizen'], sheet: args.sheet || 'Umsätze', hiddenRows: [], hiddenColumns: [], cells, sha256: hash, ...extent });
    } } };
  }, { fixture, hash, headers, desktopExtent });
  await page.goto('/');
  await page.locator('[data-open-case]').first().click();
  await page.locator('[data-work-view="report"]').click();
  const first = page.locator('[data-investigation-card="first"]');
  await first.locator('[data-investigation-accept]').click();
  if (await first.locator('[data-investigation-accept]').count()) await first.locator('[data-investigation-accept]').click();
  await first.getByRole('button', { name: 'Anlage auswählen' }).click();
  const dialog = page.getByRole('dialog', { name: /Anlagen zu Absatz/ });
  await expect(dialog).toBeVisible();
  return { dialog, first, grid: dialog.getByRole('region', { name: 'Tabellenvorschau' }) };
}

async function dragCells(page, grid, from, to) {
  const a = grid.locator(`[data-sheet-cell="${from}"]`), b = grid.locator(`[data-sheet-cell="${to}"]`);
  await a.scrollIntoViewIfNeeded();
  const boxA = await a.boundingBox(), boxB = await b.boundingBox();
  await page.mouse.move(boxA.x + boxA.width / 2, boxA.y + boxA.height / 2);
  await page.mouse.down();
  await page.mouse.move(boxB.x + boxB.width / 2, boxB.y + boxB.height / 2, { steps: 5 });
  await page.mouse.up();
}

test('spreadsheet picker: drag, highlight, extend, reset and add', async ({ page }, info) => {
  const { dialog, first, grid } = await openPicker(page);
  const summary = dialog.locator('[data-evidence-table-summary]');
  const chips = dialog.locator('[data-evidence-table-chips]');
  await expect(grid.getByText('Verwendungszweck')).toBeVisible();
  await expect(grid.locator('[data-sheet-cell="T100"]')).toHaveCount(1);
  await expect(summary).toHaveText('Noch kein Bereich gewählt.');

  await dragCells(page, grid, 'A1', 'C3');
  await expect(chips).toContainText('A1:C3');
  await expect(summary).toContainText('Im Bericht: A1:C3 (9 Zellen).');
  await expect(grid.locator('.spreadsheet-selected')).toHaveCount(9);

  await dialog.getByLabel('Zellen gelb hervorheben').check();
  await grid.locator('[data-sheet-cell="C3"]').click();
  await grid.locator('[data-sheet-cell="D5"]').click();
  await expect(summary).toContainText('Im Bericht: A1:D5 (20 Zellen) · 2 hervorgehoben.');
  await expect(summary).toContainText('erweitert');
  await page.screenshot({ path: info.outputPath('tabellenauswahl.png') });

  await dialog.getByRole('button', { name: 'Zurücksetzen' }).click();
  await expect(chips).toHaveText('');
  await expect(grid.locator('.spreadsheet-selected, .spreadsheet-marked')).toHaveCount(0);
  await expect(grid.getByText('Verwendungszweck')).toBeVisible();

  // Highlighted cells alone define the range.
  await dragCells(page, grid, 'B2', 'B3');
  await expect(summary).toContainText('Im Bericht: B2:B3 (2 Zellen) · 2 hervorgehoben.');
  await expect(chips).toContainText('B2:B3');
  await dialog.getByRole('button', { name: 'Zum Absatz hinzufügen' }).click();
  await expect(dialog.locator('[data-evidence-selected] li')).toHaveCount(1);
  await expect(chips).toHaveText('');

  // Whole column by its header, typed ranges for experts, size limit.
  await dialog.getByLabel('Bereich aufziehen').check();
  await grid.locator('[data-sheet-column="3"]').click();
  await expect(chips).toContainText('C1:C150');
  await dialog.getByText('Bereich eintippen').click();
  await dialog.getByLabel('Zellbereiche', { exact: true }).fill('b4:d5, H4:H12');
  await dialog.getByLabel('Hervorgehobene Zellen').fill('C4:C5');
  await dialog.getByRole('button', { name: 'Eingabe übernehmen' }).click();
  await expect(summary).toContainText('Im Bericht: B4:D5 (6 Zellen), H4:H12 (9 Zellen) · 2 hervorgehoben.');
  await dialog.getByLabel('Zellbereiche', { exact: true }).fill('A1:Z200');
  await dialog.getByLabel('Hervorgehobene Zellen').fill('');
  await dialog.getByRole('button', { name: 'Eingabe übernehmen' }).click();
  await expect(dialog.getByRole('status')).toContainText('2.000 Zellen');
  await dialog.getByLabel('Zellbereiche', { exact: true }).fill('');
  await dialog.getByLabel('Hervorgehobene Zellen').fill('A1, U100');
  await dialog.getByRole('button', { name: 'Eingabe übernehmen' }).click();
  await expect(summary).toContainText('Zu groß: A1:U100');
  await dialog.getByRole('button', { name: 'Zum Absatz hinzufügen' }).click();
  await expect(dialog.getByRole('status')).toContainText('höchstens 2.000 Zellen');
  await expect(dialog.locator('[data-evidence-selected] li')).toHaveCount(1);

  // Scrolling to the end loads the next rows.
  await grid.evaluate(node => node.scrollTo(0, node.scrollHeight));
  await expect(grid.locator('[data-sheet-cell="A150"]')).toHaveCount(1);
  await expect(grid.getByText('Buchung 150')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Fertig' }).click();
  await expect(first.locator('.investigation-evidence-reference')).toContainText('B2:B3');
});

test('desktop data end, merged cells and strict typed input', async ({ page }) => {
  const { dialog, first, grid } = await openPicker(page, { desktopExtent: true });
  const summary = dialog.locator('[data-evidence-table-summary]');
  const chips = dialog.locator('[data-evidence-table-chips]');
  await expect(grid.getByText('Verwendungszweck')).toBeVisible();
  // Finding 1: whole column reaches the data end the desktop reports, even
  // past a gap and beyond the loaded preview.
  await dialog.getByLabel('Tabellenblatt').selectOption('Notizen');
  await expect(grid.getByText('VERBUND')).toBeVisible();
  await grid.locator('[data-sheet-column="1"]').click();
  await expect(chips).toContainText('A1:A1500');
  await expect(summary).toContainText('A1:A1500 (1.500 Zellen)');
  // Finding 2: a cut into merged cells takes the whole merged block.
  await dialog.getByRole('button', { name: 'Zurücksetzen' }).click();
  await grid.locator('[data-sheet-cell="D3"]').click();
  await expect(summary).toContainText('Im Bericht: C2:D3 (4 Zellen)');
  await expect(summary).toContainText('Verbundene Zellen werden vollständig übernommen.');
  await dialog.getByRole('button', { name: 'Zum Absatz hinzufügen' }).click();
  await expect(dialog.locator('[data-evidence-selected] li')).toHaveCount(1);
  await expect(dialog.locator('[data-evidence-selected]')).toContainText('C2:D3');
  // Older selections that cut a merge still print the merged value.
  const html = await page.evaluate(async (hash) => {
    const asset = project.modules[0].attachments[0];
    return reportSpreadsheetFigures([{ card: project.modules[0], asset, sheet: 'Notizen', range: 'D3', sha256: hash, number: '1a' }], project.id);
  }, hash);
  expect(html).toContain('VERBUND');
  // Findings 5 and 6: overlapping highlights count once; malformed ranges are refused.
  await dialog.getByText('Bereich eintippen').click();
  await dialog.getByLabel('Zellbereiche', { exact: true }).fill('');
  await dialog.getByLabel('Hervorgehobene Zellen').fill('A1:A1500, A1000:A1700');
  await dialog.getByRole('button', { name: 'Eingabe übernehmen' }).click();
  await expect(summary).toContainText('1.700 hervorgehoben');
  await dialog.getByLabel('Hervorgehobene Zellen').fill('A1:B2:C3');
  await dialog.getByRole('button', { name: 'Eingabe übernehmen' }).click();
  await expect(dialog.getByRole('status')).toContainText('„A1:B2:C3“ ist keine Zelle und kein Bereich.');
  await dialog.getByRole('button', { name: 'Fertig' }).click();
  await expect(first.locator('.investigation-evidence-reference')).toContainText('C2:D3');
});
