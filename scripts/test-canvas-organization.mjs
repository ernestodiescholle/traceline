// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../canvas-organization.js';
const api = globalThis.CanvasOrganization;
const module = (id, type = 'genericAccount', values = {}) => ({ id, type, values });
const modules = [module('p', 'person', { name: 'Künstliche Person' }), module('a', 'alias', { alias: 'Testname', attributionStatus: 'definite' }), module('u', 'usernameEntity', { username: 'handle_qa', attributionStatus: 'definite' }), module('web', 'urlEntity', { attributionStatus: 'probable' }), module('none', 'email', { attributionStatus: 'existenceOnly' }), module('old', 'email', { attributionStatus: 'unresolved' }), module('mention', 'urlEntity', { attributionStatus: 'definite' })];
const connections = [ ['p','a','uses'], ['u','p','belongsTo'], ['p','web','uses'], ['p','none','uses'], ['p','old','uses'], ['mention','p','mentions'] ].map(([sourceId,targetId,relationType]) => ({ sourceId,targetId,relationType }));
const project = { modules, canvas: { connections, groups: [{ title: 'Person', members: ['mention'] }] } };
const before = JSON.stringify(project);
assert.deepEqual(api.personEntries(project,'p').map(e => e.module.id), ['a','u','web']);
assert.equal(api.searchPeople(project,'TESTNAME')[0].id, 'p');
assert.equal(api.searchPeople(project,'handle_qa')[0].id, 'p');
assert.equal(api.searchPeople(project,'unbekannt').length, 0);
assert.equal(JSON.stringify(project), before);
const bad = api.normalizeGroups([{ id:'g',title:'A',color:'invalid',x:Infinity,members:['a','a','missing'] }, { id:'h',members:['a','u'] }, {id:'p',members:[]}],modules);
assert.deepEqual(bad.map(g => g.members), [['a'],['u']]);
assert.equal(bad[0].x,0); assert.equal(bad[0].color,'#6688aa');
const farGroup = {id:'far', title:'Außerhalb', color:'#6688aa', x:-35000, y:45000, width:25000, height:17000, members:['a']};
assert.deepEqual(api.normalizeGroups([farGroup], modules)[0], farGroup);
assert.deepEqual(api.constrainMove(['free'], new Map([['free',{x:-25000,y:18000,width:300,height:200}]]), [{members:[]}], -40000, 80000), {x:-40000,y:80000});
for (const count of [5,20,50]) {
  const rects = new Map(Array.from({length:count},(_,i) => [`n${i}`,{x:i%10*300,y:Math.floor(i/10)*220,width:280,height:170}]));
  const group = api.fitGroup({id:'g',members:[...rects.keys()],x:0,y:0,width:240,height:160},rects,true);
  const resized = api.resizeGroup(group,1,1,rects);
  assert.deepEqual(resized,group);
  const enlarged=api.resizeGroup(group,group.width+200,group.height+200,rects);
  assert.deepEqual(api.constrainMove(['n0'],rects,[enlarged],-100,-100),{x:0,y:0});
  assert.deepEqual(api.constrainMove(['n0'],rects,[],50,60),{x:50,y:60});
  assert.equal(rects.get('n0').width,280);
}
const chain={ modules:[module('a','email',{derivedFromId:'case-information-root'}),module('b','usernameEntity',{derivedFromId:'a'}),module('c','genericAccount',{derivedFromId:'b'})],canvas:{connections:[]} };
const path=api.researchPath(chain); assert.equal(path.edges.length,3); assert.equal(path.cyclic,false);
assert(path.nodes.find(n=>n.id==='a').x<path.nodes.find(n=>n.id==='b').x);
chain.modules[0].values.derivedFromId='c'; assert.equal(api.researchPath(chain).cyclic,true);
assert.equal(new Set(api.researchPath(chain).nodes.map(n=>n.id)).size,4);
assert.equal(api.researchPath(project,'p').nodes.some(n=>n.id==='mention'),false);
console.log('Canvas groups, legacy normalization, geometry 5/20/50, explicit person relations, search, research path/cycles and read-only projection: ok');
const ids = ['website','instagram','tiktok','facebook','reddit','recovery','imprint','mail','phone'].map(s => 'licht-'+s);
const demo = {
  modules: [module('licht-person','person',{pinnedFindIds: ids}), module('licht-ip','ipAddress'),
    ...ids.map(id => module(id,'genericAccount',{username:'talwind58', attributionStatus:'unresolved'}))],
  canvas: { connections: [...ids,'licht-ip'].map(targetId => ({sourceId:'licht-person',targetId,relationType:'linked'})) }
};
assert.equal(api.personEntries(demo,'licht-person').length,9);
delete demo.modules.find(m=>m.id==='licht-person').values.pinnedFindIds;
const original = JSON.stringify(demo);
assert.equal(api.personEntries(demo, 'licht-person').length, 0);
const candidates = api.personCandidates(demo, 'licht-person');
for (const id of ['licht-website','licht-instagram','licht-tiktok','licht-facebook','licht-reddit','licht-recovery']) assert(candidates.some(c => c.module.id === id && c.path.length));
assert(candidates.find(c => c.module.id === 'licht-ip').context);
assert.equal(JSON.stringify(demo), original);
demo.modules.push(module('unrelated','person'), module('unrelated-account','genericAccount',{derivedFromId:'unrelated'}));
demo.canvas.connections.push({sourceId:'licht-person',targetId:'unrelated',relationType:'linked'});
assert(!api.personCandidates(demo,'licht-person').some(c => c.module.id === 'unrelated-account'));
const review = {status:'probable',reason:'Künstlicher belegter Bezug',evidenceIds:['licht-imprint'],updatedAt:'2026-09-12'};
demo.canvas.connections.push({id:'review',sourceId:'licht-person',targetId:'licht-tiktok',relationType:'assignedTo',personAssessment:review});
assert.equal(api.personEntries(demo,'licht-person')[0].assessment.status,'probable');
assert.equal(demo.modules.find(m=>m.id==='licht-tiktok').values.attributionStatus,'unresolved');
review.status='rejected'; assert.equal(api.personEntries(demo,'licht-person').length,0);
review.status='definite'; review.evidenceIds=['deleted']; assert.equal(api.personEntries(demo,'licht-person').length,0);
assert.equal(api.normalizeAssessment({...review,evidenceIds:['licht-imprint'],reason:' '},demo.modules,'licht-person','licht-tiktok'),null);
demo.canvas.connections.push({id:'second-review',sourceId:'unrelated',targetId:'licht-tiktok',relationType:'assignedTo',personAssessment:{status:'probable',reason:'Eigene Bewertung der zweiten Person',evidenceIds:['licht-imprint']}});
assert.equal(api.personEntries(demo,'licht-person').length,0);
assert.equal(api.personEntries(demo,'unrelated')[0].module.id,'licht-tiktok');
console.log('Retrospective candidates: demo, cycles, other-person barrier, context, explicit per-pair decisions and missing-evidence rejection: ok');
const person = demo.modules.find(m=>m.id==='licht-person');
const edgesBefore = JSON.stringify(demo.canvas.connections);
person.values.pinnedFindIds = ['licht-tiktok','licht-tiktok','licht-recovery','unrelated','missing',42];
assert.deepEqual(api.normalizePinnedFinds(person.values.pinnedFindIds,demo.modules,person.id),['licht-tiktok','licht-recovery']);
assert.deepEqual(api.personEntries(demo,person.id).map(e=>e.module.id),['licht-tiktok','licht-recovery']);
assert(api.personEntries(demo,person.id).every(e=>e.pinned && !e.assessment && e.relations.length===0));
demo.modules.find(m=>m.id==='unrelated').values.pinnedFindIds=['licht-tiktok'];
assert.equal(api.personEntries(demo,'unrelated')[0].module.id,'licht-tiktok');
assert(api.searchPeople(demo,'talwind58').some(m=>m.id===person.id));
person.values.pinnedFindIds=[];
assert.deepEqual(api.personEntries(demo,person.id),[]);
assert.equal(JSON.stringify(demo.canvas.connections),edgesBefore);
console.log('Manual person pins: deduplication, invalid references, two people, search, empty-list precedence and unchanged assessments: ok');

