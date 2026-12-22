// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { openPart,proposedText } from './live-report-helpers.mjs';
import {test, expect} from './workspace-test-fixture.mjs';

const original = 'Drei Beiträge zeigen dieselbe Werkstatt.';
async function setup(page) {
  await page.addInitScript(original => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1','localLlm');
    const fixture={id:'proposal-qa',version:6,case:{caseNumber:'PROPOSAL-QA',providedInfo:'Eine amtliche Identitätsprüfung liegt nicht vor.'},
      modules:[{id:'qa-profile',type:'facebook',autoText:false,narrative:original,
        values:{profileName:'QA Beispiel',includeInReport:true,attributionStatus:'unresolved',internalNotes:'Im Profil steht, dass dort regelmäßig Werkstattbilder veröffentlicht werden.'},images:[],attachments:[]}],canvas:{}};
    window.qaOutput='';window.qaCalls=0;window.qaCancel=false;
    window.__TAURI__={core:{invoke:async(command,args)=>{
      if(command==='local_llm_status')return JSON.stringify({runtimeAvailable:true,model:{path:'/synthetic/qa.gguf',fileName:'qa.gguf'},status:'ready'});
      if(command==='desktop_storage_generation')return '';
      if(command==='load_case_projects')return [JSON.stringify(fixture)];
      if(command==='load_profiles')return null;
      if(command==='local_llm_generate') {
        window.qaCalls++;
        if(window.qaHold)return new Promise((resolve,reject)=>{window.qaResolve=resolve;window.qaReject=reject;});
        return window.qaOutput;
      }
      if(command==='local_llm_cancel'){window.qaCancel=true;window.qaReject?.(new Error('Synthetic native cancellation'));return null;}
      return null;
    }}};
  },original);
  await page.goto('/');await page.locator('[data-open-case]').click();
}
async function openReportBlock(page, kind) {
  await page.locator('#liveReportButton').click();
  await page.getByLabel(kind==='intro'?'Einleitung erstellen':'Abschluss erstellen',{exact:true}).click();
}
const exportedText = page => page.evaluate(()=>{
  const data=collectReportData();
  return [data.reportIntro,data.reportConclusion,...data.reportParagraphs.map(p=>p.text)].join('\n');
});

for(const kind of ['intro','conclusion'])test(`document ${kind}: existing proposal UI protects export until accepted; discard and stale source`,async({page})=>{
  await setup(page);await openReportBlock(page, kind);
  const response=kind==='intro'?'Eine amtliche Identitätsprüfung wurde nicht durchgeführt.':'Drei Beiträge zeigen dasselbe Werkstattbild.';
  const baseline=await exportedText(page);
  await page.evaluate(response=>{window.qaOutput=response;},response);
  const button=page.locator(`[data-generate-report-block="${kind}"]`);
  const field=page.locator(kind==="intro"?".report-intro[contenteditable]":".report-conclusion [contenteditable]");
  // The proposal appears directly at its block, already open and visible.
  const proposal=page.locator(`[data-report-block-section="${kind}"] .report-redaction-proposal`);
  await button.click();await expect(proposal).toContainText(response);
  await expect(proposal.locator('.report-redaction-comparison')).toBeVisible();
  await expect(page.locator('[data-redaction-scope="all"] .report-redaction-proposal')).toHaveCount(0);
  expect(await page.evaluate(k=>project.report[k].text,kind)).toBe('');await expect(field).toHaveText(kind==='intro'?'Die folgenden Abschnitte geben den Rechercheverlauf und die daraus gewonnenen Erkenntnisse wieder.':'');expect(await exportedText(page)).toBe(baseline);
  await proposal.locator('[data-discard-redaction-proposal]').click();await expect(proposal).toHaveCount(0);
  expect(await page.evaluate(k=>project.report[k].text,kind)).toBe('');await expect(field).toHaveText(kind==='intro'?'Die folgenden Abschnitte geben den Rechercheverlauf und die daraus gewonnenen Erkenntnisse wieder.':'');expect(await exportedText(page)).toBe(baseline);
  await button.click();await expect(proposal).toContainText(response);
  await page.locator('[data-accept-redaction="0"]').click();await expect(field).toHaveText(response);
  expect(await exportedText(page)).toContain(response);
  const updated = kind === 'intro' ? 'Eine amtliche Prüfung der Identität liegt nicht vor.' : 'Auf drei Beiträgen ist dieselbe Werkstatt zu sehen.';
  await page.evaluate(updated => { window.qaOutput = updated; }, updated);
  await button.click();
  await expect(proposal.locator('ins').first()).toBeVisible();
  await page.evaluate(kind=>{
    if(kind==='intro')project.case.providedInfo+=' Neue Information.';
    else project.modules[0].narrative+=' Neue freigegebene Aussage.';
  },kind);
  await page.locator('[data-accept-redaction="0"]').click();
  await expect(page.locator('#toast')).toContainText('zwischenzeitlich geändert');
  await expect(field).toHaveText(response);
});

