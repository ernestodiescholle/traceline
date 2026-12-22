// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { openPart } from './live-report-helpers.mjs';
import { test, expect } from './workspace-test-fixture.mjs';

async function reference(page) {
  await page.goto('/');
  await page.evaluate(() => {
    project = normalizeProject({ id: 'graph-repair-synthetic', version: 6,
      case: {caseNumber: 'SYNTHETIC-REPAIR', providedInfo: 'Lukas Test; Sabine Test – künstliche Ausgangsangaben.'},
      modules: [
        {id:'F', type:'facebook', values:{profileName:'Lukas Test', profileId:'43454334'}},
        {id:'I', type:'instagram', values:{username:'@lukas_t', displayName:'Lukas Test', profileId:'532525'}},
        {id:'X', type:'xProfile', values:{username:'@HansWurst_t', displayName:'Lukas T.', profileId:'353555'}},
      ].map(m => ({...m, narrative:'Bewusst verwendeter Text.', autoText:false, images:[], attachments:[]})),
      canvas:{connections:[], positions:{}, coordinateVersion:2}});
    workView = 'canvas';
    syncReportGraph();
    connectCanvasNodes('F','I');
    connectCanvasNodes('X','F');
    connectCanvasNodes(CASE_ROOT_ID,'F');
    project.modules[1].values.relationType='derived';
    project.modules[1].values.relationBasis=['profileImage'];
    showWorkarea();
  });
}

test('selected root edge is the only editable edge; edits stay isolated', async ({page}) => {
  await reference(page);
  const edgeId = await page.evaluate(() => project.canvas.connections.find(e=>e.sourceId===CASE_ROOT_ID && e.targetId==='F').id);
  await page.locator(`[data-extra-edge-select="${edgeId}"]`).first().dispatchEvent('click');
  await page.evaluate(() => openModuleDetails('F', 'relation'));
  await expect(page.locator('#extraRelationTypeSelect')).toHaveCount(1);
  await expect(page.locator('#derivedFromSelect')).toHaveCount(0);
  await expect(page.locator('.extra-relation-box')).toContainText('Informationsgrundlage');
  const before = await page.evaluate(() => JSON.stringify(project.modules.map(m=>m.values)));
  await page.locator('#extraRelationStatusSelect').selectOption('definite');
  expect(await page.evaluate(() => JSON.stringify(project.modules.map(m=>m.values)))).toBe(before);
});

test('rapid switching, detached handlers, replaced edges and restart preserve edge identity', async ({page}) => {
  await reference(page);
  await page.evaluate(()=>{
    const edge=project.canvas.connections[0];selectedExtraConnectionId=edge.id;openModuleDetails('F','relation');
    window.oldEdgeControl=document.querySelector('#extraConnectionLabelInput');
    selectedExtraConnectionId=null;selectedEdgeTargetId='F';openModuleDetails('F','relation');
    // The delayed save of the opened form may set updatedAt in between; everything else counts.
    window.projectContent=()=>JSON.stringify({...project,updatedAt:null});
    window.beforeStale=window.projectContent();
    window.oldEdgeControl.value='MUST_NOT_WRITE';window.oldEdgeControl.dispatchEvent(new Event('input',{bubbles:true}));
  });
  expect(await page.evaluate(()=>window.projectContent()===window.beforeStale)).toBe(true);
  await page.locator('#attributionStatusSelect').selectOption('probable');
  await page.evaluate(()=>{selectedExtraConnectionId=project.canvas.connections[0].id;openModuleDetails('F','relation');});
  await page.locator('#extraRelationStatusSelect').selectOption('definite');
  await openPart(page,'relation');
  await page.locator('[data-add-custom-basis]').click();
  await page.locator('[data-custom-basis="0"]').fill('Ausgangsmerkmal QA');
  const values=await page.evaluate(()=>{
    const serialized=serializeWithoutBinaries(project), copy=normalizeProject(JSON.parse(serialized));
    const first=JSON.stringify(copy);const second=JSON.stringify(normalizeProject(copy));
    return {primary:project.modules[0].values.relationEvaluation,extra:project.canvas.connections[0],roundtrip:first===second};
  });
  expect(values.primary).toMatchObject({version:1,sourceId:'X',targetId:'F',status:'probable'});
  expect(values.extra.attributionStatus).toBe('definite');
  expect(values.extra.customRelationBasis).toEqual(['Ausgangsmerkmal QA']);
  expect(values.roundtrip).toBe(true);
  await page.evaluate(()=>{
    window.detached=document.querySelector('#extraRelationStatusSelect');
    const edge=project.canvas.connections[0];project.canvas.connections[0]={...edge};
    window.detached.value='probable';window.detached.dispatchEvent(new Event('change',{bubbles:true}));
  });
  expect(await page.evaluate(()=>project.canvas.connections[0].attributionStatus)).toBe('definite');
});

