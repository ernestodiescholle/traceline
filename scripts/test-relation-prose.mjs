// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Synthetic relation/feature matrix. An explicitly supplied user JSON is read
// in memory only; it is never copied to fixtures or written back to the app.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {createModelRequest,runModelWorker,extractBoundedModelOutput} from './model-test-contract.mjs';
import { readAppSource } from './app-source.mjs';
const context=vm.createContext({console,TextEncoder});
for(const file of ['report-workspace.js','report-text.js','local-llm-provider.js']) vm.runInContext(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),context);
const app=readAppSource();
vm.runInContext(app.slice(app.indexOf('const moduleTypes ='),app.indexOf('const moduleCategories =')),context);
vm.runInContext(app.slice(app.indexOf('const relationOptions ='),app.indexOf('const caseFields =')),context);
const registry=vm.runInContext('moduleTypes',context), relations=vm.runInContext('relationTypes',context), features=vm.runInContext('relationOptions',context);
const W=context.ReportWorkspace,R=context.ReportText,L=context.LocalLlmProvider;
const options={registry,relationRegistry:relations,basisRegistry:features,factForModule(m){
  const d=registry[m.type],platform={facebook:'Facebook',tiktok:'TikTok',instagram:'Instagram',xProfile:'X'}[m.type] || m.values.platform;
  return {label:d.label,subject:d.label,heading:d.label,platform,
    subjectNoun:platform?(['genericAccount','tiktok'].includes(m.type)?'Konto':'Profil'):undefined,
    idLabel:m.type==='genericAccount'?'Kennung':platform?platform+'-ID':undefined,style:'standard',
    fields:d.fields.filter(f=>f.report!==false).map(f=>({...f,value:String(m.values[f.key]||'')})).filter(f=>f.value)};
}};
const m=(id,type,values)=>({id,type,values:{includeInReport:true,attributionStatus:'existenceOnly',...values},narrative:'Unveränderter Handtext '+id,autoText:false,images:[],attachments:[]});
const fixtures={
  account:()=>m('a','genericAccount',{platform:'ForumQA',username:'alpha_qa',profileId:'551100'}),
  target:()=>m('b','genericAccount',{platform:'ChatQA',username:'beta_qa',profileId:'662200'}),
  website:()=>m('web','urlEntity',{title:'Seite QA',url:'https://example.test/qa',publisher:'Herausgeber QA'}),
  org:()=>m('org','organization',{organization:'Organisation QA',registerId:'HR-QA-77'}),
  place:()=>m('place','location',{location:'Testort QA'}),
  doc:()=>m('doc','document',{title:'Dokument QA',identifier:'DOC-QA-32'}),
  picture:()=>m('picture','media',{title:'Bild QA'}),
  vehicle:()=>m('car','vehicle',{plate:'QA-AB 33'}),
  username:()=>m('user','usernameEntity',{username:'kennung_qa'}),
  alias:()=>m('alias','alias',{alias:'kennung_qa_alias'}),
};
const pairs={derived:['account','target'],linked:['account','target'],uses:['account','username'],belongsTo:['account','org'],assignedTo:['account','org'],published:['account','target'],locatedAt:['org','place'],registeredWith:['account','username'],evidencedBy:['website','doc'],depicts:['picture','vehicle'],mentions:['account','website'],communicatesWith:['account','target'],sameEntity:['username','alias']};
const predicates={derived:/führte die Recherche/u,linked:/ist mit.*verknüpft/u,uses:/wird.*verwendet/u,belongsTo:/gehört zu/u,assignedTo:/ist.*zugeordnet/u,published:/wurde.*veröffentlicht/u,locatedAt:/befindet sich a[nm]/u,registeredWith:/^Unter .* ist .* registriert/u,evidencedBy:/wird durch.*belegt/u,depicts:/zeigt/u,mentions:/wird.*erwähnt/u,communicatesWith:/wurde mit.*kommuniziert/u,sameEntity:/ist mit.*identisch/u};
function plan(project,id){return W.planReportSection(W.buildFactGraph(project,options),id);}
function review(text,p){return L.reviewOutput(text,p.targetObjects[0],{sourceText:R.graphRuleDraft(p),reportPlan:p});}
function good(text,p,label){const r=review(text,p);assert(r.ok,label+': '+r.errors.join(' | ')+'\n'+text);}
function bad(text,p,label){assert(!review(text,p).ok,label+' unexpectedly passed: '+text);}
function sample(type,basis=[],custom=[]){
  const [s,t]=pairs[type].map(key=>fixtures[key]());
  Object.assign(t.values,{derivedFromId:s.id,relationType:type,relationBasis:basis,customRelationBasis:custom,
    relationEvaluation:{version:1,sourceId:s.id,targetId:t.id,status:'existenceOnly'}});
  const project={id:'synthetic-relation-matrix',version:6,case:{},modules:[s,t],canvas:{connections:[],positions:{}}};
  return {project,s,t,p:plan(project,t.id)};
}
let count=0;
const failures=[];
const modelPlans=[];
function check(name,run){try{run();count++;}catch(error){failures.push(name);console.error('FAIL '+name+'\n'+error.stack);}}
assert.deepEqual(Object.keys(pairs).sort(),Array.from(relations,r=>r.key).sort(),'Every registered relationship must be covered');
for(const type of Object.keys(pairs)){
  modelPlans.push({name:type,p:sample(type).p});
  check(type+' concrete predicate and direction',()=>{
    const f=sample(type),before=JSON.stringify(f.project),text=R.graphRuleDraft(f.p);
    assert.match(text,predicates[type]);assert.doesNotMatch(text,/ist die Beziehung|Als Vergleichshinweis/u);good(text,f.p,type);
    assert.equal(JSON.stringify(f.project),before);
    const first=text.split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ])/u)[0];
    const a=R.graphObjectLabel(f.p.facts.find(e=>e.id===f.s.id)),label=R.graphObjectLabel(f.p.targetObjects[0]);
    const b=first.includes(label)?label:label.replace(/^Benutzername /u,'Benutzernamen ');
    assert(first.includes(a)&&first.includes(b),'Qualified source and target must be in the action sentence');
    if(!['linked','sameEntity','communicatesWith'].includes(type)){
      const reverse=first.replace(a,'__SOURCE__').replace(b,a).replace('__SOURCE__',b);
      assert.notEqual(reverse,first);bad(text.replace(first,reverse),f.p,type+' reversed');
      bad(text+' '+reverse,f.p,type+' added reverse');
    }
    delete f.t.values.derivedFromId;
    bad(text,plan(f.project,f.t.id),type+' removed relation');
  });
  for(const feature of features) check(type+' / '+feature.key,()=>{
    const f=sample(type,[feature.key]);good(R.graphRuleDraft(f.p),f.p,type+'/'+feature.key);
  });
  for(const status of ['definite','probable','existenceOnly']) check(type+' / assessment '+status,()=>{
    const f=sample(type,['username']);f.t.values.relationEvaluation.status=status;
    const p=plan(f.project,f.t.id),text=R.graphRuleDraft(p);good(text,p,type+'/'+status);
    if(status==='definite')assert.match(text,/eindeutig/u);
    else if(status==='probable')assert.match(text,/sehr wahrscheinlich|hoher Wahrscheinlichkeit/u);
    else assert.doesNotMatch(text,/eindeutig|wahrscheinlich|Wahrscheinlichkeit/u);
    if(status==='probable')bad(text.replaceAll('sehr wahrscheinlich','eindeutig').replaceAll('mit hoher Wahrscheinlichkeit','eindeutig'),p,'No stronger grade');
  });
  for(const custom of ['Identisches Impressum','Identische Anschrift','Übereinstimmender Projektcode QA-17','Gemeinsame Kontaktdaten']) check(type+' / '+custom,()=>{
    const f=sample(type,[],[custom]),text=R.graphRuleDraft(f.p);
    assert.doesNotMatch(text,/Als Vergleichshinweis/u);good(text,f.p,type+'/'+custom);
    const topic=R.graphContract(f.p).facts.find(f=>f.kind==='customFeature').comparison.topic;
    assert(text.includes(topic));bad(text.replaceAll(topic,'Unbekanntes Merkmal QA-99'),f.p,'Changed custom comparison');
    f.t.values.customRelationBasisEnabled=[false];bad(text,plan(f.project,f.t.id),'Disabled comparison');
  });
}
check('an ambiguous or negated free comparison cannot become affirmative',()=>{
  for(const custom of ['Impressum möglicherweise identisch','Kein identisches Impressum','Die Profile gehören derselben Person','Nach Angabe von QA identisch']){
    const f=sample('derived',[],[custom]),text=R.graphRuleDraft(f.p),fact=R.graphContract(f.p).facts.find(f=>f.kind==='customFeature');
    assert.equal(fact.quote,true);assert(text.includes('„'+custom+'“'));
    if(custom.includes('derselben Person')) bad(text,f.p,'Free text cannot grant holder authorization');
    else good(text,f.p,custom);
    bad(text.replace('„'+custom+'“','Beide weisen ein identisches Impressum auf'),f.p,'No invented normalization');
  }
});
check('arrow display text cannot change the semantic predicate',()=>{
  const f=sample('mentions');f.t.values.connectionLabel='veröffentlichte';
  const p=plan(f.project,f.t.id),text=R.graphRuleDraft(p);assert.match(text,/erwähnt/u);assert.doesNotMatch(text,/veröffentlicht/u);good(text,p,'Display label only');
});
check('organization membership cannot license an extra personal owner',()=>{
  const f=sample('belongsTo'),text=R.graphRuleDraft(f.p);good(text,f.p,'Organizational membership');
  for(const extra of ['Das Konto gehört der Person „QA Dritte“.','Der Inhaber ist QA Dritte.','Beide Konten gehören derselben Person.']) bad(text+' '+extra,f.p,'No extra ownership');
});
check('an empty optional observation list cannot become an absence claim',()=>{
  const f=sample('published'),text=R.graphRuleDraft(f.p);
  for(const claim of ['Es liegen keine Kontoverlinkungen vor.','Es gibt keine weiteren Funde.','Weitere Beobachtungen sind nicht dokumentiert.']) bad(text+' '+claim,f.p,'Invented absence');
});
check('natural mention variants retain direction without becoming a publication',()=>{
  const f=sample('mentions'),text=R.graphRuleDraft(f.p),first=text.split('. ')[0]+'.';
  for(const variant of ['Die Webseite „Seite QA“ wird auf dem ForumQA-Konto „alpha_qa“ erwähnt.',
    'Das ForumQA-Konto „alpha_qa“, welches die Webseite „Seite QA“ erwähnt, ist der Ausgangspunkt dieses Hinweises.']) good(text.replace(first,variant),f.p,'Natural mention');
  bad(text.replace(first,first.slice(0,-1)+' und veröffentlicht.'),f.p,'Mention is not publication');
});
check('converging sources cannot swap features, custom comparisons or grades',()=>{
  const f=sample('derived',['profileImage'],['Identisches Impressum']);
  f.t.values.relationEvaluation.status='definite';
  const other=m('third','genericAccount',{platform:'OtherQA',username:'third_qa'});f.project.modules.push(other);
  f.project.canvas.connections.push({id:'extra',sourceId:other.id,targetId:f.t.id,relationType:'derived',relationBasis:['username'],customRelationBasis:['Identische Anschrift'],includeInReport:true,
    relationEvaluation:{version:1,sourceId:other.id,targetId:f.t.id,status:'probable'}});
  const p=plan(f.project,f.t.id),text=R.graphRuleDraft(p);good(text,p,'Converging baseline');
  const swap=(a,b)=>{assert(text.includes(a)&&text.includes(b));return text.replaceAll(a,'__TEMP__').replaceAll(b,a).replaceAll('__TEMP__',b);};
  bad(swap('eindeutig','mit hoher Wahrscheinlichkeit'),p,'Swapped grades');
  bad(swap('Profilbilder','Benutzernamen'),p,'Swapped standard features');
  bad(swap('Impressums','Anschrift'),p,'Swapped own features');
});
check('many explicit custom comparisons keep their immediately preceding pair',()=>{
  const f=sample('published',[],Array.from({length:8},(_,i)=>'Identischer Projektcode QA-'+(i+10)));
  f.t.values.relationEvaluation.status='definite';
  const p=plan(f.project,f.t.id);good(R.graphRuleDraft(p),p,'Eight own comparisons');
});
check('fund identifiers must remain with their own object',()=>{
  const f=sample('published'),text=R.graphRuleDraft(f.p);good(text,f.p,'Published baseline');
  bad('Das ForumQA-Konto „alpha_qa“ mit der Kennung „662200“ veröffentlichte das ChatQA-Konto „beta_qa“.',f.p,'Target ID in source apposition');
  good('Das ForumQA-Konto „alpha_qa“ veröffentlichte das ChatQA-Konto „beta_qa“ mit der Kennung „662200“.',f.p,'Target ID in target apposition');
  bad(text+' Das ForumQA-Konto „alpha_qa“ hat die Kennung „662200“.',f.p,'Duplicate value attributed to source');
  const linked=sample('linked');
  bad('Das ForumQA-Konto „alpha_qa“ ist mit dem ChatQA-Konto „beta_qa“ verknüpft und trägt die Kennung „662200“.',linked.p,'Coordinated source subject keeps its own ID');
  good('Das ForumQA-Konto „alpha_qa“ ist mit dem ChatQA-Konto „beta_qa“ verknüpft, welches die Kennung „662200“ trägt.',linked.p,'Target relative clause keeps its own ID');
  const mentions=sample('mentions');mentions.s.values.displayName=mentions.t.values.publisher;
  const p=plan(mentions.project,mentions.t.id);good(R.graphRuleDraft(p),p,'Same literal value in distinct documented fields');
});
check('two different relations for the same pair retain their own feature context',()=>{
  const f=sample('derived',[],['Gemeinsame Adresse']);
  f.project.canvas.connections.push({id:'extra-same-pair',sourceId:f.s.id,targetId:f.t.id,relationType:'linked',includeInReport:true,customRelationBasis:['Zusätzlicher Abgleich']});
  const p=plan(f.project,f.t.id);good(R.graphRuleDraft(p),p,'Different relations, same pair');
});
check('a root path cannot be reversed through a pronoun',()=>{
  const f=sample('derived');f.t.values.derivedFromId='case-information-root';
  const p=plan(f.project,f.t.id),text=R.graphRuleDraft(p);
  assert(p.relations.some(edge=>edge.sourceId==='case-information-root'));good(text,p,'Documented forward root path');
  for(const clause of ['Die Informationsgrundlage leitete sich von diesem Profil ab.','Dieses Konto führte zur Informationsgrundlage.']) bad(text+' '+clause,p,'Reversed root path');
});
check('a username is not an undocumented display name',()=>{
  const f=sample('communicatesWith'),text=R.graphRuleDraft(f.p);
  bad(text+' Das ChatQA-Konto „beta_qa“ wird unter dem Anzeigenamen „beta_qa“ geführt.',f.p,'Invented display name from username');
  good(text+' Das ChatQA-Konto „beta_qa“ wird unter dem Benutzernamen „beta_qa“ geführt.',f.p,'Correct username role');
});
check('non-account findings use readable nouns and correct articles',()=>{
  for(const [kind,phrase] of Object.entries({sourceEntity:'Die Quelle',freeText:'Die Notiz',custom:'Der Recherchebaustein',searchResult:'Der Suchtreffer',contentEntry:'Der Beitrag',fileHash:'Der Datei-Hash',technicalIdentifier:'Die technische Kennung',cryptoWallet:'Die Krypto-Wallet',dnsRecord:'Der DNS-Eintrag',whoisRecord:'Die WHOIS-Auskunft',emailInfrastructure:'Die E-Mail-Infrastruktur',transactionReference:'Die Transaktionsreferenz',dataBreach:'Das Datenleck'})) {
    const source=m('typed-source',kind,{title:'Ausgang QA'}),target=fixtures.website();
    Object.assign(target.values,{derivedFromId:source.id,relationType:'linked'});
    const p=plan({id:'article-qa',version:6,case:{},modules:[source,target],canvas:{connections:[]}},target.id);
    const text=R.graphRuleDraft(p);assert(text.startsWith(phrase),kind+': '+text);good(text,p,kind);
  }
});
check('editorial gate is separate and rejects repeated sentences and identifiers',()=>{
  const f=sample('published'),text=R.graphRuleDraft(f.p);
  assert(R.reviewGraphProse(text,f.p).ok);
  const repeat=text+' Dem Konto ist die Kennung „662200“ zugeordnet.';
  good(repeat,f.p,'Factually unchanged repetition');
  assert(!R.reviewGraphProse(repeat,f.p).ok,'Editorial duplicate must still fail');
  assert(R.reviewGraphProse(repeat,f.p,repeat).ok,'Required source repetition is not silently removed');
  assert(!R.reviewGraphProse(text+' Die Beziehung zwischen den genannten Konten ist dokumentiert.',f.p).ok);
  bad(text.replace('662200','773300'),f.p,'Editorial gate cannot authorize an invented ID');
});
check('literal quotations and repeated participant names remain allowed',()=>{
  const f=sample('derived',[],['Kennung 662200. Kennung 662200.']);
  const text=R.graphRuleDraft(f.p);
  assert(R.reviewGraphProse(text,f.p).ok,'Literal hints are not style defects');
  const repeatedNames=text+' Das ChatQA-Konto „beta_qa“ wurde festgestellt.';
  assert(R.reviewGraphProse(repeatedNames,f.p).ok,'No blanket word-frequency limit');
  assert(!R.reviewGraphProse(repeatedNames+' Auf dem ChatQA-Konto „beta_qa“ ist ein Konto zu sehen.',f.p).ok,'Do not reintroduce the same complete finding three times');
});
check('introduced profile name is not restated but distinct display name remains',()=>{
  const f=sample('derived');f.t.type='facebook';f.t.values={derivedFromId:f.s.id,profileName:'Profil QA',profileId:'887711',url:'https://example.test/qa'};
  let p=plan(f.project,f.t.id),text=R.graphRuleDraft(p);good(text,p,'Display-name profile');
  assert.equal(text.split('Profil QA').length-1,1);assert(text.includes('887711')&&text.includes('https://example.test/qa'));
  f.t.type='tiktok';f.t.values.username='@profil_qa';f.t.values.displayName='Profil QA';
  p=plan(f.project,f.t.id);text=R.graphRuleDraft(p);good(text,p,'Distinct username and display name');
  assert(text.includes('@profil_qa')&&text.includes('der Anzeigename „Profil QA“'));
});
check('a combined URL feature cannot become a stronger single claim',()=>{
  const f=sample('mentions',['url']),text=R.graphRuleDraft(f.p);good(text,f.p,'URL alternative');
  const combined=text.includes('identischen oder verknüpften URLs')?'identischen oder verknüpften URLs':'identische oder verknüpfte URLs';
  assert(text.includes(combined),'Combined URL feature present');
  bad(text.replace(combined,combined.replace(/ oder verknüpfte\w* /u,' ')),f.p,'Cannot infer identical URL from combined feature');
  bad(text.replace(combined,combined.replace(/identische\w* oder /u,'')),f.p,'Cannot infer actual link from combined feature');
});
check('introduced non-account findings are not introduced a second time',()=>{
  for(const type of ['uses','registeredWith','belongsTo','locatedAt','evidencedBy']) {
    const f=sample(type),text=R.graphRuleDraft(f.p);good(text,f.p,type);
    assert.doesNotMatch(text,/Als Benutzername ist|Es besteht ein dokumentierter Bezug|Als Ortsbezug wurde|Das vorliegende Dokument trägt/u);
  }
  const f=sample('evidencedBy'),text=R.graphRuleDraft(f.p);
  assert(text.includes('DOC-QA-32'));
  assert(!R.reviewGraphProse(text+' Die Dokument-ID ist „DOC-QA-32“.',f.p).ok,'Non-account document IDs are protected from repetition too');
});
check('an account finding is not an additional registration claim',()=>{
  const f=sample('published'),text=R.graphRuleDraft(f.p);
  bad(text+' Dieses Konto ist als „beta_qa“ auf ChatQA registriert.',f.p,'Undocumented registration via pronoun');
  const registered=sample('registeredWith');good(R.graphRuleDraft(registered.p),registered.p,'Explicit registeredWith remains allowed');
});
const caseArg=process.argv.indexOf('--case');
if(caseArg>=0) check('explicit user JSON, all relations, convergence and original preservation',()=>{
  const file=process.argv[caseArg+1],bytes=fs.readFileSync(file),hash=b=>createHash('sha256').update(b).digest('hex'),original=JSON.parse(bytes);
  assert.equal(original.version,6);assert(original.modules.some(m=>m.type==='urlEntity'));
  const project=structuredClone(original),used=project.modules.map(m=>m.narrative);
  for(const target of project.modules){const p=plan(project,target.id),text=R.graphRuleDraft(p);good(text,p,'User '+target.type);modelPlans.push({name:'user-'+target.type,p});console.log(JSON.stringify({caseModule:target.type,text}));}
  const website=project.modules.find(m=>m.type==='urlEntity'),p=plan(project,website.id),text=R.graphRuleDraft(p);
  assert.doesNotMatch(text,/Als Vergleichshinweis|ist die Beziehung/u);assert.match(text,/Impressum/u);
  assert.equal(text.split(website.values.url).length-1,1,'Target URL only once');
  for(const type of Object.keys(pairs)){
    const f=sample(type,['username'],['Identisches Impressum']);
    f.s.id='extension-source-'+type;f.t.id='extension-target-'+type;f.t.values.derivedFromId=f.s.id;
    f.t.values.relationEvaluation={version:1,sourceId:f.s.id,targetId:f.t.id,status:'existenceOnly'};
    project.modules.push(f.s,f.t);const pp=plan(project,f.t.id);good(R.graphRuleDraft(pp),pp,'User extension '+type);
  }
  assert.deepEqual(project.modules.slice(0,used.length).map(m=>m.narrative),used);
  assert.equal(hash(fs.readFileSync(file)),hash(bytes));console.log(JSON.stringify({originalUnchanged:true,sha256:hash(bytes),extendedModules:project.modules.length}));
});
console.log(`Relation prose: ${count} scenarios passed; ${failures.length} failed.`);
assert.equal(failures.length,0,failures.join('; '));
// Explicit, optional diagnostic only. No model/settings discovery, no cloud,
// no application storage and no generated text written to the input JSON.
const reviewLogIndex=process.argv.indexOf('--review-output-log');
if(reviewLogIndex>=0){
  const outputs=fs.readFileSync(process.argv[reviewLogIndex+1],'utf8').split('\n').filter(line=>line.startsWith('{"modelResult":'))
    .map(line=>JSON.parse(line).modelResult);
  const results=outputs.map(output=>{
    const input=modelPlans.find(item=>item.name===output.name);assert(input,'Known diagnostic input required');
    const attempts=output.attempts.map(attempt=>{
      const facts=attempt.text?review(attempt.text,input.p):{ok:false,errors:['No complete bounded model text']};
      const prose=facts.ok?R.reviewGraphProse(attempt.text,input.p):{ok:false,errors:[]};
      return {ok:facts.ok&&prose.ok,errors:[...facts.errors,...prose.errors]};
    });
    return {name:output.name,accepted:attempts.some(item=>item.ok),attempts};
  });
  console.log(JSON.stringify({recheckedAgainstCurrentContract:true,newModelRequests:0,results}));
}
const modelIndex=process.argv.indexOf('--model');
if(modelIndex>=0){
  const model=process.argv[modelIndex+1];
  assert(path.isAbsolute(model)&&fs.statSync(model).isFile()&&/\.gguf$/iu.test(model),'Explicit local GGUF required');
  const outcomes=[];
  for(const {name,p} of modelPlans.filter(item=>!process.argv.includes('--model-case-only')||item.name.startsWith('user-'))){
    const sourceText=R.graphRuleDraft(p),fact=p.targetObjects[0],options={reportPlan:p,sourceText,instruction:'Formuliere den vollständigen Rechercheabschnitt natürlich und flüssig. Erhalte alle dokumentierten Relationen, Merkmale und Bewertungsgrenzen.'};
    const attempts=[];
    for(let i=0;i<2;i++){
      const messages=L.buildMessages(fact,options),started=Date.now();
      try{
        const response=await runModelWorker(createModelRequest({modelPath:model,system:messages.systemPrompt,user:messages.userPrompt,maxTokens:768,seed:4294967295,topK:40}));
        const text=extractBoundedModelOutput(response);
        const result=text?review(text,p):{ok:false,errors:['Das Ausgabeformat war unvollständig. Gib ausschließlich einen vollständigen Absatz zwischen <berichtstext> und </berichtstext> aus. Erhalte alle Fakten; keine Vorrede oder nachgestellte Erklärung.']};
        if(result.ok){const prose=R.reviewGraphProse(text,p,sourceText);result.ok=prose.ok;result.errors=prose.errors;}
        attempts.push({text,ok:result.ok,errors:result.errors,...(!text?{framingDiagnostic:{finishReason:response.finishReason,head:response.content.slice(0,100),tail:response.content.slice(-120)}}:{}),elapsedMs:Date.now()-started});
        if(result.ok)break;
        options.validationFeedback=result.findings?L.correctionFeedback(result):result.errors;
        options.previousCandidate=text;
      }catch(error){attempts.push({ok:false,error:error.message,elapsedMs:Date.now()-started});break;}
    }
    const outcome={name,pass:attempts.some(a=>a.ok),attempts};outcomes.push(outcome);console.log(JSON.stringify({modelResult:outcome}));
  }
  console.log(JSON.stringify({modelSummary:outcomes.map(({name,pass})=>({name,pass})),nativeTauriUiValidated:false}));
  assert(outcomes.every(o=>o.pass),'At least one real model scenario did not pass');
}
