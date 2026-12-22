// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Backups written by the OLD app code of every tester version (0.18.0/v158,
// 0.18.1/v174, 0.18.2/v176, v179) must keep working in the current version.
// Small single-case JSONs are committed fixtures; the large archives and the
// restored ZIP stores come from tmp/legacy-backups-*/generate.mjs and the opt-in
// Rust test (OSINT_LEGACY_ROOT), and are only checked when that root is given.
test.use({ serviceWorkers: 'block' });
const versions = ['v158', 'v174', 'v176', 'v179'];
const fixtures = new URL('./fixtures/legacy-backups/', import.meta.url);
const legacyRoot = process.env.OSINT_LEGACY_ROOT;

async function importFile(page, file) {
  // Import asks "… als neue Kopien importieren?" – confirm like the user.
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#projectFileInput').setInputFiles(file);
}

async function caseSummary(page, caseNumber) {
  return page.evaluate(async caseNumber => {
    const item = window.eval('caseStore.cases').find(entry => entry.case.caseNumber === caseNumber);
    if (!item) return null;
    await window.eval('openCase')(item.id);
    const assets = window.eval('project.modules.flatMap(m => [...m.images, ...(m.attachments || [])])');
    for (const asset of assets) await window.eval('hydrateAsset')(asset, item.id);
    const digest = async dataUrl => {
      const bytes = Uint8Array.from(atob(String(dataUrl).split(',')[1] || ''), char => char.charCodeAt(0));
      return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
    };
    const hashes = [];
    for (const asset of assets) hashes.push({ ok: Boolean(asset.dataUrl) && !asset.missing, match: !asset.sha256 || asset.sha256 === await digest(asset.dataUrl) });
    window.eval('setWorkView("canvas")');
    return {
      mode: window.eval('project.mode'), reportEnabled: window.eval('project.reportEnabled'),
      types: window.eval('project.modules.map(m => m.type)'), username: window.eval('project.modules.find(m => m.type === "instagram")?.values.username || ""'),
      note: window.eval('project.modules.find(m => m.type === "instagram")?.values.internalNotes || ""'),
      linked: window.eval('project.modules.some(m => m.values.derivedFromId && m.values.derivedFromId !== "case-information-root")'),
      assets: hashes.length, readable: hashes.filter(item => item.ok).length, hashMatches: hashes.filter(item => item.match).length,
      roundTrip: (() => { try { window.eval('normalizeProject(JSON.parse(serializeWithoutBinaries(project)))'); return true; } catch { return false; } })(),
    };
  }, caseNumber);
}

for (const version of versions) {
  test(`${version}: single-case JSON from the old app imports into the current version`, async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !document.body.inert);
    await importFile(page, fileURLToPath(new URL(`${version}-single-case.json`, fixtures)));
    await expect.poll(() => page.evaluate(() => window.eval('caseStore.cases.length'))).toBe(1);
    const summary = await caseSummary(page, `LEGACY-${version}`);
    expect(summary).toMatchObject({ mode: 'osint', username: 'synthetisch.alt', note: 'Interne Notiz Altfall', linked: true, assets: 2, readable: 2, hashMatches: 2, roundTrip: true });
    // 3 cards plus the case root node.
    await expect(page.locator('[data-graph-node]')).toHaveCount(4);
    expect(summary.types).toEqual(['instagram', 'evidence', 'document']);
    // "Nur Graph" existed from v179 on and is kept; older cases keep the report on.
    expect(summary.reportEnabled).toBe(version !== 'v179');
  });

  test(`${version}: the report editor leaves texts, formats and order of an old case untouched`, async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !document.body.inert);
    await importFile(page, fileURLToPath(new URL(`${version}-single-case.json`, fixtures)));
    await expect.poll(() => page.evaluate(() => caseStore.cases.length)).toBe(1);
    const state = () => page.evaluate(() => ({ order: project.modules.map(m => m.id), texts: project.modules.map(m => [m.narrative, m.values.reportHeading || '', m.values.includeInReport]),
      formats: JSON.stringify(project.report.formats || {}), intro: project.report.intro.text, conclusion: project.report.conclusion.text, confidence: project.report.includeConfidenceScores }));
    await page.evaluate(async () => { await openCase(caseStore.cases[0].id); project.reportEnabled = true; });
    const before = await state();
    await page.evaluate(() => loadReportPreview());
    await expect(page.locator('#previewContent')).toBeVisible();
    await page.locator('#closePreviewButton').click();
    expect(await page.evaluate(() => saveDraft())).toBe(true);
    await page.reload();
    await page.waitForFunction(() => !document.body.inert);
    await page.evaluate(() => openCase(caseStore.cases[0].id));
    expect(await state()).toEqual(before);
    expect(before.confidence).toBe(true);
  });

  test(`${version}: full JSON backup from the old app restores both cases`, async ({ page }) => {
    test.skip(!legacyRoot, 'OSINT_LEGACY_ROOT not set');
    await page.goto('/');
    await page.waitForFunction(() => !document.body.inert);
    await importFile(page, path.join(legacyRoot, version, 'browser-archive.json'));
    await expect.poll(() => page.evaluate(() => window.eval('caseStore.cases.length')), { timeout: 30000 }).toBe(2);
    const legacy = await caseSummary(page, `LEGACY-${version}`);
    expect(legacy).toMatchObject({ mode: 'osint', assets: 2, readable: 2, hashMatches: 2, roundTrip: true });
    const demoNumber = await page.evaluate(() => window.eval('caseStore.cases').find(item => !item.case.caseNumber.startsWith('LEGACY')).case.caseNumber);
    const demo = await caseSummary(page, demoNumber);
    expect(demo).toMatchObject({ mode: 'osint', assets: 33, readable: 33, hashMatches: 33, roundTrip: true });
    expect(demo.types.length).toBeGreaterThan(20);
  });

  test(`${version}: ZIP backup restored natively loads in the current app`, async ({ page }) => {
    test.skip(!legacyRoot, 'OSINT_LEGACY_ROOT not set');
    const store = path.join(legacyRoot, version, 'restored-store');
    const projects = fs.readdirSync(path.join(store, 'Vorgaenge')).map(id => fs.readFileSync(path.join(store, 'Vorgaenge', id, 'project.json'), 'utf8'));
    await page.exposeFunction('qaReadAsset', (caseId, relative) => {
      const file = path.resolve(store, 'Vorgaenge', caseId, relative);
      if (!file.startsWith(store)) throw Error('path escape');
      return fs.readFileSync(file).toString('base64');
    });
    await page.addInitScript(projects => {
      window.__TAURI__ = { core: { invoke: async (command, args = {}) => {
        if (command === 'desktop_storage_generation') return '';
        if (command === 'load_case_projects') return projects;
        if (command === 'load_profiles') return null;
        if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: false, status: 'unavailable' });
        if (command === 'read_case_asset') return `data:${args.mimeType || 'application/octet-stream'};base64,${await window.qaReadAsset(args.caseId, args.relativePath)}`;
        return null;
      } } };
    }, projects);
    await page.goto('/');
    await page.waitForFunction(() => !document.body.inert);
    await expect.poll(() => page.evaluate(() => window.eval('caseStore.cases.length'))).toBe(2);
    expect(await caseSummary(page, `LEGACY-${version}`)).toMatchObject({ mode: 'osint', username: 'synthetisch.alt', assets: 2, readable: 2, hashMatches: 2, roundTrip: true });
    const demoNumber = await page.evaluate(() => window.eval('caseStore.cases').find(item => !item.case.caseNumber.startsWith('LEGACY')).case.caseNumber);
    expect(await caseSummary(page, demoNumber)).toMatchObject({ mode: 'osint', assets: 33, readable: 33, hashMatches: 33, roundTrip: true });
    expect(createHash('sha256').update(projects.join('')).digest('hex')).toHaveLength(64);
  });
}