test('shared contract: natural variants, exact values, negation, direction and identity boundaries', async ({page}) => {
  await reference(page);
  const result=await page.evaluate(()=>{
    const m=project.modules[1];m.values.relationEvaluation={version:1,sourceId:'F',targetId:'I',status:'definite'};
    const plan=syncReportGraph().plans.get('I'), fact=reportFactFromModule(m), sourceText=ReportText.graphRuleDraft(plan);
    const review=text=>LocalLlmProvider.reviewOutput(text,fact,{sourceText,reportPlan:plan});
    const mutate = (from, to) => {
      if (!sourceText.includes(from)) throw new Error(`Regression mutation does not match current generated prose: ${from}`);
      const changed = sourceText.replace(from, to);
      if (changed === sourceText) throw new Error('Regression mutation must not be a no-op');
      return changed;
    };
    return {sourceText,good:[sourceText,mutate('übereinstimmenden Profilbilder','identischen Profilbilder')].map(review),bad:[
      mutate('übereinstimmenden Profilbilder','übereinstimmenden Profilnamen'),
      mutate('übereinstimmenden Profilbilder','nicht übereinstimmenden Profilbilder'),
      sourceText+' Beide Konten gehören derselben Person.',
      sourceText+' Es wurde eine Gesichtserkennung durchgeführt.',
      mutate('532525','532526'),
      mutate('eindeutig','definit'),
      sourceText+' Die Anzeigenamen stimmen überein.',
      sourceText+' Die Herkunft dieser Verbindung ist die Instagram-Suche.',
      sourceText+' Die Aussagegrenze bezieht sich auf das Fehlen einer Personenidentität.',
      mutate('Ausgehend vom Facebook-Profil „Lukas Test“ führte die Recherche anhand der übereinstimmenden Profilbilder zum Instagram-Profil „@lukas_t“.', 'Zwischen Facebook-Profil „Lukas Test“ und Instagram-Profil „@lukas_t“ sind übereinstimmende Profilbilder dokumentiert.'),
    ].map(review)};
  });
  for (const good of result.good) expect(good.errors).toEqual([]);
  for (const bad of result.bad) expect(bad.ok).toBe(false);
  expect(result.sourceText).not.toContain('Übereinstimmendes Profilbild');
});

test('stored legacy text scopes are ignored; proposals keep required profile identifiers', async ({page}) => {
  await reference(page);
  await page.evaluate(()=>openModuleDetails('I','report'));
  await expect(page.locator('#narrativeStyleSelect')).toHaveCount(0);
  const original=await page.locator('#module-narrative').inputValue();
  const texts=[];
  for(const style of ['short','standard','detailed']) {
    await page.evaluate(style=>{project.modules.find(m=>m.id==='I').values.narrativeStyle=style;},style);
    await page.locator('#regenerateButton').click();
    const proposal=page.locator('[data-graph-proposal="I"] .graph-proposal-text');
    await expect(proposal).toContainText('532525');
    await expect(proposal).toContainText('@lukas_t');
    await expect(page.locator('#module-narrative')).toHaveValue(original);
    expect(await page.evaluate(()=>project.report.graph.sections.I.proposal.provider)).toBe('ruleBased');
    texts.push(await proposal.textContent());
  }
  expect(new Set(texts).size).toBe(1);
});

test('expanded research example: notes, web result, convergence and removal do not leak ancestor content', async ({page}) => {
  await reference(page);
  const result=await page.evaluate(()=>{
    const x=project.modules.find(m=>m.id==='X');
    x.values.internalNotes='Nur intern: ein zusätzlicher Hinweis.';
    x.values.reportManualFacts=['Im Profil wird Landschaftsfotografie als Interesse angegeben.'];
    const extra=project.canvas.connections[0];extra.customRelationBasis=['Namenshinweis'];extra.attributionStatus='probable';
    const f=project.modules[0];f.values.relationType='derived';f.values.customRelationBasis=['gemeinsame öffentliche Referenz'];
    f.values.relationEvaluation={version:1,sourceId:'X',targetId:'F',status:'definite'};
    const web=normalizeProject({version:6,modules:[{id:'web',type:'urlEntity',values:{title:'Fotoseite QA',url:'https://example.test/foto'},narrative:'Manuell freigegeben.',autoText:false}]}).modules[0];
    project.modules.push(web);connectCanvasNodes('I','web');web.values.relationType='derived';
    const cache=syncReportGraph();
    const drafts=Object.fromEntries(['X','F','I','web'].map(id=>[id,ReportText.graphRuleDraft(cache.plans.get(id))]));
    const before=project.modules[1].narrative;
    removeCanvasConnection('I');
    const next=syncReportGraph();
    return {drafts,before,after:project.modules[1].narrative,removed:ReportText.graphRuleDraft(next.plans.get('I')),webPath:next.plans.get('web').relationIds,stale:project.report.graph.sections.I};
  });
  expect(result.drafts.X).toContain('Landschaftsfotografie');
  for(const id of ['F','I','web']) expect(result.drafts[id]).not.toContain('Landschaftsfotografie');
  for(const draft of Object.values(result.drafts)) expect(draft).not.toContain('Nur intern');
  expect(result.drafts.F).toContain('Namenshinweis');expect(result.drafts.F).toContain('gemeinsame öffentliche Referenz');
  expect(result.drafts.I).not.toContain('@HansWurst_t');
  expect(result.drafts.web).toContain('@lukas_t');expect(result.drafts.web).not.toContain('Namenshinweis');
  expect(result.after).toBe(result.before);expect(result.removed).not.toContain('Facebook');
  expect(result.stale.staleStatus).toBeTruthy();expect(result.webPath).toHaveLength(1);
});

