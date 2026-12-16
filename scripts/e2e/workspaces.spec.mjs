// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from '@playwright/test';

const casesKey = 'osint-berichtsbaukasten.cases.v2';
const profilesKey = 'osint-berichtsbaukasten.profiles.v1';
const legacy = {id:'legacy-qa', version:6, case:{caseNumber:'ALT-QA'}, modules:[], canvas:{}};
const teamA = {id:'team-a', name:'Team A', kind:'person', color:'#23669e'};
const teamB = {id:'team-b', name:'Team B', kind:'person', color:'#367252'};

async function seed(page, cases, workspaces = []) {
  await page.addInitScript(({casesKey, profilesKey, cases, workspaces}) => {
    if (location.protocol !== 'http:') return;
    if (!localStorage.getItem(casesKey)) localStorage.setItem(casesKey, JSON.stringify({version:6, cases}));
    if (!localStorage.getItem(profilesKey)) localStorage.setItem(profilesKey, JSON.stringify({version:2, profiles:[], workspaces}));
  }, {casesKey, profilesKey, cases, workspaces});
  await page.goto('/');
}

const currentChip = page => page.locator('header [data-workspace-picker]').first();
const workspaces = page => page.getByRole('dialog', {name:'Arbeitsbereich wechseln'});
async function switchTo(page, name) {
  await currentChip(page).click();
  await workspaces(page).getByRole('button', { name, exact:true }).click();
  await expect(workspaces(page)).toBeHidden();
  await expect(currentChip(page).locator('[data-workspace-name]')).toHaveText(name);
}

async function addPerson(dialog, name) {
  await dialog.getByLabel('Neuen Namen anlegen').fill(name);
  await dialog.getByRole('button', {name:'Anlegen und öffnen'}).click();
  await expect(dialog).toBeHidden();
}

