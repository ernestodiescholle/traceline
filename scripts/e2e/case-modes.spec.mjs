import {sectionTool,outline,moveSection,openSettings} from './live-report-helpers.mjs';
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { readFile } from 'node:fs/promises';
import { expectMigratedDocumentation, legacyDocumentationCase } from './legacy-documentation-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';
import { openSyntheticDocumentation } from './synthetic-documentation-fixture.mjs';

// Synthetic data only. Concept step 1a: working mode per case.
async function openParagraphEditor(paragraph) {
  const editor = paragraph.locator('[data-investigation-edit]');
  if (await editor.getAttribute('open') === null) await editor.locator('summary').click();
}

test('new case asks for the mode, remembers it and shows it on card, header and filter', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.locator('#dashboardNewCaseButton').click();
  const dialog = page.locator('.case-mode-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('input[value="osint"]')).toBeChecked();
  const choices = dialog.getByRole('radiogroup', { name: 'Art des Vorgangs' });
  await expect(choices.getByRole('radio')).toHaveCount(2);
  await expect(choices.getByRole('radio', { name: /OSINT-Recherche.*öffentlichen Quellen.*Online-Profile/ })).toHaveCount(1);
  await expect(choices.getByRole('radio', { name: /Dokumentation.*Auswertung eines Chatverlaufs.*Dateien und Notizen/ })).toHaveCount(1);
  await dialog.getByText('Dokumentation', { exact: true }).click();
  await dialog.locator('[data-case-mode-create]').click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.eval('project.mode'))).toBe('documentationReport');
  await expect(page.locator('#activeCaseMode')).toHaveText('Dokumentation');
  await expect(page.locator('.case-panel').getByRole('heading', { name: 'Falldaten', exact: true })).toBeVisible();
  await expect(page.locator('.case-panel').getByText('Schritt 1', { exact: true })).toHaveCount(0);
  await page.locator('#startResearchButton').click();
  // Start in Canvas. The report is a separate, optional view; there is no card list copy.
  await expect(page.locator('body')).toHaveClass(/case-mode-documentation/);
  await expect(page.locator('#toggleReportModeButton')).toHaveCount(0);
  await expect(page.locator('.case-context-bar .view-switch')).toBeVisible();
  await expect(page.locator('#printButton')).toBeHidden();
  await expect(page.locator('[data-work-view="canvas"]')).toHaveAttribute('aria-selected', 'true');
  expect(await page.evaluate(() => window.eval('project.reportEnabled'))).toBe(true);

  // Cancel keeps the current case; the last choice is preselected next time.
  await page.locator('#newProjectButton').click();
  await expect(dialog.locator('input[value="documentationReport"]')).toBeChecked();
  await dialog.locator('[data-dialog-cancel]').click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.eval('caseStore.cases.length'))).toBe(1);

  await page.evaluate(() => localStorage.setItem('osint-berichtsbaukasten.case-mode-default.v1', 'documentation'));
  await page.locator('#newProjectButton').click();
  await expect(dialog.locator('input[value="documentationReport"]')).toBeChecked();
  await dialog.getByText('OSINT-Recherche', { exact: true }).click();
  await dialog.locator('[data-case-mode-create]').click();
  expect(await page.evaluate(() => window.eval('project.mode'))).toBe('osint');
  await expect(page.locator('#activeCaseMode')).toHaveText('OSINT-Recherche');
  await expect(page.locator('#toggleReportModeButton')).toHaveCount(0);
  await page.locator('#startResearchButton').click();
  await expect(page.locator('[data-work-view="report"]')).toBeVisible();
  await expect(page.locator('body')).not.toHaveClass(/case-mode-documentation/);

  await page.locator('#backToCasesButton').click();
  await expect(page.locator('.case-card')).toHaveCount(2);
  expect((await page.locator('.case-card .case-mode-chip').allInnerTexts()).sort()).toEqual(['Dokumentation', 'OSINT']);
  await page.locator('#caseModeFilter').selectOption('documentationReport');
  await expect(page.locator('.case-card')).toHaveCount(1);
  await expect(page.locator('.case-card .case-mode-chip')).toHaveText('Dokumentation');
  await expect(page.locator('.case-card .case-card-meta span').first()).toHaveText('Kärtchen');
  await page.locator('#caseModeFilter').selectOption('osint');
  await expect(page.locator('.case-card .case-mode-chip')).toHaveText('OSINT');
});

test('mode survives normalize, old cases become OSINT and unknown modes are rejected', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  const result = await page.evaluate(() => window.eval(`(() => {
    const legacy = normalizeProject({ id: 'legacy-synthetic', version: 6, case: {}, modules: [] });
    const doc = normalizeProject({ id: 'doc-synthetic', version: 6, mode: 'documentation', case: {}, modules: [] });
    const roundTrip = normalizeProject(JSON.parse(JSON.stringify(doc)));
    let rejected = false;
    try { normalizeProject({ id: 'bad-synthetic', version: 6, mode: 'unknown', case: {}, modules: [] }); } catch { rejected = true; }
    return { legacy: legacy.mode, doc: doc.mode, roundTrip: roundTrip.mode, rejected,
      docReport: hasOsintReport(doc), legacyReport: hasOsintReport(legacy) };
  })()`));
  expect(result).toEqual({ legacy: 'osint', doc: 'documentationReport', roundTrip: 'documentationReport', rejected: true, docReport: false, legacyReport: true });
});

test('legacy JSON case keeps cards, links, attachments and an empty optional report', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#projectFileInput').setInputFiles({
    name:'alt-dokumentation.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(legacyDocumentationCase)),
  });
  await page.locator('#caseModeFilter').selectOption('documentationReport');
  await expect(page.locator('#caseModeFilter option')).toHaveText(['Alle Modi', 'OSINT-Recherche', 'Dokumentation']);
  await expectMigratedDocumentation(page);
  await page.locator('.topbar-more summary').click();
  const exported = page.waitForEvent('download');
  await page.locator('#saveProjectButton').click();
  const saved = JSON.parse(await readFile(await (await exported).path(), 'utf8'));
  expect(saved.mode).toBe('documentationReport');
  expect(saved.investigation.paragraphs).toEqual({});
  expect(saved.canvas.positions).toEqual(legacyDocumentationCase.canvas.positions);
  expect(saved.modules[0].attachments[0].dataUrl).toBe(legacyDocumentationCase.modules[0].attachments[0].dataUrl);

  await page.reload();
  await page.waitForFunction(() => !document.body.inert);
  await expectMigratedDocumentation(page);
});

async function documentationCase(page) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(async () => { await window.createNewProject('documentationReport'); window.eval('finishCaseOnboarding()'); });
}
async function dropFiles(page, names) {
  await page.evaluate(async names => {
    const rect = document.querySelector('#graphSurface').getBoundingClientRect();
    await window.eval('addCanvasFiles')(names.map(name => new File([`Synthetischer Inhalt ${name}`], name, { type: 'text/plain' })), rect.left + 400, rect.top + 200);
  }, names);
}

test('documentation case: one card type, no attachment numbers on the canvas, "führte zu" arrows', async ({ page }) => {
  await documentationCase(page);
  await expect(page.locator('#activeCaseMode')).toHaveText('Dokumentation');
  // The add menu offers only the card and files, no entity types.
  await page.locator('#canvasQuickAddButton').click();
  const menu = page.locator('#canvasContextMenu');
  await expect(menu.locator('[data-context-card]')).toBeVisible();
  await expect(menu.locator('[data-context-type], [data-context-preset], [data-context-search]')).toHaveCount(0);
  await menu.locator('[data-context-card]').click();
  await expect(page.locator('#caseExplorerTree summary').filter({ hasText: 'Kärtchen' }).locator('.explorer-count')).toHaveText('1');

  await dropFiles(page, ['Anzeige.txt', 'Umsaetze.txt']);
  const cards = await page.evaluate(() => window.eval('project.modules.map(m => ({ type: m.type, title: moduleTitle(m), label: moduleDisplayLabel(m), stored: "attachmentNumber" in m.values }))'));
  expect(cards).toEqual([
    { type: 'docCard', title: 'Neues Kärtchen', label: 'Notiz', stored: false },
    { type: 'docCard', title: 'Anzeige', label: 'Datei', stored: false },
    { type: 'docCard', title: 'Umsaetze', label: 'Datei', stored: false },
  ]);

  // Connect Anzeige -> Umsaetze -> note card; every arrow reads "führte zu".
  await page.evaluate(() => window.eval(`connectCanvasNodes(project.modules[1].id, project.modules[2].id); connectCanvasNodes(project.modules[2].id, project.modules[0].id); renderCanvas();`));
  const labels = await page.locator('#graphEdgeOverlay .graph-edge-label').allTextContents();
  expect(labels.length).toBe(2);
  expect(labels.every(label => label.trim() === 'führte zu')).toBe(true);

  // The inspector shows only card fields: no entity type, relation or report tab.
  await page.evaluate(() => window.openModuleDetails(window.eval('project.modules[2].id'), 'data'));
  await expect(page.locator('.inspector-tabs [data-inspector-tab]')).toHaveText(['Daten', 'Belege', 'Canvas']);
  await expect(page.locator('#entityTypeSelect')).toBeHidden();
  // The note is a small formatting editor (v246); the report reads its plain text.
  await page.locator('[data-inspector-panel="data"] [data-doc-note]').click();
  await page.keyboard.type('Überweisung 1.200 € an Max M.');
  await page.locator('[data-inspector-panel="data"] [data-field="cardDate"]').fill('2026-03-12');
  await page.locator('[data-inspector-panel="data"] [data-field="persons"]').fill('Max M.');
  await expect.poll(() => page.evaluate(() => window.eval('({ note: project.modules[2].values.cardNote, date: project.modules[2].values.cardDate, persons: project.modules[2].values.persons })')))
    .toEqual({ note: 'Überweisung 1.200 € an Max M.', date: '2026-03-12', persons: 'Max M.' });
  const node = page.locator(`[data-graph-node="${await page.evaluate(() => window.eval('project.modules[2].id'))}"]`);
  await expect(node).not.toContainText('Anlage');
  await expect(node).toContainText('12.03.2026');
  // Documentation cards carry their own "Im Bericht" / "Nur Canvas" switch (v246).
  await expect(node.locator('.graph-report-toggle')).toHaveText('✓ Im Bericht');

  // Numbers exist only in the report, in report order; they follow changes of the red thread.
  const numbers = () => page.evaluate(() => window.eval('(() => { InvestigationReport.buildOutline(project); return project.modules.map(m => InvestigationReport.attachmentNumber(m)); })()'));
  expect(await numbers()).toEqual([0, 1, 2]);
  await page.evaluate(async () => { await window.eval('addModuleFiles')(window.eval('project.modules[0]'), [new File(['Synthetisch'], 'Foto.txt', { type: 'text/plain' })]); });
  expect(await numbers()).toEqual([3, 1, 2]);
  await page.evaluate(() => window.eval(`project.modules.splice(1, 1); renderAll();`));
  expect(await numbers()).toEqual([2, 1]);
});

test('OSINT cases keep the full entity menu and relation labels', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(async () => { await window.createNewProject('osint'); window.eval('finishCaseOnboarding()'); });
  await page.locator('#canvasQuickAddButton').click();
  await expect(page.locator('#canvasContextMenu [data-context-search]')).toBeVisible();
  await expect(page.locator('#canvasContextMenu [data-context-card]')).toHaveCount(0);
  await expect(page.locator('#activeCaseMode')).toHaveText('OSINT-Recherche');
});

test('typing the first OSINT value updates the canvas node with its report footer', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(async () => { await window.createNewProject('osint'); window.eval('finishCaseOnboarding()'); });
  const id = await page.evaluate(() => window.eval('addModule("instagram", { x: 300, y: 0 }).id'));
  await page.locator('[data-inspector-panel="data"] [data-field="username"]').fill('synthetisch.qa');
  await expect(page.locator(`[data-graph-node="${id}"] .graph-entity-details`)).toContainText('synthetisch.qa');
});

test('card file content is read, labelled with its origin and searchable', async ({ page }) => {
  await documentationCase(page);
  await dropFiles(page, ['Kontoauszug.csv']);
  await page.evaluate(async () => {
    const rect = document.querySelector('#graphSurface').getBoundingClientRect();
    await window.eval('addCanvasFiles')([new File(['%PDF-1.4 synthetisch'], 'Scan.pdf', { type: 'application/pdf' })], rect.left + 700, rect.top + 200);
  });
  await expect.poll(() => page.evaluate(() => window.eval('project.modules.map(m => cardAssets(m)[0].content?.status)'))).toEqual(['ok', 'desktopOnly']);
  const first = await page.evaluate(() => window.eval('project.modules[0].id'));
  // The canvas card stays simple: no origin line for readable files.
  await expect(page.locator(`[data-graph-node="${first}"]`)).not.toContainText('aus Datei gelesen');
  await page.evaluate(id => window.openModuleDetails(id, 'data'), first);
  const details = page.locator('.card-file-details');
  await expect(details).toContainText('Datei: Kontoauszug.csv');
  await expect(details).toContainText('1 Abschnitt · aus Datei gelesen');
  await details.locator(':scope > summary').click();
  const box = page.locator('.card-file-details .card-content-box').last();
  await expect(box).toContainText('Kontoauszug.csv');
  await box.locator('summary').first().click();
  await expect(box.locator('.card-content-text')).toContainText('Synthetischer Inhalt Kontoauszug.csv');

  // The canvas search finds the card by a word that only occurs in the file content.
  await page.locator('#canvasSearchInput').fill('Inhalt Kontoauszug');
  await expect.poll(() => page.evaluate(() => window.eval('project.modules.filter(canvasModuleVisible).length'))).toBe(1);

  // Content survives saving and normalization; a pending read is retried on open.
  const restored = await page.evaluate(() => window.eval('(() => { const copy = normalizeProject(JSON.parse(JSON.stringify(project))); return copy.modules[0].attachments[0].content.parts[0].text; })()'));
  expect(restored).toContain('Synthetischer Inhalt Kontoauszug.csv');
});

