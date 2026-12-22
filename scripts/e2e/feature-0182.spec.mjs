import {sectionTool,outline,moveSection} from './live-report-helpers.mjs';
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

// Synthetic data only. Covers the 0.18.2 entity-type change fixes.
async function emptyCanvas(page) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(() => window.eval(`project=normalizeProject(${JSON.stringify({ id: 'f0182-synthetic', version: 6,
    case: { caseNumber: 'SYNTHETIC-0182', providedInfo: 'Künstliche Ausgangsangabe.' }, modules: [],
    canvas: { coordinateVersion: 2, positions: {}, connections: [] } })});workView='canvas';showWorkarea();resetHistory();renderCanvas();`));
}
async function dropImage(page) {
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 64;
    canvas.getContext('2d').fillRect(0, 0, 32, 32);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const rect = document.querySelector('#graphSurface').getBoundingClientRect();
    await window.eval('addCanvasFiles')([new File([blob], 'screenshot-profil.png', { type: 'image/png' })], rect.left + 300, rect.top + 300);
  });
  await expect.poll(() => page.evaluate(() => window.eval('project.modules.length'))).toBe(1);
  return page.evaluate(() => window.eval('project.modules[0].id'));
}
const moduleState = page => page.evaluate(() => window.eval('JSON.parse(JSON.stringify({type:project.modules[0].type,values:project.modules[0].values,narrative:project.modules[0].narrative,images:project.modules[0].images.length,label:moduleDisplayLabel(project.modules[0])}))'));

test('image entity changed to TikTok drops untouched image placeholders and regenerates its text', async ({ page }) => {
  await emptyCanvas(page);
  const id = await dropImage(page);
  await page.evaluate(id => window.openModuleDetails(id, 'data'), id);
  const before = await moduleState(page);
  expect(before.narrative).toContain('Rechercheunterlage');
  await page.locator('#entityTypeSelect').selectOption('tiktok');
  const after = await moduleState(page);
  expect(after.type).toBe('tiktok');
  expect(after.images).toBe(1);
  expect(after.values.needsClassification).toBeFalsy();
  expect(JSON.stringify(after.values)).not.toContain('Rechercheunterlage');
  expect(after.values.source || '').not.toBe('Lokal abgelegte Datei');
  expect(after.narrative).not.toContain('Rechercheunterlage');
  expect(after.narrative).not.toContain('Lokal abgelegte Datei');
});

test('own edits survive an entity-type change', async ({ page }) => {
  await emptyCanvas(page);
  const id = await dropImage(page);
  await page.evaluate(id => { const m = window.eval('project.modules[0]'); m.values.description = 'Eigene Beschreibung des Fundes'; m.values.source = 'Eigene Quelle'; m.narrative = 'Eigener Berichtstext.'; m.autoText = false; window.openModuleDetails(id, 'data'); }, id);
  await page.locator('#entityTypeSelect').selectOption('tiktok');
  const after = await moduleState(page);
  expect(after.values.description).toBe('Eigene Beschreibung des Fundes');
  expect(after.values.source).toBe('Eigene Quelle');
  expect(after.narrative).toBe('Eigener Berichtstext.');
});

test('inspector type list offers the same platform presets as the canvas picker', async ({ page }) => {
  await emptyCanvas(page);
  const id = await dropImage(page);
  await page.evaluate(id => window.openModuleDetails(id, 'data'), id);
  const values = await page.locator('#entityTypeSelect option').evaluateAll(options => options.map(option => option.value));
  const picker = await page.locator('#entityTypePicker option').evaluateAll(options => options.map(option => option.value));
  expect(values.sort()).toEqual(picker.sort());
  await page.locator('#entityTypeSelect').selectOption('preset:threads');
  let state = await moduleState(page);
  expect(state.type).toBe('genericAccount');
  expect(state.label).toBe('Threads');
  expect(state.values.platform).toBe('Threads');
  await expect(page.locator('#entityTypeSelect')).toHaveValue('preset:threads');
  // Switching between presets replaces the old preset, it never mixes them.
  await page.locator('#entityTypeSelect').selectOption('preset:bluesky');
  state = await moduleState(page);
  expect(state.label).toBe('Bluesky');
  expect(state.values.platform).toBe('Bluesky');
  await page.locator('#entityTypeSelect').selectOption('tiktok');
  state = await moduleState(page);
  expect(state.label).toBe('TikTok');
  expect(state.values.entityPresetLabel).toBeFalsy();
  expect(state.values.platform || '').not.toBe('Bluesky');
});

