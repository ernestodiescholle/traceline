// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Text quality set, rule-based part (runs in npm run check): every draft keeps
// its facts and passes the rule check. Prints the measures used to compare
// wording changes; the model part is scripts/text-quality/run-model.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { CASES, caseProject } from './text-quality/cases.mjs';
import { factsKept, summarize } from './text-quality/measure.mjs';

const context = {};
vm.runInNewContext(fs.readFileSync(new URL('../investigation-report.js', import.meta.url), 'utf8'), context);
const IR = context.InvestigationReport;
assert.equal(CASES.length, 20);
const rows = [];
for (const item of CASES) {
  const project = caseProject(item);
  const outline = IR.buildOutline(project);
  for (const entry of outline.entries) {
    const card = item.cards.find(candidate => candidate.id === entry.card.id);
    const text = IR.proposeParagraph(entry, outline);
    const issues = IR.checkParagraph(text, entry, outline).map(issue => issue.code);
    rows.push({ caseId: item.id, cardId: card.id, start: !entry.predecessors.length, text, facts: card.facts.length, kept: factsKept(text, card.facts), issues });
    assert.equal(factsKept(text, card.facts), card.facts.length, `${item.id}/${card.id}: draft loses facts: ${text}`);
    assert.deepEqual(JSON.parse(JSON.stringify(issues)), [], `${item.id}/${card.id}: draft fails the rule check: ${text}`);
  }
}
const summary = summarize(rows);
if (process.argv.includes('--print')) for (const row of rows) console.log(`${row.caseId}/${row.cardId}: ${row.text}`);
console.log(`Text quality (rule-based drafts): ${JSON.stringify(summary)}`);
