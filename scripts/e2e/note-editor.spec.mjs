// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

async function seed(page, count = 1) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(count => {
    const modules = Array.from({ length: count }, (_, i) => ({ id: `note-${i}`, type: 'freeText', values: { heading: 'Notiz', text: 'Alte Notiz\nZweite Zeile', canvasNote: true, includeInReport: false, url: 'https://example.org/legacy' }, narrative: '', autoText: false, images: [], attachments: [] }));
    modules.push({ id: 'web', type: 'website', values: { url: 'https://example.org' }, images: [], attachments: [] });
    // Use an existing source-bearing type, independent of its display label.
    modules.at(-1).type = window.eval("Object.keys(moduleTypes).find(key=>moduleTypes[key].fields.some(f=>f.key==='url') && key!=='freeText')");
    const positions = Object.fromEntries(modules.map((m, i) => [m.id, { x: i * 450, y: 0 }]));
    window.eval(`project=normalizeProject(${JSON.stringify({ id: 'qa-notes', version: 6, case: { caseNumber: 'QA-NOTES' }, modules, canvas: { coordinateVersion: 2, positions } })});projectIsDetached=false;workView='canvas';showWorkarea();selectedModuleId='note-0';resetHistory();renderCanvas();focusCanvasNode('note-0',{fitTarget:true});`);
  }, count);
}
const editor = page => page.locator('[data-graph-note="note-0"]');

test('notes: strict HTML subset and plaintext preservation', async ({ page }) => {
  await seed(page);
  await expect(editor(page)).toHaveText('Alte NotizZweite Zeile');
  const result = await page.evaluate(() => {
    const malicious = '<p onclick="alert(1)">Safe<img src="https://example.org/x" onerror="alert(1)"></p><script>alert(1)</script><svg onload="alert(1)"></svg><span style="position:fixed;color:#386caa" data-note-ink="blue">Blue</span><a href="javascript:alert(1)">Link</a>';
    return { html: NoteEditor.sanitize(malicious), plain: NoteEditor.text(NoteEditor.plain('a\nb\n')) };
  });
  expect(result.html).toBe('<p>Safe</p><span data-note-ink="blue">Blue</span>Link');
  expect(result.plain).toBe('a\nb\n');
});

test('notes: formatting, paste, keyboard, persistence and note-only inspector', async ({ page }) => {
  await seed(page);
  await editor(page).fill('Testtext');
  for (const [command, value, selector] of [['formatBlock','h1','h1'],['formatBlock','h2','h2'],['formatBlock','p','p'],['bold',null,'b,strong'],['italic',null,'i,em'],['foreColor','blue','font,span'],['hiliteColor','yellow','font,span']]) {
    await editor(page).evaluate(el => { el.focus(); const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true})); });
    const control = page.locator('[data-note-command="'+command+'"]');
    if (value) await control.selectOption(value); else await control.click();
    await expect(editor(page).locator(selector).first()).toBeAttached();
  }
  for (const [command, selector] of [['insertUnorderedList','ul'],['insertOrderedList','ol']]) {
    await page.locator('[data-note-command="'+command+'"]').click();
    await expect(editor(page).locator(selector)).toBeAttached();
  }
  await editor(page).evaluate(el => { const data = new DataTransfer(); data.setData('text/plain',' PASTE'); data.setData('text/html','<img src="https://example.org/evil">'); el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true})); });
  await expect(editor(page).locator('img')).toHaveCount(0);
  await editor(page).press('End'); await editor(page).press('Backspace');
  await expect(editor(page)).toBeAttached();
  await page.evaluate(() => window.openModuleDetails('note-0','data'));
  await expect(page.locator('[data-inspector-tab="evidence"]')).toHaveCount(0);
  await expect(page.locator('#inspector [data-field="url"]')).toHaveCount(0);
  for (const tab of ['relation','report','appearance']) await expect(page.locator(`[data-inspector-tab="${tab}"]`)).toBeVisible();
  await page.locator('[data-inspector-tab="appearance"]').click();
  await page.locator('#canvasColorInput').selectOption('#386caa');
  const before = await page.evaluate(() => window.eval('structuredClone(project.modules[0].values)'));
  expect(before.url).toBe('https://example.org/legacy');
  expect(before.noteHtml).toBeTruthy();
  expect(await page.evaluate(() => window.saveDraft())).toBe(true);
  await page.reload(); await page.locator('[data-open-case]').click();
  expect(await page.evaluate(() => window.eval('project.modules[0].values'))).toEqual(before);
  await page.evaluate(() => window.openModuleDetails('web','data'));
  await expect(page.locator('#inspector [data-field="url"]')).toHaveCount(1);
});

for (const count of [1,10,50]) test(`notes: ${count} cards keep DOM identity while typing and resizing`, async ({page}) => {
  await seed(page,count);
  await page.evaluate(() => { window.noteNodes = [...document.querySelectorAll('.canvas-note')]; window.noteEditors = [...document.querySelectorAll('[data-graph-note]')]; });
  await editor(page).fill('Schreiben ohne Neuaufbau');
  await editor(page).press('End'); await editor(page).press('Enter'); await editor(page).press('A');
  await page.evaluate(() => window.openModuleDetails('note-0','appearance'));
  await page.locator('#canvasColorInput').selectOption('#447345');
  await page.locator('#canvasWidthInput').fill('100');
  await expect(page.locator('#canvasWidthInput')).toHaveValue('380');
  const toolbar=await page.locator('[data-graph-node="note-0"] .note-toolbar').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,tops:[...el.children].map(child=>child.offsetTop)}));
  expect(new Set(toolbar.tops).size).toBe(1);
  expect(toolbar.scroll).toBeLessThanOrEqual(toolbar.width);
  await page.locator('#canvasHeightInput').fill('650');
  expect(await editor(page).evaluate(el => el.offsetHeight)).toBeGreaterThan(450);
  await editor(page).fill(Array(65).fill('Eine längere Notizzeile.').join('\n'));
  expect(await editor(page).evaluate(el => el.closest('.canvas-note').offsetHeight)).toBeGreaterThan(900);
  expect(await page.evaluate(() => window.noteNodes.every((node,i)=>node===document.querySelectorAll('.canvas-note')[i]) && window.noteEditors.every((node,i)=>node===document.querySelectorAll('[data-graph-note]')[i]))).toBe(true);
});

