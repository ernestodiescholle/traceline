// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';

const synthetic = { id: 'synthetic-import', version: 6, case: { caseNumber: 'QA-IMPORT-ÄÖÜ' }, modules: [], canvas: {} };
const demoImageBytes = await fs.readFile(new URL('../../assets/qa.png', import.meta.url));
const demoImageDataUrl = `data:image/png;base64,${demoImageBytes.toString('base64')}`;
const demoImageSha256 = createHash('sha256').update(demoImageBytes).digest('hex');
async function ready(page) {
  await page.goto('/');
  await expect(page.locator('body')).not.toHaveAttribute('inert', '');
}

async function inspectDocx(path) {
  const zip = await JSZip.loadAsync(await fs.readFile(path));
  const xml = await zip.file('word/document.xml').async('string');
  const media = Object.keys(zip.files).filter(name => name.startsWith('word/media/') && !zip.files[name].dir);
  const appendixParagraph = (xml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) || [])
    .find(paragraph => paragraph.includes('Anlagen- und Belegverzeichnis'));
  return { xml, media, appendixParagraph };
}

test('import twice preserves originals; restore and second-window exclusion', async ({ page, context }) => {
  await ready(page);
  page.on('dialog', dialog => dialog.accept());
  for (const count of [1, 2]) {
    await page.locator('#projectFileInput').setInputFiles({ name: 'synthetic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(synthetic)) });
    await expect(page.locator('.case-card')).toHaveCount(count);
  }
  await page.reload();
  await expect(page.locator('.case-card')).toHaveCount(2);
  const other = await context.newPage();
  await ready(other);
  await expect(other.getByRole('heading', { name: 'Ablage geschützt' })).toBeVisible();
  await expect(other.getByText('Ein anderer TraceLine-Tab oder ein anderes Fenster verwendet diese Ablage.', { exact: false })).toBeVisible();
  await other.close();
  await page.locator('[data-open-case]').first().click();
  await expect(page.locator('#activeCaseTitle')).toHaveText('QA-IMPORT-ÄÖÜ');
});

test('invalid archive is not partially published', async ({ page }) => {
  await ready(page);
  const dialogs = [];
  page.on('dialog', dialog => { dialogs.push(dialog.message()); return dialog.accept(); });
  await page.locator('#projectFileInput').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ kind: 'osint-case-archive', cases: [synthetic, { ...synthetic, modules: [{ id: 'bad', type: 'UNKNOWN', values: {} }] }] })) });
  await expect.poll(() => dialogs.length).toBe(1);
  await expect(page.locator('.case-card')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.case-card')).toHaveCount(0);
});

test('quota failure preserves the previous archive byte for byte', async ({ page }) => {
  await ready(page);
  page.on('dialog', dialog => dialog.accept());
  const upload = () => page.locator('#projectFileInput').setInputFiles({ name: 'synthetic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(synthetic)) });
  await upload();
  await expect(page.locator('.case-card')).toHaveCount(1);
  const original = await page.evaluate(() => localStorage.getItem('osint-berichtsbaukasten.cases.v2'));
  // Deliberate fault injection in a disposable synthetic test context only.
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'osint-berichtsbaukasten.cases.v2' && JSON.parse(value).cases.length > 1) throw new DOMException('Synthetic quota', 'QuotaExceededError');
      return setItem.call(this, key, value);
    };
  });
  await upload();
  await expect(page.locator('.case-card')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('osint-berichtsbaukasten.cases.v2'))).toBe(original);
  await page.reload();
  await expect(page.locator('.case-card')).toHaveCount(1);
});

test('corrupt storage opens recovery without replacing the original', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('osint-berichtsbaukasten.cases.v2', '{broken-synthetic'));
  await ready(page);
  await expect(page.getByRole('heading', { name: 'Ablage geschützt' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('osint-berichtsbaukasten.cases.v2'))).toBe('{broken-synthetic');
});

test('unavailable browser lock explains the protection and preserves the store', async ({ page }) => {
  const key = 'osint-berichtsbaukasten.cases.v2';
  const original = JSON.stringify({ cases: [synthetic] });
  await page.addInitScript(({ key, original }) => {
    localStorage.setItem(key, original);
    Object.defineProperty(navigator, 'locks', { value: undefined });
  }, { key, original });
  await ready(page);
  await expect(page.getByRole('heading', { name: 'Ablage geschützt' })).toBeVisible();
  await expect(page.getByText('TraceLine kann die Ablage in diesem Browser gerade nicht gegen gleichzeitige Änderungen absichern.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Unveränderte Browserdaten sichern' })).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(original);
});

