// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readAppSource } from './app-source.mjs';

// Actual production helpers and acceptance handlers; model answers are fixtures.
// No browser, model, production storage, or semantic claim of perfect validation.
const app = readAppSource();
const extract = (start, end) => {
  const from = app.indexOf(start), to = app.indexOf(end, from + start.length);
  assert(from >= 0 && to > from); return app.slice(from, to);
};
const original = 'Vorhandener manuell geprüfter Berichtstext.';
const candidate = 'Auf Facebook ist QA Beispiel als Anzeigename dokumentiert.';
function fixture() {
  const context = vm.createContext({ console, performance, window: {setInterval, clearInterval},
    saved: 0, calls: 0, notices: [], output: candidate,
    project: {id:'synthetic-only', case:{providedInfo:'Eine amtliche Identitätsprüfung liegt nicht vor.'},
      modules:[{id:'entity',type:'facebook',autoText:false,narrative:original,
        values:{profileName:'QA Beispiel',attributionStatus:'unresolved',includeInReport:true,
          internalNotes:'Drei Beiträge zeigen dieselbe Werkstatt.'},images:[],attachments:[]}],
      report:{intro:{text:'',provider:'manual'},conclusion:{text:'',provider:'manual'},transitions:[]}},
    textGenerationSettings:{provider:'localLlm',runtimeAvailable:true,model:{path:'/synthetic/model.gguf'},status:'ready'},
    reportRedactionSession:null, inspectorNarrativeProposal:null, localLlmGenerationActive:false,
    lastHistoryAt:0, reportRedactionDrafts:new Map(), reportRedactionInstruction:'Sachlich formulieren.',
    isDesktopApp:true, STANDARD_ASSIGNMENT:'Dokumentiere die Informationsgrundlage.',
    renderModules(){},renderInspector(){},setNarrativeLoading(){},retireLegacyReportTransitions(){},syncReportGraph(){return null;},
    refreshLocalLlmStatus:async()=>{},confirmAction:async()=>true,
    reportIncludedModules(){return context.project.modules.filter(m=>m.values.includeInReport!==false);},
    reportFactFromModule(m){return {heading:m.values.profileName,label:'Facebook',subject:m.values.profileName,status:m.values.attributionStatus,includeAssessment:false,values:m.values};},
    generateNarrative:()=> 'REGELBASIS',
    scheduleSave(){context.saved++;},showToast(message){context.notices.push(message);},
    localLlmReviewMessage:review=>review.errors.join(' '),
    desktopInvoke:async()=>{context.calls++;return context.output;},
  });
  for(const file of ['report-workspace.js','local-llm-provider.js']) vm.runInContext(fs.readFileSync(new URL(`../${file}`,import.meta.url),'utf8'),context);
  vm.runInContext(extract('function errorText(', 'function writeCaseStore('), context);
  vm.runInContext(extract('function reportLlmUnavailableReason()', 'function renderReportWorkspaceToolbar()'),context);
  vm.runInContext(extract('async function generateLocalReportBlock(', 'function bindReportWorkspaceActions()'),context);
  vm.runInContext(extract('async function generateLocalNarrative(', 'function moduleTitle('),context);
  vm.runInContext(extract('function inspectorNarrativeSourceFingerprint(', 'function renderInspectorNarrativeProposal('),context);
  context.module=context.project.modules[0];
  context.syncReportGraph = () => {
    const plan = { inputFingerprint: 'synthetic-graph' };
    context.project.report.graph ||= { sections: { entity: { currentInputFingerprint: plan.inputFingerprint } } };
    return { plans: new Map([['entity', plan]]) };
  };
  context.ReportText = { graphRuleDraft: () => 'REGELBASIS', reviewGraphContract: () => ({ok:false}) };
  context.checkedGraphRuleDraft = () => 'REGELBASIS';
  vm.runInContext(extract('function requestReportGraphProposal(', 'async function refineGraphProposal('), context);
  context.elements={inspector:{querySelector:()=>({addEventListener:(_event,handler)=>{context.acceptInspector=handler;}})}};
  vm.runInContext(extract('  elements.inspector.querySelector("#acceptNarrativeProposalButton")', '  elements.inspector.querySelector("#discardNarrativeProposalButton")'),context);
  context.run=code=>vm.runInContext(code,context);
  return context;
}

for(const task of ['generate','note','rewrite']) {
  const c=fixture();
  if(task==='note') c.output='Drei Beiträge zeigen dieselbe Werkstatt.';
  if(task==='rewrite') {c.module.narrative='Der Anzeigename QA Beispiel wurde auf Facebook dokumentiert.';}
  const before=c.module.narrative;
  c.options=task==='note'?{task,sourceText:c.module.values.internalNotes}:task==='rewrite'?{task,sourceText:before,instruction:'Formuliere flüssiger.'}:{};
  await c.run('generateLocalNarrative(module,options)');
  assert.equal(c.module.narrative,before,`${task}: no write before acceptance`);
  assert.equal(c.module.autoText,false);
  assert.equal(c.saved,0);
  assert.equal(c.inspectorNarrativeProposal.text,c.output);
  c.acceptInspector();
  assert.equal(c.module.narrative,c.output);
  assert.equal(c.module.values.narrativeProvider,'localLlm');
  assert.equal(c.saved,1);
}

