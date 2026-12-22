// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { openPart } from './live-report-helpers.mjs';
import { test, expect } from './workspace-test-fixture.mjs';

test('reported manual allegation is a proposal source, not an entity fact; provenance and note isolation',async({page})=>{
  const original='Die übermittelten Ausgangsinformationen wurden dokumentiert.';
  const manual=original+' Sie gab an, Opfer eines Betrugs geworden zu sein.';
  const revised='Die bereitgestellten Ausgangsinformationen wurden dokumentiert. Ihren Angaben zufolge wurde sie Opfer eines Betrugs.';
  await page.addInitScript(({original,revised})=>{
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1','localLlm');
    const fixture={id:'manual-qa',version:6,case:{caseNumber:'QA'},modules:[{id:'document',type:'document',autoText:false,narrative:original,values:{title:'Ausgangsinformationen',attributionStatus:'existenceOnly',internalNotes:'PRIVATE-NOTE-EXCLUDED',includeInReport:true},images:[],attachments:[]}],canvas:{}};
    window.qaRequests=[];
    window.__TAURI__={core:{invoke:async(command,args)=>{
      if(command==='local_llm_status')return JSON.stringify({runtimeAvailable:true,model:{fileName:'synthetic.gguf'},status:'ready'});
      if(command==='desktop_storage_generation')return '';
      if(command==='load_case_projects')return [JSON.stringify(fixture)];
      if(command==='local_llm_generate'){window.qaRequests.push(args);return revised;}
      return null;
    }}};
  },{original,revised});
  await page.goto('/');await page.locator('[data-open-case]').click();await page.evaluate(()=>window.openModuleDetails('document','report'));
  await openPart(page,'ai');
  const text=page.locator('#module-narrative');await text.fill(manual);
  await page.locator('#localLlmInstructionInput').fill('Formuliere den Absatz flüssiger.');
  await page.locator('#refineNarrativeButton').click();
  await expect(page.locator('.inspector-narrative-proposal')).toContainText(revised);
  await expect(text).toHaveValue(manual);
  expect(JSON.stringify(await page.evaluate(()=>window.qaRequests))).not.toContain('PRIVATE-NOTE-EXCLUDED');
  await page.locator('#acceptNarrativeProposalButton').click();await expect(text).toHaveValue(revised);
  const state=await page.evaluate(()=>window.eval('({values:project.modules[0].values,edges:project.canvas.connections})'));
  expect(state.values.attributionStatus).toBe('existenceOnly');expect(state.edges).toEqual([]);
  expect(state.values.title).toBe('Ausgangsinformationen');
  expect(state.values.reportTextProvenance.manualSourceText).toBe(manual);
  expect(state.values.reportTextProvenance.lastChange).toBe('localLlm');
});

