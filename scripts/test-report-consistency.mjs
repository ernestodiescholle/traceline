// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Synthetic regressions for the report consistency pass (plan contract 6):
// endpoint collisions, quoted names, bundled finding values, pair-specific
// grade wording, released notes, bounded back-references, person claims,
// prompt data and editing hints. No app storage, model or user data is used.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readAppSource } from './app-source.mjs';

const context = vm.createContext({ console, TextEncoder });
for (const file of ['report-workspace.js', 'report-text.js', 'local-llm-provider.js', 'report-review.js']) {
  vm.runInContext(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), context);
}
const app = readAppSource();
vm.runInContext(app.slice(app.indexOf('const moduleTypes ='), app.indexOf('const moduleCategories =')), context);
vm.runInContext(app.slice(app.indexOf('const relationOptions ='), app.indexOf('const caseFields =')), context);
vm.runInContext(app.slice(app.indexOf('const accountReportConfig ='), app.indexOf('function accountHolderPair')), context);
const registry = vm.runInContext('moduleTypes', context), config = vm.runInContext('accountReportConfig', context);
const W = context.ReportWorkspace, R = context.ReportText, L = context.LocalLlmProvider, Review = context.ReportReview;
const options = {
  registry, relationRegistry: vm.runInContext('relationTypes', context), basisRegistry: vm.runInContext('relationOptions', context), rootId: 'case-information-root',
  factForModule(module) {
    const definition = registry[module.type], known = config[module.type];
    const platform = known?.[0] || (module.type === 'genericAccount' ? module.values.platform : '');
    return { label: definition.label, subject: definition.label, heading: definition.label, platform,
      subjectNoun: known?.[1] || (module.type === 'genericAccount' ? 'Konto' : ''), idLabel: known?.[2] || 'Kennung', style: 'standard',
      fields: definition.fields.filter(field => field.report !== false && !['note', 'notes', 'internalNotes', 'source', 'url', 'accessed'].includes(field.key))
        .map(field => ({ key: field.key, label: field.label, value: String(module.values[field.key] || '').trim() })).filter(field => field.value) };
  },
};
const m = (id, type, values = {}) => ({ id, type, values: { includeInReport: true, attributionStatus: 'existenceOnly', ...values },
  narrative: `Verwendeter Text ${id}.`, autoText: false, images: [], attachments: [] });
const link = (target, source, type = 'derived', basis = [], status = 'existenceOnly', extra = {}) => Object.assign(target.values, {
  derivedFromId: source.id, relationType: type, relationBasis: basis,
  relationEvaluation: { version: 1, sourceId: source.id, targetId: target.id, status, ...extra } });
const project = (modules, connections = [], providedInfo = '') => ({ id: 'consistency-qa', version: 6, case: { providedInfo }, modules, canvas: { connections, positions: {} } });
const plan = (p, id) => W.planReportSection(W.buildFactGraph(p, options), id);
const review = (text, p) => L.reviewOutput(text, p.targetObjects[0], { sourceText: R.graphRuleDraft(p), reportPlan: p });
function valid(text, p, label) {
  const facts = review(text, p);
  assert(facts.ok, `${label}: ${facts.errors.join(' | ')}\n${text}`);
  const prose = R.reviewGraphProse(text, p);
  assert(prose.ok, `${label} (Sprache): ${prose.errors.join(' | ')}\n${text}`);
}
function invalid(text, p, label) { assert(!review(text, p).ok, `${label} unexpectedly passed:\n${text}`); }
const checks = [];
const check = (name, run) => checks.push({ name, run });

check('short references keep the platform and the basis of each link unambiguous', () => {
  const account = m('a', 'genericAccount', { platform: 'Markt', username: 'test' });
  const web = m('w', 'urlEntity', { title: 'Kontakt', url: 'https://test.example/kontakt' });
  const profile = m('p', 'instagram', { username: 'test', displayName: 'Test Foto', url: 'https://test.example/p' });
  link(profile, account, 'derived', ['username']);
  const extra = { id: 'url', sourceId: 'w', targetId: 'p', relationType: 'linked', relationBasis: ['url'], includeInReport: true };
  const p = plan(project([account, web, profile], [extra]), 'p'), text = R.graphRuleDraft(p);
  valid(text, p, 'Profile and website');
  assert.equal(text.match(/Instagram-Profil/gu)?.length, 1);
  assert(text.includes('Das Profil trägt den Anzeigenamen „Test Foto“. Die Profiladresse lautet „https://test.example/p“.'));
  assert(text.includes('Identische oder verknüpfte URLs verbinden die Webseite „Kontakt“ mit dem Profil.'));
  invalid(text.replace('Identische oder verknüpfte', 'Identische'), p, 'Unproven URL equality');
  invalid(text.replace('mit dem Profil.', 'mit dem Konto.'), p, 'Incorrect short reference');
  const channel = m('c', 'youtube', { username: 'test', url: 'https://test.example/c' });
  link(channel, web);
  const c = plan(project([web, channel]), 'c'), draft = R.graphRuleDraft(c);
  valid(draft, c, 'Channel URL');
  assert(draft.includes('Die Kanaladresse lautet „https://test.example/c“.'));
});