for(const mutation of [
  c=>{c.module.values.internalNotes+=' Neu';}, c=>{c.module.values.attributionStatus='existenceOnly';},
  c=>{c.module.values.profileName='Anderer Name';}, c=>{c.textGenerationSettings.model={path:'/synthetic/other.gguf'};},
  c=>{c.textGenerationSettings.provider='ruleBased';}, c=>{c.project.id='other-case';},
]) {
  const c=fixture(); await c.run('generateLocalNarrative(module)'); mutation(c); c.acceptInspector();
  assert.equal(c.module.narrative,original); assert.equal(c.saved,0);
}
{
  const c=fixture(); c.textGenerationSettings.provider='ruleBased';
  await c.run('regenerateNarrative(module)');
  assert.equal(c.module.narrative,original);assert.equal(c.module.autoText,false);
  assert.equal(c.project.report.graph.sections.entity.proposal.text,'REGELBASIS');
  assert.equal(c.inspectorNarrativeProposal,null);
}

for(const kind of ['intro','conclusion']) {
  const c=fixture(); c.project.modules[0].narrative='Drei Beiträge zeigen dieselbe Werkstatt.';
  c.output=kind==='intro'?'Eine amtliche Identitätsprüfung wurde nicht durchgeführt.':'Drei Beiträge zeigen dasselbe Werkstattbild.';
  const baseline=JSON.stringify(c.project);
  await c.run(`generateReportDocumentProposal('${kind}')`);
  assert.equal(JSON.stringify(c.project),baseline,'Even heuristic-accepted semantic errors remain proposals');
  assert.equal(c.saved,0); assert.equal(c.reportRedactionSession.proposals.length,1);
  c.run("acceptReportRedaction('0')");
  assert.equal(c.project.report[kind].text,c.output);assert.equal(c.saved,1);
  assert.equal(c.project.report[kind==='intro'?'conclusion':'intro'].text,'');
}

for(const [kind,mutation] of [
  ['intro',c=>{c.project.case.providedInfo+=' Geänderte Grundlage.';}],
  ['intro',c=>{c.project.case.assignmentSupplement='Neuer Auftrag';}],
  ['conclusion',c=>{c.project.modules[0].narrative+=' Neuer freigegebener Inhalt.';}],
  ['conclusion',c=>{c.project.modules[0].values.includeInReport=false;}],
  ['intro',c=>{c.textGenerationSettings.model={path:'/synthetic/changed.gguf'};}],
  ['intro',c=>{c.textGenerationSettings.provider='ruleBased';}],
  ['intro',c=>{c.project.report.intro.text='Neuer manueller Text';}],
  ['intro',c=>{c.project.id='other-case';}],
]) {
  const c=fixture(); c.project.modules[0].narrative='Drei Beiträge zeigen dieselbe Werkstatt.';
  c.output=kind==='intro'?'Die amtliche Identitätsprüfung liegt nicht vor.':'Drei Beiträge zeigen dieselbe Werkstatt.';
  await c.run(`generateReportDocumentProposal('${kind}')`);
  assert.equal(c.reportRedactionSession.proposals.length,1);
  mutation(c);const baseline=JSON.stringify(c.project);c.run("acceptReportRedaction('all')");
  assert.equal(JSON.stringify(c.project),baseline);assert.equal(c.saved,0);
}

for(const mutate of [
  c=>{c.reportRedactionSession.cancelRequested=true;},
  c=>{c.project={...c.project,id:'new-case'};},
  c=>{c.project.case.providedInfo='Neue Quelle';},
]) {
  const c=fixture();let release;
  c.refreshLocalLlmStatus=()=>new Promise(resolve=>{release=resolve;});
  const pending=c.run("generateReportDocumentProposal('intro')");
  mutate(c);release();await pending;
  assert.equal(c.calls,0,'Cancelled or stale status refresh must not start a model request');
  assert.equal(c.project.report.intro.text,'');assert.equal(c.saved,0);
  assert.equal(c.reportRedactionSession.proposals.length,0);
}
for(const mutate of [
  c=>{c.reportRedactionSession.cancelRequested=true;},
  c=>{c.project={...c.project,id:'new-case'};},
  c=>{c.project.case.providedInfo='Neue Quelle';},
]) {
  const c=fixture();let release;
  c.output=new Promise(resolve=>{release=resolve;});
  const pending=c.run("generateReportDocumentProposal('intro')");
  await new Promise(resolve=>setTimeout(resolve,0));
  mutate(c);release('Die amtliche Identitätsprüfung liegt nicht vor.');await pending;
  assert.equal(c.project.report.intro.text,'');assert.equal(c.saved,0);
  assert.equal(c.reportRedactionSession.proposals.length,0);
}
{
  const c=fixture();c.desktopInvoke=async()=>{throw new Error('Synthetic native cancel/error');};
  await c.run("generateReportDocumentProposal('intro')");
  assert.equal(c.reportRedactionSession.proposals.length,0);assert.equal(c.project.report.intro.text,'');
  assert.equal(c.saved,0);
}
console.log('LLM proposals: all generation paths defer writes; explicit acceptance, source/model stale guards, cancel/error and rule-based mode: ok');
