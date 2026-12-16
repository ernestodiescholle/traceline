// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const context = {};
context.globalThis = context;
vm.runInNewContext(fs.readFileSync(new URL("../report-workspace.js", import.meta.url), "utf8"), context);
const workspace = context.ReportWorkspace;

const modules = [
  { id: "a", values: { includeInReport: true } },
  { id: "b", values: { includeInReport: false } },
  { id: "c", values: {} },
];
assert.equal(JSON.stringify(workspace.counts(modules)), JSON.stringify({ all: 3, included: 2, excluded: 1 }));
assert.equal(JSON.stringify(workspace.filterModules(modules, "included").map((item) => item.id)), JSON.stringify(["a", "c"]));
assert.equal(JSON.stringify(workspace.filterModules(modules, "excluded").map((item) => item.id)), JSON.stringify(["b"]));

const legacy = workspace.normalizeDocument({});
assert.equal(legacy.intro.text, "");
assert.equal(legacy.conclusion.provider, "manual");
assert.equal(legacy.includeEvidenceAppendix, true);
assert.equal(legacy.includeConfidenceScores, true);
assert.equal(legacy.transitions.length, 0);
assert.equal(workspace.normalizeDocument({ includeEvidence: false }).includeEvidenceAppendix, false);
assert.equal(workspace.normalizeDocument({ includeEvidence: false, includeEvidenceAppendix: true }).includeEvidenceAppendix, true);
assert.equal(workspace.normalizeDocument({ includeConfidenceScores: false }).includeConfidenceScores, false);

const report = {
  intro: { text: "Manuelle Einleitung", provider: "manual" },
  transitions: [
    { id: "t1", beforeId: "a", afterId: "c", text: "Dokumentierter Übergang", provider: "localLlm" },
    { id: "t2", beforeId: "c", afterId: "a", text: "Alte Reihenfolge", provider: "manual" },
  ],
};
const current = workspace.markTransitionValidity(report, [modules[0], modules[2]], () => "führte zu");
assert.equal(current.transitions[0].stale, false);
assert.equal(current.transitions[1].stale, true);
const missingRelation = workspace.markTransitionValidity(report, [modules[0], modules[2]], () => "");
assert.equal(missingRelation.transitions[0].stale, true);
assert.equal(missingRelation.intro.text, "Manuelle Einleitung");

const language = workspace.markTransitionValidity({ transitions: [{ id: "language", beforeId: "a", afterId: "c", text: "Ein weiterer Abschnitt betrifft das Profil.", provider: "localLlm", kind: "language" }] }, [modules[0], modules[2]]);
assert.equal(language.transitions[0].stale, false, "Sprachlicher Übergang braucht keine Canvas-Kante.");
assert.equal(workspace.markTransitionValidity(language, [modules[2], modules[0]]).transitions[0].stale, true);
assert.equal(workspace.normalizeDocument(report).transitions[0].kind, "relation", "Alte fachliche Übergänge behalten ihre Beziehungsprüfung.");

const jobs = ["a", "b", "c"].map(key => ({ key, kind: "document", original: { text: `Alt ${key}` } }));
const result = await workspace.createRedactionProposals(jobs, async (job, proposals) => {
  if (job.key === "b") throw new Error("Faktenprüfung fehlgeschlagen");
  if (job.key === "c") assert.equal(proposals[0].suggestion.text, "Neu a");
  return { text: `Neu ${job.key}` };
});
assert.equal(result.proposals.length, 2);
assert.equal(result.errors.length, 1);
const unchanged = await workspace.createRedactionProposals(jobs, async job => ({ text: job.original.text }));
assert.equal(unchanged.proposals.length, 0, "Identical model replies are not actionable proposals.");
assert.equal(unchanged.errors.length, 3);
assert.equal(workspace.isUnchangedProposal({ kind: 'document', original: { text: 'Satz eins. Satz zwei.' } }, { text: 'Satz eins.\n\nSatz zwei.' }), false, 'Intentional paragraphs are not a no-op.');
assert.equal(jobs[0].text, undefined, "Stapel verändert die Ausgangsdaten nicht.");
let stop = false;
let calls = 0;
const cancelled = await workspace.createRedactionProposals(jobs, async () => { calls += 1; stop = true; return { text: "nicht übernehmen" }; }, { shouldStop: () => stop });
assert.equal(calls, 1);
assert.equal(cancelled.proposals.length, 0, "Nach Abbruch keinen verspäteten Vorschlag übernehmen.");

const migrationModules = [{ id: "a", narrative: "A", values: {} }, { id: "c", narrative: "C", values: {} }];
const retire = (doc) => workspace.retireTransitions(doc, migrationModules, () => "führte zu", m => m.narrative, (m, text, provider) => { m.narrative = text; m.autoText = false; m.values.narrativeProvider = provider; });
const retired = retire(report);
assert.equal(migrationModules[1].narrative, "Dokumentierter Übergang\n\nC");
assert.equal(migrationModules[1].autoText, false);
assert.equal(migrationModules[0].narrative, "A", "Veraltete Übergänge werden nicht in den Bericht eingefügt.");
assert.equal(retired.transitions.length, 0);
assert.equal(retired.legacyTransitions.length, 2, "Auch veraltete Originaltexte bleiben wiederherstellbar.");
assert.equal(retire(retired).legacyTransitions.length, 2, "Migration ist beim erneuten Öffnen idempotent.");
assert.equal(migrationModules[1].narrative, "Dokumentierter Übergang\n\nC");
assert.equal(workspace.normalizeDocument(retired).legacyTransitions[0].migratedToModule, "c");
console.log("Report workspace normalization, filters, legacy transition migration and proposal queue: ok");
