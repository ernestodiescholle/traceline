// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { readFile } from 'node:fs/promises';
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';

const long = 'Ein langer Listenpunkt, der im Bericht sicher umbricht, damit die zweite Zeile unter dem Text und nicht unter der Nummer beginnt.';

async function open(page) {
  await openSyntheticOsint(page);
  await page.locator('#liveReportButton').click();
  return page.locator('[data-live-id=syn-offer] [data-edit-label="Absatz bearbeiten"]');
}
const stored = page => page.evaluate(() => project.modules.find(m => m.id === 'syn-offer').narrative);
const caret = (field, text, offset = 0) => field.evaluate((el,[text,offset]) => {
  el.focus();
  const walker = document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const at = walker.currentNode.data.indexOf(text);
    if (at >= 0) return getSelection().collapse(walker.currentNode,at+offset);
  }
  throw new Error('text not found');
},[text,offset]);
// Left edge of each painted line that contains the given words.
const left = (field, words) => field.evaluate((el,words) => words.map(word => {
  const walker = document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const at = walker.currentNode.data.indexOf(word);
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(walker.currentNode,at); range.setEnd(walker.currentNode,at+word.length);
    return range.getBoundingClientRect().left;
  }
  return null;
}),words);

test('lists are set in from the text above and wrapped lines stay below the item text', async ({ page }) => {
  const field = await open(page);
  await field.fill('Einleitender Satz.\n1. ' + long + '\n2. Zweiter\n• Punkt\n12. September 2026 war der Tag.');
  const [above, number, first, bullet, date] = await left(field,['Einleitender','1. ','Ein langer','•','12. September']);
  expect(number).toBeGreaterThan(above + 10);
  expect(bullet).toBeGreaterThan(above + 10);
  expect(date).toBeCloseTo(above,0);
  const lines = await field.evaluate(el => {
    const range = document.createRange(), node = el.querySelector('[data-report-line]').lastChild;
    range.setStart(node,3); range.setEnd(node,node.length);
    // The space at a wrap has its own, almost empty rectangle.
    return [...range.getClientRects()].filter(box => box.width > 6).map(box => box.left);
  });
  expect(lines.length).toBeGreaterThan(1);
  for (const line of lines) expect(Math.abs(line-first)).toBeLessThan(2.5);
  // Only the display changes: the text itself stays plain.
  expect(await stored(page)).toBe('Einleitender Satz.\n1. ' + long + '\n2. Zweiter\n• Punkt\n12. September 2026 war der Tag.');
});

test('Tab makes a sub-level and counts again, Shift+Tab goes back, outside lists Tab leaves the field', async ({ page }) => {
  const field = await open(page);
  await field.fill('Satz.\n1. Eins\n2. Zwei\n3. Drei\n4. Vier');
  await caret(field,'Zwei',2);
  await field.press('Tab');
  expect(await stored(page)).toBe('Satz.\n1. Eins\n\t1. Zwei\n2. Drei\n3. Vier');
  await page.keyboard.type('X');
  expect(await stored(page)).toContain('\t1. ZwXei');
  const [one, two] = await left(field,['Eins','ZwXei']);
  expect(two).toBeGreaterThan(one + 10);
  await caret(field,'ZwXei',5);
  await field.press('Enter');
  await page.keyboard.type('Neu');
  expect(await stored(page)).toContain('\t1. ZwXei\n\t2. Neu\n');
  await field.press('Shift+Tab');
  expect(await stored(page)).toBe('Satz.\n1. Eins\n\t1. ZwXei\n2. Neu\n3. Drei\n4. Vier');
  await field.press('Control+z');
  expect(await stored(page)).toContain('\t2. Neu\n');
  await caret(field,'Satz',1);
  await field.press('Tab');
  await expect(field).not.toBeFocused();
  expect(await stored(page)).toContain('Satz.\n1. Eins');
});

test('the toolbar indents any selected line, keeps formatting and the selection', async ({ page }) => {
  const field = await open(page), bar = page.locator('.live-format');
  await field.fill('Erste Zeile\nZweite Zeile');
  await field.evaluate(el => { el.focus(); getSelection().selectAllChildren(el); });
  await bar.getByTitle('Fett',{ exact:true }).click();
  await bar.getByTitle('Einrücken').click();
  await bar.getByTitle('Einrücken').click();
  expect(await stored(page)).toBe('\t\tErste Zeile\n\t\tZweite Zeile');
  await expect(field.locator('[data-report-mark="1"]').first()).toHaveText(/Erste Zeile/);
  await expect(bar).toBeVisible();
  await bar.getByTitle('Ausrücken').click();
  await bar.getByTitle('Aufzählung').click();
  expect(await stored(page)).toBe('\t• Erste Zeile\n\t• Zweite Zeile');
  expect(await field.evaluate(el => [...el.querySelectorAll('[data-report-mark="1"]')].map(n => n.textContent.trim()).join('|'))).toContain('Erste Zeile');
});

test('indentation survives a reload and looks the same in the PDF', async ({ page }) => {
  const field = await open(page);
  await field.fill('Satz davor.\n1. ' + long + '\n\t• Unterpunkt\nSatz danach.');
  const wanted = await left(field,['Satz davor','1. ','Unterpunkt','Satz danach']);
  const scale = await page.evaluate(() => document.querySelector('.preview-paper').getBoundingClientRect().width);
  await page.locator('#closePreviewButton').click();
  expect(await page.evaluate(() => saveDraft())).toBe(true);
  await page.reload();
  await page.locator('[data-open-case]').first().click();
  await page.locator('#liveReportButton').click();
  expect(await stored(page)).toBe('Satz davor.\n1. ' + long + '\n\t• Unterpunkt\nSatz danach.');
  const waiting = page.waitForEvent('download');
  await page.locator('#systemPrintButton').click();
  const bytes = [...await readFile(await (await waiting).path())];
  const found = await page.evaluate(async bytes => {
    const pdfjs = await window.loadPdfJs(), loading = pdfjs.getDocument({ data:Uint8Array.from(bytes) });
    const doc = await loading.promise, items = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const sheet = await doc.getPage(i), width = sheet.getViewport({ scale:1 }).width;
      for (const item of (await sheet.getTextContent()).items) items.push([item.str,item.transform[4]/width]);
    }
    await loading.destroy();
    return ['Satz davor','1. Ein langer','• Unterpunkt','Satz danach'].map(text => items.find(item => item[0].includes(text))?.[1]);
  }, bytes);
  const [before, item, sub, after] = found;
  expect(after).toBeCloseTo(before,3);
  // WebKit reports whole pixels on screen.
  expect(Math.abs((item-before)*scale-(wanted[1]-wanted[0]))).toBeLessThan(1);
  expect(sub).toBeGreaterThan(item + .01);
});
