// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

test.use({ serviceWorkers: 'block' });

const KEY = 'osint-berichtsbaukasten.cases.v2';
const card = (id, type, values) => ({ id, type, values: { includeInReport: true, attributionStatus: 'unresolved', ...values }, narrative: '', autoText: true, images: [], attachments: [] });

async function open(page, modules, mode) {
  await page.addInitScript(([key, modules, mode]) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({ version: 6, activeCaseId: 'own-qa', cases: [{ id: 'own-qa', version: 6, case: { caseNumber: 'OWN-QA', ...(mode ? { caseType: mode } : {}) },
      canvas: { coordinateVersion: 2, connections: [], positions: {} }, report: {}, modules }] }));
  }, [KEY, modules, mode]);
  await page.goto('/');
  await page.locator('[data-open-case="own-qa"]').click();
}
const run = (page, code) => page.evaluate(code => window.eval(code), code);
const text = (page, id) => run(page, `syncReportGraph(); ReportText.graphRuleDraft(syncReportGraph().plans.get('${id}'))`);
const details = (page, id) => run(page, `showWorkarea(); openModuleDetails('${id}','data');`);

test('every OSINT entity type accepts own fields on card, in search and in the report', async ({ page }) => {
  await open(page, [card('p', 'person', { name: 'QA Person' })]);
  const types = await run(page, `Object.keys(moduleTypes).filter(type => !['freeText','docCard','todoCard'].includes(type))`);
  expect(types.length).toBeGreaterThan(30);
  for (const type of types) {
    await run(page, `project.modules=[{id:'x',type:'${type}',values:{includeInReport:true},images:[],attachments:[],narrative:'',autoText:true}];project=normalizeProject(project);`);
    await details(page, 'x');
    await page.locator('#addCustomFieldButton').click();
    await page.locator('[data-custom-field-key="0"]').fill('Gerätenummer');
    await page.locator('[data-custom-field-value="0"]').fill('A-17');
    await expect(page.locator('[data-custom-field-report="0"]'), type).toBeChecked();
    expect(await text(page, 'x'), type).toContain('A-17');
    expect(await run(page, `graphEntityDetails(project.modules[0]).map(d=>d.label+'='+d.value).join()`), type).toContain('Gerätenummer=A-17');
    expect(await run(page, `caseSearchCardFields(project.modules[0]).some(f=>f.label==='Gerätenummer'&&f.value==='A-17')`), type).toBe(true);
  }
});

test('a switched-off field stays internal and survives a restart', async ({ page }) => {
  await open(page, [card('p', 'person', { name: 'QA Person' })]);
  await details(page, 'p');
  for (const [index, [key, value]] of [['Gerätenummer', 'A-17'], ['Priorität', 'intern-hoch']].entries()) {
    await page.locator('#addCustomFieldButton').click();
    await page.locator(`[data-custom-field-key="${index}"]`).fill(key);
    await page.locator(`[data-custom-field-value="${index}"]`).fill(value);
  }
  await page.locator('[data-custom-field-report="1"]').uncheck();
  const report = await text(page, 'p');
  expect(report).toContain('Als Gerätenummer ist „A-17“ angegeben.');
  expect(report).not.toContain('intern-hoch');
  expect(await run(page, `JSON.stringify(LocalLlmProvider.safeFact(reportFactFromModule(project.modules[0])))`)).not.toContain('intern-hoch');
  const prompt = await run(page, `JSON.stringify(LocalLlmProvider.buildMessages(reportFactFromModule(project.modules[0]),{task:'editSection',scope:'text',sourceText:ReportText.graphRuleDraft(syncReportGraph().plans.get('p')),instruction:'Flüssiger',reportPlan:syncReportGraph().plans.get('p')}).userPrompt)`);
  expect(JSON.parse(prompt)).toContain('"eigeneFelder":[{"feld":"Gerätenummer","wert":"A-17"}]');
  expect(prompt).not.toContain('intern-hoch');
  const exported = internal => page.evaluate(async internal => JSON.stringify(await buildCanvasHtmlView({ includeInternal: internal }), (key, value) => value instanceof Node ? new XMLSerializer().serializeToString(value) : value), internal);
  expect(await exported(false)).toContain('A-17');
  expect(await exported(false)).not.toContain('intern-hoch');
  expect(await exported(true)).toContain('intern-hoch');
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), KEY)).toContain('intern-hoch');
  await page.reload();
  await page.locator('[data-open-case="own-qa"]').click();
  await details(page, 'p');
  await expect(page.locator('[data-custom-field-report="0"]')).toBeChecked();
  await expect(page.locator('[data-custom-field-report="1"]')).not.toBeChecked();
  await expect(page.locator('[data-custom-field-value="1"]')).toHaveValue('intern-hoch');
});

