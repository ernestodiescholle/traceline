// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// TraceLine – overviews (people, research path) and canvas PNG/HTML export.
// Classic script, loaded before app.js; shares its global scope (moved unchanged from app.js).
function overviewCategory(module) {
  if (['email', 'phone', 'usernameEntity', 'alias'].includes(module.type)) return 'Kontaktdaten & Kennungen';
  if (['address', 'location'].includes(module.type)) return 'Orte';
  if (['domain', 'urlEntity', 'hostname', 'ipAddress', 'dnsRecord', 'whoisRecord', 'emailInfrastructure'].includes(module.type)) return 'Web & Technik';
  if (['document', 'evidence', 'media', 'sourceEntity', 'fileHash'].includes(module.type)) return 'Dokumente & Belege';
  if (['Social Media', 'Konten & Kommunikation'].includes(moduleCategoryForType(module.type))) return 'Konten & Social Media';
  return 'Weitere Objekte';
}

function overviewCandidatePath(candidate, personId) {
  let current = personId;
  const names = [moduleTitle(project.modules.find(m => m.id === current))];
  for (const edge of candidate.path) {
    const forward = edge.sourceId === current;
    current = forward ? edge.targetId : edge.sourceId;
    const module = project.modules.find(m => m.id === current);
    names.push(`${forward ? '→' : '←'} ${module ? moduleTitle(module) : 'Ausgangsinformation'}`);
  }
  return names.join(' ');
}

function overviewCandidateBasis(candidate) {
  return candidate.path.map(edge => {
    const source = project.modules.find(m => m.id === edge.sourceId), target = project.modules.find(m => m.id === edge.targetId);
    const basis = (Array.isArray(edge.relationBasis) ? edge.relationBasis : []).map(key => relationOptions.find(option => option.key === key)?.label).filter(Boolean);
    return `${source ? moduleTitle(source) : 'Ausgangspunkt'} → ${target ? moduleTitle(target) : 'Fund'}: ${relationTypeDefinition(edge.relationType).arrow}${basis.length ? ' · ' + basis.join(', ') : ''}${edge.connectionLabel ? ' · ' + edge.connectionLabel : ''}`;
  });
}

