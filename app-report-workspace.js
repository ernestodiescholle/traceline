// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// TraceLine – OSINT report workspace: analysis, local redaction, block editor and module list.
// Classic script, loaded before app.js; shares its global scope.
const reportInlineDrafts = new WeakMap();
const reportOpenSections = new WeakMap();
const reportParagraphReviewMessage = "Die Recherchegrundlage hat sich geändert. Bitte prüfe den verwendeten Absatz.";

function openReportSections() {
  if (!reportOpenSections.has(project)) reportOpenSections.set(project, new Set());
  return reportOpenSections.get(project);
}

function reportEditorSource(module) {
  return { heading: usedReportHeading(module), text: reportModuleText(module) };
}

function paragraphReviewKey(module, entry) {
  return ReportWorkspace.inputFingerprint([entry.currentInputFingerprint, reportModuleText(module)]);
}

function paragraphReviewed(module, entry) {
  return Boolean(entry?.reviewedParagraph && entry.reviewedParagraph === paragraphReviewKey(module, entry));
}

function openReportChanges() {
  const changes = [];
  for (const m of reportIncludedModules()) {
    if (isDocumentBlock(m)) continue;
    const entry = project.report.graph?.sections[m.id];
    const text = reportModuleText(m);
    if (entry?.proposal || reportParagraphNeedsReview(m) || !text.trim())
      changes.push({id:m.id,source:'Recherche',title:usedReportHeading(m),before:text,after:entry?.proposal?.text || ''});
  }
  if (reportRedactionSession?.projectId === project.id) {
    for (const {job,suggestion} of reportRedactionSession.proposals)
      changes.push({id:job.key,source:'KI',title:job.label,before:job.original.text,after:suggestion.text});
  }
  return changes;
}

function reportParagraphNeedsReview(module) {
  const entry = project.report.graph?.sections[module.id];
  return Boolean(entry?.acceptedInputFingerprint && entry.currentInputFingerprint
    && entry.acceptedInputFingerprint !== entry.currentInputFingerprint
    && module.values.includeInReport !== false && isModuleComplete(module) && reportModuleText(module).trim()
    && !paragraphReviewed(module, entry));
}

function reportParagraphJumpButton(module) {
  return `<button class="button secondary small" type="button" data-open-report-paragraph="${escapeHtml(module.id)}" data-report-case="${escapeHtml(project.id)}">Absatz öffnen</button>`;
}

function editReportParagraph(module) {
  if (!reportInlineDrafts.has(module)) reportInlineDrafts.set(module, { original: reportEditorSource(module) });
  selectReportContext(module.id);
  renderModules();
  const editor = reportModuleCard(module.id)?.querySelector("[data-report-narrative]");
  editor?.focus({ preventScroll: true });
  editor?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function openReportParagraph(button) {
  const module = project.modules.find(item => item.id === (button.dataset.openReportParagraph || button.dataset.openReportDetails));
  if (button.dataset.reportCase !== project.id || !hasOsintReport() || !module || isDocumentationWorkCard(module)) return;
  if (!elements.previewOverlay.hidden) {
    if (DocumentEditor.openReview(module,button.hasAttribute("data-open-report-details"))) return;
    closePreview({ restoreFocus: false });
  }
  if (button.hasAttribute("data-open-report-details")) return openModuleDetails(module.id, "data");
  if (reportListFilter === "excluded") reportListFilter = "included";
  setWorkView("report", false);
  selectedModuleId = module.id;
  editReportParagraph(module);
}

function renderWorkContent() {
  renderModules();
}

function buildReportAnalysis() {
  const plans = syncReportGraph()?.plans;
  const completeReportModules = reportIncludedModules();
  const plannedParagraphs = completeReportModules.map(module => {
    const fact = reportFactFromModule(module);
    return { id: module.id, moduleIds: [module.id], title: usedReportHeading(module, fact), text: reportModuleText(module), style: fact.style, status: fact.status };
  });
  // Bind the shared contract result to the exact text used below. Review never
  // accepts a proposal or changes the used narrative on its own.
  const inputHints = [];
  const graphReviewResults = plannedParagraphs.map(paragraph => {
    const plan = plans?.get(paragraph.id), entry = project.report.graph?.sections[paragraph.id];
    if (!plan) return null;
    const review = ReportText.reviewGraphContract(paragraph.text, plan);
    for (const hint of ReportText.graphInputHints(plan, review.conflicts)) {
      inputHints.push({ ...hint, moduleId: paragraph.id });
    }
    return Object.freeze({ moduleId: paragraph.id, text: paragraph.text.trim(), ok: review.ok, exactGrades: review.exactGrades,
      current: entry?.status === 'CURRENT' && entry.acceptedInputFingerprint === plan.inputFingerprint
        && entry.currentInputFingerprint === plan.inputFingerprint,
      accountHolderAllowed: plan.sectionRelations.some(edge => edge.accountHolderAllowed),
      errors: Object.freeze([...review.errors]) });
  }).filter(Boolean);
  return ReportReview.build({
    caseData: project.case,
    caseRootId: CASE_ROOT_ID,
    inputHints: Object.freeze(inputHints),
    connections: project.canvas.connections,
    paragraphs: plannedParagraphs,
    graphReviewResults: Object.freeze(graphReviewResults),
    modules: reportListModules().map((module) => ({
      ...module,
      reportStatus: reportFactFromModule(module).status,
      reportLabel: moduleDisplayLabel(module) + " – " + moduleTitle(module),
      reportError: project.report.graph?.sections[module.id]?.status === "ERROR" && !project.report.graph.sections[module.id].proposal,
      narrative: reportModuleText(module),
      complete: isModuleComplete(module),
      images: module.images || [],
      attachments: module.attachments || [],
    })),
  });
}

function reportIssueIcon(level) {
  return level === "error" ? "!" : level === "warning" ? "△" : level === "ok" ? "✓" : "i";
}

function reportIncludedModules() {
  return reportListModules().filter((module) => module.values.includeInReport !== false && isModuleComplete(module));
}

function documentedTransitionRelation(before, after) {
  if (after?.values.derivedFromId === before?.id) {
    return after.values.connectionLabel?.trim() || relationTypeDefinition(after.values.relationType || "derived").report;
  }
  const extra = project.canvas.connections.find((connection) => connection.includeInReport === true
    && ((connection.sourceId === before?.id && connection.targetId === after?.id) || (connection.sourceId === after?.id && connection.targetId === before?.id))
    && connection.connectionLabel?.trim());
  return extra?.connectionLabel?.trim() || "";
}

function retireLegacyReportTransitions() {
  project.report ||= normalizeReportDocument();
  if (!project.report.transitions.length) return;
  project.report = ReportWorkspace.retireTransitions(project.report, reportIncludedModules(), documentedTransitionRelation, reportModuleText, setReportModuleText);
}

function reportLlmUnavailableReason() {
  if (!isDesktopApp) return "Die lokale Redaktionshilfe ist in der Desktop-App verfügbar.";
  if (textGenerationSettings.provider !== "localLlm") return "Regelbasierter Modus aktiv. Für diese Redaktionshilfe in den Einstellungen „Lokales Sprachmodell“ wählen. Vorhandene Texte bleiben erhalten.";
  if (!textGenerationSettings.model || !["available", "ready"].includes(textGenerationSettings.status) || !textGenerationSettings.runtimeAvailable) return "Bitte zuerst ein lokales Modell in den Einstellungen einrichten und testen.";
  return "";
}

// A document paragraph has no Canvas card. Jumps lead to its place in the report.
function showReportDocumentBlock(id) {
  reportListFilter = "all";
  reportContextSelections.set(project.id, id);
  setWorkView("report");
  const button = reportModuleCard(id)?.querySelector("[data-focus-report-context]");
  button?.focus({ preventScroll: true });
  button?.scrollIntoView({ block: "center" });
}

function usedReportHeading(module, fact = reportFactFromModule(module)) {
  if (module.type === "freeText" && module.values.documentOnly === true) return String(module.values.reportHeading || "").trim();
  const entry = project.report.graph?.sections[module.id];
  if (!fact.hasCustomHeading && typeof entry?.acceptedHeading === 'string' && entry.acceptedInputFingerprint !== entry.currentInputFingerprint) return entry.acceptedHeading;
  if (!fact.hasCustomHeading && module.autoText !== false && !module.narrative && entry?.legacy && entry.legacyText && entry.legacyHeading) return entry.legacyHeading;
  return fact.heading;
}

function reportModuleText(module) {
  if (module.narrative || module.autoText === false) return module.narrative || "";
  const entry = project.report.graph?.sections[module.id];
  if (entry?.legacy && typeof entry.legacyText === "string") return entry.legacyText;
  return !entry || entry.acceptedInputFingerprint === entry.currentInputFingerprint ? generateNarrative(module) : "";
}

function reportAssignment(caseData) {
  const standard = typeof caseData.standardAssignment === "string" ? caseData.standardAssignment.trim() : STANDARD_ASSIGNMENT;
  return [standard, String(caseData.assignmentSupplement || "").trim()].filter(Boolean).join("\n\n");
}

async function requestLocalLlmText(messages, maxTokens) {
  if (localLlmGenerationActive) throw new Error("Das lokale Modell bearbeitet bereits einen Auftrag. Bitte warte, bis dieser abgeschlossen ist.");
  localLlmGenerationActive = true;
  // Documentation cases use the optional documentation model when one is chosen.
  try { return await desktopInvoke("local_llm_generate", { ...messages, maxTokens, slot: typeof isDocumentationCase === "function" && isDocumentationCase() ? "documentation" : "default" }); }
  finally { localLlmGenerationActive = false; }
}

// Sentences of an accepted note merge that were not already in the previous
// report text. If the merge rewrote everything, nothing is released verbatim.
function releasedNoteContribution(mergedText, previousText) {
  const normalize = value => String(value || "").replace(/\s+/gu, " ").trim().toLocaleLowerCase("de-DE");
  const before = new Set(ReportText.splitSentences(previousText || "").map(normalize));
  return ReportText.splitSentences(mergedText || "").filter(sentence => !before.has(normalize(sentence))).join(" ").trim();
}

function setReportModuleText(module, text, provider, provenance = {}) {
  const previous = module.values.reportTextProvenance && typeof module.values.reportTextProvenance === 'object' && !Array.isArray(module.values.reportTextProvenance) ? module.values.reportTextProvenance : {};
  const nextProvenance = {
    ...previous,
    lastChange: provider,
    ...(provider === "manual" ? { manualSourceText: text } : {}),
    ...(provider === "localLlm" ? { llmSourceText: module.narrative || "" } : {}),
    ...(["transform", "noteMerge"].includes(provenance.operation) ? { operation: provenance.operation } : {}),
    ...(provenance.operation === "noteMerge" && typeof provenance.noteSourceText === "string" ? { noteSourceText: provenance.noteSourceText } : {}),
    ...(provenance.operation === "noteMerge" && typeof provenance.reportSourceText === "string" ? { reportSourceText: provenance.reportSourceText } : {}),
  };
  if (!["transform", "noteMerge"].includes(provenance.operation)) delete nextProvenance.operation;
  if (provenance.operation !== "noteMerge") {
    delete nextProvenance.noteSourceText;
    delete nextProvenance.reportSourceText;
  }
  module.values.reportTextProvenance = nextProvenance;
  // What the analyst released is the accepted, edited wording the note added
  // to the report, not the raw internal note (bullet points, working notes).
  // Projects from before the explicit release list treated the stored note
  // source as released; migrate that once, afterwards the list is authoritative.
  const releasedNotes = [Array.isArray(module.values.reportManualFacts) ? "" : previous.noteSourceText,
    provenance.operation === "noteMerge" ? releasedNoteContribution(text, provenance.reportSourceText) : ""];
  if (provenance.operation === "noteMerge") module.values.reportManualFacts ||= [];
  for (const releasedNote of releasedNotes.filter(value => typeof value === "string" && value.trim())) {
    module.values.reportManualFacts ||= [];
    if (!module.values.reportManualFacts.includes(releasedNote)) module.values.reportManualFacts.push(releasedNote);
  }
  const section = project.report.graph?.sections[module.id];
  if (section) {
    if (text !== reportModuleText(module)) delete section.reviewedParagraph;
    delete section.legacyText;
    delete section.legacyHeading;
  }
  module.narrative = text;
  module.autoText = false;
  module.values.narrativeProvider = provider;
  // Free-text modules use the same fact/export pipeline as the other modules.
  // A graph proposal may contain upstream research context. Do not feed that
  // projection back into the note's original facts on acceptance.
  if (module.type === "freeText" && provenance.operation !== "graphProposal") module.values.text = text;
  // Only a section without any accepted reference takes the first own text as
  // its basis. Typing or a redaction never acknowledges a pending research
  // update (e.g. a downgraded grade): its proposal stays until the analyst
  // explicitly accepts or discards it. Graph proposals are acknowledged by
  // acceptGraphProposal before this call.
  const cache = syncReportGraph();
  const entry = project.report.graph?.sections[module.id];
  if (entry && cache?.plans.has(module.id) && !entry.acceptedInputFingerprint) {
    entry.acceptedInputFingerprint = cache.plans.get(module.id).inputFingerprint;
    entry.currentInputFingerprint = entry.acceptedInputFingerprint;
    entry.status = "CURRENT"; entry.legacy = false;
    delete entry.proposal; delete entry.staleStatus; delete entry.rejectedInputFingerprint; delete entry.error;
  }
}

function reportRedactionJobSource(job, inOrder = null) {
  const included = reportIncludedModules();
  const rank = inOrder ? new Map(inOrder.map((id, index) => [id, index])) : null;
  const modules = rank ? [...included].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity)) : included;
  const order = modules.map((module) => module.id);
  const model = { provider: textGenerationSettings.provider, model: textGenerationSettings.model };
  if (job.kind === "module") {
    const module = project.modules.find((item) => item.id === job.key);
    return module ? { heading: usedReportHeading(module), text: reportModuleText(module), fact: LocalLlmProvider.safeFact(reportFactFromModule(module)), graphInput: syncReportGraph()?.plans.get(module.id)?.inputFingerprint, included: module.values.includeInReport !== false, order, model } : null;
  }
  const sourceText = job.key === "intro"
    ? `AUFTRAG:\n${reportAssignment(project.case)}\n\nINFORMATIONSGRUNDLAGE:\n${project.case.providedInfo || ""}`
    : modules.map(reportModuleText).filter(Boolean).join("\n\n");
  return { ...project.report[job.key], order, sourceText, model };
}

