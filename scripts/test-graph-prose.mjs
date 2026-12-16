// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readAppSource } from './app-source.mjs';

// Synthetic, in-memory scenarios only. The production registry and public
// report APIs are loaded without booting the application or touching storage.
const context = vm.createContext({ console, TextEncoder });
for (const file of ['report-workspace.js', 'report-text.js', 'local-llm-provider.js']) {
  vm.runInContext(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), context);
}
const app = readAppSource();
vm.runInContext(app.slice(app.indexOf('const moduleTypes ='), app.indexOf('const moduleCategories =')), context);
vm.runInContext(app.slice(app.indexOf('const relationOptions ='), app.indexOf('const caseFields =')), context);
const registry = vm.runInContext('moduleTypes', context);
const W = context.ReportWorkspace, R = context.ReportText, L = context.LocalLlmProvider;
const platforms = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', xProfile: 'X' };
const options = {
  registry,
  relationRegistry: vm.runInContext('relationTypes', context),
  basisRegistry: vm.runInContext('relationOptions', context),
  factForModule(module) {
    const definition = registry[module.type];
    const platform = module.type === 'genericAccount' ? module.values.platform : platforms[module.type];
    return {
      label: definition.label, subject: definition.label, heading: definition.label,
      platform, subjectNoun: module.type === 'genericAccount' ? 'Konto' : platform ? 'Profil' : undefined,
      idLabel: module.type === 'genericAccount' ? 'Kennung' : platform ? `${platform}-ID` : undefined,
      style: module.values.narrativeStyle || 'standard',
      fields: definition.fields.filter(field => field.report !== false && !['internalNotes', 'note', 'notes'].includes(field.key))
        .map(field => ({ key: field.key, label: field.label, value: String(module.values[field.key] || '') })).filter(field => field.value),
    };
  },
};
function module(id, type, values = {}) {
  return { id, type, values: { includeInReport: true, attributionStatus: 'existenceOnly', ...values },
    narrative: `Bewusst verwendeter Text ${id}.`, autoText: false, images: [], attachments: [] };
}
function fixture(modules, connections = []) {
  const project = { id: 'synthetic-natural-prose', case: {}, modules, canvas: { connections, positions: {} } };
  return { project, plan(id) { return W.planReportSection(W.buildFactGraph(project, options), id); } };
}
function connect(source, target, { basis = ['username'], status = 'definite', scope, custom = [] } = {}) {
  Object.assign(target.values, { derivedFromId: source.id, relationType: 'derived', relationBasis: basis,
    customRelationBasis: custom,
    relationEvaluation: { version: 1, sourceId: source.id, targetId: target.id, status, ...(scope ? { scope } : {}) } });
}
function accounts({ status = 'definite', scope, note = 'Der Knuddels Account ist auf dem Twitch Account verlinkt' } = {}) {
  const source = module('knuddels', 'genericAccount', { platform: 'Knuddels', username: 'lukas_t' });
  const target = module('twitch', 'genericAccount', { platform: 'Twitch', username: 'Lukas_t', profileId: '3213414',
    internalNotes: 'PRIVATE-UNRELEASED-QA', reportManualFacts: note ? [note] : [] });
  connect(source, target, { status, scope });
  return { ...fixture([source, target]), source, target };
}
function review(text, plan) {
  return L.reviewOutput(text, plan.targetObjects[0], { sourceText: R.graphRuleDraft(plan), reportPlan: plan });
}
function accepted(text, plan, message) {
  const result = review(text, plan);
  assert.equal(result.ok, true, `${message}: ${result.errors.join(' | ')}`);
}
function rejected(text, plan, message) {
  const result = review(text, plan);
  assert.equal(result.ok, false, `${message}: invalid candidate was accepted\n${text}`);
}
function mutate(text, from, to) {
  assert(text.includes(from), `Mutation must match actual candidate: ${from}`);
  const result = text.replace(from, to);
  assert.notEqual(result, text, 'A negative regression may never be a no-op');
  return result;
}
function compact(text, references, maximumWords) {
  assert(text.trim().split(/\s+/u).length <= maximumWords, `Repetitive prose exceeds ${maximumWords} words: ${text}`);
  for (const reference of references) assert(text.split(reference).length - 1 <= 2, `Full endpoint repeated more than twice: ${reference}`);
  assert.doesNotMatch(text, /Freigegebene Bearbeiternotiz|keine unabhängige Bestätigung|Weitere dokumentierte Angaben|Der Bearbeiter bewertet die Verbindung zwischen/iu);
  assert.doesNotMatch(text, /\b(?:Node|Entität|Datenfeld|definit(?:e)?)\b/iu);
}
const lead = 'Ausgehend vom Knuddels-Konto „lukas_t“ führte die Recherche anhand der übereinstimmenden Benutzernamen zum Twitch-Konto „Lukas_t“ (ID „3213414“).';
const link = 'Das Twitch-Konto verlinkt das Knuddels-Konto.';
const relationship = 'Die Verbindung zwischen beiden Konten wird als eindeutig bewertet.';
const natural = `${lead} ${link} ${relationship}`;
const checks = [];
function check(name, run) { checks.push({ name, run }); }

