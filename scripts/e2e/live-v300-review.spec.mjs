// SPDX-License-Identifier: GPL-3.0-or-later
// Open changes, AI selection and navigation in the single report editor. Synthetic data only.
import { test, expect } from './workspace-test-fixture.mjs';
import { readFile } from 'node:fs/promises';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';
import { outline, outlineEntry, openSettings, openTools } from './live-report-helpers.mjs';

async function open(page, count = 4, change = () => {}) {
  await openSyntheticOsint(page, data => {
    data.modules = Array.from({ length: count }, (_, i) => ({ id: 'm' + i, type: 'tiktok',
      values: { username: 'synthetic_' + i, includeInReport: true, attributionStatus: 'unresolved' },
      narrative: `Profil synthetic_${i} wurde gefunden.`, autoText: false, images: [], attachments: [] }));
    data.canvas.connections = [];
    data.canvas.positions = {};
    change(data);
  });
  await page.locator('#liveReportButton').click();
  await expect(page.locator('[data-live-id]').first()).toBeVisible();
}
// Research moves on after the texts were confirmed.
const research = (page, ids) => page.evaluate(ids => {
  syncReportGraph();
  for (const id of ids) project.modules.find(m => m.id === id).values.username = 'neu_' + id;
  renderModules();
}, ids);
const changesButton = page => page.locator('#documentActions [data-side=changes]');
const title = page => page.locator('#liveReportTools [data-change-title]');
const step = (page, name) => page.locator('.change-steps').getByRole('button', { name });

// Counter, margin marks, outline and panel as one comparable picture.
const overview = page => page.evaluate(() => ({
  list: [...new Set(openReportChanges().map(item => item.id))],
  counter: Number(document.querySelector('[data-side=changes] .editor-count')?.textContent || 0),
  marks: [...document.querySelectorAll('#previewContent [data-live-id]')].filter(b => b.querySelector(':scope > .live-review')).map(b => b.dataset.liveId),
  outline: [...document.querySelectorAll('#documentOutline .live-nav-row')].filter(r => r.querySelector('small.is-open')).map(r => r.querySelector('[data-target]').dataset.target),
  panel: Number(document.querySelector('.change-steps strong')?.textContent.split(' von ')[1] || 0),
}));
const same = ids => ({ list: ids, counter: ids.length, marks: ids, outline: ids, panel: ids.length });

test('counter, margin marks, outline and panel show the same changes at every step', async ({ page }) => {
  await open(page);
  await outline(page);
  await research(page, ['m0', 'm2', 'm3']);
  await changesButton(page).click();
  await expect.poll(() => overview(page)).toEqual(same(['m0', 'm2', 'm3']));
  await expect(page.locator('.change-steps strong')).toHaveText('1 von 3');
  await expect(step(page, 'Vorherige')).toBeDisabled();

  await step(page, 'Nächste').click();
  await expect(page.locator('.change-steps strong')).toHaveText('2 von 3');
  await expect(page.locator('.document-current')).toHaveAttribute('data-live-id', 'm2');
  await expect(page.locator('#liveReportTools .graph-proposal-text')).toContainText('neu_m2');

  // Accepting moves on to the next open change.
  await page.locator('#liveReportTools [data-graph-accept]').click();
  await expect.poll(() => overview(page)).toEqual(same(['m0', 'm3']));
  await expect(page.locator('.document-current')).toHaveAttribute('data-live-id', 'm3');
  await expect(page.locator('[data-live-id=m2] [data-format-key]')).toContainText('neu_m2');

  // Confirming the old text does not touch a single character.
  const text = () => page.evaluate(() => project.modules.find(m => m.id === 'm3').narrative);
  const before = await text();
  await page.locator('#liveReportTools [data-graph-reject]').click();
  const confirm = page.locator('#liveReportTools [data-paragraph-reviewed]');
  if (await confirm.isVisible()) await confirm.click();
  await expect.poll(() => overview(page)).toEqual(same(['m0']));
  expect(await text()).toBe(before);

  await (await outlineEntry(page, 'm0')).getByTitle('Aus Bericht entfernen').click();
  await expect.poll(() => overview(page)).toEqual(same([]));
  await expect(page.locator('#liveReportTools')).toContainText('Keine offenen Änderungen');
});

