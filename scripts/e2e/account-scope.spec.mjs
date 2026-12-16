// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

async function fixture(page, { status = 'definite', extra = false } = {}) {
  await page.goto('/');
  await page.evaluate(({ status, extra }) => {
    const entry = (id, type, values) => ({ id, type, values, narrative: `Verwendeter Text ${id}.`, autoText: false, images: [], attachments: [] });
    project = normalizeProject({ id: 'synthetic-account-scope', version: 6, case: { caseNumber: 'QA-KONTEN' }, modules: [
      entry('K', 'genericAccount', { platform: 'Knuddels', username: 'qa_konto' }),
      entry('T', 'genericAccount', { platform: 'Twitch', username: 'Qa_konto', profileId: '3213414', derivedFromId: 'K', relationType: 'derived', relationBasis: ['username'], relationEvaluation: { version: 1, sourceId: 'K', targetId: 'T', status } }),
      entry('I', 'instagram', { username: '@qa_anderes_konto', profileId: '45678' }),
      entry('W', 'urlEntity', { title: 'QA Webseite', url: 'https://example.test/qa' }),
    ], canvas: { connections: extra ? [{ id: 'IT', sourceId: 'I', targetId: 'T', relationType: 'derived', relationBasis: ['profileImage'], attributionStatus: status, includeInReport: true }] : [], positions: {}, coordinateVersion: 2 } });
    projectIsDetached = false;
    workView = 'canvas'; selectedExtraConnectionId = extra ? 'IT' : null;
    showWorkarea(); openModuleDetails('T', 'relation');
  }, { status, extra });
}

test('old account-pair assessments retain their meaning until explicit confirmation', async ({ page }) => {
  await fixture(page);
  await expect(page.locator('#attributionStatusSelect option:checked')).toContainText('bisherige Bewertung');
  await expect(page.locator('[data-confirm-account-holder]')).toHaveCount(1);
  const old = await page.evaluate(() => ({ evaluation: project.modules[1].values.relationEvaluation, edge: syncReportGraph().graph.relations.get('primary:T'), text: project.modules[1].narrative }));
  expect(old.evaluation.scope).toBeUndefined(); expect(old.edge.accountHolderAllowed).toBe(false);
  expect(old.edge.identityAllowed).toBe(false); expect(old.edge.evaluationScope).toBe('relationship');
  await page.locator('[data-confirm-account-holder]').click();
  await expect(page.locator('[data-confirm-account-holder]')).toHaveCount(0);
  await expect(page.locator('#attributionStatusSelect option:checked')).toContainText('dieselbe Person');
  const confirmed = await page.evaluate(() => {
    const copy = normalizeProject(JSON.parse(serializeWithoutBinaries(project)));
    return { evaluation: copy.modules[1].values.relationEvaluation, edge: syncReportGraph().graph.relations.get('primary:T'), text: project.modules[1].narrative, reasons: project.report.graph.sections.T.proposal.changeReasons };
  });
  expect(confirmed.evaluation).toEqual({ version: 1, sourceId: 'K', targetId: 'T', status: 'definite', scope: 'accountHolder' });
  expect(confirmed.edge.accountHolderAllowed).toBe(true); expect(confirmed.edge.identityAllowed).toBe(false);
  expect(confirmed.reasons).toContain('Bedeutung der Kontenzuordnung geändert');
  expect(confirmed.reasons).not.toContain('Berichtsumfang geändert');
  expect(confirmed.text).toBe(old.text);
  await page.evaluate(() => saveDraft());
  await page.reload();
  const restored = await page.evaluate(() => ({ id: project.id, values: project.modules.find(item => item.id === 'T').values, narrative: project.modules.find(item => item.id === 'T').narrative, edge: syncReportGraph().graph.relations.get('primary:T') }));
  expect(restored.id).toBe('synthetic-account-scope');
  expect(restored.values.relationEvaluation).toEqual(confirmed.evaluation);
  expect(restored.narrative).toBe(old.text); expect(restored.edge.accountHolderAllowed).toBe(true);
});