for (const types of [[], ['evidence'], ['freeText'], ['evidence', 'freeText']]) {
  const ids = ['start', ...types.map((_, index) => `via-${index}`), 'end'];
  const nodes = ids.map((id, index) => module(id, index === 0 ? 'dataBreach' : types[index - 1] || 'genericAccount', { derivedFromId: ids[index - 1] || 'case-information-root', canvasNote: types[index - 1] === 'freeText' }));
  const input = { modules: nodes, canvas: { connections: [] } }, original = JSON.stringify(input);
  const projected = api.researchPath(input);
  assert(projected.nodes.some(node => node.id === 'end'));
  assert(projected.edges.some(edge => edge.sourceId === 'start' && edge.targetId === 'end'));
  assert.equal(projected.hiddenIds.length, types.length);
  assert.equal(JSON.stringify(input), original);
  if (types.length) {
    nodes[1].values.researchOverviewVisibility = 'yes';
    assert(api.researchPath(input).nodes.some(node => node.id === 'via-0'));
    nodes[1].values.researchOverviewVisibility = 'no';
    assert(!api.researchPath(input, '', true).nodes.some(node => node.id === 'via-0'));
  }
}
const copySource = { modules: [
  { ...module('a', 'person', { derivedFromId: 'outside', pinnedFindIds: ['b', 'outside'] }), images: [{ id: 'img', caption: 'Original', storageRef: { kind: 'indexeddb', key: 'case/img' } }], attachments: [] },
  { ...module('b', 'document', { derivedFromId: 'a', relationBasis: ['url'], customRelationBasis: ['Portfolioaufnahme'] }), images: [], attachments: [] },
], canvas: { positions: { a: { x: -300, y: 20 }, b: { x: 400, y: 120 } }, groups: [{ members: ['a', 'b'] }], connections: [{ id: 'e', sourceId: 'b', targetId: 'a' }, { id: 'outside-edge', sourceId: 'a', targetId: 'outside' }] } };
let nextId = 0;
const copies = api.cloneSelection(copySource, ['a', 'b'], () => `copy-${++nextId}`, 24);
assert.equal(copies.modules[0].values.derivedFromId, '');
assert.equal(copies.modules[1].values.derivedFromId, copies.modules[0].id);
assert.deepEqual(copies.modules[0].values.pinnedFindIds, [copies.modules[1].id]);
assert.equal(copies.connections.length, 1);
assert.equal(copies.positions[copies.modules[1].id].x - copies.positions[copies.modules[0].id].x, 700);
assert.equal(copies.positions[copies.modules[0].id].x, -276);
assert.deepEqual(copies.modules[0].images[0].storageRef, copySource.modules[0].images[0].storageRef);
assert.notEqual(copies.modules[0].images[0].id, 'img');
copies.modules[0].images[0].caption = 'Kopie';
assert.equal(copySource.modules[0].images[0].caption, 'Original');
assert.equal(copies.groups, undefined);
assert.equal(api.cloneSelection(copySource, ['b'], () => `copy-${++nextId}`).connections.length, 0);
console.log('Projection and shared clone: hidden intermediates, overrides, no mutations, fresh IDs, internal-only edges, independent metadata: ok');
const fork={modules:[module('a','email',{derivedFromId:'case-information-root'}),module('image','evidence',{derivedFromId:'a'}),module('note','freeText',{canvasNote:true,derivedFromId:'image'}),module('end','genericAccount',{derivedFromId:'note'}),module('branch','urlEntity',{derivedFromId:'image'})],canvas:{connections:[]}};
assert.deepEqual(api.researchPath(fork).edges.filter(edge=>edge.sourceId==='a').map(edge=>edge.targetId).sort(),['branch','end']);
fork.canvas.connections.push({sourceId:'note',targetId:'image',relationType:'derived',includeInReport:true});
const forkBefore=JSON.stringify(fork);assert.equal(api.researchPath(fork).cyclic,true);
assert.equal(api.researchPath(fork).nodes.filter(node=>node.id==='end').length,1);
assert.equal(JSON.stringify(fork),forkBefore);
