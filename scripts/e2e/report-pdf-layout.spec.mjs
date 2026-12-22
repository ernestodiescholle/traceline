// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { test, expect } from './workspace-test-fixture.mjs';
import { openSyntheticOsint } from './synthetic-osint-fixture.mjs';

test('vector PDF paginates oversized text, captions and table rows without loss or source mutation',async({page})=>{
  await page.goto('/');await page.waitForFunction(()=>!document.body.inert);
  const result=await page.evaluate(async()=>{
    const paper=document.createElement('article');
    const text=Array.from({length:180},(_,i)=>`Sachverhalt-${i} wird unverändert dokumentiert.`).join(' ');
    const caption=Array.from({length:180},(_,i)=>`Bildbeschreibung-${i}`).join(' ');
    const hash='abcdef0123456789'.repeat(200);
    paper.innerHTML=`<section class="report-section"><h2>Langer synthetischer Test</h2><p>${text}</p><figure class="evidence-figure"><img src="assets/qa.png"><figcaption>Abbildung 1: ${caption}</figcaption><p class="source-line">Quelle: https://example.org/test<br>Abruf: 03.09.2026, 08:31 Uhr</p></figure></section><section class="evidence-appendix"><h2>Anlagen</h2><table><thead><tr><th>Nr.</th><th>Beleg</th><th>Zuordnung</th><th>Dateiangaben</th><th>SHA-256</th></tr></thead><tbody><tr><td>1</td><td>Prüfbeleg</td><td>Person</td><td>image/png</td><td class="hash-cell">${hash}</td></tr></tbody></table></section>`;
    const original=paper.innerHTML,blob=await window.ReportPdf.create(paper,window.eval('REPORT_LAYOUT'));
    const pdfjs=await window.loadPdfJs(),loading=pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer())});
    try {const pdf=await loading.promise;let output='',bounds=true;for(let n=1;n<=pdf.numPages;n++){const p=await pdf.getPage(n),content=await p.getTextContent();for(const item of content.items){output+=item.str; if(item.str)bounds&&=item.transform[5]>=24 && item.transform[5]<=800;}}return {output:output.replace(/\s+/g,''),text:text.replace(/\s+/g,''),caption:caption.replace(/\s+/g,''),pages:pdf.numPages,bounds,unchanged:paper.innerHTML===original};} finally{await loading.destroy();}
  });
  expect(result.unchanged).toBe(true);expect(result.bounds).toBe(true);expect(result.pages).toBeGreaterThan(3);
  // Page footers/header repetitions interrupt long blocks; each numbered clause must survive once.
  for(let i=0;i<180;i++) {
    expect(result.output).toContain(`Sachverhalt-${i}wirdunverändertdokumentiert.`);
    expect(result.output).toContain(`Bildbeschreibung-${i}`);
  }
  expect(result.output).toContain('Quelle:https://example.org/test');expect(result.output).toContain('Abruf:03.09.2026,08:31Uhr');
  await expect(page.locator('.report-vector-stage')).toHaveCount(0);
});

test('signature stays with the last lines of a long paragraph without a conclusion', async ({page}) => {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  const endings = await page.evaluate(async () => {
    const pdfjs = await window.loadPdfJs(), result = [];
    for (const lines of [87, 90, 93, 96]) {
      const paper = document.createElement('article');
      paper.innerHTML = `<section class="report-section"><article class="module-report"><p>${'Testzeile<br>'.repeat(lines)}VorletzteZeile<br>LetzteZeile</p></article></section>
        <div class="signature-block"><div class="signature-line">Testsignatur</div></div>`;
      const blob = await window.ReportPdf.create(paper, window.eval('REPORT_LAYOUT'));
      const loading = pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer())});
      try {
        const pdf = await loading.promise;
        const content = await (await pdf.getPage(pdf.numPages)).getTextContent();
        result.push(content.items.map(item => item.str).join('').replace(/\s+/gu,''));
      } finally { await loading.destroy(); }
    }
    return result;
  });
  for (const text of endings) expect(text).toContain('VorletzteZeileLetzteZeileTestsignatur');
});

