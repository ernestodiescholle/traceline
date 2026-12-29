// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// TraceLine – OSINT preview and PDF export. The legacy DOCX generator remains internal.
// Classic script, loaded before app.js; shares its global scope (moved unchanged from app.js).
function validateForPrint() {
  return buildReportAnalysis().issues
    .filter((item) => item.level === "error" || item.level === "warning")
    .map((item) => item.message);
}

function buildReportReview() {
  const analysis = buildReportAnalysis();
  const basisHints = reportIncludedModules().filter(reportParagraphNeedsReview).map(module => ({
    level: "info", message: reportParagraphReviewMessage + (project.report.includeConfidenceScores !== false &&
      project.report.graph?.sections[module.id]?.acceptedLevel != null &&
      project.report.graph.sections[module.id].acceptedLevel !== confidenceAssessment(module).level
      ? ' Bewertung jetzt ' + confidenceAssessment(module).level + '/3, Text noch auf altem Stand.' : ''), module,
  }));
  const checks = [...analysis.issues.filter(item => item.level !== "info"), ...basisHints, ...analysis.issues.filter(item => item.level === "info")];
  for (const module of reportIncludedModules()) {
    if (isDocumentBlock(module) || !reportModuleText(module).trim()) continue;
    const meta = pendingReportExportMeta(module);
    if (meta.sourceDiffers) {
      checks.push({
        level: "warning",
        message: meta.acceptedSource && !meta.currentSource
          ? `Quelle im Bericht/PDF noch auf altem Stand („${meta.acceptedSource}“ statt entfernt/leer).`
          : meta.acceptedSource && meta.currentSource
            ? `Quelle im Bericht/PDF noch auf altem Stand („${meta.acceptedSource}“ statt „${meta.currentSource}“).`
            : `Neue Quelle („${meta.currentSource}“) noch nicht für Bericht/PDF freigegeben.`,
        module,
      });
    }
    if (meta.labelsDiffer) {
      checks.push({ level: "warning", message: "Bild- oder Dateibeschriftungen im Bericht/PDF sind noch auf einem früheren Stand.", module });
    }
  }
  if (project.report?.autoConfirmReportText === true) {
    checks.push({ level: "info", message: "Die Änderungsprüfung für Berichtstexte ist in diesem Vorgang deaktiviert. Bestehende Texte werden bei Rechercheänderungen automatisch als bestätigt geführt; abweichende Quellen und Beschriftungen bleiben separat prüfbar." });
  }
  if (!analysis.summary.errorCount && !analysis.summary.warningCount && !basisHints.length) checks.unshift({ level: "ok", message: "Pflichtangaben, Quellen, Texte und Verkettungen sind formal plausibel" });
  // Without confirmed text a section is not printed; its pictures stay out as well.
  const silent = reportIncludedModules().filter(m => !isDocumentBlock(m) && !reportModuleText(m).trim()).length;
  checks.push({ level: "ok", message: `${analysis.summary.outputCount - silent} Recherchebaustein(e) werden ausgegeben` + (silent ? `, ${silent} ohne Berichtstext nicht (auch deren Bilder)` : "") });
  if (analysis.summary.evidenceCount && !analysis.issues.some((item) => item.code === "unhashed-evidence")) {
    checks.push({ level: "ok", message: `${analysis.summary.evidenceCount} Belegdatei(en) mit Prüfwert dokumentiert` });
  }
  return checks;
}

const REPORT_REVIEW_COLLAPSED_KEY = "traceline.review-collapsed.";
function reportReviewDisclosure(id, title, summary, listItems, collapsed = false) {
  try {
    const preference = localStorage.getItem(REPORT_REVIEW_COLLAPSED_KEY + id);
    if (preference !== null) collapsed = preference === "true";
  } catch { /* Optional display preference. */ }
  return `<div class="report-review-heading"><strong>${title}</strong><div class="report-review-actions"><span>${summary}</span>
    <button type="button" class="button secondary small" data-review-toggle="${id}" aria-controls="review-${id}" aria-expanded="${!collapsed}">${collapsed ? "Einblenden" : "Ausblenden"}</button></div></div>
    <ul id="review-${id}" ${collapsed ? "hidden" : ""}>${listItems}</ul>`;
}

function toggleReportReview(event) {
  const button = event.target.closest("[data-review-toggle]");
  if (!button) return;
  const list = document.getElementById(button.getAttribute("aria-controls"));
  if (!list) return;
  list.hidden = !list.hidden;
  button.setAttribute("aria-expanded", String(!list.hidden));
  button.textContent = list.hidden ? "Einblenden" : "Ausblenden";
  try { localStorage.setItem(REPORT_REVIEW_COLLAPSED_KEY + button.dataset.reviewToggle, String(list.hidden)); } catch { /* Optional display preference. */ }
}

function reviewListItems(checks) {
  const modules = new Map(reportListModules().map(module => [module.id, module]));
  const groups = new Map();
  for (const item of checks) {
    const key = JSON.stringify([item.level, item.code, item.message, Boolean(item.module)]);
    if (!groups.has(key)) groups.set(key, { item, targets: new Set() });
    const targets = groups.get(key).targets;
    if (item.module) targets.add(item.module);
    for (const id of item.moduleIds || []) if (modules.has(id)) targets.add(modules.get(id));
  }
  return [...groups.values()].map(({ item, targets }) => {
    const message = escapeHtml(item.message);
    const links = [...targets].map(module => {
      const button = item.module || item.code === "missing-narrative" || item.code === "input-comparison-conflict"
        ? reportParagraphJumpButton(module)
        : `<button class="button secondary small" type="button" data-open-report-details="${escapeHtml(module.id)}" data-report-case="${escapeHtml(project.id)}">Details öffnen</button>`;
      return `<strong>${escapeHtml(reportEditorSource(module).heading)}</strong>${button}`;
    }).join("");
    const actions = targets.size >= 3 && item.level !== "error"
      ? `<details><summary>${targets.size} betroffene Absätze anzeigen</summary><div class="report-review-paragraph">${links}</div></details>`
      : links;
    return `<li class="${item.level}"><span>${reportIssueIcon(item.level)}</span>${links
      ? `<div class="report-review-paragraph"><p>${message}</p>${actions}</div>` : message}</li>`;
  }).join("");
}

function renderPreviewReview(direct = false) {
  const checks = buildReportReview();
  const errors = checks.filter(item => item.level === "error").length;
  const hints = checks.filter(item => item.level === "warning" || item.level === "info").length;
  const errorSummary = errors ? `<b class="report-review-error"><i aria-hidden="true">!</i> ${errors} Fehler</b>` : "";
  const hintSummary = hints ? storageCount(hints, errors ? "weiterer Hinweis" : "Hinweis", errors ? "weitere Hinweise" : "Hinweise") : "";
  elements.previewReview.innerHTML = reportReviewDisclosure("osint", "Exportprüfung",
    [errorSummary, hintSummary].filter(Boolean).join(" · ") || "Keine offenen Warnungen",
    reviewListItems(checks), direct);
  if (!errors && !hints) return;
  const list = elements.previewReview.querySelector("#review-osint");
  const filters = document.createElement("div");
  filters.className = "review-filters";
  filters.setAttribute("role", "group");
  filters.setAttribute("aria-label", "Exportprüfung filtern");
  for (const [label, selector] of [["Alle", "li"], [errors && "Fehler", ".error"], [hints && "Hinweise", ".warning, .info"]]) {
    if (!label) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("aria-controls", list.id);
    button.setAttribute("aria-pressed", String(selector === "li"));
    button.onclick = () => {
      for (const item of list.children) item.hidden = !item.matches(selector);
      for (const option of filters.children) option.setAttribute("aria-pressed", String(option === button));
    };
    filters.append(button);
  }
  list.before(filters);
}

