// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Read-only HTML export of the research canvas (0.18.2): the full-screen
// canvas as one self-contained file, like an image export but zoomable. The
// app supplies sanitized canvas markup and its stylesheet; this module adds
// the frame, a strict CSP and the small pan/zoom script. No network access.
(function (root) {
  "use strict";

  const FRAME_STYLE = `
html, body { margin: 0; height: 100%; overflow: hidden; background: var(--canvas-bg, #f8fafc); }
body.canvas-export .graph-viewport.export-viewport { position: fixed; inset: 0; height: auto; min-height: 0; overflow: hidden; cursor: grab; touch-action: none; }
body.canvas-export .graph-viewport.export-viewport.panning { cursor: grabbing; }
body.canvas-export .graph-node, body.canvas-export .graph-edge-label { cursor: inherit; }
.export-bar { position: fixed; z-index: 20; left: 12px; top: 12px; max-width: calc(100vw - 280px); padding: 7px 12px; border-radius: 10px; background: rgba(22,50,74,.92); color: #fff; font: 12.5px/1.35 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
.export-bar strong { font-size: 14px; margin-right: 8px; }
.export-controls { position: fixed; z-index: 20; right: 12px; top: 12px; display: flex; gap: 6px; }
.export-controls button { min-width: 34px; padding: 6px 10px; border: 1px solid #c6d3dd; border-radius: 9px; background: #fff; color: #16324a; font: 600 13px -apple-system, "Segoe UI", Roboto, Arial, sans-serif; cursor: pointer; }
.export-controls button:hover { background: #eef4f8; }
.export-details { position: fixed; z-index: 30; top: 56px; right: 12px; bottom: 12px; width: min(400px, calc(100vw - 24px)); box-sizing: border-box; overflow: auto; padding: 14px 16px 18px; border: 1px solid #c6d3dd; border-radius: 12px; background: #fff; color: #16324a; box-shadow: 0 12px 32px rgba(22,50,74,.18); font: 13px/1.45 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; overflow-wrap: anywhere; }
.export-details[hidden] { display: none; }
.export-details header { display: flex; gap: 10px; align-items: flex-start; justify-content: space-between; margin-bottom: 10px; }
.export-details header small { display: block; color: #5b6f80; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
.export-details h2 { margin: 2px 0 0; font-size: 17px; line-height: 1.3; }
.export-details h3 { margin: 16px 0 6px; font-size: 12px; color: #5b6f80; text-transform: uppercase; letter-spacing: .04em; }
.export-details header button { flex: none; min-width: 32px; min-height: 32px; border: 1px solid #c6d3dd; border-radius: 8px; background: #fff; color: #16324a; font-size: 20px; font-weight: 600; line-height: 1; cursor: pointer; }
.export-details dl { margin: 0; }
.export-details dl div { padding: 6px 0; border-top: 1px solid #e3eaf0; }
.export-details dt { color: #5b6f80; font-size: 11px; font-weight: 700; }
.export-details dd { margin: 2px 0 0; white-space: pre-wrap; user-select: text; }
.export-details .export-note { margin: 0; padding: 8px 10px; border-radius: 8px; background: #fff7e0; white-space: pre-wrap; }
.export-details .export-link { display: block; width: 100%; margin: 0 0 6px; padding: 7px 10px; border: 1px solid #c6d3dd; border-radius: 8px; background: #f6f9fb; color: #16324a; font: inherit; text-align: left; cursor: pointer; }
.export-details .export-link:hover, .export-details header button:hover { background: #eef4f8; }
.export-details figure { margin: 0 0 10px; }
.export-details img { display: block; max-width: 100%; height: auto; border: 1px solid #e3eaf0; border-radius: 6px; }
.export-details figcaption, .export-details .export-file span { display: block; color: #5b6f80; font-size: 11.5px; }
.export-details .export-file { margin: 0 0 8px; }
.export-details button:focus-visible, body.canvas-export .graph-node:focus-visible { outline: 3px solid #2f6fa3; outline-offset: 2px; }
body.canvas-export .graph-node.export-selected { outline: calc(3px / var(--export-scale, 1)) solid #2f6fa3; outline-offset: calc(3px / var(--export-scale, 1)); box-shadow: 0 0 0 calc(9px / var(--export-scale, 1)) rgba(47,111,163,.22); }
@media print { .export-bar, .export-controls, .export-details { display: none; } }
`;

  // Runs inside the exported file: pan, zoom, "Alles anzeigen" and the
  // read-only details of a clicked card (DOM text only, no markup).
  const VIEWER_SCRIPT = `(() => {
  "use strict";
  const viewport = document.getElementById("viewport"), surface = document.getElementById("surface");
  const box = { x: Number(viewport.dataset.minX), y: Number(viewport.dataset.minY), w: Number(viewport.dataset.width), h: Number(viewport.dataset.height) };
  let scale = 1, tx = 0, ty = 0, start = null;
  const apply = () => { surface.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + scale + ")"; surface.style.setProperty("--export-scale", String(scale)); };
  const fit = () => {
    const w = viewport.clientWidth, h = viewport.clientHeight, pad = 48;
    scale = Math.max(.05, Math.min(1.2, (w - pad * 2) / box.w, (h - pad * 2) / box.h));
    tx = (w - box.w * scale) / 2 - box.x * scale; ty = (h - box.h * scale) / 2 - box.y * scale; apply();
  };
  const zoomAt = (factor, cx, cy) => {
    const next = Math.max(.05, Math.min(3, scale * factor));
    tx = cx - (cx - tx) * next / scale; ty = cy - (cy - ty) * next / scale; scale = next; apply();
  };
  viewport.addEventListener("wheel", event => {
    event.preventDefault();
    const rect = viewport.getBoundingClientRect();
    zoomAt(Math.exp(-event.deltaY * (event.ctrlKey ? .01 : .0015)), event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });
  // A press without movement on a card opens its details; any drag pans.
  viewport.addEventListener("pointerdown", event => { if (event.button !== 0) return; start = { x: event.clientX, y: event.clientY, tx, ty, node: event.target.closest ? event.target.closest("[data-graph-node]") : null, moved: false }; viewport.setPointerCapture(event.pointerId); viewport.classList.add("panning"); });
  viewport.addEventListener("pointermove", event => { if (!start) return; if (Math.abs(event.clientX - start.x) + Math.abs(event.clientY - start.y) > 4) start.moved = true; tx = start.tx + event.clientX - start.x; ty = start.ty + event.clientY - start.y; apply(); });
  const stop = () => { start = null; viewport.classList.remove("panning"); };
  viewport.addEventListener("pointerup", () => { const press = start; stop(); if (press && !press.moved) { if (press.node) show(press.node.dataset.graphNode); else close(); } });
  viewport.addEventListener("pointercancel", stop);
  const middle = () => [viewport.clientWidth / 2, viewport.clientHeight / 2];
  for (const button of document.querySelectorAll(".export-controls button")) button.tabIndex = 0;
  document.querySelector("[data-zoom-out]").addEventListener("click", () => zoomAt(1 / 1.25, ...middle()));
  document.querySelector("[data-zoom-in]").addEventListener("click", () => zoomAt(1.25, ...middle()));
  document.querySelector("[data-fit]").addEventListener("click", fit);
  const parse = () => { try { return JSON.parse(document.getElementById("entityDetails").textContent || "[]"); } catch { return []; } };
  const data = new Map(parse().map(item => [item.id, item]));
  const panel = document.getElementById("details");
  const nodes = [...document.querySelectorAll("[data-graph-node]")];
  const nodeOf = id => nodes.find(node => node.dataset.graphNode === id);
  const make = (tag, className, text) => { const element = document.createElement(tag); if (className) element.className = className; if (text != null) element.textContent = String(text); return element; };
  const fileSize = bytes => bytes >= 1048576 ? (bytes / 1048576).toFixed(1).replace(".", ",") + " MB" : bytes >= 1024 ? Math.round(bytes / 1024) + " KB" : bytes + " B";
  let selected = null;
  function close() {
    if (panel.hidden) return;
    panel.hidden = true;
    const back = selected;
    if (selected) selected.classList.remove("export-selected");
    selected = null;
    if (back) back.focus({ preventScroll: true });
  }
  function center(id) {
    const node = nodeOf(id);
    if (!node) return;
    const width = viewport.clientWidth - (panel.hidden ? 0 : panel.offsetWidth + 24);
    tx = width / 2 - (node.offsetLeft + node.offsetWidth / 2) * scale;
    ty = viewport.clientHeight / 2 - (node.offsetTop + node.offsetHeight / 2) * scale;
    apply();
  }
  function show(id) {
    const item = data.get(id);
    if (!item) return;
    if (selected) selected.classList.remove("export-selected");
    selected = nodeOf(id) || null;
    if (selected) selected.classList.add("export-selected");
    panel.replaceChildren();
    const header = make("header"), heading = make("div"), closeButton = make("button", "", "×");
    heading.append(make("small", "", item.kind || ""), make("h2", "", item.title || "Ohne Bezeichnung"));
    closeButton.type = "button";
    closeButton.tabIndex = 0;
    closeButton.setAttribute("aria-label", "Details schließen");
    closeButton.addEventListener("click", close);
    header.append(heading, closeButton);
    panel.append(header);
    const fields = Array.isArray(item.fields) ? item.fields : [];
    if (fields.length) {
      const list = make("dl");
      for (const field of fields) { const row = make("div"); row.append(make("dt", "", field.label), make("dd", "", field.value)); list.append(row); }
      panel.append(list);
    } else panel.append(make("p", "", "Keine Angaben hinterlegt."));
    const section = (title, children) => { if (!children.length) return; const block = make("section"); block.append(make("h3", "", title), ...children); panel.append(block); };
    if (item.note) section("Interne Notiz", [make("p", "export-note", item.note)]);
    section("Verbindungen", (item.relations || []).map(relation => {
      const button = make("button", "export-link", (relation.direction === "out" ? "→ " : "← ") + (relation.title || "Ohne Bezeichnung") + (relation.label ? " · " + relation.label : ""));
      button.type = "button";
      button.tabIndex = 0;
      button.addEventListener("click", () => { show(relation.id); center(relation.id); });
      return button;
    }));
    section("Bilder", (item.images || []).filter(image => /^data:image\\/(?:jpeg|png|webp|gif);base64,/.test(String(image.src))).map(image => {
      const figure = make("figure"), picture = make("img");
      picture.src = image.src;
      picture.alt = image.name || "";
      figure.append(picture);
      if (image.name) figure.append(make("figcaption", "", image.name));
      return figure;
    }));
    section("Belege", (item.attachments || []).map(file => {
      const entry = make("p", "export-file");
      entry.append(make("strong", "", file.name || "Datei"), make("span", "", [file.type, file.size ? fileSize(file.size) : "", file.sha256 ? "SHA-256 " + file.sha256 : ""].filter(Boolean).join(" · ")));
      return entry;
    }));
    panel.hidden = false;
    panel.scrollTop = 0;
    closeButton.focus({ preventScroll: true });
    // Keep the chosen card visible beside the panel.
    if (selected) {
      const card = selected.getBoundingClientRect(), side = panel.getBoundingClientRect();
      if (card.right > side.left - 8 || card.left < 0 || card.top < 0 || card.bottom > innerHeight) center(id);
    }
  }
  for (const node of nodes) {
    if (!data.has(node.dataset.graphNode)) continue;
    node.tabIndex = 0;
    node.setAttribute("role", "button");
    node.setAttribute("aria-label", "Details: " + (data.get(node.dataset.graphNode).title || "Entität"));
    node.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); show(node.dataset.graphNode); } });
  }
  window.addEventListener("keydown", event => {
    if (event.key === "Escape") close();
    else if (!panel.contains(document.activeElement) && event.key === "0") fit();
    else if (event.key === "+" || event.key === "=") zoomAt(1.25, ...middle());
    else if (event.key === "-") zoomAt(1 / 1.25, ...middle());
  });
  window.addEventListener("resize", fit);
  fit();
})();`;

  function escapeText(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  }

  // Entity details travel as inert JSON. "<" is escaped so no value can close
  // the data block; the viewer only ever writes them as textContent.
  function detailJson(details) {
    return JSON.stringify(details).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  }

  // Never let embedded app CSS close the style element.
  function safeCss(css) {
    return String(css || "").replace(/<\/style/gi, "<\\/style");
  }

  // view = { meta, css, groups, edges, nodes, labels, bounds, textScale }; the
  // markup fields are already sanitized canvas markup from the app.
  // sha256Base64(text) → Promise<string> (WebCrypto in the app, node:crypto in tests).
  async function render(view, sha256Base64) {
    const meta = view.meta || {}, bounds = view.bounds || { minX: 0, minY: 0, width: 800, height: 600 };
    const scriptHash = await sha256Base64(VIEWER_SCRIPT);
    // Inline styles carry canvas positions; scripts stay pinned to one hash and
    // nothing may be loaded from anywhere (images only as data: URLs).
    const csp = `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'sha256-${scriptHash}'; base-uri 'none'; form-action 'none'; frame-src 'none'`;
    const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
    const details = Array.isArray(view.details) ? view.details : [];
    return `<!doctype html>
<html lang="de" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="robots" content="noindex">
<title>${escapeText(`Recherche-Canvas ${meta.caseTitle || ""}`.trim())}</title>
<style>${safeCss(view.css)}</style>
<style>${FRAME_STYLE}</style>
</head>
<body class="canvas-fullscreen canvas-export">
<div class="export-bar"><strong>${escapeText(meta.caseTitle || "Recherche-Canvas")}</strong>Exportiert am ${escapeText(meta.exportedAtLabel || "")} · Nur-Lese-Ansicht${meta.includesInternal ? " · mit internen Notizen" : ""}${details.length ? " · Entität anklicken für Details" : ""}</div>
<div class="export-controls"><button type="button" data-zoom-out title="Verkleinern">−</button><button type="button" data-zoom-in title="Vergrößern">+</button><button type="button" data-fit title="Gesamten Canvas einpassen (0)">Alles anzeigen</button></div>
<div class="graph-viewport export-viewport" id="viewport" data-min-x="${number(bounds.minX)}" data-min-y="${number(bounds.minY)}" data-width="${number(bounds.width)}" data-height="${number(bounds.height)}">
<div class="graph-surface" id="surface" style="--canvas-text-scale:${number(view.textScale) || 1}">
<div id="canvasGroups">${view.groups || ""}</div>
<svg class="graph-edges" aria-hidden="true">${view.edges || ""}</svg>
<div id="graphNodes">${view.nodes || ""}</div>
<svg class="graph-edges graph-edge-overlay" aria-hidden="true">${view.labels || ""}</svg>
</div>
</div>
<aside class="export-details" id="details" aria-label="Details zur Entität" hidden></aside>
<script type="application/json" id="entityDetails">${detailJson(details)}</script>
<script>${VIEWER_SCRIPT}</script>
</body>
</html>
`;
  }

  root.CanvasExport = Object.freeze({ render, escapeText, safeCss, detailJson, FRAME_STYLE, VIEWER_SCRIPT });
})(typeof window !== "undefined" ? window : globalThis);
