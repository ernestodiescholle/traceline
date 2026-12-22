// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// a case goes as one file to another computer and comes back.
// Two browser contexts stand for two computers. Synthetic data only.
import { test, expect } from './workspace-test-fixture.mjs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { expectMigratedDocumentation, legacyDocumentationCase } from './legacy-documentation-fixture.mjs';
import fs from 'node:fs/promises';

const caseKey = 'osint-berichtsbaukasten.cases.v2';
const bytes = Buffer.from('Synthetischer Beleg fuer die Weitergabe');
const attachment = { id: 'beleg-1', name: 'beleg.txt', type: 'text/plain', size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'), dataUrl: `data:text/plain;base64,${bytes.toString('base64')}` };
const fixture = { id: 'weitergabe-qa', version: 6, case: { caseNumber: 'QA-WEITERGABE', subject: 'Ausgangsstand' },
  modules: [{ id: 'm1', type: 'person', values: { name: 'Synthetische Person' }, images: [], attachments: [attachment] }], canvas: {} };

const legacySource = process.env.TRACELINE_V227_SOURCE;
// Supply a neutral department explicitly so v227 never fills its legacy default.
const legacySeed = { ...legacyDocumentationCase, case: { ...legacyDocumentationCase.case, department: 'QA Nord' } };
async function serveV227(context) {
  // Run the old app unchanged on the same isolated test server.
  await context.route(url => url.pathname === '/' || url.searchParams.get('v') === '227', async route => {
    const name = new URL(route.request().url()).pathname.slice(1) || 'index.html';
    if (!/^(?:index\.html|styles\.css|[a-z-]+\.js)$/.test(name)) throw new Error('Invalid legacy asset');
    const stdout = await fs.readFile(join(legacySource, name), 'utf8');
    await route.fulfill({ body: stdout, contentType: name.endsWith('.css') ? 'text/css' : name.endsWith('.js') ? 'text/javascript' : 'text/html' });
  });
}

async function computer(browser, cases = [], desktop = false, v227 = false) {
  const context = await browser.newContext({ acceptDownloads: true, ...(v227 ? { serviceWorkers:'block' } : {}) });
  if (v227) await serveV227(context);
  await context.addInitScript(({ caseKey, cases }) => {
    if (location.protocol !== 'http:') return;
    if (sessionStorage.getItem('traceline.workspace-session.v1') === null) sessionStorage.setItem('traceline.workspace-session.v1', '{"id":"","operatorId":""}');
    if (!localStorage.getItem(caseKey)) localStorage.setItem(caseKey, JSON.stringify({ version: 2, cases }));
  }, { caseKey, cases });
  if (desktop) await context.addInitScript(() => {
    const cases = new Map(), assets = new Map();
    window.nativeCalls = [];
    window.__TAURI__ = { dialog: { save: async () => '/synthetic/Weitergabe.zip', open: async args => { window.nextImportOptions = args; return window.nextImport || null; } }, core: { invoke: async (command, args) => {
      window.nativeCalls.push(command);
      if (command === 'load_profiles') return JSON.stringify({ profiles: [] });
      if (command === 'load_case_projects') return [...cases.values()].map(item => JSON.stringify(item));
      if (command === 'desktop_storage_generation') return 'synthetic-desktop';
      if (command === 'local_llm_status') return JSON.stringify({ runtimeAvailable: false });
      if (command === 'save_case_project') cases.set(args.caseId, JSON.parse(args.projectJson));
      if (command === 'read_case_asset') return assets.get(`${args.caseId}/${args.relativePath}`);
      if (command === 'prepare_case_handover') return JSON.stringify(cases.get(args.caseId));
      if (command === 'create_case_handover') {
        window.nativeDownload = { ...JSON.parse(args.metadataJson), case: JSON.parse(args.projectJson), path: args.filePath };
        return JSON.stringify({ bytes: 2000 });
      }
      if (command === 'preview_case_handover') return JSON.stringify(window.zipPreview);
      if (command === 'import_case_handover') {
        const original = window.zipPreview.case;
        const overrides = JSON.parse(args.overridesJson);
        const published = { ...original, ...overrides, id: `native-zip-copy-${cases.size + 1}` };
        for (const [path, dataUrl] of Object.entries(window.zipAssets)) assets.set(`${published.id}/${path}`, dataUrl);
        window.zipOverride = overrides;
        if (published.mode === 'documentation') published.mode = 'documentationReport';
        cases.set(published.id, published);
        return JSON.stringify({ case: published, profiles: { profiles: [] } });
      }
      if (command === 'trash_case') throw new Error('Synthetischer Fehler beim Papierkorb');
      return null;
    } } };
  });
  const page = await context.newPage();
  const alerts = [];
  page.on('dialog', dialog => { alerts.push(dialog.message()); dialog.dismiss(); });
  await page.goto('/');
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  return { context, page, alerts };
}

async function handOver(page, caseNumber, path, v227 = false) {
  const card = page.locator('.case-card', { hasText: caseNumber }).first();
  const download = page.waitForEvent('download');
  if (!v227) await card.locator('.case-actions-menu summary').click();
  await card.getByRole('button', { name: 'Für anderen Rechner speichern' }).click();
  await (await download).saveAs(path);
  await expect(page.locator('#toast')).toContainText('Weitergabedatei gespeichert');
  return JSON.parse(await fs.readFile(path, 'utf8'));
}

async function receive(page, path) {
  await page.locator('#projectFileInput').setInputFiles(path);
  const dialog = page.getByRole('dialog', { name: 'Weitergabe öffnen' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function receiveZip(page, handover) {
  await page.evaluate(handover => {
    window.zipAssets = {};
    for (const module of handover.case.modules) {
      for (const [field, directory] of [['images', 'Screenshots'], ['attachments', 'Belege']]) {
        for (const asset of module[field]) {
          const path = `${directory}/${asset.name}`;
          window.zipAssets[path] = asset.dataUrl;
          delete asset.dataUrl;
          asset.storageRef = { kind: 'desktop-file', path };
        }
      }
    }
    window.zipPreview = { ...handover, kind: 'traceline-case-handover-zip', fingerprint: 'f'.repeat(64) };
    window.nextImport = '/synthetic/Empfangen.ZIP';
  }, handover);
  await page.locator('.topbar-more summary').click();
  await page.getByRole('button', { name: 'Vorgang importieren' }).click();
  const dialog = page.getByRole('dialog', { name: 'Weitergabe öffnen' });
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => window.nextImportOptions.filters)).toEqual([{ name: 'Weitergabe (ZIP)', extensions: ['zip'] }]);
  return dialog;
}

const subjects = page => page.evaluate(() => window.eval('caseStore.cases').map(item => item.case.subject).sort());
const edit = (page, caseNumber, subject) => page.evaluate(async ({ caseNumber, subject }) => {
  const item = window.eval('caseStore.cases').find(entry => entry.case.caseNumber === caseNumber && !/parallel/.test(entry.case.subject));
  await window.eval('openCase')(item.id);
  window.eval('project').case.subject = subject;
  await window.eval('saveDraft')();
  await window.eval('showDashboard')();
}, { caseNumber, subject });

test('a neutral v227 handover imports and retains its ancestry on re-export', async ({ browser }, info) => {
  const b = await computer(browser);
  try {
    const file = info.outputPath('legacy.json');
    await fs.copyFile(new URL('./fixtures/v227-handover.json', import.meta.url), file);
    const original = JSON.parse(await fs.readFile(file, 'utf8'));
    const dialog = await receive(b.page, file);
    await dialog.getByRole('button', { name:'Übernehmen', exact:true }).click();
    await expectMigratedDocumentation(b.page);
    await b.page.locator('#backToCasesButton').click();
    const exported = await handOver(b.page, legacySeed.case.caseNumber, info.outputPath('current.json'));
    expect(exported.case.mode).toBe('documentationReport');
    expect(exported.case.case.department).toBe('QA Nord');
    expect(exported.ancestors).toContain(original.contentHash);
  } finally {
    await b.context.close();
  }
});

test('an actual v227 card-only JSON handover returns from v228 without a parallel copy', async ({ browser }, info) => {
  test.skip(!legacySource, 'Live cross-version test requires TRACELINE_V227_SOURCE');
  const a = await computer(browser, [legacySeed], false, true);
  const b = await computer(browser);
  const number = legacyDocumentationCase.case.caseNumber;
  const file = name => info.outputPath(name);
  const original = await handOver(a.page, number, file('v227.json'), true);
  expect(original.case.mode).toBe('documentation');
  let dialog = await receive(b.page, file('v227.json'));
  await dialog.getByRole('button', { name:'Übernehmen', exact:true }).click();
  await expectMigratedDocumentation(b.page);
  await b.page.locator('#backToCasesButton').click();

  const [canonical, legacy] = await b.page.evaluate(async item => Promise.all([
    caseHandoverHash({ ...item, mode:'documentationReport' }), caseHandoverHash(item),
  ]), original.case);
  expect(legacy).toBe(canonical);
  const unchanged = await handOver(b.page, number, file('v228-unchanged.json'));
  expect(unchanged.case.mode).toBe('documentationReport');
  expect(unchanged.contentHash).toBe(canonical);
  expect(unchanged.ancestors).toContain(original.contentHash);
  dialog = await receive(a.page, file('v228-unchanged.json'));
  await expect(dialog.getByRole('button', { name:'Neuere Fassung übernehmen' })).toBeVisible();
  await dialog.getByRole('button', { name:'Abbrechen' }).click();

  await edit(a.page, number, 'Zwischenstand aus v227');
  const oldEdit = await handOver(a.page, number, file('v227-edited.json'), true);
  expect(oldEdit.case.mode).toBe('documentation');
  dialog = await receive(b.page, file('v227-edited.json'));
  await dialog.getByRole('button', { name:'Neuere Fassung übernehmen' }).click();
  await expect.poll(() => subjects(b.page)).toEqual(['Zwischenstand aus v227']);

  await edit(b.page, number, 'Neue Fassung aus v228');
  await handOver(b.page, number, file('v228-edited.json'));
  dialog = await receive(a.page, file('v228-edited.json'));
  await dialog.getByRole('button', { name:'Neuere Fassung übernehmen' }).click();
  await expect.poll(() => subjects(a.page)).toEqual(['Neue Fassung aus v228']);
  await handOver(a.page, number, file('v227-return.json'), true);
  dialog = await receive(b.page, file('v227-return.json'));
  await expect(dialog).toContainText('Genau dieser Stand ist hier schon vorhanden.');
  await dialog.getByRole('button', { name:'Schließen' }).click();
  await expect(b.page.locator('.case-card')).toHaveCount(1);
  await Promise.all([a.context.close(), b.context.close()]);
});

test('the desktop ZIP handover accepts a verified legacy digest and opens as documentation', async ({ browser }, info) => {
  const old = legacySource ? await computer(browser, [legacySeed], false, true) : null;
  const desktop = await computer(browser, [], true);
  const original = old
    ? await handOver(old.page, legacySeed.case.caseNumber, info.outputPath('v227-for-zip.json'), true)
    : JSON.parse(await fs.readFile(new URL('./fixtures/v227-handover.json', import.meta.url), 'utf8'));
  const dialog = await receiveZip(desktop.page, original);
  await dialog.getByRole('button', { name:'Übernehmen', exact:true }).click();
  await expectMigratedDocumentation(desktop.page);
  expect(await desktop.page.evaluate(() => window.zipOverride.handover.base)).toBe(original.contentHash);
  await Promise.all([old?.context.close(), desktop.context.close()]);
});

test('a case travels to another computer and back without duplicates', async ({ browser }, info) => {
  const file = name => info.outputPath(name);
  const a = await computer(browser, [fixture]);
  const b = await computer(browser);

  // A has worked on the case (opened at least once) before handing it over.
  await a.page.evaluate(async () => { await window.eval('openCase')('weitergabe-qa'); await window.eval('showDashboard')(); });
  // A → B: new on B, with its attachment intact.
  const first = await handOver(a.page, 'QA-WEITERGABE', file('1.json'));
  expect(first.kind).toBe('traceline-case-handover');
  expect(first.contentHash).toMatch(/^[0-9a-f]{64}$/);
  let dialog = await receive(b.page, file('1.json'));
  await expect(dialog).toContainText('noch nicht');
  await dialog.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(b.page.locator('.case-card', { hasText: 'QA-WEITERGABE' })).toHaveCount(1);
  const asset = await b.page.evaluate(async () => {
    const item = structuredClone(window.eval('caseStore.cases')[0]);
    await window.eval('hydrateProjectAssets')(item);
    return item.modules[0].attachments[0];
  });
  expect(asset.dataUrl).toBe(attachment.dataUrl);
  expect(asset.sha256).toBe(attachment.sha256);

  // Opening the case on B does not count as a change: the same file is recognised.
  await b.page.evaluate(async () => { await window.eval('openCase')(window.eval('caseStore.cases')[0].id); });
  await b.page.waitForTimeout(400);
  await b.page.evaluate(() => window.eval('showDashboard')());
  dialog = await receive(b.page, file('1.json'));
  await expect(dialog).toContainText('schon vorhanden');
  await dialog.getByRole('button', { name: 'Schließen' }).click();
  expect(await b.page.evaluate(() => window.eval('caseStore.cases').length)).toBe(1);

  // B works on it and sends it back; A had not changed it: newer version replaces, old one in the trash.
  await edit(b.page, 'QA-WEITERGABE', 'Stand von B');
  await handOver(b.page, 'QA-WEITERGABE', file('2.json'));
  dialog = await receive(a.page, file('2.json'));
  await expect(dialog).toContainText('neueren Stand');
  await dialog.getByRole('button', { name: 'Neuere Fassung übernehmen' }).click();
  await expect(a.page.locator('#toast')).toContainText('Papierkorb');
  expect(await subjects(a.page)).toEqual(['Stand von B']);
  await a.page.getByRole('button', { name: 'Papierkorb', exact: true }).click();
  await expect(a.page.locator('#caseGrid').getByText('Ausgangsstand')).toBeVisible();
  await a.page.locator('#trashFilterButton').click();
  await a.page.locator('.case-card').getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await a.page.locator('#toggleCasePanelButton').click();
  await expect(a.page.locator('#caseForm [data-field="subject"]')).toHaveValue('Stand von B');
  await a.page.locator('#backToCasesButton').click();

  // The first file is older than what A now has: nothing is replaced.
  dialog = await receive(a.page, file('1.json'));
  await expect(dialog).toContainText('älteren Stand');
  await dialog.getByRole('button', { name: 'Schließen' }).click();
  expect(await subjects(a.page)).toEqual(['Stand von B']);

  // Both continue in parallel: A keeps its version and receives B's as a marked copy.
  await edit(a.page, 'QA-WEITERGABE', 'Weiter auf A');
  await edit(b.page, 'QA-WEITERGABE', 'Weiter auf B');
  await handOver(b.page, 'QA-WEITERGABE', file('3.json'));
  dialog = await receive(a.page, file('3.json'));
  await expect(dialog).toContainText('keinem eindeutig neueren Stand');
  await dialog.getByRole('button', { name: 'Beide Fassungen behalten' }).click();
  await expect(a.page.locator('#toast')).toContainText('Beide Fassungen bleiben erhalten');
  expect(await subjects(a.page)).toEqual(['Weiter auf A', 'Weiter auf B']);
  const parallel = a.page.locator('.case-card', { hasText: 'Weiter auf B' });
  await expect(parallel).toContainText('Fassung von anderem Rechner, parallel bearbeitet');
  await parallel.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  await expect(a.page.locator('#activeCaseParallel')).toBeVisible();
  await expect(a.page.locator('#activeCaseParallel')).toHaveAttribute('title', 'Fassung von anderem Rechner, parallel bearbeitet');
  await a.page.locator('#backToCasesButton').click();
  dialog = await receive(a.page, file('3.json'));
  await expect(dialog).toContainText('schon vorhanden');
  await dialog.getByRole('button', { name: 'Schließen' }).click();

  // A file changed after it was written is refused.
  const tampered = JSON.parse(await fs.readFile(file('3.json'), 'utf8'));
  tampered.case.case.subject = 'Nachträglich geändert';
  await fs.writeFile(file('4.json'), JSON.stringify(tampered));
  await b.page.locator('#projectFileInput').setInputFiles(file('4.json'));
  await expect.poll(() => b.alerts.at(-1)).toContain('verändert');
  expect(await b.page.evaluate(() => window.eval('caseStore.cases').length)).toBe(1);

  await a.context.close();
  await b.context.close();
});

test('formats, report order and an open change survive the handover', async ({ browser }, info) => {
  const account = i => ({ id: 'k' + i, type: 'tiktok', autoText: false, narrative: `Profil qa_${i} wurde gefunden.`, images: [], attachments: [],
    values: { username: 'qa_' + i, includeInReport: true, attributionStatus: 'unresolved' } });
  const a = await computer(browser, [{ ...fixture, id: 'format-qa', case: { caseNumber: 'QA-FORMAT' }, modules: [account(0), account(1), account(2)] }]);
  const b = await computer(browser);
  const state = page => page.evaluate(async () => {
    await openCase(caseStore.cases.find(item => item.case.caseNumber === 'QA-FORMAT').id);
    syncReportGraph();
    const result = { order: project.modules.map(m => m.id), texts: project.modules.map(m => m.narrative), formats: JSON.parse(JSON.stringify(project.report.formats)),
      open: openReportChanges().map(item => item.id), printed: collectReportData().reportParagraphs.map(p => [p.title, p.text]) };
    await showDashboard();
    return result;
  });
  await a.page.evaluate(async () => {
    await openCase('format-qa');
    syncReportGraph();
    project.modules.reverse();
    project.report.formats = { 'module:k1': { hash: ReportWorkspace.inputFingerprint(project.modules[1].narrative), runs: [[0, 6, 1]] } };
    project.modules.find(m => m.id === 'k0').values.username = 'neu_0';
    syncReportGraph();
    saveDraft();
    await showDashboard();
  });
  const before = await state(a.page);
  expect(before.order).toEqual(['k2', 'k1', 'k0']);
  expect(before.formats['module:k1'].runs).toEqual([[0, 6, 1]]);
  expect(before.open).toEqual(['k0']);
  expect(JSON.stringify(before.printed)).not.toContain('neu_0');
  await handOver(a.page, 'QA-FORMAT', info.outputPath('format.json'));
  const dialog = await receive(b.page, info.outputPath('format.json'));
  await dialog.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(b.page.locator('.case-card', { hasText: 'QA-FORMAT' })).toHaveCount(1);
  expect(await state(b.page)).toEqual(before);
  await a.context.close();
  await b.context.close();
});

test('a sibling transfer cannot replace the current branch even when the local case is unchanged', async ({ browser }, info) => {
  const a = await computer(browser, [fixture]);
  const b = await computer(browser);
  const c = await computer(browser);
  const file = name => info.outputPath(name + '.json');
  const origin = await handOver(a.page, 'QA-WEITERGABE', file('origin'));
  for (const target of [b, c]) {
    const dialog = await receive(target.page, file('origin'));
    await dialog.getByRole('button', { name: 'Übernehmen', exact: true }).click();
    await expect(target.page.locator('.case-card')).toHaveCount(1);
  }
  await edit(b.page, 'QA-WEITERGABE', 'Zweig B');
  await edit(c.page, 'QA-WEITERGABE', 'Zweig C');
  await handOver(b.page, 'QA-WEITERGABE', file('B'));
  const sibling = await handOver(c.page, 'QA-WEITERGABE', file('C'));
  expect(sibling.baseHash).toBe(origin.contentHash);
  let dialog = await receive(a.page, file('B'));
  await dialog.getByRole('button', { name: 'Neuere Fassung übernehmen' }).click();
  await expect(a.page.locator('#toast')).toContainText('Papierkorb');
  dialog = await receive(a.page, file('C'));
  await expect(dialog.getByRole('button', { name: 'Neuere Fassung übernehmen' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Beide Fassungen behalten' }).click();
  await expect(a.page.locator('.case-card')).toHaveCount(2);
  expect(await subjects(a.page)).toEqual(['Zweig B', 'Zweig C']);
  await Promise.all([a.context.close(), b.context.close(), c.context.close()]);
});

test('asset bytes, missing digests, sender controls, local profiles and upload size are checked', async ({ browser }, info) => {
  const source = await computer(browser, [{ ...fixture, case: { ...fixture.case, reportProfileId: 'local-profile' },
    modules: [{ ...fixture.modules[0], attachments: [{ ...attachment, sha256: '' }] }] }]);
  const target = await computer(browser);
  const original = await handOver(source.page, 'QA-WEITERGABE', info.outputPath('original.json'));
  expect(original.case.modules[0].attachments[0].sha256).toBe(attachment.sha256);
  for (const [field, value, reason] of [['dataUrl', 'data:text/plain;base64,eA==', 'SHA-256'], ['sha256', '', 'keine SHA-256']]) {
    const file = structuredClone(original);
    file.case.modules[0].attachments[0][field] = value;
    await target.page.locator('#projectFileInput').setInputFiles({ name: 'Kunstdatei.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
    await expect.poll(() => target.alerts.at(-1)).toContain(reason);
    expect(await subjects(target.page)).toEqual([]);
  }
  await target.page.evaluate(() => window.eval('importProject')({ size: 250 * 1024 * 1024 + 1, text: () => { throw new Error('Datei wurde gelesen'); } }));
  await expect.poll(() => target.alerts.at(-1)).toContain('größer als 250 MiB');
  const file = info.outputPath('sender.json');
  await fs.writeFile(file, JSON.stringify({ ...original, from: '\u202e\u0001 Anna' + 'X'.repeat(160), profile: { id: 'fremdes-profil', name: 'Unbeteiligt' } }));
  const dialog = await receive(target.page, file);
  const sender = await dialog.getByText(/^Von Anna/).textContent();
  expect(sender).not.toMatch(/[\u202e\u0001]/u);
  expect(sender.split(' · ')[0].slice(4)).toHaveLength(100);
  expect(await target.page.evaluate(() => window.eval('handoverAuthor')('a'.repeat(99) + '🧪'))).toBe('a'.repeat(99));
  await dialog.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(target.page.locator('.case-card')).toHaveCount(1);
  expect(await target.page.evaluate(() => window.eval('profileStore.profiles'))).toEqual([]);
  await target.page.evaluate(() => window.eval(`profileStore.profiles = [{ id: 'local-profile', name: 'Lokal', values: {} }]`));
  await fs.writeFile(file, JSON.stringify({ ...original, profile: { id: 'local-profile', name: 'Fremd', values: {} } }));
  const duplicate = await receive(target.page, file);
  await duplicate.getByRole('button', { name: 'Trotzdem als Kopie übernehmen' }).click();
  await expect(target.page.locator('.case-card')).toHaveCount(2);
  expect(await target.page.evaluate(() => window.eval('profileStore.profiles[0].name'))).toBe('Lokal');
  await Promise.all([source.context.close(), target.context.close()]);
});

test('a second window of the same browser profile cannot publish a handover', async ({ browser }, info) => {
  const first = await computer(browser, [fixture]);
  const second = await first.context.newPage();
  const path = info.outputPath('handover.json');
  await handOver(first.page, 'QA-WEITERGABE', path);
  await second.goto('/');
  await expect(second.getByRole('heading', { name: 'Ablage geschützt' })).toBeVisible();
  const stored = () => first.page.evaluate(key => localStorage.getItem(key), caseKey);
  const before = await stored();
  const message = second.waitForEvent('dialog').then(async dialog => {
    const text = dialog.message();
    await dialog.dismiss();
    return text;
  });
  await second.locator('#projectFileInput').setInputFiles(path);
  expect(await message).toContain('Speichern ist zum Schutz der Originaldaten gesperrt');
  expect(await stored()).toBe(before);
  await first.context.close();
});

test('an open desktop case keeps a stable hash and is retained if native trash fails', async ({ browser }, info) => {
  const web = await computer(browser, [fixture]);
  const desktop = await computer(browser, [], true);
  const file = name => info.outputPath(name + '.json');
  const original = await handOver(web.page, 'QA-WEITERGABE', file('web'));
  let dialog = await receiveZip(desktop.page, original);
  await dialog.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  const card = desktop.page.locator('.case-card');
  await expect(card).toHaveCount(1);
  const onDesktop = async () => {
    await card.locator('.case-actions-menu summary').click();
    await card.getByRole('button', { name: 'Für anderen Rechner speichern' }).click();
    await expect(desktop.page.locator('#toast')).toContainText('Weitergabedatei gespeichert');
    return desktop.page.evaluate(() => window.nativeDownload);
  };
  const before = await onDesktop();
  await card.getByRole('button', { name: 'Bearbeiten' }).click();
  await expect(desktop.page.locator('#activeCaseTitle')).toHaveText('QA-WEITERGABE');
  await desktop.page.evaluate(() => window.eval('showDashboard')());
  const after = await onDesktop();
  expect(before.contentHash).toBe(original.contentHash);
  expect(after.contentHash).toBe(original.contentHash);
  expect(after.kind).toBe('traceline-case-handover-zip');
  expect(after.path).toBe('/synthetic/Weitergabe.zip');
  expect(after.case.modules[0].attachments[0].dataUrl).toBeUndefined();

  await edit(web.page, 'QA-WEITERGABE', 'Stand aus dem Web');
  const updated = await handOver(web.page, 'QA-WEITERGABE', file('back'));
  await card.getByRole('button', { name: 'Bearbeiten' }).click();
  dialog = await receiveZip(desktop.page, updated);
  await dialog.getByRole('button', { name: 'Neuere Fassung übernehmen' }).click();
  await expect(desktop.page.locator('#toast')).toContainText('Synthetischer Fehler beim Papierkorb');
  expect(await subjects(desktop.page)).toEqual(['Ausgangsstand', 'Stand aus dem Web']);
  const calls = await desktop.page.evaluate(() => window.nativeCalls);
  expect(calls.lastIndexOf('import_case_handover')).toBeLessThan(calls.lastIndexOf('trash_case'));
  expect(calls).not.toContain('save_export_to_path');
  await Promise.all([web.context.close(), desktop.context.close()]);
});

// WebKit refuses fetch() of data: URLs above ~32-64 MiB. A case with one large
// synthetic attachment must still import (and hash) through the same path.
test('a case with an 80 MiB attachment imports in every browser', async ({ browser }, info) => {
  test.slow();
  const big = Buffer.alloc(80 * 1024 * 1024, 7);
  big.write('TraceLine-Grossbeleg', 0);
  const sha256 = createHash('sha256').update(big).digest('hex');
  const item = { id: 'gross-qa', version: 6, case: { caseNumber: 'QA-GROSS', subject: 'Großbeleg' },
    modules: [{ id: 'g1', type: 'person', values: { name: 'Synthetisch' }, images: [], attachments: [
      { id: 'gross-1', name: 'gross.bin', type: 'application/octet-stream', size: big.length, sha256, dataUrl: `data:application/octet-stream;base64,${big.toString('base64')}` }] }], canvas: {} };
  const path = info.outputPath('gross.json');
  await fs.writeFile(path, JSON.stringify(item));
  const b = await computer(browser);
  const prompts = [];
  b.page.removeAllListeners('dialog');
  b.page.on('dialog', dialog => { prompts.push(dialog.message()); dialog.type() === 'confirm' ? dialog.accept() : dialog.dismiss(); });
  await b.page.locator('#projectFileInput').setInputFiles(path);
  await expect(b.page.locator('.case-card', { hasText: 'QA-GROSS' })).toHaveCount(1, { timeout: 60000 });
  const stored = await b.page.evaluate(async () => {
    const item = structuredClone(window.eval('caseStore.cases')[0]);
    await window.eval('hydrateProjectAssets')(item);
    const bytes = await (await window.eval('fetchLocalAsset')(item.modules[0].attachments[0].dataUrl)).arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return { size: bytes.byteLength, sha256: [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('') };
  });
  expect(stored).toEqual({ size: big.length, sha256 });
  expect(prompts).toEqual([expect.stringContaining('als neue Kopien importieren')]);
  await b.context.close();
});
