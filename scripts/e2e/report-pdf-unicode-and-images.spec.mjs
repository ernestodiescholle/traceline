// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';
import { sectionTool } from './live-report-helpers.mjs';

test('PDF export succeeds with Arabic, Hebrew, CJK and Emoji while keeping German vector text searchable', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const mail = data.modules.find((m) => m.id === 'syn-email');
    mail.values.includeInReport = true;
    mail.narrative = 'Profilname „محمد علي“ (مرحبا بالعالم) sowie שלום, 测试账户 und Symbol 🔍 wurden dokumentiert. Die reguläre deutsche Feststellung bleibt durchsuchbar.';
    mail.autoText = false;
  });

  await page.locator('[data-work-view="report"]').click();
  await expect(page.locator('#previewOverlay')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('[data-live-id=syn-email]')).toContainText('محمد علي');

  const result = await page.evaluate(async () => {
    const paper = document.querySelector('#previewContent');
    const blob = await window.ReportPdf.create(paper, window.eval('REPORT_LAYOUT'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const size = bytes.length;
    const header = String.fromCharCode(...bytes.slice(0, 5));
    const pdfjs = await window.eval('loadPdfJs()');
    const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
    let extracted = '';
    for (let p = 1; p <= doc.numPages; p++) {
      const pg = await doc.getPage(p);
      const tc = await pg.getTextContent();
      extracted += ' ' + tc.items.map((it) => it.str).join(' ');
    }
    return { header, size, numPages: doc.numPages, extracted };
  });

  expect(result.header).toBe('%PDF-');
  expect(result.size).toBeGreaterThan(5000);
  expect(result.numPages).toBeGreaterThanOrEqual(1);
  // German vector text stays searchable in PDF (no whole-page rasterization).
  expect(result.extracted).toContain('Rechercheergebnisse');
  expect(result.extracted).toContain('durchsuchbar');
});

test('manual image upload in report: entity saves to evidence, document-only block stays off canvas and is marked in gallery', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const mail = data.modules.find((m) => m.id === 'syn-email');
    mail.values.includeInReport = true;
    mail.narrative = 'E-Mail-Abschnitt für Bildtest.';
    mail.autoText = false;
    data.modules.push({
      id: 'doc-free-1',
      type: 'freeText',
      autoText: false,
      narrative: 'Freier Berichtsabschnitt ohne Entitätsbezug.',
      values: {
        documentOnly: true,
        documentKind: 'plain',
        includeInReport: true,
        text: 'Freier Berichtsabschnitt ohne Entitätsbezug.',
        heading: 'Zwischenbemerkung',
        reportHeading: 'Zwischenbemerkung',
        narrativeProvider: 'manual',
      },
      images: [],
      attachments: [],
    });
  });

  // Open single-monitor live report editor
  await page.locator('[data-work-view="report"]').click();
  await expect(page.locator('#previewOverlay')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('[data-live-id=syn-email]')).toBeVisible();
  await expect(page.locator('[data-live-id=doc-free-1]')).toBeVisible();

  // 1. Add image to entity syn-email directly from report section toolbar
  const chooser1 = page.waitForEvent('filechooser');
  await sectionTool(page, 'syn-email', 'Bild hinzufügen');
  await (await chooser1).setFiles('assets/qa.png');
  await expect(page.locator('[data-live-id=syn-email] figure')).toHaveCount(1, { timeout: 5000 });

  // 2. Add image to document-only free text block directly from report section toolbar
  await page.locator('[data-live-id=doc-free-1]').scrollIntoViewIfNeeded();
  const chooser2 = page.waitForEvent('filechooser');
  await sectionTool(page, 'doc-free-1', 'Bild hinzufügen');
  await (await chooser2).setFiles('assets/qa.png');
  await expect(page.locator('[data-live-id=doc-free-1] figure')).toHaveCount(1, { timeout: 5000 });

  // Verify PDF export succeeds with both added images
  const pdfOk = await page.evaluate(async () => {
    const blob = await window.ReportPdf.create(document.querySelector('#previewContent'), window.eval('REPORT_LAYOUT'));
    return blob.size > 5000;
  });
  expect(pdfOk).toBe(true);

  // Close report back to canvas
  await page.locator('#closePreviewButton').click();
  await expect(page.locator('#previewOverlay')).toBeHidden();

  // Verify entity syn-email has the image stored under Belege & visible in Inspector
  const state = await page.evaluate(() => window.eval(`({
    emailImages: project.modules.find(m => m.id === 'syn-email').images.length,
    emailHasSha: Boolean(project.modules.find(m => m.id === 'syn-email').images[0]?.sha256),
    docImages: project.modules.find(m => m.id === 'doc-free-1').images.length,
    docOnCanvas: Boolean(document.querySelector('[data-graph-node="doc-free-1"]')),
  })`));
  expect(state.emailImages).toBe(1);
  expect(state.emailHasSha).toBe(true);
  expect(state.docImages).toBe(1);
  expect(state.docOnCanvas).toBe(false);

  // Open Beleggalerie and verify document-only image is clearly marked "Nur Bericht"
  await page.evaluate(() => window.eval('openEvidenceGallery()'));
  await expect(page.locator('#evidenceGalleryOverlay')).toBeVisible();
  const reportOnlyTile = page.locator('#evidenceGalleryList [data-evidence-report-only="true"]');
  await expect(reportOnlyTile).toHaveCount(1);
  await expect(reportOnlyTile).toContainText('Nur Bericht');
  await expect(reportOnlyTile).toContainText('Zum Absatz');
  await reportOnlyTile.locator('[data-evidence-details]').click();
  await expect(page.locator('#evidenceGalleryDetail')).toContainText('Berichtsabschnitt (nur im Bericht, nicht im Canvas)');
});

