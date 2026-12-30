// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { readFile } from 'node:fs/promises';
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';
import { openTools, sectionTool } from './live-report-helpers.mjs';

test('bidirectional live sync via real UI: 3-screenshot workflow, sources, details->canvas, editorial separation and sync-off', async ({ page }) => {
  const dataUrl = `data:image/png;base64,${(await readFile('assets/qa.png')).toString('base64')}`;
  await openSyntheticOsint(page, (data) => {
    const offer = data.modules.find((m) => m.id === 'syn-offer');
    offer.values.reportColumns = 2;
    offer.images = [1, 2, 3].map((n) => ({
      id: `shot-${n}`,
      name: `shot-${n}.png`,
      type: 'image/png',
      size: 100 + n,
      sha256: `sha-shot-${n}`,
      dataUrl,
      caption: `Screenshot ${n}`,
      includeInReport: true,
      ...(n === 2 ? { printScale: 60 } : {}),
    }));
    const mail = data.modules.find((m) => m.id === 'syn-email');
    mail.values.includeInReport = true;
    mail.values.email = 'alpha@example.org';
    mail.values.source = '';
    mail.narrative = 'Manueller Ausgangstext zur E-Mail.';
    mail.autoText = false;
  });

  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=syn-offer] figure')).toHaveCount(3, { timeout: 10000 });

  // Disable Selection Sync and verify Data Sync STILL works in both directions.
  await report.locator('#dualSelectionSync').uncheck();
  await expect(report.locator('#dualSelectionSync')).not.toBeChecked();

  // Focus & type in syn-email in Report while toggling screenshot #2 in Canvas UI!
  const mailField = report.locator('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
  await mailField.click();
  await page.locator('[data-graph-node="syn-offer"]').click();
  await page.locator('#toggleInspectorPanelButton').click();
  await page.locator('#inspector [data-inspector-tab="evidence"]').click();
  const shot2Checkbox = page.locator('#inspector [data-evidence-report="shot-2"]');
  await expect(shot2Checkbox).toBeChecked();
  await shot2Checkbox.uncheck();

  // Screenshot #2 disappears immediately in Report while active paragraph stays focused!
  await expect(report.locator('[data-live-id=syn-offer] figure')).toHaveCount(2, { timeout: 10000 });
  await expect(mailField).toBeFocused();

  // Re-enable screenshot #2 in Canvas UI -> reappears with preserved 60% printScale!
  await shot2Checkbox.check();
  await expect(report.locator('[data-live-id=syn-offer] figure')).toHaveCount(3, { timeout: 10000 });
  await expect(report.locator('[data-live-id=syn-offer] figure img').nth(1)).toHaveAttribute('style', /width:\s*60%/);

  // Source UI workflow in Canvas -> Report: enter, hide, re-show, clear.
  await page.locator('[data-graph-node="syn-email"]').click();
  await page.locator('#inspector [data-inspector-tab="data"]').click();
  const canvasSourceInput = page.locator('#inspector [data-field="source"]').first();
  await canvasSourceInput.fill('Verzeichnis QA');
  await expect(report.locator('[data-live-id=syn-email]')).toContainText('Verzeichnis QA', { timeout: 10000 });
  const canvasSourceToggle = page.locator('#inspector #includeSourceCheckbox');
  await canvasSourceToggle.uncheck();
  await expect(report.locator('[data-live-id=syn-email] .source-line')).toHaveCount(0);
  await expect(canvasSourceInput).toHaveValue('Verzeichnis QA');
  await canvasSourceToggle.check();
  await canvasSourceInput.fill('');
  await expect(report.locator('[data-live-id=syn-email] .source-line')).toHaveCount(0);

  // Reverse direction (Report Details -> Canvas): edit email via Report Details side panel.
  const offerPosBefore = await page.evaluate(() => window.eval("JSON.stringify(project.canvas.positions['syn-offer'])"));
  const mailBlock = report.locator('[data-live-id=syn-email]');
  await mailBlock.locator('h3').click();
  await openTools(mailBlock);
  await mailBlock.getByTitle('Details öffnen').click();
  const reportEmailInput = report.locator('#inspector [data-field="email"]').first();
  await reportEmailInput.fill('beta@example.org');
  await reportEmailInput.blur();
  await expect(page.locator('[data-graph-node="syn-email"]')).toContainText('beta@example.org', { timeout: 10000 });

  // Editorial separation: editing report prose does NOT alter canvas research facts or canvas positions.
  await mailField.fill('Rein redaktionelle Umformulierung.');
  await mailField.blur();
  await expect.poll(() => page.evaluate(() => window.eval("project.modules.find(m=>m.id==='syn-email').narrative"))).toBe('Rein redaktionelle Umformulierung.');
  expect(await page.evaluate(() => window.eval("project.modules.find(m=>m.id==='syn-email').values.email"))).toBe('beta@example.org');
  expect(await page.evaluate(() => window.eval("JSON.stringify(project.canvas.positions['syn-offer'])"))).toBe(offerPosBefore);

  await report.close();
});

test('large synthetic case (100 entities, 40 images) syncs fast without binary re-transfer on text edits', async ({ page }) => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
  await openSyntheticOsint(page, (data) => {
    const base = data.modules[0];
    data.modules = Array.from({ length: 100 }, (_, i) => ({
      id: `ent-${i + 1}`,
      type: 'email',
      autoText: false,
      narrative: `Synthetischer Abschnitt ${i + 1} mit sachlichem Befund.`,
      values: {
        email: `probe-${i + 1}@example.org`,
        source: i % 3 === 0 ? `Quelle ${i + 1}` : '',
        includeInReport: true,
        attributionStatus: 'existenceOnly',
        derivedFromId: 'case-information-root',
        relationType: 'derived',
        relationBasis: [],
        includeAccessed: false,
      },
      images: i < 40 ? [{
        id: `img-${i + 1}`,
        name: `img-${i + 1}.png`,
        type: 'image/png',
        size: 68,
        sha256: `sha-perf-${i + 1}`,
        dataUrl: png,
        caption: `Beleg ${i + 1}`,
        includeInReport: true,
      }] : [],
      attachments: [],
    }));
    data.canvas.positions = Object.fromEntries(data.modules.map((m, i) => [m.id, { x: (i % 10) * 320, y: Math.floor(i / 10) * 180 }]));
    data.canvas.connections = [];
  });

  const t0 = Date.now();
  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=ent-100]')).toBeVisible({ timeout: 20000 });
  const openMs = Date.now() - t0;

  // Instrument getAsset RPC count after initial hydration.
  await report.evaluate(() => {
    window.__getAssetAfterLoad = 0;
    const orig = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function(msg) {
      if (msg?.type === 'rpc' && msg?.method === 'getAsset') window.__getAssetAfterLoad++;
      return orig.call(this, msg);
    };
  });

  // Edit entity #50 in Canvas -> verify fast live update in Report with ZERO binary transfers!
  const tEdit = Date.now();
  await page.evaluate(() => window.eval("const m=project.modules.find(x=>x.id==='ent-50'); m.narrative='Aktualisierter Befund 50.'; scheduleSave();"));
  await expect(report.locator('[data-live-id=ent-50]')).toContainText('Aktualisierter Befund 50.', { timeout: 10000 });
  const syncMs = Date.now() - tEdit;
  const assetTransfers = await report.evaluate(() => window.__getAssetAfterLoad);

  console.log(`PERF_100_ENTITIES: openMs=${openMs}, textSyncMs=${syncMs}, assetTransfersOnTextEdit=${assetTransfers}`);
  expect(assetTransfers).toBe(0);
  expect(syncMs).toBeLessThan(3000);

  await report.close();
});

