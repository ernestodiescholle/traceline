// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Verknüpfungseditor (Schritt 2 "Verknüpfung und Bericht vereinfachen"):
// order of the controls, "Was führte zu diesem Fund?" from input to proposal,
// persistence, the relation type hint, extra connections and clean-up.
// Synthetic data only.
import { openPart } from './live-report-helpers.mjs';
import { test, expect } from './workspace-test-fixture.mjs';

async function seed(page) {
  await page.addInitScript(() => {
    const module = (id, type, values, extra = {}) => ({ id, type, autoText: false, narrative: `Bisheriger Text ${id}.`, images: [], attachments: [], ...extra,
      values: { includeInReport: true, attributionStatus: 'existenceOnly', ...values } });
    const fixture = { id: 'editor-qa', version: 6, case: { caseNumber: 'EDITOR-QA' }, canvas: { coordinateVersion: 2, positions: {},
      connections: [{ id: 'x1', sourceId: 'user', targetId: 'pay', relationType: 'derived', relationBasis: [], includeInReport: true,
        relationEvaluation: { version: 1, sourceId: 'user', targetId: 'pay', status: 'existenceOnly' } }] },
      modules: [
        module('mail', 'email', { email: 'probe@example.test' }),
        module('user', 'usernameEntity', { username: 'probe77' }),
        module('pay', 'genericAccount', { platform: 'PayPal', username: 'probe@example.test', derivedFromId: 'mail', relationType: 'registeredWith', relationBasis: [],
          relationEvaluation: { version: 1, sourceId: 'mail', targetId: 'pay', status: 'existenceOnly' } }),
        module('tt', 'tiktok', { username: 'probe77', derivedFromId: 'user', relationType: 'derived', relationBasis: ['username'],
          relationEvaluation: { version: 1, sourceId: 'user', targetId: 'tt', status: 'probable' } }),
        module('place', 'location', { location: 'Musterstraße 1, Musterstadt', derivedFromId: 'tt', relationType: 'published', relationBasis: ['location'],
          relationEvaluation: { version: 1, sourceId: 'tt', targetId: 'place', status: 'existenceOnly' } }),
      ] };
    if (!localStorage.getItem('osint-berichtsbaukasten.cases.v2')) localStorage.setItem('osint-berichtsbaukasten.cases.v2', JSON.stringify({ version: 6, activeCaseId: fixture.id, cases: [fixture] }));
  });
  await page.goto('/'); await page.locator('[data-open-case="editor-qa"]').click();
}
const finding = 'Die Kontowiederherstellung bei PayPal zeigte einen Kontohinweis zur E-Mail-Adresse.';
const proposal = (page, id) => page.evaluate(id => project.report.graph.sections[id]?.proposal?.text || '', id);

test('editor order: type and grade in view, features and finding, arrow styling folded away', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => { selectedEdgeTargetId = 'pay'; selectedExtraConnectionId = null; openModuleDetails('pay', 'relation'); });
  const box = page.locator('#inspector [data-primary-relation]');
  for (const selector of ['#derivedFromSelect', '#relationTypeSelect', '#attributionStatusSelect', '#relationFindingInput', '#primaryRelationReportCheckbox']) await expect(box.locator(selector)).toBeVisible();
  // Type before grade before features before finding: the order of the decision.
  const order = await box.evaluate(root => ['#relationTypeSelect', '#attributionStatusSelect', '[data-relation-features]', '#primaryRelationReportCheckbox', '#relationFindingInput', '.arrow-appearance']
    .map(selector => root.querySelector(selector)).map((node, index, all) => index === 0 || (all[index - 1].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) > 0));
  expect(order.every(Boolean)).toBe(true);
  await expect(box.locator('#connectionLabelInput')).toBeHidden();
  await openPart(page,'relation');
  await expect(box.locator('#connectionLabelInput')).toBeVisible();
  // No feature and no grade: the list stays folded. With "wahrscheinlich" a
  // feature is needed for the report, so the list opens by itself.
  await expect(box.locator('.relation-feature-more')).not.toHaveAttribute('open', '');
  await box.locator('#attributionStatusSelect').selectOption('probable');
  await expect(page.locator('#inspector [data-primary-relation] .relation-feature-more')).toHaveAttribute('open', '');
  await box.locator('[data-relation-basis="email"]').check();
  // Checked in place (nothing jumps away under the pointer); the next time the
  // connection is opened the chosen feature stands in front.
  await page.evaluate(() => renderInspector());
  await expect(box.locator('.relation-feature-chosen [data-relation-basis="email"]')).toBeChecked();
  await expect(box.locator('.relation-feature-more')).not.toHaveAttribute('open', '');
  // The only "Im Bericht ausgeben" duplicate stays untouched by this step.
  await expect(page.locator('#inspector [data-account-holder-scope]')).toHaveCount(0);
});

