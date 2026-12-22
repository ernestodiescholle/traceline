// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { outline } from './live-report-helpers.mjs';
import { readFile, writeFile } from 'node:fs/promises';

const todoTitle = 'QA Arbeitsliste';
const personName = 'QA Person Muster';
const taskText = 'QA interne Aufgabe';
const privateText = /QA Arbeitsliste|QA Person Muster|QA interne Aufgabe/u;

const card = (id, title, predecessor = '') => ({
  id, type: 'docCard', values: { title, cardNote: 'Synthetischer Prüfvermerk.', derivedFromId: predecessor },
  attachments: [{ id: id + '-file', name: id + '.txt', type: 'text/plain', dataUrl: 'data:text/plain;base64,UUE=' }],
});

const fixture = {
  id: 'qa-doku-funktionen', version: 6, mode: 'documentationReport', case: { caseNumber: 'QA-DOK-FUNKTIONEN' },
  modules: [card('qa-start', 'QA Ausgangsdokument'), card('qa-end', 'QA Anschlussdokument', 'qa-start')],
  canvas: { coordinateVersion: 2, positions: { 'qa-start': { x: -280, y: -90 }, 'qa-end': { x: 200, y: -90 } } },
};

async function openFixture(page, item = fixture) {
  await page.goto('/');
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#projectFileInput').setInputFiles({
    name: 'qa.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(item)),
  });
  await page.locator('[data-open-case]').first().click();
  await expect(page.locator('#graphViewport')).toBeVisible();
}

async function menu(page, entry, rightClick = false) {
  if (rightClick) {
    // Pick visible empty canvas space independent of zoom and scroll offsets.
    const point = await page.locator('#graphViewport').evaluate(viewport => {
      const rect = viewport.getBoundingClientRect();
      for (let y = rect.top + 50; y < rect.bottom - 50; y += 30) {
        for (let x = rect.left + 50; x < rect.right - 50; x += 30) {
          const element = document.elementFromPoint(x, y);
          if (element?.closest('#graphViewport') && !element.closest('.graph-node, .graph-edge-group, .canvas-context-empty, button, .documentation-start')) return { x, y };
        }
      }
      throw new Error('Keine freie Canvas-Fläche');
    });
    await page.mouse.click(point.x, point.y, { button: 'right' });
  } else await page.locator('#canvasQuickAddButton').click();
  await page.locator(`#canvasContextMenu [data-context-doc="${entry}"]`).click();
  if (entry === 'todo') await page.getByRole('button', { name: 'Leere Checkliste' }).click();
}

async function readDownload(page, trigger) {
  const pending = page.waitForEvent('download');
  await trigger.click();
  return readFile(await (await pending).path());
}

test('Checkliste: Tastatur, Fortschritt, Ansichten und lokales Wiederöffnen', async ({ page }, info) => {
  await openFixture(page);
  await menu(page, 'todo');
  const todo = page.locator('.canvas-todo');
  const title = todo.getByRole('textbox', { name: 'Titel der Checkliste' });
  await expect(title).toBeFocused();
  await title.fill(todoTitle);
  const add = todo.getByRole('button', { name: /Aufgabe hinzufügen/ });
  await add.press('Enter');
  const first = todo.getByRole('textbox', { name: 'Aufgabe 1', exact: true });
  await expect(first).toBeFocused();
  await first.fill(taskText);
  await first.press('End');
  await first.press('Backspace');
  await expect(first).toHaveValue(taskText.slice(0, -1));
  await first.fill(taskText);
  const done = todo.getByRole('checkbox', { name: 'Aufgabe 1 erledigt' });
  await done.press('Space');
  await expect(done).toBeChecked();
  await expect(todo.locator('[data-todo-progress]')).toHaveText('1/1');
  await expect(todo.locator('progress')).toHaveAttribute('value', '1');
  await expect(first).toHaveCSS('text-decoration-line', 'line-through');

  await add.press('Enter');
  const second = todo.getByRole('textbox', { name: 'Aufgabe 2', exact: true });
  await expect(second).toBeFocused();
  await second.fill('QA zweite Aufgabe');
  await expect(todo.locator('[data-todo-progress]')).toHaveText('1/2');
  await todo.getByRole('button', { name: 'Aufgabe 2 löschen' }).press('Enter');
  await expect(first).toBeFocused();
  await expect(todo.locator('[data-todo-progress]')).toHaveText('1/1');

  let light;
  for (const [preference, expectedTheme] of [['light', 'light'], ['dark', 'dark'], ['system', 'dark']]) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(theme => applyTheme(theme), preference);
    await expect(page.locator('html')).toHaveAttribute('data-theme', expectedTheme);
    await expect(first).toHaveCSS('text-decoration-line', 'line-through');
    const color = await first.evaluate(input => getComputedStyle(input).backgroundColor);
    if (!light) light = color;
    else expect(color).not.toBe(light);
    await todo.screenshot({ path: info.outputPath(`todo-${preference}.png`) });
  }
  await expect(todo).toHaveCount(1);
  await menu(page, 'todo', true);
  await expect(page.locator('.canvas-todo')).toHaveCount(2);
  await page.evaluate(() => saveDraft());
  await page.reload();
  if (!(await page.locator('#graphViewport').isVisible())) await page.locator('[data-open-case]').first().click();
  const saved = page.locator('.canvas-todo').filter({ has: page.locator('[data-todo-title][value="QA Arbeitsliste"]') });
  await expect(saved.getByRole('textbox', { name: 'Aufgabe 1', exact: true })).toHaveValue(taskText);
  await expect(saved.getByRole('checkbox', { name: 'Aufgabe 1 erledigt' })).toBeChecked();
});