async function threeInARow(page) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(() => window.eval(`project=normalizeProject(${JSON.stringify({ id: 'f0182-layers', version: 6,
    case: { caseNumber: 'SYNTHETIC-0182', providedInfo: 'Künstliche Ausgangsangabe.' },
    modules: [
      { id: 'A', type: 'instagram', values: { username: 'probe.links', includeInReport: true }, narrative: 'A.', autoText: false, images: [], attachments: [] },
      { id: 'B', type: 'facebook', values: { profileName: 'Probe Mitte', includeInReport: true }, narrative: 'B.', autoText: false, images: [], attachments: [] },
      { id: 'C', type: 'xProfile', values: { username: 'probe_rechts', includeInReport: true, derivedFromId: 'A', relationType: 'derived', relationBasis: ['username'] }, narrative: 'C.', autoText: false, images: [], attachments: [] },
    ],
    canvas: { coordinateVersion: 2, positions: { 'case-information-root': { x: -900, y: -900 }, A: { x: 0, y: 0 }, B: { x: 520, y: 0 }, C: { x: 1040, y: 0 } }, connections: [] } })});workView='canvas';showWorkarea();resetHistory();renderCanvas();fitCanvasToView('auto');`));
}

test('connection lines run behind entities; labels stay clickable above them', async ({ page }) => {
  await threeInARow(page);
  // A point where the A→C line crosses entity B must hit B, not the line.
  const hit = await page.evaluate(() => {
    const path = document.querySelector('#graphEdges .graph-edge-hitbox[data-edge-select="C"]');
    const box = document.querySelector('[data-graph-node="B"]').getBoundingClientRect();
    for (let i = 0; i <= 200; i++) {
      const p = path.getPointAtLength(path.getTotalLength() * i / 200), q = new DOMPoint(p.x, p.y).matrixTransform(path.getScreenCTM());
      if (q.x > box.left + 20 && q.x < box.right - 20 && q.y > box.top + 10 && q.y < box.bottom - 10)
        return { node: document.elementFromPoint(q.x, q.y)?.closest('[data-graph-node]')?.dataset.graphNode || null, edge: !!document.elementFromPoint(q.x, q.y)?.closest('#graphEdges') };
    }
    return null;
  });
  expect(hit).toEqual({ node: 'B', edge: false });
  expect(await page.locator('#graphEdges .graph-edge-label').count()).toBe(0);
  const label = page.locator('#graphEdgeOverlay .graph-edge-label[data-edge-select="C"]');
  await expect(label).toHaveCount(1);
  // Lines stay below the entities, the overlay above them.
  const order = await page.evaluate(() => ['#graphEdges', '[data-graph-node="B"]', '#graphEdgeOverlay'].map(s => Number(getComputedStyle(document.querySelector(s)).zIndex)));
  expect(order[0]).toBeLessThan(order[1]);
  expect(order[1]).toBeLessThan(order[2]);
  await label.click({ force: true });
  await expect.poll(() => page.evaluate(() => window.eval('selectedEdgeTargetId'))).toBe('C');
  await expect(page.locator('#graphEdgeOverlay .graph-edge-remove[data-remove-edge="C"]')).toHaveCount(1);
  await expect(page.locator('#graphEdgeOverlay .graph-edge-endpoint')).toHaveCount(2);
  await expect(page.locator('#graphEdges .graph-edge-group.selected[data-edge-key="primary:C"]')).toHaveCount(1);
});

