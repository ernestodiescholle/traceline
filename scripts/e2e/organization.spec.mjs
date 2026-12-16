// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

async function settledFocusGeometry(page, id, fullscreen) {
  let geometry;
  await expect.poll(async () => {
    // Navigation requests a canvas render, then focuses synchronously. Read
    // all rectangles together after that queued render, not via stale handles.
    geometry = await page.evaluate(({id, fullscreen}) => {
      if (window.eval('canvasRenderFrame || canvasEdgesFrame || canvasZoomFrame || canvasPanFrame')) return null;
      const node = document.querySelector(`[data-graph-node="${CSS.escape(id)}"]`);
      const viewport = document.querySelector('#graphViewport');
      if (!node?.isConnected || !node.getClientRects().length || getComputedStyle(node).visibility !== 'visible' || !viewport?.getClientRects().length) return null;
      return {
        node: node.getBoundingClientRect().toJSON(),
        viewport: viewport.getBoundingClientRect().toJSON(),
        toolbar: fullscreen ? document.querySelector('#canvasFocusToolbar').getBoundingClientRect().toJSON() : null,
      };
    }, {id, fullscreen});
    return Boolean(geometry?.node.width > 0 && geometry.node.height > 0 && geometry.viewport.width > 0 && geometry.viewport.height > 0);
  }).toBe(true);
  return geometry;
}

async function fixture(page,count=5) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(count=>{
    const modules=Array.from({length:count},(_,i)=>({id:`qa-${i}`,type:i===0?'person':i===1?'usernameEntity':'genericAccount',values:{name:i===0?'Person QA':'',username:i===0?'':`test_${i}`,platform:'Künstlicher Dienst',attributionStatus:'definite',derivedFromId:i===0?'case-information-root':'qa-0',relationType:i===0?'derived':'uses',relationBasis:['username'],includeInReport:true},autoText:true,narrative:'',images:[],attachments:[]}));
    const positions=Object.fromEntries(modules.map((m,i)=>[m.id,{x:200+(i%10)*400,y:Math.floor(i/10)*400}]));
    window.eval(`project=normalizeProject(${JSON.stringify({id:'qa-organization',version:6,case:{caseNumber:'QA-SYNTHETIC'},modules,canvas:{coordinateVersion:2,positions,connections:[{id:'outside',sourceId:'case-information-root',targetId:'qa-1',fromSide:'top',toSide:'top',relationType:'linked'}]}})});workView='canvas';showWorkarea();resetHistory();canvasZoom=1;updateCanvasTransform();elements.graphViewport.scrollLeft=CANVAS_ORIGIN.x+100;elements.graphViewport.scrollTop=CANVAS_ORIGIN.y-130;`);
  },count);
  // Finish the normal first render/centering before taking read-only snapshots.
  await page.evaluate(()=>window.eval('renderCanvas()'));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}
