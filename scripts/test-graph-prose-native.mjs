// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Opt-in synthetic-only diagnostic: production browser handlers and review ->
// the private stdio worker -> an explicitly supplied local GGUF. This is not a
// native Tauri UI/platform approval. No application case store is opened.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createModelRequest, runModelWorker, extractBoundedModelOutput } from './model-test-contract.mjs';

const args = process.argv.slice(2);
const option = name => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const model = option('--model');
if (!model || !path.isAbsolute(model) || !fs.statSync(model, { throwIfNoEntry: false })?.isFile() || !/\.gguf$/iu.test(model)) {
  throw Error('Explicit --model /absolute/existing.gguf required; no discovery or download is performed');
}
const port = Number(option('--port') || 4197);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid explicit diagnostic port');
const repo = fileURLToPath(new URL('..', import.meta.url));
const origin = `http://127.0.0.1:${port}`;
const abort = new AbortController();
const server = spawn(process.execPath, ['serve.mjs'], { cwd: repo, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
const ready = new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(Error('Own synthetic server did not start')), 10000);
  let output = '', errorOutput = '';
  server.stdout.on('data', bytes => {
    output += bytes.toString();
    if (output.includes(`TraceLine: ${origin}`)) { clearTimeout(timeout); resolve(); }
  });
  server.stderr.on('data', bytes => { errorOutput = (errorOutput + bytes.toString()).slice(-2000); });
  server.once('error', error => { clearTimeout(timeout); reject(error); });
  server.once('exit', code => { clearTimeout(timeout); reject(Error(`Own synthetic server exited (${code}): ${errorOutput}`)); });
});
let browser;
const summaries = [];
const interrupted = () => abort.abort();
process.once('SIGINT', interrupted);
process.once('SIGTERM', interrupted);

