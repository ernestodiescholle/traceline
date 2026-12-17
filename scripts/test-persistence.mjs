// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readAppSource } from './app-source.mjs';

const app = readAppSource();
const context = vm.createContext({ console });
vm.runInContext(`
const isDesktopApp = false;
let reads = 0;
async function indexedDbAsset(action, key) { reads++; return key === 'valid' ? 'data:image/png;base64,AQID' : undefined; }
`, context);
vm.runInContext(app.slice(app.indexOf('function projectAssets('), app.indexOf('async function normalizeAssetDataUrl(')), context);
vm.runInContext(app.slice(app.indexOf('async function hydrateProjectAssets('), app.indexOf('function releasePersistedAssetData(')), context);
vm.runInContext(app.slice(app.indexOf('async function portableProjectSnapshot('), app.indexOf('async function exportProject(')), context);
const run = code => vm.runInContext(code, context);
run(`let item = { id: 'synthetic', modules: [{ images: [{ id: 'a', storageRef: { key: 'valid' } }], attachments: [] }] };`);
const snapshot = await run('portableProjectSnapshot(item)');
assert.equal(snapshot.modules[0].images[0].dataUrl, 'data:image/png;base64,AQID');
assert.equal(run('item.modules[0].images[0].dataUrl'), undefined, 'Backup must not mutate the live asset cache');
run("item.modules[0].images[0].storageRef.key = 'missing'");
await assert.rejects(run('portableProjectSnapshot(item)'), /Anlage fehlt/);

// IndexedDB request success is not transaction success (e.g. quota abort).
const idbContext = vm.createContext({ Error });
vm.runInContext(`
let request = {}, transaction = { objectStore: () => ({ put: () => request }) };
let closed = 0;
async function openAssetDatabase() { return { transaction: () => transaction, close: () => closed++ }; }
const ASSET_DB_STORE = 'assets';
`, idbContext);
vm.runInContext(app.slice(app.indexOf('async function indexedDbAsset('), app.indexOf('function projectAssets(')), idbContext);
let settled = false;
const pending = vm.runInContext("indexedDbAsset('put', 'test', 'synthetic')", idbContext);
pending.then(() => { settled = true; }, () => { settled = true; });
await Promise.resolve();
vm.runInContext("request.result = 'key'; request.onsuccess()", idbContext);
await Promise.resolve();
assert.equal(settled, false);
vm.runInContext("transaction.error = new Error('quota'); transaction.onabort()", idbContext);
await assert.rejects(pending, /quota/);
assert.equal(vm.runInContext('closed', idbContext), 1);
console.log('Persistence: portable hydrated backup, missing asset rejection, snapshot isolation and transaction abort: ok');

