import {sectionTool,outline,moveSection,openSettings,openTools,outlineEntry,proposalList} from './live-report-helpers.mjs';
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

const fixture = { id: 'redaction-qa', version: 6, case: { caseNumber: 'REDACTION-QA' }, modules: [{ id: 'qa-profile', type: 'tiktok', values: { username: 'qa_user', displayName: 'QA Person', includeInReport: true, attributionStatus: 'unresolved', reportHeading: 'TikTok – QA Person' }, narrative: 'Auf TikTok wurde qa_user gefunden. Die Zuordnung bleibt offen.', autoText: false, images: [], attachments: [] }], canvas: {} };

test('legacy report finding migrates into visible text; report hints collapse and detail buttons navigate', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/');
  await page.locator('#themeSelect').selectOption('light');
  const migrated = await page.evaluate(() => {
    const result = normalizeProject({ id: 'legacy', version: 6, case: { caseNumber: 'LEGACY' }, canvas: {}, modules: [{
      id: 'legacy-profile', type: 'tiktok', autoText: true,
      narrative: 'Vorhandener Berichtstext.',
      values: { username: 'legacy_user', includeInReport: true, includeReportFinding: true, reportFinding: 'Manuell freigegebene Ergänzung.' },
      images: [], attachments: [],
    }] });
    const module = result.modules[0];
    return { narrative: module.narrative, autoText: module.autoText, provider: module.values.narrativeProvider, values: module.values };
  });
  expect(migrated.narrative).toBe('Vorhandener Berichtstext. Manuell freigegebene Ergänzung.');
  expect(migrated.autoText).toBe(false);
  expect(migrated.provider).toBe('manual');
  expect(migrated.values).not.toHaveProperty('reportFinding');
  expect(migrated.values).not.toHaveProperty('includeReportFinding');

  await page.locator('#projectFileInput').setInputFiles({ name: 'qa.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)) });
  await expect(page.locator('.case-card')).toHaveCount(1);
  await page.locator('[data-open-case]').click();
  await page.locator('#liveReportButton').click();
  const issues = page.locator('.report-editorial-issues');
  await expect(issues).toHaveCount(0);
  await expect(page.locator('#previewContent')).toBeVisible();
  const nav=await outline(page);
  await expect(nav.locator('[data-outline-filter=included]')).toHaveAttribute('aria-pressed','true');
  await expect(nav.locator('[data-outline-filter=all]')).toHaveCount(1);
  await openSettings(page,'Exporteinstellungen');
  await expect(page.locator('[data-report-confidence-scores]').locator('..')).toContainText('Confidence-Score im Bericht anzeigen');
  await expect(page.getByText('Die Ausgabe folgt automatisch dem Rechercheweg:', {exact:false})).toHaveCount(0);
  await expect(page.locator('.module-card .report-redaction-controls')).toHaveCount(0);
  await page.locator('[data-live-id=qa-profile] h3').click();
  await openTools(page.locator('[data-live-id=qa-profile]'));
  const cardDetails = page.locator('[data-live-id=qa-profile]').getByTitle('Details öffnen');
  await expect(cardDetails).toBeVisible();
  await expect(cardDetails).toHaveClass(/secondary/);
  expect(await cardDetails.evaluate(node => getComputedStyle(node).color)).not.toBe('rgb(255, 255, 255)');
  await cardDetails.click();
  await expect(page.locator('#liveReportTools #inspector')).toBeVisible();
  await page.locator('#inspector [data-inspector-tab="report"]').click();
  await expect(page.locator('[data-inspector-tab="report"]')).toHaveAttribute('aria-selected', 'true');
  await sectionTool(page,'qa-profile','Entwurf bearbeiten');
  await expect(page.getByText('Alle manuellen Änderungen werden lokal gespeichert und für den Export verwendet.', {exact:true})).toHaveCount(0);
  await expect(page.locator('#previewContent')).toBeVisible();
  await expect(page.locator('[data-editor-module="qa-profile"] [data-open-module-details]')).toBeVisible();
  await sectionTool(page,'qa-profile','Mit KI bearbeiten');
  await expect(page.locator('#liveReportTools .report-redaction-controls')).toHaveCount(1);
});

for (const theme of ['light', 'dark', 'system']) {
  test(`repeated redaction, single fields, stale prompts and no-op: ${theme}`, async ({ page }, testInfo) => {
    await page.addInitScript(({ fixture, theme }) => {
      localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
      localStorage.setItem('osint-berichtsbaukasten.theme.v1', theme);
      window.qaRequests = [];
      window.qaOutput = '';
      window.__TAURI__ = { core: { invoke: async (command, args) => {
        if (command === 'plugin:dialog|message') return args.buttons ? 'OK' : undefined;
        if (command === 'desktop_storage_generation') return '';
        if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { fileName: 'synthetic.gguf' }, status: 'ready' });
        if (command === 'load_case_projects') return [JSON.stringify(fixture)];
        if (command === 'load_profiles') return null;
        if (command === 'local_llm_generate') { window.qaRequests.push(args); return window.qaOutput; }
        return null;
      } } };
    }, { fixture, theme });
    page.on('dialog', dialog => dialog.accept());
    await page.goto('/');
    await page.locator('[data-open-case]').click();
    await page.locator('#liveReportButton').click();
  await sectionTool(page,'qa-profile','Mit KI bearbeiten');
    const block=page.locator('#liveReportTools');
    const result = block.locator('.report-redaction-result');
    const controls = block.locator('[data-redaction-scope]');
    const instruction = controls.locator('[data-redaction-instruction]');
    const submit = controls.locator('[data-start-redaction]');
    await expect(controls.locator('summary')).toContainText('Mit KI bearbeiten');
    await controls.locator('[data-redaction-target]').selectOption('text');
    await expect(controls.locator('[data-redaction-target]')).toHaveValue('text');
    const first = 'Das TikTok-Profil qa_user wurde gefunden. Die Zuordnung bleibt offen.';
    await page.evaluate(text => { window.qaOutput = text; }, first);
    await instruction.fill('Beginne mit Das TikTok-Profil.');
    await submit.click();
    await expect(result.locator('[data-accept-redaction]')).toHaveCount(1);
    await instruction.fill('Beginne mit Unter.');
    await expect(result.locator('[data-accept-redaction]')).toBeDisabled();
    const second = 'Unter qa_user wurde ein TikTok-Profil gefunden. Die Zuordnung bleibt offen.';
    await page.evaluate(text => { window.qaOutput = text; }, second);
    await submit.click();
    await result.locator('[data-accept-redaction]').click();
    await expect(page.locator('[data-live-id=qa-profile] [data-edit-label="Absatz bearbeiten"]')).toHaveText(second);
    await expect(page.locator('[data-live-id=qa-profile] .document-heading')).toHaveText('TikTok – QA Person');
    await controls.locator('[data-redaction-target]').selectOption('heading');
    await instruction.fill('Beginne mit Profilfund.');
    await page.evaluate(() => { window.qaOutput = 'Profilfund: TikTok – QA Person'; });
    await submit.click();
    await result.locator('[data-accept-redaction]').click();
    await expect(page.locator('[data-live-id=qa-profile] .document-heading')).toHaveText('Profilfund: TikTok – QA Person');
    await expect(page.locator('[data-live-id=qa-profile] [data-edit-label="Absatz bearbeiten"]')).toHaveText(second);
    // A second generation uses the last accepted text and current instruction.
    const requests = await page.evaluate(() => window.qaRequests);
    expect(requests.at(-1).userPrompt).toContain(second);
    expect(requests.at(-1).userPrompt).toContain('Beginne mit Profilfund.');
    await submit.click(); // unchanged heading: retry once, never offer acceptance
    await expect(result.locator('[data-accept-redaction]')).toHaveCount(0);
    await expect(result).toContainText('unverändert');
    expect(await page.evaluate(() => window.qaRequests.length)).toBe(5);
    await page.screenshot({ path: testInfo.outputPath(`redaction-${theme}.png`), fullPage: true });
  });
}

