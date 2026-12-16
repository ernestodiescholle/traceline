// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
(function(root) {
  const byteLimit = 256 * 1024, textLimit = 80000;
  function decode(bytes) {
    if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return new TextDecoder('windows-1252').decode(bytes); }
  }
  // Text-only RTF reader: no objects, fields, resources or HTML are executed.
  function rtf(raw) {
    const stack = []; let state = { skip: false, uc: 1, hidden: false }, out = '', fallback = 0;
    const ignored = new Set(['fonttbl','colortbl','stylesheet','info','pict','object','objdata','filetbl','datastore','themedata','xmlnstbl','header','footer','headerl','headerr','footerl','footerr','fldinst','generator','listtable','listoverridetable']);
    for (let i = 0; i < raw.length && out.length < textLimit; ) {
      const ch = raw[i++];
      if (ch === '{') { if (stack.length >= 128) throw new Error('RTF zu tief verschachtelt'); stack.push({...state}); continue; }
      if (ch === '}') { state = stack.pop() || {skip:false,uc:1,hidden:false}; continue; }
      if (ch !== '\\') { if (ch === '\r' || ch === '\n') continue; if (fallback) fallback--; else if (!state.skip && !state.hidden) out += ch; continue; }
      if (raw[i] === '*') { state.skip = true; i++; continue; }
      let value = '';
      if (raw[i] === "'") {
        const hex = raw.slice(i + 1, i + 3); i += 3;
        if (/^[a-f\d]{2}$/i.test(hex)) value = new TextDecoder('windows-1252').decode(Uint8Array.of(parseInt(hex,16)));
      } else if (/[\\{}~_-]/.test(raw[i] || '')) {
        const escaped = raw[i++]; value = escaped === '~' ? '\u00a0' : escaped === '_' ? '-' : escaped === '-' ? '' : escaped;
      } else {
        const match = /^([a-z]+)(-?\d+)? ?/i.exec(raw.slice(i));
        if (!match) { i++; continue; }
        i += match[0].length; const word = match[1].toLowerCase(), n = Number(match[2]);
        if (ignored.has(word)) state.skip = true;
        if (word === 'bin') { i += Math.max(0, Math.min(raw.length - i, n || 0)); continue; }
        if (word === 'uc') state.uc = Math.max(0, Math.min(16, n || 0));
        if (word === 'v') state.hidden = match[2] !== '0';
        if (word === 'u') { if (!state.skip && !state.hidden) out += String.fromCharCode(n < 0 ? n + 65536 : n); fallback = state.uc; continue; }
        if (word === 'par' || word === 'line') value = '\n';
        if (word === 'tab') value = '\t';
        if (word === 'emdash' || word === 'endash') value = '–';
        if (word === 'bullet') value = '•';
      }
      if (fallback && value) fallback--; else if (!state.skip && !state.hidden) out += value;
    }
    return out;
  }
  function preview(bytes, isRtf = false, totalBytes = bytes.length) {
    const limited = bytes.subarray(0, byteLimit);
    const decoded = decode(limited);
    const text = isRtf ? rtf(decoded) : decoded;
    return text.slice(0, textLimit).replace(/\u0000/g, '') + (totalBytes > byteLimit || text.length >= textLimit ? '\n\n[Vorschau gekürzt – Originaldatei bleibt vollständig erhalten.]' : '');
  }
  root.AttachmentText = { byteLimit, textLimit, decode, rtf, preview };
})(globalThis);