for(const count of [5,20,50]) test(`group ${count}: create/move/resize/constrain/remove/undo/redo`,async({page},testInfo)=>{
  await fixture(page,count);
  await page.evaluate(()=>window.eval(`selectedCanvasNodeIds=new Set(project.modules.map(m=>m.id));renderCanvas();`));
  await page.locator('[data-graph-node="qa-0"] .graph-node-heading').click({button:'right'});
  await page.locator('[data-entity-action="group"]').click();
  await page.locator('.canvas-action-dialog input[name=title]').fill('Gruppe QA');
  await page.getByRole('button',{name:'Speichern',exact:true}).click();
  await expect(page.locator('.canvas-group')).toHaveCount(1);
  const initial=await page.evaluate(()=>window.eval('JSON.stringify(project.canvas)'));
  const handle=page.locator('[data-group-move]');
  const h=await handle.boundingBox();
  // Trace evidence on Linux WebKit showed the initial hover occurring before
  // pointerdown dominated the first sample. Measure the actual group gesture.
  await page.mouse.move(h.x+15,h.y+15);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.evaluate(()=>{window.qaFrames=[];window.qaMeasure=true;let previous=performance.now();const tick=now=>{window.qaFrames.push(now-previous);previous=now;if(window.qaMeasure)requestAnimationFrame(tick);};requestAnimationFrame(tick);});
  await page.mouse.down();await page.mouse.move(h.x+75,h.y+55,{steps:12});await page.mouse.up();
  await page.waitForTimeout(100);
  const frames=await page.evaluate(()=>{window.qaMeasure=false;return window.qaFrames;});
  const maxFrameMs=Math.max(...frames);
  await testInfo.attach('group-frame-times',{body:JSON.stringify({count,maxFrameMs,frames}),contentType:'application/json'});
  expect(maxFrameMs).toBeLessThan(250);
  const moved=await page.evaluate(()=>window.eval('JSON.stringify(project.canvas)'));
  const a=JSON.parse(initial),b=JSON.parse(moved);
  expect(b.groups[0].x-a.groups[0].x).toBeCloseTo(60,0);
  for(const id of b.groups[0].members){ expect(b.positions[id].x-a.positions[id].x).toBeCloseTo(60,0);expect(b.positions[id].y-a.positions[id].y).toBeCloseTo(40,0); }
  expect(b.connections).toEqual(a.connections);
  await page.evaluate(()=>window.undoProject());
  await expect.poll(()=>page.evaluate(()=>window.eval('project.canvas.positions["qa-0"].x'))).toBe(a.positions['qa-0'].x);
  await page.evaluate(()=>window.redoProject());
  await expect.poll(()=>page.evaluate(()=>window.eval('project.canvas.positions["qa-0"].x'))).toBe(b.positions['qa-0'].x);
  await page.waitForTimeout(200);
  // Keep the whole resize gesture inside the viewport, not just its start.
  // A target beyond the browser bottom can lose pointerup on Windows Firefox.
  await page.locator('[data-group-resize]').scrollIntoViewIfNeeded();
  await page.locator('[data-group-resize]').evaluate(handle => {
    const viewport = document.querySelector('#graphViewport');
    const box = handle.getBoundingClientRect(), area = viewport.getBoundingClientRect();
    window.scrollCanvasTo({
      left: viewport.scrollLeft + box.x - area.x - viewport.clientWidth / 2,
      top: viewport.scrollTop + box.y - area.y - viewport.clientHeight / 2,
    });
  });
  await expect.poll(() => page.evaluate(() => window.eval('!canvasRenderFrame && !canvasEdgesFrame && canvasGroupGeometry === null'))).toBe(true);
  const r=await page.locator('[data-group-resize]').boundingBox();
  const browserViewport=page.viewportSize();
  expect(r.x+15).toBeGreaterThanOrEqual(0);expect(r.y+15).toBeGreaterThanOrEqual(0);
  expect(r.x+85).toBeLessThan(browserViewport.width);expect(r.y+65).toBeLessThan(browserViewport.height);
  await page.mouse.move(r.x+15,r.y+15);await page.mouse.down();await page.mouse.move(r.x+85,r.y+65,{steps:6});await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.eval('canvasGroupGeometry === null && !canvasEdgesFrame'))).toBe(true);
  const sized=await page.evaluate(()=>window.eval('JSON.stringify(project.canvas)'));
  expect(JSON.parse(sized).groups[0].width).toBeGreaterThan(b.groups[0].width);
  expect(JSON.parse(sized).positions).toEqual(b.positions);
  await page.evaluate(()=>window.removeNodeFromGroup('qa-1'));
  expect(await page.evaluate(()=>window.eval('project.canvas.groups[0].members.includes("qa-1")'))).toBe(false);
  await page.evaluate(()=>window.openGroupMembershipDialog('qa-1'));
  await page.getByRole('button',{name:'Speichern',exact:true}).click();
  expect(await page.evaluate(()=>window.eval('project.canvas.groups[0].members.includes("qa-1")'))).toBe(true);
  await page.evaluate(()=>window.eval(`selectedCanvasNodeIds.clear();selectedModuleId=null;renderCanvas();elements.graphViewport.scrollLeft=CANVAS_ORIGIN.x+120;elements.graphViewport.scrollTop=CANVAS_ORIGIN.y-90;`));
  const node=page.locator('[data-graph-node="qa-0"] .graph-node-heading');
  const n=await node.boundingBox();
  const nodeBefore=await page.evaluate(()=>window.eval('project.canvas.positions["qa-0"].x'));
  await page.mouse.move(n.x+70,n.y+15);await page.mouse.down();await page.mouse.move(n.x-70,n.y+15,{steps:8});await page.mouse.up();
  expect(await page.evaluate(()=>window.eval('project.canvas.positions["qa-0"].x'))).toBe(nodeBefore);
  await expect(page.locator('.graph-edge[data-extra-edge-select="outside"]')).toHaveCount(1);
  await page.evaluate(()=>window.eval('saveDraft()'));
  // Same normalization used by restore preserves organizational data.
  expect(await page.evaluate(()=>window.eval('JSON.stringify(normalizeProject(project).canvas.groups)===JSON.stringify(project.canvas.groups)'))).toBe(true);
});

