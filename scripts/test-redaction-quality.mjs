// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {scenarios,jobs} from './redaction-quality-corpus.mjs';
import {createModelRequest, extractBoundedModelOutput, runModelWorker} from './model-test-contract.mjs';
const context={};
for(const file of ['local-llm-provider.js','report-workspace.js']) vm.runInNewContext(fs.readFileSync(new URL(`../${file}`,import.meta.url),'utf8'),context);
const provider=context.LocalLlmProvider;
const providerSha256=createHash('sha256').update(fs.readFileSync(new URL('../local-llm-provider.js',import.meta.url))).digest('hex');
for(const s of scenarios) {
  const fact={kind:s.type,status:'unresolved',includeAssessment:false,values:s.values};
  const options={task:'editSection',scope:'text',heading:s.heading,sourceText:s.text,instruction:'Formuliere flüssiger.'};
  const good=provider.reviewSectionOutput(s.good,fact,options),bad=provider.reviewSectionOutput(s.bad,fact,options);
  assert(good.ok,`${s.id} good: ${good.errors.join('; ')}`);
  assert(!bad.ok,`${s.id}: harmful omission/change was accepted`);
}
assert.equal(jobs.length,48);
// Concrete failures from the first native 8B iteration (no real case data).
const recovery=scenarios.find(s=>s.id==='recovery');
const recoveryOptions={task:'editSection',scope:'text',heading:recovery.heading,sourceText:recovery.text,instruction:'Formuliere flüssiger.'};
const recoveryFact={kind:'facebook',status:'unresolved',includeAssessment:false,values:recovery.values};
assert(!provider.reviewSectionOutput(recovery.good+' Es wurden keine weiteren Recherchen angestellt.',recoveryFact,recoveryOptions).ok);
assert(!provider.reviewSectionOutput(recovery.good+' '+('Weitere Angaben zur Person sind nicht dokumentiert. '.repeat(8)),recoveryFact,recoveryOptions).ok);
assert(provider.reviewSectionOutput(recovery.good.replace('Seine Zuordnung zur E-Mail-Adresse ist nicht belegt.','Es gibt keine Belege, dass dieses Profil der E-Mail-Adresse zugeordnet werden kann.'),recoveryFact,recoveryOptions).ok);
assert(!provider.reviewSectionOutput(recovery.good.replace('nicht belegt','nicht eindeutig'),recoveryFact,recoveryOptions).ok);
assert(!provider.reviewSectionOutput(recovery.good.replace(', jedoch keine Profilkennung',''),recoveryFact,recoveryOptions).ok);
const imprint=scenarios.find(s=>s.id==='imprint');
assert(!provider.reviewSectionOutput(imprint.good.replace('Eine private Wohnanschrift ist nicht belegt.','Eine private Wohnadresse wird nicht erwähnt.'),{status:'unresolved',values:imprint.values},{task:'editSection',scope:'text',sourceText:imprint.text,heading:imprint.heading}).ok);
const metadata=scenarios.find(s=>s.id==='metadata');
assert(!provider.reviewSectionOutput('Das Bild hat keine GPS-Daten, die Aufnahmezeit ist bekannt, aber ununabhängig überprüft. Die Metadaten sind unvollständig.',{status:'unresolved',values:metadata.values},{task:'editSection',scope:'text',sourceText:metadata.text,heading:metadata.heading}).ok);
const arg=(name,fallback)=>{const i=process.argv.indexOf(name);return i<0?fallback:process.argv[i+1];};
const model=arg('--model','');
console.log(`Quality corpus: ${scenarios.length} synthetic scenarios, 24 paraphrase/counterexample checks, ${jobs.length} editing tasks.`);
if(model) {
  const temperature=Number(arg('--temperature','0.1')),repeat=Number(arg('--repeat','1')),limit=Number(arg('--limit','48')),offset=Number(arg('--offset','0')),maxAttempts=Number(arg('--attempts','2'));
  const runtime=arg('--runtime','');
  const onePerScenario=process.argv.includes('--one-per-scenario');
  assert.equal(temperature, .1, 'stdio-v1 uses the fixed desktop temperature 0.1; a 0.7 probe is not supported by this protocol.');
  assert(repeat>=1&&repeat<=5&&limit>=1&&limit<=48&&offset>=0&&[1,2].includes(maxAttempts));
  const records=[];
  const selectedJobs=(onePerScenario?jobs.filter(job=>job.id.endsWith('-0')):jobs).slice(offset,offset+limit);
  for(let run=0;run<repeat;run++) for(const job of selectedJobs) {
    const options={...job.options};let final;
    for(let attempt=0;attempt<maxAttempts;attempt++) {
      const messages=provider.buildMessages(job.fact,options),start=Date.now();
      let output, transportError;
      try { output=await runModelWorker(createModelRequest({modelPath:path.resolve(model),system:messages.systemPrompt,user:messages.userPrompt,seed:42+run,topK:20}),runtime?{runtime:path.resolve(runtime)}:{}); }
      catch(error) { transportError=/^MODEL_[A-Z_]+$/u.test(error.code||'')?error.code:'MODEL_TRANSPORT_FAILED'; }
      // Match the native contract, including mandatory closing marker.
      const raw=output?extractBoundedModelOutput(output):'';
      const review=transportError?{ok:false,errors:[transportError]}:provider.reviewSectionOutput(raw,job.fact,options);
      const unchanged=context.ReportWorkspace.isUnchangedProposal({kind:'module',target:options.scope,original:{heading:options.heading,text:options.sourceText}},review);
      const missing=options.scope==='heading'?[]:job.scenario.must.filter(pattern=>!new RegExp(pattern,'iu').test(review.text||''));
      final={id:job.id,providerSha256,model:path.basename(model),temperature,run:run+1,attempt:attempt+1,ms:Date.now()-start,accepted:review.ok&&!unchanged,goldMissing:missing,raw,...(transportError?{transportError}:!raw?{unmarkedOutput:output.content.slice(-8000)}:{}),errors:review.errors};
      console.log(JSON.stringify(final));
      if(final.accepted) break;
      options.validationFeedback=unchanged?['Setze den Auftrag sichtbar um; keine unveränderte Antwort.']:review.errors;
    }
    records.push(final);
  }
  const summary={providerSha256,model:path.basename(model),temperature,onePerScenario,maxAttempts,seed:42,tasks:records.length,accepted:records.filter(r=>r.accepted).length,acceptedWithMissingGold:records.filter(r=>r.accepted&&r.goldMissing.length).length,medianMs:records.map(r=>r.ms).sort((a,b)=>a-b)[Math.floor(records.length/2)]};
  console.log(JSON.stringify({summary}));
  // Quality failures stay visible; this opt-in experiment is not a release-safety certificate.
  if(summary.accepted!==summary.tasks||summary.acceptedWithMissingGold)process.exitCode=1;
}