test('dual-monitor: adding images in report window syncs entity & report-only images cleanly to host', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const mail = data.modules.find((m) => m.id === 'syn-email');
    mail.values.includeInReport = true;
    mail.narrative = 'E-Mail-Abschnitt im Dual-Monitor-Modus.';
    mail.autoText = false;
    data.modules.push({
      id: 'doc-free-dual',
      type: 'freeText',
      autoText: false,
      narrative: 'Freier Abschnitt im Dual-Monitor-Modus.',
      values: {
        documentOnly: true,
        documentKind: 'plain',
        includeInReport: true,
        text: 'Freier Abschnitt im Dual-Monitor-Modus.',
        heading: 'Dual-Abschnitt',
        reportHeading: 'Dual-Abschnitt',
        narrativeProvider: 'manual',
      },
      images: [],
      attachments: [],
    });
  });

  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=doc-free-dual]')).toBeVisible({ timeout: 10000 });

  // Add image to entity in separate report window
  const c1 = report.waitForEvent('filechooser');
  await sectionTool(report, 'syn-email', 'Bild hinzufügen');
  await (await c1).setFiles('assets/qa.png');
  await expect(report.locator('[data-live-id=syn-email] figure')).toHaveCount(1, { timeout: 5000 });

  // Add image to document-only block in separate report window
  const c2 = report.waitForEvent('filechooser');
  await sectionTool(report, 'doc-free-dual', 'Bild hinzufügen');
  await (await c2).setFiles('assets/qa.png');
  await expect(report.locator('[data-live-id=doc-free-dual] figure')).toHaveCount(1, { timeout: 5000 });

  // Verify host received both images with dataUrl & sha256, and document-only block is NOT on canvas
  await expect.poll(() => page.evaluate(() => window.eval(`({
    emailImgs: project.modules.find(m => m.id === 'syn-email').images.length,
    emailData: Boolean(project.modules.find(m => m.id === 'syn-email').images[0]?.dataUrl),
    docImgs: project.modules.find(m => m.id === 'doc-free-dual').images.length,
    docData: Boolean(project.modules.find(m => m.id === 'doc-free-dual').images[0]?.dataUrl),
    docOnCanvas: Boolean(document.querySelector('[data-graph-node="doc-free-dual"]')),
  })`))).toEqual({ emailImgs: 1, emailData: true, docImgs: 1, docData: true, docOnCanvas: false });

  // Open Beleggalerie on host -> verify report-only badge is shown
  await page.evaluate(() => window.eval('openEvidenceGallery()'));
  await expect(page.locator('#evidenceGalleryList [data-evidence-report-only="true"]')).toHaveCount(1);
  await expect(page.locator('#evidenceGalleryList [data-evidence-report-only="true"]')).toContainText('Nur Bericht');

  const closedPromise = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closedPromise;
});

