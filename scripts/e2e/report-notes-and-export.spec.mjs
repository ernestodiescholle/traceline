// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { openSettings } from './live-report-helpers.mjs';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

async function seed(page) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(() => {
    const modules = [
      { id: 'person', type: 'person', values: { name: 'Leonard Muster', birthDate: '03.05.1991', address: 'Musterstraße 12, Musterstadt', attributionStatus: 'unresolved' } },
      { id: 'custom', type: 'custom', values: { title: 'Kundenkonto Beispielshop', customFields: [{ id: 'field', key: 'Kundennummer', value: '123456' }], note: 'Alte interne Notiz', internalNotes: 'Neue interne Notiz' } },
      { id: 'document', type: 'document', values: { title: 'Prüfdokument', source: 'Belegkopie', includeAccessed: true, accessed: '2026-09-27T09:20' }, autoText: false, narrative: 'Manuell freigegebene Aussage bleibt unverändert.' },
    ].map(m => ({ ...m, autoText: m.autoText !== false, narrative: m.narrative || '', images: [], attachments: [], values: { includeInReport: true, ...m.values } }));
    window.eval(`profileStore={profiles:[],defaultProfileId:''};project=normalizeProject(${JSON.stringify({ id: 'qa-workflow-27', version: 6, case: { caseNumber: 'QA-27', author: 'QA Bearbeitung', reportProfileId: '' }, modules, canvas: { coordinateVersion: 2, positions: { person: { x: 0, y: 0 }, custom: { x: 500, y: 0 }, document: { x: 1000, y: 0 } }, connections: [] } })});showWorkarea();setWorkView('canvas');renderCanvas();`);
  });
}

test('legacy notes merge once, keep IDs/manual texts, hide old types only in new selection', async ({ page }) => {
  await seed(page);
  const result = await page.evaluate(async () => {
    const cases = [{ internalNotes: 'A' }, { note: 'B' }, { note: 'A', internalNotes: 'A' }, { note: 'B', internalNotes: 'A' }, {}, { note: 'A\nB', internalNotes: 'C' }];
    const results = cases.map((values, index) => {
      const original = { id: `migration-${index}`, version: 6, modules: [{ id: 'old', type: 'technicalIdentifier', values, autoText: false, narrative: 'Manueller Text.', images: [{ id: 'image', name: 'synthetic.png' }], attachments: [{ id: 'file', name: 'synthetic.txt', includeInReport: false }] }], canvas: { connections: [] } };
      const first = window.normalizeProject(original), second = window.normalizeProject(first);
      return { same: JSON.stringify(first) === JSON.stringify(second), module: second.modules[0] };
    });
    const vehicle = window.normalizeProject({ modules: [{ id: 'vehicle', type: 'vehicle', values: { description: 'Legacy Hinweis', internalNotes: 'Weiterer Hinweis' } }] });
    const twice = window.normalizeProject(vehicle);
    const legacy = window.normalizeProject({ modules: [{ id: 'mx', type: 'emailInfrastructure', values: { domain: 'example.test' } }] });
    const before = window.eval('JSON.stringify(project.modules)');
    window.collectReportData();
    const after = window.eval('JSON.stringify(project.modules)');
    const custom = window.eval('project.modules[1]');
    const backup = await window.portableProjectSnapshot(window.eval('project'));
    const restored = window.normalizeProject(backup);
    return { results, vehicleStable: JSON.stringify(vehicle) === JSON.stringify(twice), before, after, legacy: legacy.modules[0], picker: window.entityPickerOptions(), oldPicker: window.moduleTypeOptions('technicalIdentifier'), generated: window.generateNarrative(custom), llm: window.LocalLlmProvider.safeFact(window.reportFactFromModule(custom)), restoredNotes: restored.modules[1].values.internalNotes };
  });
  expect(result.results.map(item => item.module.values.internalNotes)).toEqual(['A', 'B', 'A', 'A\n\nB', '', 'C\n\nA\nB']);
  for (const item of result.results) {
    expect(item.same).toBe(true); expect(item.module.id).toBe('old'); expect(item.module.narrative).toBe('Manueller Text.'); expect(item.module.autoText).toBe(false);
    expect(item.module.images[0]).toMatchObject({ id: 'image', includeInReport: true });
    expect(item.module.attachments[0]).toMatchObject({ id: 'file', includeInReport: false });
  }
  expect(result.vehicleStable).toBe(true); expect(result.before).toBe(result.after);
  expect(result.legacy.type).toBe('emailInfrastructure'); expect(result.picker).not.toContain('value="technicalIdentifier"'); expect(result.picker).not.toContain('value="emailInfrastructure"');
  expect(result.oldPicker).toContain('value="technicalIdentifier" selected');
  expect(result.generated).not.toMatch(/interne Notiz/); expect(JSON.stringify(result.llm)).not.toMatch(/interne Notiz/);
  expect(result.restoredNotes).toBe('Neue interne Notiz\n\nAlte interne Notiz');
  await page.evaluate(() => window.openModuleDetails('custom', 'data'));
  await expect(page.locator('#internalNotesInput')).toHaveCount(1);
  await expect(page.locator('#inspector [data-field="note"], #inspector [data-field="notes"]')).toHaveCount(0);
  await expect(page.locator('#internalNotesInput')).toHaveValue('Neue interne Notiz\n\nAlte interne Notiz');
});

