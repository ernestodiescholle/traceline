// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Synthetic checks for the relation feature "Bezahlt mit / durch" (0.18.2).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readAppSource } from './app-source.mjs';

const context = vm.createContext({ console, TextEncoder });
for (const file of ['report-workspace.js', 'report-text.js', 'local-llm-provider.js', 'canvas-organization.js']) vm.runInContext(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), context);
const app = readAppSource();
const slice = (start, end) => app.slice(app.indexOf(start), app.indexOf(end));
vm.runInContext(slice('const moduleTypes =', 'const moduleCategories ='), context);
vm.runInContext(slice('const relationOptions =', 'const caseFields ='), context);
vm.runInContext(slice('const accountReportConfig =', 'function accountHolderPair'), context);
vm.runInContext(slice('function retireRelationEvaluation(', 'function rewireCanvasConnection('), context);
vm.runInContext(slice('function releasedNoteContribution(', 'function setReportModuleText('), context);
const registry = vm.runInContext('moduleTypes', context), config = vm.runInContext('accountReportConfig', context);
const W = context.ReportWorkspace, R = context.ReportText, L = context.LocalLlmProvider, C = context.CanvasOrganization;
const ROOT = 'case-information-root';
const options = { registry, relationRegistry: vm.runInContext('relationTypes', context), basisRegistry: vm.runInContext('relationOptions', context), rootId: ROOT,
  factForModule(module) {
    const definition = registry[module.type], account = config[module.type];
    return { label: definition.label, subject: definition.label, heading: definition.label, style: module.values.narrativeStyle || 'standard',
      platform: account?.[0] || (module.type === 'genericAccount' ? module.values.platform : ''), subjectNoun: account?.[1] || (module.type === 'genericAccount' ? 'Konto' : ''), idLabel: account?.[2] || 'Kennung',
      fields: definition.fields.filter(field => field.report !== false && !['note', 'notes', 'internalNotes', 'source', 'url', 'accessed', 'customColor', 'customIcon'].includes(field.key))
        .map(field => ({ key: field.key, label: field.label, value: String(module.values[field.key] || '').trim() })).filter(field => field.value) };
  } };
const m = (id, type, values = {}) => ({ id, type, values: { includeInReport: true, attributionStatus: 'existenceOnly', ...values }, narrative: '', autoText: false, images: [], attachments: [] });
const ev = (sourceId, targetId, status, scope) => ({ version: 1, sourceId, targetId, status, ...(scope ? { scope } : {}) });
const derive = (source, target, basis = [], status = '', scope = '') => Object.assign(target.values, { derivedFromId: source.id || source, relationType: 'derived', relationBasis: basis,
  ...(status ? { relationEvaluation: ev(source.id || source, target.id, status, scope) } : {}) });
const project = (modules, connections = [], providedInfo = 'Künstliche Ausgangsangabe max.probe.') => ({ id: 'review-fixes', case: { providedInfo }, modules, canvas: { connections, positions: {} }, report: {} });
const graph = p => W.buildFactGraph(p, options);
const plan = (p, id) => W.planReportSection(graph(p), id);
const draft = (p, id) => R.graphRuleDraft(plan(p, id));
// Model review of a candidate text against the section's rule draft.
const review = (text, p, id) => {
  const section = plan(p, id), source = R.graphRuleDraft(section);
  const facts = L.reviewOutput(text, section.targetObjects[0], { sourceText: source, reportPlan: section });
  const prose = facts.ok ? R.reviewGraphProse(text, section, source) : { ok: false, errors: [] };
  return { ok: facts.ok && prose.ok, errors: [...facts.errors, ...prose.errors] };
};
const accepted = (text, p, id, label) => { const result = review(text, p, id); assert(result.ok, `${label}: ${result.errors.join(' | ')}\n${text}`); };
const rejected = (text, p, id, label) => assert(!review(text, p, id).ok, `${label} must be rejected:\n${text}`);
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`PASS ${name}`); };


// Payment link ("Bezahlt mit / durch"), 0.18.2. All data is synthetic.
function payment(status = 'definite', scope = '', basis = ['payment']) {
  const shop = m('shop', 'genericAccount', { entityPresetLabel: 'Kleinanzeigen', platform: 'Kleinanzeigen', accountCategory: 'Marktplatz', username: 'probe.verkauf' });
  const pay = m('pay', 'genericAccount', { entityPresetLabel: 'PayPal', platform: 'PayPal', accountCategory: 'Zahlungsdienst', username: 'muster.zahlung@example.test' });
  derive(shop, pay, basis, status, scope);
  return project([shop, pay]);
}

check('payment is offered as a relation feature and reaches the graph', () => {
  const option = vm.runInContext('relationOptions', context).find(item => item.key === 'payment');
  assert.equal(option?.label, 'Bezahlt mit / durch');
  const edge = [...graph(payment()).relations.values()].find(relation => relation.targetId === 'pay');
  assert.equal(edge.features.map(feature => feature.key).join(), 'payment');
});