async function exportCase(page) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 300; canvas.height = 200;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#123456'; ctx.fillRect(0, 0, 300, 200);
    const dataUrl = canvas.toDataURL('image/png');
    const m = (id, type, values, extra = {}) => ({ id, type, values: { includeInReport: true, ...values }, narrative: `Berichtstext ${id}.`, autoText: false, images: [], attachments: [], ...extra });
    window.eval(`project=normalizeProject(${JSON.stringify({ id: 'f0182-export', version: 6,
      case: { caseNumber: 'SYNTHETIC-HTML-1', subject: 'Künstlicher Exportfall', providedInfo: 'Künstliche Ausgangsangabe probe.start.' },
      modules: [
        m('insta', 'instagram', { username: 'probe.start', internalNotes: 'GEHEIM-NOTIZ nicht exportieren', derivedFromId: 'case-information-root', relationType: 'derived' }),
        m('fb', 'facebook', { profileName: 'Probe Ziel', derivedFromId: 'insta', relationType: 'derived', relationBasis: ['profileImage', 'payment'] }, { images: [{ id: 'img1', name: 'profilbild.png', caption: 'Synthetisches Bild', type: 'image/png', dataUrl }] }),
        m('aside', 'urlEntity', { url: 'https://example.test/nebenfund', includeInReport: false, derivedFromId: 'fb', relationType: 'derived' }),
        m('note', 'freeText', { canvasNote: true, includeInReport: false, heading: 'Zettel', text: 'Interner Zettel mit Arbeitsgedanken' }),
        m('</script><script>alert(1)</script>', 'xProfile', { username: '<img src=x onerror=alert(2)>' }),
      ],
      canvas: { coordinateVersion: 2, positions: { 'case-information-root': { x: -700, y: 0 }, insta: { x: 0, y: 0 }, fb: { x: 600, y: 0 }, aside: { x: 1200, y: 0 }, note: { x: 0, y: 500 }, '</script><script>alert(1)</script>': { x: 600, y: 500 } },
        connections: [{ id: 'c1', sourceId: 'insta', targetId: '</script><script>alert(1)</script>', relationType: 'linked', includeInReport: true }],
        groups: [{ id: 'g1', title: 'Künstliche Gruppe', color: '#315e94', x: -40, y: -40, width: 1300, height: 420, members: ['insta', 'fb'] }] } })});workView='canvas';showWorkarea();resetHistory();renderCanvas();`);
  });
}
async function renderExport(page, options) {
  return page.evaluate(async options => window.eval('CanvasExport').render(await window.eval('buildCanvasHtmlView')(options), window.eval('sha256Base64')), options);
}
async function openExport(browser, html) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const viewer = await context.newPage();
  const requests = [], errors = [], dialogs = [];
  viewer.on('request', request => { if (!request.url().startsWith('data:') && request.url() !== 'about:blank') requests.push(request.url()); });
  viewer.on('pageerror', error => errors.push(error.message));
  viewer.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  viewer.on('dialog', dialog => { dialogs.push(dialog.message()); dialog.dismiss(); });
  await viewer.setContent(html);
  return { viewer, context, requests, errors, dialogs };
}
// Every card lies completely inside the window.
const allVisible = viewer => viewer.evaluate(() => [...document.querySelectorAll('.graph-node')].every(node => {
  const r = node.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }));