test('unlinked Facebook stays an entity finding; qualified person relation permits bounded assessment', async ({ page }) => {
  await seed(page);
  const result = await page.evaluate(() => {
    const fb = { id: 'fb-hampelmann', type: 'facebook', values: { includeInReport: true, profileName: 'Hampelmann', profileId: '12314142141', url: 'https://www.facebook.com/12314142141', attributionStatus: 'definite', derivedFromId: 'case-root', relationBasis: [] }, autoText: true, narrative: '', images: [], attachments: [] };
    window.eval('project.modules').push(fb);
    const unlinked = window.generateNarrative(fb);
    const unlinkedFact = window.reportFactFromModule(fb);
    fb.values.derivedFromId = 'person'; fb.values.relationBasis = ['identifier']; fb.values.attributionStatus = 'probable';
    const linked = window.generateNarrative(fb);
    const linkedFact = window.reportFactFromModule(fb);
    return { unlinked, unlinkedFact: { attributionAllowed: unlinkedFact.attributionAllowed, includeAssessment: unlinkedFact.includeAssessment }, linked, linkedFact: { attributionAllowed: linkedFact.attributionAllowed, includeAssessment: linkedFact.includeAssessment } };
  });
  expect(result.unlinked).toContain('Hampelmann');
  expect(result.unlinked).toContain('12314142141');
  expect(result.unlinked).not.toMatch(/recherchierten Person|eindeutig|Identität|derselben Person|Identitätsprüfung/iu);
  expect(result.unlinkedFact).toEqual({ attributionAllowed: false, includeAssessment: false });
  expect(result.linkedFact).toEqual({ attributionAllowed: true, includeAssessment: true });
  expect(result.linked).toMatch(/hoher Wahrscheinlichkeit/iu);
  expect(result.linked).not.toMatch(/eindeutig|zweifelsfrei/iu);
});

