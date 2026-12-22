// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { openPart, proposedText } from './live-report-helpers.mjs';
import {test,expect} from './workspace-test-fixture.mjs';

async function seed(page){
  await page.addInitScript(()=>{
    const fixture={id:'relation-prose-qa',version:6,case:{caseNumber:'SYNTHETIC-RELATION-PROSE'},canvas:{coordinateVersion:2,connections:[],positions:{}},modules:[
      {id:'source',type:'tiktok',values:{username:'@quelle_qa',displayName:'Quelle QA',profileId:'12345001',url:'https://example.test/quelle'}},
      {id:'target',type:'genericAccount',values:{platform:'WhatsApp',accountCategory:'Messenger',username:'ziel_qa',displayName:'Ziel QA',profileId:'23456002',number:'+49123450000'}},
      {id:'website',type:'urlEntity',values:{title:'Webseite QA',url:'https://example.test/web',publisher:'Herausgeber QA'}}
    ].map(m=>({...m,values:{includeInReport:true,attributionStatus:'existenceOnly',...m.values},narrative:'Unveränderter Handtext '+m.id+'.',autoText:false,images:[],attachments:[]}))};
    if(!localStorage.getItem('osint-berichtsbaukasten.cases.v2')) localStorage.setItem('osint-berichtsbaukasten.cases.v2',JSON.stringify({version:6,activeCaseId:fixture.id,cases:[fixture]}));
  });
  await page.goto('/');await page.locator('[data-open-case="relation-prose-qa"]').click();
}
const panel=(page,id)=>page.locator(`#inspector [data-graph-proposal="${id}"]`);

test('published/mentions UI changes affect only the proposed predicate and preserve the finding',async({page})=>{
  await seed(page);await page.evaluate(()=>openModuleDetails('target','relation'));
  await page.locator('#connectRelationButton').click();await page.locator('#derivedFromSelect').selectOption('source');
  await page.locator('#relationTypeSelect').selectOption('published');await page.locator('[data-inspector-tab="report"]').click();
  await expect(panel(page,'target')).toContainText('Auf dem TikTok-Konto „@quelle_qa“ wurde das WhatsApp-Konto „ziel_qa“ veröffentlicht.');
  for(const value of ['Ziel QA','23456002','+49123450000']) await expect(panel(page,'target')).toContainText(value);
  await expect(page.locator('#module-narrative')).toHaveValue('Unveränderter Handtext target.');
  await panel(page,'target').locator('[data-graph-accept]').click();
  const accepted=await page.locator('#module-narrative').inputValue();
  await page.locator('[data-inspector-tab="relation"]').click();await page.locator('#relationTypeSelect').selectOption('mentions');
  await page.locator('[data-inspector-tab="report"]').click();
  await expect(panel(page,'target').locator('.graph-proposal-text')).toContainText('erwähnt');
  await expect.poll(()=>proposedText(page,'target')).not.toContain('veröffentlicht');
  await expect(page.locator('#module-narrative')).toHaveValue(accepted);
  await panel(page,'target').locator('[data-graph-accept]').click();
  const mention=await page.locator('#module-narrative').inputValue();
  await page.locator('[data-inspector-tab="relation"]').click();await openPart(page,'relation');await page.locator('#disconnectRelationButton').click();
  await page.locator('[data-inspector-tab="report"]').click();
  await expect.poll(()=>proposedText(page,'target')).not.toContain('@quelle_qa');
  await expect(page.locator('#module-narrative')).toHaveValue(mention);
});

test('custom comparison is natural and disabling it invalidates only the proposal, including after reload',async({page})=>{
  await seed(page);await page.evaluate(()=>openModuleDetails('website','relation'));
  await page.locator('#connectRelationButton').click();await page.locator('#derivedFromSelect').selectOption('source');
  await page.locator('#relationTypeSelect').selectOption('derived');
  await openPart(page,'relation');await page.locator('[data-add-custom-basis]').click();await page.locator('[data-custom-basis="0"]').fill('Identisches Impressum');
  await page.locator('[data-inspector-tab="report"]').click();
  await expect(panel(page,'website').locator('.graph-proposal-text')).toContainText('anhand des identischen Impressums');
  await expect.poll(()=>proposedText(page,'website')).not.toContain('Vergleichshinweis');
  await panel(page,'website').locator('[data-graph-accept]').click();const accepted=await page.locator('#module-narrative').inputValue();
  await page.locator('[data-inspector-tab="relation"]').click();await page.locator('[data-custom-basis-enabled="0"]').uncheck();
  await page.locator('[data-inspector-tab="report"]').click();
  await expect.poll(()=>proposedText(page,'website')).not.toContain('Impressum');
  await expect(page.locator('#module-narrative')).toHaveValue(accepted);
  await page.evaluate(()=>saveDraft());await page.reload();await page.locator('[data-open-case="relation-prose-qa"]').click();
  await page.evaluate(()=>openModuleDetails('website','report'));
  await expect(page.locator('#module-narrative')).toHaveValue(accepted);
  await expect.poll(()=>proposedText(page,'website')).not.toContain('Impressum');
});

test('all relation types reach the shared production plan and factual gate',async({page})=>{
  await seed(page);
  const result=await page.evaluate(()=>{
    const target=project.modules.find(m=>m.id==='website');
    const texts=[];
    for(const relation of relationTypes){
      Object.assign(target.values,{derivedFromId:'source',relationType:relation.key,relationBasis:[],customRelationBasis:[]});
      const plan=syncReportGraph().plans.get(target.id),text=checkedGraphRuleDraft(plan);
      const review=LocalLlmProvider.reviewOutput(text,reportFactFromModule(target),{sourceText:text,reportPlan:plan});
      texts.push({type:relation.key,text,ok:review.ok,errors:review.errors});
    }
    return {texts,narrative:target.narrative};
  });
  expect(result.texts).toHaveLength(13);expect(result.narrative).toBe('Unveränderter Handtext website.');
  for(const item of result.texts){expect(item.errors,item.type).toEqual([]);expect(item.text).not.toContain('ist die Beziehung');}
});
