// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import '../attachment-text.js';
import '../report-workspace.js';
import '../local-llm-provider.js';
import { readAppSource } from './app-source.mjs';

const bytes = text => new TextEncoder().encode(text);
assert.equal(AttachmentText.preview(bytes('Äpfel\nZeile 2')), 'Äpfel\nZeile 2');
assert.equal(AttachmentText.preview(Uint8Array.of(255,254,65,0,228,0)), 'Aä');
assert.equal(AttachmentText.preview(Uint8Array.of(254,255,0,65,0,228)), 'Aä');
assert.equal(AttachmentText.preview(Uint8Array.of(65,228)), 'Aä');
assert.equal(AttachmentText.preview(bytes('{\\rtf1 Hallo \\b Welt\\b0\\par Gr\\u252?ße}'), true), 'Hallo Welt\nGrüße');
assert.equal(AttachmentText.preview(bytes('{\\rtf1 Sicher{\\object gefährlich}{\\pict bild}{\\*\\unknown geheim}{\\field{\\*\\fldinst INCLUDEPICTURE "https://example.org/x"}{\\fldrslt sichtbar}}}'),true),'Sichersichtbar');
assert.equal(AttachmentText.preview(bytes('{\\rtf1 Sichtbar {\\v Geheim} Ende}'),true),'Sichtbar  Ende');
assert.throws(()=>AttachmentText.rtf('{'.repeat(129)),/verschachtelt/);
assert.match(AttachmentText.preview(bytes('x'.repeat(300000))), /Vorschau gekürzt/);
assert(AttachmentText.preview(bytes('x'.repeat(300000))).length < 80200);
const original=bytes('{\\rtf1 Original}'),copy=original.slice();AttachmentText.preview(original,true);assert.deepEqual(original,copy);

const modules=['a','hidden','b','c'].map(id=>({id,narrative:`Manuell ${id}`,values:{reportHeading:id},position:{x:12,y:34}}));
const references=new Map(modules.map(m=>[m.id,m]));
assert(ReportWorkspace.reorder(modules,'c','b','before'));
assert.deepEqual(modules.map(m=>m.id),['a','hidden','c','b']);
assert(ReportWorkspace.reorder(modules,'a','b','after'));
assert.deepEqual(modules.map(m=>m.id),['hidden','c','b','a']);
assert.equal(ReportWorkspace.reorder(modules,'missing','a'),false);
for(const m of modules)assert.equal(m,references.get(m.id),'reorder must preserve module and geometry');

const app=readAppSource();
const actual=app.slice(app.indexOf('async function generateLocalReportBlock('),app.indexOf('async function generateReportDocumentProposal('));
const sourceText='Unter muster_konto wurde ein öffentliches Profil festgestellt. Die Zuordnung bleibt ungeklärt.';
function setup(outputs){
  const calls=[];
  const c=vm.createContext({LocalLlmProvider,refreshLocalLlmStatus:async()=>{},textGenerationSettings:{model:{},status:'ready'},
    requestLocalLlmText:async(messages,budget)=>{calls.push({messages,budget});const next=outputs.shift();if(next instanceof Error)throw next;return next;},
    localLlmReviewMessage:review=>review.errors.join(' ')});
  vm.runInContext(app.slice(app.indexOf('function errorText('), app.indexOf('function writeCaseStore(')), c);
  vm.runInContext(actual,c);return {run:options=>c.generateLocalReportBlock('conclusion',{sourceText,...options}),calls};
}
{
 const t=setup([new Error('MODEL_OUTPUT_INCOMPLETE: limit'),sourceText]);
 assert.equal((await t.run()).text,sourceText);assert.equal(t.calls.length,2);
 assert.equal(t.calls[0].budget,512);assert.match(t.calls[1].messages.userPrompt,/maximal drei kurze Sätze/);
 assert.doesNotMatch(t.calls[0].messages.userPrompt,/"status"|"assessmentMode"|"sectionCount"/);
}
{
 const t=setup([new Error('MODEL_OUTPUT_INCOMPLETE'),new Error('MODEL_OUTPUT_INCOMPLETE'),sourceText]);
 await assert.rejects(t.run(),/zweiten.*MODEL_OUTPUT_INCOMPLETE/);assert.equal(t.calls.length,2);
}
for(const message of ['MODEL_TIMEOUT','MODEL_CANCELLED','MODEL_WORKER_EXIT','MODEL_REQUEST_ID_MISMATCH']){
 const t=setup([new Error(message),sourceText]);await assert.rejects(t.run(),new RegExp(message));assert.equal(t.calls.length,1);
}
{
 const t=setup([sourceText]);await assert.rejects(t.run({shouldStop:()=>true}),/abgebrochen/);assert.equal(t.calls.length,0);
 await assert.rejects(t.run({sourceText:'x'.repeat(12001)}),/zu lang/);assert.equal(t.calls.length,0);
}
{
 const t=setup([sourceText]);assert.equal((await t.run()).text,sourceText);assert.equal(t.calls.length,1);
}
assert.deepEqual(LocalLlmProvider.safeFact({values:{edgeColor:'red',noteHtml:'<b>x</b>'}}).values,{});
console.log('Canvas and report regressions: bounded TXT/RTF, canonical reorder, complete-only conclusion and one exact-error retry passed.');