try {
  await ready;
  browser = await chromium.launch();
  const browserContext = await browser.newContext(); // Fresh, ephemeral storage.
  await browserContext.route('**/*', route => route.request().url().startsWith(`${origin}/`) ? route.continue() : route.abort());
  const page = await browserContext.newPage();
  page.setDefaultTimeout(10000);
  let calls = [];
  await page.exposeFunction('syntheticProseWorker', async parameters => {
    const record = { system: parameters.systemPrompt, instruction: parameters.userPrompt,
      maxTokens: parameters.maxTokens, seed: 4294967295, topK: 40 };
    calls.push(record);
    const started = Date.now();
    try {
      const request = createModelRequest({ modelPath: model, system: record.system, user: record.instruction,
        maxTokens: record.maxTokens, seed: record.seed, topK: record.topK });
      const frame = await runModelWorker(request, { timeoutMs: 240000, signal: abort.signal });
      record.raw = frame.content;
      record.finishReason = frame.finishReason;
      record.normalized = extractBoundedModelOutput(frame);
      return record.normalized;
    } catch (error) {
      record.error = error.message;
      throw error;
    } finally { record.elapsedMs = Date.now() - started; }
  });
  await page.addInitScript(modelPath => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.__TAURI__ = { core: { invoke: async (command, parameters) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: modelPath }, status: 'ready' });
      if (command === 'local_llm_generate') return window.syntheticProseWorker(parameters);
      if (command === 'load_case_projects') return [];
      // Native reads/writes are inert in this synthetic browser context.
      return null;
    } } };
  }, model);
  await page.goto(origin);
  await page.evaluate(async () => {
    await refreshLocalLlmStatus();
    window.proseReviews = [];
    const originalReview = LocalLlmProvider.reviewOutput;
    LocalLlmProvider.reviewOutput = (...parameters) => {
      const result = originalReview(...parameters);
      window.proseReviews.push({ text: parameters[0], task: parameters[2]?.task || 'graph', ok: result.ok,
        errors: result.errors, warnings: result.warnings, findings: result.findings });
      return result;
    };
  });

  for (const step of ['account-holder-definite', 'display-name-probable', 'no-released-link', 'withdrawn-edge']) {
    calls = [];
    const result = await page.evaluate(async step => {
      window.proseReviews = [];
      const display = step === 'display-name-probable';
      const source = display
        ? { id: 'instagram-qa', type: 'instagram', values: { username: '@lukas_t', displayName: 'Lukas Test', profileId: '532525' } }
        : { id: 'knuddels-qa', type: 'genericAccount', values: { platform: 'Knuddels', accountCategory: 'Community', username: 'lukas_t' } };
      const target = display
        ? { id: 'tiktok-qa', type: 'tiktok', values: { username: '@lukas_foto_qa', displayName: 'Lukas Test', profileId: '84261001', url: 'https://www.tiktok.com/@lukas_foto_qa' } }
        : { id: 'twitch-qa', type: 'genericAccount', values: { platform: 'Twitch', accountCategory: 'Creator / Streaming', username: 'Lukas_t', displayName: 'Lukas Test', profileId: '3213414', url: 'https://www.twitch.tv/Lukas_t' } };
      project = normalizeProject({ id: `synthetic-prose-${step}`, version: 6,
        case: { caseNumber: `SYNTHETIC-PROSE-${step}` },
        modules: [source, target].map(module => ({ ...module, narrative: 'Bewusst verwendeter früherer Text.', autoText: false, images: [], attachments: [] })),
        canvas: { connections: [], positions: {}, coordinateVersion: 2 } });
      workView = 'canvas';
      const m = project.modules[1];
      m.values.internalNotes = 'INTERNAL-ONLY-SYNTHETIC-DO-NOT-REPORT';
      if (!display && step !== 'no-released-link') m.values.reportManualFacts = ['Der Knuddels Account ist auf dem Twitch Account verlinkt'];
      syncReportGraph();
      connectCanvasNodes(source.id, target.id);
      m.values.relationType = 'derived';
      m.values.relationBasis = [display ? 'displayName' : 'username'];
      m.values.relationEvaluation = { version: 1, sourceId: source.id, targetId: target.id,
        status: display ? 'probable' : 'definite', scope: 'accountHolder' };
      syncReportGraph();
      let previouslyAccepted = null;
      if (step === 'withdrawn-edge') {
        // Exercise actual acceptance before withdrawing the edge. The accepted
        // text is deliberately retained until the later explicit acceptance.
        requestReportGraphProposal(m);
        openModuleDetails(m.id, 'report');
        document.querySelector(`[data-graph-proposal="${m.id}"] [data-graph-accept]`).click();
        previouslyAccepted = m.narrative;
        removeCanvasConnection(m.id);
      }
      syncReportGraph();
      const before = m.narrative;
      let error = '';
      try {
        requestReportGraphProposal(m);
        openModuleDetails(m.id, 'report');
        await refineGraphProposal(m.id);
      } catch (caught) { error = String(caught?.message || caught); }
      const entry = project.report.graph.sections[m.id], plan = syncReportGraph().plans.get(m.id);
      const rule = ReportText.graphRuleDraft(plan), candidate = entry.proposal ? JSON.parse(JSON.stringify(entry.proposal)) : null;
      const contract = ReportText.graphContract(plan);
      const review = text => LocalLlmProvider.reviewOutput(text, reportFactFromModule(m), { sourceText: rule, reportPlan: plan });
      const negativeReviews = [];
      if (candidate && step === 'no-released-link') negativeReviews.push({ reason: 'No source licenses an account hyperlink',
        ...review(`${candidate.text} Das Twitch-Konto verlinkt das Knuddels-Konto.`) });
      if (candidate && step === 'withdrawn-edge') negativeReviews.push(
        { reason: 'Removed research edge must not survive old prose',
          ...review(`${candidate.text} Die Recherche führte vom Knuddels-Konto „lukas_t“ zum Twitch-Konto „Lukas_t“.`) },
        { reason: 'Removed edge no longer licenses a holder assessment',
          ...review(`${candidate.text} Beide Konten gehören eindeutig derselben Person.`) });
      const beforeAccept = m.narrative;
      const candidateReview = candidate ? review(candidate.text) : null;
      const generationError = error || entry.error || '';
      // Actual production button handler, including displayed proposal identity
      // and fingerprint checks, not a parallel assignment to narrative.
      if (candidate) {
        openModuleDetails(m.id, 'report');
        document.querySelector(`[data-graph-proposal="${m.id}"] [data-graph-accept]`).click();
      }
      const after = m.narrative;
      return { step, moduleId: m.id, before, beforeAccept, after, previouslyAccepted, rule,
        planFingerprint: plan.inputFingerprint, relations: plan.sectionRelations,
        contract: { version: contract.version, facts: contract.facts }, candidate, candidateReview,
        actualAccepted: Boolean(candidate && after === candidate.text), negativeReviews,
        reviews: window.proseReviews, error: generationError,
        storage: { isolated: true, caseId: project.id, moduleCount: project.modules.length,
          releasedNotes: m.values.reportManualFacts, internalNoteStillStored: m.values.internalNotes === 'INTERNAL-ONLY-SYNTHETIC-DO-NOT-REPORT' } };
    }, step);
    const problems = [];
    const verify = action => { try { action(); } catch (error) { problems.push(error.message); } };
    verify(() => assert.equal(result.beforeAccept, result.before, 'Generation changed used narrative before explicit acceptance'));
    verify(() => assert.equal(result.candidate?.provider, 'localLlm', 'No successfully checked real-model candidate'));
    verify(() => assert.equal(result.candidateReview?.ok, true, 'Actual candidate failed review'));
    verify(() => assert.equal(result.actualAccepted, true, 'Production acceptance did not apply the shown candidate'));
    verify(() => assert(result.after.includes(step === 'display-name-probable' ? '84261001' : '3213414'), 'Target ID must be preserved'));
    verify(() => assert(result.after.includes(step === 'display-name-probable' ? 'https://www.tiktok.com/@lukas_foto_qa' : 'https://www.twitch.tv/Lukas_t'), 'Profile URL must be preserved'));
    verify(() => assert(result.after.includes('Lukas Test'), 'Display name must be preserved'));
    verify(() => assert.doesNotMatch(result.after, /INTERNAL-ONLY-SYNTHETIC/iu));
    for (const negative of result.negativeReviews) verify(() => assert.equal(negative.ok, false, negative.reason));
    if (step === 'no-released-link') verify(() => assert.doesNotMatch(result.after, /verlinkt|gegenseitig|beidseitig/iu));
    if (step === 'withdrawn-edge') {
      verify(() => assert.equal(result.before, result.previouslyAccepted, 'Removing an edge rewrote the accepted text'));
      verify(() => assert.equal(result.relations.length, 0));
      verify(() => assert.doesNotMatch(result.after, /führte|derselben Person|gleiche Person/iu));
    }
    console.log(JSON.stringify({ model: path.basename(model), transport: 'production-browser-to-private-stdio-worker',
      ...result, calls, pass: problems.length === 0, problems }));
    summaries.push({ step, pass: problems.length === 0, modelCalls: calls.length, problems });
  }
  console.log(JSON.stringify({ summary: summaries, pass: summaries.every(result => result.pass), syntheticOnly: true,
    nativeTauriUiValidated: false }));
  if (summaries.some(result => !result.pass)) process.exitCode = 1;
} finally {
  abort.abort();
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) server.kill();
  process.removeListener('SIGINT', interrupted);
  process.removeListener('SIGTERM', interrupted);
}
