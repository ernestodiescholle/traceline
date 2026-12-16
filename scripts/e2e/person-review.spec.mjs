// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import {test,expect} from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';

// Isolated person-review case: the synthetic OSINT graph with one person.
async function demo(page) {
  await openSyntheticOsint(page, data => {
    data.modules = data.modules.filter(m => m.type !== 'person' || m.id === 'syn-person');
    delete data.modules.find(m => m.id === 'syn-person').values.pinnedFindIds;
    data.canvas.groups = [];
  });
}

async function fingerprint(page,expression) {
  return page.evaluate(async expression=>{
    const bytes=new TextEncoder().encode(window.eval(expression));
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
  },expression);
}

for (const theme of ['light','dark','system']) test(`synthetic pins ${theme}: batch selection, search, persistence and no report mutation`, async({page},info)=>{
  await demo(page);
  await page.evaluate(theme=>window.eval(`applyTheme(${JSON.stringify(theme)})`),theme);
  const before=await fingerprint(page,'JSON.stringify({modules:project.modules.filter(m=>m.type!=="person"),report:project.report,positions:project.canvas.positions,connections:project.canvas.connections})');
  await page.locator('#canvasOverviewSelect').selectOption('people');
  const reportBefore=await fingerprint(page,'JSON.stringify(collectReportData())');
  await expect(page.locator('[data-overview-person]')).toHaveValue('syn-person');
  await expect(page.locator('.person-overview-entry')).toHaveCount(0);
  await expect(page.locator('.research-overview-dialog')).not.toContainText('Verknüpfte Funde zur Prüfung');
  await page.locator('[data-person-pins]').click();
  const form=page.locator('.person-pins-dialog');
  await form.locator('[data-pins-search]').fill('TikTok');
  await form.locator('[name=pin][value="syn-tiktok"]').check();
  await form.locator('[data-pins-search]').fill('Instagram');
  await form.locator('[name=pin][value="syn-instagram"]').check();
  await form.locator('[data-pins-search]').fill('Kein solcher Fund');
  await expect(form.locator('[data-pins-empty]')).toBeVisible();
  await expect(form.locator('[data-pins-count]')).toContainText('2 ausgewählt');
  await form.locator('[data-pins-search]').fill('');
  await form.locator('[data-pin-state]').selectOption('yes');
  await expect(form.locator('[data-pins-row]:visible')).toHaveCount(2);
  await form.locator('[data-pin-category]').selectOption({ label:'Konten & Social Media' });
  await expect(form.locator('[data-pins-row]:visible')).toHaveCount(2);
  await form.locator('[data-pin-state]').selectOption('no');
  await expect(form.locator('[name=pin]:checked:visible')).toHaveCount(0);
  await expect(form.locator('[name=pin]:checked')).toHaveCount(2);
  await form.locator('[data-pin-state]').selectOption('all');
  await form.locator('[data-pin-category]').selectOption('');
  await page.screenshot({path:info.outputPath(`pins-${theme}.png`)});
  await form.getByRole('button',{name:'Speichern',exact:true}).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator('.person-overview-entry')).toHaveCount(2);
  await expect(page.locator('.person-overview-entry').first()).toContainText('Manuell angeheftet');
  expect(await fingerprint(page,'JSON.stringify({modules:project.modules.filter(m=>m.type!=="person"),report:project.report,positions:project.canvas.positions,connections:project.canvas.connections})')).toBe(before);
  expect(await fingerprint(page,'JSON.stringify(collectReportData())')).toBe(reportBefore);
  expect(await page.evaluate(()=>window.eval('JSON.stringify(normalizeProject(project).canvas.connections)===JSON.stringify(project.canvas.connections)'))).toBe(true);
  await page.screenshot({path:info.outputPath(`assigned-${theme}.png`)});
  await page.locator('[data-person-pins]').click();
  await form.locator('[name=pin][value="syn-tiktok"]').uncheck();
  await form.locator('[name=pin][value="syn-instagram"]').uncheck();
  await form.getByRole('button',{name:'Speichern',exact:true}).click();
  await expect(page.locator('.person-overview-entry')).toHaveCount(0);
  await page.locator('[data-overview-close]').click();
  await page.evaluate(()=>window.undoProject());
  expect(await page.evaluate(()=>window.eval('CanvasOrganization.personEntries(project,"syn-person").length'))).toBe(2);
  await page.evaluate(()=>window.redoProject());
  expect(await page.evaluate(()=>window.eval('CanvasOrganization.personEntries(project,"syn-person").length'))).toBe(0);
  await page.evaluate(()=>window.eval('saveDraft()'));
  await page.reload();
  await page.locator('[data-open-case]').first().click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  expect(await page.evaluate(()=>window.eval('project.modules.find(m=>m.id==="syn-person").values.pinnedFindIds'))).toEqual([]);
  await page.evaluate(()=>window.openModuleDetails('syn-person','data'));
  await expect(page.locator('#inspector [data-person-pins]')).toBeVisible();
});

