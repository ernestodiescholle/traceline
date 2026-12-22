import {sectionTool,outline,moveSection,openPart,proposedText} from './live-report-helpers.mjs';
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

async function seed(page, native = false) {
  await page.addInitScript(native => {
    const fixture = { id: 'graph-qa', version: 6, case: { caseNumber: 'GRAPH-QA' }, canvas: { coordinateVersion: 2, connections: [], positions: {} },
      modules: [
        { id: 'email', type: 'email', values: { email: 'qa@example.test' } },
        { id: 'domain', type: 'domain', values: { domain: 'example.test' } },
        { id: 'web', type: 'urlEntity', values: { title: 'QA Webseite', url: 'https://example.test' } },
        { id: 'independent', type: 'custom', values: { title: 'Unabhängig', customFields: [{ key: 'Referenz', value: 'QA-123' }] } },
      ].map(module => ({ ...module, autoText: false, narrative: `Bisheriger freigegebener Text ${module.id}.`, images: [], attachments: [], values: { includeInReport: true, attributionStatus: 'probable', ...module.values } })) };
    if (!localStorage.getItem('osint-berichtsbaukasten.cases.v2')) localStorage.setItem('osint-berichtsbaukasten.cases.v2', JSON.stringify({ version: 6, activeCaseId: fixture.id, cases: [fixture] }));
    window.qaCalls = 0;
    if (native) {
      localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
      window.__TAURI__ = { core: { invoke: async(command, args) => {
        if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf' }, status: 'ready' });
        if (command === 'desktop_storage_generation') return '';
        if (command === 'load_case_projects') return [JSON.stringify(fixture)];
        if (command === 'load_profiles') return null;
        if (command === 'local_llm_generate') {
          window.qaCalls++; window.qaMessages = args;
          if (window.qaIncompleteFirst && window.qaCalls===1) throw new Error('MODEL_OUTPUT_INCOMPLETE: missing frame');
          if (window.qaHold) return new Promise((resolve, reject) => { window.qaResolve = resolve; window.qaReject = reject; });
          if (window.qaError) throw new Error(window.qaError);
          if (window.qaOutputs) return window.qaOutputs[Math.min(window.qaCalls - 1, window.qaOutputs.length - 1)];
          return window.qaOutput;
        }
        if (command === 'local_llm_cancel') { window.qaReject?.(new Error('Abgebrochen')); return null; }
        return null;
      } } };
    }
  }, native);
  await page.goto('/'); await page.locator('[data-open-case="graph-qa"]').click();
}
const entry = (page, id = 'domain') => page.evaluate(id => project.report.graph.sections[id], id);
const panel = (page, id = 'domain') => page.locator(`#inspector [data-graph-proposal="${id}"]`);

test('legacy paragraphs survive an edit, rejection and explicit review across reload', async ({page}, info) => {
  await seed(page);
  const original = await page.evaluate(() => {
    const domain = project.modules.find(item => item.id === 'domain');
    domain.autoText = true;
    domain.narrative = '';
    delete project.report.graph.sections.domain;
    reportGraphCaches.delete(project);
    syncReportGraph();
    const text = reportModuleText(domain);
    domain.values.domain = 'changed.example.test';
    syncReportGraph();
    openLiveReport();
    return text;
  });
  expect(original).toContain('example.test');
  const card = page.locator('#liveReportTools');
  await sectionTool(page,'domain','Berichtstext prüfen');
  await expect(page.locator('[data-live-id=domain] [data-format-key]')).toHaveText(original);
  await card.locator('[data-graph-reject]').click();
  const reviewed = card.locator('[data-paragraph-reviewed]');
  await reviewed.click();
  await expect(reviewed).toHaveCount(0);
  expect(await page.evaluate(() => saveDraft())).toBe(true);
  await page.reload();
  await page.locator('[data-open-case="graph-qa"]').click();
  await page.locator('#liveReportButton').click();
  await sectionTool(page,'domain','Berichtstext prüfen');
  await expect(page.locator('[data-live-id=domain] [data-format-key]')).toHaveText(original);
  await expect(reviewed).toHaveCount(0);
  for (const logo of [false, true]) {
    await page.evaluate(enabled => {
      project.case.logo = enabled ? { source: 'assets/qa.png', type: 'image/png' } : null;
    }, logo);
    if (await page.locator('#previewOverlay').isVisible()) await page.locator('#closePreviewButton').click();
  await page.locator('#liveReportButton').click();
    await expect(page.locator('#previewContent')).toContainText(original);
    await expect(page.locator('#previewContent')).not.toContainText('changed.example.test');
    for (const [button, extension] of [['systemPrintButton', 'pdf'], ['wordExportButton', 'docx']]) {
      const download = page.waitForEvent('download');
      if (button === 'wordExportButton') await page.evaluate(() => window.eval('exportDocxReport()')); else await page.locator('#' + button).click();
      await (await download).saveAs(info.outputPath(`report-${logo}.${extension}`));
    }
    await page.locator('#closePreviewButton').click();
  }
  await page.locator('#liveReportButton').click();
  await sectionTool(page,'domain','Entwurf bearbeiten');
  await card.locator('[data-report-narrative]').fill('Die geänderte Domain wurde geprüft.');
  await card.locator('[data-report-inline-form] button[type=submit]').click();
  await sectionTool(page,'domain','Berichtstext prüfen');
  await expect(reviewed).toBeVisible();
  await reviewed.click();
  await page.evaluate(() => {
    project.modules.find(item => item.id === 'domain').values.domain = 'another.example.test';
    renderModules();
  });
  await expect(reviewed).toBeVisible();
});