check('platform account noun order preserves link endpoints and direction after edge removal', () => {
  const f = accounts();
  delete f.target.values.derivedFromId;
  const plan = f.plan('twitch');
  const finding = 'Auf Twitch wurde das Konto „Lukas_t“ mit der ID „3213414“ festgestellt.';
  for (const phrase of ['Dieses Twitch-Konto verlinkt direkt auf ein Konto bei Knuddels.',
    'Das Konto auf Twitch verlinkt ein Konto bei Knuddels.']) accepted(`${finding} ${phrase}`, plan, phrase);
  rejected(`${finding} Das Konto bei Knuddels verlinkt ein Konto auf Twitch.`, plan, 'Noun order must not reverse the link');
  rejected(`${finding} Das Konto auf Twitch verlinkt ein Konto bei Facebook.`, plan, 'Noun order must not invent a counterpart');
  rejected(`${finding} Das Konto auf Twitch verlinkt kein Konto bei Knuddels.`, plan, 'Noun order must preserve affirmative observation');
});

check('rule prose combines discovery, feature, target values and released link', () => {
  const f = accounts(), plan = f.plan('twitch'), text = R.graphRuleDraft(plan);
  compact(text, ['Knuddels-Konto „lukas_t“', 'Twitch-Konto „Lukas_t“'], 85);
  assert.match(text, /3213414/u);
  assert.match(text, /„lukas_t“/u);
  assert.match(text, /„Lukas_t“/u);
  assert.doesNotMatch(text, /PRIVATE-UNRELEASED-QA|derselben Person/iu);
  accepted(text, plan, 'Rule draft must satisfy the same factual review');
  assert.equal(f.target.narrative, 'Bewusst verwendeter Text twitch.', 'Planning never overwrites used report text');
});

check('recognized released link is directional, not a literal quote or a new stored edge', () => {
  const f = accounts(), before = JSON.stringify(f.project), contract = R.graphContract(f.plan('twitch'));
  const links = contract.facts.filter(fact => fact.kind === 'accountLink');
  assert.equal(links.length, 1);
  assert.deepEqual(Array.from(links[0].participants), ['twitch', 'knuddels']);
  assert.equal(links[0].quote, false);
  assert.equal(links[0].origin, 'released-note');
  assert.equal(JSON.stringify(f.project), before, 'Observation projection never rewrites the note or creates an edge');
});

check('natural active and passive link formulations pass without note boilerplate', () => {
  const plan = accounts().plan('twitch');
  accepted(natural, plan, 'Active account link');
  accepted(mutate(natural, link, 'Auf dem Twitch-Konto ist das Knuddels-Konto verlinkt.'), plan, 'Passive account link');
});

