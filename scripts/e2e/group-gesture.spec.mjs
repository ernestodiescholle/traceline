// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

for (const endEvent of ['lostpointercapture', 'pointercancel', 'pointerup', 'blur']) {
  test(`group resize ${endEvent} preserves a membership change during the gesture`, async ({ page }, info) => {
    await page.goto('/');
    await page.waitForFunction(() => !document.body.inert);
    await page.evaluate(() => {
      const modules = ['qa-a', 'qa-b'].map(id => ({ id, type: 'custom', autoText: false, narrative: 'Künstliche Testentität.', images: [], attachments: [], values: { title: id } }));
      window.eval(`project=normalizeProject(${JSON.stringify({ id: 'qa-gesture', version: 6, case: { caseNumber: 'SYNTHETIC-GESTURE' }, modules, canvas: { coordinateVersion: 2, positions: { 'qa-a': { x: 100, y: 100 }, 'qa-b': { x: 500, y: 100 } }, groups: [{ id: 'qa-group', title: 'Vorher', color: '#315e94', x: 50, y: 0, width: 900, height: 600, members: ['qa-a', 'qa-b'] }] } })});workView='canvas';showWorkarea();canvasZoom=1;updateCanvasTransform();renderCanvas();`);
    });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const result = await page.evaluate(endEvent => {
      const handle = document.querySelector('[data-group-resize="qa-group"]');
      const event = type => new PointerEvent(type, { bubbles: true, pointerId: 71, button: 0, clientX: type === 'pointerdown' ? 200 : 270, clientY: type === 'pointerdown' ? 200 : 250 });
      // Exercise the actual pointer lifecycle deterministically, including a
      // still-queued resize frame when a DOM replacement releases the capture.
      // No browser-dependent drag beyond the viewport is required for this repro.
      handle.dispatchEvent(event('pointerdown'));
      window.dispatchEvent(event('pointermove'));
      const activeBeforeRemoval = window.eval('canvasGroupGeometry !== null');
      const positions = window.eval('JSON.stringify(project.canvas.positions)');
      window.removeNodeFromGroup('qa-b');
      const removedBeforeStop = window.eval('!project.canvas.groups[0].members.includes("qa-b")');
      window.eval('project.canvas.groups[0].title="Während der Geste bearbeitet";project.canvas.groups[0].color="#537b31";');
      if (endEvent === 'lostpointercapture') handle.dispatchEvent(event(endEvent));
      else if (endEvent === 'blur') window.dispatchEvent(new Event('blur'));
      else window.dispatchEvent(event(endEvent));
      return {
        activeBeforeRemoval, removedBeforeStop,
        stopped: window.eval('canvasGroupGeometry === null'),
        members: window.eval('project.canvas.groups[0].members'),
        title: window.eval('project.canvas.groups[0].title'),
        color: window.eval('project.canvas.groups[0].color'),
        samePositions: positions === window.eval('JSON.stringify(project.canvas.positions)'),
      };
    }, endEvent);
    await info.attach('group-gesture-state', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
    expect(result).toEqual({ activeBeforeRemoval: true, removedBeforeStop: true, stopped: true, members: ['qa-a'], title: 'Während der Geste bearbeitet', color: '#537b31', samePositions: true });
  });
}