function handlePreviewReviewClick(event) {
  const button = event.target.closest("[data-open-report-paragraph], [data-open-report-details]");
  if (button) openReportParagraph(button);
  else toggleReportReview(event);
}

function numberReportFigures(paragraphs) {
  let figureOffset = 0;
  return paragraphs.map((paragraph) => {
    const numbered = { ...paragraph, figureOffset };
    figureOffset += paragraph.modules.reduce((count, module) => count + module.images.length, 0);
    return numbered;
  });
}

function collectReportData() {
  retireLegacyReportTransitions();
  const c = project.case;
  const included = reportIncludedModules();
  const modules = included.filter(m => isDocumentBlock(m) || reportModuleText(m).trim()).map(module => {
    const entry = project.report.graph?.sections[module.id];
    const pending = entry && entry.acceptedInputFingerprint !== entry.currentInputFingerprint;
    const files = list => list.filter(file => file.includeInReport !== false).map(file => {
      const row = pending && Array.isArray(entry.acceptedLabels) && entry.acceptedLabels.find(r => Array.isArray(r) && r[0] === file.id);
      return row && typeof row[1] === 'string' && typeof row[2] === 'string' ? {...file,caption:row[1],name:row[2]} : file;
    });
    return {...module, printSource:pending && typeof entry.acceptedSource === 'string' ? entry.acceptedSource : undefined,
      printTitle:pending && typeof entry.acceptedTitle === 'string' ? entry.acceptedTitle : moduleTitle(module),
      images:files(module.images),attachments:files(module.attachments || [])};
  });
  const facts = modules.map(reportFactFromModule);
  modules.forEach((module, index) => { module.reportAssessmentVisible = facts[index].includeAssessment; });
  // The graph plans proposals. Export reads only the currently used text and
  // never silently regenerates it from newer research inputs.
  const reportParagraphs = numberReportFigures(modules.flatMap((module, index) => {
    const text = reportModuleText(module);
    if (!text && !module.images.length && !module.attachments.length && !isDocumentBlock(module)) return [];
    return [{ id: module.id, moduleIds: [module.id], modules: [module], title: usedReportHeading(module, facts[index]),
      text, style: module.autoText ? facts[index].style : "manual", status: facts[index].status }];
  }));
  // Unnumbered levels are transparent. Numbered siblings, including findings
  // before the first heading, share their visible parent's sequence.
  const settings = project.report;
  const root = { prefix: "", count: 0 };
  let chapter = root, sub = root, previous;
  function child(parent) {
    return { prefix: parent.prefix + (++parent.count) + ".", count: 0 };
  }
  for (const paragraph of reportParagraphs) {
    const module = paragraph.modules[0];
    const kind = isDocumentBlock(module) ? module.values.documentKind : "entity";
    paragraph.kind = kind;
    if (kind === "chapter") {
      chapter = settings.numberChapters ? child(root) : root;
      sub = chapter;
      if (settings.numberChapters) paragraph.prefix = chapter.prefix + " ";
      const emptyPrevious = previous?.kind === "chapter" && !previous.text.trim()
        && !previous.modules.some(m => m.images.length || m.attachments?.length);
      paragraph.pageBreak = settings.chapterPages === true && !emptyPrevious;
    } else if (kind === "sub") {
      sub = settings.numberSubs ? child(chapter) : chapter;
      if (settings.numberSubs) paragraph.prefix = sub.prefix + " ";
    } else if (kind === "entity" && settings.numberEntities && paragraph.title) {
      paragraph.prefix = child(sub).prefix + " ";
    }
    previous = paragraph;
  }
  const assignment = reportAssignment(c);
  const information = String(c.providedInfo || "").split(/\r?\n/).map((line) => line.trim().replace(/^[-•*]\s*/, "")).filter(Boolean);
  const includeEvidenceAppendix = project.report.includeEvidenceAppendix !== false;
  const includeConfidenceScores = project.report.includeConfidenceScores !== false;
  // Keep leading whitespace only for styled or indented text.
  function sectionText(key) {
    const text = project.report[key].text;
    return (project.report.formats?.[key] || hasReportIndent(text)) && text.trim() ? text : text.trim();
  }
  const evidence = modules.flatMap((module) => [
    ...module.images.map((file) => ({ module, file, label: file.caption || file.name, image: true })),
    ...(module.attachments || []).map((file) => ({ module, file, label: file.caption ? `${file.caption} (${file.name})` : file.name, image: false })),
  ]);
  return {
    caseData: c,
    formats: project.report.formats,
    assignment,
    information,
    modules,
    reportParagraphs,
    evidence,
    reportIntro: sectionText('intro'),
    reportConclusion: sectionText('conclusion'),
    includeEvidenceAppendix,
    includeConfidenceScores,
  };
}

function organizationHeaderLines(caseData) {
  return [caseData.authority, caseData.directorate, caseData.organizationalUnit, caseData.organizationExtra]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
}

function renderPrintReport(reportData = collectReportData(), logo = caseProfileLogo(reportData.caseData), target = elements.printReport) {
  const { caseData: c, assignment, modules: printableModules, reportParagraphs, reportIntro, reportConclusion, includeEvidenceAppendix, includeConfidenceScores } = reportData;
  target.innerHTML = `${reportHeaderMarkup(c, logo)}
    <h1 class="report-main-title">${escapeHtml(reportDocumentTitle(c))}</h1>
    <section class="report-section">
      <h2>Fallinformationen</h2>
      <dl class="facts">
        <dt>Referenznummer / Vorgangsnummer:</dt><dd>${escapeHtml(valueOrPlaceholder(c.caseNumber))}</dd>
        <dt>Gegen:</dt><dd>${escapeHtml(valueOrPlaceholder(c.subject))}</dd>
        <dt>Verantwortliche Person:</dt><dd>${escapeHtml(valueOrPlaceholder(c.caseOfficer))}</dd>
        <dt>Organisation:</dt><dd>${escapeHtml(valueOrPlaceholder(c.department))}</dd>
      </dl>
    </section>
    <section class="report-section"><h2>Informationsgrundlage</h2>${renderInformationList(c.providedInfo)}</section>
    <section class="report-section"><h2>Auftrag</h2>${paragraphs(assignment)}</section>
    <section class="report-section"><h2>Rechercheergebnisse</h2>${(reportParagraphs.length || reportIntro) ? `<p class="report-intro">${escapeHtml(reportIntro || "Die folgenden Abschnitte geben den Rechercheverlauf und die daraus gewonnenen Erkenntnisse wieder.").replaceAll("\n", "<br />")}</p>${reportParagraphs.map((paragraph) => renderPrintParagraph(paragraph, includeConfidenceScores)).join("")}` : "<p>–</p>"}</section>
    ${reportConclusion ? `<section class="report-section report-conclusion"><h2>Abschluss</h2>${paragraphs(reportConclusion)}</section>` : ""}
    <div class="signature-block"><div class="signature-line">${escapeHtml(valueOrPlaceholder(c.author, "Bearbeitung"))}</div></div>
    ${includeEvidenceAppendix ? renderEvidenceAppendix(printableModules) : ""}`;
  formatPrintReport(target, reportData);
}

// Plain text is authoritative. A change outside the editor must never move a
// highlight to a different fact. Only numeric ranges for matching text render.
const reportMarkers = ['', '#ffef90', '#bdf2bd', '#bfe7ff', '#ffd2e6', '#ffd4a8'];
function reportStyles(text, format) {
  const styles = new Uint8Array(text.length);
  if (!Array.isArray(format?.runs) || format.hash !== ReportWorkspace.inputFingerprint(text)) return styles;
  let previous = 0;
  for (const run of format.runs) {
    if (!Array.isArray(run)) continue;
    const [from, to, code] = run;
    if (![from,to,code].every(Number.isInteger) || from < previous || to <= from || to > text.length ||
        code < 1 || code >= reportMarkers.length * 16) continue;
    styles.fill(code, from, to);
    previous = to;
  }
  return styles;
}