test('Checkliste passt ihre Höhe den Einträgen an und scrollt nie innen', async ({ page }) => {
  await openFixture(page);
  await menu(page, 'todo');
  const todo = page.locator('.canvas-todo');
  const list = todo.locator('.canvas-todo-list');
  const add = todo.getByRole('button', { name: /Aufgabe hinzufügen/ });
  // Layout height in Canvas units: independent of zoom and of the visible viewport.
  const height = () => page.locator('.canvas-todo').evaluate(node => node.offsetHeight);
  const innerScroll = () => list.evaluate(element => element.scrollHeight - element.clientHeight);
  await add.click();
  const heightWithOne = await height();
  for (let index = 2; index <= 9; index++) await add.click();
  await expect(todo.locator('.canvas-todo-row')).toHaveCount(9);
  await expect(todo.locator('[data-todo-progress]')).toHaveText('0/9');
  expect(await innerScroll()).toBeLessThanOrEqual(1);
  const heightWithNine = await height();
  expect(heightWithNine).toBeGreaterThan(heightWithOne + 250);
  for (let index = 9; index > 3; index--) await todo.getByRole('button', { name: `Aufgabe ${index} löschen` }).click();
  await expect(todo.locator('.canvas-todo-row')).toHaveCount(3);
  expect(await height()).toBeLessThan(heightWithNine - 200);

  // A height stored by an earlier version is kept but no longer applied.
  await page.evaluate(() => {
    project.modules.find(module => module.type === 'todoCard').values.canvasHeight = 900;
    renderModules();
  });
  const rerendered = page.locator('.canvas-todo');
  await expect(rerendered.locator('.canvas-todo-row')).toHaveCount(3);
  expect(await height()).toBeLessThan(heightWithNine);
  await expect(rerendered).not.toHaveClass(/has-custom-height/);
  expect(await page.evaluate(() => project.modules.find(module => module.type === 'todoCard').values.canvasHeight)).toBe(900);
  await expect(rerendered.locator('.graph-node-heading small')).toHaveText('Checkliste');

  // Dragging the handle changes the width only.
  await rerendered.click({ position: { x: 20, y: 20 } });
  const handle = rerendered.locator('[data-node-resize]');
  const box = await handle.boundingBox();
  const before = await rerendered.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + 300, { steps: 5 });
  await page.mouse.up();
  const after = await page.locator('.canvas-todo').boundingBox();
  expect(after.width).toBeGreaterThan(before.width + 20);
  expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => project.modules.find(module => module.type === 'todoCard').values.canvasHeight)).toBe(900);
  await page.locator('.canvas-todo [data-edit-node]').click();
  await expect(page.locator('#canvasWidthInput')).toHaveCount(1);
  await expect(page.locator('#canvasHeightInput')).toHaveCount(0);
});