test('custom assignment is persisted and used by the shared export data', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/');
  await page.locator('#projectFileInput').setInputFiles({ name: 'qa.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)) });
  await page.locator('[data-open-case]').click();
  await page.locator('#toggleCasePanelButton').click();
  const field = page.locator('#caseForm [data-field="standardAssignment"]');
  await field.fill('Die vorliegenden Profilangaben sollen nachvollziehbar dokumentiert werden.');
  await page.locator('#caseForm [data-field="assignmentSupplement"]').fill('Nur öffentliche Angaben berücksichtigen.');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('osint-berichtsbaukasten.cases.v2')).cases[0].case.standardAssignment)).toContain('Profilangaben');
  await page.locator('#printButton').click();
  await expect(page.locator('#previewContent')).toContainText('Die vorliegenden Profilangaben sollen nachvollziehbar dokumentiert werden.');
  await expect(page.locator('#previewContent')).toContainText('Nur öffentliche Angaben berücksichtigen.');
  await expect(page.locator('#previewContent')).not.toContainText('Mithilfe einer Open Source-');
});

test('appendix toggle keeps entity images, persists and orders the optional directory last', async ({ page }) => {
  const evidenceFixture = {
    id: 'evidence-qa', version: 6, case: { caseNumber: 'EVIDENCE-QA', author: 'QA Bearbeitung' },
    modules: [{ id: 'qa-person', type: 'person', values: { name: 'QA Person', email: 'qa@example.org', includeInReport: true, attributionStatus: 'existenceOnly' }, narrative: 'Als Name ist „QA Person“ angegeben.', autoText: false, images: [], attachments: [] }, {
      id: 'qa-evidence', type: 'tiktok', autoText: false, narrative: 'Auf TikTok wurde das Profil qa_user festgestellt. Eine belastbare Zuordnung ist nicht möglich.',
      values: { username: 'qa_user', email: 'qa@example.org', includeInReport: true, attributionStatus: 'unresolved', derivedFromId: 'qa-person', relationBasis: ['email'] },
      images: [{ id: 'image-1', name: 'beleg.png', caption: 'Recherchebeleg', type: 'image/png', size: 68, sha256: '431ced6916a2a21a156e38701afe55bbd7f88969fbbfc56d7fe099d47f265460', dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' }], attachments: [],
    }], canvas: {},
  };
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/');
  await page.locator('#projectFileInput').setInputFiles({ name: 'evidence.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(evidenceFixture)) });
  await page.locator('[data-open-case]').click();
  await page.locator('#liveReportButton').click();
  await openSettings(page,'Exporteinstellungen');
  const option = page.locator('[data-report-evidence-appendix]');
  const confidenceOption = page.locator('[data-report-confidence-scores]');
  await expect(option).toBeChecked();
  await expect(confidenceOption).toBeChecked();
  await sectionTool(page,'qa-evidence','Details öffnen');
  await expect(page.locator('.confidence-workspace-badge')).toContainText('Confidence 1/3');
  await openSettings(page,'Exporteinstellungen');
  await expect(page.locator('#previewContent')).toBeVisible();
  await expect(page.locator('#previewContent .confidence-score')).toContainText('Confidence-Stufe 1/3');
  await expect(page.locator('#previewContent .evidence-figure')).toHaveCount(1);
  await expect(page.locator('#previewContent .evidence-appendix')).toBeVisible();
  expect(await page.locator('#previewContent').evaluate(node => {
    const signature = node.querySelector('.signature-block');
    const appendix = node.querySelector('.evidence-appendix');
    return Boolean(signature && appendix && (signature.compareDocumentPosition(appendix) & Node.DOCUMENT_POSITION_FOLLOWING));
  })).toBe(true);
  await page.locator('#closePreviewButton').click();
  await page.locator('#liveReportButton').click();
  await openSettings(page,'Exporteinstellungen');
  await confidenceOption.uncheck();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('osint-berichtsbaukasten.cases.v2')).cases[0].report.includeConfidenceScores)).toBe(false);
  await expect(page.locator('#previewContent')).toBeVisible();
  await expect(page.locator('#previewContent .confidence-legend')).toHaveCount(0);
  await expect(page.locator('#previewContent .confidence-score')).toHaveCount(0);
  await expect(page.locator('#previewContent .evidence-figure')).toHaveCount(1);
  await page.locator('#closePreviewButton').click();
  await page.locator('#liveReportButton').click();
  await openSettings(page,'Exporteinstellungen');
  await option.uncheck();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('osint-berichtsbaukasten.cases.v2')).cases[0].report.includeEvidenceAppendix)).toBe(false);
  await expect(page.locator('#previewContent')).toBeVisible();
  await expect(page.locator('#previewContent .evidence-appendix')).toHaveCount(0);
  await expect(page.locator('#previewContent .evidence-figure')).toHaveCount(1);
});

