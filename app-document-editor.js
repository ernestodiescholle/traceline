// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.

// Editing decorates only the visible copy. PDF export always uses a fresh snapshot.
const DocumentEditor = (() => {
  let session;
  const byId = id => document.getElementById(id);
  const paper = () => elements.previewContent;
  const active = () => session && session.owner === project && !elements.previewOverlay.hidden;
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
    session.timer = setTimeout(() => { if (active()) session.updateCheck ? session.updateCheck() : renderPreviewReview(); }, 350);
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
      const generate = button('KI', () => openSide(key));
      generate.classList.add('live-section-action');
      generate.setAttribute('aria-label', label + ' erstellen');
      const heading = field.parentElement.querySelector('h2');
      if (openReportChanges().some(item => item.id === key))
        heading.before(button('Änderung prüfen',() => openSide('changes')));
      heading.before(generate);
      if (key === 'conclusion') {
        heading.dataset.emptyTitle = heading.textContent;
        if (!field.textContent.trim()) heading.textContent = '';
        field.addEventListener('input', () => {
          heading.textContent = field.textContent.trim() ? heading.dataset.emptyTitle : '';
        });
      }
    }
  }

  function focusModule(id, scroll = false) {
    if (!active()) return;
    const block = session.blocks.get(id);
    if (!block) return;
    session.id = id;
    for (const [key, el] of session.blocks) el.classList.toggle('document-current', key === id);
    for (const b of session.links.values()) {
      b.classList.toggle('active', b.dataset.target === id);
      if (b.dataset.target === id) b.setAttribute('aria-current','location');
      else b.removeAttribute('aria-current');
    }
    if (workView === 'report') selectReportContext(id);
    if (session.side?.id && session.side.id !== id) {
      const m = project.modules.find(item => item.id === id);
      if (isDocumentBlock(m) && session.side.kind !== 'ai') closeSide();
      else openSide(session.side.kind,m);
    }
    session.place?.();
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
        openSide('graph',m);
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
    const anchor = [...session.blocks].find(([,el]) => el.getBoundingClientRect().bottom > edge);
    const top = anchor?.[1].getBoundingClientRect().top;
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
      node.querySelectorAll('.document-block-tools,.live-block-actions,.live-review,.section-strip,.section-handle').forEach(el => el.remove());
    }
    paper().replaceChildren(...stage.childNodes);
    bindPaper(data);
    if (anchor && session.blocks.has(anchor[0])) viewport.scrollTop += session.blocks.get(anchor[0]).getBoundingClientRect().top-top;
    session.updateCheck?.();
    renderPreviewReview(session.direct);
    if (session.blocks.has(id || session.id)) focusModule(id || session.id,!!id);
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

  // Only the caption is text. Images themselves are managed on their card.
  function bindFigure(figure, image) {
    const caption = figure.querySelector('figcaption');
    const prefix = caption.textContent.match(/^Abbildung \d+: /)?.[0] || '';
    const span = document.createElement('span');
    span.textContent = image.caption || image.name;
    caption.replaceChildren(prefix, span);
    edit(span, 'Bildunterschrift', value => {
      image.caption = value;
      const appendix = paper().querySelector('.evidence-appendix');
      if (appendix) appendix.outerHTML = renderEvidenceAppendix(collectReportData().modules);
    });
    span.onblur = () => { span.textContent = image.caption || image.name; };
  }

  function closeSide() {
    session.restorePanel?.();
    session.restorePanel = null;
    session.side = null;
    byId('liveReportTools')?.remove();
    byId('documentPhrases').hidden = byId('phraseDivider').hidden = true;
    byId('documentPhrases').setAttribute('aria-label','Formulierungsbausteine');
    byId('phraseDivider').setAttribute('aria-label','Breite der Formulierungsbausteine');
    byId('documentActions').querySelector('[aria-controls=documentPhrases]')?.setAttribute('aria-expanded','false');
  }

  function openSide(kind, m) {
    if (!active()) return;
    flushNoteSave();
    closeSide();
    if (m && session.id !== m.id) {
      if (session.blocks.has(m.id)) focusModule(m.id);
      else {
        session.id = m.id;
        for (const node of session.blocks.values()) node.classList.remove('document-current');
      }
    }
    const panel = byId('documentPhrases');
    const root = document.createElement('div');
    root.id = 'liveReportTools';
    session.side = {kind,id:m?.id};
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
      const changes = openReportChanges();
      if (!changes.length) body.textContent = 'Keine offenen Änderungen';
      for (const item of changes) {
        body.append(button(item.source + ' · ' + item.title,() => {
          const module = project.modules.find(m => m.id === item.id);
          focusModule(item.id,true);
          if (item.source === 'Recherche') return openSide('graph',module);
          const scope = reportRedactionSession.scope;
          openSide(scope === 'all' ? 'all' : module ? 'ai' : item.id,scope === 'all' ? undefined : module);
          const index = reportRedactionSession.proposals.findIndex(p => p.job.key === item.id);
          const result = byId('liveReportTools').querySelectorAll('.report-redaction-proposal')[index];
          if (result) { result.open = true; result.scrollIntoView({block:'nearest'}); }
        }));
      }
    } else if (kind === 'details' || kind === 'canvas') {
      // Reuse the original controls, including evidence, links, zoom and keyboard handling.
      const inspector = kind === 'details';
      const node = inspector ? elements.inspector : elements.reportContext;
      const marker = document.createComment('live report');
      const collapsed = elements.reportContextBody.hidden;
      node.before(marker);
      body.append(node);
      body.addEventListener('input', event => {
        if (event.target.matches('[data-image-caption],[data-attachment-caption]')) refresh(null);
      });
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
      const confirm = body.querySelector('[data-paragraph-reviewed]');
      if (confirm) confirm.textContent = 'Bisherigen Text bestätigen';
    } else if (kind === 'layout') {
      body.innerHTML = renderReportOutputOptions();
      const options = body.querySelector('.report-output-options');
      options.onchange = event => {
        const box = event.target;
        const key = box.dataset.layoutKey || (box.hasAttribute('data-report-confidence-scores') ? 'includeConfidenceScores' : 'includeEvidenceAppendix');
        project.report[key] = box.checked;
        save();
        refresh(null);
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
    if (project.report.numberEntities || rows.length !== session.blocks.size ||
        rows.some(m => !session.blocks.has(m.id) || isDocumentBlock(m) ||
          m.images.some(i => i.includeInReport !== false) || m.attachments?.some(i => i.includeInReport !== false))) return false;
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
    for (const [index,node] of [...ordered.values()].entries()) {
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
    const positions = new Map([...session.blocks].map(([id,node]) => [id,node.getBoundingClientRect().top]));
    if (!reorderModule(source,target,placement,reset)) return;
    if (!moveExistingSections(positions)) refresh(null);
    if (session.blocks.has(source)) focusModule(source);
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
    const filter = document.createElement('select');
    filter.setAttribute('aria-label','Bausteine filtern');
    const pending = new Set(openReportChanges().map(item => item.id));
    const counts = ReportWorkspace.counts(reportListModules());
    for (const [key,label] of [['included','Im Bericht'],['all','Alle'],['excluded','Nicht im Bericht']])
      filter.add(new Option(label+' ('+counts[key]+')',key));
    filter.value = session.filter;
    filter.onchange = () => { session.filter = filter.value; buildOutline(); };
    const jump = (label,selector) => button(label,() => {
      const field = paper().querySelector(selector);
      if (!field) return;
      field.scrollIntoView({block:'center'});
      field.focus({preventScroll:true});
    });
    outline.replaceChildren(filter,jump('Einleitung','.report-intro'));
    if (project.report.originalModuleOrder) outline.append(button('Reihenfolge zurücksetzen',() => reorderLive(null,null,'before',true)));
    if (project.report.originalModuleOrder) outline.lastElementChild.classList.add('report-order-reset');
    const orderHint = reportOrderHint(null,session.filter);
    if (orderHint) {
      const hint = document.createElement('p');
      hint.className = 'report-order-hint';
      hint.textContent = orderHint;
      outline.append(hint);
    }
    const visible = ReportWorkspace.filterModules(reportListModules(),session.filter);
    for (const [index,m] of visible.entries()) {
      const row = document.createElement('div');
      row.className = 'live-nav-row report-order-row';
      const included = m.values.includeInReport !== false;
      const nav = session.links.get(m.id) || button(usedReportHeading(m) || moduleTitle(m) || 'Absatz',
        () => isDocumentBlock(m) ? changeKind(m) : openSide('details',m));
      nav.classList.toggle('active',session.id === m.id);
      if (!session.blocks.has(m.id)) nav.title = included ? 'Angaben vervollständigen' : 'Nicht im Bericht';
      const toggle = button(included ? 'Aus Bericht entfernen' : 'In Bericht aufnehmen',() => {
        setReportIncluded(m,!included);
        if (session.side?.id === m.id) closeSide();
        refresh(null);
      });
      toggle.title = included ? 'Aus Bericht entfernen' : 'In Bericht aufnehmen';
      toggle.setAttribute('aria-label',toggle.title);
      nav.dataset.target = nav.dataset.sectionTarget = m.id;
      if (!nav.dataset.baseTitle) nav.dataset.baseTitle = nav.textContent;
      nav.textContent = (index+1)+'. '+nav.dataset.baseTitle;
      row.append(nav);
      const state = document.createElement('small');
      state.textContent = !included ? 'Nicht im Bericht' : !isModuleComplete(m) ? 'Unvollständig' :
        pending.has(m.id) ? 'Änderung offen' : '';
      row.append(state);
      for (const delta of [-1,1]) {
        const target = visible[index+delta];
        const move = button(delta < 0 ? '↑':'↓', () => reorderLive(m.id,target.id,delta < 0 ? 'before':'after'));
        move.disabled = !target;
        move.dataset.orderMove = delta < 0 ? 'up':'down';
        move.setAttribute('aria-label',delta < 0 ? 'Nach oben':'Nach unten');
        row.append(move);
      }
      row.append(toggle);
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
      outline.append(row);
    }
    outline.append(jump('Abschluss','.report-conclusion p'));
    outline.scrollTop = top;
  }

  function renderKey(row) {
    return JSON.stringify([row.title,row.text,row.kind,row.prefix,row.pageBreak,row.figureOffset,project.report.includeConfidenceScores,
      row.modules.map(m => [reportSourceText(m),m.values.accessed,m.values.includeAccessed,m.reportAssessmentVisible,
        m.images.map(i => [i.id,i.name,i.caption]),m.type !== 'freeText' && confidenceAssessment(m).level])]);
  }

  function bindPaper(data) {
    bindHeader();
    session.blocks.clear();
    session.links = new Map();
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
    const pending = new Set(openReportChanges().map(item => item.id));
    const lookup = new Map(project.modules.map(m => [m.id, m]));
    paper().querySelectorAll('article.module-report').forEach((block, i) => {
      const paragraph = paragraphs[i], m = lookup.get(paragraph.id);
      if (!m) return;
      session.blocks.set(m.id, block);
      const prefix = paragraph.prefix || '';
      const nav = button(prefix + (paragraph.title || 'Freier Absatz'), () => focusModule(m.id, true));
      nav.dataset.target = m.id;
      if (paragraph.kind === 'chapter') depth = 1;
      if (paragraph.kind === 'sub') depth = 2;
      if (paragraph.kind !== 'chapter' && depth) nav.classList.add(paragraph.kind === 'entity' && depth === 2 ? 'document-nested' : 'document-sub');
      session.links.set(m.id,nav);
      block._owner = project;
      block._renderKey = renderKey(paragraph);
      block.dataset.liveId = m.id;
      block.ondblclick = event => { if (!isDocumentBlock(m) && !event.target.closest('[contenteditable]')) openSide('details',m); };
      block.onfocusin = block.onclick = () => focusModule(m.id);
      const heading = block.querySelector('.document-heading');
      if (heading) edit(heading, 'Überschrift', value => {
        m.values.reportHeading = value;
        nav.textContent = prefix + (value || 'Absatz');
      });
      if (heading) heading.onblur = () => {
        heading.textContent = usedReportHeading(m);
        nav.textContent = prefix + (heading.textContent || 'Freier Absatz');
      };
      const lines = [...block.querySelectorAll(':scope > p:not(.source-line)')];
      const text = lines.shift() || document.createElement('p');
      const title = block.querySelector('h3');
      if (!text.parentElement) block.insertBefore(text,title ? title.nextSibling : block.firstChild);
      lines.forEach(line => line.remove());
      text.textContent = paragraph.text;
      edit(text, 'Absatz bearbeiten', value => setReportModuleText(m, value, 'manual'), true, 'module:' + m.id);
      const images = m.images.filter(image => image.includeInReport !== false);
      block.querySelectorAll('figure').forEach((figure, j) => bindFigure(figure, images[j]));
      const tools = document.createElement('div');
      tools.className = 'document-block-tools';
      tools.append(button('＋', () => insert(m.id)));
      tools.firstChild.title = 'Danach einfügen';
      tools.firstChild.setAttribute('aria-label', 'Danach einfügen');
      for (const [delta, label] of [[-1,'↑'], [1,'↓']]) {
        const following = delta > 0 && ['chapter','sub'].includes(paragraph.kind) ? paragraphs.slice(i + 1) : [];
        if (delta > 0 && paragraph.kind === 'chapter' && !following.some(p => p.kind === 'chapter')) continue;
        if (delta > 0 && paragraph.kind === 'sub' && !following.some(p => ['chapter','sub'].includes(p.kind))) continue;
        const move = button(label, () => {
          const order = [...session.blocks.keys()];
          const target = order[order.indexOf(m.id)+delta];
          if (target) reorderLive(m.id, target, delta < 0 ? 'before' : 'after');
        });
        move.dataset.step = delta;
        move.disabled = !paragraphs[i+delta];
        move.setAttribute('aria-label',delta < 0 ? 'Nach oben' : 'Nach unten');
        tools.append(move);
      }
      if (isDocumentBlock(m)) {
        const change = button('¶', () => changeKind(m));
        change.title = 'Abschnitt ändern';
        change.setAttribute('aria-label', change.title);
        tools.append(change);
        tools.append(button('✕', () => remove(m)));
        tools.lastChild.title = 'Absatz entfernen';
        tools.lastChild.setAttribute('aria-label', 'Absatz entfernen');
      }
      const actions = document.createElement('div');
      actions.className = 'live-block-actions';
      const ai = button('KI',() => openSide('ai',m));
      ai.title = 'Mit KI bearbeiten';
      ai.setAttribute('aria-label',ai.title);
      actions.append(ai);
      if (!isDocumentBlock(m)) {
        const details = button('⋯',() => openSide('details',m));
        details.title = 'Details öffnen';
        details.setAttribute('aria-label',details.title);
        actions.append(details);
      }
      if (pending.has(m.id)) {
          const check = button(paragraph.text.trim() ? 'Änderung prüfen' : 'Vorschlag ansehen',() => openSide('changes'));
          check.classList.add('live-review');
          text.before(check);
      }
      {
        const check = block.querySelector('.live-review');
        if (check) check.title = check.textContent;
        const menu = document.createElement('div');
        menu.className = 'section-menu';
        menu.hidden = true;
        const strip = document.createElement('div');
        strip.className = 'section-strip';
        const handle = button('Aktionen',() => {
          strip.hidden = !strip.hidden;
          menu.hidden = true;
          strip.classList.add('expanded');
        });
        handle.classList.add('section-handle');
        if (!isDocumentBlock(m)) {
          const details = actions.lastElementChild;
          details.textContent = 'Details';
          strip.append(details);
          menu.append(button('Entwurf bearbeiten',() => openSide('draft',m)),
            button('Im Canvas zeigen',() => { closePreview({restoreFocus:false}); showReportCardOnCanvas(m.id); }),
            button('Canvas-Ausschnitt',() => openSide('canvas',m)),
            button('Berichtstext prüfen',() => openSide('graph',m)),
            button('Aus Bericht entfernen',() => { setReportIncluded(m,false); closeSide(); refresh(null); }));
        }
        ai.textContent = 'Mit KI';
        const add = tools.firstChild;
        add.textContent = 'Einfügen';
        strip.append(ai,add,button('Mehr ▾',() => { menu.hidden = !menu.hidden; }));
        for (const control of [...tools.children]) {
          control.textContent = control.getAttribute('aria-label');
          menu.append(control);
        }
        strip.append(menu);
        for (const control of [strip,handle]) control.onmousedown = event => event.preventDefault();
        block.append(strip,handle);
        handle.hidden = strip.hidden = true;
        block.onpointermove = event => {
          if (!session.side && !paper().contains(document.activeElement) && !event.buttons &&
              (event.movementX || event.movementY) && session.id !== m.id) focusModule(m.id);
        };
      }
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
    function format(action) {
      const target = rememberSelection();
      if (!target?.field.dataset.formatKey) return;
      const {field,range} = target;
      const text = field._reportText, styles = field._reportStyles.slice();
      const [start,end] = offsets(field,range);
      if (action === 'bullet' || action === 'number') {
        const a = text.slice(0,start).lastIndexOf('\n')+1;
        const b = text.indexOf('\n',Math.max(start,end-1));
        const stop = b < 0 ? text.length : b;
        const lines = text.slice(a,stop).split('\n');
        const clear = lines.every(line => (action === 'bullet' ? /^• / : /^\d+\. /).test(line));
        let cursor = a;
        const pieces = lines.map((line,i) => {
          const prefix = clear ? '' : action === 'bullet' ? '• ' : (i+1) + '. ';
          const content = line.replace(/^(?:•|\d+\.) /,'');
          const start = cursor + line.length-content.length;
          cursor += line.length+1;
          return { prefix, content, codes:styles.slice(start,cursor-1) };
        });
        const body = pieces.map(p => p.prefix + p.content).join('\n');
        const result = text.slice(0,a) + body + text.slice(stop);
        const codes = new Uint8Array(result.length);
        codes.set(styles.subarray(0,a));
        cursor = a;
        for (const p of pieces) {
          codes.set(p.codes,cursor+p.prefix.length);
          cursor += p.prefix.length+p.content.length+1;
        }
        codes.set(styles.subarray(stop),a+body.length);
        commitText(field,result,codes,a+body.length);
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
      ['•','Aufzählung','bullet'],['1.','Nummerierte Liste','number'],['Tx','Formatierung entfernen',0]]) formatButton(...args);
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
      if (event.key !== 'Enter' || event.shiftKey) return;
      const target = rememberSelection();
      if (!target || target.text) return;
      const {field,range} = target;
      const [pos] = offsets(field,range);
      const text = field._reportText, styles = field._reportStyles;
      const row = text.slice(0,pos).split('\n').pop();
      const match = row.match(/^(?:•|(\d+)\.) /);
      if (!match) return;
      event.preventDefault();
      const exit = row === match[0] && (!text[pos] || text[pos] === '\n');
      const from = exit ? pos-row.length : pos;
      const extra = exit ? '' : '\n'+(match[1] ? Number(match[1])+1 + '. ' : '• ');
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
    panel.querySelector('header').append(button('×', () => byId('documentActions').querySelector('[aria-controls=documentPhrases]').click()));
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
    if (workView !== 'report') setWorkView('report',false);
    session = { owner: project, blocks: new Map(), logo, direct, filter:'included' };
    byId('closePreviewButton').textContent = direct ? 'Zum Canvas' : 'Zurück zur Bearbeitung';
    const tools = byId('documentActions');
    tools.hidden = false;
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
    tools.replaceChildren(panelButton('Gliederung', 'documentOutline', nav => { nav.hidden = !nav.hidden; session.size(undefined,false,!nav.hidden); }));
    mountWritingTools();
    if (direct) {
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
        const heading = block.querySelector('.document-heading');
        const edge = heading?.getBoundingClientRect();
        strip.hidden = false;
        strip.classList.remove('expanded');
        const compact = !edge || edge.right + strip.offsetWidth + 18 > rect.right || edge.top < top || block.contains(document.activeElement);
        handle.style.top = strip.style.top = Math.min(Math.max(0,rect.height-25),Math.max(0,top-rect.top))+'px';
        strip.hidden = compact;
        handle.hidden = !compact;
      };
      const place = session.place;
      const listeners = new AbortController();
      for (const [node,event] of [[window,'resize'],[paper().parentElement,'scroll'],[document,'selectionchange']])
        node.addEventListener(event,place,{signal:listeners.signal});
      session.stopPlacement = () => listeners.abort();
      const dialog = document.createElement('dialog');
      dialog.className = 'live-check';
      const review = elements.previewReview;
      const back = button('Zurück zum Dokument', () => dialog.close());
      const show = button('Exportprüfung', () => {
        renderPreviewReview(false);
        const hint = reportOrderHint(null,'included');
        if (hint) {
          const message = document.createElement('p');
          message.textContent = hint;
          review.append(message);
        }
        dialog.showModal();
      });
      const changes = button('Änderungen',() => openSide('changes'));
      tools.append(changes);
      const update = () => {
        changes.textContent = 'Änderungen · ' + openReportChanges().length;
        const checks = buildReportReview();
        const errors = checks.filter(c => c.level === 'error').length;
        show.textContent = 'Exportprüfung · ' + (errors ? errors+' Fehler' : checks.filter(c => c.level !== 'ok').length+' Hinweise');
      };
      const marker = document.createComment('Prüfung');
      review.before(marker);
      review.hidden = false;
      dialog.append(review,back);
      dialog.addEventListener('click',event => {
        if (event.target.closest('[data-open-report-details],[data-open-report-paragraph]')) {
          dialog.close();
          show.textContent = 'Zurück zur Exportprüfung';
        }
      },true);
      elements.previewOverlay.append(dialog);
      session.updateCheck = update;
      session.cleanupCheck = () => { dialog.close(); marker.replaceWith(review); dialog.remove(); };
      tools.append(show);
      update();
    }
    tools.append(panelButton('Formulierungsbausteine', 'documentPhrases', session.toggle));
    tools.append(button('＋ Einfügen', () => insert(session.id)), button('Kopfzeile & Logo', () => {
      const current = session;
      openReportHeaderEditor(async () => {
        const newLogo = await availableReportLogo(current.owner.case);
        if (!active() || current !== session) return;
        session.logo = newLogo;
        refresh(null);
        paper().parentElement.scrollTop = 0;
      });
    }));
    tools.append(button('KI-Redaktion',() => openSide('all')),button('Exporteinstellungen',() => openSide('layout')));
    bindPaper(data);
    const current = session;
    current.revision = 0;
    current.changed = () => {
      const revision = current.revision;
      queueMicrotask(() => {
      if (!active() || current !== session || revision !== current.revision) return;
      if (paper().contains(document.activeElement)) {
        document.activeElement.addEventListener('blur',current.changed,{once:true});
        return;
      }
      if (!current.side) return refresh(null);
      const {kind,id} = current.side;
      const m = id && project.modules.find(item => item.id === id);
      if (id && !m) closeSide();
      if (!paper().contains(document.activeElement)) refresh(null);
      if (current.side && ['intro','conclusion','ai','all','graph','changes'].includes(kind)) {
        const top = byId('documentPhrases').scrollTop;
        openSide(kind,m);
        byId('documentPhrases').scrollTop = top;
      }
      });
    };
    async function travel(redo) {
      flushNoteSave();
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
    for (const [redo,title] of [[false,'Rückgängig'],[true,'Wiederholen']]) {
      const control = button(redo ? '↷':'↶',() => travel(redo));
      control.title = title;
      control.setAttribute('aria-label',title);
      tools.prepend(control);
    }
    paper().parentElement.scrollTop = 0;
    if (focusId) focusModule(focusId, true);
  }

  function close() {
    if (!session) return;
    const { owner, timer } = session;
    session.stopPlacement?.();
    session.cleanupCheck?.();
    session.revision++;
    closeSide();
    byId('closePreviewButton').textContent = 'Zurück zur Bearbeitung';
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

  return { open, close, changed: change => session?.changed?.(change), direct: () => session?.direct && !elements.previewOverlay.hidden, openReview, selectedId: () => active() ? session.id : null };
})();
