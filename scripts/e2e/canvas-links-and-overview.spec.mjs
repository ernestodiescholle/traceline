// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { openPart } from './live-report-helpers.mjs';
import { test, expect } from './workspace-test-fixture.mjs';

async function seed(page) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 600;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0,0,1200,600); ctx.fillStyle = '#123456'; ctx.font = '40px sans-serif'; ctx.fillText('SYNTHETISCHER BELEG 14.09.2026',50,120);
    const dataUrl = canvas.toDataURL('image/png');
    const make = (id,type,values) => ({ id,type,values:{attributionStatus:'probable',includeInReport:true,...values},autoText:false,narrative:'Die Käuferin berichtete von einem möglichen Betrug. Der Kauf erfolgte am 14.09.2026 für 635 Euro.',images:[],attachments:[] });
    const modules = [make('p','person',{name:'QA Person',birthDate:'1985-11-07',address:'Teststraße 12, Beispielstadt',alias:'QA-Alias',number:'+49 000 123',email:'qa@example.org',occupation:'Testberuf',pinnedFindIds:['post','doc']}),make('post','contentEntry',{title:'Synthetischer Beitrag',url:'https://example.org/eins',derivedFromId:'p',relationType:'derived',relationBasis:['other']}),make('doc','document',{title:'Synthetischer Beleg',derivedFromId:'post'})];
    modules[1].images = [1,2].map(n=>({id:`image-${n}`,name:`beleg-${n}.png`,caption:`Bildbeschreibung ${n}`,type:'image/png',dataUrl}));
    modules[1].attachments = [{id:'text-1',name:'notiz.txt',type:'text/plain',previewKind:'text',textPreview:'Synthetischer Dokumentinhalt',dataUrl:'data:text/plain;base64,'+btoa('Synthetischer Dokumentinhalt')}];
    window.eval(`project=normalizeProject(${JSON.stringify({id:'canvas-synthetic',version:6,case:{caseNumber:'QA-CANVAS',providedInfo:'Ausschließlich künstlicher Test',author:'QA Bearbeitung'},modules,canvas:{coordinateVersion:2,positions:{p:{x:0,y:0},post:{x:900,y:0},doc:{x:1800,y:0}},connections:[{id:'edge-1',sourceId:'p',targetId:'post',relationType:'linked',includeInReport:false}],groups:[{id:'group',title:'Testgruppe',color:'#315e94',x:-30,y:-30,width:500,height:700,members:['p']}]}})});workView='canvas';showWorkarea();resetHistory();renderCanvas();focusCanvasNode('post',{fitTarget:true});`);
  });
}

test('editable relation criteria and multi-URL migration survive save and reload without altering manual text or assessment', async ({page}) => {
  await seed(page);
  await page.evaluate(()=>window.openModuleDetails('post','relation'));
  for (const text of ['gleicher Beschreibungstext','identische Portfolioaufnahme']) {
    await openPart(page,'relation');
    await page.locator('[data-add-custom-basis]').click();
    await page.locator('[data-custom-basis]').last().fill(text);
  }
  await page.locator('[data-remove-custom-basis="0"]').click();
  await expect(page.locator('[data-custom-basis-enabled="0"]')).toBeChecked();
  await page.locator('[data-custom-basis-enabled="0"]').uncheck();
  expect(await page.evaluate(()=>window.eval('reportFactFromModule(project.modules[1]).customRelationBasis'))).toEqual([]);
  const snapshot = await page.evaluate(()=>window.eval('JSON.stringify(project.modules[1])'));
  expect(JSON.parse(snapshot).values.customRelationBasis).toEqual(['identische Portfolioaufnahme']);
  expect(JSON.parse(snapshot).values.attributionStatus).toBe('probable');
  expect(JSON.parse(snapshot).narrative).toBe('Die Käuferin berichtete von einem möglichen Betrug. Der Kauf erfolgte am 14.09.2026 für 635 Euro.');
  await page.evaluate(()=>window.openModuleDetails('post','data'));
  await expect(page.locator('[data-content-url]')).toHaveCount(1);
  await page.locator('[data-add-content-link]').click();
  await page.locator('[data-content-url]').last().fill('https://example.org/zwei');
  await page.locator('[data-content-label]').last().fill('Antwort');
  await page.evaluate(()=>window.eval('projectIsDetached=false'));
  expect(await page.evaluate(()=>window.saveDraft())).toBe(true);
  await page.reload();
  await page.locator('[data-open-case]').click();
  await expect(page.locator('#caseWorkarea')).toBeVisible();
  const restored = await page.evaluate(()=>window.eval('project.modules.find(m=>m.id==="post")'));
  expect(restored.values.links).toEqual([{url:'https://example.org/eins',label:''},{url:'https://example.org/zwei',label:'Antwort'}]);
  expect(restored.values.customRelationBasis).toEqual(['identische Portfolioaufnahme']);
  expect(restored.values.customRelationBasisEnabled).toEqual([false]);
  expect(restored.narrative).toBe(JSON.parse(snapshot).narrative);
  await page.evaluate(()=>window.openModuleDetails('post','relation'));
  await expect(page.locator('[data-custom-basis-enabled="0"]')).not.toBeChecked();
  await page.locator('[data-custom-basis-enabled="0"]').check();
  expect(await page.evaluate(()=>window.eval('reportFactFromModule(project.modules[1]).customRelationBasis'))).toEqual(['identische Portfolioaufnahme']);
});