test('one missing text warning links to both affected paragraphs', async ({page}) => {
  await seed(page);
  await page.evaluate(() => {
    for (const module of project.modules.slice(0, 2)) module.narrative = '';
    openLiveReport();
  });
  await page.locator('#documentActions').getByText('Exportprüfung').click();
  const warning = page.locator('#previewReview li').filter({ hasText: 'noch nicht vollständig ausgearbeitet' });
  await expect(warning).toHaveCount(1);
  await expect(warning.locator('[data-open-report-paragraph]')).toHaveCount(2);
  await warning.locator('[data-open-report-paragraph="domain"]').click();
  await expect(page.locator('[data-live-id=domain] [data-format-key]')).toBeFocused();
});

test('a second path from a person grades the link without identifying the account holder', async ({page}) => {
  await seed(page);
  const { text, errors, unsafe } = await page.evaluate(() => {
    const modules = normalizeProject({ version: 6, modules: [
      { id: 'person', type: 'person', values: { name: 'Erika Beispiel' } },
      { id: 'mail', type: 'email', values: { email: 'kontakt@example.test' } },
      { id: 'shop', type: 'genericAccount', values: { platform: 'Kleinanzeigen', username: 'pedalwind_63',
        email: 'kontakt@example.test', derivedFromId: 'mail', relationType: 'derived', relationBasis: ['email'],
        relationEvaluation: { version: 1, sourceId: 'mail', targetId: 'shop', status: 'definite' } } },
    ] }).modules;
    project.modules = modules;
    project.canvas.connections = [{ id: 'extra', sourceId: 'person', targetId: 'shop',
      relationType: 'derived', includeInReport: true, relationBasis: ['displayName'],
      relationEvaluation: { version: 1, sourceId: 'person', targetId: 'shop', status: 'probable' } }];
    const plan = syncReportGraph().plans.get('shop');
    const text = ReportText.graphRuleDraft(plan);
    const errors = LocalLlmProvider.reviewOutput(text, reportFactFromModule(modules[2]), {sourceText: text, reportPlan: plan}).errors;
    const unsafe = [' Das Konto gehört der Person „Erika Beispiel“.', ' Erika Beispiel ist die Inhaberin des Kontos.'].map(
      tail => LocalLlmProvider.reviewOutput(text + tail,reportFactFromModule(modules[2]),{sourceText:text,reportPlan:plan}).ok);
    return { text, errors, unsafe };
  });
  expect(errors, text).toEqual([]);
  expect(unsafe).toEqual([false,false]);
  expect(text).toContain('Der Zusammenhang zwischen der Person „Erika Beispiel“');
  expect(text).toContain('eindeutig');
  expect(text).toMatch(/Erika Beispiel.*pedalwind_63.*mit hoher Wahrscheinlichkeit/u);
  expect(text).not.toMatch(/zuzuordnen|gehört|übereinstimmenden Anzeigenamen/u);
});

test('missing grades stay open and only plain links to the same finding are combined', async ({page}) => {
  await seed(page);
  const result = await page.evaluate(() => {
    const cards = ['A', 'B', 'C'].map(id => ({ id, type: 'contentEntry', values: { title: 'Angebot ' + id } }));
    const target = { id: 'image', type: 'media', values: { title: 'Vergleichsbild', derivedFromId: 'A', relationType: 'linked' } };
    const connections = ['B', 'C'].map(id => ({ id: 'edge' + id, sourceId: id, targetId: 'image',
      relationType: 'linked', attributionStatus: 'existenceOnly', includeInReport: true, relationBasis: [] }));
    const normalized = normalizeProject({ version: 6, modules: [...cards, target], canvas: { connections } });
    project.modules = normalized.modules;
    project.canvas.connections = normalized.canvas.connections;
    const draft = () => checkedGraphRuleDraft(syncReportGraph().plans.get('image'));
    const together = draft();
    project.canvas.connections[1].finding = 'Die dritte Aufnahme zeigt einen Ausschnitt.';
    const apart = draft();
    const statuses = [undefined, true, false].map(probableMatch => normalizeProject({version:6, modules:[
      {id:'sample', type:'domain', values: { domain:'example.test', probableMatch }}]}).modules[0].values.attributionStatus);
    return { together, apart, statuses };
  });
  expect(result.statuses).toEqual(['unresolved', 'probable', 'definite']);
  expect(result.together).toContain('„Angebot A“, der Beitrag „Angebot B“ und der Beitrag „Angebot C“ sind mit');
  expect(result.together.match(/verknüpft/g)).toHaveLength(1);
  expect(result.apart.match(/verknüpft/g)).toHaveLength(2);
  expect(result.apart).toContain('Die dritte Aufnahme zeigt einen Ausschnitt.');
});

