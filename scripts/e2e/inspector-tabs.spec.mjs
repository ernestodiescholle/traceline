// SPDX-License-Identifier: GPL-3.0-or-later
// Details panel: "Bericht" follows the report editor, "Verknüpfung" asks three questions. Synthetic data only.
import { test, expect } from './workspace-test-fixture.mjs';

async function seed(page, { llm = false, change = '' } = {}) {
  await page.addInitScript(({ llm }) => {
    const module = (id, type, values) => ({ id, type, autoText: false, narrative: `Bisheriger Text ${id}.`, images: [], attachments: [],
      values: { includeInReport: true, attributionStatus: 'existenceOnly', ...values } });
    const fixture = { id: 'tabs-qa', version: 6, case: { caseNumber: 'TABS-QA' }, canvas: { coordinateVersion: 2, positions: {}, connections: [] },
      modules: [module('user', 'usernameEntity', { username: 'probe77' }),
        module('tt', 'tiktok', { username: 'probe77', derivedFromId: 'user', relationType: 'derived', relationBasis: [],
          relationEvaluation: { version: 1, sourceId: 'user', targetId: 'tt', status: 'definite' } }),
        module('free', 'email', { email: 'probe@example.test' })] };
    if (!localStorage.getItem('osint-berichtsbaukasten.cases.v2')) {
      localStorage.setItem('osint-berichtsbaukasten.cases.v2', JSON.stringify({ version: 6, activeCaseId: fixture.id, cases: [fixture] }));
      if (llm) localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    }
  }, { llm });
  await page.goto('/');
  await page.locator('[data-open-case="tabs-qa"]').click();
  await page.evaluate(change => {
    profileStore.phrases = [{ id: 'p1', title: 'Einstieg', category: '', text: 'Fester Satz aus dem Baustein.' }];
    syncReportGraph();
    if (change) { project.modules.find(m => m.id === 'tt').values.username = change; syncReportGraph(); }
  }, change);
}
const show = (page, id, tab) => page.evaluate(([id, tab]) => { selectedExtraConnectionId = null; selectedEdgeTargetId = null; openModuleDetails(id, tab); }, [id, tab]);
const text = (page, id) => page.evaluate(id => project.modules.find(m => m.id === id).narrative, id);