test('Arbeitsbereich speichert eigene Aufgaben und Notizen, erlaubt Löschung und merkt sich die Leiste', async ({ page }, info) => {
  await seed(page, [
    { ...legacy, id:'qa-a', workspaceId:teamA.id, case:{caseNumber:'VORGANG-A'} },
    { ...legacy, id:'qa-b', workspaceId:teamB.id, case:{caseNumber:'VORGANG-B'} },
  ], [teamA, teamB]);
  await page.getByRole('dialog', { name:'Wer arbeitet?' }).getByRole('button', { name:'Team A', exact:true }).click();
  const panel = page.getByRole('complementary', { name:'Meine Aufgaben' });
  const toggle = page.locator('#workspaceDeskToggle');
  await expect(panel).toBeVisible();
  await panel.getByRole('textbox', { name:'Neue Aufgabe' }).fill('Unterlagen abgleichen');
  await panel.getByRole('textbox', { name:'Neue Aufgabe' }).press('Enter');
  await expect(toggle).toHaveText('Meine Aufgaben · 1 offen');
  await panel.locator('.workspace-desk-task .workspace-desk-actions summary').click();
  await panel.getByRole('button', { name:'Bearbeiten', exact:true }).click();
  const edit = page.getByRole('dialog', { name:'Aufgabe bearbeiten' });
  await edit.getByLabel('Fällig am').fill('2026-12-09');
  await expect(edit.getByLabel('Vorgang').locator('option')).toHaveText(['Ohne Vorgang', 'VORGANG-A']);
  await edit.getByLabel('Vorgang').selectOption({ label:'VORGANG-A' });
  await edit.getByRole('button', { name:'Speichern' }).click();
  await expect(edit).toBeHidden();
  await expect(panel.locator('time')).toHaveAttribute('datetime', '2026-12-09');
  await panel.getByRole('checkbox', { name:'Unterlagen abgleichen' }).check();
  await expect(toggle).toHaveText('Meine Aufgaben');

  const note = panel.getByRole('textbox', { name:'Neue Notiz' });
  const entries = panel.locator('.workspace-desk-note-entry');
  await expect(panel.getByRole('button', { name:'Notiz hinzufügen' })).toBeDisabled();
  // Dragging the resize handle cannot shrink the field below about four lines.
  expect(await note.evaluate(field => { field.style.height = '12px'; const height = field.getBoundingClientRect().height; field.style.height = ''; return height; })).toBeGreaterThanOrEqual(80);
  await note.fill('Rückfragen <QA> sammeln.\nZweite Zeile.');
  await panel.getByRole('button', { name:'Notiz hinzufügen' }).click();
  await expect(entries).toHaveCount(1);
  await expect(note).toBeEmpty();
  await expect(panel.getByRole('button', { name:'Notiz hinzufügen' })).toBeDisabled();
  await expect(entries.first().locator('p')).toHaveText('Rückfragen <QA> sammeln.\nZweite Zeile.');
  await expect(entries.first().locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);
  await note.fill('Zweite Notiz');
  await note.press('Tab');
  await panel.getByRole('button', { name:'Notiz hinzufügen' }).click();
  await expect(entries.locator('p')).toHaveText(['Rückfragen <QA> sammeln.\nZweite Zeile.', 'Zweite Notiz']);
  await page.locator('#caseDashboard').screenshot({ path:info.outputPath('arbeitsbereich-hell.png'), animations:'disabled' });
  await page.evaluate(() => applyTheme('dark'));
  await page.locator('#caseDashboard').screenshot({ path:info.outputPath('arbeitsbereich-dunkel.png'), animations:'disabled' });
  await page.emulateMedia({ colorScheme:'dark' });
  await page.evaluate(() => applyTheme('system'));
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await panel.getByRole('button', { name:'VORGANG-A' }).click();
  await expect(page.locator('#activeCaseTitle')).toHaveText('VORGANG-A');
  await expect(toggle).toBeHidden();
  await page.locator('#backToCasesButton').click();
  await expect(panel).toBeVisible();

  await note.fill('Entwurf bleibt');
  await switchTo(page, 'Team B');
  await expect(note).toBeEmpty();
  await expect(entries).toHaveCount(0);
  await expect(panel.getByRole('checkbox')).toHaveCount(0);
  await switchTo(page, 'Team A');
  await expect(note).toHaveValue('Entwurf bleibt');
  await expect(entries).toHaveCount(2);
  await panel.getByRole('button', { name:'Aufgabenleiste ausblenden' }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await page.reload();
  await expect(panel).toBeHidden();
  await toggle.click();
  await expect(panel.getByRole('checkbox', { name:'Unterlagen abgleichen' })).toBeChecked();
  await panel.locator('.workspace-desk-task .workspace-desk-actions summary').click();
  await panel.getByRole('button', { name:'Löschen', exact:true }).click();
  await expect(panel.getByRole('checkbox')).toHaveCount(0);
  await panel.getByRole('button', { name:'Rückgängig' }).click();
  await expect(panel.getByRole('checkbox', { name:'Unterlagen abgleichen' })).toBeChecked();
  await expect(entries).toHaveCount(2);
  // The ⋯ menus close on a click elsewhere, on Escape and when another one opens.
  const taskMenu = panel.locator('.workspace-desk-task .workspace-desk-actions');
  const noteMenu = entries.first().locator('.workspace-desk-actions');
  await taskMenu.locator('summary').click();
  await expect(taskMenu).toHaveAttribute('open', '');
  await panel.getByRole('heading', { name:'Meine Aufgaben' }).click();
  await expect(taskMenu).not.toHaveAttribute('open');
  await taskMenu.locator('summary').click();
  await page.locator('#caseGrid').click({ position:{ x:5, y:5 } });
  await expect(taskMenu).not.toHaveAttribute('open');
  await taskMenu.locator('summary').click();
  await noteMenu.locator('summary').click();
  await expect(noteMenu).toHaveAttribute('open', '');
  await expect(taskMenu).not.toHaveAttribute('open');
  await page.keyboard.press('Escape');
  await expect(noteMenu).not.toHaveAttribute('open');
  await expect(noteMenu.locator('summary')).toBeFocused();
  // Edit and delete single sections; deleting can be undone at the same position.
  await entries.nth(1).locator('.workspace-desk-actions summary').click();
  await entries.nth(1).getByRole('button', { name:'Bearbeiten', exact:true }).click();
  const editNote = page.getByRole('dialog', { name:'Notiz bearbeiten' });
  await expect(editNote.getByLabel('Notiz')).toHaveValue('Zweite Notiz');
  expect(await editNote.getByLabel('Notiz').evaluate(field => { field.style.height = '12px'; return field.getBoundingClientRect().height; })).toBeGreaterThanOrEqual(80);
  await editNote.getByLabel('Notiz').fill('Zweite Notiz, ergänzt');
  await editNote.getByRole('button', { name:'Speichern' }).click();
  await expect(editNote).toBeHidden();
  await expect(entries.nth(1).locator('p')).toHaveText('Zweite Notiz, ergänzt');
  await expect(entries.nth(1).locator('header')).toContainText('bearbeitet');
  await entries.first().locator('.workspace-desk-actions summary').click();
  await entries.first().getByRole('button', { name:'Löschen', exact:true }).click();
  await expect(entries.locator('p')).toHaveText(['Zweite Notiz, ergänzt']);
  await panel.getByRole('button', { name:'Rückgängig' }).click();
  await expect(entries.locator('p')).toHaveText(['Rückfragen <QA> sammeln.\nZweite Zeile.', 'Zweite Notiz, ergänzt']);
  await expect(panel.getByRole('button', { name:'Rückgängig' })).toBeHidden();
  const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).workspaces.find(item => item.id === 'team-a').desk, profilesKey);
  expect(Object.keys(stored).sort()).toEqual(['notes', 'tasks']);
  expect(stored.notes.map(item => item.text)).toEqual(['Rückfragen <QA> sammeln.\nZweite Zeile.', 'Zweite Notiz, ergänzt']);

  await page.setViewportSize({ width:850, height:800 });
  await expect(panel).toBeVisible();
  const bounds = await panel.boundingBox();
  const cases = await page.locator('#caseGrid').boundingBox();
  expect(bounds.y).toBeGreaterThan(cases.y + cases.height);
});