test('every report entity as individual finding, predecessor and destination with two paths', async ({page}, info) => {
  test.setTimeout(120000);
  await seed(page);
  const samples = await page.evaluate(() => {
    const types = Object.keys(moduleTypes).filter(type => !['docCard', 'todoCard'].includes(type));
    function example(type, id) {
      const values = { includeInReport: true, internalNotes: 'PRIVATE_QA', note: 'PRIVATE_QA' };
      const label = id + '-' + type;
      for (const field of moduleTypes[type].fields || []) {
        if (['select', 'color'].includes(field.type) || ['internalNotes', 'note', 'customIcon', 'customColor'].includes(field.key)) continue;
        const examples = { email: label + '@example.test', url: 'https://example.test/' + label,
          birthDate: '2000-01-02', period: '01.03.2026', number: id === 'source' ? '+49 30 1234' : '+49 30 5678',
          algorithm: 'SHA-256', hash: (id === 'source' ? 'ab' : 'cd').repeat(32), platform: 'Testplattform' };
        values[field.key] = examples[field.key] || label + '-' + field.key;
      }
      if (type === 'custom') values.customFields = [{ key: 'Referenz', value: label }];
      return normalizeProject({ version: 6, modules: [{ id, type, values }] }).modules[0];
    }
    const rows = [];
    function check(target, origin, extra, relationType = 'derived') {
      const modules = [origin, extra, target].filter(Boolean);
      if (origin) Object.assign(target.values, { derivedFromId: origin.id, relationType });
      const connections = extra ? [{ id: 'additional', sourceId: extra.id, targetId: target.id,
        relationType: 'derived', includeInReport: true, relationBasis: [] }] : [];
      const graph = ReportWorkspace.buildFactGraph({ modules, canvas: { connections } }, {
        registry: moduleTypes, relationRegistry: relationTypes, basisRegistry: relationOptions,
        factForModule: module => reportFactFromModule(module, new Map(modules.map(item => [item.id, item]))) });
      const plan = ReportWorkspace.planReportSection(graph, target.id);
      const text = ReportText.graphRuleDraft(plan);
      const errors = LocalLlmProvider.reviewOutput(text, reportFactFromModule(target), {sourceText: text, reportPlan: plan}).errors;
      rows.push({ type: target.type, source: origin?.type, extra: extra?.type, relationType, text, errors });
    }
    for (const type of types) {
      check(example(type, 'target'));
      check(example(type, 'target'), example('email', 'source'), example('domain', 'second'));
      for (const from of types) check(example(type, 'target'), example(from, 'source'));
    }
    return rows;
  });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(info.outputPath('paragraphs.json'), JSON.stringify(samples));
  const invalid = samples.filter(row => row.errors.length || !row.text.trim() || row.text.includes('PRIVATE_QA'));
  expect(invalid.slice(0, 4), `${invalid.length} of ${samples.length} drafts invalid`).toEqual([]);
});

test('accepting a note graph projection does not feed research context back into its source', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => {
    const note = normalizeProject({version: 6, modules: [{id: 'note', type: 'freeText', values: {text: 'Freigegebene Feststellung.', canvasNote: true, includeInReport: true}, narrative: 'Bisherige Notizfassung.', autoText: false}]}).modules[0];
    project.modules.push(note); syncReportGraph();
    Object.assign(note.values, {derivedFromId: 'email', relationType: 'derived', relationBasis: ['email']});
    syncReportGraph(); openModuleDetails('note', 'report');
  });
  const before = (await entry(page, 'note')).proposal.text;
  expect(before).toContain('qa@example.test');
  await panel(page, 'note').locator('[data-graph-accept]').click();
  expect(await page.evaluate(() => project.modules.find(m => m.id === 'note').values.text)).toBe('Freigegebene Feststellung.');
  await page.locator('#regenerateButton').click();
  expect((await entry(page, 'note')).proposal.text).toBe(before);
  await panel(page, 'note').locator('[data-graph-accept]').click();
  expect(await page.evaluate(() => collectReportData().reportParagraphs.find(p => p.id === 'note').text)).toBe(before);
});

test('UI add/remove/features/evaluation, accept/reject, unchanged export, restart', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => openModuleDetails('domain', 'relation'));
  await page.locator('#connectRelationButton').click();
  await page.locator('#derivedFromSelect').selectOption('email');
  await page.locator('#relationTypeSelect').selectOption('derived');
  // Without a grade the feature list is folded ("Merkmal auswählen").
  await page.locator('#inspector [data-primary-relation] .relation-feature-more > summary').click();
  await page.locator('[data-relation-basis="email"]').check();
  await openPart(page,'relation');
  await page.locator('[data-add-custom-basis]').click();
  await page.locator('[data-custom-basis="0"]').fill('gleicher Betreiberhinweis');
  await page.locator('#attributionStatusSelect').selectOption('definite');
  await page.locator('[data-inspector-tab="report"]').click();
  await expect(panel(page)).toContainText('qa@example.test');
  await expect(panel(page)).toContainText('übereinstimmenden Betreiberhinweis');
  await expect(panel(page)).toContainText('eindeutig');
  await expect(page.locator('#module-narrative')).toHaveValue('Bisheriger freigegebener Text domain.');
  expect(await page.evaluate(() => collectReportData().reportParagraphs.find(p => p.id === 'domain').text)).toBe('Bisheriger freigegebener Text domain.');
  expect((await entry(page)).staleStatus).toBe('MANUAL_TEXT_STALE');
  const proposal = (await entry(page)).proposal.text;
  await panel(page).locator('[data-graph-accept]').click();
  await expect(page.locator('#module-narrative')).toHaveValue(proposal);
  await page.locator('[data-inspector-tab="relation"]').click();
  await page.locator('[data-custom-basis-enabled="0"]').uncheck();
  await page.locator('[data-relation-basis="email"]').uncheck();
  await openPart(page,'relation');
  await page.locator('#disconnectRelationButton').click();
  await page.locator('[data-inspector-tab="report"]').click();
  await expect.poll(() => proposedText(page,'domain')).not.toContain('qa@example.test');
  expect(await proposedText(page,'domain')).not.toContain('Betreiberhinweis');
  await expect(page.locator('#module-narrative')).toHaveValue(proposal);
  await panel(page).locator('[data-graph-reject]').click();
  expect((await entry(page)).status).toBe('PROPOSAL_REJECTED');
  await page.evaluate(() => saveDraft());
  await page.reload(); await page.locator('[data-open-case="graph-qa"]').click();
  await page.evaluate(() => openModuleDetails('domain', 'report'));
  await expect(panel(page)).toContainText('Vorschlag verworfen');
  await expect(panel(page).locator('[data-graph-accept]')).toHaveCount(0);
  await expect(page.locator('#module-narrative')).toHaveValue(proposal);
});