const fileSwitch = vm.createContext({});
const runFileSwitch = code => vm.runInContext(code, fileSwitch);
runFileSwitch(`
  const firstModule = { id: 'existing', type: 'docCard', images: [], attachments: [] };
  const firstCase = { id: 'first', modules: [firstModule], canvas: { positions: {} } };
  const nextCase = { id: 'next', modules: [], canvas: { positions: {} } };
  const elements = { graphSurface: { getBoundingClientRect: () => ({ left: 0, top: 0 }) } };
  const CANVAS_ORIGIN = { x: 0, y: 0 };
  const canvasZoom = 1;
  const DROPPED_FILE_PLACEHOLDERS = { document: 'Anlage', source: 'QA' };
  const file = { name: 'Synthetisch.txt', size: 12 };
  let project = firstCase, selectedModuleId = null, inspectorTab = '', revision = 0, finishReading;
  const toast = [];
  function isSupportedCanvasFile() { return true; }
  function isDocumentationCase() { return project === firstCase; }
  function createDocCard({ title }) { return { id: 'qa-' + ++revision, type: 'docCard', title, images: [], attachments: [] }; }
  function isImageFile() { return false; }
  function isVideoFile() { return false; }
  function createAttachment() { return new Promise(resolve => { finishReading = () => resolve({ id: 'beleg', name: file.name }); }); }
  async function persistProjectAssets() {}
  function generateNarrative() { return ''; }
  function renderInspector() {}
  function renderModules() {}
  function readCardContents() {}
  function readPendingCardContents() {}
  function scheduleSave() {}
  function showToast(message) { toast.push(message); }
`);
runFileSwitch(app.slice(app.indexOf('async function addModuleFilesData('), app.indexOf('function formatFileSize(')));
const canvasImportStart = app.indexOf('async function addCanvasFilesData(');
runFileSwitch(app.slice(canvasImportStart, app.indexOf('document.querySelectorAll("[data-workspace-picker]")', canvasImportStart)));
const canvasDrop = runFileSwitch('addCanvasFilesData([file], 10, 20)');
runFileSwitch('project = nextCase; finishReading()');
await canvasDrop;
assert.equal(runFileSwitch('nextCase.modules.length'), 0, 'A delayed Canvas drop must not add evidence to the next case');
assert.equal(runFileSwitch('Object.keys(firstCase.canvas.positions).length'), 0, 'An unfinished Canvas drop must not leave positions in the old case');
assert.match(runFileSwitch('toast.at(-1)'), /gewechselt/);
runFileSwitch('project = firstCase');
const attachmentDrop = runFileSwitch('addModuleFilesData(firstModule, [file])');
runFileSwitch('project = nextCase; finishReading()');
await attachmentDrop;
assert.equal(runFileSwitch('firstModule.attachments.length'), 0, 'An inactive case must not acquire an unsaved attachment');

const navigation = vm.createContext({});
const runNavigation = code => vm.runInContext(code, navigation);
runNavigation(`
  const first = { id: 'a', workspace: 'A', modules: [{ id: 'm', attachments: [] }, { id: 'other', attachments: [{ id: 'shared' }] }] };
  const second = { id: 'b', workspace: 'B', modules: [] };
  const caseStore = { cases: [first, second] };
  const elements = { caseWorkarea: { hidden: false } };
  let project = second, activeWorkspaceId = 'A', finish;
  let caseNavigationToken = 0;
  let selectedModuleId, connectingFromId, selectedEdgeTargetId, selectedExtraConnectionId, inspectorTab, projectIsDetached;
  let openedPreviews = 0, message = '';
  async function saveDraft() { return true; }
  function caseWorkspaceId(item) { return item.workspace; }
  function releasePersistedAssetData() {}
  function hydrateProjectAssets() { return new Promise(resolve => { finish = resolve; }); }
  function cancelCanvasGestures() {}
  function isDocumentationCase() { return false; }
  function persistCaseStore() {}
  function showWorkarea() {}
  function readPendingCardContents() {}
  function requestAnimationFrame(fn) { fn(); }
  function focusCanvasLinkTarget() {}
  function isDocumentBlock() { return false; }
  function openAttachmentPreview() { openedPreviews++; }
  function showToast(value) { message = value; }
`);
const navigationStart = app.indexOf('async function openCase(');
runNavigation(app.slice(navigationStart, app.indexOf('function renderPalette(', navigationStart)));
const slowOpen = runNavigation('openCase(first.id)');
await Promise.resolve();
runNavigation("activeWorkspaceId = 'B'; finish()");
await slowOpen;
assert.equal(runNavigation('project.id'), 'b', 'Hydration must not reopen a case from the previous workspace');

const searchStart = app.indexOf('async function openCaseSearchHit(');
runNavigation(app.slice(searchStart, app.indexOf('\n}', searchStart) + 2));
runNavigation("openCase = async () => { project = first; return true; }; activeWorkspaceId = 'A'");
await runNavigation("openCaseSearchHit({ caseId: 'a', moduleId: 'm', fileId: 'shared' })");
assert.equal(runNavigation('openedPreviews'), 0, 'A stale search result must not open another card’s file with the same ID');
assert.match(runNavigation('message'), /Beleg.*nicht mehr/);
runNavigation("openCase = async () => false; message = ''");
await runNavigation("openCaseSearchHit({ caseId: 'a', moduleId: 'm', fileId: 'shared' })");
assert.equal(runNavigation('message'), '', 'Failed saves must stop search navigation before it uses old canvas state');

