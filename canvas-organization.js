// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
(function attachCanvasOrganization(root) {
  // Pure geometry and read-only projections. Groups never participate in report facts.
  const padding = { x: 28, top: 100, bottom: 28 };
  const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  function normalizeGroups(input, modules) {
    const valid = new Set(modules.map(m => m.id));
    const assigned = new Set(), ids = new Set(valid), groups = [];
    for (const item of Array.isArray(input) ? input : []) {
      if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id)) continue;
      ids.add(item.id);
      const members = [...new Set(Array.isArray(item.members) ? item.members : [])].filter(id => valid.has(id) && !assigned.has(id));
      members.forEach(id => assigned.add(id));
      groups.push({ id: item.id, title: String(item.title || 'Gruppe').slice(0, 120),
        color: /^#[0-9a-f]{6}$/i.test(item.color || '') ? item.color : '#6688aa',
        x: finite(item.x, 0), y: finite(item.y, 0),
        width: Math.max(240, finite(item.width, 360)), height: Math.max(160, finite(item.height, 240)), members });
    }
    return groups;
  }
  function memberBounds(group, rects) {
    const entries = group.members.map(id => rects.get(id)).filter(Boolean);
    if (!entries.length) return null;
    const x = Math.min(...entries.map(r => r.x)) - padding.x;
    const y = Math.min(...entries.map(r => r.y)) - padding.top;
    return { x, y, width: Math.max(...entries.map(r => r.x + r.width)) + padding.x - x,
      height: Math.max(...entries.map(r => r.y + r.height)) + padding.bottom - y };
  }
  function fitGroup(group, rects, tight = false) {
    const bounds = memberBounds(group, rects);
    if (!bounds) return { ...group };
    if (tight) return { ...group, ...bounds };
    const x = Math.min(group.x, bounds.x), y = Math.min(group.y, bounds.y);
    return { ...group, x, y, width: Math.max(group.x + group.width, bounds.x + bounds.width) - x,
      height: Math.max(group.y + group.height, bounds.y + bounds.height) - y };
  }
  function resizeGroup(group, width, height, rects) {
    const bounds = memberBounds(group, rects);
    return { ...group, width: Math.max(240, width, bounds ? bounds.x + bounds.width - group.x : 0),
      height: Math.max(160, height, bounds ? bounds.y + bounds.height - group.y : 0) };
  }
  function constrainMove(ids, rects, groups, dx, dy) {
    let minX = -Infinity, maxX = Infinity, minY = -Infinity, maxY = Infinity;
    for (const id of ids) {
      const r = rects.get(id);
      if (!r) continue;
      const group = groups.find(g => g.members.includes(id));
      if (!group) continue; // Free nodes have no reference-surface boundary.
      const left = group.x + padding.x;
      const top = group.y + padding.top;
      const right = group.x + group.width - padding.x;
      const bottom = group.y + group.height - padding.bottom;
      minX = Math.max(minX, left - r.x); maxX = Math.min(maxX, right - r.x - r.width);
      minY = Math.max(minY, top - r.y); maxY = Math.min(maxY, bottom - r.y - r.height);
    }
    return { x: minX > maxX ? 0 : Math.max(minX, Math.min(maxX, dx)), y: minY > maxY ? 0 : Math.max(minY, Math.min(maxY, dy)) };
  }
  // Paragraphs written in the report editor are no research findings. Older 0.24 test
  // data may still name one as a source; such links are ignored, not rewritten.
  const documentBlock = m => m?.type === 'freeText' && m.values?.documentOnly === true;
  function relations(project) {
    const ids = new Set(project.modules.filter(m => !documentBlock(m)).map(m => m.id));
    return [
      ...project.modules.filter(m => m.values.derivedFromId).map(m => ({ sourceId: m.values.derivedFromId, targetId: m.id,
        relationType: m.values.relationType || 'derived', relationBasis: m.values.relationBasis || [], connectionLabel: m.values.connectionLabel || '', primary: true })),
      ...(project.canvas?.connections || []).map(e => ({ ...e, primary: false })),
      // Documentation: an arrow to a group leads to each of its members.
      ...(project.canvas?.groupArrows || []).flatMap(arrow => ((project.canvas?.groups || []).find(group => group.id === arrow.groupId)?.members || [])
        .map(targetId => ({ id: `${arrow.id}:${targetId}`, sourceId: arrow.sourceId, targetId, relationType: 'derived', relationBasis: [], connectionLabel: '', includeInReport: true, primary: false, groupArrow: true }))),
    ].filter(e => (ids.has(e.sourceId) || e.sourceId === 'case-information-root') && ids.has(e.targetId) && e.sourceId !== e.targetId);
  }
  function normalizeAssessment(value, modules, sourceId, targetId) {
    if (!value || !modules.some(m => m.id === sourceId && m.type === 'person') || !modules.some(m => m.id === targetId && m.type !== 'person')) return null;
    if (!['probable', 'definite', 'rejected'].includes(value.status)) return null;
    const reason = String(value.reason || '').trim().slice(0, 2000);
    const evidenceIds = [...new Set(Array.isArray(value.evidenceIds) ? value.evidenceIds : [])].filter(id => id !== sourceId && modules.some(m => m.id === id)).slice(0, 100);
    if (!reason || (!evidenceIds.length && value.status !== 'rejected')) return null;
    return { status: value.status, reason, evidenceIds, updatedAt: String(value.updatedAt || '').slice(0, 40) };
  }
  function personEntries(project, personId) {
    const person = project.modules.find(m => m.id === personId && m.type === 'person');
    if (!person) return [];
    // An explicit list is a personal collection, never an ownership assessment.
    // Undefined retains legacy direct assignments; [] deliberately displays no finds.
    if (Array.isArray(person.values.pinnedFindIds)) return normalizePinnedFinds(person.values.pinnedFindIds, project.modules, personId)
      .map(id => ({module:project.modules.find(m => m.id === id), relations:[], pinned:true}));
    const entries = new Map();
    const edges = relations(project);
    const reviewed = new Map(edges.filter(e => e.sourceId === personId && e.personAssessment).map(e => [e.targetId, e]));
    for (const edge of edges) {
      const outgoing = edge.sourceId === personId, incoming = edge.targetId === personId;
      // Respect relation direction: a page mentioning someone is not owned by them.
      const allowed = outgoing ? ['uses', 'assignedTo', 'locatedAt', 'evidencedBy', 'sameEntity']
        : ['belongsTo', 'assignedTo', 'depicts', 'sameEntity'];
      if ((!outgoing && !incoming) || !allowed.includes(edge.relationType)) continue;
      const module = project.modules.find(m => m.id === (outgoing ? edge.targetId : edge.sourceId));
      if (!module || module.id === personId || module.type === 'person') continue;
      if (reviewed.has(module.id)) continue;
      // Neither mere existence nor an unresolved old assessment establishes attribution.
      if (!['probable', 'definite'].includes(module.values.attributionStatus)) continue;
      if (!entries.has(module.id)) entries.set(module.id, { module, relations: [] });
      entries.get(module.id).relations.push(edge);
    }
    for (const [id, edge] of reviewed) {
      const assessment = normalizeAssessment(edge.personAssessment, project.modules, personId, id);
      if (!assessment || assessment.status === 'rejected') continue;
      entries.set(id, { module: project.modules.find(m => m.id === id), relations: [edge], assessment });
    }
    return [...entries.values()];
  }
  function normalizePinnedFinds(input, modules, personId) {
    const valid = new Set(modules.filter(m => m.id !== personId && m.type !== 'person' && !m.values.canvasNote && !documentBlock(m)).map(m => m.id));
    return [...new Set(Array.isArray(input) ? input : [])].filter(id => typeof id === 'string' && valid.has(id));
  }
  // Undirected reachability discovers review candidates, never ownership. Root and other
  // people are barriers, so a shared case root cannot contaminate another person's list.
  function personCandidates(project, personId) {
    const modules = new Map(project.modules.map(m => [m.id, m]));
    if (modules.get(personId)?.type !== 'person') return [];
    const adjacency = new Map(), paths = new Map([[personId, []]]), queue = [personId];
    for (const edge of relations(project).filter(e => !e.personAssessment)) {
      for (const [from, to] of [[edge.sourceId, edge.targetId], [edge.targetId, edge.sourceId]]) {
        if (!modules.has(to) || (modules.get(to).type === 'person' && to !== personId)) continue;
        if (!adjacency.has(from)) adjacency.set(from, []);
        adjacency.get(from).push({ to, edge });
      }
    }
    while (queue.length) {
      const id = queue.shift();
      for (const { to, edge } of adjacency.get(id) || []) if (!paths.has(to)) {
        paths.set(to, [...paths.get(id), edge]); queue.push(to);
      }
    }
    // Retain reviewed objects even if their original research path is later removed.
    for (const edge of relations(project).filter(e => e.sourceId === personId && e.personAssessment)) if (!paths.has(edge.targetId)) paths.set(edge.targetId, []);
    const contextTypes = new Set(['document', 'evidence', 'media', 'sourceEntity', 'fileHash', 'ipAddress', 'dnsRecord', 'hostname', 'whoisRecord', 'emailInfrastructure', 'organization']);
    return [...paths].filter(([id]) => id !== personId).map(([id, path]) => ({ module: modules.get(id), path, context: contextTypes.has(modules.get(id).type), assessment: (project.canvas?.connections || []).find(e => e.sourceId === personId && e.targetId === id && e.personAssessment)?.personAssessment || null }));
  }
  function searchPeople(project, query = '') {
    const q = query.trim().toLocaleLowerCase('de-DE');
    return project.modules.filter(m => m.type === 'person').filter(person => {
      const aliases = personEntries(project, person.id).filter(e => e.pinned || e.module.type === 'alias' || (e.assessment?.status || e.module.values.attributionStatus) === 'definite')
        .flatMap(e => [e.module.values.username, e.module.values.alias, e.module.values.name]);
      return [person.values.name, person.values.alias, ...aliases].filter(Boolean).join(' ').toLocaleLowerCase('de-DE').includes(q);
    });
  }
  function researchPath(project, personId = '', expanded = false) {
    const rootId = 'case-information-root';
    const documentation = project.mode === 'documentation' || project.mode === 'documentationReport';
    const documentationPeople = new Set(documentation ? project.modules.filter(module => module.type === 'person').map(module => module.id) : []);
    const allEdges = relations(project).filter(e => e.primary || (e.includeInReport === true && e.relationType === 'derived')
      || documentationPeople.has(e.sourceId) || documentationPeople.has(e.targetId));
    let ids = new Set([...(documentation ? [] : [rootId]), ...project.modules.map(m => m.id)]);
    if (personId && !documentation) {
      ids = new Set([personId, ...personEntries(project, personId).map(e => e.module.id)]);
      const queue = [...ids];
      const incoming = new Map();
      for (const edge of allEdges) { if (!incoming.has(edge.targetId)) incoming.set(edge.targetId, []); incoming.get(edge.targetId).push(edge.sourceId); }
      while (queue.length) for (const parent of incoming.get(queue.shift()) || []) if (!ids.has(parent)) { ids.add(parent); queue.push(parent); }
    }
    const rawEdges = allEdges.filter(e => ids.has(e.sourceId) && ids.has(e.targetId));
    const media = new Set(['document', 'evidence', 'media']);
    const hiddenIds = new Set(project.modules.filter(m => ids.has(m.id) &&
      (m.values.researchOverviewVisibility === 'no' ||
       (m.values.researchOverviewVisibility !== 'yes' && !expanded && (m.values.canvasNote || media.has(m.type)))))
      .map(m => m.id));
    const outgoing = new Map();
    rawEdges.forEach(edge => { if (!outgoing.has(edge.sourceId)) outgoing.set(edge.sourceId, []); outgoing.get(edge.sourceId).push(edge); });
    // Read-only projection: walk through hidden objects to the next visible endpoint.
    // No relation type/assessment is inferred for these display-only connections.
    const edges = [], pairs = new Set();
    ids = new Set([...ids].filter(id => !hiddenIds.has(id)));
    for (const sourceId of ids) {
      const queue = (outgoing.get(sourceId) || []).map(edge => ({ edge, via: [] })), seen = new Set([sourceId]);
      for (let i = 0; i < queue.length; i++) {
        const { edge, via } = queue[i], targetId = edge.targetId;
        if (targetId === sourceId) continue;
        if (hiddenIds.has(targetId)) {
          if (seen.has(targetId)) continue;
          seen.add(targetId);
          for (const next of outgoing.get(targetId) || []) queue.push({ edge: next, via: [...via, targetId] });
        } else {
          const key = JSON.stringify([sourceId, targetId]);
          if (pairs.has(key)) continue;
          pairs.add(key);
          edges.push(via.length ? { sourceId, targetId, projected: true, via } : { ...edge });
        }
      }
    }
    // Check the original view graph, including cycles collapsed to a single
    // visible node by projection. Geometry never implies an acyclic fact chain.
    const colors = new Map();
    let hiddenCycle = false;
    for (const start of new Set(rawEdges.flatMap(edge => [edge.sourceId, edge.targetId]))) {
      if (colors.has(start)) continue;
      const stack = [{ id: start, exit: false }];
      while (stack.length) {
        const { id, exit } = stack.pop();
        if (exit) { colors.set(id, 2); continue; }
        if (colors.get(id) === 1) { hiddenCycle = true; continue; }
        if (colors.get(id) === 2) continue;
        colors.set(id, 1); stack.push({ id, exit: true });
        for (const edge of outgoing.get(id) || []) stack.push({ id: edge.targetId, exit: false });
      }
    }
    // Kahn layering, with a deterministic seed for each residual cycle.
    const degree = new Map([...ids].map(id => [id, 0])), children = new Map(), depth = new Map();
    for (const e of edges) { degree.set(e.targetId, degree.get(e.targetId) + 1); if (!children.has(e.sourceId)) children.set(e.sourceId, []); children.get(e.sourceId).push(e.targetId); }
    const remaining = new Set(ids), order = [];
    let cyclic = hiddenCycle;
    while (remaining.size) {
      const queue = [...remaining].filter(id => degree.get(id) === 0);
      if (!queue.length) { queue.push(remaining.values().next().value); cyclic = true; }
      while (queue.length) {
        const id = queue.shift(); if (!remaining.delete(id)) continue;
        order.push(id); depth.set(id, depth.get(id) || 0);
        for (const target of children.get(id) || []) if (remaining.has(target)) {
          depth.set(target, Math.max(depth.get(target) || 0, depth.get(id) + 1));
          degree.set(target, degree.get(target) - 1); if (degree.get(target) === 0) queue.push(target);
        }
      }
    }
    const rows = new Map();
    const nodes = order.map(id => { const col = depth.get(id), row = rows.get(col) || 0; rows.set(col, row + 1); return { id, x: 24 + col * 300, y: 24 + row * 160 }; });
    return { nodes, edges, cyclic, hiddenIds: [...hiddenIds], width: Math.max(600, ...nodes.map(n => n.x + 280)), height: Math.max(280, ...nodes.map(n => n.y + 150)) };
  }
  function cloneSelection(source, selectedIds, createId, offset = 42) {
    const originals = source.modules.filter(module => selectedIds.includes(module.id));
    const ids = new Map(originals.map(module => [module.id, createId()]));
    // A copied pair keeps its assessment under the new ids; an assessment of a
    // pair that is not copied completely is dropped instead of dangling.
    const remapEvaluation = (evaluation, sourceId, targetId) => {
      if (!evaluation || typeof evaluation !== 'object') return undefined;
      if (evaluation.sourceId !== sourceId || evaluation.targetId !== targetId || !ids.has(targetId) || !(ids.has(sourceId) || sourceId === 'case-information-root')) return undefined;
      return { ...evaluation, sourceId: ids.get(sourceId) || sourceId, targetId: ids.get(targetId) };
    };
    const positions = {}, modules = originals.map(original => {
      const copy = JSON.parse(JSON.stringify(original));
      copy.id = ids.get(original.id);
      for (const asset of [...(copy.images || []), ...(copy.attachments || [])]) asset.id = createId();
      const position = source.canvas.positions[original.id] || { x: 0, y: 0 };
      positions[copy.id] = { x: position.x + offset, y: position.y + offset };
      copy.values.derivedFromId = ids.get(original.values.derivedFromId) || '';
      const evaluation = remapEvaluation(original.values.relationEvaluation, original.values.derivedFromId, original.id);
      if (evaluation && copy.values.derivedFromId) copy.values.relationEvaluation = evaluation; else delete copy.values.relationEvaluation;
      if (!copy.values.derivedFromId) {
        copy.values.relationBasis = []; copy.values.customRelationBasis = []; copy.values.customRelationBasisEnabled = [];
        for (const key of ['connectionFromSide', 'connectionToSide', 'relationType', 'connectionLabel']) delete copy.values[key];
      }
      if (Array.isArray(copy.values.pinnedFindIds)) copy.values.pinnedFindIds = copy.values.pinnedFindIds.map(id => ids.get(id)).filter(Boolean);
      return copy;
    });
    const connections = (source.canvas.connections || []).filter(edge => ids.has(edge.sourceId) && ids.has(edge.targetId)).map(original => {
      const edge = JSON.parse(JSON.stringify(original));
      edge.id = createId(); edge.sourceId = ids.get(original.sourceId); edge.targetId = ids.get(original.targetId);
      const evaluation = remapEvaluation(original.relationEvaluation, original.sourceId, original.targetId);
      if (evaluation) edge.relationEvaluation = evaluation; else delete edge.relationEvaluation;
      delete edge.personAssessment;
      return edge;
    });
    return { modules, positions, connections };
  }
  root.CanvasOrganization = Object.freeze({ normalizeGroups, memberBounds, fitGroup, resizeGroup, constrainMove, relations, normalizeAssessment, normalizePinnedFinds, personEntries, personCandidates, searchPeople, researchPath, cloneSelection });
})(globalThis);