test('fehlgeschlagene native Notizspeicherung erlaubt Wiederholen ohne Datenverlust oder Dublette', async ({ page }) => {
  await page.addInitScript(({ teamA, legacy }) => {
    let profiles = JSON.stringify({ profiles: [], workspaces: [teamA] });
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'desktop_storage_generation') return '';
      if (command === 'local_llm_status') return JSON.stringify({ status: 'unavailable' });
      if (command === 'load_profiles') return profiles;
      if (command === 'load_case_projects') return [JSON.stringify({ ...legacy, workspaceId: teamA.id })];
      if (command === 'save_profiles') {
        await new Promise(resolve => { window.completeNoteSave = resolve; });
        if (window.failNoteSave) throw new Error('Synthetischer Speicherfehler');
        profiles = args.profilesJson;
      }
      return null;
    } } };
  }, { teamA, legacy });
  await page.goto('/');
  await page.getByRole('dialog', { name: 'Wer arbeitet?' }).getByRole('button', { name: 'Team A', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Meine Aufgaben' });
  const draft = panel.getByRole('textbox', { name: 'Neue Notiz' });
  const entries = panel.locator('.workspace-desk-note-entry p');
  const finish = async fail => {
    await expect.poll(() => page.evaluate(() => typeof window.completeNoteSave)).toBe('function');
    await page.evaluate(fail => {
      window.failNoteSave = fail;
      window.completeNoteSave();
      delete window.completeNoteSave;
    }, fail);
  };
  await draft.fill('QA Entwurf <QA>');
  await panel.getByRole('button', { name: 'Notiz hinzufügen' }).click();
  await finish(true);
  await expect(draft).toHaveValue('QA Entwurf <QA>');
  await expect(entries).toHaveCount(0);
  await panel.getByRole('button', { name: 'Notiz hinzufügen' }).click();
  await finish(false);
  await expect(entries).toHaveText(['QA Entwurf <QA>']);

  await panel.locator('.workspace-desk-note-entry summary').click();
  await panel.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Notiz bearbeiten' });
  const editDraft = edit.getByRole('textbox', { name: 'Notiz' });
  await editDraft.fill('QA Ergänzung');
  await edit.getByRole('button', { name: 'Speichern' }).click();
  await expect(editDraft).not.toBeEditable();
  await expect(edit.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
  await finish(true);
  await expect(editDraft).toBeEditable();
  await expect(editDraft).toHaveValue('QA Ergänzung');
  await expect(entries).toHaveText(['QA Entwurf <QA>']);
  await edit.getByRole('button', { name: 'Speichern' }).click();
  await finish(false);
  await expect(edit).toBeHidden();
  await expect(entries).toHaveText(['QA Ergänzung']);

  await panel.locator('.workspace-desk-note-entry summary').click();
  await panel.getByRole('button', { name: 'Löschen', exact: true }).click();
  await finish(true);
  await expect(entries).toHaveText(['QA Ergänzung']);
  await expect(panel.getByRole('button', { name: 'Rückgängig' })).toBeHidden();
  await panel.locator('.workspace-desk-note-entry summary').click();
  await panel.getByRole('button', { name: 'Löschen', exact: true }).click();
  await finish(false);
  await expect(entries).toHaveCount(0);
  await panel.getByRole('button', { name: 'Rückgängig' }).click();
  await finish(true);
  await expect(panel.getByRole('button', { name: 'Rückgängig' })).toBeVisible();
  await panel.getByRole('button', { name: 'Rückgängig' }).click();
  await finish(false);
  await expect(entries).toHaveText(['QA Ergänzung']);
  await expect(panel.getByRole('button', { name: 'Rückgängig' })).toBeHidden();

  const task = panel.getByRole('textbox', { name: 'Neue Aufgabe' });
  await task.fill('QA <Probe> & Rückfrage');
  await task.press('Enter');
  await finish(true);
  await expect(task).toHaveValue('QA <Probe> & Rückfrage');
  await page.locator('#caseSearchInput').fill('QA');
  await expect(task).toHaveValue('QA <Probe> & Rückfrage');
  await task.press('Enter');
  await finish(false);
  await expect(task).toHaveValue('');
  await expect(panel.locator('.workspace-desk-task')).toHaveCount(1);
  await expect(panel.locator('.workspace-desk-task')).toContainText('QA <Probe> & Rückfrage');
});

test('eine einzelne Notiz aus v259 bis v261 wird zum ersten Abschnitt und bleibt bearbeitbar', async ({ page }) => {
  await seed(page, [{ ...legacy, id:'qa-a', workspaceId:teamA.id, case:{caseNumber:'VORGANG-A'} }],
    [{ ...teamA, desk:{ tasks:[], note:'Alte Notiz\nmit zwei Zeilen' } },
     { id:'qa-sicherung', name:'Gesicherte Vorgänge', kind:'backup', color:'#555555', savedDesks:[{ name:'QA Alt', desk:{ tasks:[], note:'Gesicherte alte Notiz' } }] }]);
  await page.getByRole('dialog', { name:'Wer arbeitet?' }).getByRole('button', { name:'Team A', exact:true }).click();
  const panel = page.getByRole('complementary', { name:'Meine Aufgaben' });
  const entries = panel.locator('.workspace-desk-note-entry');
  await expect(entries).toHaveCount(1);
  await expect(entries.first().locator('header')).toHaveText('Frühere Notiz');
  await expect(entries.first().locator('p')).toHaveText('Alte Notiz\nmit zwei Zeilen');
  await expect(panel.getByRole('textbox', { name:'Neue Notiz' })).toBeEmpty();
  await panel.getByRole('textbox', { name:'Neue Notiz' }).fill('Neue Notiz');
  await panel.getByRole('button', { name:'Notiz hinzufügen' }).click();
  await expect(entries.locator('p')).toHaveText(['Alte Notiz\nmit zwei Zeilen', 'Neue Notiz']);
  const desk = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).workspaces.find(item => item.id === 'team-a').desk, profilesKey);
  expect(desk.notes[0]).toEqual({ id:'legacy-note', text:'Alte Notiz\nmit zwei Zeilen', createdAt:'', updatedAt:'' });
  expect(desk).not.toHaveProperty('note');
  await switchTo(page, 'Gesicherte Vorgänge');
  const saved = page.getByRole('complementary', { name:'Gesicherte Aufgaben' });
  await saved.locator('summary', { hasText:'QA Alt' }).click();
  await expect(saved.locator('.workspace-desk-note-entry p')).toHaveText('Gesicherte alte Notiz');
  await expect(saved.locator('.workspace-desk-note-entry .workspace-desk-actions')).toHaveCount(0);
});