test('unreadable card file asks for the content in the note (native reader stubbed)', async ({ page }) => {
  await page.addInitScript(() => {
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'extract_case_asset_text') return JSON.stringify(args.fileName.endsWith('.png')
        ? { status: 'ok', kind: 'image', ocrPages: 1, truncated: false, parts: [{ label: 'Bild', page: 1, ocr: true, text: 'Am 12.03.2026 wurden 1.200 € überwiesen.' }] }
        : { status: 'empty', kind: 'pdf', parts: [] });
      if (command === 'save_case_asset') return `Belege/${args.assetId}-${args.fileName}`;
      if (command === 'load_case_projects') return [];
      if (command === 'load_profiles') return null;
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: false, status: 'unavailable' });
      if (command === 'desktop_storage_generation') return '1';
      return null;
    } } };
  });
  await documentationCase(page);
  await page.evaluate(async () => {
    const rect = document.querySelector('#graphSurface').getBoundingClientRect();
    await window.eval('addCanvasFiles')([new File(['x'], 'Handschrift.pdf', { type: 'application/pdf' }), new File(['x'], 'Foto.png', { type: 'image/png' })], rect.left + 400, rect.top + 200);
  });
  await expect.poll(() => page.evaluate(() => window.eval('project.modules.map(m => cardAssets(m)[0].content?.status)'))).toEqual(['empty', 'ok']);
  const ids = await page.evaluate(() => window.eval('project.modules.map(m => m.id)'));
  // The hint stays in the details; the canvas card stays clean (v246).
  await expect(page.locator(`[data-graph-node="${ids[0]}"]`)).not.toContainText('Inhalt nicht lesbar');
  await page.evaluate(id => window.openModuleDetails(id, 'data'), ids[0]);
  await expect(page.locator('.card-file-details > summary')).toContainText('Inhalt nicht lesbar – bitte den relevanten Inhalt in die Notiz übertragen');
  await page.evaluate(id => window.openModuleDetails(id, 'data'), ids[1]);
  await expect(page.locator('.card-file-details > summary')).toContainText('1 Abschnitt · per OCR erkannt');
});

test('optional report: proposals per card, rule hints, stale on change, return to Canvas keeps data', async ({ page }) => {
  await documentationCase(page);
  await expect(page.locator('[data-work-view="report"]')).toBeVisible();
  await expect(page.locator('#reportCanvas')).toBeHidden();
  await dropFiles(page, ['Anzeige.txt', 'Umsaetze.txt']);
  await page.evaluate(() => window.eval(`(() => {
    const [a, b] = project.modules;
    a.values.cardDate = '2026-03-03'; a.values.cardNote = 'Die Geschädigte zeigte einen Betrug an';
    b.values.cardNote = 'Überweisung 1.200 € an Max M. am 12.03.2026';
    connectCanvasNodes(a.id, b.id);
  })()`));
  await page.getByRole('tab', { name: 'Bericht' }).click();
  expect(await page.evaluate(() => window.eval('[project.mode, workView]'))).toEqual(['documentationReport', 'report']);
  await expect(page.locator('#activeCaseMode')).toHaveText('Dokumentation');
  await expect(page.locator('.case-context-bar .view-switch')).toBeVisible();
  const paragraphs = page.locator('.investigation-paragraph');
  await expect(paragraphs).toHaveCount(2);
  await expect(paragraphs.nth(0).locator('textarea')).toHaveValue('Ausgangspunkt war „Anzeige“ vom 03.03.2026 (Anlage 1). Die Geschädigte zeigte einen Betrug an.');
  await expect(page.locator('.investigation-toolbar')).toContainText('2 Absätze noch zu prüfen');
  // Two parts only: Rechercheverlauf and Ergebnisse (plus the attachment list).
  await expect(page.locator('.investigation-section h3')).toHaveText(['Rechercheverlauf', 'Ergebnisse', 'Anlagen']);

  await paragraphs.nth(0).locator('[data-investigation-accept]').click();
  await expect(paragraphs.nth(0)).toHaveAttribute('data-status', 'accepted');

  // An edited paragraph with an invented date needs a second, explicit confirmation.
  const second = paragraphs.nth(1);
  await openParagraphEditor(second);
  await second.locator('textarea').fill('Am 14.03.2026 wurden 1.200 € an Max M. überwiesen (Anlage 2).');
  await second.locator('textarea').blur();
  await expect(second.locator('.investigation-issues')).toContainText('Datum 14.03.2026 steht in keiner Quelle.');
  await second.locator('[data-investigation-accept]').click();
  await expect(second.locator('[data-investigation-accept]')).toHaveText('Trotz Hinweis übernehmen');
  expect(await page.evaluate(() => window.eval('project.investigation.paragraphs[project.modules[1].id]'))).toBeUndefined();
  await second.locator('[data-investigation-accept]').click();
  expect(await page.evaluate(() => window.eval('project.investigation.paragraphs[project.modules[1].id]'))).toMatchObject({ status: 'accepted', confirmedIssues: true });

  // Changing a card marks its accepted paragraph as stale; the old text stays visible.
  await page.evaluate(() => window.eval(`project.modules[0].values.cardNote = 'Die Geschädigte erstattete Anzeige'; renderModules();`));
  await expect(paragraphs.nth(0)).toHaveAttribute('data-status', 'stale');
  // The former text stays on top, marked as no longer in the copied text; the new rule draft waits below.
  await expect(paragraphs.nth(0).locator('[data-investigation-in-report]')).toContainText('Grundlage geändert');
  await expect(paragraphs.nth(0).locator('[data-investigation-reading]')).toContainText('Ausgangspunkt war');
  await expect(paragraphs.nth(0).locator('[data-investigation-draft] ins')).toHaveText(['erstattete Anzeige.']);
  await expect(paragraphs.nth(0).locator('[data-investigation-draft] del')).toHaveText(['zeigte einen Betrug an.']);

  // Exported text contains only accepted paragraphs.
  const text = await page.evaluate(() => window.eval('InvestigationReport.plainText(project, project.investigation)'));
  expect(text).toContain('Rechercheverlauf\nAm 14.03.2026 wurden 1.200 €');
  expect(text).not.toContain('Ausgangspunkt');
  expect(text).toContain('Anlage 1: Anzeige (03.03.2026) – Anzeige.txt');
  const download = page.waitForEvent('download');
  page.once('dialog', async dialog => {
    expect(dialog.message()).toMatch(/offene[r]? Abs[aä]tz[e]? fehl.*Textdatei/u);
    await dialog.accept();
  });
  await page.locator('[data-investigation-export]').click();
  expect((await download).suggestedFilename()).toMatch(/^Recherchebericht_.*\.txt$/);

  // Reject and offer again.
  await openParagraphEditor(paragraphs.nth(0));
  await paragraphs.nth(0).locator('[data-investigation-reject]').click();
  await expect(paragraphs.nth(0)).toHaveAttribute('data-status', 'rejected');
  await paragraphs.nth(0).locator('[data-investigation-restore]').click();
  await expect(paragraphs.nth(0)).toHaveAttribute('data-status', 'proposal');

  // Return to Canvas and verify the report data via the normalizer and the UI.
  await page.getByRole('tab', { name: 'Canvas', exact: true }).click();
  expect(await page.evaluate(() => window.eval('[project.mode, workView, Object.keys(project.investigation.paragraphs).length]'))).toEqual(['documentationReport', 'canvas', 1]);
  await expect(page.locator('#reportCanvas')).toBeHidden();
  const roundTrip = await page.evaluate(() => window.eval('normalizeProject(JSON.parse(JSON.stringify(project))).investigation.paragraphs[project.modules[1].id].text'));
  expect(roundTrip).toContain('14.03.2026');
  await page.getByRole('tab', { name: 'Bericht' }).click();
  await expect(paragraphs.nth(1)).toHaveAttribute('data-status', 'accepted');
  const rejected = await page.evaluate(() => window.eval(`(() => { try { normalizeProject({ id: 'x', version: 6, case: {}, modules: [], investigation: { paragraphs: { a: { status: 'maybe', fingerprint: '1' } } } }); return false; } catch { return true; } })()`));
  expect(rejected).toBe(true);
});

test('AI proposals: smoothing is checked and only stored on "Übernehmen"; key data from the file; summary for Ergebnisse', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.qaPrompts = [];
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'save_case_asset') return `Belege/${args.assetId}-${args.fileName}`;
      if (command === 'extract_case_asset_text') return JSON.stringify({ status: 'ok', kind: 'pdf', truncated: false, parts: [{ label: 'Seite 1', page: 1, ocr: false,
        text: 'Institution Musterstadt\nVernehmung am 21.03.2026\nZeugin Erika Musterfrau gab an, den Vorgang um 14:30 Uhr bemerkt zu haben.' }] });
      if (command === 'local_llm_generate') {
        window.qaPrompts.push(args.userPrompt); (window.qaSlots ||= []).push(args.slot);
        // As the desktop app returns it: llm_protocol.rs has already removed <berichtstext>.
        return args.userPrompt.includes('„Ergebnisse“')
          ? 'Die Zeugin Erika Musterfrau bemerkte den Vorgang um 16:00 Uhr (Anlage 1).'
          : 'Die Zeugin Erika Musterfrau gab an, den Vorgang um 14:30 Uhr bemerkt zu haben (Anlage 1). Dies war offensichtlich die Tatzeit.';
      }
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  await documentationCase(page);
  await page.evaluate(async () => {
    const rect = document.querySelector('#graphSurface').getBoundingClientRect();
    await window.eval('addCanvasFiles')([new File(['x'], 'Vernehmung.pdf', { type: 'application/pdf' }), new File(['x'], 'Vermerk.pdf', { type: 'application/pdf' })], rect.left + 400, rect.top + 200);
  });
  await expect.poll(() => page.evaluate(() => window.eval('cardAssets(project.modules[0])[0].content?.status'))).toBe('ok');
  // Key data offered from the file: one click each.
  await page.evaluate(() => { window.eval('project.modules[0].values.cardNote = "Zeugin bestätigt die Tatzeit"'); window.openModuleDetails(window.eval('project.modules[0].id'), 'data'); });
  await page.locator('.card-file-details > summary').click();
  const suggestions = page.locator('.card-suggestions');
  await suggestions.locator('[data-card-suggest-date]').click();
  await page.locator('.card-suggestions [data-card-suggest-person]', { hasText: 'Erika Musterfrau' }).click();
  expect(await page.evaluate(() => window.eval('[project.modules[0].values.cardDate, project.modules[0].values.persons]'))).toEqual(['2026-03-21', 'Erika Musterfrau']);
  await expect(page.locator('.card-passages')).toContainText('Seite 1, Zeile 3');

  await page.evaluate(() => window.eval(`connectCanvasNodes(project.modules[0].id, project.modules[1].id); setWorkView('report');`));
  const first = page.locator('.investigation-paragraph').first();
  await openParagraphEditor(first);
  await first.locator('[data-investigation-wish]').fill('Uhrzeit betonen');
  await first.locator('[data-investigation-ai]').click();
  await expect(first.locator('.investigation-status')).toContainText('KI-Vorschlag');
  await expect(first.locator('textarea')).toHaveValue(/Erika Musterfrau gab an/);
  await expect(first.locator('.investigation-issues')).toContainText('offensichtlich');
  const prompt = await page.evaluate(() => window.qaPrompts[0]);
  expect(prompt).toContain('Wunsch der verantwortlichen Person zur Formulierung: Uhrzeit betonen');
  expect(prompt).toContain('<datei stelle="Seite 1, Zeile 3">');
  expect(await page.evaluate(() => window.eval('project.investigation.paragraphs[project.modules[0].id]'))).toBeUndefined();
  await first.locator('[data-investigation-accept]').click();
  await first.locator('[data-investigation-accept]').click();
  expect(await page.evaluate(() => window.eval('project.investigation.paragraphs[project.modules[0].id].text'))).toContain('Erika Musterfrau');

  await page.locator('[data-investigation-summary]').click();
  const summary = page.locator('.investigation-bullets');
  await expect(summary).toContainText('um 16:00 Uhr');
  // The invented time is flagged before anything reaches the report.
  await expect(summary.locator('.investigation-issues')).toContainText('16:00');
  expect(await page.evaluate(() => window.eval('project.investigation.results'))).toBe('');
  await summary.locator('[data-investigation-summary-insert]').click();
  expect(await page.evaluate(() => window.eval('project.investigation.results'))).toContain('um 16:00 Uhr');
  // "Modell je Modus": documentation cases ask for the documentation model slot.
  expect([...new Set(await page.evaluate(() => window.qaSlots))]).toEqual(['documentation']);
});

