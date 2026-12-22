// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { readFile } from 'node:fs/promises';

const card = (id, parent = '', values = {}) => ({
  id, type: 'docCard', values: { title: 'QA Karte ' + id, cardNote: 'Synthetischer Prüfvermerk ' + id + '.', derivedFromId: parent, ...values },
  attachments: [{ id: 'asset-' + id, name: id + '.txt', type: 'text/plain', dataUrl: 'data:text/plain;base64,UUE=' }],
});
const edge = (sourceId, targetId) => ({ id: sourceId + '-to-' + targetId, sourceId, targetId, relationType: 'derived' });
const fixture = (modules, connections = [], investigation = undefined, mode = 'documentationReport') => ({
  id: 'qa-doku-review', version: 6, mode, case: { caseNumber: 'QA-DOK-REVIEW' }, modules, investigation,
  canvas: { coordinateVersion: 2, positions: Object.fromEntries(modules.map((m, i) => [m.id, { x: 340 * (i % 3), y: 260 * Math.floor(i / 3) }])), connections },
});

async function importFixture(page, data) {
  await page.goto('/');
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#projectFileInput').setInputFiles({
    name: 'synthetisch.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  });
  await page.locator('[data-open-case]').first().click();
  await expect(page.locator('#graphViewport')).toBeVisible();
}

const reportTab = page => page.locator('[data-work-view="report"]').click();
const canvasTab = page => page.locator('[data-work-view="canvas"]').click();
const node = (page, id) => page.locator('[data-graph-node="' + id + '"]');
const reportCard = (page, id) => page.locator('[data-investigation-card="' + id + '"]');
const overview = page => page.locator('.research-overview-dialog');
const openOverview = page => page.locator('#canvasOverviewSelect').selectOption('research');

async function saveFile(page, trigger, path) {
  const pending = page.waitForEvent('download', { timeout: 12000 });
  await trigger.click();
  const download = await pending;
  if (path) await download.saveAs(path);
  return readFile(await download.path());
}

async function acceptAll(page) {
  await page.evaluate(() => {
    const outline = InvestigationReport.buildOutline(project);
    for (const entry of outline.entries) project.investigation.paragraphs[entry.card.id] = InvestigationReport.acceptedRecord(entry, InvestigationReport.proposeParagraph(entry, outline));
    renderInvestigationReport();
  });
}

