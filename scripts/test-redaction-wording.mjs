// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Editor redaction: natural wording passes, a concrete change is pointed out.
// `--root <directory>` runs the same pairs against another checkout, `--list` prints deviations.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const argument = name => { const index = process.argv.indexOf(name); return index < 0 ? '' : process.argv[index + 1]; };
const here = path.resolve(import.meta.dirname, '..'), root = path.resolve(argument('--root') || here);
const { readAppSource } = await import(pathToFileURL(path.join(root, 'scripts/app-source.mjs')).href);
const context = vm.createContext({ console, TextEncoder });
for (const file of ['report-workspace.js', 'report-text.js', 'local-llm-provider.js']) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
const app = readAppSource();
vm.runInContext(app.slice(app.indexOf('const moduleTypes ='), app.indexOf('const moduleCategories =')), context);
vm.runInContext(app.slice(app.indexOf('const relationOptions ='), app.indexOf('const caseFields =')), context);
const registry = vm.runInContext('moduleTypes', context), W = context.ReportWorkspace, R = context.ReportText, L = context.LocalLlmProvider;
const options = {
  registry, relationRegistry: vm.runInContext('relationTypes', context), basisRegistry: vm.runInContext('relationOptions', context),
  factForModule(module) {
    const definition = registry[module.type], account = { instagram: ['Instagram', 'Profil'], tiktok: ['TikTok', 'Konto'], facebook: ['Facebook', 'Profil'] }[module.type];
    return { label: definition.label, subject: account ? account.join('-') : definition.label, ...(account ? { platform: account[0], subjectNoun: account[1] } : {}), heading: definition.label, hasCustomHeading: false, style: 'standard',
      fields: definition.fields.filter(field => field.report !== false && !['internalNotes', 'note', 'notes'].includes(field.key))
        .map(field => ({ key: field.key, label: field.label, value: String(module.values[field.key] || '') })).filter(field => field.value) };
  },
};
const entity = (id, type, values) => ({ id, type, values: { includeInReport: true, attributionStatus: 'probable', ...values }, narrative: `Text ${id}.`, autoText: false, images: [], attachments: [] });
const own = (...pairs) => ({ customFields: pairs.map(([key, value], index) => ({ id: `f${index}`, key, value, report: true })) });
const mail = (email = 'qa@example.test') => entity('q', 'email', { email });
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
  // The seven sections of the independent v304 review.
  KA: () => [entity('q', 'document', { title: 'Übergabebogen' }), entity('z', 'person', { name: 'Rita Feld', ...derived('q', ['identifier']) })],
  KB: () => [entity('q', 'facebook', { profileName: 'Kiesel' }), entity('z', 'instagram', { username: 'wolke_42', ...derived('q', ['profileImage', 'username'], 'definite') })],
  KC: () => [mail('test@linde.example'), entity('z', 'vehicle', { plate: 'K-XY 837', ...own(['Lackierung', 'dunkelgrün'], ['Zugelassen', 'nein'], ['Schaden', 'Delle an der rechten Tür']), ...derived('q', ['email']) })],
  KD: () => [mail('konto@linde.example'), entity('z', 'domain', { domain: 'post.example', ...derived('q', ['email']) })],
  KF: () => [entity('q', 'domain', { domain: 'stern.example' }), entity('z', 'ipAddress', { ip: '192.0.2.34', ...derived('q', ['identifier']) })],
  KG: () => [mail('z@rot.example'), entity('f', 'facebook', { profileName: 'Windrad' }), entity('i', 'instagram', { username: 'nadel_45' }), entity('z', 'tiktok', { username: 'tanne_61', ...derived('q', ['email'], 'existenceOnly') })],
  KH: () => [mail('team@moor.example'), entity('z', 'instagram', { username: 'kiefer_20', ...own(['Freigeschaltet', 'ja'], ['Gesperrt', 'nein']), ...derived('q', ['email']) })],
};
const link = (id, sourceId, basis, grade) => ({ id, sourceId, targetId: 'z', relationType: 'derived', relationBasis: [basis], attributionStatus: grade, includeInReport: true });
const links = { U: [link('c1', 'i', 'profileImage', 'definite')], KG: [link('c1', 'f', 'identifier', 'probable'), link('c2', 'i', 'profileImage', 'definite')] };
const corpus = JSON.parse(fs.readFileSync(path.join(here, 'scripts/redaction-wording-corpus.json'), 'utf8'));
const sample = argument('--sample');
if (sample) corpus.faelle = JSON.parse(fs.readFileSync(sample, 'utf8'));
const plans = {};
for (const [name, build] of Object.entries(cases)) {
  const modules = build(), connections = links[name] || [];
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
if (root === here && !sample) {
  assert.deepEqual(results.filter(item => deviates(item) && !item.grenze).map(item => `${item.grundlage}.${item.name}: ${item.vorschlag} | ${item.hinweise.join(' | ')}`), []);
  assert(results.filter(item => item.grenze).length <= 5, 'Known limits must not grow unnoticed.');
  // Freedom of wording: two correct rewordings of one text are rewordings of
  // each other, in both directions. Nobody tuned a rule for these pairs.
  const variants = new Map();
  for (const item of corpus.faelle) if (item.original && item.erwartet === 'ok') variants.set(item.original, [...(variants.get(item.original) || [item.original]), item.vorschlag]);
  const mutual = [...variants.values()].flatMap(texts => texts.flatMap((original, from) => texts.flatMap((vorschlag, to) => from && from !== to ? [{ grundlage: 'E', original, vorschlag }] : [])));
  const stopped = mutual.filter(item => review(item).errors.length);
  console.log(`Wording: ${mutual.length - stopped.length} of ${mutual.length} pairs of correct rewordings pass among each other.`);
  assert(mutual.length > 400 && stopped.length <= 2, stopped.map(item => `${item.original} -> ${item.vorschlag}: ${review(item).errors.join(' | ')}`).join('\n'));
  // Terms of everyday research are no persons whose name went missing.
  for (const term of ['Mithilfe einer Open Source- / Social Media Recherche', 'Die Reverse Image Search Treffer', 'Über Google Maps und Social Media', 'In Bad Homburg']) assert.deepEqual([...R.personNames(`${term} wurde gesucht.`)], [], term);
  for (const text of ['Tim Beispiel meldete sich.', 'Die Zeugin Petra Wald meldete sich.', 'Laut Herrn Udo Stein stimmt das.']) assert.equal(R.personNames(text).length, 1, text);
  const intro = 'AUFTRAG:\nMithilfe einer Open Source- / Social Media Recherche sollten mehr Informationen über die Person gesammelt werden.\n\nINFORMATIONSGRUNDLAGE:\nEine amtliche Identitätsprüfung liegt nicht vor.';
  assert.deepEqual([...L.reviewDocumentOutput('Eine amtliche Identitätsprüfung wurde nicht durchgeführt.', { status: 'probable', values: {} }, { task: 'intro', sourceText: intro }).errors], []);
  // A text compared with itself never turns anything around.
  for (const text of new Set(corpus.faelle.flatMap(item => [item.original, item.vorschlag]).filter(Boolean))) assert.deepEqual([...R.meaningChanges(text, text)], [], text);
  // One hint per deviation, in words an investigator can act on.
  const hints = (grundlage, name) => results.find(item => item.grundlage === grundlage && item.name === name).hinweise;
  assert(results.every(item => item.hinweise.length <= 3), results.filter(item => item.hinweise.length > 3).map(item => `${item.grundlage}.${item.name}: ${item.hinweise.join(' | ')}`).join('\n'));
  for (const [grundlage, name] of [['KA', 'A2b'], ['KB', 'B3b'], ['KC', 'C2b'], ['KC', 'C5b'], ['KD', 'D3b'], ['KG', 'G2b'], ['KG', 'G7b'], ['E', 'cI1b'], ['E', 'cI4b']]) assert.equal(hints(grundlage, name).length, 1, hints(grundlage, name).join(' | '));
  assert.deepEqual(hints('KC', 'C3b'), ['Bitte die Angaben prüfen: „dunkelgrün“ steht im Ausgangstext bei „Lackierung“, im Vorschlag bei „Schaden“.']);
  assert.deepEqual(hints('E', 'cI1b'), ['Bitte die Angabe prüfen: Im Ausgangstext steht 14.06.2026, im Vorschlag 16.06.2026.']);
  assert.deepEqual(hints('E', 'cZ2b'), ['Bitte die Anzahl prüfen: Im Ausgangstext steht „zwei Konten“, im Vorschlag „drei Konten“.']);
  assert(hints('KG', 'G1b')[0].endsWith('Dokumentiert ist „mit hoher Wahrscheinlichkeit“ für Facebook-Profil „Windrad“ und TikTok-Konto „tanne_61“.'));
  assert(!results.some(item => /Kontoexistenz belegt|Formuliere/u.test(item.hinweise.join(' '))), 'Hints speak to the reader, not to the model.');
}