// Lists are plain text: "• " or "1. " at the start of a line, one leading tab
// per level. A date such as "12. September" is not a list item.
const reportListLine = /^(\t*)(?:(•)|(\d{1,3})\.) (?!(?:Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)(?!\p{L}))/u;
const hasReportIndent = text => String(text || '').split('\n').some(line => line[0] === '\t' || reportListLine.test(line));

// Wrapped lines of an item continue below its text, not below its marker.
function reportLineBox(line) {
  const item = line.match(reportListLine), level = line.match(/^\t*/)[0].length;
  if (!item && !level) return null;
  const hang = !item ? 0 : item[2] ? .63 : .56 * item[3].length + .56;
  const box = document.createElement('span');
  box.dataset.reportLine = level;
  box.style.cssText = 'display:inline-block; width:100%; box-sizing:border-box; vertical-align:top; tab-size:0; ' +
    'padding-left:' + ((item ? 1.4 : 0) + level * 1.6 + hang).toFixed(2) + 'em; text-indent:' + (-hang).toFixed(2) + 'em';
  return box;
}

function drawReportText(node, text, styles) {
  const fragment = document.createDocumentFragment(), runs = [];
  node.style.whiteSpace = 'pre-wrap';
  const boxes = [];
  for (let from = 0; from < text.length;) {
    const stop = text.indexOf('\n',from) < 0 ? text.length : text.indexOf('\n',from);
    const box = reportLineBox(text.slice(from,stop));
    if (box) boxes.push([from,stop,box]);
    from = stop + 1;
  }
  let line = boxes.shift();
  for (let i = 0, end; i < text.length; i = end) {
    const code = styles[i];
    if (line && i >= line[1]) line = boxes.shift();
    const inside = line && i >= line[0];
    if (inside && i === line[0]) fragment.append(line[2]);
    const parent = inside ? line[2] : fragment, limit = inside ? line[1] : line ? line[0] : text.length;
    end = i + 1;
    while (end < limit && styles[end] === code) end++;
    const value = text.slice(i,end);
    if (!code) { parent.append(value); continue; }
    const span = document.createElement('span');
    span.textContent = value;
    span.dataset.reportMark = code;
    if (code & 1) span.style.fontWeight = 'bold';
    if (code & 2) span.style.fontStyle = 'italic';
    span.style.textDecorationLine = [code & 4 ? 'underline' : '', code & 8 ? 'line-through' : ''].join(' ').trim();
    span.style.backgroundColor = reportMarkers[code >> 4];
    parent.append(span);
    if (runs.at(-1)?.[1] === i && runs.at(-1)[2] === code) runs.at(-1)[1] = end;
    else runs.push([i,end,code]);
  }
  node.replaceChildren(fragment);
  return runs;
}

function formatPrintReport(root, data) {
  const texts = [data.reportIntro,data.reportConclusion,data.caseData.standardAssignment,data.caseData.assignmentSupplement,
    ...data.reportParagraphs.map(row => row.text)];
  if (!data.formats && !texts.some(hasReportIndent)) return;
  function apply(parent, key, text) {
    if (!parent || !(data.formats?.[key] || hasReportIndent(text))) return;
    const styles = reportStyles(text, data.formats?.[key]);
    if (!styles.some(Boolean) && !hasReportIndent(text)) return;
    const [first, ...others] = parent.querySelectorAll(':scope > p:not(.source-line)');
    if (!first) return;
    others.forEach(p => p.remove());
    drawReportText(first, text, styles);
  }
  const sections = root.querySelectorAll(':scope > .report-section');
  apply(sections[3], 'intro', data.reportIntro || sections[3].querySelector('.report-intro')?.innerText || '');
  apply(root.querySelector('.report-conclusion'), 'conclusion', data.reportConclusion);
  const keys = ['standardAssignment','assignmentSupplement'];
  if (keys.some(key => data.formats?.[key] || hasReportIndent(data.caseData[key]))) {
    const lines = keys.map(key => String(data.caseData[key] || '')).filter(text => text.trim());
    if (lines.map(text => text.trim()).join('\n\n') === data.assignment && lines.length) {
      sections[2].querySelectorAll('p').forEach(p => p.remove());
      for (const key of keys) {
        const text = String(data.caseData[key] || '');
        if (!text.trim()) continue;
        const p = document.createElement('p');
        drawReportText(p, text, reportStyles(text, data.formats?.[key]));
        sections[2].append(p);
      }
    }
  }
  root.querySelectorAll('article.module-report').forEach((article,i) => {
    const row = data.reportParagraphs[i];
    apply(article, 'module:' + row.id, row.text);
  });
}

function reportDocumentTitle(c) {
  return String(c.reportTitle || "").trim() || "Online Recherche & Internetermittlungen (OSINT)";
}

function reportHeaderMarkup(c, logo) {
  const organizationLines = organizationHeaderLines(c);
  const logoSource = profileLogoSource(logo);
  return `
    ${organizationLines.length || logoSource ? `<header class="report-page-header ${logoSource ? "with-logo" : ""}">
      <div class="report-office">${organizationLines.map(escapeHtml).join("<br />")}</div>
      ${logoSource ? `<img class="report-logo" src="${escapeHtml(logoSource)}" alt="${escapeHtml(logo.name || "Organisationslogo")}" />` : ""}
    </header>` : ""}
    <div class="report-meta"><div class="report-meta-grid">
      <span>Bearbeitung:</span><span>${escapeHtml(valueOrPlaceholder(c.author))}</span>
      <span>Durchwahl:</span><span>${escapeHtml(valueOrPlaceholder(c.extension))}</span>
      <span>Datum:</span><span>${escapeHtml(formatDate(c.date) || "–")}</span>
    </div></div>`;
}

function renderConfidenceScores(modules) {
  const entities = modules.filter((module) => module.type !== "freeText" && module.reportAssessmentVisible === true);
  if (!entities.length) return "";
  return `<div class="confidence-score-list">${entities.map((module) => {
    const assessment = confidenceAssessment(module);
    return `<div class="confidence-score" data-confidence-level="${assessment.level}"><strong>Confidence-Stufe ${assessment.level}/3</strong><span>${escapeHtml(assessment.label)}${entities.length > 1 ? ` · ${escapeHtml(moduleDisplayLabel(module))} – ${escapeHtml(moduleTitle(module))}` : ""}</span></div>`;
  }).join("")}</div>`;
}

function renderPrintParagraph(paragraph, includeConfidenceScores = true) {
  const figures = paragraph.modules.flatMap((module) => module.images.map((image) => ({ module, image })));
  const style = ({ chapter: "document-chapter", sub: "document-subheading", intermediate: "document-intermediate" })[paragraph.kind] || "";
  return `<article class="module-report ${paragraph.pageBreak ? "document-page-break " : ""}${figures.length ? "has-evidence" : ""}">
    ${paragraph.title ? `<h3 class="${escapeHtml(String(style))}">${paragraph.prefix ? `<span class="document-number">${escapeHtml(paragraph.prefix)}</span>` : ""}<span class="document-heading">${escapeHtml(paragraph.title)}</span></h3>` : ""}
    ${paragraphs(paragraph.text)}
    ${includeConfidenceScores ? renderConfidenceScores(paragraph.modules) : ""}
    ${paragraph.modules.filter(module => !module.images.length).map(renderReportSource).join('')}
    ${renderFigureRows(figures, paragraph)}
  </article>`;
}