test('a revised vehicle draft keeps all recorded values and enters the report on acceptance', async ({ page }) => {
  await seed(page);
  const previous = 'Dokumentiert sind folgende Angaben: Hersteller „Beispielmotor“, Modell „N2“, Kennzeichen „QA-Z 42“.';
  await page.evaluate(narrative => {
    project.modules.push({ id:'vehicle', type:'vehicle', autoText:false, narrative, images:[], attachments:[],
      values:{ manufacturer:'Beispielmotor', model:'N2', plate:'QA-Z 42', color:'blau', vin:'TEST0000000000042',
        includeInReport:true, attributionStatus:'existenceOnly', internalNotes:'PRIVATE-QA-VEHICLE' } });
    openModuleDetails('vehicle', 'report');
  }, previous);
  const exported = () => page.evaluate(() => collectReportData().reportParagraphs.find(item => item.id === 'vehicle').text);
  const proposal = panel(page, 'vehicle').locator('.graph-proposal-text');
  expect(await exported()).toBe(previous);
  await page.locator('#regenerateButton').click();
  await expect(proposal).toContainText('Fahrzeug-Identifizierungsnummer');
  await expect(proposal).toContainText('TEST0000000000042');
  await expect(proposal).toContainText('Farbe „blau“');
  await expect(proposal).not.toContainText('PRIVATE-QA-VEHICLE');
  await expect(page.locator('#module-narrative')).toHaveValue(previous);
  expect(await exported()).toBe(previous);

  const candidate = await proposedText(page, 'vehicle');
  await panel(page, 'vehicle').locator('[data-graph-accept]').click();
  await expect(page.locator('#module-narrative')).toHaveValue(candidate);
  expect(await exported()).toBe(candidate);
  await page.evaluate(() => saveDraft());
  await page.reload();
  await page.locator('[data-open-case="graph-qa"]').click();
  expect(await exported()).toBe(candidate);
});

for (const kind of ['primary', 'extra']) test(`${kind} connection notice opens the used paragraph from the arrow and export preview`, async ({ page }, testInfo) => {
  await seed(page);
  await page.evaluate(kind => {
    const domain = project.modules.find(item => item.id === 'domain');
    if (kind === 'primary') Object.assign(domain.values, { derivedFromId: 'email', relationType: 'derived' });
    else project.canvas.connections.push({ id: 'qa-arrow', sourceId: 'email', targetId: 'domain', relationType: 'derived',
      includeInReport: true, relationBasis: [] });
    openModuleDetails('domain', 'report');
  }, kind);
  await panel(page).locator('[data-graph-accept]').click();
  const exportedText = () => page.evaluate(() => collectReportData().reportParagraphs.find(item => item.id === 'domain').text);
  const used = await exportedText();
  expect(used).toContain('qa@example.test');
  await page.evaluate(kind => {
    selectedExtraConnectionId = kind === 'extra' ? 'qa-arrow' : null;
    openModuleDetails('domain', 'relation');
  }, kind);
  const relation = page.locator('#inspector [data-inspector-panel="relation"]');
  const reviewButton = relation.getByRole('button', { name: 'Absatz öffnen' });
  const include = page.locator(kind === 'primary' ? '#primaryRelationReportCheckbox' : '#extraConnectionReportCheckbox');
  await expect(reviewButton).toBeHidden();
  await include.focus();
  await include.press('Space');
  await expect(include).toBeFocused();
  await expect(reviewButton).toBeVisible();
  const edgeKey = kind === 'primary' ? 'primary:domain' : 'extra:qa-arrow';
  const paintedEdge = page.locator(`#graphEdges [data-edge-key="${edgeKey}"].canvas-only .graph-edge`);
  await expect(paintedEdge).toHaveCount(1);
  expect(await paintedEdge.evaluate(path => getComputedStyle(path).strokeDasharray)).not.toBe('none');
  expect(await exportedText()).toBe(used);

  await reviewButton.click();
  const card = page.locator('#liveReportTools');
  await sectionTool(page,'domain','Entwurf bearbeiten');
  const editor = card.getByRole('textbox', { name: 'Text im Bericht' });
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue(used);
  const proposal = card.locator('[data-graph-proposal]');
  await expect(proposal.locator('.graph-proposal-text')).not.toContainText('qa@example.test');
  await editor.fill('Noch nicht übernommene Bearbeitung.');
  await proposal.locator('[data-graph-accept]').click();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue('Noch nicht übernommene Bearbeitung.');
  expect(await exportedText()).toBe(used);
  await (await outline(page)).locator('[data-outline-filter=excluded]').click();

  await page.locator('#documentActions').getByText('Exportprüfung').click();
  const preview = page.locator('#previewOverlay');
  await expect(preview.locator('#previewContent')).toContainText(used);
  const previewJump = preview.getByRole('button', { name: 'Absatz öffnen' });
  await expect(previewJump).toHaveCount(1);
  await expect(previewJump).toBeVisible();
  if (kind === 'primary') {
    const pending = page.waitForEvent('download');
    await page.getByText('Zurück zum Dokument',{exact:true}).click();
    await preview.locator('#systemPrintButton').click();
  await page.locator('#documentActions').getByText('Exportprüfung').click();
    expect((await pending).suggestedFilename()).toMatch(/\.pdf$/u);
    for (const theme of ['light', 'dark', 'system']) {
      await page.evaluate(value => applyTheme(value), theme);
      await expect(previewJump).toBeVisible();
      await preview.locator('#previewReview').screenshot({ path: testInfo.outputPath(`absatzsprung-${theme}.png`) });
    }
  }
  await previewJump.click();
  await expect(preview.locator('dialog.live-check')).toBeHidden();
  await expect(preview).toBeVisible();
  await expect(editor).toHaveValue('Noch nicht übernommene Bearbeitung.');
  await expect(editor).toBeFocused();
  expect(await exportedText()).toBe(used);

  await card.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  if (kind === 'extra') {
    expect(await page.evaluate(() => saveDraft())).toBe(true);
    await page.reload();
    await page.locator('[data-open-case="graph-qa"]').click();
  await page.locator('#liveReportButton').click();
  await page.locator('#documentActions').getByText('Exportprüfung').click();
    await expect(previewJump).toHaveCount(1);
    await previewJump.press('Enter');
  await sectionTool(page,'domain','Entwurf bearbeiten');
    await expect(editor).toHaveValue(used);
    await card.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  }
  await sectionTool(page,'domain','Berichtstext prüfen');
  await proposal.locator('[data-graph-accept]').click();
  expect(await exportedText()).not.toContain('qa@example.test');
  await page.locator('#documentActions').getByText('Exportprüfung').click();
  await expect(preview).toBeVisible();
  await expect(previewJump).toHaveCount(0);
});

