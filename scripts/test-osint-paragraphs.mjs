// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// OSINT paragraphs (Konzept "Berichte vereinfachen", Schritt 1): a finding with
// several documented paths is introduced once, every path stays recognisable
// and keeps its own features and grade. Direction, origin, grades and manual
// texts are guarded. Synthetic data only.
import assert from 'node:assert/strict';
import { loadReport } from './text-quality/osint-harness.mjs';

const { W, R, L, options, module, project, plan, primary, extra } = loadReport();
const sentencesWith = (text, needle) => R.splitSentences(text).filter(sentence => sentence.includes(needle));

// 1. Several paths: one introduction, plain paths bundled but separately named.
{
  const a = module('a', 'facebook', { username: 'a.one' }), b = module('b', 'instagram', { username: 'b_two' }), c = module('c', 'tiktok', { username: 'c3' });
  const t = module('t', 'urlEntity', { url: 'https://ziel.example' });
  primary(a, t, { basis: ['url'], status: 'definite' });
  const text = R.graphRuleDraft(plan(project([a, b, c, t], [extra('x1', b, t), extra('x2', c, t)]), 't'));
  assert.equal(sentencesWith(text, 'https://ziel.example').length, 1, 'the finding is introduced once');
  assert.match(text, /Weitere dokumentierte Recherchewege führten ausgehend vom Instagram-Profil „b_two“ sowie ausgehend vom TikTok-Profil „c3“ ebenfalls zur Webseite\./);
  assert.doesNotMatch(text, /Ausgehend von [^.]* und [^.]* führte/u, 'never told as one joint approach');
  // The grade of the primary path is not carried over to the bundled paths.
  assert.ok(sentencesWith(text, 'eindeutig').every(sentence => sentence.includes('Facebook-Profil') && !/Instagram|TikTok/.test(sentence)));
}

// 2. A path with feature or grade keeps its own sentence and its own grade.
{
  const a = module('a', 'facebook', { username: 'a.one' }), b = module('b', 'instagram', { username: 'b_two' }), c = module('c', 'tiktok', { username: 'c3' });
  const t = module('t', 'urlEntity', { url: 'https://ziel.example' });
  primary(a, t, { basis: ['url'], status: 'definite' });
  const text = R.graphRuleDraft(plan(project([a, b, c, t], [extra('x1', b, t), extra('x2', c, t, { basis: ['username'], status: 'probable' })]), 't'));
  assert.match(text, /Auch über das Instagram-Profil „b_two“ wurde die Webseite ermittelt\./, 'a single plain path');
  assert.match(text, /Ein weiterer dokumentierter Rechercheweg führte ausgehend vom TikTok-Profil „c3“ anhand der übereinstimmenden Benutzernamen ebenfalls zur Webseite\./);
  const tiktokGrade = sentencesWith(text, 'TikTok').filter(sentence => /Wahrscheinlichkeit|eindeutig/.test(sentence));
  assert.ok(tiktokGrade.length === 1 && /mit hoher Wahrscheinlichkeit/.test(tiktokGrade[0]) && !/eindeutig/.test(tiktokGrade[0]), 'own grade, not the primary one');
}

// 3. Direction: swapping source and target changes the statement; never reversed.
{
  const s = module('s', 'facebook', { username: 'quelle' }), t = module('t', 'instagram', { username: 'ziel' });
  primary(s, t, { basis: ['username'] });
  assert.match(R.graphRuleDraft(plan(project([s, t]), 't')), /^Ausgehend vom Facebook-Profil[^.]* führte die Recherche [^.]*zum Instagram-Profil „ziel“/);
  const s2 = module('s', 'facebook', { username: 'quelle' }), t2 = module('t', 'instagram', { username: 'ziel' });
  primary(t2, s2, { basis: ['username'] });
  assert.match(R.graphRuleDraft(plan(project([s2, t2]), 's')), /^Ausgehend vom Instagram-Profil „ziel“ führte die Recherche [^.]*zum Facebook-Profil/);
}