test('a margin mark opens its own change and typing keeps the caret', async ({ page }) => {
  await open(page);
  await research(page, ['m1', 'm2']);
  await page.locator('[data-live-id=m2] > .live-review').click();
  await expect(page.locator('.change-steps strong')).toHaveText('2 von 2');
  await page.locator('#liveReportTools').getByText('Selbst schreiben').click();
  const field = page.locator('[data-live-id=m2] [data-format-key]');
  await expect(field).toBeFocused();
  await page.keyboard.type(' Ergänzt.');
  await expect(field).toHaveText('Profil synthetic_2 wurde gefunden. Ergänzt.');
  await expect(field).toBeFocused();
  await expect(changesButton(page)).toContainText('2');
});

async function pdf(page) {
  const download = page.waitForEvent('download');
  await page.locator('#systemPrintButton').click();
  const bytes = await readFile(await (await download).path());
  return page.evaluate(async data => {
    const job = (await window.loadPdfJs()).getDocument({ data: Uint8Array.from(data) });
    try {
      const doc = await job.promise, pages = [];
      for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items.map(t => t.str).join('').replace(/\s/g, ''));
      return pages;
    } finally { await job.destroy(); }
  }, [...bytes]);
}

test('editor controls never reach the PDF and open changes keep every page break', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await open(page, 14, data => { for (const m of data.modules) m.narrative = `Bestätigter Text ${m.id}. `.repeat(18).trim(); });
  await page.evaluate(() => syncReportGraph());
  const before = await pdf(page);
  expect(before.length).toBeGreaterThan(1);
  await research(page, ['m0', 'm5', 'm9']);
  await expect(page.locator('.live-review')).toHaveCount(3);
  await page.locator('[data-live-id=m5] [data-format-key]').click();
  const after = await pdf(page);
  expect(after).toEqual(before);
  expect(after.join('')).not.toMatch(/Prüfen|Aktionen|MitKI|Mehr▾|neu_m/);
});

test('an entity without text is a placeholder, a counted change and an error, but not in the PDF', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await open(page, 3, data => { data.modules[1].narrative = ''; });
  const field = page.locator('[data-live-id=m1] [data-format-key]');
  await expect(field).toHaveAttribute('data-empty', /^Noch kein bestätigter Text\..*Dieser Abschnitt wird nicht gedruckt\.$/);
  expect(await page.evaluate(() => openReportChanges().map(item => [item.id, item.missing]))).toEqual([['m1', true]]);
  await expect(changesButton(page)).toContainText('1');
  // The review rules are unchanged: a missing text is a hint, and the count names what is left out.
  const checks = await page.evaluate(() => buildReportReview());
  expect(checks.find(check => check.code === 'missing-narrative')).toMatchObject({ level: 'warning', moduleIds: ['m1'] });
  expect(checks.at(-1).message).toBe('2 Recherchebaustein(e) werden ausgegeben, 1 ohne Berichtstext nicht (auch deren Bilder)');
  await expect(page.locator('#documentActions').getByRole('button', { name: /Exportprüfung/ })).toContainText('Hinweis');
  const printed = (await pdf(page)).join('');
  expect(printed).toContain('Profilsynthetic_2');
  expect(printed).not.toMatch(/synthetic_1|KeinbestätigterText|Nochkein/);
});