function renderFigureRows(figures, paragraph) {
  const rows = [];
  for (let i = 0; i < figures.length;) {
    const first = figures[i];
    const count = [2,3].includes(first.module.values.reportColumns) ? first.module.values.reportColumns : 1;
    const cells = [];
    while (cells.length < count && figures[i]?.module === first.module) {
      const imageIndex = i;
      const {module, image} = figures[i++];
      const scale = Number.isFinite(image.printScale) ? Math.min(100, Math.max(25, image.printScale)) : null;
      cells.push(`<figure class="evidence-figure"><img ${scale ? `style="width:${scale}%;height:auto;max-height:none;max-width:100%"` : ""} src="${escapeHtml(localAssetSource(image.dataUrl || image.source))}" alt="Beleg: ${escapeHtml(image.name || 'Bild')}" /><figcaption>Abbildung ${paragraph.figureOffset + imageIndex + 1}: ${escapeHtml(image.caption || image.name)}</figcaption>${renderReportSource(module)}</figure>`);
    }
    rows.push(count === 1 ? cells[0] : `<div class="figure-row" style="--columns:${count}">${cells.join("")}</div>`);
  }
  return rows.join("");
}

function rawReportSourceText(module) {
  if (typeof module.printSource === 'string') return module.printSource.trim();
  const links = module.type === 'contentEntry' ? contentLinks(module).map(link => ({
    label: String(link.label || '').trim(),
    url: String(link.url || '').trim(),
  })).filter(link => link.url) : [];
  if (links.length) return links.map(link => `${link.label ? link.label + ': ' : ''}${link.url}`).join('\n');
  return String(module.values?.url || '').trim() || String(module.values?.source || '').trim();
}

function reportSourceText(module) {
  if (module?.values?.includeSource === false) return '';
  return rawReportSourceText(module);
}

function renderReportSource(module) {
  const source = reportSourceText(module);
  const accessed = module.values.includeAccessed === true && module.values.accessed ? formatDate(module.values.accessed, true) : '';
  return source || accessed ? `<p class="source-line">${source ? `<strong>Quelle:</strong> ${escapeHtml(source).replaceAll('\n', '<br>')}` : ''}${accessed ? `${source ? '<br>' : ''}Abruf: ${escapeHtml(accessed)} Uhr` : ''}</p>` : '';
}

function renderEvidenceAppendix(modules) {
  const evidence = modules.flatMap((module) => [
    ...module.images.map((file) => ({ module, file, label: file.caption || file.name })),
    ...(module.attachments || []).map((file) => ({ module, file, label: file.caption ? `${file.caption} (${file.name})` : file.name })),
  ]);
  if (!evidence.length) return "";
  return `<section class="report-section evidence-appendix"><h2>Anlagen- und Belegverzeichnis</h2><table><thead><tr><th>Nr.</th><th>Beleg</th><th>Zuordnung</th><th>Dateiangaben</th><th>SHA-256</th></tr></thead><tbody>${evidence.map(({ module, file, label }, index) => `<tr><td>${index + 1}</td><td>${escapeHtml(label)}</td><td>${escapeHtml(moduleDisplayLabel(module))} – ${escapeHtml(module.printTitle ?? moduleTitle(module))}</td><td>${escapeHtml(file.type || "–")}${file.size ? `<br>${escapeHtml(formatFileSize(file.size))}` : ""}${file.addedAt ? `<br>Import: ${escapeHtml(formatDate(file.addedAt, true))} Uhr` : ""}</td><td class="hash-cell">${escapeHtml(file.sha256 || "nicht vorhanden")}</td></tr>`).join("")}</tbody></table></section>`;
}

function paragraphs(value) {
  return String(value).split(/\n{2,}/).map((paragraph) => `<p>${escapeHtml(paragraph).replaceAll("\n", "<br />")}</p>`).join("");
}

function renderInformationList(value) {
  const items = String(value || "").split("\n").map((line) => line.trim().replace(/^[-•*]\s*/, "")).filter(Boolean);
  if (!items.length) return "<p>–</p>";
  return `<ul class="information-list">${items.map((item) => {
    const separator = item.indexOf(":");
    if (separator > 0 && separator < 32) {
      return `<li><strong>${escapeHtml(item.slice(0, separator + 1))}</strong> ${escapeHtml(item.slice(separator + 1).trim())}</li>`;
    }
    return `<li>${escapeHtml(item)}</li>`;
  }).join("")}</ul>`;
}

function isModuleComplete(module) {
  if (!module || !moduleTypes[module.type]) return false;
  if (module.autoText === false && String(module.narrative || "").trim()) return true;
  // A document paragraph stays in place while it is empty, so it can be refilled or removed there.
  if (module.type === "freeText") return Boolean(module.values.text?.trim() || isDocumentBlock(module));
  if ([...(module.images || []), ...(module.attachments || [])].some(file => file.includeInReport !== false)) return true;
  if (ReportWorkspace.reportedCustomFields(module.type, module.values.customFields).length) return true;
  return moduleTypes[module.type].fields.some((field) => !["accessed", "source", "note", "notes", "internalNotes", "customColor", "customIcon", "accountCategory", "platform"].includes(field.key) && field.report !== false && Boolean(String(module.values[field.key] || "").trim()));
}

function renderPrintModule(module, index) {
  const source = reportSourceText(module);
  const accessed = module.values.includeAccessed === true && module.values.accessed ? formatDate(module.values.accessed, true) : "";
  const title = moduleTitle(module);
  const label = moduleDisplayLabel(module);
  const heading = title && title !== label ? `${label} – ${title}` : label;
  return `<article class="module-report ${module.images.length ? "has-evidence" : ""}">
    <h3>${escapeHtml(heading)}</h3>
    ${paragraphs(reportModuleText(module))}
    ${source ? `<p class="source-line"><strong>Quelle:</strong> ${escapeHtml(source)}${accessed ? ` · Abruf: ${escapeHtml(accessed)} Uhr` : ""}</p>` : ""}
    ${module.images.map((image, imageIndex) => `<figure class="evidence-figure"><img src="${escapeHtml(localAssetSource(image.dataUrl))}" alt="Abbildung ${imageIndex + 1}" /><figcaption>Abbildung ${imageIndex + 1}: ${escapeHtml(image.caption || image.name)}</figcaption></figure>`).join("")}
  </article>`;
}

function blobToBase64(blob) {
  return blob.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
  });
}

async function docxImagePayload(source, mimeType = "", maxWidth = 520, maxHeight = 560) {
  if (!source) throw new Error("Bilddaten fehlen");
  const response = await fetchLocalAsset(source);
  if (!response.ok) throw new Error(`Bild konnte nicht gelesen werden (${response.status})`);
  const blob = await response.blob();
  const effectiveMime = mimeType || blob.type;
  const type = effectiveMime.includes("png") ? "png"
    : effectiveMime.includes("gif") ? "gif"
      : effectiveMime.includes("bmp") ? "bmp"
        : effectiveMime.includes("jpeg") || effectiveMime.includes("jpg") ? "jpg" : "";
  if (!type) throw new Error(`Bildformat ${effectiveMime || "unbekannt"} wird im DOCX nicht unterstützt`);
  const dimensions = await new Promise((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(blob);
    image.onload = async () => {
      try {
        await image.decode();
        if (!image.naturalWidth || !image.naturalHeight) throw new Error('Bild hat keine lesbaren Abmessungen');
        resolve({ width: image.naturalWidth, height: image.naturalHeight });
      } catch { reject(new Error('Bilddaten konnten nicht vollständig dekodiert werden')); }
      finally { URL.revokeObjectURL(objectUrl); }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Bilddaten sind beschädigt oder können nicht dekodiert werden"));
    };
    image.src = objectUrl;
  });
  const scale = Math.min(1, maxWidth / dimensions.width, maxHeight / dimensions.height);
  return {
    type,
    data: new Uint8Array(await blob.arrayBuffer()),
    width: Math.max(1, Math.round(dimensions.width * scale)),
    height: Math.max(1, Math.round(dimensions.height * scale)),
  };
}