check('hyperlink direction, reciprocal links and undeclared links cannot be invented', () => {
  const plan = accounts().plan('twitch');
  rejected(mutate(natural, link, 'Das Knuddels-Konto verlinkt das Twitch-Konto.'), plan, 'Reversed link');
  rejected(mutate(natural, link, 'Die beiden Konten verlinken sich gegenseitig.'), plan, 'Reciprocal link');
  rejected(`${natural} Auch das Knuddels-Konto verlinkt das Twitch-Konto.`, plan, 'Added reciprocal link');
  rejected(natural, accounts({ note: '' }).plan('twitch'), 'No released hyperlink observation');
});

check('case-sensitive endpoint spelling and concrete target ID remain exact', () => {
  const plan = accounts().plan('twitch');
  rejected(mutate(natural, '3213414', '323414'), plan, 'Changed identifier');
  rejected(mutate(natural, '„Lukas_t“', '„Lukas_L“'), plan, 'Changed username');
  rejected(mutate(natural, '„Lukas_t“', '„lukas_t“'), plan, 'Target username case changed');
  rejected(mutate(natural, '„lukas_t“', '„Lukas_t“'), plan, 'Source username case changed');
});

check('legacy pair grade is not an account-holder permission', () => {
  const f = accounts(), plan = f.plan('twitch');
  rejected(`${natural} Hinter beiden Konten steht dieselbe Person.`, plan, 'No explicit holder scope');
  delete f.target.values.relationEvaluation;
  f.target.values.attributionStatus = 'definite';
  rejected(`${natural} Beide Konten gehören eindeutig derselben Person.`, f.plan('twitch'), 'Legacy entity grade is not holder consent');
});

check('explicit definite/probable account-holder scope permits only that pair and grade', () => {
  const sameHolder = `${lead} ${link} Nach der dokumentierten Bewertung gehören beide Konten eindeutig derselben Person.`;
  const definite = accounts({ scope: 'accountHolder' }).plan('twitch');
  accepted(sameHolder, definite, 'Explicit definite holder assessment');
  const probable = accounts({ scope: 'accountHolder', status: 'probable' }).plan('twitch');
  accepted(mutate(sameHolder, 'eindeutig', 'mit hoher Wahrscheinlichkeit'), probable, 'Explicit probable holder assessment');
  rejected(sameHolder, probable, 'Probable upgraded to definite');
  rejected(sameHolder, accounts({ scope: 'accountHolder', status: 'existenceOnly' }).plan('twitch'), 'Existence-only upgraded to holder identity');
  rejected(`${sameHolder} Der Inhaber ist Lukas Test.`, definite, 'An account-pair assessment proves no civil identity');
});

check('the rule draft reflects newly explicit holder scope without changing historical text', () => {
  for (const status of ['definite', 'probable']) {
    const f = accounts({ scope: 'accountHolder', status }), plan = f.plan('twitch'), text = R.graphRuleDraft(plan);
    assert.match(text, /derselben Person|dieselbe Person|gleiche Person|gleicher (?:Person|Inhaber)/iu);
    assert.match(text, status === 'definite' ? /eindeutig/iu : /hoher Wahrscheinlichkeit/iu);
    compact(text, ['Knuddels-Konto „lukas_t“', 'Twitch-Konto „Lukas_t“'], 90);
    accepted(text, plan, `Scoped ${status} draft`);
    assert.equal(f.target.narrative, 'Bewusst verwendeter Text twitch.');
  }
});

check('uncertain or negated notes are never promoted to positive link observations', () => {
  for (const note of [
    'Der Knuddels Account ist möglicherweise auf dem Twitch Account verlinkt.',
    'Der Knuddels Account ist nicht auf dem Twitch Account verlinkt.',
    'Ob der Knuddels Account auf dem Twitch Account verlinkt ist, bleibt offen.',
  ]) {
    const f = accounts({ note }), plan = f.plan('twitch'), text = R.graphRuleDraft(plan);
    assert.equal(R.graphContract(plan).facts.filter(fact => fact.kind === 'accountLink').length, 0, note);
    assert(text.includes(note), 'Unclassified qualified statement remains exact, including uncertainty/negation');
    accepted(text, plan, 'Qualified note remains usable without forced positive link');
    rejected(natural, plan, 'Qualified note changed into positive observation');
  }
});

