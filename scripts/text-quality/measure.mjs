// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Shared measures for the text quality set: facts kept, rule issues, variety of
// sentence openings and sentence length. Pure functions over strings.
export function opening(text) {
  return String(text).trim().split(/\s+/).slice(0, 2).join(' ').toLocaleLowerCase('de-DE');
}
export function sentences(text) {
  return String(text).split(/(?<=[.!?])\s+(?=\p{Lu}|„)/u).map(part => part.trim()).filter(Boolean);
}
export function words(text) { return String(text).split(/\s+/).filter(Boolean).length; }
// A fact counts as kept when it appears literally, or when every word of it
// appears with the same stem (first five letters), ignoring case: "Drei Fotos"
// is kept in "drei Fotos", "roter Jacke" in "eine rote Jacke". Numbers stay exact.
export function factKept(text, fact) {
  const lower = String(text).toLocaleLowerCase('de-DE');
  if (lower.includes(String(fact).toLocaleLowerCase('de-DE'))) return true;
  const stems = new Set(lower.match(/[\p{L}\d][\p{L}\d.,:@/_-]*/gu)?.map(word => /\d/.test(word) ? word : word.slice(0, 5)) || []);
  return String(fact).toLocaleLowerCase('de-DE').split(/\s+/).every(word => /\d/.test(word) ? lower.includes(word) : stems.has(word.slice(0, 5)));
}
export function factsKept(text, facts) { return facts.filter(fact => factKept(text, fact)).length; }
export function summarize(rows) {
  const followUps = rows.filter(row => !row.start);
  const openings = new Set(followUps.map(row => opening(row.text)));
  const allSentences = rows.flatMap(row => sentences(row.text));
  const facts = rows.reduce((sum, row) => sum + row.facts, 0), kept = rows.reduce((sum, row) => sum + row.kept, 0);
  const issues = {};
  for (const row of rows) for (const code of row.issues) issues[code] = (issues[code] || 0) + 1;
  return {
    paragraphs: rows.length,
    factsKept: `${kept}/${facts}`,
    paragraphsWithIssues: rows.filter(row => row.issues.length).length,
    issues,
    distinctOpenings: `${openings.size}/${followUps.length}`,
    meanSentenceWords: allSentences.length ? Math.round(allSentences.reduce((sum, sentence) => sum + words(sentence), 0) / allSentences.length * 10) / 10 : 0,
  };
}