async function createDocxReport(reportData = collectReportData(), profileLogo = caseProfileLogo(reportData.caseData)) {
  if (!globalThis.docx?.Document || !globalThis.docx?.Packer) throw new Error("DOCX-Komponente ist nicht verfügbar");
  const d = globalThis.docx;
  const { caseData: c, assignment, information, modules, reportParagraphs, evidence, reportIntro, reportConclusion, includeEvidenceAppendix, includeConfidenceScores } = reportData;
  const organizationLines = organizationHeaderLines(c);
  const logoSource = profileLogoSource(profileLogo);
  const exportWarnings = [];
  const mmToTwips = (millimeters) => Math.round(millimeters * 56.692913);
  const CONTENT_WIDTH = 9360;
  const borders = {
    top: { style: d.BorderStyle.SINGLE, size: 1, color: "A7B2BC" },
    bottom: { style: d.BorderStyle.SINGLE, size: 1, color: "A7B2BC" },
    left: { style: d.BorderStyle.SINGLE, size: 1, color: "A7B2BC" },
    right: { style: d.BorderStyle.SINGLE, size: 1, color: "A7B2BC" },
    insideHorizontal: { style: d.BorderStyle.SINGLE, size: 1, color: "D5DCE2" },
    insideVertical: { style: d.BorderStyle.SINGLE, size: 1, color: "D5DCE2" },
  };
  const paragraphFromText = (text, options = {}) => new d.Paragraph({
    ...options,
    children: String(text || "–").split("\n").flatMap((line, index) => [
      ...(index ? [new d.TextRun({ break: 1 })] : []),
      new d.TextRun({ text: line, bold: false, font: REPORT_LAYOUT.font, size: REPORT_LAYOUT.bodyPt * 2 }),
    ]),
  });
  const heading = (text, level = 1) => new d.Paragraph({
    heading: level === 1 ? d.HeadingLevel.HEADING_1 : level === 2 ? d.HeadingLevel.HEADING_2 : d.HeadingLevel.HEADING_3,
    text,
  });
  const cell = (text, width, options = {}) => new d.TableCell({
    width: { size: width, type: d.WidthType.DXA },
    shading: options.fill ? { fill: options.fill, type: d.ShadingType.CLEAR } : undefined,
    verticalAlign: d.VerticalAlign.CENTER,
    children: [new d.Paragraph({
      spacing: { before: 0, after: 0, line: 264 },
      children: [new d.TextRun({ text: String(text ?? "–"), bold: options.bold === true, size: options.size || 20, font: options.font || "Arial" })],
    })],
  });
  const table = (rows, widths) => new d.Table({
    width: { size: CONTENT_WIDTH, type: d.WidthType.DXA },
    indent: { size: 120, type: d.WidthType.DXA },
    layout: d.TableLayoutType.FIXED,
    columnWidths: widths,
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    borders,
    rows,
  });
  const sourceParagraph = (module, centered = false) => {
    const source = reportSourceText(module);
    const accessed = module.values.includeAccessed === true && module.values.accessed ? `\nAbruf: ${formatDate(module.values.accessed, true)} Uhr` : "";
    return source || accessed ? new d.Paragraph({
      style: "SourceLine",
      alignment: centered ? d.AlignmentType.CENTER : d.AlignmentType.LEFT,
      spacing: centered ? { before: 40, after: 120 } : undefined,
      keepNext: false,
      children: [...(source ? [new d.TextRun({ text: "Quelle: ", bold: true })] : []), ...`${source}${accessed}`.trim().split('\n').map((line, index) => new d.TextRun({ text: line, break: index ? 1 : undefined }))],
    }) : null;
  };

  let logoRun = null;
  try {
    if (!logoSource) throw new Error("Kein Organisationslogo im Profil hinterlegt");
    const logo = await docxImagePayload(logoSource, profileLogo.type, 160, 55);
    logoRun = new d.ImageRun({ type: logo.type, data: logo.data, transformation: { width: logo.width, height: logo.height }, altText: { title: profileLogo.name || "Organisationslogo", description: "Logo des verwendeten Berichtsprofils", name: profileLogo.name || "Organisationslogo" } });
  } catch (error) {
    if (logoSource) exportWarnings.push(`Organisationslogo konnte nicht eingebettet werden: ${errorText(error)}`);
  }

  const reportChildren = [];
  reportChildren.push(new d.Paragraph({
    style: "OsintTitle",
    children: [new d.TextRun({ text: reportDocumentTitle(c), bold: true })],
  }));
  reportChildren.push(table([
    new d.TableRow({ children: [cell("Bearbeitung", 2500, { bold: true, fill: "F2F4F7" }), cell(valueOrPlaceholder(c.author), 6860)] }),
    new d.TableRow({ children: [cell("Durchwahl", 2500, { bold: true, fill: "F2F4F7" }), cell(valueOrPlaceholder(c.extension), 6860)] }),
    new d.TableRow({ children: [cell("Datum", 2500, { bold: true, fill: "F2F4F7" }), cell(formatDate(c.date) || "–", 6860)] }),
  ], [2500, 6860]));

  reportChildren.push(heading("Fallinformationen", 1));
  reportChildren.push(table([
    new d.TableRow({ children: [cell("Referenznummer / Vorgangsnummer", 2700, { bold: true, fill: "F2F4F7" }), cell(valueOrPlaceholder(c.caseNumber), 6660)] }),
    new d.TableRow({ children: [cell("Gegen", 2700, { bold: true, fill: "F2F4F7" }), cell(valueOrPlaceholder(c.subject), 6660)] }),
    new d.TableRow({ children: [cell("Verantwortliche Person", 2700, { bold: true, fill: "F2F4F7" }), cell(valueOrPlaceholder(c.caseOfficer), 6660)] }),
    new d.TableRow({ children: [cell("Organisation", 2700, { bold: true, fill: "F2F4F7" }), cell(valueOrPlaceholder(c.department), 6660)] }),
  ], [2700, 6660]));

  reportChildren.push(heading("Informationsgrundlage", 1));
  if (information.length) {
    information.forEach((item) => reportChildren.push(new d.Paragraph({
      numbering: { reference: "osint-bullets", level: 0 },
      children: [new d.TextRun({ text: item })],
    })));
  } else reportChildren.push(paragraphFromText("–"));

  reportChildren.push(heading("Auftrag", 1));
  assignment.split(/\n{2,}/).forEach((item) => reportChildren.push(paragraphFromText(item)));
  reportChildren.push(heading("Rechercheergebnisse", 1));
  reportChildren.push(paragraphFromText(reportIntro || "Die folgenden Abschnitte geben den Rechercheverlauf und die daraus gewonnenen Erkenntnisse wieder.", { style: "ReportIntro" }));

  if (!reportParagraphs.length) reportChildren.push(paragraphFromText("–"));
  for (const paragraph of reportParagraphs) {
    if (paragraph.title) reportChildren.push(heading(paragraph.title, paragraph.modules[0]?.values?.documentKind === "sub" ? 3 : 2));
    String(paragraph.text).split(/\n{2,}/).forEach((item) => reportChildren.push(paragraphFromText(item)));
    if (includeConfidenceScores) {
      paragraph.modules.filter((module) => module.type !== "freeText" && module.reportAssessmentVisible === true).forEach((module) => {
        const assessment = confidenceAssessment(module);
        reportChildren.push(new d.Paragraph({ style: `Confidence${assessment.level}`, children: [new d.TextRun({ text: `Confidence-Stufe ${assessment.level}/3 · ${assessment.label}`, bold: true }), ...(paragraph.modules.length > 1 ? [new d.TextRun({ text: ` · ${moduleDisplayLabel(module)} – ${moduleTitle(module)}` })] : [])] }));
      });
    }
    const seenSources = new Set();
    for (const module of paragraph.modules.filter(item => !item.images.length)) {
      const sourceKey = reportSourceText(module);
      if (!seenSources.has(sourceKey)) {
        seenSources.add(sourceKey);
        const source = sourceParagraph(module);
        if (source) reportChildren.push(source);
      }
    }
    const paragraphImages = paragraph.modules.flatMap((module) => module.images.map((image) => ({ module, image })));
    for (const [imageIndex, { module, image }] of paragraphImages.entries()) {
      try {
        const payload = await docxImagePayload(image.dataUrl, image.type);
        reportChildren.push(new d.Paragraph({
          alignment: d.AlignmentType.CENTER,
          keepNext: true,
          children: [new d.ImageRun({
            type: payload.type,
            data: payload.data,
            transformation: { width: payload.width, height: payload.height },
            altText: { title: image.caption || image.name || `Abbildung ${paragraph.figureOffset + imageIndex + 1}`, description: image.caption || "Recherchebeleg", name: image.name || "Abbildung" },
          })],
        }));
        reportChildren.push(new d.Paragraph({
          style: "Caption",
          keepNext: Boolean(reportSourceText(module) || (module.values.includeAccessed && module.values.accessed)),
          spacing: { before: 60, after: 40 },
          children: [new d.TextRun({ text: `Abbildung ${paragraph.figureOffset + imageIndex + 1}: ${image.caption || image.name || "Recherchebeleg"}` })],
        }));
        const source = sourceParagraph(module, true);
        if (source) reportChildren.push(source);
      } catch (error) {
        exportWarnings.push(`${moduleDisplayLabel(module)} – ${image.name || "Bild"}: ${errorText(error)}`);
        reportChildren.push(new d.Paragraph({ style: "MissingImage", children: [new d.TextRun({ text: `[Bild nicht verfügbar: ${image.name || "ohne Dateiname"}]`, italics: true })] }));
      }
    }
  }

  if (reportConclusion) {
    reportChildren.push(heading("Abschluss", 1));
    const ending = reportConclusion.split(/\n{2,}/);
    ending.forEach((item, index) => reportChildren.push(paragraphFromText(item, {
      keepNext: reportConclusion.length < 1600 || index === ending.length - 1,
      keepLines: reportConclusion.length < 1600,
      widowControl: true,
    })));
  }

  reportChildren.push(new d.Paragraph({ spacing: { before: 600, after: 0 }, border: { top: { style: d.BorderStyle.SINGLE, size: 4, color: "333333", space: 1 } }, children: [new d.TextRun({ text: valueOrPlaceholder(c.author, "Bearbeitung"), size: 18 })] }));

  if (includeEvidenceAppendix && evidence.length) {
    reportChildren.push(new d.Paragraph({ heading: d.HeadingLevel.HEADING_1, pageBreakBefore: true, text: "Anlagen- und Belegverzeichnis" }));
    const widths = [600, 1800, 2100, 1800, 3060];
    const rows = [new d.TableRow({
      tableHeader: true,
      cantSplit: true,
      children: ["Nr.", "Beleg", "Zuordnung", "Dateiangaben", "SHA-256"].map((label, index) => cell(label, widths[index], { bold: true, fill: "E8EEF5", size: 18 })),
    })];
    evidence.forEach(({ module, file, label }, index) => rows.push(new d.TableRow({ cantSplit: true, children: [
      cell(index + 1, widths[0], { size: 16 }),
      cell(label || "–", widths[1], { size: 16 }),
      cell(`${moduleDisplayLabel(module)} – ${moduleTitle(module)}`, widths[2], { size: 16 }),
      cell([file.type || "–", file.size ? formatFileSize(file.size) : "", file.addedAt ? `Import: ${formatDate(file.addedAt, true)} Uhr` : ""].filter(Boolean).join("\n"), widths[3], { size: 16 }),
      cell(file.sha256 || "nicht vorhanden", widths[4], { size: 13, font: "Courier New" }),
    ] })));
    reportChildren.push(table(rows, widths));
  }

  const headerChildren = organizationLines.length ? [new d.Paragraph({
    spacing: { after: 40 },
    border: { bottom: { style: d.BorderStyle.SINGLE, size: 4, color: "6B7785", space: 4 } },
    children: organizationLines.map((line, index) => new d.TextRun({ text: line, break: index ? 1 : undefined, bold: true, size: 17, font: REPORT_LAYOUT.font })),
  })] : [];
  if (logoRun) headerChildren.unshift(new d.Paragraph({ alignment: d.AlignmentType.RIGHT, spacing: { after: 20 }, children: [logoRun] }));

  const document = new d.Document({
    creator: "TraceLine",
    title: `OSINT-Bericht ${c.caseNumber || c.subject || "Vorgang"}`,
    subject: reportDocumentTitle(c),
    description: "Lokal erzeugter, bearbeitbarer OSINT-Bericht",
    styles: {
      default: {
        document: { run: { font: REPORT_LAYOUT.font, size: REPORT_LAYOUT.bodyPt * 2, color: "111111", bold: false }, paragraph: { spacing: { before: 0, after: 120, line: 264 } } },
      },
      paragraphStyles: [
        { id: "Normal", name: "Normal", next: "Normal", quickFormat: true, run: { font: REPORT_LAYOUT.font, size: REPORT_LAYOUT.bodyPt * 2, color: "111111", bold: false }, paragraph: { spacing: { before: 0, after: 120, line: 264 } } },
        { id: "OsintTitle", name: "OSINT Titel", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: "Arial", size: 34, bold: true, color: "0B2545" }, paragraph: { alignment: d.AlignmentType.CENTER, spacing: { before: 80, after: 240, line: 340 }, keepNext: true } },
        { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: REPORT_LAYOUT.font, size: REPORT_LAYOUT.headingPt * 2, bold: true, color: "111111" }, paragraph: { spacing: { before: 280, after: 130, line: 280 }, keepNext: true, outlineLevel: 0 } },
        { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: REPORT_LAYOUT.font, size: REPORT_LAYOUT.headingPt * 2, bold: true, color: "111111" }, paragraph: { spacing: { before: 220, after: 100, line: 280 }, keepNext: true, outlineLevel: 1 } },
        { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: REPORT_LAYOUT.font, size: 21, bold: true, color: "273A49" }, paragraph: { spacing: { before: 160, after: 80, line: 270 }, keepNext: true, outlineLevel: 2 } },
        { id: "SourceLine", name: "Quellenzeile", basedOn: "Normal", next: "Normal", run: { font: "Arial", size: 18, color: "4B5563" }, paragraph: { spacing: { before: 80, after: 120, line: 240 }, keepNext: true } },
        { id: "Caption", name: "Bildunterschrift", basedOn: "Normal", next: "Normal", run: { font: "Arial", size: 18, color: "374151", italics: true }, paragraph: { alignment: d.AlignmentType.CENTER, spacing: { before: 60, after: 180, line: 240 }, keepLines: true } },
        { id: "ReportIntro", name: "Berichtseinleitung", basedOn: "Normal", next: "Normal", run: { font: "Arial", size: 21, italics: true, color: "374151" }, paragraph: { spacing: { before: 0, after: 160, line: 264 } } },
        { id: "ConfidenceLegend", name: "Confidence Erläuterung", basedOn: "Normal", next: "Normal", run: { font: "Arial", size: 17, color: "5B6470", italics: true }, paragraph: { spacing: { before: 0, after: 120, line: 230 } } },
        { id: "Confidence0", name: "Confidence 0", basedOn: "Normal", next: "Normal", run: { font: "Arial", size: 18, color: "5B6470" }, paragraph: { spacing: { before: 40, after: 100, line: 235 }, border: { left: { style: d.BorderStyle.SINGLE, size: 10, color: "7D8792", space: 6 } } } },
        { id: "Confidence1", name: "Confidence 1", basedOn: "Normal", next: "Normal", run: { font: "Arial", size: 18, color: "7A4A12" }, paragraph: { spacing: { before: 40, after: 100, line: 235 }, border: { left: { style: d.BorderStyle.SINGLE, size: 10, color: "D28A2E", space: 6 } } } },
        { id: "Confidence2", name: "Confidence 2", basedOn: "Normal", next: "Normal", run: { font: "Arial", size: 18, color: "24517A" }, paragraph: { spacing: { before: 40, after: 100, line: 235 }, border: { left: { style: d.BorderStyle.SINGLE, size: 10, color: "4B86B8", space: 6 } } } },
        { id: "Confidence3", name: "Confidence 3", basedOn: "Normal", next: "Normal", run: { font: "Arial", size: 18, color: "21643B" }, paragraph: { spacing: { before: 40, after: 100, line: 235 }, border: { left: { style: d.BorderStyle.SINGLE, size: 10, color: "3F9A63", space: 6 } } } },
        { id: "MissingImage", name: "Fehlendes Bild", basedOn: "Normal", next: "Normal", run: { font: "Arial", size: 19, italics: true, color: "9B1C1C" }, paragraph: { spacing: { before: 80, after: 120, line: 240 }, keepLines: true } },
      ],
    },
    numbering: {
      config: [{ reference: "osint-bullets", levels: [{
        level: 0,
        format: d.LevelFormat.BULLET,
        text: "•",
        alignment: d.AlignmentType.LEFT,
        style: { paragraph: { indent: { left: 720, hanging: 360 }, spacing: { before: 0, after: 80, line: 280 } }, run: { font: "Arial", size: 21 } },
      }] }],
    },
    sections: [{
      properties: {
        page: {
          size: { width: 11906, height: 16838 },
          margin: {
            top: mmToTwips(REPORT_LAYOUT.marginMm.top),
            right: mmToTwips(REPORT_LAYOUT.marginMm.right),
            bottom: mmToTwips(REPORT_LAYOUT.marginMm.bottom),
            left: mmToTwips(REPORT_LAYOUT.marginMm.left),
            header: 600,
            footer: 600,
          },
        },
      },
      headers: { default: new d.Header({ children: headerChildren }) },
      footers: { default: new d.Footer({ children: [new d.Paragraph({ alignment: d.AlignmentType.RIGHT, children: [new d.TextRun({ text: "Seite ", size: 17, color: "6B7280" }), new d.TextRun({ children: [d.PageNumber.CURRENT], size: 17, color: "6B7280" })] })] }) },
      children: reportChildren,
    }],
  });
  if (exportWarnings.length) throw new Error("Der Bericht enthält nicht lesbare Bilder. Bitte die betroffenen Anlagen prüfen.");
  return { blob: await d.Packer.toBlob(document), warnings: exportWarnings };
}