test('Dokumentationspersonen und To-dos sind sichtbar, ohne Bericht oder Ausgaben zu verändern', async ({ page }, info) => {
  await openFixture(page);
  await page.locator('[data-work-view="report"]').click();
  await expect(page.locator('[data-investigation-card]')).toHaveCount(2);
  for (const id of ['qa-start', 'qa-end']) {
    const paragraph = page.locator('[data-investigation-card="' + id + '"]');
    const accept = paragraph.locator('[data-investigation-accept]');
    await accept.click();
    if (await accept.isVisible()) await accept.click();
    await expect(paragraph).toHaveAttribute('data-status', 'accepted');
  }
  await expect(page.locator('[data-investigation-card][data-status="accepted"]')).toHaveCount(2);
  const report = () => page.evaluate(() => {
    const outline = InvestigationReport.buildOutline(project);
    return { entries: outline.entries.map(entry => [entry.card.id, entry.number]), attachments: outline.attachments,
      unconnected: outline.unconnected.map(card => card.id), text: InvestigationReport.plainText(project, project.investigation) };
  });
  const baseline = await report();
  await page.locator('[data-work-view="canvas"]').click();
  await menu(page, 'person', true);
  await page.locator('[data-inspector-panel="data"] [data-field="name"]').fill(personName);
  await page.locator('#closeInspectorPanelButton').click();
  const personId = await page.evaluate(() => project.modules.find(module => module.type === 'person').id);
  await page.locator(`[data-graph-node="${personId}"] .graph-node-header`).click({ button: 'right' });
  await page.locator('#canvasContextMenu [data-entity-action="connect"]').click();
  await page.locator('[data-graph-node="qa-start"] .graph-node-heading').click();
  await expect(page.locator('#graphEdges [data-edge-key^="extra:"]')).toHaveCount(1);

  await menu(page, 'person');
  await expect.poll(() => page.evaluate(() => project.modules.filter(module => module.type === 'person').length)).toBe(2);
  await page.locator('#closeInspectorPanelButton').click();
  await page.evaluate(id => connectCanvasNodes('qa-end', id), personId);
  expect(await page.evaluate(id => project.canvas.connections.filter(edge => edge.sourceId === id || edge.targetId === id)
    .map(edge => [edge.sourceId, edge.targetId, edge.includeInReport]), personId)).toEqual([[personId, 'qa-start', false], ['qa-end', personId, false]]);

  await menu(page, 'todo');
  const todo = page.locator('.canvas-todo');
  await todo.locator('[data-todo-title]').fill(todoTitle);
  await todo.locator('[data-todo-add]').press('Enter');
  await todo.locator('[data-todo-text]').fill(taskText);
  await page.locator('#canvasOverviewSelect').selectOption('research');
  const overview = page.locator('.research-overview-dialog').filter({ has: page.getByRole('heading', { name: 'Vorgangsübersicht', exact: true }) });
  // Since v248 persons stand in the side column of the numbered course, with the steps they are linked to.
  await expect(overview.locator(`.overview-side [data-overview-node="${personId}"]`)).toContainText(/Nr\. \d+, \d+/u);
  await overview.getByRole('button', { name: /QA Arbeitsliste/ }).click();
  await expect(page.locator('.overview-entity-dialog')).toContainText(taskText);
  await page.getByRole('button', { name: 'Zurück zur Übersicht' }).click();
  await page.evaluate(() => {
    window.qaPngSources = [];
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.matches?.('.overview-export-stage')) window.qaPngSources.push(node.textContent);
      }
    }).observe(document.body, { childList: true });
  });
  const pngTrigger = page.locator('[data-overview-export]');
  const png = await readDownload(page, pngTrigger);
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  await expect.poll(() => page.evaluate(() => window.qaPngSources.join(' '))).toContain('QA Ausgangsdokument');
  expect(await page.evaluate(() => window.qaPngSources.join(' '))).not.toMatch(privateText);
  await writeFile(info.outputPath('qa-uebersicht.png'), png);
  await page.locator('[data-overview-close]').click();

  // Documentation offers no card list copy since v262.
  await expect(page.locator('#printButton')).toBeHidden();
  await page.locator('#canvasOverviewSelect').selectOption('html-export');
  await page.locator('dialog.canvas-action-dialog input[name="includeInternal"]').check();
  const html = await readDownload(page, page.locator('dialog.canvas-action-dialog button[type="submit"]'));
  expect(html.toString()).toContain('QA Ausgangsdokument');
  expect(html.toString()).not.toMatch(privateText);
  expect(html.toString()).not.toContain(personId);

  await page.locator('[data-work-view="report"]').click();
  expect(await report()).toEqual(baseline);
  await expect(page.locator('#reportLayout')).not.toContainText(privateText);
  const txt = await readDownload(page, page.locator('[data-investigation-export]'));
  expect(txt.toString()).toBe('Recherchebericht\nQA-DOK-FUNKTIONEN\n\n' + baseline.text);
  expect(txt.toString()).not.toMatch(privateText);
  const pdf = await readDownload(page, page.locator('[data-investigation-pdf]'));
  const pdfText = await page.evaluate(async base64 => {
    const pdfjs = await loadPdfJs();
    const task = pdfjs.getDocument({ data: Uint8Array.from(atob(base64), character => character.charCodeAt(0)) });
    try {
      const document = await task.promise;
      let text = '';
      for (let i = 1; i <= document.numPages; i++) text += (await (await document.getPage(i)).getTextContent()).items.map(item => item.str).join(' ');
      return text;
    } finally { await task.destroy(); }
  }, pdf.toString('base64'));
  expect(pdfText).toContain('QA Ausgangsdokument');
  expect(pdfText).not.toMatch(privateText);
  const pdfPath = info.outputPath('qa-ermittlungsbericht.pdf');
  await writeFile(pdfPath, pdf);
  await info.attach('qa-ermittlungsbericht', { path: pdfPath, contentType: 'application/pdf' });
});