async function setColor(page, selector, color) {
  await page.locator(selector).evaluate((input, value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, color);
}

for (const [mode, shape] of [['documentationReport', 'wide'], ['documentationReport', 'deep'], ['osint', 'wide'], ['osint', 'deep']]) {
  test(`Übersicht ${mode}: ${shape}, Fenster/Theme-Wechsel und vollständiges PNG`, async ({ page }, info) => {
    const ids = ['head', ...Array.from({ length: shape === 'wide' ? 40 : 46 }, (_, i) => 'qa-' + (i + 1))];
    const modules = ids.map((id, i) => {
      const source = i === 0 ? (mode === 'osint' ? 'case-information-root' : '') : shape === 'wide' ? 'head' : ids[i - 1];
      return mode === 'osint' ? { id, type: 'person', values: { name: 'QA ' + id, derivedFromId: source } } : card(id, source);
    });
    await page.setViewportSize({ width: 1050, height: 650 });
    await importFixture(page, fixture(modules, [], undefined, mode));
    await page.evaluate(() => applyTheme('dark'));
    await openOverview(page);
    const dialog = overview(page);
    if (mode !== 'osint') {
      // Documentation (v248): the numbered course lists every step; no zoom needed, the PNG holds all of them.
      await expect(dialog.locator('[data-overview-step]')).toHaveCount(ids.length);
      await expect(dialog.locator('[data-overview-zoom-label]')).toBeHidden();
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.evaluate(() => applyTheme('light'));
      await page.evaluate(() => {
        new MutationObserver(records => {
          for (const record of records) for (const el of record.addedNodes) {
            if (!el.matches?.('.overview-export-stage')) continue;
            window.qaPngCards = [...el.querySelectorAll('[data-overview-node]')].map(card => card.dataset.overviewNode);
          }
        }).observe(document.body, { childList: true });
      });
      const timelinePng = await saveFile(page, dialog.getByRole('button', { name: 'Als PNG speichern' }), info.outputPath('übersicht.png'));
      expect(timelinePng.subarray(1, 4).toString()).toBe('PNG');
      expect(await page.evaluate(() => window.qaPngCards)).toEqual(expect.arrayContaining(ids));
      return;
    }
    await dialog.getByRole('button', { name: 'Einpassen' }).click();
    const dimensions = () => dialog.locator('.overview-scroll').evaluate(el => ({
      x: el.scrollWidth - el.clientWidth, y: el.scrollHeight - el.clientHeight,
    }));
    await expect.poll(dimensions, { timeout: 2000 }).toEqual({ x: 0, y: 0 });
    const fitted = Number.parseInt(await dialog.locator('[data-overview-zoom-label]').textContent(), 10);
    expect(fitted).toBeLessThan(10);
    const zoomOut = dialog.getByRole('button', { name: 'Übersicht verkleinern' });
    await zoomOut.click();
    expect(Number.parseInt(await dialog.locator('[data-overview-zoom-label]').textContent(), 10)).toBeLessThanOrEqual(fitted);

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.evaluate(() => applyTheme('light'));
    await dialog.getByRole('button', { name: 'Einpassen' }).click();
    await expect.poll(dimensions, { timeout: 2000 }).toEqual({ x: 0, y: 0 });
    await dialog.getByRole('button', { name: 'Übersicht vergrößern' }).click();
    await dialog.getByRole('button', { name: 'Übersicht vergrößern' }).click();
    await dialog.getByRole('button', { name: 'Zum Ausgangspunkt' }).click();
    await expect(dialog.locator('[data-overview-node="' + (mode === 'osint' ? 'case-information-root' : 'head') + '"]')).toBeInViewport();
    const scroller = dialog.locator('.overview-scroll');
    const before = await scroller.evaluate(el => [el.scrollLeft, el.scrollTop]);
    const bounds = await scroller.boundingBox();
    const point = [bounds.x + 100, bounds.y + 105];
    await page.mouse.move(...point);
    await page.mouse.down();
    await page.mouse.move(point[0] - 75, point[1] - 75, { steps: 4 });
    await page.mouse.up();
    expect(await scroller.evaluate(el => [el.scrollLeft, el.scrollTop])).not.toEqual(before);
    await page.evaluate(() => {
      new MutationObserver(records => {
        for (const record of records) for (const el of record.addedNodes) {
          if (!el.matches?.('.overview-export-stage')) continue;
          window.qaPngCards = [...el.querySelectorAll('[data-overview-node]')].map(card => card.dataset.overviewNode);
        }
      }).observe(document.body, { childList: true });
    });
    const png = await saveFile(page, dialog.getByRole('button', { name: 'Als PNG speichern' }), info.outputPath('übersicht.png'));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(shape === 'wide' ? 16 : 20)).toBeGreaterThan(8200);
    expect(await page.evaluate(() => window.qaPngCards)).toEqual(expect.arrayContaining(ids));
  });
}