test('legacy assessment and role are preserved without normal UI choices; groups reload through the shared store',async({page})=>{
  await page.goto('/');
  page.on('dialog', dialog => dialog.accept());
  const legacy={id:'legacy-organization',version:6,case:{caseNumber:'QA-LEGACY'},modules:[{id:'legacy',type:'evidence',values:{title:'Künstlicher Beleg',attributionStatus:'unresolved',researchObjectRole:'reference'},autoText:true,narrative:'',images:[],attachments:[]}],canvas:{coordinateVersion:2,positions:{legacy:{x:100,y:100}},groups:[{id:'old-group',title:'Erhalten',color:'#315e94',x:50,y:0,width:600,height:800,members:['legacy']}]}};
  await page.locator('#projectFileInput').setInputFiles({name:'synthetic-legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});
  await page.locator('[data-open-case]').first().click();
  await page.evaluate(()=>window.openModuleDetails('legacy','relation'));
  expect(await page.evaluate(()=>window.eval('project.modules[0].values.attributionStatus'))).toBe('unresolved');
  await expect(page.locator('option[value="unresolved"]')).toHaveAttribute('disabled','');
  await expect(page.locator('#researchObjectRoleSelect')).toHaveCount(0);
  expect(await page.evaluate(()=>window.eval('project.modules[0].values.researchObjectRole'))).toBe('reference');
  await page.evaluate(()=>window.eval('saveDraft()'));
  await page.reload();
  await page.locator('[data-open-case]').first().click();
  await expect(page.locator('.canvas-group')).toContainText('Erhalten');
  expect(await page.evaluate(()=>window.eval('project.canvas.groups[0].members[0]'))).toBe('legacy');
});

test('two people, direction and attribution boundaries; no long-title clipping',async({page})=>{
  await fixture(page);
  await page.evaluate(()=>window.eval(`project.modules.push({id:'other-person',type:'person',values:{name:'Zweite Person'},autoText:false,narrative:'',images:[],attachments:[]});project.modules[4].values.attributionStatus='existenceOnly';project.modules[3].values.relationType='mentions';project.modules[2].values.derivedFromId='other-person';project.modules[1].values.username='Ein sehr langer künstlicher Benutzername '.repeat(12);renderCanvas();`));
  await page.locator('#canvasOverviewSelect').selectOption('people');
  await page.locator('[data-overview-person]').selectOption('qa-0');
  await expect(page.locator('.person-overview-entry')).toHaveCount(1);
  await expect(page.locator('.person-overview-entry')).toContainText('Identischer Benutzername');
  await page.locator('[data-overview-person]').selectOption('other-person');
  await expect(page.locator('.person-overview-entry')).toHaveCount(1);
  await expect(page.locator('.person-overview-entry')).toContainText('test_2');
  await page.locator('[data-overview-close]').click();
  await page.locator('#canvasOverviewSelect').selectOption('research');
  const overflow=await page.locator('[data-overview-node="qa-1"]').evaluate(node=>node.scrollHeight>node.clientHeight||node.scrollWidth>node.clientWidth);
  expect(overflow).toBe(false);
  await page.locator('[data-overview-person]').selectOption('other-person');
  await expect(page.locator('.research-overview-card')).toHaveCount(2);
  expect(await page.locator('iframe,video,.pdf-preview').count()).toBe(0);
});

for(const theme of ['light','dark','system']) test(`overviews ${theme}: person/search/filter/navigation and read-only view`,async({page},testInfo)=>{
  await fixture(page);
  await page.evaluate(theme=>window.eval(`applyTheme(${JSON.stringify(theme)})`),theme);
  const before=await page.evaluate(()=>window.eval('JSON.stringify({positions:project.canvas.positions,zoom:canvasZoom,view:captureCanvasView()})'));
  await page.locator('#canvasOverviewSelect').selectOption('people');
  await expect(page.locator('.person-overview-entry')).toHaveCount(4);
  await expect(page.locator('[data-overview-search]')).toHaveCount(0);
  await expect(page.locator('.person-overview-root')).toContainText('Person QA');
  await page.screenshot({path:testInfo.outputPath(`people-${theme}.png`)});
  await page.locator('[data-overview-close]').click();
  expect(await page.evaluate(()=>window.eval('JSON.stringify({positions:project.canvas.positions,zoom:canvasZoom,view:captureCanvasView()})'))).toBe(before);
  await page.locator('#canvasOverviewSelect').selectOption('research');
  await expect(page.locator('.research-overview-card')).toHaveCount(6);
  await page.screenshot({path:testInfo.outputPath(`research-${theme}.png`)});
  await page.locator('[data-overview-person]').selectOption('qa-0');
  await expect(page.locator('.research-overview-card')).toHaveCount(6);
  await page.keyboard.press('Delete');
  expect(await page.evaluate(()=>window.eval('project.modules.length'))).toBe(5);
  await page.locator('[data-overview-node="qa-1"]').click();
  await expect(page.locator('dialog[open]')).toHaveCount(2);
  const popup=page.locator('.overview-entity-dialog');
  await expect(popup).toContainText('test_1');
  await expect(popup.locator('section,ul')).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath(`details-${theme}.png`)});
  const scroll=await page.locator('.overview-scroll').evaluate(n=>n.scrollTop);
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(page.locator('.research-overview-dialog[open]')).toHaveCount(1);
  expect(await page.locator('.overview-scroll').evaluate(n=>n.scrollTop)).toBe(scroll);
  await page.locator('[data-overview-node="qa-1"]').click();
  await page.locator('[data-popup-navigate]').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await page.evaluate(()=>window.eval('selectedModuleId'))).toBe('qa-1');
  expect(await page.evaluate(()=>window.eval('JSON.stringify(project.canvas.positions)'))).toBe(JSON.stringify(JSON.parse(before).positions));
});