test('content changes above the view keep the reading position', async ({ page }) => {
  await open(page, 30);
  await outline(page);
  await (await outlineEntry(page, 'm2')).getByTitle('Aus Bericht entfernen').waitFor();
  const block = page.locator('[data-live-id=m15]');
  await block.evaluate(node => node.scrollIntoView({ block: 'center' }));
  const top = () => block.evaluate(node => node.getBoundingClientRect().top);
  for (const included of [false, true]) {
    const before = await top();
    await page.evaluate(included => {
      setReportIncluded(project.modules.find(m => m.id === 'm3'), included);
      reportChanged({ ids: ['m3'], art: 'data' });
    }, included);
    await expect(page.locator('[data-live-id=m3]')).toHaveCount(included ? 1 : 0);
    await page.waitForTimeout(330);
    expect(Math.abs(await top() - before)).toBeLessThanOrEqual(2);
  }
});

test('the document keeps 600 pixels and never scrolls sideways', async ({ page }) => {
  await open(page);
  await outline(page);
  await changesButton(page).click();
  for (const width of [1280, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => {
      const view = document.querySelector('#previewOverlay .preview-scroll'), bar = document.querySelector('.preview-toolbar');
      return [document.documentElement.scrollWidth <= innerWidth, view.scrollWidth <= view.clientWidth, bar.scrollWidth <= bar.clientWidth,
        document.querySelector('#previewContent').getBoundingClientRect().width >= 600,
        [...document.querySelectorAll('#documentOutline [data-outline-filter], #documentOutline .live-nav-row')].every(n => n.scrollWidth <= n.clientWidth + 1)];
    }), { message: String(width) }).toEqual([true, true, true, true, true]);
  }
});