test('editing an OSINT paragraph keeps the draft in place until accepted', async ({ page }, testInfo) => {
  const excluded = { ...fixture.modules[0], id: 'canvas-only', values: {
    username: 'qa_canvas', displayName: 'QA Nur Canvas', includeInReport: false,
  } };
  const sample = { ...fixture, modules: [...fixture.modules, excluded] };
  page.on("dialog", dialog => dialog.accept());
  await page.goto('/');
  await page.locator('#projectFileInput').setInputFiles({
    name: 'inline-report.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(sample)),
  });
  await page.locator('[data-open-case]').click();
  await page.locator('#liveReportButton').click();
  const card = page.locator('#liveReportTools');
  const heading = card.locator('[data-report-heading]');
  const text = card.locator('[data-report-narrative]');
  const edit = page.locator('[data-live-id=qa-profile] [data-edit-label="Absatz bearbeiten"]');
  const newText = 'Das synthetische Profil wurde am 20.11.2026 dokumentiert.';
  const preview=page.locator('#previewContent');
  await expect(page.locator('[data-live-id=canvas-only]')).toHaveCount(0);
  await expect(page.getByText('Gesamttext bearbeiten', { exact: true })).toHaveCount(0);
  await sectionTool(page,'qa-profile','Entwurf bearbeiten');
  await expect(text).toBeFocused();
  await expect(card).toContainText('QA Person');
  await heading.fill('Manuelle Überschrift');
  await text.fill(newText);
  const nav=await outline(page);
  await nav.locator('[data-outline-filter=all]').click();
  await expect(text).toHaveValue(newText);
  await moveSection(page,'qa-profile','down');
  await expect(text).toHaveValue(newText);
  await expect(preview).toBeVisible();
  await expect(page.locator('#previewContent')).toContainText(fixture.modules[0].narrative);
  await expect(page.locator('#previewContent')).not.toContainText(newText);
  await expect(text).toHaveValue(newText);

  await card.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(edit).toBeFocused();
  await sectionTool(page,'qa-profile','Entwurf bearbeiten');
  await expect(heading).toHaveValue(fixture.modules[0].values.reportHeading);
  await expect(text).toHaveValue(fixture.modules[0].narrative);
  await heading.fill('Übernommene Überschrift');
  await text.fill(newText);
  await nav.locator('[data-outline-filter=included]').click();
  await page.screenshot({ path: testInfo.outputPath('osint-absatzbearbeitung.png') });
  await card.getByRole('button', { name: 'Text übernehmen' }).click();
  await expect(page.locator('[data-live-id=qa-profile]')).toContainText('Übernommene Überschrift');
  await expect(page.locator('[data-live-id=qa-profile] [data-edit-label="Absatz bearbeiten"]')).toHaveText(newText);
  await expect(preview).toBeVisible();
  await expect(page.locator('#previewContent')).toContainText('Übernommene Überschrift');
  await expect(page.locator('#previewContent')).toContainText(newText);
  await page.locator('#closePreviewButton').click();

  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('osint-berichtsbaukasten.cases.v2'))
    .cases.find(item => item.id === project.id)?.modules.find(item => item.id === 'qa-profile').narrative)).toBe(newText);
  await page.reload();
  await page.locator('[data-open-case]').click();
  await page.locator('#liveReportButton').click();
  await expect(page.locator('[data-live-id=qa-profile]')).toContainText(newText);
  await outline(page);
  await (await outlineEntry(page,'qa-profile')).getByTitle('Aus Bericht entfernen').click();
  await expect(page.locator('[data-live-id=qa-profile]')).toHaveCount(0);
  await nav.locator('[data-outline-filter=excluded]').click();
  await expect(nav.locator('[data-target=qa-profile]')).toBeVisible();
  await nav.locator('.live-nav-row').filter({has:page.locator('[data-target=qa-profile]')}).getByTitle('In Bericht aufnehmen').click();
  await nav.locator('[data-outline-filter=included]').click();
  await expect(page.locator('[data-live-id=qa-profile] [data-edit-label="Absatz bearbeiten"]')).toHaveText(newText);
});


