// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';
import { openSyntheticDocumentation } from './synthetic-documentation-fixture.mjs';

// Documentation extension (v246 ff.). Synthetic data only.

async function openDocExample(page) {
  await openSyntheticDocumentation(page);
}

async function widenGraph(page) {
  // One card with many arrows plus a long chain: wider and taller than the window.
  await page.evaluate(() => { const p = window.eval('project'); const make = window.eval('createDocCard');
    for (let i = 0; i < 12; i++) { const card = make({ title: `Telefon ${i}` }); card.values.derivedFromId = p.modules[3].id; p.modules.push(card); }
    let previous = p.modules[4].id;
    for (let i = 0; i < 10; i++) { const card = make({ title: `Kette ${i}` }); card.values.derivedFromId = previous; previous = card.id; p.modules.push(card); }
    // Injected cards bypass the normal layout. Equal dates are sorted by position,
    // so assign the production coordinates before comparing the two views.
    window.eval('ensureCanvasPositions')();
  });
}

// Documentation uses the numbered course since v248; the graph with zoom is OSINT only.
for (const kind of ['osint']) {
  test(`${kind} overview: large graphs open fitted at the starting point, zoom, fit and drag`, async ({ page }) => {
    if (kind === 'documentation') { await openDocExample(page); await widenGraph(page); }
    else {
      await openSyntheticOsint(page);
    }
    await page.evaluate(() => window.eval('openResearchOverview()'));
    const dialog = page.locator('.research-overview-dialog');
    const scroller = dialog.locator('.overview-scroll');
    await expect(dialog.locator('[data-overview-zoom-label]')).toBeVisible();
    // The starting card is in view right after opening.
    const start = await page.evaluate(() => { const cards = [...document.querySelectorAll('.research-overview-path [data-overview-node]')];
      return cards.reduce((best, card) => Number(card.dataset.overviewLevel) < Number(best.dataset.overviewLevel) ? card : best).dataset.overviewNode; });
    const startCard = dialog.locator(`.research-overview-path [data-overview-node="${start}"]`);
    await expect(startCard).toBeInViewport();
    // Fit shows the whole graph inside the scroll area.
    await dialog.getByRole('button', { name: 'Einpassen' }).click();
    const fits = await scroller.evaluate(node => node.scrollWidth <= node.clientWidth + 2 && node.scrollHeight <= node.clientHeight + 2);
    expect(fits).toBe(true);
    await dialog.getByRole('button', { name: 'Übersicht vergrößern' }).click();
    await dialog.getByRole('button', { name: 'Übersicht vergrößern' }).click();
    await dialog.getByRole('button', { name: 'Übersicht vergrößern' }).click();
    await dialog.getByRole('button', { name: 'Zum Ausgangspunkt' }).click();
    await expect(startCard).toBeInViewport();
    // Dragging free space scrolls: at full zoom there is always something to move.
    const zoomIn = dialog.getByRole('button', { name: 'Übersicht vergrößern' });
    for (let i = 0; i < 16 && (await dialog.locator('[data-overview-zoom-label]').textContent()) !== '150 %'; i++) await zoomIn.click();
    await expect(dialog.locator('[data-overview-zoom-label]')).toHaveText('150 %');
    await expect.poll(() => scroller.evaluate(node => node.scrollWidth > node.clientWidth + 20 || node.scrollHeight > node.clientHeight + 20)).toBe(true);
    await scroller.evaluate(node => node.scrollTo(0, 0));
    const before = await scroller.evaluate(node => [node.scrollLeft, node.scrollTop]);
    const box = await scroller.boundingBox();
    // A free spot (no card, no scrollbar) near the top left.
    const spot = await scroller.evaluate(node => { const r = node.getBoundingClientRect();
      for (let y = r.top + 40; y < r.bottom - 40; y += 20) for (let x = r.left + 40; x < r.right - 40; x += 20) {
        const hit = document.elementFromPoint(x, y); if (hit && node.contains(hit) && !hit.closest('button, h2, p')) return [x, y]; }
      return null; });
    expect(spot).not.toBeNull();
    await page.mouse.move(spot[0], spot[1]);
    await page.mouse.down();
    await page.mouse.move(spot[0] - 150, spot[1] - 120, { steps: 5 });
    await page.mouse.up();
    const after = await scroller.evaluate(node => [node.scrollLeft, node.scrollTop]);
    expect(after[0] + after[1]).toBeGreaterThan(before[0] + before[1]);
  });
}