function createReportRedactionJobs(scope, target = "both", selection = null) {
  retireLegacyReportTransitions();
  const modules = scope === "all" ? reportIncludedModules() : project.modules.filter((module) => module.id === scope);
  const jobs = [];
  const add = (job) => {
    if (selection && !selection.has(job.kind + ":" + job.key)) return;
    job.original = reportRedactionJobSource(job);
    job.fingerprint = ReportWorkspace.sourceFingerprint(job.original);
    jobs.push(job);
  };
  if (scope === "all" && project.report.intro.text.trim()) add({ key: "intro", kind: "document", label: "Einleitung" });
  modules.forEach((module) => {
    add({ key: module.id, kind: "module", label: reportFactFromModule(module).heading, target });
  });
  if (scope === "all" && project.report.conclusion.text.trim()) add({ key: "conclusion", kind: "document", label: "Abschluss" });
  return jobs;
}

function reportRedactionContext(job, proposals = []) {
  const modules = reportIncludedModules();
  const index = modules.findIndex((module) => module.id === job.key);
  const opening = (module) => {
    if (!module) return "";
    const revised = proposals.find((proposal) => proposal.job.key === module.id && !proposal.suggestion.reviewIssues?.length)?.suggestion;
    return String(revised?.text || reportModuleText(module)).trim().split(/\s+/u).slice(0, 6).join(" ").slice(0, 100);
  };
  return { previousOpening: opening(job.key === "conclusion" ? modules.at(-1) : modules[index - 1]), nextOpening: opening(job.key === "intro" ? modules[0] : modules[index + 1]), use: "Nur Satzanfänge variieren; keine neuen kausalen oder inhaltlichen Verbindungen herstellen." };
}

async function generateReportRedactionProposal(job, instruction, proposals, shouldStop = () => reportRedactionSession?.cancelRequested || textGenerationSettings.provider !== "localLlm") {
  const fact = job.kind === "module" ? job.original.fact : { status:"definite", includeAssessment:false, values:{} };
  const options = { task: "editSection", scope: job.kind === "module" ? job.target : "text", heading: job.original.heading || "", sourceText: job.original.text, instruction, editorialContext: reportRedactionContext(job, proposals) };
  const plan = job.kind === 'module' ? syncReportGraph()?.plans.get(job.key) : null;
  // Always judge a module text against its current contract. Violations the
  // accepted text already contains are tolerated; only new ones are rejected,
  // so a manually changed text is never reviewed more loosely.
  if (plan?.targetObjects?.length && options.scope !== 'heading') options.reportPlan = plan;
  if (options.sourceText.length > 12000) throw new Error("Dieser Abschnitt ist für einen einzelnen lokalen Auftrag zu lang. Bitte kürze oder teile ihn zunächst manuell; es wurde nichts abgeschnitten.");
  let reviewableDraft;
  let unchanged = false;
  let headingFallback = false;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const messages = LocalLlmProvider.buildMessages(fact, options);
    if (messages.userPrompt.length > 24000) throw new Error("Dieser Baustein überschreitet das Kontextlimit des lokalen Modells. Der Text bleibt unverändert.");
    let output;
    try { output = await requestLocalLlmText(messages, 768); }
    catch (error) {
      if (!errorText(error).startsWith("MODEL_OUTPUT_INCOMPLETE:")) throw error;
      output = ""; // Same bounded format-correction retry as malformed JSON, never retry cancellation/OOM.
    }
    const review = LocalLlmProvider.reviewSectionOutput(output, fact, options);
    if (shouldStop()) throw new Error("Redaktion angehalten. Auftrag oder Quelle wurden während der Bearbeitung geändert oder der Auftrag wurde abgebrochen.");
    const notes = [...(review.notes || [])];
    if (headingFallback && !notes.length) notes.push("Überschrift unverändert – das Modell hat das Format nicht eingehalten.");
    const suggestion = { heading: review.heading, text: review.text, warnings: review.warnings, notes, headingUnchanged: headingFallback || Boolean(review.headingUnchanged) };
    const changed = !ReportWorkspace.isUnchangedProposal(job, suggestion);
    const validHeading = options.scope === "text"
      || (LocalLlmProvider.isReviewableModelDraft(review.heading, 220) && !/[\r\n]/u.test(review.heading));
    const validText = options.scope === "heading" || LocalLlmProvider.isReviewableModelDraft(review.text);
    if (review.ok && changed && validHeading && validText) return suggestion;
    unchanged = review.ok && !changed;
    if (!review.ok && changed && validHeading && validText) reviewableDraft = { ...suggestion, reviewIssues: review.errors };
    if (!review.ok && attempt > 0) {
      if (reviewableDraft) return reviewableDraft;
      if (!validHeading || !validText) throw new Error(review.errors.join(" "));
      throw new Error(localLlmReviewMessage(review));
    }
    if (review.formatError && options.scope === "both") {
      // The model did not keep the two-field format. Retry the body text alone;
      // the heading stays as it is and the proposal says so.
      headingFallback = true;
      options.scope = "text";
      options.validationFeedback = ["Gib nur den überarbeiteten Berichtstext aus, ohne Überschrift."];
      continue;
    }
    options.retryUnchanged = unchanged;
    options.validationFeedback = unchanged
      ? ["Der ausgewählte Inhalt wurde unverändert zurückgegeben. Setze den Änderungsauftrag sichtbar um."]
      : review.ok ? ["Gib den vollständigen Abschnitt als verwendbaren Berichtstext aus."] : review.errors;
  }
  if (reviewableDraft) return reviewableDraft;
  if (unchanged) throw new Error("Text unverändert: Das lokale Modell hat keine neue Fassung erstellt. Bitte den Änderungsauftrag konkretisieren.");
  throw new Error("Das lokale Modell hat den Änderungsauftrag nicht umgesetzt. Bitte den Auftrag konkretisieren.");
}

// Share the word-level comparison and warning presentation with Documentation.
function renderOsintProposedVersion(original, suggestion, actions) {
  const headingChanged = typeof suggestion.heading === "string" && suggestion.heading !== original.heading;
  const textChanged = typeof suggestion.text === "string" && suggestion.text !== original.text;
  const issues = suggestion.reviewIssues || [];
  const notes = suggestion.notes || [];
  return `<div class="investigation-new-version is-changed">
    <span class="investigation-block-label">Neue Fassung · KI <small>noch nicht übernommen</small></span>
    <div class="report-redaction-comparison">
      ${headingChanged ? `<p class="investigation-reading"><strong>Überschrift</strong> ${investigationWordDiff(original.heading, suggestion.heading)}</p>` : ""}
      ${textChanged ? `<p class="investigation-reading">${investigationWordDiff(original.text, suggestion.text)}</p>` : ""}
    </div>
    ${notes.map(note => `<p class="hint" data-proposal-note>${escapeHtml(note)}</p>`).join("")}
    ${issues.length ? `<p class="hint">Bitte mit der Recherchegrundlage abgleichen.</p><ul class="investigation-issues">${issues.map(issue => `<li>△ ${escapeHtml(issue)}</li>`).join("")}</ul>` : ""}
    ${actions ? `<div class="inspector-actions">${actions}</div>` : ""}
  </div>`;
}

function proposalCountText(count) {
  return `${count} ${count === 1 ? "Vorschlag" : "Vorschläge"}`;
}

function redactionSummaryText(session) {
  const withIssues = session.proposals.filter(({ suggestion }) => suggestion.reviewIssues?.length).length;
  const issues = withIssues ? `, davon ${withIssues} mit Prüfhinweis` : "";
  const failed = session.errors.length ? ` · ${session.errors.length} nicht bearbeitet` : "";
  return `${proposalCountText(session.proposals.length)}${issues}${failed}.`;
}

function redactionFormatting(job, suggestion) {
  const key = job.kind === 'module' ? 'module:' + job.key : job.key;
  const before = job.original.text || '', after = suggestion.text || '';
  const format = project.report.formats?.[key];
  if (job.target === 'heading' || !Array.isArray(format?.runs) ||
      format.hash !== ReportWorkspace.inputFingerprint(before) || before === after) return null;
  const styles = reportStyles(before,format);
  const runs = [];
  for (const run of format.runs) {
    if (!Array.isArray(run)) continue;
    const [start,end,code] = run;
    if (!code || styles[start] !== code || end > before.length || end <= start) continue;
    const word = before.slice(start,end);
    const pos = after.indexOf(word);
    if (pos >= 0 && pos === after.lastIndexOf(word) && before.indexOf(word) === before.lastIndexOf(word))
      runs.push([pos,pos + word.length,code]);
  }
  runs.sort((a,b) => a[0]-b[0]);
  const safe = runs.filter(([start,end],i) => (!i || runs[i-1][1] <= start) && (!runs[i+1] || runs[i+1][0] >= end));
  return {key,lost:format.runs.length-safe.length,format:{runs:safe,hash:ReportWorkspace.inputFingerprint(after)}};
}

function staleConclusion(job) {
  return job.kind === 'document' && job.key === 'conclusion' &&
    ReportWorkspace.sourceFingerprint(reportRedactionJobSource(job)) !== job.fingerprint;
}

async function renewConclusion() {
  const session = reportRedactionSession;
  if (!session || session.active) return;
  if (session.scope !== 'all') return generateReportDocumentProposal('conclusion');
  const item = session.proposals.find(p => staleConclusion(p.job));
  if (!item) return;
  const job = {...item.job};
  job.original = reportRedactionJobSource(job);
  job.fingerprint = ReportWorkspace.sourceFingerprint(job.original);
  session.active = true;
  session.cancelRequested = false;
  renderModules();
  try {
    const suggestion = await generateReportRedactionProposal(job,session.instruction,session.proposals.filter(p => p !== item));
    if (reportRedactionSession === session && !session.cancelRequested && suggestion) {
      Object.assign(item,{job,suggestion});
      session.armedProposal = null;
    }
  } catch (error) { showToast(errorText(error)); }
  finally { session.active = false; if (session === reportRedactionSession) renderModules(); }
}

function renderReportRedactionResult(scope) {
  const session = reportRedactionSession;
  if (!session || session.projectId !== project.id || session.scope !== scope) return "";
  if (!session.active && !session.proposals.length && !session.errors.length && !session.cancelRequested) return "";
  const progress = scope.startsWith("document:")
    ? `${escapeHtml(session.jobs[0]?.label || "Text")} wird erstellt …`
    : `${session.completed} / ${session.jobs.length} Abschnitte geprüft · ${escapeHtml(session.progressLabel || "Modell wird geladen")}`;
  if (session.active) return `<div class="report-redaction-progress" role="status" aria-live="polite"><strong>${session.cancelRequested ? "Wird angehalten …" : "Lokales Modell arbeitet …"}</strong><span data-redaction-progress>${progress}</span><span data-redaction-elapsed>0 Sekunden</span><button class="button secondary small" type="button" data-stop-redaction ${session.cancelRequested ? "disabled" : ""}>Generierung abbrechen</button><small>Der laufende Modellprozess wird beendet. Es wird nichts automatisch übernommen.</small></div>`;
  const checkedCount = session.proposals.filter(({ suggestion }) => !suggestion.reviewIssues?.length).length;
  const results = session.proposals.map(({ job, suggestion }, index) => {
    if (staleConclusion(job)) return '<p>Abschluss veraltet. <button type="button" class="button secondary" data-renew-conclusion>Neu erstellen</button></p>';
    const overridden = session.armedProposal === session.proposals[index];
    const actions = `<button class="button ${overridden ? "danger" : "primary"} small" type="button" data-accept-redaction="${index}">${overridden ? "Trotz Hinweis übernehmen" : "Übernehmen"}</button>
      <button class="button secondary small" type="button" data-discard-redaction-proposal="${index}">Verwerfen</button>`;
    const lost = redactionFormatting(job,suggestion)?.lost;
    const version = (lost ? '<p role="status">Nicht eindeutig zuordenbare Formatierungen entfallen bei Übernahme (' + lost + ').</p>' : '') + renderOsintProposedVersion(job.original, suggestion, actions);
    return scope === "all"
      ? `<details class="report-redaction-proposal" ${overridden || session.focusProposal === session.proposals[index] ? "open" : ""}><summary>${escapeHtml(job.label)}</summary>${version}</details>`
      : `<section class="report-redaction-proposal" aria-label="${escapeHtml(job.label)}">${version}</section>`;
  }).join("");
  return `<div class="report-redaction-result" role="region" aria-label="Redaktionsvorschläge">
    <p data-redaction-summary>${session.cancelRequested ? "Redaktion angehalten. " : ""}${redactionSummaryText(session)} Bitte Fakten und Lesefluss vor der Übernahme prüfen.</p>
    ${LocalLlmProvider.requestsSummary(session.instruction) ? '<p class="hint">Zusammenfassung angefordert: Beschreibungsdetails dürfen entfallen. Bitte vor der Übernahme vergleichen.</p>' : ""}
    <p class="hint" data-redaction-stale hidden>Auftrag oder Auswahl geändert – bitte einen neuen Vorschlag erstellen.</p>
    ${session.originalOrder ? `<div class="report-redaction-order" role="status" data-redaction-order-changed><p>Die Reihenfolge der Bausteine wurde seit den Vorschlägen geändert. Du kannst sie wiederherstellen oder die Vorschläge einzeln mit Prüfhinweis übernehmen.</p><button class="button secondary small" type="button" data-restore-redaction-order>Reihenfolge wiederherstellen</button></div>` : ""}
    ${session.errors.map((error) => `<p class="report-redaction-error">${escapeHtml(error.job.label)}: ${escapeHtml(errorText(error))}</p>`).join("")}
    ${results}
    ${scope === "all" ? `<div class="report-redaction-buttons">${checkedCount > 1 ? '<button class="button primary small" type="button" data-accept-redaction="all">Alle geprüften Vorschläge übernehmen</button>' : ""}<button class="button secondary small" type="button" data-discard-redaction>Vorschläge verwerfen</button></div>`
      : !session.proposals.length ? '<button class="button secondary small" type="button" data-discard-redaction>Hinweise schließen</button>' : ""}
  </div>`;
}