test('v311 Codex counter-probes: P1-1 last-edit race, P1-2 workspace switch, P2-1 delayed image clear, P2-2 active-paragraph image update', async ({ page }) => {
  const pngA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
  const pngB = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await openSyntheticOsint(page, (data) => {
    const offer = data.modules.find((m) => m.id === 'syn-offer');
    offer.images = [1, 2, 3].map((n) => ({
      id: `p22-${n}`, name: `p22-${n}.png`, type: 'image/png', size: 68, sha256: `sha-p22-${n}`, dataUrl: pngA, caption: `Bild ${n}`, includeInReport: true,
    }));
    const mail = data.modules.find((m) => m.id === 'syn-email');
    mail.values.includeInReport = true;
    mail.narrative = 'Ausgangstext.';
    mail.autoText = false;
  });
  await page.evaluate((imgB) => window.eval(`(()=>{
    const copyB = JSON.parse(JSON.stringify(project));
    copyB.id = 'case-B-v311';
    copyB.case.subject = 'Fall B';
    copyB.modules.find(m=>m.id==='syn-offer').images = [{ id: 'p22-1', name: 'b.png', type: 'image/png', size: 70, sha256: 'sha-B-1', dataUrl: ${JSON.stringify(imgB)}, caption: 'Bild B', includeInReport: true }];
    caseStore.cases.push(copyB);
    profileStore.workspaces = [...(profileStore.workspaces || []), { id: 'team-b', name: 'Team B', kind: 'person', color: '#2b6cb0' }];
    const wsCopy = JSON.parse(JSON.stringify(project));
    wsCopy.id = 'case-team-b';
    wsCopy.workspaceId = 'team-b';
    wsCopy.case.subject = 'Team B Fall';
    wsCopy.modules.find(m=>m.id==='syn-email').narrative = 'Text aus Team B.';
    caseStore.cases.push(wsCopy);
    writeCaseStore();
  })()`), pngB);

  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=syn-offer] figure')).toHaveCount(3, { timeout: 10000 });

  // --- P2-2: Image in the CURRENTLY EDITED paragraph updates live WITHOUT losing focus ---
  await report.locator('#dualSelectionSync').uncheck();
  const offerField = report.locator('[data-live-id=syn-offer] [data-edit-label="Absatz bearbeiten"]');
  await offerField.click();
  await page.locator('[data-graph-node="syn-offer"]').click();
  await page.locator('#toggleInspectorPanelButton').click();
  await page.locator('#inspector [data-inspector-tab="evidence"]').click();
  await page.locator('#inspector [data-evidence-report="p22-2"]').uncheck();
  await expect(report.locator('[data-live-id=syn-offer] figure')).toHaveCount(2, { timeout: 5000 });
  await expect(offerField).toBeFocused();

  // --- P1-1: Hold back outgoing flushed, dispatch synthetic edit right before releasing flushed ---
  await report.evaluate(() => {
    const orig = BroadcastChannel.prototype.postMessage;
    window.__origPost311 = orig;
    window.__heldFlushed = null;
    BroadcastChannel.prototype.postMessage = function(msg) {
      if (msg?.type === 'flushed' && !window.__p11Triggered) {
        window.__p11Triggered = true;
        window.__heldFlushed = { ctx: this, msg };
        return;
      }
      return orig.call(this, msg);
    };
  });
  const switchPromise = page.evaluate(() => window.eval("openCase('case-B-v311')"));
  await expect.poll(() => report.evaluate(() => Boolean(window.__heldFlushed))).toBe(true);
  await report.evaluate(() => {
    const field = document.querySelector('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
    field.textContent = 'Letzte Eingabe';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const { ctx, msg } = window.__heldFlushed;
    window.__origPost311.call(ctx, msg);
  });
  expect(await switchPromise).toBe(true);
  expect(await page.evaluate(() => window.eval("caseStore.cases.find(c=>c.id==='syn-osint').modules.find(m=>m.id==='syn-email').narrative"))).toBe('Letzte Eingabe');
  await expect(report.locator('[data-live-id=syn-offer] figure img').first()).toHaveAttribute('src', pngB, { timeout: 10000 });

  // --- P2-1: Delay binary rpc-result when switching back to syn-osint; Case B's image MUST disappear immediately ---
  await page.evaluate(() => {
    const orig = BroadcastChannel.prototype.postMessage;
    window.__origHostPost311 = orig;
    BroadcastChannel.prototype.postMessage = function(msg) {
      if (msg?.type === 'rpc-result' && msg?.dataUrl) {
        setTimeout(() => orig.call(this, msg), 900);
        return;
      }
      return orig.call(this, msg);
    };
  });
  await page.evaluate(() => window.eval("openCase('syn-osint')"));
  await report.waitForTimeout(200);
  const staleImgsDuringLoad = await report.evaluate((oldB) => [...document.querySelectorAll('#previewContent img')].filter((i) => i.src === oldB).length, pngB);
  expect(staleImgsDuringLoad).toBe(0);
  await expect(report.locator('[data-live-id=syn-offer] figure img').first()).toHaveAttribute('src', pngA, { timeout: 10000 });
  await page.evaluate(() => { BroadcastChannel.prototype.postMessage = window.__origHostPost311; });
  await report.evaluate(() => { BroadcastChannel.prototype.postMessage = window.__origPost311; });

  // --- P1-2: Workspace switch clears old report cleanly without crash/close ---
  expect(await page.evaluate(() => window.eval("chooseWorkspace('team-b')"))).toBe(true);
  await expect(report.locator('#previewContent')).toContainText('kein OSINT-Vorgang geöffnet', { timeout: 5000 });
  expect(report.isClosed()).toBe(false);
  expect(await report.evaluate(() => window.eval("project"))).toBeNull();
  await page.evaluate(() => window.eval("openCase('case-team-b')"));
  await expect(report.locator('[data-live-id=syn-email]')).toContainText('Text aus Team B.', { timeout: 10000 });

  await report.close();
});

test('v312: canvas & report details stay open, scroll stays anchored, and close button closes window', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    data.modules.push(
      { id: 'syn-p1', type: 'freeText', narrative: 'Langer Abschnitt 1.\n\n'.repeat(12), values: { includeInReport: true, heading: 'Abschnitt 1', reportHeading: 'Abschnitt 1', text: 'Langer Abschnitt 1.\n\n'.repeat(12), narrativeProvider: 'manual' }, images: [], attachments: [] },
      { id: 'syn-p2', type: 'freeText', narrative: 'Langer Abschnitt 2.\n\n'.repeat(12), values: { includeInReport: true, heading: 'Abschnitt 2', reportHeading: 'Abschnitt 2', text: 'Langer Abschnitt 2.\n\n'.repeat(12), narrativeProvider: 'manual' }, images: [], attachments: [] },
      { id: 'syn-acct', type: 'usernameEntity', narrative: 'Konto rubertus32.', values: { includeInReport: true, username: 'rubertus32', source: '' }, images: [], attachments: [] },
    );
  });
  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=syn-acct]')).toBeVisible({ timeout: 10000 });

  // 1. Canvas fullscreen Details open on "Bericht" tab -> editing "Text im Bericht" keeps Canvas Details open.
  await page.evaluate(() => {
    document.body.classList.add('canvas-fullscreen', 'canvas-details-open');
    window.eval("selectedModuleId = 'syn-acct'; inspectorTab = 'report'; renderInspector();");
  });
  const reportTextInput = page.locator('#module-narrative');
  await expect(reportTextInput).toBeVisible();
  await reportTextInput.click();
  await reportTextInput.fill('Konto rubertus32 live bearbeitet.');
  await expect(report.locator('[data-live-id=syn-acct]')).toContainText('Konto rubertus32 live bearbeitet.', { timeout: 5000 });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.body.classList.contains('canvas-details-open'))).toBe(true);
  await expect(reportTextInput).toBeFocused();

  // Exit fullscreen for clean second check.
  await page.evaluate(() => document.body.classList.remove('canvas-fullscreen', 'canvas-details-open'));

  // 2. Report Details side panel open while scrolled down -> editing keeps Details open & scroll anchored (even across ping/resync).
  await report.locator('[data-live-id=syn-acct]').scrollIntoViewIfNeeded();
  const scrollBefore = await report.evaluate(() => document.querySelector('#previewContent').parentElement.scrollTop);
  expect(scrollBefore).toBeGreaterThan(80);
  await sectionTool(report, 'syn-acct', 'Details öffnen');
  const tools = report.locator('#liveReportTools');
  await expect(tools).toBeVisible();
  const usernameInput = tools.locator('input[data-field="username"], #field-username').first();
  await expect(usernameInput).toBeVisible();
  await usernameInput.click();
  await usernameInput.fill('rubertus-neu');
  await expect(page.locator('[data-graph-node="syn-acct"]')).toContainText('rubertus-neu', { timeout: 5000 });

  // Simulate a stale-revision ping / resync snapshot arriving while editing in Report Details.
  await report.evaluate(() => {
    const ch = new URLSearchParams(location.search).get('channel');
    const bc = new BroadcastChannel('tl-report-' + ch);
    bc.postMessage({ type: 'ping', sessionId: ch, caseId: window.eval('project.id'), clientRevision: 0, inFlight: false });
    bc.close();
  });
  await report.waitForTimeout(400);
  await expect(tools).toBeVisible();
  await expect(usernameInput).toBeFocused();
  const scrollAfter = await report.evaluate(() => document.querySelector('#previewContent').parentElement.scrollTop);
  expect(scrollAfter).toBeGreaterThan(80);

  // 3. Clicking "Fenster schließen" flushes pending edit and actually closes the report window.
  await usernameInput.fill('rubertus-final');
  const closedPromise = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closedPromise;
  expect(report.isClosed()).toBe(true);
  await expect(page.locator('[data-graph-node="syn-acct"]')).toContainText('rubertus-final', { timeout: 5000 });
});