test('a phrase goes to the caret, or to the end without one', async ({ page }) => {
  await seed(page);
  await show(page, 'tt', 'report');
  const panel = page.locator('[data-inspector-panel=report]'), field = panel.locator('#module-narrative');
  const insert = async () => {
    await panel.getByRole('button', { name: 'Baustein einfügen …' }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Einfügen', exact: true }).click();
  };
  await insert();
  await expect(field).toHaveValue('Bisheriger Text tt. Fester Satz aus dem Baustein.');
  await expect(field).toBeFocused();
  await field.fill('Anfang Ende');
  await field.evaluate(node => node.setSelectionRange(6, 6));
  await insert();
  await expect(field).toHaveValue('Anfang Fester Satz aus dem Baustein. Ende');
  expect(await text(page, 'tt')).toBe('Anfang Fester Satz aus dem Baustein. Ende');
  expect(await text(page, 'user')).toBe('Bisheriger Text user.');
});

test('heading and text are edited together and reach the document', async ({ page }) => {
  await seed(page);
  await show(page, 'tt', 'report');
  const heading = page.getByLabel('Überschrift im Bericht');
  const automatic = await heading.getAttribute('placeholder');
  await expect(heading).toHaveValue('');
  await heading.fill('Eigene Überschrift');
  await page.locator('[data-inspector-panel=report]').getByRole('button', { name: 'Im Dokument öffnen' }).click();
  const block = page.locator('[data-live-id=tt]');
  await expect(block.locator('.document-heading')).toHaveText('Eigene Überschrift');
  await expect(block).toHaveClass(/document-current/);
  await page.locator('#closePreviewButton').click();
  await show(page, 'tt', 'report');
  await heading.fill('');
  expect(await page.evaluate(() => usedReportHeading(project.modules.find(m => m.id === 'tt')))).toBe(automatic);
});

test('an open change stands above the text as a comparison and is decided there', async ({ page }) => {
  await seed(page, { change: 'neu_77' });
  await show(page, 'tt', 'report');
  const panel = page.locator('[data-inspector-panel=report]');
  const above = () => panel.evaluate(root => Boolean(root.querySelector('[data-graph-proposal]').compareDocumentPosition(root.querySelector('#module-narrative')) & Node.DOCUMENT_POSITION_FOLLOWING));
  expect(await above()).toBe(true);
  await expect(panel.locator('.graph-proposal-text')).toContainText('neu_77');
  await expect(panel.getByRole('button', { name: 'Bisherigen Text bestätigen' })).toBeVisible();
  await panel.getByRole('button', { name: 'Vorschlag übernehmen' }).click();
  await expect(panel.locator('#module-narrative')).toHaveValue(/neu_77/);
  expect(await above()).toBe(false);
  await expect(panel).toContainText('Berichtstext aktuell');
});

test('the missing feature is one click away from the hint', async ({ page }) => {
  await seed(page);
  await show(page, 'tt', 'report');
  await page.locator('[data-inspector-panel=report]').getByRole('button', { name: 'Merkmal ergänzen' }).click();
  const relation = page.locator('[data-inspector-panel=relation]');
  await expect(relation).toBeVisible();
  await expect(relation.locator('[data-relation-hint=GRADE_WITHOUT_FEATURE]')).toBeVisible();
  await relation.locator('[data-relation-basis=username]').check();
  await show(page, 'tt', 'report');
  await expect(page.getByRole('button', { name: 'Merkmal ergänzen' })).toHaveCount(0);
  // The same hint leads to the same place inside the report editor.
  await page.evaluate(() => { project.modules.find(m => m.id === 'tt').values.relationBasis = []; syncReportGraph(); renderModules(); return loadReportPreview('tt', true); });
  await page.evaluate(() => DocumentEditor.reviewChange('tt') ?? DocumentEditor.openReview(project.modules.find(m => m.id === 'tt'), false));
  await page.locator('#liveReportTools').getByRole('button', { name: 'Merkmal ergänzen' }).first().click();
  await expect(page.locator('#liveReportTools [data-relation-basis=username]')).toBeVisible();
  await expect(page.locator('#previewOverlay')).toBeVisible();
});

test('formatting is announced before the plain field would drop it', async ({ page }) => {
  await seed(page);
  await show(page, 'tt', 'report');
  await expect(page.locator('[data-format-warning]')).toHaveCount(0);
  await page.evaluate(() => {
    const m = project.modules.find(m => m.id === 'tt');
    project.report.formats = { 'module:tt': { hash: ReportWorkspace.inputFingerprint(m.narrative), runs: [[0, 10, 1]] } };
    renderInspector();
  });
  await expect(page.locator('[data-format-warning]')).toContainText('gehen verloren');
});

test('AI tools stay folded until needed and remember being opened', async ({ page }) => {
  await seed(page, { llm: true });
  await show(page, 'tt', 'report');
  const box = page.locator('.local-llm-refine-box');
  await expect(box.locator('#refineNarrativeButton')).toBeHidden();
  await box.getByText('Mit KI bearbeiten').click();
  await expect(box.locator('#noteToNarrativeButton')).toBeVisible();
  await page.evaluate(() => renderInspector());
  await expect(box.locator('#refineNarrativeButton')).toBeVisible();
});

test('relation: three questions, rare options folded, nothing but one button without a connection', async ({ page }) => {
  await seed(page);
  await show(page, 'tt', 'relation');
  const box = page.locator('#inspector [data-primary-relation]');
  await expect(box.locator('.relation-step h4')).toHaveText(['Woher stammt der Fund?', 'Wie sicher ist der Zusammenhang?', 'Was steht im Bericht?']);
  for (const hidden of ['#connectionLabelInput', '[data-add-custom-basis]', '#disconnectRelationButton', '[data-edge-color]']) await expect(box.locator(hidden)).toBeHidden();
  await box.getByText('Weitere Optionen').click();
  await box.locator('[data-add-custom-basis]').click();
  await expect(box.locator('[data-custom-basis="0"]')).toBeFocused();
  await box.locator('[data-custom-basis="0"]').fill('Identisches Impressum');
  await box.locator('[data-custom-basis="0"]').blur();
  await expect(box.locator('#disconnectRelationButton')).toBeVisible();

  await show(page, 'free', 'relation');
  await expect(box.locator('select:visible, input:visible, textarea:visible')).toHaveCount(0);
  await expect(box.locator('button:visible')).toHaveText(['Mit einem Fund verknüpfen']);
  // The entity's own grade without a connection is still reachable.
  await box.getByText('Einordnung ohne Verbindung').click();
  await box.locator('#attributionStatusSelect').selectOption('probable');
  expect(await page.evaluate(() => project.modules.find(m => m.id === 'free').values.attributionStatus)).toBe('probable');
  await box.getByRole('button', { name: 'Mit einem Fund verknüpfen' }).click();
  await expect(box.locator('#derivedFromSelect')).toBeFocused();
  await expect(box.locator('#derivedFromSelect')).toHaveValue('tt');
  expect(await text(page, 'free')).toBe('Bisheriger Text free.');
});