test('startup asks for a name, separates old and new cases, and re-asks in a new window', async ({ page, context, baseURL }) => {
  await seed(page, [legacy]);
  const startup = page.getByRole('dialog', {name:'Wer arbeitet?'});
  await expect(startup).toBeVisible();
  expect(await page.evaluate(() => {
    const outside = document.querySelector('#dashboardNewCaseButton');
    outside.focus();
    return document.activeElement === outside;
  })).toBe(false);
  await addPerson(startup, 'Team A');
  await expect(currentChip(page)).toHaveText('Team A');
  await expect(page.locator('#caseGrid').getByText('ALT-QA', {exact:true})).toHaveCount(0);
  await page.locator('#dashboardNewCaseButton').click();
  await page.locator('[data-case-mode-create]').click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  await page.locator('#caseForm [data-field="caseNumber"]').fill('NEU-QA');
  await page.locator('#backToCasesButton').click();
  await expect(page.locator('#caseGrid').getByText('NEU-QA', {exact:true})).toBeVisible();
  await currentChip(page).click();
  await addPerson(workspaces(page), 'Team B');
  await expect(currentChip(page)).toHaveText('Team B');
  await expect(page.locator('#caseGrid').getByText('NEU-QA', {exact:true})).toHaveCount(0);
  await switchTo(page, 'Bisherige Vorgänge');

  await page.locator('[data-case-id="legacy-qa"]').locator('.case-actions-menu summary').click();
  await page.locator('[data-case-id="legacy-qa"]').getByRole('button', {name:'An Kollegen übergeben'}).click();
  const transfer = page.getByRole('dialog', {name:'Vorgang übergeben'});
  await transfer.getByLabel('Zielarbeitsbereich').selectOption({label:'Team B'});
  await transfer.getByRole('button', {name:'Abbrechen'}).click();
  await expect(page.locator('#caseGrid').getByText('ALT-QA', {exact:true})).toBeVisible();
  await page.locator('[data-case-id="legacy-qa"]').locator('.case-actions-menu summary').click();
  await page.locator('[data-case-id="legacy-qa"]').getByRole('button', {name:'An Kollegen übergeben'}).click();
  await transfer.getByLabel('Zielarbeitsbereich').selectOption({label:'Team B'});
  await transfer.getByRole('button', {name:'Vorgang übergeben'}).click();
  await expect(page.locator('#caseGrid').getByText('ALT-QA', {exact:true})).toHaveCount(0);
  await switchTo(page, 'Team B');
  await expect(page.locator('#caseGrid').getByText('ALT-QA', {exact:true})).toBeVisible();
  const saved = await page.evaluate(casesKey => JSON.parse(localStorage.getItem(casesKey)).cases, casesKey);
  expect(saved).toHaveLength(2);
  expect(saved.find(item => item.case.caseNumber === 'NEU-QA').workspaceId).not.toBe(saved.find(item => item.id === 'legacy-qa').workspaceId);

  await page.close();
  const newWindow = await context.newPage();
  await newWindow.goto(baseURL);
  const picker = newWindow.getByRole('dialog', {name:'Wer arbeitet?'});
  await expect(picker).toBeVisible();
  await picker.getByRole('button', {name:'Team A', exact:true}).click();
  await expect(newWindow.locator('#caseGrid').getByText('NEU-QA', {exact:true})).toBeVisible();
  await expect(newWindow.locator('#caseGrid').getByText('ALT-QA', {exact:true})).toHaveCount(0);
});