function renderRedactionChoices() {
  const items = reportIncludedModules().map(m => ['module:' + m.id,usedReportHeading(m)]);
  if (project.report.intro.text.trim()) items.unshift(['document:intro','Einleitung']);
  if (project.report.conclusion.text.trim()) items.push(['document:conclusion','Abschluss']);
  return '<details data-job-list><summary>Abschnitte auswählen (' + items.length + ')</summary>' +
    items.map(([id,text]) => '<label style="display:block"><input type="checkbox" checked data-job value="' +
      escapeHtml(id) + '"> ' + escapeHtml(text) + '</label>').join('') + '</details>';
}

function renderReportRedactionControls(module = null) {
  const scope = module?.id || "all";
  const key = `${project.id}::${scope}`;
  const draft = reportRedactionDrafts.get(key) || { target: "both", instruction: module?.values.localLlmInstruction || (module ? "Formuliere Überschrift und Berichtstext klar und sachlich. Variiere den Satzanfang; Fakten und Bewertungen bleiben erhalten." : reportRedactionInstruction) };
  const reason = reportLlmUnavailableReason();
  const busy = reportRedactionSession?.active;
  const selected = reportRedactionSession?.projectId === project.id && reportRedactionSession.scope === scope;
  const sectionKey = module ? `module:${module.id}` : "redaction";
  return `<details class="report-redaction-controls" data-redaction-scope="${escapeHtml(scope)}" data-report-section="${escapeHtml(sectionKey)}" ${selected || openReportSections().has(sectionKey) ? "open" : ""}>
    <summary>${module ? "Mit KI bearbeiten" : "Gesamten Bericht redigieren (KI)"}</summary>
    <p class="hint">${module ? "Keine Textmarkierung nötig. Die Entitätsdaten und Belege bleiben unverändert; nur die Berichtsfassung wird redigiert." : `Prüft ${reportIncludedModules().length === 1 ? "den Baustein" : `die ${reportIncludedModules().length} Bausteine`} im Bericht samt Überschriften sowie vorhandene Einleitung und Abschluss abschnittsweise mit Blick auf benachbarte Satzanfänge. Ausgeschlossene Bausteine, Quellen, Belege und Reihenfolge bleiben unverändert. Bei vielen Abschnitten kann dies mehrere Minuten dauern.`}</p>
    ${module ? `<label class="field">Bearbeiten<select data-redaction-target><option value="both" ${draft.target === "both" ? "selected" : ""}>Überschrift und Berichtstext</option><option value="heading" ${draft.target === "heading" ? "selected" : ""}>Nur Überschrift</option><option value="text" ${draft.target === "text" ? "selected" : ""}>Nur Berichtstext</option></select></label>` : ""}
    ${module ? '' : renderRedactionChoices()}
    <label class="field">Änderungsauftrag<textarea data-redaction-instruction rows="3" placeholder="Zum Beispiel: sachlicher formulieren und abwechslungsreiche Satzanfänge verwenden">${escapeHtml(draft.instruction)}</textarea></label>
    ${reason ? `<p class="hint">${escapeHtml(reason)}</p><button class="button secondary small" type="button" data-redaction-settings>Einstellungen öffnen</button>` : ""}
    <button class="button secondary small" type="button" data-start-redaction ${reason || busy ? "disabled" : ""}>${module ? "Vorschlag für diesen Baustein erstellen" : "Vorschläge für gesamten Bericht erstellen"}</button>
    ${module ? "" : renderReportRedactionResult(scope)}
  </details>`;
}

async function startReportRedaction(scope, sourceControls) {
  if (reportRedactionSession?.active) return;
  if (localLlmGenerationActive) { showToast("Bitte den laufenden Modellauftrag abwarten."); return; }
  const reason = reportLlmUnavailableReason();
  if (reason) { showToast(reason); return; }
  if (reportRedactionSession?.proposals.length && !await confirmAction("Die noch nicht übernommenen Vorschläge werden verworfen. Neue Redaktion starten?")) return;
  const controls = sourceControls || [...elements.reportCanvas.querySelectorAll("[data-redaction-scope]")].find((element) => element.dataset.redactionScope === scope);
  const instruction = controls.querySelector("[data-redaction-instruction]").value.trim();
  if (!instruction) { showToast("Bitte beschreibe die gewünschte Änderung."); return; }
  if (instruction.length > 2000) { showToast("Bitte den Änderungsauftrag auf höchstens 2.000 Zeichen kürzen. Es wurde nichts abgeschnitten."); return; }
  const selection = controls.querySelector('[data-job-list]') ?
    new Set([...controls.querySelectorAll('[data-job]:checked')].map(box => box.value)) : null;
  if (selection && !selection.size) return showToast('Bitte mindestens einen Abschnitt auswählen.');
  const jobs = createReportRedactionJobs(scope, controls.querySelector("[data-redaction-target]")?.value || "both",selection);
  if (!jobs.length) { showToast("Noch keine vollständigen Bausteine im Bericht vorhanden."); return; }
  const target = controls.querySelector("[data-redaction-target]")?.value || "both";
  reportRedactionDrafts.set(`${project.id}::${scope}`, { instruction, target });
  const session = { projectId: project.id, scope, instruction, target, jobs, proposals: [], errors: [], active: true, cancelRequested: false, completed: 0, startedAt: performance.now() };
  reportRedactionSession = session;
  renderModules();
  const timer = window.setInterval(() => {
    if (project.id !== session.projectId || textGenerationSettings.provider !== "localLlm") session.cancelRequested = true;
    document.querySelectorAll("[data-redaction-elapsed]").forEach((element) => { element.textContent = `${Math.floor((performance.now() - session.startedAt) / 1000)} Sekunden`; });
  }, 1000);
  try {
    await refreshLocalLlmStatus();
    if (reportLlmUnavailableReason()) throw new Error(reportLlmUnavailableReason());
    const result = await ReportWorkspace.createRedactionProposals(jobs, (job, proposals) => generateReportRedactionProposal(job, instruction, proposals), {
      shouldStop: () => session.cancelRequested || project.id !== session.projectId || textGenerationSettings.provider !== "localLlm",
      onProgress: ({ completed, job }) => {
        session.completed = completed;
        session.progressLabel = job.label;
        document.querySelectorAll("[data-redaction-progress]").forEach((element) => { element.textContent = `${completed} / ${jobs.length} Abschnitte geprüft · ${job.label}`; });
      },
    });
    session.proposals = result.proposals;
    session.errors = result.errors;
  } catch (error) {
    session.errors.push({ job: { label: "Redaktionshilfe" }, message: errorText(error) });
  } finally {
    window.clearInterval(timer);
    session.active = false;
    if (project.id === session.projectId) {
      renderModules();
      if (scope !== "all" && workView === "report") {
        reportModuleCard(scope)?.scrollIntoView({ block: "start" });
      }
      showToast(session.proposals.length ? "Lokale Vorschläge bereit – noch nichts übernommen" : "Keine Änderung am Bericht vorgenommen");
    }
  }
}

const REDACTION_ORDER_ISSUE = "Reihenfolge seit dem Vorschlag geändert – Übergänge zu den Nachbarabschnitten bitte prüfen.";

// True when every proposal whose source differs from its fingerprint differs
// only by the report order. Such proposals keep a review issue (two clicks,
// no bulk acceptance) and remember their original order for a restore.
function rebaseRedactionOrder(session) {
  const changed = session.proposals.filter(({ job }) => ReportWorkspace.sourceFingerprint(reportRedactionJobSource(job)) !== job.fingerprint);
  if (!changed.length) return false;
  const orderOnly = changed.every(({ job, orderRebase }) => {
    const current = reportRedactionJobSource(job);
    // Same cards in a different order only; a changed report selection is not
    // something a restore could bring back. Compare in the original order
    // with the original fingerprint, so repeated reorders are recognised too.
    const sameCards = Array.isArray(job.original.order) && current?.order.length === job.original.order.length
      && [...current.order].sort().join("\n") === [...job.original.order].sort().join("\n");
    return sameCards && ReportWorkspace.sourceFingerprint(reportRedactionJobSource(job, job.original.order)) === (orderRebase?.fingerprint ?? job.fingerprint);
  });
  if (!orderOnly) return false;
  session.originalOrder ||= [...changed[0].job.original.order];
  for (const proposal of changed) {
    const { job, suggestion } = proposal;
    proposal.orderRebase ||= { fingerprint: job.fingerprint, hadIssues: Boolean(suggestion.reviewIssues?.length) };
    job.fingerprint = ReportWorkspace.sourceFingerprint(reportRedactionJobSource(job));
    suggestion.reviewIssues = [...new Set([...(suggestion.reviewIssues || []), REDACTION_ORDER_ISSUE])];
  }
  session.armedProposal = null;
  return true;
}

function restoreRedactionOrder() {
  const session = reportRedactionSession;
  if (!session?.originalOrder || session.active || session.projectId !== project.id) return;
  const included = reportIncludedModules();
  const rank = new Map(session.originalOrder.map((id, index) => [id, index]));
  const sorted = [...included].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || included.indexOf(a) - included.indexOf(b));
  const slots = included.map(module => project.modules.indexOf(module)).sort((a, b) => a - b);
  slots.forEach((slot, index) => { project.modules[slot] = sorted[index]; });
  for (const proposal of session.proposals) {
    if (!proposal.orderRebase) continue;
    proposal.job.fingerprint = proposal.orderRebase.fingerprint;
    const issues = (proposal.suggestion.reviewIssues || []).filter(issue => issue !== REDACTION_ORDER_ISSUE);
    if (issues.length || proposal.orderRebase.hadIssues) proposal.suggestion.reviewIssues = issues;
    else delete proposal.suggestion.reviewIssues;
    delete proposal.orderRebase;
  }
  session.originalOrder = null;
  session.armedProposal = null;
  lastHistoryAt = 0;
  retireLegacyReportTransitions();
  renderModules();
  scheduleSave();
  showToast("Reihenfolge wiederhergestellt – die Vorschläge passen wieder. Über den Verlauf kannst du die Übernahme rückgängig machen.");
}

function acceptReportRedaction(selection) {
  const session = reportRedactionSession;
  if (!session || session.active || session.projectId !== project.id) return;
  const draft = reportRedactionDrafts.get(`${project.id}::${session.scope}`);
  if (session.instruction !== undefined && draft && (draft.instruction.trim() !== session.instruction || draft.target !== session.target)) {
    showToast("Der Änderungsauftrag oder die Auswahl wurde geändert. Bitte einen neuen Vorschlag erstellen.");
    return;
  }
  retireLegacyReportTransitions();
  let selected = selection === "all"
    ? session.proposals.filter(({ suggestion }) => !suggestion.reviewIssues?.length)
    : session.proposals.filter((_, index) => String(index) === selection);
  const stale = ({ job }) => ReportWorkspace.sourceFingerprint(reportRedactionJobSource(job)) !== job.fingerprint;
  if (selection === 'all') {
    const changesBody = selected.some(p => p.job.kind === 'module' && p.job.target !== 'heading' && p.job.original.text !== p.suggestion.text);
    selected = selected.filter(({job}) => job.kind !== 'document' || job.key !== 'conclusion' || (!changesBody && !staleConclusion(job)));
  }
  if (selected.some(stale)) {
    // Only the order changed: keep the proposals, mark them and offer to
    // restore the order instead of making the user wait for new ones.
    if (rebaseRedactionOrder(session)) {
      // Keep the proposal the user just clicked open after the re-render.
      session.focusProposal = selection === "all" ? null : selected[0];
      renderModules();
      elements.reportCanvas.querySelector("[data-restore-redaction-order]")?.focus({ preventScroll: true });
      return;
    }
    showToast("Der Ausgangstext oder die Fakten wurden zwischenzeitlich geändert. Bitte neue Vorschläge erstellen; nichts wurde überschrieben.");
    return;
  }
  if (!selected.length) return;
  const unverified = selected.find(({ suggestion }) => suggestion.reviewIssues?.length);
  if (unverified && session.armedProposal !== unverified) {
    session.armedProposal = unverified;
    renderModules();
    elements.reportCanvas.querySelector(`[data-accept-redaction="${selection}"]`)?.focus({ preventScroll: true });
    return;
  }
  lastHistoryAt = 0;
  selected.forEach(({ job, suggestion }) => {
    const transfer = redactionFormatting(job,suggestion);
    if (transfer) {
      if (transfer.format.runs.length) project.report.formats[transfer.key] = transfer.format;
      else delete project.report.formats[transfer.key];
    }
    const provider = suggestion.reviewIssues?.length ? "manual" : "localLlm";
    if (job.kind === "module") {
      const module = project.modules.find((item) => item.id === job.key);
      if (job.target !== "text" && !suggestion.headingUnchanged) module.values.reportHeading = suggestion.heading;
      if (job.target !== "heading") setReportModuleText(module, suggestion.text, provider);
    } else {
      const block = project.report[job.key];
      block.text = suggestion.text;
      block.provider = provider;
    }
  });
  session.armedProposal = null;
  session.proposals = session.proposals.filter((proposal) => !selected.includes(proposal));
  scheduleSave();
  renderModules();
  renderInspector();
  showToast(`${proposalCountText(selected.length)} übernommen. Rückgängig ist über ⌘/Strg+Z möglich.`);
}

