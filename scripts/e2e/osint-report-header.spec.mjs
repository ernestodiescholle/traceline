import {sectionTool,outline} from './live-report-helpers.mjs';
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';

// Restored from the former example-case tests with the synthetic OSINT case.

test('OSINT shows review hints at the paragraph and keeps the path clear', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  // A relation basis "other" without an own feature needs a review hint.
  await openSyntheticOsint(page, data => { data.modules.find(m => m.id === 'syn-offer').values.relationBasis = ['other']; });
  await page.locator('#liveReportButton').click();
  await sectionTool(page,'syn-offer','Canvas-Ausschnitt');
  await expect(page.locator('#reportContext .report-context-diagram')).toBeVisible();
  await sectionTool(page,'syn-offer','Berichtstext prüfen');
  const hint = page.locator('#liveReportTools .report-graph-hints li').first();
  await expect(hint).toBeVisible();
  const message = await hint.innerText();
  await sectionTool(page,'syn-offer','Canvas-Ausschnitt');
  await expect(page.locator('#reportContext')).not.toContainText(message);
  await expect(page.locator('#reportContext .context-checks')).toHaveCount(0);
});

test('an OSINT case has the same report header in preview, PDF and internal DOCX', async ({ page }, testInfo) => {
  const lines = ['QA Organisation', 'QA Abteilung', 'QA Sachgebiet'];
  await openSyntheticOsint(page, data => {
    Object.assign(data.case, { authority: lines[0], directorate: lines[1], organizationalUnit: lines[2] });
  }, { logo: true });
  await page.locator('#printButton').click();
  const header = page.locator('#previewContent .report-page-header');
  await expect(header.locator('.report-office')).toHaveText(lines.join(' '), { useInnerText: true });
  const logo = header.getByRole('img', { name: 'qa.png' });
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate(image => [image.naturalWidth, image.naturalHeight])).toEqual([128, 128]);

  for (const [button, filename] of [['wordExportButton', 'kopf.docx'], ['systemPrintButton', 'kopf.pdf']]) {
    const download = page.waitForEvent('download');
    if (button === 'wordExportButton') await page.evaluate(() => window.eval('exportDocxReport()')); else await page.locator(`#${button}`).click();
    await (await download).saveAs(testInfo.outputPath(filename));
  }
  const word = await JSZip.loadAsync(await readFile(testInfo.outputPath('kopf.docx')));
  const wordHeader = await word.file('word/header1.xml').async('string');
  const wordRelationships = await word.file('word/_rels/header1.xml.rels').async('string');
  const wordLogo = wordRelationships.match(/Target="(media\/[^"]+)"/u)?.[1];
  for (const line of lines) expect(wordHeader).toContain(line);
  expect(wordHeader).toContain('Logo des verwendeten Berichtsprofils');
  expect(await word.file(`word/${wordLogo}`).async('nodebuffer'))
    .toEqual(await readFile(new URL('../../assets/qa.png', import.meta.url)));

  const pdfBytes = await readFile(testInfo.outputPath('kopf.pdf'));
  const pdf = await page.evaluate(async (base64) => {
    const pdfjs = await loadPdfJs();
    const data = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
    const loading = pdfjs.getDocument({ data });
    try {
      const document = await loading.promise;
      const firstPage = await document.getPage(1);
      const text = (await firstPage.getTextContent()).items.map(item => item.str).join(' ').replace(/\s+/gu, ' ');
      const operators = await firstPage.getOperatorList();
      const images = operators.argsArray.filter((_, index) => operators.fnArray[index] === pdfjs.OPS.paintImageXObject)
        .map(([, width, height]) => [width, height]);
      return { text, images };
    } finally {
      await loading.destroy();
    }
  }, pdfBytes.toString('base64'));
  expect(pdf.text).toContain(lines.join(' '));
  expect(pdf.images).toContainEqual([128, 128]);
});

// Cases from another TraceLine build can name a bundled logo file this build
// does not ship. The report must still open, using the profile logo or none.
for (const withProfileLogo of [true, false]) test(`a case logo file missing from this build does not stop the report (profile logo: ${withProfileLogo})`, async ({ page }, testInfo) => {
  await openSyntheticOsint(page, data => {
    data.case.logo = { name: 'Fremdes Logo', type: 'image/jpeg', source: 'assets/fremdes-logo.jpeg', width: 214, height: 69 };
    if (!withProfileLogo) data.case.reportProfileId = '';
  }, { logo: withProfileLogo });
  await page.locator('#printButton').click();
  await expect(page.locator('#previewOverlay')).toBeVisible();
  const header = page.locator('#previewContent .report-page-header');
  await expect(header.getByRole('img', { name: 'Fremdes Logo' })).toHaveCount(0);
  if (withProfileLogo) await expect(header.getByRole('img', { name: 'qa.png' })).toBeVisible();
  else {
    await expect(header.getByRole('img')).toHaveCount(0);
    await expect(page.locator('#toast')).toContainText('liegt dieser TraceLine-Fassung nicht bei');
  }
  for (const [button, filename] of [['wordExportButton', 'fremd.docx'], ['systemPrintButton', 'fremd.pdf']]) {
    const download = page.waitForEvent('download');
    if (button === 'wordExportButton') await page.evaluate(() => window.eval('exportDocxReport()')); else await page.locator(`#${button}`).click();
    await (await download).saveAs(testInfo.outputPath(filename));
  }
  const word = await JSZip.loadAsync(await readFile(testInfo.outputPath('fremd.docx')));
  const media = Object.values(word.files).filter(entry => !entry.dir && entry.name.startsWith('word/media/')).map(entry => entry.name);
  if (withProfileLogo) expect(await Promise.all(media.map(name => word.file(name).async('nodebuffer'))))
    .toContainEqual(await readFile(new URL('../../assets/qa.png', import.meta.url)));
  expect((await readFile(testInfo.outputPath('fremd.pdf'))).subarray(0, 4).toString()).toBe('%PDF');
});
