// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Explicit opt-in, entirely synthetic input. Never reads case stores or settings.
import assert from 'node:assert/strict';
import path from 'node:path';
import '../local-llm-provider.js';
import { createModelRequest, extractBoundedModelOutput, runModelWorker } from './model-test-contract.mjs';
const at = process.argv.indexOf('--model');
assert(at >= 0 && process.argv[at + 1], 'Use --model /absolute/local/model.gguf');
const modelPath = path.resolve(process.argv[at + 1]);
const provider = globalThis.LocalLlmProvider;
const fact = { kind: 'document', label: 'Dokument / Datei', status: 'existenceOnly', values: { title: 'Übermittelte Anzeige' } };
const sourceText = 'Ina Lohwald berichtete von einem möglichen Betrug bei einem Onlinekauf. Nach ihren Angaben bezahlte sie am 14.09.2026 für ein Digitalpiano 635 Euro. Sie habe weder das Instrument erhalten noch eine Antwort auf ihre Nachfrage bekommen. Als Beleg legte sie die Anzeige „anzeige-3071“ vor. Sie nannte „linsenhof31“ als Verkäuferkennung und „talwind58@example.org“ als Kontaktadresse. Im Chat sei der 07.11.1985 als Geburtsdatum genannt worden. Die öffentliche Recherche bestätigt weder die Zahlung noch die ausgebliebene Lieferung oder die Angaben aus dem Chat unabhängig von ihrer Schilderung.';
const options = { task: 'editSection', scope: 'text', heading: 'Anlass und Ausgangsinformationen', sourceText, instruction: 'Formuliere den Absatz flüssiger.' };
let passed = false;
for (let attempt = 1; attempt <= 2; attempt++) {
  const messages = provider.buildMessages(fact, options);
  const started = Date.now();
  const frame = await runModelWorker(createModelRequest({ modelPath, system: messages.systemPrompt, user: messages.userPrompt }));
  const review = provider.reviewSectionOutput(extractBoundedModelOutput(frame), fact, options);
  console.log(JSON.stringify({model: path.basename(modelPath), attempt, elapsedMs: Date.now() - started, ...review}));
  if (review.ok) {
    assert.notEqual(review.text, sourceText, 'The task must actually rewrite the paragraph');
    assert.match(review.text, /Betrug/i);
    assert.match(review.text, /(?:gab an|Angaben|zeigte an|berichtete|erklärte)/i);
    assert.match(review.text, /14\.09\.2026/);
    assert.match(review.text, /07\.11\.1985/);
    assert.equal(options.sourceText, sourceText, 'Original stays unchanged until user acceptance');
    passed = true; break;
  }
  options.validationFeedback = review.errors;
}
assert(passed, 'Manual-source native rewrite did not pass the existing validation');
console.log('NATIVE MANUAL SOURCE AUTOMATED CHECKS: PASS (synthetic input, proposal only; inspect semantics separately).');