test('inspector rewrite uses visible manual additions, previews changes and blocks stale responses', async ({ page }) => {
  const original = 'Auf Facebook wurde ein Profil mit dem Anzeigenamen „QA Beispiel“ und der Kennung „QA-123456“ gefunden. Eine Zuordnung zur Person ist nicht belegt.';
  await page.addInitScript(original => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    const fixture = { id: 'inspector-qa', version: 6, case: { caseNumber: 'QA' }, modules: [{ id: 'qa-facebook', type: 'facebook', autoText: false, narrative: original, values: { profileName: 'QA Beispiel', profileId: 'QA-123456', attributionStatus: 'unresolved', internalNotes: 'PRIVATE-NOTE-NOT-FOR-REPORT', includeInReport: true }, images: [], attachments: [] }], canvas: {} };
    window.qaRequests = [];
    window.qaOutputs = [];
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { fileName: 'synthetic.gguf' }, status: 'ready' });
      if (command === 'desktop_storage_generation') return '';
      if (command === 'load_case_projects') return [JSON.stringify(fixture)];
      if (command === 'load_profiles') return null;
      if (command === 'local_llm_generate') {
        window.qaRequests.push(args);
        if (window.qaHold) return new Promise(resolve => { window.qaResolve = resolve; });
        return window.qaOutputs.shift();
      }
      return null;
    } } };
  }, original);
  await page.goto('/');
  await page.locator('[data-open-case]').click();
  await page.evaluate(() => window.openModuleDetails('qa-facebook', 'report'));
  await openPart(page,'ai');
  const presets = page.locator('[data-narrative-preset]');
  // "Kürzer" was removed after the v173 model review; the others remain.
  await expect(presets).toHaveCount(3);
  await expect(presets.filter({ hasText: 'Kürzer' })).toHaveCount(0);
  for (const preset of await presets.all()) {
    await expect(preset).toBeVisible();
    await expect(preset).toHaveClass(/secondary/);
    expect(await preset.evaluate(node => getComputedStyle(node).color)).not.toBe('rgb(255, 255, 255)');
  }
  await presets.filter({ hasText: 'Sachlicher' }).click();
  await expect(page.locator('#localLlmInstructionInput')).toHaveValue(/sachlich, klar/);
  const instruction = page.locator('#localLlmInstructionInput');
  const text = page.locator('#module-narrative');
  const submit = page.locator('#refineNarrativeButton');
  const finding = 'Über die Facebook-Kontowiederherstellung wurde festgestellt, dass zur geprüften E-Mail-Adresse ein Konto besteht.';
  const manuallyExtended = `${original} ${finding}`;
  await text.fill(manuallyExtended);
  await instruction.fill('Stelle die Recovery-Prüfung an den Anfang.');
  const revised = `${finding} ${original}`;
  await page.evaluate(({ manuallyExtended, revised }) => { window.qaOutputs = [manuallyExtended, revised]; }, { manuallyExtended, revised });
  await submit.click();
  await expect(text).toHaveValue(manuallyExtended);
  await expect(page.locator('.inspector-narrative-proposal')).toContainText(revised);
  await page.locator('#acceptNarrativeProposalButton').click();
  await expect(text).toHaveValue(revised);
  let requests = await page.evaluate(() => window.qaRequests);
  expect(requests).toHaveLength(2);
  expect(requests[0].userPrompt).toContain(finding);
  expect(JSON.stringify(requests)).not.toContain('PRIVATE-NOTE-NOT-FOR-REPORT');
  const second = `${original} ${finding}`;
  await instruction.fill('Stelle die Recovery-Prüfung wieder an das Ende.');
  await page.evaluate(second => { window.qaOutputs = [second]; }, second);
  await submit.click();
  await expect(text).toHaveValue(revised);
  await page.locator('#acceptNarrativeProposalButton').click();
  await expect(text).toHaveValue(second);
  requests = await page.evaluate(() => window.qaRequests);
  expect(requests[2].userPrompt).toContain('Stelle die Recovery-Prüfung wieder an das Ende.');
  expect(requests[2].userPrompt).toContain(revised);
  await page.evaluate(second => { window.qaOutputs = [second, second]; }, second);
  await submit.click();
  await expect(page.locator('#narrativeGenerationStatus')).toContainText('Text unverändert');
  await expect(text).toHaveValue(second);
  // No text-scope selector any more: one standard scope for every text.
  await expect(page.locator('#narrativeStyleSelect')).toHaveCount(0);
  await expect(text).toHaveValue(second);
  await page.evaluate(revised => { window.qaOutputs = [revised]; }, revised);
  await submit.click();
  await expect(page.locator('#acceptNarrativeProposalButton')).toBeVisible();
  await page.locator('[data-inspector-tab="relation"]').click();
  await openPart(page,'relation');
  await page.locator('#attributionStatusSelect').selectOption('existenceOnly');
  await page.locator('[data-inspector-tab="report"]').click();
  await expect(page.locator('.inspector-narrative-proposal')).toContainText('Ausgangstext geändert');
  await expect(page.locator('#acceptNarrativeProposalButton')).toHaveCount(0);
  await expect(text).toHaveValue(second);
  await page.evaluate(() => { window.qaHold = true; });
  await submit.click();
  await expect.poll(() => page.evaluate(() => typeof window.qaResolve)).toBe('function');
  await instruction.fill('Ein anderer Auftrag während der laufenden Bearbeitung');
  await page.evaluate(revised => window.qaResolve(revised), revised);
  await expect(page.locator('#narrativeGenerationStatus')).toContainText('während der Bearbeitung geändert');
  await expect(text).toHaveValue(second);
});

test('a fact review failure leaves a readable editable candidate and keeps the report until confirmed', async ({ page }) => {
  const original = 'Das Facebook-Profil „Lichtwinkel“ trägt die Kennung „QA-123456“.';
  const candidate = 'Auf Facebook wurde das Profil „Lichtwinkel“ mit der Kennung „QA-987654“ gefunden.';
  await page.addInitScript(({ original, candidate }) => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.__TAURI__ = { core: { invoke: async command => {
      if (command === 'load_case_projects') return [JSON.stringify({ id: 'review', version: 6, case: { caseNumber: 'QA' }, modules: [
        { id: 'fb', type: 'facebook', autoText: false, narrative: original, values: { profileName: 'Lichtwinkel', profileId: 'QA-123456', includeInReport: true } },
      ], canvas: {} })];
      if (command === 'desktop_storage_generation') return '';
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'local_llm_generate') return candidate;
      if (command === 'plugin:dialog|message') return 'OK';
      return null;
    } } };
  }, { original, candidate });
  await page.goto('/');
  await page.locator('[data-open-case]').click();
  await page.evaluate(() => window.openModuleDetails('fb', 'report'));
  await openPart(page,'ai');
  await page.locator('#localLlmInstructionInput').fill('Formuliere flüssiger.');
  await page.locator('#refineNarrativeButton').click();
  await expect(page.locator('#rejectedNarrativeText')).toHaveValue(candidate);
  await expect(page.locator('#module-narrative')).toHaveValue(original);
  const corrected = candidate.replace('QA-987654', 'QA-123456');
  await page.locator('#rejectedNarrativeText').fill(corrected);
  await expect(page.locator('#module-narrative')).toHaveValue(original);
  await page.locator('#applyRejectedNarrativeButton').click();
  await expect(page.locator('#module-narrative')).toHaveValue(corrected);
});
