// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readAppSource, END_OF_FILE } from './app-source.mjs';

const app = readAppSource();
const extract = (start, end) => app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
assert.match(app, /addEventListener\("beforeprint", \(\) => renderPrintReport\(\)\)/, 'A beforeprint Event is not report data.');

// Two imported cases may legitimately carry the same attachment ID. Their
// previews must never share content merely because those IDs are equal.
const preview = vm.createContext({});
vm.runInContext(app.match(/const docxPreviewCache = [^;]+;[\s\S]*?const htmlPreviewCache = [^;]+;/)[0], preview);
vm.runInContext(`const first = {id:'same'}, second = {id:'same'};
htmlPreviewCache.set(first, 'case A'); htmlPreviewCache.set(second, 'case B');`, preview);
assert.equal(vm.runInContext("htmlPreviewCache.get(first)", preview), 'case A');
assert.doesNotMatch(app, /(?:docx|pdf|html)PreviewCache\.(?:get|set|has|delete)\(attachment\.id/, 'Preview identity must include the attachment object, not only its reusable ID.');

let activeCase = { id: 'A', case: { caseNumber: 'A' }, modules: [] };
const saved = [];
const context = vm.createContext({ console: { error() {} }, structuredClone, Blob,
  fullBackupActive: false, activeReportExports: 0, isDesktopApp: true,
  get project() { return activeCase; },
  elements: { wordExportButton: { textContent: 'Word' } },
  validateForPrint: () => [], showToast() {}, clearExportResult() {}, showExportError() {}, alert() {},
  sanitizeFilename: x => x, hydrateProjectAssets: async () => {}, caseProfileLogo: () => null,
  collectReportData: () => ({ caseData: activeCase.case, modules: activeCase.modules }),
  chooseDesktopExportPath: async name => { activeCase = { id: 'B', case: { caseNumber: 'B' }, modules: [] }; return name; },
  createDocxReport: async (data) => { saved.push(data?.caseData.caseNumber || activeCase.case.caseNumber); return { blob: new Blob(['synthetic']), warnings: [] }; },
  desktopInvoke: async (command, args) => args.filePath, blobToBase64: async () => '', showExportResult() {},
});
if (app.includes('async function captureReportExportSnapshot(')) vm.runInContext(extract('async function captureReportExportSnapshot(', 'async function exportDocxReport('), context);
vm.runInContext(extract('function errorText(', 'function writeCaseStore('), context);
vm.runInContext(extract('async function exportDocxReport(', 'function printProject('), context);
await vm.runInContext('exportDocxReport()', context);
assert.deepEqual(saved, ['A'], 'A case switch while the save dialog is open must not export case B under case A’s filename.');
assert.equal(context.activeReportExports, 0);

// A validation failure must release the export lock just like a failed encoder.
context.validateForPrint = () => { throw new Error('synthetic validation failure'); };
await vm.runInContext('exportDocxReport()', context);
assert.equal(context.activeReportExports, 0);
assert.equal(context.elements.wordExportButton.disabled, false);

// Run the real PDF orchestration and HTML report renderer with a minimal DOM.
// No browser, actual case data, file system write or PDF encoder is involved.
async function pdfExportScenario({ desktop = true, cancel = false, imageFailure = '', validationFailure = false, encoderFailure = false } = {}) {
  let current = { id: 'A', case: { caseNumber: 'CASE-A', author: 'Author A' }, modules: [] };
  const oldCase = current;
  const stages = [], downloads = [], saves = [], encodings = [], errors = [];
  const button = { textContent: 'PDF speichern (.pdf)', disabled: false };
  const images = imageFailure ? [{
    complete: imageFailure === 'complete', naturalWidth: 0,
    addEventListener(event, callback) { if (event === 'error') queueMicrotask(callback); },
    removeEventListener() {},
  }] : [];
  const makeElement = () => {
    const node = {
      className: '', innerHTML: '', children: [], removed: false,
      append(child) { this.children.push(child); },
      remove() { this.removed = true; },
      querySelectorAll(selector) { return selector === 'img' ? images : []; },
    };
    node.classList = { add(...classes) { node.className += ` ${classes.join(' ')}`; } };
    return node;
  };
  const elements = { printReport: { innerHTML: 'CURRENT PRINT' }, previewContent: { innerHTML: 'CURRENT PREVIEW' } };
  const pdfContext = vm.createContext({
    console: { error() {} }, structuredClone, Blob, setTimeout, clearTimeout, fullBackupActive: false, activeReportExports: 0,
    isDesktopApp: desktop, get project() { return current; }, elements,
    document: { querySelector: () => button, createElement: makeElement, body: { append: stage => stages.push(stage) } },
    REPORT_LAYOUT: { marginMm: { top: 20, right: 20, bottom: 20, left: 20 } },
    validateForPrint() { if (validationFailure) throw new Error('synthetic validation failure'); return []; },
    showToast() {}, clearExportResult() {}, showExportResult() {}, alert() {},
    showExportError: message => errors.push(message), sanitizeFilename: value => value,
    hydrateProjectAssets: async () => {}, caseProfileLogo: () => null,
    collectReportData: () => ({ caseData: current.case, assignment: 'synthetic assignment', modules: [], reportParagraphs: [], reportIntro: '', reportConclusion: '', includeEvidenceAppendix: false, includeConfidenceScores: false }),
    chooseDesktopExportPath: async name => {
      current = { id: 'B', case: { caseNumber: 'CASE-B' }, modules: [] };
      oldCase.case.caseNumber = 'MUTATED AFTER SNAPSHOT';
      return cancel ? null : name;
    },
    organizationHeaderLines: () => [], profileLogoSource: () => '', renderInformationList: () => '',
    paragraphs: value => `<p>${value}</p>`, escapeHtml: value => String(value ?? ''),
    valueOrPlaceholder: value => value || '–', formatDate: value => value || '',
    keepPdfSectionLeadsTogether() {},
    html2pdf() {
      const worker = {
        set(options) { this.options = options; return this; },
        from(paper) { this.paper = paper; return this; },
        async outputPdf() {
          encodings.push({ fileName: this.options.filename, html: this.paper.innerHTML });
          if (encoderFailure) throw new Error('synthetic encoder failure');
          return new Blob(['synthetic PDF']);
        },
      };
      return worker;
    },
    desktopInvoke: async (_command, args) => { saves.push(args.filePath); return args.filePath; },
    blobToBase64: async () => '', downloadBlob: (_blob, fileName) => downloads.push(fileName),
  });
  vm.runInContext(fs.readFileSync(new URL('../report-pdf.js', import.meta.url), 'utf8'), pdfContext);
  const preloadImages = pdfContext.ReportPdf.preloadImages;
  pdfContext.ReportPdf = { preloadImages, async create(paper) {
    encodings.push({ html: paper.innerHTML });
    if (encoderFailure) throw new Error('synthetic encoder failure');
    return new Blob(['synthetic vector PDF']);
  } };
  vm.runInContext(extract('function renderPrintReport(', 'function renderConfidenceScores('), pdfContext);
  vm.runInContext(extract('async function captureReportExportSnapshot(', 'async function exportDocxReport('), pdfContext);
  vm.runInContext(extract('function errorText(', 'function writeCaseStore('), pdfContext);
  vm.runInContext(extract('async function exportPdfReport(', END_OF_FILE), pdfContext);
  await vm.runInContext('exportPdfReport()', pdfContext);
  assert.equal(pdfContext.activeReportExports, 0, 'Every PDF completion/failure/cancellation must release the export lock.');
  assert.equal(button.disabled, false);
  assert.equal(elements.printReport.innerHTML, 'CURRENT PRINT', 'A snapshot export must not overwrite the active case’s print DOM.');
  assert.equal(elements.previewContent.innerHTML, 'CURRENT PREVIEW', 'A snapshot export must not overwrite the active case’s visible preview.');
  assert.ok(stages.every(stage => stage.removed), 'Temporary PDF stages must be removed even on errors.');
  return { stages, downloads, saves, encodings, errors };
}

const pdfSuccess = await pdfExportScenario();
assert.deepEqual(pdfSuccess.saves, ['OSINT-Bericht_CASE-A.pdf']);
assert.equal(pdfSuccess.stages.length, 1);
assert.equal(pdfSuccess.encodings.length, 1);
assert.match(pdfSuccess.encodings[0].html, /CASE-A/);
assert.doesNotMatch(pdfSuccess.encodings[0].html, /CASE-B|MUTATED AFTER SNAPSHOT/);
assert.deepEqual(pdfSuccess.errors, []);
for (const imageFailure of ['complete', 'async']) {
  const result = await pdfExportScenario({ desktop: false, imageFailure });
  assert.equal(result.encodings.length, 0, 'Unreadable images must stop PDF creation before encoding.');
  assert.deepEqual(result.downloads, [], 'Unreadable images must never yield a nominally successful download.');
  assert.equal(result.stages.length, 1);
  assert.equal(result.errors.length, 1);
}
const pdfEncoderFailure = await pdfExportScenario({ desktop: false, encoderFailure: true });
assert.deepEqual(pdfEncoderFailure.downloads, []);
assert.equal(pdfEncoderFailure.errors.length, 1);
assert.equal(pdfEncoderFailure.stages.length, 1);
const pdfValidationFailure = await pdfExportScenario({ validationFailure: true });
assert.equal(pdfValidationFailure.stages.length, 0);
assert.equal(pdfValidationFailure.errors.length, 1);
const pdfCancelled = await pdfExportScenario({ cancel: true });
assert.equal(pdfCancelled.stages.length, 0);
assert.deepEqual(pdfCancelled.saves, []);
assert.deepEqual(pdfCancelled.errors, []);

// Exercise ensurePdfPreview itself, not just WeakMap primitives. Imported
// attachment IDs can repeat across cases, but PDF content and cleanup cannot.
async function pdfPreviewScenario(failure = '') {
  const counts = { loads: 0, destroyed: 0, cleaned: 0 };
  const pdfContext = vm.createContext({
    Uint8Array, pdfPreviewCache: new WeakMap(),
    fetchLocalAsset: async source => ({ arrayBuffer: async () => Uint8Array.of(source.charCodeAt(0)).buffer }),
    document: { createElement() {
      const canvasContext = {};
      return { getContext: () => canvasContext, toDataURL: () => `data:image/jpeg;base64,${canvasContext.label}` };
    } },
    loadPdfJs: async () => ({ getDocument({ data }) {
      counts.loads++;
      const label = String.fromCharCode(data[0]);
      return {
        promise: failure === 'load' ? Promise.reject(new Error('synthetic load failure')) : Promise.resolve({
          numPages: 1, async getPage() {
            return {
              getViewport: () => ({ width: 300, height: 200 }),
              render({ canvasContext }) {
                canvasContext.label = label;
                return { promise: failure === 'render' ? Promise.reject(new Error('synthetic render failure')) : Promise.resolve() };
              },
              cleanup() { counts.cleaned++; },
            };
          },
        }),
        async destroy() { counts.destroyed++; },
      };
    } }),
  });
  vm.runInContext(extract('function errorText(', 'function writeCaseStore('), pdfContext);
  vm.runInContext(extract('async function ensurePdfPreview(', 'async function openAttachmentPreview('), pdfContext);
  pdfContext.first = { id: 'same-id', dataUrl: 'A' };
  pdfContext.second = { id: 'same-id', dataUrl: 'B' };
  if (failure) {
    for (let attempt = 0; attempt < 2; attempt++) {
      await assert.rejects(vm.runInContext('ensurePdfPreview(first)', pdfContext), /synthetic/);
    }
    assert.equal(pdfContext.pdfPreviewCache.has(pdfContext.first), false, 'A failed preview must not be cached as successful.');
  } else {
    const first = await vm.runInContext('ensurePdfPreview(first)', pdfContext);
    const second = await vm.runInContext('ensurePdfPreview(second)', pdfContext);
    assert.equal(first.pages[0], 'data:image/jpeg;base64,A');
    assert.equal(second.pages[0], 'data:image/jpeg;base64,B');
    assert.equal(await vm.runInContext('ensurePdfPreview(first)', pdfContext), first, 'The same attachment object should reuse its own preview.');
  }
  assert.equal(counts.loads, 2);
  assert.equal(counts.destroyed, 2, 'All PDF loading tasks must be destroyed on success and failure.');
  assert.equal(counts.cleaned, failure === 'load' ? 0 : 2, 'Every obtained PDF page must be cleaned even when rendering fails.');
}
await pdfPreviewScenario();
await pdfPreviewScenario('load');
await pdfPreviewScenario('render');

// Invalid image data must fail decoding, never be inserted using invented
// dimensions into a nominally successful Office document.
let revoked = 0;
const imageContext = vm.createContext({ Uint8Array, Blob,
  fetchLocalAsset: async () => ({ ok: true, blob: async () => new Blob(['invalid'], { type: 'image/png' }) }),
  URL: { createObjectURL: () => 'blob:synthetic', revokeObjectURL: () => revoked++ },
  Image: class { set src(value) { queueMicrotask(() => this.onerror()); } },
});
vm.runInContext(extract('async function docxImagePayload(', 'async function createDocxReport('), imageContext);
await assert.rejects(vm.runInContext("docxImagePayload('data:synthetic', 'image/png')", imageContext), /Bild/);
assert.equal(revoked, 1);
console.log('Export isolation: DOCX/PDF snapshots, detached PDF DOM, failure cleanup, preview identity/lifecycle and corrupt image rejection: ok');