test('HTML export: the full-screen canvas as a read-only, zoomable file', async ({ page, browser }) => {
  await exportCase(page);
  const html = await renderExport(page, {});
  expect(html).toContain('http-equiv="Content-Security-Policy"');
  expect(html).not.toContain('GEHEIM-NOTIZ');
  expect(html).not.toContain('Interner Zettel');
  const markup = html.replace(/<style>[\s\S]*?<\/style>/giu, '');
  expect(markup).not.toMatch(/<script>alert|<img src=x|contenteditable/);
  expect(markup).toContain('&lt;img src=x onerror=alert(2)&gt;'); // shown as text
  const { viewer, context, requests, errors, dialogs } = await openExport(browser, html);
  // Same cards as the canvas: root, Instagram, Facebook, web finding, hostile title.
  await expect(viewer.locator('.graph-node')).toHaveCount(5);
  await expect(viewer.locator('.graph-node .graph-node-header')).toHaveCount(5);
  await expect(viewer.locator('.graph-node.case-root')).toHaveCount(1);
  await expect(viewer.locator('#graphNodes button, #graphNodes input, #graphNodes textarea')).toHaveCount(0);
  await expect(viewer.locator('.graph-report-toggle.canvas-only')).toHaveCount(1);
  await expect(viewer.locator('.graph-entity-image img')).toHaveCount(1);
  expect(await viewer.locator('.graph-entity-image img').getAttribute('src')).toMatch(/^data:image\/jpeg;base64,/);
  await expect(viewer.locator('svg.graph-edges:not(.graph-edge-overlay) .graph-edge')).toHaveCount(4);
  await expect(viewer.locator('.graph-edge-overlay .graph-edge-label')).toHaveCount(4);
  await expect(viewer.locator('.canvas-group')).toHaveCount(1);
  await expect(viewer.locator('.graph-node[data-graph-node="fb"]')).toContainText('Probe Ziel');
  // Lines end at the measured card border.
  const gap = await viewer.evaluate(() => {
    const path = [...document.querySelectorAll('svg.graph-edges .graph-edge')].find(p => /fb/.test('') || true);
    const node = document.querySelector('[data-graph-node="fb"]').getBoundingClientRect();
    return Math.min(...[...document.querySelectorAll('svg.graph-edges:not(.graph-edge-overlay) .graph-edge')].map(p => {
      const end = p.getPointAtLength(p.getTotalLength()), q = new DOMPoint(end.x, end.y).matrixTransform(p.getScreenCTM());
      return Math.min(Math.abs(q.x - node.left), Math.abs(q.x - node.right)) + (q.y >= node.top - 2 && q.y <= node.bottom + 2 ? 0 : 999);
    }));
  });
  expect(gap).toBeLessThan(3);
  expect(await allVisible(viewer)).toBe(true);
  await viewer.mouse.move(700, 450);
  await viewer.mouse.wheel(0, -1500);
  expect(await allVisible(viewer)).toBe(false);
  await viewer.getByRole('button', { name: 'Alles anzeigen' }).click();
  expect(await allVisible(viewer)).toBe(true);
  await viewer.mouse.move(700, 450); await viewer.mouse.down(); await viewer.mouse.move(300, 300, { steps: 5 }); await viewer.mouse.up();
  await viewer.keyboard.press('0');
  expect(await allVisible(viewer)).toBe(true);
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
  expect(dialogs).toEqual([]);
  await context.close();
});

test('HTML export options: internal notes on request, report-only scope', async ({ page, browser }) => {
  await exportCase(page);
  const internal = await renderExport(page, { includeInternal: true });
  expect(internal).toContain('GEHEIM-NOTIZ');
  expect(internal).toContain('Interner Zettel');
  const reportOnly = await renderExport(page, { onlyReport: true });
  expect(reportOnly).not.toContain('example.test/nebenfund');
  const { viewer, context, errors } = await openExport(browser, reportOnly);
  await expect(viewer.locator('.graph-node')).toHaveCount(4);
  await expect(viewer.locator('.graph-report-toggle.canvas-only')).toHaveCount(0);
  expect(errors).toEqual([]);
  await context.close();
});

