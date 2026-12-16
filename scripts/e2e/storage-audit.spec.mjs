// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

test.use({ serviceWorkers: 'block' });
const key = 'osint-berichtsbaukasten.cases.v2';
const fixture = { id: 'synthetic-audit', version: 6, case: { caseNumber: 'QA-STORAGE' }, modules: [], canvas: {} };
async function ready(page) { await page.goto('/'); await page.waitForFunction(() => !document.body.inert); }

for (const mode of ['future', 'unknown', 'duplicate']) test(`stored ${mode} data is protected without losing entities`, async ({ page }) => {
  const record = { ...fixture, modules: [{ id:'m1', type:'person', values:{ name:'Synthetic' }, narrative:'Preserved manual text' }] };
  if (mode === 'future') record.version = 7;
  if (mode === 'unknown') record.modules[0].type = 'future-type';
  if (mode === 'duplicate') record.modules.push({ ...record.modules[0] });
  const original = JSON.stringify({ cases:[record] });
  await page.addInitScript(({key,original}) => { localStorage.setItem(key, original); }, { key, original });
  await ready(page);
  await expect(page.getByRole('heading', { name:'Ablage geschützt' })).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(original);
});

test('changed embedded evidence hash aborts JSON import before publication', async ({ page }) => {
  await ready(page);
  const messages=[];
  page.on('dialog', dialog => { messages.push(dialog.message()); return dialog.accept(); });
  const record={ ...fixture, modules:[{ id:'m1',type:'person',values:{},images:[{id:'a1',name:'synthetic.png',dataUrl:'data:image/png;base64,AQID',sha256:'0'.repeat(64)}] }] };
  await page.locator('#projectFileInput').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(record))});
  await expect.poll(() => messages.some(message => message.includes('SHA-256'))).toBe(true);
  await expect(page.locator('.case-card')).toHaveCount(0);
});

test('referenced profile cannot be deleted or detach its cases and logo', async ({ page }) => {
  await ready(page);
  await page.evaluate(record => window.eval(`profileStore={version:2,defaultProfileId:'qa-profile',profiles:[{id:'qa-profile',name:'Synthetic profile',values:{}}]};selectedProfileId='qa-profile';caseStore.cases=[${JSON.stringify({...record,case:{...record.case,reportProfileId:'qa-profile'}})}];openProfileManager();`), fixture);
  await page.locator('#deleteProfileButton').click();
  expect(await page.evaluate(() => window.eval('profileStore.profiles.length'))).toBe(1);
  expect(await page.evaluate(() => window.eval('caseStore.cases[0].case.reportProfileId'))).toBe('qa-profile');
  await expect(page.getByText('Dieses Profil wird noch von Vorgängen verwendet. Bitte dort zuerst ein anderes Profil anwenden.')).toBeVisible();
});

test('native generation after deletion discards stale cache without resurrecting evidence references', async ({ page }) => {
  await page.addInitScript(({key,fixture}) => {
    localStorage.setItem(key,JSON.stringify({cases:[fixture]}));
    window.qaNativeWrites=[];
    window.__TAURI__={core:{invoke:async(command,args)=>{
      if(command==='desktop_storage_generation') return 'synthetic-deletion-generation';
      if(command==='load_case_projects') return [];
      if(command==='load_profiles') return JSON.stringify({profiles:[]});
      if(command==='local_llm_status') return JSON.stringify({runtimeAvailable:false,status:'missing'});
      if(command==='save_case_project') window.qaNativeWrites.push(args);
      return '';
    }}};
  },{key,fixture});
  await ready(page);
  await expect(page.locator('.case-card')).toHaveCount(0);
  expect(await page.evaluate(() => window.qaNativeWrites)).toEqual([]);
});