test('OSINT shows changed words and requires confirmation before using a model draft with a review issue', async ({ page }, testInfo) => {
  const original = fixture.modules[0].narrative;
  const revised = 'Das TikTok-Profil qa_user wurde dokumentiert. Die Zuordnung bleibt offen.';
  await page.addInitScript(({ fixture, revised }) => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.qaOutput = revised;
    window.__TAURI__ = { core: { invoke: async (command) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'desktop_storage_generation') return '';
      if (command === 'load_case_projects') return [JSON.stringify(fixture)];
      if (command === 'local_llm_generate') return window.qaOutput;
      if (command === 'plugin:dialog|message') return 'OK';
      return null;
    } } };
  }, { fixture, revised });
  await page.goto('/');
  await page.locator('[data-open-case]').click();
  await page.locator('#liveReportButton').click();
  const card = page.locator('#liveReportTools');
  const controls = card.locator('[data-redaction-scope]');
  const result = card.locator('.report-redaction-result');
  const reviewedText = page.locator('[data-live-id=qa-profile] [data-edit-label="Absatz bearbeiten"]');
  const exportText = () => page.evaluate(() => collectReportData().reportParagraphs[0].text);
  await sectionTool(page,'qa-profile','Mit KI bearbeiten');
  await expect(controls.locator('summary')).toContainText('Mit KI bearbeiten');
  await controls.locator('[data-redaction-target]').selectOption('text');
  const instruction = controls.locator('[data-redaction-instruction]');
  await instruction.fill('Beginne mit „Ausweislich“.');
  const generate = controls.locator('[data-start-redaction]');
  await generate.click();
  const accept = result.locator('[data-accept-redaction]');
  await expect(result.locator('del').first()).toBeVisible();
  await expect(result.locator('ins').first()).toBeVisible();
  await expect(result.locator('.investigation-issues')).toContainText('Der gewünschte Anfang fehlt');
  await expect(reviewedText).toHaveText(original);
  expect(await exportText()).toBe(original);
  await accept.click();
  await expect(accept).toHaveText('Trotz Hinweis übernehmen');
  expect(await exportText()).toBe(original);
  await result.getByRole('button', { name: 'Verwerfen' }).click();
  await expect(accept).toHaveCount(0);
  expect(await exportText()).toBe(original);

  await generate.click();
  await accept.click();
  await instruction.fill('Beginne mit „Laut“.');
  await expect(accept).toBeDisabled();
  await expect(accept).toHaveText('Übernehmen');
  expect(await exportText()).toBe(original);
  await generate.click();
  await accept.click();
  await expect(accept).toHaveText('Trotz Hinweis übernehmen');
  await page.screenshot({ path: testInfo.outputPath('osint-ki-pruefhinweis.png') });
  await accept.click();
  await expect(reviewedText).toHaveText(revised);
  await sectionTool(page,'qa-profile','Entwurf bearbeiten');
  await expect(card.locator('[data-report-narrative]')).toHaveValue(revised);
  await card.getByText('Abbrechen',{exact:true}).click();
  await sectionTool(page,'qa-profile','Mit KI bearbeiten');
  expect(await exportText()).toBe(revised);
  expect(await page.evaluate(() => project.modules[0].values.narrativeProvider)).toBe('manual');

  await page.evaluate(() => { window.qaOutput = 'Loading model…'; });
  await generate.click();
  await expect(result.locator('.report-redaction-error')).toContainText('technische Modellausgabe');
  await expect(result.locator('[data-accept-redaction]')).toHaveCount(0);
  expect(await exportText()).toBe(revised);
});

