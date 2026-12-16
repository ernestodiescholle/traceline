// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

// Real pointer and keyboard paths for the review findings F1, F2, F4, F6 and
// F15. All data is synthetic; selection state is never prepared by script.
async function canvas(page, modules, connections, positions) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(({ modules, connections, positions }) => {
    project = normalizeProject({ id: 'review-fixes-synthetic', version: 6, case: { caseNumber: 'SYNTHETIC-REVIEW', providedInfo: 'Künstliche Ausgangsangabe.' },
      modules: modules.map(m => ({ ...m, values: { includeInReport: true, ...m.values }, narrative: `Bewusst verwendeter Text ${m.id}.`, autoText: false, images: [], attachments: [] })),
      canvas: { connections, positions: { 'case-information-root': { x: -900, y: -600 }, ...positions }, coordinateVersion: 2 } });
    workView = 'canvas';
    syncReportGraph();
    showWorkarea();
    renderCanvas();
  }, { modules, connections, positions });
  await page.evaluate(() => fitCanvasToView('auto'));
}
// Outside full screen an edge click selects; the user opens "Details".
async function openDetails(page) {
  await page.locator('#toggleInspectorPanelButton').click();
  await page.evaluate(() => fitCanvasToView('auto'));
}

// A visible screen point whose topmost element belongs to exactly this edge.
async function edgePoint(page, attribute, id) {
  return page.evaluate(({ attribute, id }) => {
    const path = [...document.querySelectorAll(`.graph-edge-hitbox[${attribute}]`)].find(item => item.getAttribute(attribute) === id);
    if (!path) throw new Error(`edge ${id} missing`);
    for (const fraction of [.5, .4, .6, .3, .7, .35, .65]) {
      const p = path.getPointAtLength(path.getTotalLength() * fraction), q = new DOMPoint(p.x, p.y).matrixTransform(path.getScreenCTM());
      const hit = document.elementFromPoint(q.x, q.y)?.closest('[data-edge-select], [data-extra-edge-select]');
      if (hit?.getAttribute(attribute) === id) return { x: q.x, y: q.y };
    }
    return null;
  }, { attribute, id });
}
const relationPanel = page => page.locator('#inspector [data-inspector-panel="relation"]');

test('F1 context menu, Escape and a toggling click never leave another relation editable', async ({ page }) => {
  await canvas(page, [
    { id: 'S1', type: 'instagram', values: { username: 'probe.eins' } },
    { id: 'S2', type: 'facebook', values: { profileName: 'Probe Zwei' } },
    { id: 'T', type: 'xProfile', values: { username: 'probe_ziel', derivedFromId: 'S1', relationType: 'derived', relationBasis: ['username'],
      relationEvaluation: { version: 1, sourceId: 'S1', targetId: 'T', status: 'probable' } } },
  ], [{ id: 'E', sourceId: 'S2', targetId: 'T', relationType: 'linked', includeInReport: true, relationBasis: ['profileImage'] }],
  { S1: { x: 0, y: 0 }, S2: { x: 0, y: 520 }, T: { x: 760, y: 260 } });
  let primary = await edgePoint(page, 'data-edge-select', 'T');
  expect(primary).not.toBeNull();
  await page.mouse.click(primary.x, primary.y);
  await openDetails(page);
  primary = await edgePoint(page, 'data-edge-select', 'T');
  const extra = await edgePoint(page, 'data-extra-edge-select', 'E');
  expect(primary).not.toBeNull(); expect(extra).not.toBeNull();
  await expect(relationPanel(page)).toBeVisible();
  await expect(relationPanel(page)).toHaveAttribute('data-relation-id', 'primary:T');
  await page.mouse.click(extra.x, extra.y, { button: 'right' });
  await expect(page.locator('#canvasContextMenu')).toBeVisible();
  await page.keyboard.press('Escape');
  // Same spot again: "Verbindung lösen" may now lie under the pointer.
  await page.mouse.click(extra.x, extra.y);
  expect(await page.evaluate(() => project.canvas.connections.map(edge => edge.id))).toEqual(['E']);
  // The click on E must never leave P's form open as if it were E.
  const shown = await relationPanel(page).isVisible() ? await relationPanel(page).getAttribute('data-relation-id') : 'none';
  expect(['extra:E', 'none']).toContain(shown);
  if (shown === 'none') { const point = await edgePoint(page, 'data-extra-edge-select', 'E'); await page.mouse.click(point.x, point.y); }
  await expect(relationPanel(page)).toHaveAttribute('data-relation-id', 'extra:E');
  const before = await page.evaluate(() => JSON.stringify(project.modules.find(m => m.id === 'T').values));
  await page.locator('#extraRelationStatusSelect').selectOption('definite');
  expect(await page.evaluate(() => JSON.stringify(project.modules.find(m => m.id === 'T').values))).toBe(before);
  expect(await page.evaluate(() => project.canvas.connections[0].relationEvaluation)).toMatchObject({ sourceId: 'S2', targetId: 'T', status: 'definite' });
  // Clicking P again edits P, and only P.
  primary = await edgePoint(page, 'data-edge-select', 'T');
  await page.mouse.click(primary.x, primary.y);
  await expect(relationPanel(page)).toHaveAttribute('data-relation-id', 'primary:T');
  await page.locator('#attributionStatusSelect').selectOption('definite');
  expect(await page.evaluate(() => project.modules.find(m => m.id === 'T').values.relationEvaluation)).toMatchObject({ sourceId: 'S1', status: 'definite' });
  expect(await page.evaluate(() => project.canvas.connections[0].relationEvaluation.status)).toBe('definite');
});