test('Ausblendung überbrückt mehrere Schritte und Zyklen, behält alte Absätze und trennt Person/To-do', async ({ page }) => {
  const off = { reportExcluded: true };
  const modules = [card('pre', '', off), card('a', 'pre'), card('b', 'a', off), card('d', 'b', off),
    card('c', 'd'), card('e', 'c'), card('post', 'e', off),
    { id: 'person', type: 'person', values: { name: 'QA Personenkarte' } },
    { id: 'todo', type: 'todoCard', values: { title: 'QA Aufgabenliste', items: [{ text: 'QA offen' }, { text: 'QA fertig', done: true }] } }];
  await importFixture(page, fixture(modules, [edge('e', 'b'), edge('person', 'b'), edge('d', 'b')]));
  for (const [id, color] of [['person', '#304570'], ['todo', '#546725']]) {
    await page.evaluate(id => openModuleDetails(id, 'appearance'), id);
    await setColor(page, '#canvasColorInput', color);
    await expect.poll(() => node(page, id).evaluate(el => el.style.getPropertyValue('--node-color'))).toBe(color);
    await page.locator('#closeInspectorPanelButton').click();
  }
  await openOverview(page);
  await expect(overview(page).locator('.overview-side [data-overview-node="person"]')).toHaveCount(1);
  await expect(overview(page).locator('[data-overview-node="todo"]')).toContainText('1/2');
  await overview(page).getByRole('button', { name: 'Zurück zum Canvas' }).click();

  await reportTab(page);
  await acceptAll(page);
  const before = await page.evaluate(() => {
    const o = InvestigationReport.buildOutline(project);
    return { rows: o.entries.map(e => [e.card.id, e.number, e.predecessors.map(p => p.id), e.crossRefNumbers]),
      numbers: o.attachments.map(a => [a.cardId, a.number]), hints: InvestigationReport.openPoints(project, o),
      summary: InvestigationReport.summarySource(project, project.investigation, o).ids, stored: project.investigation.paragraphs.e };
  });
  expect(before.rows).toEqual([['a', '1', [], []], ['c', '2', ['a'], []], ['e', '3', ['c'], ['2']]]);
  expect(before.numbers).toEqual([['a', 1], ['c', 2], ['e', 3]]);
  expect(before.hints).toEqual([]);
  expect(before.summary).toEqual(['a', 'c', 'e']);
  await reportCard(page, 'c').locator('[data-focus-report-context]').click();
  await page.locator('[data-report-context-path="path"]').click();
  await expect(page.locator('[data-report-context-node="d"]')).toHaveClass(/is-excluded/);
  await expect(page.locator('[data-report-context-node="person"], [data-report-context-node="todo"]')).toHaveCount(0);

  await reportCard(page, 'e').locator('summary').filter({ hasText: 'Kärtchen öffnen' }).click();
  await reportCard(page, 'e').getByRole('button', { name: 'Nicht in den Bericht' }).click();
  await expect(reportCard(page, 'e')).toHaveCount(0);
  await page.locator('[data-investigation-excluded="e"] [data-investigation-include]').click();
  await expect(reportCard(page, 'e')).toHaveAttribute('data-status', 'accepted');
  expect(await page.evaluate(() => project.investigation.paragraphs.e)).toEqual(before.stored);
});

