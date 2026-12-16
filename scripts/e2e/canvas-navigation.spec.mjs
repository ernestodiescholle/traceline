// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { readFile } from 'node:fs/promises';
import { openSyntheticOsint, withCanvasGroups } from './synthetic-osint-fixture.mjs';
import { test, expect } from './workspace-test-fixture.mjs';

for (const windows of [false,true]) test(`wide canvas: zoom, boundary, start, person profile and stable pan; Windows=${windows}`,async({page},info)=>{
  if(windows) await page.addInitScript(()=>Object.defineProperty(Navigator.prototype,'platform',{configurable:true,get:()=> 'Win32'}));
  await page.goto('/'); await openSyntheticOsint(page, withCanvasGroups);
  await expect(page.locator('.canvas-group')).toHaveCount(6);
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const snapshot=await page.evaluate(()=>window.eval('JSON.stringify(project.canvas.positions)'));
  await page.locator('[data-canvas-fit]').first().click();
  await page.evaluate(()=>new Promise(r=>setTimeout(r,300)));
  expect(await page.evaluate(()=>window.eval('canvasZoom'))).toBeLessThan(.25);
  const bounds=await page.evaluate(()=>{const v=document.querySelector('#graphViewport').getBoundingClientRect();return [...document.querySelectorAll('[data-graph-node],.canvas-group')].every(n=>{const b=n.getBoundingClientRect();return b.left>=v.left-1&&b.right<=v.right+1&&b.top>=v.top-1&&b.bottom<=v.bottom+1});});
  expect(bounds).toBe(true);
  await page.screenshot({path:info.outputPath('all-canvas.png')});
  await page.evaluate(()=>window.eval('setCanvasZoom(.05);goToCanvasOrigin()'));
  await page.evaluate(()=>new Promise(r=>setTimeout(r,150)));
  let center=await page.evaluate(()=>window.eval('captureCanvasView()'));
  expect(Math.abs(center.centerX-6000)).toBeLessThan(11);expect(Math.abs(center.centerY-4000)).toBeLessThan(11);
  await page.locator('[data-canvas-start]').first().click();
  const root=await page.locator('[data-graph-node="case-information-root"]').boundingBox();
  const view=await page.locator('#graphViewport').boundingBox();
  expect(root.y).toBeGreaterThan(view.y); expect(root.y+root.height).toBeLessThan(view.y+view.height);
  await page.locator('#openCanvasFullscreenButton').click();
  await page.locator('[data-canvas-fit]').last().click();
  await expect(page.locator('[data-canvas-start]').last()).toBeVisible();
  await page.locator('[data-canvas-start]').last().click();
  const rootFull=await page.locator('[data-graph-node="case-information-root"]').boundingBox();
  const toolbar=await page.locator('#canvasFocusToolbar').boundingBox();
  expect(rootFull.y).toBeGreaterThan(toolbar.y+toolbar.height);
  await page.locator('#fullscreenPeopleButton').click();
  await expect(page.locator('[data-overview-search]')).toHaveCount(0);
  await page.locator('[data-overview-person]').selectOption('syn-person');
  const profile = page.locator('.person-overview-content');
  await expect(profile).toHaveClass(/is-profile/);
  expect(await profile.evaluate(n => n.scrollWidth <= n.closest('.overview-scroll').clientWidth + 1)).toBe(true);
  await expect(page.locator('[data-person-layout]')).toHaveCount(0);
  await expect(profile.locator('.person-facts')).toBeVisible();
  const columns = await profile.locator('.person-overview-category').evaluateAll(nodes => new Set(nodes.map(n => Math.round(n.getBoundingClientRect().left))).size);
  expect(columns).toBe(2);
  await page.screenshot({path:info.outputPath('people-profile.png')});
  const png=page.waitForEvent('download');
  await page.locator('[data-overview-export]').click();
  const image = await png;
  await image.saveAs(info.outputPath('people-wide.png'));
  const bytes = await readFile(info.outputPath('people-wide.png'));
  expect(bytes.toString('ascii', 1, 4)).toBe('PNG');
  expect(bytes.readUInt32BE(16)).toBe(2880);
  expect(bytes.readUInt32BE(20)).toBeGreaterThan(1000);
  expect(image.suggestedFilename()).toMatch(/\.png$/);
  await page.locator('[data-overview-close]').click();
  const perf=await page.evaluate(async()=>{
    window.eval('fitCanvasToView("auto")');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const nodes=document.querySelector('#graphNodes'),edges=document.querySelector('#graphEdges');let changes=0;
    const observer=new MutationObserver(records=>changes+=records.filter(r=>r.type==='childList').length);observer.observe(nodes,{childList:true,subtree:true});observer.observe(edges,{childList:true,subtree:true});
    const times=[];
    for(let i=0;i<60;i++){const t=performance.now();window.eval(`queueCanvasPan(${i%2?12:-12},0)`);await new Promise(requestAnimationFrame);times.push(performance.now()-t);}
    observer.disconnect();return{changes,p95:times.sort((a,b)=>a-b)[56]};
  });
  console.log(JSON.stringify({windows,engine:info.project.name,pan:perf}));expect(perf.changes).toBe(0);
  expect(await page.evaluate(()=>window.eval('JSON.stringify(project.canvas.positions)'))).toBe(snapshot);
});

test('Steckbrief-PNG beginnt bei ungleich hohen Kategorien in beiden Spalten bündig', async ({page},info)=>{
  await openSyntheticOsint(page, withCanvasGroups);
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  await page.evaluate(()=>openResearchOverview('people', 'syn-person'));
  await expect(page.locator('.person-overview-entry')).toHaveCount(9);
  const download=page.waitForEvent('download');
  await page.locator('[data-overview-export]').click();
  const file=info.outputPath('alignment.png');
  await (await download).saveAs(file);
  const tops=await page.evaluate(async data=>{
    const img=new Image();
    img.src='data:image/png;base64,'+data;
    await img.decode();
    const canvas=document.createElement('canvas');
    canvas.width=img.width;canvas.height=img.height;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(img,0,0);
    // The central gutter is white below the header. Find both top borders in the actual PNG.
    const line=x=>ctx.getImageData(img.width*x,0,1,img.height).data;
    const middle=line(.5);
    let start=img.height-1;
    while(start>0 && middle[4*start]>=250) start--;
    return [.25,.75].map(x=>{
      const pixels=line(x);
      for(let y=start+5;y<img.height;y++) if(pixels[4*y]<240) return y;
      return -1;
    });
  },(await readFile(file)).toString('base64'));
  expect(tops[0]).toBeGreaterThan(0);
  expect(tops[1]).toEqual(tops[0]);
});