test('HTML export: clicking a card shows its details like the research overview', async ({ page, browser }) => {
  await exportCase(page);
  await page.evaluate(() => window.eval(`project.modules.find(m => m.id === 'fb').attachments.push({ id: 'att1', name: 'chat-verlauf.pdf', type: 'application/pdf', size: 2048, sha256: '${'ab'.repeat(32)}' })`));
  const html = await renderExport(page, {});
  expect(html).not.toContain('GEHEIM-NOTIZ');
  const { viewer, context, requests, errors, dialogs } = await openExport(browser, html);
  const panel = viewer.locator('#details');
  await expect(panel).toBeHidden();
  const clickCard = async id => {
    const box = await viewer.locator(`[data-graph-node="${id}"]`).boundingBox();
    await viewer.mouse.click(box.x + box.width / 2, box.y + 12);
  };
  await clickCard('fb');
  await expect(panel).toBeVisible();
  await expect(panel.locator('h2')).toHaveText('Probe Ziel');
  await expect(panel.locator('dl')).toContainText('Probe Ziel');
  await expect(panel.locator('figure img')).toHaveCount(1);
  expect(await panel.locator('figure img').getAttribute('src')).toMatch(/^data:image\/jpeg;base64,/);
  await expect(panel).toContainText('chat-verlauf.pdf');
  await expect(panel).toContainText(`SHA-256 ${'ab'.repeat(32)}`);
  await expect(viewer.locator('[data-graph-node="fb"]')).toHaveClass(/export-selected/);
  // The panel sits below the zoom buttons and inside the window.
  const [panelBox, controls] = [await panel.boundingBox(), await viewer.locator('.export-controls').boundingBox()];
  expect(panelBox.y).toBeGreaterThanOrEqual(controls.y + controls.height);
  expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(1440);
  // Connections lead to the neighbouring card; internal notes stay out.
  await panel.locator('.export-link').first().click();
  await expect(panel.locator('h2')).toHaveText('probe.start');
  await expect(panel.getByRole('button', { name: 'Details schließen' })).toBeFocused();
  await viewer.keyboard.press('Tab');
  await expect(panel.locator('.export-link').first()).toBeFocused();
  await expect(panel).not.toContainText('GEHEIM');
  await expect(panel).not.toContainText('Interne Notiz');
  await expect(viewer.locator('[data-graph-node="insta"]')).toHaveClass(/export-selected/);
  // Escape closes and returns focus to the card; Enter opens it again.
  await viewer.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(viewer.locator('[data-graph-node="insta"]')).toBeFocused();
  await viewer.keyboard.press('Enter');
  await expect(panel.locator('h2')).toHaveText('probe.start');
  // A drag that starts on a card pans and opens nothing new.
  await viewer.keyboard.press('Escape');
  const box = await viewer.locator('[data-graph-node="fb"]').boundingBox();
  await viewer.mouse.move(box.x + 30, box.y + 12); await viewer.mouse.down(); await viewer.mouse.move(box.x - 200, box.y + 80, { steps: 6 }); await viewer.mouse.up();
  await expect(panel).toBeHidden();
  // Hostile titles and values are shown as plain text.
  await viewer.getByRole('button', { name: 'Alles anzeigen' }).click();
  await clickCard('</script><script>alert(1)</script>');
  await expect(panel).toBeVisible();
  // The chosen card is moved out from under the panel.
  const [hostileCard, side] = [await viewer.locator('[data-graph-node="</script><script>alert(1)</script>"]').boundingBox(), await panel.boundingBox()];
  expect(hostileCard.x + hostileCard.width).toBeLessThanOrEqual(side.x);
  await expect(panel.locator('dl')).toContainText('<img src=x onerror=alert(2)>');
  await expect(panel.locator('dl img')).toHaveCount(0);
  // The case root lists the case data.
  await viewer.keyboard.press('Escape');
  await viewer.getByRole('button', { name: 'Alles anzeigen' }).click();
  await clickCard('case-information-root');
  await expect(panel).toContainText('SYNTHETIC-HTML-1');
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
  expect(dialogs).toEqual([]);
  await context.close();
  // With internal notes chosen, the note appears in the details too.
  const internal = await openExport(browser, await renderExport(page, { includeInternal: true }));
  const box2 = await internal.viewer.locator('[data-graph-node="insta"]').boundingBox();
  await internal.viewer.mouse.click(box2.x + box2.width / 2, box2.y + 12);
  await expect(internal.viewer.locator('#details')).toContainText('Interne Notiz');
  await expect(internal.viewer.locator('#details .export-note')).toHaveText('GEHEIM-NOTIZ nicht exportieren');
  expect(internal.errors).toEqual([]);
  await internal.context.close();
});