check('unsupported free-form statements stay attributed; real source limitations remain', () => {
  const note = 'Laut Profilangabe ist der Kontoinhaber verheiratet; dies wurde nicht unabhängig bestätigt.';
  const f = accounts({ note }), plan = f.plan('twitch'), text = R.graphRuleDraft(plan);
  assert(text.includes(note));
  assert.match(text, /Recherchehinweis|festgehalten|notiert|Angabe|Hinweis/iu);
  assert.doesNotMatch(text, /Freigegebene Bearbeiternotiz/iu);
  accepted(text, plan, 'Quoted source-qualified statement');
  rejected(mutate(text, note, 'Der Kontoinhaber ist verheiratet.'), plan, 'Profile claim promoted to independently established fact');
});

check('same-image social-profile narrative is compact and preserves display name and ID', () => {
  const source = module('facebook', 'facebook', { profileName: 'Lukas Test', profileId: '43454334' });
  const target = module('instagram', 'instagram', { username: '@lukas_t', displayName: 'Lukas Test', profileId: '532525' });
  connect(source, target, { basis: ['profileImage'] });
  const plan = fixture([source, target]).plan('instagram'), text = R.graphRuleDraft(plan);
  compact(text, ['Facebook-Profil „Lukas Test“', 'Instagram-Profil „@lukas_t“'], 80);
  assert.match(text, /532525/u); assert.match(text, /Lukas Test/u); assert.match(text, /@lukas_t/u);
  assert.match(text, /Profilbild/iu);
  accepted(text, plan, 'Facebook/Instagram rule draft');
  rejected(`${text} Die Benutzernamen stimmen überein.`, plan, 'An image match is not a username match');
  rejected(`${text} Zur Bestätigung wurde eine Gesichtserkennung durchgeführt.`, plan, 'No invented biometric method');
});

check('converging sources retain separate features and grades without duplicating target ID', () => {
  const source = module('facebook', 'facebook', { profileName: 'Ausgangsprofil QA' });
  const second = module('x', 'xProfile', { username: '@zweite_quelle' });
  const target = module('instagram', 'instagram', { username: '@ziel_qa', displayName: 'Ziel QA', profileId: '77553311' });
  connect(source, target, { basis: ['profileImage'], status: 'definite' });
  const extra = { id: 'second-source', sourceId: second.id, targetId: target.id, relationType: 'derived', includeInReport: true,
    relationBasis: [], customRelationBasis: ['Gleicher Projektverweis QA-17'],
    relationEvaluation: { version: 1, sourceId: second.id, targetId: target.id, status: 'probable' } };
  const plan = fixture([source, second, target], [extra]).plan('instagram'), text = R.graphRuleDraft(plan);
  assert.equal(text.split('77553311').length - 1, 1, 'Target account facts appear once');
  assert.match(text, /Ausgangsprofil QA/u); assert.match(text, /@zweite_quelle/u);
  assert.match(text, /übereinstimmenden Projektverweis QA-17/u);
  assert.match(text, /eindeutig/iu); assert.match(text, /hoher Wahrscheinlichkeit/iu);
  accepted(text, plan, 'Separate convergence assessments');
  rejected(mutate(text, 'übereinstimmenden Projektverweis QA-17', 'gleiche Wohnadresse'), plan, 'Invented custom-feature meaning');
});