test('paper bin records the selected person and emptying a workspace leaves other entries intact', async ({ page }) => {
  await seed(page, [
    {...legacy, id:'qa-a', workspaceId:teamA.id, case:{caseNumber:'VORGANG-A'}},
    {...legacy, id:'qa-b', workspaceId:teamB.id, case:{caseNumber:'VORGANG-B'}},
  ], [teamA, teamB]);
  await page.getByRole('dialog', {name:'Wer arbeitet?'}).getByRole('button', {name:'Team A',exact:true}).click();
  await expect(page.locator('#caseGrid').getByText('VORGANG-B', {exact:true})).toHaveCount(0);
  await page.locator('.case-actions-menu summary').click();
  await page.getByRole('button', {name:'In Papierkorb'}).click();
  await expect(page.locator('#caseGrid').getByText('VORGANG-A', {exact:true})).toHaveCount(0);
  await switchTo(page, 'Team B');
  await page.locator('.case-actions-menu summary').click();
  await page.getByRole('button', {name:'In Papierkorb'}).click();
  await expect(page.locator('#caseGrid').getByText('VORGANG-B', {exact:true})).toHaveCount(0);
  await switchTo(page, 'Team A');
  await page.getByRole('button', {name:'Papierkorb', exact:true}).click();
  await expect(page.locator('#caseCounter')).toHaveText('Papierkorb · Team A');
  await expect(page.getByText(/Gelöscht am.*Team A/)).toBeVisible();
  await expect(page.locator('#caseGrid').getByText('VORGANG-B', {exact:true})).toHaveCount(0);
  await page.getByRole('button', {name:'Papierkorb leeren'}).click();
  const confirm = page.getByRole('dialog', {name:'Papierkorb leeren'});
  await confirm.locator('input').fill('LEEREN');
  await confirm.getByRole('button', {name:'Jetzt leeren'}).click();
  await expect(page.getByText('0 gelöschte Vorgänge')).toBeVisible();
  await switchTo(page, 'Team B');
  await page.getByRole('button', {name:'Papierkorb', exact:true}).click();
  await expect(page.locator('#caseGrid').getByText('VORGANG-B', {exact:true})).toBeVisible();
  await expect(page.getByText(/Gelöscht am.*Team B/)).toBeVisible();
});