test('synthetic compact graph: no search, expand, intact edges, no card overlap, PNG',async({page},info)=>{
  await demo(page);
  await page.locator('#canvasOverviewSelect').selectOption('research');
  await expect(page.locator('[data-overview-search]')).toHaveCount(0);
  const compactCount=await page.locator('.research-overview-card').count();
  expect(compactCount).toBe(27);
  await expect(page.locator('.overview-content')).not.toContainText('Rechercheweg von oben nach unten');
  // The explicit media projection now hides four media intermediates rather
  // than the old six heuristically chosen leaves. Descendants remain visible.
  await expect(page.locator('[data-overview-expand]')).toHaveText('Alle Nebenfunde anzeigen (4)');
  await page.screenshot({path:info.outputPath('demo-compact.png')});
  for(const variant of ['compact','expanded']) {
    if(variant==='expanded') await page.locator('[data-overview-expand]').click();
    const layout=await page.locator('.research-overview-path').evaluate(path=>{
      const cards=[...path.querySelectorAll('.research-overview-card')].map(n=>({id:n.dataset.overviewNode,x:n.offsetLeft,y:n.offsetTop,w:n.offsetWidth,h:n.offsetHeight}));
      return {cards,width:path.offsetWidth,overflow:cards.some(a=>a.x<0||a.x+a.w>path.offsetWidth),overlap:cards.some((a,i)=>cards.slice(i+1).some(b=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y))};
    });
    expect(layout.overlap).toBe(false);expect(layout.overflow).toBe(false);expect(layout.width).toBeLessThan(3000);
    if(variant==='expanded') expect(layout.cards.length).toBe(31);
    const download=page.waitForEvent('download');await page.locator('[data-overview-export]').click();
    const file=await download;expect(await file.failure()).toBeNull();await file.saveAs(info.outputPath(`demo-${variant}.png`));
  }
});

test('group: shift selection, visible live color, large move control and title',async({page},info)=>{
  await demo(page);
  await page.evaluate(()=>window.eval(`canvasZoom=1;updateCanvasTransform();focusCanvasNode('syn-email');`));
  const node=page.locator('[data-graph-node="syn-email"]');
  await node.locator('.graph-node-heading').click();
  await expect(node).toHaveClass(/selected/);
  const singleStyle=await node.evaluate(n=>({outline:getComputedStyle(n).outlineWidth,badge:getComputedStyle(n,'::after').content}));
  await page.evaluate(()=>window.eval('clearCanvasSelection()'));
  await node.locator('.graph-node-heading').click({modifiers:['Shift']});
  await expect(node).toHaveClass(/multi-selected/);
  const style=await node.evaluate(n=>({outline:getComputedStyle(n).outlineWidth,badge:getComputedStyle(n,'::after').content}));
  expect(singleStyle).toEqual(style);
  expect(parseInt(style.outline)).toBeGreaterThanOrEqual(6);expect(style.badge).toContain('Ausgewählt');
  await page.evaluate(()=>window.eval(`selectedCanvasNodeIds=new Set(['syn-email','syn-birth']);openCanvasGroupDialog();`));
  const form=page.locator('.canvas-action-dialog');
  await form.locator('[name=title]').fill('Deutlich sichtbare Gruppe');
  await form.locator('[name=color]').fill('#bb4466');
  await expect(form.locator('[data-color-value]')).toHaveText('#BB4466');
  expect(await form.locator('[data-color-preview]').evaluate(n=>getComputedStyle(n).backgroundColor)).toBe('rgb(187, 68, 102)');
  await page.screenshot({path:info.outputPath('group-color.png')});
  await form.getByRole('button',{name:'Speichern',exact:true}).click();
  await expect(page.locator('[data-group-move]')).toContainText('Gruppe verschieben');
  expect(await page.locator('.canvas-group header strong').evaluate(n=>parseInt(getComputedStyle(n).fontSize))).toBeGreaterThanOrEqual(30);
});