check('payment links keep both endpoints and the documented basis', () => {
  const post = m('x', 'contentEntry', { title: 'Angebot' });
  const tx = m('y', 'transactionReference', { identifier: 'A-12', period: '03.12.2026' });
  link(tx, post, 'linked', ['payment'], 'unresolved');
  const p = plan(project([post, tx]), 'y'), text = R.graphRuleDraft(p);
  valid(text, p, 'Payment');
  assert(text.includes('Eine dokumentierte Zahlung verbindet den Beitrag „Angebot“ mit der Transaktionsreferenz „A-12“.'));
  invalid(text.replace('Eine dokumentierte Zahlung', 'Eine Vermutung'), p, 'Payment lost');
});

check('direct research leads preserve direction and distinguish a comparison from equality', () => {
  const a = m('a', 'instagram', { username: 'sued', displayName: 'Hafen' });
  const b = m('b', 'tiktok', { username: 'sued', displayName: 'Hafen' });
  const read = basis => {
    link(b, a, 'derived', [basis]);
    const p = plan(project([a, b]), 'b'), text = R.graphRuleDraft(p);
    valid(text, p, basis);
    return text;
  };
  assert(read('username').startsWith('Der übereinstimmende Benutzername führte vom Instagram-Profil „sued“ zum TikTok-Konto „sued“.'));
  b.values.username = 'nord';
  const compared = read('username');
  assert(compared.includes('Vergleichs der Benutzernamen'));
  assert.doesNotMatch(compared, /übereinstimmend/u);
  const names = read('displayName');
  assert(names.startsWith('Vom Instagram-Profil „sued“ führte der übereinstimmende Anzeigename „Hafen“ zum TikTok-Konto „nord“.'));
  assert.equal(names.split('„Hafen“').length, 2);
  b.values.displayName = 'Park';
  assert.doesNotMatch(read('displayName'), /übereinstimmend/u);
});

check('a definite secondary edge does not override a probable primary edge', () => {
  const a = m('a', 'instagram', { username: 'alpha' });
  const b = m('b', 'facebook', { profileName: 'Beta' });
  const target = m('t', 'urlEntity', { title: 'Kontakt', url: 'https://test.example' });
  link(target, a, 'mentions', ['url'], 'probable');
  const extra = { id: 'other', sourceId: 'b', targetId: 't', relationType: 'derived', relationBasis: ['url'],
    includeInReport: true, relationEvaluation: { version: 1, sourceId: 'b', targetId: 't', status: 'definite' } };
  const p = plan(project([a,b,target],[extra]), 't'), text = R.graphRuleDraft(p);
  assert(text.includes('eindeutig') && text.includes('mit hoher Wahrscheinlichkeit'));
  const checkText = (value, current) => {
    const result = R.reviewGraphContract(value, p);
    const input = { modules: [{...target, narrative:value, values:{...target.values, attributionStatus:'probable'}}],
      paragraphs: [{ moduleIds:['t'], text:value, status:'probable' }],
      graphReviewResults: [{moduleId:'t', text:value, current, ok:result.ok, exactGrades:result.exactGrades}] };
    return Review.build(input).issues.filter(issue => issue.code.endsWith('assessment-overstatement')).length;
  };
  assert.equal(checkText(text,true), 0);
  assert.equal(checkText(text,false), 2);
  assert.equal(checkText(text.replace('mit hoher Wahrscheinlichkeit','eindeutig'),true), 2);
  assert.equal(checkText(text + ' Die Identität ist eindeutig.',true), 2);
});