test('closing a backup returns to the operator and keeps its cases available after restart', async ({ page }) => {
  const backup = { id:'backup-closed-qa', name:'Sicherung mit getrennten Vorgängen', kind:'backup', color:'#546787' };
  await seed(page, [
    { ...legacy, id:'backup-case', workspaceId:backup.id, case:{ caseNumber:'GESICHERT-QA' } },
    { ...legacy, id:'operator-case', workspaceId:teamA.id, case:{ caseNumber:'ARBEIT-QA' } },
  ], [teamA, backup]);
  await page.getByRole('dialog', {name:'Wer arbeitet?'}).getByRole('button', {name:'Team A',exact:true}).click();
  await switchTo(page, backup.name);
  await page.locator('[data-case-id="backup-case"]').getByRole('button', {name:'Bearbeiten'}).click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  await currentChip(page).click();
  await workspaces(page).getByRole('button', {name:`Sicherung „${backup.name}“ schließen`}).click();
  await expect(workspaces(page).getByText('Geschlossene Sicherungen (1)', {exact:true})).toBeVisible();
  await expect(workspaces(page).getByText('Geöffnete Sicherungen', {exact:true})).toHaveCount(0);
  await workspaces(page).getByRole('button', {name:'Abbrechen'}).click();
  await expect(currentChip(page)).toHaveText('Team A');
  await expect(page.locator('#caseGrid').getByText('ARBEIT-QA')).toBeVisible();
  await page.reload();
  await expect(currentChip(page)).toHaveText('Team A');
  await currentChip(page).click();
  await workspaces(page).getByText('Geschlossene Sicherungen (1)', {exact:true}).click();
  await workspaces(page).getByRole('button', {name:`Sicherung „${backup.name}“ wieder öffnen`}).click();
  await expect(page.locator('[data-case-id="backup-case"]')).toContainText('GESICHERT-QA');
  await currentChip(page).click();
  await expect(workspaces(page).getByText('Geöffnete Sicherungen', {exact:true})).toBeVisible();
});