test('To-do-Daten ohne Standardfelder ergänzen und unbekannte Felder schützen', async ({ page }) => {
  await openFixture(page);
  const result = await page.evaluate(data => {
    const todo = { id: 'qa-todo', type: 'todoCard', future: { format: 1 }, values: {
      future: { theme: 'qa' }, items: [{ text: 'QA', future: ['metadata'] }, { done: true }],
    } };
    const legacy = { ...data, mode: 'documentation', modules: [todo] };
    const normalized = normalizeProject(legacy);
    const rejects = candidate => {
      try { normalizeProject(candidate); return false; } catch { return true; }
    };
    return { mode: normalized.mode, module: normalized.modules[0],
      invalid: rejects({ ...legacy, modules: [{ ...todo, values: { items: [{ done: 'yes' }] } }] }),
      unknownType: rejects({ ...legacy, modules: [{ ...todo, type: 'futureCard' }] }),
      // Since v252 OSINT cases may hold To-do cards as well.
      osintRejected: rejects({ ...legacy, mode: 'osint' }),
      idempotent: JSON.stringify(normalized.modules) === JSON.stringify(normalizeProject(normalized).modules) };
  }, fixture);
  expect(result).toMatchObject({ mode: 'documentationReport', invalid: true, unknownType: true, osintRejected: false, idempotent: true, module: {
    type: 'todoCard', future: { format: 1 }, values: { future: { theme: 'qa' }, title: '', includeInReport: false,
      items: [{ text: 'QA', done: false, future: ['metadata'] }, { text: '', done: true }] },
  } });
});

