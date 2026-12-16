// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { expectMigratedDocumentation, legacyDocumentationCase } from './legacy-documentation-fixture.mjs';

// Desktop bundles have no service worker; keep HTTP fixture routing equivalent.
test.use({ serviceWorkers: 'block' });

const fixture = { id:'backup-qa', version:6, case:{caseNumber:'ZIP-QA'}, modules:[], canvas:{} };
async function desktop(page, generation='') {
  await page.addInitScript(({fixture,generation,legacyDocumentationCase})=>{
    if (generation) localStorage.setItem('osint-berichtsbaukasten.cases.v2', JSON.stringify({version:2,cases:[{...fixture,id:'stale-case'}]}));
    window.qaCalls=[];window.qaSavePath='/synthetic-backup.zip';window.qaOpenPath=null;
    window.__TAURI__={dialog:{save:async()=>window.qaSavePath,open:async()=>window.qaOpenPath},core:{invoke:async(command,args)=>{
      window.qaCalls.push({command,args});
      const restored = sessionStorage.getItem('qa-legacy-doc-restored') === 'yes';
      if(command==='desktop_storage_generation') return restored ? 'restore-legacy-doc-generation' : generation;
      if(command==='load_case_projects') {
        if (!restored) return [JSON.stringify(fixture)];
        const stored = structuredClone(legacyDocumentationCase);
        const asset = stored.modules[0].attachments[0];
        delete asset.dataUrl;
        asset.storageRef = { kind:'desktop-file', path:'Belege/Vermerk.txt' };
        return [JSON.stringify(stored)];
      }
      if(command==='read_case_asset' && restored) return legacyDocumentationCase.modules[0].attachments[0].dataUrl;
      if(command==='load_profiles') return JSON.stringify({profiles:[]});
      if(command==='local_llm_status') return JSON.stringify({runtimeAvailable:false,status:'unavailable'});
      if(command==='create_full_backup') return JSON.stringify({cases:1,files:2});
      if(command==='preview_full_backup') return JSON.stringify({
        source: args.filePath, applicationVersion:'0.18.0', createdAtMs:null, fileDateMs:1700000000000,
        cases:2, profiles:1, fingerprint:'a'.repeat(64),
        comparison:{currentCases:1,currentProfiles:0,caseOverlaps:[{label:'ZIP-QA',sameId:false,sameLabel:true}],profileOverlaps:[]}
      });
      if(command==='restore_full_backup') {
        if (window.qaRestoreLegacyDoc) sessionStorage.setItem('qa-legacy-doc-restored', 'yes');
        if (window.qaRestoreSuccess) return JSON.stringify({cases:2,backupPath:'/synthetic-safety.zip',previousPath:'/synthetic-previous'});
        throw new Error('Automatische Sicherung fehlgeschlagen: kein Speicherplatz');
      }
      if(command==='plugin:dialog|message' && window.qaHoldMessage) return new Promise(resolve => { window.qaCloseMessage = resolve; });
      return null;
    }}};
  },{fixture,generation,legacyDocumentationCase});
  await page.goto('/');await page.waitForFunction(()=>!document.body.inert);
}
for(const theme of ['light','dark','system']) test(`full ZIP backup flushes shared storage and embeds profile logo: ${theme}`,async({page},info)=>{
  await desktop(page);
  await page.locator('#themeSelect').selectOption(theme);
  await page.evaluate(()=>window.eval(`profileStore={version:1,profiles:[{id:'logo-qa',name:'QA',values:{logo:{source:'assets/qa.png',type:'image/png'}}}]}`));
  await page.locator('#manageMenu summary').click();
  const button=page.getByRole('button',{name:'Vollsicherung (.zip)',exact:true});
  await expect(button).toBeVisible();await button.click();
  await expect(page.locator('#saveStatus')).toHaveText('Vollsicherung geprüft');
  const calls=await page.evaluate(()=>window.qaCalls);
  const backup=calls.find(c=>c.command==='create_full_backup');
  expect(backup.args.filePath).toBe('/synthetic-backup.zip');
  const logo=JSON.parse(backup.args.profilesJson).profiles[0].values.logo;
  expect(logo.dataUrl).toMatch(/^data:image\/png;base64,/);expect(logo).not.toHaveProperty('source');
  expect(calls.findIndex(c=>c.command==='save_case_project')).toBeLessThan(calls.indexOf(backup));
  expect(calls.findIndex(c=>c.command==='save_profiles')).toBeLessThan(calls.indexOf(backup));
  expect(await page.evaluate(()=>document.body.inert)).toBe(false);
  await page.screenshot({path:info.outputPath(`backup-${theme}.png`)});
});
test('cancelled file picker never requests a preview or a restore', async ({ page }) => {
  await desktop(page);
  await page.evaluate(() => { window.qaSavePath=null; window.qaOpenPath=null; window.qaCalls=[]; });
  await page.locator('#manageMenu summary').click();
  await page.locator('#dashboardBackupButton').click();
  await page.locator('#manageMenu summary').click();
  await page.locator('#dashboardOpenProjectButton').click();
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  expect(await page.evaluate(() => window.qaCalls)).toEqual([]);
});
test('new desktop generation discards stale cache before merging native cases',async({page})=>{
  await desktop(page,'restore-new-qa');
  const state=await page.evaluate(()=>window.eval(`({ids:caseStore.cases.map(c=>c.id),generation:localStorage.getItem(DESKTOP_GENERATION_KEY),writes:qaCalls.filter(c=>c.command==='save_case_project')})`));
  expect(state.ids).toEqual(['backup-qa']);expect(state.generation).toBe('restore-new-qa');expect(state.writes).toEqual([]);
});

