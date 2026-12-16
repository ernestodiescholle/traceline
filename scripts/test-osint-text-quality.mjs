// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// OSINT text quality set (measurement, runs in npm run check): drafts for a
// marketplace-fraud structure. Prints the measures; asserts only invariants
// (every included finding has a paragraph, nothing from "nur Canvas" entities
// is quoted). With --print the paragraphs are shown.
import assert from 'node:assert/strict';
import { loadReport } from './text-quality/osint-harness.mjs';
import { marketplaceCase, osintMeasures } from './text-quality/osint-cases.mjs';

const h = loadReport();
const { project, included } = marketplaceCase(h);
const paragraphs = included.map(id => ({ id, text: h.R.graphRuleDraft(h.plan(project, id)) }));
for (const { id, text } of paragraphs) assert.ok(text.trim(), `${id}: paragraph exists`);
// The data leak entry is "nur Canvas": its service list is never quoted.
assert.ok(paragraphs.every(({ text }) => !text.includes('Shop A, Forum B')), 'canvas-only content stays out');
if (process.argv.includes('--print')) for (const { id, text } of paragraphs) console.log(`\n[${id}] ${text}`);
console.log(`OSINT text quality (rule-based drafts): ${JSON.stringify(osintMeasures(h.R, paragraphs.map(item => item.text)))}`);
