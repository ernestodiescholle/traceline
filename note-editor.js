// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
/* Small, local-only canvas editor. Persist only the allowlisted representation. */
globalThis.NoteEditor = (() => {
  const colors = { neutral: '#59616d', yellow: '#b88a23', orange: '#b66a31', red: '#ad4545', green: '#447345', blue: '#386caa', violet: '#7953a4' };
  const labels = { neutral: 'Neutral', yellow: 'Gelb', orange: 'Orange', red: 'Rot', green: 'Grün', blue: 'Blau', violet: 'Violett' };
  const escape = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plain = text => '<p>' + escape(text || '').replace(/\r\n?/g, '\n').replace(/\n/g, '<br>') + '</p>';
  const colorKey = value => {
    const probe = document.createElement('span'); probe.style.color = value;
    return Object.keys(colors).find(key => { const other = document.createElement('span'); other.style.color = colors[key]; return probe.style.color && probe.style.color === other.style.color; });
  };
  function sanitize(html) {
    // Template contents are inert: neither event handlers nor remote resources run.
    const template = document.createElement('template'); template.innerHTML = String(html || '');
    function clean(node) {
      if (node.nodeType === 3) return escape(node.data);
      if (node.nodeType !== 1) return '';
      const tag = node.localName;
      if (['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'img', 'video', 'audio', 'link', 'meta', 'template', 'input'].includes(tag)) return '';
      const inside = [...node.childNodes].map(clean).join('');
      const mapped = ({ b: 'strong', i: 'em', div: 'p' })[tag] || tag;
      if (mapped === 'br') return '<br>';
      if (['p', 'strong', 'em', 'h1', 'h2', 'ul', 'ol', 'li'].includes(mapped)) return `<${mapped}>${inside}</${mapped}>`;
      if (tag === 'span' || tag === 'font' || tag === 'mark') {
        const fg = Object.hasOwn(colors, node.dataset.noteInk || '') ? node.dataset.noteInk : colorKey(node.style.color || node.getAttribute('color'));
        const bg = Object.hasOwn(colors, node.dataset.noteMark || '') ? node.dataset.noteMark : colorKey(node.style.backgroundColor);
        return fg || bg ? `<span${fg ? ` data-note-ink="${fg}"` : ''}${bg ? ` data-note-mark="${bg}"` : ''}>${inside}</span>` : inside;
      }
      return inside;
    }
    return [...template.content.childNodes].map(clean).join('');
  }
  function text(html) {
    const template = document.createElement('template'); template.innerHTML = sanitize(html);
    const walk = node => node.nodeType === 3 ? node.data : node.nodeType === 1 && node.localName === 'br' ? '\n' : [...node.childNodes].map(walk).join('') + (node.nodeType === 1 && ['p', 'h1', 'h2', 'li'].includes(node.localName) ? '\n' : '');
    return walk(template.content).replace(/\n$/, '');
  }
  function markup(module, settings = {}) {
    const options = Object.keys(colors).map(key => `<option value="${key}">${labels[key]}</option>`).join('');
    return `<div class="note-toolbar" role="toolbar" aria-label="Notiz formatieren">
      <select data-note-command="formatBlock" aria-label="Absatzformat"><option value="p">Absatz</option><option value="h1">H1</option><option value="h2">H2</option></select>
      <button type="button" data-note-command="bold" aria-label="Fett"><strong>B</strong></button>
      <button type="button" data-note-command="italic" aria-label="Kursiv"><em>I</em></button>
      <button type="button" data-note-command="insertUnorderedList" aria-label="Aufzählung" title="Aufzählung">• ≡</button>
      <button type="button" data-note-command="insertOrderedList" aria-label="Nummerierte Liste" title="Nummerierte Liste">1. ≡</button>
      <select data-note-command="foreColor" aria-label="Textfarbe" title="Textfarbe"><option value="">A</option>${options}</select>
      <select data-note-command="hiliteColor" aria-label="Markierung" title="Hervorhebungsfarbe"><option value="">▰</option>${options}</select>
      <button type="button" data-note-command="clear" aria-label="Formatierung entfernen">Tx</button>
    </div><div class="graph-note-editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Notiz" spellcheck="true" ${settings.attribute || 'data-graph-note'}="${escape(module.id)}">${settings.html != null ? sanitize(settings.html) : typeof module.values.noteHtml === 'string' ? sanitize(module.values.noteHtml) : plain(module.values.text)}</div>`;
  }
  function bind(editor, changed, focused, flushed) {
    let range;
    const remember = () => { const selection = getSelection(); if (selection.rangeCount && editor.contains(selection.anchorNode) && editor.contains(selection.focusNode)) range = selection.getRangeAt(0).cloneRange(); };
    const update = () => { remember(); const html = sanitize(editor.innerHTML); changed(html, text(html)); };
    editor.addEventListener('input', update);
    editor.addEventListener('keyup', remember);
    editor.addEventListener('mouseup', remember);
    editor.addEventListener('focus', focused);
    editor.addEventListener('blur', () => { remember(); flushed(); });
    for (const name of ['click', 'dblclick', 'pointerdown']) editor.addEventListener(name, event => event.stopPropagation());
    editor.addEventListener('keydown', event => event.stopPropagation());
    editor.addEventListener('paste', event => { event.preventDefault(); document.execCommand('insertText', false, event.clipboardData.getData('text/plain')); update(); });
    editor.addEventListener('drop', event => { event.preventDefault(); event.stopPropagation(); });
    const toolbar = editor.previousElementSibling;
    for (const name of ['click', 'dblclick', 'pointerdown', 'keydown']) toolbar.addEventListener(name, event => event.stopPropagation());
    toolbar.querySelectorAll('[data-note-command]').forEach(control => {
      control.addEventListener('pointerdown', event => { remember(); if (control.tagName === 'BUTTON') event.preventDefault(); });
      control.addEventListener(control.tagName === 'SELECT' ? 'change' : 'click', () => {
        editor.focus();
        if (range && editor.contains(range.commonAncestorContainer)) { const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); }
        const command = control.dataset.noteCommand;
        if (command === 'clear') {
          document.execCommand('removeFormat', false);
          if (document.queryCommandState('insertUnorderedList')) document.execCommand('insertUnorderedList', false);
          if (document.queryCommandState('insertOrderedList')) document.execCommand('insertOrderedList', false);
          document.execCommand('formatBlock', false, 'p');
        } else document.execCommand(command, false, colors[control.value] || control.value || undefined);
        if (command === 'foreColor' || command === 'hiliteColor') control.value = '';
        update();
      });
    });
  }
  return { colors, labels, plain, sanitize, text, markup, bind };
})();