test('existing cases keep data, cards, texts and change state', async ({ page }) => {
  await open(page, [
    card('plain', 'person', { name: 'QA Person' }),
    card('rest', 'phone', { number: '+49 30 000000', customFields: [{ id: 'old', key: 'Altfeld', value: 'Rest 77' }] }),
    card('custom', 'custom', { title: 'QA Vertrag', customFields: [{ id: 'c', key: 'Aktenreferenz', value: 'QA-55' }] }),
  ]);
  const before = await run(page, `JSON.stringify(project.modules.map(m=>m.values.customFields??null))`);
  expect(before).toBe('[null,[{"id":"old","key":"Altfeld","value":"Rest 77"}],[{"id":"c","key":"Aktenreferenz","value":"QA-55"}]]');
  expect(await text(page, 'rest')).not.toContain('Rest 77');
  expect(await run(page, `JSON.stringify(graphEntityDetails(project.modules[1]))`)).not.toContain('Rest 77');
  expect(await text(page, 'custom')).toContain('QA-55');
  const print = id => run(page, `syncReportGraph().plans.get('${id}').inputFingerprint`);
  const plain = await print('plain');
  // Opening the details and adding and removing an empty field changes nothing.
  await details(page, 'plain');
  await page.locator('#addCustomFieldButton').click();
  expect(await print('plain')).toBe(plain);
  await page.locator('[data-remove-custom-field="0"]').click();
  expect(await print('plain')).toBe(plain);
  expect(await run(page, `'customFields' in project.modules[0].values`)).toBe(false);
  // The leftover field is visible in the details and may be released there.
  await details(page, 'rest');
  await expect(page.locator('[data-custom-field-value="0"]')).toHaveValue('Rest 77');
  await expect(page.locator('[data-custom-field-report="0"]')).not.toBeChecked();
  await page.locator('[data-custom-field-report="0"]').check();
  expect(await text(page, 'rest')).toContain('Als Altfeld ist „Rest 77“ angegeben.');
});

test('own fields move along when an entity changes its type or is duplicated', async ({ page }) => {
  await open(page, [card('c', 'custom', { title: 'QA', customFields: [{ id: 'a', key: 'Referenz', value: 'QA-55' }, { id: 'b', key: 'Priorität', value: 'hoch', report: false }] })]);
  await run(page, `changeModuleType(project.modules[0],'document')`);
  expect(await run(page, `JSON.stringify(project.modules[0].values.customFields.map(f=>f.report))`)).toBe('[true,false]');
  expect(await text(page, 'c')).toContain('QA-55');
  await run(page, `duplicateCanvasSelection(['c'])`);
  await run(page, `project.modules[1].values.customFields[0].value='QA-56'`);
  expect(await run(page, `project.modules[0].values.customFields[0].value`)).toBe('QA-55');
  await run(page, `changeModuleType(project.modules[0],'custom');project=normalizeProject(project)`);
  expect(await run(page, `project.modules[0].values.customFields[1].report`)).toBe(false);
  expect(await text(page, 'c')).toContain('QA-55');
  expect(await text(page, 'c')).not.toContain('hoch');
});
