// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { readAppSource } from './app-source.mjs';

const context = vm.createContext({ console, TextEncoder });
for (const file of ['report-workspace.js', 'report-text.js', 'local-llm-provider.js']) vm.runInContext(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), context);
const app = readAppSource();
vm.runInContext(app.slice(app.indexOf('const moduleTypes ='), app.indexOf('const moduleCategories =')), context);
vm.runInContext(app.slice(app.indexOf('const relationOptions ='), app.indexOf('const caseFields =')), context);
const registry = vm.runInContext('moduleTypes', context);
const W = context.ReportWorkspace, R = context.ReportText, L = context.LocalLlmProvider;
const options = {
  registry, relationRegistry: vm.runInContext('relationTypes', context), basisRegistry: vm.runInContext('relationOptions', context),
  factForModule(module) {
    const definition = registry[module.type];
    return { label: definition.label, subject: definition.label, heading: module.values.reportHeading || definition.label,
      hasCustomHeading: Boolean(module.values.reportHeading), style: module.values.narrativeStyle || 'standard',
      fields: definition.fields.filter(field => field.report !== false && !['internalNotes', 'note', 'notes'].includes(field.key))
        .map(field => ({ key: field.key, label: field.label, value: String(module.values[field.key] || '') })).filter(field => field.value) };
  },
};
function module(id, type, values = {}) {
  return { id, type, values: { includeInReport: true, attributionStatus: 'probable', ...values }, narrative: `Akzeptierter Text ${id}.`, autoText: false, images: [], attachments: [] };
}
function fixture(modules, connections = []) {
  const project = { id: 'synthetic', case: {}, modules, canvas: { connections, positions: {} }, report: {} };
  const state = { version: 1, sections: {} };
  let cache, draftCalls = 0;
  const sync = () => cache = W.reconcileGraph(W.buildFactGraph(project, options), state, cache, plan => { draftCalls++; return R.graphRuleDraft(plan); }, project.modules);
  sync();
  return { project, state, sync, get cache() { return cache; }, get draftCalls() { return draftCalls; } };
}
function connect(source, target, basis = ['identifier']) {
  Object.assign(target.values, { derivedFromId: source.id, relationType: 'derived', relationBasis: basis });
}
const examples = [
  ['facebook', { profileName: 'QA Facebook', profileId: 'FB-11' }, 'tiktok', { username: '@qa-tiktok', profileId: 'TK-22' }],
  ['email', { email: 'qa@example.test' }, 'domain', { domain: 'example.test' }],
  ['dataBreach', { title: 'QA Leak', email: 'qa@example.test' }, 'genericAccount', { platform: 'QA Dienst', username: 'qa-konto' }],
  ['document', { title: 'QA Urkunde', identifier: 'D-77' }, 'person', { name: 'QA Beispiel' }],
  ['evidence', { title: 'QA Bild', description: 'Sichtbarer Schriftzug Beispiel' }, 'urlEntity', { title: 'QA Webseite', url: 'https://example.test' }],
  ['custom', { title: 'QA Vertrag', customFields: [{ key: 'Aktenreferenz', value: 'QA-55' }] }, 'urlEntity', { title: 'Zielseite', url: 'https://example.test/ziel' }],
];
for (const [sourceType, sourceValues, targetType, targetValues] of examples) {
  const a = module('a', sourceType, sourceValues), b = module('b', targetType, targetValues), independent = module('independent', 'person', { name: 'Unabhängig' });
  const f = fixture([a, b, independent]);
  assert.equal(f.draftCalls, 0, 'Legacy load does not generate/replace text');
  const oldIndependentPlan = f.cache.plans.get('independent');
  connect(a, b); f.sync();
  assert.equal(b.narrative, 'Akzeptierter Text b.');
  const entry = f.state.sections.b;
  assert.equal(entry.status, 'PROPOSAL_READY'); assert.equal(entry.staleStatus, 'MANUAL_TEXT_STALE');
  assert(entry.proposal.text.includes(sourceValues.title || sourceValues.email || sourceValues.profileName));
  // A source is named in the successor, never quoted: its own details belong
  // to its own section (review F5, "Zu … ist dokumentiert" copies).
  if (sourceType === 'custom') assert.doesNotMatch(entry.proposal.text, /Aktenreferenz|QA-55/);
  if (sourceType === 'evidence') assert.doesNotMatch(entry.proposal.text, /Sichtbarer Schriftzug Beispiel/);
  assert.deepEqual([...f.cache.plans.get('b').relationIds], ['primary:b']);
  assert.equal(f.cache.plans.get('independent'), oldIndependentPlan, 'Independent plan identity is reused');
  assert(!f.cache.recalculated.includes('independent'));
  b.values.customRelationBasis = ['gleiche Referenz QA']; f.sync();
  // "gleich" is phrased as a documented match; the compared topic is kept.
  assert.match(entry.proposal.text, /Beide weisen eine übereinstimmende Referenz QA auf/);
  b.values.customRelationBasisEnabled = [false]; f.sync();
  assert.doesNotMatch(entry.proposal.text, /Referenz QA/);
  b.values.attributionStatus = 'definite'; f.sync(); assert.match(entry.proposal.text, /eindeutig/);
  b.values.attributionStatus = 'existenceOnly'; f.sync(); assert.doesNotMatch(entry.proposal.text, /eindeutig|hoher Wahrscheinlichkeit/);
  const accepted = W.acceptGraphProposal(entry, f.cache.plans.get('b').inputFingerprint);
  assert(accepted); assert.equal(entry.status, 'CURRENT');
  b.values.derivedFromId = ''; f.sync();
  assert.equal(f.cache.plans.get('b').relationIds.length, 0);
  assert.doesNotMatch(entry.proposal.text, /führte|Ausgehend|Abgleich/);
  W.rejectGraphProposal(entry); const before = f.draftCalls; f.sync();
  assert.equal(entry.status, 'PROPOSAL_REJECTED'); assert.equal(f.draftCalls, before);
  const restoredState = W.normalizeDocument({ graph: f.state }).graph;
  const restored = W.reconcileGraph(W.buildFactGraph(f.project, options), restoredState, null, R.graphRuleDraft, f.project.modules);
  assert.equal(restoredState.sections.b.status, 'PROPOSAL_REJECTED'); assert.equal(restored.updated.length, 0);
  b.values.reportHeading = 'Neue Überschrift'; f.sync(); assert.equal(entry.status, 'PROPOSAL_READY');
  const fingerprint = entry.currentInputFingerprint, calls = f.draftCalls;
  f.project.canvas.positions.b = { x: 987, y: -123 }; b.values.canvasColor = '#ffffff'; b.values.canvasWidth = 450;
  b.values.internalNotes = 'INTERNE NOTIZ – nicht freigegeben'; b.values.edgeColor = 'red';
  f.sync(); assert.equal(entry.currentInputFingerprint, fingerprint); assert.equal(f.draftCalls, calls);
  assert(!JSON.stringify([...f.cache.graph.entities.values()]).includes('INTERNE NOTIZ'));
}