test('primary relation grades draft, disconnect proposes cleaned text and preserves used text', async ({ page }) => {
  await seed(page);
  const result = await page.evaluate(() => {
    const facebook = {
      id: 'relation-facebook', type: 'facebook',
      values: { includeInReport: false, profileName: 'Lukas Hammelink', profileId: 'FB-43454334213413', url: 'https://facebook.example/lukas', attributionStatus: 'existenceOnly', relationBasis: [] },
      autoText: true, narrative: '', images: [], attachments: [],
    };
    const tiktok = {
      id: 'relation-tiktok', type: 'tiktok',
      values: {
        includeInReport: true, username: '@lukashammelink', displayName: 'Lukas Hammelink', profileId: 'TK-1124124',
        derivedFromId: facebook.id, relationType: 'derived', relationBasis: ['displayName', 'other'],
        customRelationBasis: ['gleiche Hochzeitsaufnahme'], customRelationBasisEnabled: [true], attributionStatus: 'definite',
      },
      autoText: true, narrative: '', images: [], attachments: [],
    };
    window.eval('project.modules').push(facebook, tiktok);
    const definite = window.generateNarrative(tiktok);
    const fact = window.reportFactFromModule(tiktok);
    const prompt = window.LocalLlmProvider.buildPrompt(fact, { sourceText: definite });
    tiktok.values.attributionStatus = 'probable';
    const probable = window.generateNarrative(tiktok);
    tiktok.values.attributionStatus = 'existenceOnly';
    const existenceOnly = window.generateNarrative(tiktok);
    tiktok.values.attributionStatus = 'definite';
    tiktok.narrative = window.generateNarrative(tiktok);
    window.syncReportGraph();
    window.removeCanvasConnection(tiktok.id);
    return {
      definite, probable, existenceOnly, usedText: tiktok.narrative, disconnected: window.eval('project.report.graph.sections')[tiktok.id].proposal.text,
      relationCleared: { source: tiktok.values.derivedFromId, basis: tiktok.values.relationBasis },
      fact: { relationType: fact.relationType, relationBasis: fact.relationBasis, customRelationBasis: fact.customRelationBasis, assessmentMode: fact.assessmentMode, attributionAllowed: fact.attributionAllowed },
      prompt,
    };
  });
  expect(result.definite).toMatch(/Facebook-Profil „Lukas Hammelink“/);
  expect(result.definite).toMatch(/übereinstimmenden Anzeigenamens „Lukas Hammelink“/);
  expect(result.definite).toMatch(/gleiche Hochzeitsaufnahme/);
  expect(result.definite).toMatch(/TikTok-Konto „@lukashammelink“/);
  expect(result.definite).toMatch(/belegen diesen Zusammenhang eindeutig/);
  expect(result.probable).toMatch(/hoher Wahrscheinlichkeit für diesen Zusammenhang/);
  expect(result.probable).not.toMatch(/belegen diesen Zusammenhang eindeutig/);
  expect(result.existenceOnly).toMatch(/nur den Rechercheweg/);
  expect(result.existenceOnly).not.toMatch(/hoher Wahrscheinlichkeit|belegen diesen Zusammenhang eindeutig/);
  expect(result.fact).toEqual({ relationType: 'derived', relationBasis: ['displayName', 'other'], customRelationBasis: ['gleiche Hochzeitsaufnahme'], assessmentMode: 'relationship', attributionAllowed: false });
  expect(result.prompt).toMatch(/Facebook[\s\S]*Lukas Hammelink/);
  expect(result.prompt).toContain('gleiche Hochzeitsaufnahme');
  expect(result.relationCleared).toEqual({ source: '', basis: [] });
  expect(result.usedText).toEqual(result.definite);
  expect(result.disconnected).toMatch(/Auf TikTok/);
  expect(result.disconnected).not.toMatch(/Facebook|Hochzeitsaufnahme|diesen Zusammenhang|Rechercheweg/);
});

test('profile-free header, conflict keep/cancel/replace, restart and unchanged manual report', async ({ page }) => {
  await seed(page);
  await expect(page.locator('#caseForm')).not.toContainText('Kopfzeile bearbeiten');
  await page.evaluate(() => window.setWorkView('report'));
  await expect(page.locator('#previewContent')).toBeVisible();
  await openSettings(page,'Kopfzeile & Logo');
  await page.locator('.header-editor [data-field="authority"]').fill('Testredaktion Nord');
  await page.locator('.header-editor [data-field="directorate"]').fill('Ressort Beispiel');
  await page.locator('.header-editor [data-field="organizationalUnit"]').fill('Prüfgruppe');
  await page.locator('.header-editor [data-field="organizationExtra"]').fill('Testanschrift 1');
  await expect(page.locator('.header-paper')).toContainText('Testredaktion Nord');
  await page.locator('.header-editor [type="submit"]').click();
  await page.locator('#closePreviewButton').click();
  await page.evaluate(() => window.openCaseDetails());
  await page.evaluate(() => window.eval(`profileStore.profiles=[{id:'profile-b',name:'Profil B',values:{authority:'Andere Testredaktion',author:'Andere Bearbeitung'}}];renderCaseForm();`));
  await page.locator('#caseProfileSelect').selectOption('profile-b');
  await page.getByRole('button', { name: 'Vorhandene Angaben behalten', exact: true }).click();
  expect(await page.evaluate(() => window.eval('project.case.authority'))).toBe('Testredaktion Nord');
  await page.locator('#caseProfileSelect').selectOption('profile-b');
  await page.locator('dialog[open]').getByRole('button', { name: 'Abbrechen', exact: true }).click();
  expect(await page.evaluate(() => window.eval('project.case.authority'))).toBe('Testredaktion Nord');
  await page.locator('#caseProfileSelect').selectOption('profile-b');
  await page.getByRole('button', { name: 'Profil übernehmen', exact: true }).click();
  expect(await page.evaluate(() => window.eval('project.case.authority'))).toBe('Andere Testredaktion');
  await page.locator('#caseProfileSelect').selectOption('profile-b');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.evaluate(() => window.eval('project.case.reportProfileId="";projectIsDetached=false;saveDraft()'));
  await page.reload(); await page.locator('[data-open-case]').click();
  const result = await page.evaluate(() => {
    const data = window.collectReportData();
    const paper = document.createElement('article'); window.renderPrintReport(data, null, paper);
    return { html: paper.innerHTML, text: window.eval('project.modules[2].narrative') };
  });
  expect(result.html).toContain('Andere Testredaktion'); expect(result.text).toBe('Manuell freigegebene Aussage bleibt unverändert.');
});