test('v314 P1 regression: concurrent typing while image RPC is in flight survives close and reload', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const mail = data.modules.find((m) => m.id === 'syn-email');
    mail.values.includeInReport = true;
    mail.narrative = 'E-Mail-Abschnitt im Dual-Monitor-Modus.';
    mail.autoText = false;
    data.modules.push({
      id: 'doc-free-dual',
      type: 'freeText',
      autoText: false,
      narrative: 'Freier Abschnitt im Dual-Monitor-Modus.',
      values: {
        documentOnly: true,
        documentKind: 'plain',
        includeInReport: true,
        text: 'Freier Abschnitt im Dual-Monitor-Modus.',
        heading: 'Dual-Abschnitt',
        reportHeading: 'Dual-Abschnitt',
        narrativeProvider: 'manual',
      },
      images: [],
      attachments: [],
    });
  });

  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=doc-free-dual]')).toBeVisible({ timeout: 10000 });

  // Hold back outgoing rpc-result with added > 0 on the host
  await page.evaluate(() => {
    const orig = BroadcastChannel.prototype.postMessage;
    window.__origPost314 = orig;
    window.__heldImageReply = null;
    BroadcastChannel.prototype.postMessage = function(msg) {
      if (msg?.type === 'rpc-result' && msg?.added > 0 && !window.__heldImageReply) {
        window.__heldImageReply = { ctx: this, msg };
        return;
      }
      return orig.call(this, msg);
    };
  });

  const c1 = report.waitForEvent('filechooser');
  await sectionTool(report, 'doc-free-dual', 'Bild hinzufügen');
  await (await c1).setFiles('assets/qa.png');
  await expect.poll(() => page.evaluate(() => Boolean(window.__heldImageReply)), { timeout: 5000 }).toBe(true);

  // Type into syn-email and release image RPC reply before the 80ms debounce timer fires
  await report.evaluate(() => {
    const field = document.querySelector('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
    field.textContent = 'Text nach Bild';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
  await page.evaluate(() => {
    const { ctx, msg } = window.__heldImageReply;
    BroadcastChannel.prototype.postMessage = window.__origPost314;
    window.__origPost314.call(ctx, msg);
  });

  // Close report cleanly and verify both image AND text persist across full reload
  const closedPromise = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closedPromise;

  await expect.poll(() => page.evaluate(() => window.eval("project.modules.find(m => m.id === 'syn-email').narrative")), { timeout: 5000 }).toBe('Text nach Bild');
  await page.reload();
  await page.waitForFunction(() => Boolean(window.eval("typeof caseStore !== 'undefined' && Array.isArray(caseStore?.cases) && caseStore.cases.some(c => c.id === 'syn-osint')")), { timeout: 10000 });
  await page.evaluate(() => window.eval("openCase('syn-osint')"));
  await expect(page.locator('#caseWorkarea')).toBeVisible({ timeout: 10000 });
  const persisted = await page.evaluate(() => window.eval(`({
    text: project.modules.find(m => m.id === 'syn-email')?.narrative,
    imgCount: project.modules.find(m => m.id === 'doc-free-dual')?.images?.length,
  })`));
  expect(persisted).toEqual({ text: 'Text nach Bild', imgCount: 1 });
});

test('v314 P2 regression: canceling close recovery dialog on save failure keeps report window open', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const mail = data.modules.find((m) => m.id === 'syn-email');
    mail.values.includeInReport = true;
    mail.narrative = 'Ausgangstext.';
    mail.autoText = false;
  });

  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=syn-email]')).toBeVisible({ timeout: 10000 });

  // Simulate saveDraft failure on host
  await page.evaluate(() => {
    window.__origSaveDraft314 = window.eval('saveDraft');
    window.eval('saveDraft = async () => false;');
  });

  await report.locator('#closePreviewButton').click();
  const dialog = page.locator('#dualFlushDialog');
  await expect(dialog).toBeVisible({ timeout: 5000 });
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toBeHidden();

  // Wait well beyond the 1.5s fallback timer -> report window MUST remain open and usable!
  await page.waitForTimeout(2200);
  expect(report.isClosed()).toBe(false);
  expect(await report.evaluate(() => Boolean(document.querySelector('#previewOverlay')?.inert))).toBe(false);

  // Restore saveDraft and close cleanly
  await page.evaluate(() => { window.eval('saveDraft = window.__origSaveDraft314;'); });
  const closedPromise = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closedPromise;
});

test('v314 P2 regression: explicit dir="rtl" Arabic paragraph renders visible pixels in PDF', async ({ page }) => {
  await openSyntheticOsint(page);
  await page.locator('[data-work-view="report"]').click();
  await expect(page.locator('#previewOverlay')).toBeVisible({ timeout: 10000 });

  const inkPixels = await page.evaluate(async () => {
    const src = document.createElement('article');
    src.className = 'preview-paper';
    src.innerHTML = `
      <section class="report-section">
        <p>RTL-Test</p>
        <p dir="rtl" style="font-size:16px;margin:12px 0;">سلام عليكم ورحمة الله وبركاته</p>
        <p>Ende</p>
      </section>`;
    const blob = await window.ReportPdf.create(src, window.eval('REPORT_LAYOUT'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const pdfjs = await window.eval('loadPdfJs()');
    const doc = await pdfjs.getDocument({ data: bytes }).promise;
    const pg = await doc.getPage(1);
    const vp = pg.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    const ctx = canvas.getContext('2d');
    await pg.render({ canvasContext: ctx, viewport: vp }).promise;
    // Locate vertical band between "RTL-Test" and "Ende" using PDF text items
    const tc = await pg.getTextContent();
    const topItem = tc.items.find((i) => i.str.includes('RTL-Test'));
    const botItem = tc.items.find((i) => i.str.includes('Ende'));
    if (!topItem || !botItem) return -1;
    const yTop = Math.floor((vp.height / 2 - topItem.transform[5]) * 2) + 6;
    const yBot = Math.ceil((vp.height / 2 - botItem.transform[5]) * 2) - 18;
    const h = Math.max(1, yBot - yTop);
    const imgData = ctx.getImageData(0, yTop, canvas.width, h).data;
    let dark = 0;
    for (let i = 0; i < imgData.length; i += 4) {
      if (imgData[i] < 200 || imgData[i + 1] < 200 || imgData[i + 2] < 200) dark++;
    }
    return dark;
  });

  expect(inkPixels).toBeGreaterThan(200);
});
