import {sectionTool,outline} from './live-report-helpers.mjs';
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { expect, test } from './workspace-test-fixture.mjs';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const card = (id, values = {}) => ({
  id, type: 'docCard', values: { title: 'QA ' + id, ...values }, attachments: [], images: [],
});
const fixture = (mode, modules, canvas = {}) => ({
  id: 'qa-weitergabe', version: 6, mode, case: { caseNumber: 'QA-Weitergabe' }, modules,
  canvas: { coordinateVersion: 2, positions: {}, connections: [], groups: [], groupArrows: [], ...canvas },
});

async function importCase(page, data) {
  await page.goto('/');
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  page.on('dialog', dialog => dialog.accept());
  await page.locator('#projectFileInput').setInputFiles({
    name: 'synthetisch.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  });
  await page.locator('[data-open-case]').first().click();
}

for (const mode of ['documentationReport', 'osint']) {
  test(`Formulierungsbausteine in ${mode} auffinden und als Entwurf einfügen`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const modules = mode === 'osint'
      ? [{ id: 'a', type: 'person', values: { name: 'QA Person', includeInReport: true }, autoText: false, narrative: 'Bisherige Fassung.' }]
      : [card('a'), card('b', { derivedFromId: 'a' })];
    await importCase(page, fixture(mode, modules));
    await page.locator(mode==='osint'?'#liveReportButton':'[data-work-view="report"]').click();
    const report = page.locator(mode === 'osint' ? '#previewOverlay' : '#reportLayout');
    await expect(report.getByRole('button', { name: 'Formulierungsbausteine' })).toBeVisible();
    const item = mode === 'osint' ? report.locator('#liveReportTools') : report.locator('[data-investigation-card="a"]');
    if (mode === 'osint') await sectionTool(page,'a','Entwurf bearbeiten');
    else await item.locator('[data-investigation-edit] > summary').click();
    const picker = item.getByRole('button', { name: 'Baustein einfügen …' });
    await picker.click();
    await page.getByRole('button', { name: 'Ersten Baustein anlegen' }).click();
    const editor = page.getByRole('dialog', { name: 'Neuer Baustein' });
    await expect(editor.getByRole('textbox', { name: 'Titel' })).toBeFocused();
    await editor.getByRole('textbox', { name: 'Titel' }).fill('QA Sicherung');
    await editor.getByRole('textbox', { name: 'Text' }).fill('QA künstlicher Baustein');
    await editor.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.locator('#phraseList')).toContainText('QA Sicherung');
    await page.locator('#closePhraseLibraryButton').click();
    await expect(picker).toBeFocused();

    const field = item.locator('textarea[data-report-narrative], textarea[data-investigation-text]');
    await field.fill('Anfang Ende');
    await field.evaluate(node => node.setSelectionRange(7, 7));
    await picker.click();
    const dialog = page.getByRole('dialog', { name: 'Baustein einfügen' });
    await expect(dialog.getByRole('searchbox')).toBeFocused();
    await dialog.getByRole('searchbox').fill('künstlicher');
    await expect(dialog.getByRole('region', { name: 'Vorschau' })).toContainText('QA künstlicher Baustein');
    await dialog.getByRole('button', { name: 'Einfügen', exact: true }).click();
    await expect(field).toHaveValue('Anfang QA künstlicher Baustein Ende');
    await expect(field).toBeVisible();
    expect(await page.evaluate(() => project.mode === 'osint' ? project.modules[0].narrative : project.investigation.paragraphs.a ?? null))
      .toBe(mode === 'osint' ? 'Bisherige Fassung.' : null);
    expect(errors).toEqual([]);
  });
}

