// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// Render the illustrated walkthroughs in an isolated offline page. No case storage or server.
import { readFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

const root = resolve(import.meta.dirname, "..");
const code = await readFile(resolve(root, "app-wiki.js"), "utf8");
const figures = Array.from(code.matchAll(/src: "(assets\/wiki\/[\w-]+\.png)",\s*caption: "[^"]+",\s*steps: (\[[\s\S]*?\n        \]),/g),
  ([, path, steps]) => ({ path, steps: JSON.parse(steps) }));
if (figures.length !== 9) throw new Error("Check wiki figure definitions.");
const icons = {
  folder: '<path fill="white" d="M7 17h17l6 7h27v29H7z"/><path fill="#94e4d6" d="M7 53l5-23h49l-5 23z"/><path d="M33 36v11m-5-5h10"/>',
  graph: '<path d="M12 32C32 32 28 13 48 13M12 32C32 32 28 51 48 51"/><circle fill="#94e4d6" cx="12" cy="32" r="8"/><rect x="41" y="6" width="18" height="14" rx="4" fill="white"/><rect x="41" y="44" width="18" height="14" rx="4" fill="#ffd491"/>',
  pen: '<path fill="white" d="M10 7h34v50H10z"/><path d="M18 18h18M18 26h11M18 47h8"/><path fill="#ffd491" d="M29 43l2-11L52 11l9 9-21 21zM46 17l9 9"/>',
  pdf: '<path fill="white" d="M13 5h25l13 13v41H13z"/><path d="M38 5v13h13M19 48h23"/><rect x="6" y="22" width="44" height="20" rx="4" fill="#ffb5a5"/><path d="M15 37V27h5q5 5 0 5h-5m12-5v10q13-5 0-10m11 10V27h6m-6 5h4" stroke-width="2"/>',
  search: '<circle cx="27" cy="27" r="19" fill="white"/><path d="M40 40l16 16" stroke-width="8"/><path d="M17 27h19M17 20h12M17 34h14" stroke="#14867f"/>',
  filter: '<path d="M7 15h50M7 32h50M7 49h50"/><g fill="white"><circle cx="21" cy="15" r="6"/><circle cx="45" cy="32" r="6"/><circle cx="30" cy="49" r="6" fill="#ffd491"/></g>',
  person: '<rect x="4" y="11" width="56" height="42" rx="6" fill="white"/><circle cx="21" cy="27" r="6" fill="#94e4d6"/><path d="M11 43q10-16 20 0M36 22h15M36 31h11M36 40h14"/>',
  pin: '<path d="M10 55l20-21"/><path fill="#ffd491" d="M16 27l9-1 16-12-2-4 5-5 16 16-5 5-4-2-12 16-1 10z"/>',
  photo: '<rect x="6" y="10" width="52" height="44" rx="5" fill="white"/><circle cx="42" cy="22" r="6" fill="#ffd491"/><path d="M7 46l15-19 13 15 7-7 15 15v3H7z" fill="#94e4d6"/>',
  link: '<path d="M25 42l-4 4a9 9 0 0 1-13-13l13-13q7-7 14 0m4 2 4-4a9 9 0 0 1 13 13L43 44q-7 7-14 0M21 43l22-22" stroke-width="5"/>',
  eye: '<path d="M3 32q29-40 58 0-29 40-58 0z" fill="white"/><circle cx="32" cy="32" r="11" fill="#94e4d6"/><circle cx="32" cy="32" r="3" fill="#173751"/>',
  list: '<rect x="11" y="6" width="42" height="52" rx="5" fill="white"/><path d="M28 20h16M28 32h12M28 44h16"/><path d="M20 20h1m-1 12h1m-1 12h1" stroke="#14867f" stroke-width="5"/>',
  check: '<circle cx="32" cy="32" r="24" fill="#94e4d6"/><path d="M19 32l9 9 17-19" stroke-width="5"/>',
  monitor: '<rect x="4" y="8" width="56" height="39" rx="4" fill="white"/><path d="M32 47v9M20 56h24M14 18h35M14 27h21M14 36h27"/>',
  windows: '<rect x="4" y="7" width="40" height="33" rx="4" fill="#94e4d6"/><rect x="20" y="23" width="40" height="33" rx="4" fill="white"/><path d="M21 32h38M31 40h17m-17 8h12"/>',
  sync: '<path d="M11 30a21 21 0 0 1 39-9l-1-12m1 12H38M53 34a21 21 0 0 1-39 9l1 12m-1-12h12" stroke-width="4"/>',
};
await mkdir(resolve(root, "assets/wiki"), { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 960, height: 212 }, deviceScaleFactor: 2 });
  for (const { path, steps } of figures) {
    const cards = steps.map(([icon, title], i) => {
      if (!icons[icon] || /[<&]/.test(title)) throw new Error(title);
      return `<section><div style="background:${["#d2e7fb","#c7f1e7","#ffebc5","#d8e6ff"][i]}">
      <svg viewBox="0 0 64 64" width="60" height="60" stroke="#173751" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${icons[icon]}</svg></div>
      <b>${title}</b></section>`;
    }).join("");
    await page.setContent(`<style>
      body{margin:0;display:flex;background:linear-gradient(112deg,#eef6ff,#f7fbff 50%,#edf9f5);font:20px system-ui;color:#173751}
      section{position:relative;flex:1;text-align:center;padding-top:18px}
      div{border-radius:26px;margin:auto auto 10px;width:84px;height:80px;display:grid;place-items:center}
      section:not(:last-child):after{content:"";position:absolute;top:57px;right:-33%;width:66%;height:2px;background:#a5c3d6}
      section:not(:last-child):before{content:"";position:absolute;top:52px;right:-33%;width:10px;height:10px;border:solid #537f99;border-width:2px 2px 0 0;transform:rotate(45deg);z-index:1}
      b{white-space:nowrap}body:before{content:"";position:absolute;top:169px;left:8%;width:84%;border-bottom:2px dotted #b1cadb}
    </style>${cards}`);
    if (await page.evaluate(() => [...document.querySelectorAll('b')].some(b => b.offsetWidth >= b.parentElement.clientWidth))) throw new Error(path);
    await page.screenshot({path:resolve(root,path)});
  }
} finally { await browser.close(); }