// 4. Origin: another entity's released note and an internal note never appear.
{
  const s = module('s', 'facebook', { username: 'quelle', reportManualFacts: ['Nur im Absatz der Quelle.'], internalNotes: 'INTERN-NICHT-ZITIEREN' });
  const t = module('t', 'instagram', { username: 'ziel', internalNotes: 'INTERN-ZIEL' });
  primary(s, t, { basis: ['username'] });
  const text = R.graphRuleDraft(plan(project([s, t]), 't'));
  assert.doesNotMatch(text, /Nur im Absatz der Quelle|INTERN/);
}

// 5. Grades are not carried along a chain: A→B graded, B→C plain.
{
  const a = module('a', 'facebook', { username: 'a.one' }), b = module('b', 'instagram', { username: 'b_two' }), c = module('c', 'tiktok', { username: 'c3' });
  primary(a, b, { basis: ['username'], status: 'definite' });
  primary(b, c);
  assert.doesNotMatch(R.graphRuleDraft(plan(project([a, b, c]), 'c')), /eindeutig|Wahrscheinlichkeit/);
}

// 6. Account link is not account holding: two accounts, graded link without holder scope.
{
  const s = module('s', 'genericAccount', { platform: 'Kleinanzeigen.de', username: 'konto1' }), t = module('t', 'genericAccount', { platform: 'PayPal', username: 'konto1' });
  primary(s, t, { basis: ['username'], status: 'definite' });
  assert.doesNotMatch(R.graphRuleDraft(plan(project([s, t]), 't')), /dieselbe Person|derselben Person|Inhaber/);
}

// 7. Connections only on the canvas: a hint, no sentence, no fingerprint change.
{
  const a = module('a', 'facebook', { username: 'a.one' }), b = module('b', 'instagram', { username: 'b_two' }), t = module('t', 'urlEntity', { url: 'https://ziel.example' });
  primary(a, t, { basis: ['url'] });
  const withHidden = project([a, b, t], [extra('x1', b, t, { inReport: false })]);
  const withoutExtra = project([a, b, t]);
  const hiddenPlan = plan(withHidden, 't');
  assert.doesNotMatch(R.graphRuleDraft(hiddenPlan), /Instagram/);
  assert.equal(hiddenPlan.inputFingerprint, plan(withoutExtra, 't').inputFingerprint, 'a canvas-only connection is not an input');
  assert.ok(R.graphInputHints(hiddenPlan).some(hint => hint.code === 'canvasOnly' && /Instagram-Profil „b_two“/.test(hint.message)));
  // Person assessments are their own feature, not a forgotten source.
  const person = module('p', 'person', { name: 'Erika Beispiel' });
  const assessed = project([a, person, t], [{ ...extra('x2', person, t, { inReport: false }), personAssessment: true }]);
  assert.ok(!R.graphInputHints(plan(assessed, 't')).some(hint => hint.code === 'canvasOnly'));
}