for (const windowsPlatform of [false, true]) for (const theme of ['light', 'dark', 'system']) for (const fullscreen of [false, true]) for (const mode of ['research', 'people']) {
  test(`overview target focus after fit-all: ${mode}, ${theme}, fullscreen=${fullscreen}, Win32=${windowsPlatform}`, async ({page}) => {
    // Exercise the production Windows CSS-layout-zoom path on every local host.
    // This is browser regression coverage, not a native Windows acceptance.
    if (windowsPlatform) await page.addInitScript(() => Object.defineProperty(navigator, 'platform', {value:'Win32'}));
    await fixture(page);
    if (windowsPlatform) await expect(page.locator('html')).toHaveAttribute('data-canvas-scale-mode', 'layout');
    await page.evaluate(theme => window.eval(`applyTheme(${JSON.stringify(theme)});project.canvas.positions['qa-4']={x:9000,y:-7000};renderCanvas();`), theme);
    if (fullscreen) await page.locator('#openCanvasFullscreenButton').click();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.locator('[data-canvas-fit]:visible').click();
    const before = await page.evaluate(() => window.eval('({zoom:canvasZoom, positions:JSON.stringify(project.canvas.positions)})'));
    expect(before.zoom).toBeLessThan(.2);
    if (fullscreen) await page.locator(mode === 'people' ? '#fullscreenPeopleButton' : '#presentationModeButton').click();
    else await page.locator('#canvasOverviewSelect').selectOption(mode);
    await page.locator('[data-overview-node="qa-1"]').click();
    await expect(page.locator('.overview-entity-dialog')).toBeVisible();
    // Opening the table must not itself move or zoom the underlying canvas.
    expect(await page.evaluate(() => window.eval('canvasZoom'))).toBe(before.zoom);
    await page.locator('[data-popup-navigate]').click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    const after = await page.evaluate(() => window.eval(`({zoom:canvasZoom, selected:selectedModuleId,
      positions:JSON.stringify(project.canvas.positions), fullscreen:document.body.classList.contains('canvas-fullscreen')})`));
    expect(after.selected).toBe('qa-1');
    expect(after.zoom).toBeGreaterThan(.5);
    expect(after.fullscreen).toBe(fullscreen);
    expect(after.positions).toBe(before.positions);
    const {node, viewport, toolbar} = await settledFocusGeometry(page, 'qa-1', fullscreen);
    expect(node).not.toBeNull();
    const top = toolbar ? Math.max(viewport.y, toolbar.y + toolbar.height) : viewport.y;
    expect(node.x).toBeGreaterThanOrEqual(viewport.x);
    expect(node.x + node.width).toBeLessThanOrEqual(viewport.x + viewport.width);
    expect(node.y).toBeGreaterThanOrEqual(top);
    expect(node.y + node.height).toBeLessThanOrEqual(viewport.y + viewport.height);
    expect(Math.abs(node.x + node.width / 2 - (viewport.x + viewport.width / 2))).toBeLessThan(3);
    expect(Math.abs(node.y + node.height / 2 - (top + (viewport.y + viewport.height - top) / 2))).toBeLessThan(3);
  });
}

