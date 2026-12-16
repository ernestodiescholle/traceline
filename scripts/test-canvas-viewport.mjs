// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import "../canvas-viewport.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { readAppSource } from './app-source.mjs';

const app = readAppSource();
const positionStart = app.indexOf('function normalizeCanvasPositions(');
const positionsContext = vm.createContext({});
vm.runInContext(app.slice(positionStart, app.indexOf('\nfunction ', positionStart + 1)), positionsContext);
const normalizePositions = positionsContext.normalizeCanvasPositions;
const originalPositions = { n: { x: '-20.25', y: '3e2' } };
assert.equal(JSON.stringify(normalizePositions(originalPositions)), JSON.stringify({ n: { x: -20.25, y: 300 } }));
assert.equal(originalPositions.n.x, '-20.25', 'Normalization must not mutate the imported original');
for (const value of ['', '0xff', null, {}, [], NaN, Infinity, 1e300, '0px;top:0"><img src=x onerror=alert(1)>']) {
  assert.throws(() => normalizePositions({ n: { x: value, y: 0 } }), /Canvas/);
}
for (const positions of [[], { n: null }, { n: { x: 0 } }]) assert.throws(() => normalizePositions(positions), /Canvas/);
// The documented standalone fixture used to fail before its first measurement.
const fixture = readFileSync(new URL('./canvas-performance-fixture.html', import.meta.url), 'utf8');
for (const [, script] of fixture.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(script);

for (const scroll of [-1000000, -200, 0, 900, 1000000]) {
  const result = CanvasViewport.rebaseAxis({ scroll, offset: 800, extent: 6000, viewport: 1200 });
  assert.equal(result.scroll - result.offset, scroll - 800, 'Rebase preserves the logical camera');
  assert.ok(result.scroll > 0 && result.scroll < 4800, 'Browser scrollbar retains space in both directions');
}

const closeTo = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-8, `${message}: ${actual} != ${expected}`);
const surfacePoint = (view, point) => ({
  x: (view.scrollLeft + point.x) / view.zoom,
  y: (view.scrollTop + point.y) / view.zoom,
});

const point = { x: 612.5, y: 388.25 };
let view = { scrollLeft: 5387.5, scrollTop: 3611.75, zoom: 1 };
const before = surfacePoint(view, point);

for (const nextZoom of [1.18, 1.47, .92, 2.2, .41, .1, .05, 1]) {
  view = CanvasViewport.zoomAtPoint({ ...view, nextZoom, pointX: point.x, pointY: point.y });
  const after = surfacePoint(view, point);
  closeTo(after.x, before.x, "Horizontale Zoomverankerung");
  closeTo(after.y, before.y, "Vertikale Zoomverankerung");
}

const nearLeft = CanvasViewport.zoomAtPoint({ scrollLeft: 280, scrollTop: 900, zoom: .75, nextZoom: 1.8, pointX: 12, pointY: 240 });
closeTo((nearLeft.scrollLeft + 12) / nearLeft.zoom, (280 + 12) / .75, "Zoom nahe linkem Rand");

const nearRight = CanvasViewport.zoomAtPoint({ scrollLeft: 9200, scrollTop: 2100, zoom: 1.9, nextZoom: .6, pointX: 1180, pointY: 640 });
closeTo((nearRight.scrollLeft + 1180) / nearRight.zoom, (9200 + 1180) / 1.9, "Zoom nahe rechtem Rand");

const panned = { ...nearRight, scrollLeft: nearRight.scrollLeft + 180, scrollTop: nearRight.scrollTop - 95 };
assert.equal(panned.scrollLeft - nearRight.scrollLeft, 180);
assert.equal(panned.scrollTop - nearRight.scrollTop, -95);

const local = CanvasViewport.pointInViewport({ clientX: 845, clientY: 511, rectLeft: 120, rectTop: 80, clientLeft: 1, clientTop: 1, clientWidth: 1200, clientHeight: 700 });
assert.deepEqual(local, { x: 724, y: 430 });

const invalidMacPinchPoint = CanvasViewport.pointInViewport({ clientX: 0, clientY: 0, rectLeft: 120, rectTop: 80, clientLeft: 1, clientTop: 1, clientWidth: 1200, clientHeight: 700, fallbackX: 724, fallbackY: 430 });
assert.deepEqual(invalidMacPinchPoint, { x: 724, y: 430 });
assert.deepEqual(CanvasViewport.pointInViewport({ clientX: 0, clientY: 0, rectLeft: 120, rectTop: 80, clientWidth: 1200, clientHeight: 700 }), { x: 600, y: 350 });
assert.deepEqual(CanvasViewport.scaledExtent({ width: 12000, height: 8000, zoom: .25 }), { width: 3000, height: 2000 });
assert.equal(CanvasViewport.scaleMode("Win32"), "layout");
assert.equal(CanvasViewport.scaleMode("Windows x64"), "layout");
assert.equal(CanvasViewport.scaleMode("MacIntel"), "transform");

const normalView = { scrollLeft: 4200, scrollTop: 2700, clientWidth: 1180, clientHeight: 720, zoom: .72 };
const captured = CanvasViewport.captureView(normalView);
const fullscreen = CanvasViewport.restoreView({ ...captured, clientWidth: 1890, clientHeight: 1010 });
const fullscreenCenter = CanvasViewport.captureView({ ...fullscreen, clientWidth: 1890, clientHeight: 1010 });
closeTo(fullscreenCenter.centerX, captured.centerX, "Logischer Mittelpunkt beim Eintritt in Vollbild");
closeTo(fullscreenCenter.centerY, captured.centerY, "Vertikaler Mittelpunkt beim Eintritt in Vollbild");
const normalAgain = CanvasViewport.restoreView({ ...fullscreenCenter, clientWidth: 1180, clientHeight: 720 });
closeTo(normalAgain.scrollLeft, normalView.scrollLeft, "Scrollposition nach Vollbild-Rückkehr");
closeTo(normalAgain.scrollTop, normalView.scrollTop, "Vertikale Scrollposition nach Vollbild-Rückkehr");

console.log("Canvas viewport math: ok");