test('entity details open HTTP links only on demand', async ({ page }) => {
  await page.addInitScript(() => {
    window.openedLinks = [];
    window.open = (...args) => window.openedLinks.push(args);
  });
  await seed(page);
  await page.locator('[data-graph-node="post"]').dblclick();
  const links = page.locator('[data-content-url]');
  const openButton = url => page.getByRole('button', { name: `Im Browser öffnen: ${url}`, exact: true });
  const opened = () => page.evaluate(() => window.openedLinks);
  const browserCall = url => [url, '_blank', 'noopener,noreferrer'];

  await expect(openButton('https://example.org/eins')).toBeVisible();
  await page.locator('[data-add-content-link]').click();
  const secondUrl = 'http://example.test/bericht?q=a%26b#fund';
  await links.last().fill(secondUrl);
  expect(await opened()).toEqual([]);
  await links.last().dblclick();
  await openButton('https://example.org/eins').press('Enter');
  expect(await opened()).toEqual([browserCall(secondUrl), browserCall('https://example.org/eins')]);

  for (const invalid of ['javascript:alert(1)', 'file:///tmp/test', 'https://name:secret@example.test/']) {
    await links.last().fill(invalid);
    await links.last().dblclick();
  }
  await expect(page.getByRole('button', { name: /^Im Browser öffnen:/u })).toHaveCount(1);
  expect(await opened()).toHaveLength(2);

  const note = page.locator('#internalNotesInput');
  const noteUrl = 'https://example.test/artikel_(Beispiel)?s=2';
  const noteText = `Prüfen: (https://example.test/erstes), dann „${noteUrl}“. Eintrag.`;
  await note.fill(noteText);
  await expect(openButton(noteUrl)).toBeVisible();
  expect(await opened()).toHaveLength(2);
  for (const word of ['Eintrag', 'Beispiel']) {
    await note.evaluate((control, target) => {
      const start = control.value.indexOf(target);
      control.setSelectionRange(start, start + target.length);
      control.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    }, word);
  }
  expect(await opened()).toHaveLength(3);
  expect((await opened()).at(-1)).toEqual(browserCall(noteUrl));
  await expect(note).toHaveValue(noteText);

  await page.evaluate(() => {
    project.modules[2].type = 'custom';
    openModuleDetails('doc', 'data');
  });
  const customUrl = 'https://example.test/eigenes?x=3';
  await page.locator('#addCustomFieldButton').click();
  await page.locator('[data-custom-field-value]').fill(customUrl);
  await expect(openButton(customUrl)).toBeVisible();
  await page.setViewportSize({ width: 760, height: 900 });
  for (const theme of ['light', 'dark', 'system']) {
    await page.evaluate(value => applyTheme(value), theme);
    await expect(openButton(customUrl)).toBeVisible();
    expect(await openButton(customUrl).evaluate(button => {
      const bounds = button.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth;
    })).toBe(true);
  }
  await openButton(customUrl).click();
  expect((await opened()).at(-1)).toEqual(browserCall(customUrl));
});