test('whole-report redaction turns format failures into a reviewable text-only version', async ({ page }) => {
  const original = fixture.modules[0].narrative;
  const revised = 'Das TikTok-Profil qa_user wurde dokumentiert. Die Zuordnung bleibt offen.';
  await page.addInitScript(({ fixture }) => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.qaPrompts = [];
    window.qaBoth = '';
    window.qaText = '';
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'desktop_storage_generation') return '';
      if (command === 'load_case_projects') return [JSON.stringify(fixture)];
      if (command === 'local_llm_generate') {
        const prompt = `${args.systemPrompt}\n${args.userPrompt}`;
        window.qaPrompts.push(prompt);
        if (window.qaGate) await window.qaGate;
        return prompt.includes('{"heading":"…","text":"…"}') ? window.qaBoth : window.qaText;
      }
      if (command === 'plugin:dialog|message') return 'OK';
      return null;
    } } };
  }, { fixture });
  await page.goto('/');
  await page.locator('[data-open-case]').click();
  await page.locator('#liveReportButton').click();
  const controls = page.locator('[data-redaction-scope="all"]');
  await page.locator('#documentActions').getByText('KI-Redaktion').click();
  await expect(controls.locator('.hint').first()).toContainText('Prüft den Baustein im Bericht samt Überschriften');
  const instruction = controls.locator('[data-redaction-instruction]');
  const generate = controls.locator('[data-start-redaction]');
  const result = controls.locator('.report-redaction-result');
  const state = () => page.evaluate(() => ({ text: project.modules[0].narrative, heading: project.modules[0].values.reportHeading, provider: project.modules[0].values.narrativeProvider }));

  // 1. No usable structure → body-only retry → visible proposal with note and review issue.
  await page.evaluate((text) => { window.qaBoth = 'Hier ist die Überarbeitung, leider ohne Format.'; window.qaText = text; }, revised);
  await instruction.fill('Beginne mit „Ausweislich“.');
  await generate.click();
  await proposalList(page);
  await expect(result.locator('[data-redaction-summary]')).toContainText('1 Vorschlag, davon 1 mit Prüfhinweis.');
  await expect(result.locator('.report-redaction-error')).toHaveCount(0);
  await expect(result.locator('[data-accept-redaction="all"]')).toHaveCount(0);
  await result.locator('.report-redaction-proposal summary').click();
  await expect(result.locator('[data-proposal-note]')).toHaveText('Überschrift unverändert – das Modell hat das Format nicht eingehalten.');
  await expect(result.locator('.investigation-issues')).toContainText('Der gewünschte Anfang fehlt');
  await expect(result.locator('ins').first()).toBeVisible();
  expect((await state()).text).toBe(original);
  const accept = result.locator('[data-accept-redaction="0"]');
  await accept.click();
  await expect(accept).toHaveText('Trotz Hinweis übernehmen');
  expect((await state()).text).toBe(original);
  await accept.click();
  await expect.poll(state).toEqual({ text: revised, heading: 'TikTok – QA Person', provider: 'manual' });

  // 2. Label form is recovered including the new heading.
  const relabelled = 'Auf TikTok wurde das Profil qa_user festgestellt. Die Zuordnung bleibt offen.';
  await page.evaluate((text) => { window.qaBoth = `Überschrift: TikTok-Profil qa_user\nBerichtstext: ${text}`; window.qaText = 'nicht verwendet'; }, relabelled);
  await instruction.fill('Formuliere sachlich.');
  await generate.click();
  await proposalList(page);
  await expect(result.locator('[data-redaction-summary]')).toContainText(/^1 Vorschlag/u);
  await result.locator('.report-redaction-proposal summary').click();
  await expect(result.locator('[data-proposal-note]')).toHaveCount(0);
  await accept.click();
  if (await accept.count()) await accept.click();
  await expect.poll(state).toMatchObject({ text: relabelled, heading: 'TikTok-Profil qa_user' });

  // 3. Technical output never becomes a proposal.
  await page.evaluate(() => { window.qaBoth = 'Loading model…'; window.qaText = 'Loading model…'; });
  await generate.click();
  await expect(result.locator('[data-redaction-summary]')).toContainText('0 Vorschläge · 1 nicht bearbeitet.');
  await expect(result.locator('.report-redaction-error')).toHaveCount(1);
  await expect(result.locator('[data-accept-redaction]')).toHaveCount(0);
  await expect.poll(state).toMatchObject({ text: relabelled, heading: 'TikTok-Profil qa_user' });

  // 4. Creating a conclusion shows its own progress and does not send the redaction order.
  await instruction.fill('QA-REDAKTIONSAUFTRAG-NICHT-SENDEN');
  await page.evaluate(() => { window.qaPrompts = []; window.qaText = 'Die Recherche dokumentierte das TikTok-Profil qa_user; die Zuordnung bleibt offen.'; window.qaGate = new Promise((resolve) => { window.qaRelease = resolve; }); });
  const conclusion = page.locator('[data-report-block-section="conclusion"]');
  await page.getByLabel('Abschluss erstellen',{exact:true}).click();
  await conclusion.locator('[data-generate-report-block="conclusion"]').click();
  await expect(conclusion.locator('[data-redaction-progress]')).toHaveText('Abschluss wird erstellt …');
  await page.evaluate(() => window.qaRelease());
  await expect(conclusion.locator('[data-redaction-progress]')).toHaveCount(0);
  const prompts = await page.evaluate(() => window.qaPrompts);
  expect(prompts.length).toBeGreaterThan(0);
  for (const prompt of prompts) expect(prompt).not.toContain('QA-REDAKTIONSAUFTRAG-NICHT-SENDEN');
});