function ensureExportExtension(path, extension) {
  const normalizedExtension = `.${String(extension).replace(/^\./, "").toLocaleLowerCase("de-DE")}`;
  return String(path).toLocaleLowerCase("de-DE").endsWith(normalizedExtension) ? String(path) : `${path}${normalizedExtension}`;
}

async function chooseDesktopExportPath(fileName, extension, label) {
  if (!isDesktopApp) return null;
  if (typeof desktopSaveDialog !== "function") throw new Error("Der native Speicherdialog ist nicht verfügbar");
  if (typeof DualReport !== "undefined") DualReport.notifyHostBusy?.(true);
  try {
    const selectedPath = await desktopSaveDialog({
      title: `${label} speichern`,
      defaultPath: fileName,
      filters: [{ name: label, extensions: [extension] }],
      canCreateDirectories: true,
    });
    return selectedPath ? ensureExportExtension(selectedPath, extension) : null;
  } finally {
    if (typeof DualReport !== "undefined") DualReport.notifyHostBusy?.(false);
  }
}

function clearExportResult() {
  elements.exportResult.hidden = true;
  elements.exportResult.textContent = "";
  elements.exportResult.classList.remove("error");
}

function showExportResult(kind, path = "") {
  elements.exportResult.classList.remove("error");
  elements.exportResult.innerHTML = `<strong>✓ ${escapeHtml(kind)} erfolgreich gespeichert</strong>${path ? `<span>Gespeichert unter: ${escapeHtml(path)}</span>` : ""}`;
  elements.exportResult.hidden = false;
}