test('Unauflösbare Absatz- und Anlagenverweise pausieren den übernommenen Absatz bis zur Wiederaufnahme', async ({ page }, info) => {
  await importFixture(page, fixture([card('a'), card('b', 'a'), card('c', 'b')]));
  await reportTab(page);
  await page.evaluate(() => {
    const outline = InvestigationReport.buildOutline(project);
    const entry = outline.byId.get('a');
    project.investigation.paragraphs.a = InvestigationReport.acceptedRecord(entry, 'QA manueller Vergleich aus Anlage 2 (vgl. Nr. 2).');
    renderInvestigationReport();
  });
  await canvasTab(page);
  await page.evaluate(() => openModuleDetails('b', 'data'));
  await page.locator('#docCardReportCheckbox').uncheck();
  await reportTab(page);
  await expect(reportCard(page, 'a')).toHaveAttribute('data-status', 'stale', { timeout: 2000 });
  await expect(reportCard(page, 'a')).toContainText('Verweis nicht mehr auflösbar');
  await page.evaluate(() => {
    const outline = InvestigationReport.buildOutline(project);
    const entry = outline.byId.get('c');
    project.investigation.paragraphs.c = InvestigationReport.acceptedRecord(entry, InvestigationReport.proposeParagraph(entry, outline));
    renderInvestigationReport();
  });
  const txt = await saveFile(page, page.locator('[data-investigation-export]'), info.outputPath('anlage-fehlt.txt'));
  expect(txt.toString()).not.toContain('QA manueller Vergleich');
  const pdf = await saveFile(page, page.locator('[data-investigation-pdf]'), info.outputPath('anlage-fehlt.pdf'));
  expect(await page.evaluate(async base64 => {
    const pdfjs = await loadPdfJs();
    const task = pdfjs.getDocument({ data: Uint8Array.from(atob(base64), character => character.charCodeAt(0)) });
    try {
      const pdf = await task.promise;
      return (await (await pdf.getPage(1)).getTextContent()).items.map(item => item.str).join(' ');
    } finally { await task.destroy(); }
  }, pdf.toString('base64'))).not.toContain('QA manueller Vergleich');
  expect(await page.evaluate(() => InvestigationReport.summarySource(project, project.investigation, InvestigationReport.buildOutline(project)).ids)).not.toContain('a');
  await page.locator('[data-investigation-excluded="b"] [data-investigation-include]').click();
  await expect(reportCard(page, 'a')).toHaveAttribute('data-status', 'accepted');
  await expect(reportCard(page, 'a').locator('[data-investigation-reading]')).toHaveText('QA manueller Vergleich aus Anlage 2 (vgl. Nr. 2).');
});

test('Ausgeschlossene Belegquelle fehlt im Picker und blockiert PDF und TXT', async ({ page }) => {
  const modules = [card('a'), card('b', 'a', { reportExcluded: true }), card('c', 'b')];
  modules[1].attachments = [{ id: 'pdf-b', name: 'qa-quelle-b.pdf', type: 'application/pdf', dataUrl: 'data:application/pdf;base64,JVBERi0xLjQ=' }];
  const data = fixture(modules, [], { evidence: [{ paragraphId: 'a', sourceId: 'b', assetId: 'pdf-b', page: 1, sha256: '5'.repeat(64) }] });
  await importFixture(page, data);
  await reportTab(page);
  await acceptAll(page);
  await expect(reportCard(page, 'a')).toContainText('Eine gewählte Anlage fehlt, wurde geändert oder ist ausgeschlossen');
  await reportCard(page, 'a').getByRole('button', { name: 'Anlage auswählen' }).click();
  const picker = page.locator('.investigation-evidence-dialog');
  await expect(picker.locator('option').filter({ hasText: 'qa-quelle-b.pdf' })).toHaveCount(0);
  await expect(picker).toContainText('Originaldatei fehlt, wurde geändert oder ist ausgeschlossen');
  await picker.getByRole('button', { name: 'Fertig' }).click();
  const downloads = [];
  page.on('download', download => downloads.push(download.suggestedFilename()));
  for (const selector of ['[data-investigation-export]', '[data-investigation-pdf]']) {
    await page.locator(selector).click();
    await expect(page.locator('#toast')).toContainText(/Gewählte Anlage in Absatz 1/, { timeout: 2000 });
  }
  expect(downloads).toEqual([]);
  await page.locator('[data-investigation-excluded="b"] [data-investigation-include]').click();
  await expect(reportCard(page, 'a')).toContainText('Siehe Anlage 2a');
  const txt = await saveFile(page, page.locator('[data-investigation-export]'));
  expect(txt.toString()).toContain('Siehe Anlage 2a');
});