for(const action of ['regenerateButton','noteToNarrativeButton'])test(`inspector ${action}: no report or export write before explicit acceptance`,async({page})=>{
  await setup(page);await page.evaluate(()=>openModuleDetails('qa-profile','report'));await openPart(page,'ai');
  const response=action==='regenerateButton'?'Auf Facebook ist QA Beispiel als Anzeigename dokumentiert.':`${original} Im Profil wird angegeben, dass dort regelmäßig Werkstattbilder veröffentlicht werden.`;
  await page.evaluate(response=>{window.qaOutput=response;},response);
  const field=page.locator('#module-narrative');const baseline=await exportedText(page);
  await page.locator(`#${action}`).click();
  if(action==='regenerateButton') {
    const graph=page.locator('#inspector [data-graph-proposal="qa-profile"]');
    const draft=await proposedText(page,'qa-profile');
    await expect(field).toHaveText(original);expect(await exportedText(page)).toBe(baseline);
    expect(await page.evaluate(()=>window.qaCalls)).toBe(0);
    await graph.locator('[data-graph-reject]').click();
    await expect(field).toHaveText(original);expect(await exportedText(page)).toBe(baseline);
    await page.locator(`#${action}`).click();await graph.locator('[data-graph-accept]').click();
    await expect(field).toHaveText(draft);expect(await exportedText(page)).toContain(draft);
    return;
  }
  await expect(page.locator('.inspector-narrative-proposal')).toContainText(response);
  if(action==='noteToNarrativeButton'){
    await expect(page.locator('.inspector-narrative-proposal')).toContainText('Vorschlag – zusammengeführter Berichtstext');
    await expect(page.locator('#acceptNarrativeProposalButton')).toHaveText('In Berichtstext einarbeiten');
  }
  await expect(field).toHaveText(original);expect(await exportedText(page)).toBe(baseline);
  await page.locator('#discardNarrativeProposalButton').click();
  await expect(field).toHaveText(original);expect(await exportedText(page)).toBe(baseline);
  await page.locator(`#${action}`).click();
  await expect(page.locator('#acceptNarrativeProposalButton')).toBeVisible();
  await page.locator('#acceptNarrativeProposalButton').click();
  await expect(field).toHaveText(response);expect(await exportedText(page)).toContain(response);
  if(action==='noteToNarrativeButton')expect(await page.evaluate(()=>project.modules[0].values.reportTextProvenance)).toMatchObject({operation:'noteMerge',reportSourceText:original,noteSourceText:'Im Profil steht, dass dort regelmäßig Werkstattbilder veröffentlicht werden.'});
});

test('failed note merge leaves manually edited report text unchanged',async({page})=>{
  await setup(page);await page.evaluate(()=>openModuleDetails('qa-profile','report'));await openPart(page,'ai');
  const manual=`${original} Manuell geprüfter Zusatz.`;
  await page.locator('#module-narrative').fill(manual);
  await page.evaluate(()=>{window.qaOutput='Das Profil nennt die neue Adresse erfunden@example.org.';});
  await page.locator('#noteToNarrativeButton').click();
  await expect(page.locator('#module-narrative')).toHaveValue(manual);
  // Since v199 the rejected text stays visible for manual review ("Beanstandeter
  // KI-Text"); it never replaces the report text by itself.
  await expect(page.locator('.inspector-narrative-proposal')).toContainText('Beanstandeter KI-Text');
  await expect(page.locator('#rejectedNarrativeText')).toHaveValue(/erfunden@example\.org/u);
  await expect(page.locator('#toast')).toContainText('KI-Text beanstandet');
  // Adopting it needs the explicit confirmation; declined (the mock answers no "OK"): unchanged.
  await page.locator('#applyRejectedNarrativeButton').click();
  await expect(page.locator('#module-narrative')).toHaveValue(manual);
  expect(await page.evaluate(() => project.modules[0].narrative)).toBe(manual);
});