test('new explicit grade selections set or withdraw only that account-pair scope', async ({ page }) => {
  await fixture(page, { status: 'existenceOnly' });
  for (const status of ['probable', 'definite', 'existenceOnly']) {
    await page.locator('#attributionStatusSelect').selectOption(status);
    const value = await page.evaluate(() => ({ evaluation: project.modules[1].values.relationEvaluation, edge: syncReportGraph().graph.relations.get('primary:T'), narrative: project.modules[1].narrative }));
    expect(value.evaluation.status).toBe(status);
    expect(value.evaluation.scope).toBe(status === 'existenceOnly' ? undefined : 'accountHolder');
    expect(value.edge.accountHolderAllowed).toBe(status !== 'existenceOnly');
    expect(value.narrative).toBe('Verwendeter Text T.');
  }
});

test('confirming an extra edge does not reinterpret the primary edge or another pair', async ({ page }) => {
  await fixture(page, { extra: true });
  await expect(page.locator('#attributionStatusSelect')).toHaveCount(0);
  const before = await page.evaluate(() => JSON.stringify(project.modules.map(item => item.values)));
  await page.locator('[data-confirm-account-holder]').click();
  expect(await page.evaluate(() => JSON.stringify(project.modules.map(item => item.values)))).toBe(before);
  expect(await page.evaluate(() => project.canvas.connections[0].relationEvaluation)).toEqual({ version: 1, sourceId: 'I', targetId: 'T', status: 'definite', scope: 'accountHolder' });
  const edges = await page.evaluate(() => [...syncReportGraph().graph.relations.values()]);
  expect(edges.find(edge => edge.id === 'extra:IT').accountHolderAllowed).toBe(true);
  expect(edges.find(edge => edge.id === 'primary:T').accountHolderAllowed).toBe(false);
  await page.locator('#extraRelationStatusSelect').selectOption('probable');
  expect(await page.evaluate(() => project.canvas.connections[0].relationEvaluation.status)).toBe('probable');
});

test('detached and stale confirmation controls cannot change any assessment', async ({ page }) => {
  await fixture(page, { extra: true });
  const detached = await page.evaluate(() => {
    const button = document.querySelector('[data-confirm-account-holder]');
    selectedExtraConnectionId = null; openModuleDetails('T', 'relation');
    const before = JSON.stringify(project); button.click(); return before === JSON.stringify(project);
  });
  expect(detached).toBe(true);
  const stale = await page.evaluate(() => {
    const button = document.querySelector('[data-confirm-account-holder]');
    project.modules[1].values.derivedFromId = 'I';
    const before = JSON.stringify(project.modules); button.click(); return before === JSON.stringify(project.modules);
  });
  expect(stale).toBe(true);
});

test('scope requires current endpoints, a suitable account pair and active meaningful features', async ({ page }) => {
  await fixture(page);
  await page.locator('[data-confirm-account-holder]').click();
  const allowed = await page.evaluate(() => {
    const target = project.modules[1], values = target.values;
    const result = () => syncReportGraph().graph.relations.get('primary:T').accountHolderAllowed;
    const outcomes = [result()];
    values.relationBasis = ['other']; outcomes.push(result());
    values.customRelationBasis = ['Dokumentierter Rückverweis']; values.customRelationBasisEnabled = [false]; outcomes.push(result());
    values.customRelationBasisEnabled[0] = true; outcomes.push(result());
    values.relationType = 'mentions'; outcomes.push(result()); values.relationType = 'derived';
    values.derivedFromId = 'I'; outcomes.push(result());
    values.relationEvaluation = { version: 1, sourceId: 'I', targetId: 'T', status: 'definite', scope: 'accountHolder' }; outcomes.push(result());
    values.derivedFromId = 'W'; values.relationEvaluation.sourceId = 'W'; outcomes.push(result());
    return outcomes;
  });
  expect(allowed).toEqual([true, false, false, true, false, false, true, false]);
});

