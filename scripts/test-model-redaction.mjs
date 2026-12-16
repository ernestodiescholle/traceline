// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Opt-in, synthetic-only check against the desktop's framed local worker.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {createModelRequest, extractBoundedModelOutput, runModelWorker} from './model-test-contract.mjs';
const modelIndex = process.argv.indexOf('--model');
if (modelIndex < 0 || !process.argv[modelIndex + 1]) throw new Error('Use --model /absolute/local/model.gguf (no download).');
const model = path.resolve(process.argv[modelIndex + 1]);
const context = {};
vm.runInNewContext(fs.readFileSync('local-llm-provider.js', 'utf8'), context);
vm.runInNewContext(fs.readFileSync('report-workspace.js', 'utf8'), context);
const provider = context.LocalLlmProvider;
const recovery = process.argv.includes('--recovery');
const compact = process.argv.includes('--compact');
const fact = recovery
  ? { kind: 'facebook', label: 'Facebook', platform: 'Facebook', status: 'unresolved', values: { profileName: 'QA Beispiel', profileId: 'QA-123456' } }
  : { kind: 'tiktok', label: 'TikTok', platform: 'TikTok', status: 'unresolved', values: { username: 'talwind58', displayName: 'Tobias R.' }, relationBasis: ['username'] };
let heading = recovery ? 'Facebook – QA Beispiel' : 'Erster Profiltreffer: Tobias R.';
let sourceText = recovery ? 'Auf Facebook wurde ein Profil mit dem Anzeigenamen „QA Beispiel“ und der Kennung „QA-123456“ gefunden. Eine Zuordnung zur Person ist nicht belegt. Bei der Facebook-Kontowiederherstellung wurde festgestellt, dass zur geprüften E-Mail-Adresse ein Konto besteht; ein bestimmtes Profil konnte darüber nicht zugeordnet werden.' : 'Der Teil der E-Mail-Adresse vor dem @-Zeichen, „talwind58“, wurde als Suchbegriff genutzt. Auf TikTok fand sich ein Profil mit dem Anzeigenamen „Tobias R.“. Es zeigt ein Porträt und nennt Fotografie sowie Lindenhafen. Ob das Profil zur E-Mail-Adresse gehört, ist noch offen.';
for (const [scope, instruction] of recovery ? [
  ['text', 'Formuliere den sichtbaren Text kürzer und ohne Semikolon. Erhalte die Recovery-Prüfung und alle Einschränkungen.'],
  ['text', 'Stelle die Recovery-Prüfung an den Anfang und formuliere flüssiger. Erhalte Kennung, Anzeigename und die Grenzen der Zuordnung.'],
  ['text', 'Beginne den ersten Satz mit „Die Recovery-Prüfung bei Facebook ergab“. Schreibe danach einen eigenen Absatz zum gefundenen Profil. Erhalte alle Fakten und Zuordnungsgrenzen.'],
] : compact ? [
  ['text', 'Formuliere das bitte deutlich kürzer, kompakter und ohne Semikolon. Erhalte den Suchweg, den Benutzernamen, den Anzeigenamen und die offene Zuordnung.'],
] : [
  ['text', 'Ersetze die Formulierung „aus dem lokalen Teil“ durch verständliche Alltagssprache. Alle Aussagen bleiben erhalten.'],
  ['text', 'Formuliere den aktuellen Text in zwei flüssigen Sätzen. Beginne mit „Die Suche“. Die Einschränkung bleibt erhalten.'],
  ['heading', 'Formuliere die Überschrift neu. Beginne mit „TikTok“ und behalte den Anzeigenamen.'],
  ['both', 'Formuliere Überschrift und Text flüssiger. Die Überschrift beginnt mit „Profilfund“. Erhalte alle Aussagen und Einschränkungen.'],
]) {
  const options = { task: 'editSection', scope, instruction, heading, sourceText };
  for (let attempt = 0; attempt < 2; attempt += 1) {
  const messages = provider.buildMessages(fact, options);
  const start = Date.now();
  const output = await runModelWorker(createModelRequest({modelPath:model, system:messages.systemPrompt, user:messages.userPrompt}));
  const raw = extractBoundedModelOutput(output);
  const review = provider.reviewSectionOutput(raw, fact, options);
  if (review.ok && context.ReportWorkspace.isUnchangedProposal({ kind: 'module', target: scope, original: { heading, text: sourceText } }, review)) {
    review.ok = false;
    review.errors.push('Der ausgewählte Inhalt wurde nicht verändert. Setze den Änderungsauftrag sichtbar um.');
  }
  console.log(JSON.stringify({ scope, attempt: attempt + 1, instruction, elapsedMs: Date.now() - start, raw, ...review }));
  if (review.ok) { heading = review.heading; sourceText = review.text; break; }
  if (attempt === 1) process.exitCode = 1;
  options.validationFeedback = review.errors;
  }
}