// Every registered type and a future schema participate through registry fields.
for (const narrativeStyle of ['short', 'standard', 'detailed']) {
  const a = module('a', 'facebook', { profileName:'QA Ausgangsprofil' });
  const b = module('b', 'instagram', {username:'@qa_target', displayName:'QA Zielname', profileId:'9988776655', narrativeStyle});
  const f = fixture([a, b]); connect(a, b, ['profileImage']); f.sync();
  const text = f.state.sections.b.proposal.text;
  assert.match(text, /9988776655/);
  assert.match(text, /QA Zielname/);
  assert(R.reviewGraphContract(text, f.cache.plans.get('b')).ok, `${narrativeStyle}: generated draft must satisfy its own factual contract`);
}
for (const key of ['organization', 'location']) {
  const a = module('a', 'email', { email: 'qa@example.test' }), b = module('b', 'domain', { domain: 'example.test' });
  const f = fixture([a, b]); connect(a, b, [key]); f.sync();
  const text = f.state.sections.b.proposal.text, plan = f.cache.plans.get('b');
  const reason = key === 'organization' ? 'des gemeinsamen Organisationsbezugs' : 'des übereinstimmenden Ortsbezugs';
  assert(text.includes(`anhand ${reason}`), `Singular ${key} feature must retain correct genitive grammar in the research reason: ${text}`);
  assert(R.reviewGraphContract(text, plan).ok, `${key}: natural reason must retain the documented feature and endpoints`);
  const missingFeature = text.replace(` anhand ${reason}`, '');
  assert.notEqual(missingFeature, text, 'Feature-removal regression must mutate the actual generated sentence');
  assert(!R.reviewGraphContract(missingFeature, plan).ok, `${key}: omitting the documented reason must still be rejected`);
}
registry.futureResearchObject = { label: 'Neue Rechercheangabe', fields: [{ key: 'futureKey', label: 'Künftiger Wert' }] };
for (const [type, definition] of Object.entries(registry)) {
  const field = definition.fields.find(field => field.report !== false && !['note', 'notes', 'internalNotes', 'customColor', 'customIcon'].includes(field.key));
  const a = module('a', type, { [field?.key || 'title']: 'QA Registry' }), b = module('b', 'urlEntity', { title: 'Ziel QA', url: 'https://example.test' });
  const f = fixture([a, b]); connect(a, b); f.sync();
  assert(f.cache.plans.get('b').entityIds.includes('a'), type);
  assert.equal(f.state.sections.b.status, 'PROPOSAL_READY', type);
}

