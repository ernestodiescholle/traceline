// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';

test('Windows WebView path uses layout zoom and keeps the canvas present while panning', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'platform', { configurable: true, get: () => 'Win32' }));
  await page.goto('/');
  await openSyntheticOsint(page);
  await expect(page.locator('[data-graph-node="syn-tiktok"]')).toBeAttached({ timeout: 15_000 });
  const initial = await page.evaluate(() => ({
    mode: document.documentElement.dataset.canvasScaleMode,
    transform: document.querySelector('#graphSurface').style.transform,
    zoom: document.querySelector('#graphSurface').style.zoom,
  }));
  expect(initial).toEqual({ mode: 'layout', transform: 'none', zoom: '1' });
  await page.evaluate(() => window.eval('applyCanvasZoom(.8)'));
  await expect.poll(() => page.locator('#graphSurface').evaluate(node => node.style.zoom)).toBe('0.8');
  const viewport = page.locator('#graphViewport');
  const box = await viewport.boundingBox();
  const beforePan = await viewport.evaluate(node => ({ left: node.scrollLeft, top: node.scrollTop }));
  await page.mouse.move(box.x + 70, box.y + 70);
  await page.mouse.down();
  await page.mouse.move(box.x + 190, box.y + 130, { steps: 12 });
  await page.mouse.up();
  const afterPan = await viewport.evaluate(node => ({ left: node.scrollLeft, top: node.scrollTop }));
  expect(afterPan).not.toEqual(beforePan);
  await expect(page.locator('#graphSurface')).toBeVisible();
  await expect(page.locator('[data-graph-node="syn-tiktok"]')).toBeAttached();
});