test('platform presets are grouped/searchable, relevant fields and legacy editing remain available', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => window.addEntitySelection('preset:knuddels'));
  await expect(page.locator('#inspector [data-field="platform"]')).toHaveValue('Knuddels');
  await expect(page.locator('#inspector [data-field="number"]')).toHaveCount(0);
  const username = page.locator('#inspector [data-field="username"]');
  await username.fill('test_nutzer');
  await expect(username).toHaveValue('test_nutzer');
  await expect.poll(() => page.evaluate(() => window.eval('generateNarrative(project.modules.at(-1))'))).toContain('Knuddels');
  await page.evaluate(() => window.addEntitySelection('preset:whatsapp'));
  await expect(page.locator('#inspector [data-field="number"]')).toBeVisible();
  await page.evaluate(() => window.addEntitySelection('preset:otherCommunity'));
  await expect(page.locator('#inspector [data-field="platform"]')).toHaveValue('');
  const options = await page.evaluate(() => {
    window.renderCanvasContextMenu('Knuddels');
    const result = { search: document.querySelector('#canvasContextMenu').textContent, picker: window.entityPickerOptions() };
    window.renderCanvasContextMenu(); result.context = document.querySelector('#canvasContextMenu').innerHTML;
    return result;
  });
  for (const platform of ['Instagram', 'Facebook', 'TikTok', 'Threads', 'Bluesky', 'Mastodon', 'Snapchat', 'Pinterest', 'LinkedIn', 'YouTube', 'BeReal', 'Reddit', 'Knuddels', 'Discord', 'Tumblr', 'Telegram', 'WhatsApp', 'Signal', 'LINE', 'WeChat', 'Twitch', 'Flickr', 'Behance', 'GitHub', 'SoundCloud', 'Steam', 'VK']) expect(options.picker).toContain(platform);
  expect(options.search).toContain('Knuddels'); expect(options.search).not.toContain('PayPal');
  expect(options.context).not.toContain('data-context-type="technicalIdentifier"'); expect(options.context).not.toContain('data-context-type="emailInfrastructure"');
  expect(options.picker).toContain('optgroup label="Communities"');
});

test('delayed new-entity autofocus preserves an already chosen input and ignores changed selection', async ({ page }) => {
  await seed(page);
  const deferNewEntityFrames = () => {
    window.qaNewEntityFrames = [];
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = callback => { window.qaNewEntityFrames.push(callback); return window.qaNewEntityFrames.length; };
    try { window.addEntitySelection('preset:knuddels'); } finally { window.requestAnimationFrame = raf; }
    return window.qaNewEntityFrames.length;
  };
  const flushNewEntityFrames = () => new Promise(resolve => requestAnimationFrame(time => {
    window.qaNewEntityFrames.splice(0).forEach(callback => callback(time)); resolve();
  }));
  expect(await page.evaluate(deferNewEntityFrames)).toBeGreaterThan(0);
  const username = page.locator('#inspector [data-field="username"]');
  await username.fill('test_nutzer');
  await page.evaluate(flushNewEntityFrames);
  await expect(username).toBeFocused();
  await username.pressSequentially('_weiter');
  await expect(username).toHaveValue('test_nutzer_weiter');
  expect(await page.evaluate(() => window.eval('project.modules.at(-1).values.username'))).toBe('test_nutzer_weiter');

  expect(await page.evaluate(deferNewEntityFrames)).toBeGreaterThan(0);
  await page.evaluate(() => { window.openModuleDetails('document', 'data'); document.querySelector('#canvasSearchInput').focus(); });
  await page.evaluate(flushNewEntityFrames);
  await expect(page.locator('#canvasSearchInput')).toBeFocused();
  await expect(page.locator('#inspector [data-field="title"]')).toHaveValue('Prüfdokument');
});