test('after a reorder the proposals stay: restore the order or accept with a review issue', async ({ page }) => {
  const modules = [
    { id: 'qa-one', type: 'tiktok', values: { username: 'qa_eins', displayName: 'QA Eins', includeInReport: true, attributionStatus: 'unresolved', reportHeading: 'TikTok – QA Eins' }, narrative: 'Auf TikTok wurde qa_eins gefunden. Die Zuordnung bleibt offen.', autoText: false, images: [], attachments: [] },
    { id: 'qa-two', type: 'tiktok', values: { username: 'qa_zwei', displayName: 'QA Zwei', includeInReport: true, attributionStatus: 'unresolved', reportHeading: 'TikTok – QA Zwei' }, narrative: 'Auf TikTok wurde qa_zwei gefunden. Die Zuordnung bleibt offen.', autoText: false, images: [], attachments: [] },
  ];
  const order = { ...fixture, id: 'redaction-order-qa', case: { caseNumber: 'REDACTION-ORDER-QA' }, modules };
  await page.addInitScript(({ order }) => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'desktop_storage_generation') return '';
      if (command === 'load_case_projects') return [JSON.stringify(order)];
      if (command === 'local_llm_generate') {
        const user = args.userPrompt;
        const name = /qa_zwei/u.test(user.split('AUSGANGSTEXT')[1] || user) && !/qa_eins gefunden/u.test(user.split('AUSGANGSTEXT')[1] || '') ? 'qa_zwei' : 'qa_eins';
        const heading = name === 'qa_eins' ? 'TikTok – QA Eins' : 'TikTok – QA Zwei';
        return JSON.stringify({ heading, text: `Das TikTok-Profil ${name} wurde dokumentiert. Die Zuordnung bleibt offen.` });
      }
      if (command === 'plugin:dialog|message') return 'OK';
      return null;
    } } };
  }, { order });
  await page.goto('/');
  await page.locator('[data-open-case]').click();
  await page.locator('#liveReportButton').click();
  const controls = page.locator('[data-redaction-scope="all"]');
  await page.locator('#documentActions').getByText('KI-Redaktion').click();
  await controls.locator('[data-redaction-instruction]').fill('Formuliere sachlich.');
  await controls.locator('[data-start-redaction]').click();
  const result = controls.locator('.report-redaction-result');
  await proposalList(page);
  await expect(result.locator('[data-redaction-summary]')).toContainText(/^2 Vorschläge/u);
  const ids = () => page.evaluate(() => project.modules.map(module => module.id));
  const issueCount = () => result.locator('.investigation-issues li').count();
  const before = await issueCount();

  // Reorder after the proposals were made.
  await moveSection(page,'qa-one','down');
  expect(await ids()).toEqual(['qa-two', 'qa-one']);
  await result.locator('.report-redaction-proposal summary').first().click();
  await result.locator('[data-accept-redaction="0"]').click();
  const notice = result.locator('[data-redaction-order-changed]');
  await expect(notice).toBeVisible();
  await expect(page.locator('.toast, [role="status"]').filter({ hasText: 'zwischenzeitlich geändert' })).toHaveCount(0);
  await expect(result.locator('[data-redaction-summary]')).toContainText(/^2 Vorschläge/u);
  await expect.poll(issueCount).toBe(before + 2);

  // Restore: original order, issue gone, proposals accept normally.
  await notice.getByRole('button', { name: 'Reihenfolge wiederherstellen' }).click();
  expect(await ids()).toEqual(['qa-one', 'qa-two']);
  await expect(notice).toHaveCount(0);
  await expect.poll(issueCount).toBe(before);
  if (before === 0) {
    await result.locator('[data-accept-redaction="all"]').click();
    await expect.poll(() => page.evaluate(() => project.modules.map(module => module.narrative))).toEqual([
      'Das TikTok-Profil qa_eins wurde dokumentiert. Die Zuordnung bleibt offen.',
      'Das TikTok-Profil qa_zwei wurde dokumentiert. Die Zuordnung bleibt offen.',
    ]);
    expect(await page.evaluate(() => project.modules.map(module => module.values.narrativeProvider))).toEqual(['localLlm', 'localLlm']);
  }

  // Accept despite the new order: two clicks, saved as a manual version.
  await page.evaluate((originals) => {
    for (const module of project.modules) { module.narrative = originals[module.id]; module.values.narrativeProvider = 'manual'; }
    renderModules();
  }, Object.fromEntries(modules.map(module => [module.id, module.narrative])));
  await controls.locator('[data-start-redaction]').click();
  await proposalList(page);
  await expect(result.locator('[data-redaction-summary]')).toContainText(/^2 Vorschläge/u);
  await moveSection(page,'qa-two','up');
  expect(await ids()).toEqual(['qa-two', 'qa-one']);
  await result.locator('.report-redaction-proposal summary').first().click();
  const first = result.locator('[data-accept-redaction="0"]');
  await first.click();
  await expect(notice).toBeVisible();
  await expect(result.locator('[data-accept-redaction="all"]')).toHaveCount(0);
  await expect(result.locator('.investigation-issues').first()).toContainText('Reihenfolge seit dem Vorschlag geändert');
  await first.click();
  await expect(first).toHaveText('Trotz Hinweis übernehmen');
  await first.click();
  await expect.poll(() => page.evaluate(() => project.modules.filter(module => /wurde dokumentiert/u.test(module.narrative)).map(module => module.values.narrativeProvider))).toEqual(['manual']);
  expect(await ids()).toEqual(['qa-two', 'qa-one']);
});