function openPersonAssessment(personId, moduleId, onSaved) {
  const person = project.modules.find(m => m.id === personId && m.type === 'person');
  const module = project.modules.find(m => m.id === moduleId && m.type !== 'person');
  if (!person || !module) return;
  const existing = project.canvas.connections.find(e => e.sourceId === personId && e.targetId === moduleId && e.personAssessment);
  const assessment = existing?.personAssessment;
  const sources = project.modules.filter(m => m.id !== personId && !m.values.canvasNote && !isDocumentBlock(m));
  smallCanvasDialog('Personenzuordnung prüfen', `<p><strong>${escapeHtml(moduleTitle(person))} ↔ ${escapeHtml(moduleTitle(module))}</strong></p><p class="hint">Bewerte diese konkrete Beziehung, nicht den gesamten Rechercheweg. Geteilte Bilder, gleiche Benutzernamen und Kontoexistenz allein beweisen keine Identität. Berichtstext und allgemeine Entitätsbewertung bleiben unverändert.</p><label class="field">Entscheidung<select name="status" required><option value="">Bitte bewusst auswählen …</option>${[['probable','Hohe Wahrscheinlichkeit'],['definite','Eindeutig zugeordnet'],['rejected','Nicht zuordnen']].map(([value,label]) => `<option value="${value}" ${assessment?.status === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label class="field">Begründung<textarea name="reason" required maxlength="2000" rows="3" placeholder="Welche dokumentierten Angaben tragen diese Zuordnung?">${escapeHtml(assessment?.reason || '')}</textarea></label><fieldset class="assessment-sources"><legend>Belegbezug – mindestens eine Quelle bei Zuordnung</legend>${sources.map(source => `<label><input type="checkbox" name="evidence" value="${escapeHtml(source.id)}" ${assessment?.evidenceIds?.includes(source.id) ? 'checked' : ''}> ${escapeHtml(moduleDisplayLabel(source))} · ${escapeHtml(moduleTitle(source))}</label>`).join('')}</fieldset>`, data => {
    const value = CanvasOrganization.normalizeAssessment({status:data.get('status'), reason:data.get('reason'), evidenceIds:data.getAll('evidence'), updatedAt:new Date().toISOString()}, project.modules, personId, moduleId);
    if (!value) { showToast('Bitte Entscheidung, Begründung und bei einer Zuordnung mindestens einen Belegbezug angeben.'); return false; }
    const edge = existing || {id:createId(),sourceId:personId,targetId:moduleId,fromSide:'bottom',toSide:'top',relationBasis:['other']};
    edge.personAssessment = value;
    edge.relationType = value.status === 'rejected' ? 'linked' : 'assignedTo';
    edge.connectionLabel = value.status === 'rejected' ? 'Geprüft: nicht zugeordnet' : `Personenzuordnung · ${value.status === 'definite' ? 'eindeutig' : 'hohe Wahrscheinlichkeit'}`;
    edge.includeInReport = false;
    if (!existing) project.canvas.connections.push(edge);
    commitCanvasGroupChange('Personenbezug gespeichert – Berichtstexte bleiben unverändert');
    onSaved();
  });
}

function overviewCandidatesMarkup(person, entries) {
  const cards = items => items.map(candidate => `<article class="person-review-card"><h4>${escapeHtml(moduleDisplayLabel(candidate.module))} · ${escapeHtml(moduleTitle(candidate.module))}</h4><p>${candidate.assessment?.status === 'rejected' ? 'Geprüft: nicht zugeordnet' : candidate.context ? 'Recherchekontext – kein persönlicher Besitz nachgewiesen' : 'Ungeprüfter Zusammenhang – keine bestätigte Personenzuordnung'}</p><p class="hint">${escapeHtml(overviewCandidatePath(candidate, person.id))}</p><details class="candidate-basis"><summary>Dokumentierte Verbindungen ansehen</summary>${overviewCandidateBasis(candidate).map(reason => `<p>${escapeHtml(reason)}</p>`).join('')}</details>${candidate.assessment ? `<p>${escapeHtml(candidate.assessment.reason)}</p>` : ''}<button type="button" class="button secondary" data-person-review="${escapeHtml(candidate.module.id)}">${candidate.assessment ? 'Bewertung ändern' : 'Zuordnung prüfen'}</button></article>`).join('');
  const reviewed = CanvasOrganization.personCandidates(project, person.id).filter(e => e.assessment);
  return reviewed.length ? `<details class="person-review-section"><summary>Vorhandene Einzelbewertungen (${reviewed.length})</summary><p class="hint">Frühere Bewertungen bleiben unabhängig von deiner Zusammenstellung erhalten.</p><div class="person-review-grid">${cards(reviewed)}</div></details>` : '';
}

function personPinsControls(person) {
  const entries = CanvasOrganization.personEntries(project, person.id);
  return `<section class="person-pins-controls"><h3>Angeheftete Funde (${entries.length})</h3><p class="hint">Deine Zusammenstellung für die Personenübersicht.</p><button type="button" class="button secondary" data-person-pins="${escapeHtml(person.id)}">Funde hinzufügen / verwalten</button>${entries.length ? `<ul>${entries.map(({module}) => `<li>${escapeHtml(moduleDisplayLabel(module))} · ${escapeHtml(moduleTitle(module))}</li>`).join('')}</ul>` : ''}</section>`;
}

function openPersonPins(personId, onSaved = () => {}) {
  const person = project.modules.find(m => m.id === personId && m.type === 'person');
  if (!person) return;
  const selected = new Set(CanvasOrganization.personEntries(project, personId).map(e => e.module.id));
  const available = project.modules.filter(m => m.id !== personId && m.type !== 'person' && !m.values.canvasNote && !isDocumentBlock(m));
  const dialog = smallCanvasDialog('Funde anheften', `<label class="field">Funde suchen<input type="search" data-pins-search placeholder="Name, Typ oder Benutzername"></label><p data-pins-count aria-live="polite"></p><div class="person-pins-list">${available.map(module => `<label data-pins-row><input type="checkbox" name="pin" value="${escapeHtml(module.id)}" ${selected.has(module.id) ? 'checked' : ''}><span><strong>${escapeHtml(moduleTitle(module))}</strong><small>${escapeHtml(moduleDisplayLabel(module))}${module.values.username ? ' · ' + escapeHtml(module.values.username) : ''}</small></span></label>`).join('')}</div><p data-pins-empty hidden>Keine passenden Funde.</p>`, data => {
    person.values.pinnedFindIds = CanvasOrganization.normalizePinnedFinds(data.getAll('pin'), project.modules, personId);
    commitCanvasGroupChange('Angeheftete Funde gespeichert – Bericht und Bewertungen bleiben unverändert');
    renderInspector(); onSaved();
  });
  dialog.classList.add('person-pins-dialog');
  const filters = document.createElement('div');
  filters.className = 'pin-filters';
  filters.innerHTML = '<label class="field">Auswahl<select data-pin-state><option value="all">Alle Funde</option><option value="yes">Ausgewählt</option><option value="no">Nicht ausgewählt</option></select></label><label class="field">Kategorie<select data-pin-category><option value="">Alle Kategorien</option></select></label>';
  const category = filters.querySelector('[data-pin-category]');
  const state = filters.querySelector('[data-pin-state]');
  const categories = new Map(available.map(module => [module.id, overviewCategory(module)]));
  for (const name of new Set(categories.values())) category.add(new Option(name, name));
  dialog.querySelector('[data-pins-count]').before(filters);
  const refresh = () => {
    const query = dialog.querySelector('[data-pins-search]').value.trim().toLocaleLowerCase('de-DE');
    let visible = 0;
    dialog.querySelectorAll('[data-pins-row]').forEach(row => {
      const pin = row.querySelector('input');
      row.hidden = !row.textContent.toLocaleLowerCase('de-DE').includes(query)
        || (category.value && categories.get(pin.value) !== category.value)
        || (state.value !== 'all' && pin.checked !== (state.value === 'yes'));
      if (!row.hidden) visible++;
    });
    dialog.querySelector('[data-pins-count]').textContent = `${dialog.querySelectorAll('[name=pin]:checked').length} ausgewählt · ${visible} angezeigt`;
    dialog.querySelector('[data-pins-empty]').hidden = visible !== 0;
  };
  filters.onchange = refresh;
  dialog.querySelector('[data-pins-search]').oninput = refresh;
  dialog.querySelectorAll('[name=pin]').forEach(input => input.onchange = refresh);
  refresh();
}

function overviewPersonMarkup(person) {
  if (!person) return '<div class="overview-empty">Noch keine Person ausgewählt. Lege eine Person im Canvas an und verknüpfe sie ausdrücklich mit ihren Rechercheobjekten.</div>';
  const entries = CanvasOrganization.personEntries(project, person.id), categories = new Map();
  entries.forEach(entry => { const key = overviewCategory(entry.module); if (!categories.has(key)) categories.set(key, []); categories.get(key).push(entry); });
  const aliases = entries.filter(e => e.module.type === 'alias').map(e => moduleTitle(e.module));
  const basics = [person.values.birthDate ? `Geburtsdatum: ${formatDate(person.values.birthDate)}` : '',
    person.values.address ? `Anschrift: ${person.values.address}` : '',
    person.values.alias ? `Alias: ${person.values.alias}` : '',
    person.values.number ? `Telefon: ${person.values.number}` : '',
    person.values.email ? `E-Mail: ${person.values.email}` : '', person.values.occupation, ...aliases].filter(Boolean);
  const portrait = localAssetSource(person.images?.[0]?.dataUrl || person.images?.[0]?.source);
  const actions = `<p class="overview-disclaimer">${entries.length} ${entries.length === 1 ? "Fund" : "Funde"} · Vom Bearbeiter zusammengestellt.</p><button class="button secondary" type="button" data-person-pins="${escapeHtml(person.id)}">Funde hinzufügen / verwalten</button>`;
  const name = escapeHtml(person.values.name || moduleTitle(person));
  const image = portrait ? `<img class="overview-portrait" src="${escapeHtml(portrait)}" alt="Bild der Person-Entität">` : '<span class="overview-icon">P</span>';
  const header = `<div class="person-overview-root">${image}<div><small>Person im Vorgang</small><h2>${name}</h2></div>
        <div class="person-facts">${basics.map(fact => `<span>${escapeHtml(fact)}</span>`).join('')}</div>
        <div class="person-actions">${actions}</div></div>`;
  return `${header}
    <div class="person-overview-branches">${[...categories].map(([title, items], index) => `<section class="person-overview-category overview-tone-${index % 4}"><h3>${escapeHtml(title)} <small>${items.length}</small></h3><div class="person-overview-items">${items.map(({ module, relations, assessment }) => {
      const values = module.values;
      const compact = [values.username ? `Benutzername: ${values.username}` : '', values.profileId || values.accountId || values.facebookId || values.googleId ? `ID: ${values.profileId || values.accountId || values.facebookId || values.googleId}` : '', values.url ? `URL: ${values.url}` : ''].filter(Boolean);
      const reasons = [...new Set(relations.map(edge => {
        const basis = (Array.isArray(edge.relationBasis) ? edge.relationBasis : []).map(key => relationOptions.find(option => option.key === key)?.label).filter(Boolean);
        const direction = edge.sourceId === person.id ? 'Person → Objekt' : 'Objekt → Person';
        return `${direction}: ${relationTypeDefinition(edge.relationType).arrow}${basis.length ? ' · ' + basis.join(' + ') : ''}${edge.connectionLabel ? ' · ' + edge.connectionLabel : ''}`;
      }))];
      const sources = assessment?.evidenceIds.map(id => project.modules.find(m => m.id === id)).filter(Boolean).map(moduleTitle) || [];
      return `<div><button type="button" class="person-overview-entry" data-overview-node="${escapeHtml(module.id)}"><span class="overview-icon">${escapeHtml(moduleDisplayIcon(module))}</span><span><small>${escapeHtml(moduleDisplayLabel(module))}</small><strong>${escapeHtml(moduleTitle(module))}</strong>${compact.map(value => `<span>${escapeHtml(value)}</span>`).join('')}<em>${Array.isArray(person.values.pinnedFindIds) ? 'Manuell angeheftet' : 'Bestehende direkte Beziehung'}</em><small>${Array.isArray(person.values.pinnedFindIds) ? 'Bewertung des Fundes: ' + escapeHtml(attributionLabel(module)) : assessment ? escapeHtml(assessment.reason) + '<br>Belegbezug: ' + sources.map(escapeHtml).join('; ') : reasons.map(escapeHtml).join('<br>')}</small></span></button></div>`;
    }).join('')}</div></section>`).join('')}</div>${entries.length ? '' : '<p class="overview-empty">Noch keine Funde angeheftet. Wähle über „Funde hinzufügen / verwalten“ deine Funde aus.</p>'}${overviewCandidatesMarkup(person, entries)}`;
}

function overviewResearchMarkup(personId, expanded = false, owner = project) {
  const documentation = isDocumentationCase(owner);
  const title = documentation ? 'Vorgangsübersicht' : 'Rechercheübersicht';
  const path = CanvasOrganization.researchPath(owner, personId, expanded);
  const removed = new Set(path.hiddenIds);
  const hiddenAt = new Map();
  for (const id of removed) {
    let parents = [id], seen = new Set(parents), anchor = CASE_ROOT_ID;
    while (parents.length) {
      const current = parents.shift();
      const parentEdges = CanvasOrganization.relations(owner).filter(e => e.targetId === current);
      const visible = parentEdges.find(e => !removed.has(e.sourceId));
      if (visible) { anchor = visible.sourceId; break; }
      for (const e of parentEdges) if (!seen.has(e.sourceId)) { seen.add(e.sourceId); parents.push(e.sourceId); }
    }
    hiddenAt.set(anchor, (hiddenAt.get(anchor) || 0) + 1);
  }
  path.nodes = path.nodes.filter(n => !removed.has(n.id));
  path.edges = path.edges.filter(e => !removed.has(e.sourceId) && !removed.has(e.targetId));
  const positions = new Map(path.nodes.map(node => [node.id, node]));
  const edges = path.edges.map(edge => {
    const from = positions.get(edge.sourceId), to = positions.get(edge.targetId);
    const x = from.x + 240, y = from.y + 60, tx = to.x, ty = to.y + 60, bend = (x + tx) / 2;
    return `<path data-overview-from="${escapeHtml(edge.sourceId)}" data-overview-to="${escapeHtml(edge.targetId)}" d="M ${x} ${y} C ${bend} ${y}, ${bend} ${ty}, ${tx - 8} ${ty}" marker-end="url(#overviewArrow)"/>`;
  }).join('');
  return `<h2>${title} · ${escapeHtml(caseDisplayTitle(owner))}</h2>${path.cyclic ? '<p class="overview-disclaimer">Rückverbindungen vorhanden</p>' : ''}${(!documentation || expanded || removed.size) ? `<button type="button" class="button secondary" data-overview-expand>${expanded ? 'Nebenfunde einklappen' : `Alle Nebenfunde anzeigen (${removed.size})`}</button>` : ''}
    ${documentation && !path.nodes.length ? '<p class="overview-empty">Keine Kärtchen in der Übersicht.</p>' : ''}<div class="research-overview-path" style="width:${path.width}px;height:${path.height}px"><svg width="${path.width}" height="${path.height}" aria-hidden="true"><defs><marker id="overviewArrow" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto"><path d="M0,0 L9,5 L0,10"/></marker></defs><g>${edges}</g></svg>${path.nodes.map((node, index) => {
    const module = owner.modules.find(m => m.id === node.id);
    return `<button class="research-overview-card overview-tone-${index % 4}" type="button" data-overview-level="${(node.x - 24) / 300}" data-overview-node="${escapeHtml(node.id)}"${module?.type === 'todoCard' ? ' data-overview-todo' : ''} style="left:${node.x}px;top:${node.y}px"><span class="overview-icon">${escapeHtml(module ? moduleDisplayIcon(module) : 'i')}</span><span><small>${escapeHtml(module ? moduleDisplayLabel(module) : 'Ausgangsinformation')}</small><strong>${overviewBreakable(module ? moduleTitle(module) : caseDisplayTitle(owner))}</strong>${module?.type === 'todoCard' ? `<small>${todoProgress(module)} erledigt</small>` : ''}${hiddenAt.has(node.id) ? `<small>+ ${hiddenAt.get(node.id)} eingeklappte Nebenfunde</small>` : ''}</span></button>`;
  }).join('')}</div>`;
}

// Documentation: the Vorgangsübersicht is the numbered course of the report
// (same numbers, same order, groups as one step) instead of a graph. Branches
// are indented; several sources read "aus Nr. 2 und 4". Persons, tasks, cards
// kept "Nur im Canvas" and unconnected cards stand in a column beside it.
function overviewTimelineMarkup(owner = project, { forExport = false } = {}) {
  const outline = InvestigationReport.buildOutline(owner);
  const numberOf = new Map();
  for (const entry of outline.entries) { numberOf.set(entry.card.id, entry.number); for (const member of entry.card.members || []) numberOf.set(member.id, entry.number); }
  const depth = new Map();
  for (const entry of outline.entries) depth.set(entry.card.id, entry.predecessors.length ? 1 + Math.max(...entry.predecessors.map(item => depth.get(item.id) ?? 0)) : 0);
  const joined = items => items.length > 1 ? `${items.slice(0, -1).join(", ")} und ${items.at(-1)}` : items[0] || "";
  const numbers = cards => [...new Set(cards.map(card => numberOf.get(card.id)).filter(Boolean))];
  const anlage = card => InvestigationReport.attachmentNumber(card) ? `Anlage ${InvestigationReport.attachmentNumber(card)}` : "";
  const item = (id, title, note = "") => `<li><button type="button" class="overview-side-item" data-overview-node="${escapeHtml(id)}"><strong>${escapeHtml(title)}</strong>${note ? `<small>${escapeHtml(note)}</small>` : ""}</button></li>`;
  const row = entry => {
    const card = entry.card, group = Boolean(card.members);
    const kicker = group ? `Gruppe · ${card.members.length} Kärtchen` : [docStepLabel(card) || moduleDisplayLabel(card), germanDocDate(card.values?.cardDate)].filter(Boolean).join(" · ");
    const blocks = InvestigationReport.cardBlocks(card).length;
    const meta = [entry.predecessors.length ? `aus Nr. ${joined(numbers(entry.predecessors))}` : "", anlage(card),
      entry.crossRefs.length ? `zurück zu Nr. ${joined(numbers(entry.crossRefs))}` : "", blocks ? `+ ${blocks} ${blocks === 1 ? "Block" : "Blöcke"}` : ""].filter(Boolean).join(" · ");
    const color = group ? "" : docCardColor(card);
    const style = `--indent:${Math.min(depth.get(card.id) || 0, 6)};${color ? `--step-color:${color};` : ""}`;
    const text = `<span class="overview-step-number">${escapeHtml(entry.number)}</span><span class="overview-step-text"><small>${escapeHtml(kicker)}</small><strong>${overviewBreakable(InvestigationReport.cardTitle(card))}</strong>${meta ? `<small>${escapeHtml(meta)}</small>` : ""}`;
    return group
      ? `<div class="overview-step is-group" style="${style}" data-overview-group="${escapeHtml(card.id)}">${text}<span class="overview-step-members">${card.members.map(member => `<button type="button" class="overview-chip" data-overview-node="${escapeHtml(member.id)}">${escapeHtml([InvestigationReport.cardTitle(member), germanDocDate(member.values?.cardDate), anlage(member)].filter(Boolean).join(" · "))}</button>`).join("")}</span></span></div>`
      : `<button type="button" class="overview-step" style="${style}" data-overview-node="${escapeHtml(card.id)}" data-overview-step="${escapeHtml(entry.number)}">${text}</span></button>`;
  };
  // Exactly the report order; a heading wherever the part changes (several starting points possible).
  const steps = outline.entries.length
    ? outline.entries.map((entry, index) => `${index && (entry.section === 2) === (outline.entries[index - 1].section === 2) ? "" : `<h3>${entry.section === 2 ? "Ausgangslage" : "Rechercheverlauf"}</h3>`}${row(entry)}`).join("")
    : '<p class="overview-empty">Noch kein Verlauf: Kärtchen mit Pfeilen „führte zu“ verbinden.</p>';
  // Persons: person cards with the steps they are connected to, and names written on cards.
  const people = new Map();
  const addPerson = (key, title, id, cards) => { const known = people.get(key) || { title, id, cards: [] }; known.cards.push(...cards); if (id) known.id = id; people.set(key, known); };
  const personCards = owner.modules.filter(module => module.type === "person");
  const nameKey = name => name.toLocaleLowerCase("de-DE");
  for (const person of personCards) {
    const linked = (owner.canvas.connections || []).flatMap(edge => edge.sourceId === person.id ? [edge.targetId] : edge.targetId === person.id ? [edge.sourceId] : []);
    addPerson(`card:${person.id}`, moduleTitle(person), person.id, owner.modules.filter(module => linked.includes(module.id)));
  }
  for (const card of owner.modules.filter(module => module.type === "docCard" && numberOf.has(module.id))) {
    for (const name of [card.values.persons, ...InvestigationReport.cardBlocks(card).map(block => block.persons)].flatMap(value => String(value || "").split(/\s*[,;]\s*/)).map(name => name.trim()).filter(Boolean)) {
      // A written name joins a person card only when exactly one card carries that name.
      const same = personCards.filter(person => nameKey(moduleTitle(person)) === nameKey(name));
      if (same.length === 1) addPerson(`card:${same[0].id}`, moduleTitle(same[0]), same[0].id, [card]);
      else addPerson(`name:${nameKey(name)}`, name, "", [card]);
    }
  }
  const personItems = [...people.values()].map(person => {
    const steps = numbers(person.cards);
    const note = steps.length ? `Nr. ${steps.join(", ")}` : "";
    return person.id ? item(person.id, person.title, note) : `<li><span class="overview-side-item is-static"><strong>${escapeHtml(person.title)}</strong>${note ? `<small>${escapeHtml(note)}</small>` : ""}</span></li>`;
  });
  const todos = owner.modules.filter(module => module.type === "todoCard").map(todo => item(todo.id, moduleTitle(todo), `${todoProgress(todo)} erledigt`));
  const side = [["ti-user", "Personen", personItems], ["ti-checkbox", "Aufgaben", todos],
    ["ti-eye-off", "Nur im Canvas", outline.excluded.map(card => item(card.id, InvestigationReport.cardTitle(card)))],
    ["ti-unlink", "Nicht verbunden", outline.unconnected.map(card => item(card.id, InvestigationReport.cardTitle(card)))]]
    .filter(([, , items]) => items.length)
    .map(([, title, items]) => `<section><h3>${title}</h3><ul>${items.join("")}</ul></section>`).join("");
  return `<h2>Vorgangsübersicht · ${escapeHtml(caseDisplayTitle(owner))}</h2><div class="overview-timeline${forExport || !side ? " is-single" : ""}"><div class="overview-timeline-steps">${steps}</div>${forExport || !side ? "" : `<aside class="overview-side" aria-label="Weitere Angaben">${side}</aside>`}</div>`;
}

function layoutOverviewPath(content) {
  const path = content.querySelector('.research-overview-path');
  if (!path) return;
  const cards = [...path.querySelectorAll('[data-overview-node]')];
  const byId = new Map(cards.map(card => [card.dataset.overviewNode, card]));
  const levels = new Map();
  cards.forEach(card => { const level = Number(card.dataset.overviewLevel); if (!levels.has(level)) levels.set(level, []); levels.get(level).push(card); });
  const scroller = content.closest('.overview-scroll');
  const padding = parseFloat(getComputedStyle(content).paddingLeft) + parseFloat(getComputedStyle(content).paddingRight);
  // Fewer crossings: each level is ordered by the mean position of its sources
  // (sweeps down) and of its targets (sweeps up); then every card is placed
  // as close as possible under its sources without overlapping.
  const rows = [...levels].sort((a, b) => a[0] - b[0]).map(([, items]) => items);
  const links = [...path.querySelectorAll('[data-overview-from]')].map(edge => [byId.get(edge.dataset.overviewFrom), byId.get(edge.dataset.overviewTo)]).filter(([a, b]) => a && b);
  const sources = new Map(cards.map(card => [card, []])), targets = new Map(cards.map(card => [card, []]));
  for (const [a, b] of links) { if (Number(a.dataset.overviewLevel) < Number(b.dataset.overviewLevel)) { sources.get(b).push(a); targets.get(a).push(b); } }
  const slot = new Map();
  const number = items => items.forEach((card, index) => slot.set(card, index - (items.length - 1) / 2));
  rows.forEach(number);
  const sweep = (list, neighbours) => list.forEach(items => {
    const mean = card => { const near = neighbours.get(card); return near.length ? near.reduce((sum, other) => sum + slot.get(other), 0) / near.length : slot.get(card); };
    const keys = new Map(items.map(card => [card, mean(card)]));
    items.sort((a, b) => keys.get(a) - keys.get(b)); number(items);
  });
  for (let round = 0; round < 3; round++) { sweep(rows.slice(1), sources); sweep(rows.slice(0, -1).reverse(), targets); }
  const center = new Map();
  rows.forEach((items, index) => {
    const wanted = items.map((card, position) => { const near = index ? sources.get(card) : []; return near.length ? near.reduce((sum, other) => sum + center.get(other), 0) / near.length : position * 300; });
    const placed = [];
    wanted.forEach((value, position) => placed.push(position ? Math.max(value, placed[position - 1] + 300) : value));
    // Shift the row back by the mean overshoot, keeping the order and distances.
    const shift = placed.reduce((sum, value, position) => sum + (wanted[position] - value), 0) / (placed.length || 1);
    items.forEach((card, position) => center.set(card, placed[position] + shift));
  });
  // The starting point stays in the middle; the area grows to the wider side.
  const left = Math.min(...cards.map(card => center.get(card))), right = Math.max(...cards.map(card => center.get(card)));
  const anchor = rows[0].reduce((sum, card) => sum + center.get(card), 0) / rows[0].length;
  // Lines back up (cycles) run 120 px right of their cards: room for them.
  const backward = links.some(([a, b]) => Number(b.dataset.overviewLevel) <= Number(a.dataset.overviewLevel));
  const half = Math.max(anchor - left, right - anchor) + 150 + 24 + (backward ? 140 : 0);
  const width = Math.max(750, (scroller?.clientWidth || content.clientWidth) - padding, 2 * half);
  content.style.width = `${width + padding}px`;
  const offset = width / 2 - anchor;
  let y = 24;
  for (const items of rows) {
    items.forEach(card => { card.style.left = `${center.get(card) + offset - 120}px`; card.style.top = `${y}px`; });
    y += Math.max(...items.map(card => card.offsetHeight)) + 80;
  }
  path.style.width = `${width}px`; path.style.height = `${y}px`;
  path.querySelector('svg').setAttribute('width', width); path.querySelector('svg').setAttribute('height', y);
  // Direct, curved lines from a source to its target – no detours around the graph.
  path.querySelectorAll('[data-overview-from]').forEach(edge => {
    const from = byId.get(edge.dataset.overviewFrom), to = byId.get(edge.dataset.overviewTo);
    if (!from || !to) return;
    const x = from.offsetLeft + from.offsetWidth / 2, sy = from.offsetTop + from.offsetHeight;
    const tx = to.offsetLeft + to.offsetWidth / 2, ty = to.offsetTop - 8;
    if (ty > sy) {
      const bend = (ty - sy) / 2;
      edge.setAttribute('d', `M ${x} ${sy} C ${x} ${sy + bend}, ${tx} ${ty - bend}, ${tx} ${ty}`);
    } else {
      // A line back up (cycle) runs on the right side of both cards.
      const sx = from.offsetLeft + from.offsetWidth, my = from.offsetTop + from.offsetHeight / 2;
      const ex = to.offsetLeft + to.offsetWidth + 8, ey = to.offsetTop + to.offsetHeight / 2;
      edge.setAttribute('d', `M ${sx} ${my} C ${sx + 120} ${my}, ${ex + 120} ${ey}, ${ex} ${ey}`);
    }
  });
  // With zoom the dialog keeps its own scroll position (see openResearchOverview).
  if (scroller && !content.querySelector('.overview-zoom-frame')) scroller.scrollLeft = Math.max(0, (scroller.scrollWidth - scroller.clientWidth) / 2);
}

// Pointing at a card (mouse or keyboard) highlights its way back to the
// starting information; everything else fades.
// Keyboard or pointer last? A focus only highlights after keyboard use
// (WebKit also treats the focus set on opening as visible).
let overviewKeyboardUse = false;
globalThis.document?.addEventListener('keydown', () => { overviewKeyboardUse = true; }, true);
globalThis.document?.addEventListener('pointerdown', () => { overviewKeyboardUse = false; }, true);
function bindOverviewPathFocus(content) {
  const path = content.querySelector('.research-overview-path');
  if (!path) return;
  const edges = [...path.querySelectorAll('[data-overview-from]')];
  const clear = () => { path.classList.remove('has-focus'); path.querySelectorAll('.is-path').forEach(item => item.classList.remove('is-path')); };
  const show = id => {
    clear();
    const seen = new Set([id]), queue = [id];
    while (queue.length) {
      const target = queue.shift();
      for (const edge of edges.filter(item => item.dataset.overviewTo === target)) {
        edge.classList.add('is-path');
        if (!seen.has(edge.dataset.overviewFrom)) { seen.add(edge.dataset.overviewFrom); queue.push(edge.dataset.overviewFrom); }
      }
    }
    path.querySelectorAll('[data-overview-node]').forEach(card => card.classList.toggle('is-path', seen.has(card.dataset.overviewNode)));
    path.classList.add('has-focus');
  };
  path.querySelectorAll('[data-overview-node]').forEach(card => {
    card.addEventListener('mouseenter', () => show(card.dataset.overviewNode));
    // Only a keyboard focus highlights; the focus set when the overview opens does not.
    card.addEventListener('focus', () => { if (overviewKeyboardUse) show(card.dataset.overviewNode); });
    card.addEventListener('mouseleave', clear);
    card.addEventListener('blur', clear);
  });
}

// Long addresses, URLs and IDs break at their natural joints (after @ . / - _ ? & =)
// instead of anywhere in a word ("talwind58@exampl | e.org").
function overviewBreakable(value) {
  return String(value ?? '').split(/(?<=[@./_?&=-])(?=\S)/u).map(escapeHtml).join('<wbr>');
}

function openOverviewEntityDetails(id, navigate, { closeLabel = 'Zurück zur Übersicht' } = {}) {
  const module = project.modules.find(item => item.id === id);
  if (!module && (id !== CASE_ROOT_ID || isDocumentationCase())) return;
  const details = module?.type === 'todoCard'
    ? module.values.items.map((item, index) => ({ label: `${index + 1} · ${item.done ? 'Erledigt' : 'Offen'}`, value: item.text }))
    : module ? graphEntityDetails(module, Infinity, false) : caseFields.filter(field => String(project.case[field.key] || '').trim()).map(field => ({label:field.label,value:project.case[field.key]}));
  const dialog = document.createElement('dialog');
  dialog.className = 'canvas-action-dialog overview-entity-dialog';
  dialog.setAttribute('aria-labelledby', 'overviewEntityTitle');
  dialog.innerHTML = `<header><div><small>${escapeHtml(module ? moduleDisplayLabel(module) : 'Informationsgrundlage')}</small><h2 id="overviewEntityTitle">${overviewBreakable(module ? moduleTitle(module) : caseDisplayTitle(project))}</h2></div><button class="button secondary" type="button" data-popup-close aria-label="Entitätsdetails schließen">×</button></header><div class="overview-entity-body"><dl>${details.map(field => `<div><dt>${escapeHtml(field.label)}</dt><dd>${overviewBreakable(field.value)}</dd></div>`).join('')}</dl>${!details.length ? '<p>Noch keine Angaben hinterlegt.</p>' : ''}</div><footer><button class="button secondary" type="button" data-popup-close>${escapeHtml(closeLabel)}</button><button class="button primary" type="button" data-popup-navigate>${isDocumentationCase() ? "Im Canvas öffnen" : "Im Recherchecanvas öffnen"}</button></footer>`;
  document.body.append(dialog);
  dialog.querySelectorAll('[data-popup-close]').forEach(button => { button.onclick = () => dialog.close(); });
  dialog.querySelector('[data-popup-navigate]').onclick = () => { dialog.close(); navigate(); };
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}

function openResearchOverview(mode = 'research', initialPersonId = '') {
  if (document.querySelector('.research-overview-dialog[open]')) return;
  document.querySelectorAll('.research-overview-dialog:not([open])').forEach(dialog => dialog.remove());
  hideCanvasContextMenu();
  const dialog = document.createElement('dialog');
  dialog.className = 'research-overview-dialog';
  const documentation = isDocumentationCase();
  dialog.innerHTML = `<header><h2>${mode === 'people' ? 'Personenübersicht' : documentation ? 'Vorgangsübersicht' : 'Rechercheübersicht'}</h2><button class="button secondary" data-overview-close>Zurück zum Canvas</button></header><div class="overview-controls"><label class="field" ${documentation ? 'hidden' : ''}>${mode === 'people' ? 'Person' : 'Rechercheweg filtern'}<select data-overview-person></select></label><div class="overview-zoom" role="group" aria-label="Zoom der Übersicht" ${mode === 'people' || documentation ? 'hidden' : ''}><button type="button" class="button secondary small" data-overview-zoom="-1" aria-label="Übersicht verkleinern">−</button><span data-overview-zoom-label>100 %</span><button type="button" class="button secondary small" data-overview-zoom="1" aria-label="Übersicht vergrößern">+</button><button type="button" class="button secondary small" data-overview-fit>Einpassen</button><button type="button" class="button secondary small" data-overview-start>Zum Ausgangspunkt</button></div><button class="button secondary" data-overview-export>Als PNG speichern</button></div><div class="overview-scroll"><div class="overview-content"></div></div>`;
  document.body.append(dialog);
  const timeline = documentation && mode === 'research';
  dialog.classList.toggle('is-timeline', timeline);
  const search = dialog.querySelector('[data-overview-search]'), select = dialog.querySelector('[data-overview-person]'), content = dialog.querySelector('.overview-content');
  content.classList.toggle('person-overview-content', mode === 'people');
  if (mode === 'people') {
    dialog.classList.add('person-sheet');
    const heading = dialog.querySelector('header h2');
    const reference = document.createElement('small');
    const title = document.createElement('div');
    heading.before(title);
    title.append(reference, heading);
    reference.textContent = 'Steckbrief · ' + caseDisplayTitle(project);
    content.classList.add('is-profile');
  }
  let expanded = false;
  // Large graphs (one card with many arrows) get wide: zoom, fit and a jump to
  // the starting point keep the whole overview reachable.
  const scroller = dialog.querySelector('.overview-scroll');
  let zoom = null;
  const frame = () => content.querySelector('.overview-zoom-frame');
  const fitScale = () => {
    const path = content.querySelector('.research-overview-path');
    if (!path) return 1;
    const top = frame() ? frame().getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop : 0;
    const style = getComputedStyle(content);
    const width = scroller.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 4;
    const height = scroller.clientHeight - top - parseFloat(style.paddingBottom) - 4;
    const scale = Math.min(1, width / path.offsetWidth, height / path.offsetHeight);
    return scale > 0 ? scale : 0.01;
  };
  const applyZoom = () => {
    const path = content.querySelector('.research-overview-path'), box = frame();
    if (!path || !box) return;
    const scale = zoom ?? 1;
    path.style.transform = `scale(${scale})`;
    box.style.width = `${path.offsetWidth * scale}px`;
    box.style.height = `${path.offsetHeight * scale}px`;
    const padding = parseFloat(getComputedStyle(content).paddingLeft) + parseFloat(getComputedStyle(content).paddingRight);
    content.style.width = `${Math.max(scroller.clientWidth, path.offsetWidth * scale + padding)}px`;
    dialog.querySelector('[data-overview-zoom-label]').textContent = scale < 0.01 ? '< 1 %' : `${Math.round(scale * 100)} %`;
  };
  const setZoom = value => {
    const minimum = Math.min(0.1, zoom ?? 1);
    zoom = Math.min(1.5, Math.max(minimum, Math.round(value * 100) / 100));
    applyZoom();
  };
  const goToStart = (focus = true) => {
    const path = content.querySelector('.research-overview-path');
    const cards = [...(path?.querySelectorAll('[data-overview-node]') || [])];
    if (!cards.length) return;
    const first = cards.reduce((best, card) => Number(card.dataset.overviewLevel) < Number(best.dataset.overviewLevel) ? card : best);
    const scale = zoom ?? 1, origin = frame().getBoundingClientRect(), view = scroller.getBoundingClientRect();
    const x = scroller.scrollLeft + origin.left - view.left + (first.offsetLeft + first.offsetWidth / 2) * scale;
    const y = scroller.scrollTop + origin.top - view.top + first.offsetTop * scale;
    scroller.scrollTo({ left: Math.max(0, x - scroller.clientWidth / 2), top: Math.max(0, y - 24) });
    if (focus) first.focus({ preventScroll: true });
  };
  const render = () => {
    content.innerHTML = mode === 'people' ? overviewPersonMarkup(project.modules.find(m => m.id === select.value && m.type === 'person'))
      : timeline ? overviewTimelineMarkup(project) : overviewResearchMarkup(select.value, expanded);
    const graph = content.querySelector('.research-overview-path');
    if (graph) { const box = document.createElement('div'); box.className = 'overview-zoom-frame'; graph.before(box); box.append(graph); }
    layoutOverviewPath(content);
    applyZoom();
    bindOverviewPathFocus(content);
    // Another filter: back to the starting point (the first opening does this after showModal).
    if (mode === 'research' && !timeline && dialog.open) goToStart(false);
    content.querySelector('[data-overview-expand]')?.addEventListener('click', () => { expanded = !expanded; render(); });
    content.querySelectorAll('[data-person-review]').forEach(button => { button.onclick = () => openPersonAssessment(select.value, button.dataset.personReview, render); });
    content.querySelectorAll('[data-person-pins]').forEach(button => { button.onclick = () => openPersonPins(button.dataset.personPins, render); });
    dialog.querySelector('[data-overview-export]').disabled = mode === 'people' && !select.value;
    content.querySelectorAll('[data-overview-node]').forEach(button => { button.onclick = () => {
      const id = button.dataset.overviewNode;
      const navigate = () => {
        dialog.close(); setWorkView('canvas');
        canvasSearchQuery = ''; canvasCategoryFilter = 'all'; elements.canvasSearchInput.value = ''; elements.canvasCategoryFilter.value = 'all';
        focusCanvasNode(id, { fitTarget: true });
      };
      openOverviewEntityDetails(id, navigate);
    }; });
  };
  const fill = (preferred = select.value) => {
    const people = CanvasOrganization.searchPeople(project, search?.value || '');
    select.innerHTML = `${mode === 'research' ? '<option value="">Gesamter Vorgang</option>' : '<option value="">Person auswählen …</option>'}${people.map(person => `<option value="${escapeHtml(person.id)}">${escapeHtml(moduleTitle(person))}</option>`).join('')}`;
    select.value = people.some(person => person.id === preferred) ? preferred : mode === 'people' && people.length === 1 ? people[0].id : '';
    render();
  };
  if (search) search.oninput = () => fill(); select.onchange = render;
  dialog.querySelector('[data-overview-close]').onclick = () => dialog.close();
  dialog.querySelector('[data-overview-export]').onclick = event => {
    // Documentation: the numbered course only – persons and tasks never go into the image.
    // Rebuild the profile from the selected person for the export.
    const exportMarkup = mode === 'people'
      ? overviewPersonMarkup(project.modules.find(m => m.id === select.value && m.type === 'person'))
      : timeline ? overviewTimelineMarkup(project, { forExport: true }) : null;
    return exportOverviewPng(content, event.currentTarget,
      mode === 'people' ? select.selectedOptions[0].textContent : caseDisplayTitle(project), exportMarkup);
  };
  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelectorAll('[data-overview-zoom]').forEach(button => { button.onclick = () => setZoom((zoom ?? 1) + Number(button.dataset.overviewZoom) * 0.1); });
  dialog.querySelector('[data-overview-fit]').onclick = () => {
    zoom = fitScale();
    applyZoom();
    scroller.scrollTo({ left: 0, top: 0 });
  };
  dialog.querySelector('[data-overview-start]').onclick = () => goToStart();
  // Drag on free space moves the view.
  let pan = null;
  scroller.addEventListener('pointerdown', event => {
    if (timeline || event.button !== 0 || event.target.closest('button, a, input, select, textarea')) return;
    pan = { x: event.clientX, y: event.clientY, left: scroller.scrollLeft, top: scroller.scrollTop, id: event.pointerId };
    scroller.setPointerCapture(event.pointerId); scroller.classList.add('is-panning');
  });
  scroller.addEventListener('pointermove', event => { if (pan?.id === event.pointerId) scroller.scrollTo(pan.left - (event.clientX - pan.x), pan.top - (event.clientY - pan.y)); });
  const endPan = () => { pan = null; scroller.classList.remove('is-panning'); };
  scroller.addEventListener('pointerup', endPan); scroller.addEventListener('pointercancel', endPan);
  fill(initialPersonId); dialog.showModal(); layoutOverviewPath(content);
  if (mode === 'research' && !timeline) {
    // Too large for the window: start fitted (but readable) at the starting point.
    const initial = fitScale();
    setZoom(initial < 1 ? Math.max(0.5, initial) : 1);
    goToStart();
  }
  const resize = new ResizeObserver(() => { if (mode === 'research') { const { scrollLeft, scrollTop } = scroller; layoutOverviewPath(content); applyZoom(); scroller.scrollTo(scrollLeft, scrollTop); } });
  resize.observe(dialog.querySelector('.overview-scroll'));
  dialog.addEventListener('close', () => resize.disconnect(), { once: true });
}

// WebKit can carry a margin across CSS column breaks when cloning for PNG.
// Keep category order and split where both column heights are closest.
function layoutProfilePng(paper) {
  const list = paper.querySelector(".person-overview-branches");
  if (!list || list.children.length < 2) return;
  const categories = [...list.children];
  const left = document.createElement("div"), right = document.createElement("div");
  list.classList.add("profile-export-columns");
  list.replaceChildren(left, right);
  left.append(...categories);
  const heights = categories.map(item => item.offsetHeight + parseFloat(getComputedStyle(item).marginBottom));
  const total = heights.reduce((sum, height) => sum + height, 0);
  let split = 1, difference = Infinity, sum = 0;
  for (let i = 0; i < heights.length - 1; i++) {
    sum += heights[i];
    const delta = Math.abs(total - 2 * sum);
    if (delta < difference) { split = i + 1; difference = delta; }
  }
  right.append(...categories.slice(split));
}

async function exportOverviewPng(content, button, title, exportMarkup) {
  button.disabled = true;
  let stage;
  try {
    const fileName = `${isDocumentationCase() ? 'Vorgangsuebersicht' : 'OSINT-Uebersicht'}_${sanitizeFilename(title)}.png`;
    const selectedPath = isDesktopApp ? await chooseDesktopExportPath(fileName, 'png', 'PNG-Übersicht') : null;
    if (isDesktopApp && !selectedPath) return;
    stage = document.createElement('div'); stage.className = 'overview-export-stage';
    const paper = content.cloneNode(!exportMarkup); paper.classList.add('overview-export-paper');
    const profile = paper.classList.contains('is-profile');
    if (exportMarkup) paper.innerHTML = exportMarkup;
    // To-do cards are internal work aids and never part of an exported image.
    paper.querySelectorAll('[data-person-review], [data-overview-expand], [data-person-pins], .person-review-section, [data-overview-todo]').forEach(control => control.remove());
    // The export is always at full size, independent of the zoom on screen.
    paper.querySelectorAll('.overview-zoom-frame').forEach(box => { const graph = box.querySelector('.research-overview-path'); if (graph) { graph.style.transform = ''; box.replaceWith(graph); } });
    stage.append(paper); document.body.append(stage);
    const graphWidth = exportMarkup ? parseFloat(paper.querySelector('.research-overview-path')?.style.width) || 0
      : content.querySelector('.research-overview-path')?.offsetWidth;
    paper.style.width = profile ? "1440px" : `${Math.max(1100, graphWidth + 64 || 0)}px`;
    layoutOverviewPath(paper);
    await ReportPdf.preloadImages(paper);
    if (profile) layoutProfilePng(paper);
    // Export is a read-only projection without toolbar, scroll clipping or heavy media.
    const width = paper.scrollWidth, height = paper.scrollHeight;
    const scale = Math.min(2, Math.sqrt(24_000_000 / (width * height)), 16000 / Math.max(width, height));
    if (scale < 1) throw new Error('Die Übersicht ist für ein lesbares Einzelbild zu groß. Bitte mit dem Personenfilter eingrenzen.');
    // A PNG is one continuous surface. PDF page-break spacers displace whole categories.
    const worker = globalThis.html2pdf().set({ ...(profile ? { pagebreak: { mode: [] } } : {}), html2canvas: { scale, width, height, ...(profile ? { windowWidth: width } : {}), logging: false, backgroundColor: '#ffffff' } }).from(paper).toContainer();
    const container = await worker.get('container'); container.style.width = `${width}px`;
    const canvas = await worker.toCanvas().get('canvas');
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Das Bild konnte nicht erzeugt werden.');
    if (isDesktopApp) await desktopInvoke('save_export_to_path', { filePath: selectedPath, base64Data: await blobToBase64(blob) });
    else downloadBlob(blob, fileName);
    showToast('Übersicht als PNG gespeichert');
  } catch (error) { showToast(errorText(error, 'PNG-Export fehlgeschlagen')); }
  finally { stage?.remove(); button.disabled = false; }
}

// Read-only HTML export of the full-screen canvas (0.18.2): the same cards,
// groups and lines as in the app, zoomable, without any controls. Internal
// notes and excluded notes stay out unless chosen; canvas filters are ignored.
function openCanvasHtmlExportDialog() {
  smallCanvasDialog("Canvas als HTML exportieren", `<p class="hint">Erzeugt eine einzelne HTML-Datei mit dem Canvas wie im Vollbild. Sie lässt sich ohne App und ohne Internet in jedem Browser öffnen, zoomen und verschieben – nur zum Ansehen.</p>
    <label class="checkbox-field"><input type="checkbox" name="includeInternal" /> <span>Interne Notizen und Notizzettel einschließen<small>Standardmäßig ausgeschlossen, da die Datei weitergegeben wird.</small></span></label>
    ${hasOsintReport() ? '<label class="checkbox-field"><input type="checkbox" name="onlyReport" /> <span>Nur Entitäten aus dem Bericht<small>Ohne Häkchen wird der gesamte Canvas exportiert.</small></span></label>' : ""}`, data => {
    exportCanvasHtml({ includeInternal: data.get("includeInternal") === "on", onlyReport: hasOsintReport() && data.get("onlyReport") === "on" });
  }).querySelector('button[type="submit"]').textContent = "Exportieren";
}

async function exportImageForHtml(image, caseId, maxSide = 1200) {
  const asset = await hydrateAsset({ ...image }, caseId);
  if (!asset.dataUrl || !/^data:image\//.test(asset.dataUrl)) return null;
  try {
    const element = new Image();
    element.src = asset.dataUrl;
    await element.decode();
    const scale = Math.min(1, maxSide / Math.max(element.naturalWidth, element.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(element.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(element.naturalHeight * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(element, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82);
  } catch {
    return null;
  }
}

// Canvas card markup without buttons, editors, ports, live previews or
// handlers; only data: images remain.
function exportableCanvasMarkup(markup, includeInternal) {
  const template = document.createElement("template");
  template.innerHTML = markup;
  const content = template.content;
  content.querySelectorAll(".graph-report-toggle").forEach(toggle => {
    const badge = document.createElement("span");
    badge.className = toggle.className;
    badge.textContent = toggle.textContent;
    toggle.replaceWith(badge);
  });
  content.querySelectorAll("button, input, textarea, select, iframe, object, embed, video, audio, script, style, link, .graph-port, .graph-resize-handle, .graph-evidence-nav, .graph-document-inline").forEach(element => element.remove());
  if (!includeInternal) content.querySelectorAll(".graph-internal-note, [data-internal-field]").forEach(element => element.remove());
  content.querySelectorAll("img").forEach(image => {
    if (image.closest(".graph-entity-image")) image.removeAttribute("src");
    else image.remove();
  });
  content.querySelectorAll("*").forEach(element => {
    for (const attribute of [...element.attributes]) {
      if (attribute.name !== "data-graph-node" && /^(?:on|data-)|^(?:contenteditable|tabindex|draggable|role|aria-pressed|aria-label|title|href|src(?:set)?|srcdoc)$/i.test(attribute.name)
        && !(element.tagName === "IMG" && attribute.name === "src")) element.removeAttribute(attribute.name);
    }
    element.classList.remove("selected", "multi-selected", "connect-target");
    if (!includeInternal) element.classList.remove("has-full-note");
  });
  return content;
}

async function buildCanvasHtmlView({ includeInternal = false, onlyReport = false } = {}) {
  ensureCanvasPositions();
  const internalNote = module => module.type === "freeText" && module.values.includeInReport === false;
  const modules = project.modules.filter(module => !isDocumentationWorkCard(module) && !isDocumentBlock(module)
    && (internalNote(module) ? includeInternal : !onlyReport || module.values.includeInReport !== false));
  const documentation = isDocumentationCase();
  const ids = new Set(documentation ? modules.map(module => module.id) : [CASE_ROOT_ID, ...modules.map(module => module.id)]);
  const nodes = exportableCanvasMarkup(caseRootNodeTemplate() + modules.map(graphNodeTemplate).join(""), includeInternal);
  const selected = new Map(modules.map(module => [module.id, canvasEvidence(module).current?.id]));
  const snapshot = structuredClone({ id: project.id, mode: project.mode, case: project.case, canvas: project.canvas, modules });
  const primary = modules.filter(module => module.values.derivedFromId && ids.has(module.values.derivedFromId)).map(module => ({
    sourceId: module.values.derivedFromId, targetId: module.id, fromSide: module.values.connectionFromSide, toSide: module.values.connectionToSide,
    label: relationBasisLabel(module), color: module.values.edgeColor }));
  const extra = snapshot.canvas.connections.filter(connection => ids.has(connection.sourceId) && ids.has(connection.targetId))
    .map(connection => ({ ...connection, label: connection.connectionLabel?.trim() || relationTypeDefinition(connection.relationType || "linked").arrow }));
  const connections = [...primary, ...extra];
  for (const module of snapshot.modules) {
    const preview = nodes.querySelector(`[data-graph-node="${CSS.escape(module.id)}"] .graph-evidence-preview`);
    const current = [...module.images, ...module.attachments].find(asset => asset.id === selected.get(module.id));
    if (onlyReport && current?.includeInReport === false) { preview?.remove(); continue; }
    const image = preview?.querySelector(".graph-entity-image img");
    if (!image) continue;
    const source = await exportImageForHtml(current, snapshot.id);
    if (source) image.setAttribute("src", source);
    else image.closest("figure").remove();
  }
  // Measure with the live stylesheet so the lines meet the exported cards.
  const textScale = Number(snapshot.canvas.textScale) || 1;
  const stage = document.createElement("div");
  stage.className = "graph-surface";
  stage.style.cssText = `position:fixed;left:-200000px;top:0;visibility:hidden;pointer-events:none;--canvas-text-scale:${textScale}`;
  stage.append(nodes.cloneNode(true));
  document.body.append(stage);
  let dimensions;
  try {
    await Promise.all([...stage.querySelectorAll("img")].map(image => image.decode().catch(() => {})));
    dimensions = new Map([...stage.querySelectorAll("[data-graph-node]")].map(node => [node.dataset.graphNode, { width: node.offsetWidth || 270, height: node.offsetHeight || 116 }]));
  } finally {
    stage.remove();
  }
  const directions = new Set(connections.map(edge => `${edge.sourceId}>${edge.targetId}`));
  let edges = `<defs>${Object.keys(edgeColors).map(color => `<marker id="graphArrow-${color}" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L0,6 L9,3 z" style="fill:var(--edge-color-${color})"></path></marker>`).join("")}</defs>`;
  let labels = "";
  const curveRects = [];
  for (const connection of connections) {
    const geometry = graphConnectionGeometry({ ...connection, antiparallel: directions.has(`${connection.targetId}>${connection.sourceId}`) }, dimensions, snapshot.canvas.positions);
    if (!geometry) continue;
    // Sampled curve extent, so "Alles anzeigen" also fits wide arcs.
    const [sx, sy, c1x, c1y, c2x, c2y, tx, ty] = geometry.path.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g).map(Number);
    const samples = Array.from({ length: 33 }, (_, index) => cubicBezierPoint({ sx, sy, c1x, c1y, c2x, c2y, tx, ty }, index / 32));
    const xs = samples.map(point => point.x), ys = samples.map(point => point.y);
    curveRects.push({ x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) });
    const color = safeEdgeColor(connection.color);
    const group = inner => `<g class="graph-edge-group" style="--edge-color:var(--edge-color-${color})">${inner}</g>`;
    edges += group(`<path class="graph-edge" d="${geometry.path}" marker-end="url(#graphArrow-${color})"></path>`);
    labels += group(graphEdgeLabelMarkup(connection.label, geometry.labelX, geometry.labelY));
  }
  // Documentation: arrows to a whole group.
  for (const arrow of documentation ? (snapshot.canvas.groupArrows || []).filter(item => ids.has(item.sourceId)) : []) {
    const geometry = groupArrowGeometry(arrow, dimensions, snapshot.canvas.positions, snapshot.canvas.groups);
    if (!geometry) continue;
    const group = inner => `<g class="graph-edge-group group-arrow" style="--edge-color:var(--edge-color-standard)">${inner}</g>`;
    edges += group(`<path class="graph-edge" d="${geometry.path}" marker-end="url(#graphArrow-standard)"></path>`);
    labels += group(graphEdgeLabelMarkup(`→ ${geometry.group.title}`, geometry.labelX, geometry.labelY));
  }
  const details = await canvasHtmlDetails(snapshot, connections, { includeInternal, onlyReport });
  const exportGroups = (snapshot.canvas.groups || []).filter(group => group.members.some(id => ids.has(id)));
  const groups = exportGroups.map(group => `<section class="canvas-group" style="left:${Number(group.x) + CANVAS_ORIGIN.x}px;top:${Number(group.y) + CANVAS_ORIGIN.y}px;width:${Number(group.width)}px;height:${Number(group.height)}px;--group-color:${/^#[0-9a-f]{3,8}$/i.test(String(group.color || "")) ? group.color : "#6688aa"}"><header><strong>${escapeHtml(group.title)}</strong><span>${group.members.filter(id => ids.has(id)).length} ${documentation ? "Kärtchen" : "Entitäten"}</span></header></section>`).join("");
  const rects = [...dimensions].map(([id, size]) => ({ ...surfacePositionFromLogical(snapshot.canvas.positions[id] || { x: 0, y: 0 }), ...size }))
    .concat(exportGroups.map(group => ({ x: Number(group.x) + CANVAS_ORIGIN.x, y: Number(group.y) + CANVAS_ORIGIN.y, width: Number(group.width), height: Number(group.height) })), curveRects);
  if (!rects.length) rects.push({ x: CANVAS_ORIGIN.x, y: CANVAS_ORIGIN.y, width: 320, height: 180 });
  const minX = Math.min(...rects.map(rect => rect.x)), minY = Math.min(...rects.map(rect => rect.y));
  const maxX = Math.max(...rects.map(rect => rect.x + rect.width)), maxY = Math.max(...rects.map(rect => rect.y + rect.height));
  const holder = document.createElement("div");
  holder.append(nodes);
  const css = [...document.styleSheets].filter(sheet => /styles\.css(?:\?|$)/.test(sheet.href || ""))
    .flatMap(sheet => [...sheet.cssRules]).filter(rule => !(rule instanceof CSSFontFaceRule) && !(rule instanceof CSSImportRule)).map(rule => rule.cssText).join("\n");
  const exportedAt = new Date();
  return { meta: { caseTitle: caseDisplayTitle(snapshot), exportedAt: exportedAt.toISOString(), exportedAtLabel: exportedAt.toLocaleString("de-DE", { dateStyle: "long", timeStyle: "short" }), includesInternal: includeInternal, onlyReport },
    css, groups, edges, labels, nodes: holder.innerHTML, details, textScale, bounds: { minX, minY, width: maxX - minX, height: maxY - minY } };
}

