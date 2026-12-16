// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { openSyntheticOsint, withCanvasGroups } from './synthetic-osint-fixture.mjs';
import { test, expect } from './workspace-test-fixture.mjs';

for (const windows of [false, true]) test(`unbounded camera, toolbar and centered filters; Windows=${windows}`, async ({page}, info) => {
  if (windows) await page.addInitScript(()=>Object.defineProperty(Navigator.prototype,'platform',{configurable:true,get:()=> 'Win32'}));
  await page.goto('/'); await openSyntheticOsint(page, withCanvasGroups);
  await expect(page.locator('.canvas-group')).toHaveCount(6);
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const original = await page.evaluate(()=>window.eval('JSON.stringify(project.canvas.positions)'));
  await page.evaluate(()=>window.eval('setCanvasZoom(.11);goToCanvasOrigin()'));
  // Large successive movements in all directions never run into a scrollbar end.
  for (const [dx,dy] of [[-40000,-40000],[80000,80000],[-40000,-40000]]) {
    const delta = await page.evaluate(({dx,dy})=>window.eval(`(()=>{const before=captureCanvasView();queueCanvasPan(${dx},${dy});flushCanvasPan();const after=captureCanvasView();return {x:(after.centerX-before.centerX)*canvasZoom,y:(after.centerY-before.centerY)*canvasZoom};})()`),{dx,dy});
    expect(Math.abs(delta.x-dx)).toBeLessThan(2); expect(Math.abs(delta.y-dy)).toBeLessThan(2);
  }
  // Mouse pan also crosses the physical boundary without a jump.
  await page.evaluate(()=>window.eval('scrollCanvasTo({left:420,top:420})'));
  const beforeDrag=await page.evaluate(()=>window.eval('captureCanvasView()'));
  const v=await page.locator('#graphViewport').boundingBox();
  await page.mouse.move(v.x+80,v.y+100);await page.mouse.down({button:'middle'});
  await page.mouse.move(v.x+650,v.y+550,{steps:20});await page.mouse.up({button:'middle'});
  const afterDrag=await page.evaluate(()=>window.eval('captureCanvasView()'));
  expect(Math.abs((afterDrag.centerX-beforeDrag.centerX)*.11+570)).toBeLessThan(2);
  expect(Math.abs((afterDrag.centerY-beforeDrag.centerY)*.11+450)).toBeLessThan(2);
  await page.evaluate(()=>window.eval('goToResearchStart()'));
  expect(await page.evaluate(()=>window.eval('JSON.stringify(project.canvas.positions)'))).toBe(original);
  await page.locator('#openCanvasFullscreenButton').click();
  for (const width of [1440,1180,1000,800]) {
    await page.setViewportSize({width,height:1000});
    const layout = await page.locator('#canvasFocusToolbar').evaluate(toolbar=>{
      const title=toolbar.querySelector('.focus-title').getBoundingClientRect();
      const buttons=[...toolbar.querySelectorAll('button')].map(b=>b.getBoundingClientRect());
      return {visible:buttons.every(b=>b.width>0&&b.left>=0&&b.right<=innerWidth),overlap:buttons.some((a,i)=>buttons.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)),titleClear:buttons.every(b=>b.top>=title.bottom)};
    });
    expect(layout).toEqual({visible:true,overlap:false,titleClear:true});
    // offsetHeight rounds to whole pixels, whereas DOMRects can be fractional.
    await expect.poll(async()=>page.locator('.case-explorer').evaluate(el=>el.getBoundingClientRect().top-document.querySelector('#canvasFocusToolbar').getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(-1);
  }
  await page.screenshot({path:info.outputPath('toolbar-800.png')});
  await page.setViewportSize({width:1180,height:900});
  await page.locator('#presentationModeButton').click();
  const select=page.locator('[data-overview-person]');
  const people=await select.locator('option').evaluateAll(opts=>opts.map(o=>o.value));
  expect(people).toHaveLength(4);
  for(const id of [...people,'']) {
    await select.selectOption(id);
    const distance=await page.locator('.overview-scroll').evaluate(scroller=>{
      const root=scroller.querySelector('[data-overview-node="case-information-root"]').getBoundingClientRect();
      const rect=scroller.getBoundingClientRect();return Math.abs(root.left+root.width/2-rect.left-scroller.clientWidth/2);
    });
    expect(distance).toBeLessThan(2);
    const heading = await page.locator('.overview-content > h2').boundingBox();
    const scrollbox = await page.locator('.overview-scroll').boundingBox();
    expect(heading.x).toBeGreaterThanOrEqual(scrollbox.x);
    await page.screenshot({path:info.outputPath(`filter-${id||'all'}.png`)});
  }
  await page.locator('[data-overview-close]').click();
  // New notes are allowed outside the former 12000 x 8000 sheet and round-trip through normalization.
  const far=await page.evaluate(()=>window.eval(`(()=>{createCanvasNote({x:-25000,y:18000});const id=selectedModuleId;const position={...project.canvas.positions[id]};const normalized=normalizeProject(JSON.parse(JSON.stringify(project)));focusCanvasNode(id);return {id,position,restored:normalized.canvas.positions[id]};})()`));
  expect(far.position).toEqual({x:-25120,y:17945});expect(far.restored).toEqual(far.position);
  await expect(page.locator(`[data-graph-node="${far.id}"]`)).toBeInViewport();
  const anchored = await page.evaluate(()=>window.eval(`(()=>{const a=captureCanvasView();setCanvasZoom(.5);const b=captureCanvasView();return Math.hypot(a.centerX-b.centerX,a.centerY-b.centerY);})()`));
  expect(anchored).toBeLessThan(12);
  // Group movement/normalization must share the free camera's unbounded coordinates.
  const groupMove = await page.evaluate(()=>window.eval(`(()=>{
    const group=project.canvas.groups[0], old={x:group.x,y:group.y};
    const dx=-30000-group.x,dy=25000-group.y;
    group.x+=dx;group.y+=dy;
    group.members.forEach(id=>{project.canvas.positions[id].x+=dx;project.canvas.positions[id].y+=dy;});
    renderCanvas();
    const start={x:group.x,y:group.y};
    const handle=document.querySelector('[data-group-move="'+group.id+'"]');
    handle.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerId:987,clientX:100,clientY:100}));
    window.dispatchEvent(new PointerEvent('pointermove',{pointerId:987,clientX:200,clientY:250}));
    window.dispatchEvent(new PointerEvent('pointerup',{pointerId:987}));
    const result={x:group.x,y:group.y};
    const saved=normalizeProject(JSON.parse(JSON.stringify(project))).canvas.groups.find(g=>g.id===group.id);
    return {delta:{x:result.x-start.x,y:result.y-start.y},result,saved:{x:saved.x,y:saved.y}};
  })()`));
  expect(groupMove.delta).toEqual({x:200,y:300});
  expect(groupMove.saved).toEqual(groupMove.result);
});
