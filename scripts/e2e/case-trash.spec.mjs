// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { createServer } from 'node:http';

const caseKey = 'osint-berichtsbaukasten.cases.v2';
const trashKey = 'osint-berichtsbaukasten.trash.v1';
const fixture = { id: 'trash-qa', version: 6, case: { caseNumber: 'QA-PAPIERKORB', subject: 'Synthetischer Vorgang' }, modules: [], canvas: {} };

async function openWeb(page, extra = [], url = '/') {
  await page.addInitScript(({caseKey, fixture, extra}) => {
    if (!localStorage.getItem(caseKey)) localStorage.setItem(caseKey, JSON.stringify({ version:2, cases:[fixture, ...extra] }));
  }, {caseKey, fixture, extra});
  await page.goto(url);
  await expect(page.locator('body')).not.toHaveAttribute('inert');
}

async function openTrash(page) {
  await page.getByRole('button', { name:'Papierkorb', exact:true }).click();
  await expect(page.locator('#caseCounter')).toHaveText('Papierkorb · Bisherige Vorgänge');
}

test('web trash is separate from archive and restores a deleted case after reload', async ({ page }) => {
  await openWeb(page);
  await page.locator('.case-actions-menu summary').click();
  await page.getByRole('button', { name:'Archivieren', exact:true }).click();
  await expect(page.getByText('Kein aktiver Vorgang gefunden')).toBeVisible();
  await openTrash(page);
  await expect(page.getByText('0 gelöschte Vorgänge')).toBeVisible();
  await page.locator('#trashFilterButton').click();
  await page.getByRole('button', { name:'Archiviert', exact:true }).click();
  await expect(page.getByText('QA-PAPIERKORB', { exact:true })).toBeVisible();
  await page.locator('.case-actions-menu summary').click();
  await page.getByRole('button', { name:'In Papierkorb' }).click();
  await expect(page.getByText('Keine archivierten Vorgänge')).toBeVisible();
  await page.reload();
  await openTrash(page);
  await expect(page.getByText('QA-PAPIERKORB', { exact:true })).toBeVisible();
  await expect(page.getByText('Gelöscht am', { exact:false })).toBeVisible();
  await expect(page.getByText('Browserprofil · geschätzter Umfang', { exact:true })).toBeVisible();
  await page.getByRole('button', { name:'Wiederherstellen', exact:true }).click();
  await expect(page.getByText('0 gelöschte Vorgänge')).toBeVisible();
  await page.locator('#trashFilterButton').click();
  await page.getByRole('button', { name:'Archiviert', exact:true }).click();
  await expect(page.getByText('QA-PAPIERKORB', { exact:true })).toBeVisible();
});

test('web trash restores a labelled copy on an ID collision and empties only with confirmation', async ({ page }) => {
  await openWeb(page, [{...fixture, id:'second-qa', case:{caseNumber:'ZWEITER-QA'}}]);
  await page.evaluate(({trashKey, fixture}) => localStorage.setItem(trashKey,
    JSON.stringify([{token:'old-qa', deletedAtMs:1700000000000, project:{...fixture, case:{...fixture.case, subject:'Frühere Fassung'}}}])),
  {trashKey, fixture});
  await openTrash(page);
  await page.getByRole('button', { name:'Wiederherstellen', exact:true }).click();
  await expect(page.getByText('0 gelöschte Vorgänge')).toBeVisible();
  await page.locator('#trashFilterButton').click();
  await expect(page.getByText('Frühere Fassung (wiederhergestellte Kopie)', { exact:true })).toBeVisible();
  await expect(page.getByText('Synthetischer Vorgang', { exact:true })).toBeVisible();
  await page.locator('[data-case-id="second-qa"] .case-actions-menu summary').click();
  await page.locator('[data-case-id="second-qa"] [data-delete-case]').click();
  await expect(page.getByText('ZWEITER-QA', { exact:true })).toBeHidden();
  await openTrash(page);
  await page.getByRole('button', { name:'Papierkorb leeren' }).click();
  const dialog = page.getByRole('dialog', { name:'Papierkorb leeren' });
  await expect(dialog.getByRole('button', { name:'Jetzt leeren' })).toBeDisabled();
  await dialog.getByRole('button', { name:'Abbrechen' }).click();
  await expect(page.getByText('ZWEITER-QA', { exact:true })).toBeVisible();
  await page.getByRole('button', { name:'Papierkorb leeren' }).click();
  await dialog.locator('input').fill('LEEREN');
  await dialog.getByRole('button', { name:'Jetzt leeren' }).click();
  await expect(page.getByText('0 gelöschte Vorgänge')).toBeVisible();
  expect(await page.evaluate(trashKey => JSON.parse(localStorage.getItem(trashKey)), trashKey)).toEqual([]);
});