test('v315: long PDF export / native save dialog does not trigger connection-lost banner', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const mail = data.modules.find((m) => m.id === 'syn-email');
    mail.values.includeInReport = true;
    mail.narrative = 'Ausgangstext vor PDF-Export.';
    mail.autoText = false;
  });

  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=syn-email]')).toBeVisible({ timeout: 10000 });

  // Edit text in report right before triggering PDF export (must arrive on host before export runs).
  await report.evaluate(() => {
    const field = document.querySelector('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
    field.textContent = 'Aktualisierter Text für PDF-Export.';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });

  // Instrument host exportPdfReport to simulate a slow native save dialog / heavy PDF render
  // while blocking outgoing pong messages so we can verify pingTimer does NOT show a false disconnect banner.
  await page.evaluate(() => {
    const origPost = BroadcastChannel.prototype.postMessage;
    window.__origPost315 = origPost;
    window.__blockPong315 = true;
    window.__exportedNarrative315 = '';
    window.__releaseExport315 = null;
    BroadcastChannel.prototype.postMessage = function(msg) {
      if (window.__blockPong315 && msg?.type === 'pong') return;
      return origPost.call(this, msg);
    };
    window.__origExportPdf315 = window.eval('exportPdfReport');
    window.eval(`exportPdfReport = async function() {
      window.__exportedNarrative315 = project.modules.find(m => m.id === 'syn-email')?.narrative || '';
      await new Promise(resolve => { window.__releaseExport315 = resolve; setTimeout(resolve, 4000); });
      return { saved: true, path: '/tmp/synthetic.pdf' };
    };`);
  });

  // Advance report's Date.now() by +20s so the 3s pingTimer definitely sees >12s since lastPong!
  await report.evaluate(() => {
    const realNow = Date.now.bind(Date);
    window.__timeOffset315 = 0;
    window.__realDateNow315 = realNow;
    Date.now = () => realNow() + window.__timeOffset315;
  });

  await report.locator('#systemPrintButton').click();
  await expect(report.locator('#systemPrintButton')).toBeDisabled({ timeout: 5000 });
  await expect.poll(() => page.evaluate(() => window.__exportedNarrative315), { timeout: 5000 }).toBe('Aktualisierter Text für PDF-Export.');

  // Simulate > 20s passing while host export is busy and pong is blocked -> NO disconnect banner.
  await report.evaluate(() => { window.__timeOffset315 = 20000; });
  await page.waitForTimeout(3500);
  await expect(report.locator('#dualClientBanner')).toHaveCount(0);

  // Wait for export RPC to complete -> button re-enabled and no error banner.
  await expect(report.locator('#systemPrintButton')).toBeEnabled({ timeout: 8000 });
  await expect(report.locator('#dualClientBanner')).toHaveCount(0);

  // Verify host-initiated notifyHostBusy(true) also suppresses false disconnect banner while pong is blocked.
  await page.evaluate(() => {
    window.eval('DualReport.notifyHostBusy(true)');
  });
  await report.evaluate(() => { window.__timeOffset315 = 45000; });
  await page.waitForTimeout(3500);
  await expect(report.locator('#dualClientBanner')).toHaveCount(0);

  // Release host busy while pong is STILL blocked and >12s elapsed -> banner SHOULD appear on real outage.
  await page.evaluate(() => {
    window.eval('DualReport.notifyHostBusy(false)');
  });
  await report.evaluate(() => { window.__timeOffset315 = 70000; });
  await expect(report.locator('#dualClientBanner')).toContainText('Verbindung zum Hauptfenster unterbrochen', { timeout: 6000 });

  // Restore pong + clock -> banner clears cleanly!
  await page.evaluate(() => {
    window.__blockPong315 = false;
    BroadcastChannel.prototype.postMessage = window.__origPost315;
    window.eval('exportPdfReport = window.__origExportPdf315;');
  });
  await report.evaluate(() => {
    Date.now = window.__realDateNow315;
  });
  await expect(report.locator('#dualClientBanner')).toHaveCount(0, { timeout: 6000 });

  const closedPromise = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closedPromise;
});

