// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { readAppSource } from './app-source.mjs';

// Exercise the real application helpers with synthetic data, without a browser,
// model process or access to production storage.
const context = vm.createContext({ console, saved: 0, notices: [], performance });
for (const file of ["report-workspace.js", "local-llm-provider.js"]) vm.runInContext(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), context);
const app = readAppSource();
vm.runInContext(app.slice(app.indexOf('function errorText('), app.indexOf('function writeCaseStore(')), context);
vm.runInContext(`
let project = { id: "case-test", case: {}, modules: [
 { id: "a", type: "person", values: { name: "Testperson", includeInReport: true, attributionStatus: "unresolved" }, narrative: "Die Testperson wurde dokumentiert.", autoText: false, images: [{ id: "beleg" }] },
 { id: "excluded", type: "person", values: { name: "Intern", includeInReport: false }, narrative: "Intern bleibt unverändert", autoText: true },
 { id: "c", type: "freeText", values: { text: "Freier Berichtstext" }, narrative: "Freier Berichtstext", autoText: false }
], report: ReportWorkspace.normalizeDocument({ intro: { text: "Vorhandene Einleitung" }, conclusion: { text: "Vorhandener Abschluss" }, transitions: [{ id: "tr", beforeId: "a", afterId: "c", text: "Weiterer Abschnitt", kind: "language", provider: "localLlm" }] }) };
let reportRedactionSession = null, localLlmGenerationActive = false, lastHistoryAt = 0;
const reportRedactionDrafts = new Map();
let textGenerationSettings = { provider: "localLlm", model: {}, status: "ready", runtimeAvailable: true };
const isDesktopApp = true;
const STANDARD_ASSIGNMENT = "Synthetischer Rechercheauftrag";
function reportIncludedModules() { return project.modules.filter(m => m.values.includeInReport !== false); }
function reportFactFromModule(m) { return { heading: m.values.reportHeading || m.values.name || "Freitext", label: "Test", values: m.values, status: "unresolved" }; }
function generateNarrative(m) { return m.narrative; }
function moduleTitle(m) { return m.values.name || "Freitext"; }
function retireLegacyReportTransitions() { project.report = ReportWorkspace.retireTransitions(project.report, reportIncludedModules(), () => '', reportModuleText, setReportModuleText); }
function scheduleSave() { saved += 1; }
function renderModules() {} function renderInspector() {}
function syncReportGraph() { return null; }
function showToast(text) { notices.push(text); }
var elements = { reportCanvas: { querySelector: () => null, querySelectorAll: () => [] } };
var DocumentEditor = { focusPanel() {}, reviewProposals() {} };
`, context);
vm.runInContext(app.slice(app.indexOf("function reportLlmUnavailableReason()"), app.indexOf("function renderReportOutputOptions()")), context);
const run = (code) => vm.runInContext(code, context);
assert.equal(run("reportLlmUnavailableReason()"), "");
assert.deepEqual(JSON.parse(run("JSON.stringify(createReportRedactionJobs('all').map(j => j.key))")), ["intro", "a", "c", "conclusion"]);
assert.equal(run("project.modules[2].values.text"), "Weiterer Abschnitt\n\nFreier Berichtstext", "Bestehender Übergang bleibt als normaler Abschnittstext sichtbar und exportierbar.");
assert.equal(run("project.report.legacyTransitions.length"), 1);
assert.equal(run("createReportRedactionJobs('excluded').length"), 1, "Auch ausgeschlossene Bausteine können ausdrücklich redigiert werden.");
run(`let jobs = createReportRedactionJobs('all');
reportRedactionSession = { projectId: project.id, active: false, proposals: jobs.map(job => ({ job, suggestion: { heading: "Neue Überschrift", text: "Überarbeitet " + job.key } })) };
acceptReportRedaction('all');`);
assert.equal(run("project.modules[1].narrative"), "Intern bleibt unverändert");
assert.equal(run("project.modules[0].values.name"), "Testperson");
assert.equal(run("project.modules[0].images[0].id"), "beleg");
assert.equal(run("project.modules[2].values.text"), "Überarbeitet c", "Freitext muss auch im Export übernommen werden.");
assert.equal(context.saved, 1);
run(`jobs = createReportRedactionJobs('a', 'heading'); reportRedactionSession.proposals = [{ job: jobs[0], suggestion: { heading: "Nur Überschrift", text: "Darf nicht angewendet werden" } }]; acceptReportRedaction('0');`);
assert.equal(run("project.modules[0].narrative"), "Überarbeitet a");
assert.equal(run("project.modules[0].values.reportHeading"), "Nur Überschrift");
run(`jobs = createReportRedactionJobs('a'); reportRedactionSession.proposals = [{ job: jobs[0], suggestion: { heading: "Veraltet", text: "Veraltet" } }]; project.modules[0].narrative = "Neuere manuelle Änderung"; acceptReportRedaction('0');`);
assert.equal(run("project.modules[0].narrative"), "Neuere manuelle Änderung");
assert.equal(context.saved, 2);
for (const mutation of ["project.modules[0].values.name = 'Neue Tatsache'", "project.modules.reverse()", "project.modules[0].values.includeInReport = false"]) {
  run(`jobs = createReportRedactionJobs('a'); reportRedactionSession.proposals = [{ job: jobs[0], suggestion: { heading: 'Veraltet', text: 'Veraltet' } }]; ${mutation}; acceptReportRedaction('0');`);
  assert.equal(context.saved, 2, "Fakten, Reihenfolge und Berichtsauswahl verhindern veraltete Übernahme.");
  // Order alone keeps the proposal, now with a review issue and a restorable order.
  const orderOnly = mutation === "project.modules.reverse()";
  assert.equal(run("Boolean(reportRedactionSession.originalOrder)"), orderOnly);
  assert.equal(run("(reportRedactionSession.proposals[0].suggestion.reviewIssues || []).includes(REDACTION_ORDER_ISSUE)"), orderOnly);
  if (orderOnly) {
    run("restoreRedactionOrder()");
    // Restoring saves the order once; it is not an acceptance.
    assert.equal(context.saved, 3);
    context.saved = 2;
    assert.equal(run("reportRedactionSession.originalOrder"), null);
    assert.equal(run("reportRedactionSession.proposals[0].suggestion.reviewIssues"), undefined, "Nach dem Wiederherstellen ist der Hinweis weg.");
    run("project.modules.reverse()");
  }
}
run("project.id = 'anderer-fall'; acceptReportRedaction('all');");
assert.equal(context.saved, 2, "Keine Übernahme in fremden Vorgang.");
run("textGenerationSettings.provider = 'ruleBased'");
assert.match(run("reportLlmUnavailableReason()"), /Regelbasierter Modus/);
assert.equal(run("project.modules.find(m => m.id === 'a').narrative"), "Neuere manuelle Änderung");
assert.doesNotMatch(app, /data-(?:generate-transition|transition-text|delete-transition)/, "Keine separate Übergangsaktion oder unsichtbare Übergangsausgabe mehr.");
assert.doesNotMatch(app, /style: "transition"/);
console.log("Report redaction integration: jobs, exclusions, proposal acceptance, stale edits, free text and provider switch: ok");
run(`textGenerationSettings.provider='localLlm'; let modelCalls=0;
async function desktopInvoke() { if (++modelCalls===1) throw 'MODEL_OUTPUT_INCOMPLETE: synthetic cutoff'; return 'Recherche zur Testperson'; }
`);
const candidate=await run(`generateReportRedactionProposal({kind:'module',key:'a',target:'heading',original:{heading:'Testperson',text:'Die Testperson wurde dokumentiert.',fact:{status:'unresolved',values:{name:'Testperson'}}}},'Beginne mit „Recherche“.',[],()=>false)`);
assert.equal(candidate.heading,'Recherche zur Testperson');
assert.equal(run('modelCalls'),2);
run(`modelCalls=0; desktopInvoke=async()=>{modelCalls++;throw new Error('Abgebrochen');};`);
await assert.rejects(run(`generateReportRedactionProposal({kind:'module',key:'a',target:'heading',original:{heading:'Testperson',text:'Die Testperson wurde dokumentiert.',fact:{status:'unresolved',values:{name:'Testperson'}}}},'Neu formulieren',[],()=>false)`),/Abgebrochen/);
assert.equal(run('modelCalls'),1,'Cancellation/runtime errors are not retried.');

