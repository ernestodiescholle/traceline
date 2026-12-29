// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
(function attachReportWorkspace(root) {
  function clean(value) { return String(value || ""); }

  function normalizeBlock(value = {}) {
    return {
      text: clean(value?.text),
      provider: ["manual", "localLlm"].includes(value?.provider) ? value.provider : "manual",
    };
  }

  // Accept only the numeric ranges we emit. No imported HTML or CSS enters
  // a report. Text length and fingerprint are checked again at display time.
  function normalizeFormats(formats) {
    if (!formats || typeof formats !== "object" || Array.isArray(formats)) return {};
    const saved = {};
    for (const [key, value] of Object.entries(formats)) {
      if (!key.startsWith("module:") && !["intro","conclusion","standardAssignment","assignmentSupplement"].includes(key)) continue;
      if (typeof value?.hash !== "string" || !/^[a-f0-9]{64}$/.test(value.hash) || !Array.isArray(value.runs)) continue;
      const runs = [];
      let previous = 0;
      for (const run of value.runs) {
        if (!Array.isArray(run) || run.length !== 3 || !run.every(Number.isSafeInteger)) continue;
        const [from,to,code] = run;
        if (from < previous || to <= from || code < 1 || code >= 96) continue;
        runs.push([from,to,code]);
        previous = to;
      }
      if (runs.length) saved[key] = { hash:value.hash, runs };
    }
    return Object.keys(saved).length ? { formats:saved } : {};
  }

  function normalizeDocument(candidate = {}, idFactory = () => "transition") {
    const includeEvidenceAppendix = typeof candidate?.includeEvidenceAppendix === "boolean"
      ? candidate.includeEvidenceAppendix
      : candidate?.includeEvidence !== false;
    const includeConfidenceScores = candidate?.includeConfidenceScores !== false;
    return {
      ...Object.fromEntries(["numberChapters", "numberSubs", "numberEntities", "chapterPages", "autoConfirmReportText"].filter(key => candidate?.[key] === true).map(key => [key, true])),
      ...normalizeFormats(candidate?.formats),
      intro: normalizeBlock(candidate?.intro),
      conclusion: normalizeBlock(candidate?.conclusion),
      includeEvidenceAppendix,
      includeConfidenceScores,
      // OSINT keeps the module array as its single active order. Only remember
      // the IDs needed to undo manual ordering, never a copy of the contents.
      ...(Array.isArray(candidate?.originalModuleOrder) && candidate.originalModuleOrder.length
        ? { originalModuleOrder: [...new Set(candidate.originalModuleOrder.filter(id => typeof id === "string" && id))] } : {}),
      ...(candidate?.graph ? { graph: normalizeGraphState(candidate.graph) } : {}),
      // Retired transition records remain recoverable in local backups only.
      legacyTransitions: Array.isArray(candidate?.legacyTransitions) ? candidate.legacyTransitions.map((item) => ({ ...item })) : [],
      transitions: Array.isArray(candidate?.transitions) ? candidate.transitions
        .filter((item) => item && item.beforeId && item.afterId)
        .map((item) => ({
          id: clean(item.id || idFactory()),
          beforeId: clean(item.beforeId),
          afterId: clean(item.afterId),
          text: clean(item.text),
          provider: ["manual", "localLlm"].includes(item.provider) ? item.provider : "manual",
          kind: item.kind === "language" ? "language" : "relation",
          stale: item.stale === true,
        })) : [],
    };
  }

  function counts(modules = []) {
    const included = modules.filter((module) => module?.values?.includeInReport !== false).length;
    return { all: modules.length, included, excluded: modules.length - included };
  }

  function filterModules(modules = [], filter = "all") {
    if (filter === "included") return modules.filter((module) => module?.values?.includeInReport !== false);
    if (filter === "excluded") return modules.filter((module) => module?.values?.includeInReport === false);
    return [...modules];
  }

  function transitionKey(beforeId, afterId) { return `${beforeId}::${afterId}`; }

  // Move one item relative to a visible target. Dropping back into the same slot is a no-op.
  function reorder(modules, sourceId, targetId, placement = "before") {
    if (sourceId === targetId) return false;
    const from = modules.findIndex(module => module.id === sourceId);
    const to = modules.findIndex(module => module.id === targetId);
    if (from < 0 || to < 0 || from === to + (placement === "after" ? 1 : -1)) return false;
    // A heading owns the following blocks up to the next peer or higher heading.
    const level = m => m.type === "freeText" && m.values?.documentOnly === true
      ? (m.values.documentKind === "chapter" ? 1 : m.values.documentKind === "sub" ? 2 : 3) : 3;
    const depth = level(modules[from]);
    const endOf = index => {
      let end = index + 1;
      while (end < modules.length && level(modules[end]) > depth) end++;
      return end;
    };
    const end = endOf(from);
    let at = to;
    if (to < from && placement === "before" && depth < 3) {
      let peer = to;
      while (peer >= 0 && level(modules[peer]) > depth) peer--;
      if (peer >= 0 && level(modules[peer]) === depth) at = peer;
    }
    if (to >= from && to < end) {
      if (placement !== "after" || end === modules.length) return false;
      at = end;
    }
    if (placement === "after") at = endOf(at);
    const group = modules.splice(from, end - from);
    modules.splice(at > from ? at - group.length : at, 0, ...group);
    return true;
  }

  function markTransitionValidity(document, includedModules, relationForPair = () => "") {
    const normalized = normalizeDocument(document);
    const current = new Set(includedModules.slice(0, -1).map((module, index) => transitionKey(module.id, includedModules[index + 1].id)));
    normalized.transitions.forEach((transition) => {
      const before = includedModules.find((module) => module.id === transition.beforeId);
      const after = includedModules.find((module) => module.id === transition.afterId);
      const missingRelation = transition.kind === "relation" && transition.provider === "localLlm" && !relationForPair(before, after);
      transition.stale = !current.has(transitionKey(transition.beforeId, transition.afterId)) || missingRelation;
    });
    return normalized;
  }

  // Compare the source, not just the destination id: delayed model responses must
  // never overwrite edits made while the local model was still running.
  function sourceFingerprint(value) { return JSON.stringify(value); }

  function isUnchangedProposal(job, suggestion) {
    // Paragraph restructuring is a valid editorial change; ignore only spacing.
    const normalize = value => clean(value).trim().replace(/\r\n/gu, "\n").replace(/[ \t]+/gu, " ");
    const same = (a, b) => normalize(a) === normalize(b);
    if (job.kind !== "module" || job.target === "text") return same(job.original.text, suggestion.text);
    if (job.target === "heading") return same(job.original.heading, suggestion.heading);
    return same(job.original.heading, suggestion.heading) && same(job.original.text, suggestion.text);
  }

  function retireTransitions(document, includedModules, relationForPair, textForModule, setText) {
    const normalized = markTransitionValidity(document, includedModules, relationForPair);
    normalized.transitions.forEach((transition) => {
      if (!transition.text.trim()) return;
      const after = includedModules.find((module) => module.id === transition.afterId);
      const merged = !transition.stale && Boolean(after);
      if (merged) setText(after, `${transition.text.trim()}\n\n${textForModule(after)}`, "manual");
      normalized.legacyTransitions.push({ ...transition, migratedToModule: merged ? after.id : "" });
    });
    normalized.transitions = [];
    return normalized;
  }

  async function createRedactionProposals(jobs, generate, { shouldStop = () => false, onProgress = () => {} } = {}) {
    const proposals = [];
    const errors = [];
    for (let index = 0; index < jobs.length; index += 1) {
      if (shouldStop()) break;
      const job = jobs[index];
      onProgress({ index, total: jobs.length, job, completed: index });
      try {
        const suggestion = await generate(job, proposals);
        if (shouldStop()) break;
        if (isUnchangedProposal(job, suggestion)) throw new Error("Das Modell hat den ausgewählten Text unverändert zurückgegeben. Bitte den Änderungsauftrag konkretisieren; es gibt nichts zu übernehmen.");
        proposals.push({ job, suggestion });
      } catch (error) {
        if (shouldStop()) break;
        errors.push({ job, message: String(error?.message || error) });
      }
      onProgress({ index, total: jobs.length, job, completed: index + 1 });
    }
    return { proposals, errors };
  }

  // Report inputs are a projection of registry fields, never of canvas geometry.
  // Sort keys before hashing: object insertion order is not a report change.
  function canonical(value) {
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    if (value && typeof value === "object") return `{${Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
    return JSON.stringify(value ?? null);
  }

  // Synchronous SHA-256 keeps the reducer deterministic while avoiding storing
  // the complete upstream graph three times per paragraph in localStorage.
  function inputFingerprint(value) {
    const bytes = new TextEncoder().encode(canonical(value));
    const data = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
    data.set(bytes); data[bytes.length] = 128;
    const view = new DataView(data.buffer);
    view.setUint32(data.length - 8, Math.floor(bytes.length / 0x20000000));
    view.setUint32(data.length - 4, bytes.length * 8 >>> 0);
    const k = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    const rotate = (n, count) => n >>> count | n << (32 - count);
    const w = new Int32Array(64);
    for (let offset = 0; offset < data.length; offset += 64) {
      for (let i = 0; i < 16; i++) w[i] = view.getInt32(offset + i * 4);
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15], b = w[i - 2];
        w[i] = w[i - 16] + (rotate(a, 7) ^ rotate(a, 18) ^ a >>> 3) + w[i - 7] + (rotate(b, 17) ^ rotate(b, 19) ^ b >>> 10) | 0;
      }
      let [a,b,c,d,e,f,g,j] = h;
      for (let i = 0; i < 64; i++) {
        const t1 = j + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + (e & f ^ ~e & g) + k[i] + w[i] | 0;
        const t2 = (rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + (a & b ^ a & c ^ b & c) | 0;
        j = g; g = f; f = e; e = d + t1 | 0; d = c; c = b; b = a; a = t1 + t2 | 0;
      }
      [a,b,c,d,e,f,g,j].forEach((value, i) => { h[i] = h[i] + value | 0; });
    }
    return h.map(n => (n >>> 0).toString(16).padStart(8, "0")).join("");
  }

  const graphStates = new Set(["CURRENT", "STALE", "MANUAL_TEXT_STALE", "PROPOSAL_READY", "PROPOSAL_GENERATING", "PROPOSAL_REJECTED", "ERROR"]);
  function normalizeGraphState(value = {}) {
    const record = item => item && typeof item === "object" && !Array.isArray(item);
    if (!record(value) || (value.sections != null && !record(value.sections))) throw new Error("Ungültige Berichtsvorschläge. Originalvorgang bleibt erhalten.");
    if (value.version != null && value.version !== 1) throw new Error("Nicht unterstützte Berichtsvorschläge. Originalvorgang bleibt erhalten.");
    const sections = Object.create(null);
    for (const [id, item] of Object.entries(value.sections || {})) {
      if (!record(item) || !graphStates.has(item.status)) throw new Error("Ungültiger Berichtsvorschlag. Originalvorgang bleibt erhalten.");
      for (const key of ["acceptedInputFingerprint", "currentInputFingerprint", "rejectedInputFingerprint", "legacyText", "legacyHeading", "reviewedParagraph", "error"]) {
        if (item[key] != null && typeof item[key] !== "string") throw new Error("Ungültiger Berichtsvorschlag.");
      }
      if (item.proposal != null && (!record(item.proposal) || typeof item.proposal.text !== "string" || typeof item.proposal.inputFingerprint !== "string"
        || !["ruleBased", "localLlm"].includes(item.proposal.provider)
        || (item.proposal.candidateId != null && typeof item.proposal.candidateId !== 'string')
        || (item.proposal.revision != null && (!Number.isInteger(item.proposal.revision) || item.proposal.revision < 0))
        || (item.proposal.changeReasons != null && (!Array.isArray(item.proposal.changeReasons) || !item.proposal.changeReasons.every(reason => typeof reason === "string"))))) throw new Error("Ungültiger Berichtsvorschlag. Originalvorgang bleibt erhalten.");
      sections[id] = JSON.parse(JSON.stringify(item));
      // A process cannot resume a model request after an application restart.
      if (sections[id].status === "PROPOSAL_GENERATING") sections[id].status = sections[id].proposal ? "PROPOSAL_READY" : "STALE";
    }
    return { version: 1, sections };
  }

  function relationGrade(project, values, sourceId, targetId, primary) {
    const evaluation = values.relationEvaluation;
    if (evaluation) return evaluation.version === 1 && evaluation.sourceId === sourceId && evaluation.targetId === targetId
      ? {status: evaluation.status, origin: 'edge', scope: evaluation.scope === 'accountHolder' ? 'accountHolder' : 'relationship'}
      : {status: 'unresolved', origin: 'changed-endpoints', scope: 'relationship'};
    if (!primary) return {status: values.attributionStatus || 'unresolved', origin: values.attributionStatus ? 'edge' : 'unrated', scope: 'relationship'};
    // Preserve legacy values, but never distribute one entity grade to several edges.
    const ambiguous = (project.canvas?.connections || []).some(edge => edge.targetId === targetId);
    return {status: ambiguous ? 'unresolved' : values.attributionStatus || 'unresolved', origin: ambiguous ? 'legacy-ambiguous' : 'legacy-primary', scope: 'relationship'};
  }

  function isAccountFact(entity) {
    return Boolean(entity && (entity.kind === 'genericAccount'
      || (entity.platform && ['Profil', 'Konto', 'Kanal'].includes(entity.subjectNoun))));
  }

  function isAccountHolderPair(source, target, relationType = 'derived') {
    return isAccountFact(source) && isAccountFact(target)
      && ['derived', 'uses', 'assignedTo', 'sameEntity', 'belongsTo'].includes(relationType);
  }

  function personRelation(source, target, type = "derived") {
    if (source?.kind === "person") return ["derived", "uses", "assignedTo", "sameEntity", "belongsTo"].includes(type);
    return target?.kind === "person" && source?.kind !== "caseRoot" && ["derived", "assignedTo", "sameEntity", "belongsTo"].includes(type);
  }

  // The analyst's own fields. A "Weitere Angabe" reports them unless switched
  // off; every other entity only reports fields released there explicitly.
  // Fields left over from an earlier type carry no flag and stay silent, so
  // existing cases keep their texts and fingerprints.
  function reportedCustomFields(type, fields) {
    return (Array.isArray(fields) ? fields : [])
      .filter(field => field && (type === "custom" ? field.report !== false : field.report === true) && String(field.key || "").trim() && String(field.value || "").trim())
      .map(field => ({ key: String(field.key), value: String(field.value) }));
  }

  function buildFactGraph(project, { registry, relationRegistry = [], basisRegistry = [], factForModule, rootId = "case-information-root" }) {
    const entities = new Map(), relations = new Map(), incoming = new Map(), outgoing = new Map();
    const hidden = new Set(["internalNotes", "note", "notes", "customColor", "customIcon", "canvasColor", "noteHtml", "researchOverviewVisibility"]);
    for (const module of project.modules) {
      const definition = registry[module.type] || { fields: [] };
      const fact = factForModule(module);
      const internalNote = module.values.canvasNote && module.values.includeInReport === false;
      const reportField = field => field.report !== false && !hidden.has(field.key) && (field.key !== "accessed" || module.values.includeAccessed) && !(internalNote && field.key === "text");
      const values = Object.fromEntries((definition.fields || []).filter(reportField)
        .filter(field => module.values[field.key] != null && module.values[field.key] !== "")
        .map(field => [field.key, String(module.values[field.key])]));
      const customFields = module.values.customFields;
      if (Array.isArray(customFields) && (module.type === "custom" || !customFields.length || customFields.some(field => typeof field?.report !== "boolean"))) values.customFields = customFields
        .filter(field => field && field.report !== false && (module.type === "custom" || field.report !== true) && String(field.key || "").trim() && String(field.value || "").trim()).map(field => ({ key: field.key, value: field.value }));
      const ownFields = module.type === "custom" ? [] : reportedCustomFields(module.type, customFields);
      if (Array.isArray(module.values.links)) values.links = module.values.links.map(link => ({ url: clean(link.url), label: clean(link.label) }));
      // The explicit release list is authoritative; the raw note kept in the text
      // provenance only counts for legacy projects without that list.
      const releasedNotes = [...new Set((Array.isArray(module.values.reportManualFacts) ? module.values.reportManualFacts
        : [module.values.reportTextProvenance?.noteSourceText]).filter(text => typeof text === "string" && text.trim()))];
      const evidence = [...(module.images || []), ...(module.attachments || [])].filter(asset => asset.includeInReport !== false)
        .map(asset => ({ id: asset.id, name: asset.name, caption: asset.caption || "", sha256: asset.sha256 || "", source: asset.source || "" }));
      const entity = {
        id: module.id, kind: module.type, label: fact.label, heading: fact.heading, hasCustomHeading: fact.hasCustomHeading,
        subject: fact.subject, platform: fact.platform, subjectNoun: fact.subjectNoun, idLabel: fact.idLabel,
        primaryValue: fact.primaryValue, values, fields: (fact.fields || []).filter(reportField), ...(ownFields.length ? { ownFields } : {}), evidence,
        status: module.values.attributionStatus || "probable", style: fact.style,
        included: module.values.includeInReport !== false,
        sources: { source: clean(module.values.source), url: clean(module.values.url), accessed: module.values.includeAccessed ? clean(module.values.accessed) : "" },
        manualFacts: releasedNotes.map(text => ({ id: `note:${module.id}:${inputFingerprint(text)}`, kind: "releasedNote", text, contextId: module.id, approval: 'explicit-version', origin: 'analyst-input' })),
      };
      entities.set(module.id, entity);
    }
    entities.set(rootId, { id: rootId, kind: "caseRoot", label: "Informationsgrundlage", values: { text: clean(project.case?.providedInfo) }, included: false, evidence: [], manualFacts: [], sources: {} });
    // Report paragraphs written in the document are never part of a research relation.
    const documentBlocks = new Set(project.modules.filter(module => module.type === "freeText" && module.values?.documentOnly === true).map(module => module.id));
    const add = (id, sourceId, targetId, values, relevant, primary) => {
      if (!entities.has(sourceId) || !entities.has(targetId) || sourceId === targetId || documentBlocks.has(sourceId) || documentBlocks.has(targetId)) return;
      // A note excluded from the report is an internal working step: it is
      // neither named nor quoted in any section. The target gets a hint instead.
      const internalSource = entities.get(sourceId).kind === "freeText" && !entities.get(sourceId).included;
      if (internalSource) relevant = false;
      const type = values.relationType || "derived";
      const features = [...new Set(values.relationBasis || [])].sort().map(key => ({ key, label: basisRegistry.find(item => item.key === key)?.label || key }));
      const customFeatures = [...new Set((values.customRelationBasis || []).filter((text, index) => values.customRelationBasisEnabled?.[index] !== false && String(text).trim()).map(text => String(text).trim()))].sort();
      const grade = relationGrade(project, values, sourceId, targetId, primary);
      const accountHolderAllowed = grade.scope === 'accountHolder' && ['probable', 'definite'].includes(grade.status)
        && isAccountHolderPair(entities.get(sourceId), entities.get(targetId), type)
        && (features.some(feature => ['profileImage', 'username', 'email', 'phone', 'displayName', 'url', 'organization', 'location', 'identifier'].includes(feature.key)) || customFeatures.length > 0);
      const relation = { id, sourceId, targetId, type, direction: "source-to-target", primary,
        label: clean(values.connectionLabel) || relationRegistry.find(item => item.key === type)?.report || type,
        features, customFeatures, evaluation: grade.status, evaluationOrigin: grade.origin, evaluationScope: grade.scope, accountHolderAllowed,
        reportRelevant: relevant, internalSource,
        // Only set when true: report-relevant relations keep their exact shape (and fingerprints).
        ...(values.personAssessment ? { personAssessment: true } : {}),
        // The analyst's own account of what led to this finding (optional,
        // only when filled: existing cases keep their fingerprints).
        ...(clean(primary ? values.relationFinding : values.finding).trim() ? { finding: clean(primary ? values.relationFinding : values.finding).trim() } : {}),
        // A direct person relation may point either way ("Person verwendet
        // Profil" or "Profil ist der Person zugeordnet"); never transitive.
        identityAllowed: primary && personRelation(entities.get(sourceId), entities.get(targetId), type) && ['probable', 'definite'].includes(grade.status) && (features.some(f => !["other", "payment"].includes(f.key)) || customFeatures.length > 0),
      };
      relations.set(id, relation);
      if (!relevant) return;
      if (!incoming.has(targetId)) incoming.set(targetId, []);
      if (!outgoing.has(sourceId)) outgoing.set(sourceId, []);
      incoming.get(targetId).push(relation); outgoing.get(sourceId).push(relation);
    };
    for (const module of project.modules) if (module.values.derivedFromId) add(`primary:${module.id}`, module.values.derivedFromId, module.id, module.values, module.values.relationIncludeInReport !== false, true);
    for (const edge of project.canvas?.connections || []) add(`extra:${edge.id}`, edge.sourceId, edge.targetId, edge, edge.includeInReport === true && !edge.personAssessment, false);
    // The primary research step is told first, additional edges afterwards.
    for (const entries of incoming.values()) entries.sort((a, b) => Number(b.primary) - Number(a.primary) || a.id.localeCompare(b.id));
    return { entities, relations, incoming, outgoing, order: project.modules.map(module => module.id), rootId };
  }

  // Replaces a told path through stations that are not in the report by one
  // bridge edge per nearest reported station (or the case information).
  // Identifiers (e-mail, username, phone, alias) are only a value: they stay
  // nameable as a search term even when they have no paragraph of their own.
  const NAMEABLE_HIDDEN = new Set(["email", "phone", "usernameEntity", "alias"]);
  function bridgeHiddenStations(graph, relations, sectionRelations, id) {
    const hidden = entityId => { const entity = graph.entities.get(entityId); return entity?.included === false && entity.kind !== "caseRoot" && !NAMEABLE_HIDDEN.has(entity.kind); };
    const told = [];
    let untoldOrigin = false;
    for (const edge of sectionRelations) {
      if (edge.targetId !== id) continue;
      if (!hidden(edge.sourceId)) { told.push(edge); continue; }
      // An observation from a hidden station cannot be told without naming it.
      if (edge.type !== "derived") { untoldOrigin = true; continue; }
      const starts = new Set(), via = [], seen = new Set([edge.sourceId]), queue = [edge.sourceId];
      while (queue.length) {
        const current = queue.shift(); via.push(current);
        for (const previous of relations.filter(item => item.targetId === current && item.type === "derived")) {
          if (seen.has(previous.sourceId)) continue;
          seen.add(previous.sourceId);
          if (hidden(previous.sourceId)) queue.push(previous.sourceId); else starts.add(previous.sourceId);
        }
      }
      if (!starts.size) untoldOrigin = true;
      for (const start of [...starts].sort()) {
        if (told.some(item => item.sourceId === start && item.targetId === id)) continue;
        told.push({ id: `bridge:${start}>${id}`, sourceId: start, targetId: id, type: "derived", direction: "source-to-target", primary: edge.primary,
          label: edge.label, features: [], customFeatures: [], evaluation: "unresolved", evaluationOrigin: "bridged", evaluationScope: "relationship",
          accountHolderAllowed: false, identityAllowed: false, reportRelevant: true, internalSource: false, bridged: true, via: via.slice() });
      }
    }
    // Research paths before observations, as before.
    return { told: told.sort((a, b) => Number(a.type !== "derived") - Number(b.type !== "derived")), untoldOrigin };
  }

  function planReportSection(graph, id) {
    const target = graph.entities.get(id);
    if (!target) return null;
    const entityIds = new Set([id]), relationIds = new Set(), visiting = new Set(), visited = new Set(), chain = [];
    let cycle = false;
    const visit = nodeId => {
      if (visiting.has(nodeId)) { cycle = true; return; }
      if (visited.has(nodeId)) return;
      visiting.add(nodeId);
      for (const relation of graph.incoming.get(nodeId) || []) {
        // Only documented discovery steps are traversed transitively. Other
        // relation types remain explicit local claims, not inferred causality.
        if (nodeId !== id && relation.type !== "derived") continue;
        relationIds.add(relation.id); entityIds.add(relation.sourceId);
        if (relation.type === "derived") visit(relation.sourceId);
        chain.push(relation.id);
      }
      visiting.delete(nodeId); visited.add(nodeId);
    };
    visit(id);
    const facts = [...entityIds].sort().map(key => graph.entities.get(key));
    const relations = [...relationIds].sort().map(key => graph.relations.get(key));
    const roles = facts.map(entity => ({ id: entity.id, role: entity.id === id
      ? ((graph.outgoing.get(id) || []).some(edge => edge.type === "derived") ? "newResult" : "finalFinding")
      : !(graph.incoming.get(entity.id) || []).some(edge => relationIds.has(edge.id)) ? "startingPoint" : "intermediate",
      confirms: relations.filter(edge => edge.sourceId === entity.id && ["evidencedBy", "sameEntity"].includes(edge.type)).map(edge => edge.targetId) }));
    // Dependencies retain the entire graph, prose is local to this section.
    // Only unpublished intermediate objects require an expanded path here.
    const sectionRelations = relations.filter(edge => edge.targetId === id);
    for (let index = 0; index < sectionRelations.length; index++) {
      const edge = sectionRelations[index], source = graph.entities.get(edge.sourceId);
      if (cycle || edge.type !== 'derived' || source?.included !== false || source.kind === 'caseRoot') continue;
      for (const previous of relations.filter(item => item.targetId === source.id && item.type === 'derived')) {
        if (!sectionRelations.includes(previous)) sectionRelations.push(previous);
      }
    }
    // Research paths before observations such as "erwähnt" or "veröffentlicht".
    if (!cycle) sectionRelations.sort((a, b) => Number(a.type !== 'derived') - Number(b.type !== 'derived') || chain.indexOf(a.id) - chain.indexOf(b.id));
    const sectionIds = new Set([id, ...sectionRelations.flatMap(edge => [edge.sourceId, edge.targetId])]);
    // Released notes and own fields belong to the entity's own paragraph only.
    const asNeighbour = ({ ownFields, ...entity }) => ({ ...entity, manualFacts: [] });
    const sectionFacts = facts.filter(entity => sectionIds.has(entity.id)).map(entity => entity.id === id ? entity : asNeighbour(entity));
    // The fingerprint covers exactly what this paragraph may say. Ancestors,
    // their notes and the case information only drive dependency tracking;
    // changing them no longer marks every descendant text as outdated.
    // The case information text itself never enters a finding paragraph.
    const input = { contractVersion: 7, facts: sectionFacts.map(entity => entity.kind === "caseRoot" ? { ...entity, values: {} } : entity), relations: sectionRelations, limitations: cycle ? ["cycle"] : [], style: target.style, included: target.included };
    // Stations "nur im Canvas" are not named. A path through them is told as a
    // bridge from the nearest station that is in the report – without the
    // features and grade of the bridged edges, which belong to other pairs.
    // The fingerprint above keeps the full path: same inputs, no new proposals.
    const { told, untoldOrigin } = cycle ? { told: sectionRelations, untoldOrigin: false } : bridgeHiddenStations(graph, relations, sectionRelations, id);
    const toldIds = new Set([id, ...told.flatMap(edge => [edge.sourceId, edge.targetId])]);
    const toldFacts = facts.filter(entity => toldIds.has(entity.id)).map(entity => entity.id === id ? entity : asNeighbour(entity));
    const internalSources = [...graph.relations.values()].filter(edge => edge.targetId === id && edge.internalSource).map(edge => edge.sourceId);
    // Additional connections to this finding that are not chosen for the report:
    // shown as a hint, never told and outside the fingerprint.
    const canvasOnly = [...graph.relations.values()].filter(edge => edge.targetId === id && !edge.primary && !edge.reportRelevant && !edge.internalSource && !edge.personAssessment)
      .map(edge => ({ relationId: edge.id, source: graph.entities.get(edge.sourceId) }));
    return { id, paragraphId: `paragraph:${id}`, entityIds: [...entityIds], relationIds: [...relationIds], internalSources, canvasOnly,
      sectionRelations: told, sectionFacts: toldFacts, untoldOrigin, mentionedBefore: graph.order.slice(0, graph.order.indexOf(id)).filter(key => sectionIds.has(key)),
      sourceObjects: facts.filter(entity => entity.id !== id), targetObjects: [target], facts, relations, roles,
      chain: [...new Set(chain)], evaluation: relations.map(edge => ({ relationId: edge.id, status: edge.evaluation })),
      limitations: cycle ? ["Zyklischer Rechercheweg: keine zeitliche Reihenfolge ableiten."] : [],
      sources: facts.map(entity => entity.sources), manualFacts: facts.flatMap(entity => entity.manualFacts),
      style: target.style, inputFingerprint: inputFingerprint(input) };
  }

  function dependentSections(previous, next) {
    const changed = new Set();
    for (const id of new Set([...(previous?.entities.keys() || []), ...next.entities.keys()])) {
      if (canonical(previous?.entities.get(id)) !== canonical(next.entities.get(id))) changed.add(id);
    }
    for (const id of new Set([...(previous?.relations.keys() || []), ...next.relations.keys()])) {
      const before = previous?.relations.get(id), after = next.relations.get(id);
      // Internal-note edges produce no prose, only an input hint on the target.
      const tracked = edge => edge?.reportRelevant || edge?.internalSource ? edge : null;
      if (canonical(tracked(before)) === canonical(tracked(after))) continue;
      if (before) changed.add(before.targetId);
      if (after) changed.add(after.targetId);
    }
    const queue = [...changed];
    for (let index = 0; index < queue.length; index++) {
      for (const edge of [...(previous?.outgoing.get(queue[index]) || []), ...(next.outgoing.get(queue[index]) || [])]) {
        if (!changed.has(edge.targetId)) { changed.add(edge.targetId); queue.push(edge.targetId); }
      }
    }
    return changed;
  }

  function changeReasons(before, nextPlan) {
    if (!before) return ["Recherchegrundlage geändert"];
    const reasons = [], prior = new Map((before.relations || []).map(edge => [edge.id, edge]));
    const after = new Map(nextPlan.relations.map(edge => [edge.id, edge]));
    for (const [id, edge] of after) {
      const old = prior.get(id);
      if (!old) { reasons.push("Relation hinzugefügt"); continue; }
      if (old.sourceId !== edge.sourceId || old.targetId !== edge.targetId) reasons.push("Relationsrichtung oder Endpunkt geändert");
      if (old.type !== edge.type || old.label !== edge.label) reasons.push("Beziehungstyp oder Beschriftung geändert");
      if (canonical(old.features) !== canonical(edge.features) || canonical(old.customFeatures) !== canonical(edge.customFeatures)) reasons.push("Verknüpfungsmerkmale geändert");
      if (old.evaluation !== edge.evaluation) reasons.push("Bewertungsstufe geändert");
      if (old.evaluationScope !== edge.evaluationScope) reasons.push("Bedeutung der Kontenzuordnung geändert");
    }
    if ([...prior.keys()].some(id => !after.has(id))) reasons.push("Relation entfernt");
    if (canonical(before.facts) !== canonical(nextPlan.facts)) reasons.push("Berichtsrelevante Angaben geändert");
    if (canonical(before.sources) !== canonical(nextPlan.sources)) reasons.push("Quelle oder Abrufzeitpunkt geändert");
    return [...new Set(reasons.length ? reasons : ["Berichtsumfang geändert"])];
  }

  // Pure reducer: never writes module.narrative. Unchanged sections keep both
  // their plan object and proposal; only dependency-affected drafts are built.
  function reconcileGraph(graph, state, previous, draftForPlan, modules) {
    const sections = state.sections, plans = new Map(previous?.plans || []), changed = dependentSections(previous?.graph, graph);
    const updated = [], byId = new Map(modules.map(module => [module.id, module]));
    for (const id of graph.order) {
      if (!changed.has(id) && plans.has(id)) continue;
      const priorPlan = plans.get(id);
      const plan = planReportSection(graph, id); plans.set(id, plan);
      let entry = sections[id];
      if (!entry) {
        entry = sections[id] = { status: "CURRENT", acceptedInputFingerprint: plan.inputFingerprint, currentInputFingerprint: plan.inputFingerprint, legacy: true };
        // Newly inserted modules get a draft. Existing legacy text is untouched.
        if (!previous || previous.graph.entities.has(id)) continue;
        entry.acceptedInputFingerprint = ""; entry.legacy = false;
      }
      const fingerprint = plan.inputFingerprint;
      if (entry.currentInputFingerprint === fingerprint && entry.acceptedInputFingerprint) continue;
      if (entry.currentInputFingerprint !== fingerprint) delete entry.reviewedParagraph;
      entry.currentInputFingerprint = fingerprint;
      if (entry.acceptedInputFingerprint === fingerprint) {
        entry.status = "CURRENT"; delete entry.proposal; delete entry.error; continue;
      }
      if (entry.rejectedInputFingerprint === fingerprint) { entry.status = "PROPOSAL_REJECTED"; delete entry.proposal; continue; }
      const module = byId.get(id);
      entry.staleStatus = module.autoText === false && module.values.narrativeProvider !== "ruleBased" ? "MANUAL_TEXT_STALE" : "STALE";
      try {
        const text = draftForPlan(plan);
        // Nothing to decide when the new draft reads exactly like the current
        // report text (e.g. after a contract upgrade): keep it as current.
        if (entry.acceptedInputFingerprint && module && String(text).trim() && String(text).trim() === String(module.narrative || "").trim()) {
          entry.acceptedInputFingerprint = fingerprint; entry.status = "CURRENT";
          delete entry.proposal; delete entry.staleStatus; delete entry.error; continue;
        }
        entry.revision = (entry.revision || 0) + 1;
        entry.proposal = { candidateId: `${id}:${entry.revision}:${fingerprint}`, revision:entry.revision, text, inputFingerprint: fingerprint, provider: "ruleBased", changeReasons: changeReasons(priorPlan, plan) };
        entry.status = "PROPOSAL_READY"; delete entry.error;
      } catch (error) { delete entry.proposal; entry.status = 'ERROR'; entry.error = String(error.message || error); }
      if (graph.entities.get(id).included) updated.push(id);
    }
    // Removed section records stay archived in the report state for recovery.
    for (const id of plans.keys()) if (!byId.has(id)) plans.delete(id);
    return { graph, plans, updated, recalculated: [...changed].filter(id => byId.has(id)) };
  }

  function acceptGraphProposal(entry, currentFingerprint, shown = entry?.proposal) {
    if (!shown || shown !== entry.proposal || shown.candidateId !== entry.proposal.candidateId || shown.revision !== entry.proposal.revision) return null;
    if (!entry?.proposal || entry.proposal.inputFingerprint !== currentFingerprint || entry.currentInputFingerprint !== currentFingerprint) return null;
    const proposal = entry.proposal;
    entry.acceptedInputFingerprint = currentFingerprint; entry.status = "CURRENT"; entry.legacy = false;
    delete entry.proposal; delete entry.rejectedInputFingerprint; delete entry.staleStatus; delete entry.error;
    return proposal;
  }
  function rejectGraphProposal(entry) {
    if (!entry?.proposal) return;
    entry.rejectedInputFingerprint = entry.proposal.inputFingerprint;
    entry.status = "PROPOSAL_REJECTED";
    delete entry.proposal; delete entry.error;
  }

  root.ReportWorkspace = { relationGrade, isAccountFact, isAccountHolderPair, personRelation, counts, filterModules, reorder, markTransitionValidity, retireTransitions, normalizeDocument, transitionKey, sourceFingerprint, isUnchangedProposal, createRedactionProposals,
    canonical, inputFingerprint, normalizeGraphState, reportedCustomFields, buildFactGraph, planReportSection, dependentSections, reconcileGraph, acceptGraphProposal, rejectGraphProposal };
})(globalThis);
