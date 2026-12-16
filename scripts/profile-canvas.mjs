// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Read-only synthetic WebKit benchmark. Optional baseline app.js snapshot path.
import {webkit} from 'playwright';
import fs from 'node:fs/promises';
const browser=await webkit.launch();
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 if(process.argv[2]){const body=await fs.readFile(process.argv[2],'utf8');await page.route('**/app.js*',route=>route.fulfill({body,contentType:'text/javascript'}));}
 await page.goto('http://127.0.0.1:4202/');await page.waitForFunction(()=>!document.body.inert);
 const measurements=[];
 for(const count of [20,50,100,200]){
  measurements.push(await page.evaluate(async count=>{
   const modules=Array.from({length:count},(_,i)=>({id:`perf-${i}`,type:i%8===0?'freeText':'instagram',values:{canvasNote:i%8===0,body:'Synthetische Notiz.',username:`test_${i}`,derivedFromId:i?`perf-${i-1}`:'case-information-root'},autoText:false,narrative:'Ein synthetischer Berichtstext ohne reale Falldaten.',images:[],attachments:[]}));
   const positions=Object.fromEntries(modules.map((m,i)=>[m.id,{x:i%10*550,y:Math.floor(i/10)*500}]));
   window.eval(`scheduleSave=()=>{};project=normalizeProject(${JSON.stringify({id:'perf',version:6,case:{caseNumber:'PERF'},modules,canvas:{coordinateVersion:2,positions,groups:[{id:'g',title:'Testgruppe',color:'#315e94',x:-30,y:-30,width:2000,height:600,members:modules.slice(0,3).map(m=>m.id)}]}})});showWorkarea();setWorkView('canvas');renderCanvas();`);
   const settle=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   await settle();
   const timings={},removed={};
   async function measure(name,action){const nodes=[...document.querySelectorAll('[data-graph-node]')];const start=performance.now();action();document.querySelector('#graphNodes').getBoundingClientRect();timings[name]=+(performance.now()-start).toFixed(2);await settle();removed[name]=nodes.filter(n=>!n.isConnected).length;}
   await measure('edgeSelect',()=>document.querySelector('[data-edge-select="perf-1"]').dispatchEvent(new MouseEvent('click',{bubbles:true})));
   await measure('details',()=>window.openModuleDetails('perf-2'));
   await measure('zoom',()=>window.applyCanvasZoom(.8));
   await measure('pan',()=>window.eval('scrollCanvasTo({left:elements.graphViewport.scrollLeft+120,top:elements.graphViewport.scrollTop+80})'));
   function gesture(selector,shift=false){const el=document.querySelector(selector);if(!el)throw Error(selector);const box=el.getBoundingClientRect();const p={bubbles:true,pointerId:91,button:0,buttons:1,clientX:box.x+20,clientY:box.y+20,shiftKey:shift};el.dispatchEvent(new PointerEvent('pointerdown',p));window.dispatchEvent(new PointerEvent('pointermove',{...p,clientX:p.clientX+70,clientY:p.clientY+50}));window.dispatchEvent(new PointerEvent('pointerup',{...p,buttons:0,clientX:p.clientX+70,clientY:p.clientY+50}));}
   await measure('nodeDrag',()=>gesture('[data-graph-node="perf-2"] .graph-node-heading'));
   await measure('multiSelect',()=>gesture('#graphViewport',true));
   await measure('groupMove',()=>gesture('[data-group-move="g"]'));
   await measure('reportOpen',()=>window.setWorkView('report'));
   await measure('reportScroll',()=>{const el=document.querySelector('#reportCanvas');el.scrollTop+=500;});
   return{count,timings,nodeReplacements:removed};
  },count));
 }
 console.log(JSON.stringify({engine:'WebKit',baseline:Boolean(process.argv[2]),measurements},null,2));
}finally{await browser.close();}