test('Vorgangsvorlage übernimmt das bearbeitete Gerüst mit neuen Referenzen', async ({ page }) => {
  const data = fixture('documentationReport', [
    card('a', { title: 'Anlass', cardNote: 'QA Nur Original', cardDate: '2026-01-04',
      stepKind: 'eigen:art', blocks: [{ id: 'block', title: 'QA Alter Block', cardNote: 'QA Blocknotiz' }] }),
    card('b', { derivedFromId: 'a', persons: 'QA Nur Fall', arrowWording: 'eigen:pfeil' }),
    { id: 'todo', type: 'todoCard', values: { title: 'Prüfen', items: [{ text: 'QA Aufgabe', done: true }] } },
    { id: 'person', type: 'person', values: { name: 'QA Person' } },
  ], {
    positions: { a: { x: 10, y: 20 }, b: { x: 500, y: 100 }, todo: { x: 650, y: 260 }, person: { x: 1000, y: 100 } },
    groups: [{ id: 'gruppe', title: 'Altgruppe', color: '#445566', x: 400, y: 0, width: 600, height: 600, members: ['b', 'todo', 'person'] }],
    groupArrows: [{ id: 'gruppenpfeil', sourceId: 'a', groupId: 'gruppe' }],
    connections: [{ id: 'kante', sourceId: 'a', targetId: 'b', relationType: 'derived', connectionLabel: 'Zusatz' }],
  });
  data.investigation = { vocabulary: { steps: [{ id: 'art', label: 'QA Art', color: '#225588' }], arrows: [{ id: 'pfeil', label: 'QA Pfeil' }] }, results: 'QA Alter Bericht' };
  await importCase(page, data);
  await page.getByLabel('Weitere Vorgangsaktionen', { exact: true }).click();
  await page.locator('#saveCaseTemplateButton').click();
  const save = page.locator('.case-template-dialog[open]');
  await save.locator('[name="name"]').fill('QA Struktur');
  await save.locator('[name="group-0"]').fill('Dokumente');
  await save.locator('[name="card-0"]').fill('Ausgangslage');
  await save.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(save).toHaveCount(0);
  const serialized = await page.evaluate(() => JSON.stringify(profileStore.caseTemplates));
  expect(serialized).not.toMatch(/Nur Original|QA Nur Fall|Alter Block|Blocknotiz|QA Person|Alter Bericht|2026-01-04|QA-Weitergabe/u);

  await page.locator('#newProjectButton').click();
  const creation = page.locator('.case-mode-dialog');
  await creation.locator(".case-mode-tile").filter({ hasText: "Dokumentation" }).click();
  await creation.locator('[name="template"]').selectOption({ label: 'QA Struktur' });
  await creation.locator('[data-case-mode-create]').click();
  await expect.poll(() => page.evaluate(() => !!project.templateId)).toBe(true);
  expect(await page.evaluate(() => {
    const [a, b, todo] = project.modules, [group] = project.canvas.groups;
    return {
      independent: !['a', 'b', 'todo', 'gruppe', 'gruppenpfeil', 'kante'].some(id =>
        [a.id, b.id, todo.id, group.id, project.canvas.groupArrows[0].id, project.canvas.connections[0].id].includes(id)),
      titles: [a.values.title, group.title], types: project.modules.map(item => item.type),
      references: [b.values.derivedFromId === a.id, project.canvas.groupArrows[0].groupId === group.id, group.members.includes(b.id)],
      colorsAndWords: [docStepColor(a), docArrowLabel(b)], tasks: todo.values.items, results: project.investigation.results,
    };
  })).toEqual({
    independent: true, titles: ['Ausgangslage', 'Dokumente'], types: ['docCard', 'docCard', 'todoCard'],
    references: [true, true, true], colorsAndWords: ['#225588', 'QA Pfeil'], tasks: [{ text: 'QA Aufgabe', done: false }], results: '',
  });

  await page.getByLabel('Weitere Vorgangsaktionen', { exact: true }).click();
  await page.locator('#caseTemplatesButton').click();
  const manage = page.locator('.case-template-dialog[open]');
  await manage.getByRole('textbox', { name: 'Vorlagenname' }).fill('QA Umbenannt');
  await manage.getByRole('button', { name: 'Umbenennen' }).click();
  await expect.poll(() => page.evaluate(() => profileStore.caseTemplates[0]?.name)).toBe('QA Umbenannt');
  await manage.getByRole('button', { name: 'Löschen', exact: true }).click();
  await expect(manage.getByRole('button', { name: 'Wirklich löschen?' })).toBeVisible();
  await manage.getByRole('button', { name: 'Wirklich löschen?' }).click();
  await expect(manage).toContainText('Noch keine Vorlagen');
});