test('documentation note and block links use the desktop browser command', async ({ page }) => {
  await page.addInitScript(() => {
    window.openedLinks = [];
    window.__TAURI__ = { core: { invoke: async (command, args) => {
      if (command === 'desktop_storage_generation') return '';
      if (command === 'load_case_projects') return [];
      if (command === 'load_profiles') return '{"profiles":[]}';
      if (command === 'open_checklist_url') window.openedLinks.push(args.url);
      return null;
    } } };
  });
  await seed(page);
  await expect(page.getByRole('heading', { name: 'Ablage geschützt' })).toHaveCount(0);
  await page.evaluate(() => {
    const card = project.modules[2];
    project.mode = 'documentationReport';
    card.type = 'docCard';
    card.values.cardNote = 'Sichtung';
    openModuleDetails(card.id, 'data');
  });

  const note = page.locator('[data-doc-note]');
  const url = 'https://example.test/zweiter_fund';
  const blockUrl = 'https://example.test/weiterer-block';
  await note.fill(`https://example.test/erster_fund\n${url}`);
  const openButton = address => page.getByRole('button', { name: `Im Browser öffnen: ${address}`, exact: true });
  await expect(openButton(url)).toBeVisible();
  const opened = () => page.evaluate(() => window.openedLinks);
  expect(await opened()).toEqual([]);
  await note.scrollIntoViewIfNeeded();
  const point = await note.evaluate(control => {
    const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const start = walker.currentNode.data.indexOf('zweiter');
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, start);
      range.setEnd(walker.currentNode, start + 'zweiter'.length);
      const { x, y, width, height } = range.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    }
    return null;
  });
  expect(point).not.toBeNull();
  await page.mouse.dblclick(point.x, point.y);
  expect(await opened()).toEqual([url]);

  await page.locator('[data-block-add]').click();
  await page.locator('[data-block-field="cardNote"]').fill(`Beleg ansehen (${blockUrl}).`);
  await openButton(blockUrl).click();
  expect(await opened()).toEqual([url, blockUrl]);
});

test('custom criteria: legacy enabled, proposal toggles, used text protected, extra report opt-in, invalid flags rejected', async({page},info)=>{
  await seed(page);
  await page.evaluate(()=>window.eval("project.modules[1].autoText=true;project.modules[1].values.customRelationBasis=['Gemeinsame Adresse'];"));
  await page.evaluate(()=>window.openModuleDetails('post','relation'));
  const used = await page.evaluate(()=>project.modules[1].narrative);
  await expect(page.locator('[data-custom-basis-enabled="0"]')).toBeChecked();
  await page.locator('[data-custom-basis-enabled="0"]').uncheck();
  expect(await page.evaluate(()=>window.eval('project.modules[1].narrative'))).not.toContain('Gemeinsame Adresse');
  await page.locator('[data-custom-basis-enabled="0"]').check();
  expect(await page.evaluate(()=>project.report.graph.sections.post.proposal.text)).toContain('gemeinsame Adresse');
  expect(await page.evaluate(()=>project.modules[1].narrative)).toBe(used);
  expect(await page.evaluate(()=>window.eval('project.modules[1].values.attributionStatus'))).toBe('probable');
  for(const theme of ['light','dark','system']) {
    await page.evaluate(theme=>window.applyTheme(theme),theme);
    await page.locator('[data-custom-basis-list]').screenshot({path:info.outputPath(`criteria-${theme}.png`)});
  }
  await page.evaluate(()=>window.eval("selectedExtraConnectionId='edge-1';renderInspector();"));
  const extra=page.locator('[data-custom-basis-list="extra"]');
  await openPart(page,'relation');
  await page.locator('.extra-relation-box [data-add-custom-basis]').click();
  await extra.locator('[data-custom-basis]').fill('Zusätzlicher Abgleich');
  expect(await page.evaluate(()=>window.eval('project.modules[1].narrative'))).not.toContain('Zusätzlicher Abgleich');
  await page.locator('#extraConnectionReportCheckbox').check();
  expect(await page.evaluate(()=>project.report.graph.sections.post.proposal.text)).toContain('Zusätzlicher Abgleich');
  expect(await page.evaluate(()=>project.modules[1].narrative)).toBe(used);
  await extra.locator('[data-custom-basis-enabled]').uncheck();
  expect(await page.evaluate(()=>window.eval('project.modules[1].narrative'))).not.toContain('Zusätzlicher Abgleich');
  expect(await page.evaluate(()=>project.report.graph.sections.post.proposal.text)).not.toContain('Zusätzlicher Abgleich');
  const errors=await page.evaluate(()=>[null,['false'],[true,true]].map(flags=>{
    const copy=window.eval('structuredClone(project)');
    copy.modules[1].values.customRelationBasisEnabled=flags;
    try{window.validatePersistedProject(copy);return false;}catch{return true;}
  }));
  expect(errors).toEqual([false,true,true]);
});

test('every image and document is reachable via evidence; preview loads original image', async ({page}) => {
  await seed(page); await page.evaluate(()=>window.openModuleDetails('post','evidence'));
  await expect(page.locator('[data-view-evidence]')).toHaveCount(4); // document icon and name both open it
  for (const id of ['image-1','image-2','text-1']) {
    await page.locator(`[data-view-evidence="${id}"]`).first().click();
    await expect(page.locator('#mediaPreviewOverlay')).toBeVisible();
    if (id.startsWith('image')) expect(await page.locator('#mediaPreviewContent img').evaluate(async img=>{await img.decode();return img.naturalWidth;})).toBe(1200);
    else await expect(page.locator('#mediaPreviewContent')).toContainText('Synthetischer Dokumentinhalt');
    await page.locator('#closeMediaPreviewButton').click();
  }
});

