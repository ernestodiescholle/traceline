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