function bindReportRedactionActions(container = elements.reportCanvas) {
  container.querySelectorAll('[data-renew-conclusion]').forEach(button => button.onclick = renewConclusion);
  container.querySelectorAll("[data-redaction-scope]").forEach((controls) => {
    const remember = () => {
      reportRedactionDrafts.set(`${project.id}::${controls.dataset.redactionScope}`, { instruction: controls.querySelector("[data-redaction-instruction]").value, target: controls.querySelector("[data-redaction-target]")?.value || "both" });
      const session = reportRedactionSession;
      if (session && !session.active && session.projectId === project.id && session.scope === controls.dataset.redactionScope) {
        const resultRoot = controls.closest(".module-card") || controls;
        const draft = reportRedactionDrafts.get(`${project.id}::${session.scope}`);
        const stale = draft.instruction.trim() !== session.instruction || draft.target !== session.target;
        if (stale) session.armedProposal = null;
        resultRoot.querySelectorAll("[data-accept-redaction]").forEach((button) => {
          button.disabled = stale;
          if (stale && button.classList.contains("danger")) {
            button.textContent = "Übernehmen";
            button.classList.replace("danger", "primary");
          }
        });
        const hint = resultRoot.querySelector("[data-redaction-stale]");
        if (hint) hint.hidden = !stale;
      }
    };
    controls.querySelector("[data-redaction-instruction]").addEventListener("input", remember);
    controls.querySelector("[data-redaction-target]")?.addEventListener("change", remember);
    controls.querySelector("[data-start-redaction]").addEventListener("click", () => startReportRedaction(controls.dataset.redactionScope, controls));
  });
  container.querySelectorAll("[data-redaction-settings]").forEach((button) => button.addEventListener("click", openSettings));
  container.querySelectorAll("[data-stop-redaction]").forEach((button) => button.addEventListener("click", () => {
    if (!reportRedactionSession) return;
    reportRedactionSession.cancelRequested = true;
    button.disabled = true;
    button.textContent = "Wird abgebrochen …";
    desktopInvoke?.("local_llm_cancel").catch(() => showToast("Abbruch konnte nicht bestätigt werden; der Auftrag bleibt verworfen."));
  }));
  container.querySelectorAll("[data-accept-redaction]").forEach((button) => button.addEventListener("click", () => acceptReportRedaction(button.dataset.acceptRedaction)));
  container.querySelectorAll("[data-discard-redaction-proposal]").forEach(button => button.addEventListener("click", () => {
    reportRedactionSession.proposals.splice(Number(button.dataset.discardRedactionProposal), 1);
    reportRedactionSession.armedProposal = null;
    renderModules();
  }));
  container.querySelectorAll("[data-discard-redaction]").forEach((button) => button.addEventListener("click", () => { reportRedactionSession = null; renderModules(); }));
  container.querySelectorAll("[data-restore-redaction-order]").forEach((button) => button.addEventListener("click", restoreRedactionOrder));
}

function openReportHeaderEditor(onSaved) {
  const owner = project;
  const fields = [...organizationProfileFields, ...caseFields.filter(f => ["author", "extension", "date"].includes(f.key))];
  const draft = { ...owner.case };
  const options = profileStore.profiles.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("");
  const dialog = smallCanvasDialog("Kopfzeile bearbeiten", `
    <div class="header-layout">
      <section><strong>Live-Vorschau</strong>
        <div class="preview-paper header-paper"></div>
        <p class="hint">Änderungen gelten nur für diesen Vorgang. Das Profil bleibt unverändert.</p>
      </section>
      <section class="header-controls">
        <div class="field"><label for="headerProfile">Profil als Vorlage</label>
          <select id="headerProfile"><option value="">Manuell bearbeiten</option>${options}</select></div>
        ${fields.map(f => fieldTemplate(f, draft[f.key], "header")).join("")}
        <div class="profile-logo-actions">
          <input type="file" accept="image/png,image/jpeg" hidden />
          <button type="button" class="button secondary small" data-logo-add>Logo wählen</button>
          <button type="button" class="button secondary small" data-logo-clear>Logo entfernen</button>
        </div>
        <small class="hint">PNG oder JPEG bis 5 MB</small>
        <span role="alert"></span>
      </section>
    </div>`, () => {
    if (busy) return false;
    if (project !== owner) return;
    for (const { key } of fields) owner.case[key] = draft[key];
    owner.case.logo = draft.logo;
    owner.case.reportProfileId = draft.reportProfileId;
    renderCaseForm();
    scheduleSave();
    showToast("Kopfzeile gespeichert");
    if (typeof onSaved === "function") onSaved();
  });
  dialog.classList.add("header-editor");
  dialog.setAttribute("aria-label", "Kopfzeile bearbeiten");
  const find = selector => dialog.querySelector(selector);
  const profile = find("select");
  const file = find('[type="file"]');
  const error = find('[role="alert"]');
  let busy = false;
  function refresh() {
    const logo = caseProfileLogo(draft);
    find(".header-paper").innerHTML = reportHeaderMarkup(draft, logo);
    find("[data-logo-clear]").hidden = !logo;
    for (const button of dialog.querySelectorAll('select, [data-logo-add], [data-logo-clear], [type="submit"]')) button.disabled = busy;
  }
  profile.value = draft.reportProfileId || "";
  profile.onchange = () => {
    const chosen = profileStore.profiles.find(p => p.id === profile.value);
    draft.logo = chosen ? null : caseProfileLogo(draft);
    draft.reportProfileId = chosen?.id || "";
    error.textContent = "";
    if (chosen) for (const { key } of fields) {
      if (key !== "date") find(`[data-field="${key}"]`).value = draft[key] = chosen.values[key] || "";
    }
    refresh();
  };
  for (const input of dialog.querySelectorAll("[data-field]")) input.oninput = () => {
    draft[input.dataset.field] = input.value;
    refresh();
  };
  find("[data-logo-add]").onclick = () => file.click();
  file.onchange = async () => {
    if (!file.files.length) return;
    busy = true;
    error.textContent = "";
    refresh();
    try { draft.logo = await profileLogoFromFile(file.files[0]); }
    catch (err) { error.textContent = errorText(err); }
    finally { file.value = ""; busy = false; refresh(); }
  };
  find("[data-logo-clear]").onclick = () => {
    draft.logo = null;
    // Detach the template so an inherited logo cannot reappear on export.
    draft.reportProfileId = profile.value = "";
    error.textContent = "";
    refresh();
  };
  refresh();
}

function renderReportWorkspaceToolbar() {
  const stale = reportIncludedModules().some(module => reportParagraphNeedsReview(module) || (!reportModuleText(module).trim() && !isDocumentHeading(module)));
  return `<section class="investigation-toolbar report-workspace-toolbar" aria-label="Berichtsarbeitsbereich">
      <div><strong>OSINT-Bericht</strong><span role="status">${stale ? "Recherchegrundlage geändert – Berichtstexte prüfen" : "Berichtstexte aktuell"}</span></div>
      <div class="report-workspace-actions">
        <button class="button secondary small" type="button" data-report-phrase-settings>Formulierungsbausteine</button>
        <button class="button secondary small" type="button" data-open-report-preview>Dokument bearbeiten</button>
        <details class="report-export-options" data-report-section="export" ${openReportSections().has("export") ? "open" : ""}>
          <summary class="button secondary small">Exporteinstellungen</summary>
          <div class="report-output-options" aria-label="Optionen für den Berichtsexport">
            <button type="button" class="button secondary small" data-edit-header>Kopfzeile bearbeiten</button>
            <label class="report-output-option"><input type="checkbox" data-report-confidence-scores ${project.report.includeConfidenceScores !== false ? "checked" : ""} /><span><strong>Confidence anzeigen</strong><small>Confidence-Score im Bericht anzeigen</small></span></label>
            ${[["numberChapters","Kapitel nummerieren"],["numberSubs","Unterkapitel nummerieren"],["numberEntities","Entitätsüberschriften nummerieren"],["chapterPages","Kapitel auf neuer Seite beginnen"]].map(([key,label]) => `<label class="report-output-option"><input type="checkbox" data-layout-key="${key}" ${project.report[key] ? "checked" : ""}><span>${label}</span></label>`).join("")}
            <label class="report-output-option"><input type="checkbox" data-report-evidence-appendix ${project.report.includeEvidenceAppendix !== false ? "checked" : ""} /><span><strong>Anlagenverzeichnis aufnehmen</strong><small>Optional als neue letzte Seite; freigegebene Bilder bleiben enthalten</small></span></label>
          </div>
        </details>
      </div>
  </section>`;
}

// To-do cards are canvas work aids: never a report paragraph, so never listed.
function reportListModules() {
  return project.modules.filter(module => !isDocumentationWorkCard(module));
}

function renderReportWorkspaceFilters() {
  const { all, included, excluded } = ReportWorkspace.counts(reportListModules());
  return `<div class="report-filter-switch" role="group" aria-label="Bausteine filtern">
      ${[["included", `Im Bericht (${included})`], ["all", `Alle (${all})`], ["excluded", `Nicht im Bericht (${excluded})`]].map(([key, label]) => `<button type="button" data-report-filter="${key}" class="${reportListFilter === key ? "active" : ""}" aria-pressed="${reportListFilter === key}">${label}</button>`).join("")}
    </div>`;
}

function renderReportDocumentSection(kind) {
  const intro = kind === "intro";
  const label = intro ? "Einleitung" : "Abschluss";
  const llmReady = !reportLlmUnavailableReason() && !reportRedactionSession?.active && (intro || reportIncludedModules().length > 0);
  const selected = reportRedactionSession?.projectId === project.id && reportRedactionSession.scope === `document:${kind}`;
  return `<details class="report-document-block" data-report-block-section="${kind}" data-report-section="${kind}" ${selected || openReportSections().has(kind) ? "open" : ""}>
    <summary>${label}</summary>
    <label class="field">${intro ? "Einleitungstext" : "Abschlusstext"}<textarea data-report-block="${kind}" rows="4" placeholder="${intro ? "Optionaler sachlicher Einstieg" : "Optionale sachliche Zusammenfassung"}">${escapeHtml(project.report[kind].text)}</textarea></label>
    <button class="button secondary small" type="button" data-generate-report-block="${kind}" ${llmReady ? "" : "disabled"}>${label} erstellen</button>
    ${renderReportRedactionResult(`document:${kind}`)}
  </details>`;
}

function renderReportInlineEditor(module, inReport) {
  const draft = reportInlineDrafts.get(module);
  if (!draft) return '<button class="button secondary small" type="button" data-edit-report-inline>Absatz bearbeiten</button>';

  const source = reportEditorSource(module);
  // A proposal can be accepted while the editor is open. Untouched fields
  // follow the new saved text, while edited fields retain their conflict check.
  for (const field of ["heading", "text"]) {
    if (draft[field] === undefined) draft.original[field] = source[field];
  }
  return `<section class="report-inline-editor" data-editor-module="${escapeHtml(module.id)}">
    <form data-report-inline-form>
      <label class="field">Überschrift<input data-report-heading value="${escapeHtml(draft.heading ?? source.heading)}" /></label>
      <label class="field">${inReport ? "Text im Bericht" : "Berichtstext"}<textarea data-report-narrative rows="5">${escapeHtml(draft.text ?? source.text)}</textarea></label>
      <div class="report-workspace-actions">
        ${reportPhrasePicker("data-osint-phrase")}
        <button class="button primary small" type="submit">Text übernehmen</button>
        <button class="button secondary small" type="button" data-cancel-report-inline>Abbrechen</button>
        <button class="button secondary small" type="button" data-open-module-details="${escapeHtml(module.id)}">Details öffnen</button>
      </div>
    </form>
    ${renderReportRedactionControls(module)}
  </section>`;
}

