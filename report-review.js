// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
(function attachReportReview(root) {
  const strongIdentifierKeys = [
    "email", "username", "profileId", "accountId", "meetingId", "number", "phone",
    "domain", "ip", "hostname", "wallet", "identifier", "url",
  ];
  const attributionIdentifierKeys = ["url", "profileId", "accountId", "identifier", "wallet", "domain", "ip", "hostname"];
  const foundationTypes = new Set(["person", "email", "phone", "address", "username", "usernameEntity", "alias"]);

  function normalizedText(value) {
    return String(value || "")
      .toLocaleLowerCase("de-DE")
      .replace(/[„“”\"'’]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizedIdentifier(key, value) {
    let normalized = normalizedText(value);
    if (!normalized) return "";
    if (key === "username") normalized = normalized.replace(/^@/, "");
    if (key === "email") normalized = normalized.replace(/\s/g, "");
    if (["number", "phone", "meetingId"].includes(key)) normalized = normalized.replace(/[^\d+]/g, "");
    if (key === "url") normalized = normalized.replace(/\/$/, "");
    return normalized;
  }

  function moduleIdentifiers(module, keys = strongIdentifierKeys) {
    return keys.flatMap((key) => {
      const value = normalizedIdentifier(key, module.values?.[key]);
      return value ? [`${key}:${value}`] : [];
    });
  }

  function issue(level, code, message, moduleIds = []) {
    return { id: `${code}:${moduleIds.join(":") || "case"}`, level, code, message, moduleIds };
  }

  function claimsPersonIdentity(text) {
    return String(text || "").split(/(?<=[.!?])\s+/u).some((sentence) => {
      const positive = sentence
        .replace(/\b(?:keine?|nicht)\s+(?:belastbare|eindeutige|zweifelsfreie|wahrscheinliche)?\s*Zuordnung\b[^,;.!?]*/giu, "")
        .replace(/\b(?:nicht|keineswegs)\s+(?:eindeutig|zweifelsfrei|sicher)?\s*zugeordnet\b/giu, "")
        .replace(/\b(?:nicht|keineswegs)\s+(?:dieselbe|gleiche)\s+Person\b/giu, "")
        .replace(/\b(?:Identität|Identitätsprüfung)\b[^,;.!?]{0,45}\b(?:nicht|unbestätigt|unbelegt)\b/giu, "");
      return /\b(?:Identität|Identitätsprüfung)\b[^.!?]{0,70}\b(?:bestätigt|eindeutig|verifiziert|nachgewiesen)\b|\b(?:Profil|Konto|Benutzername|Rufnummer|Adresse)\b[^.!?]{0,90}\b(?:gehört\s+(?:zu|der|dem)|identifiziert|(?:der|dem|einer)\s+(?:recherchierten|betroffenen|genannten)\s+Person\s+zugeordnet)\b|\bgehört\b[^.!?]{0,50}\b(?:recherchierten|betroffenen|genannten)\s+Person\b|\b(?:derselben|gleichen|dieselbe|die gleiche)\s+Person\b|\b(?:eindeutig|zweifelsfrei)\s+zugeordnet\b|\b(?:Profil|Konto)\s+von\s+[A-ZÄÖÜ]/iu.test(positive);
    });
  }

  function build({ caseData = {}, modules = [], connections = [], paragraphs = [], caseRootId = "case-root", graphReviewResults = [], inputHints = [] } = {}) {
    const selectedModules = modules.filter((module) => module.values?.includeInReport !== false);
    const completeModules = selectedModules.filter((module) => module.complete !== false);
    const availableModules = new Map(modules.map((module) => [module.id, module]));
    const graphReviews = new Map(graphReviewResults.map(result => [result.moduleId, result]));
    const graphReviewForText = (moduleId, text) => {
      const result = graphReviews.get(moduleId);
      return result?.text === String(text || '').trim() ? result : null;
    };
    // This is a checked result from the shared graph contract, not another
    // account/identity heuristic. Missing or stale results grant no exception.
    const checkedAccountHolderText = result => result?.current === true && result.accountHolderAllowed === true && result.ok === true;
    const checkedGrades = result => result?.current === true && result.ok === true && result.exactGrades === true;
    const qualifiedPersonRelation = (module) => {
      const source = availableModules.get(module?.values?.derivedFromId);
      const knownBasis = new Set(["profileImage", "username", "email", "phone", "displayName", "url", "organization", "location", "identifier"]);
      const structured = (module?.values?.relationBasis || []).some((basis) => knownBasis.has(basis));
      const custom = (module?.values?.customRelationBasis || []).some((basis, index) => String(basis || "").trim() && module.values.customRelationBasisEnabled?.[index] !== false);
      const personRelation = root.ReportWorkspace?.personRelation
        ? root.ReportWorkspace.personRelation({ kind: source?.type }, { kind: module?.type }, module?.values?.relationType || "derived")
        : source?.type === "person";
      return Boolean(source) && personRelation && (structured || custom);
    };
    const availableIds = new Set(availableModules.keys());
    const reportIds = new Set(completeModules.map((module) => module.id));
    const issues = [];

    if (!String(caseData.caseNumber || "").trim()) {
      issues.push(issue("warning", "missing-case-number", "Die Referenznummer / Vorgangsnummer fehlt."));
    }
    if (!selectedModules.length) {
      issues.push(issue("error", "empty-report", "Es ist kein Recherchebaustein für den Bericht ausgewählt."));
    }

    const incomplete = selectedModules.filter((module) => module.complete === false);
    if (incomplete.length) {
      issues.push(issue("warning", "incomplete-modules", `${incomplete.length} ausgewählte Baustein(e) sind leer und werden nicht ausgegeben.`, incomplete.map((module) => module.id)));
    }

    completeModules.forEach((module) => {
      const values = module.values || {};
      const sourceId = values.derivedFromId;
      if (sourceId && sourceId !== caseRootId && !availableIds.has(sourceId)) {
        issues.push(issue("error", "broken-chain", "Die Recherchekette verweist auf ein nicht mehr vorhandenes vorheriges Ergebnis.", [module.id]));
      } else if (sourceId && sourceId !== caseRootId && !reportIds.has(sourceId) && !foundationTypes.has(availableModules.get(sourceId)?.type)) {
        issues.push(issue("warning", "excluded-source", "Das vorherige Rechercheergebnis ist vom Bericht ausgeschlossen; die Herleitung kann dadurch unklar wirken.", [module.id, sourceId]));
      }

      if (module.type !== "freeText" && values.attributionStatus !== "existenceOnly" && !String(values.url || "").trim() && !String(values.source || "").trim()) {
        issues.push(issue("warning", "missing-source", "Für diesen Baustein fehlt eine Quelle oder URL.", [module.id]));
      }

      const narrative = String(module.narrative || "").trim();
      const graphReview = graphReviewForText(module.id, narrative);
      const accountHolderText = checkedAccountHolderText(graphReview);
      if (graphReview?.accountHolderAllowed && graphReview.ok === false) {
        issues.push(issue("error", "graph-contract-violation", "Der verwendete Berichtstext entspricht nicht der aktuellen Recherchegrundlage: " + graphReview.errors.join(' '), [module.id]));
      }
      if (!accountHolderText && !qualifiedPersonRelation(module) && claimsPersonIdentity(narrative)) {
        issues.push(issue("error", "unbacked-person-attribution", "Der Berichtstext behauptet eine Personenidentität ohne dokumentierte geeignete Relation.", [module.id]));
      }
      const headingOnly = module.type === "freeText" && values.documentOnly === true && ["chapter", "sub", "intermediate"].includes(values.documentKind) && String(values.reportHeading || "").trim();
      if (!narrative && headingOnly) {
        // A chapter or sub-chapter heading from the document editor needs no text of its own.
      } else if (!narrative || narrative.includes("[Berichtstext ergänzen]")) {
        issues.push(issue("warning", "missing-narrative", "Der Berichtstext ist noch nicht vollständig ausgearbeitet.", [module.id]));
      } else if (module.autoText === false && normalizedText(narrative).length < 45) {
        issues.push(issue("info", "short-manual-text", "Der manuell bearbeitete Berichtstext ist sehr kurz und sollte auf Verständlichkeit geprüft werden.", [module.id]));
      }
      const readability = root.ReportText?.analyze?.(narrative, module.reportStatus ?? values.attributionStatus);
      if (readability?.longSentenceCount) {
        issues.push(issue("info", "long-sentence", `${readability.longSentenceCount} Satz/Sätze enthalten mehr als 30 Wörter und sollten auf Verständlichkeit geprüft werden.`, [module.id]));
      }
      if (readability?.forbiddenTerms?.length) {
        issues.push(issue("warning", "technical-language", "Der Berichtstext enthält interne oder unnötig technische Begriffe.", [module.id]));
      }
      if (readability?.repeatedOpenings?.length) {
        issues.push(issue("info", "repeated-sentence-opening", "Mehrere aufeinanderfolgende Sätze beginnen nahezu identisch.", [module.id]));
      }
      if (readability?.duplicateSentences?.length) {
        issues.push(issue("warning", "duplicate-statement", "Der Berichtstext enthält eine Aussage mehrfach.", [module.id]));
      }
      if (!accountHolderText && !checkedGrades(graphReview) && readability?.contradictoryAssessment) {
        issues.push(issue("error", "assessment-overstatement", "Die Formulierung ist stärker als die hinterlegte Zuordnungsstufe.", [module.id]));
      }
    });

    connections.filter((connection) => connection?.includeInReport === true).forEach((connection) => {
      const moduleIds = [connection.sourceId, connection.targetId].filter((id) => id && id !== caseRootId);
      const sourceAvailable = connection.sourceId === caseRootId || availableIds.has(connection.sourceId);
      if (!connection.sourceId || !connection.targetId || !sourceAvailable || !availableIds.has(connection.targetId)) {
        issues.push(issue("error", "broken-report-connection", "Ein für den Bericht aktivierter Zusammenhang verweist auf eine nicht mehr vorhandene Entität.", moduleIds));
        return;
      }
      if (!String(connection.connectionLabel || "").trim()) {
        issues.push(issue("warning", "unlabeled-report-connection", "Ein für den Bericht aktivierter zusätzlicher Zusammenhang besitzt noch keine aussagekräftige Beschriftung.", moduleIds));
      }
      if (!reportIds.has(connection.targetId)) {
        issues.push(issue("warning", "excluded-report-connection-target", "Das Ziel eines für den Bericht aktivierten Zusammenhangs wird selbst nicht im Bericht ausgegeben.", moduleIds));
      }
    });

    const labels = new Map();
    for (const module of selectedModules) {
      if (module.reportError) issues.push(issue("warning", "proposal-error", "Kein geprüfter Vorschlag möglich. Bitte den verwendeten Absatz und die Hinweise in den Details prüfen.", [module.id]));
      if (!module.reportLabel) continue;
      const key = normalizedText(module.reportLabel);
      if (!labels.has(key)) labels.set(key, []);
      labels.get(key).push(module.id);
    }
    for (const ids of labels.values()) if (ids.length > 1) {
      issues.push(issue("warning", "ambiguous-label", "Mehrere Karten tragen dieselbe Bezeichnung. Bitte anhand von Kennung oder Geburtsdatum unterscheiden und die Verweise prüfen.", ids));
    }
    const narrativeGroups = new Map();
    completeModules.forEach((module) => {
      const key = normalizedText(module.narrative);
      if (key.length < 45) return;
      const group = narrativeGroups.get(key) || [];
      group.push(module.id);
      narrativeGroups.set(key, group);
    });
    narrativeGroups.forEach((moduleIds) => {
      if (moduleIds.length > 1) issues.push(issue("warning", "duplicate-narrative", "Mehrere Bausteine enthalten denselben Berichtstext.", moduleIds));
    });

    const openingGroups = new Map();
    completeModules.forEach((module) => {
      const opening = normalizedText(module.narrative).split(" ").slice(0, 6).join(" ");
      if (opening.length < 20) return;
      const group = openingGroups.get(opening) || [];
      group.push(module.id);
      openingGroups.set(opening, group);
    });
    openingGroups.forEach((moduleIds) => {
      if (moduleIds.length >= 3) issues.push(issue("info", "repeated-opening", `${moduleIds.length} Berichtstexte beginnen sehr ähnlich.`, moduleIds));
    });

    paragraphs.forEach((paragraph) => {
      const quality = root.ReportText?.analyze?.(paragraph.text, paragraph.status);
      const moduleIds = paragraph.moduleIds || [];
      const accountHolderText = moduleIds.length === 1 && checkedAccountHolderText(graphReviewForText(moduleIds[0], paragraph.text));
      if (!accountHolderText && claimsPersonIdentity(paragraph.text) && !moduleIds.some((id) => qualifiedPersonRelation(availableModules.get(id)))) {
        issues.push(issue("error", "paragraph-unbacked-person-attribution", "Ein Rechercheabsatz behauptet eine Personenidentität ohne dokumentierte geeignete Relation.", moduleIds));
      }
      if (quality?.longSentenceCount) issues.push(issue("info", "paragraph-long-sentence", "Ein geplanter Rechercheabsatz enthält einen sehr langen Satz.", moduleIds));
      if (quality?.forbiddenTerms?.length) issues.push(issue("warning", "paragraph-technical-language", "Ein geplanter Rechercheabsatz enthält interne oder unnötig technische Begriffe.", moduleIds));
      if (quality?.repeatedOpenings?.length) issues.push(issue("info", "paragraph-repeated-opening", "In einem geplanten Rechercheabsatz beginnen Sätze mehrfach gleich.", moduleIds));
      if (quality?.duplicateSentences?.length) issues.push(issue("warning", "paragraph-duplicate-statement", "Ein geplanter Rechercheabsatz wiederholt dieselbe Aussage.", moduleIds));
      const verifiedGrades = moduleIds.length === 1 && checkedGrades(graphReviewForText(moduleIds[0], paragraph.text));
      if (!accountHolderText && !verifiedGrades && quality?.contradictoryAssessment) issues.push(issue("error", "paragraph-assessment-overstatement", "Ein geplanter Rechercheabsatz formuliert eine stärkere Zuordnung als gespeichert.", moduleIds));
    });

    const identifierGroups = new Map();
    completeModules.forEach((module) => {
      moduleIdentifiers(module, attributionIdentifierKeys).forEach((identifier) => {
        const group = identifierGroups.get(identifier) || [];
        group.push(module);
        identifierGroups.set(identifier, group);
      });
    });
    const reportedConflicts = new Set();
    identifierGroups.forEach((group, identifier) => {
      const statuses = new Set(group.map((module) => module.values?.attributionStatus || "probable"));
      if (group.length < 2 || statuses.size < 2) return;
      const moduleIds = [...new Set(group.map((module) => module.id))].sort();
      const conflictKey = moduleIds.join(":");
      if (reportedConflicts.has(conflictKey)) return;
      reportedConflicts.add(conflictKey);
      const identifierType = identifier.split(":", 1)[0];
      issues.push(issue("warning", "attribution-conflict", `Verknüpfte Bausteine mit derselben Kennung (${identifierType}) verwenden unterschiedliche Zuordnungsstufen.`, moduleIds));
    });

    // Editing hints from the current report plan: inputs that would otherwise
    // vanish silently or read badly. They never change case data.
    const seenHints = new Set();
    inputHints.forEach((hint) => {
      const key = `${hint.code}:${hint.relationId || ""}:${hint.message}`;
      if (!reportIds.has(hint.moduleId) || seenHints.has(key)) return;
      seenHints.add(key);
      issues.push({ ...issue(hint.level === "warning" ? "warning" : "info", `input-${String(hint.code).toLowerCase().replaceAll("_", "-")}`, hint.message, [hint.moduleId]),
        id: `input:${hint.code}:${hint.relationId || hint.moduleId}:${seenHints.size}` });
    });

    const evidenceCount = completeModules.reduce((sum, module) => sum + (module.images?.length || 0) + (module.attachments?.length || 0), 0);
    const unhashedEvidenceCount = completeModules.reduce((sum, module) => sum + [...(module.images || []), ...(module.attachments || [])].filter((file) => !file.sha256).length, 0);
    if (unhashedEvidenceCount) {
      issues.push(issue("warning", "unhashed-evidence", `${unhashedEvidenceCount} Belegdatei(en) besitzen noch keinen SHA-256-Prüfwert.`));
    }

    const severityRank = { error: 0, warning: 1, info: 2, ok: 3 };
    issues.sort((a, b) => severityRank[a.level] - severityRank[b.level]);
    return {
      issues,
      summary: {
        selectedCount: selectedModules.length,
        outputCount: completeModules.length,
        automaticCount: completeModules.filter((module) => module.autoText !== false).length,
        manualCount: completeModules.filter((module) => module.autoText === false).length,
        evidenceCount,
        warningCount: issues.filter((item) => item.level === "warning").length,
        errorCount: issues.filter((item) => item.level === "error").length,
        infoCount: issues.filter((item) => item.level === "info").length,
      },
    };
  }

  root.ReportReview = { build, normalizedText, moduleIdentifiers };
})(globalThis);