test('HTML export excludes open file previews and report-excluded images and keeps the originating case', async ({ page }) => {
  await exportCase(page);
  const html = await page.evaluate(async () => {
    const owner = window.eval('project');
    const [first] = owner.modules;
    const file = { id: 'open-text', name: 'Beleg.txt', type: 'text/plain', dataUrl: 'data:text/plain;base64,YQ==' };
    first.attachments = [file];
    first.values.documentPreviewOpen = true;
    window.eval('textAttachmentCache').set(file, 'INHALT-DES-GEOEFFNETEN-BELEGS');
    owner.modules.find(module => module.id === 'fb').images[0].name = 'PRIVATES-BILD.png';
    owner.modules.find(module => module.id === 'fb').images[0].includeInReport = false;
    const result = window.eval('buildCanvasHtmlView')({ onlyReport: true });
    window.eval('project=defaultProject();project.case.caseNumber="ANDERER-OFFENER-VORGANG"');
    return window.eval('CanvasExport').render(await result, window.eval('sha256Base64'));
  });
  expect(html).toContain('SYNTHETIC-HTML-1');
  expect(html).toContain('Beleg.txt');
  for (const text of ['ANDERER-OFFENER-VORGANG', 'INHALT-DES-GEOEFFNETEN-BELEGS', 'PRIVATES-BILD.png', 'GEHEIM-NOTIZ']) {
    expect(html).not.toContain(text);
  }
});

