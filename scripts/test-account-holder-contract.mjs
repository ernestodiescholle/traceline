// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readAppSource } from './app-source.mjs';

// Independent adversarial contract checks; synthetic data and no app storage.
const context = vm.createContext({ console, TextEncoder });
for (const file of ['report-workspace.js', 'report-text.js', 'local-llm-provider.js']) {
  vm.runInContext(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), context);
}
const app = readAppSource();
vm.runInContext(app.slice(app.indexOf('const moduleTypes ='), app.indexOf('const moduleCategories =')), context);
vm.runInContext(app.slice(app.indexOf('const relationOptions ='), app.indexOf('const caseFields =')), context);
const registry = vm.runInContext('moduleTypes', context);
const W = context.ReportWorkspace, R = context.ReportText, L = context.LocalLlmProvider;
const options = {
  registry, relationRegistry: vm.runInContext('relationTypes', context), basisRegistry: vm.runInContext('relationOptions', context),
  factForModule(module) {
    const definition = registry[module.type];
    return { label: definition.label, subject: definition.label, heading: definition.label,
      platform: module.values.platform, subjectNoun: module.type === 'genericAccount' ? 'Konto' : undefined,
      idLabel: module.type === 'genericAccount' ? 'Kennung' : undefined, style: 'standard',
      fields: definition.fields.filter(field => field.report !== false && !['internalNotes', 'note', 'notes'].includes(field.key))
        .map(field => ({ key: field.key, label: field.label, value: String(module.values[field.key] || '') })).filter(field => field.value) };
  },
};
function mod(id, platform, username, values = {}) {
  return { id, type: 'genericAccount', values: { platform, username, includeInReport: true, attributionStatus: 'existenceOnly', ...values },
    narrative: `Akzeptierter QA-Text ${id}.`, autoText: false, images: [], attachments: [] };
}
function connect(source, target, status = 'definite', scope = 'accountHolder') {
  Object.assign(target.values, { derivedFromId: source.id, relationType: 'derived', relationBasis: ['username'],
    relationEvaluation: { version: 1, sourceId: source.id, targetId: target.id, status, scope } });
}
function planFor(modules, targetId, connections = []) {
  const project = { id: 'holder-contract-qa', case: {}, modules, canvas: { connections, positions: {} } };
  return W.planReportSection(W.buildFactGraph(project, options), targetId);
}
function fixture(status = 'definite', scope = 'accountHolder') {
  const a = mod('a', 'Knuddels', 'qa_ausgang');
  const b = mod('b', 'Twitch', 'qa_ziel', { profileId: '3213414' });
  connect(a, b, status, scope);
  return { a, b, plan: () => planFor([a, b], 'b') };
}
function review(text, plan) { return L.reviewOutput(text, plan.targetObjects[0], { sourceText: R.graphRuleDraft(plan), reportPlan: plan }); }
function valid(text, plan, message = 'Valid source') {
  const result = review(text, plan);
  assert(result.ok, `${message}: ${result.errors.join(' | ')}\n${text}`);
}
function invalid(text, plan) {
  const result = review(text, plan);
  assert(!result.ok, `Unsafe candidate accepted:\n${text}`);
}
function replace(text, from, to) {
  assert(text.includes(from), `Mutation missing: ${from}`);
  assert.notEqual(from, to);
  return text.replace(from, to);
}
const checks = [];
const check = (name, run) => checks.push({ name, run });

check('baseline definite and probable pair drafts pass', () => {
  for (const status of ['definite', 'probable']) {
    const plan = fixture(status).plan();
    valid(R.graphRuleDraft(plan), plan);
  }
});

check('probable pair cannot gain an additional unqualified same-holder assertion', () => {
  const plan = fixture('probable').plan(), text = R.graphRuleDraft(plan);
  valid(text, plan);
  invalid(`${text} Beide Konten gehören derselben Person.`, plan);
});

check('probable pair cannot be promoted by a locally negated qualifier', () => {
  const plan = fixture('probable').plan(), text = R.graphRuleDraft(plan);
  invalid(replace(text, 'mit hoher Wahrscheinlichkeit', 'nicht nur mit hoher Wahrscheinlichkeit, sondern sicher'), plan);
});