const searchText = vm.createContext({ escapeHtml: value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") });
const searchSource = start => app.slice(app.indexOf(start), app.indexOf('\n}', app.indexOf(start)) + 2);
for (const declaration of ['function caseSearchNormalize(', 'function* caseSearchRanges(', 'function caseSearchSnippet(', 'function caseSearchHighlight(']) {
  vm.runInContext(searchSource(declaration), searchText);
}
assert.equal(vm.runInContext("caseSearchHighlight('İD Kontakt <QA>', 'kontakt')", searchText), 'İD <mark>Kontakt</mark> &lt;QA&gt;');
assert.equal(vm.runInContext("caseSearchSnippet('İD Kontakt <QA>', 'kontakt')", searchText), 'İD <mark>Kontakt</mark> &lt;QA&gt;');

const network = vm.createContext({ fetch: () => { throw new Error('NETWORK_CALLED'); } });
vm.runInContext(app.slice(app.indexOf('function localAssetSource('), app.indexOf('async function normalizeAssetDataUrl(')), network);
for (const value of ['https://external.invalid/secret', '//external.invalid/image', 'assets/../project.json', 'assets/%2e%2e/secret', 'assets/a.png?case=secret', 'data:image/png;base64,AA==" onerror="bad()', 'file:///etc/passwd']) {
  assert.equal(vm.runInContext(`localAssetSource(${JSON.stringify(value)})`, network), '');
  await assert.rejects(vm.runInContext(`fetchLocalAsset(${JSON.stringify(value)})`, network), /blockiert/);
}
for (const value of ['data:image/png;base64,AA==', './assets/demo/fixture/art/atelier.png', 'assets/app-icon.svg']) {
  assert.equal(vm.runInContext(`localAssetSource(${JSON.stringify(value)})`, network), value);
}
console.log('Asset policy: external URLs, traversal and attribute injection rejected before fetch: ok');

for (const isDesktopApp of [false, true]) {
  const calls = [];
  const routing = vm.createContext({ isDesktopApp, atob, Blob, Response, fetch: (path, options) => { calls.push({ path, options }); } });
  vm.runInContext(app.slice(app.indexOf('function localAssetSource('), app.indexOf('async function normalizeAssetDataUrl(')), routing);
  for (const path of ['assets/demo/fixture/social/tiktok.html', './assets/demo/fixture/social/tiktok.html', 'assets/demo/fixture/social/tiktok.png', 'assets/app-icon.svg']) {
    await vm.runInContext(`fetchLocalAsset(${JSON.stringify(path)})`, routing);
    const call = calls.at(-1);
    assert.equal(call.path, isDesktopApp && path.endsWith('.html') ? `${path}.source` : path);
    assert.equal(call.options.redirect, 'error');
  }
  // Embedded data is decoded without fetch(): WebKit rejects large data: URLs.
  const before = calls.length;
  const embedded = await vm.runInContext(`fetchLocalAsset("data:text/html;base64,PGgxPng8L2gxPg==")`, routing);
  assert.equal(calls.length, before);
  assert.equal(await embedded.text(), '<h1>x</h1>');
  assert.equal(embedded.headers.get('content-type'), 'text/html');
  const large = Buffer.alloc(9 * 1024 * 1024 + 7, 3);
  const decoded = await vm.runInContext(`fetchLocalAsset(${JSON.stringify(`data:application/octet-stream;base64,${large.toString('base64')}`)})`, routing);
  assert.ok(Buffer.from(await decoded.arrayBuffer()).equals(large), 'multi-slice decode keeps every byte');
  await assert.rejects(vm.runInContext(`fetchLocalAsset("data:image/png;base64,A===")`, routing), /beschädigt/);
}
console.log('Desktop evidence transport: original HTML bytes via .source; embedded data decoded byte-exact without fetch: ok');

const dialogs = vm.createContext({ isDesktopApp: true, String });
vm.runInContext(`let calls=[],answer; async function desktopInvoke(command,args) { calls.push({command,args}); return new Promise(resolve=>{answer=resolve;}); }`, dialogs);
vm.runInContext(app.slice(app.indexOf('async function showStorageMessage('), app.indexOf('async function portableProfileSnapshot(')), dialogs);
const dialogRun = code => vm.runInContext(code, dialogs);
for (const result of ['Abbrechen', 'Cancel', null, true, 'OK']) {
  let settled = false;
  const pending = dialogRun('confirmAction("Synthetische Bestätigung")');
  pending.then(()=>{settled=true;});
  await Promise.resolve();
  assert.equal(settled, false);
  assert.equal(dialogRun('calls.at(-1).command'), 'plugin:dialog|message');
  assert.equal(dialogRun('calls.at(-1).args.buttons.OkCancelCustom[1]'), 'Abbrechen');
  dialogRun(`answer(${JSON.stringify(result)})`);
  assert.equal(await pending, result === 'OK');
}
assert.doesNotMatch(app, /await confirm\(/, 'No legacy native confirm IPC outside the shared adapter');
console.log('Native confirmations: permitted message command, awaited answer, only explicit OK authorizes: ok');

const saves = vm.createContext({ clearTimeout() {}, Date, Promise });
vm.runInContext(`let saveTimer, saveInFlight = null, saveQueued = false, caseArchiveInFlight = false, writes = 0, finish;
const project = {}, elements = { saveStatus: {} }; function showToast() {}
function persistCaseStore() { writes++; return new Promise(resolve => { finish = resolve; }); }`, saves);
const errorTextSource = app.slice(app.indexOf('function errorText('), app.indexOf('function writeCaseStore('));
vm.runInContext(errorTextSource, saves);
vm.runInContext(app.slice(app.indexOf('function saveDraft('), app.indexOf('async function portableProjectSnapshot(')), saves);
vm.runInContext('let noteSaveTimer; function scheduleSave() {}', saves);
vm.runInContext(app.slice(app.indexOf('function flushNoteSave('), app.indexOf('function scheduleSave(')), saves);
const firstSave = vm.runInContext('saveDraft()', saves);
assert.equal(vm.runInContext('saveDraft()', saves), firstSave);
vm.runInContext('finish()', saves);
await new Promise(resolve => setImmediate(resolve));
assert.equal(vm.runInContext('writes', saves), 2, 'Queued writes must drain before navigation resumes');
vm.runInContext('finish()', saves);
assert.equal(await firstSave, true);
vm.runInContext('persistCaseStore = async () => { throw new Error("disk full"); }', saves);
assert.equal(await vm.runInContext('saveDraft()', saves), false, 'Failure must prevent navigation from releasing unsaved assets');

const corrupt = vm.createContext({ localStorage: { getItem: () => '{broken', setItem: () => { throw new Error('ORIGINAL_OVERWRITTEN'); } } });
vm.runInContext(app.slice(0, app.indexOf('const PROFILE_STORE_KEY')), corrupt);
vm.runInContext(app.slice(app.indexOf('function loadCaseStore('), app.indexOf('function normalizeReportDocument(')), corrupt);
vm.runInContext('loadCaseStore()', corrupt);
assert.throws(() => vm.runInContext('writeCaseStore()', corrupt), /Originaldaten/);
console.log('Persistence: queued save completion, explicit failure result and corrupt-store write protection: ok');

const shapes = vm.createContext({ Object, Array, Number, Set, Error });
vm.runInContext('const moduleTypes={person:{},evidence:{}},STANDARD_ASSIGNMENT="";', shapes);
vm.runInContext(app.slice(app.indexOf('const caseFields ='), app.indexOf('const profileFieldKeys =')), shapes);
vm.runInContext(app.slice(app.indexOf('function validatePersistedProject('), app.indexOf('function normalizeProject(')), shapes);
const legacy = { id: 'legacy', version: 2, case: {}, modules: [{ id: 'one', type: 'person', values: {}, narrative: 'Manueller Text', images: [] }] };
const validate = candidate => { shapes.candidate = candidate; return vm.runInContext('validatePersistedProject(candidate)', shapes); };
validate(legacy);
for (const candidate of [
  { ...legacy, version: 7 },
  { ...legacy, modules: [{ ...legacy.modules[0], type: 'unknown-future-type' }] },
  { ...legacy, modules: [legacy.modules[0], legacy.modules[0]] },
  { ...legacy, modules: [{ ...legacy.modules[0], images: [{ id:'same' }, { id:'same' }] }] },
  { ...legacy, case: { caseNumber: { nested: 'would break dashboard' } } },
  { ...legacy, modules: [{ ...legacy.modules[0], images: [{ id:'sha', sha256: 42 }] }] },
  JSON.parse('{"case":{},"modules":[],"canvas":{"__proto__":{"x":1}}}'),
]) assert.throws(() => validate(candidate));
assert.equal(legacy.modules[0].narrative, 'Manueller Text');
console.log('Persisted schema: supported legacy accepted; future/unknown types, duplicate IDs and dangerous keys rejected without normalization loss: ok');

const profileSaves = vm.createContext({ Promise, JSON, Error, String });
vm.runInContext(`
const isDesktopApp=true,PROFILE_STORE_KEY='profiles',elements={saveStatus:{}};
let profileStore={profiles:[{id:'one'}]},profileSaveQueue=Promise.resolve(),writes=[],cache=[],messages=[],resolveWrite;
function assertStorageWritable(){} function showToast(message){messages.push(message);}
const localStorage={setItem:(key,value)=>cache.push(value)};
function desktopInvoke(command,payload){writes.push(payload.profilesJson);return new Promise(resolve=>{resolveWrite=resolve;});}
`, profileSaves);
vm.runInContext(errorTextSource, profileSaves);
vm.runInContext(app.slice(app.indexOf('async function persistProfiles('), app.indexOf('function defaultProfileValues(')), profileSaves);
const prun = code => vm.runInContext(code, profileSaves);
const profileFirst = prun('persistProfiles()');
await new Promise(resolve => setImmediate(resolve));
assert.equal(prun('writes.length'), 1);
assert.equal(prun('cache.length'), 0, 'A cache write must not precede native publication');
prun("profileStore={profiles:[{id:'two'}]}");
const profileSecond = prun('persistProfiles()');
await new Promise(resolve => setImmediate(resolve));
assert.equal(prun('writes.length'), 1, 'Concurrent profile saves must retain invocation order');
prun('resolveWrite()'); await profileFirst;
await new Promise(resolve => setImmediate(resolve));
assert.equal(prun('writes.length'), 2);
prun('resolveWrite()'); await profileSecond;
const cachedProfile = prun('cache.at(-1)');
prun('desktopInvoke=async()=>{throw new Error("synthetic disk full")};profileStore={profiles:[]}');
await assert.rejects(prun('persistProfiles()'), /disk full/);
assert.equal(prun('cache.at(-1)'), cachedProfile);
assert.equal(prun('elements.saveStatus.textContent'), 'Profil nicht gespeichert');
console.log('Profile persistence: serialized native-first writes, unchanged cache and visible error on native failure: ok');

const revisions = vm.createContext({ JSON, Object, Array, Date, Number, Error });
vm.runInContext('const cloneWithoutBinaries=value=>JSON.parse(JSON.stringify(value,(key,item)=>key==="dataUrl"?undefined:item));const projectAssets=item=>item.modules.flatMap(module=>[...module.images,...module.attachments].map(asset=>({asset})));', revisions);
vm.runInContext(app.slice(app.indexOf('function assertCompatibleDesktopCache('), app.indexOf('function sanitizeFilename(')), revisions);
const revision = { id:'qa',updatedAt:'2026-09-13T00:00:00.000Z',modules:[{narrative:'Native text',images:[{id:'a',missing:false}],attachments:[]}] };
revisions.native=revision;
revisions.cached=JSON.parse(JSON.stringify(revision));
revisions.cached.modules[0].images[0].dataUrl='data:image/png;base64,AQID';
delete revisions.cached.modules[0].images[0].missing;
vm.runInContext('assertCompatibleDesktopCache(cached,native)',revisions);
revisions.cached.modules[0].narrative='Unsaved manual text';
assert.throws(()=>vm.runInContext('assertCompatibleDesktopCache(cached,native)',revisions), error=>error.code==='STORAGE_CACHE_DIVERGENCE');
revisions.cached.updatedAt='2026-09-13T00:00:01.000Z';
assert.throws(()=>vm.runInContext('assertCompatibleDesktopCache(cached,native)',revisions), error=>error.code==='STORAGE_CACHE_DIVERGENCE');
revisions.cached.updatedAt='2026-09-12T23:59:59.000Z';
vm.runInContext('assertCompatibleDesktopCache(cached,native)',revisions);
console.log('Native startup: equal/newer unsaved cache is protected; hydration flags ignored; newer committed native revision wins: ok');

for (const mode of ['native-success', 'native-failure', 'native-quota', 'browser-quota']) {
  const archiving = vm.createContext({ Promise, JSON, Date, Object, Error });
  vm.runInContext(`
    const isDesktopApp=${mode !== 'browser-quota'}, storageLoadFailed=false, fullBackupActive=false, importInFlight=false, activeAssetImports=0;
    const item={id:'qa',archived:false,updatedAt:'2020-01-01T00:00:00.000Z',modules:[],case:{}};
    const caseStore={cases:[item]},document={body:{inert:false}},elements={saveStatus:{}};
    let nativeWrites=0, cache=[],messages=[],finishWrite,failWrite;
    function showToast(message){messages.push(message);} function renderDashboard(){}
    async function saveDraft(){return true;}
    async function persistProjectData(snapshot){
      nativeWrites++; return new Promise((resolve,reject)=>{finishWrite=resolve;failWrite=reject;});
    }
    function writeCaseStore(){${mode.endsWith('quota') ? 'throw new Error("synthetic quota")' : 'cache.push(JSON.stringify(caseStore))'};}
  `, archiving);
  vm.runInContext(errorTextSource, archiving);
  vm.runInContext(app.slice(app.indexOf('let caseArchiveInFlight ='), app.indexOf('async function deleteCase(')), archiving);
  const arun = code => vm.runInContext(code, archiving);
  const change = arun('setCaseArchived("qa")');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(arun('item.archived'), false, 'No early in-memory publication');
  assert.equal(arun('cache.length'), 0, 'No cache write before native completion');
  assert.equal(arun('document.body.inert'), true);
  assert.equal(await arun('setCaseArchived("qa")'), false, 'No overlapping archive operation');
  assert.equal(arun('nativeWrites'), 1);
  arun(mode === 'native-failure' ? 'failWrite(new Error("synthetic disk full"))' : 'finishWrite()');
  assert.equal(await change, mode === 'native-success' || mode === 'native-quota');
  assert.equal(arun('item.archived'), mode === 'native-success' || mode === 'native-quota');
  assert.equal(arun('document.body.inert'), false);
  assert.equal(arun('caseArchiveInFlight'), false);
  if (mode === 'native-failure' || mode === 'browser-quota') {
    assert.equal(arun('item.updatedAt'), '2020-01-01T00:00:00.000Z');
    assert.equal(arun('cache.length'), 0);
    assert.equal(arun('elements.saveStatus.textContent'), 'Archivstatus nicht gespeichert');
    assert.equal(arun('messages.includes("Vorgang archiviert")'), false);
  }
  if (mode === 'native-quota') assert.equal(arun('elements.saveStatus.textContent'), 'Nativ gespeichert · Cachefehler');
}
vm.runInContext('caseArchiveInFlight=true', saves);
assert.equal(await vm.runInContext('saveDraft()', saves), false, 'Navigation/unload must not publish an old snapshot during archiving');
console.log('Archive persistence: native-first snapshot, visible native/cache failures, browser rollback and concurrent-action protection: ok');