test('typing in the report keeps focus and cursor when a background update re-renders it', async ({ page }) => {
  await documentationCase(page);
  await dropFiles(page, ['Anzeige.txt']);
  await page.evaluate(() => window.eval('setWorkView("report")'));
  const results = page.locator('[data-investigation-field="results"]');
  await results.click();
  await page.keyboard.type('Erster Teil');
  await page.evaluate(() => window.eval('renderModules()'));
  await page.keyboard.type(' und zweiter Teil');
  await expect(results).toHaveValue('Erster Teil und zweiter Teil');
  await expect(results).toBeFocused();
});

test('JSON backup restores OSINT and documentation with or without report text', async ({ page, browser }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(async () => {
    await window.createNewProject('osint'); window.eval(`project.case.caseNumber = 'MIX-OSINT'; finishCaseOnboarding(); addModule('instagram', { x: 300, y: 0 }).values.username = 'mix.qa'; project.reportEnabled = false;`);
    await window.createNewProject('documentationReport'); window.eval(`project.case.caseNumber = 'MIX-DOK'; finishCaseOnboarding();`);
    const rect = document.querySelector('#graphSurface').getBoundingClientRect();
    await window.eval('addCanvasFiles')([new File(['Synthetischer Vermerk 12.03.2026'], 'Vermerk.txt', { type: 'text/plain' })], rect.left + 300, rect.top + 200);
    await window.createNewProject('documentationReport'); window.eval(`project.case.caseNumber = 'MIX-BERICHT'; finishCaseOnboarding();`);
    await window.eval('addCanvasFiles')([new File(['Anzeige vom 03.03.2026'], 'Anzeige.txt', { type: 'text/plain' }), new File(['Umsatz 1.200 EUR'], 'Umsatz.txt', { type: 'text/plain' })], rect.left + 300, rect.top + 200);
  });
  await expect.poll(() => page.evaluate(() => window.eval('caseStore.cases.flatMap(c => c.modules).flatMap(cardAssets).filter(a => a.content?.status === "ok").length'))).toBe(3);
  await page.evaluate(() => window.eval(`(() => {
    const [a, b] = project.modules; a.values.cardNote = 'Anzeige der Geschädigten'; connectCanvasNodes(a.id, b.id); setWorkView('report');
  })()`));
  await page.locator('.investigation-paragraph').first().locator('[data-investigation-accept]').click();
  await page.locator('[data-investigation-field="results"]').fill('Synthetisches Ergebnis');
  await page.evaluate(async () => { await window.eval('saveDraft()'); });
  const before = await page.evaluate(() => window.eval(`caseStore.cases.map(c => ({ number: c.case.caseNumber, mode: c.mode, reportEnabled: c.reportEnabled,
    cards: c.modules.map(m => [m.type, m.values.attachmentNumber ?? null, m.values.cardNote || '']), text: c.modules.flatMap(cardAssets).map(a => a.content?.parts?.[0]?.text || ''),
    investigation: JSON.stringify(c.investigation) })).sort((x, y) => x.number.localeCompare(y.number))`));
  expect(before.map(item => item.mode).sort()).toEqual(['documentationReport', 'documentationReport', 'osint']);

  await page.locator('#backToCasesButton').click();
  const download = page.waitForEvent('download');
  await page.locator('#manageMenu summary').click();
  await page.locator('#dashboardBackupButton').click();
  const file = await (await download).path();

  // Restore into a fresh, empty app.
  const fresh = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
  await fresh.goto('/');
  await fresh.waitForFunction(() => !document.body.inert);
  fresh.once('dialog', dialog => dialog.accept());
  await fresh.locator('#projectFileInput').setInputFiles(file);
  await expect.poll(() => fresh.evaluate(() => window.eval('caseStore.cases.length'))).toBe(3);
  const after = await fresh.evaluate(async () => {
    for (const item of window.eval('caseStore.cases')) for (const asset of item.modules.flatMap(window.eval('cardAssets'))) await window.eval('hydrateAsset')(asset, item.id);
    return window.eval(`caseStore.cases.map(c => ({ number: c.case.caseNumber, mode: c.mode, reportEnabled: c.reportEnabled,
      cards: c.modules.map(m => [m.type, m.values.attachmentNumber ?? null, m.values.cardNote || '']), text: c.modules.flatMap(cardAssets).map(a => a.content?.parts?.[0]?.text || ''),
      investigation: JSON.stringify(c.investigation) })).sort((x, y) => x.number.localeCompare(y.number))`);
  });
  expect(after).toEqual(before);
  // The accepted paragraph is still accepted (fingerprints unchanged after restore).
  await fresh.evaluate(async () => { const item = window.eval('caseStore.cases').find(c => c.case.caseNumber === 'MIX-BERICHT'); await window.eval('openCase')(item.id); window.eval('setWorkView("report")'); });
  await expect(fresh.locator('.investigation-paragraph').first()).toHaveAttribute('data-status', 'accepted');
  await expect(fresh.locator('#activeCaseMode')).toHaveText('Dokumentation');
});

test('image preview fits and zooms, full notes, compact header, no person overview in documentation', async ({ page }) => {
  await documentationCase(page);
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 2400; canvas.height = 1600;
    const g = canvas.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 2400, 1600); g.strokeStyle = '#c33'; g.lineWidth = 12; g.strokeRect(10, 10, 2380, 1580);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const rect = document.querySelector('#graphSurface').getBoundingClientRect();
    await window.eval('addCanvasFiles')([new File([blob], 'Uebersicht-gross.png', { type: 'image/png' })], rect.left + 300, rect.top + 150);
    const note = window.eval('addDocCard({ x: 700, y: 0 })');
    note.values.cardNote = 'Erster Satz der Notiz mit etwas längerem Text. Zweiter Satz ebenfalls länger, damit mehrere Zeilen entstehen. Dritter Satz. Vierter Satz mit dem Ende der Notiz.';
    window.eval('selectedModuleId = null; renderAll()');
  });
  // Full note on the card, nothing clipped.
  const noteId = await page.evaluate(() => window.eval('project.modules[1].id'));
  const clipped = await page.locator(`[data-graph-node="${noteId}"] .graph-entity-details dd`).first().evaluate(dd => dd.scrollHeight > dd.clientHeight + 1);
  expect(clipped).toBe(false);
  await expect(page.locator(`[data-graph-node="${noteId}"]`)).toContainText('Vierter Satz mit dem Ende der Notiz.');

  // The person overview is not offered in documentation cases.
  expect(await page.locator('#canvasOverviewSelect option[value="people"]').evaluate(option => option.hidden && option.disabled)).toBe(true);

  // The compact header keeps the mode chip on the title line.
  const header = await page.evaluate(() => {
    const title = document.querySelector('#activeCaseTitle').getBoundingClientRect(), chip = document.querySelector('#activeCaseMode').getBoundingClientRect();
    return { sameLine: Math.abs((title.top + title.bottom) / 2 - (chip.top + chip.bottom) / 2) < 6, barHeight: document.querySelector('.case-context-bar').getBoundingClientRect().height };
  });
  expect(header.sameLine).toBe(true);
  expect(header.barHeight).toBeLessThanOrEqual(46);

  // Image preview: fitted to the window, click for 100 % at the clicked spot, click again to fit.
  await page.evaluate(async () => { const module = window.eval('project.modules[0]'); await window.eval('openAttachmentPreview')(module.id, module.images[0].id); });
  const image = page.locator('.media-image-preview img');
  await expect(image).toBeVisible();
  const fitted = await image.evaluate(img => { const box = img.getBoundingClientRect(); return { width: box.width, inside: box.right <= innerWidth && box.bottom <= innerHeight && box.left >= 0 && box.top >= 0 }; });
  expect(fitted.inside).toBe(true);
  expect(fitted.width).toBeLessThan(2400);
  const box = await image.boundingBox();
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.75);
  const zoomed = await page.locator('.media-preview-content').evaluate(content => ({ zoomed: content.classList.contains('media-zoomed'), width: content.querySelector('img').getBoundingClientRect().width, left: content.scrollLeft, top: content.scrollTop }));
  expect(zoomed).toMatchObject({ zoomed: true, width: 2400 });
  // The view moves to the clicked spot in the next frame.
  await expect.poll(() => page.locator('.media-preview-content').evaluate(content => content.scrollLeft > 0 && content.scrollTop > 0)).toBe(true);
  await image.click();
  await expect(page.locator('.media-preview-content')).not.toHaveClass(/media-zoomed/);
  // Already at its intrinsic width in fit mode: clicking must still magnify.
  await image.evaluate(img => {
    img.style.width = '120px';
    img.getBoundingClientRect();
    Object.defineProperty(img, 'naturalWidth', { value: 120 });
  });
  const small = await image.boundingBox();
  await image.click();
  await expect.poll(async () => (await image.boundingBox()).width).toBeGreaterThan(small.width);
});

test('new case: canvas opens centered on the case root once the case form is closed', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.locator('#dashboardNewCaseButton').click();
  await page.locator('.case-mode-dialog [data-case-mode-create]').click();
  await page.locator('#startResearchButton').click();
  await expect.poll(() => page.evaluate(() => {
    const viewport = document.querySelector('#graphViewport').getBoundingClientRect(), node = document.querySelector('[data-graph-node="case-information-root"]').getBoundingClientRect();
    return Math.abs((node.left + node.right) / 2 - (viewport.left + viewport.right) / 2) < 40 && Math.abs((node.top + node.bottom) / 2 - (viewport.top + viewport.bottom) / 2) < 40;
  })).toBe(true);
});

test('documentation case form: only case number, subject and officer; OSINT fields stay stored', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(async () => { await window.createNewProject('documentationReport'); window.eval(`project.case.providedInfo = 'Altangabe'`); window.eval('renderCaseForm()'); });
  const labels = await page.locator('#caseForm label').allTextContents();
  expect(await page.evaluate(() => project.case.department)).toBe("");
  expect(labels.map(label => label.trim())).toEqual(['Referenznummer / Vorgangsnummer', 'Betreff / Gegen', 'Verantwortliche Person']);
  await expect(page.locator('#caseForm')).not.toContainText(/Informationsgrundlage|Rechercheauftrag|OSINT/);
  await expect(page.locator('#startResearchButton')).toHaveText('Falldaten speichern & Dokumentation starten');
  await page.locator('#caseForm [data-field="caseNumber"]').fill('DOK-QA-1');
  await page.locator('#startResearchButton').click();
  expect(await page.evaluate(() => window.eval('[project.case.caseNumber, project.case.providedInfo, project.onboarding]'))).toEqual(['DOK-QA-1', 'Altangabe', false]);
  await page.evaluate(() => window.openModuleDetails(window.eval('addDocCard({ x: 0, y: 0 }).id'), 'data'));
  await expect(page.locator('#inspectorHeading')).toHaveText('Kärtchen bearbeiten');
});

test('a Würdigung from an earlier version is shown once and can be moved to Ergebnisse', async ({ page }) => {
  await documentationCase(page);
  await dropFiles(page, ['Anzeige.txt']);
  await page.evaluate(() => window.eval(`project.investigation = normalizeInvestigation({ paragraphs: {}, results: 'Ergebnis.', assessment: 'Alte Würdigung.' }); setWorkView('report');`));
  await expect(page.locator('.investigation-report')).toContainText('Würdigung aus einer früheren Version');
  await page.locator('[data-investigation-assessment-move]').click();
  expect(await page.evaluate(() => window.eval('[project.investigation.results, project.investigation.assessment]'))).toEqual(['Ergebnis.\n\nAlte Würdigung.', '']);
  await expect(page.locator('.investigation-report')).not.toContainText('Würdigung aus einer früheren Version');
});

test('documentation Canvas offers no card list copy; the report tab exports only text file and PDF', async ({ page }) => {
  await documentationCase(page);
  await dropFiles(page, ['Chat.txt', 'Anzeige.txt']);
  await page.evaluate(() => window.eval(`(() => {
    project.case.caseNumber = 'DOK-7';
    const [chat, anzeige] = project.modules;
    chat.values.cardDate = '2026-02-28'; chat.values.cardNote = 'Chat gesichert';
    anzeige.values.cardDate = '2026-03-03'; anzeige.values.persons = 'Erika Musterfrau';
  })()`));
  await expect.poll(() => page.evaluate(() => window.eval('project.modules.every(m => cardAssets(m)[0]?.sha256)'))).toBe(true);
  await page.locator('.topbar-more summary').click();
  await expect(page.getByRole('button', {name:/Kärtchenliste sichern/})).toHaveCount(0);
  await page.locator('.topbar-more summary').click();
  await expect(page.locator('#printButton')).toBeHidden();
  // The report tab offers no clipboard copy: only text file and PDF.
  await page.evaluate(() => window.eval('setWorkView("report")'));
  await expect(page.locator('#printButton')).toBeHidden();
  await expect(page.locator('[data-investigation-copy]')).toHaveCount(0);
  await expect(page.locator('[data-investigation-export]')).toBeVisible();
  await expect(page.locator('[data-investigation-pdf]')).toBeVisible();
  await page.evaluate(() => window.eval('setWorkView("canvas")'));
  await expect(page.locator('#printButton')).toBeHidden();
});