test('"Grundlage anzeigen" lists the documented connections; a canvas-only connection is dashed and named as a hint', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => {
    Object.assign(project.modules.find(m => m.id === 'domain').values, { derivedFromId: 'email', relationType: 'derived', relationBasis: ['email'],
      relationEvaluation: { version: 1, sourceId: 'email', targetId: 'domain', status: 'probable' } });
    project.canvas.connections.push({ id: 'qa-extra', sourceId: 'web', targetId: 'domain', relationType: 'derived', relationBasis: [], includeInReport: false });
    syncReportGraph(); renderAll(); openModuleDetails('domain', 'report');
  });
  const basis = panel(page).locator('.report-basis');
  await basis.locator('summary').click();
  await expect(basis).toContainText('E-Mail-Adresse „qa@example.test“ → Domain');
  await expect(basis).toContainText('Bewertung: mit hoher Wahrscheinlichkeit');
  await expect(basis).toContainText('Nur im Canvas (nicht im Bericht)');
  await expect(panel(page)).toContainText('ist nur im Canvas und erscheint nicht im Bericht');
  // The edge is drawn in the line layer and the hit layer; every drawing of it is dashed.
  await expect.poll(() => page.locator('.graph-edge-group.canvas-only').count()).toBeGreaterThan(0);
  expect(await page.locator('.graph-edge-group').evaluateAll(groups => groups.filter(group => group.classList.contains('canvas-only')).every(group => group.dataset.edgeTarget === 'domain'))).toBe(true);
  // Choosing it for the report removes the dash and the hint; the proposal now names the second path.
  await page.evaluate(() => { project.canvas.connections[0].includeInReport = true; syncReportGraph(); renderAll(); openModuleDetails('domain', 'report'); });
  await expect(page.locator('.graph-edge-group.canvas-only')).toHaveCount(0);
  await expect(panel(page)).not.toContainText('ist nur im Canvas');
  await expect(panel(page).locator('.graph-proposal-text')).toContainText('Auch über die Webseite „QA Webseite“ wurde die Domain „example.test“ ermittelt.');
});

test('multi-hop and converging paths update only dependents; visual/note edits have no proposals', async ({ page }) => {
  await seed(page);
  const result = await page.evaluate(() => {
    const domain = project.modules.find(m => m.id === 'domain'), web = project.modules.find(m => m.id === 'web');
    Object.assign(domain.values, { derivedFromId: 'email', relationType: 'derived', relationBasis: ['email'] });
    Object.assign(web.values, { derivedFromId: 'domain', relationType: 'derived', relationBasis: ['url'] });
    project.canvas.connections.push({ id: 'confirm', sourceId: 'independent', targetId: 'web', relationType: 'derived', includeInReport: true, customRelationBasis: ['gleiche Referenz'] });
    const cache = syncReportGraph(); const oldPlan = cache.plans.get('independent');
    const first = structuredClone(project.report.graph.sections.web.proposal);
    const count = cache.plans.get('web').relationIds.length;
    project.modules[0].values.email = 'new@example.test';
    const updated = syncReportGraph();
    const dependencyReused = updated.plans.get('independent') === oldPlan;
    const beforeVisual = JSON.stringify(project.report.graph);
    domain.values.canvasWidth = 640; domain.values.canvasColor = '#123456'; domain.values.edgeColor = 'red';
    domain.values.internalNotes = 'INTERN_ONLY'; project.canvas.positions.domain = { x: 1200, y: -500 }; syncReportGraph();
    const afterVisual = JSON.stringify(project.report.graph);
    domain.values.derivedFromId = ''; syncReportGraph();
    return { first, count, dependencyReused, beforeVisual, afterVisual, final: project.report.graph.sections.web.proposal.text, storedEdges: project.canvas.connections.length, used: web.narrative };
  });
  expect(result.count).toBe(3); expect(result.first.text).not.toContain('qa@example.test'); expect(result.first.text).toContain('example.test'); expect(result.first.text).toContain('übereinstimmende Referenz');
  expect(result.dependencyReused).toBe(true); expect(result.beforeVisual).toBe(result.afterVisual);
  expect(result.final).not.toContain('new@example.test'); expect(result.final).not.toContain('INTERN_ONLY');
  expect(result.storedEdges).toBe(1); expect(result.used).toBe('Bisheriger freigegebener Text web.');
});