test('rejected fresh model text offers a safe rule-based proposal even after clearing the report text',async({page})=>{
  await setup(page);await page.evaluate(()=>openModuleDetails('qa-profile','report'));await openPart(page,'ai');
  const graph=page.locator('#inspector [data-graph-proposal="qa-profile"]');
  await page.evaluate(()=>{window.qaOutput='Das Facebook-Profil QA Beispiel wurde eindeutig der recherchierten Person zugeordnet.';});
  const field=page.locator('#module-narrative');
  await page.locator('#regenerateButton').click();
  const safe=await proposedText(page,'qa-profile');
  await graph.locator('[data-graph-refine]').click();
  await expect(graph).toContainText('Der regelbasierte Vorschlag bleibt verfügbar');
  await expect(graph.locator('.graph-proposal-text')).toBeVisible();
  expect(await proposedText(page,'qa-profile')).toBe(safe);
  await expect(field).toHaveText(original);
  await graph.locator('[data-graph-accept]').click();
  await expect(field).toHaveText(safe);
  expect(await page.evaluate(()=>project.modules[0].values.narrativeProvider)).toBe('ruleBased');

  await field.fill('');
  await page.locator('#regenerateButton').click();
  await graph.locator('[data-graph-refine]').click();
  await expect(graph).toContainText('Der regelbasierte Vorschlag bleibt verfügbar');
  await expect(graph.locator('.graph-proposal-text')).toHaveText(safe);
  await expect(field).toHaveText('');
  await graph.locator('[data-graph-accept]').click();
  await expect(field).toHaveText(safe);
});

test('note merge preserves a manually edited source and later rewrite uses the merged text',async({page})=>{
  await setup(page);await page.evaluate(()=>openModuleDetails('qa-profile','report'));await openPart(page,'ai');
  const manual=`${original} Der Fund wurde manuell geprüft.`;
  const merged=`${manual} Im Profil wird angegeben, dass dort regelmäßig Werkstattbilder veröffentlicht werden.`;
  await page.locator('#module-narrative').fill(manual);
  await page.evaluate(merged=>{window.qaOutput=merged;},merged);
  await page.locator('#noteToNarrativeButton').click();
  await page.locator('#acceptNarrativeProposalButton').click();
  await expect(page.locator('#module-narrative')).toHaveValue(merged);

  const shortened='Drei Beiträge zeigen dieselbe Werkstatt. Der Fund wurde geprüft; laut Profil werden dort regelmäßig Werkstattbilder veröffentlicht.';
  await page.locator('#localLlmInstructionInput').fill('Formuliere den zusammengeführten Berichtstext kürzer.');
  await page.evaluate(shortened=>{window.qaOutput=shortened;},shortened);
  await page.locator('#refineNarrativeButton').click();
  await expect(page.locator('.inspector-narrative-proposal')).toContainText(shortened);
  await page.locator('#acceptNarrativeProposalButton').click();
  await expect(page.locator('#module-narrative')).toHaveValue(shortened);
});

test('document proposal cancellation and project switch discard pending native response',async({page})=>{
  await setup(page);await openReportBlock(page, "intro");
  await page.evaluate(()=>{window.qaHold=true;});
  await page.locator('[data-generate-report-block="intro"]').click();
  await expect.poll(()=>page.evaluate(()=>typeof window.qaReject)).toBe('function');
  await page.locator('[data-stop-redaction]').click();
  expect(await page.evaluate(()=>project.report.intro.text)).toBe('');
  await expect(page.locator('.report-intro[contenteditable]')).toBeVisible();
  await expect(page.locator('[data-generate-report-block="intro"]')).toBeEnabled();
  expect(await page.evaluate(()=>window.qaCancel)).toBe(true);
  expect(await page.evaluate(()=>reportRedactionSession.proposals.length)).toBe(0);
  await page.evaluate(()=>{window.qaResolve=null;});
  await page.locator('[data-generate-report-block="intro"]').click();
  await expect.poll(()=>page.evaluate(()=>typeof window.qaResolve)).toBe('function');
  await page.evaluate(()=>{
    const original=project;project=normalizeProject({...structuredClone(original),id:'other-synthetic-case'});
    window.qaResolve('Eine amtliche Identitätsprüfung wurde nicht durchgeführt.');
  });
  await expect.poll(()=>page.evaluate(()=>reportRedactionSession.active)).toBe(false);
  expect(await page.evaluate(()=>reportRedactionSession.proposals.length)).toBe(0);
  expect(await page.evaluate(()=>project.report.intro.text)).toBe('');
});