test('Eigene Vorlage zeigt eine vereinfachte Übersicht und lässt sich direkt bearbeiten', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await importCase(page, fixture('documentationReport', [card('a')]));
  const doc = (title, x, y, stepKind = '', parent = null) => ({ type: 'docCard', title, x, y, stepKind, arrowWording: '', parent, fromSide: '', toSide: '', tasks: [] });
  const structure = {
    cards: [doc('QA Anlass', 0, 0, 'anzeige'), doc('QA Auskunft', 420, 0, 'auskunft', 0), doc('QA Chat', 420, 300, 'chat', 0), doc('QA Vermerk', 840, 0, 'eigen:art', 1),
      { type: 'todoCard', title: 'QA Liste', x: 0, y: 400, stepKind: '', arrowWording: '', parent: null, fromSide: '', toSide: '', tasks: ['QA Eins'] }],
    connections: [{ from: 2, to: 3, fromSide: '', toSide: '', label: '' }],
    groups: [{ title: 'QA Gruppe', color: '#5f4f98', x: 380, y: -40, width: 900, height: 260, members: [1, 3] }],
    groupArrows: [{ from: 2, to: 0 }], steps: [{ id: 'art', label: 'QA Art', color: '#225588' }], arrows: [],
  };
  await page.evaluate(structure => saveCaseTemplates([{ id: 'qa-vorschau', workspaceId: activeWorkspaceId, name: 'QA Vorschau', structure }]), structure);
  await page.getByLabel('Weitere Vorgangsaktionen', { exact: true }).click();
  await page.locator('#caseTemplatesButton').click();
  const manage = page.locator('.case-template-dialog[open]');
  await manage.getByRole('button', { name: 'Bearbeiten' }).click();
  await expect(manage.getByRole('button', { name: 'Einklappen' })).toHaveAttribute('aria-expanded', 'true');
  const preview = manage.locator('.template-preview-svg');
  await expect(preview).toBeVisible();
  await expect(preview.locator('.template-preview-card')).toHaveCount(5);
  await expect(preview.locator('.template-preview-group')).toHaveCount(1);
  const edges = preview.locator('.template-preview-edges line');
  await expect(edges).toHaveCount(5);
  // The head ends at the target border, outside the opaque card.
  await expect(edges.first()).toHaveAttribute('x1', '270');
  await expect(edges.first()).toHaveAttribute('x2', '420');
  await expect(edges.first()).toHaveAttribute('y2', '70');
  await expect(edges.last()).toHaveAttribute('y2', '220');
  await expect(preview).toContainText('QA Gruppe');

  await manage.getByRole('textbox', { name: 'Titel von Kärtchen 2' }).fill('QA Kontoauskunft');
  await expect(preview).toContainText('QA Kontoauskunft');
  await manage.getByRole('combobox', { name: 'Art von Kärtchen 2' }).selectOption({ label: 'Vermerk' });
  await manage.getByRole('button', { name: '+ Aufgabe' }).click();
  await expect(manage.getByRole('textbox', { name: 'Aufgabe 2 in Checkliste 5' })).toBeFocused();
  await page.keyboard.type('QA Zwei');
  await manage.getByRole('textbox', { name: 'Aufgabe 1 in Checkliste 5' }).fill('   ');
  await manage.getByRole('button', { name: 'Kärtchen 4 entfernen' }).click();
  await expect(preview.locator('.template-preview-card')).toHaveCount(4);

  await manage.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(manage.getByRole('button', { name: 'Ohne Speichern schließen?' })).toBeVisible();
  await manage.getByRole('button', { name: 'Änderungen speichern' }).click();
  await expect(manage.getByRole('button', { name: 'Schließen', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const { cards, connections, groups, groupArrows } = profileStore.caseTemplates[0].structure;
    return { titles: cards.map(item => item.title), steps: cards.map(item => item.stepKind), parents: cards.map(item => item.parent),
      tasks: cards.at(-1).tasks, connections: connections.length, members: groups[0].members, groupArrows };
  })).toEqual({
    titles: ['QA Anlass', 'QA Kontoauskunft', 'QA Vermerk', 'QA Liste'], steps: ['anzeige', 'vermerk', 'eigen:art', ''],
    parents: [null, 0, 1, null], tasks: ['QA Zwei'], connections: 0, members: [1, 2], groupArrows: [],
  });
  await expect(manage).toContainText('3 Kärtchen · 1 Gruppe · mit Checkliste');
  await manage.getByRole('button', { name: 'Schließen', exact: true }).click();
  await expect(manage).toHaveCount(0);
  expect(errors).toEqual([]);
});

const templateData = {
  id: 'qa-vorlage', workspaceId: '', name: 'QA Vorlage',
  structure: { cards: [{ type: 'docCard', title: 'Anlass', x: 10, y: 20, stepKind: '', arrowWording: '',
    parent: null, fromSide: '', toSide: '', tasks: [] }], connections: [], groups: [], groupArrows: [], steps: [], arrows: [] },
};