test('one clone engine for duplicate/copy, internal edges only, fresh assets, undo and text-paste protection', async ({page}) => {
  await seed(page);
  await page.evaluate(()=>window.eval(`selectedCanvasNodeIds=new Set(['p','post']);selectedModuleId='post';renderCanvas();document.activeElement.blur();`));
  await page.keyboard.press('Control+d');
  let copies = await page.evaluate(()=>window.eval('project.modules.slice(3)'));
  expect(copies).toHaveLength(2); expect(copies[1].values.derivedFromId).toBe(copies[0].id);
  expect(copies[1].images[0].id).not.toBe('image-1');
  expect(await page.evaluate(()=>window.eval('project.canvas.groups[0].members'))).toEqual(['p']);
  await page.evaluate(()=>window.undoProject());
  expect(await page.evaluate(()=>window.eval('project.modules.length'))).toBe(3);
  await page.evaluate(()=>window.eval(`selectedCanvasNodeIds=new Set(['p','post']);selectedModuleId='post';document.activeElement.blur();`));
  const clipboardText = await page.evaluate(()=>{
    const data = new DataTransfer();
    const event = new ClipboardEvent('copy',{clipboardData:data,cancelable:true});
    window.dispatchEvent(event);
    // Firefox creates a distinct transfer object on synthetic ClipboardEvents.
    window.qaClipboard = event.clipboardData;
    return event.clipboardData.getData('text/plain');
  });
  expect(clipboardText).toBe('');
  expect(await page.evaluate(()=>window.qaClipboard.getData('application/x-osint-canvas'))).toMatch(/^osint-canvas:/);
  for (let n=0;n<2;n++) await page.evaluate(()=>{
    const event=new ClipboardEvent('paste',{clipboardData:new DataTransfer(),cancelable:true});
    for(const type of window.qaClipboard.types) event.clipboardData.setData(type,window.qaClipboard.getData(type));
    window.dispatchEvent(event);
  });
  expect(await page.evaluate(()=>window.eval('project.modules.length'))).toBe(7);
  const delta = await page.evaluate(()=>window.eval('project.canvas.positions[project.modules[5].id].x-project.canvas.positions[project.modules[3].id].x'));
  expect(delta).toBe(42);
  await page.evaluate(()=>window.openModuleDetails('post','data'));
  await page.locator('[data-content-url]').first().focus();
  await page.keyboard.press('Control+d');
  const prevent = await page.locator('[data-content-url]').first().evaluate(input=>{const event=new ClipboardEvent('paste',{clipboardData:window.qaClipboard,bubbles:true,cancelable:true});input.dispatchEvent(event);return event.defaultPrevented;});
  expect(prevent).toBe(false);
  expect(await page.evaluate(()=>window.eval('project.modules.length'))).toBe(7);
});

test('image clipboard wins over internal copy; plain text is ignored; select-all and Escape clear DOM selection',async({page})=>{
  await seed(page);
  await page.evaluate(()=>window.eval(`selectedCanvasNodeIds=new Set(['post']);selectedModuleId='post';document.activeElement.blur();`));
  await page.evaluate(()=>{const event=new ClipboardEvent('copy',{clipboardData:new DataTransfer(),cancelable:true});window.dispatchEvent(event);window.qaClipboard=event.clipboardData;});
  await page.evaluate(async()=>{
    const url=window.eval('project.modules[1].images[0].dataUrl');
    const bytes=await(await fetch(url)).arrayBuffer();
    const event=new ClipboardEvent('paste',{clipboardData:window.qaClipboard,cancelable:true});
    event.clipboardData.items.add(new File([bytes],'clipboard.png',{type:'image/png'}));
    window.dispatchEvent(event);
  });
  await expect.poll(()=>page.evaluate(()=>window.eval('project.modules.length'))).toBe(4);
  expect(await page.evaluate(()=>window.eval('project.modules[3].type'))).toBe('evidence');
  await page.evaluate(()=>{const data=new DataTransfer();data.setData('text/plain','Kein Knoten');window.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,cancelable:true}));});
  expect(await page.evaluate(()=>window.eval('project.modules.length'))).toBe(4);
  await page.keyboard.press('Control+a');
  expect(await page.evaluate(()=>window.eval('selectedCanvasNodeIds.size'))).toBe(4);
  expect(await page.evaluate(()=>String(window.getSelection()))).toBe('');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(()=>window.eval('selectedCanvasNodeIds.size'))).toBe(0);
});

