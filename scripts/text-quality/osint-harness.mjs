// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Loads the production report modules and registry for synthetic OSINT
// scenarios (same approach as scripts/test-graph-prose.mjs), without booting
// the app or touching storage.
import fs from 'node:fs';
import vm from 'node:vm';
import { readAppSource } from '../app-source.mjs';

export function loadReport() {
  const context = vm.createContext({ console, TextEncoder });
  for (const file of ['report-workspace.js', 'report-text.js', 'local-llm-provider.js']) {
    vm.runInContext(fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'), context);
  }
  const app = readAppSource();
  vm.runInContext(app.slice(app.indexOf('const moduleTypes ='), app.indexOf('const moduleCategories =')), context);
  vm.runInContext(app.slice(app.indexOf('const relationOptions ='), app.indexOf('const caseFields =')), context);
  const registry = vm.runInContext('moduleTypes', context);
  const platforms = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', xProfile: 'X' };
  const options = {
    registry, relationRegistry: vm.runInContext('relationTypes', context), basisRegistry: vm.runInContext('relationOptions', context),
    factForModule(module) {
      const definition = registry[module.type];
      const platform = module.type === 'genericAccount' ? module.values.platform : platforms[module.type];
      return {
        label: definition.label, subject: definition.label, heading: definition.label,
        platform, subjectNoun: module.type === 'genericAccount' ? 'Konto' : platform ? 'Profil' : undefined,
        idLabel: module.type === 'genericAccount' ? 'Kennung' : platform ? `${platform}-ID` : undefined,
        style: module.values.narrativeStyle || 'standard',
        fields: definition.fields.filter(field => field.report !== false && !['internalNotes', 'note', 'notes'].includes(field.key))
          .map(field => ({ key: field.key, label: field.label, value: String(module.values[field.key] || '') })).filter(field => field.value),
      };
    },
  };
  const W = context.ReportWorkspace, R = context.ReportText, L = context.LocalLlmProvider;
  const module = (id, type, values = {}) => ({ id, type, values: { includeInReport: true, attributionStatus: 'existenceOnly', ...values }, narrative: '', autoText: true, images: [], attachments: [] });
  const project = (modules, connections = []) => ({ id: 'synthetic-osint', case: {}, modules, canvas: { connections, positions: {} } });
  const plan = (proj, id) => W.planReportSection(W.buildFactGraph(proj, options), id);
  // Primary edge on the target module; extra edges as canvas connections.
  const primary = (source, target, { type = 'derived', basis = [], status = 'unresolved', scope } = {}) => Object.assign(target.values, {
    derivedFromId: source.id, relationType: type, relationBasis: basis,
    relationEvaluation: { version: 1, sourceId: source.id, targetId: target.id, status, ...(scope ? { scope } : {}) } });
  const extra = (id, source, target, { type = 'derived', basis = [], status = 'unresolved', inReport = true, scope } = {}) => ({
    id, sourceId: source.id, targetId: target.id, relationType: type, relationBasis: basis, includeInReport: inReport,
    relationEvaluation: { version: 1, sourceId: source.id, targetId: target.id, status, ...(scope ? { scope } : {}) } });
  return { W, R, L, options, module, project, plan, primary, extra };
}