check('identical usernames on two platforms yield a checked draft and keep direction', () => {
  for (const status of ['definite', 'probable']) {
    const a = m('a', 'instagram', { username: 'probe' }), b = m('b', 'tiktok', { username: 'probe', profileId: '555' });
    link(b, a, 'derived', ['username'], status, { scope: 'accountHolder' });
    const p = plan(project([a, b]), 'b'), text = R.graphRuleDraft(p);
    valid(text, p, 'Identical username ' + status);
    assert.match(text, status === 'definite' ? /Hinter beiden Konten steht eindeutig dieselbe Person\./u : /Hinter beiden Konten steht mit hoher Wahrscheinlichkeit dieselbe Person\./u);
    invalid(text.replace('Ausgehend vom Instagram-Profil „probe“ führte die Recherche anhand der übereinstimmenden Benutzernamen zum TikTok-Konto „probe“.',
      'Ausgehend vom TikTok-Konto „probe“ führte die Recherche anhand der übereinstimmenden Benutzernamen zum Instagram-Profil „probe“.'), p, 'Reversed identical-value path');
  }
});

check('an e-mail prefix equal to the username and names with initials do not break the draft', () => {
  const mail = m('mail', 'email', { email: 'probe.person@example.test' }), user = m('user', 'usernameEntity', { username: 'probe.person' });
  const fb = m('fb', 'facebook', { profileName: 'P. Person', profileId: '100200' }), tt = m('tt', 'tiktok', { username: 'probe.person', profileId: '555' });
  link(user, mail, 'derived', ['email']); link(fb, user, 'derived', ['username']);
  link(tt, fb, 'derived', ['username', 'profileImage'], 'definite', { scope: 'accountHolder' });
  const p = project([mail, user, fb, tt]);
  for (const id of ['user', 'fb', 'tt']) valid(R.graphRuleDraft(plan(p, id)), plan(p, id), 'Chain section ' + id);
  const userPlan = plan(p, 'user');
  invalid('Ausgehend vom Benutzernamen „probe.person“ führte die Recherche anhand der verknüpften E-Mail-Adressen zur E-Mail-Adresse „probe.person@example.test“.', userPlan, 'Reversed nested-value path');
  assert.deepEqual([...R.splitSentences('Das Profil „M. Probe“ ist bekannt. Die ID lautet „1“.')], ['Das Profil „M. Probe“ ist bekannt.', 'Die ID lautet „1“.']);
  const person = m('person', 'person', { name: 'Max Probe' }), profile = m('profile', 'facebook', { profileName: 'M. Probe', profileId: '1001' });
  link(profile, person, 'derived', ['displayName'], 'probable');
  const personPlan = plan(project([person, profile]), 'profile');
  valid(R.graphRuleDraft(personPlan), personPlan, 'Quoted initials');
});

check('belongsTo to an account is not a personal ownership claim', () => {
  const mail = m('mail', 'email', { email: 'probe@example.test' }), fb = m('fb', 'facebook', { profileName: 'Max Probe', profileId: '1001' });
  link(fb, mail, 'belongsTo');
  const p = plan(project([mail, fb]), 'fb'), text = R.graphRuleDraft(p);
  assert.match(text, /Die E-Mail-Adresse „probe@example\.test“ gehört zum Facebook-Profil „Max Probe“\./u);
  valid(text, p, 'Object membership');
  invalid(text + ' Das Facebook-Profil gehört der Person „Max Probe“.', p, 'Added personal owner');
});

check('a direct person relation is formulated in both directions, never for other types', () => {
  const person = m('person', 'person', { name: 'Max Probe' }), fb = m('fb', 'facebook', { profileName: 'Probe Max', profileId: '1001' });
  link(person, fb, 'assignedTo', ['displayName'], 'probable');
  const p = plan(project([fb, person]), 'person'), text = R.graphRuleDraft(p);
  assert(p.sectionRelations[0].identityAllowed);
  assert.match(text, /Das Facebook-Profil „Probe Max“ ist mit hoher Wahrscheinlichkeit der Person „Max Probe“ zugeordnet\./u);
  assert.equal(text.split('Wahrscheinlichkeit').length - 1, 1, 'Grade stated once, inside the relation');
  valid(text, p, 'Account to person');
  invalid(text.replace('mit hoher Wahrscheinlichkeit der Person', 'eindeutig der Person'), p, 'Strengthened person grade');
  person.values.relationType = 'uses';
  assert(!plan(project([fb, person]), 'person').sectionRelations[0].identityAllowed, 'Account "uses" person is no person approval');
  assert.equal(W.personRelation({ kind: 'caseRoot' }, { kind: 'person' }, 'derived'), false);
  person.values.relationType = 'belongsTo'; person.values.relationEvaluation.status = 'definite';
  const belongs = plan(project([fb, person]), 'person'), belongsText = R.graphRuleDraft(belongs);
  assert.match(belongsText, /Das Facebook-Profil „Probe Max“ gehört eindeutig zur Person „Max Probe“\./u);
  valid(belongsText, belongs, 'Graded belongsTo person');
  person.values.relationEvaluation.status = 'existenceOnly';
  const ungraded = plan(project([fb, person]), 'person');
  invalid(R.graphRuleDraft(ungraded), ungraded, 'Ungraded person relation');
  assert([...R.graphInputHints(ungraded)].some(hint => hint.code === 'PERSON_RELATION_UNGRADED'));
});