test('image exclusion preserves stored assets and survives backup/reload with continuous numbering', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => {
    const m = window.eval('project.modules[2]');
    const canvas = document.createElement('canvas'); canvas.width = 240; canvas.height = 120; canvas.getContext('2d').fillRect(0, 0, 240, 120);
    m.images = [1, 2, 3].map(n => ({ id: `image-${n}`, name: `Bild ${n}`, caption: `Beschreibung ${n}`, type: 'image/png', dataUrl: canvas.toDataURL() }));
    m.attachments = [{ id: 'file-1', name: 'Pruefbeleg.txt', type: 'text/plain', dataUrl: 'data:text/plain;base64,VGVzdA==' }];
    window.openModuleDetails('document', 'evidence');
  });
  // Inspector uses the shared evidence tab; assets remain visible there.
  await page.locator('[data-evidence-report="image-2"]').uncheck();
  await page.locator('[data-evidence-report="file-1"]').uncheck();
  const result = await page.evaluate(async () => {
    const snapshot = await window.portableProjectSnapshot(window.eval('project'));
    const restored = window.normalizeProject(snapshot);
    const data = window.collectReportData(), paper = document.createElement('article'); window.renderPrintReport(data, null, paper);
    return { images: restored.modules[2].images, files: restored.modules[2].attachments, captions: [...paper.querySelectorAll('figcaption')].map(el => el.textContent), appendix: data.evidence.map(item => item.file.name) };
  });
  expect(result.images).toHaveLength(3); expect(result.files).toHaveLength(1); expect(result.images[1].includeInReport).toBe(false); expect(result.files[0].includeInReport).toBe(false);
  expect(result.captions).toEqual(['Abbildung 1: Beschreibung 1', 'Abbildung 2: Beschreibung 3']);
  expect(result.appendix).toEqual(['Bild 1', 'Bild 3']);
  await page.evaluate(() => window.eval('projectIsDetached=false;saveDraft()'));
  await page.reload(); await page.locator('[data-open-case]').click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  await page.evaluate(() => window.openModuleDetails('document', 'evidence'));
  await expect(page.locator('[data-evidence-report="image-2"]')).not.toBeChecked();
  await page.locator('[data-evidence-report="image-1"]').uncheck(); await page.locator('[data-evidence-report="image-3"]').uncheck();
  const empty = await page.evaluate(() => { const data = window.collectReportData(), p = document.createElement('article'); window.renderPrintReport(data, null, p); return { figures: p.querySelectorAll('figure').length, evidence: data.evidence.length, stored: window.eval('project.modules[2].images.length') }; });
  expect(empty).toEqual({ figures: 0, evidence: 0, stored: 3 });
});

test('canvas single/multi/all selection clears on blank/Escape; editing and copyable values stay independent', async ({ page }) => {
  await seed(page);
  for (const theme of ['light', 'dark']) for (const fullscreen of [false, true]) {
    await page.evaluate(({ theme, fullscreen }) => { window.applyTheme(theme); fullscreen ? window.enterCanvasFullscreen() : window.exitCanvasFullscreen(); window.fitCanvasToView('instant'); }, { theme, fullscreen });
    const first = page.locator('[data-graph-node="person"] .graph-node-header'), second = page.locator('[data-graph-node="custom"] .graph-node-header');
    await first.click();
    expect(await page.evaluate(() => window.eval('selectedModuleId'))).toBe('person');
    await second.click({ modifiers: ['Shift'] });
    expect(await page.evaluate(() => window.eval('[...selectedCanvasNodeIds].sort()'))).toEqual(['custom', 'person']);
    await page.keyboard.press('Escape');
    expect(await page.locator('.graph-node.selected, .graph-node.multi-selected').count()).toBe(0);
    await page.keyboard.press('ControlOrMeta+a');
    expect(await page.evaluate(() => window.eval('selectedCanvasNodeIds.size'))).toBe(3);
    // An actual free-surface pointer event also covers selection-only state.
    await page.locator('#graphSurface').dispatchEvent('pointerdown', { button: 0, pointerId: 41, clientX: 500, clientY: 550 });
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 41 })));
    expect(await page.evaluate(() => window.eval('selectedCanvasNodeIds.size'))).toBe(0);
    for (let n = 0; n < 4; n++) await first.click();
    await second.click();
    expect(await page.evaluate(() => window.eval('({id:selectedModuleId,count:selectedCanvasNodeIds.size})'))).toEqual({ id: 'custom', count: 0 });
    await page.evaluate(() => window.clearCanvasSelection());
  }
  await page.evaluate(() => { window.exitCanvasFullscreen(); window.fitCanvasToView('instant'); });
  const value = page.locator('[data-graph-node="person"] .graph-entity-details dd').first();
  const selected = await value.evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element);
    window.getSelection().removeAllRanges(); window.getSelection().addRange(range);
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return { text: window.getSelection().toString(), connected: element.isConnected };
  });
  expect(selected.text.length).toBeGreaterThan(0); expect(selected.connected).toBe(true);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.getSelection().toString())).toBe('');
  await page.evaluate(() => window.openModuleDetails('custom', 'data'));
  await page.locator('#internalNotesInput').fill('Kopierbarer Text');
  await page.locator('#internalNotesInput').press('ControlOrMeta+a'); await page.locator('#internalNotesInput').press('Backspace');
  expect(await page.evaluate(() => window.eval('project.modules.length'))).toBe(3);
  await expect(page.locator('#internalNotesInput')).toHaveValue('');
});

