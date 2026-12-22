import {sectionTool,outline,moveSection} from './live-report-helpers.mjs';
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';

async function openReport(page, mode) {
  await page.setViewportSize({width:1600,height:1100});
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(mode => {
    const doc = mode === 'documentationReport';
    const ids = doc ? ['a','b','c'] : ['a','hidden','b','c'];
    project = normalizeProject({
      id:'order-qa', mode, version:6, case:{caseNumber:'ORD-01',author:'QA'},
      modules:ids.map(id => ({
        id, type:doc ? 'docCard' : 'custom', autoText:false, narrative:'Text zu ' + id + '.',
        values:{title:'Eintrag ' + id, reportHeading:'Eintrag ' + id, includeInReport:id !== 'hidden',
          derivedFromId:id === 'a' ? '' : 'a', cardNote:'Notiz ' + id},
        images:[], attachments:[]
      })),
      canvas:{coordinateVersion:2, positions:{"case-information-root":{x:-212,y:-21}, ...Object.fromEntries(ids.map((id,i)=>[id,{x:200+i*600,y:100}]))},connections:[]}
    });
    if (doc) {
      const outline = InvestigationReport.buildOutline(project);
      for (const entry of outline.entries) {
        project.investigation.paragraphs[entry.card.id] = InvestigationReport.acceptedRecord(entry, 'Text zu ' + entry.card.id + '.');
      }
    }
    projectIsDetached = false;
    showWorkarea();
    setWorkView('report');
  },mode);
}

for (const mode of ['osint','documentationReport']) {
  test(mode + ' · Gliederung verschieben, neu öffnen und zurücksetzen', async ({page}) => {
    await openReport(page, mode);
    const nav = mode==='osint'?await outline(page):page.locator('#reportNavigation');
    const order = () => nav.locator('[data-section-target]:not([data-section-target=""])').evaluateAll(nodes => nodes.map(n => n.dataset.sectionTarget));
    const exported = () => page.evaluate(() => isDocumentationCase()
      ? InvestigationReport.plainText(project,project.investigation)
      : collectReportData().reportParagraphs.map(entry => entry.text).join(' '));
    const geometry = () => page.evaluate(() => JSON.stringify([project.canvas, project.modules.map(m => [m.id,m.values.derivedFromId]).sort()]));
    const before = await geometry();
    const text = await exported();
    expect(await order()).toEqual(['a','b','c']);
    await nav.locator('[data-section-target="a"]').dragTo(nav.locator('[data-section-target="b"]'),{targetPosition:{x:12,y:4}});
    await expect(nav.locator('.report-order-reset')).toHaveCount(0);
    await nav.locator('[data-section-target="b"]').dragTo(nav.locator('[data-section-target="a"]'),{targetPosition:{x:12,y:4}});
    await expect.poll(order).toEqual(['b','a','c']);
    await expect(nav.locator('.report-order-hint')).toContainText('Ausgangspunkt');
    await expect(nav.locator('[data-section-target="b"]')).toHaveText(/^1\./);
    if (mode === 'osint') await nav.locator('.report-order-row').last().locator('[data-section-target]').click();
    await nav.locator('.report-order-row').last().locator('[data-order-move="up"]').press('Enter');
    expect(await order()).toEqual(['b','c','a']);
    expect(await exported()).toMatch(/Text zu b[\s\S]*Text zu c[\s\S]*Text zu a/);
    expect(await geometry()).toEqual(before);
    await page.evaluate(() => saveDraft());
    await page.reload();
    await page.locator('[data-open-case="order-qa"]').click();
    await page.locator('[data-work-view="report"]').click();
    if (mode==='osint') await outline(page);
    expect(await order()).toEqual(['b','c','a']);
    expect(await exported()).toMatch(/Text zu b[\s\S]*Text zu c[\s\S]*Text zu a/);
    if (mode === 'osint') {
      await nav.locator('[data-outline-filter=all]').click();
      await expect(nav.locator('.report-order-hint')).toContainText('Ausgangspunkt (Absatz 3)');
      await nav.locator('[data-outline-filter=excluded]').click();
      await expect(nav.locator('.report-order-hint')).toHaveCount(0);
      await nav.locator('[data-outline-filter=included]').click();
    }
    await page.setViewportSize({width:780,height:920});
    if(mode==='osint') { await expect(nav).toBeHidden(); await outline(page); } else await page.locator('.report-order-toggle').click();
    await nav.locator('.report-order-reset').click();
    await expect(nav.locator('.report-order-reset')).toHaveCount(0);
    expect(await order()).toEqual(['a','b','c']);
    expect(await exported()).toEqual(text);
    expect(await geometry()).toEqual(before);
  });
}