test('Vorlageneditor sperrt parallele Änderungen und behält den Entwurf bei einem Speicherfehler', async ({ page }) => {
  await importCase(page, fixture('documentationReport', [card('a')]));
  await page.evaluate(async data => {
    await saveCaseTemplates([{ ...data, workspaceId: activeWorkspaceId }]);
    const persist = persistProfiles;
    persistProfiles = async store => {
      try {
        await new Promise((resolve, reject) => {
          window.qaRejectTemplateSave = () => reject(new Error('QA Speicherfehler'));
        });
      } finally {
        persistProfiles = persist;
      }
      return persist(store);
    };
  }, templateData);
  await page.getByLabel('Weitere Vorgangsaktionen', { exact: true }).click();
  await page.locator('#caseTemplatesButton').click();
  const dialog = page.locator('.case-template-dialog[open]');
  await dialog.getByRole('button', { name: 'Bearbeiten' }).click();
  const title = dialog.getByRole('textbox', { name: 'Titel von Kärtchen 1' });
  const save = dialog.getByRole('button', { name: 'Änderungen speichern' });
  await title.fill('QA Entwurf');
  await save.click();
  await expect.poll(() => page.evaluate(() => Boolean(window.qaRejectTemplateSave))).toBe(true);
  await expect(title).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Umbenennen' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Löschen', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Verwerfen', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await page.evaluate(() => window.qaRejectTemplateSave());
  await expect(dialog.getByRole('alert')).toHaveText('QA Speicherfehler');
  await expect(save).toBeFocused();
  await expect(title).toBeEnabled();
  await expect(title).toHaveValue('QA Entwurf');
  expect(await page.evaluate(() => profileStore.caseTemplates[0].structure.cards[0].title)).toBe('Anlass');
  await save.click();
  await expect(page.locator('#toast')).toContainText('Vorlage gespeichert');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(title).toHaveValue('QA Entwurf');
  expect(await page.evaluate(() => profileStore.caseTemplates[0].structure.cards[0].title)).toBe('QA Entwurf');
});

const phraseData = { id: 'qa-baustein', text: 'QA Formulierung für die Weitergabe' };

async function desktopComputer(browser, baseURL, seed = [], catalog = { profiles: [] }, workspaceId = '') {
  const context = await browser.newContext();
  await context.addInitScript(({ seed, catalog, workspaceId }) => {
    sessionStorage.setItem('traceline.workspace-session.v1', JSON.stringify({ id: workspaceId, operatorId: workspaceId }));
    const cases = new Map(seed.map(item => [item.id, item]));
    let profiles = catalog, serial = 0;
    window.qaTrash = [];
    window.__TAURI__ = { dialog: { save: async () => '/synthetic/qa.zip', open: async () => '/synthetic/qa.zip' },
      core: { invoke: async (name, args) => {
        switch (name) {
          case 'load_profiles': return JSON.stringify(profiles);
          case 'load_case_projects': return [...cases.values()].map(item => JSON.stringify(item));
          case 'desktop_storage_generation': return 'synthetic';
          case 'local_llm_status': return JSON.stringify({ runtimeAvailable: false });
          case 'save_case_project': cases.set(args.caseId, JSON.parse(args.projectJson)); return;
          case 'save_profiles': profiles = JSON.parse(args.profilesJson); return;
          case 'prepare_case_handover': return JSON.stringify(cases.get(args.caseId));
          case 'create_case_handover':
            window.qaZip = { ...JSON.parse(args.metadataJson), case: JSON.parse(args.projectJson), fingerprint: '1'.repeat(64) };
            return JSON.stringify({ bytes: 4096 });
          case 'preview_case_handover': return JSON.stringify(window.qaIncoming);
          case 'import_case_handover': {
            const { workspaceId, archived, handover, extraPlan } = JSON.parse(args.overridesJson);
            const item = { ...window.qaIncoming.case, id: 'copy-' + ++serial, workspaceId, archived, handover };
            delete item.templateId;
            if (extraPlan?.templateId) item.templateId = extraPlan.templateId;
            if (extraPlan?.template) profiles.caseTemplates = [...(profiles.caseTemplates || []), extraPlan.template];
            if (extraPlan?.phrases.length) profiles.phrases = [...(profiles.phrases || []), ...extraPlan.phrases];
            cases.set(item.id, item);
            return JSON.stringify({ case: item, profiles });
          }
          case 'trash_case': window.qaTrash.push(cases.get(args.caseId)); cases.delete(args.caseId); return;
          default: return null;
        }
      } },
    };
  }, { seed, catalog, workspaceId });
  const page = await context.newPage();
  await page.goto(baseURL);
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  return { context, page };
}

async function publishZip(page, extras = false) {
  await page.evaluate(() => { window.qaZip = null; });
  await page.locator('.case-actions-menu summary').first().click();
  await page.locator('[data-handover-case]').first().click();
  if (extras) {
    const dialog = page.locator('dialog[open]').filter({ hasText: 'Zusatzdaten für die Weitergabe' });
    const template = dialog.getByRole('checkbox', { name: /Zugehörige Vorlage/ });
    await expect(template).toBeChecked();
    await dialog.getByRole('checkbox', { name: new RegExp(phraseData.text) }).check();
    await dialog.getByRole('button', { name: 'Weiter' }).click();
  }
  await expect.poll(() => page.evaluate(() => !!window.qaZip)).toBe(true);
  await expect(page.locator('#toast')).toContainText('Weitergabedatei gespeichert');
  return page.evaluate(() => window.qaZip);
}