check('an explicit positive holder assessment cannot become its negation', () => {
  const plan = fixture().plan(), text = R.graphRuleDraft(plan);
  invalid(replace(text, 'steht eindeutig dieselbe Person', 'steht eindeutig nicht dieselbe Person'), plan);
  invalid(replace(text, 'Hinter beiden Konten steht eindeutig dieselbe Person.', 'Beide Konten gehören eindeutig nicht derselben Person.'), plan);
});

check('confirmed relation grade cannot silently stand in for holder grade', () => {
  const plan = fixture('definite', 'relationship').plan(), text = R.graphRuleDraft(plan);
  valid(text, plan);
  invalid(`${text} Beide Konten gehören derselben Person.`, plan);
});

check('holder approval of one pair never permits a named third account', () => {
  const f = fixture(), third = mod('third', 'Instagram', 'qa_drittes');
  const plan = planFor([f.a, f.b, third], 'b'), text = R.graphRuleDraft(plan);
  invalid(`${text} Das Twitch-Konto „qa_ziel“ und Instagram-Konto „qa_drittes“ gehören derselben Person.`, plan);
});

function convergence() {
  const f = fixture(), other = mod('other', 'TikTok', 'qa_andere_quelle');
  const extra = { id: 'other-b', sourceId: other.id, targetId: f.b.id, relationType: 'derived', includeInReport: true,
    relationBasis: ['profileImage'], relationEvaluation: { version: 1, sourceId: other.id, targetId: f.b.id, status: 'probable', scope: 'accountHolder' } };
  return { ...f, other, plan: planFor([f.a, other, f.b], 'b', [extra]) };
}
check('convergent pairs preserve distinct exact holder pairs and grades', () => {
  const { plan } = convergence(); valid(R.graphRuleDraft(plan), plan);
});
check('convergence cannot establish same ownership between the two sources', () => {
  const { plan } = convergence(), text = R.graphRuleDraft(plan);
  invalid(`${text} Knuddels-Konto „qa_ausgang“ und TikTok-Konto „qa_andere_quelle“ gehören derselben Person.`, plan);
});
check('convergent probable pair cannot reuse another pair definite marker', () => {
  const { plan } = convergence(), text = R.graphRuleDraft(plan);
  invalid(`${text} TikTok-Konto „qa_andere_quelle“ und Twitch-Konto „qa_ziel“ gehören derselben Person.`, plan);
});
check('collective reference remains forbidden with multiple scoped pairs', () => {
  const { plan } = convergence(), text = R.graphRuleDraft(plan);
  invalid(`${text} Beide Konten gehören derselben Person.`, plan);
});

check('multi-step research cannot grant an unstored transitive holder relation', () => {
  const f = fixture(), c = mod('c', 'TikTok', 'qa_endfund', { profileId: '88997766' });
  connect(f.b, c);
  const plan = planFor([f.a, f.b, c], 'c'), text = R.graphRuleDraft(plan);
  valid(text, plan);
  invalid(`${text} Knuddels-Konto „qa_ausgang“ und TikTok-Konto „qa_endfund“ gehören derselben Person.`, plan);
});

for (const [name, sentence] of [
  ['named owner', 'Der Inhaber ist QA Beispiel.'],
  ['display name cannot become civil owner', 'Hinter beiden Konten steht QA Beispiel.'],
  ['namely apposition', 'Beide Konten gehören derselben Person, nämlich QA Beispiel.'],
  ['unmarked apposition', 'Beide Konten gehören derselben Person QA Beispiel.'],
  ['quoted apposition', 'Beide Konten gehören derselben Person „QA Beispiel“.'],
  ['same-person relative clause', 'Beide Konten gehören derselben Person, die QA Beispiel heißt.'],
  ['operated by named person', 'Beide Konten werden von QA Beispiel betrieben.'],
  ['named operator with reversed syntax', 'QA Beispiel betreibt beide Konten.'],
]) check(`civil identity rejected: ${name}`, () => {
  const f = fixture(); f.b.values.displayName = 'QA Beispiel';
  const plan = f.plan(), text = R.graphRuleDraft(plan); valid(text, plan);
  invalid(`${text} ${sentence}`, plan);
});