function bindReportInlineEditors() {
  for (const card of elements.reportCanvas.querySelectorAll(".module-card")) {
    const module = project.modules.find(item => item.id === card.dataset.moduleId);
    const form = card.querySelector("[data-report-inline-form]");
    const renderedCard = () => reportModuleCard(module.id);
    card.querySelector("[data-edit-report-inline]")?.addEventListener("click", () => editReportParagraph(module));
    if (!form) continue;

    const close = () => {
      reportInlineDrafts.delete(module);
      renderModules();
      renderedCard()?.querySelector("[data-edit-report-inline]")?.focus({ preventScroll: true });
    };
    for (const [field, selector] of [["heading", "[data-report-heading]"], ["text", "[data-report-narrative]"]]) {
      form.querySelector(selector).addEventListener("input", (event) => {
        const draft = reportInlineDrafts.get(module);
        draft[field] = event.target.value === draft.original[field] ? undefined : event.target.value;
      });
    }
    bindReportPhrasePicker(form.querySelector("[data-osint-phrase]"), () => renderedCard()?.querySelector("[data-report-narrative]"));
    form.querySelector("[data-cancel-report-inline]").addEventListener("click", close);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const draft = reportInlineDrafts.get(module);
      const current = reportEditorSource(module);
      if (["heading", "text"].some(field => draft[field] !== undefined && current[field] !== draft.original[field] && current[field] !== draft[field])) {
        showToast("Die verwendete Fassung wurde inzwischen geändert. Kopiere bei Bedarf deinen Entwurf und öffne den Absatz erneut.");
        return;
      }
      const headingChanged = draft.heading !== undefined && draft.heading !== current.heading;
      const textChanged = draft.text !== undefined && draft.text !== current.text;
      if (headingChanged || textChanged) {
        lastHistoryAt = 0;
        if (headingChanged) module.values.reportHeading = draft.heading;
        if (textChanged) setReportModuleText(module, draft.text, "manual");
        scheduleSave();
        renderInspector();
      }
      close();
    });
  }
}

async function generateLocalReportBlock(task, { sourceText = "", instruction = "", values = {}, status = "unresolved", shouldStop = () => false } = {}) {
  await refreshLocalLlmStatus();
  if (shouldStop()) throw new Error("Text, Quelle, Modellmodus oder Vorgang geändert beziehungsweise Auftrag abgebrochen. Es wurde nichts übernommen.");
  if (!textGenerationSettings.model || !["available", "ready"].includes(textGenerationSettings.status)) throw new Error("Noch kein lokales Sprachmodell eingerichtet.");
  if (sourceText.length > 12000) throw new Error("Der Ausgangstext ist für einen einzelnen lokalen Auftrag zu lang. Bitte abschnittsweise überarbeiten; es wurde nichts abgeschnitten.");
  const fact = { kind: `report-${task}`, label: "Bericht", subject: "Berichtstext", status, style: "standard", includeAssessment: false, relationBasis: [], values };
  let output;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (shouldStop()) throw new Error("Auftrag abgebrochen oder Quelle geändert. Vorhandene Texte bleiben erhalten.");
    const retryInstruction = attempt ? `${instruction}\nSchreibe maximal drei kurze Sätze und 60 Wörter. Keine Aufzählung. Beende mit </berichtstext>.` : instruction;
    const messages = LocalLlmProvider.buildMessages(fact, { task, sourceText, instruction: retryInstruction });
    try {
      output = await requestLocalLlmText(messages, task === "rewrite" ? 768 : task === "conclusion" ? 512 : 320);
      break;
    } catch (error) {
      const incomplete = /^MODEL_OUTPUT_INCOMPLETE\b/.test(errorText(error));
      if (task !== "conclusion" || !incomplete || shouldStop()) throw error;
      if (attempt) throw new Error("Der Abschluss konnte auch beim zweiten, kürzeren Versuch nicht vollständig beendet werden. Vorhandene Texte bleiben erhalten. Technische Details: MODEL_OUTPUT_INCOMPLETE.");
    }
  }
  if (shouldStop()) throw new Error("Auftrag abgebrochen oder Quelle geändert. Vorhandene Texte bleiben erhalten.");
  const review = LocalLlmProvider.reviewDocumentOutput(output, fact, { task, sourceText, instruction });
  if (review.ok) return { text: review.text };
  if (!LocalLlmProvider.isReviewableModelDraft(output) || !LocalLlmProvider.isReviewableModelDraft(review.text)) {
    throw new Error(localLlmReviewMessage(review));
  }
  return { text: review.text, reviewIssues: review.errors };
}

async function generateReportDocumentProposal(kind) {
  if (!["intro", "conclusion"].includes(kind) || reportRedactionSession?.active || localLlmGenerationActive) return;
  const reason = reportLlmUnavailableReason();
  if (reason) { showToast(reason); return; }
  const owner = project;
  if (reportRedactionSession?.proposals.length && !await confirmAction("Die noch nicht übernommenen Vorschläge werden verworfen. Neue Redaktion starten?")) return;
  if (project !== owner) return;
  const job = { key: kind, kind: "document", label: kind === "intro" ? "Einleitung" : "Abschluss" };
  job.original = reportRedactionJobSource(job);
  job.fingerprint = ReportWorkspace.sourceFingerprint(job.original);
  // Own scope: progress and proposal appear directly at the intro/conclusion field.
  // Creation is not an edit order; the whole-report instruction is not sent.
  const session = { projectId: owner.id, scope: `document:${kind}`, instruction: "",
    target: "both", jobs: [job], proposals: [], errors: [], active: true, cancelRequested: false,
    completed: 0, progressLabel: job.label, startedAt: performance.now() };
  reportRedactionSession = session;
  renderModules();
  const shouldStop = () => reportRedactionSession !== session || session.cancelRequested || project !== owner
    || ReportWorkspace.sourceFingerprint(reportRedactionJobSource(job)) !== job.fingerprint;
  try {
    const suggestion = await generateLocalReportBlock(kind, { sourceText: job.original.sourceText, shouldStop,
      ...(kind === "conclusion" ? { values: { sectionCount: job.original.order.length }, status: "definite" } : {}) });
    if (shouldStop()) {
      throw new Error("Text, Quelle, Modellmodus oder Vorgang geändert beziehungsweise Auftrag abgebrochen. Es wurde nichts übernommen.");
    }
    if (suggestion.text.trim() === job.original.text.trim()) throw new Error("Text unverändert: Das lokale Modell hat keine neue Fassung erstellt.");
    session.proposals = [{ job, suggestion }];
    session.completed = 1;
  } catch (error) {
    session.errors.push({ job, message: errorText(error) });
  } finally {
    session.active = false;
    if (project === owner && reportRedactionSession === session) {
      renderModules();
      showToast(session.proposals.length ? "Vorschlag bereit – der Berichtstext wurde noch nicht verändert" : "Keine Änderung am Bericht vorgenommen");
    }
  }
}

function showReportCardOnCanvas(id) {
  const owner = project;
  setWorkView("canvas");
  // The initial canvas view centers itself on the first frame.
  requestAnimationFrame(() => {
    if (project === owner && workView === "canvas") focusCanvasLinkTarget(id);
  });
}

function bindReportWorkspaceActions() {
  renderReportContext();
  bindReportRedactionActions();
  bindReportGraphPanels(elements.reportCanvas);
  elements.reportCanvas.querySelectorAll("[data-report-show-canvas]").forEach(button => {
    button.onclick = event => {
      event.stopPropagation();
      showReportCardOnCanvas(button.dataset.reportShowCanvas);
    };
  });
  elements.reportCanvas.querySelectorAll("[data-open-module-details]").forEach((button) => button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openModuleDetails(button.dataset.openModuleDetails, "report");
  }));
  for (const section of elements.reportCanvas.querySelectorAll("details[data-report-section]")) {
    const key = section.dataset.reportSection;
    if (!key) continue;
    const openSections = openReportSections();
    section.addEventListener("toggle", () => {
      if (!section.isConnected) return;
      if (section.open) openSections.add(key);
      else openSections.delete(key);
    });
  }
  bindReportInlineEditors();
  bindReportPhraseLibrary();
  elements.reportCanvas.querySelectorAll("[data-report-filter]").forEach((button) => button.addEventListener("click", () => {
    reportListFilter = button.dataset.reportFilter;
    renderModules();
    elements.reportCanvas.querySelector('[data-report-filter][aria-pressed="true"]')?.focus({ preventScroll: true });
  }));
  elements.reportCanvas.querySelectorAll("[data-toggle-report-module]").forEach((button) => button.addEventListener("click", (event) => {
    event.stopPropagation();
    const module = project.modules.find((item) => item.id === button.dataset.toggleReportModule);
    if (!module) return;
    module.values.includeInReport = module.values.includeInReport === false;
    retireLegacyReportTransitions();
    renderModules();
    scheduleSave();
  }));
  elements.reportCanvas.querySelectorAll("[data-layout-key]").forEach(box => box.onchange = () => {
    project.report[box.dataset.layoutKey] = box.checked;
    scheduleSave();
  });
  elements.reportCanvas.querySelectorAll("[data-report-evidence-appendix]").forEach((checkbox) => checkbox.addEventListener("change", () => {
    project.report.includeEvidenceAppendix = checkbox.checked;
    scheduleSave();
    showToast(checkbox.checked ? "Das Anlagenverzeichnis wird als neue letzte Seite ausgegeben" : "Das Anlagenverzeichnis wird weggelassen; freigegebene Bilder bleiben im Bericht");
  }));
  elements.reportCanvas.querySelectorAll("[data-report-confidence-scores]").forEach((checkbox) => checkbox.addEventListener("change", () => {
    project.report.includeConfidenceScores = checkbox.checked;
    scheduleSave();
    showToast(checkbox.checked ? "Confidence-Stufen werden im Bericht angezeigt" : "Confidence-Stufen werden im Bericht ausgeblendet");
  }));
  elements.reportCanvas.querySelectorAll("[data-report-block]").forEach((textarea) => textarea.addEventListener("input", () => {
    const block = project.report[textarea.dataset.reportBlock];
    block.text = textarea.value;
    block.provider = "manual";
    scheduleSave();
  }));
  elements.reportCanvas.querySelectorAll("[data-generate-report-block]").forEach((button) => button.addEventListener("click", () => {
    generateReportDocumentProposal(button.dataset.generateReportBlock);
  }));
}

const reportContextCardSelector = "[data-module-id], [data-investigation-card]";
const reportContextSelections = new Map();
const reportContextZoomLevels = [1, 1.5, 2, 3, 4, 6, 8];
let reportContextPreview = null;
// Continuous scale: the buttons jump between the levels, a trackpad pinch
// (ctrl+wheel or WebKit gesture events) zooms smoothly in between.
let reportContextScale = 1;
const REPORT_CONTEXT_MAX_SCALE = reportContextZoomLevels[reportContextZoomLevels.length - 1];
let reportContextZoomFrame = 0;
let reportContextPendingZoom = null;
let reportContextGesture = null;
let reportContextDrag = null;

function reportContextCardId(card) {
  return card?.dataset.moduleId || card?.dataset.investigationCard;
}

function followReportContext(event) {
  const card = event.target.closest(reportContextCardSelector);
  if (card) selectReportContext(reportContextCardId(card));
}

function selectReportContext(id) {
  if (reportContextSelections.get(project.id) === id) return;
  reportContextSelections.set(project.id, id);
  renderReportContext();
}

function toggleReportContext() {
  elements.reportContextBody.hidden = !elements.reportContextBody.hidden;
  const expanded = !elements.reportContextBody.hidden;
  elements.reportLayout.classList.toggle("report-context-collapsed", !expanded);
  elements.toggleReportContext.setAttribute("aria-expanded", String(expanded));
  elements.toggleReportContext.textContent = expanded ? "Ausblenden" : "Canvas-Ausschnitt einblenden";
  if (expanded) renderReportContext();
}

function updateReportContextZoomControls() {
  const buttons = elements.reportContextZoom.querySelectorAll("[data-report-context-zoom]");
  for (const button of buttons) {
    button.disabled = button.dataset.reportContextZoom === "1"
      ? reportContextScale >= REPORT_CONTEXT_MAX_SCALE - .001
      : reportContextScale <= 1.001;
  }
}

function reportContextViewportElement() {
  return elements.reportContextBody.querySelector(".report-context-viewport");
}

// Keep the content point under the anchor (client coordinates; default: the
// middle of the visible area) where it is while the scale changes.
function setReportContextScale(nextScale, clientX, clientY, anchor = null) {
  const viewport = reportContextViewportElement();
  const stage = viewport?.firstElementChild;
  if (!stage) return;
  const scale = Math.min(REPORT_CONTEXT_MAX_SCALE, Math.max(1, Number(nextScale) || 1));
  const svg = stage.querySelector("svg");
  const rect = viewport.getBoundingClientRect();
  const anchorX = Number.isFinite(clientX) ? clientX : rect.left + viewport.clientLeft + viewport.clientWidth / 2;
  const anchorY = Number.isFinite(clientY) ? clientY : rect.top + viewport.clientTop + viewport.clientHeight / 2;
  // Measure the drawing itself before and after: appearing scrollbars and the
  // centred, size-capped SVG make the stage size no reliable reference.
  // A pinch keeps the fraction from its start, so pixel rounding of the
  // scroll position cannot add up over many small steps.
  const { fractionX, fractionY } = anchor || reportContextAnchorFraction(anchorX, anchorY);
  reportContextScale = scale;
  stage.style.setProperty("--report-context-scale", scale);
  viewport.classList.toggle("is-zoomed", scale > 1.001);
  if (scale <= 1.001) viewport.scrollTo(0, 0);
  else {
    const after = svg.getBoundingClientRect();
    viewport.scrollTo(viewport.scrollLeft + after.left + fractionX * after.width - anchorX, viewport.scrollTop + after.top + fractionY * after.height - anchorY);
  }
  updateReportContextZoomControls();
}