// Restored with the synthetic fixtures (scripts/e2e/synthetic-*-fixture.mjs).
test('vector PDF uses preview columns, fonts, figure alignment and full report contents', async ({page},info) => {
  await page.goto('/');
  await openSyntheticOsint(page, null, { logo: true });
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  await page.locator('#printButton').click();
  await expect(page.locator('#previewContent [data-live-id]').first()).toBeVisible();
  const result = await page.evaluate(async () => {
    await document.fonts.ready;
    const paper=document.querySelector('#previewContent'), box=paper.getBoundingClientRect();
    // One anchor per rendered line: a label that wraps (for example
    // "Referenznummer / Vorgangsnummer:") becomes one PDF text item per line.
    const textLines=element=>{const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);let node;while((node=walker.nextNode())){if(!node.textContent.trim())continue;const size=parseFloat(getComputedStyle(element).fontSize)*.75;const whole=document.createRange();whole.selectNodeContents(node);const rects=whole.getClientRects();if(rects.length<2)return [{text:node.textContent.trim(),x:(rects[0].x-box.x)*.75,size}];const lines=[];const source=node.textContent;for(const match of source.matchAll(/\S+/gu)){const range=document.createRange();range.setStart(node,match.index);range.setEnd(node,match.index+match[0].length);const r=range.getBoundingClientRect();const line=lines.find(item=>Math.abs(item.top-r.top)<2);if(line)line.words.push(match[0]);else lines.push({top:r.top,x:(r.x-box.x)*.75,words:[match[0]]});}return lines.map(line=>({text:line.words.join(' '),x:line.x,size}));}return [];};
    const anchors=[...paper.querySelectorAll('.report-meta-grid span,.facts dt,.facts dd,.report-main-title')].flatMap(textLines);
    const figure=paper.querySelector('figure');
    const alignment=['img','figcaption','.source-line'].map(selector=>figure.querySelector(selector).getBoundingClientRect().x);
    const expected=[...paper.querySelectorAll('h1,h2,h3,p,figcaption,td')].map(node=>node.textContent.replace(/\s+/g,''));
    const blob=await window.ReportPdf.create(paper,window.eval('REPORT_LAYOUT'));
    const pdfjs=await window.loadPdfJs(),loading=pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer())});
    const pdf=await loading.promise, all=[], first=[], imageSizes=[];
    try {
      for(let n=1;n<=pdf.numPages;n++) {
        const p=await pdf.getPage(n),text=await p.getTextContent();
        for(const item of text.items) if(item.str){all.push(item.str);if(n===1)first.push({text:item.str,x:item.transform[4],size:Math.abs(item.transform[3])});}
        const ops=await p.getOperatorList();imageSizes.push(ops.fnArray.filter(op=>op===pdfjs.OPS.paintImageXObject||op===pdfjs.OPS.paintInlineImageXObject).length);
      }
      return {anchors,first,alignment,expected,text:all.join('').replace(/\s+/g,''),pages:pdf.numPages,images:imageSizes.reduce((a,b)=>a+b,0)};
    } finally {await loading.destroy();}
  });
  const unused=[...result.first];
  for(const anchor of result.anchors) {
    // Names/department also occur in the letterhead; use the nearest matching
    // position, then require sub-point agreement for every expected grid cell.
    const match=unused.filter(item=>item.text===anchor.text).sort((a,b)=>Math.abs(a.x-anchor.x)-Math.abs(b.x-anchor.x))[0];
    const index=unused.indexOf(match);
    const encoded=index<0?null:unused.splice(index,1)[0];
    expect(encoded,anchor.text).toBeTruthy();
    expect(Math.abs(encoded.x-anchor.x),anchor.text).toBeLessThan(.5);
    expect(Math.abs(encoded.size-anchor.size),anchor.text).toBeLessThan(.1);
  }
  expect(Math.max(...result.alignment)-Math.min(...result.alignment)).toBeLessThan(1);
  for(const text of result.expected) expect(result.text).toContain(text);
  expect(result.images).toBe(11); // Ten evidence images and the optional profile logo.
  expect(result.pages).toBeGreaterThan(2);
  await expect(page.locator('.report-vector-stage')).toHaveCount(0);
  // First-page crop of the actual preview, not an independently styled fixture.
  const paper=await page.locator('#previewContent').boundingBox();
  await page.screenshot({path:info.outputPath('preview-first-page.png'),clip:{x:paper.x,y:paper.y,width:paper.width,height:Math.min(850,1000-paper.y)}});
});


test('OSINT sample keeps the signature with evidence and reviews the accepted edge grades', async ({page}) => {
  await page.goto('/');
  // A used text that is stronger than its documented grade ("probable").
  await openSyntheticOsint(page, data => {
    data.modules.find(m => m.id === 'syn-facebook').narrative = 'Das Facebook-Profil ist eindeutig derselben Person zuzuordnen.';
    // Without a conclusion the signature has to stay with the last figure.
    data.report.conclusion = { text: '', provider: 'manual' };
  });
  await expect(page.locator('#caseWorkarea')).toBeVisible({timeout:30000});
  const result = await page.evaluate(() => {
    const cache = syncReportGraph();
    const selected = project.modules.filter(m => m.values.includeInReport !== false);
    const original = buildReportReview().filter(i => i.level === 'error').map(i => i.code);
    for (const m of selected) {
      requestReportGraphProposal(m);
      const proposal = ReportWorkspace.acceptGraphProposal(project.report.graph.sections[m.id], cache.plans.get(m.id).inputFingerprint);
      setReportModuleText(m, proposal.text, proposal.provider, {operation:'graphProposal'});
    }
    setWorkView('report');
    const data = collectReportData();
    return { original, errors:buildReportReview().filter(i => i.level === 'error').map(i => i.code),
      texts:data.reportParagraphs.map(p => p.text), author:data.caseData.author };
  });
  expect(result.original).toContain('assessment-overstatement');
  expect(result.errors).toEqual([]);
  expect(result.texts).toHaveLength(10);
  expect(result.texts.find(t => t.includes('TikTok')).match(/@/g)).toHaveLength(1);
  // Switching to the report above already opened the document.
  await expect(page.locator('#previewContent [data-live-id]').first()).toBeVisible();
  const pages = await page.evaluate(async () => {
    const blob = await window.ReportPdf.create(document.querySelector('#previewContent'),window.eval('REPORT_LAYOUT'));
    const pdfjs = await window.loadPdfJs(), loading = pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer())});
    try {
      const pdf = await loading.promise, pages = [];
      for (let i=1; i<=pdf.numPages; i++) {
        const content = await (await pdf.getPage(i)).getTextContent();
        pages.push(content.items.map(item => item.str).join('').replace(/\s+/gu,''));
      }
      return pages;
    } finally { await loading.destroy(); }
  });
  const signed = pages.filter(text => text.includes(result.author.replace(/\s+/gu,'')));
  expect(signed.length).toBeGreaterThan(1);
  expect(signed.at(-1)).toContain('Abbildung');
});