test('F17 removing a relation from the canvas needs a second deliberate click', async ({ page }) => {
  await canvas(page, [
    { id: 'A', type: 'instagram', values: { username: 'probe.a' } },
    { id: 'B', type: 'facebook', values: { profileName: 'Probe B' } },
  ], [{ id: 'AB', sourceId: 'A', targetId: 'B', relationType: 'linked', includeInReport: true }], { A: { x: 0, y: 0 }, B: { x: 820, y: 200 } });
  const point = await edgePoint(page, 'data-extra-edge-select', 'AB');
  await page.mouse.click(point.x, point.y);
  const remove = page.locator('[data-remove-extra-edge="AB"]');
  await remove.dispatchEvent('click');
  expect(await page.evaluate(() => project.canvas.connections.length)).toBe(1);
  await expect(remove).toContainText('Wirklich lösen?');
  await page.locator('[data-remove-extra-edge="AB"]').dispatchEvent('click');
  expect(await page.evaluate(() => project.canvas.connections.length)).toBe(0);
});

test('F2 opposite relations A→B and B→A are separately clickable, labels included', async ({ page }) => {
  await canvas(page, [
    { id: 'A', type: 'instagram', values: { username: 'probe.a' } },
    { id: 'B', type: 'facebook', values: { profileName: 'Probe B', derivedFromId: 'A', relationType: 'derived', relationBasis: ['username'] } },
  ], [{ id: 'BA', sourceId: 'B', targetId: 'A', relationType: 'linked', includeInReport: true, relationBasis: ['profileImage'], connectionLabel: 'Rückweg Probe' }],
  { A: { x: 0, y: 0 }, B: { x: 820, y: 0 } });
  // Only which relation the (rendered) editor is bound to matters here.
  const forward = await edgePoint(page, 'data-edge-select', 'B');
  const backward = await edgePoint(page, 'data-extra-edge-select', 'BA');
  await page.mouse.click(forward.x, forward.y);
  expect(forward, 'A→B has its own visible hit point').not.toBeNull();
  expect(backward, 'B→A has its own visible hit point').not.toBeNull();
  await expect(relationPanel(page)).toHaveAttribute('data-relation-id', 'primary:B');
  await page.mouse.click(backward.x, backward.y);
  await expect(relationPanel(page)).toHaveAttribute('data-relation-id', 'extra:BA');
  const label = page.locator('.graph-edge-label[data-extra-edge-select="BA"]');
  await expect(label).toHaveCount(1);
  await page.mouse.click(forward.x, forward.y);
  const box = await label.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(relationPanel(page)).toHaveAttribute('data-relation-id', 'extra:BA');
});

test('F15 imported connections without or with duplicate ids get distinct ids', async ({ page }) => {
  await page.goto('/');
  const ids = await page.evaluate(() => normalizeProject({ version: 6, modules: [
    { id: 'A', type: 'instagram', values: {} }, { id: 'B', type: 'facebook', values: {} }, { id: 'C', type: 'xProfile', values: {} },
  ], canvas: { connections: [{ sourceId: 'A', targetId: 'B' }, { id: '', sourceId: 'B', targetId: 'C' }, { id: 'same', sourceId: 'A', targetId: 'C' }, { id: 'same', sourceId: 'C', targetId: 'A' }] } })
    .canvas.connections.map(edge => edge.id));
  expect(ids.every(id => typeof id === 'string' && id.length)).toBe(true);
  expect(new Set(ids).size).toBe(4);
  expect(ids[2]).toBe('same');
});