test('OSINT behält seine Personenauswahl und bietet die Checkliste nur als Arbeitshilfe an', async ({ page }) => {
  const osintFixture = { ...fixture, id: 'qa-osint-todo', mode: 'osint', case: { caseNumber: 'QA-OSINT-TODO' }, modules: [
    { id: 'qa-account', type: 'genericAccount', values: { platform: 'QA Dienst', username: 'qa_konto', derivedFromId: 'case-information-root' } },
  ], canvas: { coordinateVersion: 2, positions: { 'qa-account': { x: -280, y: -90 } } } };
  await openFixture(page, osintFixture);
  await page.locator('#canvasQuickAddButton').click();
  const options = page.locator('#canvasContextMenu');
  await expect(options.locator('[data-context-doc]')).toHaveCount(0);
  await expect(options.locator('[data-context-type="person"]')).toBeVisible();
  await options.getByRole('button', { name: '☑ Checkliste' }).click();
  await page.getByRole('button', { name: 'Leere Checkliste' }).click();
  const todo = page.locator('.canvas-todo');
  const title = todo.getByRole('textbox', { name: 'Titel der Checkliste' });
  await expect(title).toBeFocused();
  await title.fill(todoTitle);
  await todo.getByRole('button', { name: /Aufgabe hinzufügen/u }).click();
  await todo.getByRole('textbox', { name: 'Aufgabe 1' }).fill(taskText);
  await todo.getByRole('checkbox', { name: 'Aufgabe 1 erledigt' }).check();
  await expect(todo.locator('[data-todo-progress]')).toHaveText('1/1');
  await expect(todo).not.toHaveClass(/has-type-color/u);

  // Saved and reopened: the OSINT case keeps its To-do card.
  await page.waitForTimeout(900);
  await page.reload();
  await page.locator('.case-card').filter({ hasText: 'QA-OSINT-TODO' }).locator('[data-open-case]').click();
  await expect(page.locator('.canvas-todo [data-todo-progress]')).toHaveText('1/1');

  // Never a report paragraph, proposal, review item or export content.
  await page.locator('[data-work-view="report"]').click();
  const report = page.locator('#previewOverlay');
  const nav = await outline(page);
  await expect(nav.locator('[data-outline-filter=all]')).toHaveText('Alle (1)');
  await nav.locator('[data-outline-filter=all]').click();
  await expect(report).not.toContainText(privateText);
  const leaked = await page.evaluate(() => {
    const todo = project.modules.find(module => module.type === 'todoCard');
    renderPreviewReview();
    return [JSON.stringify(collectReportData()), document.querySelector('#previewReview').textContent,
      Boolean(project.report.graph?.sections?.[todo.id]), todo.values.includeInReport].join(' | ');
  });
  expect(leaked).not.toMatch(privateText);
  expect(leaked).toMatch(/false \| false$/u);

  // The research overview still shows it as a work aid with progress.
  await page.locator('#closePreviewButton').click();
  await page.locator('#canvasOverviewSelect').selectOption('research');
  const overview = page.locator('.research-overview-dialog[open]');
  await expect(overview).toContainText('1/1 erledigt');
  // ... but the PNG export leaves it out (captured before rendering).
  await page.evaluate(() => {
    globalThis.qaOverviewPaper = null;
    globalThis.qaHtml2pdf = globalThis.html2pdf;
    globalThis.html2pdf = () => ({ set() { return this; }, from(paper) { globalThis.qaOverviewPaper = paper.innerHTML; throw new Error('QA stop'); } });
  });
  await overview.locator('[data-overview-export]').click();
  await expect.poll(() => page.evaluate(() => globalThis.qaOverviewPaper !== null)).toBe(true);
  const paper = await page.evaluate(() => { globalThis.html2pdf = globalThis.qaHtml2pdf; return globalThis.qaOverviewPaper; });
  expect(paper).toContain('research-overview-card');
  expect(paper).not.toMatch(privateText);
  await page.keyboard.press('Escape');

  // People are still regular OSINT report entities.
  await page.locator('#canvasQuickAddButton').click();
  await options.locator('[data-context-type="person"]').click();
  await expect(page.locator('[data-inspector-tab="report"]')).toBeVisible();
  await expect(page.locator('#includeInReportDataCheckbox')).toBeChecked();
});