test('text fields grow downwards only and stay inside their dialog', async ({ page }) => {
  await openDocExample(page);
  await page.evaluate(() => openPhraseLibrary());
  const overlay = page.locator('#phraseLibraryOverlay');
  await overlay.getByRole('button', { name: 'Neuer Baustein' }).click();
  const editor = page.getByRole('dialog', { name: 'Neuer Baustein' });
  const field = editor.getByRole('textbox', { name: 'Text' });
  await field.fill('Beim Eintreffen am Tatort [Anschrift] befand sich [Objekt] in folgendem Zustand.');
  await expect(field).toBeVisible();
  expect(await field.evaluate(node => getComputedStyle(node).resize)).toBe('vertical');
  await field.evaluate(node => { node.style.width = '2400px'; });
  const sizes = await field.evaluate(node => [node.getBoundingClientRect().right, node.closest('dialog').getBoundingClientRect().right]);
  expect(sizes[0]).toBeLessThanOrEqual(sizes[1] + 1);
});

test('documentation: a card kept "Nur im Canvas" leaves the report and comes back', async ({ page }) => {
  await openDocExample(page);
  const target = await page.evaluate(() => { const outline = InvestigationReport.buildOutline(window.eval('project'));
    const entry = outline.entries.find(item => item.predecessors.length && outline.entries.some(next => next.predecessors.includes(item.card)));
    return { id: entry.card.id, title: InvestigationReport.cardTitle(entry.card), count: outline.entries.length }; });
  const toggle = page.locator(`[data-toggle-card-report="${target.id}"]`);
  await expect(toggle).toHaveText('✓ Im Bericht');
  await toggle.click();
  await expect(page.locator(`[data-toggle-card-report="${target.id}"]`)).toHaveText('○ Nur Canvas');
  expect(await page.evaluate(id => window.eval('project').modules.find(module => module.id === id).values.reportExcluded, target.id)).toBe(true);
  await page.locator('[data-work-view="report"]').click();
  await expect(page.locator(`[data-investigation-card="${target.id}"]`)).toHaveCount(0);
  await expect(page.locator('[data-investigation-card]')).toHaveCount(target.count - 1);
  const left = page.locator(`[data-investigation-excluded="${target.id}"]`);
  await expect(left).toContainText(target.title);
  // Its successor still follows the red thread (bridged), nothing is reported as unconnected.
  await expect(page.locator('.investigation-hints', { hasText: target.title })).toHaveCount(0);
  await left.getByRole('button', { name: 'Wieder in den Bericht' }).click();
  await expect(page.locator(`[data-investigation-card="${target.id}"]`)).toHaveCount(1);
  await expect(page.locator('[data-investigation-excluded]')).toHaveCount(0);
  // From the report tab directly.
  const article = page.locator(`[data-investigation-card="${target.id}"]`);
  await article.locator('summary', { hasText: 'Kärtchen öffnen' }).click();
  await article.getByRole('button', { name: 'Nicht in den Bericht' }).click();
  await expect(page.locator(`[data-investigation-excluded="${target.id}"]`)).toBeVisible();
  expect(await page.evaluate(() => InvestigationReport.plainText(window.eval('project'), window.eval('project').investigation, { includeOpen: true }))).not.toContain(target.title);
});

