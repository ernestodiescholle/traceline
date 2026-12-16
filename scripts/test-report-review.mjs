// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import "../report-text.js";
import "../report-review.js";
import assert from "node:assert/strict";

const base = {
  caseData: { caseNumber: "TEST-1" },
  caseRootId: "case-root",
  modules: [
    { id: "a", type: "google", complete: true, autoText: true, narrative: "Erster ausreichend langer Berichtstext mit einer nachvollziehbaren Feststellung.", values: { includeInReport: true, attributionStatus: "definite", email: "demo@example.com", profileId: "shared-profile", url: "https://example.com/a", derivedFromId: "case-root" }, images: [], attachments: [] },
    { id: "b", type: "facebook", complete: true, autoText: true, narrative: "Zweiter ausreichend langer Berichtstext mit einer nachvollziehbaren Feststellung.", values: { includeInReport: true, attributionStatus: "probable", email: "demo@example.com", profileId: "shared-profile", url: "https://example.com/b", derivedFromId: "a" }, images: [], attachments: [] },
  ],
};

const conflict = globalThis.ReportReview.build(base);
assert.equal(conflict.summary.outputCount, 2);
assert.equal(conflict.issues.some((item) => item.code === "attribution-conflict"), true);

const broken = globalThis.ReportReview.build({ ...base, modules: [{ ...base.modules[1], values: { ...base.modules[1].values, derivedFromId: "missing" } }] });
assert.equal(broken.issues.some((item) => item.code === "broken-chain" && item.level === "error"), true);

const clean = globalThis.ReportReview.build({ ...base, modules: base.modules.map((module) => ({ ...module, values: { ...module.values, attributionStatus: "probable" } })) });
assert.equal(clean.summary.errorCount, 0);
assert.equal(clean.summary.warningCount, 0);

const language = globalThis.ReportReview.build({
  ...base,
  modules: [{ ...base.modules[1], narrative: "Die Fundstelle ist eindeutig der Person zuzuordnen. Die Fundstelle ist eindeutig der Person zuzuordnen.", values: { ...base.modules[1].values, attributionStatus: "probable" } }],
});
assert.equal(language.issues.some((item) => item.code === "technical-language"), true);
assert.equal(language.issues.some((item) => item.code === "duplicate-statement"), true);
assert.equal(language.issues.some((item) => item.code === "assessment-overstatement" && item.level === "error"), true);

const plannedOverstatement = globalThis.ReportReview.build({
  ...base,
  paragraphs: [{ moduleIds: ["b"], status: "probable", text: "Das Profil ist eindeutig der Person zuzuordnen." }],
});
assert.equal(plannedOverstatement.issues.some((item) => item.code === "paragraph-assessment-overstatement" && item.level === "error"), true);

const incompleteReportConnection = globalThis.ReportReview.build({
  ...base,
  connections: [{ id: "connection-1", sourceId: "a", targetId: "b", includeInReport: true, connectionLabel: "" }],
});
assert.equal(incompleteReportConnection.issues.some((item) => item.code === "unlabeled-report-connection"), true);

const brokenReportConnection = globalThis.ReportReview.build({
  ...base,
  connections: [{ id: "connection-2", sourceId: "missing", targetId: "b", includeInReport: true, connectionLabel: "Gleicher Benutzername" }],
});
assert.equal(brokenReportConnection.issues.some((item) => item.code === "broken-report-connection" && item.level === "error"), true);

const caseRootReportConnection = globalThis.ReportReview.build({
  ...base,
  connections: [{ id: "connection-3", sourceId: "case-root", targetId: "b", includeInReport: true, connectionLabel: "Aus den Falldaten übernommen" }],
});
assert.equal(caseRootReportConnection.issues.some((item) => item.code === "broken-report-connection"), false);

const unlinkedFacebook = { id: "fb-unlinked", type: "facebook", complete: true, autoText: false,
  narrative: "Das Facebook-Profil von Hampelmann wurde eindeutig der recherchierten Person zugeordnet.",
  values: { includeInReport: true, attributionStatus: "definite", profileName: "Hampelmann", profileId: "12314142141", url: "https://www.facebook.com/12314142141", derivedFromId: "case-root", relationBasis: [] }, images: [], attachments: [] };