test('settings show the optional documentation model and pass its slot when choosing it', async ({ page }) => {
  await page.addInitScript(() => {
    window.qaCalls = [];
    window.__TAURI__ = { dialog: { open: async () => '/synthetic/gemma-4-26b.gguf' }, core: { invoke: async (command, args) => {
      window.qaCalls.push([command, args?.slot ?? null]);
      const documentationModel = window.qaCalls.some(([name, slot]) => name === 'local_llm_set_model' && slot === 'documentation')
        ? { path: '/synthetic/gemma-4-26b.gguf', fileName: 'gemma-4-26b.gguf', size: 17000000000, status: 'available' } : null;
      if (command === 'local_llm_status' || command === 'local_llm_set_model') return JSON.stringify({ runtimeAvailable: true, status: 'available', model: { path: '/synthetic/gemma-4-12b.gguf', fileName: 'gemma-4-12b.gguf', size: 7300000000 }, documentationModel });
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(() => window.eval('openSettings()'));
  await expect(page.locator('#documentationModelName')).toHaveText('Nicht gewählt – es wird das Modell oben verwendet');
  await page.locator('#selectDocumentationModelButton').click();
  await expect(page.locator('#documentationModelName')).toContainText('gemma-4-26b.gguf');
  await expect(page.locator('#removeDocumentationModelButton')).toBeEnabled();
  expect(await page.evaluate(() => window.qaCalls.filter(([name]) => name === 'local_llm_set_model'))).toEqual([['local_llm_set_model', 'documentation']]);
  await expect(page.locator('#localModelName')).toHaveText('gemma-4-12b.gguf');
});

test('an empty documentation case opens on a start point; the mode chip stays in its column', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 760 });
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(async () => { await window.createNewProject('documentationReport'); window.eval(`project.case.caseNumber = '251104-0837-530624'; project.case.subject = 'Beispiel'; updateCaseContext()`); });
  await page.locator('#startResearchButton').click();
  const start = page.locator('.doc-start-point');
  await expect(start).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const viewport = document.querySelector('#graphViewport').getBoundingClientRect(), box = document.querySelector('.doc-start-point').getBoundingClientRect();
    return Math.abs((box.left + box.right) / 2 - (viewport.left + viewport.right) / 2) < 30 && Math.abs((box.top + box.bottom) / 2 - (viewport.top + viewport.bottom) / 2) < 30;
  })).toBe(true);
  expect(await page.evaluate(() => document.querySelector('#activeCaseMode').getBoundingClientRect().right <= document.querySelector('.case-context-title').getBoundingClientRect().right + 1)).toBe(true);
  await start.locator('[data-doc-start-card]').click();
  await expect(start).toHaveCount(0);
  expect(await page.evaluate(() => window.eval('project.modules.map(module => module.type)'))).toEqual(['docCard']);
});

test('"Art des Schritts" and "Pfeil hierher" shape the report sentence and the arrow label', async ({ page }) => {
  await documentationCase(page);
  await dropFiles(page, ['Anzeige.txt', 'Vernehmung.txt']);
  await page.evaluate(() => window.eval(`(() => {
    const [a, b] = project.modules;
    a.values.title = 'Anzeige'; a.values.cardDate = '2026-05-11';
    b.values.title = 'Vernehmung Nachbar'; b.values.cardDate = '2026-05-12'; b.values.persons = 'Jonas Probe'; b.values.cardNote = 'Der Nachbar sah einen Kleinwagen';
    connectCanvasNodes(a.id, b.id);
  })()`));
  const second = await page.evaluate(() => window.eval('project.modules[1].id'));
  await page.evaluate(id => window.openModuleDetails(id, 'data'), second);
  // The arrow wording is only offered for a card with an incoming arrow.
  await page.locator('#inspector [data-field="stepKind"]').selectOption('vernehmung');
  await page.locator('#inspector [data-field="arrowWording"]').selectOption('hinweis');
  await expect(page.locator('.graph-edge-label', { hasText: 'Hinweis aus' })).toHaveCount(1);
  const first = await page.evaluate(() => window.eval('project.modules[0].id'));
  await page.evaluate(id => window.openModuleDetails(id, 'data'), first);
  await expect(page.locator('#inspector [data-field="arrowWording"]')).toHaveCount(0);
  await page.evaluate(() => window.eval('setWorkView("report")'));
  await expect(page.locator('.investigation-paragraph textarea').nth(1)).toHaveValue('Aufgrund eines Hinweises in „Anzeige“ vom 11.05.2026 (Anlage 1) wurde Jonas Probe am 12.05.2026 vernommen („Vernehmung Nachbar“, Anlage 2). Der Nachbar sah einen Kleinwagen.');
});

test('Formulierungsbausteine: kept for all cases, inserted in the report, given to the model as wording, part of the ZIP backup', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.qaPrompts = []; window.qaBackupProfiles = '';
    window.__TAURI__ = { dialog: { save: async () => '/synthetic/backup.zip', open: async () => null }, core: { invoke: async (command, args) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'local_llm_generate') { window.qaPrompts.push(args.userPrompt); return 'Ausgangspunkt war „Anzeige“ (Anlage 1).'; }
      if (command === 'save_case_asset') return `Belege/${args.assetId}-${args.fileName}`;
      if (command === 'create_full_backup') { window.qaBackupProfiles = args.profilesJson; return JSON.stringify({ cases: 1, files: 1 }); }
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  await documentationCase(page);
  await page.evaluate(() => openPhraseLibrary());
  await page.locator('#addPhraseButton').click();
  const editor = page.getByRole('dialog', { name: 'Neuer Baustein' });
  await editor.getByRole('textbox', { name: 'Titel' }).fill('Rohdaten gesichert');
  await editor.getByLabel('Kategorie (optional)').fill('Datensicherung');
  await editor.getByRole('textbox', { name: 'Text' }).fill('Die Rohdaten liegen gesichert vor.');
  await editor.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('#phraseList')).toContainText('Rohdaten gesichert');
  expect(await page.evaluate(() => window.eval('profileStore.phrases.map(p => p.text)'))).toEqual(['Die Rohdaten liegen gesichert vor.']);
  await page.evaluate(() => closePhraseLibrary());
  await dropFiles(page, ['Anzeige.txt', 'Chat.txt']);
  await page.evaluate(() => window.eval(`project.modules[0].values.title = 'Anzeige'; connectCanvasNodes(project.modules[0].id, project.modules[1].id); setWorkView('report')`));
  const paragraph = page.locator('.investigation-paragraph').first();
  await openParagraphEditor(paragraph);
  await paragraph.locator('textarea').evaluate(textarea => textarea.setSelectionRange(textarea.value.length, textarea.value.length));
  await paragraph.locator('[data-investigation-phrase]').click();
  await page.getByRole('dialog', { name: 'Baustein einfügen' }).getByRole('button', { name: 'Einfügen', exact: true }).click();
  await expect(paragraph.locator('textarea')).toHaveValue(/\(Anlage 1\)\. Die Rohdaten liegen gesichert vor\.$/);
  await openParagraphEditor(paragraph);
  await paragraph.locator('[data-investigation-ai]').click();
  await expect.poll(() => page.evaluate(() => window.qaPrompts.length)).toBe(1);
  expect(await page.evaluate(() => window.qaPrompts[0])).toContain('Bevorzugte Formulierungen der Organisation (nur die Wortwahl übernehmen, keine Inhalte daraus):\n- Die Rohdaten liegen gesichert vor.');
  // The ZIP backup receives the profile store including the phrases.
  page.on('dialog', dialog => dialog.accept());
  await page.evaluate(async () => { await window.eval('exportFullBackup()'); });
  await expect.poll(() => page.evaluate(() => JSON.parse(window.qaBackupProfiles || '{}').phrases?.[0])).toMatchObject({
    text: 'Die Rohdaten liegen gesichert vor.', title: 'Rohdaten gesichert', category: 'Datensicherung',
  });
});

test('"Verlauf glätten" proposes smoother transitions per paragraph; nothing is stored before "Übernehmen"', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.qaFlow = [];
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'local_llm_generate') {
        window.qaFlow.push(args.userPrompt);
        const text = /Absatz \(inhaltlich maßgeblich\):\n(.*)\n/.exec(args.userPrompt)[1];
        // Unpacked, as the desktop app returns it.
        return text.replace(/^Ausgehend von/, 'Daraufhin wurde ausgehend von').replace(/ wurde („[^“]+“[^.]*?) ausgewertet\./, ' $1 ausgewertet.');
      }
      if (command === 'save_case_asset') return `Belege/${args.assetId}-${args.fileName}`;
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  await documentationCase(page);
  await dropFiles(page, ['Anzeige.txt', 'Chat.txt', 'Konto.txt']);
  await page.evaluate(() => window.eval(`(() => { const [a, b, c] = project.modules; connectCanvasNodes(a.id, b.id); connectCanvasNodes(b.id, c.id); setWorkView('report'); })()`));
  await page.locator('[data-investigation-flow]').click();
  await expect(page.locator('[data-investigation-flow]')).toBeVisible();
  // The start paragraph is the reference; the two following ones get a proposal each.
  expect(await page.evaluate(() => window.qaFlow.length)).toBe(2);
  expect(await page.evaluate(() => window.qaFlow[0])).toContain('Vorheriger Absatz (nur zur Orientierung, nicht wiederholen):\nAusgangspunkt war');
  const paragraphs = page.locator('.investigation-paragraph');
  await expect(paragraphs.nth(1).locator('.investigation-status')).toContainText('KI-Vorschlag');
  await expect(paragraphs.nth(2).locator('textarea')).toHaveValue(/^Daraufhin wurde ausgehend von/);
  await expect(paragraphs.nth(0).locator('.investigation-status')).not.toContainText('KI-Vorschlag');
  expect(await page.evaluate(() => Object.keys(window.eval('project.investigation.paragraphs')).length)).toBe(0);
});

test('Ergebnisse rest on the copied Rechercheverlauf: changed or partial basis is shown, the text is kept, also after reload', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.qaPrompts = [];
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      // Unpacked, as the desktop app returns it.
      if (command === 'local_llm_generate') { window.qaPrompts.push(args.userPrompt); return 'Ausgangspunkt war die Anzeige (Anlage 1).'; }
      if (command === 'save_case_asset') return `Belege/${args.assetId}-${args.fileName}`;
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  await documentationCase(page);
  await dropFiles(page, ['Anzeige.txt', 'Chat.txt']);
  await page.evaluate(() => window.eval(`(() => { const [a, b] = project.modules; connectCanvasNodes(a.id, b.id); setWorkView('report'); })()`));
  const summaryButton = page.locator('[data-investigation-summary]');
  // Nothing accepted yet: no basis, no summary.
  await expect(summaryButton).toBeDisabled();
  const paragraphs = page.locator('.investigation-paragraph');
  await paragraphs.nth(0).locator('[data-investigation-accept]').click();
  await expect(page.locator('[data-investigation-results-basis]')).toContainText('Grundlage: 1 übernommener Absatz');
  await expect(page.locator('[data-investigation-results-basis]')).toContainText('1 noch nicht übernommener fließt nicht ein');
  await summaryButton.click();
  // The model got exactly the copied paragraph, not the open proposal of the second card.
  const prompt = await page.evaluate(() => window.qaPrompts.at(-1));
  expect(prompt).toContain('Ausgangspunkt war');
  expect(prompt).not.toContain('Chat');
  await page.locator('[data-investigation-field="results"]').fill('Mein eigener Ergebnistext.');
  await page.locator('[data-investigation-summary-insert]').click();
  const results = () => page.evaluate(() => window.eval('project.investigation.results'));
  expect(await results()).toBe('Mein eigener Ergebnistext.\n\nAusgangspunkt war die Anzeige (Anlage 1).');
  await expect(page.locator('[data-investigation-results-status]')).toHaveCount(0);
  // Accepting a further paragraph changes the basis: hint, text unchanged.
  await paragraphs.nth(1).locator('[data-investigation-accept]').click();
  await expect(page.locator('[data-investigation-results-status]')).toContainText('Grundlage geändert');
  expect(await results()).toBe('Mein eigener Ergebnistext.\n\nAusgangspunkt war die Anzeige (Anlage 1).');
  // Survives a reload.
  const id = await page.evaluate(() => window.eval('project.id'));
  await page.evaluate(() => window.eval('saveDraft()'));
  await page.reload(); await page.locator(`[data-open-case="${id}"]`).click();
  await page.evaluate(() => window.eval('setWorkView("report")'));
  await expect(page.locator('[data-investigation-results-status]')).toContainText('Grundlage geändert');
  expect(await results()).toBe('Mein eigener Ergebnistext.\n\nAusgangspunkt war die Anzeige (Anlage 1).');
  // Checked: the hint goes, the text stays.
  await page.locator('[data-investigation-results-checked]').click();
  await expect(page.locator('[data-investigation-results-status]')).toHaveCount(0);
  expect(await results()).toBe('Mein eigener Ergebnistext.\n\nAusgangspunkt war die Anzeige (Anlage 1).');
  // A summary that covered only part of the paragraphs stays visible as such until checked.
  await page.evaluate(() => { const inv = window.eval('project.investigation'); inv.resultsBasis = { ...inv.resultsBasis, used: 1, total: 2 }; window.eval('renderInvestigationReport()'); });
  await expect(page.locator('[data-investigation-results-status]')).toContainText('nur auf 1 von 2 Absätzen');
  // An invalid stored basis is rejected on import, the original data stay untouched.
  const rejected = await page.evaluate(() => window.eval(`(() => { try { normalizeProject({ id: 'x', version: 6, mode: 'documentationReport', case: {}, modules: [], investigation: { paragraphs: {}, resultsBasis: { version: 1, fingerprint: 'a', used: 3, total: 2 } } }); return false; } catch { return true; } })()`));
  expect(rejected).toBe(true);
});