// Execute the actual inspector handlers with isolated controls. Changing a
// source/style/display option must not silently replace an edited report.
const handlerRegions = [
  ['  const includeAccessedCheckbox =', '  const reportCheckboxes =', '#includeAccessedCheckbox'],
  ['  const relationEnabledCheckbox =', '  const derivedFromSelect =', '#relationEnabledCheckbox'],
  ['  const derivedFromSelect =', '  elements.inspector.querySelector("#relationTypeSelect")', '#derivedFromSelect'],
  ['  elements.inspector.querySelector("#relationTypeSelect")', '  elements.inspector.querySelector("#connectionLabelInput")', '#relationTypeSelect'],
  ['  elements.inspector.querySelectorAll("[data-relation-basis]")', '  elements.inspector.querySelector("#module-narrative").addEventListener', '[data-relation-basis]'],
];
for (const [start, end, selector] of handlerRegions) for (const autoText of [false, true]) {
  const callbacks = new Map();
  const control = { value: 'detailed', checked: true, dataset: { relationBasis: 'email' }, addEventListener: (event, fn) => callbacks.set(event, fn) };
  const module = { id: 'target', narrative: 'Manueller Zusatz bleibt erhalten.', autoText, values: { includeAccessed: true } };
  const isolated = { module, CASE_ROOT_ID: 'case-root', project: { modules: [module] },
    ReportWorkspace: context.ReportWorkspace,
    elements: { inspector: { querySelector: () => control, querySelectorAll: () => [control] } },
    ReportText: { normalizeStyle: value => value }, generateNarrative: () => 'Automatisch neu erzeugt.',
    suggestRelationBasis: () => [], suggestRelationType: () => 'derived', renderInspector() {}, renderModules() {}, scheduleSave() {}, syncReportGraph() {},
  };
  vm.runInNewContext(app.slice(app.indexOf('function retireRelationEvaluation('), app.indexOf('function rewireCanvasConnection(')), isolated);
  const offset = app.indexOf(`\n${start}`) + 1;
  assert(offset >= 0 && app.indexOf(end, offset) > offset, selector);
  vm.runInNewContext(app.slice(offset, app.indexOf(end, offset)), isolated);
  callbacks.get('change')({ target: control });
  assert.equal(module.narrative, 'Manueller Zusatz bleibt erhalten.', `${selector}: both automatic and manual used text require acceptance`);
  assert.equal(module.autoText, autoText, selector);
}

