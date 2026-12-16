// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Synthetic WebKit typing probe; start PORT=4202 npm start first.
// Optional argument: an earlier app.js snapshot. Two frames separate inputs;
// elapsed time measures the sequence, not latency per keystroke.
import { webkit } from 'playwright';
import fs from 'node:fs/promises';

const browser = await webkit.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  if (process.argv[2]) {
    const body = await fs.readFile(process.argv[2], 'utf8');
    await page.route('**/app.js*', route => route.fulfill({ body, contentType: 'text/javascript' }));
  }
  await page.goto('http://127.0.0.1:4202');
  await page.waitForFunction(() => !document.body.inert);
  for (const count of [20, 50, 100, 200]) {
    console.log(await page.evaluate(async count => {
      const modules = Array.from({ length: count }, (_, i) => ({ id: `p${i}`, type: 'instagram', values: { username: `qa_${i}`, derivedFromId: i ? `p${i - 1}` : 'case-information-root' }, narrative: 'Manueller Text.', autoText: false, images: [], attachments: [] }));
      window.eval(`project=normalizeProject(${JSON.stringify({ id: 'typing-test', version: 6, case: { caseNumber: 'QA' }, modules, canvas: { coordinateVersion: 2, positions: Object.fromEntries(modules.map((m, i) => [m.id, { x: i % 10 * 500, y: Math.floor(i / 10) * 400 }])) } })});showWorkarea();setWorkView('canvas');openModuleDetails('p1','data');`);
      const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await settle();
      let replacements = 0;
      const observer = new MutationObserver(records => {
        for (const record of records) for (const node of record.removedNodes) if (node.matches?.('[data-graph-node]')) replacements++;
      });
      observer.observe(document.querySelector('#graphNodes'), { childList: true });
      const input = document.querySelector('#inspector [data-field="username"]');
      let handlerMs = 0;
      const start = performance.now();
      for (let i = 0; i < 20; i++) {
        input.value += 'x';
        const entered = performance.now();
        input.dispatchEvent(new Event('input', { bubbles: true }));
        handlerMs += performance.now() - entered;
        await settle();
      }
      const elapsedMs = performance.now() - start;
      observer.disconnect();
      await window.saveDraft();
      return { count, handlerMs, elapsedMs, replacedNodes: replacements };
    }, count));
  }
} finally { await browser.close(); }