test('cancelled marquee never commits selection; blur/fullscreen/case reset clears transient gestures', async ({ page }) => {
  await seed(page);
  for (const ending of ['pointercancel', 'blur', 'fullscreen', 'case-reset']) {
    await page.evaluate(() => { window.exitCanvasFullscreen(); window.fitCanvasToView('instant'); });
    await page.locator('#graphSurface').dispatchEvent('pointerdown', { shiftKey: true, button: 0, pointerId: 42, clientX: 0, clientY: 0 });
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 42, clientX: 1440, clientY: 1000 })));
    await expect(page.locator('.canvas-selection-marquee')).toHaveCount(1);
    await page.evaluate(ending => { if (ending === 'fullscreen') window.enterCanvasFullscreen(); else if (ending === 'case-reset') window.resetCanvasSelectionState(); else window.dispatchEvent(ending === 'blur' ? new Event('blur') : new PointerEvent('pointercancel', { pointerId: 42 })); }, ending);
    await expect(page.locator('.canvas-selection-marquee')).toHaveCount(0);
    expect(await page.evaluate(() => window.eval('({count:selectedCanvasNodeIds.size,gestures:activeCanvasGestures.size})'))).toEqual({ count: 0, gestures: 0 });
  }
});

test('PDF and internal DOCX use profile-free header and centered figure metadata, never excluded evidence', async ({ page }, info) => {
  await seed(page);
  const outputs = await page.evaluate(async () => {
    const p = window.eval('project'); p.case.authority = 'Testredaktion Nord'; p.case.directorate = 'Ressort Beispiel'; p.case.organizationalUnit = 'Prüfgruppe'; p.case.organizationExtra = 'Testanschrift 1';
    const canvas = document.createElement('canvas'); canvas.width = 600; canvas.height = 200;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#dde8ee'; ctx.fillRect(0, 0, 600, 200); ctx.fillStyle = '#123456'; ctx.font = '26px sans-serif'; ctx.fillText('Synthetischer Exportbeleg', 30, 100);
    p.modules[2].images = [{ id: 'shown', name: 'Sichtbarer Beleg', caption: 'Freigegebene Abbildung', type: 'image/png', dataUrl: canvas.toDataURL() }, { id: 'hidden', name: 'AUSGESCHLOSSEN', caption: 'AUSGESCHLOSSEN', type: 'image/png', dataUrl: canvas.toDataURL(), includeInReport: false }];
    p.modules[2].attachments = [{ id: 'hidden-file', name: 'AUSGESCHLOSSEN.txt', includeInReport: false }];
    p.modules[0].values.source = 'Personenangaben'; p.modules[0].values.includeAccessed = true; p.modules[0].values.accessed = '2026-09-27T09:00';
    const result = [];
    for (const withLogo of [false, true]) {
      p.case.logo = withLogo ? { name: 'QA Logo', type: 'image/png', source: 'assets/qa.png' } : null;
      const { reportData, logo } = await window.captureReportExportSnapshot();
      const paper = document.createElement('article'); paper.className = 'preview-paper'; window.renderPrintReport(reportData, logo, paper); document.body.append(paper);
      const alignment = { figure: getComputedStyle(paper.querySelector('figure .source-line')).textAlign, text: getComputedStyle(paper.querySelector('.module-report > .source-line')).textAlign };
      const pdf = await window.ReportPdf.create(paper, window.eval('REPORT_LAYOUT'));
      const loading = (await window.loadPdfJs()).getDocument({ data: new Uint8Array(await pdf.arrayBuffer()) });
      let text = '';
      try { const doc = await loading.promise; for (let i = 1; i <= doc.numPages; i++) text += (await (await doc.getPage(i)).getTextContent()).items.map(item => item.str).join(' '); } finally { await loading.destroy(); }
      result.push({ name: `report-${withLogo ? 'logo' : 'no-logo'}.pdf`, bytes: Array.from(new Uint8Array(await pdf.arrayBuffer())), text, alignment });
      const { blob } = await window.createDocxReport(reportData, logo);
      result.push({ name: `word-${withLogo ? 'logo' : 'no-logo'}.docx`, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) });
      paper.remove();
    }
    return result;
  });
  for (const output of outputs) {
    const path = info.outputPath(output.name); fs.writeFileSync(path, Buffer.from(output.bytes));
    if (output.name.endsWith('.pdf')) {
      expect(output.alignment).toEqual({ figure: 'center', text: 'left' });
      for (const word of ['Testredaktion Nord', 'Ressort Beispiel', 'Prüfgruppe', 'Testanschrift 1', 'Abbildung 1', 'Belegkopie', 'Abruf:']) expect(output.text).toContain(word);
      expect(output.text).not.toContain('AUSGESCHLOSSEN'); expect(output.text).not.toContain('Abbildung 2');
    } else {
      const xml = execFileSync('unzip', ['-p', path, 'word/document.xml'], { encoding: 'utf8' });
      const headers = execFileSync('unzip', ['-p', path, 'word/header*.xml'], { encoding: 'utf8' });
      expect(headers + xml).toContain('Testredaktion Nord'); expect(headers + xml).toContain('Testanschrift 1');
      expect(xml).not.toContain('AUSGESCHLOSSEN'); expect(xml).not.toContain('Abbildung 2');
      const paragraphs = xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g);
      expect(paragraphs.find(p => p.includes('Belegkopie'))).toContain('w:jc w:val="center"');
      expect(paragraphs.find(p => p.includes('Personenangaben') && p.includes('SourceLine'))).toContain('w:jc w:val="left"');
    }
  }
  await expect(page.locator('.report-vector-stage')).toHaveCount(0);
});