test('Eigene Begriffe bleiben im Canvas, im JSON-Backup und beim Laden über 100 Einträge erhalten', async ({ page, browser }) => {
  const data = fixture([card('a', '', { stepKind: 'anzeige' }), card('b', 'a', { stepKind: 'eigen:term', arrowWording: 'eigen:arr' })], [], {
    vocabulary: { steps: [{ id: 'term', label: 'QA Eigene Art', color: '#334455' }], arrows: [{ id: 'arr', label: 'QA Pfeil' }] },
  }, 'documentation');
  await importFixture(page, data);
  expect(await node(page, 'a').evaluate(el => el.style.getPropertyValue('--node-color'))).toBe('#9a3b3b');
  await expect(node(page, 'b')).toContainText('QA Eigene Art');
  await expect(page.locator('#graphEdgeOverlay')).toContainText('QA Pfeil');
  await page.evaluate(() => openModuleDetails('b', 'appearance'));
  await setColor(page, '#canvasColorInput', '#224466');
  expect(await node(page, 'b').evaluate(el => el.style.getPropertyValue('--node-color'))).toBe('#224466');
  await reportTab(page);
  await acceptAll(page);
  const txt = await saveFile(page, page.locator('[data-investigation-export]'));
  expect(txt.toString()).not.toMatch(/eigen:|QA Eigene Art|QA Pfeil/);
  await page.locator('#backToCasesButton').click();
  await page.locator('#manageMenu summary').click();
  const backup = await saveFile(page, page.locator('#dashboardBackupButton'));
  // Same origin as the running suite (port set by the Playwright configuration).
  const other = await browser.newPage({ baseURL: new URL(page.url()).origin });
  try {
    await other.goto('/');
    other.on('dialog', dialog => dialog.accept());
    const picker = other.getByRole('button', { name: 'Bisherige Vorgänge', exact: true });
    if (await picker.isVisible()) await picker.click();
    await other.locator('#projectFileInput').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: backup });
    await other.locator('[data-open-case]').first().click();
    await expect(node(other, 'b')).toContainText('QA Eigene Art');
    expect(await node(other, 'b').evaluate(el => el.style.getPropertyValue('--node-color'))).toBe('#224466');
    await expect(other.locator('#graphEdgeOverlay')).toContainText('QA Pfeil');
  } finally { await other.close(); }
  const check = await page.evaluate(() => {
    const item = project.modules.find(m => m.id === 'b');
    for (let index = 1; index <= 100; index++) item.values.stepKind = addDocVocabularyEntry('steps', 'QA Prüfung ' + index);
    const next = normalizeProject(JSON.parse(JSON.stringify(project)));
    const loaded = next.modules.find(m => m.id === item.id);
    return { before: project.investigation.vocabulary.steps.length, after: next.investigation.vocabulary.steps.length,
      labelStillResolves: !!docCustomEntry('steps', loaded.values.stepKind, next) };
  });
  expect(check).toEqual({ before: 101, after: 101, labelStillResolves: true });
});

test('Defektes Vokabular: mehrdeutige IDs werden beim Import ausgewiesen', async ({ page }) => {
  const data = fixture([card('a', '', { stepKind: 'eigen:eintrag' }), card('b', 'a')], [], {
    vocabulary: { steps: [{ id: 'eintrag', label: 'QA Gültig', color: 'kaputt' }, { id: 42, label: 'QA Falsch' }], arrows: 'ungültig' },
  });
  await importFixture(page, data);
  await expect(node(page, 'a')).toContainText('QA Gültig');
  expect(await node(page, 'a').evaluate(el => el.style.getPropertyValue('--node-color'))).toBe('#4f5b93');
  const messages = await page.evaluate(async data => {
    const originalId = project.id;
    const originalCount = Object.keys(caseStore.cases).length;
    const messages = [];
    window.alert = message => messages.push(message);
    const longId = 'a'.repeat(80);
    for (const vocabulary of [
      { steps: [{ id: 'doppelt', label: 'Erster' }, { id: 'doppelt', label: 'Zweiter' }] },
      { arrows: [{ id: longId + '1', label: 'Erster' }, { id: longId + '2', label: 'Zweiter' }] },
    ]) {
      const candidate = { ...data, id: 'qa-mehrdeutig', investigation: { vocabulary } };
      await importProject(new File([JSON.stringify(candidate)], 'mehrdeutig.json', { type: 'application/json' }));
    }
    return { messages, originalRetained: project.id === originalId && Object.keys(caseStore.cases).length === originalCount };
  }, data);
  expect(messages).toEqual({
    messages: [expect.stringContaining('beschädigte Vorgangsdaten'), expect.stringContaining('beschädigte Vorgangsdaten')],
    originalRetained: true,
  });
});