test('a late AI answer never replaces text typed or accepted meanwhile; it waits beside the paragraph', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.qaWaiting = [];
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      // Held until the test answers; unpacked, as the desktop app returns it.
      if (command === 'local_llm_generate') return new Promise(resolve => window.qaWaiting.push(resolve));
      if (command === 'save_case_asset') return `Belege/${args.assetId}-${args.fileName}`;
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  const answer = text => page.evaluate(text => window.qaWaiting.shift()(text), text);
  const waiting = () => page.evaluate(() => window.qaWaiting.length);
  await documentationCase(page);
  await dropFiles(page, ['Anzeige.txt', 'Chat.txt', 'Konto.txt']);
  await page.evaluate(() => window.eval(`(() => { const [a, b, c] = project.modules; connectCanvasNodes(a.id, b.id); connectCanvasNodes(b.id, c.id); setWorkView('report'); })()`));
  const paragraphs = page.locator('.investigation-paragraph');
  // The stored wording as shown and copied (numbers resolved).
  const stored = index => page.evaluate(index => { const entry = window.eval('InvestigationReport.buildOutline(project).entries')[index]; const record = window.eval('project.investigation.paragraphs')[entry.card.id];
    return record ? window.eval('InvestigationReport').paragraphState(entry, record).text : null; }, index);

  // 1. Typing during the request: the typed text stays, the proposal waits; "Einsetzen" puts it into the field only.
  const first = paragraphs.nth(0);
  const original = await first.locator('textarea').inputValue();
  await openParagraphEditor(first);
  await first.locator('[data-investigation-ai]').click();
  await expect.poll(waiting).toBe(1);
  await openParagraphEditor(first);
  await first.locator('textarea').fill(`${original} Eigene Ergänzung.`);
  await answer('KI-Fassung des ersten Absatzes.');
  await expect(first.locator('textarea')).toHaveValue(`${original} Eigene Ergänzung.`);
  await expect(first.locator('[data-investigation-ai-pending]')).toContainText('KI-Fassung des ersten Absatzes.');
  await first.locator('[data-investigation-ai-insert]').click();
  await expect(first.locator('textarea')).toHaveValue('KI-Fassung des ersten Absatzes.');
  await expect(first.locator('[data-investigation-ai-pending]')).toHaveCount(0);
  expect(await stored(0)).toBeNull();

  // 2. Accepting during the request: the accepted wording stays in the report and in the field.
  const second = paragraphs.nth(1);
  const proposal = await second.locator('textarea').inputValue();
  await openParagraphEditor(second);
  await second.locator('[data-investigation-ai]').click();
  await expect.poll(waiting).toBe(1);
  await second.locator('[data-investigation-accept]').click();
  expect(await stored(1)).toBe(proposal);
  await answer('KI-Fassung des zweiten Absatzes.');
  await expect(second.locator('[data-investigation-ai-pending]')).toContainText('KI-Fassung des zweiten Absatzes.');
  await expect(second.locator('textarea')).toHaveValue(proposal);
  expect(await stored(1)).toBe(proposal);
  await second.locator('[data-investigation-ai-dismiss]').click();
  await expect(second.locator('[data-investigation-ai-pending]')).toHaveCount(0);

  // 3. Unchanged since the request: the proposal is put into the field as before.
  const third = paragraphs.nth(2);
  await openParagraphEditor(third);
  await third.locator('[data-investigation-ai]').click();
  await expect.poll(waiting).toBe(1);
  await answer('KI-Fassung des dritten Absatzes.');
  await expect(third.locator('textarea')).toHaveValue('KI-Fassung des dritten Absatzes.');
  await expect(third.locator('[data-investigation-ai-pending]')).toHaveCount(0);
});

test('"Verlauf glätten": a paragraph edited during the run keeps its text, the others get their proposal', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.qaWaiting = [];
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'local_llm_generate') return new Promise(resolve => window.qaWaiting.push(resolve));
      if (command === 'save_case_asset') return `Belege/${args.assetId}-${args.fileName}`;
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  const answer = text => page.evaluate(text => window.qaWaiting.shift()(text), text);
  const waiting = () => page.evaluate(() => window.qaWaiting.length);
  await documentationCase(page);
  await dropFiles(page, ['Anzeige.txt', 'Chat.txt', 'Konto.txt']);
  await page.evaluate(() => window.eval(`(() => { const [a, b, c] = project.modules; connectCanvasNodes(a.id, b.id); connectCanvasNodes(b.id, c.id); setWorkView('report'); })()`));
  const paragraphs = page.locator('.investigation-paragraph');
  await page.locator('[data-investigation-flow]').click();
  // The second paragraph is being smoothed; the officer types into it meanwhile.
  await expect.poll(waiting).toBe(1);
  const typed = `${await paragraphs.nth(1).locator('textarea').inputValue()} Während des Glättens ergänzt.`;
  await openParagraphEditor(paragraphs.nth(1));
  await paragraphs.nth(1).locator('textarea').fill(typed);
  await answer('Geglättete Fassung zwei.');
  await expect.poll(waiting).toBe(1);
  await answer('Geglättete Fassung drei.');
  await expect(page.locator('[data-investigation-flow]')).toBeVisible();
  expect(await page.evaluate(() => window.eval('elements.toast.textContent'))).toContain('geglättete Absätze vorgeschlagen');
  await expect(paragraphs.nth(1).locator('textarea')).toHaveValue(typed);
  await expect(paragraphs.nth(1).locator('[data-investigation-ai-pending]')).toContainText('Geglättete Fassung zwei.');
  await expect(paragraphs.nth(2).locator('textarea')).toHaveValue('Geglättete Fassung drei.');
  expect(await page.evaluate(() => Object.keys(window.eval('project.investigation.paragraphs')).length)).toBe(0);
});

test('the dashboard mode picker has stable dimensions across focus and selections', async ({ page }) => {
  await page.goto('/');
  const select = page.locator('#caseModeFilter');
  await expect(select).toBeVisible();
  const width = await select.evaluate(node => node.getBoundingClientRect().width);
  await select.focus();
  for (const mode of ['documentationReport', 'osint', '']) {
    await select.selectOption(mode);
    expect(await select.evaluate(node => node.getBoundingClientRect().width)).toBe(width);
  }
  await select.blur();
  expect(await select.evaluate(node => node.getBoundingClientRect().width)).toBe(width);
});

test('the dashboard hides case-specific copy and documentation actions after leaving a case', async ({ page }) => {
  await documentationCase(page);
  await expect(page.locator('#printButton')).toBeHidden();
  await page.locator('#backToCasesButton').click();
  await expect(page.locator('#caseDashboard')).toBeVisible();
  await expect(page.locator('#printButton')).toBeHidden();
  await page.locator('.topbar-more summary').click();
  await expect(page.locator('#exportCaseFileButton')).toHaveCount(0);
  await page.locator('.topbar-more summary').click();
  await page.locator('[data-open-case]').first().click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  await expect(page.locator('#printButton')).toBeHidden();
  await page.evaluate(() => setWorkView('report'));
  await expect(page.locator('#printButton')).toBeHidden();
  await page.locator('#backToCasesButton').click();
  await expect(page.locator('#caseDashboard')).toBeVisible();
  await expect(page.locator('#printButton')).toBeHidden();
  await page.locator('.topbar-more summary').click();
  await expect(page.getByRole('button', { name:'Bericht ausblenden', exact:true })).toHaveCount(0);
});

test('empty documentation case: "Alles anzeigen" keeps the camera finite; Canvas-Mitte and zoom keep the start point centred', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.locator('#dashboardNewCaseButton').click();
  const dialog = page.locator('.case-mode-dialog');
  await dialog.getByText('Dokumentation', { exact: true }).click();
  await dialog.locator('[data-case-mode-create]').click();
  await page.getByText('Falldaten speichern', { exact: false }).click();
  await expect(page.locator('.doc-start-point')).toBeVisible();
  const state = () => page.evaluate(() => window.eval(`(() => { const c = document.querySelector('.doc-start-point').getBoundingClientRect(); const v = elements.graphViewport.getBoundingClientRect();
    return { dx: Math.round(c.x + c.width / 2 - v.x - v.width / 2), dy: Math.round(c.y + c.height / 2 - v.y - v.height / 2), finite: [canvasViewportOffset.x, canvasViewportOffset.y, canvasZoom].every(Number.isFinite) }; })()`));
  // Before the fix the empty node list produced a NaN centre and poisoned the camera offset.
  await page.locator('#fitCanvasButton, button:has-text("Alles anzeigen")').first().click();
  await page.waitForTimeout(400);
  expect((await state()).finite).toBe(true);
  for (const zoom of [2.5, 0.4]) {
    await page.evaluate(z => window.eval(`setCanvasZoom(${z}); goToCanvasOrigin()`), zoom);
    const after = await state();
    expect(after.finite).toBe(true);
    expect(Math.abs(after.dx)).toBeLessThan(3);
    expect(Math.abs(after.dy)).toBeLessThan(3);
  }
});

test('the report preview keeps the keyboard inside: Tab and Shift+Tab never reach the canvas or the hidden header', async ({ page }) => {
  // Passes in about a second alone; late in long WebKit runs the browser slows down (see CURRENT_STATE).
  test.slow();
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  // A small OSINT case: the large example's 40 images made this test slow under load.
  await page.evaluate(async () => { await window.createNewProject('osint'); window.eval('finishCaseOnboarding()'); });
  await page.locator('#printButton').click();
  await expect(page.locator('#previewOverlay')).toBeVisible();
  const inside = () => page.evaluate(() => document.querySelector('#previewOverlay').contains(document.activeElement) || document.activeElement === document.body);
  for (const key of [...Array(4).fill('Shift+Tab'), ...Array(14).fill('Tab')]) {
    await page.keyboard.press(key);
    expect(await inside(), key).toBe(true);
  }
  expect(await page.evaluate(() => document.querySelector('.app-shell').inert)).toBe(true);
  // Escape leaves a field or panel, never the document. The way back is "Zum Canvas".
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('#previewOverlay')).toBeVisible();
  await page.locator('#closePreviewButton').click();
  await expect(page.locator('#previewOverlay')).toBeHidden();
  expect(await page.evaluate(() => document.querySelector('.app-shell').inert)).toBe(false);
});

test('a report without any accepted paragraph is not copied or saved empty; the hint says what is missing', async ({ page }) => {
  await documentationCase(page);
  await dropFiles(page, ['Anzeige.txt', 'Chat.txt']);
  await page.evaluate(() => window.eval(`(() => { const [a, b] = project.modules; connectCanvasNodes(a.id, b.id); setWorkView('report'); })()`));
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.locator('[data-investigation-export]').click();
  await expect(page.locator('#toast')).toContainText('Noch kein Absatz im Bericht – 2 Absätze warten auf „Übernehmen“');
  await page.locator('[data-investigation-pdf]').click();
  await page.waitForTimeout(300);
  expect(downloads).toBe(0);
  // One accepted paragraph is enough.
  await page.locator('.investigation-paragraph').first().locator('[data-investigation-accept]').click();
  const download = page.waitForEvent('download');
  page.once('dialog', async dialog => {
    expect(dialog.message()).toMatch(/offene[r]? Abs[aä]tz[e]? fehl.*Textdatei/u);
    await dialog.accept();
  });
  await page.locator('[data-investigation-export]').click();
  expect((await download).suggestedFilename()).toMatch(/^Recherchebericht_.*\.txt$/u);
});