check('research path first, finding values in one sentence, each value once', () => {
  const fb = m('fb', 'facebook', { profileName: 'Probe' }), wa = m('wa', 'genericAccount', { platform: 'WhatsApp', username: 'probe_wa', displayName: 'Probe Person', profileId: '12424', number: '+49123' });
  const web = m('web', 'urlEntity', { title: 'Probeseite', url: 'www.probe.test', publisher: 'Probe Person' });
  link(web, fb, 'derived', [], 'definite', {}); web.values.customRelationBasis = ['Identisches Impressum'];
  const p = project([fb, web, wa], [{ id: 'mention', sourceId: 'wa', targetId: 'web', relationType: 'mentions', relationBasis: ['url'], includeInReport: true,
    relationEvaluation: { version: 1, sourceId: 'wa', targetId: 'web', status: 'definite' } }]);
  const webPlan = plan(p, 'web'), text = R.graphRuleDraft(webPlan);
  assert(text.indexOf('führte die Recherche') < text.indexOf('erwähnt'), 'Research path before mention');
  assert(text.indexOf('erreichbar') < text.indexOf('erwähnt'), 'Finding follows its own path');
  // One grade sentence per pair (decision 17.11.2026): both ends named, a connection, not an assignment.
  assert.match(text, /Zwischen dem Facebook-Profil und der Webseite besteht damit eindeutig ein Zusammenhang\. Die Webseite ist unter/u);
  assert.match(text, /Zwischen dem WhatsApp-Konto und der Webseite besteht aufgrund der identischen oder verknüpften URLs eindeutig ein Zusammenhang\./u);
  assert.doesNotMatch(text, /zuordnen|Beide weisen identische|Der Abgleich ergab|wird als eindeutig bewertet|Als Betreiber oder Herausgeber wird/u);
  valid(text, webPlan, 'Website section');
  const target = m('target', 'genericAccount', { platform: 'WhatsApp', username: 'probe_wa2', displayName: 'Probe Person', profileId: '12424', number: '+49123' });
  const tt = m('tt', 'tiktok', { username: '@probe' }); link(target, tt, 'published');
  const targetPlan = plan(project([tt, target]), 'target'), bundle = R.graphRuleDraft(targetPlan);
  assert.match(bundle, /Für das WhatsApp-Konto sind der Anzeigename „Probe Person“, die Kennung „12424“ und die Rufnummer „\+49123“ angegeben\./u);
  assert.doesNotMatch(bundle, /Als Anzeigename|Dem Konto ist|Als Rufnummer/u);
  for (const value of ['Probe Person', '12424', '+49123']) assert.equal(bundle.split(value).length - 1, 1, value);
  valid(bundle, targetPlan, 'Bundled values');
  const mail = m('mail', 'email', { email: 'probe@example.test' }); link(mail, { id: 'case-information-root' });
  assert.doesNotMatch(R.graphRuleDraft(plan(project([mail]), 'mail')), /Als E-Mail-Adresse ist/u, 'Introduced e-mail is not presented twice');
});

check('grade wording follows the pair: case information, holder pair, connection', () => {
  const tt = m('tt', 'tiktok', { username: '@probe', displayName: 'Probe' });
  link(tt, { id: 'case-information-root' }, 'derived', ['displayName'], 'definite');
  const rootPlan = plan(project([tt], [], 'Probe Muster'), 'tt'), rootText = R.graphRuleDraft(rootPlan);
  assert.match(rootText, /anhand des übereinstimmenden Anzeigenamens/u);
  assert.match(rootText, /Zwischen den Ausgangsinformationen und dem TikTok-(?:Konto|Profil) besteht damit eindeutig ein Zusammenhang\./u);
  valid(rootText, rootPlan, 'Root grade');
  invalid(rootText + ' Das Konto gehört eindeutig der gesuchten Person.', rootPlan, 'Root grade is no person identity');
  const web = m('web', 'urlEntity', { title: 'Probeseite', url: 'www.probe.test' }), tw = m('tw', 'genericAccount', { platform: 'Twitch', username: 'probe_tw' });
  link(tw, web, 'published', ['url'], 'probable');
  const pubPlan = plan(project([web, tw]), 'tw'), pubText = R.graphRuleDraft(pubPlan);
  assert.match(pubText, /Zwischen der Webseite und dem Twitch-Konto besteht aufgrund der identischen oder verknüpften URLs mit hoher Wahrscheinlichkeit ein Zusammenhang\./u);
  valid(pubText, pubPlan, 'Connection grade');
  invalid(pubText.replace('mit hoher Wahrscheinlichkeit', 'eindeutig'), pubPlan, 'Strengthened connection grade');
  invalid(pubText.replace('Zwischen der Webseite und dem Twitch-Konto besteht', 'Zwischen der Webseite und einem anderen Konto besteht'), pubPlan, 'Grade moved away from the pair');
  tw.values.relationEvaluation.status = 'existenceOnly';
  const ungraded = plan(project([web, tw]), 'tw');
  assert.match(R.graphRuleDraft(ungraded), /Die Verbindung beruht auf identischen oder verknüpften URLs\./u);
  valid(R.graphRuleDraft(ungraded), ungraded, 'Ungraded basis');
  invalid(pubText + ' Hinter beiden steht dieselbe Person.', pubPlan, 'Connection grade is no holder claim');
});