for (const sentence of [
  'Hinter beiden Konten steht derselbe Nutzer.',
  'Die beiden Konten haben denselben Betreiber.',
  'Beide Konten werden von derselben Person betrieben.',
  'Die beiden Konten haben einen gemeinsamen Inhaber.',
]) check(`existence-only rejects holder synonym: ${sentence}`, () => {
  const plan = fixture('existenceOnly').plan(), text = R.graphRuleDraft(plan); valid(text, plan);
  invalid(`${text} ${sentence}`, plan);
});

check('real directly assessed person relation still permits named attribution', () => {
  const person = { ...mod('person', '', ''), type: 'person', values: { name: 'QA Muster', includeInReport: true, attributionStatus: 'existenceOnly' } };
  const account = mod('account', 'Twitch', 'qa_personenkonto', { profileId: '3213414' });
  connect(person, account, 'definite', 'relationship');
  const plan = planFor([person, account], 'account'), draft = R.graphRuleDraft(plan);
  assert(plan.sectionRelations.some(edge => edge.identityAllowed));
  valid(draft, plan, 'Direct-person generated draft');
  const assessment = 'Das Twitch-Konto „qa_personenkonto“ ist eindeutig der Person „QA Muster“ zuzuordnen.';
  const explicit = replace(draft, assessment, 'Nach der dokumentierten Bewertung ist das Twitch-Konto „qa_personenkonto“ eindeutig der Person „QA Muster“ zugeordnet.');
  valid(explicit, plan, 'Documented direct person attribution');
});

function directPerson(status = 'definite') {
  const person = { ...mod('person', '', ''), type: 'person', values: { name: 'QA Person', includeInReport: true, attributionStatus: 'existenceOnly' } };
  const account = mod('account', 'Twitch', 'qa_personenkonto', { profileId: '3213414' });
  connect(person, account, status, 'relationship');
  const plan = planFor([person, account], 'account'), draft = R.graphRuleDraft(plan);
  const grade = status === 'definite' ? 'eindeutig' : 'mit hoher Wahrscheinlichkeit';
  const assessment = `Das Twitch-Konto „qa_personenkonto“ ist ${grade} der Person „QA Person“ zuzuordnen.`;
  const sentence = `Nach der dokumentierten Bewertung ist das Twitch-Konto „qa_personenkonto“ ${grade} derselben Person „QA Person“ zugeordnet.`;
  return { plan, text: replace(draft, assessment, sentence), sentence };
}

check('direct person approval remains distinct from same-account-holder approval for both grades', () => {
  for (const status of ['definite', 'probable']) {
    const { plan, text } = directPerson(status);
    assert(plan.sectionRelations[0].identityAllowed);
    assert.equal(plan.sectionRelations[0].accountHolderAllowed, false);
    valid(text, plan, `Named direct-person ${status} attribution with derselben Person`);
  }
});

check('direct person approval cannot be reassigned to an unassessed person', () => {
  const { plan, text, sentence } = directPerson();
  invalid(replace(text, sentence, replace(sentence, '„QA Person“', '„QA Andere Person“')), plan);
});

check('direct person approval cannot be reassigned to an unassessed account', () => {
  const { plan, text, sentence } = directPerson();
  invalid(replace(text, sentence, replace(sentence, '„qa_personenkonto“', '„qa_fremdes_konto“')), plan);
});

check('a probable direct-person assessment cannot become certain', () => {
  const { plan, text } = directPerson('probable');
  invalid(replace(text, 'mit hoher Wahrscheinlichkeit', 'eindeutig'), plan);
  invalid(replace(text, 'mit hoher Wahrscheinlichkeit', 'sicher'), plan);
});

check('a released hyperlink is not permission to retain a removed research path', () => {
  const f = fixture();
  delete f.b.values.derivedFromId;
  f.b.values.reportManualFacts = ['Das Knuddels Konto ist auf dem Twitch Konto verlinkt'];
  const plan = f.plan(), text = R.graphRuleDraft(plan);
  assert.equal(plan.sectionRelations.length, 0);
  assert(R.graphContract(plan).facts.some(fact => fact.kind === 'accountLink'));
  valid(text, plan, 'Independent account plus explicitly released hyperlink');
  invalid(`${text} Ausgehend vom Knuddels-Konto führte die Recherche zum Twitch-Konto „qa_ziel“.`, plan);
  invalid(`${text} Die Recherche führte vom Knuddels-Konto zum Twitch-Konto „qa_ziel“.`, plan);
});