test('ZIP preview identifies a legacy archive and cancel leaves the store alone', async ({ page }) => {
  await desktop(page);
  await page.evaluate(() => { window.qaOpenPath='/synthetic.zip'; window.qaCalls=[]; });
  await page.locator('#manageMenu summary').click();
  await page.locator('#dashboardOpenProjectButton').click();
  const dialog = page.getByRole('dialog', { name:'ZIP-Wiederherstellung prüfen' });
  await expect(dialog).toContainText('/synthetic.zip');
  await expect(dialog).toContainText('TraceLine 0.18.0');
  await expect(dialog).toContainText('Dateidatum der Altsicherung');
  await expect(dialog).toContainText('2 Vorgänge, 1 Profil');
  await expect(dialog).toContainText('1 übereinstimmender Vorgang');
  await dialog.locator('summary').click();
  await expect(dialog.getByText('ZIP-QA (Referenznummer / Vorgangsnummer)')).toBeVisible();
  await expect(dialog.getByRole('button', { name:'Als Arbeitsbereich öffnen' })).toBeEnabled();
  const backgroundFocused = await page.evaluate(() => {
    const button = document.querySelector('#dashboardNewCaseButton');
    button.focus();
    return document.activeElement === button;
  });
  expect(backgroundFocused).toBe(false);
  await dialog.getByRole('button', { name:'Abbrechen' }).click();
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  expect(await page.evaluate(() => window.qaCalls.map(c => c.command))).toEqual(['preview_full_backup']);
});