test('fullscreen: light, dark and system toolbar follow shared theme tokens', async ({page},info) => {
  await seed(page);
  for (const theme of ['light','dark','system']) {
    await page.emulateMedia({colorScheme:'light'});
    await page.evaluate(theme => { window.applyTheme(theme); window.enterCanvasFullscreen(); }, theme);
    const color = await page.locator('.canvas-focus-toolbar').evaluate(el=>getComputedStyle(el).backgroundColor);
    const surface = await page.locator('html').evaluate(el=>getComputedStyle(el).getPropertyValue('--surface').trim());
    expect(surface).toBe(theme==='dark'?'#1c2026':'#ffffff');
    expect(color).toBe(theme==='dark'?'rgb(28, 32, 38)':'rgb(255, 255, 255)');
    await page.locator('.canvas-focus-toolbar').screenshot({path:info.outputPath(`toolbar-${theme}.png`)});
    await page.evaluate(()=>window.exitCanvasFullscreen());
  }
  await page.evaluate(()=>{window.applyTheme('system');window.enterCanvasFullscreen();});
  await page.emulateMedia({colorScheme:'dark'});
  await expect.poll(()=>page.locator('.canvas-focus-toolbar').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgb(28, 32, 38)');
  await page.emulateMedia({colorScheme:'light'});
  await expect.poll(()=>page.locator('.canvas-focus-toolbar').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
});

test('notes: selection, native undo/redo, clear formatting and debounced writes', async ({page}) => {
  await seed(page);
  await editor(page).fill('Test');
  await editor(page).press('End');
  await page.evaluate(()=>{window.noteWriteCount=0;const original=window.writeCaseStore;window.writeCaseStore=(...args)=>{window.noteWriteCount++;return original(...args);};window.flushNoteSave();window.noteWriteCount=0;});
  await page.clock.install({ time: new Date('2026-01-01T12:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T12:01:00Z'));
  await editor(page).pressSequentially(' neue');
  await page.clock.runFor(200);
  await editor(page).pressSequentially(' Zeile');
  await page.clock.runFor(299);
  expect(await page.evaluate(()=>window.noteWriteCount)).toBe(0);
  await page.clock.runFor(1);
  expect(await page.evaluate(()=>window.noteWriteCount)).toBe(1);
  await page.clock.resume();
  const typed=await editor(page).innerText();
  await editor(page).press('ControlOrMeta+z');
  await expect(editor(page)).not.toHaveText(typed);
  await editor(page).press('ControlOrMeta+Shift+z');
  await expect(editor(page)).toHaveText(typed);
  await editor(page).press('ControlOrMeta+a');
  expect(await page.evaluate(()=>getSelection().toString())).toBe(typed);
  await page.locator('[data-note-command="bold"]').click();
  await page.locator('[data-note-command="formatBlock"]').selectOption('h1');
  await page.locator('[data-note-command="clear"]').click();
  await expect(editor(page).locator('h1,h2,b,strong,i,em,ul,ol,font')).toHaveCount(0);
  await editor(page).press('Delete');
  await expect(page.locator('[data-graph-node="note-0"]')).toHaveCount(1);
  await expect(editor(page)).toHaveText('');
  await page.locator('[data-note-command="bold"]').focus();
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-graph-node="note-0"]')).toHaveCount(1);
});

test('notes: actual resize handle grows editor, header drags but editing does not', async ({page},info) => {
  // Keep the complete drag inside the browser window (Firefox cancels outside).
  await page.setViewportSize({width:1600,height:1400});
  await seed(page);
  const node=page.locator('[data-graph-node="note-0"]');
  const original=await page.evaluate(()=>window.eval('structuredClone(project.canvas.positions["note-0"])'));
  await editor(page).fill('Notizinhalt');
  await editor(page).press('ControlOrMeta+a');
  expect(await page.evaluate(()=>window.eval('project.canvas.positions["note-0"]'))).toEqual(original);
  const h=await node.evaluate(el=>el.offsetHeight);
  const box=await node.locator('[data-node-resize]').boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+100,box.y+180,{steps:8});await page.mouse.up();
  expect(await node.evaluate(el=>el.offsetHeight)).toBeGreaterThan(h+100);
  const dimensions=await editor(page).evaluate(el=>({editor:el.offsetHeight,node:el.closest('.canvas-note').offsetHeight}));
  expect(dimensions.node-dimensions.editor).toBeLessThan(200);
  for(const theme of ['light','dark']){await page.evaluate(t=>window.applyTheme(t),theme);await node.screenshot({path:info.outputPath(`note-${theme}.png`)});}
  const header=await node.locator('.graph-node-icon').boundingBox();
  await page.mouse.move(header.x+5,header.y+5);await page.mouse.down();await page.mouse.move(header.x+65,header.y+65,{steps:5});await page.mouse.up();
  expect(await page.evaluate(()=>window.eval('project.canvas.positions["note-0"]'))).not.toEqual(original);
});