test('documentation: own step kind and arrow text with colour, kept per case, neutral in the report', async ({ page }) => {
  await openDocExample(page);
  const id = await page.evaluate(() => window.eval('project').modules.find(module => module.values.derivedFromId && module.values.stepKind === 'auskunft').id);
  const node = page.locator(`[data-graph-node="${id}"]`);
  // A fixed step already colours its card automatically.
  expect(await node.evaluate(element => element.style.getPropertyValue('--node-color'))).toBe('#5f4f98');
  await page.evaluate(card => window.openModuleDetails(card, 'data'), id);
  const inspector = page.locator('#inspector');
  await inspector.locator('[data-field="stepKind"]').selectOption('__eigen');
  const stepForm = inspector.locator('[data-doc-custom="stepKind"]');
  await expect(stepForm).toBeVisible();
  await stepForm.locator('[data-doc-custom-label]').fill('Wohnungsdurchsuchung');
  await stepForm.locator('[data-doc-custom-color]').evaluate(input => { input.value = '#aa3366'; });
  await stepForm.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(node.locator('.graph-node-heading small')).toHaveText('Wohnungsdurchsuchung');
  await expect.poll(() => node.evaluate(element => element.style.getPropertyValue('--node-color'))).toBe('#aa3366');
  await inspector.locator('[data-field="arrowWording"]').selectOption('__eigen');
  const arrowForm = inspector.locator('[data-doc-custom="arrowWording"]');
  await arrowForm.locator('[data-doc-custom-label]').fill('Weiterer Hinweis');
  await arrowForm.locator('[data-doc-custom-label]').press('Enter');
  await expect(page.locator('.graph-edge-label text', { hasText: 'Weiterer Hinweis' })).toHaveCount(1);
  // Changing the colour of the own step recolours its cards.
  await inspector.locator('[data-doc-step-color]').evaluate(input => { input.value = '#227744'; input.dispatchEvent(new Event('input', { bubbles: true })); });
  await expect.poll(() => node.evaluate(element => element.style.getPropertyValue('--node-color'))).toBe('#227744');
  // Kept with the case and offered on another card.
  const kept = await page.evaluate(() => { const p = window.eval('project'); const copy = window.eval('normalizeProject')(JSON.parse(JSON.stringify(p)));
    return { steps: copy.investigation.vocabulary.steps.map(item => [item.label, item.color]), arrows: copy.investigation.vocabulary.arrows.map(item => item.label) }; });
  expect(kept).toEqual({ steps: [['Wohnungsdurchsuchung', '#227744']], arrows: ['Weiterer Hinweis'] });
  const other = await page.evaluate(card => window.eval('project').modules.find(module => module.id !== card && module.values.derivedFromId).id, id);
  await page.evaluate(card => window.openModuleDetails(card, 'data'), other);
  await expect(inspector.locator('[data-field="stepKind"] option', { hasText: 'Wohnungsdurchsuchung' })).toHaveCount(1);
  await expect(inspector.locator('[data-field="arrowWording"] option', { hasText: 'Weiterer Hinweis' })).toHaveCount(1);
  // The report words the step neutrally and never shows the own text or its key.
  const text = await page.evaluate(card => { const p = window.eval('project'); const outline = InvestigationReport.buildOutline(p);
    return InvestigationReport.proposeParagraph(outline.byId.get(card), outline); }, id);
  expect(text).not.toMatch(/Wohnungsdurchsuchung|Weiterer Hinweis|eigen:/u);
  expect(text).toMatch(/^Ausgehend von /u);
});

test('documentation: the card note is formatted on the canvas, the report keeps plain text', async ({ page }) => {
  await openDocExample(page);
  const id = await page.evaluate(() => window.eval('project').modules.find(module => module.values.derivedFromId && module.values.cardNote).id);
  await page.evaluate(card => window.openModuleDetails(card, 'data'), id);
  const editor = page.locator('#inspector [data-doc-note]');
  await expect(editor).toBeVisible();
  await expect(page.locator('#inspector textarea[data-field="cardNote"]')).toHaveCount(0);
  // Replace the note, then format its first word bold and add a list.
  await editor.click();
  await editor.evaluate(node => { const range = document.createRange(); range.selectNodeContents(node); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); });
  await page.keyboard.type('Wohnung Nord');
  await page.keyboard.press('Enter');
  await page.keyboard.type('leer');
  await editor.evaluate(node => { const text = node.querySelector('p, div').firstChild; const range = document.createRange(); range.setStart(text, 0); range.setEnd(text, 7);
    const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); node.dispatchEvent(new MouseEvent('mouseup')); });
  await page.locator('#inspector .doc-note-field [data-note-command="bold"]').click();
  await page.locator('#inspector .doc-note-field [data-note-command="insertUnorderedList"]').click();
  const values = await page.evaluate(card => { const module = window.eval('project').modules.find(item => item.id === card); return { note: module.values.cardNote, html: module.values.cardNoteHtml }; }, id);
  expect(values.note).toBe('Wohnung Nord\nleer');
  expect(values.html).toContain('<strong>Wohnung</strong>');
  const rich = page.locator(`[data-graph-node="${id}"] dd.graph-note-rich`);
  await expect(rich.locator('strong')).toHaveText('Wohnung');
  await expect(rich.locator('li')).toHaveCount(1);
  // The report reads the plain note only.
  const text = await page.evaluate(card => { const outline = InvestigationReport.buildOutline(window.eval('project')); return InvestigationReport.proposeParagraph(outline.byId.get(card), outline); }, id);
  expect(text).toContain('Wohnung Nord leer');
  expect(text).not.toMatch(/<|strong|data-note/u);
  // Saved and loaded again it stays formatted; a plain note changed elsewhere wins over an outdated format.
  const kept = await page.evaluate(card => { const copy = window.eval('normalizeProject')(JSON.parse(JSON.stringify(window.eval('project'))));
    const module = copy.modules.find(item => item.id === card); return [module.values.cardNote, window.eval('docNoteHtml')(module).includes('<strong>')]; }, id);
  expect(kept).toEqual(['Wohnung Nord\nleer', true]);
  await page.evaluate(card => { const module = window.eval('project').modules.find(item => item.id === card); module.values.cardNote = 'Anders'; window.eval('refreshModuleAfterInput')(module); }, id);
  await expect(page.locator(`[data-graph-node="${id}"] dd.graph-note-rich`)).toHaveCount(0);
  await expect(page.locator(`[data-graph-node="${id}"] .graph-entity-details`)).toContainText('Anders');
});