for (const outcome of ['correct', 'facts', 'stronger', 'stale', 'timeout', 'cancel', 'missing', 'incomplete-first', 'incomplete-always']) test(`optional local editing: ${outcome}, rule draft and accepted text protected`, async ({ page }) => {
  await seed(page, true);
  await page.evaluate(() => {
    const module = project.modules.find(m => m.id === 'domain');
    Object.assign(module.values, { derivedFromId: 'email', relationType: 'derived', relationBasis: ['email'] });
    syncReportGraph(); openModuleDetails('domain', 'report');
  });
  const originalDraft = (await entry(page)).proposal.text;
  await page.evaluate(({ outcome, originalDraft }) => {
    window.qaOutput = outcome === 'facts' ? `${originalDraft} Die Adresse ist neu@erfunden.test.`
      : outcome === 'stronger' ? originalDraft.replace(/sehr wahrscheinlich|mit hoher Wahrscheinlichkeit/u, 'eindeutig und zweifelsfrei') : originalDraft.replace(/^Die Suche nach (der [^„]+„[^“]+“) führte/u, 'Ausgehend von $1 führte die Recherche');
    // Every mutation must really change the text: a word-for-word answer is "Text unverändert" since v206.
    if(['stronger','correct','incomplete-first'].includes(outcome) && window.qaOutput===originalDraft) throw Error(`The ${outcome} mutation did not change the candidate`);
    window.qaHold = ['stale', 'cancel'].includes(outcome);
    if (outcome === 'timeout') window.qaError = 'MODEL_TIMEOUT';
    if (outcome === 'incomplete-first') window.qaIncompleteFirst = true;
    if (outcome === 'incomplete-always') window.qaError = 'MODEL_OUTPUT_INCOMPLETE: missing frame';
    if (outcome === 'missing') textGenerationSettings.model = null;
  }, { outcome, originalDraft });
  if (outcome === 'missing') {
    await page.evaluate(() => refineGraphProposal('domain'));
  } else {
    await panel(page).locator('[data-graph-refine]').click();
    if (outcome === 'stale') {
      await expect.poll(() => page.evaluate(() => typeof window.qaResolve)).toBe('function');
      await page.evaluate(() => {
        project.modules.find(m => m.id === 'email').values.email = 'changed@example.test'; syncReportGraph();
        window.qaResolve(window.qaOutput);
      });
    } else if (outcome === 'cancel') {
      await panel(page).locator('[data-graph-cancel]').click();
    }
    await expect.poll(() => page.evaluate(() => reportGraphRequest === null)).toBe(true);
  }
  const state = await entry(page);
  if (['correct','incomplete-first'].includes(outcome)) expect(state.proposal.provider).toBe('localLlm');
  else expect(state.proposal.provider).toBe('ruleBased');
  if (outcome === 'stale') expect(state.proposal.text).toContain('changed@example.test');
  else if (!['correct','incomplete-first'].includes(outcome)) expect(state.proposal.text).toBe(originalDraft);
  await expect(page.locator('#module-narrative')).toHaveValue('Bisheriger freigegebener Text domain.');
  expect(await page.evaluate(() => window.qaCalls)).toBe(outcome === 'missing' ? 0 : ['facts','stronger','incomplete-first','incomplete-always'].includes(outcome) ? 2 : 1);
});

for (const corrected of [true, false]) test(`editorial retry: corrected=${corrected}, bounded and non-destructive`, async ({page}) => {
  await seed(page,true);
  const baseline=await page.evaluate(()=>{
    Object.assign(project.modules.find(module=>module.id==='domain').values,{derivedFromId:'email',relationType:'derived',relationBasis:['email']});
    syncReportGraph();openModuleDetails('domain','report');
    return project.report.graph.sections.domain.proposal.text;
  });
  const duplicate=baseline+' '+baseline;
  await page.evaluate(({baseline,duplicate,corrected})=>{
    window.qaOutputs=[duplicate,corrected?baseline:duplicate];
  },{baseline,duplicate,corrected});
  await panel(page).locator('[data-graph-refine]').click();
  await expect.poll(()=>page.evaluate(()=>reportGraphRequest===null)).toBe(true);
  expect(await page.evaluate(()=>window.qaCalls)).toBe(2);
  const state=await entry(page);
  // A retry that returns the rule text word for word is no new proposal: "Text unverändert" (Härtetest Nordlicht).
  expect(state.proposal.provider).toBe('ruleBased');
  if(corrected){expect(state.error).toBeUndefined();await expect(panel(page).locator('[data-graph-unchanged]')).toContainText('Text unverändert');}
  expect(state.proposal.text).toBe(baseline);
  const prompt=await page.evaluate(()=>window.qaMessages.userPrompt);
  expect(prompt).toContain('abgelehnteFassung');expect(prompt).toContain(duplicate);
  if(!corrected){expect(state.error).toContain('sprachliche');expect(state.error).not.toContain('fachliche Prüfung');}
  await expect(page.locator('#module-narrative')).toHaveValue('Bisheriger freigegebener Text domain.');
});

test('rapid mutations batch notice without model requests; all themes preserve readable proposal controls', async ({ page }, info) => {
  await seed(page, true);
  await page.evaluate(() => {
    const module = project.modules.find(m => m.id === 'domain');
    for (let index = 0; index < 12; index++) { module.values.domain = `final-${index}.test`; syncReportGraph({ notify: true }); }
    openModuleDetails('domain', 'report');
  });
  await expect(panel(page)).toContainText('final-11.test');
  await expect(panel(page)).not.toContainText('final-10.test');
  await expect(page.locator('#toast')).toContainText('Berichtsvorschlag');
  expect(await page.evaluate(() => window.qaCalls)).toBe(0);
  for (const theme of ['light', 'dark', 'system']) {
    await page.evaluate(theme => applyTheme(theme), theme);
    await expect(panel(page).locator('[data-graph-accept]')).toBeVisible();
    const dimensions = await panel(page).evaluate(node => ({ width: node.clientWidth, scroll: node.scrollWidth, foreground: getComputedStyle(node.querySelector('p')).color }));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width); expect(dimensions.foreground).not.toBe('rgba(0, 0, 0, 0)');
    await panel(page).screenshot({ path: info.outputPath(`graph-${theme}.png`) });
  }
});