test('desktop displays native sizes and saved author and requires explicit permanent deletion', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 880 });
  await page.addInitScript(fixture => {
    window.qaCalls = [];
    window.qaRetention = [{name:'.restore-1-1700000000000000000-0', path:'/synthetic/Ablage/previous', bytes:2048, createdAtMs:1700000000000}];
    window.qaTrash = [{token:'native-qa', deletedAtMs:1700000000000, deletedBy:{name:'QA-Bearbeitung'}, project:fixture}];
    window.__TAURI__ = { core:{ invoke:async (command,args) => {
      window.qaCalls.push({ command,args });
      if (command === 'desktop_storage_generation') return '';
      if (command === 'local_llm_status') return JSON.stringify({status:'unavailable'});
      if (command === 'load_case_projects') return [];
      if (command === 'list_case_trash') return JSON.stringify(window.qaTrash);
      if (command === 'desktop_safety_storage') return JSON.stringify({
        trash:{path:'/synthetic/Papierkorb',bytes:1024},
        backups:{path:'/synthetic/Sicherungen',bytes:1048576},
        fallback:{path:'/synthetic/Ablage',bytes:2048,count:window.qaRetention.length,entries:window.qaRetention},
      });
      if (command === 'purge_storage_retention') window.qaRetention = [];
      if (command === 'purge_trashed_case') window.qaTrash = [];
      return null;
    }}};
  }, fixture);
  await page.goto('/');
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  const count = page.locator('#caseCounter');
  await expect(count).toHaveText('0 aktive Vorgänge');
  expect(await count.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expect(page.locator('#storageUsageButton')).toBeHidden();
  const more = page.locator('.topbar-more summary');
  await more.click();
  await page.getByRole('button', { name:'Speicherübersicht' }).click();
  const storage = page.getByRole('dialog', {name:'Papierkorb und automatische Sicherungen'});
  await expect(storage).toContainText('/synthetic/Sicherungen');
  await expect(storage).toContainText('MB');
  await expect(storage).toContainText('Rückfallordner früherer ZIP-Wiederherstellungen · 1 Ordner');
  await expect(storage).toContainText('nie automatisch');
  await storage.getByRole('button', {name:/Im .* zeigen/}).click();
  await storage.getByRole('button', {name:'Endgültig löschen'}).click();
  const cleanup = page.getByRole('dialog', {name:'Sicherung endgültig löschen'});
  await expect(cleanup.getByRole('button', {name:'Endgültig löschen'})).toBeDisabled();
  await cleanup.getByRole('button', {name:'Abbrechen'}).click();
  await expect(storage).toContainText('/synthetic/Ablage/previous');
  await storage.getByRole('button', {name:'Endgültig löschen'}).click();
  await cleanup.locator('input').fill('LÖSCHEN');
  await cleanup.getByRole('button', {name:'Endgültig löschen'}).click();
  await expect(storage).toContainText('Rückfallordner früherer ZIP-Wiederherstellungen · 0 Ordner');
  expect(await page.evaluate(() => window.qaCalls.filter(call => call.command === 'purge_storage_retention' || call.command === 'reveal_storage_retention')))
    .toEqual([
      {command:'reveal_storage_retention',args:{kind:'fallback',name:'.restore-1-1700000000000000000-0'}},
      {command:'purge_storage_retention',args:{kind:'fallback',name:'.restore-1-1700000000000000000-0',confirmation:'LÖSCHEN'}},
    ]);
  await storage.getByRole('button', {name:'Schließen'}).click();
  await expect(more).toBeFocused();
  await openTrash(page);
  await expect(page.getByText('/synthetic/Papierkorb')).toBeVisible();
  await expect(page.getByText('QA-Bearbeitung', {exact:false})).toBeVisible();
  await page.getByRole('button', {name:'Endgültig löschen'}).click();
  const dialog = page.getByRole('dialog', {name:'Vorgang endgültig löschen'});
  await expect(dialog.getByRole('button', {name:'Jetzt endgültig löschen'})).toBeDisabled();
  await dialog.locator('input').fill('LÖSCHEN');
  await dialog.getByRole('button', {name:'Jetzt endgültig löschen'}).click();
  await expect(page.getByText('0 gelöschte Vorgänge')).toBeVisible();
  expect(await page.evaluate(() => window.qaCalls.find(call => call.command === 'purge_trashed_case').args))
    .toEqual({token:'native-qa',confirmation:'LÖSCHEN'});
});

