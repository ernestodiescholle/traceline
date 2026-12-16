// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Explicit, synthetic-only diagnostic. No app case store/settings are read.
// Browser production handlers -> private worker contract -> real local GGUF.
import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {createModelRequest, runModelWorker, extractBoundedModelOutput} from './model-test-contract.mjs';
const model = process.argv[process.argv.indexOf('--model')+1];
if (!process.argv.includes('--model') || !path.isAbsolute(model) || !fs.existsSync(model)) throw Error('Explicit --model /absolute/existing.gguf required');
const server=spawn(process.execPath,['serve.mjs'],{env:{...process.env,PORT:'4199'},stdio:'ignore'});
let browser;
try {
  for(let i=0;i<50;i++){try{if((await fetch('http://127.0.0.1:4199')).ok)break;}catch{} await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch(); const page=await browser.newPage();
  let calls=[];
  await page.exposeFunction('syntheticWorker',async args=>{
    const record={instruction:args.userPrompt,system:args.systemPrompt,maxTokens:Math.min(768,args.maxTokens),seed:4294967295,topK:40}; calls.push(record);
    const start=Date.now();
    try { const frame=await runModelWorker(createModelRequest({modelPath:model,system:args.systemPrompt,user:args.userPrompt,maxTokens:record.maxTokens,seed:record.seed,topK:record.topK}),{timeoutMs:240000});record.raw=frame.content;record.normalized=extractBoundedModelOutput(frame);return record.normalized; }
    catch(error){record.error=error.message;throw error;} finally{record.elapsedMs=Date.now()-start;}
  });
  await page.addInitScript(model=>{
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1','localLlm');
    window.__TAURI__={core:{invoke:async(command,args)=>{
      if(command==='local_llm_status')return JSON.stringify({runtimeAvailable:true,model:{path:model},status:'ready'});
      if(command==='load_case_projects')return [];
      if(command==='local_llm_generate')return window.syntheticWorker(args);
      return null;
    }}};
  },model);
  await page.goto('http://127.0.0.1:4199');
  await page.evaluate(async()=>{
    await refreshLocalLlmStatus();
    window.qaReviews=[];
    const review=LocalLlmProvider.reviewOutput;
    LocalLlmProvider.reviewOutput=(...args)=>{const result=review(...args);window.qaReviews.push({text:args[0],errors:result.errors,findings:result.findings});return result;};
    project=normalizeProject({id:'synthetic-real-model',version:6,case:{providedInfo:'Lukas Test; Sabine Test – synthetische Ausgangsangaben.'},modules:[
      {id:'F',type:'facebook',values:{profileName:'Lukas Test',profileId:'43454334'}},
      {id:'I',type:'instagram',values:{username:'@lukas_t',displayName:'Lukas Test',profileId:'532525'}},
      {id:'X',type:'xProfile',values:{username:'@HansWurst_t',displayName:'Lukas T.',profileId:'353555'}},
    ].map(m=>({...m,narrative:'Bisheriger Text.',autoText:false})),canvas:{connections:[],positions:{},coordinateVersion:2}});
    syncReportGraph(); connectCanvasNodes('F','I');
    project.modules[1].values.relationBasis=['profileImage'];
    project.modules[1].values.relationType='derived';
    project.modules[1].values.relationEvaluation={version:1,sourceId:'F',targetId:'I',status:'definite'};
    syncReportGraph(); openModuleDetails('I','report');
  });
  for(const step of ['direct','reedit','chain','root','remove-feature','note-merge','convergence','extended-web']) {
    calls=[];
    const result=await page.evaluate(async step=>{
      window.qaReviews=[];
      let m=project.modules.find(m=>m.id==='I');
      if(step==='chain'){connectCanvasNodes('X','F');project.modules[0].values.relationType='derived';project.modules[0].values.customRelationBasis=['gemeinsamer Vergleichshinweis'];}
      if(step==='root'){connectCanvasNodes(CASE_ROOT_ID,'F');project.canvas.connections.at(-1).customRelationBasis=['Namensangabe aus der Informationsgrundlage'];}
      if(step==='remove-feature')m.values.relationBasis=[];
      if(step==='convergence') {
        m=project.modules.find(m=>m.id==='F');
        m.values.relationEvaluation={version:1,sourceId:'X',targetId:'F',status:'probable'};
        const edge=project.canvas.connections[0];edge.attributionStatus='existenceOnly';
      }
      if(step==='extended-web') {
        m=normalizeProject({version:6,modules:[{id:'web',type:'urlEntity',values:{title:'Fotoseite QA',url:'https://example.test/foto',description:'Öffentliche Fotoseite zur Landschaftsfotografie.'},narrative:'Manuell verwendeter Webseitentext.',autoText:false}]}).modules[0];
        project.modules.push(m);connectCanvasNodes('I','web');m.values.relationType='derived';m.values.relationBasis=[];
      }
      syncReportGraph();
      let error='';const before=m.narrative;
      try {
        if(step==='reedit') await generateLocalNarrative(m,{task:'rewrite',sourceText:m.narrative,instruction:'Formuliere flüssiger. Erhalte alle Aussagen und ihre Herkunft.'});
        else if(step==='note-merge') await generateLocalNarrative(m,{task:'noteMerge',sourceText:m.narrative,noteText:'Im Profil wird ein Interesse an Landschaftsfotografie angegeben.',instruction:'Ergänze die freigegebene Profilangabe, ohne bestehende Angaben wegzulassen.'});
        else {requestReportGraphProposal(m); await refineGraphProposal(m.id);}
      } catch(e){error=e.message;}
      const entry=project.report.graph.sections[m.id], plan=syncReportGraph().plans.get(m.id);
      const result={step,before,rule:ReportText.graphRuleDraft(plan),contract:ReportText.graphContract(plan),candidate:entry.proposal,inspector:inspectorNarrativeProposal,reviews:window.qaReviews,error:error||entry.error||''};
      if(step==='direct' && entry.proposal){const p=ReportWorkspace.acceptGraphProposal(entry,plan.inputFingerprint);setReportModuleText(m,p.text,p.provider,{operation:'graphProposal'});}
      return result;
    },step);
    console.log(JSON.stringify({model:path.basename(model),...result,calls}));
  }
} finally {await browser?.close();server.kill();}