test('unseen proposal and delayed model cannot cross acceptance/rejection boundaries', async ({page}) => {
  await seed(page, true);
  await page.evaluate(() => {
    project.modules.find(m => m.id === 'domain').values.derivedFromId = 'email';
    syncReportGraph(); openModuleDetails('domain', 'report');
    project.modules.find(m => m.id === 'email').values.email = 'unseen@example.test';
  });
  await panel(page).locator('[data-graph-accept]').click();
  await expect(page.locator('#module-narrative')).toHaveValue('Bisheriger freigegebener Text domain.');
  await expect(panel(page)).toContainText('unseen@example.test');
  for (const action of ['reject', 'accept']) {
    if (action === 'accept') await page.locator('#regenerateButton').click();
    await page.evaluate(() => { window.qaHold = true; window.qaResolve = null; });
    await panel(page).locator('[data-graph-refine]').click();
    await expect.poll(() => page.evaluate(() => typeof window.qaResolve)).toBe('function');
    const draft = (await entry(page)).proposal.text;
    await panel(page).locator(`[data-graph-${action}]`).click();
    await page.evaluate(text => window.qaResolve(text), draft);
    await expect.poll(() => page.evaluate(() => reportGraphRequest === null)).toBe(true);
    expect((await entry(page)).proposal).toBeUndefined();
    expect((await entry(page)).status).toBe(action === 'accept' ? 'CURRENT' : 'PROPOSAL_REJECTED');
  }
});

test('the OSINT report shows the rejected graph rewrite as a separate manual draft', async ({ page }) => {
  await seed(page, true);
  const ruleText = await page.evaluate(() => {
    const domain = project.modules.find(item => item.id === 'domain');
    Object.assign(domain.values, { derivedFromId: 'email', relationType: 'derived', relationBasis: ['email'] });
    syncReportGraph();
    return project.report.graph.sections.domain.proposal.text;
  });
  await page.locator('#liveReportButton').click();
  await sectionTool(page,'domain','Berichtstext prüfen');
  const panel = page.locator('#liveReportTools [data-graph-proposal="domain"]');
  const manual = panel.locator('[data-graph-manual-accept]');
  const exported = () => page.evaluate(() => collectReportData().reportParagraphs.find(p => p.id === 'domain').text);
  const baseline = await exported();
  const candidate = ruleText + ' Eine zusätzliche Kennung war nichtfreigegeben@example.test.';
  await page.evaluate(text => { window.qaOutput = text; }, candidate);
  await panel.locator('[data-graph-refine]').click();
  await expect(manual).toHaveText('Übernehmen');
  await expect(panel.locator('.investigation-new-version ins').first()).toBeVisible();
  await expect(panel.locator('.investigation-issues')).toBeVisible();
  await expect(panel.locator('.graph-proposal-text')).toHaveText(ruleText);
  expect(await exported()).toBe(baseline);
  await manual.click();
  await expect(manual).toHaveText('Trotz Hinweis übernehmen');
  expect(await exported()).toBe(baseline);

  await page.evaluate(() => {
    project.modules.find(item => item.id === 'email').values.email = 'geändert@example.test';
    syncReportGraph();
  });
  await manual.click();
  await expect(page.locator('#toast')).toContainText('Recherchegrundlage geändert');
  await expect(manual).toHaveCount(0);
  expect(await exported()).toBe(baseline);

  await panel.locator('[data-graph-refine]').click();
  await manual.click();
  await expect(manual).toHaveText('Trotz Hinweis übernehmen');
  await manual.click();
  await expect(manual).toHaveCount(0);
  expect(await exported()).toBe(candidate);
  expect(await page.evaluate(() => project.modules.find(item => item.id === 'domain').values.narrativeProvider)).toBe('manual');
});

test('Widerspruch im Zusatzsatz gibt einen Hinweis mit Sprung zum verwendeten Absatz', async ({page}) => {
  await seed(page);
  await page.evaluate(() => {
    const [a,b] = project.modules;
    a.type = 'instagram';
    b.type = 'tiktok';
    Object.assign(a.values, { username:'sued' });
    Object.assign(b.values, { username:'nord', derivedFromId:a.id, relationType:'derived', relationBasis:['username'],
      relationEvaluation:{version:1,sourceId:a.id,targetId:b.id,status:'definite'} });
    b.narrative = ReportText.graphRuleDraft(syncReportGraph().plans.get(b.id)) + ' Beide Profile verwenden denselben Benutzernamen.';
    openLiveReport();
  });
  await page.locator('#documentActions').getByText('Exportprüfung').click();
  const issue = page.locator('#previewReview li.warning').filter({hasText:'denselben Benutzernamen'});
  await expect(issue).toHaveCount(1);
  await issue.locator('[data-open-report-paragraph="domain"]').click();
  await expect(page.locator('[data-live-id=domain] [data-format-key]')).toBeFocused();
});