test('invalid scope imports are rejected; normalization preserves legacy and explicitly scoped values', async ({ page }) => {
  await fixture(page);
  const result = await page.evaluate(() => {
    const original = JSON.parse(serializeWithoutBinaries(project));
    const legacy = normalizeProject(original).modules[1].values.relationEvaluation;
    const invalid = JSON.parse(JSON.stringify(original)); invalid.modules[1].values.relationEvaluation.scope = 'allPeople';
    let rejected = false; try { validatePersistedProject(invalid); } catch { rejected = true; }
    return { legacy, rejected };
  });
  expect(result.legacy.scope).toBeUndefined(); expect(result.rejected).toBe(true);
});

test('legacy extra edges with empty or absent relation type confirm their displayed derived meaning', async ({ page }) => {
  for (const relationType of ['', null, undefined]) {
    await fixture(page, { extra: true });
    await page.evaluate(relationType => {
      const copy = JSON.parse(serializeWithoutBinaries(project));
      copy.canvas.connections[0].relationType = relationType;
      project = normalizeProject(copy); openModuleDetails('T', 'relation');
    }, relationType);
    await expect(page.locator('#extraRelationTypeSelect')).toHaveValue('derived');
    await page.locator('[data-confirm-account-holder]').click();
    const result = await page.evaluate(() => ({ evaluation: project.canvas.connections[0].relationEvaluation, allowed: syncReportGraph().graph.relations.get('extra:IT').accountHolderAllowed, narrative: project.modules[1].narrative }));
    expect(result.evaluation.scope).toBe('accountHolder'); expect(result.allowed).toBe(true);
    expect(result.narrative).toBe('Verwendeter Text T.');
  }
});

test('accepted same-holder proposal passes report analysis without legacy person or entity-grade errors', async ({ page }) => {
  await fixture(page);
  await page.locator('[data-confirm-account-holder]').click();
  await page.evaluate(() => openModuleDetails('T', 'report'));
  await page.locator('[data-graph-accept]').click();
  const result = await page.evaluate(() => {
    // Legacy entity status is deliberately not the evaluated edge's status.
    const module = project.modules.find(item => item.id === 'T');
    const analysis = buildReportAnalysis();
    return { narrative: module.narrative, entityStatus: module.values.attributionStatus, sectionStatus: project.report.graph.sections.T.status,
      errors: analysis.issues.filter(issue => issue.level === 'error' && issue.moduleIds.includes('T')) };
  });
  expect(result.narrative).toContain('dieselbe Person');
  expect(result.entityStatus).not.toBe('definite'); expect(result.sectionStatus).toBe('CURRENT');
  expect(result.errors).toEqual([]);
});

test('report analysis still rejects wrong holder pairs, invented civil identity and stale removed edges', async ({ page }) => {
  await fixture(page);
  await page.locator('[data-confirm-account-holder]').click();
  await page.evaluate(() => openModuleDetails('T', 'report'));
  await page.locator('[data-graph-accept]').click();
  const result = await page.evaluate(() => {
    const module = project.modules.find(item => item.id === 'T'), accepted = module.narrative;
    const errors = () => buildReportAnalysis().issues.filter(issue => issue.level === 'error' && issue.moduleIds.includes('T')).map(issue => issue.code);
    module.narrative = `${accepted} Das Twitch-Konto „Qa_konto“ und Instagram-Profil „@qa_anderes_konto“ gehören derselben Person.`;
    const wrongPair = errors();
    module.narrative = `${accepted} Beide Konten gehören derselben Person „QA Erfunden“.`;
    const civilName = errors();
    module.narrative = accepted; delete module.values.derivedFromId;
    const removedEdge = errors();
    return { wrongPair, civilName, removedEdge, unchanged: module.narrative === accepted };
  });
  expect(result.wrongPair).toContain('graph-contract-violation');
  expect(result.civilName).toContain('graph-contract-violation');
  expect(result.removedEdge).toContain('unbacked-person-attribution');
  expect(result.removedEdge).toContain('paragraph-unbacked-person-attribution');
  expect(result.unchanged).toBe(true);
});