// Fresh Playwright storage only; never load the user's native cases.
for (const theme of ['light', 'dark', 'system']) {
  test(`canvas pan cost and stable hover geometry: ${theme}`, async ({ page }, testInfo) => {
    await page.addInitScript(theme => localStorage.setItem('osint-berichtsbaukasten.theme.v1', theme), theme);
    await page.goto('/');
    await page.waitForFunction(() => !document.body.inert);
    const metrics = [];
    for (const count of [20, 100, 200]) {
      await page.evaluate(count => {
        const modules = Array.from({ length: count }, (_, i) => ({
          id: `perf-${i}`, type: 'instagram', autoText: false, narrative: '', images: [], attachments: [],
          values: { username: `synthetic_${i}`, displayName: 'Ein längerer künstlicher Anzeigename für den Hover-Test', internalNotes: 'Rein künstlicher Performancefall. Keine Recherche und keine Nutzerdaten.', derivedFromId: i ? `perf-${i - 1}` : 'case-information-root', relationBasis: ['username'] },
        }));
        const positions = Object.fromEntries(modules.map((m, i) => [m.id, { x: 200 + i % 10 * 380, y: Math.floor(i / 10) * 360 }]));
        window.eval(`scheduleSave = () => {}; project = normalizeProject(${JSON.stringify({ id: 'perf-test', version: 6, case: { caseNumber: 'SYNTHETIC' }, modules, canvas: { coordinateVersion: 2, positions } })}); workView = 'canvas'; miniMapVisible = true; elements.canvasMiniMap.hidden = false; showWorkarea(); canvasZoom = 1; updateCanvasTransform(); goToCanvasOrigin();`);
      }, count);
      await page.waitForTimeout(150);
      // Warm the geometry once; the measured workload is viewport-only updates.
      await page.evaluate(() => window.renderCanvasMiniMap());
      metrics.push(await page.evaluate(async count => {
        const original = window.graphNodeDimensions;
        let reads = 0, replacements = 0;
        window.graphNodeDimensions = (...args) => { reads++; return original(...args); };
        const map = document.querySelector('#canvasMiniMap');
        const observer = new MutationObserver(records => { replacements += records.filter(r => r.type === 'childList').length; });
        observer.observe(map, { childList: true, subtree: true });
        const begin = performance.now();
        // Identical baseline/optimized workload: viewport-only updates.
        for (let i = 0; i < 100; i++) window.renderCanvasMiniMap(true);
        const map100Ms = performance.now() - begin;
        await Promise.resolve();
        observer.disconnect();
        window.graphNodeDimensions = original;
        return { count, map100Ms: +map100Ms.toFixed(2), nodeDimensionReads: reads, mapChildReplacements: replacements };
      }, count));
    }
    await page.evaluate(() => window.eval(`selectedModuleId = null; renderCanvas(); elements.graphViewport.scrollLeft = CANVAS_ORIGIN.x + 100; elements.graphViewport.scrollTop = CANVAS_ORIGIN.y - 30;`));
    await page.waitForTimeout(150);
    const node = page.locator('[data-graph-node="perf-0"]');
    await page.mouse.move(5, 5);
    const before = await node.boundingBox();
    const headingBefore = await node.locator('.graph-node-heading').boundingBox();
    await node.locator('.graph-node-heading').hover();
    const after = await node.boundingBox();
    const headingAfter = await node.locator('.graph-node-heading').boundingBox();
    if (!process.env.CANVAS_PERF_BASELINE) {
      expect(after.height).toBe(before.height);
      expect(after.width).toBe(before.width);
      expect(headingAfter.width).toBe(headingBefore.width);
      for (const measurement of metrics) {
        expect(measurement.nodeDimensionReads).toBe(0);
        expect(measurement.mapChildReplacements).toBe(0);
      }
    }
    // Actual wheel events over a node, not only synthetic dispatches.
    await page.evaluate(() => {
      window.perfMapSvg = document.querySelector('#canvasMiniMap svg');
      window.perfEdges = document.querySelector('#graphEdges').firstElementChild;
      window.perfPositions = window.eval('JSON.stringify(project.canvas.positions)');
      window.perfZoom = window.eval('canvasZoom');
      window.perfScroll = document.querySelector('#graphViewport').scrollTop;
    });
    for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 24); await page.waitForTimeout(17); }
    await page.waitForTimeout(150);
    const pan = await page.evaluate(() => ({
      moved: document.querySelector('#graphViewport').scrollTop - window.perfScroll,
      sameMap: window.perfMapSvg === document.querySelector('#canvasMiniMap svg'),
      sameEdges: window.perfEdges === document.querySelector('#graphEdges').firstElementChild,
      samePositions: window.perfPositions === window.eval('JSON.stringify(project.canvas.positions)'),
      sameZoom: window.perfZoom === window.eval('canvasZoom'),
    }));
    expect(pan.moved).toBeGreaterThan(0);
    expect(pan.sameEdges && pan.samePositions && pan.sameZoom).toBe(true);
    if (!process.env.CANVAS_PERF_BASELINE) expect(pan.sameMap).toBe(true);
    if (!process.env.CANVAS_PERF_BASELINE) {
      // A size change must still rebuild the map and attached edge geometry.
      await page.evaluate(() => {
        window.perfMapBeforeResize = document.querySelector('#canvasMiniMap svg');
        window.perfPathBeforeResize = document.querySelector('[data-edge-target="perf-1"] .graph-edge').getAttribute('d');
        document.querySelector('[data-graph-node="perf-0"]').style.width = '650px';
      });
      await expect.poll(() => page.evaluate(() => window.perfMapBeforeResize !== document.querySelector('#canvasMiniMap svg'))).toBe(true);
      expect(await page.locator('[data-edge-target="perf-1"] .graph-edge').getAttribute('d')).not.toBe(await page.evaluate(() => window.perfPathBeforeResize));
      await node.locator('.graph-node-edit').focus();
      await expect(node.locator('.graph-node-edit')).toHaveCSS('opacity', '1');
    }
    await testInfo.attach('canvas-performance.json', { body: JSON.stringify({ theme, metrics, hoverHeightDelta: after.height - before.height, pan }, null, 2), contentType: 'application/json' });
    console.log(JSON.stringify({ engine: testInfo.project.name, theme, metrics, hoverHeightDelta: after.height - before.height, pan }));
  });
}