test('v316 P1 regression: delayed sync (4.4s) waits for BRAVO in real PDF and aborts on persistent sync timeout/conflict', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const mail = data.modules.find((m) => m.id === 'syn-email');
    mail.values.includeInReport = true;
    mail.narrative = 'Initialer Text.';
    mail.autoText = false;
  });

  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=syn-email]')).toBeVisible({ timeout: 10000 });

  // Intercept first ack (delay 4400 ms) and capture the real PDF blob produced by ReportPdf.create.
  await page.evaluate(() => {
    const origPost = BroadcastChannel.prototype.postMessage;
    window.__origPost316 = origPost;
    window.__ackDelayed316 = false;
    window.__ackBlock316 = false;
    window.__heldAcks316 = [];
    window.__capturedPdfText316 = '';
    window.__capturedPdfDone316 = false;
    BroadcastChannel.prototype.postMessage = function(msg) {
      if (msg?.type === 'ack' && window.__ackBlock316) {
        window.__heldAcks316.push({ ctx: this, msg });
        return;
      }
      if (msg?.type === 'ack' && !window.__ackDelayed316) {
        window.__ackDelayed316 = true;
        setTimeout(() => origPost.call(this, msg), 4400);
        return;
      }
      return origPost.call(this, msg);
    };
    window.__origDownloadBlob316 = window.eval('downloadBlob');
    window.eval(`downloadBlob = function(blob) {
      (async () => {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const pdfjs = await loadPdfJs();
        const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
        let out = '';
        for (let p = 1; p <= doc.numPages; p++) {
          const pg = await doc.getPage(p);
          const tc = await pg.getTextContent();
          out += ' ' + tc.items.map(i => i.str).join(' ');
        }
        window.__capturedPdfText316 = out;
        window.__capturedPdfDone316 = true;
      })();
    };`);
  });

  // 1. Type ALPHA and wait until host has generated & delayed the first ack.
  await report.evaluate(() => {
    const field = document.querySelector('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
    field.textContent = 'Version ALPHA';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
  await expect.poll(() => page.evaluate(() => window.__ackDelayed316), { timeout: 5000 }).toBe(true);

  // 2. Type BRAVO and immediately click PDF export.
  await report.evaluate(() => {
    const field = document.querySelector('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
    field.textContent = 'Version BRAVO';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
  await report.locator('#systemPrintButton').click();

  // Wait for real PDF to be generated & parsed.
  await expect.poll(() => page.evaluate(() => window.__capturedPdfDone316), { timeout: 20000 }).toBe(true);
  const pdfText = await page.evaluate(() => window.__capturedPdfText316);
  expect(pdfText).toContain('Version BRAVO');
  expect(pdfText).not.toContain('Version ALPHA');
  await expect(report.locator('#systemPrintButton')).toBeEnabled({ timeout: 5000 });

  // 3. Block acks persistently, type CHARLIE, and verify export aborts without calling host exportPdfReport.
  await page.evaluate(() => {
    window.__ackBlock316 = true;
    window.__exportCalls316 = 0;
    window.__origExportPdf316 = window.eval('exportPdfReport');
    window.eval(`exportPdfReport = async function() { window.__exportCalls316++; return { saved: true }; };`);
  });
  await report.evaluate(() => {
    const field = document.querySelector('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
    field.textContent = 'Version CHARLIE';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
  const rpcErr = await report.evaluate(async () => {
    try {
      await DualReport.rpc('exportPdf', { caseId: project.id, syncTimeoutMs: 400 });
      return '';
    } catch (e) {
      return e.message || String(e);
    }
  });
  expect(rpcErr).toContain('Export angehalten');
  expect(await page.evaluate(() => window.__exportCalls316)).toBe(0);
  await expect(report.locator('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]')).toContainText('Version CHARLIE');

  // Restore host hooks, deliver held acks, and verify clean close with CHARLIE saved.
  await page.evaluate(() => {
    window.__ackBlock316 = false;
    BroadcastChannel.prototype.postMessage = window.__origPost316;
    for (const item of window.__heldAcks316) {
      window.__origPost316.call(item.ctx, item.msg);
    }
    window.__heldAcks316 = [];
    window.eval('downloadBlob = window.__origDownloadBlob316; exportPdfReport = window.__origExportPdf316;');
  });
  const closedPromise = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closedPromise;
  expect(await page.evaluate(() => window.eval("project.modules.find(m => m.id === 'syn-email')?.narrative"))).toBe('Version CHARLIE');
});

test('v316 P2 regression: silent host outage during host-busy shows neutral warning after grace period', async ({ page }) => {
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

  await report.evaluate(() => {
    const realNow = Date.now.bind(Date);
    window.__timeOffset316 = 0;
    window.__realDateNow316 = realNow;
    Date.now = () => realNow() + window.__timeOffset316;
  });

  // Host marks itself busy, then goes completely silent (no host-closing, no busy=false).
  await page.evaluate(() => {
    window.eval('DualReport.notifyHostBusy(true)');
    const origPost = BroadcastChannel.prototype.postMessage;
    window.__origPostBusy316 = origPost;
    window.__blockAllHost316 = true;
    BroadcastChannel.prototype.postMessage = function(msg) {
      if (window.__blockAllHost316) return;
      return origPost.call(this, msg);
    };
  });

  // Short silence (+20s) during busy dialog -> NO warning.
  await report.evaluate(() => { window.__timeOffset316 = 20000; });
  await page.waitForTimeout(3500);
  await expect(report.locator('#dualClientBanner')).toHaveCount(0);

  // Prolonged silence (+30 min) -> neutral warning preserving draft.
  await report.evaluate(() => { window.__timeOffset316 = 1800000; });
  const banner = report.locator('#dualClientBanner');
  await expect(banner).toContainText('Hauptfenster antwortet derzeit nicht', { timeout: 6000 });
  await expect(banner).toContainText('Entwurf bleibt erhalten');
  expect(await banner.evaluate((el) => el.classList.contains('error'))).toBe(false);

  // Restore host communication and clock -> banner clears cleanly.
  await page.evaluate(() => {
    window.__blockAllHost316 = false;
    BroadcastChannel.prototype.postMessage = window.__origPostBusy316;
    window.eval('DualReport.notifyHostBusy(false)');
  });
  await report.evaluate(() => {
    Date.now = window.__realDateNow316;
  });
  await expect(report.locator('#dualClientBanner')).toHaveCount(0, { timeout: 6000 });

  const closedPromise = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closedPromise;
});

test('v317: a report that never starts cannot block shutdown or a new attempt', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const mail = data.modules.find((m) => m.id === 'syn-email');
    mail.values.includeInReport = true;
    mail.narrative = 'Ausgangstext im Canvas.';
    mail.autoText = false;
  });
  await page.evaluate(() => {
    const open = window.open.bind(window);
    window.open = () => {
      window.open = open;
      return open('about:blank', '_blank');
    };
  });
  const blank = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const stalled = await blank;

  // Pending Canvas edit made while the unconnected popup is open MUST be saved via saveDraft().
  await page.evaluate(() => {
    window.eval("project.modules.find(m => m.id === 'syn-email').values.source = 'Canvas-Quelle-v317'; scheduleSave();");
  });
  expect(await page.evaluate(() => DualReport.ensureSynced('TraceLine beenden', {
    timeoutMs: 200, interactive: false, keepLocked: true,
  }))).toBe(true);
  await expect.poll(() => stalled.isClosed()).toBe(true);
  expect(await page.evaluate(() => DualReport.isHostOpen())).toBe(false);
  const savedSource = await page.evaluate(() => window.eval(`({
    timerActive: Boolean(saveTimer),
    persisted: JSON.parse(localStorage.getItem(CASE_STORE_KEY) || '{}').cases?.find(c => c.id === project.id)?.modules?.find(m => m.id === 'syn-email')?.values?.source,
  })`));
  expect(savedSource).toEqual({ timerActive: false, persisted: 'Canvas-Quelle-v317' });

  // If saveDraft() fails on an unconnected report window, ensureSynced() MUST return false.
  await page.evaluate(() => {
    const open = window.open.bind(window);
    window.open = () => {
      window.open = open;
      return open('about:blank', '_blank');
    };
    window.__origSaveDraft317 = window.eval('saveDraft');
    window.eval('saveDraft = async () => false;');
  });
  const blank2 = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const stalled2 = await blank2;
  expect(await page.evaluate(() => DualReport.ensureSynced('TraceLine beenden', {
    timeoutMs: 200, interactive: false, keepLocked: true,
  }))).toBe(false);
  await expect.poll(() => stalled2.isClosed()).toBe(true);
  await page.evaluate(() => { window.eval('saveDraft = window.__origSaveDraft317;'); });

  // A genuinely connected report with an edit that drops flushed MUST still protect data and return false.
  const retry = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await retry;
  await expect(report.locator('[data-live-id=syn-email]')).toBeVisible();
  await report.evaluate(() => {
    const field = document.querySelector('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
    field.textContent = 'Ungesicherter Berichtstext';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const post = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function (msg) {
      if (msg.type !== 'flushed') return post.call(this, msg);
    };
  });
  expect(await page.evaluate(() => DualReport.ensureSynced('TraceLine beenden', {
    timeoutMs: 300, interactive: false,
  }))).toBe(false);
  expect(report.isClosed()).toBe(false);
  await expect(report.locator('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]')).toContainText('Ungesicherter Berichtstext');
});

test('v318: section-menu stays above hovered next section and canvas narrative edit syncs live while report is unfocused', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const mail = data.modules.find((m) => m.id === 'syn-email');
    mail.values.includeInReport = true;
    mail.narrative = 'Ausgangstext für Simultan-Sync.';
    mail.autoText = false;
  });

  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=syn-offer]')).toBeVisible({ timeout: 10000 });
  await expect(report.locator('[data-live-id=syn-email]')).toBeVisible();

  // 1. Open "Mehr ▾" menu on syn-offer, keep viewport steady, hover the next section (syn-email), verify menu stays on top.
  const offerBlock = report.locator('[data-live-id=syn-offer]');
  await offerBlock.scrollIntoViewIfNeeded();
  await offerBlock.locator('[data-edit-label="Absatz bearbeiten"]').click();
  const handle = offerBlock.locator('.section-handle');
  if (await handle.isVisible()) await handle.click();
  await offerBlock.getByText('Mehr ▾').click();
  const menu = offerBlock.locator('.section-menu');
  await expect(menu).toBeVisible();
  const menuTarget = await menu.evaluate((menuEl) => {
    const target = [...menuEl.querySelectorAll('button')].at(-1);
    const r = target.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, articleZ: getComputedStyle(menuEl.closest('article')).zIndex };
  });
  expect(Number(menuTarget.articleZ)).toBeGreaterThan(9);
  // Move pointer directly over the next section's exposed area (no scroll!) so :hover activates on syn-email.
  const emailBox = await report.locator('[data-live-id=syn-email]').boundingBox();
  if (emailBox) await report.mouse.move(emailBox.x + 20, Math.min(980, emailBox.y + 10));
  const hitInsideMenu = await report.evaluate(({ x, y }) => {
    const menuEl = document.querySelector('[data-live-id=syn-offer] .section-menu');
    const hit = document.elementFromPoint(x, y);
    return Boolean(menuEl && !menuEl.hidden && hit && menuEl.contains(hit));
  }, menuTarget);
  expect(hitInsideMenu).toBe(true);
  await report.keyboard.press('Escape');

  // 2. Simultaneous Canvas -> Report narrative sync when Report still has activeElement but lost window focus.
  const reportField = report.locator('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
  await reportField.click();
  await expect(reportField).toBeFocused();
  await report.evaluate(() => {
    window.__origHasFocus318 = document.hasFocus.bind(document);
    document.hasFocus = () => false;
  });

  await page.locator('[data-graph-node="syn-email"]').click();
  await page.locator('#toggleInspectorPanelButton').click();
  await page.locator('#inspector [data-inspector-tab="report"]').click();
  const inspectorText = page.locator('#module-narrative');
  await expect(inspectorText).toBeVisible();
  await inspectorText.click();
  await inspectorText.fill('Direkt aus Canvas-Details aktualisiert.');
  await expect(reportField).toContainText('Direkt aus Canvas-Details aktualisiert.', { timeout: 5000 });

  // 3. Reverse direction: Report -> open Canvas Details inspector when Canvas lost window focus.
  await page.evaluate(() => {
    window.__origHasFocus318 = document.hasFocus.bind(document);
    document.hasFocus = () => false;
  });
  await report.evaluate(() => {
    document.hasFocus = window.__origHasFocus318;
    const field = document.querySelector('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
    field.focus();
    field.textContent = 'Direkt aus Live-Bericht zurück.';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
  await expect(inspectorText).toHaveValue('Direkt aus Live-Bericht zurück.', { timeout: 5000 });

  // 4. "Im Canvas zeigen" from report "Mehr ▾" menu with selection sync disabled focuses host card without closing report!
  await report.locator('#dualSelectionSync').uncheck();
  await expect(report.locator('#dualSelectionSync')).not.toBeChecked();
  await page.evaluate(() => { window.eval("selectedModuleId = null;"); });
  const offerBlock2 = report.locator('[data-live-id=syn-offer]');
  await offerBlock2.locator('[data-edit-label="Absatz bearbeiten"]').click();
  const handle2 = offerBlock2.locator('.section-handle');
  if (await handle2.isVisible()) await handle2.click();
  await offerBlock2.getByText('Mehr ▾').click();
  await offerBlock2.getByRole('button', { name: 'Im Canvas zeigen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.eval('selectedModuleId')), { timeout: 5000 }).toBe('syn-offer');
  expect(report.isClosed()).toBe(false);

  // 5. Resync snapshot during active editing in focused report preserves AND re-queues local unsent edit!
  await report.evaluate(() => {
    const field = document.querySelector('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
    field.focus();
    field.textContent = 'Lokaler Text vor Resync.';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const ch = new URLSearchParams(location.search).get('channel');
    const bc = new BroadcastChannel('tl-report-' + ch);
    bc.postMessage({ type: 'ping', sessionId: ch, caseId: window.eval('project.id'), clientRevision: 0, inFlight: false });
    bc.close();
  });
  await expect.poll(() => page.evaluate(() => window.eval("project.modules.find(m => m.id === 'syn-email')?.narrative")), { timeout: 6000 }).toBe('Lokaler Text vor Resync.');

  const closedPromise = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closedPromise;
});

test('v319: section-menu clears image grips/overlays, toolbar end-group aligns, and Änderungsprüfung toggle/bulk-confirm/auto-confirm-on-blur work', async ({ page }) => {
  const dataUrl = `data:image/png;base64,${(await readFile('assets/qa.png')).toString('base64')}`;
  await openSyntheticOsint(page, (data) => {
    const offer = data.modules.find((m) => m.id === 'syn-offer');
    offer.values.includeInReport = true;
    offer.narrative = 'Ausgangstext Angebot.';
    offer.autoText = false;
    offer.images = [{
      id: 'v319-shot', name: 'v319-shot.png', type: 'image/png', size: 120, sha256: 'sha-v319-shot',
      dataUrl, caption: 'V319 Screenshot', includeInReport: true,
    }];
    const mail = data.modules.find((m) => m.id === 'syn-email');
    mail.values.includeInReport = true;
    mail.values.email = 'start@example.org';
    mail.narrative = 'Ausgangstext E-Mail.';
    mail.autoText = false;
  });

  await page.evaluate(() => { window.eval('syncReportGraph()'); });
  await page.locator('#liveReportButton').click();
  await expect(page.locator('#previewOverlay')).toBeVisible();

  // 1. Toolbar right-hand group holds Änderungen, Exportprüfung, Einstellungen together
  await expect(page.locator('#documentActions .editor-end-group')).toBeVisible();
  await expect(page.locator('#documentActions .editor-end-group')).toContainText('Änderungen');
  await expect(page.locator('#documentActions .editor-end-group')).toContainText('Exportprüfung');
  await expect(page.locator('#documentActions .editor-end-group')).toContainText('Einstellungen');

  // 2. Opening image-tools/scale-grip and then clicking Mehr ▾ removes grips & keeps menu hit-testable
  const offerBlock = page.locator('[data-live-id=syn-offer]');
  await offerBlock.locator('figure img').click();
  await expect(offerBlock.locator('.image-tools')).toBeVisible();
  await expect(offerBlock.locator('.scale-grip').first()).toBeVisible();
  await offerBlock.locator('h3').click();
  await openTools(offerBlock);
  await offerBlock.getByText('Mehr ▾').click();
  await expect(offerBlock.locator('.section-menu')).toBeVisible();
  await expect(page.locator('#previewContent .image-tools, #previewContent .scale-grip')).toHaveCount(0);
  const topHitOk = await page.evaluate(() => {
    const menu = document.querySelector('[data-live-id=syn-offer] .section-menu');
    const item = menu?.querySelector('button');
    if (!item) return false;
    const r = item.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return Boolean(hit && menu.contains(hit));
  });
  expect(topHitOk).toBe(true);
  await page.keyboard.press('Escape');

  // 3. Create 2 stale research changes (syn-offer + syn-email)
  await page.evaluate(() => {
    window.eval(`
      project.modules.find(m => m.id === 'syn-offer').values.title = 'Geänderte Anzeige';
      project.modules.find(m => m.id === 'syn-email').values.email = 'neu@example.org';
      syncReportGraph();
      DocumentEditor.changed('test');
    `);
  });
  await expect(page.locator('[data-live-id=syn-offer] > .live-review')).toBeVisible();
  await expect(page.locator('[data-live-id=syn-email] > .live-review')).toBeVisible();

  // 4. Directly typing in syn-offer and blurring auto-confirms ONLY syn-offer
  const offerField = offerBlock.locator('[data-edit-label="Absatz bearbeiten"]');
  await offerField.click();
  await offerField.fill('Selbst angepasster Angebotstext.');
  // Still focused -> review mark remains visible until blur (preserves live-v300 behavior)
  await expect(offerBlock.locator('> .live-review')).toBeVisible();
  await offerField.blur();
  await expect(offerBlock.locator('> .live-review')).toHaveCount(0);
  await expect(page.locator('[data-live-id=syn-email] > .live-review')).toBeVisible();

  // 5. Open Änderungen -> disable Änderungsprüfung aktiv -> hides live-review & adds info in Exportprüfung
  await page.locator('#documentActions .editor-end-group button', { hasText: 'Änderungen' }).click();
  await expect(page.locator('#reportAutoConfirmToggle')).toBeChecked();
  await page.locator('#reportAutoConfirmToggle').uncheck();
  await expect(page.locator('[data-live-id=syn-email] > .live-review')).toHaveCount(0);
  expect(await page.evaluate(() => window.eval('project.report.autoConfirmReportText === true'))).toBe(true);
  const reviewMessages = await page.evaluate(() => window.eval('buildReportReview().map(c => c.message).join(" | ")'));
  expect(reviewMessages).toContain('Änderungsprüfung für Berichtstexte ist in diesem Vorgang deaktiviert');

  // Re-enable -> syn-email review comes back, then confirm via bulk button without altering text
  await page.locator('#reportAutoConfirmToggle').check();
  await expect(page.locator('[data-live-id=syn-email] > .live-review')).toBeVisible();
  const mailBefore = await page.evaluate(() => window.eval("project.modules.find(m => m.id === 'syn-email').narrative"));
  await page.locator('#confirmAllReportChangesButton').click();
  await expect(page.locator('[data-live-id=syn-email] > .live-review')).toHaveCount(0);
  expect(await page.evaluate(() => window.eval("project.modules.find(m => m.id === 'syn-email').narrative"))).toBe(mailBefore);
  expect(await page.evaluate(() => window.eval('normalizeProject(project).report.autoConfirmReportText'))).toBeUndefined();

  // Dual-Report sync of autoConfirmReportText persists & propagates live
  await page.locator('#reportAutoConfirmToggle').uncheck();
  const popupPromise = page.waitForEvent('popup');
  await page.locator('#openDualReportWindow').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=syn-offer]')).toBeVisible({ timeout: 10000 });
  expect(await report.evaluate(() => window.eval('project.report.autoConfirmReportText === true'))).toBe(true);
  const closedPromise = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closedPromise;
});

test('v320: deleted source stays visible and releasable in all 3 text-confirmation variants and disappears from real PDF after explicit release', async ({ page }) => {
  const dataUrl = `data:image/png;base64,${(await readFile('assets/qa.png')).toString('base64')}`;

  async function extractPdfText(targetPage) {
    const downloadPromise = targetPage.waitForEvent('download');
    await targetPage.evaluate(() => window.eval('exportPdfReport()'));
    const bytes = await readFile(await (await downloadPromise).path());
    return targetPage.evaluate(async (data) => {
      const job = (await window.loadPdfJs()).getDocument({ data: Uint8Array.from(data) });
      try {
        const doc = await job.promise;
        const parts = [];
        for (let i = 1; i <= doc.numPages; i += 1) {
          parts.push((await (await doc.getPage(i)).getTextContent()).items.map((t) => t.str).join(' '));
        }
        return parts.join('\n').replace(/\s+/g, ' ');
      } finally {
        await job.destroy();
      }
    }, [...bytes]);
  }

  async function setupDeletedSourceCase(extraEmailChange = false) {
    await openSyntheticOsint(page, (data) => {
      const mail = data.modules.find((m) => m.id === 'syn-email');
      mail.values.includeInReport = true;
      mail.values.email = 'alt@example.org';
      mail.values.source = 'AlteQuelle';
      mail.narrative = 'Eigener Berichtstext zur E-Mail.';
      mail.autoText = false;
      mail.images = [{
        id: 'v320-img', name: 'v320-img.png', type: 'image/png', size: 120, sha256: 'sha-v320-img',
        dataUrl, caption: 'Belegbild', includeInReport: true,
      }];
    });
    await page.evaluate(() => window.eval('syncReportGraph()'));
    await page.locator('#liveReportButton').click();
    await expect(page.locator('[data-live-id=syn-email]')).toBeVisible();
    await page.evaluate((changeEmail) => {
      const mail = window.eval("project.modules.find(m => m.id === 'syn-email')");
      mail.values.source = '';
      if (changeEmail) mail.values.email = 'neu@example.org';
      window.eval("syncReportGraph(); DocumentEditor.changed('test');");
    }, extraEmailChange);
    await expect(page.locator('[data-live-id=syn-email] .pending-source')).toBeVisible();
  }

  // Variant 1: Disable Änderungsprüfung -> source warning & Änderungen entry MUST stay synchronized
  await setupDeletedSourceCase(false);
  await page.locator('#documentActions .editor-end-group button', { hasText: 'Änderungen' }).click();
  await page.locator('#reportAutoConfirmToggle').uncheck();
  await expect(page.locator('[data-live-id=syn-email] .pending-source')).toBeVisible();
  await expect(page.locator('[data-live-id=syn-email] > .live-review')).toBeVisible();
  await expect(page.locator('#liveReportTools')).toContainText('Quelle / Angaben geändert');
  await expect(page.locator('#liveReportTools')).toContainText('AlteQuelle');
  expect(await page.evaluate(() => window.eval('buildReportReview().map(c => c.message).join(" | ")'))).toContain('AlteQuelle');

  // Before explicit release, PDF still shows AlteQuelle (no silent fact update)
  expect(await extractPdfText(page)).toContain('AlteQuelle');

  // Click "Entfernung übernehmen" inside Änderungen -> notice, entry & PDF clear AlteQuelle while prose stays
  await page.locator('#liveReportTools [data-apply-report-meta="source"]').click();
  await expect(page.locator('[data-live-id=syn-email] .pending-source')).toHaveCount(0);
  await expect(page.locator('[data-live-id=syn-email] > .live-review')).toHaveCount(0);
  const pdfAfter1 = await extractPdfText(page);
  expect(pdfAfter1).not.toContain('AlteQuelle');
  expect(pdfAfter1).toContain('Eigener Berichtstext zur E-Mail.');
  await page.locator('#closePreviewButton').click();

  // Variant 2: "Alle offenen Texte bestätigen" keeps metaOnly entry & paragraph notice synchronized
  await setupDeletedSourceCase(false);
  await page.locator('#documentActions .editor-end-group button', { hasText: 'Änderungen' }).click();
  await page.locator('#confirmAllReportChangesButton').click();
  await expect(page.locator('[data-live-id=syn-email] .pending-source')).toBeVisible();
  await expect(page.locator('[data-live-id=syn-email] > .live-review')).toBeVisible();
  await expect(page.locator('#liveReportTools')).toContainText('Quelle / Angaben geändert');
  await page.locator('[data-live-id=syn-email] .pending-source button', { hasText: 'Änderung prüfen' }).click();
  await page.locator('#liveReportTools [data-apply-report-meta="source"]').click();
  await expect(page.locator('[data-live-id=syn-email] .pending-source')).toHaveCount(0);
  await expect(page.locator('[data-live-id=syn-email] > .live-review')).toHaveCount(0);
  expect(await extractPdfText(page)).not.toContain('AlteQuelle');
  await page.locator('#closePreviewButton').click();

  // Variant 3: Direct edit + blur + changed email -> heading & source remain explicitly releasable
  await setupDeletedSourceCase(true);
  const mailField = page.locator('[data-live-id=syn-email] [data-edit-label="Absatz bearbeiten"]');
  await mailField.click();
  await mailField.fill('Korrigierter Text nach Blur.');
  await mailField.blur();
  await expect(page.locator('[data-live-id=syn-email] .pending-source')).toBeVisible();
  await expect(page.locator('[data-live-id=syn-email] > .live-review')).toBeVisible();
  await page.locator('[data-live-id=syn-email] .pending-source button', { hasText: 'Änderung prüfen' }).click();
  await expect(page.locator('#liveReportTools [data-apply-report-meta="heading"]')).toBeVisible();
  await page.locator('#liveReportTools [data-apply-report-meta="heading"]').click();
  await expect(page.locator('[data-live-id=syn-email] h3')).toContainText('neu@example.org');

  // Release source removal from Dual-Monitor Report window -> syncs to host & disappears from PDF
  const popupPromise = page.waitForEvent('popup');
  await page.locator('#openDualReportWindow').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id=syn-email] .pending-source')).toBeVisible({ timeout: 10000 });
  await report.locator('[data-live-id=syn-email] .pending-source button', { hasText: 'Änderung prüfen' }).click();
  await expect(report.locator('#liveReportTools [data-apply-report-meta="source"]')).toBeVisible();
  await report.locator('#liveReportTools [data-apply-report-meta="source"]').click();
  await expect(report.locator('[data-live-id=syn-email] .pending-source')).toHaveCount(0, { timeout: 10000 });
  await expect.poll(() => page.evaluate(() => window.eval("project.report.graph.sections['syn-email'].acceptedSource")), { timeout: 5000 }).toBe('');
  const closedPromise = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closedPromise;
  const pdfAfter3 = await extractPdfText(page);
  expect(pdfAfter3).not.toContain('AlteQuelle');
  expect(pdfAfter3).toContain('Korrigierter Text nach Blur.');
  expect(pdfAfter3).toContain('neu@example.org');
});

test('v321: report toolbar never clips, Aktionen stays single-line, and manual edits stay out of rule-based proposal', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const email = data.modules.find((m) => m.id === 'syn-email');
    email.values.includeInReport = true;
    email.narrative = 'Ausgangstext zur E-Mail-Adresse.';
  });
  await page.evaluate(() => {
    window.eval("syncReportGraph(); project.modules.find(m => m.id === 'syn-email').values.email = 'anders@example.org'; renderModules();");
  });

  const assertToolbarHealthy = async (targetPage, label) => {
    for (const [width, height] of [[760, 760], [960, 760], [1240, 800], [1440, 900]]) {
      await targetPage.setViewportSize({ width, height });
      await targetPage.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const stats = await targetPage.evaluate(() => {
        const toolbar = document.querySelector('.preview-toolbar');
        const shell = document.querySelector('.document-shell');
        const tRect = toolbar.getBoundingClientRect();
        const sRect = shell.getBoundingClientRect();
        const buttons = [...toolbar.querySelectorAll('button')].filter((b) => b.getClientRects().length > 0 && !b.closest('[hidden]'));
        const maxBottom = Math.max(...buttons.map((b) => b.getBoundingClientRect().bottom));
        const endGroup = toolbar.querySelector('.editor-end-group');
        const trailingLine = Boolean(endGroup?.previousElementSibling?.classList.contains('editor-line'));
        return {
          maxBottom,
          toolbarBottom: tRect.bottom,
          shellTop: sRect.top,
          overflowX: toolbar.scrollWidth > toolbar.clientWidth + 1,
          trailingLine,
        };
      });
      expect(stats.maxBottom, `${label} ${width}x${height}: button clipped`).toBeLessThanOrEqual(stats.toolbarBottom + 1);
      expect(stats.toolbarBottom, `${label} ${width}x${height}: toolbar overlaps shell`).toBeLessThanOrEqual(stats.shellTop + 1);
      expect(stats.overflowX, `${label} ${width}x${height}: horizontal overflow`).toBe(false);
      expect(stats.trailingLine, `${label} ${width}x${height}: trailing divider`).toBe(false);
    }
  };

  // Check regular live report editor
  await page.locator('#liveReportButton').click();
  await expect(page.locator('#previewOverlay')).toBeVisible();
  await assertToolbarHealthy(page, 'live-report');

  // Check Dual-Monitor Report window toolbar too
  const popupPromise = page.waitForEvent('popup');
  await page.locator('#openDualReportWindow').click();
  const report = await popupPromise;
  await expect(report.locator('#dualSelectionSync')).toBeVisible({ timeout: 10000 });
  await assertToolbarHealthy(report, 'dual-report');
  const closedPromise = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closedPromise;

  // Back in live report editor: open Änderungen, type manual text, verify Aktionen stays single-line
  // and manual words do NOT appear inside .graph-proposal-text (only in collapsed <details class="graph-proposal-diff">).
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.locator('#liveReportButton').click();
  await page.locator('#documentActions [data-side="changes"]').click();
  const mailBlock = page.locator('[data-live-id="syn-email"]');
  const reviewMark = mailBlock.locator(':scope > .live-review');
  await reviewMark.scrollIntoViewIfNeeded();
  await reviewMark.click();
  const field = mailBlock.locator('[data-edit-label="Absatz bearbeiten"]');
  await field.click();
  await page.keyboard.type(' ManuellGetipptXYZ');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  const handle = mailBlock.locator('.section-handle');
  await expect(handle).toBeVisible();
  const hBox = await handle.boundingBox();
  expect(hBox.height).toBeLessThanOrEqual(36);
  expect(hBox.width).toBeGreaterThanOrEqual(48);

  const proposal = page.locator('#liveReportTools .graph-proposal-text');
  await expect(proposal).toBeVisible();
  await expect(proposal).not.toContainText('ManuellGetipptXYZ');

  // Even after the manual text is stored in narrative and the proposal panel re-renders,
  // .graph-proposal-text shows ONLY the pure rule-based proposal; the diff lives in collapsed <details>.
  await page.evaluate(() => {
    window.eval("const m = project.modules.find(x => x.id === 'syn-email'); m.narrative = 'Ausgangstext ManuellGetipptXYZ.'; refreshReportGraphPanels();");
  });
  await expect(proposal).not.toContainText('ManuellGetipptXYZ');
  const diffDetails = page.locator('#liveReportTools details.graph-proposal-diff');
  await expect(diffDetails).toHaveCount(1);
  expect(await diffDetails.evaluate((el) => el.open)).toBe(false);
  await diffDetails.evaluate((el) => { el.open = true; });
  await expect(diffDetails).toContainText('ManuellGetipptXYZ');
});

test('v322: unchecking Im Bericht ausgeben in Canvas Details updates Dual Report even when caret rested in that section', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const email = data.modules.find((m) => m.id === 'syn-email');
    email.values.includeInReport = true;
    email.narrative = 'E-Mail-Abschnitt für Zweimonitortest.';
  });

  const popupPromise = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popupPromise;
  await expect(report.locator('[data-live-id="syn-email"]')).toBeVisible({ timeout: 10000 });
  await report.locator('#documentActions button', { hasText: 'Gliederung' }).click();
  await expect(report.locator('#documentOutline [data-target="syn-email"]')).toBeVisible();

  // Place caret inside syn-email in the report window, then simulate OS focus moving to the Canvas window.
  const reportField = report.locator('[data-live-id="syn-email"] [data-edit-label="Absatz bearbeiten"]');
  await reportField.click();
  await expect(reportField).toBeFocused();
  await report.evaluate(() => {
    window.__origHasFocus322 = document.hasFocus.bind(document);
    document.hasFocus = () => false;
  });

  // Uncheck "Im Bericht ausgeben" in Canvas Details -> Report tab.
  await page.locator('[data-graph-node="syn-email"]').click();
  await page.locator('#toggleInspectorPanelButton').click();
  await page.locator('#inspector [data-inspector-tab="report"]').click();
  const toggle = page.locator('#includeInReportCheckbox');
  await expect(toggle).toBeChecked();
  await toggle.uncheck();

  await expect(report.locator('[data-live-id="syn-email"]')).toHaveCount(0, { timeout: 5000 });
  await expect(report.locator('#documentOutline [data-target="syn-email"]')).toHaveCount(0);

  // Re-check "Im Bericht ausgeben" -> section immediately returns in the report window.
  await toggle.check();
  await expect(report.locator('[data-live-id="syn-email"]')).toBeVisible({ timeout: 5000 });
  await expect(report.locator('#documentOutline [data-target="syn-email"]')).toBeVisible();

  // Also when the report window still reports hasFocus() === true with caret inside syn-email:
  // the section disappears AND scroll position stays anchored on a surviving visible block (no ~100px jump).
  const focusedField = report.locator('[data-live-id="syn-email"] [data-edit-label="Absatz bearbeiten"]');
  await focusedField.click();
  await report.evaluate(() => {
    document.hasFocus = window.__origHasFocus322;
    const scroller = document.querySelector('.preview-scroll');
    const target = document.querySelector('[data-live-id="syn-email"]');
    scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 160;
  });
  const anchorBefore = await report.evaluate(() => {
    const edge = document.querySelector('.preview-scroll').getBoundingClientRect().top;
    const kept = [...document.querySelectorAll('article[data-live-id]')]
      .find((el) => el.dataset.liveId !== 'syn-email' && el.getBoundingClientRect().bottom > edge);
    return kept ? { id: kept.dataset.liveId, top: kept.getBoundingClientRect().top } : null;
  });
  expect(anchorBefore).not.toBeNull();
  await toggle.uncheck();
  await expect(report.locator('[data-live-id="syn-email"]')).toHaveCount(0, { timeout: 5000 });
  await expect(report.locator('#documentOutline [data-target="syn-email"]')).toHaveCount(0);
  const anchorAfterTop = await report.evaluate((id) => {
    return document.querySelector(`article[data-live-id="${id}"]`)?.getBoundingClientRect().top ?? null;
  }, anchorBefore.id);
  expect(anchorAfterTop).not.toBeNull();
  expect(Math.abs(anchorAfterTop - anchorBefore.top)).toBeLessThanOrEqual(2);

  const closedPromise = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closedPromise;
});