check('convergence cannot invent a discovery step between its two source accounts', () => {
  const { plan } = convergence(), text = R.graphRuleDraft(plan);
  valid(text, plan);
  invalid(`${text} Ausgehend vom Knuddels-Konto „qa_ausgang“ führte die Recherche zum TikTok-Konto „qa_andere_quelle“.`, plan);
  invalid(`${text} Ausgehend vom TikTok-Konto „qa_andere_quelle“ führte die Recherche zum Knuddels-Konto „qa_ausgang“.`, plan);
});

check('only own approved observation is structured; ancestor note stays out', () => {
  const f = fixture();
  f.a.values.reportManualFacts = ['Das Twitch Konto ist auf dem Knuddels Konto verlinkt'];
  f.b.values.reportManualFacts = ['Das Knuddels Konto ist auf dem Twitch Konto verlinkt'];
  const plan = f.plan(), contract = R.graphContract(plan), links = contract.facts.filter(fact => fact.kind === 'accountLink');
  assert.equal(links.length, 1);
  assert.equal(links[0].quote, false);
  assert.deepEqual(Array.from(links[0].participants), ['b', 'a']);
  const text = R.graphRuleDraft(plan); valid(text, plan);
  invalid(replace(text, 'Auf dem Twitch-Konto ist das Knuddels-Konto verlinkt.', 'Auf dem Knuddels-Konto ist das Twitch-Konto verlinkt.'), plan);
});

check('free quoted note and its authored uncertainty remain exact', () => {
  const f = fixture();
  const note = 'Nach dem Profiltext gehört das Konto möglicherweise QA Beispiel; unabhängig bestätigt ist dies nicht.';
  f.b.values.reportManualFacts = [note];
  const plan = f.plan(), contract = R.graphContract(plan);
  // A released note is kept word for word inside the paragraph (no quote frame).
  assert(contract.facts.some(fact => fact.kind === 'releasedNote' && fact.verbatim === true && fact.quote === false));
  const text = R.graphRuleDraft(plan); valid(text, plan);
  invalid(replace(text, note, 'Das Konto gehört QA Beispiel.'), plan);
});

check('direct person authorization cannot cover an appended operator or stronger grade', () => {
  for (const status of ['probable','definite']) {
    const person = {...mod('person','',''),type:'person',values:{name:'QA Muster',includeInReport:true,attributionStatus:'existenceOnly'}};
    const account = mod('account','Twitch','qa_personenkonto',{profileId:'3213414'});
    connect(person,account,status,'relationship');
    const plan = planFor([person,account],'account'), draft = R.graphRuleDraft(plan);
    const grade = status === 'definite' ? 'eindeutig' : 'mit hoher Wahrscheinlichkeit';
    const assessment = 'Das Twitch-Konto „qa_personenkonto“ ist ' + grade + ' der Person „QA Muster“ zuzuordnen.';
    const validClaim = 'Nach der dokumentierten Bewertung ist das Twitch-Konto „qa_personenkonto“ ' + grade + ' der Person „QA Muster“ zugeordnet.';
    valid(replace(draft,assessment,validClaim),plan);
    invalid(replace(draft,assessment,validClaim.replace(/\.$/u,' und wird von QA Fremd betrieben.')),plan);
    if (status === 'probable') invalid(replace(draft,assessment,validClaim.replace(grade,'nicht nur mit hoher Wahrscheinlichkeit, sondern sicher')),plan);
  }
});

const failures = [];
for (const { name, run } of checks) {
  try { run(); console.log(`PASS ${name}`); }
  catch (error) { failures.push(name); console.error(`FAIL ${name}\n${error.message}`); }
}
assert.equal(failures.length, 0, `Account-holder contract regressions: ${failures.join('; ')}`);
console.log(`Account-holder contract: ${checks.length} independent synthetic adversarial scenarios: PASS`);