// 8. Manual and accepted texts stay; a changed basis only creates a proposal.
{
  const a = module('a', 'facebook', { username: 'a.one' }), t = module('t', 'instagram', { username: 'ziel' });
  primary(a, t, { basis: ['username'] });
  Object.assign(t, { narrative: 'Eigener Text der verantwortlichen Person.', autoText: false });
  const proj = project([a, t]);
  proj.report = { graph: { version: 1, sections: Object.create(null) } };
  const build = () => W.buildFactGraph(proj, options);
  let cache = W.reconcileGraph(build(), proj.report.graph, null, R.graphRuleDraft, proj.modules);
  assert.equal(proj.report.graph.sections.t.status, 'CURRENT', 'an existing text counts as the used text');
  t.values.relationBasis = ['username', 'profileImage'];
  cache = W.reconcileGraph(build(), proj.report.graph, cache, R.graphRuleDraft, proj.modules);
  assert.equal(proj.report.graph.sections.t.status, 'PROPOSAL_READY');
  assert.equal(t.narrative, 'Eigener Text der verantwortlichen Person.', 'the used text is never overwritten');
  assert.equal(proj.report.graph.sections.t.staleStatus, 'MANUAL_TEXT_STALE');
}
// 9. Stations "nur im Canvas" (decision 17.11.2026): an evidence station is bridged,
// its pair's features and grade do not move to the bridge; an identifier stays nameable.
{
  const mail = module('mail', 'email', { email: 'probe@example.test', includeInReport: false });
  const leak = module('leak', 'dataBreach', { service: 'Shop A', email: 'probe@example.test', includeInReport: false });
  const person = module('person', 'person', { name: 'Nils Beispiel', birthDate: '1990-01-01' });
  primary(mail, leak, { basis: ['email'], status: 'definite' });
  primary(leak, person, { basis: ['profileImage', 'email'], status: 'definite' });
  const text = R.graphRuleDraft(plan(project([mail, leak, person]), 'person'));
  assert.match(text, /^Ausgehend von der E-Mail-Adresse „probe@example\.test“ führte die Recherche über Zwischenschritte zur Person „Nils Beispiel“\./);
  assert.doesNotMatch(text, /Datenleck|Shop A|Profilbild|eindeutig|Wahrscheinlichkeit/);
  assert.match(text, /Geburtsdatum „01\.01\.1990“/, 'German date');
  // Hiding the station does not create new proposals in existing cases: same inputs, same fingerprint basis.
  const shown = module('leak', 'dataBreach', { service: 'Shop A', email: 'probe@example.test' });
  assert.notEqual(plan(project([mail, leak, person]), 'person').sectionRelations[0].id, plan(project([mail, shown, person]), 'person').sectionRelations[0].id);
}

// 10. An observation from a hidden station is not told; the origin is said honestly.
{
  const leak = module('leak', 'dataBreach', { service: 'Shop A', includeInReport: false });
  const account = module('klarna', 'genericAccount', { platform: 'Klarna', profileId: '5544' });
  primary(leak, account, { type: 'registeredWith', basis: ['email'], status: 'existenceOnly' });
  const text = R.graphRuleDraft(plan(project([leak, account]), 'klarna'));
  assert.match(text, /^Das Klarna-Konto[^.]* wurde über Zwischenschritte ermittelt\./);
  assert.doesNotMatch(text, /Datenleck|Shop A/);
}

// 11. "Nur Existenz" at an account says what it proves; registration reads naturally.
{
  const mail = module('mail', 'email', { email: 'probe@example.test' });
  const account = module('pay', 'genericAccount', { platform: 'PayPal', email: 'probe@example.test' });
  primary(mail, account, { type: 'registeredWith', basis: ['email'], status: 'existenceOnly' });
  const text = R.graphRuleDraft(plan(project([mail, account]), 'pay'));
  assert.match(text, /^Unter der E-Mail-Adresse „probe@example\.test“ ist ein PayPal-Konto registriert\./);
  assert.equal(text.split('probe@example.test').length - 1, 1);
  const section = plan(project([mail, account]), 'pay');
  assert(R.reviewGraphContract(text, section).ok);
  assert(!R.reviewGraphContract(text.replace('PayPal', 'AndereBank'), section).ok);
  assert.match(text, /Belegt ist damit nur das Bestehen des Kontos\./);
  assert.doesNotMatch(text, /Inhaber|dieselbe Person|zuordnen/);
}