check('a value quoted from the owner\'s own documented text is no wrong assignment (Härtetest Nordlicht)', () => {
  const pay = m('pay', 'genericAccount', { platform: 'Zahlungsregister Test', accountCategory: 'Zahlungsdienst', username: 'abwicklung_nord', profileId: 'P-4710', displayName: 'Empfängerkonto P-4710' });
  const holder = m('holder', 'person', { name: 'Jona Musterhain' });
  link(holder, pay, 'derived', [], 'existenceOnly'); holder.values.customRelationBasis = ['Inhaberauskunft für P-4710'];
  let p = plan(project([pay, holder]), 'holder');
  const facts = text => review(text, p);
  const quoted = 'Das Zahlungsregister Test-Konto „abwicklung_nord“ führte zur Person „Jona Musterhain“, wobei als Name „Jona Musterhain“ angegeben ist und der Vergleichshinweis „Inhaberauskunft für P-4710“ festgehalten wurde.';
  assert.ok(!(facts(quoted).errors || []).some(error => /P-4710 gehört zu/u.test(error)), 'quoted analyst feature');
  // Still caught: the bare identifier stated as the person's own value.
  const bare = 'Ausgehend vom Zahlungsregister Test-Konto „abwicklung_nord“ führte die Recherche zur Person „Jona Musterhain“ mit der Kennung P-4710.';
  assert.ok((facts(bare).errors || []).some(error => /P-4710 gehört zu/u.test(error)), 'bare identifier on the person');
  // A note whose own text names the identifiers may repeat them.
  const profile = m('profile', 'genericAccount', { platform: 'Marktplatz Nord', username: 'nordlicht_karten_info', profileId: '8031742' });
  const note = m('note', 'freeText', { heading: 'Grenzen der Zuordnung', text: 'Die Referenz NT-7712 verbindet die Chatkopie mit der Buchung an P-4710. Zum gleichnamigen Profil 8031742 ist keine Verbindung belegt.' });
  link(note, profile, 'derived', [], 'existenceOnly');
  p = plan(project([pay, profile, note], [{ id: 'x-pay-note', sourceId: 'pay', targetId: 'note', relationType: 'derived', relationBasis: [], includeInReport: true }]), 'note');
  const noteText = 'Ausgehend vom Marktplatz Nord-Konto „nordlicht_karten_info“ führte die Recherche zur Notiz. Die Notiz hält fest, dass die Referenz NT-7712 die Chatkopie mit der Buchung an P-4710 verbindet und zum gleichnamigen Profil 8031742 keine Verbindung belegt ist.';
  assert.ok(!(review(noteText, p).errors || []).some(error => /gehört zu .*nicht zu Notiz/u.test(error)), 'note repeats its own identifiers');
});

check('own comparisons read naturally; complete "Beide" sentences stay verbatim', () => {
  const draft = custom => {
    const a = m('a', 'instagram', { username: 'probe_a' }), b = m('b', 'tiktok', { username: 'probe_b' });
    link(b, a, 'derived', [], 'probable'); b.values.customRelationBasis = [custom];
    const p = plan(project([a, b]), 'b'); return { p, text: R.graphRuleDraft(p) };
  };
  let f = draft('Gleiche Freunde');
  assert.match(f.text, /Beide weisen übereinstimmende Freunde auf\./u); valid(f.text, f.p, 'Plural comparison');
  // Härtetest Nordlicht: weak masculine noun in the accusative.
  f = draft('Übereinstimmender Anzeigename');
  assert.match(f.text, /Beide weisen einen übereinstimmenden Anzeigenamen auf\./u); valid(f.text, f.p, 'Accusative of a weak noun');
  f = draft('Beide nennen denselben Verein');
  assert.match(f.text, /Beide nennen denselben Verein\./u); assert.doesNotMatch(f.text, /Vergleichshinweis/u);
  valid(f.text, f.p, 'Verbatim statement');
  invalid(f.text.replace('denselben Verein', 'denselben Arbeitgeber'), f.p, 'Changed statement');
  for (const value of ['Beide gehören derselben Person', 'Beide nennen vermutlich denselben Verein']) {
    const q = draft(value);
    assert(q.text.includes('„' + value + '“'), 'Personal or uncertain statement stays a quoted hint: ' + value);
  }
});