test('documentation: note starters insert into the formatted note', async ({ page }) => {
  await openDocExample(page);
  const id = await page.evaluate(() => window.eval('project').modules.find(module => module.values.stepKind === 'vernehmung').id);
  await page.evaluate(card => window.openModuleDetails(card, 'data'), id);
  const starter = page.locator('#inspector [data-note-starter]').first();
  const words = await starter.getAttribute('data-note-starter');
  await starter.click();
  expect(await page.evaluate(card => window.eval('project').modules.find(item => item.id === card).values.cardNote, id)).toContain(words);
});

test('documentation: further blocks in one card – alternating on the canvas, in order in the report', async ({ page }) => {
  await openDocExample(page);
  const id = await page.evaluate(() => window.eval('project').modules.find(module => module.values.derivedFromId && module.values.stepKind === 'auskunft').id);
  await page.evaluate(card => window.openModuleDetails(card, 'data'), id);
  const inspector = page.locator('#inspector');
  for (const [title, kind, note, persons] of [['Wohnung Süd', 'sicherstellung', 'Ein Laptop wurde sichergestellt', 'Max M.'], ['Garage', '', 'Leer', '']]) {
    await inspector.getByRole('button', { name: '＋ Block hinzufügen' }).click();
    const block = inspector.locator('[data-doc-block]').last();
    await expect(block.locator('[data-block-field="title"]')).toBeFocused();
    await block.locator('[data-block-field="title"]').fill(title);
    await block.locator('[data-block-field="stepKind"]').selectOption(kind);
    await block.locator('[data-block-field="cardNote"]').fill(note);
    if (persons) await block.locator('[data-block-field="persons"]').fill(persons);
  }
  await inspector.locator('[data-doc-block]').first().locator('[data-block-field="cardDate"]').fill('2026-03-25');
  const boxes = page.locator(`[data-graph-node="${id}"] .doc-card-block`);
  await expect(boxes).toHaveCount(2);
  await expect(boxes.nth(0)).toHaveAttribute('data-block-tone', '0');
  await expect(boxes.nth(1)).toHaveAttribute('data-block-tone', '1');
  await expect(boxes.nth(0)).toContainText('Sicherstellung / Durchsuchung');
  await expect(boxes.nth(0)).toContainText('25.03.2026');
  await expect(boxes.nth(1)).toContainText('Garage');
  const paragraph = () => page.evaluate(card => { const outline = InvestigationReport.buildOutline(window.eval('project')); return InvestigationReport.proposeParagraph(outline.byId.get(card), outline); }, id);
  expect(await paragraph()).toMatch(/Zudem wurde am 25\.03\.2026 eine Sicherstellung vorgenommen \(„Wohnung Süd“\)\. Ein Laptop wurde sichergestellt\. Hierzu wurde Max M\. namentlich vermerkt\. Zudem wurde „Garage“ ausgewertet\. Leer\./u);
  // Reorder: Garage first.
  await inspector.locator('[data-doc-block]').nth(1).locator('[data-block-move="-1"]').click();
  await expect(boxes.nth(0)).toContainText('Garage');
  expect((await paragraph()).indexOf('Garage')).toBeLessThan((await paragraph()).indexOf('Wohnung Süd'));
  // Kept on save and load; broken block data is refused, not dropped.
  const kept = await page.evaluate(card => window.eval('normalizeProject')(JSON.parse(JSON.stringify(window.eval('project')))).modules.find(item => item.id === card).values.blocks.map(block => block.title), id);
  expect(kept).toEqual(['Garage', 'Wohnung Süd']);
  const refused = await page.evaluate(card => { const copy = JSON.parse(JSON.stringify(window.eval('project'))); copy.modules.find(item => item.id === card).values.blocks = [{ title: 3 }];
    try { window.eval('normalizeProject')(copy); return ''; } catch (error) { return error.message; } }, id);
  expect(refused).toContain('Ungültige Blöcke');
  // Removing asks once more.
  const remove = inspector.locator('[data-doc-block]').first().locator('[data-block-remove]');
  await remove.click();
  await expect(inspector.locator('[data-doc-block]').first().locator('[data-block-remove]')).toHaveText('Wirklich entfernen?');
  await inspector.locator('[data-doc-block]').first().locator('[data-block-remove]').click();
  await expect(boxes).toHaveCount(1);
  expect(await paragraph()).not.toContain('Garage');
});