test('fractional wheel panning accumulates movement without shifting the canvas layers', async ({ page }) => {
  await page.goto('/');
  await openSyntheticOsint(page);
  await expect(page.locator('[data-graph-node="syn-tiktok"]')).toBeAttached();
  const { displacement, styleChanges } = await page.evaluate(async () => {
    const nextFrame = () => new Promise(requestAnimationFrame);
    const viewport = document.querySelector('#graphViewport');
    window.eval('applyCanvasZoom(.8); goToCanvasOrigin();');
    await nextFrame();
    await nextFrame();
    const readPosition = () => window.eval(`({
      x: elements.graphViewport.scrollLeft - canvasViewportOffset.x,
      y: elements.graphViewport.scrollTop - canvasViewportOffset.y,
    })`);
    const start = readPosition();
    const changes = [];
    const observer = new MutationObserver(records => changes.push(...records));
    for (const selector of ['#graphSurface', '#graphScrollArea']) {
      observer.observe(document.querySelector(selector), { attributeFilter: ['style'] });
    }
    for (let i = 0; i < 40; i++) {
      viewport.dispatchEvent(new WheelEvent('wheel', { deltaX: .37, deltaY: -2.43, cancelable: true }));
      await nextFrame();
    }
    window.endCanvasWheelInteraction();
    await nextFrame();
    observer.disconnect();
    const end = readPosition();
    return { displacement: { x: end.x - start.x, y: end.y - start.y }, styleChanges: changes.length };
  });
  expect(Math.abs(displacement.x - 14.8)).toBeLessThanOrEqual(.501);
  expect(Math.abs(displacement.y + 97.2)).toBeLessThanOrEqual(.501);
  expect(styleChanges).toBe(0);
});

test('case media, PDF scroll, zoom and fullscreen retain viewport semantics', async ({ page }, testInfo) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await openSyntheticOsint(page);
  await expect(page.locator('[data-graph-node="syn-brochure"]')).toBeAttached({ timeout: 15_000 });
  await page.evaluate(() => window.eval(`miniMapVisible = true; elements.canvasMiniMap.hidden = false; renderCanvasMiniMap();`));
  await page.evaluate(() => window.eval(`toggleDocumentPreview('syn-brochure', project.modules.find(m => m.id === 'syn-brochure').attachments[0].id)`));
  const pdf = page.locator('[data-graph-node="syn-brochure"] .graph-inline-pdf');
  await expect(pdf.locator('img').first()).toBeAttached();
  await pdf.locator('img').first().evaluate(img => img.decode());
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.evaluate(() => window.eval(`canvasZoom = 1; updateCanvasTransform(); const position = graphNodeSurfacePosition('syn-brochure'); scrollCanvasTo({left: position.x - 100 + canvasViewportOffset.x, top: position.y - 20 + canvasViewportOffset.y});`));
  await pdf.hover({ position: { x: 100, y: 120 } });
  const scrollBefore = await page.locator('#graphViewport').evaluate(el => [el.scrollLeft, el.scrollTop]);
  await page.mouse.wheel(12, 160);
  await expect.poll(() => pdf.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  expect(await page.locator('#graphViewport').evaluate(el => [el.scrollLeft, el.scrollTop])).toEqual(scrollBefore);
  await pdf.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await page.mouse.wheel(15, 140);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.locator('#graphViewport').evaluate(el => [el.scrollLeft, el.scrollTop])).toEqual(scrollBefore);
  const geometry = await page.evaluate(async () => {
    // The app restores the viewport after two animation frames; a fixed timer
    // can sample before that callback under concurrent release-build load.
    const afterLayout = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const snapshot = window.eval('JSON.stringify(project.canvas.positions)');
    const zoom = window.eval('canvasZoom');
    window.eval(`applyCanvasZoom(canvasZoom * 1.2); applyCanvasZoom(canvasZoom / 1.2);`);
    const before = window.eval('captureCanvasView()');
    window.eval('enterCanvasFullscreen()');
    await afterLayout();
    const fullscreen = window.eval('captureCanvasView()');
    window.eval('exitCanvasFullscreen()');
    await afterLayout();
    return { before, fullscreen, after: window.eval('captureCanvasView()'), samePositions: snapshot === window.eval('JSON.stringify(project.canvas.positions)'), zoom, currentZoom: window.eval('canvasZoom') };
  });
  expect(geometry.samePositions).toBe(true);
  console.log(JSON.stringify({ fullscreenGeometry: geometry }));
  expect(geometry.currentZoom).toBeCloseTo(geometry.zoom, 5);
  for (const key of ['centerX', 'centerY']) {
    // Native scroll offsets round to device/CSS pixels in Firefox and WebKit.
    expect(Math.abs(geometry.fullscreen[key] - geometry.before[key])).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.after[key] - geometry.before[key])).toBeLessThanOrEqual(1);
  }
  for (const theme of ['light', 'dark', 'system']) {
    await page.locator('#themeSelect').selectOption(theme);
    await page.screenshot({ path: testInfo.outputPath(`canvas-media-${theme}.png`) });
  }
  expect(errors).toEqual([]);
});