// Convergence and third source: target entity findings appear exactly once.
for (const social of [false, true]) {
  const a = module('a', social ? 'facebook' : 'email', social ? { profileName: 'QA Quelle A' } : { email: 'a@example.test' });
  const b = module('b', social ? 'xProfile' : 'domain', social ? { username: '@qa-b' } : { domain: 'source.test' });
  const c = module('c', social ? 'tiktok' : 'urlEntity', social ? { username: '@ziel', profileId: 'ZIEL-567' } : { title: 'Zielseite', url: 'https://target.test' });
  const d = module('d', 'document', { title: 'Dritte Quelle' });
  const f = fixture([a, b, c, d]); connect(a, c);
  f.project.canvas.connections.push({ id: 'bc', sourceId: 'b', targetId: 'c', relationType: 'derived', includeInReport: true, relationBasis: ['url'] }); f.sync();
  assert.equal(f.cache.plans.get('c').relations.length, 2);
  f.project.canvas.connections.push({ id: 'dc', sourceId: 'd', targetId: 'c', relationType: 'derived', includeInReport: true }); f.sync();
  assert.equal(f.cache.plans.get('c').relations.length, 3);
  assert.equal((f.state.sections.c.proposal.text.match(social ? /ZIEL-567/g : /Die Webseite/g) || []).length, 1);
  const order = f.project.modules.map(module => module.id).join(); f.sync(); assert.equal(f.project.modules.map(module => module.id).join(), order);
}

// Multi-hop chain; removing an intermediate edge/node invalidates only downstream.
{
  const chain = [module('email', 'email', { email: 'chain@example.test' }), module('user', 'usernameEntity', { username: 'chain-user' }), module('fb', 'facebook', { profileName: 'QA Chain' }), module('tt', 'tiktok', { username: '@chain' }), module('web', 'urlEntity', { title: 'Endfund', url: 'https://chain.test' })];
  const f = fixture(chain);
  for (let index = 1; index < chain.length; index++) connect(chain[index - 1], chain[index]);
  f.sync();
  assert.equal(f.cache.plans.get('web').relationIds.length, 4);
  assert.match(f.state.sections.web.proposal.text, /@chain[\s\S]*Endfund/);
  assert.doesNotMatch(f.state.sections.web.proposal.text, /chain@example.test|chain-user|QA Chain/);
  assert.equal(f.cache.plans.get('web').sectionRelations.length, 1, 'Full dependencies remain; prior report sections are not repeated');
  const edges = JSON.stringify(f.project.canvas.connections);
  chain[2].values.derivedFromId = ''; f.sync();
  assert.equal(f.cache.plans.get('web').relationIds.length, 2);
  assert.doesNotMatch(f.state.sections.web.proposal.text, /chain@example.test|chain-user/);
  assert.equal(JSON.stringify(f.project.canvas.connections), edges, 'Projection never creates shortcut edges');
  connect(chain[4], chain[2]); f.sync();
  assert(f.cache.plans.get('web').limitations.length, 'Cycles are detected and cannot imply a temporal path');
}