test('v324: report window closes cleanly from Dashboard, loads another case, and recovers from mismatch via open-client-case', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const email = data.modules.find((m) => m.id === 'syn-email');
    email.values.includeInReport = true;
    email.narrative = 'Vorgang A Text.';
  });

  // Add a second synthetic OSINT case B to caseStore.
  await page.evaluate(() => {
    window.eval(`(() => {
      const b = normalizeProject({
        id: 'syn-osint-b', version: 6, mode: 'osint',
        case: { caseNumber: 'QA-SYN-B', subject: 'Zweiter Vorgang', date: '2026-09-04' },
        modules: [{ id: 'b-mail', type: 'email', narrative: 'Vorgang B Text.', autoText: false, values: { email: 'b@example.org', includeInReport: true }, images: [], attachments: [] }],
        canvas: { coordinateVersion: 2, positions: { 'b-mail': { x: 0, y: 0 } }, connections: [], groups: [] },
      });
      caseStore.cases.push(b);
      persistCaseStore();
    })()`);
  });

  // Case A: Open report window -> switch host to Dashboard -> verify empty UI -> close directly without dialog.
  const popupA = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const reportA = await popupA;
  await expect(reportA.locator('[data-live-id="syn-email"]')).toBeVisible({ timeout: 10000 });
  await page.locator('#backToCasesButton').click();
  await expect(page.locator('#caseDashboard')).toBeVisible();
  await expect(reportA.locator('#previewContent')).toContainText('kein OSINT-Vorgang geöffnet');
  await expect(reportA.locator('#closePreviewButton')).toHaveText('Fenster schließen');
  await expect(reportA.locator('#systemPrintButton')).toBeHidden();
  const closedA = reportA.waitForEvent('close', { timeout: 8000 });
  await reportA.locator('#closePreviewButton').click();
  await closedA;
  await expect(page.locator('#dualFlushDialog')).toHaveCount(0);

  // Case B: Open A -> open report -> Dashboard -> open B from Dashboard -> report loads B cleanly with PDF button visible.
  await page.evaluate(() => window.eval("openCase('syn-osint')"));
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  const popupB = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const reportB = await popupB;
  await expect(reportB.locator('[data-live-id="syn-email"]')).toBeVisible({ timeout: 10000 });
  await page.locator('#backToCasesButton').click();
  await expect(page.locator('#caseDashboard')).toBeVisible();
  await page.evaluate(() => window.eval("openCase('syn-osint-b')"));
  await expect(reportB.locator('[data-live-id="b-mail"]')).toBeVisible({ timeout: 10000 });
  await expect(reportB.locator('#systemPrintButton')).toBeVisible();
  await expect(page.locator('#dualFlushDialog')).toHaveCount(0);
  const closedB = reportB.waitForEvent('close', { timeout: 8000 });
  await reportB.locator('#closePreviewButton').click();
  await closedB;

  // Case C: Real mismatch recovery -> host switches to Dashboard state (caseId = '') while report still holds syn-osint-b with unsaved edit.
  const popupC = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const reportC = await popupC;
  await expect(reportC.locator('[data-live-id="b-mail"]')).toBeVisible({ timeout: 10000 });
  await page.evaluate(() => {
    window.eval("elements.caseDashboard.hidden = false; elements.caseWorkarea.hidden = true;");
    window.eval("(() => { const origPost = BroadcastChannel.prototype.postMessage; BroadcastChannel.prototype.postMessage = function(msg) { if (msg?.type === 'case-closed') return; return origPost.call(this, msg); }; try { DualReport.notifyHostCaseSwitched({ closed: true }); } finally { BroadcastChannel.prototype.postMessage = origPost; } })()");
  });
  await reportC.evaluate(() => {
    const field = document.querySelector('[data-live-id="b-mail"] [data-edit-label="Absatz bearbeiten"]');
    field.focus();
    field.textContent = 'Geretteter Text V324.';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    // Trigger close immediately before the 80 ms autosave timer fires to exercise the host-side flush mismatch path deterministically.
    document.getElementById('closePreviewButton').click();
  });
  const dialog = page.locator('#dualFlushDialog');
  await expect(dialog).toBeVisible({ timeout: 8000 });
  await expect(dialog.getByRole('button', { name: 'Verknüpften Vorgang öffnen' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Ohne Berichtsfenster fortfahren' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Verknüpften Vorgang öffnen' }).click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.eval('project.id'))).toBe('syn-osint-b');
  await expect(reportC.locator('[data-live-id="b-mail"] [data-edit-label="Absatz bearbeiten"]')).toContainText('Geretteter Text V324.');
  const closedC = reportC.waitForEvent('close', { timeout: 8000 });
  await reportC.locator('#closePreviewButton').click();
  await closedC;
  await expect.poll(() => page.evaluate(() => window.eval("project.modules.find(m => m.id === 'b-mail').narrative"))).toContain('Geretteter Text V324.');
});


