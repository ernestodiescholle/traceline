// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.

// Editing decorates only the visible copy. PDF and Word always use fresh snapshots.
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
    session.timer = setTimeout(() => { if (active()) renderPreviewReview(); }, 350);
  }

  // Bind plain text only. Never copy editable HTML into the case or exports.
  function edit(node, label, update, multiline = false) {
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
    node.oninput = () => {
      if (!active() || !node.isConnected) return;
      // An emptied field leaves a lone line break in innerText. Store it as empty.
      const raw = node.innerText.replace(/\r/g, '');
      const text = raw.trim() ? raw : '';
      update(multiline ? text : text.replace(/\n+/g, ' '));
      save(true);
    };
    node.addEventListener('blur', () => { if (active()) flushNoteSave(); });
  }

  function caseField(node, key, label, multiline = false) {
    node.textContent = project.case[key] || '';
    edit(node, label, value => {
      project.case[key] = value;
      if (key === 'author') paper().querySelector('.signature-line').textContent = value || 'Bearbeitung';
    }, multiline);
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
      if (key === 'assignmentSupplement' && !project.case[key]) continue;
      const line = document.createElement('p');
      assignment.append(line);
      caseField(line, key, label, true);
    }
    for (const [key, selector, label] of [['intro', '.report-intro', 'Einleitung'], ['conclusion', '.report-conclusion p', 'Abschluss']]) {
      const field = root.querySelector(selector);
      if (!field) continue;
      if (key === 'conclusion') {
        root.querySelectorAll('.report-conclusion p:not(:first-of-type)').forEach(p => p.remove());
        field.textContent = project.report.conclusion.text;
      }
      edit(field, label, text => {
        project.report[key].text = text;
        project.report[key].provider = 'manual';
      }, true);
    }
  }

  function focusModule(id, scroll = false) {
    if (!active()) return;
    const block = session.blocks.get(id);
    if (!block) return;
    session.id = id;
    for (const [key, el] of session.blocks) el.classList.toggle('document-current', key === id);
    for (const b of byId('documentOutline').children) b.classList.toggle('active', b.dataset.target === id);
    if (workView === 'report') selectReportContext(id);
    if (scroll) block.scrollIntoView({ block: 'center' });
  }

  function refresh(id = session.id) {
    if (!active()) return;
    const data = collectReportData();
    renderPrintReport(data, session.logo, paper());
    bindPaper(data);
    renderPreviewReview();
    if (id) focusModule(id, true);
  }

  // Own text of the report author. It stays in the report and never touches the Canvas.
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
      <label class="field">Art<select name="kind"><option value="plain">Absatz</option><option value="chapter">Kapitel</option><option value="sub">Unterkapitel</option></select></label>
      <label class="field">Überschrift<input name="heading"></label>
      <label class="field">Text<textarea name="text" rows="5"></textarea></label>
      <p class="hint">Der Abschnitt erscheint nur im Bericht. Der Canvas bleibt unverändert.</p>
      <span role="alert"></span>`, form => {
      if (!active() || current !== session) return;
      const text = form.get('text').trim(), heading = form.get('heading').trim(), kind = form.get('kind');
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

  function bindPaper(data) {
    bindHeader();
    session.blocks.clear();
    const outline = byId('documentOutline');
    outline.replaceChildren(button('Kopfzeile & Fallinformationen', () => paper().parentElement.scrollTop = 0));
    const lookup = new Map(project.modules.map(m => [m.id, m]));
    paper().querySelectorAll('article.module-report').forEach((block, i) => {
      const paragraph = data.reportParagraphs[i], m = lookup.get(paragraph.id);
      if (!m) return;
      session.blocks.set(m.id, block);
      const nav = button(paragraph.title || 'Freier Absatz', () => focusModule(m.id, true));
      nav.dataset.target = m.id;
      if (m.values.documentKind === 'sub') nav.classList.add('document-sub');
      outline.append(nav);
      block.onfocusin = block.onclick = () => focusModule(m.id);
      const heading = block.querySelector('h3');
      if (heading) edit(heading, 'Überschrift', value => {
        m.values.reportHeading = value;
        nav.textContent = value || 'Absatz';
      });
      if (heading) heading.onblur = () => {
        heading.textContent = usedReportHeading(m);
        nav.textContent = heading.textContent || 'Freier Absatz';
      };
      const lines = [...block.querySelectorAll(':scope > p:not(.source-line)')];
      const text = lines.shift() || (isDocumentBlock(m) ? document.createElement('p') : null);
      if (text && !text.parentElement) block.append(text);
      if (text) {
        lines.forEach(line => line.remove());
        text.textContent = paragraph.text;
        edit(text, 'Absatz bearbeiten', value => setReportModuleText(m, value, 'manual'), true);
      }
      const images = m.images.filter(image => image.includeInReport !== false);
      block.querySelectorAll('figure').forEach((figure, j) => bindFigure(figure, images[j]));
      const tools = document.createElement('div');
      tools.className = 'document-block-tools';
      tools.append(button('＋', () => insert(m.id)));
      tools.firstChild.title = 'Danach einfügen';
      tools.firstChild.setAttribute('aria-label', 'Danach einfügen');
      for (const [delta, label] of [[-1,'↑'], [1,'↓']]) {
        const target = data.reportParagraphs[i + delta];
        if (target) tools.append(button(label, () => {
          reorderModule(m.id, target.id, delta < 0 ? 'before' : 'after');
          refresh(m.id);
        }));
        if (target) tools.lastChild.setAttribute('aria-label', delta < 0 ? 'Nach oben' : 'Nach unten');
      }
      if (isDocumentBlock(m)) {
        tools.append(button('✕', () => remove(m)));
        tools.lastChild.title = 'Absatz entfernen';
        tools.lastChild.setAttribute('aria-label', 'Absatz entfernen');
      }
      block.append(tools);
    });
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
    showToast('Absatz entfernt');
    refresh(next);
  }

  function toggleContext() {
    const panel = byId('documentContext');
    if (!panel.hidden) {
      session.anchor.replaceWith(elements.reportContext);
      if (session.wasCollapsed !== elements.reportContextBody.hidden) toggleReportContext();
      panel.hidden = true;
      return;
    }
    session.wasCollapsed = elements.reportContextBody.hidden;
    session.anchor = document.createComment('report-context');
    elements.reportContext.before(session.anchor);
    panel.append(elements.reportContext);
    panel.hidden = false;
    if (!session.id) focusModule(session.blocks.keys().next().value);
    if (session.wasCollapsed) toggleReportContext();
    renderReportContext();
  }

  function open(data, logo, focusId) {
    close();
    if (isDocumentationCase()) return;
    session = { owner: project, blocks: new Map(), logo };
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
    tools.replaceChildren(panelButton('Gliederung', 'documentOutline', nav => { nav.hidden = !nav.hidden; }));
    if (workView === 'report') tools.append(panelButton('Canvas-Ausschnitt', 'documentContext', toggleContext));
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
    bindPaper(data);
    paper().parentElement.scrollTop = 0;
    if (focusId) focusModule(focusId, true);
  }

  function close() {
    if (!session) return;
    const { owner, timer, id } = session;
    clearTimeout(timer);
    if (!byId('documentContext').hidden) toggleContext();
    byId('documentOutline').hidden = byId('documentActions').hidden = true;
    byId('previewTitle').textContent = 'Berichtsvorschau';
    byId('documentHint').textContent = ' Darstellung vor dem PDF- oder DOCX-Export prüfen';
    session = null;
    if (owner !== project) return;
    flushNoteSave();
    renderCaseForm();
    renderModules();
    renderInspector();
    if (workView === 'report' && id) {
      const block = [...elements.reportCanvas.querySelectorAll('[data-module-id]')].find(el => el.dataset.moduleId === id);
      block?.scrollIntoView({ block: 'center' });
    }
  }

  return { open, close, selectedId: () => active() ? session.id : null };
})();