test('edge chooser, report inclusion, undo/redo and real reload retain separate assessments', async ({page}) => {
  await reference(page);
  await page.evaluate(()=>{selectedExtraConnectionId=null;openModuleDetails('F','relation');resetHistory();});
  await page.locator('#attributionStatusSelect').selectOption('probable');
  await page.evaluate(()=>undoProject());
  expect(await page.evaluate(()=>project.modules[0].values.relationEvaluation.status)).toBe('existenceOnly');
  await page.evaluate(()=>redoProject());
  expect(await page.evaluate(()=>project.modules[0].values.relationEvaluation.status)).toBe('probable');
  await page.evaluate(()=>openModuleDetails('F','relation'));
  const edge=await page.evaluate(()=>project.canvas.connections[0].id);
  await page.locator('#relationEditorChoice').selectOption(`extra:${edge}`);
  await expect(page.locator('.extra-relation-box')).toContainText('Informationsgrundlage');
  await page.locator('#extraRelationStatusSelect').selectOption('definite');
  await page.locator('#relationEditorChoice').selectOption('primary:F');
  await page.locator('#primaryRelationReportCheckbox').uncheck();
  expect(await page.evaluate(()=>syncReportGraph().plans.get('F').sectionRelations.map(e=>e.id))).toEqual([`extra:${edge}`]);
  await page.evaluate(()=>saveDraft());
  await page.reload();
  const result=await page.evaluate(()=>({id:project.id,primary:project.modules.find(m=>m.id==='F').values,extra:project.canvas.connections.find(e=>e.id===selectedExtraConnectionId)||project.canvas.connections[0]}));
  expect(result.id).toBe('graph-repair-synthetic');
  expect(result.primary.relationEvaluation.status).toBe('probable');
  expect(result.primary.relationIncludeInReport).toBe(false);
  expect(result.extra.relationEvaluation.status).toBe('definite');
});

test('G to X and endpoint rewiring never inherit a different pair assessment', async ({page}) => {
  await reference(page);
  const result=await page.evaluate(()=>{
    connectCanvasNodes(CASE_ROOT_ID,'X');
    const x=project.modules.find(m=>m.id==='X');x.values.relationBasis=['displayName'];
    const root=project.canvas.connections[0];root.attributionStatus='definite';
    rewireCanvasConnection('extra',root.id,'target','I','left');
    const extra=ReportWorkspace.relationGrade(project,root,root.sourceId,root.targetId,false);
    const f=project.modules[0];f.values.relationEvaluation={version:1,sourceId:'X',targetId:'F',status:'definite'};
    rewireCanvasConnection('primary','F','source',CASE_ROOT_ID,'bottom');
    const primary=ReportWorkspace.relationGrade(project,f.values,CASE_ROOT_ID,'F',true);
    const plan=syncReportGraph().plans.get('X'),text=checkedGraphRuleDraft(plan);
    // Moving the endpoint back must not revive the grade of the old pair.
    const revived=ReportWorkspace.relationGrade(project,root,CASE_ROOT_ID,'X',false);
    return {extra,primary,revived,text,identity:plan.sectionRelations.some(e=>e.identityAllowed)};
  });
  expect(result.extra.status).toBe('unresolved');expect(result.primary.status).toBe('unresolved');
  expect(result.revived.status).toBe('unresolved');expect(result.identity).toBe(false);
  expect(result.text).toContain('@HansWurst_t');expect(result.text).not.toContain('derselben Person');
});

test('non-platform custom result, symmetric relation and cycle pass the same rule contract', async ({page}) => {
  await reference(page);
  const result=await page.evaluate(()=>{
    const extra=normalizeProject({version:6,modules:[
      {id:'custom',type:'custom',values:{title:'Hinweis QA',customFields:[{key:'Referenz',value:'QA-2030'}]}},
      {id:'mail',type:'email',values:{email:'qa@example.test'}},
    ]}).modules;
    project.modules.push(...extra);connectCanvasNodes('mail','custom');extra[0].values.relationType='linked';
    extra[0].values.customRelationBasis=['gemeinsame Referenz QA-2030'];
    const symmetric=checkedGraphRuleDraft(syncReportGraph().plans.get('custom'));
    if (symmetric.includes('führte')) throw Error('Symmetric relationship became a research sequence');
    extra[0].values.relationType='derived';
    connectCanvasNodes('custom','mail');extra[1].values.relationType='derived';
    const cache=syncReportGraph();
    return extra.map(m=>{const plan=cache.plans.get(m.id);return {text:checkedGraphRuleDraft(plan),limitations:plan.limitations};});
  });
  expect(result.every(r=>r.limitations.length>0)).toBe(true);
  for(const r of result){expect(r.text).not.toContain('führte');expect(r.text).not.toContain('derselben Person');}
});