function reportContextAnchorFraction(clientX, clientY) {
  const rect = reportContextViewportElement()?.querySelector("svg")?.getBoundingClientRect();
  return rect?.width && rect.height ? { fractionX: (clientX - rect.left) / rect.width, fractionY: (clientY - rect.top) / rect.height } : { fractionX: .5, fractionY: .5 };
}

function changeReportContextZoom(event) {
  const button = event.target.closest("[data-report-context-zoom]");
  if (!button || button.disabled) return;
  const delta = Number(button.dataset.reportContextZoom);
  const next = delta > 0 ? reportContextZoomLevels.find(level => level > reportContextScale + .001)
    : delta < 0 ? [...reportContextZoomLevels].reverse().find(level => level < reportContextScale - .001)
    : 1;
  setReportContextScale(next ?? (delta > 0 ? REPORT_CONTEXT_MAX_SCALE : 1));
}

// Trackpad: two-finger scrolling stays native (smooth, no chaining into the
// report); pinch arrives as ctrl+wheel (Chromium, Firefox) or as WebKit gesture
// events (Safari, macOS app) and zooms around the fingers, batched per frame.
let reportContextPinch = null;
function queueReportContextZoom(factor, clientX, clientY) {
  // One wheel pinch = events at the same spot without a pause.
  if (!reportContextPinch || Math.hypot(reportContextPinch.clientX - clientX, reportContextPinch.clientY - clientY) > 4) {
    reportContextPinch = { clientX, clientY, anchor: reportContextAnchorFraction(clientX, clientY) };
  }
  clearTimeout(reportContextPinch.timer);
  reportContextPinch.timer = setTimeout(() => { reportContextPinch = null; }, 220);
  if (!reportContextPendingZoom) reportContextPendingZoom = { factor: 1, clientX, clientY, anchor: reportContextPinch.anchor };
  reportContextPendingZoom.factor *= factor;
  if (reportContextZoomFrame) return;
  reportContextZoomFrame = requestAnimationFrame(() => {
    reportContextZoomFrame = 0;
    const pending = reportContextPendingZoom;
    reportContextPendingZoom = null;
    if (pending) setReportContextScale(reportContextScale * pending.factor, pending.clientX, pending.clientY, pending.anchor);
  });
}

function handleReportContextWheel(event) {
  if (!event.target.closest(".report-context-viewport")) return;
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  if (reportContextGesture) return;
  const delta = Math.max(-80, Math.min(80, normalizedWheelDelta(event, event.deltaY)));
  queueReportContextZoom(Math.exp(-delta * .006), event.clientX, event.clientY);
}

function handleReportContextGesture(event) {
  if (event.type === "gesturestart") {
    if (!event.target.closest?.(".report-context-viewport")) return;
    reportContextGesture = { scale: reportContextScale, clientX: event.clientX, clientY: event.clientY, anchor: reportContextAnchorFraction(event.clientX, event.clientY) };
  }
  if (!reportContextGesture) return;
  event.preventDefault();
  if (event.type === "gesturechange" && Number.isFinite(event.scale)) {
    const { scale, clientX, clientY, anchor } = reportContextGesture;
    setReportContextScale(scale * event.scale, clientX, clientY, anchor);
  }
  if (event.type === "gestureend" || event.type === "gesturecancel") reportContextGesture = null;
}

