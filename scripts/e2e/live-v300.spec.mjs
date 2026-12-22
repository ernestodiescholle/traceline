// SPDX-License-Identifier: GPL-3.0-or-later
import {test,expect} from './workspace-test-fixture.mjs';
import {outline,moveSection,outlineEntry} from './live-report-helpers.mjs';
import {openSyntheticOsint} from './synthetic-osint-fixture.mjs';
import {readFile} from 'node:fs/promises';

async function open(page,count=12) {
  await openSyntheticOsint(page, data=>{
    const sample=data.modules.find(m=>m.images.length).images[0];
    data.modules=Array.from({length:count},(_,i)=>({id:'m'+i,type:'tiktok',
      values:{username:'synthetic_'+i,includeInReport:true,attributionStatus:'unresolved'},
      narrative:'Profil synthetic_'+i+' wurde gefunden.',autoText:false,images:[],attachments:[]}));
    if(count===232) {
      data.report.numberEntities=true;
      data.report.includeEvidenceAppendix=true;
      for(const i of [1,2]) data.modules[i].images=[{...sample,id:'img'+i,caption:'Beleg '+i,includeInReport:true}];
    }
    if(count===3) {
      data.modules[0].images=[{...sample,caption:'Profil synthetic_0',includeInReport:true}];
      data.report.includeEvidenceAppendix=true;
    }
    data.canvas.connections=[];
    data.canvas.positions={};
  });
  await page.locator('#liveReportButton').click();
  await expect(page.locator('[data-live-id]')).toHaveCount(count);
}
const field = (page,id='m0')=>page.locator('[data-live-id="'+id+'"] [data-format-key]');
test('input, escape, stable selection and history across four independent actions',async({page})=>{
  await open(page);
  await outline(page);
  const state=()=>page.evaluate(()=>project.modules.map(m=>[m.id,m.narrative,m.values.includeInReport]));
  const states=[await state()];
  await field(page).fill('Bearbeitung');
  await page.evaluate(()=>{
    const node=document.activeElement.firstChild;
    getSelection().setBaseAndExtent(node,1,node,5);
    reportChanged({ids:['m1'],art:'data'});
  });
  expect(await page.evaluate(()=>[getSelection().anchorOffset,getSelection().focusOffset,getSelection().toString()])).toEqual([1,5,'earb']);
  await page.keyboard.press('Escape');
  await expect(page.locator('#previewOverlay')).toBeVisible();
  states.push(await state());
  await moveSection(page,'m1','up');
  states.push(await state());
  await (await outlineEntry(page,'m2')).getByTitle('Aus Bericht entfernen').click();
  states.push(await state());
  await page.evaluate(()=>{
    const job=createReportRedactionJobs('m0','text')[0];
    reportRedactionSession={projectId:project.id,scope:'m0',proposals:[{job,suggestion:{text:'Geprüfter Text.'}}]};
    acceptReportRedaction('0');
  });
  await expect(field(page)).toHaveText('Geprüfter Text.');
  states.push(await state());
  for(const [name,indices] of [['Rückgängig',[3,2,1,0]],['Wiederholen',[1,2,3,4]]]){
    for(const i of indices){
      await page.locator('#documentActions').getByTitle(name,{exact:true}).click();
      await expect.poll(state).toEqual(states[i]);
      await page.waitForFunction(()=>!applyingHistory);
    }
  }
  await field(page).fill('Nach Verlauf');
  await page.locator('#closePreviewButton').click();
  await page.reload();
  await page.locator('[data-open-case]').click();
  await page.locator('#liveReportButton').click();
  await expect(field(page)).toHaveText('Nach Verlauf');
});

test('viewport anchor, section controls and timing with 232 cards',async({page},info)=>{
  await open(page,232);
  const nav=await outline(page);
  await page.locator('[data-live-id=m125]').evaluate(el=>el.scrollIntoView({block:'center'}));
  const top=()=>page.locator('[data-live-id=m125]').evaluate(el=>el.getBoundingClientRect().top);
  const before=await top();
  const elapsed=await nav.locator('.live-nav-row').filter({has:page.locator('[data-target=m1]')}).getByLabel('Nach unten').evaluate(b=>{
    const start=performance.now();b.click();return performance.now()-start;
  });
  await info.attach('move-ms',{body:String(elapsed),contentType:'text/plain'});
  await page.waitForTimeout(330);
  expect(Math.abs(await top()-before)).toBeLessThanOrEqual(2);
  expect(elapsed).toBeLessThanOrEqual(100);
  await expect(page.locator('[data-live-id=m1] .document-number')).toHaveText('3.');
  await expect(page.locator('[data-live-id=m1] figcaption')).toHaveText('Abbildung 2: Beleg 1');
  await expect(page.locator('#previewContent .evidence-appendix tbody tr').first()).toContainText('Beleg 2');
});