test('assessment cannot be rewired, escaped text and missing evidence fail closed',async({page})=>{
  await demo(page);
  await page.evaluate(()=>window.eval(`project.canvas.connections.push({id:'guard-review',sourceId:'syn-person',targetId:'syn-tiktok',relationType:'assignedTo',includeInReport:false,personAssessment:{status:'probable',reason:'<img src=x onerror=alert(1)> Künstlicher Text',evidenceIds:['syn-imprint'],updatedAt:''}});resetHistory();rewireCanvasConnection('extra','guard-review','target','syn-reddit','top');`));
  expect(await page.evaluate(()=>window.eval('project.canvas.connections.find(e=>e.id==="guard-review").targetId'))).toBe('syn-tiktok');
  await page.locator('#canvasOverviewSelect').selectOption('people');
  await expect(page.locator('.person-overview-entry')).toContainText('<img src=x onerror=alert(1)>');
  await expect(page.locator('.person-overview-entry img')).toHaveCount(0);
  await page.locator('[data-overview-close]').click();
  await page.evaluate(()=>window.eval(`deleteCanvasModules(['syn-imprint']);project=normalizeProject(project);`));
  expect(await page.evaluate(()=>window.eval('CanvasOrganization.personEntries(project,"syn-person").length'))).toBe(0);
  expect(await page.evaluate(()=>window.eval('project.canvas.connections.find(e=>e.id==="guard-review").includeInReport'))).toBe(false);
});

test('pins preserve assessments, cancel, restore, second person, deletion and PNG',async({page},info)=>{
  await demo(page);
  await page.evaluate(()=>window.eval(`project.canvas.connections.push({id:'earlier',sourceId:'syn-person',targetId:'syn-tiktok',relationType:'linked',includeInReport:false,personAssessment:{status:'rejected',reason:'Frühere Bewertung erhalten',evidenceIds:[],updatedAt:''}});project.modules.push({id:'second-person',type:'person',values:{name:'Zweite Testperson'},narrative:'',autoText:false,images:[],attachments:[]});resetHistory();openModuleDetails('syn-person','data');`));
  const earlier=await page.evaluate(()=>window.eval('JSON.stringify(project.canvas.connections)'));
  await page.locator('#inspector [data-person-pins]').click();
  const form=page.locator('.person-pins-dialog');
  await form.locator('[name=pin][value="syn-tiktok"]').check();
  await form.getByRole('button',{name:'Abbrechen',exact:true}).click();
  expect(await page.evaluate(()=>window.eval('project.modules.find(m=>m.id==="syn-person").values.pinnedFindIds'))).toBeUndefined();
  await page.locator('#inspector [data-person-pins]').click();
  await form.locator('[name=pin][value="syn-tiktok"]').check();
  await form.getByRole('button',{name:'Speichern',exact:true}).click();
  await page.evaluate(()=>window.openModuleDetails('second-person','data'));
  await page.locator('#inspector [data-person-pins]').click();
  await form.locator('[name=pin][value="syn-tiktok"]').check();
  await form.getByRole('button',{name:'Speichern',exact:true}).click();
  expect(await page.evaluate(()=>window.eval('JSON.stringify(project.canvas.connections)'))).toBe(earlier);
  expect(await page.evaluate(()=>window.eval('JSON.stringify(normalizeProject(project).modules.find(m=>m.id==="syn-person").values.pinnedFindIds)'))).toBe('["syn-tiktok"]');
  expect(await page.evaluate(()=>window.eval('saveDraft()'))).toBe(true);
  await page.reload();await page.locator('[data-open-case]').first().click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  for(const id of ['syn-person','second-person']) expect(await page.evaluate(id=>window.eval(`CanvasOrganization.personEntries(project,${JSON.stringify(id)}).map(e=>e.module.id)`),id)).toEqual(['syn-tiktok']);
  await page.locator('#canvasOverviewSelect').selectOption('people');
  await page.locator('[data-overview-person]').selectOption('syn-person');
  await expect(page.locator('.person-overview-entry')).toContainText('Manuell angeheftet');
  await page.getByText('Vorhandene Einzelbewertungen (1)',{exact:true}).click();
  await expect(page.locator('.person-review-section')).toContainText('Frühere Bewertung erhalten');
  const pending=page.waitForEvent('download');await page.locator('[data-overview-export]').click();
  const file=await pending;expect(await file.failure()).toBeNull();await file.saveAs(info.outputPath('manual-person-pins.png'));
  await page.locator('[data-overview-close]').click();
  await page.evaluate(()=>window.eval(`deleteCanvasModules(['syn-tiktok']);`));
  for(const id of ['syn-person','second-person']) expect(await page.evaluate(id=>window.eval(`project.modules.find(m=>m.id===${JSON.stringify(id)}).values.pinnedFindIds`),id)).toEqual([]);
  await page.evaluate(()=>window.undoProject());
  expect(await page.evaluate(()=>window.eval('CanvasOrganization.personEntries(project,"syn-person").map(e=>e.module.id)'))).toEqual(['syn-tiktok']);
});