test('Drei gleiche Hinweise behalten alle Sprungziele', async ({page}) => {
  await seed(page);
  await page.evaluate(() => {
    for (const module of project.modules.slice(0, 3)) module.narrative = '';
    openLiveReport();
  });
  await page.locator('#documentActions').getByText('Exportprüfung').click();
  const group = page.locator('#previewReview li').filter({hasText:'noch nicht vollständig ausgearbeitet'});
  await group.locator('summary').click();
  await expect(group.locator('[data-open-report-paragraph]')).toHaveCount(3);
  await group.locator('[data-open-report-paragraph="web"]').click();
  await expect(page.locator('[data-live-id=web] [data-format-key]')).toBeFocused();
});

test('OSINT distinguishes duplicate labels by type and keeps legacy text after a failed proposal', async ({page}) => {
  await seed(page);
  const result = await page.evaluate(() => {
    const domain = project.modules.find(item => item.id === 'domain');
    domain.autoText = true;
    domain.narrative = '';
    for (const n of [1,2]) {
      for (const type of ['person','facebook']) {
        const values = type === 'person' ? {name:'Jana Weber',birthDate:'199'+n+'-01-01'} : {profileName:'Jana Weber',profileId:'100'+n};
        project.modules.push({...domain, id:type+n, type, values:{...values,includeInReport:true}});
      }
    }
    delete project.report.graph.sections.domain;
    reportGraphCaches.delete(project);
    syncReportGraph();
    const before = reportModuleText(domain);
    const original = checkedGraphRuleDraft;
    try {
      checkedGraphRuleDraft = () => { throw new Error('Testgrund für Altabsatz'); };
      requestReportGraphProposal(domain);
    } catch (error) {
      if (error.message !== 'Testgrund für Altabsatz') throw error;
    } finally { checkedGraphRuleDraft = original; }
    const checks = buildReportReview();
    return { before, after:reportModuleText(domain), panel:reportGraphPanel(domain),
      groups:checks.filter(item => item.code === 'ambiguous-label').map(item => item.moduleIds.sort()),
      error:checks.some(item => item.code === 'proposal-error' && item.moduleIds.includes('domain')) };
  });
  expect(result.groups).toEqual(expect.arrayContaining([['person1','person2'],['facebook1','facebook2']]));
  expect(result.before).toBeTruthy();
  expect(result.after).toBe(result.before);
  expect(result.panel).toContain('Kein geprüfter Vorschlag möglich');
  expect(result.panel).toContain('Testgrund für Altabsatz');
  expect(result.panel).not.toContain('Berichtstext aktuell');
  expect(result.error).toBe(true);
});

test('Abweichende E-Mail-Adressen führen vom Exporthinweis zum unveränderten Absatz', async ({page}) => {
  await seed(page);
  const original = await page.evaluate(() => {
    const [a,b] = project.modules;
    a.type = b.type = 'genericAccount';
    Object.assign(a.values, { platform:'Mail A', email:'a@example.org' });
    Object.assign(b.values, { platform:'Mail B', email:'b@example.org', derivedFromId:a.id, relationType:'derived', relationBasis:['email'],
      relationEvaluation:{version:1,sourceId:a.id,targetId:b.id,status:'definite'} });
    b.narrative = ReportText.graphRuleDraft(syncReportGraph().plans.get(b.id)) + ' Beide Konten verwenden dieselbe E-Mail-Adresse.';
    openLiveReport();
    return b.narrative;
  });
  expect(original).toContain('Vergleichs der E-Mail-Adressen');
  await page.locator('#documentActions').getByText('Exportprüfung').click();
  const issue = page.locator('#previewReview li.warning').filter({hasText:'dieselbe E-Mail-Adresse'});
  await expect(issue).toHaveCount(1);
  await issue.locator('[data-open-report-paragraph="domain"]').click();
  await expect(page.locator('[data-live-id=domain] [data-format-key]')).toBeFocused();
  expect(await page.evaluate(() => reportModuleText(project.modules.find(item => item.id === 'domain')))).toBe(original);
});

test('Berichtsgliederung springt zum Absatz und lässt den Bericht unverändert', async ({page}) => {
  await page.setViewportSize({width:1600,height:950});
  await seed(page);
  await page.evaluate(() => openLiveReport());
  const nav = await outline(page);
  const before = await page.evaluate(() => JSON.stringify(collectReportData()));
  const link = nav.locator('[data-section-target="domain"]');
  await link.click();
  await expect(link).toHaveAttribute('aria-current','location');
  await expect(page.locator('#previewContent .document-current')).toHaveAttribute('data-live-id','domain');
  await page.setViewportSize({width:780,height:900});
  await expect(nav).toBeHidden();
  expect(await page.evaluate(() => JSON.stringify(collectReportData()))).toBe(before);
});

test('live report shows a changed source separately until explicit acceptance',async ({page}) => {
  await seed(page);
  await page.evaluate(() => {
    syncReportGraph();
    project.modules.find(m => m.id === 'domain').values.domain = 'changed.example.test';
    syncReportGraph();
  });
  await page.locator('#liveReportButton').click();
  const block = page.locator('[data-live-id=domain]');
  const text = block.locator('[data-edit-label="Absatz bearbeiten"]');
  await block.getByTitle('Änderung prüfen').click();
  const side = page.locator('#liveReportTools');
  await expect(side.locator('.graph-proposal-text')).toContainText('changed.example.test');
  await expect(text).toHaveText('Bisheriger freigegebener Text domain.');
  const exported = () => page.evaluate(() => collectReportData().reportParagraphs.find(p => p.id==='domain').text);
  expect(await exported()).toBe('Bisheriger freigegebener Text domain.');
  await side.locator('[data-graph-accept]').click();
  await expect(text).toContainText('changed.example.test');
  expect(await exported()).toContain('changed.example.test');
});