// Canonical property order; inclusion, source fields, evidence, manual facts.
assert.equal(W.canonical({ z: 1, a: { b: 2, a: 1 } }), W.canonical({ a: { a: 1, b: 2 }, z: 1 }));
for (const value of ['', 'üß😀', { text: 'abc'.repeat(6000) }, Array.from({length: 64}, (_, i) => i)]) {
  assert.equal(W.inputFingerprint(value), createHash('sha256').update(W.canonical(value)).digest('hex'));
}
{
  const a = module('a', 'person', { name: 'QA Person' }), b = module('b', 'genericAccount', { platform: 'QA', username: 'qa-user' });
  const f = fixture([a, b]); connect(a, b); f.sync();
  assert(f.cache.plans.get('b').relations[0].identityAllowed);
  b.values.relationType = 'mentions'; f.sync(); assert(!f.cache.plans.get('b').relations[0].identityAllowed);
  b.values.reportManualFacts = ['Im Profil wird eine Werkstatt genannt.']; f.sync();
  assert.match(f.state.sections.b.proposal.text, /Im Profil wird eine Werkstatt genannt/);
  b.images.push({ id: 'evidence-1', name: 'synthetic.png', sha256: 'qa-hash', includeInReport: true }); f.sync();
  assert.equal(f.cache.plans.get('b').targetObjects[0].evidence.length, 1);
  const oldFingerprint = f.state.sections.b.currentInputFingerprint;
  b.values.username = 'changed'; f.sync();
  assert.equal(W.acceptGraphProposal(f.state.sections.b, oldFingerprint), null, 'Obsolete proposals cannot be accepted');
  f.project.modules.splice(0, 1); f.sync();
  assert.equal(f.cache.plans.get('b').relations.length, 0);
}
{
  const a = module('a', 'email', { email: 'qa@example.test' }), b = module('b', 'domain', { domain: 'example.test' });
  const f = fixture([a, b]); connect(a, b); f.sync();
  b.values.relationType = 'mentions'; f.sync();
  assert.match(f.state.sections.b.proposal.text, /erwähnt/);
  assert.doesNotMatch(f.state.sections.b.proposal.text, /ergab sich|führte/);
  b.values.derivedFromId = ''; connect(b, a); f.sync();
  assert.equal(f.cache.plans.get('b').relations.length, 0);
  assert.equal(f.cache.plans.get('a').relations[0].sourceId, 'b');
  b.values.includeInReport = false; f.sync(); assert.equal(f.cache.graph.entities.get('b').included, false);
  assert.throws(() => W.normalizeGraphState({version: 999, sections: {}}));
  for (const invalid of [[], {sections: []}, {sections: {bad: {status: 'CURRENT', proposal: false}}},
    {sections: {bad: {status: 'PROPOSAL_READY', proposal: {text: 'QA', inputFingerprint: 'qa', provider: 'ruleBased', changeReasons: {bad: true}}}}}]) {
    assert.throws(() => W.normalizeGraphState(invalid), /Ungültig/);
  }
}
{
  const note = module('note', 'freeText', { canvasNote: true, includeInReport: false, text: 'INTERNE ARBEITSNOTIZ' });
  const web = module('web', 'urlEntity', { title: 'QA Webseite' });
  const f = fixture([note, web]); connect(note, web); f.sync();
  const fingerprint = f.state.sections.web.currentInputFingerprint;
  note.values.text = 'VERÄNDERTE INTERNE ARBEITSNOTIZ'; f.sync();
  assert.equal(f.state.sections.web.currentInputFingerprint, fingerprint);
  // An internal note is neither quoted nor named as a source; the section gets a hint.
  const webDraft = () => R.graphRuleDraft(f.cache.plans.get('web'));
  assert.doesNotMatch(webDraft(), /ARBEITSNOTIZ|Notiz/);
  assert(R.graphInputHints(f.cache.plans.get('web')).some(hint => hint.code === 'INTERNAL_SOURCE'));
  note.values.reportManualFacts = ['Freigegebene Feststellung zum sichtbaren Seitentitel.']; f.sync();
  assert.doesNotMatch(webDraft(), /Freigegebene Feststellung/, 'Note approval is scoped to its own section');
  assert.match(R.graphRuleDraft(f.cache.plans.get('note')), /Freigegebene Feststellung/);
}
{
  const f = fixture([module('empty', 'custom')]);
  assert.equal(R.graphRuleDraft(f.cache.plans.get('empty')), '');
  const nodes = Array.from({length: 200}, (_, i) => module(`perf-${i}`, 'custom', {title: `QA ${i}`}));
  for (let i = 1; i < nodes.length; i += 2) connect(nodes[i - 1], nodes[i]);
  const p = fixture(nodes), start = performance.now();
  nodes[0].values.title = 'QA geändert'; p.sync();
  const ms = performance.now() - start;
  assert.deepEqual([...p.cache.recalculated], ['perf-0', 'perf-1']);
  assert.equal(p.draftCalls, 2);
  assert(JSON.stringify(p.state).length < 100000, 'Fingerprints cannot duplicate the whole graph in storage');
  console.log(`Incremental graph: 200 objects, 100 relations; 2 plans/drafts refreshed in ${ms.toFixed(1)} ms; ${JSON.stringify(p.state).length} persisted bytes.`);
}
{
  const a = module('a', 'email', { email: 'qa@example.test' }), b = module('b', 'domain', { domain: 'example.test' });
  const f = fixture([a, b]); connect(a, b);
  W.reconcileGraph(W.buildFactGraph(f.project, options), f.state, f.cache, () => { throw new Error('Fachprüfung: synthetischer Ablehnungsgrund'); }, f.project.modules);
  assert.equal(f.state.sections.b.status, 'ERROR');
  assert.equal(f.state.sections.b.error, 'Fachprüfung: synthetischer Ablehnungsgrund');
  assert.equal(f.state.sections.b.proposal, undefined, 'An invalid rule draft is never offered');
  assert.equal(b.narrative, 'Akzeptierter Text b.', 'A rejected draft preserves the used text');
  assert.equal(W.normalizeGraphState(f.state).sections.b.error, f.state.sections.b.error, 'Diagnostic survives restart');
}
// Own fields: every entity may report them; leftovers without a flag stay silent.
{
  const section = customFields => {
    const person = module('person', 'person', { name: 'QA Person', ...(customFields ? { customFields } : {}) });
    const plan = W.planReportSection(W.buildFactGraph({ id: 'own', case: {}, modules: [person], canvas: { connections: [], positions: {} }, report: {} }, options), 'person');
    return { plan, text: R.graphRuleDraft(plan) };
  };
  const plain = section(), leftover = section([{ id: 'a', key: 'Altfeld', value: 'Rest 77' }]);
  assert.equal(leftover.text, plain.text);
  assert.equal(section([{ id: 'n', key: '', value: '', report: true }]).plan.inputFingerprint, plain.plan.inputFingerprint);
  assert.equal(section([{ id: 'n', key: 'Priorität', value: 'hoch', report: false }]).plan.inputFingerprint, plain.plan.inputFingerprint);
  const own = section([{ id: 'n', key: 'Gerätenummer', value: 'A-17', report: true }, { id: 'i', key: 'Priorität', value: 'intern-hoch', report: false }]);
  assert.notEqual(own.plan.inputFingerprint, plain.plan.inputFingerprint);
  assert(own.text.includes('Als Gerätenummer ist „A-17“ angegeben.') && !own.text.includes('intern-hoch'));
  assert.equal(R.reviewGraphContract(own.text, own.plan).findings.length, 0);
  assert(R.reviewGraphContract(own.text.replace('A-17', 'A-18'), own.plan).findings.some(item => item.code === 'VALUE_MISSING' && item.message.includes('Gerätenummer')));
  const instruction = 'Flüssiger formulieren', ask = { sourceText: own.text, instruction, reportPlan: own.plan };
  const prompt = L.buildMessages({}, { task: 'rewrite', ...ask });
  assert(prompt.userPrompt.includes('{"feld":"Gerätenummer","wert":"A-17"}') && !JSON.stringify(prompt).includes('intern-hoch'));
  const edit = sourceText => L.buildMessages({}, { task: 'editSection', scope: 'text', sourceText, instruction, reportPlan: own.plan }).userPrompt;
  assert(edit(own.text).includes('"eigeneFelder":[{"feld":"Gerätenummer","wert":"A-17"}]') && !edit(own.text).includes('intern-hoch'));
  // A value missing from the approved paragraph is not handed over as a duty.
  assert(!edit('Zur Person liegen Angaben vor.').includes('eigeneFelder'));
  // The model may rephrase the field, but neither drop nor alter its value.
  const review = output => L.reviewOutput(output, {}, { task: 'editSection', scope: 'text', ...ask });
  assert.equal(review(own.text.replace('Als Gerätenummer ist „A-17“ angegeben.', 'Die Gerätenummer lautet „A-17“.')).ok, true);
  for (const output of [own.text.replace('A-17', 'A-18'), own.text.replace(' Als Gerätenummer ist „A-17“ angegeben.', '')]) {
    assert(review(output).errors.some(error => error.includes('Gerätenummer')), output);
  }
}