check('rule draft names the payment, keeps the grade and is accepted by its own review', () => {
  for (const status of ['definite', 'probable', '']) {
    const p = payment(status), text = draft(p, 'pay');
    assert.match(text, /dokumentierten Zahlung/u, text);
    assert.doesNotMatch(text, /dieselbe Person|Inhaber/u, text);
    if (status === 'definite') assert.match(text, /eindeutig/u, text);
    if (status === 'probable') assert.match(text, /hoher Wahrscheinlichkeit/u, text);
    accepted(text, p, 'pay', `rule draft ${status || 'ungraded'}`);
  }
});

check('payment alone never allows an account-holder or person identity statement', () => {
  const holder = [...graph(payment('definite', 'accountHolder')).relations.values()].find(relation => relation.targetId === 'pay');
  assert.equal(holder.accountHolderAllowed, false);
  const person = m('person', 'person', { name: 'Max Probe' }), pay = m('pay', 'genericAccount', { entityPresetLabel: 'PayPal', platform: 'PayPal', username: 'muster.zahlung@example.test' });
  Object.assign(pay.values, { derivedFromId: 'person', relationType: 'assignedTo', relationBasis: ['payment'], relationEvaluation: ev('person', 'pay', 'definite') });
  const edge = [...graph(project([person, pay])).relations.values()].find(relation => relation.targetId === 'pay');
  assert.equal(edge.identityAllowed, false);
  // Together with a real identity feature the identity check is unchanged.
  pay.values.relationBasis = ['payment', 'email'];
  assert.equal([...graph(project([person, pay])).relations.values()].find(relation => relation.targetId === 'pay').identityAllowed, true);
});

check('natural payment wording from a model is accepted', () => {
  const p = payment('definite');
  const base = 'Ausgehend vom Kleinanzeigen-Konto „probe.verkauf“ führte die Recherche zum PayPal-Konto „muster.zahlung@example.test“.';
  const grade = ' Die Verknüpfung zwischen dem Kleinanzeigen-Konto und dem PayPal-Konto ist damit eindeutig gegeben.';
  for (const variant of [
    `${base} Der Kauf wurde mit dem PayPal-Konto bezahlt.${grade}`,
    `${base} Beide Konten sind über eine dokumentierte Zahlung verbunden.${grade}`,
    `${base} Bezahlt wurde über das PayPal-Konto.${grade}`,
  ]) accepted(variant, p, 'pay', 'variant');
});

check('invented amount, direction, identity or missing payment are rejected', () => {
  const p = payment('definite');
  const base = 'Ausgehend vom Kleinanzeigen-Konto „probe.verkauf“ führte die Recherche anhand der dokumentierten Zahlung zum PayPal-Konto „muster.zahlung@example.test“.';
  const grade = ' Die Verknüpfung zwischen dem Kleinanzeigen-Konto und dem PayPal-Konto ist damit eindeutig gegeben.';
  rejected(`${base} Es wurden 85 Euro gezahlt.${grade}`, p, 'pay', 'amount');
  rejected(`${base} Die Zahlung belief sich auf 120,50 €.${grade}`, p, 'pay', 'amount symbol');
  rejected(`${base} Der Inhaber des Kleinanzeigen-Kontos überwies den Betrag an das PayPal-Konto.${grade}`, p, 'pay', 'direction');
  rejected(`${base} Hinter beiden Konten steht eindeutig dieselbe Person.`, p, 'pay', 'identity');
  rejected(`Ausgehend vom Kleinanzeigen-Konto „probe.verkauf“ führte die Recherche zum PayPal-Konto „muster.zahlung@example.test“.${grade}`, p, 'pay', 'payment dropped');
  rejected(`${base} Eine Zahlung fand nicht statt.${grade}`, p, 'pay', 'negated');
});

check('payment words in object labels never count as an invented payment', () => {
  const a = m('a', 'instagram', { username: 'max.probe' });
  const b = m('b', 'genericAccount', { entityPresetLabel: 'Zahlungskonto', accountCategory: 'Zahlungsdienst', username: 'probe-wallet' });
  const t = m('t', 'transactionReference', { platform: 'Musterbank', identifier: 'REF-0001' });
  derive(a, b, ['username'], 'probable');
  derive(b, t, ['identifier']);
  const p = project([a, b, t]);
  for (const id of ['b', 't']) accepted(draft(p, id), p, id, `label ${id}`);
  // A value that merely contains a payment word is data, with or without the feature.
  const shop = m('shop', 'genericAccount', { entityPresetLabel: 'Kleinanzeigen', platform: 'Kleinanzeigen', username: 'probe.verkauf' });
  const pay = m('pay', 'genericAccount', { entityPresetLabel: 'PayPal', platform: 'PayPal', username: 'muster.zahlung@example.test', displayName: 'Ueberweisung Probe' });
  for (const basis of [[], ['url'], ['payment']]) {
    derive(shop, pay, basis);
    const q = project([shop, pay]);
    accepted(draft(q, 'pay'), q, 'pay', `payment word in value, basis ${basis.join() || 'none'}`);
  }
  // A model must still not add a payment that is not documented.
  rejected(`${draft(p, 'b')} Das Konto wurde mit PayPal bezahlt.`, p, 'b', 'invented payment');
});

console.log(`Payment feature: ${passed} checks passed.`);