check('released notes are woven in verbatim, without a hint frame', () => {
  const web = m('web', 'urlEntity', { title: 'Probeseite', url: 'www.probe.test' }), tw = m('tw', 'genericAccount', { platform: 'Twitch', username: 'probe_tw' });
  link(tw, web, 'published'); tw.values.reportManualFacts = ['Zuletzt war der Kanal am 27.09.2026 live'];
  const p = plan(project([web, tw]), 'tw'), text = R.graphRuleDraft(p);
  assert.match(text, /Zuletzt war der Kanal am 27\.09\.2026 live\./u);
  assert.doesNotMatch(text, /Recherchehinweis|festgehalten|„Zuletzt/u);
  valid(text, p, 'Verbatim note');
  invalid(text.replace('27.09.2026', '28.09.2026'), p, 'Changed note date');
  valid(text.replace('Zuletzt war der Kanal am 27.09.2026 live.', 'Als Recherchehinweis wurde festgehalten: „Zuletzt war der Kanal am 27.09.2026 live.“'), p, 'Previously accepted framed note');
});

check('unambiguous short references pass, misplaced values are attributed', () => {
  const tt = m('tt', 'tiktok', { username: '@probe' }), wa = m('wa', 'genericAccount', { platform: 'WhatsApp', username: 'probe_wa', profileId: '12424', number: '+49123' });
  link(wa, tt, 'published');
  const p = plan(project([tt, wa]), 'wa');
  valid('Auf dem TikTok-Konto „@probe“ wurde das WhatsApp-Konto „probe_wa“ veröffentlicht. Für dieses Konto sind die Kennung „12424“ und die Rufnummer „+49123“ angegeben.', p, 'Ambiguous generic noun keeps target default');
  invalid('Auf dem TikTok-Konto „@probe“ wurde das WhatsApp-Konto „probe_wa“ veröffentlicht. Für das WhatsApp-Konto ist die Kennung „12424“ angegeben. Das TikTok-Konto nennt dazu die Rufnummer „+49123“.', p, 'Value moved to source by short reference');
  const fb = m('fb', 'facebook', { profileName: 'Probe' }), web = m('web', 'urlEntity', { title: 'Probeseite', url: 'www.probe.test' }), wa2 = m('wa2', 'genericAccount', { platform: 'WhatsApp', username: 'probe_wa' });
  link(web, fb, 'derived', ['displayName']);
  const webPlan = plan(project([fb, web, wa2], [{ id: 'mention', sourceId: 'wa2', targetId: 'web', relationType: 'mentions', includeInReport: true }]), 'web');
  valid('Ausgehend vom Facebook-Profil „Probe“ führte die Recherche anhand der übereinstimmenden Anzeigenamen zur Webseite „Probeseite“, die unter „www.probe.test“ erreichbar ist. Die Webseite wird außerdem auf dem WhatsApp-Konto „probe_wa“ erwähnt.', webPlan, 'Back-reference to the website');
  invalid('Ausgehend vom Facebook-Profil „Probe“ führte die Recherche anhand der übereinstimmenden Anzeigenamen zur Webseite „Probeseite“, die unter „www.probe.test“ erreichbar ist. Die Webseite erwähnt das WhatsApp-Konto „probe_wa“.', webPlan, 'Reversed mention through back-reference');
  invalid('Die Webseite wird auf dem WhatsApp-Konto „probe_wa“ erwähnt. Ausgehend vom Facebook-Profil „Probe“ führte die Recherche anhand der übereinstimmenden Anzeigenamen zur Webseite „Probeseite“, die unter „www.probe.test“ erreichbar ist.', webPlan, 'Short reference before full introduction');
});