for (const success of [true,false]) test(`confirmed ZIP restore waits for one result message before reload: ${success}`, async ({ page }) => {
  await desktop(page);
  let navigations=0;
  page.on('framenavigated',frame=>{if(frame===page.mainFrame()) navigations++;});
  await page.evaluate(success=>{
    window.qaOpenPath='/synthetic.zip';window.qaRestoreSuccess=success;window.qaHoldMessage=true;window.qaCalls=[];
  },success);
  await page.locator('#manageMenu summary').click();
  await page.locator('#dashboardOpenProjectButton').click();
  const preview = page.getByRole('dialog', { name:'ZIP-Wiederherstellung prüfen' });
  await preview.getByRole('button', { name:'Gesamtbestand ersetzen …' }).click();
  const dialog = page.getByRole('dialog', { name:'Gesamtbestand ersetzen' });
  await expect(dialog.getByRole('button', { name:'Bestand ersetzen' })).toBeDisabled();
  await dialog.locator('input').fill('ersetzen');
  await expect(dialog.getByRole('button', { name:'Bestand ersetzen' })).toBeDisabled();
  await dialog.locator('input').fill('ERSETZEN');
  await dialog.getByRole('button', { name:'Bestand ersetzen' }).click();
  await page.waitForFunction(()=>typeof window.qaCloseMessage==='function');
  expect(navigations).toBe(0);
  await expect(page.locator('body')).toHaveAttribute('inert');
  const calls=await page.evaluate(()=>window.qaCalls);
  const restore = calls.filter(c=>c.command==='restore_full_backup');
  expect(restore).toHaveLength(1);
  expect(restore[0].args).toMatchObject({filePath:'/synthetic.zip', fingerprint:'a'.repeat(64), confirmation:'ERSETZEN'});
  expect(calls.findIndex(c=>c.command==='save_profiles')).toBeLessThan(calls.indexOf(restore[0]));
  const messages=calls.filter(c=>c.command==='plugin:dialog|message' && !c.args.buttons);
  expect(messages).toHaveLength(1);
  expect(messages[0].args.message).toContain(success?'/synthetic-safety.zip':'kein Speicherplatz');
  await page.evaluate(()=>window.qaCloseMessage());
  await expect.poll(()=>navigations).toBe(1);
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  await expect(page.locator('#dashboardOpenProjectButton')).toBeEnabled();
});
test('ZIP operations wait for an active attachment import',async({page})=>{
  await desktop(page);
  await page.evaluate(()=>{window.eval(`void trackAssetImport(()=>new Promise(resolve=>{window.qaFinishImport=resolve;}));`);});
  await page.locator('#manageMenu summary').click();
  await page.locator('#dashboardBackupButton').click();
  await page.locator('#manageMenu summary').click();
  await page.locator('#dashboardOpenProjectButton').click();
  expect(await page.evaluate(()=>window.qaCalls.some(c=>['create_full_backup','restore_full_backup'].includes(c.command)))).toBe(false);
  await page.evaluate(()=>window.qaFinishImport());
  await page.locator('#manageMenu summary').click();
  await page.locator('#dashboardBackupButton').click();
  await expect(page.locator('#saveStatus')).toHaveText('Vollsicherung geprüft');
});

test('a full ZIP restore loads and opens legacy documentation after reload', async ({ page }) => {
  await desktop(page);
  await page.evaluate(() => {
    window.qaOpenPath = '/synthetic/Alte-Dokumentation.zip';
    window.qaRestoreSuccess = window.qaRestoreLegacyDoc = true;
  });
  await page.locator('#manageMenu summary').click();
  await page.locator('#dashboardOpenProjectButton').click();
  const preview = page.getByRole('dialog', { name:'ZIP-Wiederherstellung prüfen' });
  await preview.getByRole('button', { name:'Gesamtbestand ersetzen …' }).click();
  const confirmation = page.getByRole('dialog', { name:'Gesamtbestand ersetzen' });
  await confirmation.locator('input').fill('ERSETZEN');
  await confirmation.getByRole('button', { name:'Bestand ersetzen' }).click();
  await expect(page.locator('.case-card')).toContainText('QA-ALT-DOK');
  await expectMigratedDocumentation(page);
  await page.evaluate(() => saveDraft());
  const saved = await page.evaluate(() => qaCalls.filter(c => c.command === 'save_case_project').at(-1));
  expect(JSON.parse(saved.args.projectJson).mode).toBe('documentationReport');
});
