// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readAppSource } from './app-source.mjs';

// Exercise the real sanitizer's DOM operations without a network or a browser
// dependency. Native parsing, sandbox navigation and layout are also checked
// in the documented browser release test; this small DOM double tests policy.
const source = readAppSource();
assert.doesNotMatch(source, /sandbox="[^"]*allow-scripts/);
assert.match(source, /script-src 'none'; object-src 'none'; form-action 'none'/);
assert.match(source, /sanitizeHtmlPreview\(attachment\.textPreview/);
assert.match(source, /meta\[http-equiv\], animate, animateMotion, animateTransform, set/);
class Element {
  constructor(localName, attributes = {}) { this.localName = localName; this.attributes = Object.entries(attributes).map(([name, value]) => ({ name, value })); }
  removeAttribute(name) { this.attributes = this.attributes.filter(a => a.name !== name); }
  setAttribute(name, value) { this.removeAttribute(name); this.attributes.push({ name, value }); }
  get(name) { return this.attributes.find(a => a.name === name)?.value; }
  remove() { this.removed = true; }
}
let document;
const context = vm.createContext({
  DOMParser: class { parseFromString() { return document; } },
  escapeHtml: value => value.replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
});
vm.runInContext(source.slice(source.indexOf('function sanitizeHtmlPreview('), source.indexOf('async function createAttachment(')), context);
for (const embedded of [false, true]) {
  const elements = [new Element('a', { href: '#impressum', target: '_top', onclick: 'bad()' }), new Element('a', { href: '#missing' }), new Element('a', { href: 'https://external.example/#impressum' }), new Element('a', { href: 'javascript:bad()' }), new Element('a', { href: '//external.example' }), new Element('img', { src: 'https://external.example/a.png', onerror: 'bad()' }), new Element('img', { src: 'data:image/png;base64,AA==' }), new Element('form', { action: 'https://external.example', onsubmit: 'bad()' })];
  elements.push(new Element('a', { 'xlink:href': 'https://external.example' }));
  const removed = [new Element('base'), new Element('script'), new Element('iframe'), new Element('link'), new Element('animate'), new Element('set')];
  const head = [];
  document = { querySelectorAll: selector => selector === '*' ? elements : removed, getElementById: id => id === 'impressum' ? {} : null, createElement: name => new Element(name), head: { prepend: element => head.unshift(element) }, documentElement: { outerHTML: 'sanitized' } };
  assert.equal(vm.runInContext(`sanitizeHtmlPreview('untrusted', ${embedded})`, context), 'sanitized');
  assert.equal(elements[0].get('href'), '#impressum');
  assert.equal(elements[0].get('target'), undefined);
  assert.equal(elements[0].get('onclick'), undefined);
  for (const element of elements.slice(1, 5)) assert.equal(element.get('href'), undefined);
  assert.equal(elements[5].get('src'), undefined);
  assert.equal(elements[5].get('onerror'), undefined);
  assert.equal(elements[6].get('src'), embedded ? 'data:image/png;base64,AA==' : undefined);
  assert.equal(elements[7].get('action'), undefined);
  assert.equal(elements[8].get('xlink:href'), undefined);
  assert.ok(removed.every(e => e.removed));
  assert.equal(head[0].get('href'), 'about:srcdoc', 'Fragments must not inherit the application URL.');
  assert.match(head[1].get('content'), /default-src 'none'/);
}
const graphContext = vm.createContext({
  localAssetSource: String, moduleCategoryForType: () => 'Web & Technik',
  graphNodeSurfacePosition: () => ({ x: 0, y: 0 }), graphEntityDetails: () => [], docCardColor: module => module.values.canvasColor || '', isDocumentationCase: () => false, modulePresetKey: () => '', canvasNodeMinimums: () => ({ width: 300, height: 170 }), graphAttachmentPreview: () => '<preview>document</preview>', attachmentKind: () => 'html', attachmentExtension: () => 'html', graphConnectionPorts: () => '', moduleDisplayIcon: () => 'W', moduleDisplayLabel: () => 'Webseite', moduleTitle: () => 'Portfolio', escapeHtml: String, hasOsintReport: () => true, selectedModuleId: null, selectedCanvasNodeIds: new Set(), connectingFromId: null,
});
vm.runInContext(source.slice(source.indexOf('const OSINT_TYPE_COLORS'), source.indexOf('function graphConnectionMarkup(')), graphContext);
vm.runInContext(source.slice(source.indexOf('function attachmentPreviewKind('), source.indexOf('const extractedPreviewCache')), graphContext);
vm.runInContext(source.slice(source.indexOf('const canvasEvidenceSelection ='), source.indexOf('function bindEvidencePreview(')), graphContext);
graphContext.fixture = { id: 'test', type: 'urlEntity', values: {}, images: [{ dataUrl: 'data:image/png;base64,AA==' }], attachments: [{ id: 'html', name: 'page.html', previewKind: 'html' }] };
let markup = vm.runInContext('graphNodeTemplate(fixture)', graphContext);
assert.match(markup, /<figure/);
assert.match(markup, /HTML im Canvas öffnen/);
graphContext.fixture.values.documentPreviewOpen = true;
markup = vm.runInContext('graphNodeTemplate(fixture)', graphContext);
assert.match(markup, /<preview>document/);
assert.doesNotMatch(markup, /<figure/);
assert.equal(graphContext.fixture.images.length, 1, 'Preview must never discard the report screenshot.');
vm.runInContext(source.slice(source.indexOf('function escapeHtml('), source.indexOf('function formatDate(')), graphContext);
graphContext.fixture.id = 'test" onmouseover="INJECTED';
markup = vm.runInContext('graphNodeTemplate(fixture)', graphContext);
assert.doesNotMatch(markup, /data-graph-node="test" onmouseover=/);
assert.match(markup, /test&amp;|test&quot;/);
console.log('HTML preview policy: local fragments, fixed srcdoc base, removed external navigation/events; mixed screenshot/document node: ok');