test('Canvas-HTML erhält erlaubte Notizformatierung, Bericht nutzt Klartext', async ({ page }, info) => {
  const requested = [];
  await page.route('https://example.invalid/**', route => { requested.push(route.request().url()); return route.abort(); });
  const formatted = '<h2 title="fremd">QA Überschrift</h2><p data-fremd="1"><br></p><ol><li>QA Eins</li><li><strong>QA Zwei</strong><span data-note-ink="red" data-fremd="1"></span></li></ol>';
  const inertFixture = '<script type="text/plain">QA_SCRIPT_MARKER</script><img src="https://example.invalid/qa-note.png" onload=""><link rel="stylesheet" href="https://example.invalid/qa-note.css">';
  await importFixture(page, fixture([card('a', '', { cardNote: 'QA Überschrift\nQA Eins\nQA Zwei', cardNoteHtml: formatted + inertFixture }), card('b', 'a')]));
  const rich = node(page, 'a').locator('.graph-note-rich');
  await expect(rich.locator('h2')).toHaveText('QA Überschrift');
  await expect(rich.locator('li')).toHaveCount(2);
  await expect(rich.locator('script, img, link, [title], [data-fremd], [onload]')).toHaveCount(0);
  expect(requested).toEqual([]);
  await page.evaluate(() => openModuleDetails('b', 'data'));
  const editor = page.locator('[data-doc-note]');
  await editor.click();
  const outsideEditor = () => page.evaluate(() => ({
    modules: project.modules.map(({ id, type, values }) => [id, type, id === 'b' ? values.title : values]),
    canvas: project.canvas,
  }));
  const before = await outsideEditor();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Delete');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await outsideEditor()).toEqual(before);
  await page.locator('#closeInspectorPanelButton').click();

  await page.locator('#canvasOverviewSelect').selectOption('html-export');
  const html = await saveFile(page, page.locator('dialog.canvas-action-dialog button[type="submit"]'), info.outputPath('qa-canvas.html'));
  expect(html.toString()).toMatch(/<h2>QA Überschrift<\/h2>/);
  expect(html.toString().match(/<ol>.*?QA Eins.*?<\/ol>/u)?.[0]).toMatch(/^<ol><li>QA Eins<\/li><li><strong>QA Zwei<\/strong>/u);
  expect(html.toString()).not.toMatch(/QA_SCRIPT_MARKER|example\.invalid\/qa-note|data-fremd|title="fremd"|onload=/);
  expect(requested).toEqual([]);
  await reportTab(page);
  await acceptAll(page);
  const txt = await saveFile(page, page.locator('[data-investigation-export]'));
  expect(txt.toString()).toContain('QA Überschrift QA Eins QA Zwei');
  expect(txt.toString()).not.toMatch(/<ol>|<strong>|QA_SCRIPT_MARKER|data-note-ink/);
});

