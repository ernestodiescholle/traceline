// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

async function fixture(page) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(() => window.eval(`
    scheduleSave=()=>{};
    project=normalizeProject({id:'canvas-audit',version:6,case:{caseNumber:'QA-SYNTHETIC'},modules:[
      {id:'source',type:'email',values:{email:'synthetic@example.invalid'},narrative:'',autoText:true,images:[],attachments:[]},
      {id:'target',type:'tiktok',values:{username:'synthetic'},narrative:'Manuell geprüfter Satz.',autoText:false,images:[],attachments:[]}
    ],canvas:{coordinateVersion:2,positions:{source:{x:100,y:0},target:{x:520,y:0}}}});
    workView='canvas';showWorkarea();resetHistory();canvasZoom=1;updateCanvasTransform();focusCanvasNode('source');
  `));
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

test('foreign JSON cannot inject markup through canvas coordinates; finite legacy strings normalize', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  const messages=[];
  page.on('dialog', async dialog => { messages.push(dialog.message()); await dialog.accept(); });
  const candidate={id:'bad-coordinate',version:6,case:{caseNumber:'QA'},modules:[{id:'n',type:'tiktok',values:{username:'synthetic'},autoText:false,narrative:'',images:[],attachments:[]}],canvas:{coordinateVersion:2,positions:{n:{x:'0px;top:0"><img src="data:," onerror="window.canvasAuditXss=1"><span style="',y:0}}}};
  await page.locator('#projectFileInput').setInputFiles({name:'synthetic-malformed.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(candidate))});
  await expect.poll(() => messages.some(message => /Canvas/.test(message))).toBe(true);
  expect(await page.evaluate(() => window.eval('caseStore.cases.length'))).toBe(0);
  expect(await page.evaluate(() => window.canvasAuditXss)).toBeUndefined();
  await expect(page.locator('[onerror]')).toHaveCount(0);
  candidate.canvas.positions.n={x:'-20.25',y:'300'};
  await page.locator('#projectFileInput').setInputFiles({name:'synthetic-legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(candidate))});
  await page.locator('[data-open-case]').first().click();
  expect(await page.evaluate(() => window.eval('project.canvas.positions.n'))).toEqual({x:-20.25,y:300});
});

test('a first research connection preserves both manual and automatic text; graph proposal changes instead', async ({ page }) => {
  await fixture(page);
  const result=await page.evaluate(() => window.eval(`(()=>{
    connectCanvasNodes('source','target');
    const target=project.modules.find(m=>m.id==='target');
    const manual={text:target.narrative,autoText:target.autoText,source:target.values.derivedFromId};
    removeCanvasConnection('target');target.autoText=true;target.narrative='Alter automatischer Text';connectCanvasNodes('source','target');
    return {manual,automatic:target.narrative,proposal:project.report.graph.sections.target.proposal};
  })()`));
  expect(result.manual).toEqual({text:'Manuell geprüfter Satz.',autoText:false,source:'source'});
  expect(result.automatic).toBe('Alter automatischer Text');
  expect(result.proposal.text).not.toBe('Alter automatischer Text');
  expect(result.proposal.inputFingerprint).toMatch(/^[a-f0-9]{64}$/);
});

for (const end of ['pointercancel','blur','lostpointercapture']) test(`node drag/resize and group gesture stop on ${end}`, async ({ page }) => {
  await fixture(page);
  const result=await page.evaluate(end => window.eval(`(()=>{
    const endType=${JSON.stringify(end)};
    const probe=(selector,read)=>{
      const handle=document.querySelector(selector);const box=handle.getBoundingClientRect();
      const point={clientX:box.x+10,clientY:box.y+10,pointerId:71,button:0,buttons:1,bubbles:true,cancelable:true};
      handle.dispatchEvent(new PointerEvent('pointerdown',point));
      window.dispatchEvent(new PointerEvent('pointermove',{...point,pointerId:72,clientX:point.clientX+500}));
      const foreignPointer=read();
      if(endType==='blur')window.dispatchEvent(new Event('blur'));
      else (endType==='lostpointercapture'?handle:window).dispatchEvent(new PointerEvent(endType,point));
      const stopped=read();
      window.dispatchEvent(new PointerEvent('pointermove',{...point,buttons:0,clientX:point.clientX+180,clientY:point.clientY+100}));
      window.dispatchEvent(new PointerEvent('pointerup',point));
      return {foreignPointer,stopped,after:read()};
    };
    const node=probe('[data-graph-node="source"] .graph-node-heading',()=>JSON.stringify(project.canvas.positions.source));
    const resize=probe('[data-node-resize="source"]',()=>JSON.stringify(project.modules[0].values));
    const group=CanvasOrganization.fitGroup({id:'group',title:'QA',color:'#6688aa',x:0,y:0,width:240,height:160,members:['source','target']},canvasGroupRects(),true);project.canvas.groups=[group];renderCanvas();
    const grouped=probe('[data-group-move]',()=>JSON.stringify(project.canvas));
    const groupResize=probe('[data-group-resize]',()=>JSON.stringify(project.canvas));
    return {node,resize,grouped,groupResize};
  })()`),end);
  for (const probe of Object.values(result)) {
    expect(probe.after).toBe(probe.stopped);
    expect(probe.foreignPointer).toBe(probe.stopped);
  }
});

test('connection cancellation creates no relation and removes pending paths; marquee cancellation cleans up', async ({ page }) => {
  await fixture(page);
  const result=await page.evaluate(() => window.eval(`(()=>{
    const handle=document.querySelector('[data-connect-from="source"][data-connect-side="right"]');const box=handle.getBoundingClientRect();
    const point={clientX:box.x+5,clientY:box.y+5,pointerId:71,button:0,buttons:1,bubbles:true,cancelable:true};
    handle.dispatchEvent(new PointerEvent('pointerdown',point));
    window.dispatchEvent(new PointerEvent('pointermove',{...point,clientX:point.clientX+300}));
    window.dispatchEvent(new PointerEvent('pointercancel',point));
    window.dispatchEvent(new PointerEvent('pointermove',{...point,clientX:point.clientX+400}));
    window.dispatchEvent(new PointerEvent('pointerup',point));
    const result={source:project.modules.find(m=>m.id==='target').values.derivedFromId||'',pending:document.querySelectorAll('#pendingGraphConnection').length};
    connectCanvasNodes('source','target');selectedEdgeTargetId='target';renderCanvasEdges();
    const prior=JSON.stringify(project.canvas.connections)+project.modules.find(m=>m.id==='target').values.derivedFromId;
    const endpoint=document.querySelector('[data-rewire-end="source"]');endpoint.dispatchEvent(new PointerEvent('pointerdown',point));
    window.dispatchEvent(new PointerEvent('pointermove',{...point,clientX:point.clientX+200}));window.dispatchEvent(new PointerEvent('pointercancel',point));
    result.rewirePreserved=prior===JSON.stringify(project.canvas.connections)+project.modules.find(m=>m.id==='target').values.derivedFromId;
    result.rewirePending=document.querySelectorAll('#pendingEdgeRewire').length;
    elements.graphViewport.dispatchEvent(new PointerEvent('pointerdown',{...point,shiftKey:true}));window.dispatchEvent(new Event('blur'));
    result.marquee=document.querySelectorAll('.canvas-selection-marquee').length;
    return result;
  })()`));
  expect(result).toEqual({source:'',pending:0,marquee:0,rewirePreserved:true,rewirePending:0});
});

test('settings and profile overlays own Delete and Undo; Escape still closes them', async ({ page }) => {
  await fixture(page);
  const dialogs=[];
  page.on('dialog', async dialog => { dialogs.push(dialog.message()); await dialog.dismiss(); });
  await page.evaluate(() => window.eval(`window.auditUndoCalls=0;undoProject=()=>window.auditUndoCalls++;redoProject=()=>window.auditUndoCalls++;`));
  for (const opener of ['openSettings','openProfileManager']) {
    await page.evaluate(opener => window[opener](),opener);
    await page.evaluate(() => document.activeElement?.blur());
    for (const key of ['Delete','Backspace','Control+z','Control+y','Meta+z']) await page.keyboard.press(key);
    expect(await page.evaluate(() => window.auditUndoCalls)).toBe(0);
    expect(await page.evaluate(() => window.eval('project.modules.length'))).toBe(2);
    await page.keyboard.press('Escape');
  }
  expect(dialogs).toEqual([]);
});