test('text selection keeps native copy; selected entity uses custom MIME and no plain token', async ({ page }) => {
  await seed(page);
  const result = await page.evaluate(() => {
    const selected = document.createElement('span');
    selected.textContent = 'Synthetischer Berichtstext';
    document.querySelector('#caseWorkarea').append(selected);
    const range = document.createRange(); range.selectNodeContents(selected);
    window.getSelection().removeAllRanges(); window.getSelection().addRange(range);
    const textEvent = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
    window.dispatchEvent(textEvent);
    window.getSelection().removeAllRanges(); selected.remove();
    const canvasEvent = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
    window.dispatchEvent(canvasEvent);
    return { nativeTextCopy: !textEvent.defaultPrevented, textPlain: textEvent.clipboardData.getData('text/plain'),
      canvasCopy: canvasEvent.defaultPrevented, canvasPlain: canvasEvent.clipboardData.getData('text/plain'),
      canvasCustom: canvasEvent.clipboardData.getData('application/x-osint-canvas') };
  });
  expect(result.nativeTextCopy).toBe(true);
  expect(result.textPlain).toBe(''); // Synthetic events have no browser-default copy payload.
  expect(result.canvasCopy).toBe(true);
  expect(result.canvasPlain).toBe('');
  expect(result.canvasCustom).toMatch(/^osint-canvas:/);
  await page.evaluate(() => window.openModuleDetails('post', 'data'));
  const detail = await page.evaluate(() => {
    const input = document.querySelector('#inspector input:not([type="checkbox"])');
    input.focus(); input.select();
    const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
    input.dispatchEvent(event);
    return { prevented: event.defaultPrevented, plain: event.clipboardData.getData('text/plain') };
  });
  expect(detail).toEqual({ prevented: false, plain: '' });
});

for (const [width,height] of [[1280,720],[1366,768],[1920,1080],[2560,1440]]) test(`person alignment ${width}x${height}`,async({page},info)=>{
  await page.setViewportSize({width,height}); await seed(page);
  for(const theme of ['light','dark','system']) {
    await page.evaluate(theme=>window.applyTheme(theme),theme);
    await page.locator('#canvasOverviewSelect').selectOption('people');
    await expect(page.locator('[data-overview-person] option:checked')).toHaveText('QA Person');
    await expect(page.locator('.person-overview-root')).toContainText('Teststraße 12');
    await expect(page.locator('.person-overview-root')).toContainText('QA-Alias');
    const geometry=await page.evaluate(()=>{const root=document.querySelector('.person-overview-root').getBoundingClientRect(),branches=document.querySelector('.person-overview-branches').getBoundingClientRect(),modal=document.querySelector('.research-overview-dialog').getBoundingClientRect();return {delta:Math.abs(root.x+root.width/2-branches.x-branches.width/2),right:modal.right,bottom:modal.bottom};});
    expect(geometry.delta).toBeLessThan(2);expect(geometry.right).toBeLessThanOrEqual(width);expect(geometry.bottom).toBeLessThanOrEqual(height);
    await page.screenshot({path:info.outputPath(`person-${width}-${theme}.png`)});
    if(theme==='light') {const download=page.waitForEvent('download');await page.locator('[data-overview-export]').click();await(await download).saveAs(info.outputPath(`person-${width}.png`));}
    await page.locator('[data-overview-close]').click();
  }
});

test('PDF contains searchable text, all figures and complete source captions; repeated exports stable',async({page},info)=>{
  await seed(page);
  const before=await page.evaluate(()=>window.eval('JSON.stringify(project)'));
  const summaries=[];
  for(let i=0;i<2;i++) {
    const download = page.waitForEvent('download');
    const result=await page.evaluate(async()=>{
      const snapshot=await window.captureReportExportSnapshot(), paper=document.createElement('article');
      window.renderPrintReport(snapshot.reportData,snapshot.logo,paper);
      const blob=await window.ReportPdf.create(paper,window.eval('REPORT_LAYOUT'));
      const bytes=new Uint8Array(await blob.arrayBuffer()),pdfjs=await window.loadPdfJs(),loading=pdfjs.getDocument({data:bytes.slice()});
      const pdf=await loading.promise;let text='',images=0;
      try {for(let i=1;i<=pdf.numPages;i++){const page=await pdf.getPage(i);text+=(await page.getTextContent()).items.map(item=>item.str).join(' ')+'\n';const ops=await page.getOperatorList();images+=ops.fnArray.filter(op=>op===pdfjs.OPS.paintImageXObject||op===pdfjs.OPS.paintInlineImageXObject).length;}}finally{await loading.destroy();}
      window.downloadBlob(blob,'canvas-report.pdf');return {text,images};
    });
    summaries.push(result);
    await (await download).saveAs(info.outputPath(`canvas-report-${i}.pdf`));
    expect(result.text).toContain('Die Käuferin berichtete von einem möglichen Betrug.');
    expect(result.text).toContain('14.09.2026');expect(result.text).toContain('635 Euro');
    expect(result.images).toBe(2);expect(result.text).toContain('Abbildung 1: Bildbeschreibung 1');expect(result.text).toContain('Abbildung 2: Bildbeschreibung 2');
    await info.attach(`pdf-text-${i}`,{body:result.text,contentType:'text/plain'});
  }
  expect(summaries[0]).toEqual(summaries[1]);
  expect(await page.evaluate(()=>window.eval('JSON.stringify(project)'))).toBe(before);
});