test('documentation: an arrow from a card to a whole group – drawn, kept, removed', async ({ page }) => {
  await openDocExample(page);
  // Three new cards in a group, one source card outside.
  const ids = await page.evaluate(() => { const p = window.eval('project'); const make = window.eval('createDocCard');
    const source = p.modules[0];
    const members = ['Bank A', 'Bank B', 'Bank C'].map((title, index) => { const card = make({ title }); p.modules.push(card); p.canvas.positions[card.id] = { x: 2400 + index * 320, y: 1400 }; return card.id; });
    p.canvas.groups.push({ id: 'g-banken', title: 'Bankabfragen', color: '#6688aa', x: 2360, y: 1340, width: 1040, height: 320, members });
    window.eval('renderCanvas')(); return { source: source.id, members }; });
  // Drag from the source card's port onto a free spot of the group frame.
  const port = page.locator(`[data-graph-node="${ids.source}"] [data-connect-from]`).first();
  await port.scrollIntoViewIfNeeded();
  const target = await page.evaluate(() => { const box = document.querySelector('[data-canvas-group="g-banken"]'); box.scrollIntoView({ block: 'center', inline: 'center' }); const r = box.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height - 20 }; });
  // Coordinates may shift after scrolling the group into view: read the port again.
  const portBox = await page.locator(`[data-graph-node="${ids.source}"] [data-connect-from]`).first().boundingBox();
  if (portBox && portBox.x > 0 && portBox.y > 0 && portBox.y < 2000) {
    await page.mouse.move(portBox.x + portBox.width / 2, portBox.y + portBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 8 });
    await expect(page.locator('[data-canvas-group="g-banken"]')).toHaveClass(/connection-hover/u);
    await page.mouse.up();
  } else {
    await page.evaluate(card => window.eval('connectCanvasGroup')(card, 'g-banken'), ids.source);
  }
  await expect.poll(() => page.evaluate(() => window.eval('project').canvas.groupArrows?.map(arrow => arrow.groupId))).toEqual(['g-banken']);
  await expect(page.locator('.graph-edge-group.group-arrow .graph-edge-label text')).toHaveText('→ Bankabfragen');
  // A second arrow from the same card is refused; members cannot point to their own group.
  await page.evaluate(card => window.eval('connectCanvasGroup')(card, 'g-banken'), ids.source);
  expect(await page.evaluate(() => window.eval('project').canvas.groupArrows.length)).toBe(1);
  // The overview leads from the source to every member.
  const overview = await page.evaluate(() => CanvasOrganization.relations(window.eval('project')).filter(edge => edge.groupArrow).map(edge => edge.targetId));
  expect(overview).toEqual(ids.members);
  // Kept on save and load; broken data refused; dissolving the group removes the arrow.
  const kept = await page.evaluate(() => window.eval('normalizeProject')(JSON.parse(JSON.stringify(window.eval('project')))).canvas.groupArrows.map(arrow => arrow.groupId));
  expect(kept).toEqual(['g-banken']);
  const refused = await page.evaluate(() => { const copy = JSON.parse(JSON.stringify(window.eval('project'))); copy.canvas.groupArrows = [{ sourceId: 1 }];
    try { window.eval('normalizeProject')(copy); return ''; } catch (error) { return error.message; } });
  expect(refused).toContain('Ungültige Pfeile zu Gruppen');
  // A new arrow is selected; a click toggles the selection. Removing asks once more.
  await expect(page.locator('[data-remove-group-arrow]')).not.toHaveCount(0);
  await page.locator('.graph-edge-group.group-arrow .graph-edge-hitbox').first().dispatchEvent('click');
  await expect(page.locator('[data-remove-group-arrow]')).toHaveCount(0);
  await page.locator('.graph-edge-group.group-arrow .graph-edge-hitbox').first().dispatchEvent('click');
  const remove = page.locator('[data-remove-group-arrow]').last();
  await remove.dispatchEvent('click');
  await expect(page.locator('[data-remove-group-arrow]').last()).toContainText('Wirklich lösen?');
  await page.locator('[data-remove-group-arrow]').last().dispatchEvent('click');
  await expect(page.locator('.graph-edge-group.group-arrow')).toHaveCount(0);
  expect(await page.evaluate(() => window.eval('project').canvas.groupArrows)).toBeUndefined();
  await page.evaluate(card => window.eval('connectCanvasGroup')(card, 'g-banken'), ids.source);
  await page.locator('[data-group-remove="g-banken"]').click();
  expect(await page.evaluate(() => window.eval('project').canvas.groupArrows)).toBeUndefined();
});

