// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import {test,expect} from './workspace-test-fixture.mjs';

async function seed(page){
 await page.goto('/');await page.waitForFunction(()=>!document.body.inert);
 await page.evaluate(()=>{
  const modules=['a','hidden','b','c'].map((id,i)=>({id,type:i===0?'custom':'document',values:{title:`Beleg ${id}`,reportHeading:`Kapitel ${id}`,includeInReport:id!=='hidden',derivedFromId:i?'a':'case-information-root'},autoText:false,narrative:`Manuell geprüfter Text ${id}.`,images:[],attachments:[]}));
  window.eval(`project=normalizeProject(${JSON.stringify({id:'qa-report-order',version:6,case:{caseNumber:'QA-18',author:'QA Bearbeitung'},modules,canvas:{coordinateVersion:2,positions:Object.fromEntries(modules.map((m,i)=>[m.id,{x:i*600,y:0}])),connections:[{id:'extra',sourceId:'a',targetId:'b',relationType:'linked'}]}})});showWorkarea();setWorkView('canvas');renderCanvas();`);
 });
}

test('canonical report arrows, filtered drag/drop, persistence and export order preserve manual text and geometry',async({page})=>{
 // Since the split report view (v199) the list is taller than its pane at 1000 px; the test driver
 // would scroll the drop target into view mid-drag and grab another card. A taller window keeps both visible.
 await page.setViewportSize({width:1440,height:1300});
 await seed(page);
 const before=await page.evaluate(()=>window.eval('JSON.stringify(project.canvas.positions)'));
 await page.evaluate(()=>window.eval("setWorkView('report');reportListFilter='included';renderModules();"));
 const ids=()=>page.locator('.module-card').evaluateAll(cards=>cards.map(c=>c.dataset.moduleId));
 await page.locator('[data-module-id="c"] [data-move="up"]').click();
 expect(await ids()).toEqual(['a','c','b']);
 await page.locator('[data-module-id="a"] .drag-handle').dragTo(page.locator('[data-module-id="b"]'),{targetPosition:{x:70,y:120}});
 expect(await ids()).not.toEqual(['a','c','b']);
 const order=await ids();
 const result=await page.evaluate(()=>window.eval(`({order:reportIncludedModules().map(m=>m.id), geometry:JSON.stringify(project.canvas.positions),texts:project.modules.map(m=>[m.id,m.narrative,m.values.reportHeading])})`));
 expect(result.order).toEqual(order);expect(result.geometry).toBe(before);
 for(const [id,text,heading] of result.texts){expect(text).toBe(`Manuell geprüfter Text ${id}.`);expect(heading).toBe(`Kapitel ${id}`);}
 await page.evaluate(()=>window.eval('projectIsDetached=false;saveDraft()'));
 await page.reload();await page.locator('[data-open-case]').click();
 expect(await page.evaluate(()=>window.eval('reportIncludedModules().map(m=>m.id)'))).toEqual(order);
 await page.evaluate(()=>window.printProject());
 const text=await page.locator('#previewContent').textContent();
 const positions=order.map(id=>text.indexOf(`Manuell geprüfter Text ${id}.`));
 expect(positions.every((p,i)=>p>=0&&(!i||p>positions[i-1]))).toBe(true);
});