for (const extra of [false,true]) test(`real pointer double-click preserves edge target and opens relation; extra=${extra}`,async({page})=>{
  await seed(page);
  await page.evaluate(extra=>window.eval(`project.canvas.positions['case-information-root']={x:-700,y:0};project.canvas.groups=[];project.modules=project.modules.slice(0,2);${extra?"project.modules[1].values.derivedFromId=''":"project.canvas.connections=[]"};renderCanvas();fitCanvasToView('auto');`),extra);
  const selector = extra ? '[data-extra-edge-select="edge-1"].graph-edge-hitbox' : '[data-edge-select="post"].graph-edge-hitbox';
  const edge = page.locator(selector);
  await expect(edge).toBeAttached();
  const point = await edge.evaluate(path=>{
    window.qaEdge=path;
    for(const fraction of [.3,.7,.2,.8]) {
      const p=path.getPointAtLength(path.getTotalLength()*fraction), q=new DOMPoint(p.x,p.y).matrixTransform(path.getScreenCTM());
      if(document.elementFromPoint(q.x,q.y)===path) return {x:q.x,y:q.y};
    }
    throw new Error('No unobscured hit target');
  });
  await page.mouse.dblclick(point.x,point.y,{delay:100});
  expect(await edge.evaluate(path=>path===window.qaEdge)).toBe(true);
  expect(await page.evaluate(()=>window.eval('inspectorTab'))).toBe('relation');
  await openPart(page,'relation');
  await expect(page.locator('[data-add-custom-basis]')).toBeVisible();
  expect(await page.evaluate(extra=>window.eval(extra?'selectedExtraConnectionId':'selectedEdgeTargetId'),extra)).toBe(extra?'edge-1':'post');
  if(extra) {
    await page.evaluate(()=>window.eval("project.canvas.connections[0].targetId='p';project.canvas.connections[0].sourceId='post';renderCanvasEdges();"));
    await expect(page.locator('#graphEdges [data-edge-key="extra:edge-1"]')).toHaveAttribute('data-edge-target','p');
    await expect(page.locator('#graphEdgeOverlay [data-edge-key="extra:edge-1"]')).toHaveAttribute('data-edge-target','p');
    expect(await edge.evaluate(path=>path===window.qaEdge)).toBe(true);
  }
});

test('migration keeps positions, assets, text and legacy URL; malformed new fields are rejected',async({page})=>{
  await seed(page);
  const result=await page.evaluate(()=>{
    const original=window.eval('JSON.parse(JSON.stringify(project))');
    delete original.modules[1].values.links;delete original.modules[1].values.researchOverviewVisibility;delete original.modules[1].values.customRelationBasis;
    const migrated=window.normalizeProject(original);
    const errors=[];
    for(const [key,value] of [['links',[{url:42}]],['customRelationBasis',{}],['reportTextProvenance',{manualSourceText:12}]]) {
      const invalid=structuredClone(original);invalid.modules[1].values[key]=value;
      try{window.validatePersistedProject(invalid);errors.push(false);}catch{errors.push(true);}
    }
    return {original,migrated,errors};
  });
  expect(result.errors).toEqual([true,true,true]);
  expect(result.migrated.modules[1].values.links).toEqual([{url:'https://example.org/eins',label:''}]);
  expect(result.migrated.modules[1].values.researchOverviewVisibility).toBe('auto');
  expect(result.migrated.modules[1].values.customRelationBasis).toEqual([]);
  expect(result.migrated.canvas.positions).toEqual(result.original.canvas.positions);
  expect(result.migrated.modules[1].images).toEqual(result.original.modules[1].images);
  expect(result.migrated.modules[1].narrative).toBe(result.original.modules[1].narrative);
});