test('documentation: an arrow to a group is told as one paragraph with a list', async ({ page }) => {
  await openDocExample(page);
  const ids = await page.evaluate(() => { const p = window.eval('project'); const make = window.eval('createDocCard');
    const source = p.modules.find(module => module.id === 'syn-dok-vermerk') || p.modules.at(-1);
    const members = [['Bank A', '2026-03-25', 'Konto 4711'], ['Bank B', '2026-03-26', 'Kein Konto']].map(([title, cardDate, cardNote], index) => {
      const card = make({ title, cardDate, cardNote }); p.modules.push(card); p.canvas.positions[card.id] = { x: 2400 + index * 320, y: 1400 }; return card.id; });
    p.canvas.groups.push({ id: 'g-banken', title: 'Bankabfragen', color: '#6688aa', x: 2360, y: 1340, width: 720, height: 320, members });
    window.eval('connectCanvasGroup')(source.id, 'g-banken');
    return { source: source.id, members }; });
  await page.locator('[data-work-view="report"]').click();
  const group = page.locator('[data-investigation-card="g-banken"]');
  await expect(group).toHaveCount(1);
  for (const member of ids.members) await expect(page.locator(`[data-investigation-card="${member}"]`)).toHaveCount(0);
  const draft = group.locator('[data-investigation-draft]');
  await expect(draft).toContainText('wurden folgende Schritte durchgeführt („Bankabfragen“):');
  await expect(draft).toContainText('– „Bank A“ vom 25.03.2026: Konto 4711.');
  await expect(draft).toContainText('– „Bank B“ vom 26.03.2026: Kein Konto.');
  // Each list item on its own line.
  expect(await draft.evaluate(node => node.getClientRects().length > 0 && node.textContent.split('\n').length)).toBe(3);
  await group.locator('[data-investigation-accept]').click();
  await expect(group).toHaveAttribute('data-status', 'accepted');
  const text = await page.evaluate(() => InvestigationReport.plainText(window.eval('project'), window.eval('project').investigation));
  expect(text).toMatch(/folgende Schritte durchgeführt \(„Bankabfragen“\):\n– „Bank A“ vom 25\.03\.2026: Konto 4711\.\n– „Bank B“/u);
  // The canvas excerpt marks both cards of the group.
  await group.locator('[data-focus-report-context], header button').first().click().catch(() => {});
  await page.evaluate(() => window.eval('selectReportContext')('g-banken'));
  for (const member of ids.members) await expect(page.locator(`#reportContext [data-report-context-node="${member}"].is-current`)).toHaveCount(1);
  // Open card: names the members, no single-card actions.
  await group.locator('summary', { hasText: 'Kärtchen öffnen' }).click();
  await expect(group).toContainText('Gruppe mit 2 Kärtchen: Bank A, Bank B');
  await expect(group.locator('[data-investigation-exclude]')).toHaveCount(0);
});

