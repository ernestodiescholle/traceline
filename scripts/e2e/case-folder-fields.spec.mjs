// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

test.use({ serviceWorkers: 'block' });

test('custom fields stay inside narrow inspector; 20-field cap preserves legacy fields', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(() => window.eval(`project=defaultProject();project.modules=[{id:'custom-qa',type:'custom',values:{customFields:[]},images:[],attachments:[],narrative:'Manuell',autoText:false}];project=normalizeProject(project);showWorkarea();openModuleDetails('custom-qa','data');`));
  for (let i=0;i<20;i++) await page.locator('#addCustomFieldButton').click();
  await expect(page.locator('#addCustomFieldButton')).toBeDisabled();
  await expect(page.locator('.custom-field-row')).toHaveCount(20);
  await page.locator('#addCustomFieldButton').dispatchEvent('click');
  await expect(page.locator('.custom-field-row')).toHaveCount(20);
  for (const theme of ['light','dark','system']) {
    await page.evaluate(theme => { window.applyTheme(theme); document.querySelector('.custom-fields-editor').style.width='220px'; }, theme);
    expect(await page.locator('.custom-fields-editor').evaluate(el => {
      const box=el.getBoundingClientRect();
      return el.scrollWidth<=el.clientWidth+1 && [...el.querySelectorAll('input,button')].every(child=>child.getBoundingClientRect().right<=box.right+1);
    })).toBe(true);
    await page.locator('.custom-fields-heading').evaluate(el=>el.scrollIntoView({block:'start'}));
    await page.screenshot({ path: testInfo.outputPath(`custom-fields-${theme}.png`) });
  }
  await page.locator('[data-remove-custom-field="0"]').click();
  await expect(page.locator('#addCustomFieldButton')).toBeEnabled();
  await page.evaluate(()=>window.eval(`project.modules[0].values.customFields=Array.from({length:25},(_,i)=>({id:'f'+i,key:'Feld '+i,value:'Altwert '+i}));project=normalizeProject(project);renderInspector();`));
  await expect(page.locator('.custom-field-row')).toHaveCount(25);
  await expect(page.locator('#addCustomFieldButton')).toBeDisabled();
  await page.locator('[data-custom-field-value="24"]').fill('Bearbeitet');
  expect(await page.evaluate(()=>window.eval('project.modules[0].values.customFields[24].value'))).toBe('Bearbeitet');
});

test('new desktop case opens its own folder', async ({ page }) => {
  await page.addInitScript(() => {
    window.folderCalls=[];
    window.__TAURI__={core:{invoke:async(command,args)=>{
      window.folderCalls.push({command,args});
      if(command==='save_case_project' && window.folderSaveFails) throw new Error('Synthetischer Schreibfehler');
      if(command==='desktop_storage_generation') return '';
      if(command==='load_case_projects') return [];
      if(command==='load_profiles') return JSON.stringify({profiles:[]});
      if(command==='local_llm_status') return JSON.stringify({runtimeAvailable:false,status:'unavailable'});
      if(command==='open_case_directory') return '/synthetic/new-case';
      return null;
    }}};
  });
  await page.goto('/'); await page.waitForFunction(()=>!document.body.inert);
  await page.evaluate(()=>window.createNewProject());
  await expect(page.locator('#openCaseFolderButton')).toBeEnabled();
  await page.locator('#openCaseFolderButton').click();
  expect(await page.evaluate(()=>window.folderCalls.filter(c=>c.command==='open_case_directory').map(c=>c.args.caseId))).toEqual([await page.evaluate(()=>window.eval('project.id'))]);
  expect(await page.evaluate(()=>{
    const opening=window.folderCalls.findIndex(c=>c.command==='open_case_directory');
    return window.folderCalls.slice(0,opening).some(c=>c.command==='save_case_project'&&c.args.caseId===window.folderCalls[opening].args.caseId);
  })).toBe(true);
  await page.evaluate(()=>{window.folderCalls=[];window.folderSaveFails=true;});
  await page.locator('#openCaseFolderButton').click();
  await expect(page.locator('#openCaseFolderButton')).toBeEnabled();
  expect(await page.evaluate(()=>window.folderCalls.some(c=>c.command==='open_case_directory'))).toBe(false);
});