test('broken evidence prevents PDF download and releases the export lock/staging DOM',async({page})=>{
  await seed(page);const downloads=[];page.on('download',file=>downloads.push(file));page.on('dialog',dialog=>dialog.accept());
  await page.evaluate(()=>window.eval("project.modules[1].images[0].dataUrl='data:image/png;base64,YnJva2Vu';project.modules[1].images[0].name='Defekter Testbeleg'"));
  await page.evaluate(()=>window.exportPdfReport());
  expect(downloads).toHaveLength(0);
  expect(await page.evaluate(()=>window.eval('activeReportExports'))).toBe(0);
  await expect(page.locator('.pdf-export-stage')).toHaveCount(0);
});

test.describe('Retina',()=>{
  test.use({deviceScaleFactor:2});
  test('person overview keeps alignment and nonempty metadata at 2x',async({page},info)=>{
    await page.setViewportSize({width:1440,height:900});await seed(page);
    await page.locator('#canvasOverviewSelect').selectOption('people');
    const geometry=await page.evaluate(()=>{const root=document.querySelector('.person-overview-root').getBoundingClientRect(),branches=document.querySelector('.person-overview-branches').getBoundingClientRect();return {ratio:devicePixelRatio,delta:Math.abs(root.x+root.width/2-branches.x-branches.width/2)}});
    expect(geometry.ratio).toBe(2);expect(geometry.delta).toBeLessThan(2);
    await expect(page.locator('.person-overview-root')).toContainText('qa@example.org');
    await page.screenshot({path:info.outputPath('person-retina.png')});
  });
});

test('Canvas und Details öffnen Webadressen ohne Präfix nur auf Wunsch', async ({page}) => {
  await page.addInitScript(() => {
    window.openedLinks = [];
    window.open = url => window.openedLinks.push(url);
  });
  await seed(page);
  await page.evaluate(() => {
    const person = project.modules.find(m => m.id === 'p');
    Object.assign(person.values,{source:'www.modellbau.example',url:'test.example/@name?q=1#fund',address:'',number:'',occupation:'',alias:''});
    renderCanvas();
    focusCanvasNode('p',{fitTarget:true});
  });
  const card = page.locator('[data-graph-node="p"]');
  const links = card.locator('[data-canvas-web]');
  await expect(links).toHaveCount(2, {timeout:3000});
  expect(await page.evaluate(()=>window.openedLinks)).toEqual([]);
  await links.first().click();
  await links.last().press('Enter');
  await page.evaluate(()=>openModuleDetails('p','data'));
  await page.getByRole('button',{name:'Im Browser öffnen: https://www.modellbau.example/',exact:true}).click();
  await expect(page.locator('[data-field="url"]')).toHaveValue('test.example/@name?q=1#fund');
  expect(await page.evaluate(()=>window.openedLinks)).toEqual(['https://www.modellbau.example/','https://test.example/@name?q=1#fund','https://www.modellbau.example/']);
  expect(await page.evaluate(()=>inspectorWebLinks('Quelle: (www.test.example/a), test.example/b.',false).map(l=>l.url.href))).toEqual(['https://www.test.example/a']);
  for (const invalid of ['mailto:test@example.org','test@example.org','javascript:foo.example','file:///test.example','//test.example','127.0.0.1','2026.12.14','user:pass@test.example','notiz.pdf','foo.example\\bar']) {
    expect(await page.evaluate(v=>inspectorWebLinks(v,false),invalid)).toEqual([]);
  }
});

