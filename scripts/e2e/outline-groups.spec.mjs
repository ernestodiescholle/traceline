// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';
import { outline, moveSection } from './live-report-helpers.mjs';

// Two chapters, the first with a sub-chapter, around the existing entities.
async function open(page) {
  await openSyntheticOsint(page);
  await page.evaluate(() => {
    const block = (id, kind, heading) => ({ id, type:'freeText', autoText:false, narrative:'', images:[], attachments:[],
      values:{ documentOnly:true, documentKind:kind, includeInReport:true, text:'', heading, reportHeading:heading } });
    const cards = project.modules.filter(m => m.values.includeInReport !== false);
    const rest = project.modules.filter(m => !cards.includes(m));
    const [first, second, third, ...others] = cards;
    project.modules = [first,block('k1','chapter','Kapitel A'),second,block('u1','sub','Unterkapitel'),third,
      block('k2','chapter','Kapitel B'),...others,...rest];
    window.qaOrder = { first:first.id, second:second.id, third:third.id, other:others[0].id };
  });
  await page.locator('#liveReportButton').click();
  await outline(page);
  return page.evaluate(() => window.qaOrder);
}
const rowOf = (page, id) => page.locator(`#documentOutline .live-nav-row:has([data-target="${id}"])`);

test('each chapter and everything below it share one colour and one bar', async ({ page }) => {
  const id = await open(page);
  // The section before the first chapter has a colour of its own.
  await expect(rowOf(page,id.first)).toHaveAttribute('data-group','1');
  for (const key of ['k1',id.second,'u1',id.third]) await expect(rowOf(page,key)).toHaveAttribute('data-group','2');
  for (const key of ['k2',id.other]) await expect(rowOf(page,key)).toHaveAttribute('data-group','3');
  await expect(rowOf(page,'intro')).not.toHaveAttribute('data-group',/./);
  await expect(rowOf(page,'conclusion')).not.toHaveAttribute('data-group',/./);
  const bar = key => rowOf(page,key).evaluate(row => {
    const style = getComputedStyle(row,'::before'), box = row.getBoundingClientRect();
    return { color:style.backgroundColor, width:style.width, top:box.top, bottom:box.bottom, left:box.left };
  });
  const [chapter, entry, sub, last, next] = await Promise.all(['k1',id.second,'u1',id.third,'k2'].map(bar));
  expect(new Set([chapter,entry,sub,last].map(b => b.color)).size).toBe(1);
  expect(next.color).not.toBe(chapter.color);
  // No gap within a chapter, a visible one before the next.
  expect(Math.abs(entry.top-chapter.bottom)).toBeLessThan(1);
  expect(Math.abs(sub.top-entry.bottom)).toBeLessThan(1);
  expect(next.top-last.bottom).toBeGreaterThan(5);
  // The place in the hierarchy is also visible without colour.
  const text = key => rowOf(page,key).locator('[data-target]').evaluate(n => n.getBoundingClientRect().left);
  expect(await text(id.second)).toBeGreaterThan(await text('k1'));
  expect(await text(id.third)).toBeGreaterThan(await text(id.second));
});

test('entries below a chapter hang on lines that end at the last entry of their level', async ({ page }) => {
  const id = await open(page);
  // The first entry, then the sub-chapter as the last of its level, then its only entry.
  const lines = key => rowOf(page,key).locator('.live-nav-line').evaluateAll(list => list.map(line =>
    [line.style.getPropertyValue('--depth'),line.classList.contains('is-entry'),line.classList.contains('is-last')].join()));
  expect(await lines('k1')).toEqual([]);
  expect(await lines(id.second)).toEqual(['1,true,false']);
  expect(await lines('u1')).toEqual(['1,true,true']);
  expect(await lines(id.third)).toEqual(['2,true,true']);
  // Lines of neighbouring rows meet and stay left of the titles.
  const place = (key, selector) => rowOf(page,key).locator(selector).first().evaluate(node => {
    const box = node.getBoundingClientRect();
    return { left:box.left, top:box.top, bottom:box.bottom, text:box.left + parseFloat(getComputedStyle(node).paddingLeft) };
  });
  const [upper, lower, title] = await Promise.all([place(id.second,'.live-nav-line'),place('u1','.live-nav-line'),place('u1','[data-target]')]);
  expect(Math.abs(lower.top-upper.bottom)).toBeLessThan(1);
  expect(Math.abs(lower.left-upper.left)).toBeLessThan(1);
  expect(title.text).toBeGreaterThan(lower.left + 12);
});

test('a moved section takes the colour of its new chapter', async ({ page }) => {
  const id = await open(page);
  await expect(rowOf(page,id.second)).toHaveAttribute('data-group','2');
  await moveSection(page,id.second,'up');
  await expect(rowOf(page,id.first)).toHaveAttribute('data-group','1');
  await expect(rowOf(page,id.second)).toHaveAttribute('data-group','2');
  for (const key of ['k1',id.third]) await expect(rowOf(page,key)).toHaveAttribute('data-group','3');
});

test('without chapters each section has its own colour and keeps it in every filter', async ({ page }) => {
  await openSyntheticOsint(page);
  const [first, excluded] = await page.evaluate(() => {
    const cards = project.modules.filter(m => m.values.includeInReport !== false);
    cards[1].values.includeInReport = false;
    project.modules.splice(project.modules.indexOf(cards[0])+1,0,{ id:'p1', type:'freeText', autoText:false, narrative:'', images:[], attachments:[],
      values:{ documentOnly:true, documentKind:'plain', includeInReport:true, text:'Freier Absatz zum Abschnitt darüber.' } });
    return [cards[0].id,cards[1].id];
  });
  await page.locator('#liveReportButton').click();
  await outline(page);
  const colours = () => page.locator('#documentOutline .live-nav-row.report-order-row').evaluateAll(rows =>
    Object.fromEntries(rows.map(row => [row.querySelector('[data-target]').dataset.target,
      row.dataset.group ? getComputedStyle(row,'::before').backgroundColor : ''])));
  const before = await colours();
  expect(before.p1).toBe(before[first]);
  const own = Object.entries(before).filter(([id]) => id !== 'p1').map(([,colour]) => colour);
  expect(own.length).toBeGreaterThan(2);
  expect(own.every(Boolean)).toBe(true);
  for (let i = 1; i < own.length; i++) expect(own[i]).not.toBe(own[i-1]);
  // Cards outside the report stay plain and do not shift the colours of the others.
  await page.locator('#documentOutline .editor-segments button').filter({hasText:'Alle'}).click();
  const all = await colours();
  expect(all[excluded]).toBe('');
  expect(all).toMatchObject(before);
});

test('every outline row is exactly as high as its text at any width', async ({ page }) => {
  await open(page);
  await page.locator('#documentOutline').evaluate(el => { el.style.maxWidth = 'none'; });
  for (let width = 190; width <= 310; width += 6) {
    const wrong = await page.locator('#documentOutline').evaluate((el,width) => {
      el.style.width = width + 'px';
      return [...el.querySelectorAll('.live-nav-row > [data-target]')].filter(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const style = getComputedStyle(node), line = parseFloat(style.lineHeight);
        const lines = new Set([...range.getClientRects()].map(box => Math.round(box.top))).size;
        const wanted = lines * line + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + 2 * parseFloat(style.borderTopWidth);
        return Math.abs(node.getBoundingClientRect().height - wanted) > 3;
      }).map(node => width + ': ' + node.textContent);
    },width);
    expect(wrong).toEqual([]);
  }
});
