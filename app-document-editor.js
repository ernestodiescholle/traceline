// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.

// Editing decorates only the visible copy. PDF export always uses a fresh snapshot.
const DocumentEditor = (() => {
  let session;
  const byId = id => document.getElementById(id);
  const paper = () => elements.previewContent;
  const active = () => session && session.owner === project && !elements.previewOverlay.hidden;
  const editing = () => paper().contains(document.activeElement) && document.activeElement.matches('[contenteditable],input');
  function button(label, run) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'button secondary small';
    b.textContent = label;
    b.onclick = event => { event.stopPropagation(); run(); };
    return b;
  }

  function save(typing = false) {
    clearExportResult();
    if (typing) scheduleNoteSave();
    else scheduleSave();
    clearTimeout(session.timer);
    session.timer = setTimeout(() => { if (!active()) return; showChanges(); if (session.updateCheck) session.updateCheck(); else renderPreviewReview(); }, 350);
  }

  function offsets(field, range) {
    const before = document.createRange();
    before.selectNodeContents(field);
    before.setEnd(range.startContainer,range.startOffset);
    const start = before.toString().length;
    return [start, start + range.toString().length];
  }

  function selectText(field, start, end = start) {
    function point(offset) {
      const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        if (offset <= walker.currentNode.length) return [walker.currentNode,offset];
        offset -= walker.currentNode.length;
      }
      return [field,field.childNodes.length];
    }
    getSelection().setBaseAndExtent(...point(start),...point(end));
  }

  function setStyled(field, text, styles) {
    const runs = drawReportText(field,text,styles);
    field._reportText = text;
    field._reportStyles = styles;
    // The undo history already clones the editable DOM.
    field.dataset.runs = JSON.stringify(runs);
  }

  function synchronizeStyles(field, text) {
    const before = field._reportText, styles = field._reportStyles;
    if (text !== before || field.querySelector('div,br')) {
      let i = 0, tail = 0;
      const limit = Math.min(before.length, text.length);
      while (i < limit && before[i] === text[i]) i++;
      while (tail < limit - i && before.at(-1-tail) === text.at(-1-tail)) tail++;
      const next = new Uint8Array(text.length);
      next.set(styles.subarray(0,i));
      next.fill(styles[i-1] || 0,i,text.length-tail);
      next.set(styles.subarray(before.length-tail),text.length-tail);
      const selection = getSelection();
      const position = selection.rangeCount && field.contains(selection.anchorNode) ?
        offsets(field,selection.getRangeAt(0)) : null;
      if (field.querySelector('div,br') && position) position.fill(text.length-tail);
      setStyled(field,text,next);
      if (position) selectText(field,...position);
    }
    const key = field.dataset.formatKey;
    const runs = JSON.parse(field.dataset.runs);
    if (runs.length) (project.report.formats ||= {})[key] = {hash:ReportWorkspace.inputFingerprint(text),runs};
    else if (project.report.formats) {
      delete project.report.formats[key];
      if (!Object.keys(project.report.formats).length) delete project.report.formats;
    }
  }

  // Bind plain text only. Never copy editable HTML into the case or exports.
  function edit(node, label, update, multiline = false, formatKey) {
    if (formatKey) {
      node.dataset.formatKey = formatKey;
      const text = node.textContent;
      setStyled(node,text,reportStyles(text,project.report.formats?.[formatKey]));
    }
    node.contentEditable = 'plaintext-only';
    node.setAttribute('role', 'textbox');
    node.setAttribute('aria-label', label);
    node.setAttribute('aria-multiline', String(multiline));
    node.dataset.editLabel = label;
    node.onkeydown = event => {
      if (!multiline && event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        node.blur();
      }
    };
    node.oninput = event => {
      if (!active() || !node.isConnected) return;
      // An emptied field leaves a lone line break in innerText. Store it as empty.
      if (event?.isComposing) return;
      const raw = (formatKey && !node.querySelector('div,br') ? node.textContent : node.innerText).replace(/\r/g, '');
      const text = raw.trim() ? raw : '';
      if (formatKey) synchronizeStyles(node,text);
      if (!event?.formatOnly) update(multiline ? text : text.replace(/\n+/g, ' '));
      save(true);
    };
    node.oncompositionend = () => node.oninput();
    if (!node._bound) node.addEventListener('blur', () => { if (active()) { flushNoteSave(); lastHistoryAt = 0; } });
    node._bound = true;
  }

  function caseField(node, key, label, multiline = false) {
    node.textContent = project.case[key] || '';
    edit(node, label, value => {
      project.case[key] = value;
      if (key === 'author') paper().querySelector('.signature-line').textContent = value || 'Bearbeitung';
    }, multiline, multiline && key !== 'providedInfo' ? key : null);
  }

  function bindHeader() {
    const root = paper();
    let office = root.querySelector('.report-office');
    if (!office) {
      const header = document.createElement('header');
      header.className = 'report-page-header';
      office = document.createElement('div');
      office.className = 'report-office';
      header.append(office);
      root.prepend(header);
    }
    const keys = ['authority', 'directorate', 'organizationalUnit', 'organizationExtra'];
    office.replaceChildren();
    for (const [i, key] of keys.entries()) {
      if (i && !project.case[key]) continue;
      const line = document.createElement('div');
      office.append(line);
      caseField(line, key, ['Organisation', 'Direktion', 'Einheit', 'Zusatz'][i]);
    }
    const meta = root.querySelectorAll('.report-meta-grid span:nth-child(even)');
    caseField(meta[0], 'author', 'Bearbeitung');
    caseField(meta[1], 'extension', 'Durchwahl');
    const date = document.createElement('input');
    date.type = 'date';
    date.value = project.case.date || '';
    date.setAttribute('aria-label', 'Berichtsdatum');
    meta[2].append(date);
    date.oninput = () => {
      if (!active()) return;
      project.case.date = date.value;
      meta[2].firstChild.textContent = formatDate(date.value) || '–';
      save();
    };
    const title = root.querySelector('.report-main-title');
    edit(title, 'Berichtstitel', text => { project.case.reportTitle = text; });
    title.onblur = () => { if (active()) title.textContent = reportDocumentTitle(project.case); };
    const fields = ['caseNumber', 'subject', 'caseOfficer', 'department'];
    root.querySelectorAll('.facts dd').forEach((dd, i) => caseField(dd, fields[i], dd.previousElementSibling.textContent));
    const sections = root.querySelectorAll(':scope > .report-section');
    const info = sections[1];
    const list = info.querySelector('ul');
    if (list) {
      edit(list, 'Informationsgrundlage', text => {
        project.case.providedInfo = text;
      }, true);
    } else caseField(info.querySelector('p'), 'providedInfo', 'Informationsgrundlage', true);
    const assignment = sections[2];
    assignment.querySelectorAll('p').forEach(p => p.remove());
    for (const [key, label] of [['standardAssignment', 'Auftrag'], ['assignmentSupplement', 'Ergänzung zum Auftrag']]) {
      // An empty supplement is editable in the document and omitted on export.
      const line = document.createElement('p');
      assignment.append(line);
      caseField(line, key, label, true);
    }
    for (const [key, selector, label] of [['intro', '.report-intro', 'Einleitung'], ['conclusion', '.report-conclusion p', 'Abschluss']]) {
      let field = root.querySelector(selector);
      if (!field && key === 'intro') {
        field = sections[3].querySelector('p');
        field.className = 'report-intro';
        field.textContent = '';
      }
      if (!field) {
        root.querySelector('.signature-block').insertAdjacentHTML('beforebegin','<section class="report-section report-conclusion"><h2>Abschluss</h2><p></p></section>');
        field = root.querySelector(selector);
      }
      if (key === 'conclusion') {
        root.querySelectorAll('.report-conclusion p:not(:first-of-type)').forEach(p => p.remove());
        field.textContent = project.report.conclusion.text;
      }
      edit(field, label, text => {
        project.report[key].text = text;
        project.report[key].provider = 'manual';
      }, true, key);
      const generate = button('Mit KI', () => openSide(key));
      generate.classList.add('live-section-action');
      generate.setAttribute('aria-label', label + ' erstellen');
      const heading = field.parentElement.querySelector('h2');
      heading.before(generate);
      const anchor = document.createElement('div');
      anchor.className = 'live-mark-anchor';
      anchor.dataset.markFor = key;
      field.before(anchor);
      if (key === 'conclusion') {
        heading.dataset.emptyTitle = heading.textContent;
        if (!field.textContent.trim()) heading.textContent = '';
        field.addEventListener('input', () => {
          heading.textContent = field.textContent.trim() ? heading.dataset.emptyTitle : '';
        });
      }
    }
  }

  function selectRow(id) {
    for (const [key,row] of session.rows) {
      row.classList.toggle('now',key === id);
      const nav = row.querySelector('[data-target]');
      if (key === id) nav.setAttribute('aria-current','location');
      else nav.removeAttribute('aria-current');
    }
    if (!byId('documentOutline').hidden) session.rows.get(id)?.scrollIntoView({block:'nearest'});
  }

  // Counter, margin marks, outline and side panel all read this one list.
  function showChanges() {
    const list = openReportChanges(), open = new Map();
    for (const item of list) if (!open.has(item.id)) open.set(item.id,item);
    function mark(host,item,line = host) {
      let control = host.querySelector(':scope > .live-review');
      line.classList.toggle('has-change',Boolean(item));
      if (!item) return control?.remove();
      if (!control) {
        control = button('Prüfen',() => reviewChange(item.id));
        control.classList.add('live-review');
        host.append(control);
      }
      control.title = item.missing ? 'Vorschlag ansehen' : 'Änderung prüfen';
      control.setAttribute('aria-label',control.title + ': ' + item.title);
    }
    const missing = item => 'Text fehlt' + (item.proposal ? ', Vorschlag liegt vor' : '');
    for (const [id,block] of session.blocks) {
      const item = open.get(id);
      mark(block,item);
      if (block.classList.contains('live-draft-shell')) block.querySelector('[data-format-key]').dataset.empty =
        'Noch kein bestätigter Text.' + (item?.proposal ? ' Ein Vorschlag liegt vor.' : '') + ' Dieser Abschnitt wird nicht gedruckt.';
    }
    for (const anchor of paper().querySelectorAll('.live-mark-anchor')) mark(anchor,open.get(anchor.dataset.markFor),anchor.nextElementSibling);
    for (const [id,row] of session.rows) {
      const item = open.get(id), state = row.querySelector('small');
      state.textContent = row.dataset.state || (!item ? '' : item.missing ? missing(item) : 'Änderung offen');
      state.classList.toggle('is-open',Boolean(item));
    }
    session.showCount?.(list.length);
    if (session.side?.kind === 'changes' && session.side.keys !== list.map(item => item.key).join()) openSide('changes');
  }

  function jumpTo(id) {
    if (session.blocks.has(id)) return focusModule(id,true);
    paper().querySelector({intro:'.report-intro',conclusion:'.report-conclusion p'}[id])?.scrollIntoView({block:'center'});
  }

  function reviewChange(id, key = openReportChanges().find(item => item.id === id)?.key) {
    if (!active() || !key) return;
    session.change = key;
    openSide('changes');
    if (!editing()) jumpTo(id);
  }

  function focusModule(id, scroll = false, { broadcast = true } = {}) {
    if (!active()) return;
    const block = session.blocks.get(id);
    if (!block) return;
    if (session.id !== id) session.typing = false;
    if (session.id !== id) {
      session.highlight?.(id);
      if (!block.querySelector('.image-tools')) {
        session.imageId = null;
        paper().querySelectorAll('.image-tools,.scale-grip').forEach(el=>el.remove());
      }
    }
    session.id = id;
    for (const [key, el] of session.blocks) el.classList.toggle('document-current', key === id);
    selectRow(id);
    if (workView === 'report' && !(typeof DualReport !== 'undefined' && DualReport.isClient)) selectReportContext(id);
    if (broadcast && typeof DualReport !== 'undefined' && DualReport.isClient) DualReport.selectFromReport(id);
    if (session.side?.id && session.side.id !== id) {
      const m = project.modules.find(item => item.id === id);
      if (isDocumentBlock(m) && session.side.kind !== 'ai') closeSide();
      else openSide(session.side.kind,m);
    }
    session.place?.();
    requestAnimationFrame(() => { if (active() && session.id === id) session.place?.(); });
    if (scroll) {
      block.scrollIntoView({ block:'center' });
      revealHeading(block);
    }
  }

  function revealHeading(block) {
    const review = elements.previewReview;
    const viewport = paper().parentElement;
    const area = viewport.getBoundingClientRect();
    const box = review.getBoundingClientRect();
    const sticky = getComputedStyle(review).position === 'sticky' && box.right > block.getBoundingClientRect().left;
    const start = (sticky ? box.bottom : area.top) + 18;
    const delta = block.getBoundingClientRect().top - start;
    if (delta < 0) viewport.scrollTop += delta;
  }

  function openReview(m, details) {
    if (!active() || !session.direct) return false;
    focusModule(m.id,true);
    if (!isDocumentBlock(m)) {
      if (reportInlineDrafts.has(m) && !details) openSide('draft',m);
      else if (details || !session.blocks.has(m.id)) openSide('details',m);
      else {
        const change = openReportChanges().find(item => item.id === m.id);
        if (change) session.change = change.key;
        openSide(change ? 'changes' : 'graph',m);
        session.blocks.get(m.id).querySelector('[data-format-key]')?.focus({preventScroll:true});
      }
    }
    else if (!session.blocks.has(m.id)) changeKind(m);
    return true;
  }

  function refresh(id = session.id) {
    if (!active()) return;
    session.revision++;
    const viewport = paper().parentElement;
    const edge = viewport.getBoundingClientRect().top;
    const anchors = [...session.blocks].filter(([,el]) => el.getBoundingClientRect().bottom > edge).map(([k,el]) => [k, el.getBoundingClientRect().top]);
    const old = session.blocks;
    session.blocks = new Map();
    const data = collectReportData();
    const stage = document.createElement('article');
    renderPrintReport(data, session.logo, stage);
    const section = stage.querySelectorAll(':scope > .report-section')[3];
    const fresh = section.querySelectorAll('article');
    for (const [i,row] of data.reportParagraphs.entries()) {
      const node = old.get(row.id);
      if (!node || node._owner !== project || node._renderKey !== renderKey(row)) continue;
      fresh[i].replaceWith(node);
      node.querySelectorAll('.live-review,.section-strip,.section-handle').forEach(el => el.remove());
      node.classList.remove('has-change');
    }
    paper().replaceChildren(...stage.childNodes);
    bindPaper(data);
    const kept = anchors.find(([k]) => session.blocks.has(k));
    if (kept) viewport.scrollTop += session.blocks.get(kept[0]).getBoundingClientRect().top - kept[1];
    session.updateCheck?.();
    renderPreviewReview(session.direct);
    if (session.blocks.has(id || session.id)) focusModule(id || session.id, !!id, { broadcast: false });
    else session.id = null;
  }

  // Own text of the report author. It stays in the report and never touches the Canvas.
  const kinds = { plain: '¶  Absatz · Fließtext', chapter: '1.  Kapitel', sub: '1.1  Unterkapitel', intermediate: 'Fett · Zwischenüberschrift' };
  const kindOptions = selected => Object.entries(kinds).map(([key,label]) =>
    `<option value="${key}" ${key === selected ? 'selected' : ''}>${label}</option>`).join('');

  function changeKind(m) {
    const current = session;
    smallCanvasDialog('Abschnitt ändern', `
      <label class="field">Art<select name="kind">${kindOptions(m.values.documentKind)}</select></label>
      <label class="field">Überschrift<input name="heading" value="${escapeHtml(usedReportHeading(m))}"></label>
      <label class="field">Text<textarea name="text" rows="5">${escapeHtml(reportModuleText(m))}</textarea></label>
      <span role="alert"></span>`, form => {
      if (!active() || current !== session) return;
      const kind = form.get('kind'), heading = form.get('heading').trim(), text = form.get('text');
      if (kind !== 'plain' && !heading) {
        document.querySelector('dialog[open] [role=alert]').textContent = 'Bitte Überschrift eingeben.';
        return false;
      }
      Object.assign(m.values, { documentKind: kind, heading, reportHeading: heading });
      if (text !== reportModuleText(m)) setReportModuleText(m,text,'manual');
      lastHistoryAt = 0;
      save();
      renderModules();
      refresh(m.id);
    });
  }

  function insert(after) {
    const current = session;
    const target = session.blocks.get(after);
    const anchor = target ? project.modules.find(module => module.id === after) : null;
    const place = anchor ? `nach „${escapeHtml(usedReportHeading(anchor) || reportModuleText(anchor).slice(0, 60) || 'Absatz')}“` : 'am Ende des Berichts';
    const marker = document.createElement('div');
    marker.className = 'document-insert-marker';
    marker.textContent = 'Neuer Abschnitt hier';
    if (target) target.after(marker);
    else paper().append(marker);
    marker.scrollIntoView({ block: 'center' });
    const dialog = smallCanvasDialog('Abschnitt einfügen', `
      <p class="hint document-insert-place">Wird eingefügt ${place}. Die blaue Linie links im Dokument zeigt die Stelle.</p>
      <label class="field">Art<select name="kind">${kindOptions('plain')}</select></label>
      <div class="kind-sample"></div>
      <label class="field">Überschrift<input name="heading"></label>
      <label class="field">Text<textarea name="text" rows="5"></textarea></label>
      <p class="hint">Der Abschnitt erscheint nur im Bericht. Der Canvas bleibt unverändert.</p>
      <span role="alert"></span>`, form => {
      if (!active() || current !== session) return;
      const text = form.get('text').trim(), kind = form.get('kind'), heading = kind === 'plain' ? '' : form.get('heading').trim();
      if (kind === 'plain' ? !text : !heading) {
        document.querySelector('dialog[open] [role=alert]').textContent = kind === 'plain' ? 'Bitte Text eingeben.' : 'Bitte Überschrift eingeben.';
        return false;
      }
      const m = { id: createId(), type: 'freeText', autoText: false, narrative: text, images: [], attachments: [],
        values: { documentOnly: true, documentKind: kind, includeInReport: true, text, heading, reportHeading: heading, narrativeProvider: 'manual' } };
      const index = project.modules.findIndex(module => module.id === after);
      project.modules.splice(index < 0 ? project.modules.length : index + 1, 0, m);
      lastHistoryAt = 0;
      save();
      renderModules();
      refresh(m.id);
    });
    dialog.classList.add('document-insert-dialog');
    const select = dialog.querySelector('select');
    select.onchange = () => {
      const sample = dialog.querySelector('.kind-sample');
      sample.dataset.kind = select.value;
      sample.textContent = {plain:'Ein Absatz ohne Überschrift.',chapter:'Rechercheergebnisse',sub:'Weitere Quellen',intermediate:'Feststellungen'}[select.value];
      dialog.querySelector('[name=heading]').parentElement.hidden = select.value === 'plain';
    };
    select.onchange();
    dialog.addEventListener('close', () => marker.remove());
  }

  function imageTools(figure, image, id) {
    const img = figure.querySelector('img');
    if (img.complete) ReportPdf.limitImageHeight(img);
    else img.onload = () => ReportPdf.limitImageHeight(img);
    img.tabIndex = 0;
    img.title = 'Bildgröße und Anordnung ändern · Doppelklick für Standardgröße';
    const module = project.modules.find(item => item.id === id);
    const valid = () => active() && figure.isConnected && module.images.includes(image);
    function commit(scale, columns) {
      if (!valid()) return;
      flushNoteSave();
      lastHistoryAt = 0;
      if (scale == null) delete image.printScale;
      else image.printScale = scale;
      if (columns === 1) delete module.values.reportColumns;
      else if (columns) module.values.reportColumns = columns;
      session.imageId = image.id;
      save();
      refresh(null);
    }
    function select() {
      if (!valid()) return;
      paper().querySelectorAll('.image-tools,.scale-grip').forEach(el=>el.remove());
      session.imageId = image.id;
      const tools = document.createElement('div');
      tools.className = 'image-tools';
      const scale = () => Math.min(100,Math.max(25,Math.round(img.getBoundingClientRect().width / figure.clientWidth * 100)));
      const width = document.createElement('output');
      width.textContent = scale() + ' %';
      tools.append(button('−',()=>commit(Math.max(25,scale()-5))),width,
        button('+',()=>commit(Math.min(100,scale()+5))),button('Standard',()=>commit(null)));
      if (module.images.filter(i=>i.includeInReport !== false).length > 1) {
        const layout = document.createElement('select');
        layout.setAttribute('aria-label','Bilder pro Reihe in dieser Entität');
        for (const n of [1,2,3]) layout.add(new Option(n+' pro Reihe',n));
        layout.value = module.values.reportColumns || 1;
        layout.onchange = () => commit(image.printScale, Number(layout.value));
        tools.append(layout);
      }
      if (isDocumentBlock(module)) {
        tools.append(button('Entfernen', async () => {
          if (!valid()) return;
          if (!await confirmAction(`Bild „${image.name || 'Bild'}“ aus diesem Berichtsabschnitt entfernen?`)) return;
          if (!valid()) return;
          flushNoteSave();
          lastHistoryAt = 0;
          module.images = module.images.filter(i => i.id !== image.id);
          session.imageId = null;
          save();
          refresh(null);
        }));
      }
      tools.append(button('×',()=>{ figure.querySelectorAll('.image-tools,.scale-grip').forEach(el=>el.remove()); session.imageId = null; }));
      figure.append(tools);
      for (const side of [-1,1]) {
        const handle = document.createElement('span');
        handle.className = 'scale-grip';
        handle.dataset.side = side;
        handle.style.left = (50 + side * scale()/2)+'%';
        handle.onpointerdown = event => {
          event.preventDefault();
          handle.setPointerCapture(event.pointerId);
          const start = scale(), x = event.clientX, original = img.style.cssText;
          let value = start;
          handle.onpointermove = move => {
            value = Math.max(25,Math.min(100,Math.round(start + side*200*(move.clientX-x)/figure.clientWidth)));
            img.style.cssText = 'height:auto;max-height:none;max-width:100%;width:'+value+'%';
            ReportPdf.limitImageHeight(img);
            width.textContent = scale()+' %';
            for (const grip of figure.querySelectorAll('.scale-grip')) grip.style.left = (50 + Number(grip.dataset.side)*scale()/2)+'%';
          };
          handle.onpointercancel = () => { handle.onpointermove = null; img.style.cssText = original; width.textContent = start+' %'; };
          handle.onpointerup = () => { handle.onpointermove = null; commit(value); };
        };
        figure.append(handle);
      }
    }
    img.onclick = select;
    img.onkeydown = e => { if (['Enter',' '].includes(e.key)) { e.preventDefault(); select(); } };
    img.ondblclick = e => { e.stopPropagation(); commit(null); };
    if (session.imageId === image.id) requestAnimationFrame(()=>{ if (active() && session.imageId === image.id) select(); });
  }


  function bindFigure(figure, image, shown, id) {
    imageTools(figure, image, id);
    const caption = figure.querySelector('figcaption');
    const prefix = caption.textContent.match(/^Abbildung \d+: /)?.[0] || '';
    const span = document.createElement('span');
    span.textContent = shown.caption || shown.name;
    caption.replaceChildren(prefix, span);
    edit(span, 'Bildunterschrift', value => {
      image.caption = value;
      const saved = project.report.graph?.sections[id]?.acceptedLabels?.find(row => row[0] === image.id);
      if (saved) saved[1] = value;
      const appendix = paper().querySelector('.evidence-appendix');
      if (appendix) appendix.outerHTML = renderEvidenceAppendix(collectReportData().modules);
    });
    span.onblur = () => { if (!span.textContent) span.textContent = shown.name; };
  }

  function closeSide() {
    session.restorePanel?.();
    session.restorePanel = null;
    session.side = null;
    byId('liveReportTools')?.remove();
    byId('documentPhrases').hidden = byId('phraseDivider').hidden = true;
    byId('documentPhrases').setAttribute('aria-label','Formulierungsbausteine');
    byId('phraseDivider').setAttribute('aria-label','Breite der Formulierungsbausteine');
    for (const control of byId('documentActions').querySelectorAll('[aria-controls=documentPhrases],[data-side]')) control.setAttribute('aria-expanded','false');
  }

  function openSide(kind, m) {
    if (!active()) return;
    if (kind === 'changes') m = undefined;
    flushNoteSave();
    closeSide();
    if (m && session.id !== m.id) {
      if (session.blocks.has(m.id)) focusModule(m.id);
      else {
        session.id = m.id;
        for (const node of session.blocks.values()) node.classList.remove('document-current');
        selectRow(m.id);
      }
    }
    const panel = byId('documentPhrases');
    const root = document.createElement('div');
    root.id = 'liveReportTools';
    session.side = {kind,id:m?.id};
    byId('documentActions').querySelector('[data-side=' + kind + ']')?.setAttribute('aria-expanded','true');
    panel.append(root);
    panel.hidden = byId('phraseDivider').hidden = false;
    session.size();
    const label = {changes:'Änderungen',all:'KI-Redaktion',intro:'Einleitung',conclusion:'Abschluss',layout:'Exporteinstellungen'}[kind] || usedReportHeading(m) || 'Absatz';
    panel.setAttribute('aria-label',label);
    byId('phraseDivider').setAttribute('aria-label','Breite der Seitenleiste');
    const header = document.createElement('header');
    const title = document.createElement('strong');
    title.textContent = label;
    const close = button('×', closeSide);
    close.setAttribute('aria-label','Seitenleiste schließen');
    header.append(title,close);
    root.append(header);
    if (m) {
      const tabs = document.createElement('div');
      tabs.className = 'phrase-tabs';
      const choices = isDocumentBlock(m) ? [] : [['details','Details'],['graph','Berichtstext'],['canvas','Canvas-Ausschnitt']];
      choices.push(['ai','Mit KI bearbeiten']);
      for (const [view,name] of choices) {
        const tab = button(name,() => openSide(view,m));
        tab.classList.toggle('active',kind === view);
        tabs.append(tab);
      }
      root.append(tabs);
    }
    const body = document.createElement('div');
    root.append(body);
    if (kind === 'changes') {
      const list = openReportChanges();
      session.side.keys = list.map(item => item.key).join();
      let index = list.findIndex(item => item.key === session.change);
      // The decided change is gone: its successor takes the same place.
      if (index < 0) index = Math.max(0,Math.min(session.changeIndex || 0,list.length-1));
      const item = list[index];
      session.changeIndex = index;
      session.change = item?.key;

      const controls = document.createElement('div');
      controls.className = 'report-changes-controls';
      const toggleLabel = document.createElement('label');
      toggleLabel.className = 'report-changes-toggle';
      const toggleBox = document.createElement('input');
      toggleBox.type = 'checkbox';
      toggleBox.id = 'reportAutoConfirmToggle';
      toggleBox.checked = project.report?.autoConfirmReportText !== true;
      toggleBox.onchange = () => {
        if (toggleBox.checked) delete project.report.autoConfirmReportText;
        else project.report.autoConfirmReportText = true;
        save();
        showChanges();
        session.updateCheck?.();
        refresh(null);
        openSide('changes');
      };
      const toggleText = document.createElement('span');
      toggleText.innerHTML = '<strong>Änderungsprüfung aktiv</strong><small>Ausgeschaltet bleiben bestehende Texte automatisch bestätigt (KI-Prüfung bleibt aktiv).</small>';
      toggleLabel.append(toggleBox, toggleText);
      controls.append(toggleLabel);
      const confirmableCount = list.filter((entry) => entry.source === 'Recherche' && !entry.missing && !entry.metaOnly).length;
      if (confirmableCount > 0) {
        const confirmAll = button(confirmableCount === 1 ? 'Offenen Text bestätigen' : `Alle ${confirmableCount} offenen Texte bestätigen`, () => {
          flushNoteSave();
          lastHistoryAt = 0;
          const count = confirmAllOpenReportTexts();
          if (count) {
            save();
            showChanges();
            session.updateCheck?.();
            renderModules();
            openSide('changes');
            showToast(count === 1 ? 'Text als bestätigt markiert.' : `${count} Texte als bestätigt markiert.`);
          }
        });
        confirmAll.id = 'confirmAllReportChangesButton';
        controls.append(confirmAll);
      }
      body.append(controls);

      if (!item) body.insertAdjacentHTML('beforeend', `<p class="hint">${project.report?.autoConfirmReportText === true ? 'Änderungsprüfung deaktiviert. Bestehende Texte bleiben automatisch bestätigt.' : 'Keine offenen Änderungen. Alle Texte im Bericht sind bestätigt.'}</p>`);
      else {
        const steps = document.createElement('div');
        steps.className = 'change-steps';
        for (const [name,delta] of [['‹ Vorherige',-1],['Nächste ›',1]]) {
          const target = list[index+delta];
          const control = button(name,() => reviewChange(target.id,target.key));
          control.disabled = !target;
          steps.append(control);
        }
        const count = document.createElement('strong');
        count.textContent = (index+1) + ' von ' + list.length;
        steps.firstChild.after(count);
        const title = document.createElement('h3');
        title.textContent = item.title || 'Absatz';
        title.tabIndex = -1;
        title.dataset.changeTitle = '';
        const tag = document.createElement('span');
        tag.className = 'badge';
        tag.textContent = item.source === 'KI' ? 'KI-Redaktion' : item.missing ? 'Text fehlt' : item.metaOnly ? 'Quelle / Angaben geändert' : 'Recherche geändert';
        const change = document.createElement('div');
        change.className = 'live-change';
        change.innerHTML = renderReportChange(item);
        bindReportGraphPanels(change);
        bindReportRedactionActions(change);
        const targetModule = item.source === 'Recherche' ? project.modules.find((mod) => mod.id === item.id) : null;
        if (targetModule) {
          change.querySelectorAll('[data-apply-report-meta]').forEach((btn) => {
            btn.addEventListener('click', () => {
              flushNoteSave();
              lastHistoryAt = 0;
              const scope = btn.dataset.applyReportMeta || 'all';
              if (applyCurrentReportExportMeta(targetModule, scope)) {
                save();
                refresh(null);
                showChanges();
                session.updateCheck?.();
                renderModules();
                openSide('changes');
                showToast(scope === 'source' ? 'Quellenstand für Bericht und PDF übernommen.' : scope === 'labels' ? 'Beschriftungen übernommen.' : 'Überschrift übernommen.');
              }
            });
          });
          change.querySelector('[data-hide-report-source]')?.addEventListener('click', () => {
            flushNoteSave();
            lastHistoryAt = 0;
            targetModule.values.includeSource = false;
            save();
            refresh(null);
            showChanges();
            session.updateCheck?.();
            renderModules();
            openSide('changes');
            showToast('Quelle im Bericht ausgeblendet.');
          });
        }
        body.append(steps,title,tag,change);
        const field = session.blocks.get(item.id)?.querySelector('[data-format-key]');
        if (field && item.source === 'Recherche' && !item.metaOnly) body.append(button('Selbst schreiben',() => {
          jumpTo(item.id);
          const target = session.blocks.get(item.id).querySelector('[data-format-key]');
          target.focus({preventScroll:true});
          getSelection().selectAllChildren(target);
          getSelection().collapseToEnd();
        }));
        body.insertAdjacentHTML('beforeend','<p class="hint">Offene Änderungen stehen nicht im Dokument und nicht in der PDF.</p>');
      }
    } else if (kind === 'details' || kind === 'canvas') {
      // Reuse the original controls, including evidence, links, zoom and keyboard handling.
      const inspector = kind === 'details';
      const node = inspector ? elements.inspector : elements.reportContext;
      const marker = document.createComment('live report');
      const collapsed = elements.reportContextBody.hidden;
      node.before(marker);
      body.append(node);

      session.restorePanel = () => {
        marker.replaceWith(node);
        if (!inspector && collapsed !== elements.reportContextBody.hidden) toggleReportContext();
      };
      if (inspector) {
        body.insertAdjacentHTML('afterbegin',sectionBadges(m));
        selectedModuleId = m.id;
        inspectorTab = 'data';
        renderInspector();
      } else {
        if (collapsed) toggleReportContext();
        renderReportContext();
        body.append(button('Im Canvas zeigen',() => {
          closePreview({ restoreFocus:false });
          showReportCardOnCanvas(m.id);
        }));
      }
    } else if (kind === 'draft') {
      if (!reportInlineDrafts.has(m)) reportInlineDrafts.set(m,{original:reportEditorSource(m)});
      body.dataset.moduleId = m.id;
      body.innerHTML = renderReportInlineEditor(m,m.values.includeInReport !== false);
      body.querySelector('[data-redaction-scope]')?.remove();
      body.insertAdjacentHTML('beforeend',reportGraphPanel(m,{compact:true}));
      bindReportGraphPanels(body);
      body.querySelector('[data-open-module-details]').onclick = () => openSide('details',m);
      bindReportInlineEditors(body,() => {
        closeSide();
        refresh(null);
        session.blocks.get(m.id)?.querySelector('[data-format-key]')?.focus({preventScroll:true});
      });
      body.querySelector('[data-report-narrative]').focus({preventScroll:true});
    } else if (kind === 'graph') {
      body.innerHTML = reportGraphPanel(m,{compact:true});
      bindReportGraphPanels(body);
    } else if (kind === 'layout') {
      body.innerHTML = renderReportOutputOptions();
      const options = body.querySelector('.report-output-options');
      options.onchange = event => {
        const box = event.target;
        const key = box.dataset.layoutKey || (box.hasAttribute('data-report-confidence-scores') ? 'includeConfidenceScores' : 'includeEvidenceAppendix');
        if (box.dataset.layoutInvert === 'true') {
          if (box.checked) delete project.report[key];
          else project.report[key] = true;
        } else {
          project.report[key] = box.checked;
        }
        save();
        refresh(null);
        showChanges();
        session.updateCheck?.();
      };
    } else {
      if (kind === 'intro' || kind === 'conclusion') {
        body.innerHTML = renderReportDocumentSection(kind);
        body.querySelector('[data-report-block]').closest('label').remove();
        body.querySelector('[data-generate-report-block]').onclick = () => generateReportDocumentProposal(kind);
      } else {
        body.className = 'live-editor-redaction';
        body.innerHTML = renderReportRedactionControls(m) + (m ? renderReportRedactionResult(m.id) : '');
      }
      body.querySelector('details').open = true;
      bindReportRedactionActions(body);
    }
    panel.scrollTop = 0;
    const block = session.blocks.get(m?.id);
    if (block && !paper().contains(document.activeElement)) revealHeading(block);
  }

  // A move within a flat list leaves each section's contents unchanged.
  // Keep the editable nodes (including their selection and undo state).
  function moveExistingSections(positions) {
    const rows = reportIncludedModules();
    if (rows.length !== session.blocks.size ||
        rows.some(m => !session.blocks.has(m.id) || isDocumentBlock(m))) return false;
    const directory = paper().querySelector('.evidence-appendix');
    // Keep the accepted file labels paired with their module, even with an open proposal.
    const groups = new Map();
    if (directory) {
      const entries = [...directory.querySelectorAll('tbody tr')];
      let offset = 0;
      const lookup = new Map(rows.map(m => [m.id,m]));
      for (const id of session.blocks.keys()) {
        const m = lookup.get(id);
        const count = [...m.images,...(m.attachments || [])].filter(file => file.includeInReport !== false).length;
        groups.set(id,entries.slice(offset,offset+count));
        offset += count;
      }
      if (offset !== entries.length) return false;
    }
    const viewport = paper().parentElement;
    const edge = viewport.getBoundingClientRect().top;
    const anchor = [...session.blocks].find(([,el]) => el.getBoundingClientRect().bottom > edge);
    const ordered = new Map(rows.map(m => [m.id,session.blocks.get(m.id)]));
    let next = null;
    for (const node of [...ordered.values()].reverse()) {
      if (next && node.nextElementSibling !== next) next.before(node);
      next = node;
    }
    session.blocks = ordered;
    session.revision++;
    let heading = 0, figure = 0, file = 0;
    for (const [index,node] of [...ordered.values()].entries()) {
      const number = node.querySelector('.document-number');
      if (number) {
        const prefix = ++heading + '. ';
        if (number.textContent !== prefix) {
          number.textContent = prefix;
          session.names.get(rows[index].id).prefix = prefix;
          node._renderKey = null;
        }
      }
      for (const caption of node.querySelectorAll('figcaption')) {
        const prefix = 'Abbildung ' + (++figure) + ': ';
        if (caption.firstChild.nodeValue !== prefix) {
          caption.firstChild.nodeValue = prefix;
          node._renderKey = null;
        }
      }
      for (const row of groups.get(rows[index].id) || []) {
        row.cells[0].textContent = String(++file);
        directory.querySelector('tbody').append(row);
      }
      const controls = node.querySelectorAll('[data-step]');
      for (const b of controls) b.disabled = !rows[index+Number(b.dataset.step)];
    }
    buildOutline();
    if (anchor) viewport.scrollTop += anchor[1].getBoundingClientRect().top - positions.get(anchor[0]);
    clearTimeout(session.timer);
    session.timer = setTimeout(()=>{ if (active()) session.updateCheck?.(); },200);
    return true;
  }

  function reorderLive(source,target,placement,reset = false) {
    if (!reset) {
      const ids = ReportWorkspace.filterModules(reportListModules(),session.filter).map(m => m.id);
      if (source===target || (ids.includes(source) && ids.includes(target) &&
          ids.indexOf(target)-ids.indexOf(source)===(placement==='before'?1:-1))) return;
    }
    const focused = byId('documentOutline').contains(document.activeElement) ? document.activeElement.dataset.orderMove || 'row' : null;
    const positions = new Map([...session.blocks].map(([id,node]) => [id,node.getBoundingClientRect().top]));
    if (!reorderModule(source,target,placement,reset)) return;
    if (!moveExistingSections(positions)) refresh(null);
    if (session.blocks.has(source)) focusModule(source);
    if (focused) {
      const row = session.rows.get(source);
      (row?.querySelector('[data-order-move=' + focused + ']:enabled') || row?.querySelector('[data-target]'))?.focus({preventScroll:true});
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [id,node] of session.blocks) {
      const delta = positions.get(id) - node.getBoundingClientRect().top;
      if (delta) node.animate([{transform:'translateY('+delta+'px)',opacity:.65},{transform:'none',opacity:1}],
        {duration:280,easing:'ease-out'});
    }
  }

  function buildOutline() {
    const outline = byId('documentOutline');
    const top = outline.scrollTop;
    const filter = document.createElement('div');
    filter.className = 'editor-segments';
    filter.setAttribute('role','group');
    filter.setAttribute('aria-label','Bausteine filtern');
    const counts = ReportWorkspace.counts(reportListModules());
    for (const [key,label,name] of [['included','Im Bericht'],['all','Alle'],['excluded','Nicht','Nicht im Bericht']]) {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = label + ' (' + counts[key] + ')';
      if (name) { control.title = name; control.setAttribute('aria-label',name + ' (' + counts[key] + ')'); }
      control.dataset.outlineFilter = key;
      control.setAttribute('aria-pressed',String(session.filter === key));
      control.onclick = () => {
        session.filter = key;
        buildOutline();
        outline.querySelector('[data-outline-filter=' + key + ']').focus({preventScroll:true});
      };
      filter.append(control);
    }
    session.rows = new Map();
    function addRow(id,name,open,state = '') {
      const row = document.createElement('div');
      row.className = 'live-nav-row';
      row.dataset.state = state;
      const nav = button(name,open);
      nav.dataset.target = nav.dataset.sectionTarget = id;
      row.append(nav,document.createElement('small'));
      session.rows.set(id,row);
      outline.append(row);
      return row;
    }
    // Introduction and conclusion keep their place and are not part of the order.
    const fixed = (id,name,selector) => {
      const row = addRow(id,name,() => {
        jumpTo(id);
        paper().querySelector(selector)?.focus({preventScroll:true});
      });
      row.classList.add('is-fixed');
      delete row.firstChild.dataset.sectionTarget;
    };
    outline.replaceChildren(filter);
    if (project.report.originalModuleOrder) {
      const reset = button('Reihenfolge zurücksetzen',() => reorderLive(null,null,'before',true));
      reset.classList.add('report-order-reset');
      outline.append(reset);
    }
    const orderHint = reportOrderHint(null,session.filter);
    if (orderHint) {
      const hint = document.createElement('p');
      hint.className = 'report-order-hint';
      hint.textContent = orderHint;
      outline.append(hint);
    }
    fixed('intro','Einleitung','.report-intro');
    const visible = ReportWorkspace.filterModules(reportListModules(),session.filter);
    const numbered = [...session.names.values()].some(entry => entry.prefix);
    // Everything below a chapter shares its colour, also cards that are not printed.
    // Before the first chapter each section has its own; free paragraphs belong to the section above.
    let group = 0, level = 0, chapters = false;
    for (const [index,m] of visible.entries()) {
      const included = m.values.includeInReport !== false, entry = session.names.get(m.id);
      // Without numbers in the document the outline counts positions, as the order hint does.
      const prefix = numbered ? entry?.prefix || '' : (index+1) + '. ';
      const title = () => session.blocks.get(m.id)?.querySelector('.document-heading')?.textContent || usedReportHeading(m) || (isDocumentBlock(m) ? '' : moduleTitle(m)) || 'Freier Absatz';
      const row = addRow(m.id,prefix + title(),
        () => session.blocks.has(m.id) ? focusModule(m.id,true) : isDocumentBlock(m) ? changeKind(m) : openSide('details',m),
        !included ? 'Nicht im Bericht' : !isModuleComplete(m) ? 'Unvollständig' : '');
      row.classList.add('report-order-row');
      row.classList.toggle('out',!included);
      if (entry?.kind === 'chapter') chapters = true;
      if (entry) level = ['chapter','sub'].includes(entry.kind) ? entry.level + 1 : entry.level;
      const indent = entry ? entry.level : level;
      if (indent) row.classList.add('level-' + indent);
      row._indent = indent;
      if (['chapter','sub'].includes(entry?.kind)) row.classList.add('is-' + entry.kind);
      const own = !chapters && entry && !indent && (!isDocumentBlock(m) || entry.kind === 'sub' || !group);
      if (own || entry?.kind === 'chapter') group++;
      row.classList.toggle('is-own',Boolean(own));
      if (group && (entry || chapters)) row.dataset.group = (group-1) % 6 + 1;
      const nav = row.firstChild;
      nav._prefix = prefix;
      if (!session.blocks.has(m.id)) nav.title = included ? 'Angaben vervollständigen' : 'Nicht im Bericht';
      const actions = document.createElement('div');
      actions.className = 'live-nav-actions';
      const shift = delta => {
        const target = visible[index+delta];
        if (target) reorderLive(m.id,target.id,delta < 0 ? 'before':'after');
      };
      for (const delta of [-1,1]) {
        const move = button(delta < 0 ? '↑':'↓',() => shift(delta));
        move.disabled = !visible[index+delta];
        move.dataset.orderMove = delta < 0 ? 'up':'down';
        move.title = delta < 0 ? 'Nach oben (⌥↑)':'Nach unten (⌥↓)';
        move.setAttribute('aria-label',delta < 0 ? 'Nach oben':'Nach unten');
        actions.append(move);
      }
      const toggle = button(included ? 'Aus Bericht entfernen' : 'In Bericht aufnehmen',() => {
        setReportIncluded(m,!included);
        if (session.side?.id === m.id) closeSide();
        refresh(null);
      });
      toggle.title = toggle.textContent;
      actions.append(toggle);
      row.append(actions);
      row.onkeydown = event => {
        if (!event.altKey || !['ArrowUp','ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        shift(event.key === 'ArrowUp' ? -1 : 1);
      };
      row.draggable = true;
      row.ondragstart = e => { session.drag = m.id; e.dataTransfer.setData('application/x-traceline-order','move'); };
      row.ondragover = e => {
        if (!session.drag) return;
        e.preventDefault();
        const rect = row.getBoundingClientRect();
        row.dataset.drop = e.clientY < rect.top+rect.height/2 ? 'before' : 'after';
      };
      row.ondragleave = () => delete row.dataset.drop;
      row.ondragend = () => { if (session) session.drag = null; };
      row.ondrop = e => {
        e.preventDefault();
        const id = session.drag;
        session.drag = null;
        if (id) reorderLive(id,m.id,row.dataset.drop || 'before');
        delete row.dataset.drop;
      };
    }
    // Lines from each entry to the one above it, read from the end to know where a line stops.
    const below = [];
    for (const row of [...outline.querySelectorAll('.report-order-row')].reverse()) {
      for (let depth = 1; depth <= row._indent; depth++) {
        const entry = depth === row._indent;
        if (!entry && !below[depth]) continue;
        const line = document.createElement('i');
        line.className = 'live-nav-line' + (entry ? ' is-entry' : '') + (below[depth] ? '' : ' is-last');
        line.style.setProperty('--depth',depth);
        line.setAttribute('aria-hidden','true');
        row.append(line);
      }
      below.length = row._indent + 1;
      below[row._indent] = true;
    }
    fixed('conclusion','Abschluss','.report-conclusion p');
    selectRow(session.id);
    outline.scrollTop = top;
    showChanges();
  }

  function renderKey(row) {
    return JSON.stringify([row.title,row.text,row.kind,row.prefix,row.pageBreak,row.figureOffset,project.report.includeConfidenceScores,
      row.modules.map(m => [reportSourceText(m),rawReportSourceText(m),m.values.includeSource !== false,m.values.accessed,m.values.includeAccessed,m.reportAssessmentVisible,
        m.values.reportColumns,m.images.map(i => [i.id,i.name,i.caption,i.printScale,i.sha256||'',i.size||0,Boolean(i.dataUrl)]),m.type !== 'freeText' && confidenceAssessment(m).level])]);
  }

  // Floating tools of one section. They sit outside the text flow and never reach the PDF.
  function sectionTools(m, paragraph, paragraphs, i) {
    const strip = document.createElement('div'), menu = document.createElement('div');
    strip.className = 'section-strip';
    menu.className = 'section-menu';
    strip.setAttribute('role','toolbar');
    strip.setAttribute('aria-label','Aktionen für diesen Abschnitt');
    const tool = (label,name,run) => {
      const control = button(label,run);
      control.title = name;
      control.setAttribute('aria-label',name);
      return control;
    };
    const group = (name,...items) => {
      const label = document.createElement('small');
      label.textContent = name;
      menu.append(label,...items);
    };
    const chapter = ['chapter','sub'].includes(paragraph.kind);
    if (!isDocumentBlock(m)) strip.append(tool('Details','Details öffnen',() => openSide('details',m)));
    if (!chapter) strip.append(tool('Mit KI','Mit KI bearbeiten',() => openSide('ai',m)));
    strip.append(tool('Bild','Bild hinzufügen',() => pickImagesForSection(m)));
    strip.append(tool('Einfügen','Danach einfügen',() => insert(m.id)));
    const dismissImageTools = () => {
      paper().querySelectorAll('.image-tools,.scale-grip').forEach(el => el.remove());
      if (session) session.imageId = null;
    };
    const more = tool('Mehr ▾','Weitere Aktionen',() => {
      menu.hidden = !menu.hidden;
      if (!menu.hidden) dismissImageTools();
      more.setAttribute('aria-expanded',String(!menu.hidden));
      menu.classList.toggle('upwards',!menu.hidden && menu.getBoundingClientRect().bottom > innerHeight - 8);
    });
    more.setAttribute('aria-expanded','false');
    const moves = [];
    for (const [delta,label] of [[-1,'Nach oben'],[1,'Nach unten']]) {
      const following = delta > 0 && chapter ? paragraphs.slice(i + 1) : [];
      if (delta > 0 && paragraph.kind === 'chapter' && !following.some(p => p.kind === 'chapter')) continue;
      if (delta > 0 && paragraph.kind === 'sub' && !following.some(p => ['chapter','sub'].includes(p.kind))) continue;
      const move = button(label,() => {
        const order = [...session.blocks.keys()];
        const target = order[order.indexOf(m.id)+delta];
        if (target) reorderLive(m.id,target,delta < 0 ? 'before' : 'after');
      });
      move.dataset.step = delta;
      move.disabled = !paragraphs[i+delta];
      moves.push(move);
    }
    if (isDocumentBlock(m)) group('Bericht',button('Abschnitt ändern',() => changeKind(m)),...moves,button('Absatz entfernen',() => remove(m)));
    else {
      group('Recherche',button('Canvas-Ausschnitt',() => openSide('canvas',m)),
        button('Im Canvas zeigen',() => {
          if (typeof DualReport !== 'undefined' && DualReport.isClient) {
            DualReport.showInCanvas?.(m.id);
            return;
          }
          closePreview({restoreFocus:false});
          showReportCardOnCanvas(m.id);
        }));
      group('Bericht',button('Berichtstext prüfen',() => openSide('graph',m)),button('Entwurf bearbeiten',() => openSide('draft',m)),...moves,
        button('Aus Bericht entfernen',() => { setReportIncluded(m,false); closeSide(); refresh(null); }));
    }
    const handle = button('Aktionen',() => {
      strip.hidden = !strip.hidden;
      if (!strip.hidden) dismissImageTools();
      menu.hidden = true;
      strip.classList.add('expanded');
    });
    handle.classList.add('section-handle');
    strip.append(more,menu);
    // A click must not take the caret or the selection out of the text.
    for (const control of [strip,handle]) control.onmousedown = event => event.preventDefault();
    handle.hidden = strip.hidden = menu.hidden = true;
    return [strip,handle];
  }

  function pickImagesForSection(m) {
    if (!active() || !m || !project.modules.includes(m)) return;
    let input = document.querySelector('#reportSectionImageInput');
    if (!input) {
      input = document.createElement('input');
      input.id = 'reportSectionImageInput';
      input.type = 'file';
      input.accept = 'image/*';
      input.multiple = true;
      input.className = 'visually-hidden';
      elements.previewOverlay.append(input);
    }
    input.value = '';
    input.onchange = async () => {
      const files = [...(input.files || [])];
      input.value = '';
      if (!files.length || !active() || !project.modules.includes(m)) return;
      flushNoteSave();
      lastHistoryAt = 0;
      await addModuleFiles(m, files, { includeInReport: true, imagesOnly: true });
    };
    input.click();
  }

  function bindModuleParagraphText(text, m) {
    text._autoConfirmModule = m;
    text._autoConfirmDirty = false;
    edit(text, 'Absatz bearbeiten', value => {
      text._autoConfirmDirty = true;
      setReportModuleText(text._autoConfirmModule, value, 'manual');
    }, true, 'module:' + m.id);
    if (!text._autoConfirmBlurBound) {
      text._autoConfirmBlurBound = true;
      text.addEventListener('blur', () => {
        if (!text._autoConfirmDirty) return;
        text._autoConfirmDirty = false;
        const target = text._autoConfirmModule;
        if (!target || !active() || !reportModuleText(target).trim() || project.report?.autoConfirmReportText === true) return;
        const entry = project.report.graph?.sections[target.id];
        const hasPending = reportParagraphNeedsReview(target) || (entry?.proposal && !paragraphReviewed(target, entry));
        if (hasPending && confirmParagraphReview(target)) {
          save();
          showChanges();
          session.updateCheck?.();
        }
      });
    }
  }

  function bindPaper(data) {
    bindHeader();
    session.blocks.clear();
    session.names = new Map();
    const articles = [...paper().querySelectorAll('article.module-report')];
    const rows = new Map(data.reportParagraphs.map((row,i) => [row.id,{row,article:articles[i]}]));
    const section = paper().querySelectorAll(':scope > .report-section')[3];
    // Pending blocks get a place to write or review, never a printable draft.
    const paragraphs = reportIncludedModules().map(m => {
      if (rows.has(m.id)) {
        section.append(rows.get(m.id).article);
        return rows.get(m.id).row;
      }
      const row = {id:m.id,kind:'entity',title:usedReportHeading(m),text:'',modules:[{...m,images:[],attachments:[]}]};
      section.insertAdjacentHTML('beforeend',renderPrintParagraph(row,false));
      section.lastElementChild.classList.add('live-draft-shell');
      return row;
    });
    let depth = 0;
    const lookup = new Map(project.modules.map(m => [m.id, m]));
    paper().querySelectorAll('article.module-report').forEach((block, i) => {
      const paragraph = paragraphs[i], m = lookup.get(paragraph.id);
      if (!m) return;
      session.blocks.set(m.id, block);
      const prefix = paragraph.prefix || '';
      if (paragraph.kind === 'chapter') depth = 1;
      if (paragraph.kind === 'sub') depth = 2;
      session.names.set(m.id,{prefix,kind:paragraph.kind,level:paragraph.kind === 'chapter' || !depth ? 0 : paragraph.kind === 'entity' && depth === 2 ? 2 : 1});
      const nameRow = title => {
        const nav = session.rows.get(m.id)?.querySelector('[data-target]');
        if (nav) nav.textContent = nav._prefix + title;
      };
      updatePendingSourceNotice(block, paragraph, m);
      block._owner = project;
      block._renderKey = renderKey(paragraph);
      block.dataset.liveId = m.id;
      block.ondblclick = event => { if (!isDocumentBlock(m) && !event.target.closest('[contenteditable]')) openSide('details',m); };
      block.onclick = () => focusModule(m.id);
      if (!block._hasFocusIn) {
        block._hasFocusIn = true;
        block.addEventListener('focusin', () => focusModule(m.id));
      }
      const heading = block.querySelector('.document-heading');
      if (heading) edit(heading, 'Überschrift', value => {
        m.values.reportHeading = value;
        nameRow(value || 'Absatz');
      });
      if (heading) heading.onblur = () => {
        heading.textContent = usedReportHeading(m);
        nameRow(heading.textContent || 'Freier Absatz');
      };
      const lines = [...block.querySelectorAll(':scope > p:not(.source-line)')];
      const text = lines.shift() || document.createElement('p');
      const title = block.querySelector('h3');
      if (!text.parentElement) block.insertBefore(text,title ? title.nextSibling : block.firstChild);
      lines.forEach(line => line.remove());
      text.textContent = paragraph.text;
      bindModuleParagraphText(text, m);
      const images = m.images.filter(image => image.includeInReport !== false);
      block.querySelectorAll('figure').forEach((figure, j) => bindFigure(figure, images[j], paragraph.modules[0].images[j], m.id));
      block.append(...sectionTools(m,paragraph,paragraphs,i));
    });
    buildOutline();
    session.place?.();
  }

  // Only blocks written in the document can be removed here. Research cards stay on the Canvas.
  async function remove(m) {
    const current = session;
    const images = m.images.length ? ` Die ${m.images.length === 1 ? 'zugeordnete Abbildung wird' : `${m.images.length} zugeordneten Abbildungen werden`} mit entfernt.` : '';
    if (!await confirmAction(`Diesen Absatz aus dem Dokument entfernen?${images} Rückgängig machen ist danach im Vorgang möglich.`)) return;
    if (!active() || current !== session || !project.modules.includes(m) || !isDocumentBlock(m)) return;
    const order = [...session.blocks.keys()];
    const next = order[order.indexOf(m.id) + 1] || order[order.indexOf(m.id) - 1] || null;
    deleteCanvasModule(m.id);
    if (session.side?.id === m.id) closeSide();
    showToast('Absatz entfernt');
    refresh(next);
  }

  function mountWritingTools() {
    const current = session;
    const panel = byId('documentPhrases'), divider = byId('phraseDivider');
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const recentKey = 'traceline.phrase-recent.' + activeWorkspaceId;
    let recent = [], width, saved, popup, drag;
    try {
      recent = JSON.parse(localStorage.getItem(recentKey) || '[]');
      width = Number(localStorage.getItem('traceline.phrase-width'));
    } catch { /* Device settings are optional. */ }
    if (!Array.isArray(recent)) recent = [];
    const left = document.createElement('div');
    left.id = 'documentOutlineDivider';
    left.setAttribute('role','separator');
    left.setAttribute('aria-label','Breite der Gliederung');
    left.setAttribute('aria-orientation','vertical');
    left.tabIndex = 0;
    const nav = byId('documentOutline');
    nav.after(left);
    let navWidth = 240;
    try { navWidth = Number(localStorage.getItem('traceline.outline-width')) || 240; } catch {}
    function resizeNav(px) {
      navWidth = Math.max(210,Math.min(innerWidth*.33,px));
      try { localStorage.setItem('traceline.outline-width',String(navWidth)); } catch {}
      size();
    }
    left.onpointerdown = event => { left.setPointerCapture(event.pointerId); event.preventDefault(); };
    left.onpointermove = event => { if (left.hasPointerCapture(event.pointerId)) resizeNav(event.clientX); };
    left.ondblclick = () => resizeNav(240);
    left.onkeydown = event => {
      if (event.key === 'Enter') return resizeNav(240);
      if (['ArrowLeft','ArrowRight'].includes(event.key)) {
        event.preventDefault();
        resizeNav(nav.offsetWidth + (event.key === 'ArrowLeft' ? -16 : 16));
      }
    };
    function size(value = width, persist = false, openingOutline = false) {
      const outline = byId('documentOutline');
      left.hidden = outline.hidden || innerWidth <= 1200;
      const navMax = Math.max(210,Math.min(innerWidth*.33,innerWidth - (panel.hidden ? 670 : 990)));
      outline.style.width = Math.round(Math.min(navWidth,navMax)) + 'px';
      left.setAttribute('aria-valuenow',String(outline.offsetWidth));
      if (!panel.hidden && !outline.hidden && innerWidth < 1200 && openingOutline) {
        const hide = openingOutline ? panel : outline;
        hide.hidden = true;
        byId('documentActions').querySelector('[aria-controls=' + hide.id + ']').setAttribute('aria-expanded','false');
        divider.hidden = panel.hidden;
      }
      const room = innerWidth - outline.offsetWidth - left.offsetWidth;
      const max = Math.min(1040, Math.max(338, Math.min(innerWidth * .46, room - 670)));
      const pixels = Math.round(Math.min(max, Math.max(338, value || innerWidth * .31)));
      panel.style.width = pixels + 'px';
      for (const [key, n] of Object.entries({ min:338, max:Math.round(max), now:pixels })) divider.setAttribute('aria-value' + key, n);
      if (persist) {
        width = pixels;
        try { localStorage.setItem('traceline.phrase-width', String(width)); } catch {}
      }
    }
    divider.onpointerdown = e => {
      drag = e.pointerId;
      divider.setPointerCapture(drag);
      e.preventDefault();
    };
    divider.onpointermove = e => { if (drag === e.pointerId) size(innerWidth - e.clientX); };
    divider.onlostpointercapture = () => { drag = null; size(panel.offsetWidth, true); };
    divider.ondblclick = () => size(0,true);
    divider.onkeydown = e => {
      if (e.key === 'Enter') return size(0,true);
      if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      size(panel.offsetWidth + (e.key === 'ArrowLeft' ? 24 : -24), true);
    };
    window.addEventListener('resize', () => {
      if (innerWidth <= 1000 && !nav.hidden) {
        nav.hidden = true;
        byId('documentActions').querySelector('[aria-controls=documentOutline]').setAttribute('aria-expanded','false');
      }
      size();
    }, options);
    panel.innerHTML = '<header><strong>Formulierungsbausteine</strong></header><input type="search" aria-label="Bausteine suchen" placeholder="Titel oder Text suchen …"><select aria-label="Kategorie"><option>Alle Kategorien</option></select><div class="phrase-tabs"></div><div class="phrase-results"></div>';
    const search = panel.querySelector('input'), categories = panel.querySelector('select');
    const results = panel.querySelector('.phrase-results'), tabs = panel.querySelector('.phrase-tabs');
    let filter = 'Alle';
    function remember(id) {
      recent = [id, ...recent.filter(key => key !== id)].slice(0, 12);
      try { localStorage.setItem(recentKey, JSON.stringify(recent)); } catch {}
    }
    function rememberSelection() {
      const sel = getSelection();
      if (!sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      const el = range.startContainer;
      const field = (el.nodeType === 1 ? el : el.parentElement)?.closest('[data-edit-label]');
      if (!field || !paper().contains(field) || !field.contains(range.endContainer)) return;
      saved = { range: range.cloneRange(), field, text: range.toString(), original: field.innerHTML };
      return saved;
    }
    const toolbar = document.createElement('div');
    toolbar.className = 'live-format';
    toolbar.setAttribute('role','toolbar');
    toolbar.setAttribute('aria-label','Textformatierung');
    elements.previewOverlay.append(toolbar);
    toolbar.hidden = true;
    toolbar.onmousedown = e => e.preventDefault();
    function commitText(field, text, styles, start, end = start) {
      history(field).pending = snapshot(field);
      const formatOnly = text === field._reportText;
      setStyled(field,text,styles);
      selectText(field,start,end);
      const event = new Event('input',{bubbles:true});
      event.formatOnly = formatOnly;
      field.dispatchEvent(event);
      rememberSelection();
    }
    // Lists and levels change whole lines. Each line keeps its own formatting.
    function editLines(field, start, end, action) {
      const text = field._reportText, styles = field._reportStyles;
      let at = 0;
      const lines = text.split('\n').map(line => {
        const item = line.match(reportListLine), lead = item ? item[0].length : line.match(/^\t*/)[0].length;
        const from = at;
        at += line.length + 1;
        return { from, stop:at-1, level:line.match(/^\t*/)[0].length, kind:item ? item[2] ? 'bullet' : 'number' : '',
          number:Number(item?.[3]), content:line.slice(lead), codes:styles.slice(from+lead,at-1), mark:item ? styles[from+lead-2] : 0 };
      });
      const chosen = lines.filter(line => line.stop >= start && line.from <= Math.max(start,end-1));
      if (action === 'indent' || action === 'outdent') {
        for (const line of chosen) line.level = action === 'indent' ? Math.min(5,line.level+1) : Math.max(0,line.level-1);
      } else {
        const clear = chosen.every(line => line.kind === action);
        for (const line of chosen) { line.kind = clear ? '' : action; line.number = 0; }
      }
      // Count again within the lists that were touched; the first number stays.
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i].kind) continue;
        let last = i;
        while (lines[last+1]?.kind) last++;
        const list = lines.slice(i,last+1), counts = [];
        if (list.some(line => chosen.includes(line))) for (const line of list) {
          counts.length = Math.min(counts.length,line.level+1);
          if (line.kind !== 'number') continue;
          counts[line.level] = counts[line.level] ? counts[line.level]+1 : line === list[0] && line.number || 1;
          line.number = counts[line.level];
        }
        i = last;
      }
      let result = '';
      const parts = [];
      for (const line of lines) {
        const lead = '\t'.repeat(line.level) + (line.kind === 'bullet' ? '• ' : line.kind ? line.number + '. ' : '');
        if (parts.length) { result += '\n'; parts.push([line.from ? styles[line.from-1] : 0]); }
        line.at = result.length;
        parts.push(new Uint8Array(lead.length).fill(line.kind ? line.mark : 0),line.codes);
        result += lead + line.content;
        line.end = result.length;
      }
      const codes = new Uint8Array(result.length);
      let cursor = 0;
      for (const part of parts) { codes.set(part,cursor); cursor += part.length; }
      const last = chosen.at(-1);
      if (start === end) commitText(field,result,codes,Math.max(last.at,last.end-(last.stop-start)));
      else commitText(field,result,codes,action.endsWith('dent') ? chosen[0].at : last.end,last.end);
    }
    function format(action) {
      const target = rememberSelection();
      if (!target?.field.dataset.formatKey) return;
      const {field,range} = target;
      const text = field._reportText, styles = field._reportStyles.slice();
      const [start,end] = offsets(field,range);
      if (typeof action === 'string') {
        editLines(field,start,end,action);
        return;
      }
      if (start === end) return;
      const clear = action > 0 && action < 16 && styles.subarray(start,end).every(v => v & action);
      for (let i=start;i<end;i++) {
        styles[i] = !action ? 0 : action >= 16 ? (styles[i]&15) | action :
          clear ? styles[i] & ~action : styles[i] | action;
      }
      commitText(field,text,styles,start,end);
    }
    function formatButton(label,title,action) {
      const control = button(label,() => format(action));
      control.title = title;
      control.setAttribute('aria-label', title);
      toolbar.append(control);
      return control;
    }
    for (const args of [['B','Fett',1],['I','Kursiv',2],['U','Unterstreichen',4],['S','Durchstreichen',8],
      ['•','Aufzählung','bullet'],['1.','Nummerierte Liste','number'],
      ['⇤','Ausrücken','outdent'],['⇥','Einrücken','indent'],['Tx','Formatierung entfernen',0]]) formatButton(...args);
    ['Gelb','Grün','Blau','Rosa','Orange'].forEach((name,i) => {
      const control = formatButton('','Textmarker ' + name,(i+1)*16);
      control.style.background = reportMarkers[i+1];
    });
    function positionBar() {
      toolbar.hidden = true;
      const target = rememberSelection();
      if (!target?.text || !target.field.dataset.formatKey || !target.field.isConnected) return;
      const box = target.range.getBoundingClientRect();
      if (box.bottom < 0 || box.top > innerHeight) return;
      toolbar.hidden = false;
      toolbar.style.left = Math.max(4,Math.min(innerWidth-toolbar.offsetWidth-4,box.left))+'px';
      toolbar.style.top = (box.top > toolbar.offsetHeight+8 ? box.top-toolbar.offsetHeight-6 : box.bottom+6)+'px';
    }
    document.addEventListener('selectionchange',positionBar,options);
    paper().parentElement.addEventListener('scroll',positionBar,options);
    controller.signal.addEventListener('abort', () => toolbar.remove());
    paper().addEventListener('keydown', event => {
      if (!event.target.dataset.formatKey || event.isComposing) return;
      if (event.ctrlKey || event.metaKey) {
        const command = {b:1,i:2,u:4}[event.key.toLowerCase()];
        if (command) { event.preventDefault(); format(command); }
        return;
      }
      if (event.key === 'Tab' && !event.altKey) {
        // Only inside a list or an indented line; elsewhere Tab leaves the field.
        const target = rememberSelection();
        if (!target) return;
        const {field} = target, [start,end] = offsets(field,target.range), text = field._reportText;
        const row = text.slice(text.lastIndexOf('\n',start-1)+1).split('\n')[0];
        if (event.shiftKey ? row[0] !== '\t' : row[0] !== '\t' && !reportListLine.test(row)) return;
        event.preventDefault();
        editLines(field,start,end,event.shiftKey ? 'outdent' : 'indent');
        return;
      }
      if (event.key !== 'Enter' || event.shiftKey) return;
      const target = rememberSelection();
      if (!target || target.text) return;
      const {field,range} = target;
      const [pos] = offsets(field,range);
      const text = field._reportText, styles = field._reportStyles;
      const row = text.slice(0,pos).split('\n').pop();
      const match = row.match(reportListLine);
      if (!match) return;
      event.preventDefault();
      const exit = row === match[0] && (!text[pos] || text[pos] === '\n');
      const from = exit ? pos-row.length : pos;
      const extra = exit ? '' : '\n'+match[1]+(match[3] ? Number(match[3])+1 + '. ' : '• ');
      const result = text.slice(0,from)+extra+text.slice(pos);
      const codes = new Uint8Array(result.length);
      codes.set(styles.subarray(0,from));
      codes.set(styles.subarray(pos),from+extra.length);
      commitText(field,result,codes,from+extra.length);
    },options);
    // Never mix browser undo records (which refer to live DOM nodes) with
    // restored snapshots. Each editable field owns one bounded history.
    const histories = new WeakMap();
    let inserting = false;
    function snapshot(field) {
      const selection = getSelection();
      function position(node, offset) {
        if (!node || !field.contains(node)) return null;
        const path = [];
        while (node !== field) {
          path.unshift(Array.prototype.indexOf.call(node.parentNode.childNodes, node));
          node = node.parentNode;
        }
        return { path, offset };
      }
      return { content:field.cloneNode(true), start:position(selection.anchorNode,selection.anchorOffset),
        end:position(selection.focusNode,selection.focusOffset) };
    }
    function history(field) {
      if (!histories.has(field)) histories.set(field, { undo:[], redo:[], last:snapshot(field) });
      return histories.get(field);
    }
    function restore(field, redo, nativeApplied = false) {
      const h = history(field);
      const state = (redo ? h.redo : h.undo).pop();
      if (!state && !nativeApplied) return;
      if (state) (redo ? h.undo : h.redo).push(nativeApplied ? h.last : snapshot(field));
      const savedState = state || h.last;
      field.replaceChildren(...savedState.content.cloneNode(true).childNodes);
      if (field.dataset.formatKey) {
        const text = field.textContent;
        setStyled(field,text,reportStyles(text,{hash:ReportWorkspace.inputFingerprint(text),runs:JSON.parse(savedState.content.dataset.runs)}));
      }
      const locate = point => point.path.reduce((node,i) => node.childNodes[i], field);
      if (savedState.start && savedState.end) {
        getSelection().setBaseAndExtent(locate(savedState.start),savedState.start.offset,locate(savedState.end),savedState.end.offset);
      } else getSelection().collapse(field,field.childNodes.length);
      h.last = savedState;
      h.pending = h.group = null;
      lastHistoryAt = 0;
      field.oninput({formatOnly:field.dataset.formatKey && savedState.content.textContent === (redo ? h.undo : h.redo).at(-1)?.content.textContent});
      flushNoteSave();
      rememberSelection();
    }
    // Some menu commands cannot be cancelled in beforeinput. Intercept
    // their input before the editable field writes the browser's stale DOM.
    paper().addEventListener('input', event => {
      if (!['historyUndo','historyRedo'].includes(event.inputType) || !histories.has(event.target)) return;
      event.stopImmediatePropagation();
      restore(event.target,event.inputType === 'historyRedo',true);
    }, { ...options, capture:true });
    paper().addEventListener('keydown', event => {
      if (!event.target.matches('[data-edit-label]') || event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      event.stopPropagation();
      restore(event.target, key === 'y' || event.shiftKey);
    }, options);
    paper().addEventListener('beforeinput', event => {
      const field = event.target;
      if (!field.matches('[data-edit-label]')) return;
      if (['historyUndo','historyRedo'].includes(event.inputType)) {
        if (event.cancelable) {
          event.preventDefault();
          restore(field,event.inputType === 'historyRedo');
        }
        return;
      }
      history(field).pending = snapshot(field);
    }, options);
    paper().addEventListener('input', event => {
      const field = event.target;
      if (!field.matches('[data-edit-label]')) return;
      const h = history(field);
      const before = h.pending || h.last;
      const now = performance.now();
      const group = !inserting && ['insertText','insertCompositionText','deleteContentBackward','deleteContentForward'].includes(event.inputType)
        ? event.inputType : null;
      const continuous = group && h.group === group && now - h.time < 900
        && JSON.stringify(before.start) === JSON.stringify(h.last.end)
        && JSON.stringify(before.start) === JSON.stringify(before.end);
      if (!continuous) {
        h.undo.push(before);
        if (h.undo.length > 80) h.undo.shift();
      }
      h.redo.length = 0;
      h.group = group;
      h.time = now;
      h.pending = null;
      h.last = snapshot(field);
    }, options);
    function write(target, value, replace = false) {
      if (!target || !target.field.isConnected || target.field.innerHTML !== target.original || !target.field.contains(target.range.startContainer)
          || !target.field.contains(target.range.endContainer) || target.range.toString() !== target.text || !active() || current !== session) {
        showToast('Bitte die Einfügestelle im Dokument erneut auswählen.');
        return false;
      }
      const {field,range} = target;
      field.focus({preventScroll:true});
      if (!replace) range.collapse(false);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      lastHistoryAt = 0;
      const h = history(field);
      h.pending = snapshot(field);
      const plain = field.getAttribute('aria-multiline') === 'true' ? value : value.replace(/\s*\n\s*/g,' ');
      let ok;
      inserting = true;
      try { ok = document.execCommand('insertText', false, plain); }
      finally { inserting = false; h.pending = null; }
      if (!ok) {
        showToast('Einfügen nicht möglich. Bitte den Text kopieren.');
        return false;
      }
      flushNoteSave();
      rememberSelection();
      return true;
    }
    async function copy(value) {
      try { await navigator.clipboard.writeText(value); showToast('Text kopiert'); return true; }
      catch { showToast('Bitte den Text markieren und manuell kopieren.'); return false; }
    }
    function render() {
      const favorites = phraseFavorites();
      const items = findPhrases(search.value, categories.selectedIndex ? categories.value : undefined, favorites);
      const shown = filter === 'Favoriten' ? items.filter(p => favorites.has(p.id)) :
        filter === 'Zuletzt' ? recent.map(id => items.find(p => p.id === id)).filter(Boolean) : items;
      results.replaceChildren();
      for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.textContent === filter));
      if (!shown.length) results.textContent = 'Keine passenden Bausteine.';
      for (const phrase of shown) {
        const card = document.createElement('article');
        card.innerHTML = phraseRowContent(phrase) + '<p></p><footer></footer>';
        card.querySelector('p').textContent = phrase.text;
        const fav = favorites.has(phrase.id);
        const star = button(fav ? '★' : '☆', () => { savePhraseFavorite(phrase.id, !fav); render(); });
        star.setAttribute('aria-label', fav ? 'Aus Favoriten entfernen' : 'Als Favorit markieren');
        card.querySelector('footer').append(star, button('Kopieren', async () => {
          if (await copy(phrase.text)) remember(phrase.id);
        }), button('Einfügen', () => { if (write(saved, phrase.text)) remember(phrase.id); }));
        results.append(card);
      }
    }
    function reload() {
      const old = categories.selectedIndex ? categories.value : null;
      categories.length = 1;
      for (const name of phraseCategories()) categories.add(new Option(name,name,false,name === old));
      render();
    }
    function create(text = '') {
      if (text.length > 1000) return showToast('Bitte höchstens 1.000 Zeichen markieren.');
      openPhraseEditor();
      const input = byId('newPhraseInput');
      input.value = text;
      input.closest('dialog').addEventListener('close', () => { if (current === session) reload(); }, { once:true });
    }
    panel.querySelector('header').append(button('×', () => session.togglePhrases.click()));
    const manage = button('Verwalten',() => {
      manage.addEventListener('focus',reload,{once:true,signal:controller.signal});
      openPhraseLibrary({returnFocus:manage});
    });
    panel.querySelector('header').insertBefore(manage,panel.querySelector('header button'));
    panel.append(button('+ Neuer Baustein', () => create()));
    for (const name of ['Alle','Favoriten','Zuletzt']) tabs.append(button(name, () => { filter = name; render(); }));
    search.oninput = categories.onchange = render;
    current.size = size;
    size();
    current.toggle = () => {
      if (current.side) closeSide();
      divider.hidden = panel.hidden = !panel.hidden;
      if (!panel.hidden) { size(); reload(); search.focus(); }
    };

    function protectedValues(text) {
      // Ignore sentence punctuation, keep complete handles, addresses and IDs.
      const values = text.match(/(?:https?:\/\/|www\.)[^\s<>"„“]+|[\p{L}\d._%+-]+@[\p{L}\d.-]+|@[\p{L}\d_.-]+|[\p{L}\d_-]+(?:\.[\p{L}\d_-]+)*\.[a-z]{2,}(?:\/[^\s<>"„“]*)?|[+−-]?[\p{L}\d_-]*\d[\p{L}\d_-]*(?:[.,:/-]\d+)*|[€$£¥%]|\b(?:Euro|EUR|USD|GBP|CHF|Dollar)\b/giu) || [];
      return values.map(value => value.replace(/[.,;:!?)]*$/u,'')).sort();
    }

    function suggest(target) {
      const dialog = document.createElement('dialog');
      dialog.className = 'canvas-action-dialog document-suggestion';
      dialog.innerHTML = '<h2>KI-Formulierungsvorschlag</h2><small>Original</small><p></p><small>Lokaler Vorschlag</small><p role="status"></p><small data-check>Bitte den Vorschlag vor der Übernahme inhaltlich prüfen.</small><footer></footer>';
      document.body.append(dialog);
      const original = dialog.querySelector('p');
      const hint = dialog.querySelector('[data-check]');
      let suggestion;
      const output = dialog.querySelector('[role=status]');
      const valid = () => dialog.open && session === current && active();
      const again = button('Neuer Vorschlag', run);
      const copyButton = button('Kopieren', () => copy(suggestion));
      const replace = button('Übernehmen', () => {
        dialog.close();
        write(target, suggestion, true);
      });
      async function run() {
        again.disabled = copyButton.disabled = replace.disabled = true;
        suggestion = '';
        original.textContent = target.text;
        hint.hidden = true;
        output.textContent = 'Formulierung wird lokal erstellt …';
        try {
          await refreshLocalLlmStatus();
          if (!valid()) return;
          const reason = reportLlmUnavailableReason();
          if (reason) throw new Error(reason);
          const result = await generateLocalReportBlock('rewrite', {
            sourceText:target.text, instruction:'Nur den markierten Text sachlich umformulieren. Keine Ergänzungen. Namen, Zahlen, Kennungen, URLs, Verneinungen und Sicherheit der Aussagen unverändert lassen.',
            shouldStop: () => !valid() || textGenerationSettings.provider !== 'localLlm'
          });
          if (!valid()) return;
          if (!result.text.trim()) throw new Error('Das Modell hat keinen Vorschlag geliefert.');
          if (JSON.stringify(protectedValues(target.text)) !== JSON.stringify(protectedValues(result.text))) {
            throw new Error('Inhaltsprüfung: Zahlen, Beträge, Kennungen oder Links weichen ab. Bitte einen neuen Vorschlag erstellen.');
          }
          suggestion = result.text;
          const [before, after] = investigationWordDiff(target.text, suggestion, true);
          original.innerHTML = before;
          output.innerHTML = after;
          hint.hidden = false;
          hint.textContent = result.reviewIssues?.length
            ? 'Mögliche Bedeutungsänderung. Bitte Namen, Verneinungen und Aussagesicherheit prüfen.'
            : 'Bitte den Vorschlag vor der Übernahme inhaltlich prüfen.';
          copyButton.disabled = replace.disabled = false;
        } catch (error) { if (valid()) output.textContent = errorText(error); }
        finally { again.disabled = false; }
      }
      const close = button('×', () => dialog.close());
      close.setAttribute('aria-label','Schließen');
      dialog.querySelector('h2').append(close);
      dialog.querySelector('footer').append(again,copyButton,replace);
      dialog.onclose = () => dialog.remove();
      controller.signal.addEventListener('abort', () => dialog.close(), {once:true});
      dialog.showModal();
      run();
    }
    function dismiss() { popup?.remove(); popup = null; }
    document.addEventListener('pointerdown', e => { if (!popup?.contains(e.target)) dismiss(); }, options);
    document.addEventListener('keydown', e => {
      if (popup && e.key === 'Escape') { e.stopImmediatePropagation(); dismiss(); }
    }, { ...options, capture:true });
    paper().addEventListener('contextmenu', event => {
      const target = rememberSelection();
      if (!target?.text.trim() || !target.field.contains(event.target) || !target.field.closest('.report-section')) return;
      event.preventDefault();
      dismiss();
      popup = document.createElement('div');
      popup.className = 'document-menu';
      popup.append(button('Kopieren', () => { dismiss(); copy(target.text); }),
        button('KI-Formulierungsvorschlag', () => { dismiss(); suggest(target); }),
        button('Als Baustein speichern', () => { dismiss(); create(target.text); }));
      elements.previewOverlay.append(popup);
      popup.style.left = Math.max(0,Math.min(event.clientX,innerWidth-popup.offsetWidth))+'px';
      popup.style.top = Math.max(0,Math.min(event.clientY,innerHeight-popup.offsetHeight))+'px';
    }, options);
    current.dispose = () => {
      controller.abort();
      dismiss();
      divider.hidden = panel.hidden = true;
      panel.replaceChildren();
      left.remove();
      divider.ondblclick = divider.onpointerdown = divider.onpointermove = divider.onlostpointercapture = divider.onkeydown = null;
    };
  }

  function open(data, logo, focusId, direct = false) {
    close();
    if (isDocumentationCase()) return;
    const inDualClient = typeof DualReport !== 'undefined' && DualReport.isClient;
    if (workView !== 'report') setWorkView('report',false);
    session = { owner: project, blocks: new Map(), names: new Map(), rows: new Map(), logo, direct, filter:'included' };
    const tools = byId('documentActions');
    tools.hidden = false;
    byId('closePreviewButton').textContent = inDualClient ? 'Fenster schließen' : direct ? '‹ Zum Canvas' : 'Zurück zur Bearbeitung';
    byId('previewTitle').textContent = 'Dokument bearbeiten';
    byId('documentHint').textContent = 'Zum Schreiben direkt in den Text klicken';
    function panelButton(label, id, toggle) {
      const panel = byId(id);
      const control = button(label, () => {
        toggle(panel);
        control.setAttribute('aria-expanded', String(!panel.hidden));
      });
      control.setAttribute('aria-controls', id);
      control.setAttribute('aria-expanded', 'false');
      return control;
    }
    function sideButton(label, kind) {
      const control = button(label,() => session.side?.kind === kind ? closeSide() : openSide(kind));
      control.dataset.side = kind;
      control.setAttribute('aria-expanded','false');
      return control;
    }
    const gap = name => { const el = document.createElement('span'); el.className = name; return el; };
    const listeners = new AbortController(), signal = listeners.signal;
    session.stopPlacement = () => listeners.abort();
    const outlineButton = panelButton('Gliederung', 'documentOutline', nav => { nav.hidden = !nav.hidden; session.size(undefined,false,!nav.hidden); });
    tools.replaceChildren(outlineButton);
    if (inDualClient) {
      const syncLabel = document.createElement('label');
      syncLabel.className = 'dual-selection-sync';
      syncLabel.title = 'Auswahl zwischen Recherche-Canvas und Bericht synchronisieren';
      const syncBox = document.createElement('input');
      syncBox.type = 'checkbox';
      syncBox.id = 'dualSelectionSync';
      syncBox.checked = DualReport.getSelectionSync();
      syncBox.onchange = () => DualReport.setSelectionSync(syncBox.checked);
      syncLabel.append(syncBox, document.createTextNode('Auswahl synchronisieren'));
      tools.append(syncLabel);
    } else if (direct && typeof BroadcastChannel !== 'undefined') {
      const dual = button('In eigenem Fenster', () => DualReport.openHost({ focusId: session.id }));
      dual.id = 'openDualReportWindow';
      dual.title = 'Bericht in eigenem Fenster öffnen';
      dual.setAttribute('aria-label', 'Bericht in eigenem Fenster öffnen');
      tools.append(dual);
    }
    const wikiHelp = button('?', () => window.openWiki?.(inDualClient ? 'zweimonitor' : 'bericht'));
    wikiHelp.className = 'button secondary small wiki-context-button';
    wikiHelp.dataset.wikiTopic = inDualClient ? 'zweimonitor' : 'bericht';
    wikiHelp.title = inDualClient ? 'Hilfe zum Zweimonitorbetrieb (F1)' : 'Hilfe zum Berichtseditor (F1)';
    wikiHelp.setAttribute('aria-label', inDualClient ? 'Hilfe zum Zweimonitorbetrieb' : 'Hilfe zum Berichtseditor');
    tools.append(wikiHelp);
    mountWritingTools();
    session.togglePhrases = panelButton('Bausteine', 'documentPhrases', session.toggle);
    session.togglePhrases.title = 'Formulierungsbausteine';
    session.togglePhrases.setAttribute('aria-label','Formulierungsbausteine');
    tools.append(button('＋ Einfügen', () => insert(session.id)),session.togglePhrases,sideButton('KI-Redaktion','all'),gap('editor-line'));
    for (const [redo,title] of [[false,'Rückgängig'],[true,'Wiederholen']]) {
      const control = button(redo ? '↷':'↶',() => travel(redo));
      control.title = title;
      control.setAttribute('aria-label',title);
      control.classList.add('editor-history');
      tools.append(control);
    }

    // Rarely used settings share one menu.
    const settings = document.createElement('div'), entries = document.createElement('div');
    settings.className = 'editor-menu';
    entries.className = 'editor-menu-list';
    entries.hidden = true;
    const settingsButton = button('Einstellungen ▾',() => showSettings(entries.hidden));
    settingsButton.setAttribute('aria-expanded','false');
    function showSettings(open) {
      entries.hidden = !open;
      settingsButton.setAttribute('aria-expanded',String(open));
    }
    session.closeMenu = () => {
      if (entries.hidden) return false;
      showSettings(false);
      return true;
    };
    entries.append(button('Kopfzeile & Logo', () => {
      const current = session;
      openReportHeaderEditor(async () => {
        const newLogo = await availableReportLogo(current.owner.case);
        if (!active() || current !== session) return;
        session.logo = newLogo;
        refresh(null);
        paper().parentElement.scrollTop = 0;
      });
    }),button('Profile verwalten',openProfileManager),button('Exporteinstellungen',() => openSide('layout')),button('Handbuch zum Berichtseditor',() => window.openWiki?.(inDualClient ? 'zweimonitor' : 'bericht')),byId('previewCasesButton'));
    entries.addEventListener('click',() => showSettings(false),{signal});
    settings.append(settingsButton,entries);

    if (direct) {
      // The bar floats beside the heading. Without room there, only a small button stays in the page margin.
      let last;
      session.place = () => {
        if (last) for (const el of last.querySelectorAll('.section-strip,.section-handle,.section-menu')) el.hidden = true;
        const block = session.blocks.get(session.id);
        if (!block || (!getSelection().isCollapsed && paper().contains(getSelection().anchorNode))) return;
        last = block;
        const handle = block.querySelector('.section-handle'), strip = block.querySelector('.section-strip');
        if (!strip) return;
        const rect = block.getBoundingClientRect();
        const top = paper().parentElement.getBoundingClientRect().top + 8;
        if (rect.bottom < top || rect.top > innerHeight) return;
        const edge = block.querySelector('.document-heading')?.getBoundingClientRect();
        strip.hidden = false;
        strip.classList.remove('expanded');
        strip.lastChild.previousSibling.setAttribute('aria-expanded','false');
        const compact = session.typing || !edge || edge.right + strip.offsetWidth + 18 > rect.right || edge.top < top;
        const beside = edge ? edge.top - rect.top + edge.height/2 - strip.offsetHeight/2 : 0;
        handle.style.top = strip.style.top = (compact ? Math.min(Math.max(0,rect.height-25),Math.max(0,top-rect.top)) : beside)+'px';
        strip.hidden = compact;
        handle.hidden = !compact;
      };
      const place = session.place;
      for (const [node,event] of [[window,'resize'],[paper().parentElement,'scroll'],[document,'selectionchange']])
        node.addEventListener(event,place,{signal});
      const typing = value => () => { if (session.typing !== value) { session.typing = value; place(); } };
      paper().addEventListener('input',typing(true),{signal});
      paper().addEventListener('focusout',typing(false),{signal});
      paper().addEventListener('pointerdown',event => { if (!event.target.closest('.section-strip,.section-handle')) typing(false)(); },{signal});
      document.addEventListener('pointerdown',event => {
        if (!event.target.closest?.('.editor-menu')) session.closeMenu();
        if (!event.target.closest?.('.section-strip,.section-handle') && last?.querySelector('.section-strip.expanded,.section-menu:not([hidden])')) place();
      },{signal});

      const dialog = document.createElement('dialog');
      dialog.className = 'live-check';
      const review = elements.previewReview;
      const back = button('Zurück zum Dokument', () => dialog.close());
      let filter, position = 0, returning = false;
      const show = button('Exportprüfung', () => {
        renderPreviewReview(false);
        // In its own window the list is always open; a jump back keeps filter and position.
        review.querySelector('[data-review-toggle]')?.remove();
        review.querySelector('ul').hidden = false;
        const hint = reportOrderHint(null,'included');
        if (hint) {
          const message = document.createElement('p');
          message.textContent = hint;
          review.append(message);
        }
        [...review.querySelectorAll('.review-filters button')].find(b => b.textContent === filter)?.click();
        returning = false;
        dialog.showModal();
        review.querySelector('ul').scrollTop = position;
        session.updateCheck();
      });
      dialog.addEventListener('close',() => { position = review.querySelector('ul')?.scrollTop || 0; },{signal});
      const badge = (control,label,count,name,bad = false) => {
        control.textContent = label;
        if (!count) return;
        const mark = document.createElement('span');
        mark.className = 'editor-count' + (bad ? ' is-error' : '');
        mark.textContent = name;
        control.append(' ',mark);
      };
      const changes = sideButton('Änderungen','changes');
      session.showCount = count => badge(changes,'Änderungen',count,String(count));
      session.updateCheck = () => {
        const checks = buildReportReview();
        const errors = checks.filter(c => c.level === 'error').length, hints = checks.filter(c => c.level !== 'ok').length;
        const label = returning ? '‹ Zurück zur Exportprüfung' : 'Exportprüfung';
        badge(show,errors || hints ? label : label + ' ✓',errors || hints,errors ? errors + ' Fehler' : hints + (hints === 1 ? ' Hinweis' : ' Hinweise'),errors > 0);
      };
      const marker = document.createComment('Prüfung');
      review.before(marker);
      review.hidden = false;
      dialog.append(review,back);
      dialog.addEventListener('click',event => {
        if (event.target.closest('.review-filters button')) filter = event.target.textContent;
        if (event.target.closest('[data-open-report-details],[data-open-report-paragraph]')) {
          position = review.scrollTop;
          returning = true;
          dialog.close();
          session.updateCheck();
        }
      },true);
      elements.previewOverlay.append(dialog);
      session.cleanupCheck = () => { dialog.close(); marker.replaceWith(review); dialog.remove(); };
      const endGroup = document.createElement('div');
      endGroup.className = 'editor-end-group';
      endGroup.append(changes, show, settings);
      tools.append(endGroup);
      session.updateCheck();
    } else {
      const endGroup = document.createElement('div');
      endGroup.className = 'editor-end-group';
      endGroup.append(settings);
      tools.append(endGroup);
    }
    byId('previewCasesButton').hidden = false;
    bindPaper(data);
    const current = session;
    current.revision = 0;
    current.changed = () => {
      const revision = current.revision;
      queueMicrotask(() => {
        if (!active() || current !== session || revision !== current.revision) return;
        const typing = editing(), before = current.change;
        // Never rebuild a paragraph under the caret; its section follows on leaving the field.
        if (typing) {
          document.activeElement.addEventListener('blur',current.changed,{once:true});
          showChanges();
        } else refresh(null);
        if (!current.side) return;
        const {kind,id} = current.side, panel = byId('documentPhrases');
        const m = id && project.modules.find(item => item.id === id);
        if (id && !m) return closeSide();
        if (!['intro','conclusion','ai','all','graph','changes'].includes(kind)) return;
        const inside = panel.contains(document.activeElement), top = panel.scrollTop;
        openSide(kind,m);
        if (kind !== 'changes' || current.change === before) panel.scrollTop = top;
        else if (current.change && !typing) jumpTo(openReportChanges().find(item => item.key === current.change).id);
        if (inside) panel.querySelector('[data-change-title]')?.focus({preventScroll:true});
      });
    };
    async function travel(redo) {
      flushNoteSave();
      if (typeof DualReport !== 'undefined' && DualReport.isClient) {
        DualReport.requestHistory(redo);
        return;
      }
      if (applyingHistory || !(redo ? redoStack : undoStack).length) return;
      closeSide();
      paper().inert = true;
      try {
        await (redo ? redoProject() : undoProject());
        if (current !== session || project.id !== current.owner.id) return;
        current.owner = project;
        lastHistoryAt = 0;
        refresh(null);
      } finally { paper().inert = false; }
    }
    paper().parentElement.scrollTop = 0;
    if (focusId) focusModule(focusId, true, { broadcast: false });
  }

  function close() {
    if (!session) return;
    const { owner, timer } = session;
    session.disconnect?.();
    session.stopPlacement?.();
    session.cleanupCheck?.();
    session.revision++;
    closeSide();
    byId('closePreviewButton').textContent = 'Zurück zur Bearbeitung';
    byId('previewCasesButton').hidden = true;
    byId('systemPrintButton').before(byId('previewCasesButton'));
    clearTimeout(timer);
    session.dispose();
    byId('documentOutline').hidden = byId('documentActions').hidden = true;
    byId('previewTitle').textContent = 'Berichtsvorschau';
    byId('documentHint').textContent = ' Darstellung vor dem PDF-Export prüfen';
    session = null;
    if (owner !== project) return;
    flushNoteSave();
    renderCaseForm();
    setWorkView('canvas');
    renderModules();
    renderInspector();
  }

  // Escape goes one step back: open menu, then side panel. It never closes the document.
  function escape() {
    if (!active() || session.closeMenu()) return;
    if (paper().querySelector('.section-strip.expanded:not([hidden]),.section-menu:not([hidden])')) return session.place();
    if (session.side) closeSide();
    else if (!byId('documentPhrases').hidden) session.togglePhrases.click();
  }

  function focusPanel(selector) {
    queueMicrotask(() => byId('liveReportTools')?.querySelector(selector)?.focus({preventScroll:true}));
  }

  // New AI proposals continue in the shared list of open changes.
  function reviewProposals() {
    if (!active() || session.side?.kind !== 'all') return;
    const first = openReportChanges().find(item => item.source === 'KI');
    if (first) reviewChange(first.id,first.key);
  }

  function syncOwner(nextProject, { preserveSide = false } = {}) {
    if (!session || !nextProject) return;
    session.owner = nextProject;
    if (!preserveSide) {
      closeSide();
    } else if (session.side?.id && !project.modules.some(m => m.id === session.side.id)) {
      closeSide();
    }
    refresh(null);
    if (preserveSide && session.side?.kind === 'details' && session.side.id) {
      const inspectorFocused = byId('inspector')?.contains(document.activeElement)
        && document.activeElement?.matches('input,textarea,select,[contenteditable]');
      if (!inspectorFocused) renderInspector();
    }
  }

  function syncRemote(result) {
    if (!active()) return;
    if (result && Object.hasOwn(result, 'logo')) session.logo = result.logo;
    const typing = editing() && !(typeof DualReport !== 'undefined' && DualReport.isClient && !document.hasFocus());
    if (session.side?.id && !project.modules.some(m => m.id === session.side.id)) {
      closeSide();
    }
    if (typing) {
      // Never rebuild the active editable node under the caret. Other sections
      // update, insert or disappear live while keeping scroll anchored to the caret.
      const viewport = paper().parentElement;
      const edge = viewport.getBoundingClientRect().top;
      const anchors = [...session.blocks]
        .filter(([, el]) => el.getBoundingClientRect().bottom > edge)
        .map(([k, el]) => [k, el.getBoundingClientRect().top]);
      const activeArticle = document.activeElement?.closest?.('article[data-live-id]');
      const activeId = activeArticle?.dataset?.liveId || null;
      const activeTop = activeArticle?.getBoundingClientRect().top;
      const data = collectReportData();
      const stage = document.createElement('article');
      renderPrintReport(data, session.logo, stage);
      const liveSection = paper().querySelectorAll(':scope > .report-section')[3];
      const stageSection = stage.querySelectorAll(':scope > .report-section')[3];
      const fresh = stageSection?.querySelectorAll('article') || [];
      const freshById = new Map(data.reportParagraphs.map((row, idx) => [row.id, { row, node: fresh[idx], index: idx }]));
      const expectedIds = new Set(reportIncludedModules().map(m => m.id));
      // Remove excluded/deleted blocks immediately, even if the caret rested inside them.
      for (const [id, old] of [...session.blocks.entries()]) {
        if (!expectedIds.has(id)) {
          old.remove();
          session.blocks.delete(id);
          if (session.id === id) session.id = null;
        }
      }
      // Update existing blocks or insert newly included/added blocks in order.
      let prevNode = liveSection?.querySelector(':scope > .report-intro') || null;
      for (const row of data.reportParagraphs) {
        const id = row.id;
        const old = session.blocks.get(id);
        const replacement = freshById.get(id);
        if (id === activeId) {
          const activeMod = project.modules.find(item => item.id === id);
          if (old && replacement && activeMod) {
            updateActiveBlockNonEditableParts(old, replacement.node, replacement.row, activeMod);
            if (typeof DualReport !== 'undefined' && DualReport.isClient && !document.hasFocus()) {
              const headingEl = old.querySelector('.document-heading');
              const nextHeading = usedReportHeading(activeMod);
              if (headingEl && headingEl.textContent !== nextHeading) headingEl.textContent = nextHeading;
              const textEl = old.querySelector(':scope > p[data-edit-label="Absatz bearbeiten"]');
              if (textEl && textEl.textContent !== replacement.row.text) {
                setStyled(textEl, replacement.row.text, reportStyles(replacement.row.text, project.report.formats?.['module:' + activeMod.id]));
              }
              old._renderKey = renderKey(replacement.row);
            }
          }
          prevNode = old || prevNode;
          continue;
        }
        if (old && replacement) {
          if (old._renderKey !== renderKey(replacement.row)) {
            const newNode = replacement.node;
            old.replaceWith(newNode);
            session.blocks.set(id, newNode);
            bindSingleBlock(newNode, replacement.row, data);
            prevNode = newNode;
          } else {
            prevNode = old;
          }
        } else if (!old && replacement && liveSection) {
          const newNode = replacement.node;
          if (prevNode && prevNode.parentElement === liveSection) prevNode.after(newNode);
          else liveSection.append(newNode);
          session.blocks.set(id, newNode);
          bindSingleBlock(newNode, replacement.row, data);
          prevNode = newNode;
        }
      }
      // Keep evidence appendix synchronized without touching the active paragraph.
      const liveAppendix = paper().querySelector('section.evidence-appendix');
      const freshAppendix = stage.querySelector('section.evidence-appendix');
      if (liveAppendix && freshAppendix) liveAppendix.replaceWith(freshAppendix);
      else if (liveAppendix && !freshAppendix) liveAppendix.remove();
      else if (!liveAppendix && freshAppendix) paper().append(freshAppendix);
      if (activeArticle?.isConnected && Number.isFinite(activeTop)) {
        viewport.scrollTop += activeArticle.getBoundingClientRect().top - activeTop;
      } else {
        const kept = anchors.find(([k]) => session.blocks.get(k)?.isConnected);
        if (kept) viewport.scrollTop += session.blocks.get(kept[0]).getBoundingClientRect().top - kept[1];
      }
      buildOutline();
      showChanges();
      session.updateCheck?.();
      if (activeArticle?.isConnected && editing()) {
        document.activeElement.addEventListener('blur', (event) => {
          if (event.relatedTarget?.closest?.('article[data-live-id]')) return;
          setTimeout(() => {
            if (active() && !editing()) refresh(null);
          }, 0);
        }, { once: true });
      }
      return;
    }
    refresh(null);
    if (session.side?.kind === 'details' && session.side.id) {
      const inspectorFocused = byId('inspector')?.contains(document.activeElement)
        && document.activeElement?.matches('input,textarea,select,[contenteditable]');
      const touched = !result?.changedIds?.length || result.changedIds.includes(session.side.id);
      if (!inspectorFocused && touched) renderInspector();
    } else if (session.side?.kind === 'changes' || session.side?.kind === 'graph') {
      const m = session.side.id ? project.modules.find(item => item.id === session.side.id) : null;
      openSide(session.side.kind, m);
    }
  }

  function updateActiveBlockNonEditableParts(oldBlock, freshBlock, paragraph, m) {
    // Update figures, figure rows, confidence scores, source lines and pending notices
    // on the currently edited block WITHOUT touching its <p contenteditable> or <h3>.
    const anchor = oldBlock.querySelector(':scope > .section-strip, :scope > .section-handle') || null;
    oldBlock.querySelectorAll(':scope > .confidence-score-list, :scope > p.source-line, :scope > figure.evidence-figure, :scope > .figure-row, :scope > .pending-source').forEach(el => el.remove());
    const freshParts = [...freshBlock.querySelectorAll(':scope > .confidence-score-list, :scope > p.source-line, :scope > figure.evidence-figure, :scope > .figure-row')];
    for (const part of freshParts) {
      if (anchor) oldBlock.insertBefore(part, anchor);
      else oldBlock.append(part);
    }
    oldBlock.classList.toggle('has-evidence', freshBlock.classList.contains('has-evidence'));
    const images = m.images.filter(image => image.includeInReport !== false);
    oldBlock.querySelectorAll('figure').forEach((figure, j) => {
      if (images[j] && paragraph.modules[0]?.images?.[j]) {
        bindFigure(figure, images[j], paragraph.modules[0].images[j], m.id);
      }
    });
    updatePendingSourceNotice(oldBlock, paragraph, m);
  }

  function updatePendingSourceNotice(block, paragraph, m) {
    block.querySelector('.pending-source')?.remove();
    const shown = paragraph?.modules?.[0];
    if (!shown) return;
    const acceptedRaw = typeof shown.printSource === 'string' ? shown.printSource.trim() : null;
    const currentRaw = rawReportSourceText(m);
    if (m.values.includeSource !== false && acceptedRaw !== null && acceptedRaw !== currentRaw) {
      const notice = document.createElement('aside');
      notice.className = 'pending-source';
      const message = document.createElement('span');
      message.textContent = acceptedRaw && !currentRaw
        ? `Bisherige Quelle „${acceptedRaw}“ steht noch im Bericht/PDF. Aktuelles Quellenfeld: entfernt (leer).`
        : acceptedRaw && currentRaw
          ? `Bisherige Quelle „${acceptedRaw}“ steht noch im Bericht/PDF. Aktueller Stand: „${currentRaw}“.`
          : `Neue Quelle „${currentRaw}“ noch nicht im Bericht/PDF freigegeben.`;
      const actions = document.createElement('span');
      actions.className = 'pending-source-actions';
      const reviewBtn = button('Änderung prüfen', () => reviewChange(m.id));
      const hideBtn = button('Quelle ausblenden', () => {
        flushNoteSave();
        lastHistoryAt = 0;
        m.values.includeSource = false;
        save();
        refresh(null);
        showChanges();
        session.updateCheck?.();
        if (session.side?.kind === 'details' && session.side.id === m.id) renderInspector();
      });
      reviewBtn.onmousedown = hideBtn.onmousedown = event => event.preventDefault();
      actions.append(reviewBtn, ...(acceptedRaw ? [hideBtn] : []));
      notice.append(message, actions);
      block.append(notice);
    }
  }

  function bindSingleBlock(block, paragraph, data) {
    const m = project.modules.find(item => item.id === paragraph.id);
    if (!m) return;
    const paragraphs = data.reportParagraphs;
    const idx = paragraphs.findIndex(p => p.id === paragraph.id);
    block._owner = project;
    block._renderKey = renderKey(paragraph);
    block.dataset.liveId = m.id;
    block.ondblclick = event => { if (!isDocumentBlock(m) && !event.target.closest('[contenteditable]')) openSide('details', m); };
    block.onclick = () => focusModule(m.id);
      if (!block._hasFocusIn) {
        block._hasFocusIn = true;
        block.addEventListener('focusin', () => focusModule(m.id));
      }
    const nameRow = title => {
      const nav = session.rows.get(m.id)?.querySelector('[data-target]');
      if (nav) nav.textContent = nav._prefix + title;
    };
    const heading = block.querySelector('.document-heading');
    if (heading) {
      edit(heading, 'Überschrift', value => { m.values.reportHeading = value; nameRow(value || 'Absatz'); });
      heading.onblur = () => { heading.textContent = usedReportHeading(m); nameRow(heading.textContent || 'Freier Absatz'); };
    }
    const lines = [...block.querySelectorAll(':scope > p:not(.source-line)')];
    const text = lines.shift() || document.createElement('p');
    const title = block.querySelector('h3');
    if (!text.parentElement) block.insertBefore(text, title ? title.nextSibling : block.firstChild);
    lines.forEach(line => line.remove());
    text.textContent = paragraph.text;
    bindModuleParagraphText(text, m);
    const images = m.images.filter(image => image.includeInReport !== false);
    block.querySelectorAll('figure').forEach((figure, j) => bindFigure(figure, images[j], paragraph.modules[0].images[j], m.id));
    updatePendingSourceNotice(block, paragraph, m);
    block.append(...sectionTools(m, paragraph, paragraphs, idx));
  }

  function handleRemovedModules(removedIds) {
    if (!active() || !Array.isArray(removedIds) || !removedIds.length) return;
    const removed = new Set(removedIds);
    if (session.side?.id && removed.has(session.side.id)) {
      closeSide();
      showToast('Die geöffnete Entität wurde im Canvas entfernt.');
    }
    for (const id of removed) {
      const node = session.blocks.get(id);
      if (node) { node.remove(); session.blocks.delete(id); }
      const row = session.rows.get(id);
      if (row) { row.remove(); session.rows.delete(id); }
      if (session.id === id) session.id = null;
    }
  }

  function activeEditField() {
    if (!active() || !editing()) return null;
    if (typeof DualReport !== 'undefined' && DualReport.isClient && !document.hasFocus()) return null;
    const el = document.activeElement;
    const article = el?.closest?.('article[data-live-id]');
    if (!article?.dataset?.liveId) return null;
    const label = el.dataset?.editLabel || '';
    const key = label === 'Überschrift' ? 'reportHeading' : label === 'Absatz bearbeiten' ? 'narrative' : null;
    return key ? { id: article.dataset.liveId, key } : null;
  }

  function selectFromHost(id) {
    if (!active() || !id) return;
    if (editing() || byId('inspector')?.contains(document.activeElement) && document.activeElement?.matches('input,textarea,select,[contenteditable]')) {
      return;
    }
    if (session.blocks.has(id)) {
      focusModule(id, true, { broadcast: false });
    } else {
      const m = project.modules.find(item => item.id === id);
      if (m) openReview(m, true);
    }
  }

  function saved(force = false) {
    if (!active()) return;
    if (!force && session.side?.kind !== 'details') return;
    if (session.pendingRefresh) return;
    const owner = session;
    owner.pendingRefresh = true;
    queueMicrotask(() => {
      owner.pendingRefresh = false;
      if (active() && owner === session && !editing()) refresh(null);
    });
  }
  return { saved, open, close, escape, focusPanel, reviewChange, reviewProposals, syncOwner, syncRemote, handleRemovedModules, activeEditField, selectFromHost, changed: change => session?.changed?.(change), direct: () => session?.direct && !elements.previewOverlay.hidden, openReview, selectedId: () => active() ? session.id : null };
})();