test('edge context menu, color themes and unlink do not recreate nodes or delete entities',async({page})=>{
 await seed(page);
 expect(await page.evaluate(()=>window.eval('project.canvas.connections[0].color'))).toBe('standard');
 expect(await page.evaluate(()=>window.eval('project.modules[2].values.edgeColor'))).toBe('standard');
 await page.evaluate(()=>window.nodeReferences=[...document.querySelectorAll('[data-graph-node]')]);
 await page.locator('[data-edge-key="extra:extra"] .graph-edge-hitbox').evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:400,clientY:250})));
 await expect(page.locator('#canvasContextMenu')).toBeVisible();
 await page.locator('#canvasContextMenu [data-edge-color]').selectOption('red');
 await expect(page.locator('#graphEdges [data-edge-key="extra:extra"]')).toHaveAttribute('data-edge-color-key','red');
 await expect(page.locator('#graphEdgeOverlay [data-edge-key="extra:extra"]')).toHaveAttribute('data-edge-color-key','red');
 for(const theme of ['light','dark']){
  await page.evaluate(t=>{window.applyTheme(t);document.body.classList.add('canvas-fullscreen');},theme);
  const color=await page.locator('[data-edge-key="extra:extra"] .graph-edge').evaluate(el=>getComputedStyle(el).stroke);
  expect(color).toBe(theme==='light'?'rgb(173, 69, 69)':'rgb(233, 152, 152)');
 }
 expect(await page.evaluate(()=>window.nodeReferences.every(n=>n.isConnected))).toBe(true);
 await page.evaluate(()=>document.body.classList.remove('canvas-fullscreen'));
 await page.locator('[data-edge-key="extra:extra"] .graph-edge-hitbox').evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:400,clientY:250})));
 await page.locator('#canvasContextMenu [data-edge-action="edit"]').click();
 await expect(page.locator('#inspector [data-edge-color="extra"]')).toHaveValue('red');
 await page.locator('[data-edge-key="extra:extra"] .graph-edge-hitbox').evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:400,clientY:250})));
 await page.locator('#canvasContextMenu [data-edge-action="remove"]').click();
 expect(await page.evaluate(()=>window.eval('project.modules.length'))).toBe(4);
 expect(await page.evaluate(()=>window.eval('project.canvas.connections.length'))).toBe(0);
 await page.locator('[data-edge-key="primary:b"] .graph-edge').dispatchEvent('dblclick');
 // Arrow colour and label live under "Pfeildarstellung" (no report effect).
 await page.locator('#inspector [data-primary-relation] .arrow-appearance > summary').click();
 await expect(page.locator('#inspector [data-edge-color="primary"]')).toBeVisible();
 await page.locator('#inspector [data-edge-color="primary"]').selectOption('green');
 await page.evaluate(()=>window.eval('projectIsDetached=false;saveDraft()'));
 await page.reload();await page.locator('[data-open-case]').click();
 expect(await page.evaluate(()=>window.eval('project.modules.find(m=>m.id==="b").values.edgeColor'))).toBe('green');
});

test('custom fields fit narrow panel; attachment carousel loads bounded original TXT/RTF safely without node rebuild',async({page})=>{
 await seed(page);
 await page.evaluate(()=>window.openModuleDetails('a','data'));
 const heading=page.locator('.custom-fields-heading');
 await heading.evaluate(el=>el.style.width='220px');
 expect(await heading.evaluate(el=>{const p=el.getBoundingClientRect(),b=el.querySelector('button').getBoundingClientRect();return b.right<=p.right+1&&el.scrollWidth<=el.clientWidth+1;})).toBe(true);
 await page.locator('#closeInspectorPanelButton').click();
 await page.evaluate(()=>{
  window.eval("project.canvas.connections=[];project.modules.forEach(m=>m.values.derivedFromId='');");
  const m=window.eval('project.modules[2]');
  m.images=[1,2].map(i=>({id:`img-${i}`,name:`Bild ${i}`,type:'image/png',source:'assets/qa.png'}));
  m.attachments=[{id:'txt',name:'test.txt',type:'text/plain',dataUrl:'data:text/plain;base64,'+btoa(unescape(encodeURIComponent('Original TXT ä <script>kein Script</script>')))},{id:'rtf',name:'test.rtf',type:'application/rtf',dataUrl:'data:application/rtf;base64,'+btoa('{\\rtf1 Sicher {\\object unsichtbar}\\par Ende}')}];
  window.renderCanvas();window.eval('focusCanvasNode("b",{fitTarget:true})');window.nodeReferences=[...document.querySelectorAll('[data-graph-node]')];
 });
 const node=page.locator('[data-graph-node="b"]'),nav=node.locator('.graph-evidence-nav');
 await expect(nav).toContainText('1 / 4');
 await node.locator('[data-evidence-step="1"]').click();await expect(nav).toContainText('2 / 4');
 await node.locator('[data-evidence-step="1"]').click();await expect(nav).toContainText('3 / 4');
 await node.locator('[data-toggle-document-preview]').click();
 await expect(node.locator('pre')).toHaveText('Original TXT ä <script>kein Script</script>');
 await expect(node.locator('.graph-evidence-preview script')).toHaveCount(0);
 await node.locator('[data-evidence-step="1"]').click();await expect(nav).toContainText('4 / 4');
 await node.locator('[data-toggle-document-preview]').click();await expect(node.locator('pre')).toHaveText('Sicher \nEnde');
 expect(await page.evaluate(()=>window.nodeReferences.every(n=>n.isConnected))).toBe(true);
 await expect(page.locator('[data-graph-node="c"] .graph-evidence-nav')).toHaveCount(0);
});