// Detail data for a click on a card in the exported file, like the research
// overview: all documented fields, connections, small image previews and an
// evidence list (name, type, size, SHA-256; the files themselves stay out).
// Internal notes only when chosen in the export dialog.
async function canvasHtmlDetails(snapshot, connections, { includeInternal, onlyReport }) {
  const titles = new Map([[CASE_ROOT_ID, caseDisplayTitle(snapshot)], ...snapshot.modules.map(module => [module.id, moduleTitle(module)])]);
  const details = isDocumentationCase(snapshot) ? [] : [{ id: CASE_ROOT_ID, kind: "Informationsgrundlage", title: caseDisplayTitle(snapshot),
    fields: caseFields.filter(field => String(snapshot.case[field.key] || "").trim()).map(field => ({ label: field.label, value: String(snapshot.case[field.key]).trim() })) }];
  for (const module of snapshot.modules) {
    const visible = { ...module, values: { ...module.values, internalNotes: "" } };
    const relations = connections.filter(edge => edge.sourceId === module.id || edge.targetId === module.id).map(edge => {
      const outgoing = edge.sourceId === module.id, other = outgoing ? edge.targetId : edge.sourceId;
      return { id: other, title: titles.get(other) || "", label: String(edge.label || ""), direction: outgoing ? "out" : "in" };
    });
    const images = [];
    for (const image of module.images) {
      if (onlyReport && image.includeInReport === false) continue;
      const src = await exportImageForHtml(image, snapshot.id, 480);
      if (src) images.push({ src, name: String(image.name || "") });
    }
    const attachments = (module.attachments || []).filter(file => !onlyReport || file.includeInReport !== false)
      .map(file => ({ name: String(file.name || ""), type: String(file.type || ""), size: Number(file.size) || 0, sha256: String(file.sha256 || "") }));
    const note = includeInternal ? String(module.values.internalNotes || "").trim() : "";
    // Own fields switched off for the report are internal, like notes.
    const fields = graphEntityDetails(visible, Infinity, false).filter(field => includeInternal || !field.internal).map(({ internal, ...field }) => {
      const time = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(field.value);
      return time ? { ...field, value: `${time[3]}.${time[2]}.${time[1]}, ${time[4]}:${time[5]} Uhr` } : field;
    });
    details.push({ id: module.id, kind: moduleDisplayLabel(module), title: moduleTitle(module), fields,
      relations, images, attachments, ...(note ? { note } : {}) });
  }
  return details;
}

async function sha256Base64(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

async function exportCanvasHtml(options) {
  try {
    const owner = project;
    const fileName = `${isDocumentationCase(owner) ? "Canvas" : "OSINT-Canvas"}_${sanitizeFilename(caseDisplayTitle(owner))}.html`;
    const selectedPath = isDesktopApp ? await chooseDesktopExportPath(fileName, "html", "HTML-Canvas") : null;
    if (isDesktopApp && !selectedPath) return;
    if (project !== owner) throw new Error("Der Vorgang wurde gewechselt. Bitte den Canvas-Export erneut öffnen.");
    showToast("Canvas-Export wird erstellt …");
    const html = await CanvasExport.render(await buildCanvasHtmlView(options), sha256Base64);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    if (isDesktopApp) await desktopInvoke("save_export_to_path", { filePath: selectedPath, base64Data: await blobToBase64(blob) });
    else downloadBlob(blob, fileName);
    showToast(`Canvas als HTML gespeichert (${(blob.size / 1024 / 1024).toFixed(1).replace(".", ",")} MB)`);
  } catch (error) {
    showToast(errorText(error, "HTML-Export fehlgeschlagen"));
  }
}
