// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readAppSource } from './app-source.mjs';

const source = readAppSource();
assert.ok(!source.includes('statistisch berechnete Wahrscheinlichkeit.'), 'The requested explanatory legend is removed from both exporters.');
const context = vm.createContext({});
vm.runInContext(source.slice(source.indexOf('function numberReportFigures('), source.indexOf('function collectReportData(')), context);
const moduleWithImages = count => ({ images: Array.from({ length: count }, (_, index) => ({ name: `Bild ${index}` })) });
context.paragraphs = [{ modules: [moduleWithImages(2), moduleWithImages(1)] }, { modules: [moduleWithImages(0)] }, { modules: [moduleWithImages(2)] }];
const numbered = vm.runInContext('numberReportFigures(paragraphs)', context);
assert.deepEqual(Array.from(numbered, p => p.figureOffset), [0, 3, 3]);
assert.equal(context.paragraphs[0].figureOffset, undefined, 'Numbering must not mutate stored paragraphs.');
context.paragraphs.reverse();
assert.deepEqual(Array.from(vm.runInContext('numberReportFigures(paragraphs)', context), p => p.figureOffset), [0, 2, 2]);
const html = source.slice(source.indexOf('function renderPrintParagraph('), source.indexOf('function renderEvidenceAppendix('));
const docx = source.slice(source.indexOf('async function createDocxReport('), source.indexOf('async function exportDocxReport('));
assert.match(html, /Abbildung \$\{paragraph.figureOffset \+ imageIndex \+ 1\}/);
assert.match(docx, /Abbildung \$\{paragraph.figureOffset \+ imageIndex \+ 1\}/);
assert.match(docx, /pageBreakBefore: true, text: "Anlagen- und Belegverzeichnis"/);
assert.ok(docx.indexOf('valueOrPlaceholder(c.author, "Bearbeitung")') < docx.indexOf('pageBreakBefore: true'), 'Signature must precede the final appendix pages.');
assert.match(source, /const includeEvidenceAppendix = project\.report\.includeEvidenceAppendix !== false/);
assert.match(source, /const includeConfidenceScores = project\.report\.includeConfidenceScores !== false/);
assert.doesNotMatch(html, /includeEvidence/);
assert.match(docx, /const paragraphImages = paragraph\.modules\.flatMap/);
assert.match(source, /Confidence-Stufe \$\{assessment\.level\}\/3/);
assert.match(docx, /if \(includeConfidenceScores\)/);

vm.runInContext(source.slice(source.indexOf('function keepPdfSectionLeadsTogether('), source.indexOf('async function exportPdfReport(')), context);
const wrappers = [];
const headings = ['P', 'UL', 'FIGURE', null].map(tagName => ({ nextElementSibling: tagName ? { tagName } : null, before(wrapper) { this.wrapper = wrapper; } }));
context.paper = { querySelectorAll: () => headings, ownerDocument: { createElement() { const wrapper = { append(...children) { this.children = children; } }; wrappers.push(wrapper); return wrapper; } } };
vm.runInContext('keepPdfSectionLeadsTogether(paper)', context);
assert.equal(wrappers.length, 1);
assert.equal(wrappers[0].className, 'pdf-section-lead');
assert.equal(wrappers[0].children[0], headings[0]);
assert.equal(wrappers[0].children[1], headings[0].nextElementSibling);
assert.ok(source.includes('keepPdfSectionLeadsTogether(paper);'));
console.log('Report-wide figure numbering and PDF heading/opening-paragraph grouping: ok');