test('a new assessment needs a second look; repeated reorders stay restorable', async ({ page }) => {
  const tiktok = (id, name) => ({ id, type: 'tiktok', values: { username: name, displayName: name, includeInReport: true, attributionStatus: 'unresolved', reportHeading: `TikTok – ${name}` }, narrative: `Auf TikTok wurde ${name} gefunden. Die Zuordnung bleibt offen.`, autoText: false, images: [], attachments: [] });
  const modules = [tiktok('qa-a', 'qa_alpha'), tiktok('qa-b', 'qa_beta'), tiktok('qa-c', 'qa_gamma')];
  const fixtureThree = { ...fixture, id: 'redaction-three-qa', case: { caseNumber: 'REDACTION-THREE-QA' }, modules };
  await page.addInitScript(({ fixtureThree }) => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'desktop_storage_generation') return '';
      if (command === 'load_case_projects') return [JSON.stringify(fixtureThree)];
      if (command === 'local_llm_generate') {
        // Neighbour openings also name other accounts; the heading is unique.
        const name = ['qa_alpha', 'qa_beta', 'qa_gamma'].find(candidate => args.userPrompt.includes(`TikTok – ${candidate}`)) || 'qa_alpha';
        const extra = name === 'qa_beta' ? ' Dabei handelt es sich um eine eindeutige Verbindung.' : '';
        return JSON.stringify({ heading: `TikTok – ${name}`, text: `Das TikTok-Profil ${name} wurde dokumentiert. Die Zuordnung bleibt offen.${extra}` });
      }
      if (command === 'plugin:dialog|message') return 'OK';
      return null;
    } } };
  }, { fixtureThree });
  await page.goto('/');
  await page.locator('[data-open-case]').click();
  await page.locator('#liveReportButton').click();
  const controls = page.locator('[data-redaction-scope="all"]');
  await page.locator('#documentActions').getByText('KI-Redaktion').click();
  await controls.locator('[data-redaction-instruction]').fill('Formuliere sachlich.');
  await controls.locator('[data-start-redaction]').click();
  const result = controls.locator('.report-redaction-result');
  await proposalList(page);
  await expect(result.locator('[data-redaction-summary]')).toContainText(/^3 Vorschläge/u);
  // The added "eindeutige Verbindung" is flagged and left out of bulk acceptance.
  await expect(result.locator('.investigation-issues')).toContainText('Der Vorschlag ergänzt eine Bewertung, die im Ausgangstext nicht steht: eindeutig.');
  const ids = () => page.evaluate(() => project.modules.map(module => module.id));
  // Two different reorders in a row are both recognised as order-only.
  await moveSection(page,'qa-a','down');
  expect(await ids()).toEqual(['qa-b', 'qa-a', 'qa-c']);
  await result.locator('.report-redaction-proposal summary').first().click();
  await result.locator('[data-accept-redaction="0"]').click();
  const notice = result.locator('[data-redaction-order-changed]');
  await expect(notice).toBeVisible();
  await moveSection(page,'qa-c','up');
  await moveSection(page,'qa-c','up');
  expect(await ids()).toEqual(['qa-c', 'qa-b', 'qa-a']);
  // The proposal clicked before stays open after the notice.
  await expect(result.locator('[data-accept-redaction="0"]')).toBeVisible();
  await result.locator('[data-accept-redaction="0"]').click();
  await expect(page.locator('#toast')).not.toContainText('zwischenzeitlich geändert');
  await notice.getByRole('button', { name: 'Reihenfolge wiederherstellen' }).click();
  expect(await ids()).toEqual(['qa-a', 'qa-b', 'qa-c']);
  await expect(notice).toHaveCount(0);
  // Bulk acceptance now takes the two unflagged proposals and leaves the flagged one.
  await result.locator('[data-accept-redaction="all"]').click();
  const texts = await page.evaluate(() => project.modules.map(module => module.narrative));
  expect(texts[0]).toBe('Das TikTok-Profil qa_alpha wurde dokumentiert. Die Zuordnung bleibt offen.');
  expect(texts[1]).toBe('Auf TikTok wurde qa_beta gefunden. Die Zuordnung bleibt offen.');
  expect(texts[2]).toBe('Das TikTok-Profil qa_gamma wurde dokumentiert. Die Zuordnung bleibt offen.');
});