test('a long summary that the computer cannot run in the larger window is retried once with the former amount and marked as partial', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.qaPrompts = [];
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'local_llm_generate') {
        window.qaPrompts.push(args.userPrompt.length);
        if (args.userPrompt.length > 20000) throw new Error(window.qaFirstError || 'Das lokale Sprachmodell konnte keinen Text erzeugen. Bitte Modelldatei und verfügbaren Arbeitsspeicher prüfen.');
        return 'Ausgangspunkt war die Anzeige (Anlage 1).';
      }
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  await documentationCase(page);
  await page.evaluate(() => window.eval(`(() => {
    for (let i = 0; i < 70; i++) project.modules.push(normalizeProject({ version: 6, modules: [{ id: 'g' + i, type: 'docCard', values: { title: 'Schritt ' + (i + 1), derivedFromId: i ? 'g' + (i - 1) : '', cardNote: 'Synthetische Auswertung eines Chatverlaufs mit mehreren Angaben zur Zahlung. '.repeat(7) } }] }).modules[0]);
    setWorkView('report');
    const outline = InvestigationReport.buildOutline(project);
    for (const entry of outline.entries) project.investigation.paragraphs[entry.card.id] = InvestigationReport.acceptedRecord(entry, InvestigationReport.proposeParagraph(entry, outline));
    renderInvestigationReport();
  })()`));
  await page.locator('[data-investigation-summary]').click();
  await expect(page.locator('#toast')).toContainText('Der lange Auftrag ließ sich nicht ausführen');
  // A lasting, plain-language hint at the proposal: what is missing, why, and what helps.
  const partial = page.locator('[data-investigation-summary-partial]');
  await expect(partial).toContainText(/Zusammenfassung unvollständig: \d+ von 70 übernommenen Absätzen/u);
  await expect(partial).toContainText('häufige Ursache ist zu wenig freier Arbeitsspeicher');
  await expect(partial).toContainText(/Nicht berücksichtigt: Absatz \d+–70/u);
  await expect(partial).toContainText('kleineres Sprachmodell');
  const prompts = await page.evaluate(() => window.qaPrompts);
  expect(prompts.length).toBe(2);
  expect(prompts[0]).toBeGreaterThan(20000);
  expect(prompts[1]).toBeLessThan(20000);
});

test('summary edge cases: too long a first paragraph sends nothing; gaps name the real numbers; a timeout is not called a memory problem; a cancel is not retried', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.qaPrompts = [];
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'local_llm_generate') {
        window.qaPrompts.push(args.userPrompt.length);
        if (args.userPrompt.length > 20000 && window.qaFirstError) throw new Error(window.qaFirstError);
        return 'Ausgangspunkt war die Anzeige.';
      }
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  await documentationCase(page);
  const build = (count, longFirst, skipEvery) => page.evaluate(({ count, longFirst, skipEvery }) => window.eval(`(() => {
    project.modules = project.modules.filter(m => m.type !== 'docCard');
    for (let i = 0; i < ${count}; i++) project.modules.push(normalizeProject({ version: 6, modules: [{ id: 'z' + i, type: 'docCard', values: { title: 'Schritt ' + (i + 1), derivedFromId: i ? 'z' + (i - 1) : '',
      cardNote: (i === 0 && ${longFirst} ? 'Sehr langer synthetischer Vermerk. '.repeat(1300) : 'Synthetische Auswertung eines Chatverlaufs mit mehreren Angaben zur Zahlung. '.repeat(7)) } }] }).modules[0]);
    setWorkView('report');
    project.investigation.paragraphs = {};
    const outline = InvestigationReport.buildOutline(project);
    outline.entries.forEach((entry, index) => { if (!${skipEvery} || index % ${skipEvery || 1} !== 0) project.investigation.paragraphs[entry.card.id] = InvestigationReport.acceptedRecord(entry, InvestigationReport.proposeParagraph(entry, outline)); });
    investigationSummary = null; renderInvestigationReport();
  })()`), { count, longFirst, skipEvery });
  // 1. The first accepted paragraph alone is too long: no request, a clear message.
  await build(2, true, 0);
  await page.locator('[data-investigation-summary]').click();
  await expect(page.locator('#toast')).toContainText(/Absatz 1 ist mit [\d.]+ Zeichen länger, als die KI auf einmal lesen kann/u);
  expect(await page.evaluate(() => window.qaPrompts.length)).toBe(0);
  await expect(page.locator('[data-investigation-summary-insert]')).toHaveCount(0);
  // 2. Gaps (paragraph 1 and every ninth open): counts and the real left-out numbers.
  await build(130, false, 9);
  await page.locator('[data-investigation-summary]').click();
  const partial = page.locator('[data-investigation-summary-partial]');
  await expect(partial).toContainText(/Zusammenfassung unvollständig: \d+ von 115 übernommenen Absätzen/u);
  const left = await page.evaluate(() => window.eval('investigationSummary.omitted'));
  expect(left.every(number => Number(number) % 9 !== 1)).toBe(true);
  await expect(partial).toContainText(`Nicht berücksichtigt: Absatz ${await page.evaluate(list => window.eval('InvestigationReport.numberRanges')(list), left)}`);
  // 3. A timeout: retried with the smaller amount, explained without claiming a memory problem.
  await page.locator('[data-investigation-summary-dismiss]').click();
  await page.evaluate(() => { window.qaFirstError = 'Die lokale Textgenerierung wurde wegen Zeitüberschreitung oder eines Prozessfehlers beendet.'; window.qaPrompts = []; });
  await page.locator('[data-investigation-summary]').click();
  await expect(partial).toContainText('dauerte auf diesem Rechner zu lange');
  await expect(partial).not.toContainText('Arbeitsspeicher');
  expect(await page.evaluate(() => window.qaPrompts.length)).toBe(2);
  // 4. A cancel is not retried.
  await page.locator('[data-investigation-summary-dismiss]').click();
  await page.evaluate(() => { window.qaFirstError = 'Lokale Textgenerierung abgebrochen. Vorhandene Texte bleiben erhalten.'; window.qaPrompts = []; });
  await page.locator('[data-investigation-summary]').click();
  await expect(page.locator('#toast')).toContainText('abgebrochen');
  expect(await page.evaluate(() => window.qaPrompts.length)).toBe(1);
  await expect(partial).toHaveCount(0);
});

// Restored with the synthetic fixtures (scripts/e2e/synthetic-*-fixture.mjs).
test('documentation report focuses the selected card and both of its Canvas sources', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await page.locator('[data-work-view="report"]').click();
  const context = page.locator('#reportContext');
  const activeNode = context.locator('.report-context-node.is-current');
  const canvasBefore = await page.evaluate(() => window.eval('JSON.stringify(project.canvas)'));
  await expect(activeNode).toHaveAttribute('data-report-context-node', 'syn-dok-anzeige');
  const bank = page.locator('[data-investigation-card="syn-dok-bank"]');
  const selectBank = bank.getByRole('button', { name: /Bankauskunft/ });
  await selectBank.focus();
  await page.keyboard.press('Enter');
  await expect(selectBank).toHaveAttribute('aria-pressed', 'true');
  await expect(activeNode).toHaveAttribute('data-report-context-node', 'syn-dok-bank');
  const sources = await context.locator('[data-report-context-target="syn-dok-bank"]').evaluateAll(edges => edges.map(edge => edge.dataset.reportContextSource).sort());
  expect(sources).toEqual(['syn-dok-chat', 'syn-dok-konto']);
  const viewport = page.locator('#reportContextViewport');
  const zoomIn = context.getByRole('button', { name: 'Canvas-Ausschnitt vergrößern' });
  const fit = context.getByRole('button', { name: 'Einpassen' });
  const fittedWidth = (await activeNode.boundingBox()).width;
  await expect(fit).toBeDisabled();
  await zoomIn.click();
  expect((await activeNode.boundingBox()).width).toBeGreaterThan(fittedWidth * 1.25);
  await viewport.evaluate(element => element.scrollTo(0, 0));
  const reportScroll = await page.locator('#reportCanvas').evaluate(element => element.scrollTop);
  await viewport.hover();
  await page.mouse.wheel(120, 0);
  await expect.poll(() => viewport.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => viewport.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  expect(await page.locator('#reportCanvas').evaluate(element => element.scrollTop)).toBe(reportScroll);
  const toggle = page.locator('#toggleReportContext');
  await toggle.click();
  await expect(context.locator('svg')).toBeHidden();
  await toggle.click();
  await expect(activeNode).toBeVisible();
  await expect(activeNode).toHaveAttribute('data-report-context-node', 'syn-dok-bank');
  await expect(fit).toBeEnabled();
  await fit.click();
  await expect(fit).toBeDisabled();
  expect(await viewport.evaluate(element => [element.scrollLeft, element.scrollTop])).toEqual([0, 0]);
  await page.setViewportSize({ width: 880, height: 790 });
  const narrowReport = await page.locator('#reportCanvas').boundingBox();
  const narrowContext = await context.boundingBox();
  expect(narrowReport.y).toBeGreaterThan(narrowContext.y + narrowContext.height);
  expect(narrowReport.y + narrowReport.height).toBeLessThanOrEqual(790);
  await expect(context.locator('.report-context-connections')).toContainText('Kontoauszug der Anzeigenden → Bankauskunft');
  expect(await page.evaluate(() => window.eval('JSON.stringify(project.canvas)'))).toBe(canvasBefore);
});


test('OSINT report puts details in place of the Canvas context and restores selection', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticOsint(page);
  await page.locator('[data-work-view="report"]').click();
  const report = page.locator('#previewContent');
  await sectionTool(page,await report.locator('[data-live-id]').nth(1).getAttribute('data-live-id'),'Canvas-Ausschnitt');
  const context = page.locator('#reportContext');
  await expect(context).toBeVisible();
  expect((await report.boundingBox()).x + (await report.boundingBox()).width).toBeLessThan((await context.boundingBox()).x);
  const card = report.locator('[data-live-id]').nth(1);
  const id = await card.getAttribute('data-live-id');
  await expect(card).toHaveClass(/document-current/);
  await expect(context.locator('.is-current')).toHaveAttribute('data-report-context-node', id);
  await expect(context).toBeVisible();
  await sectionTool(page,id,'Details öffnen');
  await expect(context).toBeHidden();
  await expect(page.locator('#inspector')).toBeVisible();
  await page.locator('#liveReportTools .phrase-tabs').getByText('Canvas-Ausschnitt').click();
  await expect(context).toBeVisible();
  await expect(context.locator('.is-current')).toHaveAttribute('data-report-context-node', id);
  await expect(card).toHaveClass(/document-current/);
});


test('report toolbar opens the details of the selected documentation paragraph', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await page.locator('[data-work-view="report"]').click();
  const witness = page.locator('[data-investigation-card="syn-dok-zeugin"]');
  await witness.locator('[data-focus-report-context]').click();
  const details = page.locator('#toggleInspectorPanelButton');
  await details.click();
  await expect(page.locator('#inspector [data-field="title"]')).toHaveValue('Vernehmung Zeugin');
  await expect(page.locator('#reportContext')).toBeHidden();
  await details.click();
  await expect(page.locator('#reportContext .is-current')).toHaveAttribute('data-report-context-node', 'syn-dok-zeugin');
});


test('documentation report fields stay within the column when resized', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await page.locator('[data-work-view="report"]').click();
  await page.locator('#toggleReportContext').click();
  const field = page.getByRole('textbox', { name: 'Ergebnisse' });
  await field.fill('Synthetisches Ergebnis.');
  await expect(field).toHaveCSS('resize', 'vertical');
  const layout = await field.evaluate(element => {
    element.style.width = '2400px';
    element.style.height = '280px';
    const report = document.querySelector('#reportCanvas');
    return {
      widthFits: element.getBoundingClientRect().right <= report.getBoundingClientRect().right,
      scrollFits: report.scrollWidth <= report.clientWidth,
      height: element.getBoundingClientRect().height,
    };
  });
  expect(layout).toEqual({ widthFits: true, scrollFits: true, height: 280 });
  await expect(field).toHaveValue('Synthetisches Ergebnis.');
});