// 12. A graded connection between two things: one sentence naming both, no assignment.
{
  const user = module('user', 'usernameEntity', { username: 'Nordlicht77' }), video = module('video', 'tiktok', { username: 'nordlicht77' });
  primary(user, video, { basis: ['username'], status: 'probable' });
  const text = R.graphRuleDraft(plan(project([user, video]), 'video'));
  assert.match(text, /^Die Suche nach dem Benutzernamen „Nordlicht77“ führte zum TikTok-Profil „nordlicht77“\. Aufgrund der übereinstimmenden Benutzernamen besteht mit hoher Wahrscheinlichkeit ein Zusammenhang\./);
  const section = plan(project([user, video]), 'video');
  assert(R.reviewGraphContract(text, section).ok);
  assert(!R.reviewGraphContract(text.replace('mit hoher Wahrscheinlichkeit', 'eindeutig'), section).ok);
  assert.doesNotMatch(text, /zuordnen|angenommen/);
}
// 13. A post introduced by "veröffentlicht": said once; only differing values follow.
{
  const run = (values) => {
    const acc = module('acc', 'genericAccount', { platform: 'Markt.de', username: 'Verkaeufer9' });
    const post = module('post', 'contentEntry', { title: 'Fahrrad zu verkaufen', ...values });
    primary(acc, post, { type: 'published' });
    const p = plan(project([acc, post]), 'post');
    const text = R.graphRuleDraft(p);
    assert.equal(JSON.stringify(R.reviewGraphContract(text, p).findings.map(f => f.code)), "[]", `draft passes its own check: ${text}`);
    return text;
  };
  const same = run({ platform: 'Markt', username: 'Verkaeufer9' });
  assert.equal(same.match(/veröffentlicht/gu).length, 1, `"veröffentlicht" once: ${same}`);
  assert.match(same, /^Auf dem Markt\.de-Konto „Verkaeufer9“ wurde der Beitrag „Fahrrad zu verkaufen“ veröffentlicht\.$/u);
  const otherUser = run({ platform: 'Markt', username: 'Zweitname' });
  assert.match(otherUser, /Als Benutzername ist „Zweitname“ angegeben\./u, 'a differing username stays');
  assert.doesNotMatch(otherUser, /Als Plattform/u);
  const otherPlatform = run({ platform: 'Kleinanzeigen', username: 'Verkaeufer9' });
  assert.match(otherPlatform, /Als Plattform ist „Kleinanzeigen“ angegeben\./u, 'a differing platform stays');
  assert.equal(otherPlatform.match(/veröffentlicht/gu).length, 1);
  // Without a "veröffentlicht" relation the post keeps its own full sentence.
  const acc = module('acc', 'genericAccount', { platform: 'Markt.de', username: 'Verkaeufer9' });
  const post = module('post', 'contentEntry', { title: 'Fahrrad zu verkaufen', platform: 'Markt', username: 'Verkaeufer9' });
  primary(acc, post, { basis: ['username'] });
  assert.match(R.graphRuleDraft(plan(project([acc, post]), 'post')), /Der Beitrag „Fahrrad zu verkaufen“ wurde auf „Markt“ unter dem Benutzernamen „Verkaeufer9“ veröffentlicht\./u);
}
// 14. Model output review (as the desktop app calls it, tags already removed):
// a limitation taken over from the draft passes, an invented absence does not.
{
  const { L } = loadReport();
  const tiktok = module('tt', 'tiktok', { username: 'probe77' });
  const post = module('post2', 'contentEntry', { title: 'Zweite Anzeige', platform: 'Archiv', username: 'probe77', description: 'Die Anzeige nennt ein weiteres Mobiltelefon. Aus dem Fund geht kein Verkauf hervor.' });
  primary(tiktok, post, { basis: ['username'], status: 'probable' });
  const p = plan(project([tiktok, post]), 'post2'), draft = R.graphRuleDraft(p);
  assert.match(draft, /Aus dem Fund geht kein Verkauf hervor\./u);
  const review = text => L.reviewOutput(text, p.targetObjects[0], { sourceText: draft, reportPlan: p });
  assert.ok(review(draft).ok, `the documented limitation is kept: ${JSON.stringify(review(draft).errors)}`);
  assert.ok(!review(`${draft} Weitere Funde ergaben sich nicht.`).ok, 'an invented absence is rejected');
}
// 15. "Was führte zu diesem Fund?": word for word right after its own
// connection, bound to that pair; empty field = unchanged fingerprint.
{
  const { L } = loadReport();
  const build = (finding, extraFinding) => {
    const mail = module('mail', 'email', { email: 'probe@example.test' });
    const pay = module('pay', 'genericAccount', { platform: 'PayPal', username: 'probe@example.test' });
    const user = module('user', 'usernameEntity', { username: 'probe77' });
    primary(mail, pay, { type: 'registeredWith', status: 'existenceOnly' });
    if (finding !== undefined) pay.values.relationFinding = finding;
    const x = extra('x1', user, pay);
    if (extraFinding) x.finding = extraFinding;
    return plan(project([mail, user, pay], [x]), 'pay');
  };
  const sentence = 'Die Kontowiederherstellung bei PayPal zeigte einen Kontohinweis zur E-Mail-Adresse.';
  assert.equal(build(undefined).inputFingerprint, build('').inputFingerprint, 'an empty field keeps the fingerprint');
  assert.equal(build(undefined).inputFingerprint, build('   ').inputFingerprint, 'whitespace only keeps the fingerprint');
  assert.notEqual(build(undefined).inputFingerprint, build(sentence).inputFingerprint, 'a filled field is a new basis');
  const p = build(sentence), text = R.graphRuleDraft(p);
  const parts = R.splitSentences(text);
  const at = parts.indexOf(sentence);
  assert.ok(at > 0 && /registriert\./u.test(parts[at - 1]), `directly after its connection: ${text}`);
  assert.ok(text.indexOf(sentence) < text.indexOf('Belegt ist damit nur das Bestehen des Kontos.'), 'before the limitation of that pair');
  assert.equal(text.split(sentence).length - 1, 1, 'told once');
  assert.equal(JSON.stringify(R.reviewGraphContract(text, p).findings.map(f => f.code)), '[]', 'draft passes its own check');
  // The finding of the second connection follows that connection, not the other.
  const p2 = build(undefined, 'Die Suche nach dem Benutzernamen ergab einen Treffer bei PayPal.'), text2 = R.graphRuleDraft(p2);
  assert.match(text2, /^Die Suche nach dem Benutzernamen „probe77“ führte zum PayPal-Konto „probe@example\.test“\. Die Suche nach dem Benutzernamen ergab einen Treffer bei PayPal\. Unter der E-Mail-Adresse/u, text2);
  // A second research path with a finding is told on its own, never bundled as plain.
  const a = module('a', 'facebook', { username: 'a.one' }), b = module('b', 'instagram', { username: 'b_two' }), c = module('c', 'tiktok', { username: 'c3' });
  const t = module('t', 'urlEntity', { url: 'https://ziel.example' });
  primary(a, t, { basis: ['url'] });
  const x2 = extra('x2', b, t), x3 = extra('x3', c, t); x2.finding = 'Im Profil war die Adresse verlinkt.';
  const text3 = R.graphRuleDraft(plan(project([a, b, c, t], [x2, x3]), 't'));
  assert.match(text3, /Ein weiterer dokumentierter Rechercheweg führte ausgehend vom Instagram-Profil „b_two“ ebenfalls zur Webseite\. Im Profil war die Adresse verlinkt\./u, text3);
  assert.match(text3, /Auch über das TikTok-Profil „c3“ wurde die Webseite ermittelt\./u, 'the plain path stays plain');
  // The model must keep it: changed polarity or a dropped finding is rejected.
  const fact = p.targetObjects[0], review = out => L.reviewOutput(out, fact, { sourceText: text, reportPlan: p });
  assert.ok(review(text).ok, JSON.stringify(review(text).errors));
  assert.ok(!review(text.replace(sentence, 'Die Kontowiederherstellung bei PayPal zeigte keinen Kontohinweis zur E-Mail-Adresse.')).ok, 'negated finding rejected');
  assert.ok(!review(text.replace(sentence, '').replace(/\s+/gu, ' ').trim()).ok, 'dropped finding rejected');
}