test('HTML export from the toolbar downloads one file', async ({ page }) => {
  await exportCase(page);
  await page.locator('#canvasOverviewSelect').selectOption('html-export');
  await expect(page.locator('dialog.canvas-action-dialog')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.locator('dialog.canvas-action-dialog button[type="submit"]').click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('OSINT-Canvas_SYNTHETIC-HTML-1.html');
});

test('full-screen toolbar hides behind a small button, keeps the view and is remembered', async ({ page }) => {
  await threeInARow(page);
  await page.evaluate(() => { try { localStorage.removeItem('osint-berichtsbaukasten.canvas-toolbar-hidden.v1'); } catch {} });
  await page.locator('#openCanvasFullscreenButton').click();
  const toolbar = page.locator('#canvasFocusToolbar'), reveal = page.locator('#showCanvasToolbarButton');
  await expect(toolbar).toBeVisible();
  await expect(reveal).toBeHidden();
  const view = () => page.evaluate(() => ({ x: document.querySelector('#graphViewport').scrollLeft, y: document.querySelector('#graphViewport').scrollTop, zoom: window.eval('canvasZoom'),
    node: Math.round(document.querySelector('[data-graph-node="B"]').getBoundingClientRect().top) }));
  // Entering full screen restores the view after two frames; measure once settled.
  let before = await view();
  await expect.poll(async () => { await page.waitForTimeout(250); const now = await view(); const same = JSON.stringify(now) === JSON.stringify(before); before = now; return same; }).toBe(true);
  await page.locator('#hideCanvasToolbarButton').click();
  await expect(toolbar).toBeHidden();
  await expect(reveal).toBeVisible();
  await expect(reveal).toBeFocused();
  expect(await view()).toEqual(before); // nothing jumps
  const box = await reveal.boundingBox(), size = page.viewportSize();
  expect(box.width).toBeLessThanOrEqual(40);
  expect(box.y).toBeLessThan(20);
  expect(box.x + box.width).toBeGreaterThan(size.width - 30);
  // Remembered across closing and reopening full screen; normal view unaffected.
  await page.keyboard.press('Escape');
  await expect(page.locator('body')).not.toHaveClass(/canvas-fullscreen/);
  await expect(page.locator('body')).not.toHaveClass(/canvas-toolbar-hidden/);
  await page.locator('#openCanvasFullscreenButton').click();
  await expect(toolbar).toBeHidden();
  await reveal.click();
  await expect(toolbar).toBeVisible();
  await expect(page.locator('#hideCanvasToolbarButton')).toBeFocused();
  // Keyboard shortcut toggles, but never while typing.
  await page.keyboard.press('ControlOrMeta+Shift+L');
  await expect(toolbar).toBeHidden();
  await page.keyboard.press('ControlOrMeta+Shift+L');
  await expect(toolbar).toBeVisible();
  await page.evaluate(() => window.openModuleDetails('A', 'data'));
  await page.locator('#inspector input:not([type=checkbox])').first().focus();
  await page.keyboard.press('ControlOrMeta+Shift+L');
  await expect(toolbar).toBeVisible();
});

test('hidden toolbar: reveal button readable in light and dark theme', async ({ page }) => {
  await threeInARow(page);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => window.eval(`applyTheme(${JSON.stringify(theme)})`), theme);
    await page.locator('#openCanvasFullscreenButton').click();
    await page.evaluate(() => window.eval('setCanvasToolbarHidden(true, { remember: false })'));
    const colors = await page.locator('#showCanvasToolbarButton').evaluate(button => { const style = getComputedStyle(button); return [style.color, style.backgroundColor]; });
    expect(colors[0]).not.toBe(colors[1]);
    await page.evaluate(() => window.eval('exitCanvasFullscreen()'));
  }
});

test('the case header stays compact in canvas and report, including after reload', async ({ page }, info) => {
  await threeInARow(page);
  await page.evaluate(() => localStorage.setItem('osint-berichtsbaukasten.compact-header.v1', '0'));
  await threeInARow(page);

  const nav = page.getByRole('navigation', { name: 'Vorgangsnavigation' });
  const bounds = async selector => {
    const box = await page.locator(selector).boundingBox();
    const header = await (selector==='.document-shell'?page.locator('.preview-toolbar'):nav).boundingBox();
    const { height, width } = page.viewportSize();
    expect(box.y - header.y - header.height).toBeGreaterThanOrEqual(0);
    expect(box.y - header.y - header.height).toBeLessThanOrEqual(18);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    expect(header.x + header.width).toBeLessThanOrEqual(width);
  };
  await expect(page.locator('#toggleCompactHeaderButton, .builder-heading, #activeCaseSubtitle')).toHaveCount(0);
  for (const id of ['#backToCasesButton', '#activeCaseTitle', '#activeCaseMode', '#toggleCasePanelButton', '#toggleInspectorPanelButton', '[data-work-view="report"]']) {
    await expect(nav.locator(id)).toBeVisible();
  }

  for (const theme of ['light', 'dark', 'system']) {
    await page.locator('#themeSelect').selectOption(theme);
    const compact = await nav.boundingBox();
    expect(compact.height).toBeLessThanOrEqual(46);
    await bounds('.canvas-workbench');
    await nav.screenshot({ path: info.outputPath(`Vorgangsleiste-${theme}.png`) });
    await nav.getByRole('tab', { name: 'Bericht', exact:true }).click();
    await bounds('.document-shell');
    expect((await nav.boundingBox()).height).toBe(compact.height);
    await page.locator('#closePreviewButton').click();
  }

  // In a narrow window the actions wrap and the panels still start below them.
  await page.setViewportSize({ width: 780, height: 650 });
  await bounds('.canvas-workbench');
  await nav.getByRole('button', { name: 'Falldaten', exact: true }).click();
  const panel = page.locator('.case-panel');
  await expect(panel.getByRole('heading', { name: 'Falldaten', exact: true })).toBeVisible();
  await expect(panel.getByText('Schritt 1', { exact: true })).toHaveCount(0);
  await bounds('.case-panel');
  await panel.getByRole('button', { name: 'Falldaten schließen', exact: true }).click();
  await nav.getByRole('tab', { name: 'Bericht', exact:true }).click();
  await bounds('.document-shell');
});