check('hedged person, owner and operator claims without approval are rejected', () => {
  const fb = m('fb', 'facebook', { profileName: 'Probe', profileId: '1001' }); link(fb, { id: 'case-information-root' }, 'derived', ['displayName']);
  const fbPlan = plan(project([fb], [], 'Probe'), 'fb'), fbText = R.graphRuleDraft(fbPlan);
  invalid(fbText + ' Es dürfte sich um das Profil der gesuchten Person handeln.', fbPlan, 'Hedged target person');
  invalid(fbText + ' Das Profil gehört vermutlich der Zielperson.', fbPlan, 'Target person');
  const web = m('web', 'urlEntity', { title: 'Probeseite', url: 'www.probe.test', publisher: 'Max Probe' }); link(web, fb, 'derived', ['displayName']);
  const webPlan = plan(project([fb, web]), 'web'), webText = R.graphRuleDraft(webPlan);
  valid(webText, webPlan, 'Operator named by the website');
  invalid(webText + ' Inhaber der Webseite ist die Person „Max Probe“.', webPlan, 'Owner claim');
  const a = m('a', 'tiktok', { username: '@probe' }), b = m('b', 'genericAccount', { platform: 'WhatsApp', username: 'probe_wa' }); link(b, a, 'published');
  const pairPlan = plan(project([a, b]), 'b'), pairText = R.graphRuleDraft(pairPlan);
  invalid(pairText + ' Es ist davon auszugehen, dass beide Konten von einer Person genutzt werden.', pairPlan, 'Hedged same-holder claim');
});

check('a documented value quoted a third time is an editorial finding', () => {
  const a = m('a', 'genericAccount', { platform: 'ForumQA', username: 'alpha_qa' }), u = m('u', 'usernameEntity', { username: 'kennung_qa' }); link(u, a, 'uses');
  const p = plan(project([a, u]), 'u');
  const repeated = 'Auf dem ForumQA-Konto „alpha_qa“ wird der Benutzername „kennung_qa“ verwendet; als Benutzername ist „kennung_qa“ bekannt. Der Benutzername „kennung_qa“ wurde auf dem ForumQA-Konto „alpha_qa“ festgestellt.';
  assert(!R.reviewGraphProse(repeated, p).ok);
  assert(R.reviewGraphProse(R.graphRuleDraft(p), p).ok);
});

check('model data omits empty blocks and form labels; correction names the sentence', () => {
  const tt = m('tt', 'tiktok', { username: '@probe' }), wa = m('wa', 'genericAccount', { platform: 'WhatsApp', username: 'probe_wa', profileId: '12424', number: '+49123' });
  link(wa, tt, 'published');
  const p = plan(project([tt, wa]), 'wa'), sourceText = R.graphRuleDraft(p);
  let prompt = L.buildMessages(p.targetObjects[0], { reportPlan: p, sourceText, instruction: 'Flüssig formulieren.' }).userPrompt;
  assert.doesNotMatch(prompt, /WÖRTLICHE BEARBEITERANGABEN|BEOBACHTETE KONTOVERLINKUNGEN|WORTGLEICHE SÄTZE|Konto- oder Profil-ID|Plattform \/ Dienst/u);
  assert.match(prompt, /"feld":"Kennung","wert":"12424"/u);
  wa.values.reportManualFacts = ['Das Konto war zuletzt am 27.09.2026 aktiv'];
  const notePlan = plan(project([tt, wa]), 'wa');
  prompt = L.buildMessages(notePlan.targetObjects[0], { reportPlan: notePlan, sourceText: R.graphRuleDraft(notePlan), instruction: 'Flüssig formulieren.' }).userPrompt;
  assert.match(prompt, /WORTGLEICHE SÄTZE[^\n]*\n\["Das Konto war zuletzt am 27\.09\.2026 aktiv\."\]/u);
  const rejected = L.reviewOutput(sourceText + ' Dieses Konto ist auf WhatsApp registriert.', p.targetObjects[0], { reportPlan: p, sourceText });
  const feedback = L.correctionFeedback(rejected);
  assert(!rejected.ok && feedback.some(item => item.startsWith('Beanstandeter Satz: ') && item.includes('registriert')));
  assert.deepEqual([...L.correctionFeedback({ ok: true, errors: [] }, { ok: false, errors: ['Stil'] })], ['Stil']);
});