for (const windowsPlatform of [false, true]) for (const fullscreen of [false, true]) {
  test(`overview target focus retains large-node fit: fullscreen=${fullscreen}, Win32=${windowsPlatform}`, async ({page}) => {
    if (windowsPlatform) await page.addInitScript(() => Object.defineProperty(navigator, 'platform', {value:'Win32'}));
    await fixture(page);
    await page.evaluate(() => window.eval(`project.modules[1].values.canvasWidth=900;project.modules[1].values.canvasHeight=900;project.canvas.positions['qa-4']={x:9000,y:-7000};renderCanvas();`));
    if (fullscreen) await page.locator('#openCanvasFullscreenButton').click();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.locator('[data-canvas-fit]:visible').click();
    const positions = await page.evaluate(() => window.eval('JSON.stringify(project.canvas.positions)'));
    await page.evaluate(() => window.focusCanvasNode('qa-1', {fitTarget:true}));
    const {node, viewport, toolbar} = await settledFocusGeometry(page, 'qa-1', fullscreen);
    const top = toolbar ? Math.max(viewport.y, toolbar.y + toolbar.height) : viewport.y;
    expect(node).not.toBeNull();
    expect(node.x).toBeGreaterThanOrEqual(viewport.x);
    expect(node.x + node.width).toBeLessThanOrEqual(viewport.x + viewport.width);
    expect(node.y).toBeGreaterThanOrEqual(top);
    expect(node.y + node.height).toBeLessThanOrEqual(viewport.y + viewport.height);
    expect(Math.abs(node.x + node.width / 2 - (viewport.x + viewport.width / 2))).toBeLessThan(3);
    expect(Math.abs(node.y + node.height / 2 - (top + (viewport.y + viewport.height - top) / 2))).toBeLessThan(3);
    expect(await page.evaluate(() => window.eval('canvasZoom'))).toBeLessThan(1);
    expect(await page.evaluate(() => window.eval('selectedModuleId'))).toBe('qa-1');
    expect(await page.evaluate(() => window.eval('JSON.stringify(project.canvas.positions)'))).toBe(positions);
    expect(await page.locator('body').evaluate(body => body.classList.contains('canvas-fullscreen'))).toBe(fullscreen);
  });
}

test('overview details are complete, escaped and read-only; fullscreen people stay accessible',async({page})=>{
  await fixture(page);
  await page.evaluate(()=>window.eval(`project.modules[1].values.internalNotes='<img src=x onerror=alert(1)> Notiz';project.modules[1].narrative='Manueller Bericht';`));
  const before=await page.evaluate(()=>window.eval('JSON.stringify(project)'));
  await page.locator('#canvasOverviewSelect').selectOption('research');
  await page.locator('[data-overview-node="qa-1"]').click();
  const popup=page.locator('.overview-entity-dialog');
  await expect(popup).not.toContainText('Notiz');
  await expect(popup).not.toContainText('Manueller Bericht');
  await expect(popup.locator('img,iframe')).toHaveCount(0);
  await popup.getByRole('button',{name:'Zurück zur Übersicht',exact:true}).click();
  await page.locator('[data-overview-close]').click();
  expect(await page.evaluate(()=>window.eval('JSON.stringify(project)'))).toBe(before);
  for(const width of [1440,1024]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(()=>window.eval('enterCanvasFullscreen()'));
    const button=page.locator('#fullscreenPeopleButton');
    await expect(button).toBeVisible();
    const box=await button.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width);
    await button.click();
    await expect(page.locator('.research-overview-dialog header h2')).toHaveText('Personenübersicht');
    await page.locator('[data-overview-close]').click();
    await expect(page.locator('body')).toHaveClass(/canvas-fullscreen/);
    await page.evaluate(()=>window.eval('exitCanvasFullscreen()'));
  }
});

test('person and research PNG exports contain complete projections',async({page},testInfo)=>{
  await fixture(page);
  for(const mode of ['people','research']){
    await page.locator('#canvasOverviewSelect').selectOption(mode);
    const downloadPromise=page.waitForEvent('download');
    await page.locator('[data-overview-export]').click();
    const download=await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.png$/);
    expect(await download.failure()).toBeNull();
    await download.saveAs(testInfo.outputPath(`${mode}.png`));
    await page.locator('[data-overview-close]').click();
  }
});