vm.runInContext(app.slice(app.indexOf('function inspectorNarrativeSourceFingerprint('), app.indexOf('function renderInspectorNarrativeProposal(')), context);
for (const mutation of ["project.modules[0].values.name = 'Andere Quelle'", "project.modules[0].values.attributionStatus = 'existenceOnly'", "textGenerationSettings.provider = 'ruleBased'"]) {
  run(`textGenerationSettings.provider='localLlm'; letInspectorModule = project.modules[0];
    letInspectorModule.narrative='Vorheriger Berichtstext'; letInspectorModule.values.localLlmInstruction='Flüssiger';
    inspectorNarrativeProposal={projectId:project.id,moduleId:letInspectorModule.id,text:'Darf nicht übernommen werden',sourceFingerprint:inspectorNarrativeSourceFingerprint(letInspectorModule)};`);
  const control = { addEventListener: (_, handler) => { context.acceptInspector = handler; } };
  context.module = run('letInspectorModule');
  context.elements = { inspector: { querySelector: () => control } };
  vm.runInContext(app.slice(app.indexOf('  elements.inspector.querySelector("#acceptNarrativeProposalButton")'), app.indexOf('  elements.inspector.querySelector("#discardNarrativeProposalButton")')), context);
  run(mutation);
  context.acceptInspector();
  assert.equal(run('letInspectorModule.narrative'), 'Vorheriger Berichtstext', mutation);
}
console.log('Report integrity: option changes preserve manual text; stale inspector facts/provider cannot be accepted: ok');

run(`let legacyNoteModule = project.modules.find(m => m.id === 'a');
legacyNoteModule.values.reportTextProvenance = {operation: 'noteMerge', noteSourceText: 'Bewusst freigegebene Legacy-Notiz.'};
setReportModuleText(legacyNoteModule, 'Neue bewusst übernommene Berichtsfassung.', 'ruleBased', {operation: 'graphProposal'});`);
assert.equal(run("legacyNoteModule.values.reportManualFacts[0]"), 'Bewusst freigegebene Legacy-Notiz.', 'A new report edit must not retire a previously released legacy note source.');