test('Escape steps back through menu, field and panel, never out of the document', async ({ page }) => {
  await open(page);
  await page.locator('#documentActions').getByRole('button', { name: 'Einstellungen ▾' }).click();
  await expect(page.locator('.editor-menu-list')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.editor-menu-list')).toBeHidden();
  await openSettings(page, 'Exporteinstellungen');
  await expect(page.locator('#documentPhrases')).toBeVisible();
  const field = page.locator('[data-live-id=m1] [data-format-key]');
  await field.click();
  await page.keyboard.press('Escape');
  await expect(field).not.toBeFocused();
  await expect(page.locator('#documentPhrases')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#documentPhrases')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#previewOverlay')).toBeVisible();
});

test('outline: actions only on the selected entry, keyboard order and fixed parts', async ({ page }) => {
  await open(page);
  const nav = await outline(page);
  await outlineEntry(page, 'm1');
  await expect(nav.locator('.live-nav-actions:visible')).toHaveCount(1);
  await page.locator('[data-live-id=m3]').hover();
  await expect(page.locator('.document-current')).toHaveAttribute('data-live-id', 'm1');
  const order = () => page.evaluate(() => [...document.querySelectorAll('#previewContent [data-live-id]')].map(n => n.dataset.liveId).join());
  await nav.locator('[data-target=m1]').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect.poll(order).toBe('m0,m2,m1,m3');
  await expect(nav.locator('[data-target=m1]')).toBeFocused();
  await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(order).toBe('m0,m1,m2,m3');
  await expect(nav.locator('.is-fixed')).toHaveCount(2);
  await expect(nav.locator('.is-fixed [data-order-move]')).toHaveCount(0);
});

test('the export check returns with its filter after a jump into the document', async ({ page }) => {
  await open(page);
  await research(page, ['m2']);
  const show = page.locator('#documentActions').getByRole('button', { name: /Exportprüfung/ });
  await show.click();
  const filters = page.locator('#previewReview .review-filters button');
  await filters.last().click();
  const chosen = await filters.last().textContent();
  await page.locator('#previewReview').locator('[data-open-report-paragraph],[data-open-report-details]').locator('visible=true').first().click();
  await expect(page.locator('.live-check')).toBeHidden();
  await expect(show).toContainText('‹ Zurück zur Exportprüfung');
  await show.click();
  await expect(filters.filter({ hasText: chosen })).toHaveAttribute('aria-pressed', 'true');
});

test('three chosen sections give exactly three proposals and change nothing else', async ({ page }) => {
  const requests = [];
  page.on('request', request => requests.push(new URL(request.url()).origin));
  await page.addInitScript(() => {
    localStorage.setItem('osint-berichtsbaukasten.text-generation.v1', 'localLlm');
    window.qaCalls = 0;
  });
  await open(page, 5);
  // Only the model answer is synthetic; selection, jobs and review run unchanged.
  await page.evaluate(() => {
    reportLlmUnavailableReason = () => '';
    refreshLocalLlmStatus = async () => {};
    generateReportRedactionProposal = async job => { window.qaCalls++; return { text: 'Redigiert: ' + job.original.text, heading: job.original.heading, reviewIssues: [] }; };
  });
  const state = () => page.evaluate(() => project.modules.map(m => [m.id, m.values.includeInReport, m.narrative]));
  const before = await state();
  await page.locator('#documentActions').getByText('KI-Redaktion').click();
  const side = page.locator('#liveReportTools');
  const start = side.locator('[data-start-redaction]');
  await expect(start).toHaveText('Vorschläge für gesamten Bericht erstellen');
  await side.getByText('Ausgewählte Abschnitte').click();
  await expect(start).toBeDisabled();
  for (const id of ['m0', 'm2', 'm4']) await side.locator(`[data-job][value="module:${id}"]`).check();
  await expect(start).toHaveText('Vorschläge für 3 Abschnitte erstellen');
  await side.locator('[data-redaction-instruction]').fill('Sachlich formulieren.');
  await start.click();
  await expect(title(page)).toBeVisible();
  expect(await page.evaluate(() => window.qaCalls)).toBe(3);
  expect(await page.evaluate(() => reportRedactionSession.proposals.map(p => p.job.key))).toEqual(['m0', 'm2', 'm4']);
  expect(await state()).toEqual(before);
  await expect(page.locator('.change-steps strong')).toHaveText('1 von 3');
  expect(new Set(requests).size).toBe(1);
});

test('section tools open from the margin button and close with Escape', async ({ page }) => {
  await open(page);
  const block = page.locator('[data-live-id=m1]');
  await block.locator('[data-format-key]').click();
  await page.keyboard.type('X');
  await expect(block.locator('.section-handle')).toBeVisible();
  await expect(block.locator('.section-strip')).toBeHidden();
  await openTools(block);
  await expect(block.locator('.section-strip')).toBeVisible();
  await block.getByText('Mehr ▾').click();
  await expect(block.locator('.section-menu')).toBeVisible();
});

test('the export check scrolls only its list, title and filter stay free of it', async ({ page }) => {
  await open(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  const show = page.locator('#documentActions').getByRole('button', { name: /Exportprüfung/ });
  await show.click();
  const review = page.locator('#previewReview'), list = review.locator('ul');
  // Enough entries to scroll, whatever the case itself reports.
  await list.evaluate(node => { while (node.children.length < 25) node.append(node.children[0].cloneNode(true)); });
  await list.evaluate(node => { node.scrollTop = 333; });
  const state = await review.evaluate(node => {
    const box = n => n.getBoundingClientRect(), ul = node.querySelector('ul');
    const title = node.querySelector('.report-review-heading'), filter = node.querySelector('.review-filters');
    const dialog = node.closest('dialog');
    return { scrolled: ul.scrollTop, outer: [node.scrollHeight - node.clientHeight, dialog.scrollHeight - dialog.clientHeight],
      titleEnd: box(title).bottom, filterStart: box(filter).top, filterEnd: box(filter).bottom, listStart: box(ul).top,
      listEnd: box(ul).bottom, back: box([...dialog.querySelectorAll('button')].at(-1)).top,
      hit: title.contains(document.elementFromPoint(box(title).left + 20, box(title).top + box(title).height / 2)) };
  });
  expect(state.scrolled).toBeGreaterThan(300);
  expect(Math.max(...state.outer)).toBeLessThanOrEqual(1);
  expect(state.filterStart).toBeGreaterThanOrEqual(state.titleEnd - 1);
  expect(state.listStart).toBeGreaterThanOrEqual(state.filterEnd - 1);
  expect(state.back).toBeGreaterThanOrEqual(state.listEnd);
  expect(state.hit).toBe(true);
});