for (const mode of ['osint','documentationReport']) {
  test(mode + ' · Spalten anpassen und Karte im Canvas zentrieren', async ({page},info) => {
    await openReport(page,mode);
    const live=mode==='osint';
    if(live) { await outline(page); await sectionTool(page,'c','Canvas-Ausschnitt'); }
    const left = page.locator(live?'#documentOutlineDivider':'#outlineDivider'), right = page.locator(live?'#phraseDivider':'#contextDivider');
    const width = selector => page.locator(live?({'#reportContext':'#documentPhrases','#reportNavigation':'#documentOutline','#reportCanvas > .investigation-report':'#previewContent'}[selector]||selector):selector).evaluate(node => node.clientWidth);
    const drag = async (target,dx) => {
      const box = await target.boundingBox();
      const x = box.x + box.width/2, y = box.y + box.height/2;
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+dx,y,{steps:5});
      await page.mouse.up();
    };
    await page.setViewportSize({width:2560,height:1440});
    await expect(left).toBeVisible();
    await expect(right).toBeVisible();
    await expect.poll(()=>width('#reportContext')).toBeGreaterThan(650);
    const start = await width('#reportContext');
    await drag(right,-200);
    await expect.poll(()=>width('#reportContext')).toBeGreaterThan(start+180);
    const initial = await width('#reportNavigation');
    await left.press('ArrowRight');
    await expect.poll(()=>width('#reportNavigation')).toBe(initial+16);
    for(const theme of ['light','dark','system']) {
      await page.evaluate(theme=>applyTheme(theme),theme);
      await page.screenshot({path:info.outputPath('report-'+theme+'.png')});
    }
    await drag(left,1600);
    expect(await width('#reportCanvas > .investigation-report')).toBeGreaterThanOrEqual(589);
    await left.dblclick();
    await expect.poll(()=>width('#reportNavigation')).toBe(initial);
    await drag(right,900);
    expect(await width('#reportContext')).toBeGreaterThanOrEqual(338);
    await right.press('Enter');
    await page.setViewportSize({width:780,height:900});
    await expect(left).toBeHidden();
    await expect(right).toBeHidden();
    await page.setViewportSize({width:1600,height:1050});
    await expect(right).toBeVisible();
    if(mode==='osint') {
      await sectionTool(page,'c','Details öffnen');
      await expect(page.locator('#liveReportTools')).toBeVisible();
      await expect(page.locator('#inspector')).toBeVisible();
      await expect(page.locator('#reportContext')).toBeHidden();
      await sectionTool(page,'c','Im Canvas zeigen');
      await expect(page.locator('#previewOverlay')).toBeHidden();
    } else {
      const card = page.locator('[data-investigation-card="c"]');
      await card.locator('[data-investigation-open] summary').click();
      await card.locator('[data-investigation-canvas]').click();
    }
    await expect(page.locator('body')).toHaveClass(/work-canvas-view/);
    await expect(page.locator('[data-graph-node="c"].selected')).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>selectedModuleId)).toBe('c');
    await expect.poll(()=>page.evaluate(()=>{
      const view=document.querySelector('#graphViewport').getBoundingClientRect();
      const node=document.querySelector('[data-graph-node="c"]').getBoundingClientRect();
      return Math.hypot((node.left+node.right-view.left-view.right)/2,(node.top+node.bottom-view.top-view.bottom)/2);
    })).toBeLessThan(12);
  });
}