function showExportError(message) {
  elements.exportResult.classList.add("error");
  elements.exportResult.innerHTML = `<strong>Export nicht möglich</strong><span>${escapeHtml(message)}</span>`;
  elements.exportResult.hidden = false;
}

async function captureReportExportSnapshot() {
  const owner = project;
  await hydrateProjectAssets(owner);
  if (project !== owner) throw new Error("Der Vorgang wurde während der Exportvorbereitung gewechselt. Bitte den Export erneut starten.");
  const logo = await availableReportLogo(owner.case);
  if (project !== owner) throw new Error("Der Vorgang wurde während der Exportvorbereitung gewechselt. Bitte den Export erneut starten.");
  // Freeze one consistent case/profile before opening an asynchronous native
  // dialog or encoding images. Navigation must not change the exported case.
  return structuredClone({ reportData: collectReportData(), logo });
}

// A case logo can still point to a file that only another TraceLine build
// shipped (for example the logo of an older sample profile, carried along in a
// backup or handover). Such a logo cannot be read here and would stop the whole
// report. Use the referenced report profile's own logo instead; without one,
// the report is created without a logo and says so.
async function availableReportLogo(caseData) {
  const logo = caseProfileLogo(caseData);
  if (!logo?.source) return logo;
  try {
    if ((await fetch(localAssetSource(logo.source), { cache: "no-store" })).ok) return logo;
  } catch {}
  const profileLogo = cloneProfileLogo(profileStore.profiles.find((profile) => profile.id === caseData.reportProfileId)?.values?.logo);
  if (profileLogo?.dataUrl) return profileLogo;
  showToast("Das hinterlegte Logo liegt dieser TraceLine-Fassung nicht bei. Der Bericht wird ohne Logo erstellt; bitte im Berichtsprofil ein Logo auswählen.");
  return null;
}

