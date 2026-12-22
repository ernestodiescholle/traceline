// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Editor redaction: natural wording passes, a concrete change is pointed out.
// `--root <directory>` runs the same pairs against another checkout, `--list` prints deviations.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const argument = name => { const index = process.argv.indexOf(name); return index < 0 ? '' : process.argv[index + 1]; };
const here = path.resolve(import.meta.dirname, '..'), root = path.resolve(argument('--root') || here);
const { readAppSource } = await import(path.join(root, 'scripts/app-source.mjs'));
const context = vm.createContext({ console, TextEncoder });
for (const file of ['report-workspace.js', 'report-text.js', 'local-llm-provider.js']) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
const app = readAppSource();
vm.runInContext(app.slice(app.indexOf('const moduleTypes ='), app.indexOf('const moduleCategories =')), context);
vm.runInContext(app.slice(app.indexOf('const relationOptions ='), app.indexOf('const caseFields =')), context);
const registry = vm.runInContext('moduleTypes', context), W = context.ReportWorkspace, R = context.ReportText, L = context.LocalLlmProvider;
const options = {
  registry, relationRegistry: vm.runInContext('relationTypes', context), basisRegistry: vm.runInContext('relationOptions', context),
  factForModule(module) {
    const definition = registry[module.type], account = { instagram: ['Instagram', 'Profil'], tiktok: ['TikTok', 'Konto'] }[module.type];
    return { label: definition.label, subject: account ? account.join('-') : definition.label, ...(account ? { platform: account[0], subjectNoun: account[1] } : {}), heading: definition.label, hasCustomHeading: false, style: 'standard',
      fields: definition.fields.filter(field => field.report !== false && !['internalNotes', 'note', 'notes'].includes(field.key))
        .map(field => ({ key: field.key, label: field.label, value: String(module.values[field.key] || '') })).filter(field => field.value) };
  },
};
const entity = (id, type, values) => ({ id, type, values: { includeInReport: true, attributionStatus: 'probable', ...values }, narrative: `Text ${id}.`, autoText: false, images: [], attachments: [] });
const own = (...pairs) => ({ customFields: pairs.map(([key, value], index) => ({ id: `f${index}`, key, value, report: true })) });
const mail = () => entity('q', 'email', { email: 'qa@example.test' });
const derived = (source, basis, grade = 'probable') => ({ derivedFromId: source, relationType: 'derived', relationBasis: basis, attributionStatus: grade });
const instagram = (...fields) => [mail(), entity('z', 'instagram', { username: 'qa_ziel', ...own(...fields), ...derived('q', ['email']) })];
const cases = {
  D: () => [mail(), entity('z', 'domain', { domain: 'ziel.example', ...derived('q', ['email']) })],
  P: () => [mail(), entity('z', 'person', { name: 'QA Person', ...derived('q', ['email']) })],
  V: () => instagram(['Verifiziert', 'ja']), N: () => instagram(['Verifiziert', 'nein']),
  M: () => instagram(['Merkmal', 'Kratzer hinten links']), B: () => instagram(['Verifiziert', 'ja'], ['Gesperrt', 'nein']),
  F: () => [mail(), entity('z', 'vehicle', { plate: 'B-QA 1234', ...own(['Auffälligkeit', 'Kratzer hinten links, Aufkleber „Beispiel“']), ...derived('q', ['email']) })],
  T: () => [entity('q', 'instagram', { username: 'qa_a' }), entity('z', 'tiktok', { username: 'qa_b', ...derived('q', ['identifier', 'profileImage'], 'definite') })],
  U: () => [mail(), entity('i', 'instagram', { username: 'qa_top' }), entity('z', 'tiktok', { username: 'qa_b', ...derived('q', ['email']) })],
};
const corpus = JSON.parse(fs.readFileSync(path.join(here, 'scripts/redaction-wording-corpus.json'), 'utf8'));
const plans = {};
for (const [name, build] of Object.entries(cases)) {
  const modules = build(), connections = name === 'U' ? [{ id: 'c1', sourceId: 'i', targetId: 'z', relationType: 'derived', relationBasis: ['profileImage'], attributionStatus: 'definite', includeInReport: true }] : [];
  plans[name] = W.planReportSection(W.buildFactGraph({ id: 'wording', case: {}, modules, canvas: { connections, positions: {} }, report: {} }, options), 'z');
  if (process.argv.includes('--sources')) console.log(name, R.graphRuleDraft(plans[name]) === corpus.grundlagen[name], R.graphRuleDraft(plans[name]));
}

const review = item => {
  const plan = item.original ? (item.grundlage === 'E' ? null : plans[item.grundlage]) : plans[item.grundlage];
  const sourceText = item.original || corpus.grundlagen[item.grundlage];
  return L.reviewSectionOutput(`<berichtstext>${item.vorschlag}</berichtstext>`, { status: 'definite', includeAssessment: false, values: {} },
    { task: 'editSection', scope: 'text', heading: '', sourceText, instruction: 'Flüssiger', editorialContext: {}, ...(plan ? { reportPlan: plan } : {}) });
};
const results = corpus.faelle.map(item => ({ ...item, hinweise: [...review(item).errors] }));
if (argument('--json')) fs.writeFileSync(argument('--json'), JSON.stringify(results));
const sums = {};
for (const item of results) {
  const sum = sums[item.erwartet] ||= { gesamt: 0, hinweis: 0 };
  sum.gesamt++; if (item.hinweise.length) sum.hinweis++;
}
const deviates = item => item.erwartet !== 'offen' && (item.erwartet === 'falsch') !== Boolean(item.hinweise.length);
if (process.argv.includes('--list')) for (const item of results.filter(deviates)) console.log(`${item.erwartet === 'ok' ? 'FEHLALARM' : 'ÜBERSEHEN'} ${item.grundlage}.${item.name}: ${item.vorschlag}\n   ${item.hinweise.join(' | ')}`);
console.log(`Wording: ${sums.ok.gesamt - sums.ok.hinweis} of ${sums.ok.gesamt} correct rewordings pass, ${sums.falsch.hinweis} of ${sums.falsch.gesamt} changed statements are pointed out.`);
// Another checkout is only measured. Here every pair must hold, except the
// limits written down in the corpus together with the reason for accepting them.
if (root === here) {
  assert.deepEqual(results.filter(item => deviates(item) && !item.grenze).map(item => `${item.grundlage}.${item.name}: ${item.vorschlag} | ${item.hinweise.join(' | ')}`), []);
  assert(results.filter(item => item.grenze).length <= 5, 'Known limits must not grow unnoticed.');
}