check('internal/ancestor notes stay private and relation removal invalidates the pair projection', () => {
  const f = accounts();
  f.source.values.reportManualFacts = ['ANCESTOR-ONLY-QA'];
  const originalPlan = f.plan('twitch'), first = R.graphRuleDraft(originalPlan);
  assert.doesNotMatch(first, /PRIVATE-UNRELEASED-QA|ANCESTOR-ONLY-QA/u);
  const originalNarrative = f.target.narrative;
  f.target.values.derivedFromId = '';
  const removed = f.plan('twitch'), next = R.graphRuleDraft(removed);
  assert.notEqual(removed.inputFingerprint, originalPlan.inputFingerprint);
  assert.equal(removed.sectionRelations.length, 0);
  assert.doesNotMatch(next, /führte|anhand der übereinstimmenden Benutzernamen|derselben Person/iu);
  assert.equal(f.target.narrative, originalNarrative);
  assert.equal(f.target.values.reportManualFacts[0], 'Der Knuddels Account ist auf dem Twitch Account verlinkt', 'Removing an edge never destroys a released note');
});

check('shared display name explains Instagram to TikTok without repeating the finding', () => {
  const source = module('instagram', 'instagram', { username: '@lukas_t', displayName: 'Lukas Test' });
  const target = module('tiktok', 'tiktok', { username: '@lukas_foto_qa', displayName: 'Lukas Test', profileId: '84261001' });
  connect(source, target, { basis: ['displayName'], status: 'probable', scope: 'accountHolder' });
  const plan = fixture([source, target]).plan('tiktok'), text = R.graphRuleDraft(plan);
  compact(text, ['Instagram-Profil „@lukas_t“', 'TikTok-Profil „@lukas_foto_qa“'], 75);
  assert.match(text, /anhand des übereinstimmenden Anzeigenamens „Lukas Test“/u);
  assert.equal(text.split('Lukas Test').length - 1, 1);
  assert.equal(text.split('84261001').length - 1, 1);
  assert.match(text, /steht mit hoher Wahrscheinlichkeit dieselbe Person/u);
  accepted(text, plan, 'Compact display-name reason and probable account-holder conclusion');
});

check('the finding keeps username, display name, IDs, URL and contact facts with or without an edge', () => {
  for (const connected of [true, false]) {
    const f = accounts({ note: 'Im Profil wird Landschaftsfotografie als Interesse angegeben.' });
    Object.assign(f.target.values, {displayName:'Lukas Test', email:'qa@example.test', number:'+491234567890', url:'https://www.twitch.tv/Lukas_t', description:'Das Profil enthält eine öffentliche Kontaktangabe.'});
    if (!connected) f.target.values.derivedFromId = '';
    const plan = f.plan('twitch'), text = R.graphRuleDraft(plan);
    for (const value of ['Lukas_t', 'Lukas Test', '3213414', 'qa@example.test', '+491234567890', 'https://www.twitch.tv/Lukas_t', 'Das Profil enthält eine öffentliche Kontaktangabe.']) assert(text.includes(value), value);
    assert(text.includes('Im Profil wird Landschaftsfotografie als Interesse angegeben.'));
    accepted(text, plan, 'Full account finding is not reduced to its relationship');
    rejected(mutate(text, 'https://www.twitch.tv/Lukas_t', 'https://www.twitch.tv/Anders'), plan, 'Changed profile URL');
  }
});