test('ZIP preview opens a separate area by default and preserves the operator for deletion', async ({ page }) => {
  const backup = {id:'qa-archive', name:'Sicherung QA', kind:'backup', color:'#546787',
    savedDesks:[{ name:'Team Alt', desk:{ note:'Aus der Sicherung', tasks:[{ id:'qa-task', text:'Alte Aufgabe', done:false, dueDate:'', caseId:'zip-case' }] } }] };
  await page.addInitScript(({backup, teamA, legacy}) => {
    window.backupCalls = [];
    window.__TAURI__ = {dialog:{open:async()=>'/synthetic/qa.zip'}, core:{invoke:async (command, args) => {
      window.backupCalls.push({command,args});
      const published = sessionStorage.getItem('qa-zip-published') === 'yes';
      if (command === 'desktop_storage_generation') return published ? 'new-generation' : '';
      if (command === 'load_profiles') return JSON.stringify({profiles:[],workspaces:published ? [teamA,backup] : [teamA]});
      if (command === 'load_case_projects') return [
        JSON.stringify({...legacy,workspaceId:teamA.id}),
        ...(published ? [JSON.stringify({...legacy,id:'zip-case',workspaceId:backup.id,case:{caseNumber:'ZIP-QA'}})] : []),
      ];
      if (command === 'local_llm_status') return JSON.stringify({status:'unavailable'});
      if (command === 'preview_full_backup') return JSON.stringify({
        source:'/synthetic/qa.zip', applicationVersion:'0.18.2', cases:1, profiles:0,
        fingerprint:'a'.repeat(64), comparison:null,
      });
      if (command === 'import_backup_workspace') {
        sessionStorage.setItem('qa-zip-published', 'yes');
        sessionStorage.setItem('qa-zip-import-args', JSON.stringify(args));
        return JSON.stringify({workspace:backup,cases:1});
      }
      if (command === 'restore_full_backup') throw new Error('Der Gesamtbestand darf hier nicht ersetzt werden.');
      if (command === 'trash_case') sessionStorage.setItem('qa-deleted-by', JSON.stringify(args.deletedBy));
      return null;
    }}};
  }, {backup, teamA, legacy});
  await page.goto('/');
  await page.getByRole('dialog', {name:'Wer arbeitet?'}).getByRole('button', {name:'Team A',exact:true}).click();
  await expect(page.locator('#caseGrid').getByText('ALT-QA', {exact:true})).toBeVisible();
  await page.locator('#manageMenu summary').click();
  await page.getByRole('button', {name:'ZIP wiederherstellen',exact:true}).click();
  const preview = page.getByRole('dialog', {name:'ZIP-Wiederherstellung prüfen'});
  await preview.getByLabel('Name des neuen Arbeitsbereichs').fill('Sicherung QA');
  await preview.getByRole('button', {name:'Als Arbeitsbereich öffnen'}).click();
  await expect(currentChip(page).locator('[data-workspace-name]')).toHaveText('Sicherung QA');
  await expect(currentChip(page).locator('[data-workspace-actor]')).toHaveText('· Team A');
  await expect(page.locator('#caseGrid').getByText('ZIP-QA', {exact:true})).toBeVisible();
  await expect(page.locator('#caseGrid').getByText('ALT-QA', {exact:true})).toHaveCount(0);
  const savedDesk = page.getByRole('complementary', {name:'Gesicherte Aufgaben'});
  await savedDesk.locator('summary').click();
  await expect(savedDesk).toContainText('Aus der Sicherung');
  await expect(savedDesk.getByRole('checkbox', {name:'Alte Aufgabe'})).toBeDisabled();
  await expect(savedDesk.getByRole('button', {name:'ZIP-QA'})).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('qa-zip-import-args'))))
    .toMatchObject({filePath:'/synthetic/qa.zip', name:'Sicherung QA', fingerprint:'a'.repeat(64)});
  await page.locator('.case-actions-menu summary').click();
  await page.getByRole('button', {name:'In Papierkorb'}).click();
  await expect(page.locator('#caseGrid').getByText('ZIP-QA', {exact:true})).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('qa-deleted-by')))).toEqual({id:'team-a',name:'Team A'});
  await page.locator('#dashboardNewCaseButton').click();
  await page.locator('[data-case-mode-create]').click();
  await expect(currentChip(page).locator('[data-workspace-name]')).toHaveText('Team A');
  expect(await page.evaluate(() => window.eval('project.workspaceId'))).toBe('team-a');
  await page.locator('#backToCasesButton').click();
  await expect(page.locator('#caseGrid').getByText('ALT-QA', {exact:true})).toBeVisible();
});