// 16. A finding never travels over a bridged ("nur im Canvas") station.
{
  const user = module('user', 'usernameEntity', { username: 'probe77' });
  const leak = module('leak', 'dataBreach', { title: 'Leck X', includeInReport: false });
  const person = module('person', 'person', { name: 'Erika Probe' });
  primary(user, leak);
  primary(leak, person);
  person.values.relationFinding = 'Im Datensatz stand der Name Erika Probe.';
  const text = R.graphRuleDraft(plan(project([user, leak, person]), 'person'));
  assert.doesNotMatch(text, /Datensatz|Leck X/u, `bridged finding stays out: ${text}`);
}

// 17. "veröffentlichte" from an account to a place claims more than a clue.
{
  const tiktok = module('tt', 'tiktok', { username: 'probe77' }), place = module('place', 'location', { location: 'Musterstraße 1, Musterstadt' });
  primary(tiktok, place, { type: 'published' });
  const hints = R.graphInputHints(plan(project([tiktok, place]), 'place'));
  const hint = hints.find(item => item.code === 'TYPE_CLAIMS_MORE');
  assert.ok(hint && hint.suggestedType === 'derived' && hint.relationId === 'primary:place' && /führte zu/u.test(hint.message), JSON.stringify(hints));
  const tiktok2 = module('tt', 'tiktok', { username: 'probe77' }), place2 = module('place', 'location', { location: 'Musterstraße 1, Musterstadt' });
  primary(tiktok2, place2, { type: 'derived', basis: ['location'] });
  assert.ok(!R.graphInputHints(plan(project([tiktok2, place2]), 'place')).some(item => item.code === 'TYPE_CLAIMS_MORE'), 'no hint for "führte zu"');
}
// 18. A value inside a longer documented value is not moved to another object
// ("Lichtwinkel" in the operator „Lichtwinkel Studio“); standing alone with the
// wrong object it is still caught.
{
  const ig = module('ig', 'instagram', { username: 'lichtwinkel.foto', displayName: 'Lichtwinkel' });
  const web = module('web', 'urlEntity', { url: 'https://lichtwinkel.example', publisher: 'Lichtwinkel Studio' });
  primary(ig, web, { basis: ['url'], status: 'probable' });
  const p = plan(project([ig, web]), 'web'), text = R.graphRuleDraft(p);
  const codes = value => JSON.stringify(R.reviewGraphContract(value, p).findings.map(f => f.code));
  assert.match(text, /nennt „Lichtwinkel Studio“ als Betreiber oder Herausgeber/u);
  assert.equal(codes(text), '[]', `the correct paragraph passes: ${text}`);
  // The display name alone as operator of the website: wrong object.
  assert.match(codes(text.replace('„Lichtwinkel Studio“', '„Lichtwinkel“')), /VALUE_WRONG_OBJECT/u, 'a lone value at the wrong object is caught');
  // Next to the full value, standing on its own: still caught.
  assert.match(codes(text + ' Die Webseite nennt außerdem „Lichtwinkel“ als Herausgeber.'), /VALUE_WRONG_OBJECT/u, 'next to the full value, the lone value is caught');
  // Wrapped in a new, undocumented wording it is no exception either.
  assert.match(codes(text.replace('„Lichtwinkel Studio“', '„Profil Lichtwinkel“')), /VALUE_WRONG_OBJECT/u, 'a new wording around the value is caught');
}
// Secondary assessments concern the link only. Do not resolve short
// references inside the analyst's quoted words.
{
  const fb = module('fb','facebook',{profileName:'Jana Weber'});
  const tg = module('tg','genericAccount',{platform:'Telegram',username:'jw_95'});
  const who = module('p','person',{name:'Jana Weber'});
  primary(fb,who,{basis:['displayName'],status:'probable'});
  for (const type of ['assignedTo','belongsTo']) {
    const p = plan(project([fb,tg,who],[extra('e',tg,who,{type,basis:['phone'],status:'definite'})]),who.id);
    const draft = R.graphRuleDraft(p);
    assert.ok(R.reviewGraphContract(draft,p).ok, draft);
    assert.match(draft,/Der Zusammenhang zwischen dem Telegram-Konto „jw_95“ und der Person „Jana Weber“/u);
    assert.ok(L.reviewOutput(draft,p.targetObjects[0],{sourceText:draft,reportPlan:p}).ok,draft);
    assert.ok(R.graphInputHints(p).some(h => h.code === 'PERSON_SECONDARY'));
    assert.ok(!R.reviewGraphContract(draft + ' Das Telegram-Konto „jw_95“ ist der Person „Jana Weber“ zugeordnet.',p).ok);
    assert.doesNotMatch(draft,/Als Name ist/u);
  }
}
{
  for (const [key,field,a,b] of [['username','username','sued','nord'],['phone','number','0123','0456'],
    ['displayName','displayName','Süd','Nord'],['identifier','profileId','AB','CD'],['email','email','a@example.org','b@example.org']]) {
    const left = module('l','genericAccount',{platform:'Mail A',username:'sued',[field]:a});
    const right = module('r','genericAccount',{platform:'Mail B',username:'nord',[field]:b});
    primary(left,right,{basis:[key],status:'definite'});
    const p = plan(project([left,right]),right.id), draft = R.graphRuleDraft(p);
    assert.match(draft,/Vergleichs der/u);
    assert.ok(R.reviewGraphContract(draft,p).ok,draft);
    assert.ok(R.graphInputHints(p).some(h => h.code === 'DIFFERENT_VALUES'));
    const noun = {username:'Benutzernamen',phone:'Rufnummern',displayName:'Anzeigenamen',identifier:'technischen Kennungen',email:'E-Mail-Adressen'}[key];
    const claim = `Die ${noun} beider Profile stimmen überein.`;
    const review = R.reviewGraphContract(draft + ' ' + claim,p);
    assert.ok(review.ok, 'Hinweis ohne Sperre');
    assert.equal(review.conflicts[0]?.feature,key,claim);
    assert.ok(R.graphInputHints(p,review.conflicts).some(h => h.code === 'COMPARISON_CONFLICT'));
    if (key === 'identifier') for (const verb of ['führen','haben']) {
      const line = 'Beide Konten ' + verb + ' dieselbe Kennung.';
      assert.equal(R.reviewGraphContract(draft + ' ' + line,p).conflicts[0]?.span,line);
    }
    if (key === 'email') {
      assert.doesNotMatch(draft,/verknüpften E-Mail-Adressen/);
      assert.ok(L.reviewOutput(draft,p.targetObjects[0],{sourceText:draft,reportPlan:p}).ok,draft);
      assert.equal(R.reviewGraphContract(draft + ' Beide Konten haben verknüpfte E-Mail-Adressen.',p).conflicts.length,0);
      const line = 'Beide Konten verwenden dieselbe E-Mail-Adresse.';
      assert.equal(R.reviewGraphContract(draft + ' ' + line,p).conflicts[0]?.span,line);
    }
    for (const safe of [draft, draft + ' „' + claim + '“', draft + ' ' + claim.replace('überein','nicht überein')]) {
      assert.equal(R.reviewGraphContract(safe,p).conflicts.length,0,safe);
    }
    assert.ok(!R.reviewGraphContract(draft.replace('eines Vergleichs der','der übereinstimmenden'),p).ok);
  }
  const a = module('a','instagram',{username:'eins',displayName:'Jana'});
  const b = module('b','tiktok',{username:'zwei',displayName:'Jana'});
  primary(a,b,{basis:['displayName'],status:'probable',scope:'accountHolder'});
  const p = plan(project([a,b],[extra('z',a,b,{type:'mentions',basis:['url'],status:'definite'})]),b.id);
  for (const code of ['WEAK_HOLDER_BASIS','CONFLICTING_GRADES']) assert.ok(R.graphInputHints(p).some(h => h.code === code),code);
  const site = module('site','urlEntity',{url:'https://example.org'});
  primary(a,site,{type:'linked',basis:[],status:'definite'});
  const pair = plan(project([a,site],[extra('mention',a,site,{type:'mentions',basis:[],status:'probable'})]),site.id);
  assert.ok(R.graphInputHints(pair).some(h => h.code === 'CONFLICTING_GRADES'));
  const t = module('t','technicalIdentifier',{identifier:'ID-42'});
  primary(a,t,{basis:["identifier"]});
  const step = plan(project([a,t]),'t');
  assert.match(R.graphRuleDraft(step),/zur technischen Kennung/u);
  assert.ok(R.reviewGraphContract(R.graphRuleDraft(step),step).ok);
}
for (const description of ['Der Verkäufer verlangte Zahlung per PayPal.', 'Beide nannten dieselbe Telefonnummer.', 'Beide nutzten das gleiche Profilbild.']) {
  const p = plan(project([module('chat','evidence',{title:'Chat',description})]),'chat');
  const draft = R.graphRuleDraft(p);
  assert.ok(draft.includes(description) && R.reviewGraphContract(draft,p).ok,draft);
  assert.ok(R.reviewGraphContract(draft+' Beide nutzen denselben Benutzernamen.',p).findings.some(f=>f.code==='INVENTED_FEATURE'));
}

