// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Text quality set, model part (opt-in): every draft of the 20 synthetic cases
// is smoothed by a local GGUF model through the app's own prompts and checked
// like in the app. Usage: node scripts/text-quality/run-model.mjs --model /abs/file.gguf [--limit N]
// Writes tmp/text-quality/<date>-<model>.json and prints the summary.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { CASES, caseProject } from './cases.mjs';
import { factsKept, summarize } from './measure.mjs';
import { createModelRequest, runModelWorker } from '../model-test-contract.mjs';

const arg = name => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : '';
const model = arg('--model');
if (!model || !path.isAbsolute(model) || !fs.existsSync(model)) throw Error('--model /absolute/file.gguf required');
const limit = Number(arg('--limit')) || Infinity;
const context = {};
vm.runInNewContext(fs.readFileSync(new URL('../../investigation-report.js', import.meta.url), 'utf8'), context);
const IR = context.InvestigationReport;
const ask = async (messages, maxTokens) => {
  const started = Date.now();
  try {
    const frame = await runModelWorker(createModelRequest({ modelPath: model, system: messages.systemPrompt, user: messages.userPrompt, maxTokens }), { timeoutMs: 240000 });
    return { raw: String(frame.content || ''), ms: Date.now() - started };
  } catch (error) { return { raw: '', ms: Date.now() - started, error: error.code || error.message }; }
};
const rows = [], summaries = [];
for (const item of CASES.slice(0, limit)) {
  const project = caseProject(item);
  const outline = IR.buildOutline(project);
  for (const entry of outline.entries) {
    const card = item.cards.find(candidate => candidate.id === entry.card.id);
    const draft = IR.proposeParagraph(entry, outline);
    const answer = await ask(IR.smoothMessages(entry, outline, draft), 512);
    const text = IR.modelText(answer.raw);
    const issues = text ? IR.checkParagraph(text, entry, outline, { baseline: draft }).map(issue => issue.code) : ['noAnswer'];
    rows.push({ caseId: item.id, cardId: card.id, start: !entry.predecessors.length, draft, text: text || draft, facts: card.facts.length, kept: text ? factsKept(text, card.facts) : 0, issues, ms: answer.ms, error: answer.error });
    process.stdout.write('.');
  }
  const messages = IR.resultsMessages(project, { paragraphs: {} }, outline);
  const answer = await ask(messages, 384);
  const text = IR.modelText(answer.raw);
  summaries.push({ caseId: item.id, text, issues: text ? IR.checkResults(text, project, { paragraphs: {} }, outline).map(issue => issue.code) : ['noAnswer'], ms: answer.ms });
  process.stdout.write('S');
}
const summary = summarize(rows);
summary.answered = `${rows.filter(row => !row.issues.includes('noAnswer')).length}/${rows.length}`;
summary.medianMs = rows.map(row => row.ms).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
summary.summaries = { answered: `${summaries.filter(row => row.text).length}/${summaries.length}`, withIssues: summaries.filter(row => row.issues.length).length };
const out = path.resolve(import.meta.dirname, '../../tmp/text-quality');
fs.mkdirSync(out, { recursive: true });
const file = path.join(out, `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}-${path.basename(model, '.gguf')}.json`);
fs.writeFileSync(file, JSON.stringify({ model: path.basename(model), summary, rows, summaries }, null, 1));
console.log(`\n${path.basename(model)}: ${JSON.stringify(summary)}\n${path.relative(process.cwd(), file)}`);