test('Checklisten-Vorlagen speichern Aufgaben in Reihenfolge und legen unabhängige Checklisten an', async ({ page, context }, info) => {
  const osint = { ...fixture, id: 'qa-checklists', mode: 'osint', case: { caseNumber: 'QA-CHECKLISTS' }, modules: [] };
  const address = 'https://example.test/mail?typ=qa&phase=1';
  const linkTask = `Beleg <QA> zuordnen ${address}`;
  await context.route(address, route => route.fulfill({ contentType: 'text/plain', body: 'Synthetische Link-Testseite' }));
  await openFixture(page, osint);
  const plus = page.locator('#canvasQuickAddButton');
  const more = page.locator('.topbar-more > summary');
  const openPicker = async () => {
    await plus.click();
    await page.locator('[data-context-todo]').click();
    return page.getByRole('dialog', { name: 'Checkliste anlegen' });
  };
  const openLibrary = async () => {
    await more.click();
    await page.getByRole('button', { name: 'Checklisten-Vorlagen' }).click();
    return page.getByRole('dialog', { name: 'Checklisten-Vorlagen' });
  };
  let picker = await openPicker();
  await expect(picker).toContainText('Noch keine Checklisten-Vorlagen');
  await picker.getByRole('button', { name: 'Leere Checkliste' }).click();
  const source = page.locator('.canvas-todo').first();
  await source.locator('[data-todo-title]').fill('E-Mail-Recherche');
  await source.locator('[data-todo-add]').click();
  await source.locator('[data-todo-text="0"]').fill('Quelle notieren');
  await source.locator('[data-todo-done="0"]').check();
  await source.locator('[data-todo-add]').click();
  await source.locator('[data-todo-text="1"]').fill(linkTask);
  await expect(source.getByRole('link', { name: 'Webseite öffnen: example.test' })).toHaveAttribute('href', address);
  await source.getByRole('button', { name: 'Als Vorlage speichern' }).click();
  await expect(page.locator('#toast')).toContainText('Checklisten-Vorlage gespeichert');
  await expect(source.locator('[data-todo-done="0"]')).toBeChecked();
  await page.evaluate(() => saveDraft());
  await page.reload();
  if (!(await page.locator('#graphViewport').isVisible())) await page.locator('[data-open-case]').first().click();

  picker = await openPicker();
  await picker.getByRole('searchbox').fill('zuordnen');
  await picker.locator('summary').click();
  await expect(picker.locator('ol li')).toHaveText(['Quelle notieren', linkTask]);
  await picker.screenshot({ path: info.outputPath('checklisten-auswahl-hell.png') });
  await page.evaluate(() => applyTheme('dark'));
  await picker.screenshot({ path: info.outputPath('checklisten-auswahl-dunkel.png') });
  await picker.getByRole('button', { name: 'Verwenden: E-Mail-Recherche' }).click();
  const copy = page.locator('.canvas-todo').last();
  await expect(copy.locator('[data-todo-title]')).toHaveValue('E-Mail-Recherche');
  await expect(copy.locator('[data-todo-text="1"]')).toHaveValue(linkTask);
  await expect(copy.locator('[data-todo-progress]')).toHaveText('0/2');
  await expect(copy.locator('input:checked')).toHaveCount(0);
  const link = copy.getByRole('link', { name: 'Webseite öffnen: example.test' });
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  const [opened] = await Promise.all([context.waitForEvent('page'), link.press('Enter')]);
  await expect(opened.locator('body')).toHaveText('Synthetische Link-Testseite');
  await expect(opened).toHaveURL(address);
  await opened.close();
  await expect(copy.locator('[data-todo-done="1"]')).not.toBeChecked();
  await copy.locator('[data-todo-done="1"]').check();
  await expect(copy.locator('[data-todo-progress]')).toHaveText('1/2');
  await copy.locator('[data-todo-text="1"]').fill('javascript:0 file:///synthetic.txt https://qa@example.test/');
  await expect(copy.getByRole('link')).toHaveCount(0);
  await copy.locator('[data-todo-text="0"]').fill('Nur in diesem Vorgang ergänzt');

  const library = await openLibrary();
  await library.locator('summary').click();
  await expect(library.locator('ol li')).toHaveText(['Quelle notieren', linkTask]);
  await library.getByRole('button', { name: 'Bearbeiten: E-Mail-Recherche' }).click();
  let editor = page.getByRole('dialog', { name: 'Checklisten-Vorlage bearbeiten' });
  await editor.getByRole('textbox', { name: 'Titel' }).fill('E-Mail – Ausgangspunkt');
  await editor.locator('textarea').fill('Quelle notieren\nOffene Fragen festhalten');
  await editor.getByRole('button', { name: 'Speichern' }).click();
  await expect(library.getByRole('button', { name: 'Bearbeiten: E-Mail – Ausgangspunkt' })).toBeVisible();
  await library.getByRole('button', { name: 'Neue Vorlage' }).click();
  editor = page.getByRole('dialog', { name: 'Neue Checklisten-Vorlage' });
  await editor.getByRole('textbox', { name: 'Titel' }).fill('YouTube – Kanalprüfung');
  await editor.locator('textarea').fill('Ausgangslink festhalten');
  await editor.getByRole('button', { name: 'Speichern' }).click();
  await library.getByRole('button', { name: 'Bearbeiten: YouTube – Kanalprüfung' }).click();
  editor = page.getByRole('dialog', { name: 'Checklisten-Vorlage bearbeiten' });
  await editor.getByRole('button', { name: 'Löschen', exact: true }).click();
  await editor.getByRole('button', { name: 'Wirklich löschen?' }).click();
  await expect(library.getByRole('button', { name: 'Bearbeiten: YouTube – Kanalprüfung' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await expect(copy.locator('[data-todo-text="0"]')).toHaveValue('Nur in diesem Vorgang ergänzt');
  await expect(source.locator('[data-todo-done="0"]')).toBeChecked();
});

test('eine Checklisten-Vorlage als JSON exportieren und einzeln wieder importieren', async ({ page }) => {
  await openFixture(page);
  const more = page.locator('.topbar-more > summary');
  const openLibrary = async () => {
    await more.click();
    await page.getByRole('button', { name: 'Checklisten-Vorlagen' }).click();
    return page.getByRole('dialog', { name: 'Checklisten-Vorlagen' });
  };
  let library = await openLibrary();
  const title = 'E-Mail – QA';
  const url = 'https://example.test/mail?q=qa';
  const tasks = ['Ausgangspunkt notieren', `Quelle prüfen ${url}`];
  await library.getByRole('button', { name: 'Neue Vorlage' }).click();
  let editor = page.getByRole('dialog', { name: 'Neue Checklisten-Vorlage' });
  await editor.getByRole('textbox', { name: 'Titel' }).fill(title);
  await editor.locator('textarea').fill(tasks.join('\n'));
  await editor.getByRole('button', { name: 'Speichern' }).click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    library.getByRole('button', { name: `JSON exportieren: ${title}` }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^TraceLine-Checkliste_.*\.json$/u);
  const bytes = await readFile(await download.path());
  const exported = JSON.parse(bytes.toString('utf8'));
  expect(exported).toEqual({ kind: 'traceline-checklist-template', version: 1, title, tasks });

  const input = library.locator('[data-checklist-file]');
  const status = library.getByRole('status');
  const importJson = content => input.setInputFiles({
    name: download.suggestedFilename(), mimeType: 'application/json', buffer: content,
  });
  await importJson(bytes);
  await expect(status).toHaveText('Diese Checklisten-Vorlage ist bereits vorhanden.');
  await expect(library.locator('.checklist-library-row')).toHaveCount(1);

  await library.getByRole('button', { name: `Bearbeiten: ${title}` }).click();
  editor = page.getByRole('dialog', { name: 'Checklisten-Vorlage bearbeiten' });
  await editor.locator('textarea').fill('Lokale Variante');
  await editor.getByRole('button', { name: 'Speichern' }).click();
  await expect(editor).toHaveCount(0);
  await importJson(bytes);
  await expect(status).toHaveText('Checklisten-Vorlage importiert.');
  await expect(library.locator('.checklist-library-row')).toHaveCount(2);
  await importJson(Buffer.from(JSON.stringify({ ...exported, version: 2 })));
  await expect(status).toHaveText('Diese Version der Checklisten-Datei wird hier nicht unterstützt.');
  await importJson(Buffer.from(JSON.stringify({ ...exported, tasks: [{ text: 'QA', done: true }] })));
  await expect(status).toContainText('Ungültige oder zu große Checklisten-Vorlagen');
  await expect(library.locator('.checklist-library-row')).toHaveCount(2);

  await page.reload();
  library = await openLibrary();
  await expect(library.locator('.checklist-library-row')).toHaveCount(2);
  await library.getByRole('button', { name: 'Schließen' }).click();
  if (!(await page.locator('#graphViewport').isVisible())) await page.locator('[data-open-case]').first().click();
  await page.locator('#canvasQuickAddButton').click();
  await page.locator('#canvasContextMenu [data-context-doc="todo"]').click();
  const picker = page.getByRole('dialog', { name: 'Checkliste anlegen' });
  await picker.getByRole('searchbox').fill(url);
  await picker.getByRole('button', { name: `Verwenden: ${title}` }).click();
  const card = page.locator('.canvas-todo');
  await expect(card.getByRole('link')).toHaveAttribute('href', url);
  await expect(card.locator('[data-todo-progress]')).toHaveText('0/2');
});