check('nominal matching features and a bounded two-sentence discovery remain natural', () => {
  const f = accounts({scope:'accountHolder'}), plan = f.plan('twitch');
  const paragraph = 'Die Recherche begann mit dem Knuddels-Konto „lukas_t“ und folgte der Übereinstimmung der Benutzernamen zum Twitch-Konto „Lukas_t“, welches die Kennung „3213414“ aufweist. Das Twitch-Konto verlinkt das Knuddels-Konto. Aufgrund der dokumentierten Bewertung gehören beide Konten derselben Person.';
  accepted(paragraph, plan, 'Actual model nominal feature and bounded path');
  rejected(mutate(paragraph, 'Übereinstimmung der Benutzernamen', 'Übereinstimmung der Anzeigenamen'), plan, 'Nominal variant must preserve the type of matching feature');
  const source = module('instagram', 'instagram', {username:'@lukas_t',displayName:'Lukas Test'});
  const target = module('tiktok', 'tiktok', {username:'@lukas_foto_qa',displayName:'Lukas Test',profileId:'84261001'});
  connect(source,target,{basis:['displayName'],status:'probable',scope:'accountHolder'});
  const split = 'Die Recherche begann mit dem Instagram-Profil „@lukas_t“, dessen Anzeigename „Lukas Test“ lautet. Durch die Übereinstimmung des Anzeigenamens konnte das TikTok-Profil „@lukas_foto_qa“ mit der ID „84261001“ identifiziert werden. Beide Konten gehören mit hoher Wahrscheinlichkeit derselben Person.';
  accepted(split, fixture([source,target]).plan('tiktok'), 'Bounded adjacent discovery sentences');
  const imageSource = module('facebook', 'facebook', {profileName:'Lukas Test'});
  const imageTarget = module('instagram-image', 'instagram', {username:'@lukas_t',displayName:'Lukas Test',profileId:'532525'});
  connect(imageSource,imageTarget,{basis:['profileImage'],status:'definite'});
  const imagePlan = fixture([imageSource,imageTarget]).plan('instagram-image');
  const imageText = 'Die Recherche begann beim Facebook-Profil „Lukas Test“ und führte über die Übereinstimmung der Profilbilder zum Instagram-Profil „@lukas_t“. Dieses Instagram-Profil verwendet ebenfalls den Anzeigenamen „Lukas Test“ und weist die ID „532525“ auf. Die Verbindung zwischen beiden Konten wird als eindeutig bewertet.';
  accepted(imageText,imagePlan,'Observed model nominal image comparison');
  rejected(mutate(imageText,'Übereinstimmung der Profilbilder','Übereinstimmung der Anzeigenamen'),imagePlan,'Nominal phrase cannot change feature kind');
  rejected(mutate(imageText,'die Übereinstimmung der Profilbilder','die nicht vorhandene Übereinstimmung der Profilbilder'),imagePlan,'Nominal phrase cannot negate the feature');
  imageTarget.values.relationBasis = [];
  const removedFeaturePlan = fixture([imageSource,imageTarget]).plan('instagram-image');
  rejected(imageText,removedFeaturePlan,'Removed feature cannot survive as nominal form');
  rejected(R.graphRuleDraft(removedFeaturePlan) + ' Für dieses Konto ist keine positive Bewertung freigegeben.',removedFeaturePlan,'Internal grade-permission statement is not a research finding');
  rejected(R.graphRuleDraft(removedFeaturePlan) + ' Es besteht keine Bewertung bezüglich einer Personenidentität.',removedFeaturePlan,'Absence of internal assessment is not a new finding either');
  imageTarget.values.reportManualFacts = ['Es liegt keine abschließende Bewertung vor.'];
  const authoredLimit = fixture([imageSource,imageTarget]).plan('instagram-image');
  accepted(R.graphRuleDraft(authoredLimit),authoredLimit,'An actual authored limitation must still be preserved');
});

check('a joined link/conclusion is still checked as two independent facts', () => {
  const f = accounts({scope:'accountHolder'}), plan = f.plan('twitch');
  const combined = lead + ' Auf dem Twitch-Konto ist das Knuddels-Konto verlinkt, wodurch beide Konten eindeutig derselben Person gehören.';
  accepted(combined, plan, 'Actual model joined observation and explicit conclusion');
  rejected(combined, accounts().plan('twitch'), 'Link alone never grants the appended holder claim');
  rejected(combined, accounts({scope:'accountHolder',status:'probable'}).plan('twitch'), 'Joined sentence cannot upgrade probable to definite');
  accepted(lead + ' Dieses Twitch-Konto verlinkt direkt auf ein Knuddels-Konto. ' + relationship, accounts().plan('twitch'), 'Directed active link with articles');
});