test('workbook preview displays spreadsheet cells and original in both evidence entry points', async ({ page }) => {
  await page.addInitScript(() => {
    const files = new Map();
    window.__TAURI__ = {
      dialog: { save: async ({ defaultPath }) => `/synthetic/${defaultPath}` },
      core: { invoke: async (command, args) => {
        if (command === 'load_case_projects') return [];
        if (command === 'desktop_storage_generation') return '1';
        if (command === 'save_case_asset') {
          const path = `Belege/${args.assetId}-${args.fileName}`;
          files.set(path, args.dataUrl);
          return path;
        }
        if (command === 'read_case_asset') return files.get(args.relativePath);
        if (command === 'extract_case_asset_text') return JSON.stringify(args.fileName.endsWith('.xlsx')
          ? { status: 'ok', kind: 'spreadsheet', parts: [
            { label: 'Blatt Zahlung', text: '\tBetrag\nÜberweisung\t1250' },
            { label: 'Blatt Abgleich', text: 'Merkmal\tWert\nKontoende\t0815' },
          ] }
          : { status: 'empty', parts: [] });
        if (command === 'save_export_to_path') {
          window.savedPreviewOriginal = [args.filePath, args.base64Data];
          return args.filePath;
        }
        return null;
      } },
    };
  });
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  const node = page.locator('[data-graph-node="syn-dok-konto"]');
  await node.getByRole('button', { name: 'Nächster Beleg' }).click();
  await node.getByRole('button', { name: 'Im Canvas öffnen' }).click();
  await expect(node.getByRole('cell', { name: '1250' })).toBeVisible();
  await expect(node.locator('table tr').first().locator('td').first()).toBeEmpty();
  await node.getByLabel('Abschnitt').selectOption('1');
  await expect(node.getByRole('cell', { name: '0815' })).toBeVisible();
  await page.locator('[data-work-view="report"]').click();
  const paragraph = page.locator('[data-investigation-card="syn-dok-konto"]');
  await paragraph.locator('[data-investigation-open] summary').click();
  await paragraph.getByRole('button', { name: 'Zahlungsabgleich.xlsx' }).click();
  const preview = page.getByRole('dialog', { name: 'Zahlungsabgleich.xlsx' });
  const amount = preview.getByRole('cell', { name: '1250' });
  await expect(amount).toBeVisible();
  const baseSize = await amount.evaluate(cell => parseFloat(getComputedStyle(cell).fontSize));
  await preview.getByRole('button', { name:'Vorschau vergrößern' }).click();
  await expect(preview.getByText('125 %', { exact:true })).toBeVisible();
  expect(await amount.evaluate(cell => parseFloat(getComputedStyle(cell).fontSize))).toBeGreaterThan(baseSize);
  await preview.getByLabel('Abschnitt').selectOption('1');
  await expect(preview.getByRole('cell', { name: '0815' })).toBeVisible();
  await expect(preview.getByText('125 %', { exact:true })).toBeVisible();
  await preview.getByRole('button', { name:'Einpassen' }).click();
  await expect(preview.getByText('100 %', { exact:true })).toBeVisible();
  await preview.getByRole('button', { name: 'Original speichern' }).click();
  await expect.poll(() => page.evaluate(() => window.savedPreviewOriginal?.[0])).toBe('/synthetic/Zahlungsabgleich.xlsx');
  const original = await (await page.request.get('/scripts/e2e/fixtures/zahlungsabgleich.xlsx')).body();
  expect(await page.evaluate(() => window.savedPreviewOriginal[1])).toBe(original.toString('base64'));
});


test('documentation example case: six cards, red thread, two sources to one step, no case root, centered on the first card', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await expect(page.locator('#activeCaseMode')).toHaveText('Dokumentation');
  await expect(page.locator('[data-graph-node]')).toHaveCount(6);
  await expect(page.locator('[data-graph-node="case-information-root"]')).toHaveCount(0);
  await expect(page.locator('#caseExplorerTree')).not.toContainText('Informationsgrundlage');
  await expect(page.locator('[data-canvas-start]').first()).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.eval('project.modules.flatMap(cardAssets).filter(a => a.content?.status === "ok").length'))).toBe(5);
  // Centered on the first card of the red thread (the complaint).
  await expect.poll(() => page.evaluate(() => {
    const viewport = document.querySelector('#graphViewport').getBoundingClientRect(), node = document.querySelector('[data-graph-node="syn-dok-anzeige"]').getBoundingClientRect();
    return Math.abs((node.left + node.right) / 2 - (viewport.left + viewport.right) / 2) < 40 && Math.abs((node.top + node.bottom) / 2 - (viewport.top + viewport.bottom) / 2) < 40;
  })).toBe(true);
  const outline = await page.evaluate(() => window.eval('InvestigationReport.buildOutline(project).entries.map(e => [e.number, e.card.id, e.predecessors.map(c => c.id), e.crossRefs.map(c => c.id)])'));
  expect(outline[0]).toEqual(['1', 'syn-dok-anzeige', [], []]);
  // The bank enquiry follows both of its sources and names them; nothing is told as a jump back.
  expect(outline.map(entry => entry[1])).toEqual(['syn-dok-anzeige', 'syn-dok-chat', 'syn-dok-zeugin', 'syn-dok-konto', 'syn-dok-bank', 'syn-dok-vermerk']);
  expect(outline.find(entry => entry[1] === 'syn-dok-bank')[2]).toEqual(['syn-dok-chat', 'syn-dok-konto']);
  expect(outline.every(entry => !entry[3].length)).toBe(true);
  await page.locator('[data-work-view="report"]').click();
  await expect(page.locator('.investigation-paragraph').first()).toHaveAttribute('data-status', 'accepted');
  await expect(page.locator('.investigation-paragraph')).toHaveCount(6);
  await expect(page.locator('.investigation-paragraph').nth(4)).toContainText('„Chatverlauf Kleinanzeigen“');
  await expect(page.locator('.investigation-paragraph').nth(4)).toContainText('„Kontoauszug der Anzeigenden“');
  await expect(page.locator('.investigation-report')).not.toContainText('führte zurück');
  // Every proposal of the example passes the rule check.
  expect(await page.locator('.investigation-paragraph .investigation-issues').count()).toBe(0);
});


test('Fahrrad example: a summary that cites the bank enquiry\'s attachment for the register result is flagged', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.__TAURI__ = { core: { invoke: async (command) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'local_llm_generate') return window.qaSummary;
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await page.locator('[data-work-view="report"]').click();
  // Accept all six rule paragraphs.
  await page.evaluate(() => window.eval(`(() => { const outline = InvestigationReport.buildOutline(project);
    for (const entry of outline.entries) project.investigation.paragraphs[entry.card.id] = InvestigationReport.acceptedRecord(entry, InvestigationReport.proposeParagraph(entry, outline));
    renderInvestigationReport(); })()`));
  const bank = await page.evaluate(() => window.eval('InvestigationReport.buildOutline(project).attachments.find(item => item.cardId === "syn-dok-bank").number'));
  const summary = page.locator('.investigation-bullets');
  await page.evaluate(bank => { window.qaSummary = `Kontoinhaber des Kontos mit der Endung 0815 ist laut Bankauskunft Jonas Testlauf (Anlage ${bank}). Die Abfrage zu Jonas Testlauf im Melderegister ergab die Anschrift Hafenweg 1 in Musterstadt (Anlage ${bank}).`; }, bank);
  await page.locator('[data-investigation-summary]').click();
  await expect(summary.locator('.investigation-issues')).toContainText('Fundstelle prüfen');
  await expect(summary.locator('.investigation-issues')).toContainText('Melderegister');
  await summary.locator('[data-investigation-summary-dismiss]').click();
  // Each statement with its own source passes.
  await page.evaluate(bank => { window.qaSummary = `Kontoinhaber des Kontos mit der Endung 0815 ist laut Bankauskunft Jonas Testlauf (Anlage ${bank}). Die Abfrage zu Jonas Testlauf im Melderegister ergab die Anschrift Hafenweg 1 in Musterstadt.`; }, bank);
  await page.locator('[data-investigation-summary]').click();
  await expect(summary).toContainText('Hafenweg 1');
  await expect(summary).not.toContainText('Fundstelle prüfen');
});


test('Quellenrolle: a sentence start goes into the note; a model text that drops the witness as source is flagged', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.__TAURI__ = { core: { invoke: async (command) => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'local_llm_generate') return window.qaAnswer;
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await expect(page.locator('[data-graph-node]')).toHaveCount(6);
  // Sentence starts under the note of the witness card, by kind of step and person.
  await page.evaluate(() => window.openModuleDetails('syn-dok-zeugin', 'data'));
  const starters = page.locator('#inspector .card-note-starters');
  await expect(starters).toContainText('Mira Musterfeld gab an, …');
  await expect(starters).toContainText('Die Zeugin gab an, …');
  const note = page.locator('#inspector [data-doc-note]');
  await note.evaluate(node => { node.innerHTML = '<p><br></p>'; node.dispatchEvent(new Event('input', { bubbles: true })); });
  await starters.locator('[data-note-starter="Die Zeugin gab an, "]').click();
  await expect(note).toHaveText('Die Zeugin gab an, ');
  await page.keyboard.type('das Telefonat mitgehört zu haben');
  expect(await page.evaluate(() => window.eval('project.modules.find(m => m.id === "syn-dok-zeugin").values.cardNote'))).toBe('Die Zeugin gab an, das Telefonat mitgehört zu haben');
  // The model turns the witness statement into a fact: hint at the paragraph.
  await page.locator('[data-work-view="report"]').click();
  const witness = page.locator('.investigation-paragraph[data-investigation-card="syn-dok-zeugin"]');
  await page.evaluate(() => { window.qaAnswer = 'Mira Musterfeld wurde am 20.03.2026 vernommen. Sie hörte das Telefonat mit.'; });
  await openParagraphEditor(witness);
  await witness.locator('[data-investigation-ai]').click();
  await expect(witness.locator('.investigation-issues')).toContainText('Angabe als Tatsache dargestellt');
  // The same with the source kept: no such hint.
  await page.evaluate(() => { window.qaAnswer = 'Mira Musterfeld wurde am 20.03.2026 vernommen. Der Zeugin zufolge hörte sie das Telefonat mit.'; });
  await openParagraphEditor(witness);
  await witness.locator('[data-investigation-reset]').click();
  await openParagraphEditor(witness);
  await witness.locator('[data-investigation-ai]').click();
  await expect(witness.locator('textarea')).toHaveValue(/Der Zeugin zufolge/u);
  await expect(witness).not.toContainText('Angabe als Tatsache dargestellt');
});


test('documentation report reads as text, opens evidence in place and exports the accepted report to PDF', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await expect(page.locator('[data-graph-node]')).toHaveCount(6);
  await page.locator('[data-work-view="report"]').click();
  const first = page.locator('.investigation-paragraph').first();
  await expect(first.locator('[data-investigation-reading]')).toContainText('Ausgangspunkt');
  await expect(first.locator('textarea')).toBeHidden();
  await first.locator('[data-investigation-open] summary').click();
  const pdfEvidence = first.getByRole('button', { name: 'Anzeige_2026-03-03.pdf' });
  await expect(pdfEvidence).toBeVisible();
  await first.getByRole('button', { name: 'Anzeige_2026-03-03.txt' }).click();
  await expect(page.locator('#mediaPreviewContent')).toContainText('Anzeigende');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.eval('workView'))).toBe('report');
  await expect(page.locator('.investigation-report')).toContainText('Zahlungsabgleich.xlsx');
  await expect(page.locator('.investigation-report')).toContainText('Handyauswertung_Nachrichtenauszug.json');
  page.on('dialog', dialog => dialog.accept());
  const download = page.waitForEvent('download');
  await page.locator('[data-investigation-pdf]').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Recherchebericht_.*\.pdf$/u);
  const stream = await file.createReadStream();
  const buffers = [];
  for await (const chunk of stream) buffers.push(chunk);
  expect(Buffer.concat(buffers).subarray(0, 5).toString()).toBe('%PDF-');
});


test('wheel over an inline text preview moves the canvas on axes the preview cannot scroll', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await expect.poll(() => page.evaluate(() => project.modules.flatMap(cardAssets).filter(asset => asset.content && asset.content.status !== "pending").length)).toBe(8);
  const card = page.locator('[data-graph-node="syn-dok-anzeige"]');
  await card.locator('[data-toggle-document-preview]').click();
  const inline = card.locator('.graph-inline-text');
  await expect(inline).toBeVisible();
  await expect(inline).toContainText('Anzeige vom 03.03.2026');
  const result = await inline.evaluate(node => {
    const viewport = document.querySelector('#graphViewport');
    viewport.scrollLeft = 900;
    viewport.scrollTop = 900;
    const x = viewport.scrollLeft, y = viewport.scrollTop;
    node.dispatchEvent(new WheelEvent('wheel', { deltaX: 90, deltaY: 100, bubbles: true, cancelable: true }));
    flushCanvasPan();
    const canvasOnly = [viewport.scrollLeft - x, viewport.scrollTop - y];

    // Keep one axis scrollable in the preview. The other still belongs to the canvas.
    node.textContent = Array(100).fill("Kurze Zeile").join("\n");
    node.style.maxHeight = '100px';
    node.style.flexShrink = '0';
    node.scrollTop = 0;
    const before = [viewport.scrollLeft, viewport.scrollTop];
    node.dispatchEvent(new WheelEvent('wheel', { deltaX: 90, deltaY: 100, bubbles: true, cancelable: true }));
    flushCanvasPan();
    return { canvasOnly, split: [viewport.scrollLeft - before[0], viewport.scrollTop - before[1], node.scrollTop] };
  });
  expect(result.canvasOnly[0]).toBeGreaterThan(0);
  expect(result.canvasOnly[1]).toBeGreaterThan(0);
  expect(result.split[0]).toBeGreaterThan(0);
  expect(result.split[1]).toBe(0);
  expect(result.split[2]).toBe(100);
});


