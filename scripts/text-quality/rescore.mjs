// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Re-scores a saved model run with the current measures (no model needed).
import fs from 'node:fs';
import { CASES } from './cases.mjs';
import { factsKept, summarize } from './measure.mjs';
for (const file of process.argv.slice(2)) {
  const run = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const row of run.rows) {
    const card = CASES.find(item => item.id === row.caseId).cards.find(item => item.id === row.cardId);
    row.kept = row.issues.includes('noAnswer') ? 0 : factsKept(row.text, card.facts);
  }
  const summary = { ...summarize(run.rows), answered: run.summary.answered, medianMs: run.summary.medianMs, summaries: run.summary.summaries };
  console.log(`${run.model}: ${JSON.stringify(summary)}`);
}