test('documentation: own step kinds and arrow texts can be renamed and deleted', async ({ page }) => {
  await openDocExample(page);
  const ids = await page.evaluate(() => { const p = window.eval('project'); const cards = p.modules.filter(module => module.values.derivedFromId);
    const step = window.eval('addDocVocabularyEntry')('steps', 'Wohnungsdurchsuchng', '#aa3366');
    const arrow = window.eval('addDocVocabularyEntry')('arrows', 'Weitrer Hinweis');
    cards[0].values.stepKind = step; cards[1].values.stepKind = step; cards[0].values.arrowWording = arrow;
    cards[1].values.blocks = [{ id: 'b', title: 'Keller', stepKind: step, cardNote: '', cardDate: '', persons: '' }];
    window.eval('renderCanvas')(); return { first: cards[0].id, second: cards[1].id, step, arrow }; });
  await page.evaluate(card => window.openModuleDetails(card, 'data'), ids.first);
  const inspector = page.locator('#inspector');
  // Rename the step kind: every card shows the new name.
  const stepBox = inspector.locator('[data-doc-custom-current="stepKind"]');
  await expect(stepBox.locator('.hint')).toHaveCount(0);
  await stepBox.getByRole('button', { name: 'Umbenennen' }).click();
  await stepBox.locator('[data-doc-custom-rename-label]').fill('Wohnungsdurchsuchung');
  await stepBox.locator('[data-doc-custom-rename-label]').press('Enter');
  for (const id of [ids.first, ids.second]) await expect(page.locator(`[data-graph-node="${id}"] .graph-node-heading small`)).toHaveText('Wohnungsdurchsuchung');
  await expect(inspector.locator('[data-field="stepKind"] option:checked')).toHaveText('Wohnungsdurchsuchung');
  // A name that already exists is refused.
  await page.evaluate(() => window.eval('addDocVocabularyEntry')('steps', 'Garage'));
  await page.evaluate(card => window.openModuleDetails(card, 'data'), ids.first);
  await stepBox.getByRole('button', { name: 'Umbenennen' }).click();
  await stepBox.locator('[data-doc-custom-rename-label]').fill('garage');
  await stepBox.getByRole('button', { name: 'Speichern' }).click();
  expect(await page.evaluate(key => window.eval('docCustomEntry')('steps', key).label, ids.step)).toBe('Wohnungsdurchsuchung');
  // Rename the arrow text: the canvas label follows.
  const arrowBox = inspector.locator('[data-doc-custom-current="arrowWording"]');
  await expect(arrowBox.locator('.hint')).toHaveCount(0);
  await arrowBox.getByRole('button', { name: 'Umbenennen' }).click();
  await arrowBox.locator('[data-doc-custom-rename-label]').fill('Weiterer Hinweis');
  await arrowBox.locator('[data-doc-custom-rename-label]').press('Enter');
  await expect(page.locator('.graph-edge-label text', { hasText: 'Weiterer Hinweis' })).toHaveCount(1);
  // Delete asks once and names how many cards use it (two cards: one directly, one in a block).
  await inspector.locator('[data-doc-custom-current="stepKind"] [data-doc-custom-remove]').click();
  await expect(inspector.locator('[data-doc-custom-current="stepKind"] [data-doc-custom-remove]')).toHaveText('Wirklich löschen? (2 Kärtchen)');
  await inspector.locator('[data-doc-custom-current="stepKind"] [data-doc-custom-remove]').click();
  const after = await page.evaluate(({ first, second, step }) => { const p = window.eval('project'); const card = id => p.modules.find(module => module.id === id);
    return { first: card(first).values.stepKind ?? '', second: card(second).values.stepKind ?? '', block: card(second).values.blocks[0].stepKind, kept: window.eval('docVocabulary')().steps.map(item => item.label), used: JSON.stringify(p).includes(step) }; }, ids);
  expect(after).toEqual({ first: '', second: '', block: '', kept: ['Garage'], used: false });
  await expect(inspector.locator('[data-doc-custom-current="stepKind"]')).toHaveCount(0);
  await inspector.locator('[data-doc-custom-current="arrowWording"] [data-doc-custom-remove]').click();
  await inspector.locator('[data-doc-custom-current="arrowWording"] [data-doc-custom-remove]').click();
  await expect(page.locator('.graph-edge-label text', { hasText: 'Weiterer Hinweis' })).toHaveCount(0);
  expect(await page.evaluate(card => window.eval('project').modules.find(module => module.id === card).values.arrowWording, ids.first)).toBeUndefined();
});

