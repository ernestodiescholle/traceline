// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');
assert.deepEqual((await readdir(new URL('assets/', root))).sort(), ['app-icon.svg', 'qa.png', 'wiki']);
assert.deepEqual((await readdir(new URL('assets/wiki/', root))).sort(), [
  '01-dashboard.png', '02-workspaces.png', '03-canvas.png', '04-inspector.png',
  '05-evidence-gallery.png', '06-report-editor.png', '07-dual-monitor.png', '08-settings.png', '09-documentation.png',
  'ui-beleggalerie.png', 'ui-canvas-uebersichten.png', 'ui-dashboard-mehr.png', 'ui-details-quelle.png',
  'ui-dokumentation.png', 'ui-dual-monitor.png', 'ui-einstellungen.png', 'ui-exporteinstellungen.png',
  'ui-html-export.png', 'ui-profile.png',
]);
assert.doesNotMatch(await read('index.html'), /sampleMenu|dashboard(?:Doc|ExampleProject)Button|Musterfälle/);
assert.doesNotMatch(await read('src-tauri/src/lib.rs'), /save_packaged_osint_example/);
const scripts = await Promise.all(['app.js', 'app-storage.js', 'app-documentation.js', 'investigation-report.js'].map(read));
// Earlier organisation-specific header wording must not come back. The words
// are compared as hashes, so the check does not repeat them.
const retiredWords = new Set(["68465f202c48254b", "3dbc603b7f04e116", "fcfbd252fb365ca5", "d93b9fff8d98f0f4", "ad370ed99b189921"]);
const wordHash = word => createHash('sha256').update(word).digest('hex').slice(0, 16);
for (const source of scripts) {
  assert.doesNotMatch(source, /openExampleCase|openExampleProject/u);
  for (const word of source.toLowerCase().match(/\p{L}+/gu) || []) assert.ok(!retiredWords.has(wordHash(word)), 'Organisationsbezogene Kopfzeile im Quelltext');
}
const cache = vm.runInNewContext(await read('sw.js') + '\nCURRENT_ASSETS', {self:{addEventListener(){}}});
for (const url of cache) {
  assert.doesNotMatch(url, /demo|muster|logo\.jpeg|qa\.png/i);
  await stat(new URL(url, root));
}
// Offline, the page finds only the exact addresses it asks for, version included.
const requested = [...(await read('index.html')).matchAll(/(?:src|href)="(?:\.\/)?([^"?]+\?v=\d+)"/g)].map(match => `./${match[1]}`);
assert.ok(requested.length);
assert.deepEqual(requested.filter(url => !cache.includes(url)), [], 'Offline-Speicher und index.html laden verschiedene Versionen');
console.log('Public build asset allowlist and offline cache verified.');