// Review of a redaction: faithful rephrasings pass, changed statements do not.
{
  const pair = (sourceType, sourceValues, type, values, basis, grade = 'probable') => {
    const source = module('q', sourceType, sourceValues), target = module('z', type, values);
    Object.assign(target.values, { derivedFromId: 'q', relationType: 'derived', relationBasis: basis, attributionStatus: grade, includeInReport: true });
    const plan = W.planReportSection(W.buildFactGraph({ id: 'edit', case: {}, modules: [source, target], canvas: { connections: [], positions: {} }, report: {} }, options), 'z');
    const sourceText = R.graphRuleDraft(plan);
    const edit = output => L.reviewSectionOutput(`<berichtstext>${output}</berichtstext>`, {}, { task: 'editSection', scope: 'text', heading: '', sourceText, instruction: 'Flüssiger', reportPlan: plan }).errors;
    return { plan, sourceText, codes: output => R.reviewGraphContract(output, plan).findings.map(item => item.code), edit };
  };
  const mail = { email: 'qa@example.test' };
  const own = (key, value) => ({ customFields: [{ id: key, key, value, report: true }] });
  const person = pair('email', mail, 'person', { name: 'QA Person' }, ['email']);
  const lead = 'Die Suche nach der E-Mail-Adresse „qa@example.test“ führte über verknüpfte E-Mail-Adressen zur Person „QA Person“. ';
  // The address may be named briefly; grade, polarity and object may not change.
  assert.deepEqual([...person.codes(lead + 'Die Adresse „qa@example.test“ ist mit hoher Wahrscheinlichkeit der Person „QA Person“ zuzuordnen.')], []);
  for (const claim of ['Die Adresse „qa@example.test“ ist eindeutig der Person „QA Person“ zuzuordnen.', 'Die Adresse „qa@example.test“ ist der Person „QA Person“ nicht zuzuordnen.',
    'Die Adresse „fremd@example.test“ ist mit hoher Wahrscheinlichkeit der Person „QA Person“ zuzuordnen.', 'Das Konto „qa@example.test“ ist mit hoher Wahrscheinlichkeit der Person „QA Person“ zuzuordnen.',
    'Die Adresse „qa@example.test“ ist mit hoher Wahrscheinlichkeit der Person „Andere Person“ zuzuordnen.']) assert(person.codes(lead + claim).length, claim);
  // Active, passive and split wordings of the same research path.
  const domain = pair('email', mail, 'domain', { domain: 'ziel.example' }, ['email']);
  const tail = ' Zwischen der E-Mail-Adresse „qa@example.test“ und der Domain „ziel.example“ besteht mit hoher Wahrscheinlichkeit ein Zusammenhang.';
  for (const path of ['Über verknüpfte E-Mail-Adressen konnte die Suche nach der E-Mail-Adresse „qa@example.test“ zur Domain „ziel.example“ führen.',
    'Über verknüpfte E-Mail-Adressen wurde die Suche nach der E-Mail-Adresse „qa@example.test“ zur Domain „ziel.example“ geführt.',
    'Durch die Suche nach der E-Mail-Adresse „qa@example.test“ wurde anhand verknüpfter E-Mail-Adressen die Domain „ziel.example“ identifiziert.'])
    assert(!domain.codes(path + tail).includes('PATH_DIRECTION'), path);
  for (const path of ['Über verknüpfte E-Mail-Adressen konnte die Suche nach der Domain „ziel.example“ zur E-Mail-Adresse „qa@example.test“ führen.',
    'Durch die Suche nach der Domain „ziel.example“ wurde anhand verknüpfter E-Mail-Adressen die E-Mail-Adresse „qa@example.test“ identifiziert.',
    'Über verknüpfte E-Mail-Adressen wurde die Suche nach der Domain „ziel.example“ zur E-Mail-Adresse „qa@example.test“ geführt.',
    'Über verknüpfte E-Mail-Adressen konnte die Suche nach der E-Mail-Adresse „qa@example.test“ nicht zur Domain „ziel.example“ führen.',
    'Die Suche nach der E-Mail-Adresse „qa@example.test“ könnte über verknüpfte E-Mail-Adressen zur Domain „ziel.example“ führen.',
    'Über verknüpfte E-Mail-Adressen wurde ein Zusammenhang zwischen der E-Mail-Adresse „qa@example.test“ und der Domain „ziel.example“ hergestellt.'])
    assert(domain.codes(path + tail).includes('PATH_DIRECTION'), path);
  // "Verbindung" grades the same pair; grade, polarity and endpoints stay checked.
  const step = 'Die Suche nach der E-Mail-Adresse „qa@example.test“ führte über die Verknüpfung von E-Mail-Adressen zur Domain „ziel.example“. ';
  assert.deepEqual([...domain.codes(step + 'Zwischen der E-Mail-Adresse „qa@example.test“ und der Domain „ziel.example“ besteht mit hoher Wahrscheinlichkeit eine Verbindung.')], []);
  for (const claim of ['Zwischen der E-Mail-Adresse „qa@example.test“ und der Domain „ziel.example“ besteht eindeutig eine Verbindung.', 'Zwischen der E-Mail-Adresse „qa@example.test“ und der Domain „ziel.example“ besteht eine Verbindung.',
    'Zwischen der E-Mail-Adresse „qa@example.test“ und der Domain „ziel.example“ besteht mit hoher Wahrscheinlichkeit keine Verbindung.', 'Zwischen der E-Mail-Adresse „qa@example.test“ und der Domain „fremd.example“ besteht mit hoher Wahrscheinlichkeit eine Verbindung.'])
    assert(domain.codes(step + claim).length, claim);
  // A quoted value from nowhere is reported anywhere in an edit, unless the instruction supplies it.
  assert(domain.edit(domain.sourceText + ' Die Domain gehört zur „Beispiel GmbH“.').some(error => error.includes('Beispiel GmbH')));
  assert.deepEqual([...domain.edit(domain.sourceText)], []);
  assert(domain.edit(domain.sourceText.replace('ein Zusammenhang', 'kein Zusammenhang')).length);
  assert(domain.codes('Anhand verknüpfter E-Mail-Adressen wurde ein Zusammenhang zwischen der E-Mail-Adresse „qa@example.test“ und der Domain „ziel.example“ festgestellt.' + tail).includes('PATH_DIRECTION'));
  assert.deepEqual([...domain.codes(step + 'Zwischen der E-Mail-Adresse „qa@example.test“ und der Domain „ziel.example“ besteht mit hoher Wahrscheinlichkeit ein Zusammenhang, weitere Angaben liegen nicht vor.')], []);
  assert(domain.codes(step + 'Ein Zusammenhang zwischen der E-Mail-Adresse „qa@example.test“ und der Domain „ziel.example“ ist mit hoher Wahrscheinlichkeit nicht gegeben.').length);
  // Two features in one phrase count for both, unless one of them differs.
  const tiktok = pair('instagram', { username: 'qa_a' }, 'tiktok', { username: 'qa_b' }, ['identifier', 'profileImage'], 'definite');
  const both = reason => tiktok.codes(`Die Recherche führte vom Instagram-Profil „qa_a“ zum TikTok-Konto „qa_b“. ${reason} ist die Verknüpfung zwischen dem Instagram-Profil „qa_a“ und dem TikTok-Konto „qa_b“ eindeutig gegeben.`);
  for (const reason of ['Da sowohl die technischen Kennungen als auch die Profilbilder übereinstimmen,', 'Aufgrund übereinstimmender technischer Kennungen und Profilbilder'])
    assert.deepEqual([...both(reason)], [], reason);
  for (const reason of ['Da die technischen Kennungen übereinstimmen,', 'Aufgrund übereinstimmender technischer Kennungen und abweichender Profilbilder', 'Da weder die technischen Kennungen noch die Profilbilder übereinstimmen,',
    'Da die technischen Kennungen und die Profilbilder nicht übereinstimmen,']) assert(both(reason).length, reason);
  // An assessment without its two sides is reported; a named pair passes.
  const accounts = 'Die Recherche führte vom Instagram-Profil „qa_a“ über übereinstimmende technische Kennungen und Profilbilder zum TikTok-Konto „qa_b“. ';
  assert(tiktok.codes(accounts + 'Diese ist eindeutig zuzuordnen.').includes('EVALUATION_SCOPE'));
  assert.deepEqual([...tiktok.codes(accounts + 'Diese Verknüpfung ist eindeutig gegeben.')], []);
  // Two untitled notes carry the same name, so no reversed path may be claimed.
  const notes = pair('freeText', { text: 'Erste Angabe.' }, 'freeText', { text: 'Zweite Angabe.' }, []);
  assert.match(notes.sourceText, /von der Notiz führte die Recherche zur Notiz/u); assert(!notes.codes(notes.sourceText).includes('PATH_DIRECTION'));
  // Own fields: same details in any order, or the named property for "ja"/"nein".
  const kept = (value, text, key = 'Auffälligkeit') => !R.ownFieldIssue(text, { key, value });
  const mark = 'Kratzer hinten links, Aufkleber „Beispiel“';
  for (const text of ['Auffällig sind ein Kratzer hinten links sowie ein Aufkleber mit der Aufschrift „Beispiel“.',
    // Same details in another order or in two sentences are the same statement.
    'Auffällig ist ein Aufkleber „Beispiel“, dazu ein Kratzer hinten links.', 'Auffällig ist ein Kratzer hinten links. Es gibt einen Aufkleber „Beispiel“.']) assert(kept(mark, text), text);
  for (const text of ['Auffällig sind ein Kratzer hinten rechts sowie ein Aufkleber mit der Aufschrift „Beispiel“.', 'Auffällig sind ein Kratzer hinten links und kein Aufkleber „Beispiel“.',
    'Auffällig ist kein Kratzer hinten links, Aufkleber „Beispiel“ fehlt.',
    'Auffällig sind ein Kratzer hinten links, zwei Dellen und ein Aufkleber „Beispiel“.', 'Auffällig ist ein Kratzer hinten links.']) assert(!kept(mark, text), text);
  assert(!kept('A-17', 'Die Gerätenummer lautet A 17.') && !kept('Halle 3', 'Der Standort ist die Halle Nummer 3.'));
  for (const [value, text, expected] of [['ja', 'Das Profil ist verifiziert und zeigt drei Beiträge.', true], ['ja', 'Das Profil ist nicht verifiziert.', false], ['ja', 'Das Profil ist möglicherweise verifiziert.', false],
    ['nein', 'Das Profil ist nicht verifiziert.', true], ['nein', 'Das Profil ist verifiziert.', false], ['ja', 'Das Profil zeigt drei Beiträge.', false]]) assert.equal(kept(value, text, 'Verifiziert'), expected, `${value}: ${text}`);
  const insta = pair('email', mail, 'instagram', { username: 'qa_ziel', ...own('Verifiziert', 'ja') }, ['email']);
  const verified = insta.sourceText.replace(/[^.]*Verifiziert[^.]*\./u, ' Das Profil ist verifiziert.');
  assert.notEqual(verified, insta.sourceText); assert.deepEqual([...insta.edit(verified)], []);
  assert(insta.edit(verified.replace('ist verifiziert', 'ist nicht verifiziert')).length);
  // The path is handed over as its own duty; a root path keeps its opening sentence.
  const prompt = L.buildMessages({}, { task: 'editSection', scope: 'text', sourceText: domain.sourceText, instruction: 'Flüssiger', reportPlan: domain.plan });
  assert(prompt.userPrompt.includes('"rechercheweg":{"von":"E-Mail-Adresse „qa@example.test“","zu":"Domain „ziel.example“"}') && /rechercheweg/u.test(prompt.systemPrompt));
}

console.log(`Report graph: ${Object.keys(registry).length} registry types; dependencies, convergence, chains/cycles, fingerprints, legacy/restart, acceptance, rejection, visual isolation and manual text: PASS`);