test('live report runs a scoped edit and the global review with an isolated model',async ({page}) => {
  await page.addInitScript(fixture => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1','localLlm');
    window.qaCalls = 0;
    window.__TAURI__ = {core:{invoke:async command => {
      if (command === 'desktop_storage_generation') return '';
      if (command === 'local_llm_status') return JSON.stringify({runtimeAvailable:true,model:{fileName:'qa.gguf'},status:'ready'});
      if (command === 'load_case_projects') return [JSON.stringify(fixture)];
      if (command === 'local_llm_generate') {
        window.qaCalls++;
        return 'Das TikTok-Profil qa_user wurde gefunden. Die Zuordnung bleibt offen.';
      }
      return null;
    }}};
  },fixture);
  await page.goto('/');
  await page.locator('[data-open-case]').click();
  await page.locator('#liveReportButton').click();
  const block = page.locator('[data-live-id=qa-profile]');
  await block.locator('h3').click();
  await openTools(block);
  await block.getByTitle('Mit KI bearbeiten').click();
  const side = page.locator('#liveReportTools');
  await side.locator('[data-redaction-target]').selectOption('text');
  await side.locator('[data-redaction-instruction]').fill('Beginne mit Das TikTok-Profil.');
  await side.locator('[data-start-redaction]').click();
  const accept = side.locator('[data-accept-redaction]');
  await expect(accept).toBeVisible();
  await expect(block).toContainText('Auf TikTok wurde');
  await accept.click();
  await expect(block).toContainText('Das TikTok-Profil qa_user');
  await page.locator('#documentActions').getByText('KI-Redaktion').click();
  await side.locator('[data-redaction-scope=all] [data-start-redaction]').click();
  await expect.poll(() => page.evaluate(() => window.qaCalls)).toBeGreaterThan(1);
  await expect(block).toContainText('Das TikTok-Profil qa_user');
});

test('redaction selection, stale conclusion and exact formatting transfer', async ({page}) => {
  await page.goto('/');
  const result = await page.evaluate(f => {
    project = normalizeProject(f);
    project.report.conclusion.text = 'Vorläufiges Ergebnis.';
    project.report.intro.text = 'Einleitung.';
    const m = project.modules[0];
    const previous = 'A Test A';
    project.report.formats = {['module:'+m.id]:{hash:ReportWorkspace.inputFingerprint(previous),runs:[[0,1,1],[2,6,2]]}};
    const transfer = redactionFormatting({key:m.id,kind:'module',original:{text:previous}}, {text:'Neu Test A'});
    const choices = new Set(['document:intro','module:'+m.id,'document:conclusion']);
    const jobs = createReportRedactionJobs('all','both',choices);
    choices.delete('document:intro');
    const subset = createReportRedactionJobs('all','both',choices);
    const fresh = !staleConclusion(jobs.at(-1));
    setReportModuleText(m,'Neuer Wortlaut','manual');
    return [transfer.lost,transfer.format.runs,jobs.map(j=>j.key),subset.map(j=>j.key),fresh,staleConclusion(jobs.at(-1)),m.values.includeInReport];
  },fixture);
  expect(result).toEqual([1,[[4,8,2]],['intro','qa-profile','conclusion'],['qa-profile','conclusion'],true,true,true]);
});