test('a person can be renamed and removed with all cases transferred and a fresh name prompt', async ({ page }) => {
  await seed(page, [
    {...legacy, id:'active-qa', workspaceId:teamA.id, case:{caseNumber:'AKTIV-QA'}},
    {...legacy, id:'archived-qa', archived:true, workspaceId:teamA.id, case:{caseNumber:'ARCHIV-QA'}},
  ], [teamA, teamB]);
  await page.getByRole('dialog', {name:'Wer arbeitet?'}).getByRole('button', {name:'Team A',exact:true}).click();
  await currentChip(page).click();
  await workspaces(page).getByRole('button', {name:'„Team A“ umbenennen'}).click();
  const rename = page.getByRole('dialog', {name:'Arbeitsbereich umbenennen'});
  await rename.getByLabel('Name').fill('bisherige vorgänge');
  await rename.getByRole('button', {name:'Namen speichern'}).click();
  await expect(rename.getByRole('status')).toContainText('bereits in der Liste');
  await rename.getByLabel('Name').fill('Team A neu');
  await rename.getByRole('button', {name:'Namen speichern'}).click();
  await expect(rename).toBeHidden();
  await expect(currentChip(page)).toHaveText('Team A neu');
  expect(await page.evaluate(profilesKey => JSON.parse(localStorage.getItem(profilesKey)).workspaces[0], profilesKey))
    .toEqual({...teamA, name:'Team A neu'});

  await workspaces(page).getByRole('button', {name:'„Team A neu“ entfernen'}).click();
  const remove = page.getByRole('dialog', {name:'Arbeitsbereich entfernen'});
  await expect(remove).toContainText('2 Vorgänge');
  await remove.getByLabel('Zielarbeitsbereich').selectOption({label:'Team B'});
  await remove.getByRole('button', {name:'Abbrechen'}).click();
  await workspaces(page).getByRole('button', {name:'„Team A neu“ entfernen'}).click();
  await remove.getByLabel('Zielarbeitsbereich').selectOption({label:'Team B'});
  await remove.getByRole('button', {name:'Übergeben und entfernen'}).click();
  const startup = page.getByRole('dialog', {name:'Wer arbeitet?'});
  await expect(startup).toBeVisible();
  await expect(startup.getByRole('button', {name:'Team A neu',exact:true})).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('traceline.workspace-session.v1'))).toBeNull();
  await startup.getByRole('button', {name:'Team B',exact:true}).click();
  await expect(page.locator('[data-case-id="active-qa"]')).toContainText('AKTIV-QA');
  const cases = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).cases, casesKey);
  expect(cases.map(({id,workspaceId,archived}) => ({id,workspaceId,archived}))).toEqual([
    {id:'active-qa',workspaceId:teamB.id,archived:false},
    {id:'archived-qa',workspaceId:teamB.id,archived:true},
  ]);
});

test('Aufgabenentwurf bleibt beim Suchen und Ausblenden im eigenen Arbeitsbereich', async ({page}) => {
  await seed(page, [{ ...legacy, workspaceId: teamA.id }], [teamA,teamB]);
  await page.getByRole('dialog',{name:'Wer arbeitet?'}).getByRole('button',{name:'Team A',exact:true}).click();
  const task = page.getByRole('textbox',{name:'Neue Aufgabe'});
  const toggle = page.locator('#workspaceDeskToggle');
  if (!await task.isVisible()) await toggle.click();
  await task.fill('QA Entwurf A');
  await page.locator('#caseSearchInput').fill('ALT');
  await expect(task).toHaveValue('QA Entwurf A');
  await toggle.click();
  await toggle.click();
  await expect(task).toHaveValue('QA Entwurf A');
  await switchTo(page,'Team B');
  if (!await task.isVisible()) await toggle.click();
  await expect(task).toHaveValue('');
  await switchTo(page,'Team A');
  await expect(task).toHaveValue('QA Entwurf A');
  await task.press('Enter');
  await expect(toggle).toContainText('1 offen');
  await expect(task).toHaveValue('');
  await page.reload();
  await expect(page.locator('.workspace-desk-task')).toContainText('QA Entwurf A');
  await expect(task).toHaveValue('');
});
