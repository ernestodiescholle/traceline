// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { expect, test } from './workspace-test-fixture.mjs';

const card = (id, parent = '', date = '') => ({
  id, type: 'docCard', values: { title: 'QA ' + id, derivedFromId: parent, cardDate: date },
});
const person = (id, name, parent = '') => ({
  id, type: 'person', values: { name, derivedFromId: parent },
});
const edge = (sourceId, targetId) => ({
  id: sourceId + '-' + targetId, sourceId, targetId, relationType: 'derived', includeInReport: true,
});
const fixture = (name, modules, connections = [], mode = 'documentationReport') => ({
  id: name, version: 6, mode, case: { caseNumber: name }, modules,
  canvas: { coordinateVersion: 2, positions: Object.fromEntries(modules.map((item, index) => [item.id, { x: index * 350, y: 200 }])), connections },
});

async function importCases(page, cases) {
  await page.goto('/');
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#projectFileInput').setInputFiles({
    name: 'v248-synthetisch.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ kind: 'osint-case-archive', cases })),
  });
  await expect(page.locator('[data-open-case]')).toHaveCount(cases.length);
}

async function openCase(page, name) {
  await page.locator('.case-card').filter({ hasText: name }).locator('[data-open-case]').click();
  await expect(page.locator('#graphViewport')).toBeVisible();
}

async function openOverview(page) {
  await page.locator('#canvasOverviewSelect').selectOption('research');
  return page.locator('.research-overview-dialog[open]');
}

test('zwei Ausgangslagen behalten die Nummerierung des Berichts', async ({ page }) => {
  const number = 'QA-V248-FOLGE';
  await importCases(page, [fixture(number, [
    card('a', '', '2026-01-01'), card('b', 'a'), card('c', '', '2026-01-02'), card('d', 'c'),
  ])]);
  await openCase(page, number);
  const reportOrder = await page.evaluate(() => InvestigationReport.buildOutline(project).entries.map(entry => entry.card.id));
  expect(reportOrder).toEqual(['a', 'b', 'c', 'd']);
  const dialog = await openOverview(page);
  const rows = await dialog.locator('[data-overview-step]').evaluateAll(elements => elements.map(node => [node.dataset.overviewStep, node.dataset.overviewNode]));
  expect(rows).toEqual([['1', 'a'], ['2', 'b'], ['3', 'c'], ['4', 'd']]);
  const pngProjection = await page.evaluate(() => {
    const template = document.createElement('template');
    template.innerHTML = overviewTimelineMarkup(project, { forExport: true });
    return [...template.content.querySelectorAll('[data-overview-step]')].map(node => node.dataset.overviewStep);
  });
  expect(pngProjection).toEqual(['1', '2', '3', '4']);
});

test('gleichnamige Personenkarten bleiben in der Seitenspalte getrennt', async ({ page }) => {
  const number = 'QA-V248-NAMEN';
  await importCases(page, [fixture(number, [card('a'), card('b', 'a'), person('p1', 'QA Namensgleich'), person('p2', 'QA Namensgleich')],
    [edge('p1', 'a'), edge('p2', 'b')])]);
  await openCase(page, number);
  const dialog = await openOverview(page);
  const side = dialog.locator('.overview-side');
  await expect(side.locator('[data-overview-node="p1"]')).toContainText('Nr. 1');
  await expect(side.locator('[data-overview-node="p1"]')).not.toContainText('Nr. 1, 2');
  await expect(side.locator('[data-overview-node="p2"]')).toContainText('Nr. 2');
  await side.locator('[data-overview-node="p2"]').click();
  await expect(page.locator('.overview-entity-dialog[open]')).toContainText('QA Namensgleich');
});

test('eine begonnene Löschbestätigung gilt nicht in einem anderen Vorgang', async ({ page }) => {
  const cases = ['QA-V248-ORIGINAL', 'QA-V248-KOPIE'].map(name => {
    const data = fixture(name, [card('a'), card('b', 'a')]);
    data.modules[0].values.stepKind = 'eigen:gemeinsam';
    data.investigation = { vocabulary: { steps: [{ id: 'gemeinsam', label: 'QA Eigene Art', color: '#225588' }], arrows: [] } };
    return data;
  });
  await importCases(page, cases);
  await openCase(page, cases[0].id);
  const remove = page.locator('#inspector [data-doc-custom-current="stepKind"] [data-doc-custom-remove]');
  await page.evaluate(() => openModuleDetails('a', 'data'));
  await remove.click();
  await expect(remove).toHaveText(/Wirklich löschen/u);
  await page.locator('#backToCasesButton').click();
  await openCase(page, cases[1].id);
  await page.evaluate(() => openModuleDetails('a', 'data'));
  await expect(remove).toHaveText('Löschen');
  await remove.click();
  await expect(remove).toHaveText(/Wirklich löschen/u);
  const retained = await page.evaluate(() => caseStore.cases.map(item => [item.case.caseNumber, item.modules[0].values.stepKind ?? '']));
  expect(retained).toEqual([['QA-V248-ORIGINAL', 'eigen:gemeinsam'], ['QA-V248-KOPIE', 'eigen:gemeinsam']]);
});

test('Rückpfeile bleiben in der SVG-Zeichenfläche', async ({ page }) => {
  await page.setViewportSize({ width: 1050, height: 750 });
  const number = 'QA-V248-RUECKWEG';
  const sources = Array.from({ length: 8 }, (_, index) => person('parent-' + index, 'QA Ausgang ' + index, 'case-information-root'));
  const targets = sources.map(({ id }, index) => person('child-' + index, 'QA Fund ' + index, id));
  await importCases(page, [fixture(number, [...sources, ...targets], targets.map(({ id }, index) => edge(id, sources[index].id)), 'osint')]);
  await openCase(page, number);
  const dialog = await openOverview(page);
  const cutting = await dialog.locator('.research-overview-path svg').evaluate(svg => {
    const limit = Number(svg.getAttribute('width'));
    return [...svg.querySelectorAll('[data-overview-from]')].filter(path => {
      const bounds = path.getBBox();
      return bounds.x + bounds.width > limit + 1;
    }).map(path => path.dataset.overviewFrom + ' → ' + path.dataset.overviewTo);
  });
  expect(cutting).toEqual([]);
});