async function exportDocxReport() {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    try {
      const res = await DualReport.rpc("exportDocx", { caseId: project?.id || "" });
      if (res?.error) {
        showExportError(res.error);
        showToast(res.error);
      } else if (res?.saved) {
        showToast("Microsoft-Word-Datei erfolgreich gespeichert");
      }
    } catch (error) {
      const msg = errorText(error);
      showExportError(msg);
      showToast(msg);
    }
    return;
  }
  if (fullBackupActive) return { cancelled: true };
  activeReportExports++;
  if (typeof DualReport !== "undefined") DualReport.notifyHostBusy?.(true);
  const label = "Microsoft-Word-Datei";
  const button = elements.wordExportButton;
  const previousLabel = button?.textContent;
  if (button) { button.disabled = true; button.textContent = "DOCX wird erstellt …"; }
  clearExportResult();
  try {
    const warnings = validateForPrint();
    if (warnings.length) showToast(`DOCX wird mit ${warnings.length} Exporthinweis${warnings.length === 1 ? "" : "en"} erstellt`);
    const { reportData, logo } = await captureReportExportSnapshot();
    const fileName = `OSINT-Bericht_${sanitizeFilename(reportData.caseData.caseNumber || reportData.caseData.subject || "Vorgang")}_Word.docx`;
    const selectedPath = isDesktopApp ? await chooseDesktopExportPath(fileName, "docx", label) : null;
    if (isDesktopApp && !selectedPath) return { cancelled: true };
    const { blob, warnings: imageWarnings } = await createDocxReport(reportData, logo);
    let savedPath = "";
    if (isDesktopApp) {
      savedPath = await desktopInvoke("save_export_to_path", { filePath: selectedPath, base64Data: await blobToBase64(blob) });
      showExportResult(label, savedPath);
      showToast(`${label} erfolgreich gespeichert`);
    } else {
      downloadBlob(blob, fileName);
      showExportResult(label);
      showToast("DOCX-Datei erstellt");
    }
    if (imageWarnings.length) alert(`Der DOCX-Bericht wurde erstellt. Folgende Bilder konnten nicht eingebettet werden:\n\n• ${imageWarnings.join("\n• ")}`);
    return { saved: true, path: savedPath };
  } catch (error) {
    console.error("DOCX-Export fehlgeschlagen");
    const msg = errorText(error, "Die Datei konnte nicht erstellt oder gespeichert werden.");
    showExportError(msg);
    alert(`Die ${label} konnte nicht erstellt werden. Bitte prüfe die Anlagen und versuche den Export erneut.`);
    return { saved: false, error: msg };
  } finally {
    activeReportExports--;
    if (typeof DualReport !== "undefined") DualReport.notifyHostBusy?.(false);
    if (button) { button.disabled = false; button.textContent = previousLabel; }
  }
}

let previewLoadToken = 0;
function printProject() {
  return loadReportPreview(null,hasOsintReport());
}

async function loadReportPreview(focusId, direct = false) {
  const token = ++previewLoadToken, owner = project;
  try {
  if (direct) {
    elements.previewOverlay.hidden = false;
    elements.previewContent.textContent = 'Bericht wird geladen …';
    elements.previewReview.hidden = true;
    elements.reportCanvas.replaceChildren();
    document.getElementById('previewTitle').textContent = 'Bericht';
    document.getElementById('documentHint').textContent = '';
    document.getElementById('closePreviewButton').textContent = '‹ Zum Canvas';
  }
  const { reportData, logo } = await captureReportExportSnapshot();
  const paper = document.createElement('article');
  renderPrintReport(reportData, logo, paper);
  await ReportPdf.preloadImages(paper);
  if (token !== previewLoadToken || owner !== project) return;
  resetCanvasSelectionState();
  closeWorkPanels();
  renderInspector();
  renderCanvas();
  elements.printReport.innerHTML = paper.innerHTML;
  renderPreviewReview(direct);
  elements.previewContent.innerHTML = elements.printReport.innerHTML;
  elements.previewOverlay.hidden = false;
  clearExportResult();
  document.body.style.overflow = "hidden";
  // A deferred focus could steal Enter from a review link already focused by the user.
  DocumentEditor.open(reportData, logo, focusId, direct);
  document.getElementById('closePreviewButton').focus({ preventScroll: true });
  } catch (error) {
    if (direct && token === previewLoadToken) closePreview();
    showToast(`Berichtsvorschau nicht verfügbar: ${errorText(error)}`);
  }
}

function closePreview({ restoreFocus = true } = {}) {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    DualReport.requestCloseFromClient?.();
    return;
  }
  previewLoadToken++;
  DocumentEditor.close();
  elements.previewOverlay.hidden = true;
  syncOverlayInert();
  unlockBackgroundAfterOverlay();
  if (restoreFocus) requestAnimationFrame(() => document.querySelector("#printButton")?.focus());
}

async function closePreviewToDashboard() {
  previewLoadToken++;
  DocumentEditor.close();
  elements.previewOverlay.hidden = true;
  document.body.style.overflow = "";
  await showDashboard();
  requestAnimationFrame(() => elements.caseSearchInput.focus());
}

function keepPdfSectionLeadsTogether(paper) {
  // html2pdf does not reliably honor break-after on a heading alone. Group
  // only its opening paragraph, never the complete article and its evidence.
  paper.querySelectorAll(".module-report > h3, .report-section > h2").forEach((heading) => {
    const next = heading.nextElementSibling;
    if (next?.tagName !== "P") return;
    const lead = paper.ownerDocument.createElement("div");
    lead.className = "pdf-section-lead";
    heading.before(lead);
    lead.append(heading, next);
  });
}

async function exportPdfReport() {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    const button = document.querySelector("#systemPrintButton");
    if (button) { button.disabled = true; button.textContent = "PDF wird erstellt …"; }
    try {
      const res = await DualReport.rpc("exportPdf", { caseId: project?.id || "" });
      if (res?.error) {
        showExportError(res.error);
        showToast(res.error);
      } else if (res?.saved) {
        showToast("PDF erfolgreich gespeichert");
      }
    } catch (error) {
      const msg = errorText(error);
      showExportError(msg);
      showToast(msg);
    } finally {
      if (button) { button.disabled = false; button.textContent = "PDF speichern (.pdf)"; }
    }
    return;
  }
  if (fullBackupActive) return { cancelled: true };
  activeReportExports++;
  if (typeof DualReport !== "undefined") DualReport.notifyHostBusy?.(true);
  const button = document.querySelector("#systemPrintButton");
  button.disabled = true;
  button.textContent = "PDF wird erstellt …";
  clearExportResult();
  let stage = null;
  try {
    const warnings = validateForPrint();
    if (warnings.length) showToast(`PDF wird mit ${warnings.length} Exporthinweis${warnings.length === 1 ? "" : "en"} erstellt`);
    if (typeof globalThis.ReportPdf?.create !== "function") throw new Error("PDF-Komponente ist nicht verfügbar");
    const { reportData, logo } = await captureReportExportSnapshot();
    const fileName = `OSINT-Bericht_${sanitizeFilename(reportData.caseData.caseNumber || reportData.caseData.subject || "Vorgang")}.pdf`;
    const selectedPath = isDesktopApp ? await chooseDesktopExportPath(fileName, "pdf", "PDF-Bericht") : null;
    if (isDesktopApp && !selectedPath) return { cancelled: true };
    stage = document.createElement("div");
    stage.className = "pdf-export-stage";
    const paper = document.createElement("div");
    paper.className = elements.previewContent.className;
    paper.classList.add("pdf-export-paper");
    renderPrintReport(reportData, logo, paper);
    keepPdfSectionLeadsTogether(paper);
    stage.append(paper);
    document.body.append(stage);
    await ReportPdf.preloadImages(paper);
    const blob = await ReportPdf.create(paper, REPORT_LAYOUT);
    let savedPath = "";
    if (isDesktopApp) {
      savedPath = await desktopInvoke("save_export_to_path", { filePath: selectedPath, base64Data: await blobToBase64(blob) });
      showExportResult("PDF-Bericht", savedPath);
      showToast("PDF erfolgreich gespeichert");
    } else {
      downloadBlob(blob, fileName);
      showExportResult("PDF-Bericht");
      showToast("PDF-Datei erstellt");
    }
    return { saved: true, path: savedPath };
  } catch (error) {
    console.error("PDF-Export fehlgeschlagen");
    const msg = errorText(error, "Die PDF konnte nicht erstellt oder gespeichert werden.");
    showExportError(msg);
    alert("Der PDF-Bericht konnte nicht erstellt werden. Bitte prüfe die Anlagen und versuche den Export erneut.");
    return { saved: false, error: msg };
  } finally {
    activeReportExports--;
    if (typeof DualReport !== "undefined") DualReport.notifyHostBusy?.(false);
    stage?.remove();
    button.disabled = false;
    button.textContent = "PDF speichern (.pdf)";
  }
}