for (const mode of ['equal-unsaved','newer-unsaved','older-cache','identical','empty-cache','v264-default','v264-text','v264-grade','v264-false','v264-missing-grade',
  'v264-explicit-unresolved','v264-note','v264-note-edit','v264-template','v264-doc-edit','missing-file-time','missing-cache-time',
  'timestamp-free','timestamp-free-edit','different-createdAt','field-no-id','field-edit','field-different-id']) test(`native startup revision recovery: ${mode}`, async ({page})=>{
  const native={...fixture,createdAt:'2026-09-13T00:00:00.000Z',updatedAt:'2026-09-13T00:00:01.000Z',modules:[{id:'m1',type:'person',values:{name:'Synthetic'},narrative:'Native saved text',autoText:false,images:[],attachments:[]}]};
  const card=native.modules[0];
  if(mode.startsWith('v264-note')) Object.assign(card,{type:'freeText',values:{canvasNote:true,heading:'Notiz',text:'QA'}});
  if(['v264-template','v264-doc-edit'].includes(mode)) {
    native.mode='documentationReport';
    Object.assign(card,{type:'docCard',values:{title:'QA',cardNote:'QA'}});
    if(mode==='v264-template') native.templateId='qa-template';
  }
  if(mode.startsWith('field-')) {
    Object.assign(card,{type:'custom',values:{title:'QA',customFields:[{key:'Referenz',value:'QA-123'}]}});
    if(mode==='field-different-id') card.values.customFields[0].id='original';
  }
  const cached=structuredClone(native);
  if(mode==='field-edit') cached.modules[0].values.customFields[0].value='QA-456';
  if(mode==='field-different-id') cached.modules[0].values.customFields[0].id='changed';
  if(mode.startsWith('v264-')) {
    if(['v264-default','v264-text','v264-grade','v264-false'].includes(mode)) card.values.attributionStatus='probable';
    if(mode==='v264-explicit-unresolved') card.values.attributionStatus='unresolved';
    if(mode==='v264-note-edit') cached.modules[0].values.text='Unsaved';
    if(mode==='v264-doc-edit') cached.modules[0].values.cardNote='Unsaved';
    cached.modules[0].values.attributionStatus=mode==='v264-grade'?'definite':'probable';
    cached.modules[0].values.probableMatch=mode!=='v264-false';
    if(mode==='v264-text') cached.modules[0].narrative='Unsaved manual text';
  } else if(!mode.startsWith('field-') && !['identical','timestamp-free','different-createdAt'].includes(mode)) cached.modules[0].narrative='Unsaved manual text';
  if(mode.startsWith('timestamp-free')) {
    for(const version of [native,cached]) {
      delete version.createdAt;
      delete version.updatedAt;
    }
  }
  if(mode==='different-createdAt') cached.createdAt='2026-09-12T00:00:00.000Z';
  if(mode==='missing-file-time') delete native.updatedAt;
  if(mode==='missing-cache-time') delete cached.updatedAt;
  if(mode==='newer-unsaved') cached.updatedAt='2026-09-13T00:00:02.000Z';
  if(mode==='older-cache') cached.updatedAt='2026-09-13T00:00:00.000Z';
  const original=JSON.stringify({cases:mode==='empty-cache'?[]:[cached]});
  await page.addInitScript(({key,original,native})=>{
    if(!localStorage.getItem(key)) localStorage.setItem(key,original);
    window.qaNativeWrites=[];
    window.__TAURI__={core:{invoke:async(command,args)=>{
      if(command==='desktop_storage_generation') return '';
      if(command==='load_case_projects') {
        // Keep the two clock-generated defaults in distinct milliseconds.
        if(!native.createdAt) await new Promise(resolve=>setTimeout(resolve,20));
        return [JSON.stringify(native)];
      }
      if(command==='load_profiles') return JSON.stringify({profiles:[]});
      if(command==='local_llm_status') return JSON.stringify({runtimeAvailable:false,status:'missing'});
      if(command==='save_case_project') window.qaNativeWrites.push(args);
      return '';
    }}};
  },{key,original,native});
  await ready(page);
  const protectedState=['equal-unsaved','newer-unsaved','v264-text','v264-grade','v264-false','v264-explicit-unresolved','v264-note-edit','v264-doc-edit','missing-file-time','missing-cache-time','timestamp-free-edit','different-createdAt','field-edit','field-different-id'].includes(mode);
  if(protectedState) {
    await expect(page.getByRole('heading',{name:'Ablage geschützt'})).toBeVisible();
    await expect(page.locator('#caseDashboard')).toBeHidden();
    await expect(page.locator('#newProjectButton')).toBeDisabled();
    await expect(page.locator('#openProjectButton')).toBeDisabled();
    await expect(page.locator('[data-recovery-cache]')).toBeVisible();
    expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe(original);
  } else {
    await expect(page.getByRole('heading',{name:'Ablage geschützt'})).toHaveCount(0);
    await expect(page.locator('.case-card')).toHaveCount(1);
    expect(await page.evaluate(()=>window.eval('caseStore.cases[0].modules[0].narrative'))).toBe('Native saved text');
    if(['v264-missing-grade','v264-template','v264-note'].includes(mode)) {
      const values=await page.evaluate(()=>caseStore.cases[0].modules[0].values);
      expect(values.attributionStatus).toBe('unresolved');
      expect(values).not.toHaveProperty('probableMatch');
    }
    await page.reload();
    await page.waitForFunction(()=>!document.body.inert);
    await expect(page.getByRole('heading',{name:'Ablage geschützt'})).toHaveCount(0);
  }
  expect(await page.evaluate(()=>window.qaNativeWrites)).toEqual([]);
});