test('Internal DOCX retains entity images while appendix and confidence display stay independently optional', async ({ page }, testInfo) => {
  const item = { ...synthetic, id: 'docx-evidence-toggle', modules: [{
    id: 'image-evidence', type: 'tiktok', autoText: false,
    narrative: 'Ein künstlicher Bildbeleg wurde dokumentiert.',
    values: { username: 'qa_user', includeInReport: true, attributionStatus: 'unresolved' },
    images: [{ id: 'image-1', name: 'beleg.png', caption: 'Künstlicher Bildbeleg', type: 'image/png', size: demoImageBytes.length, sha256: demoImageSha256, dataUrl: demoImageDataUrl }],
    attachments: [],
  }] };
  await ready(page);
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#projectFileInput').setInputFiles({ name: 'docx-evidence.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(item)) });
  await expect(page.locator('.case-card')).toHaveCount(1, { timeout: 15_000 });
  await page.locator('[data-open-case]').click();
  await page.locator('[data-work-view="report"]').click();
  await page.locator('#documentActions').getByText('Exporteinstellungen').click();
  const option = page.locator('[data-report-evidence-appendix]');
  const confidenceOption = page.locator('[data-report-confidence-scores]');

  for (const enabled of [false, true]) {
    await option.setChecked(enabled);
    await expect(page.locator('#previewContent')).toBeVisible();
    const download = page.waitForEvent('download');
    await page.evaluate(() => window.eval('exportDocxReport()'));
    const result = await download;
    const target = testInfo.outputPath(`word-appendix-${enabled}.docx`);
    await result.saveAs(target);
    const inspected = await inspectDocx(target);
    expect(inspected.media.length).toBeGreaterThanOrEqual(1);
    if (enabled) {
      expect(inspected.appendixParagraph).toContain('w:pageBreakBefore');
    } else {
      expect(inspected.xml).not.toContain('Anlagen- und Belegverzeichnis');
    }
    await page.locator('#closePreviewButton').click();
    await page.locator('#liveReportButton').click();
    await page.locator('#documentActions').getByText('Exporteinstellungen').click();
  }

  await option.setChecked(true);
  await confidenceOption.setChecked(false);
  await expect(page.locator('#previewContent')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.evaluate(() => window.eval('exportDocxReport()'));
  const result = await download;
  const target = testInfo.outputPath('word-without-confidence.docx');
  await result.saveAs(target);
  const inspected = await inspectDocx(target);
  expect(inspected.xml).not.toContain('Confidence-Stufe');
  expect(inspected.media.length).toBeGreaterThanOrEqual(1);
  expect(inspected.appendixParagraph).toContain('w:pageBreakBefore');
  await page.locator('#closePreviewButton').click();
});

// Restored with the synthetic fixtures (scripts/e2e/synthetic-*-fixture.mjs).
for (const theme of ['light', 'dark', 'system']) {
  test(`case navigation, menu layering and exports: ${theme}`, async ({ page, baseURL }, testInfo) => {
    const localOrigin = new URL(baseURL).origin;
    const external = [];
    page.on('request', request => { if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== localOrigin) external.push(request.url()); });
    await ready(page);
    await page.locator('#themeSelect').selectOption(theme);
    await openSyntheticOsint(page);
    await expect(page.locator('#caseWorkarea')).toBeVisible({ timeout: 15_000 });
    await page.getByLabel('Weitere Vorgangsaktionen', { exact: true }).click();
    // A real click tests hit-target layering, not merely CSS visibility.
    await page.locator('#openSettingsButton').click();
    await expect(page.locator('#settingsOverlay')).toBeVisible();
    await page.locator('#closeSettingsButton').click();
    await page.locator('#printButton').click();
    await expect(page.locator('#previewOverlay')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`preview-${theme}.png`) });
    await page.locator('#previewOverlay').getByRole('button', { name: /Vorgänge/ }).click();
    await expect(page.locator('#caseDashboard')).toBeVisible();
    expect(external).toEqual([]);
  });
}

for (const logo of [false, true]) {
  test(`Internal DOCX and PDF downloads and long evidence names; logo=${logo}`, async ({ page }, testInfo) => {
    await ready(page);
    page.on('dialog', dialog => dialog.accept());
    if (logo) {
      await openSyntheticOsint(page, null, { logo: true });
    } else {
      const item = { ...synthetic, modules: [{ id: 'long-evidence', type: 'freeText', autoText: false,
        narrative: 'Eine ausschließlich künstliche Feststellung für den Exporttest. '.repeat(15),
        values: { heading: 'Exportprüfung ÄÖÜ', text: 'Künstliche Prüfnotiz.', includeInReport: true }, images: [],
        attachments: [{ id: 'a', name: `${'Langer-Belegname-'.repeat(18)}.txt`, type: 'text/plain', dataUrl: 'data:text/plain;base64,UUE=' }],
      }] };
      await page.locator('#projectFileInput').setInputFiles({ name: 'export.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(item)) });
      await expect(page.locator('.case-card')).toHaveCount(1, { timeout: 15_000 });
      await page.locator('[data-open-case]').click();
    }
    await page.locator('#printButton').click();
    await expect(page.locator('#previewContent img.report-logo')).toHaveCount(logo ? 1 : 0);
    await expect(page.locator('#previewOverlay').getByRole('button', { name: /Pages/i })).toHaveCount(0);
    for (const [button, extension, magic] of [['wordExportButton', 'word.docx', 'PK'], ['systemPrintButton', 'report.pdf', '%PDF']]) {
      const download = page.waitForEvent('download');
      if (button === 'wordExportButton') await page.evaluate(() => window.eval('exportDocxReport()')); else await page.locator(`#${button}`).click();
      const result = await download;
      const target = testInfo.outputPath(extension);
      await result.saveAs(target);
      const bytes = await fs.readFile(target);
      expect(bytes.subarray(0, magic.length).toString()).toBe(magic);
      expect(bytes.length).toBeGreaterThan(1000);
    }
  });
}