test('OSINT always shows its report and preserves older data and per-card inclusion', async ({ page }) => {
  await threeInARow(page);
  await page.evaluate(() => {
    localStorage.setItem('osint-berichtsbaukasten.report-enabled-default.v1', '0');
    window.eval(`project.reportEnabled=false;project.report.intro.text='Synthetische Einleitung.';project.modules[1].values.includeInReport=false;renderAll();`);
  });
  const reportData = () => page.evaluate(() => window.eval('JSON.stringify({report:project.report,modules:project.modules.map(m=>({n:m.narrative,i:m.values.includeInReport,r:m.values.relationIncludeInReport}))})'));
  const before = await reportData();
  await expect(page.locator('#toggleReportModeButton')).toHaveCount(0);
  await expect(page.locator('#printButton')).toBeVisible();
  await expect(page.locator('.graph-report-toggle')).toHaveCount(3);
  await expect(page.locator('[data-graph-node="B"] .graph-report-toggle')).toHaveText('○ Nur Canvas');

  await page.evaluate(() => window.openModuleDetails('C', 'report'));
  await expect(page.locator('[data-inspector-tab="report"]')).toHaveAttribute('aria-selected', 'true');
  await page.locator('[data-inspector-tab="data"]').click();
  await expect(page.locator('#includeInReportDataCheckbox')).toBeVisible();
  await page.locator('[data-inspector-tab="relation"]').click();
  await expect(page.locator('#primaryRelationReportCheckbox')).toBeVisible();
  await page.evaluate(() => window.eval('openCanvasHtmlExportDialog()'));
  await expect(page.locator('input[name="includeInternal"]')).toBeVisible();
  await expect(page.locator('input[name="onlyReport"]')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.locator('[data-work-view="report"]').click();
  await expect(page.locator('#previewContent')).toBeVisible();
  await (await outline(page)).locator('[data-outline-filter=all]').click();
  await expect(page.locator('#documentOutline .live-nav-row button[title="In Bericht aufnehmen"],#documentOutline .live-nav-row button[title="Aus Bericht entfernen"]')).toHaveCount(3);
  expect(await reportData()).toBe(before);
  expect(await page.evaluate(() => window.eval('normalizeProject(JSON.parse(JSON.stringify(project))).reportEnabled'))).toBe(false);
  expect(await page.evaluate(() => window.eval(`normalizeProject({id:'other',version:6,case:{},modules:[]}).reportEnabled`))).toBe(true);
  expect(await page.evaluate(() => { try { window.eval(`normalizeProject({id:'bad',version:6,case:{},modules:[],reportEnabled:'nein'})`); return 'accepted'; } catch { return 'rejected'; } })).toBe('rejected');

  await page.evaluate(() => window.eval(`project.modules[2].values.relationBasis=['username','profileImage'];syncReportGraph({notify:true});`));
  expect(await page.evaluate(() => window.eval('reportGraphPendingIds().length'))).toBeGreaterThan(0);
  await expect(page.locator('#toast')).toContainText('Berichtsvorschlag');
  await expect(page.locator('#toast button')).toHaveText('Ansehen');

  await page.evaluate(() => window.createNewProject('osint'));
  expect(await page.evaluate(() => window.eval('project.reportEnabled'))).toBe(true);
});