test('header draft previews profiles and logos without modifying the source', async ({page}) => {
  await seed(page);
  await page.evaluate(() => window.eval(`profileStore.profiles=[{id:'p',name:'Nord',values:{authority:'Institut',author:'Team Nord'}}];setWorkView('report')`));
  await expect(page.locator('#previewContent')).toBeVisible();
  const dialog = page.locator('.header-editor');
  await openSettings(page,'Kopfzeile & Logo');
  await dialog.locator('select').selectOption('p');
  await expect(dialog.locator('.header-paper')).toContainText('Team Nord');
  await dialog.locator('[data-field=authority]').fill('Entwurf');
  await dialog.locator('input[type=file]').setInputFiles('assets/qa.png');
  await expect(dialog.locator('.report-logo')).toBeVisible();
  await dialog.locator('[data-dialog-cancel]').click();
  expect(await page.evaluate(() => window.eval('project.case.author'))).toBe('QA Bearbeitung');
  await openSettings(page,'Kopfzeile & Logo');
  await dialog.locator('select').selectOption('p');
  await dialog.locator('[data-field=authority]').fill('Änderung');
  await dialog.locator('input[type=file]').setInputFiles('assets/qa.png');
  await expect(dialog.locator('.report-logo')).toBeVisible();
  await dialog.locator('[type=submit]').click();
  expect(await page.evaluate(() => window.eval('[profileStore.profiles[0].values.authority, project.case.authority, caseProfileLogo().name]'))).toEqual(['Institut','Änderung','qa.png']);
  await openSettings(page,'Kopfzeile & Logo');
  await dialog.locator('[data-logo-clear]').click();
  await dialog.locator('[type=submit]').click();
  expect(await page.evaluate(() => window.eval('caseProfileLogo()'))).toBeNull();
});