check('editing hints name silent drops, unclear free text, unusual direction and case-info mismatches', () => {
  const codes = (p, id) => [...R.graphInputHints(plan(p, id)).map(hint => hint.code)];
  const tt = m('tt', 'tiktok', { username: '@probe', displayName: 'Probe-X' });
  link(tt, { id: 'case-information-root' }, 'derived', ['displayName'], 'definite');
  const wa = m('wa', 'genericAccount', { platform: 'WhatsApp', username: 'probe_wa' }); link(wa, tt, 'published', ['other'], 'definite');
  const ig = m('ig', 'instagram', { username: 'probe_ig' }); link(ig, tt, 'derived', [], 'probable'); ig.values.customRelationBasis = ['Link in Bio'];
  const x = m('x', 'xProfile', { username: 'probe_x' }); link(x, tt, 'derived', [], 'probable'); x.values.customRelationBasis = ['Profilbild zeigt dieselbe Person'];
  const mail = m('mail', 'email', { email: 'probe@example.test' }), fb = m('fb', 'facebook', { profileName: 'Probe' }); link(fb, mail, 'published');
  const clean = m('clean', 'genericAccount', { platform: 'Twitch', username: 'probe_tw' }); link(clean, tt, 'published', ['username'], 'definite');
  const p = project([tt, wa, ig, x, mail, fb, clean], [], 'Probe Muster');
  const before = JSON.stringify(p);
  assert(codes(p, 'tt').includes('ROOT_VALUE_NOT_IN_INFO'));
  assert(codes(p, 'wa').includes('GRADE_WITHOUT_FEATURE'));
  assert(codes(p, 'ig').includes('CUSTOM_QUOTED'));
  assert(codes(p, 'x').includes('CUSTOM_PERSON_CLAIM'));
  assert(codes(p, 'fb').includes('DIRECTION_UNUSUAL'));
  assert.deepEqual(codes(p, 'clean'), ['DIFFERENT_VALUES']);
  const matching = m('matching', 'genericAccount', {platform:'Twitch',username:'@probe'});
  link(matching,tt,'published',['username'],'definite');
  assert.deepEqual(codes(project([tt,matching]),'matching'), []);
  const other = m('other', 'genericAccount', { platform: 'Discord', username: 'probe_dc' }); link(other, tt, 'published', ['other']);
  assert.deepEqual(codes(project([tt, other]), 'other'), ['OTHER_WITHOUT_TEXT']);
  assert.equal(JSON.stringify(p), before, 'Hints never change case data');
  const hint = R.graphInputHints(plan(p, 'wa'))[0];
  const result = Review.build({ caseData: { caseNumber: '1' }, modules: p.modules.map(module => ({ ...module, complete: true })), inputHints: [{ ...hint, moduleId: 'wa' }] });
  assert(result.issues.some(issue => issue.code === 'input-grade-without-feature' && issue.level === 'warning' && issue.moduleIds[0] === 'wa'));
});

check('every relation type, grade and scope yields a checked draft or a visible hint', () => {
  const kinds = { fb: () => m('fb', 'facebook', { profileName: 'Max', profileId: '1' }), tt: () => m('tt', 'tiktok', { username: '@max' }),
    web: () => m('web', 'urlEntity', { title: 'Seite', url: 'https://s.test' }), person: () => m('person', 'person', { name: 'Max P' }),
    mail: () => m('mail', 'email', { email: 'm@t.test' }), org: () => m('org', 'organization', { organization: 'Org' }) };
  const types = vm.runInContext('relationTypes', context).map(type => type.key);
  let combinations = 0, silent = [];
  for (const [a, b] of [['fb', 'tt'], ['tt', 'fb'], ['web', 'tt'], ['fb', 'web'], ['person', 'fb'], ['fb', 'person'], ['mail', 'fb'], ['fb', 'org']]) {
    for (const type of types) for (const status of ['probable', 'definite', 'existenceOnly']) for (const scope of [undefined, 'accountHolder']) for (const basis of [['username'], ['url', 'profileImage']]) {
      const source = kinds[a](), target = kinds[b]();
      link(target, source, type, basis, status, scope ? { scope } : {});
      const p = plan(project([source, target]), target.id), text = R.graphRuleDraft(p);
      combinations++;
      assert.doesNotMatch(text, /Dieser Zusammenhang|wird als (?:eindeutig|sehr wahrscheinlich) bewertet|Der Abgleich ergab/u, 'No separate verdict line');
      if (!(review(text, p).ok && R.reviewGraphProse(text, p).ok) && !R.graphInputHints(p).length) silent.push(`${a}->${b} ${type} ${status} ${scope || ''}`);
    }
  }
  assert.equal(combinations, 1248);
  assert.deepEqual(silent, [], 'Rejected drafts need a visible hint');
});

const failures = [];
for (const { name, run } of checks) {
  try { run(); console.log('PASS ' + name); }
  catch (error) { failures.push(name); console.error('FAIL ' + name + '\n' + (error.stack || error)); }
}
console.log(`Report consistency: ${checks.length - failures.length}/${checks.length} checks passed.`);
assert.equal(failures.length, 0, failures.join('; '));