async function receiveZip(page, file) {
  await expect.poll(() => page.evaluate(() => importInFlight)).toBe(false);
  await page.evaluate(file => { window.qaIncoming = file; }, file);
  await page.locator('#openProjectButton').evaluate(button => button.click());
  const dialog = page.getByRole('dialog', { name: 'Weitergabe öffnen' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function editDesktopCase(page, edit) {
  await page.locator('[data-open-case]').first().click();
  await expect(page.locator('#graphViewport')).toBeVisible();
  await page.evaluate(edit);
  await page.locator('#backToCasesButton').click();
  await expect(page.locator('#caseDashboard')).toBeVisible();
}

test('Desktop A → B → A vergleicht ZIP-Fassungen und bietet Zusatzdaten getrennt an', async ({ browser, baseURL }) => {
  const data = fixture('documentationReport', [card('a'), card('b', { title: 'Bankauskunft', derivedFromId: 'a' })]);
  data.createdAt = data.updatedAt = '2026-01-01T12:00:00Z';
  data.templateId = templateData.id;
  const a = await desktopComputer(browser, baseURL, [data], { profiles: [], caseTemplates: [templateData], phrases: [phraseData] });
  const b = await desktopComputer(browser, baseURL);
  try {
    const original = await publishZip(a.page, true);
    expect(original.extras.template).not.toHaveProperty('workspaceId');
    let dialog = await receiveZip(b.page, original);
    await expect(dialog).toContainText('noch nicht');
    await dialog.getByRole('checkbox', { name: phraseData.text }).check();
    await dialog.getByRole('button', { name: 'Übernehmen', exact: true }).click();
    await expect(b.page.locator('.case-card')).toHaveCount(1);

    dialog = await receiveZip(b.page, original);
    await expect(dialog.getByRole('button', { name: 'Vorhandenen Vorgang öffnen' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Nur Zusatzdaten übernehmen' }).click();
    await expect(b.page.locator('.case-card')).toHaveCount(1);
    expect(await b.page.evaluate(() => [profileStore.caseTemplates.length, profileStore.phrases.length])).toEqual([1, 1]);

    await editDesktopCase(b.page, () => {
      project.modules = project.modules.filter(item => item.id !== 'b');
      project.modules[0].values.cardNote = 'QA Änderung von B';
    });
    const returned = await publishZip(b.page, true);
    await editDesktopCase(a.page, () => { project.modules[0].values.cardNote = 'QA Änderung von A'; });
    dialog = await receiveZip(a.page, returned);
    await expect(dialog).toContainText('keinem eindeutig neueren Stand');
    await expect(dialog.locator('[data-handover-change="missing"]').filter({ hasText: 'Kärtchen und Entitäten' })).toContainText('Bankauskunft');
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();

    await editDesktopCase(a.page, () => { delete project.modules[0].values.cardNote; });
    dialog = await receiveZip(a.page, returned);
    await expect(dialog).toContainText('In der ZIP fehlen Kärtchen oder Belege');
    await expect(dialog.getByRole('button', { name: 'Beide Fassungen behalten' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Neuere Fassung übernehmen' }).click();
    await expect.poll(() => a.page.evaluate(() => window.qaTrash[0]?.modules.map(item => item.id))).toEqual(['a', 'b']);

    dialog = await receiveZip(a.page, original);
    await expect(dialog).toContainText('älteren Stand');
    await expect(dialog.getByRole('button', { name: 'Als Kopie importieren' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Schließen' }).click();
  } finally {
    await Promise.all([a.context.close(), b.context.close()]);
  }
});

test('Weitergabe verwendet nur Vorlagen des zugeordneten Arbeitsbereichs', async ({ browser, baseURL }) => {
  const data = fixture('documentationReport', [card('a')]);
  data.createdAt = data.updatedAt = '2026-01-01T12:00:00Z';
  data.templateId = templateData.id;
  const assigned = { ...templateData, id: 'qa-alice-vorlage', workspaceId: 'qa-alice' };
  const privateCase = { ...data, id: 'qa-fremder-fall', workspaceId: 'qa-bob', templateId: assigned.id };
  const catalog = { profiles: [], workspaces: ['Alice', 'Bob'].map(name => ({
    id: 'qa-' + name.toLowerCase(), kind: 'person', name, color: '#117799',
  })), caseTemplates: [assigned] };
  const a = await desktopComputer(browser, baseURL, [data], { profiles: [], caseTemplates: [templateData], phrases: [phraseData] });
  const b = await desktopComputer(browser, baseURL, [{ ...data, workspaceId: assigned.workspaceId }, privateCase], catalog, 'qa-bob');
  try {
    const ownZip = await publishZip(b.page);
    expect(ownZip).not.toHaveProperty('extras');
    const original = await publishZip(a.page, true);
    const dialog = await receiveZip(b.page, original);
    await expect(dialog.getByRole('group', { name: /Zusatzdaten|Mitgegebene.*Alice/ })).toContainText('Vorlage vorhandenen Eintrag zugeordnet');
    await dialog.getByRole('button', { name: 'Nur Zusatzdaten übernehmen' }).click();
    expect(await b.page.evaluate(() => profileStore.caseTemplates.map(item => item.workspaceId))).toEqual(['qa-alice']);

    await b.page.evaluate(async phrase => {
      profileStore.caseTemplates[0].structure.cards[0].title = 'QA Eigenes Gerüst';
      profileStore.phrases = [phrase];
      await persistProfiles();
    }, { ...phraseData, text: 'QA Eigene Formulierung' });
    const collision = await receiveZip(b.page, original);
    const template = collision.getByRole('checkbox', { name: 'Als Kopie übernehmen · QA Vorlage' });
    await expect(template).not.toBeChecked();
    await template.check();
    await collision.getByRole('checkbox', { name: 'Als Kopie übernehmen · ' + phraseData.text }).check();
    await collision.getByRole('button', { name: 'Nur Zusatzdaten übernehmen' }).click();
    await expect.poll(() => b.page.evaluate(() => profileStore.caseTemplates.map(item => [item.workspaceId, item.name, item.structure.cards[0].title])))
      .toEqual([['qa-alice', 'QA Vorlage', 'QA Eigenes Gerüst'], ['qa-alice', 'QA Vorlage (Kopie)', 'Anlass']]);
    expect(await b.page.evaluate(() => profileStore.phrases.map(item => item.text))).toEqual(['QA Eigene Formulierung', phraseData.text]);
  } finally {
    await Promise.all([a.context.close(), b.context.close()]);
  }
});

test('Titel und Kategorie folgen dem ausgewählten Baustein in der ZIP', async ({ browser, baseURL }) => {
  const data = fixture('documentationReport', [card('a')]);
  data.templateId = templateData.id;
  const labels = { title: 'QA Aussage prüfen', category: 'QA Auswertung' };
  const a = await desktopComputer(browser, baseURL, [data], { profiles: [], caseTemplates: [templateData],
    phrases: [{ ...phraseData, ...labels }, { id: 'unselected', title: 'Nicht mitgeben', text: 'Bleibt lokal' }] });
  const b = await desktopComputer(browser, baseURL);
  try {
    const zip = await publishZip(a.page, true);
    expect(zip.extras.phrases).toEqual([phraseData]);
    expect(zip.phraseLabels).toEqual([{ id: phraseData.id, ...labels }]);
    const dialog = await receiveZip(b.page, zip);
    await dialog.getByRole('checkbox', { name: /QA Aussage prüfen.*QA Auswertung/ }).check();
    await dialog.getByRole('button', { name: 'Übernehmen', exact: true }).click();
    await expect.poll(() => b.page.evaluate(() => profileStore.phrases)).toEqual([{ ...phraseData, ...labels }]);
    const same = await receiveZip(b.page, zip);
    await expect(same).toContainText('Vorhandener Baustein');
  } finally {
    await Promise.all([a.context.close(), b.context.close()]);
  }
});

test('v248 kann den erweiterten Profilbestand lesen', () => {
  const source = readFileSync(new URL('./fixtures/profile-store-v248.js', import.meta.url), 'utf8');
  const legacy = runInNewContext(source + '; ProfileStore');
  const store = { version: 2, profiles: [], phrases: [phraseData], caseTemplates: [templateData] };
  const older = legacy.normalizeStore(store, () => 'qa-id');
  expect(older.phrases).toEqual(store.phrases);
  expect(store.caseTemplates).toEqual([templateData]);
  // A v248 profile save serializes the old in-memory projection.
  expect(older).not.toHaveProperty('caseTemplates');
});

test('ZIP-Vergleich zeigt bei vielen Änderungen auch die letzten Einträge', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('body')).not.toHaveAttribute('inert');
  await page.evaluate(data => {
    const incoming = normalizeProject(data);
    const local = normalizeProject({ ...data, modules: [...data.modules, ...Array.from({ length: 101 }, (_, index) => ({
      id: 'card-' + index, type: 'docCard', values: { title: 'QA Änderung ' + index },
    }))] });
    void chooseCaseHandoverAction({ case: incoming }, { action: 'update', local }, { locals: [local], snapshots: new Map(), incoming });
  }, fixture('documentationReport', []));
  const dialog = page.getByRole('dialog', { name: 'Weitergabe öffnen' });
  const rows = dialog.locator('[data-handover-change="missing"]');
  await expect(rows).toHaveCount(100);
  await dialog.getByRole('button', { name: 'Weitere Änderungen anzeigen' }).click();
  await expect(rows).toHaveCount(101);
  await expect(rows.last()).toContainText('QA Änderung 100');
});

test('ZIP-Vergleich ordnet Änderungen an Blöcken, Belegen, Aufgaben und Berichten zu', async ({ page }) => {
  await page.goto('/');
  const data = fixture('documentationReport', [
    card('a', { cardNote: 'QA Notiz', cardNoteHtml: '<p>QA Notiz</p>' }),
    card('b', { derivedFromId: 'a' }),
    { id: 'todo', type: 'todoCard', values: { title: 'QA Check', items: [{ text: 'QA Aufgabe', done: false }] }, images: [], attachments: [] },
    { id: 'person', type: 'person', values: { name: 'QA Person' }, images: [], attachments: [] },
  ], {
    positions: { a: { x: 10, y: 20 }, b: { x: 500, y: 100 }, todo: { x: 650, y: 260 }, person: { x: 1000, y: 100 } },
    groups: [{ id: 'gruppe', title: 'QA Gruppe', color: '#112233', x: 400, y: 0, width: 600, height: 600, members: ['b'] }],
    groupArrows: [{ id: 'gruppenpfeil', sourceId: 'a', groupId: 'gruppe' }],
  });
  data.modules[1].attachments = [{ id: 'beleg', name: 'qa.txt', type: 'text/plain', sha256: 'a'.repeat(64) }];
  data.investigation = { vocabulary: { steps: [{ id: 's', label: 'QA Schritttyp', color: '#113355' }], arrows: [] }, results: 'QA vorher' };
  const comparison = await page.evaluate(local => {
    const incoming = structuredClone(local);
    incoming.modules[0].values.cardNoteHtml = '<h2>QA Notiz</h2>';
    incoming.modules[0].values.blocks = [{ id: 'block', title: 'QA zusätzlicher Block' }];
    incoming.modules[0].values.reportExcluded = true;
    incoming.modules[1].attachments[0].sha256 = 'b'.repeat(64);
    incoming.modules[2].values.items[0].done = true;
    incoming.modules[3].values.name = 'QA Zweiter Name';
    incoming.canvas.groupArrows = [];
    incoming.canvas.groups[0].title = 'QA Umbenannt';
    incoming.canvas.positions.a.x += 90;
    incoming.canvas.positions.b.x += 60;
    incoming.investigation.results = 'QA nachher';
    incoming.investigation.vocabulary.steps[0].label = 'QA Anderer Schritt';
    const reportOnly = fixtureData => ({ ...fixtureData, mode: 'osint',
      modules: [{ id: 'x', type: 'person', values: { name: 'QA' }, narrative: fixtureData.investigation.results }], canvas: {} });
    return { rows: compareCaseHandover(local, incoming).rows, osint: compareCaseHandover(reportOnly(local), reportOnly(incoming)).rows };
  }, data);
  expect(comparison.rows.map(item => [item.category, item.state])).toEqual([
    ['Kärtchen und Entitäten', 'changed'], ['Kärtchen und Entitäten', 'changed'], ['Kärtchen und Entitäten', 'changed'],
    ['Belege', 'changed'], ['Verbindungen', 'missing'], ['Gruppen', 'changed'], ['Eigene Schrittarten und Pfeiltexte', 'changed'],
    ['Berichtstexte', 'changed'], ['Canvas', 'changed'],
  ]);
  expect(comparison.rows[0].details).toContain('Weitere Blöcke');
  expect(comparison.rows[0].details).toContain('Formatierung');
  expect(comparison.rows[0].details).toContain('Nur im Canvas');
  expect(comparison.rows[8].details).toBe('Anordnung geändert');
  expect(comparison.osint).toContainEqual(expect.objectContaining({ category: 'Berichtstexte', state: 'changed', incoming: expect.stringContaining('QA nachher') }));
});

test('Zusatzdaten bleiben bei 100 Bausteinen bedienbar und exportieren nur die Auswahl', async ({ browser, baseURL }) => {
  const long = 'QA erfundener Text ohne Personenbezug. '.repeat(25).trim();
  const phrases = Array.from({ length: 100 }, (_, index) => ({
    id: 'qa-viele-' + index, title: index === 70 ? 'QA langer Titel ' + 'x'.repeat(64) : 'QA Baustein ' + String(index).padStart(3, '0'),
    ...(index % 2 ? { category: 'QA Kategorie' } : {}), text: index === 42 ? long : 'QA kurzer Text ' + index,
  }));
  const data = fixture('documentationReport', [card('a')]);
  data.createdAt = data.updatedAt = '2026-01-01T12:00:00Z';
  const { context, page } = await desktopComputer(browser, baseURL, [data], { profiles: [], phrases });
  try {
    const dialog = page.getByRole('dialog', { name: 'Zusatzdaten für die Weitergabe' });
    const open = async () => {
      await page.evaluate(() => { window.qaZip = null; });
      await page.locator('.case-actions-menu summary').first().click();
      await page.locator('[data-handover-case]').first().click();
      await expect(dialog).toBeVisible();
    };
    const exported = async () => {
      await dialog.getByRole('button', { name: 'Weiter zum Export' }).click();
      await expect.poll(() => page.evaluate(() => Boolean(window.qaZip))).toBe(true);
      await expect(page.locator('#toast')).toContainText('Weitergabedatei gespeichert');
      return page.evaluate(() => window.qaZip);
    };
    for (const [width, height] of [[1280, 520], [1440, 900], [1920, 1080], [2560, 1440]]) {
      await page.setViewportSize({ width, height });
      await open();
      await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0);
      for (const part of [dialog.getByRole('heading', { name: 'Zusatzdaten für die Weitergabe' }), dialog.getByRole('searchbox'),
        dialog.getByRole('status'), dialog.getByRole('button', { name: 'Weiter zum Export' }), dialog.getByRole('button', { name: 'Abbrechen' })]) {
        await expect(part).toBeInViewport({ ratio: 1 });
      }
      const box = await dialog.boundingBox();
      expect(box.width).toBeGreaterThanOrEqual(width >= 1920 ? 1000 : 750);
      expect(await dialog.evaluate(node => [node.scrollHeight <= node.clientHeight + 1, node.scrollWidth <= node.clientWidth + 1])).toEqual([true, true]);
      await dialog.getByRole('button', { name: 'Abbrechen' }).click();
      await expect(dialog).toHaveCount(0);
      expect(await page.evaluate(() => window.qaZip)).toBeNull();
    }

    await page.setViewportSize({ width: 1280, height: 720 });
    await open();
    const plain = await exported();
    expect(plain).not.toHaveProperty('extras');
    expect(plain).not.toHaveProperty('phraseLabels');

    await open();
    const search = dialog.getByRole('searchbox'), status = dialog.getByRole('status');
    await expect(status).toHaveText('0 von 100 Bausteinen ausgewählt');
    await search.fill('Baustein 042');
    await search.press('Enter');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('checkbox')).toHaveCount(1);
    const row = dialog.locator('[data-handover-phrase="qa-viele-42"]');
    const text = row.locator('.handover-phrase-text');
    const preview = (await text.boundingBox()).height;
    await row.getByRole('button', { name: 'Ganzer Text' }).click();
    await expect(row.getByRole('checkbox')).not.toBeChecked();
    expect((await text.boundingBox()).height).toBeGreaterThan(preview);
    expect(await text.evaluate(node => node.scrollHeight <= node.clientHeight + 1)).toBe(true);
    await row.getByRole('button', { name: 'Weniger' }).click();
    await row.getByRole('checkbox').focus();
    await page.keyboard.press('Space');
    await expect(status).toHaveText('1 von 100 Bausteinen ausgewählt');
    await search.fill('Baustein 00');
    await dialog.getByRole('button', { name: 'Treffer auswählen' }).click();
    await expect(status).toHaveText('11 von 100 Bausteinen ausgewählt · 1 davon außerhalb der Suche');
    await dialog.getByRole('button', { name: 'Auswahl aufheben' }).click();
    await expect(status).toHaveText('0 von 100 Bausteinen ausgewählt');
    await dialog.getByRole('checkbox', { name: /QA Baustein 007/ }).check();
    await search.fill('Baustein 042');
    await row.getByRole('checkbox').check();
    const chosen = await exported();
    expect(chosen.extras).toEqual({ phrases: [7, 42].map(index => ({ id: phrases[index].id, text: phrases[index].text })) });
    expect(chosen.phraseLabels).toEqual([
      { id: phrases[7].id, title: phrases[7].title, category: 'QA Kategorie' }, { id: phrases[42].id, title: phrases[42].title }]);
    // Only the known handover state of the first export may differ.
    const content = ({ handover, updatedAt, ...rest }) => rest;
    expect(content(chosen.case)).toEqual(content(plain.case));
    expect(chosen.contentHash).toBe(plain.contentHash);

    await open();
    await dialog.getByRole('button', { name: 'Alle auswählen' }).click();
    await expect(status).toHaveText('100 von 100 Bausteinen ausgewählt');
    expect((await exported()).extras.phrases).toHaveLength(100);
  } finally { await context.close(); }
});
