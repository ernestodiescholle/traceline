// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { readFile } from 'node:fs/promises';
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';
import { openTools } from './live-report-helpers.mjs';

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