// Wörter mit Punkt dürfen keine Webadressen werden. HTTPS wird
// nur in URL-, Domain- und Linkfeldern ergänzt, und ein Doppelklick öffnet nur
// ausdrücklich geschriebene http(s)-Adressen.
test('Wörter mit Punkt bleiben Text; ergänzte Adressen öffnen nur per Klick', async ({page}) => {
  await page.addInitScript(() => {
    window.openedLinks = [];
    window.open = url => window.openedLinks.push(url);
  });
  await seed(page);
  const words = ['Hr.Meier','St.Gallen','Dr.med.Muster','max.mustermann','Ende.Dann','README.md','Foto.heic','Datei.webp','Scan.tiff','Mail.eml','Tabelle.numbers','Bericht.pages','Notiz.md'];
  const matrix = await page.evaluate(words => {
    const hrefs = (text, urlField, infer) => inspectorWebLinks(text, urlField, infer).map(link => link.url.href);
    return {
      text: words.map(word => hrefs(`Telefonat mit ${word}, siehe Akte.`, false, false)),
      whole: words.map(word => hrefs(word, false, false)),
      domainFiles: words.filter(word => /\.(?:md|heic|webp|tiff|eml|numbers|pages)$/iu.test(word)).map(word => hrefs(word, true, true)),
      domainNames: ['Hr.Meier','St.Gallen','Dr.med.Muster','Ende.Dann'].map(word => hrefs(word, true, true)),
      explicit: hrefs('Siehe https://beispiel.example/a, http://beispiel.example/b und www.beispiel.example/c.', false, false),
      bareInText: hrefs('Gefunden bei beispiel.example/profil', false, false),
      urlField: hrefs('beispiel.example/profil?q=1', true, true),
      domainField: hrefs('sub.beispiel.example', false, true),
      dangerous: ['javascript:alert(1)','file:///tmp/x','mailto:a@beispiel.example','//beispiel.example','https://name:geheim@beispiel.example/','data:text/html,x'].map(value => hrefs(value, true, true)),
    };
  }, words);
  expect(matrix.text.flat()).toEqual([]);
  expect(matrix.whole.flat()).toEqual([]);
  expect(matrix.domainFiles.flat()).toEqual([]);
  expect(matrix.domainNames.flat()).toEqual([]);
  expect(matrix.explicit).toEqual(['https://beispiel.example/a','http://beispiel.example/b','https://www.beispiel.example/c']);
  expect(matrix.bareInText).toEqual([]);
  expect(matrix.urlField).toEqual(['https://beispiel.example/profil?q=1']);
  expect(matrix.domainField).toEqual(['https://sub.beispiel.example/']);
  expect(matrix.dangerous.flat()).toEqual([]);

  // Canvas und Details erkennen dieselben Adressen.
  await page.evaluate(() => {
    const person = project.modules.find(m => m.id === 'p');
    Object.assign(person.values, {source:'Hr.Meier', alias:'README.md www.alias.example', url:'beispiel.example/profil', address:'', number:'', occupation:'', internalNotes:'Telefonat mit Hr.Meier, siehe Notiz.md und www.notiz.example'});
    const doc = project.modules.find(m => m.id === 'doc');
    doc.type = 'custom';
    doc.values.customFields = [{id:'f1', key:'Datei', value:'Foto.heic'}, {id:'f2', key:'Seite', value:'beispiel.example'}, {id:'f3', key:'Link', value:'https://eigenes.example/x'}];
    project.modules.push({id:'dom', type:'domain', values:{domain:'sub.beispiel.example', source:'St.Gallen', includeInReport:true}, narrative:'', autoText:false, images:[], attachments:[]});
    project.canvas.positions.dom = {x:0, y:900};
    renderCanvas();
  });
  const canvasLinks = id => page.locator(`[data-graph-node="${id}"] [data-canvas-web]`).evaluateAll(nodes => nodes.map(node => node.dataset.canvasWeb));
  expect(await canvasLinks('p')).toEqual(['https://www.alias.example/','https://beispiel.example/profil']);
  expect(await canvasLinks('doc')).toEqual(['https://eigenes.example/x']);
  expect(await canvasLinks('dom')).toEqual(['https://sub.beispiel.example/']);
  expect(await page.evaluate(() => window.openedLinks)).toEqual([]);

  await page.evaluate(() => openModuleDetails('p', 'data'));
  const detailLinks = () => page.locator('.inspector-web-links button').evaluateAll(nodes => nodes.map(node => node.title.replace('Im Browser öffnen: ', '')));
  expect(await detailLinks()).toEqual(['https://beispiel.example/profil','https://www.notiz.example/']);
  // Ein Wort markieren öffnet nichts, auch keine ergänzte www- oder URL-Feld-Adresse.
  const note = page.locator('#internalNotesInput');
  for (const word of ['Meier','Notiz','notiz']) {
    await note.evaluate((control, target) => {
      const start = control.value.indexOf(target);
      control.setSelectionRange(start, start + target.length);
      control.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    }, word);
  }
  await page.locator('[data-field="url"]').dblclick();
  expect(await page.evaluate(() => window.openedLinks)).toEqual([]);
  await page.getByRole('button', {name:'Im Browser öffnen: https://beispiel.example/profil', exact:true}).click();
  expect(await page.evaluate(() => window.openedLinks)).toEqual(['https://beispiel.example/profil']);
  expect(await page.evaluate(() => {
    const person = project.modules.find(m => m.id === 'p');
    return [person.values.source, person.values.alias, person.values.url, person.values.internalNotes];
  })).toEqual(['Hr.Meier','README.md www.alias.example','beispiel.example/profil','Telefonat mit Hr.Meier, siehe Notiz.md und www.notiz.example']);

  await page.evaluate(() => openModuleDetails('doc', 'data'));
  expect(await detailLinks()).toEqual(['https://eigenes.example/x']);
  await page.evaluate(() => openModuleDetails('dom', 'data'));
  expect(await detailLinks()).toEqual(['https://sub.beispiel.example/']);
});