test('PDF signature stays with short or final long conclusion, selectable text and clean renderer lifecycle',async({page})=>{
 await page.goto('/');await page.waitForFunction(()=>!document.body.inert);
 const result=await page.evaluate(async()=>{
  const results=[];
  for(const long of [false,true])for(const appendix of [false,true])for(const logo of [false,true]){
   const paper=document.createElement('article');
   paper.innerHTML=`${logo?'<img width="120" src="assets/qa.png">':''}<section class="report-section"><h2>Synthetischer Bericht</h2><p>${'Bekannte Prüfaussage. '.repeat(250)}</p></section><section class="report-conclusion"><h2>Abschluss</h2><p>${long?'Dieser Abschluss wird ausführlich beschrieben. '.repeat(250):'Dieser Abschluss ist kurz.'} Abschließende Prüfmarke.</p></section><div class="signature-block">QA Unterschrift</div>${appendix?'<section class="evidence-appendix"><h2>Anlagen- und Belegverzeichnis</h2><p>Keine Belege</p></section>':''}`;
   const blob=await ReportPdf.create(paper,window.eval('REPORT_LAYOUT'));const pdfjs=await loadPdfJs(),loading=pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer())});
   try{const pdf=await loading.promise,pages=[];for(let n=1;n<=pdf.numPages;n++)pages.push((await(await pdf.getPage(n)).getTextContent()).items.map(i=>i.str).join(' '));
    const signature=pages.findIndex(p=>p.includes('QA Unterschrift'));
    results.push({long,appendix,logo,signature,ending:pages.findIndex(p=>p.includes('Abschließende Prüfmarke.')),known:pages.join(' ').includes('Bekannte Prüfaussage.')});
   }finally{await loading.destroy();}
  }return results;
 });
 for(const variant of result){expect(variant.signature,JSON.stringify(variant)).toBeGreaterThanOrEqual(0);expect(variant.signature,JSON.stringify(variant)).toBe(variant.ending);expect(variant.known).toBe(true);}
 await expect(page.locator('.report-vector-stage')).toHaveCount(0);
});

test('typing data at 50 and 200 nodes retains input, other nodes and media; blur/reload persists edits',async({page})=>{
 await seed(page);
 for(const count of [50,200]){
  await page.evaluate(count=>{
   window.eval(`project.modules=Array.from({length:${count}},(_,i)=>({id:'typing-'+i,type:'instagram',values:{username:'synthetic_'+i},autoText:false,narrative:'Manueller Text bleibt erhalten.',images:[],attachments:[]}));project=normalizeProject(project);renderCanvas();openModuleDetails('typing-1','data');`);
   window.typingNodes=[...document.querySelectorAll('[data-graph-node]')];
  },count);
  const input=page.locator('#inspector [data-field="username"]');
  await input.fill('neu_');await input.pressSequentially('schnell_getippt',{delay:15});
  await expect(page.locator('[data-graph-node="typing-1"] .graph-node-heading')).toContainText('neu_schnell_getippt');
  expect(await page.evaluate(()=>window.typingNodes.every(n=>n.isConnected))).toBe(true);
  await expect(input).toBeFocused();
  expect(await page.evaluate(()=>window.eval('project.modules[1].narrative'))).toBe('Manueller Text bleibt erhalten.');
  await input.blur();
 }
 await page.evaluate(()=>window.eval('projectIsDetached=false;saveDraft()'));
 await page.reload();await page.locator('[data-open-case]').click();
 expect(await page.evaluate(()=>window.eval('project.modules[1].values.username'))).toBe('neu_schnell_getippt');
});