// Mouse: drag the zoomed excerpt like the main Canvas.
function startReportContextDrag(event) {
  const viewport = event.target.closest(".report-context-viewport");
  if (!viewport || event.button !== 0 || event.pointerType === "touch") return;
  if (viewport.scrollWidth <= viewport.clientWidth && viewport.scrollHeight <= viewport.clientHeight) return;
  reportContextDrag = { viewport, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
}

function moveReportContextDrag(event) {
  if (!reportContextDrag || event.pointerId !== reportContextDrag.pointerId) return;
  if (event.buttons === 0) { endReportContextDrag(event); return; }
  const { viewport } = reportContextDrag;
  // Capture only once movement makes this a pan. Capturing a stationary
  // pointer on down retargets the clicks to the viewport instead of the card.
  if (!reportContextDrag.moved) {
    if (Math.hypot(event.clientX - reportContextDrag.x, event.clientY - reportContextDrag.y) < 4) return;
    reportContextDrag.moved = true;
    viewport.setPointerCapture?.(event.pointerId);
    viewport.classList.add("is-dragging");
  }
  event.preventDefault();
  viewport.scrollLeft -= event.clientX - reportContextDrag.x;
  viewport.scrollTop -= event.clientY - reportContextDrag.y;
  reportContextDrag.x = event.clientX;
  reportContextDrag.y = event.clientY;
}

function endReportContextDrag(event) {
  if (!reportContextDrag || event.pointerId !== reportContextDrag.pointerId) return;
  reportContextDrag.viewport.classList.remove("is-dragging");
  reportContextDrag = null;
}

function reportContextEdges(id, connections, entry) {
  // A card kept "Nur im Canvas" in front of this one is drawn (marked) as well.
  const excluded = new Set(project.modules.filter(InvestigationReport.isExcluded).map(card => card.id));
  const sources = new Set([...entry.predecessors.flatMap(card => (card.members || [card]).map(item => item.id)), ...excluded]);
  const references = new Set(entry.crossRefs.map(card => card.id));
  const relevant = connections.filter(edge => (edge.targetId === id && sources.has(edge.sourceId))
    || (edge.sourceId === id && references.has(edge.targetId)));
  return relevant.length ? relevant : connections.filter(edge => edge.sourceId === id);
}

// OSINT: the excerpt shows how a card was reached on the Canvas, whether or
// not the cards on the way are in the report. The report text follows the
// report selection; this drawing does not. Default: direct predecessor.
let reportContextPathMode = "direct";
function reportContextCanvasEdges(id, connections, mode) {
  const incoming = target => connections.filter(edge => edge.targetId === target);
  if (mode !== "path") return incoming(id);
  const edges = [];
  const visited = new Set([id]);
  const queue = [id];
  for (const target of queue) {
    for (const edge of incoming(target)) {
      if (!edges.includes(edge)) edges.push(edge);
      if (!visited.has(edge.sourceId)) {
        visited.add(edge.sourceId);
        queue.push(edge.sourceId);
      }
    }
  }
  return edges;
}

function setReportContextPathMode(event) {
  const button = event.target.closest?.("[data-report-context-path]");
  if (!button || button.dataset.reportContextPath === reportContextPathMode) return;
  reportContextPathMode = button.dataset.reportContextPath === "path" ? "path" : "direct";
  renderReportContext();
  elements.reportContextBody.querySelector(`[data-report-context-path="${reportContextPathMode}"]`)?.focus({ preventScroll: true });
}

// The excerpt is a schematic, not a map: cards far apart on the Canvas
// (2,000 px for one arrow) would shrink to stamps when fitted. Order and
// arrangement stay; cards in separate columns or rows get one fixed distance
// – far enough that the arrow and its label stay readable between them, near
// enough that nothing shrinks. Overlapping columns/rows keep their offset.
// Canvas positions are untouched.
// 3 lines of title at 16 px fit; long words hyphenate instead of ending in "…".
const REPORT_CONTEXT_NODE = Object.freeze({ width: 288, height: 88, columnGap: 260, rowGap: 110 });
// Double-click (or Enter) on a card in the excerpt: its content in the same
// dialog as in the research overview, without leaving the report.
function openReportContextDetails(event) {
  const node = event.target.closest?.("[data-report-context-node]");
  if (!node) return;
  if (event.type === "keydown" && !["Enter", " "].includes(event.key)) return;
  event.preventDefault();
  const id = node.dataset.reportContextNode;
  openOverviewEntityDetails(id, () => {
    if (!elements.previewOverlay.hidden) closePreview({ restoreFocus: false });
    setWorkView("canvas");
    if (id !== CASE_ROOT_ID) focusCanvasNode(id, { fitTarget: true });
  }, { closeLabel: "Zurück zum Bericht" });
}

function compactReportContextPositions(raw) {
  const axis = (key, size, gap) => {
    const starts = [...new Set([...raw.values()].map(position => Number(position[key]) || 0))].sort((a, b) => a - b);
    const mapped = new Map();
    starts.forEach((value, index) => {
      const step = index ? value - starts[index - 1] : 0;
      mapped.set(value, index ? mapped.get(starts[index - 1]) + (step > size ? size + gap : step) : value);
    });
    return mapped;
  };
  const xs = axis("x", REPORT_CONTEXT_NODE.width, REPORT_CONTEXT_NODE.columnGap), ys = axis("y", REPORT_CONTEXT_NODE.height, REPORT_CONTEXT_NODE.rowGap);
  return new Map([...raw].map(([id, position]) => [id, { x: xs.get(Number(position.x) || 0), y: ys.get(Number(position.y) || 0) }]));
}

// The warning is editorial only. Never change a link, an accepted sentence
// or an export decision merely because a source is described later.
function reportOrderHint(outline) {
  const links = [];
  let ids;
  if (outline) {
    ids = outline.entries.map(entry => entry.card.id);
    for (const entry of outline.entries) {
      for (const source of entry.predecessors) links.push([source.id, entry.card.id]);
    }
  } else {
    if (reportListFilter === "excluded") return "";
    const listed = reportListModules();
    const included = ReportWorkspace.filterModules(listed, "included");
    ids = (reportListFilter === "all" ? listed : included).map(module => module.id);
    const active = new Set(included.map(module => module.id));
    for (const module of included) {
      if (active.has(module.values.derivedFromId) && module.values.relationIncludeInReport !== false) {
        links.push([module.values.derivedFromId, module.id]);
      }
    }
    for (const edge of project.canvas.connections) {
      if (edge.includeInReport && edge.relationType === "derived" && active.has(edge.sourceId) && active.has(edge.targetId)) {
        links.push([edge.sourceId, edge.targetId]);
      }
    }
  }
  const rank = new Map(ids.map((id, i) => [id, i + 1]));
  const reversed = links.find(([from, to]) => rank.get(from) > rank.get(to));
  if (!reversed) return "";
  const [from, to] = reversed;
  return `Absatz ${rank.get(to)} steht vor seinem Ausgangspunkt (Absatz ${rank.get(from)}). Bitte prüfe den Übergang.`;
}

function bindReportOrderRow(row, button, index, ids, move) {
  const id = ids[index];
  button.draggable = true;
  button.title += " · Zum Verschieben ziehen";
  for (const [direction, offset, icon, label] of [["up", -1, "↑", "oben"], ["down", 1, "↓", "unten"]]) {
    const arrow = document.createElement("button");
    arrow.type = "button";
    arrow.dataset.orderMove = direction;
    arrow.disabled = !ids[index + offset];
    arrow.textContent = icon;
    arrow.title = "Nach " + label;
    arrow.setAttribute("aria-label", `${button.textContent} nach ${label} verschieben`);
    arrow.onclick = () => move(id, ids[index + offset], offset < 0 ? "before" : "after", direction);
    row.append(arrow);
  }
  const nav = row.parentElement;
  button.ondragstart = event => {
    nav.dataset.dragSource = id;
    event.dataTransfer.setData("application/x-traceline-report-order", "move");
    event.dataTransfer.effectAllowed = "move";
  };
  button.ondragend = () => {
    delete nav.dataset.dragSource;
    nav.querySelectorAll("[data-insert]").forEach(node => delete node.dataset.insert);
  };
  const placement = event => event.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2 ? "before" : "after";
  row.ondragover = event => {
    if (!nav.dataset.dragSource || nav.dataset.dragSource === id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    row.dataset.insert = placement(event);
  };
  row.ondragleave = event => { if (!row.contains(event.relatedTarget)) delete row.dataset.insert; };
  row.ondrop = event => {
    const source = nav.dataset.dragSource;
    if (!source || source === id) return;
    event.preventDefault();
    event.stopPropagation();
    delete nav.dataset.dragSource;
    delete row.dataset.insert;
    const side = placement(event);
    // Adjacent visible paragraphs may have excluded cards between them.
    if (source !== ids[index + (side === "before" ? -1 : 1)]) move(source, id, side);
  };
}

// Build the outline from the visible cards so moves respect the OSINT filter.
function syncReportNavigation(cards, selected, outline) {
  const view = elements.reportCanvas;
  let nav = view.querySelector(".report-navigation");
  const manual = isDocumentationCase() ? project.investigation?.paragraphOrder : project.report.originalModuleOrder;
  if (!nav && (cards.length || manual)) {
    const ids = cards.map(reportContextCardId);
    const positions = new Map(ids.map((id, i) => [id, i]));
    nav = document.createElement("nav");
    nav.id = "reportNavigation";
    nav.className = "report-navigation";
    nav.setAttribute("aria-label", "Berichtsgliederung");
    nav.innerHTML = '<h3>Gliederung</h3>';
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "button secondary report-order-toggle";
    toggle.textContent = "Gliederung";
    toggle.setAttribute("aria-controls", nav.id);
    toggle.setAttribute("aria-expanded", "false");
    toggle.onclick = () => toggle.setAttribute("aria-expanded", String(toggle.getAttribute("aria-expanded") !== "true"));
    const move = (source, target, placement, direction) => {
      const expanded = toggle.getAttribute("aria-expanded");
      const scroll = nav.scrollTop;
      if (!reorderModule(source, target, placement, !source)) return;
      const next = view.querySelector(".report-navigation");
      if (!next) return;
      const nextToggle = view.querySelector(".report-order-toggle");
      nextToggle.setAttribute("aria-expanded", expanded);
      next.scrollTop = scroll;
      const destination = [...next.querySelectorAll("[data-section-target]")].find(item => item.dataset.sectionTarget === source)
        || next.querySelector("[aria-current]") || next.querySelector("button");
      if (!destination) return;
      const arrow = direction && destination.parentElement.querySelector(`[data-order-move="${direction}"]:enabled`);
      (arrow || destination).focus({preventScroll:true});
      destination.scrollIntoView({block:"nearest"});
      if (getComputedStyle(nextToggle).display === "none") {
        view.querySelector(".report-context-selected")?.scrollIntoView({block:"nearest"});
      }
    };
    for (const section of view.querySelectorAll(".report-document-block, " + reportContextCardSelector)) {
      const heading = section.querySelector("[data-focus-report-context], summary");
      if (!heading) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = heading.textContent;
      button.title = button.textContent;
      const id = reportContextCardId(section);
      button.dataset.sectionTarget = id || "";
      button.onclick = () => {
        if (section.matches("details")) section.open = true;
        else selectReportContext(id);
        toggle.setAttribute("aria-expanded","false");
        heading.focus({preventScroll:true});
        section.scrollIntoView({block:"start", inline:"nearest"});
      };
      if (!id || ids.length < 2) nav.append(button);
      else {
        const row = document.createElement("div");
        row.className = "report-order-row";
        row.append(button);
        nav.append(row);
        bindReportOrderRow(row, button, positions.get(id), ids, move);
      }
    }
    if (manual) {
      const hint = reportOrderHint(outline);
      if (hint) {
        const warning = document.createElement("p");
        warning.className = "report-order-hint";
        warning.textContent = hint;
        nav.append(warning);
      }
      const reset = document.createElement("button");
      reset.type = "button";
      reset.className = "report-order-reset";
      reset.textContent = "Ursprüngliche Reihenfolge wiederherstellen";
      reset.onclick = () => move(null);
      nav.append(reset);
    }
    view.prepend(toggle, nav);
  }
  if (!nav) return;
  const id = reportContextCardId(selected);
  for (const button of nav.querySelectorAll("[data-section-target]")) {
    if (id && button.dataset.sectionTarget === id) button.setAttribute("aria-current","location");
    else button.removeAttribute("aria-current");
  }
}

function renderReportContext(outline) {
  if (workView !== "report") return;
  const cards = [...elements.reportCanvas.querySelectorAll(reportContextCardSelector)];
  const preferred = reportContextSelections.get(project.id);
  const selected = cards.find(card => reportContextCardId(card) === preferred) || cards[0];
  // The document can show paragraphs hidden by the report tab’s current filter.
  // A paragraph removed in the document no longer counts as its selection.
  const editorId = DocumentEditor.selectedId();
  const id = (editorId && project.modules.some(module => module.id === editorId) ? editorId : null) || reportContextCardId(selected);
  for (const card of cards) {
    card.classList.toggle("report-context-selected", card === selected);
    card.querySelector("[data-focus-report-context]")?.setAttribute("aria-pressed", String(card === selected));
  }
  syncReportNavigation(cards, selected, outline);
  if (elements.reportContextBody.hidden) return;
  if (!id) {
    reportContextPreview = null;
    elements.reportContextZoom.hidden = true;
    elements.reportContextBody.innerHTML = '<p class="hint">Der Canvas-Ausschnitt erscheint, sobald ein Absatz mit einem Kärtchen verfügbar ist.</p>';
    return;
  }
  const documentation = caseMode() === "documentationReport";
  const entry = documentation ? (outline || InvestigationReport.buildOutline(project)).byId.get(id) : null;
  const modules = new Map(project.modules.filter(module => !documentation || module.type === "docCard").map(module => [module.id, module]));
  const positions = project.canvas.positions;
  const allConnections = canvasConnections(new Set(modules.keys()));
  // Documentation keeps its told order for the direct view; the full path adds
  // every Canvas arrow leading to the card, in both modes.
  // A group step (arrow to a whole group) shows its cards, all marked, and the arrows into them.
  const selectedModule = modules.get(id);
  const links = selectedModule?.values.documentLinks;
  const documentBlock = selectedModule?.type === "freeText" && selectedModule.values.documentOnly === true;
  const focus = documentBlock ? (Array.isArray(links) ? links.filter(key => modules.has(key)) : [])
    : entry?.card.members ? entry.card.members.map(card => card.id) : [id];
  if (!focus.length) {
    reportContextPreview = null;
    elements.reportContextZoom.hidden = true;
    elements.reportContextBody.innerHTML = '<p class="hint">Eigener Abschnitt des Berichts – ohne Canvas-Bezug.</p>';
    return;
  }
  const groupEdges = entry?.card.members ? [
    ...(project.canvas.groupArrows || []).filter(arrow => arrow.groupId === id && modules.has(arrow.sourceId))
      .flatMap(arrow => focus.map(target => ({ id: `group-${arrow.id}-${target}`, sourceId: arrow.sourceId, targetId: target, label: "", color: "" }))),
    ...allConnections.filter(edge => focus.includes(edge.targetId) && !focus.includes(edge.sourceId)),
  ] : null;
  const direct = groupEdges || (documentation ? reportContextEdges(id, allConnections, entry) : focus.flatMap(key => reportContextCanvasEdges(key, allConnections, "direct")));
  const connections = reportContextPathMode === "path"
    ? [...new Set([...direct, ...focus.flatMap(card => reportContextCanvasEdges(card, allConnections, "path"))])]
    : direct;
  const included = new Set(documentation ? [] : reportIncludedModules().map(module => module.id));
  const ids = new Set([...focus, ...connections.flatMap(edge => [edge.sourceId, edge.targetId])]);
  const dimensions = new Map();
  const nodePositions = Object.create(null);
  const names = new Map();
  const rawPositions = new Map([...ids].map(nodeId => {
    const index = Math.max(0, project.modules.indexOf(modules.get(nodeId)));
    return [nodeId, positions[nodeId] || (nodeId === CASE_ROOT_ID ? ROOT_LOGICAL_POSITION : { x: 220 + index % 3 * 320, y: -60 + Math.floor(index / 3) * 280 })];
  }));
  const compact = compactReportContextPositions(rawPositions);
  const nodes = [...ids].map(nodeId => {
    const module = modules.get(nodeId);
    const root = nodeId === CASE_ROOT_ID;
    const logical = compact.get(nodeId);
    nodePositions[nodeId] = logical;
    const { x, y } = surfacePositionFromLogical(logical);
    const { width, height } = REPORT_CONTEXT_NODE;
    dimensions.set(nodeId, { width, height });
    const title = root ? "Informationsgrundlage" : moduleTitle(module);
    const label = root ? "Vorgang" : moduleDisplayLabel(module);
    const icon = root ? "i" : moduleDisplayIcon(module);
    const appearance = canvasNodeAppearance(module);
    const colorStyle = appearance.style ? ` style="${appearance.style}"` : "";
    names.set(nodeId, title);
    // The current card is marked by an SVG frame around it: a CSS outline inside
    // the foreignObject was clipped at its edges, differently per display scale.
    const excluded = documentation ? InvestigationReport.isExcluded(module) : !root && !included.has(nodeId);
    const frame = focus.includes(nodeId) ? `<rect class="report-context-current" x="${x - 7}" y="${y - 7}" width="${width + 14}" height="${height + 14}" rx="14"></rect>` : "";
    return { x, y, markup: `${frame}<foreignObject x="${x-4}" y="${y-4}" width="${width+8}" height="${height+8}">
      <div class="report-context-node ${appearance.kind} ${focus.includes(nodeId) ? "is-current" : ""} ${excluded ? "is-excluded" : ""}" data-report-context-node="${escapeHtml(nodeId)}"${colorStyle} tabindex="0" role="button" aria-label="${escapeHtml(`${label}: ${title}${excluded ? " (nicht im Bericht)" : ""} – Inhalt anzeigen`)}" title="Doppelklick: Inhalt anzeigen">
        <span aria-hidden="true">${escapeHtml(icon)}</span><div><small>${escapeHtml(label)}${excluded ? " · Nicht im Bericht" : ""}</small><strong>${escapeHtml(title)}</strong></div>
      </div></foreignObject>` };
  });
  const edges = connections.map(edge => ({ ...edge, ...graphConnectionGeometry(edge, dimensions, nodePositions), safeColor: safeEdgeColor(edge.color) }));
  const colors = new Set(edges.map(edge => edge.safeColor));
  const markerDefs = [...colors].map(color => `<marker id="report-context-arrow-${color}" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" fill="var(--edge-color-${color})"></path></marker>`).join("");
  const title = entry ? `${entry.number}. ${entry.card.members ? InvestigationReport.cardTitle(entry.card) : names.get(id)}` : names.get(id);
  const left = Math.min(...nodes.map(node => node.x), ...edges.map(edge => edge.labelX - 110)) - 32;
  const top = Math.min(...nodes.map(node => node.y), ...edges.map(edge => edge.labelY)) - 52;
  const right = Math.max(...nodes.map(node => node.x + REPORT_CONTEXT_NODE.width), ...edges.map(edge => edge.labelX + 110)) + 32;
  const bottom = Math.max(...nodes.map(node => node.y + REPORT_CONTEXT_NODE.height), ...edges.map(edge => edge.labelY)) + 52;
  const connectionDescriptions = edges.map(edge => escapeHtml(`${names.get(edge.sourceId)} → ${names.get(edge.targetId)} · ${edge.label}`));
  const modeSwitch = `<div class="report-context-mode" role="group" aria-label="Umfang des Canvas-Ausschnitts">${[["direct", "Direkter Vorgänger"], ["path", "Ganzer Pfad"]].map(([mode, text]) => `<button type="button" class="button secondary small" data-report-context-path="${mode}" aria-pressed="${reportContextPathMode === mode}">${text}</button>`).join("")}</div>`;
  const emptyHint = documentation && reportContextPathMode !== "path" ? "Für diesen Absatz ist keine Verbindung in der Berichtsgrundlage hinterlegt." : "Für dieses Kärtchen ist im Canvas kein Vorgänger verbunden.";
  const markup = `<div class="report-context-head"><p class="report-context-title" aria-live="polite">${escapeHtml(title)}</p>${modeSwitch}</div>
    <div class="report-context-diagram"><div class="report-context-viewport" id="reportContextViewport" tabindex="0" role="region" aria-label="Scrollbarer Canvas-Ausschnitt"><div class="report-context-stage"><svg viewBox="${left} ${top} ${right - left} ${bottom - top}" style="--report-context-width:${right - left}px;--report-context-height:${bottom - top}px" role="img" aria-label="Canvas-Ausschnitt zu ${escapeHtml(title)}">
      <desc>${connectionDescriptions.join(". ")}</desc>
      <defs>${markerDefs}</defs>
      ${edges.map(edge => `<path class="report-context-edge" data-report-context-source="${escapeHtml(edge.sourceId)}" data-report-context-target="${escapeHtml(edge.targetId)}" d="${edge.path}" stroke="var(--edge-color-${edge.safeColor})" marker-end="url(#report-context-arrow-${edge.safeColor})"></path>`).join("")}
      ${nodes.map(node => node.markup).join("")}
      ${edges.map(edge => {
        // A mostly horizontal arrow carries its label above the line, so line and head stay visible.
        const from = nodePositions[edge.sourceId], to = nodePositions[edge.targetId];
        const flat = from && to && Math.abs(to.x - from.x) > Math.abs(to.y - from.y);
        return graphEdgeLabelMarkup(edge.label, edge.labelX, flat ? edge.labelY - 24 : edge.labelY);
      }).join("")}
    </svg></div></div>${edges.length ? `<ul class="report-context-connections" aria-label="Pfeile im Canvas-Ausschnitt">${connectionDescriptions.map(line => `<li>${line}</li>`).join("")}</ul>` : ""}</div>
    ${edges.length ? "" : `<p class="hint">${emptyHint}</p>`}`;
  const sameCard = reportContextPreview?.projectId === project.id && reportContextPreview.id === id;
  if (sameCard && reportContextPreview.markup === markup) return;
  const previous = elements.reportContextBody.querySelector(".report-context-viewport");
  const scroll = sameCard && previous ? { left: previous.scrollLeft, top: previous.scrollTop } : null;
  if (!sameCard) reportContextScale = 1;
  reportContextPreview = { projectId: project.id, id, markup };
  elements.reportContextBody.innerHTML = markup;
  elements.reportContextZoom.hidden = false;
  updateReportContextZoomControls();
  if (scroll && reportContextScale > 1.001) {
    const viewport = elements.reportContextBody.querySelector(".report-context-viewport");
    viewport.firstElementChild.style.setProperty("--report-context-scale", reportContextScale);
    viewport.classList.add("is-zoomed");
    viewport.scrollTo(scroll.left, scroll.top);
  }
}

function reportContextHeading(title) {
  return `<button type="button" class="report-context-select" data-focus-report-context aria-pressed="false" title="Im Canvas-Ausschnitt anzeigen">${escapeHtml(title)}</button>`;
}

function reportModuleCard(id) {
  return elements.reportCanvas.querySelector(`.module-card[data-module-id="${CSS.escape(id)}"]`);
}

function reportChanged(change) {
  DocumentEditor.changed(change);
}

function setReportIncluded(module,included) {
  lastHistoryAt = 0;
  module.values.includeInReport = included;
  retireLegacyReportTransitions();
  scheduleSave();
}

function renderModules() {
  retireLegacyReportTransitions();
  syncReportGraph({ notify: true });
  if (workView === "canvas") {
    requestCanvasRender();
    return;
  }
  if (workView === "report" && caseMode() === "documentationReport") { renderInvestigationReport(); return; }
  if (DocumentEditor.direct()) return reportChanged({art:'data'});
  const scrollTop = elements.reportCanvas.scrollTop;
  const focusedField = document.activeElement;
  const focusedCard = focusedField.closest(".module-card");
  const fieldSelector = ["[data-report-heading]", "[data-report-narrative]"].find(selector => focusedField.matches(selector));
  const selection = fieldSelector ? [focusedField.selectionStart, focusedField.selectionEnd] : null;
  const listed = reportListModules();
  const displayedModules = ReportWorkspace.filterModules(listed, reportListFilter);
  const moduleMarkup = displayedModules.map((module, visibleIndex) => {
    const sourceCount = module.images.length + (module.attachments?.length || 0);
    const relatedSource = project.modules.find((item) => item.id === module.values.derivedFromId);
    const includedInReport = module.values.includeInReport !== false;
    const inReport = includedInReport && isModuleComplete(module);
    const { heading, text } = reportEditorSource(module);
    const paragraphNumber = visibleIndex + 1;
    return `<article class="investigation-paragraph module-card ${module.id === selectedModuleId ? "selected" : ""}" data-status="${inReport ? "accepted" : "proposal"}" data-module-id="${escapeHtml(module.id)}">
      <header class="report-card-header">
        <span class="drag-handle" draggable="true" title="Zum Verschieben ziehen">⠿</span>
        <div class="module-main">
          ${reportContextHeading(`${paragraphNumber}. ${heading || "Freier Absatz"}`)}
        </div>
        <div class="module-actions">
          <span class="investigation-status">${inReport ? "Verwendete Fassung" : "Noch nicht im Bericht"}</span>
          <button type="button" class="icon-button" data-move="up" title="Nach oben" aria-label="Nach oben" ${visibleIndex === 0 ? "disabled" : ""}>↑</button>
          <button type="button" class="icon-button" data-move="down" title="Nach unten" aria-label="Nach unten" ${visibleIndex === displayedModules.length - 1 ? "disabled" : ""}>↓</button>
          <details class="report-card-options">
            <summary class="icon-button" aria-label="Weitere Absatzaktionen" title="Weitere Absatzaktionen">⋯</summary>
            <div>
              <button class="button secondary small" type="button" data-open-module-details="${escapeHtml(module.id)}">Details öffnen</button>
              <button class="button secondary small" type="button" ${module.type === "freeText" && module.values.documentOnly === true ? "hidden" : ""} data-report-show-canvas="${escapeHtml(module.id)}">Im Canvas zeigen</button>
              <button class="button secondary small report-list-toggle ${includedInReport ? "included" : ""}" type="button" data-toggle-report-module="${escapeHtml(module.id)}">${includedInReport ? "Aus Bericht entfernen" : "In Bericht aufnehmen"}</button>
            </div>
          </details>
        </div>
      </header>
      <div class="report-card-content">
        <div class="investigation-in-report${inReport ? "" : " is-empty"}">
          <span class="investigation-block-label">${inReport ? "Im Bericht" : "Textvorschau"}</span>
          ${text ? `<p class="investigation-reading">${escapeHtml(text)}</p>` : ""}
        </div>
        ${renderReportRedactionResult(module.id)}
        ${renderReportInlineEditor(module, inReport)}
        ${reportGraphPanel(module, { compact: true })}
        <div class="module-badges">
          ${sourceCount ? `<span class="badge">${sourceCount} ${sourceCount === 1 ? "Datei" : "Dateien"}</span>` : ""}
          ${relatedSource ? `<span class="badge">${escapeHtml(relationTypeDefinition(module.values.relationType || "derived").arrow)} · ${escapeHtml(moduleDisplayLabel(relatedSource))}</span>` : ""}
          ${module.type !== "freeText" && reportFactFromModule(module).includeAssessment ? `<span class="badge confidence-workspace-badge" data-confidence-level="${confidenceAssessment(module).level}">Confidence ${confidenceAssessment(module).level}/3 · ${escapeHtml(attributionLabel(module))}</span>` : ""}
          ${module.autoText ? '<span class="badge">Text automatisch</span>' : '<span class="badge">Text bearbeitet</span>'}
        </div>
      </div>
    </article>`;
  }).join("");
  const empty = project.modules.length
    ? '<div class="empty-state"><p>Keine Bausteine entsprechen diesem Filter.</p><button class="button secondary small" type="button" data-report-filter="all">Alle anzeigen</button></div>'
    : '<div class="empty-state"><p>Noch keine Recherchebausteine. Du kannst sie im Recherche-Canvas anlegen.</p></div>';
  elements.reportCanvas.innerHTML = `<div class="investigation-report">
    ${renderReportWorkspaceToolbar()}
    ${renderReportDocumentSection("intro")}
    <section class="investigation-section">
      <h3>Rechercheverlauf</h3>
      ${renderReportWorkspaceFilters()}
      ${renderReportRedactionControls()}
      <div class="report-module-list">${moduleMarkup || empty}</div>
    </section>
    ${renderReportDocumentSection("conclusion")}
  </div>`;

  bindReportWorkspaceActions();
  elements.reportCanvas.scrollTop = scrollTop;
  if (selection && focusedCard) {
    const card = reportModuleCard(focusedCard.dataset.moduleId);
    const field = card?.querySelector(fieldSelector);
    if (field) { field.focus({ preventScroll: true }); field.setSelectionRange(...selection); }
  }

  elements.reportCanvas.querySelectorAll(".module-card").forEach((card) => {
    card.addEventListener("click", (event) => {
      if (event.target.closest("button, input, textarea, select, details, form, .drag-handle, .investigation-new-version")) return;
      selectedModuleId = card.dataset.moduleId;
      elements.reportCanvas.querySelectorAll(".module-card").forEach((item) => item.classList.toggle("selected", item === card));
      renderInspector();
    });
    card.addEventListener("dblclick", (event) => {
      if (event.target.closest("button, input, textarea, select, details, form, .drag-handle, .investigation-new-version")) return;
      event.preventDefault();
      selectedModuleId = card.dataset.moduleId;
      openModuleDetails(card.dataset.moduleId);
    });
    card.addEventListener("dragstart", (event) => {
      if (!event.target.closest(".drag-handle")) return;
      draggedModuleId = card.dataset.moduleId;
      event.dataTransfer.setData("text/plain", draggedModuleId);
      event.dataTransfer.effectAllowed = "move";
      card.classList.add("dragging");
    });
    card.addEventListener("dragend", () => {
      draggedModuleId = null;
      card.classList.remove("dragging");
    });
    card.addEventListener("dragover", (event) => { if (draggedModuleId) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } });
    card.addEventListener("drop", (event) => {
      if (!draggedModuleId) return;
      event.preventDefault();
      event.stopPropagation();
      const box = card.getBoundingClientRect();
      reorderModule(draggedModuleId, card.dataset.moduleId, event.clientY >= box.top + box.height / 2 ? "after" : "before");
    });
    card.querySelectorAll("[data-move]").forEach((button) => {
      button.addEventListener("click", () => {
        moveModule(card.dataset.moduleId, button.dataset.move);
        const next = reportModuleCard(card.dataset.moduleId);
        (next?.querySelector(`[data-move="${button.dataset.move}"]:enabled`) || next?.querySelector("[data-move]:enabled"))?.focus();
      });
    });
  });
}

function handleReportEditorialClick(event) {
  const moduleButton = event.target.closest("[data-review-module]");
  if (moduleButton) {
    event.preventDefault();
    event.stopPropagation();
    openModuleDetails(moduleButton.dataset.reviewModule, "report");
    return;
  }
  if (event.target.closest("[data-review-case]")) {
    document.body.classList.remove("inspector-panel-open");
    document.body.classList.add("case-panel-open");
    elements.toggleInspectorPanelButton.classList.remove("active");
    elements.toggleCasePanelButton.classList.add("active");
    return;
  }
  if (event.target.closest("[data-edit-header]")) openReportHeaderEditor();
  if (event.target.closest("[data-open-report-preview]")) loadReportPreview(reportContextSelections.get(project.id));
}

function moveModule(id, direction) {
  const visible = ReportWorkspace.filterModules(reportListModules(), reportListFilter);
  const index = visible.findIndex((module) => module.id === id);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= visible.length) return;
  reorderModule(id, visible[target].id, direction === "up" ? "before" : "after");
}