test('web retains the original attachment until its case is explicitly purged', async ({ page }) => {
  const bytes = 'data:text/plain;base64,UVEtQmVsZWc=';
  const attachmentCase = {
    ...fixture, id:'attachment-case', case:{caseNumber:'QA-BELEG'},
    modules:[{id:'note',type:'person',values:{name:'QA'},images:[],
      attachments:[{id:'file',name:'qa.txt',type:'text/plain',size:8,dataUrl:bytes}]}]
  };
  await openWeb(page, [attachmentCase]);
  const key = 'attachment-case/file';
  const readAsset = () => page.evaluate(key => window.indexedDbAsset('get', key), key);
  expect(await readAsset()).toBe(bytes);
  await page.locator('[data-case-id="attachment-case"] .case-actions-menu summary').click();
  await page.locator('[data-case-id="attachment-case"] [data-delete-case]').click();
  await expect(page.locator('[data-case-id="attachment-case"]')).toHaveCount(0);
  expect(await readAsset()).toBe(bytes);
  await openTrash(page);
  await page.getByRole('button', {name:'Wiederherstellen',exact:true}).click();
  await expect(page.getByText('0 gelöschte Vorgänge')).toBeVisible();
  expect(await readAsset()).toBe(bytes);
  await page.locator('#trashFilterButton').click();
  await page.locator('[data-case-id="attachment-case"] .case-actions-menu summary').click();
  await page.locator('[data-case-id="attachment-case"] [data-delete-case]').click();
  await expect(page.locator('[data-case-id="attachment-case"]')).toHaveCount(0);
  await openTrash(page);
  await page.getByRole('button', {name:'Endgültig löschen'}).click();
  const dialog = page.getByRole('dialog', {name:'Vorgang endgültig löschen'});
  await dialog.locator('input').fill('LÖSCHEN');
  await dialog.getByRole('button', {name:'Jetzt endgültig löschen'}).click();
  await expect(page.getByText('0 gelöschte Vorgänge')).toBeVisible();
  expect(await readAsset()).toBeUndefined();
  await page.locator('#trashFilterButton').click();
  await expect(page.getByText('QA-PAPIERKORB', {exact:true})).toBeVisible();
});

test('web trash also works after its local origin goes offline', async ({ page, baseURL }) => {
  // Stop this test's listener. WebKit's simulated offline mode skips the
  // Service Worker on navigation, unlike an actual failed connection.
  const server = createServer(async (request, response) => {
    try {
      const file = new URL(request.url, baseURL);
      const source = new URL(baseURL);
      source.pathname = file.pathname;
      source.search = file.search;
      const asset = await fetch(source);
      response.writeHead(asset.status, { 'Content-Type': asset.headers.get('content-type') || 'application/octet-stream' });
      response.end(Buffer.from(await asset.arrayBuffer()));
    } catch {
      response.writeHead(502).end();
    }
  });
  const stop = () => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const home = `http://127.0.0.1:${server.address().port}/`;
    await openWeb(page, [], home);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
    await page.goto('about:blank');
    await stop();
    await page.goto(home);
    await page.locator('.case-actions-menu summary').click();
    await page.getByRole('button', { name:'In Papierkorb' }).click();
    await expect(page.getByText('Kein aktiver Vorgang gefunden')).toBeVisible();
    await openTrash(page);
    await expect(page.getByText('QA-PAPIERKORB', { exact:true })).toBeVisible();
    await page.getByRole('button', { name:'Wiederherstellen', exact:true }).click();
    await expect(page.getByText('0 gelöschte Vorgänge')).toBeVisible();
  } finally {
    if (server.listening) await stop();
  }
});

test('Startseite sortiert drei Vorgänge und schließt Menüs per Escape ohne Datenänderung', async ({page}) => {
  await page.setViewportSize({width:1600,height:950});
  await openWeb(page, ['QA-10', 'QA-2'].map(id => ({...fixture,id,case:{caseNumber:id}})));
  const cards = page.locator('#caseGrid [data-case-id]');
  await expect(cards).toHaveCount(3);
  const stored = () => page.evaluate(key => localStorage.getItem(key), caseKey);
  const before = await stored();
  await page.locator('#caseSort').selectOption('title');
  await expect(cards.locator('h3').first()).toHaveText('QA-2');
  const tops = await cards.evaluateAll(items => items.map(item => item.offsetTop));
  expect(new Set(tops).size).toBe(1);
  for (const menu of ['#manageMenu', '.case-actions-menu']) {
    const summary = page.locator(menu + ' summary').first();
    await summary.click();
    await expect(page.locator(menu + '[open]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator(menu + '[open]')).toHaveCount(0);
    await expect(summary).toBeFocused();
  }
  await page.locator('#trashFilterButton').click();
  await expect(page.locator('#caseSort')).toBeDisabled();
  await page.locator('#archiveFilterButton').click();
  await expect(page.locator('#archiveFilterButton')).toHaveAttribute('aria-pressed','true');
  await page.locator('#activeFilterButton').click();
  await expect(cards).toHaveCount(3);
  expect(await stored()).toBe(before);
});