test('documentation overview: numbered course in report order with a side column; OSINT graph highlights the way back', async ({ page }) => {
  await openDocExample(page);
  await widenGraph(page);
  await page.evaluate(() => { const p = window.eval('project');
    p.modules.find(module => module.id === 'syn-dok-vermerk').values.reportExcluded = true;
    p.modules.push({ id: 'qa-todo', type: 'todoCard', values: { title: 'Offene Punkte', includeInReport: false, items: [{ text: 'Halter', done: true }, { text: 'Bank', done: false }] }, narrative: '', autoText: false, images: [], attachments: [] });
    p.canvas.positions['qa-todo'] = { x: 0, y: 900 }; });
  await page.evaluate(() => window.eval('openResearchOverview()'));
  const dialog = page.locator('.research-overview-dialog');
  const expected = await page.evaluate(() => InvestigationReport.buildOutline(window.eval('project')).entries.map(entry => [entry.number, entry.card.id]));
  const shown = await dialog.locator('[data-overview-step]').evaluateAll(rows => rows.map(row => [row.dataset.overviewStep, row.dataset.overviewNode]));
  expect(shown).toEqual(expected);
  // No graph lines, no zoom; several sources read "aus Nr. … und …".
  await expect(dialog.locator('[data-overview-from]')).toHaveCount(0);
  await expect(dialog.locator('[data-overview-zoom-label]')).toBeHidden();
  await expect(dialog.locator('[data-overview-node="syn-dok-bank"]')).toContainText(/aus Nr\. \d+ und \d+/u);
  // Side column: persons with their steps, tasks with progress, cards kept on the canvas only.
  const side = dialog.locator('.overview-side');
  await expect(side).toContainText('Petra Prüffall');
  await expect(side.locator('[data-overview-node="qa-todo"]')).toContainText('1/2 erledigt');
  await expect(side.locator('[data-overview-node="syn-dok-vermerk"]')).toHaveCount(1);
  // A click opens the details as before.
  await dialog.locator('[data-overview-step="1"]').click();
  await expect(page.locator('.overview-entity-dialog[open]')).toBeVisible();
  await page.getByRole('button', { name: 'Zurück zur Übersicht' }).click();
  // The PNG holds the course only (no persons, no tasks).
  const exported = await page.evaluate(() => { const box = document.createElement('div'); box.innerHTML = window.eval('overviewTimelineMarkup')(window.eval('project'), { forExport: true });
    return { side: box.querySelectorAll('.overview-side').length, todo: box.textContent.includes('Offene Punkte'), steps: box.querySelectorAll('[data-overview-step]').length }; });
  expect(exported).toEqual({ side: 0, todo: false, steps: expected.length });
  await dialog.getByRole('button', { name: 'Zurück zum Canvas' }).click();

  // OSINT: direct curved lines (no detour left of the graph) and the way back is highlighted.
  await openSyntheticOsint(page);
  await page.evaluate(() => window.eval('openResearchOverview()'));
  const graph = page.locator('.research-overview-dialog .research-overview-path');
  const lines = await graph.locator('[data-overview-from]').evaluateAll(paths => paths.map(path => path.getAttribute('d')));
  expect(lines.length).toBeGreaterThan(5);
  expect(lines.every(d => /^M [\d.]+ [\d.]+ C /u.test(d) && !/ H /u.test(d))).toBe(true);
  const leaf = await page.evaluate(() => { const edges = [...document.querySelectorAll('.research-overview-path [data-overview-from]')];
    const targets = edges.map(edge => edge.dataset.overviewTo); const sources = new Set(edges.map(edge => edge.dataset.overviewFrom));
    return targets.find(id => !sources.has(id)); });
  // Nothing is faded right after opening (the start card gets focus, but not a visible one).
  await expect(graph).not.toHaveClass(/has-focus/u);
  await page.locator('.research-overview-dialog [data-overview-fit]').click();
  await graph.locator(`[data-overview-node="${leaf}"]`).hover();
  await expect(graph).toHaveClass(/has-focus/u);
  await expect(graph.locator('[data-overview-node="case-information-root"]')).toHaveClass(/is-path/u);
  expect(await graph.locator('path.is-path').count()).toBeGreaterThan(0);
  await page.locator('.research-overview-dialog header h2').hover();
  await expect(graph).not.toHaveClass(/has-focus/u);
});