function reorderModule(sourceId, targetId, placement = "before", reset = false) {
  draggedModuleId = null;
  if (isDocumentationCase()) {
    if (investigationModelBusy) {
      showToast("Bitte warte, bis die Textgenerierung abgeschlossen ist.");
      return;
    }
    if (!reorderInvestigation(sourceId, targetId, placement, reset)) return;
  } else if (reset) {
    const order = project.report.originalModuleOrder;
    if (!order) return;
    const modules = new Map(project.modules.map(module => [module.id, module]));
    const original = order.map(id => modules.get(id)).filter(Boolean);
    const known = new Set(original);
    let index = 0;
    // Leave newly added cards in their current slots. Deleted cards stay deleted.
    project.modules = project.modules.map(module => known.has(module) ? original[index++] : module);
    delete project.report.originalModuleOrder;
  } else {
    const original = project.report.originalModuleOrder || project.modules.map(module => module.id);
    if (!ReportWorkspace.reorder(project.modules, sourceId, targetId, placement)) return;
    project.report.originalModuleOrder = original;
    if (project.modules.length === original.length && project.modules.every((module, i) => original[i] === module.id)) {
      delete project.report.originalModuleOrder;
    }
  }
  if (sourceId) reportContextSelections.set(project.id, sourceId);
  lastHistoryAt = 0;
  renderModules();
  scheduleSave();
  const hint = elements.reportCanvas.querySelector(".report-order-hint");
  if (reset) showToast("Ursprüngliche Reihenfolge wiederhergestellt");
  else if (hint) showToast(hint.textContent);
  return true;
}

// Width preferences belong to the device, never to the case or its exports.
function setupReportDividers() {
  const { reportLayout: layout, reportCanvas: view } = elements;
  const outline = document.getElementById("outlineDivider");
  const context = document.getElementById("contextDivider");
  const key = "traceline.report-widths.v1";
  const sizes = {};
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    for (const id of [outline.id, context.id]) if (Number.isFinite(saved?.[id])) sizes[id] = saved[id];
  } catch { /* Optional local preferences. */ }

  function save() {
    try { localStorage.setItem(key, JSON.stringify(sizes)); } catch { /* Keep session settings. */ }
  }

  function apply(handle, min, max, initial) {
    const size = Math.round(Math.max(min, Math.min(max, sizes[handle.id] ?? initial)));
    handle.setAttribute("aria-valuemin", min);
    handle.setAttribute("aria-valuemax", max);
    handle.setAttribute("aria-valuenow", size);
    handle.setAttribute("aria-valuetext", size + " Pixel");
    return size;
  }

  function update() {
    const width = layout.clientWidth;
    if (!width) return;
    // Leave room for the outline, editor, padding, scrollbar and grid gap.
    const split = width >= 1230 && !elements.reportContextBody.hidden &&
      !document.body.classList.contains("inspector-panel-open");
    context.hidden = !split;
    if (split) {
      const right = apply(context, 340, width - 890, width * .32);
      layout.style.setProperty("--context-size", right + "px");
      context.style.right = right + "px";
    } else layout.style.removeProperty("--context-size");

    const available = view.clientWidth - 32;
    outline.hidden = available < 815 || !view.querySelector(".report-navigation");
    if (!outline.hidden) {
      const left = apply(outline, 200, available - 610, Math.min(320, width * .16));
      layout.style.setProperty("--outline-size", left + "px");
      outline.style.left = (left + 19) + "px";
      outline.style.top = view.offsetTop + "px";
    }
  }

  for (const handle of [outline, context]) {
    const sign = handle === outline ? 1 : -1;
    let drag;
    const resize = value => {
      sizes[handle.id] = Math.max(+handle.ariaValueMin, Math.min(+handle.ariaValueMax, value));
      update();
    };
    const reset = () => { delete sizes[handle.id]; update(); save(); };
    handle.title = "Ziehen oder Pfeiltasten zum Anpassen · Doppelklick zum Zurücksetzen";
    handle.ondblclick = reset;
    handle.onkeydown = event => {
      if (event.key === "Enter") return reset();
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      resize(+handle.ariaValueNow + sign * (event.key === "ArrowRight" ? 16 : -16));
      save();
    };
    handle.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary) return;
      handle.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, start: event.clientX, size: +handle.ariaValueNow };
    };
    handle.onpointermove = event => {
      if (drag?.id === event.pointerId) resize(drag.size + sign * (event.clientX - drag.start));
    };
    handle.onlostpointercapture = () => { drag = null; save(); };
  }
  const observer = new ResizeObserver(update);
  observer.observe(layout);
  observer.observe(view);
  new MutationObserver(update).observe(view, { childList: true });
}