test('the second paragraph distinguishes an unchanged AI answer from a visible new proposal', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.__TAURI__ = { core: { invoke: async command => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'local_llm_generate') return window.qaAnswer;
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await expect(page.locator('[data-graph-node]')).toHaveCount(6);
  await page.locator('[data-work-view="report"]').click();
  const second = page.locator('.investigation-paragraph').nth(1);
  await openParagraphEditor(second);
  const original = await second.locator('textarea').inputValue();
  await page.evaluate(text => { window.qaAnswer = text; }, original);
  await second.locator('[data-investigation-ai]').click();
  await expect(second.locator('[data-investigation-ai-notice]')).toContainText('denselben Absatz zurückgegeben');
  await expect(second.locator('.investigation-status')).toHaveText('Regelentwurf');
  // Not yet in the report: the rule draft waits as "Vorschlag", unchanged.
  await expect(second.locator('[data-investigation-in-report]')).toContainText('Noch nicht im Bericht');
  await expect(second.locator('[data-investigation-draft]')).toHaveText(original);
  await page.evaluate(text => { window.qaAnswer = 'Gesicherter Chat. ' + text; }, original);
  await second.locator('[data-investigation-ai]').click();
  await expect(second.locator('.investigation-status')).toHaveText('Neuer KI-Vorschlag zur Prüfung');
  // The model text waits as new version with its added words marked against the rule draft.
  await expect(second.locator('[data-investigation-new-version]')).toContainText('Neue Fassung · KI');
  await expect(second.locator('[data-investigation-draft]')).toContainText('Gesicherter Chat.');
  await expect(second.locator('[data-investigation-draft] ins')).toContainText(['Gesicherter']);
  await expect(second.locator('[data-investigation-ai-notice]')).toHaveCount(0);
});


test('report Canvas excerpt zooms around the middle of the visible area, not towards the selected card', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticOsint(page);
  await page.locator('[data-work-view="report"]').click();
  await sectionTool(page,'syn-offer','Canvas-Ausschnitt');
  const viewport = page.locator('#reportContextViewport');
  await expect(viewport.locator('svg')).toBeVisible();
  const centre = () => viewport.evaluate(element => { const r = element.querySelector('svg').getBoundingClientRect(), v = element.getBoundingClientRect();
    return [((v.left + v.width / 2) - r.left) / r.width, ((v.top + v.height / 2) - r.top) / r.height]; });
  const [startX, startY] = await centre();
  for (const name of ['Canvas-Ausschnitt vergrößern', 'Canvas-Ausschnitt vergrößern', 'Canvas-Ausschnitt verkleinern']) {
    await page.getByRole('button', { name }).click();
    const [x, y] = await centre();
    expect(Math.abs(x - startX)).toBeLessThan(0.01);
    expect(Math.abs(y - startY)).toBeLessThan(0.01);
  }
});


test('a model rewrite that drops a reservation of its draft is marked "KI-Vorschlag unvollständig" with the quoted sentence', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.__TAURI__ = { core: { invoke: async command => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'local_llm_generate') return window.qaAnswer;
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await page.locator('[data-work-view="report"]').click();
  // Melderegister: "weitere Treffer ergaben sich nicht" is the limit of the result.
  const last = page.locator('[data-investigation-card="syn-dok-vermerk"]');
  await openParagraphEditor(last);
  const original = await last.locator('textarea').inputValue();
  expect(original).toContain('weitere Treffer ergaben sich nicht');
  await page.evaluate(text => { window.qaAnswer = text.replace('; weitere Treffer ergaben sich nicht', ''); }, original);
  await last.locator('[data-investigation-ai]').click();
  await expect(last.locator('[data-investigation-ai-status]')).toHaveText('KI-Vorschlag unvollständig');
  await expect(last.locator('.investigation-issues')).toContainText('Vorbehalt fehlt im Vorschlag');
  await expect(last.locator('.investigation-issues')).toContainText('weitere Treffer ergaben sich nicht');
  // Kept reservation: the same rewrite with the limit is a plain new proposal.
  await page.evaluate(text => { window.qaAnswer = text.replace('Die Abfrage zu', 'Die Melderegisterabfrage zu'); }, original);
  await last.locator('[data-investigation-ai]').click();
  await expect(last.locator('[data-investigation-ai-status]')).toHaveText('Neuer KI-Vorschlag zur Prüfung');
  await expect(last.locator('.investigation-issues li', { hasText: 'Vorbehalt fehlt' })).toHaveCount(0);
});


test('hints link to their paragraph and evidence; a summary with open hints says so on its insert button', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.__TAURI__ = { core: { invoke: async command => {
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: true, model: { path: '/synthetic/qa.gguf', fileName: 'qa.gguf' }, status: 'ready' });
      if (command === 'local_llm_generate') return window.qaAnswer;
      if (command === 'load_case_projects') return [];
      if (command === 'desktop_storage_generation') return '';
      return null;
    } } };
  });
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await page.locator('[data-work-view="report"]').click();
  // Paragraph: a rewrite without its Fundstelle links "Anlage 1" to the evidence.
  const first = page.locator('[data-investigation-card="syn-dok-anzeige"]');
  await openParagraphEditor(first);
  const original = await first.locator('textarea').inputValue();
  await page.evaluate(text => { window.qaAnswer = text.replace(' (Anlage 1)', ''); }, original);
  await first.locator('[data-investigation-ai]').click();
  const evidence = first.locator('.investigation-issues [data-investigation-evidence="syn-dok-anzeige"]');
  await expect(evidence).toHaveText('1');
  await evidence.click();
  await expect(page.locator('#mediaPreviewOverlay')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#mediaPreviewOverlay')).toBeHidden();
  await first.locator('[data-investigation-reset]').click();
  // Accept every rule paragraph (a second click confirms one with hints).
  for (const article of await page.locator('.investigation-paragraph').all()) {
    for (let attempt = 0; attempt < 2 && await article.locator('[data-investigation-accept]').count(); attempt++) await article.locator('[data-investigation-accept]').click();
  }
  // Summary: cites Anlage 1 but drops "nicht erhalten".
  await page.evaluate(() => { window.qaAnswer = 'Ausgangspunkt war die Anzeige (Anlage 1). Die Geschädigte zeigte an, ein Fahrrad über eine Kleinanzeige bezahlt zu haben.'; });
  await page.locator('[data-investigation-summary]').click();
  await expect(page.locator('[data-investigation-summary-status]')).toContainText('KI-Vorschlag unvollständig');
  await expect(page.locator('[data-investigation-summary-insert]')).toHaveText(/^Trotz \d+ Hinweise?n? einfügen$/u);
  const jump = page.locator('.investigation-bullets .investigation-issues [data-investigation-goto="syn-dok-anzeige"]').first();
  await jump.click();
  await expect(first).toHaveClass(/investigation-flash/u);
  expect(await page.evaluate(() => window.eval('project.investigation.results'))).toBe('');
});


test('documentation paragraph: "Im Bericht" stays on top, a new version is marked; reset works right after typing; an empty field cannot be accepted', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await page.locator('[data-work-view="report"]').click();
  const first = page.locator('[data-investigation-card="syn-dok-anzeige"]');
  await openParagraphEditor(first);
  const accepted = await first.locator('[data-investigation-reading]').innerText();
  await expect(first.locator('[data-investigation-new-version]')).toHaveCount(0);
  // Typing: the report text stays, a marked new version appears with Übernehmen/Verwerfen.
  await first.locator('textarea').fill(`${accepted} Eigener Zusatz.`);
  await first.locator('textarea').blur();
  await expect(first.locator('[data-investigation-reading]')).toHaveText(accepted);
  await expect(first.locator('[data-investigation-new-version]')).toContainText('Neue Fassung · eigene Änderung');
  await expect(first.locator('[data-investigation-draft] ins')).toHaveText(['Eigener Zusatz.']);
  await first.locator('[data-investigation-discard]').click();
  await expect(first.locator('[data-investigation-new-version]')).toHaveCount(0);
  await expect(first.locator('textarea')).toHaveValue(accepted);
  // Bug: the first click after typing used to vanish in the re-render.
  await first.locator('textarea').fill('');
  await first.locator('[data-investigation-reset]').click();
  await expect(first.locator('textarea')).toHaveValue(accepted);
  // An empty field cannot be accepted and says how to refill it.
  await first.locator('textarea').fill('');
  await first.locator('textarea').blur();
  await expect(first.locator('[data-investigation-accept]')).toBeDisabled();
  await expect(first.locator('[data-investigation-new-version]')).toContainText('Vorschlag neu erzeugen');
  await first.locator('[data-investigation-reset]').click();
  await expect(first.locator('textarea')).toHaveValue(accepted);
  expect(await page.evaluate(() => window.eval('InvestigationReport.resolveNumbers(project.investigation.paragraphs["syn-dok-anzeige"].text, InvestigationReport.buildOutline(project))'))).toBe(accepted);
});


test('the report Canvas excerpt keeps far-apart cards readable: large gaps are compacted, Canvas positions untouched', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  // Push the bank enquiry 2,500 px down on the Canvas.
  await expect(page.locator('[data-graph-node]')).toHaveCount(6);
  const before = await page.evaluate(() => window.eval(`(() => { ensureCanvasPositions(); project.canvas.positions['syn-dok-bank'] = { ...project.canvas.positions['syn-dok-bank'], y: project.canvas.positions['syn-dok-bank'].y + 2500 }; return JSON.stringify(project.canvas.positions); })()`));
  await page.locator('[data-work-view="report"]').click();
  await page.locator('[data-investigation-card="syn-dok-bank"] [data-focus-report-context]').click();
  const node = page.locator('#reportContext .report-context-node.is-current');
  await expect(node).toHaveAttribute('data-report-context-node', 'syn-dok-bank');
  // Without compaction the 2,500 px gap shrank the cards to a few dozen pixels.
  expect((await node.boundingBox()).width).toBeGreaterThan(120);
  expect(await page.evaluate(() => window.eval('JSON.stringify(project.canvas.positions)'))).toBe(before);
});


test('the report Canvas excerpt leaves room between connected cards: the arrow is not hidden under its label', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticOsint(page);
  await page.locator('[data-work-view="report"]').click();
  await (await outline(page)).locator('[data-outline-filter=all]').click();
  await sectionTool(page,'syn-facebook','Canvas-Ausschnitt');
  const context = page.locator('#reportContext');
  const [source, target] = await context.locator('.report-context-node').all();
  const a = await source.boundingBox(), b = await target.boundingBox();
  const left = a.x < b.x ? a : b, right = a.x < b.x ? b : a;
  // A visible stretch of line between the cards, not only the label.
  expect(right.x - (left.x + left.width)).toBeGreaterThan(left.width * 0.6);
  const label = await context.locator('.graph-edge-label, [class*="edge-label"]').first().boundingBox();
  const lineY = left.y + left.height / 2;
  expect(label.y + label.height).toBeLessThanOrEqual(lineY + 2);
});


test('report Canvas excerpt: long titles are not cut off, the current card has a full frame, a double-click shows the card content', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticOsint(page);
  await page.locator('[data-work-view="report"]').click();
  await (await outline(page)).locator('[data-outline-filter=all]').click();
  await page.locator('#documentOutline [data-target=syn-brochure]').click();
  await page.locator('#liveReportTools .phrase-tabs').getByText('Canvas-Ausschnitt').click();
  const context = page.locator('#reportContext');
  const current = context.locator('.report-context-node.is-current');
  await expect(current).toContainText('Veranstaltungsprogramm');
  // The whole title fits (three lines, hyphenation), no clipped "…".
  expect(await current.locator('strong').evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  // Frame drawn in SVG around the card, fully inside the drawing.
  const frame = context.locator('rect.report-context-current');
  await expect(frame).toHaveCount(1);
  const [f, n] = [await frame.boundingBox(), await current.boundingBox()];
  expect(f.x).toBeLessThan(n.x); expect(f.y).toBeLessThan(n.y);
  expect(f.x + f.width).toBeGreaterThan(n.x + n.width); expect(f.y + f.height).toBeGreaterThan(n.y + n.height);
  // Double-click: content dialog, back to the report without leaving it.
  await current.dblclick();
  const dialog = page.locator('dialog.overview-entity-dialog[open]');
  await expect(dialog).toContainText('Veranstaltungsprogramm');
  await dialog.getByRole('button', { name: 'Zurück zum Bericht' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.eval('workView'))).toBe('report');
  // Keyboard: Enter on a focused card opens it as well.
  await current.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog.overview-entity-dialog[open]')).toBeVisible();
});


test('documentation overviews contain only real cards and open documentation details', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await openSyntheticDocumentation(page);
  await page.locator('#canvasOverviewSelect').selectOption('research');
  const overview = page.locator('.research-overview-dialog[open]');
  await expect(overview.getByRole('heading', {name:'Vorgangsübersicht',exact:true})).toBeVisible();
  await expect(overview.locator('[data-overview-node="case-information-root"]')).toHaveCount(0);
  // Since v248 the documentation overview is the numbered course of the report.
  await expect(overview.locator('[data-overview-step="1"]')).toHaveAttribute('data-overview-node', 'syn-dok-anzeige');
  await overview.locator('[data-overview-node="syn-dok-anzeige"]').click();
  const details = page.locator('.overview-entity-dialog[open]');
  await expect(details).toContainText('Anzeige');
  await expect(details).not.toContainText(/OSINT|Rechercheauftrag|Informationsgrundlage/);
  await details.getByRole('button', { name:'Zurück zur Übersicht' }).click();
  await overview.getByRole('button', { name:'Zurück zum Canvas' }).click();
  await expect(overview).toBeHidden();
  const htmlDetails = await page.evaluate(async () => (await buildCanvasHtmlView()).details);
  expect(htmlDetails.some(entry => entry.id === 'case-information-root')).toBe(false);
});
