// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Explicitly supplied user TEST archive only. Reads one JSON entry into memory,
// never restores a backup, reads profiles or installs/opens the native app.
import {execFileSync,spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
const at=process.argv.indexOf('--archive'), archive=process.argv[at+1];
if(at<0||!archive)throw Error('Explicit --archive required');
const hash=()=>createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
const beforeHash=hash();
const names=execFileSync('unzip',['-Z1',archive],{encoding:'utf8'}).split('\n');
const projects=names.filter(name=>/^Vorgaenge\/[^/]+\/project\.json$/.test(name)).map(name=>JSON.parse(execFileSync('unzip',['-p',archive,name],{encoding:'utf8',maxBuffer:16*1024*1024})));
const testCase=projects.find(p=>p.modules?.length===3&&p.modules.some(m=>m.type==='facebook'&&m.values.profileName==='Lukas Test'));
assert(testCase,'Explicit three-entity user test not found; no other case is used');
const server=spawn(process.execPath,['serve.mjs'],{env:{...process.env,PORT:'4197'},stdio:'ignore'});
let browser;
try{
  for(let i=0;i<50;i++){try{if((await fetch('http://127.0.0.1:4197')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch();const page=await browser.newPage();await page.goto('http://127.0.0.1:4197');
  const result=await page.evaluate(testCase=>{
    project=normalizeProject(testCase);workView='canvas';showWorkarea();
    const F=project.modules.find(m=>m.type==='facebook'),I=project.modules.find(m=>m.type==='instagram'),X=project.modules.find(m=>m.type==='xProfile');
    const used=project.modules.map(m=>m.narrative),values=project.modules.map(m=>JSON.stringify(m.values));
    const cache=syncReportGraph(), drafts=Object.fromEntries([F,I,X].map(m=>[m.type,ReportText.graphRuleDraft(cache.plans.get(m.id))]));
    const root=project.canvas.connections.find(e=>e.sourceId===CASE_ROOT_ID);
    selectedExtraConnectionId=root.id;openModuleDetails(F.id,'relation');
    const editor={heading:document.querySelector('.extra-relation-box strong').textContent,primaryCount:document.querySelectorAll('#derivedFromSelect').length};
    const grade=document.querySelector('#extraRelationStatusSelect');grade.value='probable';grade.dispatchEvent(new Event('change',{bubbles:true}));
    const isolated=project.modules.every((m,i)=>JSON.stringify(m.values)===values[i]);
    const additional=normalizeProject({version:6,modules:[
      {id:'synthetic-web-extension',type:'urlEntity',values:{title:'Fotoseite QA',url:'https://example.test/fotoseite',internalNotes:'Im Impressum steht die Kennung FOTO-QA.'},narrative:'Webseitentext bleibt geschützt.',autoText:false},
      {id:'synthetic-note-extension',type:'freeText',values:{canvasNote:true,text:'Nächster Schritt: öffentliche Referenz FOTO-QA abgleichen.',includeInReport:false},narrative:'',autoText:false},
    ]}).modules;
    project.modules.push(...additional);connectCanvasNodes(I.id,additional[0].id);additional[0].values.relationType='derived';
    additional[0].values.reportManualFacts=['Im Impressum wird die Kennung FOTO-QA genannt.'];
    syncReportGraph();
    const extended=ReportText.graphRuleDraft(syncReportGraph().plans.get(additional[0].id));
    const storedBefore=JSON.stringify(project.canvas.connections);
    const previousI=I.narrative;
    removeCanvasConnection(I.id);
    const removed=ReportText.graphRuleDraft(syncReportGraph().plans.get(I.id));
    const roundtrip=normalizeProject(JSON.parse(serializeWithoutBinaries(project)));
    return {drafts,editor,isolated,extended,removed,usedUntouched:project.modules.slice(0,3).every((m,i)=>m.narrative===used[i]),previousI,finalI:I.narrative,
      roundtripNarratives:roundtrip.modules.every((m,i)=>m.narrative===project.modules[i].narrative),extraEdgesUnchanged:JSON.stringify(project.canvas.connections)===storedBefore};
  },testCase);
  assert(result.editor.heading.includes('Informationsgrundlage'));assert.equal(result.editor.primaryCount,0);assert(result.isolated);
  assert(result.usedUntouched&&result.roundtripNarratives&&result.extraEdgesUnchanged);
  assert(!result.drafts.instagram.includes('Sabine'));assert(!result.drafts.facebook.includes('In einem Beitrag kommentierte'));
  assert(!result.extended.includes('Nächster Schritt'));assert(result.extended.includes('FOTO-QA'));
  assert(!result.removed.includes('Facebook'));assert.equal(result.finalI,result.previousI);
  assert.equal(hash(),beforeHash);
  console.log(JSON.stringify({archiveUnchanged:true,sha256:beforeHash,...result},null,2));
}finally{await browser?.close();server.kill();}