test('old and new confidence preferences and pending research in PDF',async({page})=>{
  await open(page,3);
  expect(await page.evaluate(()=>[defaultProject().report.includeConfidenceScores,normalizeReportDocument({}).includeConfidenceScores,normalizeReportDocument({includeConfidenceScores:false}).includeConfidenceScores])).toEqual([false,true,false]);
  await page.evaluate(()=>{
    const m=project.modules[0];
    syncReportGraph();
    m.values.username='newqa999';
    m.images[0].caption='Profil newqa999';
    renderModules();
  });
  const extract=async()=>{
    const download=page.waitForEvent('download');
    await page.locator('#systemPrintButton').click();
    const bytes=await readFile(await (await download).path());
    return page.evaluate(async data=>{
      const pdf=await window.loadPdfJs(),job=pdf.getDocument({data:Uint8Array.from(data)});
      try {
        const doc=await job.promise,parts=[];
        for(let i=1;i<=doc.numPages;i++)parts.push((await (await doc.getPage(i)).getTextContent()).items.map(t=>t.str).join(''));
        return parts.join('').replace(/\s/g,'');
      } finally {await job.destroy();}
    },[...bytes]);
  };
  await expect(page.locator('[data-live-id=m0] .live-review')).toHaveCount(1);
  const before=await extract();
  expect(before.match(/synthetic_0/g)?.length).toBeGreaterThanOrEqual(4);
  expect(before).not.toMatch(/newqa999|Aktionen|Änderungprüfen|MitKI/);
  await page.locator('[data-live-id=m0] .live-review').click();
  await page.locator('#liveReportTools [data-graph-accept]').click();
  expect((await extract()).match(/newqa999/g)?.length).toBeGreaterThanOrEqual(4);
});

test('matrix: fixed fields, signature, double click, badges and saved panel widths',async({page})=>{
  await page.setViewportSize({width:1920,height:1000});
  await open(page,4);
  const paper=page.locator('#previewContent');
  for(const name of ['Informationsgrundlage','Auftrag','Ergänzung zum Auftrag','Bearbeitung']){
    await paper.locator('[data-edit-label="'+name+'"]').fill('QA '+name);
  }
  await expect(paper.locator('.signature-line')).toContainText('QA Bearbeitung');
  await paper.locator('.facts dd').first().fill('QA-Nr');
  const data=await page.evaluate(()=>collectReportData());
  expect(data.assignment).toContain('QA Ergänzung zum Auftrag');
  expect(data.caseData.caseNumber).toBe('QA-Nr');
  expect(data.caseData.providedInfo).toContain('QA Informationsgrundlage');
  await paper.locator('article').first().dispatchEvent('dblclick');
  await expect(page.locator('#liveReportTools .module-badges')).toContainText('Text bearbeitet');
  const nav=await outline(page);
  await page.locator('#documentOutlineDivider').press('ArrowRight');
  await page.locator('#phraseDivider').press('ArrowLeft');
  const sizes=()=>page.evaluate(()=>['documentOutline','documentPhrases'].map(id=>document.getElementById(id).offsetWidth));
  const before=await sizes();
  await page.locator('#closePreviewButton').click();
  await page.locator('#liveReportButton').click();
  await outline(page);
  await expect(nav).toBeVisible();
  await paper.locator('article').first().dispatchEvent('dblclick');
  expect(await sizes()).toEqual(before);
});

test('one OSINT view, no old nodes even during a two-second image delay',async({page})=>{
  await openSyntheticOsint(page);
  await expect(page.getByRole('tab',{name:/^Bericht/})).toHaveCount(1);
  await page.evaluate(()=>{
    const preload=captureReportExportSnapshot;
    window.qaFrames=[];
    captureReportExportSnapshot=async (...args)=>{
      await new Promise(resolve=>setTimeout(resolve,2000));
      return preload(...args);
    };
    function frame(){
      window.qaFrames.push(document.querySelectorAll('.module-card,.report-workspace-toolbar,#reportCanvas > *').length);
      if(!window.qaDone) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
  await page.getByRole('tab',{name:'Bericht',exact:true}).click();
  await expect(page.locator('#previewContent')).toContainText('Bericht wird geladen');
  await expect(page.locator('[data-live-id]').first()).toBeVisible({timeout:10000});
  const frames=await page.evaluate(()=>{window.qaDone=true;return window.qaFrames;});
  expect(frames.length).toBeGreaterThan(1);
  expect(Math.max(...frames)).toBe(0);
  await expect(page.locator('#reportCanvas > *, .module-card,.report-workspace-toolbar')).toHaveCount(0);
});

test('floating tools stay outside the content with both panels open',async({page})=>{
  await open(page,3);
  await outline(page);
  await page.locator('#documentActions [aria-controls=documentPhrases]').click();
  const block=page.locator('[data-live-id=m0]');
  await block.locator('[data-format-key]').fill('Langer Berichtstext. '.repeat(350));
  await page.keyboard.press('Escape');
  for(const width of [1280,1440,1920,2560]){
    await page.setViewportSize({width,height:900});
    for(const long of [false,true]){
      await block.locator('.document-heading').fill(long?'Überschrift '.repeat(12):'Kurz');
      await page.keyboard.press('Escape');
      for(const top of [true,false]){
        await block.evaluate((node,top)=>{
          node.scrollIntoView({block:top?'start':'center'});
          if(top) node.parentElement.closest('.preview-scroll').scrollTop-=40;
          node.click();
        },top);
        await expect.poll(()=>block.evaluate(node=>{
          const visible=[...node.querySelectorAll('.section-handle,.section-strip')].filter(n=>n.offsetWidth);
          if(visible.length!==1) return 'controls';
          const a=visible[0].getBoundingClientRect();
          for(const el of node.querySelectorAll('.document-heading,p,img,.live-review')){
            const b=el.getBoundingClientRect();
            if(a.right>b.left && a.left<b.right && a.top<b.bottom && a.bottom>b.top) return el.tagName;
          }
          return visible[0].classList.contains('section-handle')?'compact':'full';
        })).toBe(long||!top?'compact':'full');
      }
    }
  }
});