async function acceptedPair(page, extraValues = {}) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(extraValues => {
    project = normalizeProject({ id: 'review-report-synthetic', version: 6, case: { caseNumber: 'SYNTHETIC-REPORT' },
      modules: [
        { id: 'S', type: 'instagram', values: { username: 'probe.quelle' } },
        { id: 'T', type: 'facebook', values: { profileName: 'Probe Ziel', profileId: '4711', ...extraValues } },
      ].map(m => ({ ...m, values: { includeInReport: true, ...m.values }, narrative: `Bewusst verwendeter Text ${m.id}.`, autoText: false, images: [], attachments: [] })),
      canvas: { connections: [], positions: {}, coordinateVersion: 2 } });
    workView = 'canvas'; syncReportGraph(); showWorkarea();
    Object.assign(project.modules[1].values, { derivedFromId: 'S', relationType: 'derived', relationBasis: ['profileImage'],
      relationEvaluation: { version: 1, sourceId: 'S', targetId: 'T', status: 'probable' } });
    syncReportGraph();
    openModuleDetails('T', 'report');
  }, extraValues);
  await page.locator('#inspector [data-graph-proposal="T"] [data-graph-accept]').click();
  await expect.poll(() => page.evaluate(() => project.report.graph.sections.T.status)).toBe('CURRENT');
}

test('F4 typing in the report text never acknowledges a pending research update', async ({ page }) => {
  await acceptedPair(page);
  const accepted = await page.evaluate(() => project.modules[1].narrative);
  await page.evaluate(() => openModuleDetails('T', 'relation'));
  await page.locator('#attributionStatusSelect').selectOption('definite');
  await page.evaluate(() => openModuleDetails('T', 'report'));
  const pending = await page.evaluate(() => project.report.graph.sections.T.proposal?.text);
  expect(pending).toMatch(/eindeutig/);
  const narrative = page.locator('#module-narrative');
  await narrative.click();
  await narrative.evaluate(element => element.setSelectionRange(element.value.length, element.value.length));
  await page.keyboard.type(' Tippfehler korrigiert.');
  const state = await page.evaluate(() => ({ entry: project.report.graph.sections.T, text: project.modules[1].narrative }));
  expect(state.text).toBe(`${accepted} Tippfehler korrigiert.`);
  expect(state.entry.proposal?.text).toBe(pending);
  expect(state.entry.status).not.toBe('CURRENT');
  await expect(page.locator('#inspector [data-graph-proposal="T"]')).toContainText('Aktualisierung verfügbar');
  // Only the explicit decision closes the update.
  await page.locator('#inspector [data-graph-proposal="T"] [data-graph-accept]').click();
  await expect.poll(() => page.evaluate(() => project.report.graph.sections.T.status)).toBe('CURRENT');
  await expect.poll(() => page.evaluate(() => project.modules[1].narrative)).toBe(pending);
});

test('F6 a released statement can be withdrawn without touching the used text', async ({ page }) => {
  await acceptedPair(page, { reportManualFacts: ['Das Probe-Profil war zum Abrufzeitpunkt öffentlich einsehbar.'] });
  const text = await page.evaluate(() => project.modules[1].narrative);
  expect(text).toContain('öffentlich einsehbar');
  const released = page.locator('#inspector [data-graph-proposal="T"] .report-released-statements');
  await released.locator('summary').click();
  await released.getByRole('button', { name: 'Freigabe zurückziehen' }).click();
  const state = await page.evaluate(() => ({ facts: project.modules[1].values.reportManualFacts, text: project.modules[1].narrative, entry: project.report.graph.sections.T }));
  expect(state.facts).toEqual([]);
  expect(state.text).toBe(text);
  expect(state.entry.proposal?.text || '').not.toContain('öffentlich einsehbar');
  await expect(page.locator('#inspector [data-graph-proposal="T"] .report-released-statements')).toHaveCount(0);
});

test('F4 delayed notice preserves an in-progress click on the updated proposal', async ({page}) => {
  await acceptedPair(page);
  await page.clock.install({ time: new Date('2026-01-01T12:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T12:01:00Z'));
  await page.evaluate(() => openModuleDetails('T', 'relation'));
  await page.locator('#attributionStatusSelect').selectOption('definite');
  await page.evaluate(() => openModuleDetails('T', 'report'));
  const pending = await page.evaluate(() => project.report.graph.sections.T.proposal?.text);
  expect(pending).toMatch(/eindeutig/);
  const accept = page.locator('#inspector [data-graph-proposal="T"] [data-graph-accept]');
  await accept.hover();
  await page.mouse.down();
  await page.clock.runFor(500);
  await page.mouse.up();
  await page.clock.resume();
  await expect.poll(() => page.evaluate(() => project.modules[1].narrative)).toBe(pending);
  expect(await page.evaluate(() => project.report.graph.sections.T.status)).toBe('CURRENT');
});