test('v325: autosave case-mismatch protects unsaved draft and supports reopen or confirmed discard', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const email = data.modules.find((m) => m.id === 'syn-email');
    email.values.includeInReport = true;
    email.narrative = 'Vorgang A Text.';
  });

  await page.evaluate(() => {
    window.eval(`(() => {
      const b = normalizeProject({
        id: 'syn-osint-b', version: 6, mode: 'osint',
        case: { caseNumber: 'QA-SYN-B', subject: 'Zweiter Vorgang', date: '2026-09-04' },
        modules: [{ id: 'b-mail', type: 'email', narrative: 'Vorgang B Text.', autoText: false, values: { email: 'b@example.org', includeInReport: true }, images: [], attachments: [] }],
        canvas: { coordinateVersion: 2, positions: { 'b-mail': { x: 0, y: 0 } }, connections: [], groups: [] },
      });
      caseStore.cases.push(b);
      persistCaseStore();
    })()`);
  });

  const popup = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popup;
  await expect(report.locator('[data-live-id="syn-email"]')).toBeVisible({ timeout: 10000 });

  // 1. Switch host A -> B while dropping the case-switched notification to report window.
  await page.evaluate(() => {
    window.eval(`(() => {
      const origPost = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function(msg) {
        if (msg?.type === 'case-switched') return;
        return origPost.call(this, msg);
      };
      window.__restorePostV325 = () => { BroadcastChannel.prototype.postMessage = origPost; };
    })()`);
    return window.eval("openCase('syn-osint-b')");
  });
  await page.evaluate(() => window.eval('window.__restorePostV325?.(); delete window.__restorePostV325;'));
  await expect.poll(() => page.evaluate(() => window.eval('project.id'))).toBe('syn-osint-b');

  // Simulate lock expiry in report window (e.g. after 15s flush lock timeout).
  await page.evaluate(() => window.eval("DualReport.unlockClientFlush()"));
  await expect.poll(() => report.evaluate(() => !document.getElementById('previewOverlay').inert)).toBe(true);

  // Type in Case A inside report window; autosave sends patch -> host responds case-mismatch.
  await report.evaluate(() => {
    const field = document.querySelector('[data-live-id="syn-email"] [data-edit-label="Absatz bearbeiten"]');
    field.focus();
    field.textContent = 'Geretteter Autosave-Entwurf V325.';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });

  const mismatchDialog = report.locator('#dualMismatchDialog');
  await expect(mismatchDialog).toBeVisible({ timeout: 8000 });
  await expect(mismatchDialog.getByRole('button', { name: 'Verknüpften Vorgang öffnen' })).toBeVisible();
  await expect(report.locator('[data-live-id="syn-email"] [data-edit-label="Absatz bearbeiten"]')).toContainText('Geretteter Autosave-Entwurf V325.');
  await expect(report.locator('#dualClientBanner')).toBeVisible();
  // Case B must remain untouched.
  expect(await page.evaluate(() => window.eval("project.modules.find(m => m.id === 'b-mail').narrative"))).toBe('Vorgang B Text.');

  // Click "Verknüpften Vorgang öffnen" -> host switches back to Case A, draft is saved immediately into Case A.
  await mismatchDialog.getByRole('button', { name: 'Verknüpften Vorgang öffnen' }).click();
  await expect(mismatchDialog).toHaveCount(0);
  await expect(report.locator('#dualClientBanner')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.eval('project.id'))).toBe('syn-osint');
  await expect.poll(() => page.evaluate(() => window.eval("project.modules.find(m => m.id === 'syn-email').narrative"))).toContain('Geretteter Autosave-Entwurf V325.');
  await expect.poll(() => page.evaluate(() => window.eval("caseStore.cases.find(c => c.id === 'syn-osint-b').modules.find(m => m.id === 'b-mail').narrative"))).toBe('Vorgang B Text.');

  // Verify persistence in stored CASE_STORE_KEY after immediate save.
  await expect.poll(() => page.evaluate(() => window.eval(`(() => {
    const raw = localStorage.getItem(CASE_STORE_KEY) || '';
    if (!raw) return '';
    try {
      const parsed = JSON.parse(raw);
      return parsed.cases?.find(c => c.id === 'syn-osint')?.modules?.find(m => m.id === 'syn-email')?.narrative || '';
    } catch { return ''; }
  })()`))).toContain('Geretteter Autosave-Entwurf V325.');
  expect(await page.evaluate(() => window.eval(`(() => {
    const parsed = JSON.parse(localStorage.getItem(CASE_STORE_KEY) || '{}');
    return parsed.cases?.find(c => c.id === 'syn-osint-b')?.modules?.find(m => m.id === 'b-mail')?.narrative || '';
  })()`))).toBe('Vorgang B Text.');

  // 2. Test "Im Bericht bleiben", banner recovery, and confirmed discard.
  await page.evaluate(() => {
    window.eval(`(() => {
      const origPost = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function(msg) {
        if (msg?.type === 'case-switched') return;
        return origPost.call(this, msg);
      };
      window.__restorePostV325b = () => { BroadcastChannel.prototype.postMessage = origPost; };
    })()`);
    return window.eval("openCase('syn-osint-b')");
  });
  await page.evaluate(() => window.eval('window.__restorePostV325b?.(); delete window.__restorePostV325b;'));
  await expect.poll(() => page.evaluate(() => window.eval('project.id'))).toBe('syn-osint-b');
  await page.evaluate(() => window.eval('DualReport.unlockClientFlush()'));
  await expect.poll(() => report.evaluate(() => !document.getElementById('previewOverlay').inert)).toBe(true);

  await report.evaluate(() => {
    const field = document.querySelector('[data-live-id="syn-email"] [data-edit-label="Absatz bearbeiten"]');
    field.focus();
    field.textContent = 'Verworfener Testtext V325.';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });

  await expect(mismatchDialog).toBeVisible({ timeout: 8000 });
  await mismatchDialog.getByRole('button', { name: 'Im Bericht bleiben' }).click();
  await expect(mismatchDialog).toHaveCount(0);
  await expect(report.locator('[data-live-id="syn-email"] [data-edit-label="Absatz bearbeiten"]')).toContainText('Verworfener Testtext V325.');
  await expect(report.locator('#dualClientBanner')).toBeVisible();

  // Wait longer than 1 ping cycle (>3s) to ensure pong does NOT clear the protection banner.
  await report.waitForTimeout(3400);
  await expect(report.locator('#dualClientBanner')).toBeVisible();

  // Reopen recovery dialog via banner action button and confirm discard.
  await report.locator('#dualClientBanner').getByRole('button', { name: 'Vorgang wiederherstellen' }).click();
  await expect(mismatchDialog).toBeVisible();
  report.once('dialog', (d) => d.accept());
  await mismatchDialog.getByRole('button', { name: 'Entwurf verwerfen und aktuellen Vorgang laden' }).click();

  await expect(report.locator('[data-live-id="b-mail"]')).toBeVisible({ timeout: 10000 });
  await expect(report.locator('#dualClientBanner')).toHaveCount(0);
  expect(await page.evaluate(() => window.eval("project.modules.find(m => m.id === 'b-mail').narrative"))).toBe('Vorgang B Text.');
  expect(await page.evaluate(() => window.eval("caseStore.cases.find(c => c.id === 'syn-osint').modules.find(m => m.id === 'syn-email').narrative"))).toContain('Geretteter Autosave-Entwurf V325.');

  const closed = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closed;
});