check('the ordinary reportable finding is also a source for a documented hyperlink', () => {
  for (const description of ['Das Knuddels Konto ist auf dem Twitch Konto verlinkt.', 'Das Knuddels Konto ist möglicherweise auf dem Twitch Konto verlinkt.']) {
    const f = accounts({note:''}); f.target.values.description = description;
    const plan = f.plan('twitch'), text = R.graphRuleDraft(plan);
    accepted(text, plan, 'Structured Feststellung must satisfy its own contract');
    assert.equal(text.split(description).length - 1, 1, 'No duplication of field and observation');
    if (description.includes('möglicherweise')) rejected(text.replace('möglicherweise ',''),plan,'Structured uncertainty cannot disappear');
  }
});

check('shared e-mail is named once and the URL remains bound to its account', () => {
  const email = 'kontakt@beispiel.test';
  const url = 'https://quelle.test/fundstelle/konto';
  const source = module('email', 'email', { email });
  const account = module('paypal', 'genericAccount', { platform:'PayPal', username:'qa_konto', email, url,
    profileId:'QA-42', internalNotes:'PRIVATE-UNRELEASED-QA' });
  connect(source, account, { basis:['email'], status:'probable' });
  const f = fixture([source, account]);
  const plan = f.plan(account.id), text = R.graphRuleDraft(plan);
  accepted(text, plan, 'Own account details must pass the rule check');
  for (const value of [email, url, 'QA-42']) assert.equal(text.split(value).length - 1, 1, value);
  assert.match(text, /übereinstimmenden E-Mail-Adresse/u);
  assert.match(text, /hoher Wahrscheinlichkeit/u);
  assert.doesNotMatch(text, /PRIVATE-UNRELEASED-QA|derselben Person/u);
  rejected(text.replace(url, ''), plan, 'The URL is still a required finding');
  rejected(text + ' Die Fundstelle ist dokumentiert.', plan, 'The word filter still applies to prose');
  rejected(text + ` Die E-Mail-Adresse „${email}“ hat die Kennung „QA-42“.`, plan, 'Wrong-object attribution still fails');

  account.values.email = 'anderes.konto@beispiel.test';
  const different = f.plan(account.id), differentText = R.graphRuleDraft(different);
  accepted(differentText, different, 'Distinct e-mail addresses retain both values');
  assert.ok(differentText.includes(email) && differentText.includes(account.values.email));
  assert.doesNotMatch(differentText, /übereinstimmenden E-Mail-Adresse/u);
});

check('a transaction description is preserved without suggesting a further payment', () => {
  const description = 'Der Beleg nennt eine Zahlung von 20 Euro. Der Empfänger geht aus dem Beleg nicht hervor.';
  const entry = module('payment', 'transactionReference', { platform:'Testdienst', identifier:'QA-PAY-42',
    period:'25.11.2026', description });
  const plan = fixture([entry]).plan(entry.id), text = R.graphRuleDraft(plan);
  for (const value of [description, 'Testdienst', 'QA-PAY-42', '25.11.2026']) assert.ok(text.includes(value), value);
  accepted(text, plan, 'A payment explicitly stated on the card is a documented finding');
  rejected(text.replace('20 Euro', '900 Euro'), plan, 'The transaction detail may not change');
  rejected(text + ' Eine weitere Zahlung über 900 Euro wurde festgestellt.', plan, 'A second unsupported payment still fails');
});

const failed = [];
for (const { name, run } of checks) {
  try { run(); console.log(`PASS ${name}`); }
  catch (error) { failed.push(name); console.error(`FAIL ${name}\n${error.stack}`); }
}
assert.equal(failed.length, 0, `Graph prose regressions failed: ${failed.join('; ')}`);
console.log(`Natural graph prose: ${checks.length} synthetic quality, direction, scope, provenance and persistence-boundary scenarios: PASS`);