const unbacked = globalThis.ReportReview.build({ ...base, modules: [unlinkedFacebook], paragraphs: [{ moduleIds: ["fb-unlinked"], text: unlinkedFacebook.narrative, status: "definite" }] });
assert(unbacked.issues.some(item => item.code === "unbacked-person-attribution" && item.level === "error"));
assert(unbacked.issues.some(item => item.code === "paragraph-unbacked-person-attribution" && item.level === "error"));
const unrelatedNegation = globalThis.ReportReview.build({ ...base, modules: [{ ...unlinkedFacebook, narrative: "Das Profil ist nicht öffentlich, gehört aber eindeutig der recherchierten Person." }] });
assert(unrelatedNegation.issues.some(item => item.code === "unbacked-person-attribution"), "Eine fremde Verneinung darf die Identitätsprüfung nicht aushebeln.");
const negatedAttribution = globalThis.ReportReview.build({ ...base, modules: [{ ...unlinkedFacebook, narrative: "Eine eindeutige Zuordnung zur recherchierten Person ist nicht belegt." }] });
assert(!negatedAttribution.issues.some(item => item.code === "unbacked-person-attribution"), "Eine ausdrücklich verneinte Zuordnung ist keine positive Identitätsbehauptung.");
const neutralFacebook = globalThis.ReportReview.build({ ...base, modules: [{ ...unlinkedFacebook, narrative: "Auf Facebook wurde das Profil Hampelmann mit der Kennung 12314142141 festgestellt." }] });
assert(!neutralFacebook.issues.some(item => item.code === "unbacked-person-attribution"));
const linkedPerson = { id: "person-1", type: "person", complete: true, autoText: true, narrative: "Die Person ist im Vorgang erfasst.", values: { includeInReport: true, attributionStatus: "existenceOnly", name: "Hampelmann" }, images: [], attachments: [] };
const qualified = globalThis.ReportReview.build({ ...base, modules: [linkedPerson, { ...unlinkedFacebook, values: { ...unlinkedFacebook.values, derivedFromId: "person-1", relationBasis: ["identifier"] } }] });
assert(!qualified.issues.some(item => item.code === "unbacked-person-attribution"));

const holderNarrative = 'Nach der dokumentierten Bewertung gehören beide Konten eindeutig derselben Person.';
const holderModule = { ...base.modules[1], narrative: holderNarrative, values: { ...base.modules[1].values, attributionStatus: 'probable' } };
const holderInput = { ...base, modules: [base.modules[0], holderModule], paragraphs: [{ moduleIds: ['b'], text: holderNarrative, status: 'probable' }] };
const legacyCodes = ['unbacked-person-attribution', 'assessment-overstatement', 'paragraph-unbacked-person-attribution', 'paragraph-assessment-overstatement'];
const checkedResult = Object.freeze({ moduleId: 'b', text: holderNarrative, current: true, accountHolderAllowed: true, ok: true, errors: Object.freeze([]) });
const withoutSharedReview = globalThis.ReportReview.build(holderInput);
for (const code of legacyCodes) assert(withoutSharedReview.issues.some(item => item.code === code), `Standalone review preserves ${code}`);
const withSharedReview = globalThis.ReportReview.build({ ...holderInput, graphReviewResults: [checkedResult] });
for (const code of legacyCodes) assert(!withSharedReview.issues.some(item => item.code === code), `Exact currently checked holder text supersedes only ${code}`);
for (const change of [{ current: false }, { accountHolderAllowed: false }, { ok: false, errors: ['Falsches Kontenpaar.'] }, { text: holderNarrative + ' Fremder Text.' }]) {
  const review = globalThis.ReportReview.build({ ...holderInput, graphReviewResults: [{ ...checkedResult, ...change }] });
  for (const code of legacyCodes) assert(review.issues.some(item => item.code === code), `Missing current exact approval preserves ${code}`);
  if (change.ok === false) assert(review.issues.some(item => item.code === 'graph-contract-violation' && item.level === 'error'));
}
const compositeParagraph = globalThis.ReportReview.build({ ...holderInput, graphReviewResults: [checkedResult], paragraphs: [{ moduleIds: ['a', 'b'], text: holderNarrative, status: 'probable' }] });
assert(compositeParagraph.issues.some(item => item.code === 'paragraph-unbacked-person-attribution'), 'One checked module cannot exempt an arbitrary multi-module paragraph');
assert(compositeParagraph.issues.some(item => item.code === 'paragraph-assessment-overstatement'));
const changedParagraph = globalThis.ReportReview.build({ ...holderInput, graphReviewResults: [checkedResult], paragraphs: [{ moduleIds: ['b'], text: holderNarrative + ' Weiterer Text.', status: 'probable' }] });
assert(changedParagraph.issues.some(item => item.code === 'paragraph-unbacked-person-attribution'), 'A different paragraph text has not been checked');

for (const narrative of ["Die Entität wurde angelegt.", "Die Entität wurde erstellt.", "Die Person wurde der Recherche hinzugefügt.", "Dem Canvas hinzugefügt.", "Personenentität", "Benutzerdefinierte Entität", "Node"]) {
  const review = globalThis.ReportReview.build({ ...base, modules: [{ ...base.modules[0], narrative }], paragraphs: [{ moduleIds: ["a"], status: "definite", text: narrative }] });
  assert(review.issues.some(item => item.code === "technical-language"), narrative);
  assert(review.issues.some(item => item.code === "paragraph-technical-language"), narrative);
}

console.log("Report-review rules: ok");

{
  const card = { ...base.modules[1], reportLabel: 'Facebook – Test', reportStatus: 'definite', narrative: 'Der Zusammenhang ist eindeutig gegeben.' };
  const second = { ...card, id:'c', reportError:true };
  const codes = modules => globalThis.ReportReview.build({ ...base, modules }).issues.map(i => i.code);
  assert.ok(!codes([card]).includes('assessment-overstatement'));
  assert.ok(codes([{ ...card, reportStatus:'probable' }]).includes('assessment-overstatement'));
  assert.ok(codes([card,second]).includes('ambiguous-label'));
  assert.ok(codes([card,second]).includes('proposal-error'));
  assert.ok(!codes([card,{ ...second, values:{ includeInReport:false } }]).includes('ambiguous-label'));
}