test('Export von Ergebnissen mit geänderter Grundlage erfordert eine Bestätigung', async ({ page }) => {
  const marker = 'QA NUR-CANVAS-ERGEBNIS';
  await importFixture(page, fixture([card('a'), card('b', 'a', { cardNote: marker }), card('c', 'b')]));
  await reportTab(page);
  await acceptAll(page);
  await page.evaluate(text => {
    project.investigation.results = text;
    project.investigation.resultsBasis = InvestigationReport.resultsBasisRecord(
      InvestigationReport.summarySource(project, project.investigation, InvestigationReport.buildOutline(project)));
    renderInvestigationReport();
  }, marker);
  await reportCard(page, 'b').locator('summary').filter({ hasText: 'Kärtchen öffnen' }).click();
  await reportCard(page, 'b').getByRole('button', { name: 'Nicht in den Bericht' }).click();
  await expect(page.locator('[data-investigation-results-status]')).toContainText('Grundlage geändert');
  const summaryPrompt = await page.evaluate(() => InvestigationReport.resultsMessages(project, project.investigation, InvestigationReport.buildOutline(project)).userPrompt);
  expect(summaryPrompt).not.toContain(marker);
  await page.evaluate(() => {
    window.qaExportWarnings = [];
    window.confirm = message => (window.qaExportWarnings.push(message), false);
  });
  const downloads = [];
  page.on('download', download => downloads.push(download.suggestedFilename()));
  for (const [index, selector] of ['[data-investigation-export]', '[data-investigation-pdf]'].entries()) {
    await page.locator(selector).click();
    await expect.poll(() => page.evaluate(index => window.qaExportWarnings[index], index), { timeout: 2000 }).toContain('Grundlage der Ergebnisse hat sich geändert');
  }
  expect(downloads).toEqual([]);
  await expect(page.locator('[data-investigation-field="results"]')).toHaveValue(marker);
  await page.evaluate(() => { window.confirm = () => true; });
  const txt = await saveFile(page, page.locator('[data-investigation-export]'));
  expect(txt.toString()).toContain('Ergebnisse\n' + marker);
  const pdf = await saveFile(page, page.locator('[data-investigation-pdf]'));
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
});

test('Lesehinweis steht in den Details, leere Zeilen bleiben im Klartext der Notiz erhalten', async ({ page }) => {
  await importFixture(page, fixture([card('a', '', { cardNote: '' }), card('b', 'a', { cardNote: '' })]));
  await page.evaluate(() => {
    const item = project.modules.find(m => m.id === 'a');
    item.attachments[0].content = { status: 'error', kind: 'text', parts: [] };
    renderCanvas();
    openModuleDetails('a', 'data');
  });
  await expect(node(page, 'a')).not.toContainText('Inhalt nicht lesbar');
  await expect(page.locator('#inspector')).toContainText('Inhalt nicht lesbar');
  const editor = page.locator('[data-doc-note]');
  await editor.click();
  await page.keyboard.type('QA Erster');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('QA Zweiter');
  const saved = await page.evaluate(() => {
    const item = project.modules.find(m => m.id === 'a');
    const legacy = { values: { cardNote: 'QA Erster\nQA Zweiter', cardNoteHtml: '<h2>QA Erster</h2><p><br></p><p>QA Zweiter</p>' } };
    return { note: item.values.cardNote, legacyHtml: docNoteHtml(legacy) };
  });
  expect(saved.note).toBe('QA Erster\n\nQA Zweiter');
  expect(saved.legacyHtml).toContain('QA Erster');
});

test('Bei einer Zweierkette bleibt der zweite Absatz beim Ausschluss des ersten als Ausgangspunkt erhalten', async ({ page }) => {
  await importFixture(page, fixture([card('a'), card('b', 'a')]));
  await reportTab(page);
  await acceptAll(page);
  await expect(page.locator('[data-investigation-card][data-status="accepted"]')).toHaveCount(2);
  await canvasTab(page);
  await node(page, 'a').locator('[data-toggle-card-report]').click();
  await expect(node(page, 'b').locator('[data-toggle-card-report]')).toHaveText('✓ Im Bericht');
  await reportTab(page);
  // B stays in the thread as its own starting point; its text named A, so it asks to be accepted again.
  await expect(page.locator('[data-investigation-card]')).toHaveCount(1);
  await expect(page.locator('[data-investigation-card="b"]')).toHaveAttribute('data-status', 'stale');
  await expect(page.locator('#reportLayout')).not.toContainText(/mit keinem anderen verbunden/);
  await expect(page.locator('[data-investigation-card="b"] [data-investigation-draft]')).toContainText('Ausgangspunkt war');
  await page.locator('[data-investigation-excluded="a"] [data-investigation-include]').click();
  await expect(page.locator('[data-investigation-card][data-status="accepted"]')).toHaveCount(2);
});