// A comparison hint belongs to the pair that actually differs, including in a multi-path paragraph.
{
  const a = module('a','instagram',{username:'sued'});
  const b = module('b','tiktok',{username:'nord'});
  const c = module('c','facebook',{username:'nord'});
  primary(a,b,{basis:['username'],status:'definite'});
  const single = plan(project([a,b]),'b');
  const draft = R.graphRuleDraft(single);
  for (const sentence of ['Derselbe Benutzername wird verwendet.', 'Der Benutzername ist bei beiden Profilen derselbe.', 'Beide Profile verwenden denselben Benutzernamen.', 'Beide Profile haben übereinstimmende Benutzernamen.']) {
    const result = L.reviewOutput(draft + ' ' + sentence,single.targetObjects[0],{sourceText:draft,reportPlan:single});
    assert.ok(result.ok);
    assert.ok(result.warnings.some(warning => warning.includes(sentence)));
  }
  const multi = plan(project([a,b,c],[extra('cb',c,b,{basis:['username'],status:'definite'})]),'b');
  const text = R.graphRuleDraft(multi);
  const statement = 'Das Instagram-Profil und das TikTok-Profil verwenden denselben Benutzernamen.';
  const check = tail => R.reviewGraphContract(text + ' ' + tail,multi).conflicts;
  assert.equal(check('').length,0);
  assert.equal(check(statement.replace('Instagram','Facebook')).length,0);
  const all = 'Alle drei Profile verwenden denselben Benutzernamen.';
  assert.equal(check(all).length,1);
  assert.equal(check(all)[0].relationId,'primary:b');
  for (const safe of ['Beide Profile verwenden denselben Benutzernamen.', '„' + all + '“', 'Nicht alle drei Profile verwenden denselben Benutzernamen.']) {
    assert.equal(check(safe).length,0,safe);
  }
  assert.equal(check(statement)[0]?.span,statement);
  assert.equal(check(statement)[0]?.relationId,'primary:b');
}
console.log('OSINT paragraphs: one introduction, separate paths, own grades, direction, origin, no grade chains, no holder claims, canvas-only hint, manual texts, published posts, model review of limitations, findings at their connection, type hints, values inside longer values: ok');