test('finding: typed once, proposal after leaving the field, own text kept, persisted, basis lists it, cleared on unlink', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => { selectedEdgeTargetId = 'pay'; selectedExtraConnectionId = null; openModuleDetails('pay', 'relation'); });
  await page.locator('#relationFindingInput').fill(finding);
  await page.locator('#relationFindingInput').blur();
  // A proposal with the sentence right after its connection; the used text stays.
  await expect.poll(() => proposal(page, 'pay')).toContain(finding);
  const text = await proposal(page, 'pay');
  // Own connection sentence, then the finding, then the limitation of that pair.
  expect(text).toMatch(new RegExp(`registriert\\. ${finding.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} Belegt ist damit nur das Bestehen des Kontos\\.`, 'u'));
  expect(await page.evaluate(() => project.modules.find(m => m.id === 'pay').narrative)).toBe('Bisheriger Text pay.');
  await page.locator('[data-inspector-tab="report"]').click();
  await page.locator('#inspector .report-basis > summary').click();
  await expect(page.locator('#inspector .report-basis')).toContainText('Was zum Fund führte');
  await expect(page.locator('#inspector .report-basis')).toContainText(finding);
  await page.evaluate(() => saveDraft());
  await page.reload(); await page.locator('[data-open-case="editor-qa"]').click();
  expect(await page.evaluate(() => project.modules.find(m => m.id === 'pay').values.relationFinding)).toBe(finding);
  await page.evaluate(() => { selectedEdgeTargetId = 'pay'; selectedExtraConnectionId = null; openModuleDetails('pay', 'relation'); });
  await expect(page.locator('#relationFindingInput')).toHaveValue(finding);
  await openPart(page,'relation');
  await page.locator('#disconnectRelationButton').click();
  expect(await page.evaluate(() => Object.hasOwn(project.modules.find(m => m.id === 'pay').values, 'relationFinding'))).toBe(false);
});

test('extra connection keeps its own finding; chooser names type and report status; rewiring carries it', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => { selectedExtraConnectionId = 'x1'; selectedEdgeTargetId = null; openModuleDetails('pay', 'relation'); });
  const chooser = page.locator('#relationEditorChoice');
  await expect(chooser.locator('option[value="extra:x1"]')).toHaveText(/führte zu .*· im Bericht$/u);
  await page.locator('#relationFindingInput').fill('Die Suche nach dem Benutzernamen ergab einen Treffer bei PayPal.');
  await page.locator('#relationFindingInput').blur();
  expect(await page.evaluate(() => project.canvas.connections.find(c => c.id === 'x1').finding)).toBe('Die Suche nach dem Benutzernamen ergab einen Treffer bei PayPal.');
  expect(await page.evaluate(() => project.modules.find(m => m.id === 'pay').values.relationFinding)).toBeUndefined();
  await chooser.selectOption('primary:pay');
  await expect(page.locator('#relationFindingInput')).toHaveValue('');
  // Moving a primary connection onto a finding that already has one makes it
  // an extra connection: its finding moves along, nothing stays behind.
  await page.evaluate(() => { project.modules.find(m => m.id === 'place').values.relationFinding = 'Ein Beitrag zeigte ein Gebäude in der Musterstraße.'; rewireCanvasConnection('primary', 'place', 'target', 'pay', 'left'); });
  const moved = await page.evaluate(() => ({ extra: project.canvas.connections.find(c => c.sourceId === 'tt' && c.targetId === 'pay')?.finding, left: project.modules.find(m => m.id === 'place').values.relationFinding }));
  expect(moved).toEqual({ extra: 'Ein Beitrag zeigte ein Gebäude in der Musterstraße.', left: undefined });
});

test('"veröffentlichte" to a place shows a type hint at the connection; choosing "führte zu" clears it', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => { selectedEdgeTargetId = 'place'; selectedExtraConnectionId = null; openModuleDetails('place', 'relation'); });
  const hint = page.locator('#inspector [data-relation-hint="TYPE_CLAIMS_MORE"]');
  await expect(hint).toBeVisible();
  await expect(hint).toContainText('Ergab sich aus / führte zu');
  // The type is the analyst's decision: the hint changes nothing by itself.
  expect(await page.evaluate(() => project.modules.find(m => m.id === 'place').values.relationType)).toBe('published');
  await page.locator('#relationTypeSelect').selectOption('derived');
  await expect(page.locator('#inspector [data-relation-hint="TYPE_CLAIMS_MORE"]')).toHaveCount(0);
});

test('legacy finding values are normalized on import; invalid ones are dropped', async ({ page }) => {
  await seed(page);
  const result = await page.evaluate(() => {
    const item = normalizeProject({ version: 6, modules: [
      { id: 'a', type: 'email', values: { email: 'a@example.test' } },
      { id: 'b', type: 'email', values: { email: 'b@example.test', derivedFromId: 'a', relationFinding: '  zwei   Leerzeichen  ' } },
      { id: 'c', type: 'email', values: { email: 'c@example.test', derivedFromId: 'a', relationFinding: 42 } },
    ], canvas: { connections: [{ id: 'e', sourceId: 'a', targetId: 'c', finding: 'x'.repeat(900) }, { id: 'f', sourceId: 'b', targetId: 'c', finding: '' }] } });
    return { b: item.modules[1].values.relationFinding, c: Object.hasOwn(item.modules[2].values, 'relationFinding'),
      e: item.canvas.connections[0].finding.length, f: Object.hasOwn(item.canvas.connections[1], 'finding') };
  });
  expect(result).toEqual({ b: 'zwei Leerzeichen', c: false, e: 500, f: false });
});