test('v326: mismatch recovery banner and action survive a transient connection outage', async ({ page }) => {
  await openSyntheticOsint(page, (data) => {
    const email = data.modules.find((m) => m.id === 'syn-email');
    email.values.includeInReport = true;
    email.narrative = 'Vorgang A Text.';
  });

  await page.evaluate(() => {
    window.eval(`(() => {
      const b = normalizeProject({
        id: 'syn-osint-b', version: 6, mode: 'osint',
        case: { caseNumber: 'QA-SYN-B', subject: 'Zweiter Vorgang', date: '2026-09-04' },
        modules: [{ id: 'b-mail', type: 'email', narrative: 'Vorgang B Text.', autoText: false, values: { email: 'b@example.org', includeInReport: true }, images: [], attachments: [] }],
        canvas: { coordinateVersion: 2, positions: { 'b-mail': { x: 0, y: 0 } }, connections: [], groups: [] },
      });
      caseStore.cases.push(b);
      persistCaseStore();
    })()`);
  });

  const popup = page.waitForEvent('popup');
  await page.locator('#dualReportButton').click();
  const report = await popup;
  await expect(report.locator('[data-live-id="syn-email"]')).toBeVisible({ timeout: 10000 });

  // Switch host A -> B while dropping case-switched so the report stays on A.
  await page.evaluate(() => {
    window.eval(`(() => {
      const origPost = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function(msg) {
        if (msg?.type === 'case-switched') return;
        return origPost.call(this, msg);
      };
      window.__restorePostV326 = () => { BroadcastChannel.prototype.postMessage = origPost; };
    })()`);
    return window.eval("openCase('syn-osint-b')");
  });
  await page.evaluate(() => window.eval('window.__restorePostV326?.(); delete window.__restorePostV326;'));
  await expect.poll(() => page.evaluate(() => window.eval('project.id'))).toBe('syn-osint-b');
  await page.evaluate(() => window.eval('DualReport.unlockClientFlush()'));
  await expect.poll(() => report.evaluate(() => !document.getElementById('previewOverlay').inert)).toBe(true);

  await report.evaluate(() => {
    const field = document.querySelector('[data-live-id="syn-email"] [data-edit-label="Absatz bearbeiten"]');
    field.focus();
    field.textContent = 'Geretteter Entwurf nach Unterbrechung V326.';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });

  const mismatchDialog = report.locator('#dualMismatchDialog');
  await expect(mismatchDialog).toBeVisible({ timeout: 8000 });
  await mismatchDialog.getByRole('button', { name: 'Im Bericht bleiben' }).click();
  await expect(mismatchDialog).toHaveCount(0);

  const banner = report.locator('#dualClientBanner');
  await expect(banner).toContainText('Der Vorgang im Hauptfenster wurde gewechselt');
  await expect(banner.getByRole('button', { name: 'Vorgang wiederherstellen' })).toBeVisible();

  // Simulate transient host pong outage (> 12s).
  await page.evaluate(() => {
    window.eval(`(() => {
      const origPost = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function(msg) {
        if (msg?.type === 'pong') return;
        return origPost.call(this, msg);
      };
      window.__restorePongV326 = () => { BroadcastChannel.prototype.postMessage = origPost; };
    })()`);
  });
  await report.evaluate(() => {
    window.__origNowV326 = Date.now;
    const realNow = Date.now;
    Date.now = () => realNow() + 15000;
  });

  await expect(banner).toContainText('Verbindung zum Hauptfenster unterbrochen', { timeout: 6000 });
  await expect(banner.getByRole('button', { name: 'Vorgang wiederherstellen' })).toBeVisible();
  await expect(report.locator('[data-live-id="syn-email"] [data-edit-label="Absatz bearbeiten"]')).toContainText('Geretteter Entwurf nach Unterbrechung V326.');

  // Restore Date.now and pong replies; next pong must restore the mismatch banner automatically.
  await report.evaluate(() => {
    if (window.__origNowV326) {
      Date.now = window.__origNowV326;
      delete window.__origNowV326;
    }
  });
  await page.evaluate(() => window.eval('window.__restorePongV326?.(); delete window.__restorePongV326;'));

  await expect(banner).not.toContainText('Verbindung zum Hauptfenster unterbrochen', { timeout: 8000 });
  await expect(banner).toContainText('Der Vorgang im Hauptfenster wurde gewechselt');
  await expect(banner.getByRole('button', { name: 'Vorgang wiederherstellen' })).toBeVisible();

  // Recover linked case and verify persisted draft.
  await banner.getByRole('button', { name: 'Vorgang wiederherstellen' }).click();
  await expect(mismatchDialog).toBeVisible();
  await mismatchDialog.getByRole('button', { name: 'Verknüpften Vorgang öffnen' }).click();
  await expect(mismatchDialog).toHaveCount(0);
  await expect(banner).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.eval('project.id'))).toBe('syn-osint');
  await expect.poll(() => page.evaluate(() => window.eval(`(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(CASE_STORE_KEY) || '{}');
      return parsed.cases?.find(c => c.id === 'syn-osint')?.modules?.find(m => m.id === 'syn-email')?.narrative || '';
    } catch { return ''; }
  })()`))).toContain('Geretteter Entwurf nach Unterbrechung V326.');
  expect(await page.evaluate(() => window.eval(`(() => {
    const parsed = JSON.parse(localStorage.getItem(CASE_STORE_KEY) || '{}');
    return parsed.cases?.find(c => c.id === 'syn-osint-b')?.modules?.find(m => m.id === 'b-mail')?.narrative || '';
  })()`))).toBe('Vorgang B Text.');

  const closed = report.waitForEvent('close', { timeout: 8000 });
  await report.locator('#closePreviewButton').click();
  await closed;
});
