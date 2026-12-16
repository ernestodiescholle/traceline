// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Static checks for the read-only HTML canvas export (0.18.2). Synthetic data only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const context = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../canvas-export.js', import.meta.url), 'utf8'), context);
const E = context.CanvasExport;
const hash = async text => createHash('sha256').update(text).digest('base64');
const hostile = '</style></script><script>alert(1)</script>';

const html = await E.render({ meta: { caseTitle: hostile, exportedAtLabel: '1. Januar 2026' }, css: `.x{color:red}${hostile}`,
  nodes: '<article class="graph-node"></article>', groups: '', edges: '', labels: '', textScale: 'x', bounds: { minX: 'a', minY: 1, width: 10, height: 10 },
  details: [{ id: 'n1', kind: 'Person', title: hostile, fields: [{ label: 'Name', value: hostile }], images: [{ src: 'javascript:alert(3)' }] }] }, hash);
const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/u.exec(html)[1];
assert.match(csp, /default-src 'none'/u);
assert.match(csp, /img-src data:/u);
assert.match(csp, /frame-src 'none'/u);
assert.ok(csp.includes(`script-src 'sha256-${await hash(E.VIEWER_SCRIPT)}'`), 'only the viewer script may run');
assert.doesNotMatch(csp, /unsafe-eval|https?:|script-src[^;]*unsafe-inline/u);
// Style element content is raw text up to "</style"; outside it only one script exists.
assert.equal((html.match(/<\/style>/giu) || []).length, 2, 'embedded CSS cannot close its style element');
const outsideStyles = html.replace(/<style>[\s\S]*?<\/style>/giu, '');
assert.equal((outsideStyles.match(/<script(?![^>]*type="application\/json")\b/giu) || []).length, 1, 'exactly one executable script');
// Details are an inert JSON data block that no value can close.
const dataBlock = /<script type="application\/json" id="entityDetails">([\s\S]*?)<\/script>/u.exec(outsideStyles)[1];
assert.ok(!dataBlock.includes('<'), 'no markup inside the data block');
assert.equal(JSON.parse(dataBlock)[0].fields[0].value, hostile, 'values survive unchanged as data');
assert.equal((outsideStyles.match(/<\/script>/giu) || []).length, 2, 'only the data block and the viewer close a script');
assert.ok(!outsideStyles.includes('<script>alert') && outsideStyles.includes('&lt;script&gt;alert(1)'), 'the title is shown as text, never as a script');
assert.match(html, /data-min-x="0"/u, 'non-numeric bounds are neutralized');
assert.match(html, /--canvas-text-scale:1"/u);
assert.doesNotMatch(E.VIEWER_SCRIPT, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|fetch\(|XMLHttpRequest|import\(|location|window\.open/u, 'viewer only pans, zooms and writes text');
assert.match(E.VIEWER_SCRIPT, /data:image\\\/\(\?:jpeg\|png\|webp\|gif\);base64,/u, 'detail images only as data: images');
console.log('Canvas HTML export: CSP pinning, escaping, inert detail data and text-only viewer: ok');