// Opt-in: a store restored natively from a backup the user explicitly provided
// (OSINT_RESTORED_STORE). Only counts and check results are reported.
test('user-provided backup: every case loads, every file is readable and matches its checksum', async ({ page }) => {
  const store = process.env.OSINT_RESTORED_STORE;
  test.skip(!store, 'OSINT_RESTORED_STORE not set');
  const projects = fs.readdirSync(path.join(store, 'Vorgaenge')).map(id => fs.readFileSync(path.join(store, 'Vorgaenge', id, 'project.json'), 'utf8'));
  const profiles = fs.readFileSync(path.join(store, 'profiles.json'), 'utf8');
  await page.exposeFunction('qaReadAsset', (caseId, relative) => {
    const file = path.resolve(store, 'Vorgaenge', caseId, relative);
    if (!file.startsWith(path.resolve(store))) throw Error('path escape');
    return fs.readFileSync(file).toString('base64');
  });
  await page.addInitScript(({ projects, profiles }) => {
    window.__TAURI__ = { core: { invoke: async (command, args = {}) => {
      if (command === 'desktop_storage_generation') return '';
      if (command === 'load_case_projects') return projects;
      if (command === 'load_profiles') return profiles;
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: false, status: 'unavailable' });
      if (command === 'read_case_asset') return `data:${args.mimeType || 'application/octet-stream'};base64,${await window.qaReadAsset(args.caseId, args.relativePath)}`;
      return null;
    } } };
  }, { projects, profiles });
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await expect.poll(() => page.evaluate(() => window.eval('caseStore.cases.length'))).toBe(projects.length);
  const results = [];
  for (const id of await page.evaluate(() => window.eval('caseStore.cases.map(c => c.id)'))) {
    const summary = await page.evaluate(async id => {
      await window.eval('openCase')(id);
      const assets = window.eval('project.modules.flatMap(m => [...m.images, ...(m.attachments || [])])');
      let readable = 0, matching = 0, hashed = 0;
      for (const asset of assets) {
        await window.eval('hydrateAsset')(asset, id);
        if (asset.dataUrl && !asset.missing) readable++;
        if (asset.sha256) {
          hashed++;
          const bytes = Uint8Array.from(atob(String(asset.dataUrl).split(',')[1] || ''), char => char.charCodeAt(0));
          const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
          if (hex === asset.sha256) matching++;
        }
      }
      window.eval('setWorkView("canvas")');
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const nodes = document.querySelectorAll('[data-graph-node]').length;
      let reportView = 'n/a';
      if (window.eval('hasOsintReport()')) { await window.eval('setWorkView("report")'); reportView = document.querySelector('#previewContent')?.children.length > 0 ? 'ok' : 'empty'; window.eval('closePreview()'); }
      let roundTrip = true; try { window.eval('normalizeProject(JSON.parse(serializeWithoutBinaries(project)))'); } catch { roundTrip = false; }
      return { mode: window.eval('project.mode'), modules: window.eval('project.modules.length'), assets: assets.length, readable, hashed, matching, nodes, reportView, roundTrip };
    }, id);
    results.push(summary);
  }
  console.log('USER-BACKUP-CHECK', JSON.stringify(results));
  for (const item of results) {
    expect(item.readable).toBe(item.assets);
    expect(item.matching).toBe(item.hashed);
    expect(item.nodes).toBe(item.modules + 1);
    expect(item.roundTrip).toBe(true);
    expect(item.reportView).not.toBe('empty');
  }
});
