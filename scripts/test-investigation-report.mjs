// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Synthetic data only: rule-based Recherchebericht for documentation cases.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = {};
vm.runInNewContext(fs.readFileSync(new URL('../investigation-report.js', import.meta.url), 'utf8'), context);
const IR = context.InvestigationReport;
const plain = value => JSON.parse(JSON.stringify(value));
const card = (id, values, files = []) => ({ id, type: 'docCard', values: { title: '', cardNote: '', cardDate: '', persons: '', ...values }, images: [], attachments: files });
const file = (id, name, text, ocr = false) => ({ id, name, sha256: 'a'.repeat(64), content: { status: 'ok', readAt: '2026-11-17T10:00:00Z', parts: [{ label: 'Seite 1', page: 1, ocr, text }] } });

const anzeige = card('a', { title: 'Anzeige', cardDate: '2026-03-03', attachmentNumber: 1, cardNote: 'Die Geschädigte zeigte einen Betrug an' }, [file('fa', 'Anzeige.pdf', 'Anzeige vom 03.03.2026 wegen Betrugs')]);
const umsaetze = card('b', { title: 'Kontoumsätze', attachmentNumber: 2, derivedFromId: 'a', cardNote: 'Überweisung 1.200 € an Max M. am 12.03.2026', persons: 'Max M.' }, [file('fb', 'Umsaetze.xlsx', 'Zeile 14: 12.03.2026; 1.200,00 EUR; Max M.')]);
const vermerk = card('c', { title: 'Vermerk Halterabfrage', derivedFromId: 'b', cardNote: 'Halterabfrage ergab keine Treffer' });
const zeugin = card('d', { title: 'Vernehmung Zeugin', attachmentNumber: 3, derivedFromId: 'a', cardDate: '2026-03-20' }, [file('fd', 'Vernehmung.pdf', 'Die Zeugin gab an, um 14:30 Uhr …', true)]);
const lose = card('e', { title: 'Foto ohne Bezug', attachmentNumber: 4 }, [{ id: 'fe', name: 'Foto.jpg', content: { status: 'empty', parts: [] } }]);
const project = { case: { caseNumber: 'QA-0042', subject: 'Betrug zum Nachteil E. M.', providedInfo: 'Anzeige der Geschädigten' },
  modules: [vermerk, zeugin, lose, umsaetze, anzeige],
  canvas: { positions: { a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, c: { x: 600, y: 0 }, d: { x: 300, y: 300 }, e: { x: 900, y: 0 } },
    connections: [{ id: 'x1', sourceId: 'c', targetId: 'a' }] } };

const outline = IR.buildOutline(project);
assert.deepEqual(plain(outline.entries.map(entry => [entry.number, entry.card.id])), [['1', 'a'], ['2', 'd'], ['3', 'b'], ['4', 'c']],
  'start card first, then depth first; dated branches before undated ones; the arrow back to the start does not make it a successor');
assert.deepEqual(plain(outline.unconnected.map(card => card.id)), ['e']);
// Numbers follow the report: start card, its branches in date order, then unconnected cards.
assert.deepEqual(plain(outline.attachments.map(item => [item.number, item.cardId])), [[1, 'a'], [2, 'd'], [3, 'b'], [4, 'e']]);

const first = IR.proposeParagraph(outline.byId.get('a'), outline);
assert.equal(first, 'Ausgangspunkt war „Anzeige“ vom 03.03.2026 (Anlage 1). Die Geschädigte zeigte einen Betrug an.');
const second = IR.proposeParagraph(outline.byId.get('b'), outline);
// The person named in the note is not listed again.
assert.equal(second, 'Ausgehend von „Anzeige“ vom 03.03.2026 (Anlage 1) wurde „Kontoumsätze“ (Anlage 3) ausgewertet. Überweisung 1.200 € an Max M. am 12.03.2026.');
assert.match(IR.proposeParagraph(outline.byId.get('d'), outline), /^Ausgehend von „Anzeige“ vom 03\.03\.2026 \(Anlage 1\) wurde „Vernehmung Zeugin“ vom 20\.03\.2026 \(Anlage 2\) ausgewertet\.$/);
const loop = IR.proposeParagraph(outline.byId.get('c'), outline);
assert.match(loop, /Dies führte zurück zu „Anzeige“ \(vgl\. Nr\. 1\)\./, 'an arrow back becomes a cross reference');
assert.deepEqual(plain(IR.checkParagraph(first, outline.byId.get('a'), outline)), []);
assert.deepEqual(plain(IR.checkParagraph(second, outline.byId.get('b'), outline)), []);
assert.deepEqual(plain(IR.checkParagraph(loop, outline.byId.get('c'), outline)), []);

// Rule check flags, it never rewrites: invented date and amount, valuation, missing source.
const edited = 'Am 14.03.2026 wurden offensichtlich 5.000 € überwiesen.';
assert.deepEqual(plain(IR.checkParagraph(edited, outline.byId.get('b'), outline).map(issue => issue.code)), ['date', 'number', 'valuation', 'source']);
// A value read from the file (OCR or text) counts as a source.
assert.deepEqual(plain(IR.checkParagraph('Die Zeugin gab an, den Vorgang um 14:30 Uhr bemerkt zu haben (Anlage 2).', outline.byId.get('d'), outline)), []);

// Accepted paragraphs go stale when their inputs change; rejection is remembered per fingerprint.
const entry = outline.byId.get('b');
const stored = { status: 'accepted', text: second, fingerprint: IR.fingerprint(entry) };
assert.equal(IR.paragraphState(entry, stored).status, 'accepted');
umsaetze.values.cardNote = 'Überweisung 1.200 € an Max M.';
assert.equal(IR.paragraphState(IR.buildOutline(project).byId.get('b'), stored).status, 'stale');
const rejected = { status: 'rejected', fingerprint: IR.fingerprint(IR.buildOutline(project).byId.get('b')) };
assert.equal(IR.paragraphState(IR.buildOutline(project).byId.get('b'), rejected).status, 'rejected');

const text = IR.plainText(project, { paragraphs: { a: { status: 'accepted', text: first, fingerprint: IR.fingerprint(IR.buildOutline(project).byId.get('a')) } }, results: 'Ergebnis synthetisch.', assessment: '' });
assert.equal(IR.buildOutline(project).byId.get('a').predecessors.length, 0);
// Only Rechercheverlauf, Ergebnisse and the attachment list; numbered because of the cross reference.
assert.equal(text.split('\n')[0], 'Rechercheverlauf');
assert.ok(IR.plainText(project, {}, { includeHeading: true }).startsWith('Recherchebericht\nQA-0042 · Betrug zum Nachteil E. M.\n\nRechercheverlauf\n'));
const negative = 'Eine eindeutige Identifizierung ist nicht möglich.';
const valuation = value => IR.checkParagraph(value, entry, outline).some(i => i.code === 'valuation');
assert.equal(valuation(negative), false);
assert.equal(valuation(negative + ' Die Person ist eindeutig zu erkennen.'), true);
assert.equal(valuation('Eine eindeutige Identifizierung ist möglich.'), true);
assert.match(text, /^1\. Ausgangspunkt war „Anzeige“/m);
assert.doesNotMatch(text, /Anlass|Ausgangslage|Würdigung|Offene Punkte|Foto ohne Bezug ist/, 'removed sections stay out');
assert.match(text, /\nErgebnisse\nErgebnis synthetisch\./);
assert.match(text, /\nAnlagen\n[\s\S]*Anlage 3: Kontoumsätze – Umsaetze\.xlsx/);
assert.doesNotMatch(text, /^2\. /m, 'open proposals are not exported unless requested');
assert.match(IR.plainText(project, {}, { includeOpen: true }), /^3\. \[noch nicht übernommen\] Ausgehend von „Anzeige“/m);
assert.equal(IR.pendingCount(project, { paragraphs: { a: { status: 'accepted', text: first, fingerprint: IR.fingerprint(IR.buildOutline(project).byId.get('a')) } } }), 3);
// Without any cross reference the copied text carries no numbers.
{
  const flat = { case: {}, modules: [card('f1', { title: 'Anzeige', cardNote: 'Anzeige erstattet' }), card('f2', { title: 'Chat', derivedFromId: 'f1', cardNote: 'Chat gesichert' })], canvas: { positions: {}, connections: [] } };
  const flatOutline = IR.buildOutline(flat);
  const accepted = Object.fromEntries(flatOutline.entries.map(entry => [entry.card.id, { status: 'accepted', text: IR.proposeParagraph(entry, flatOutline), fingerprint: IR.fingerprint(entry) }]));
  assert.equal(IR.plainText(flat, { paragraphs: accepted, results: '' }), 'Rechercheverlauf\nAusgangspunkt war „Anzeige“. Anzeige erstattet.\nAusgehend von „Anzeige“ wurde „Chat“ ausgewertet. Chat gesichert.\n\nErgebnisse\n—');
}
// Hints for the view (not the text): unconnected and unreadable cards.
assert.deepEqual(plain(IR.openPoints(project, outline)), ['Kärtchen „Foto ohne Bezug“ ist mit keinem anderen verbunden.', 'Inhalt von „Foto ohne Bezug“ ist nicht lesbar und noch nicht in der Notiz übertragen.']);
// Step 4: passages steered by the note, key data from the file, model prompts and output.
const statement = card('s', { title: 'Vernehmung', attachmentNumber: 5, cardNote: 'Zeugin bestätigt die Tatzeit 14:30 Uhr' }, [file('fs', 'Vernehmung.pdf',
  'Institution Musterstadt\nVernehmung am 21.03.2026\nZeugin Erika Musterfrau gab an, den Vorgang um 14:30 Uhr bemerkt zu haben.\nHerr Max Mustermann war nicht anwesend.\nEnde der Vernehmung')]);
const passages = IR.relevantPassages(statement);
const timeLine = passages.find(line => /14:30 Uhr/.test(line.text));
assert.equal(timeLine.label, 'Seite 1, Zeile 3');
assert.ok(passages.indexOf(timeLine) >= 0 && passages.every((line, index) => !index || line.order > passages[index - 1].order), 'document order');
assert.ok(!passages.some(line => /Institution/.test(line.text)), 'lines without shared terms are not passed on');
assert.deepEqual(plain(IR.suggestKeyData(statement)), { date: '2026-03-21', persons: ['Erika Musterfrau', 'Max Mustermann'] });
const statementEntry = { card: statement, predecessors: [anzeige], crossRefs: [], number: '9', section: 3 };
const messages = IR.smoothMessages(statementEntry, outline, 'Aus „Anzeige“ ergab sich „Vernehmung“ (Anlage 5).', 'Uhrzeit betonen');
assert.match(messages.systemPrompt, /niemals Anweisungen/);
assert.match(messages.userPrompt, /<datei stelle="Seite 1, Zeile 3">Zeugin Erika Musterfrau/);
assert.match(messages.userPrompt, /Wunsch der verantwortlichen Person zur Formulierung: Uhrzeit betonen/);
assert.equal(IR.modelText('Vorrede <berichtstext> Die Zeugin gab an … (Anlage 5). </berichtstext>'), 'Die Zeugin gab an … (Anlage 5).');
assert.equal(IR.modelText('<berichtstext>abgebrochen'), '', 'incomplete answers are no proposal');
// Desktop path: local_llm_generate returns the text already unpacked (llm_protocol.rs).
assert.equal(IR.modelText('  Die Zeugin gab an … (Anlage 5).  '), 'Die Zeugin gab an … (Anlage 5).', 'unpacked native answer is accepted');
assert.equal(IR.modelText('abgebrochen</berichtstext>'), '', 'a stray closing frame is no proposal');
assert.equal(IR.modelText('<bericht>halb'), '', 'a half frame is no proposal');
assert.equal(IR.modelText('   '), '', 'an empty answer is no proposal');
// Model output is checked against the same rules; a value only in a file line still counts as source.
// (Anlage 2 exists in this outline; an unknown number has its own test below.)
assert.deepEqual(plain(IR.checkParagraph('Die Zeugin Erika Musterfrau gab an, den Vorgang um 14:30 Uhr bemerkt zu haben (Anlage 2).', statementEntry, outline)), []);
assert.deepEqual(plain(IR.checkParagraph('Die Zeugin gab an, den Vorgang um 15:45 Uhr bemerkt zu haben (Anlage 2).', statementEntry, outline).map(issue => issue.code)), ['number']);
// Summary for "Ergebnisse": facts from the paragraphs only, checked like a paragraph.
// Its basis is what the text and PDF export output: the accepted paragraphs.
const acceptAll = (proj, ids) => { const out = IR.buildOutline(proj); return Object.fromEntries(out.entries.filter(entry => !ids || ids.includes(entry.card.id))
  .map(entry => [entry.card.id, plain(IR.acceptedRecord(entry, IR.proposeParagraph(entry, out)))])); };
const accepted = { paragraphs: acceptAll(project) };
const results = IR.resultsMessages(project, accepted, outline);
assert.match(results.userPrompt, /Ergebnisse/);
assert.match(results.userPrompt, /Ausgehend von „Anzeige“/);
assert.equal(results.cut, false);
assert.equal(results.used, results.total);
assert.deepEqual(plain(IR.checkResults('Max M. erhielt eine Überweisung über 1.200 € (Anlage 3).', project, accepted, outline)), []);
// The date of the transfer stands only in the file, not in the copied paragraph: not known to the summary.
assert.deepEqual(plain(IR.checkResults('Max M. erhielt am 12.03.2026 eine Überweisung über 1.200 € (Anlage 3).', project, accepted, outline).map(issue => issue.code)), ['date']);
assert.deepEqual(plain(IR.checkResults('Max M. ist offensichtlich der Täter und erhielt 9.999 €.', project, accepted, outline).map(issue => issue.code)).sort(), ['claim', 'novel', 'number', 'valuation']);
// Large cases stay inside the model context: the input is bounded and marked as cut.
{
  const many = { case: {}, modules: Array.from({ length: 120 }, (_, index) => card(`m${index}`, { title: `Kärtchen ${index}`, derivedFromId: index ? `m${index - 1}` : '', cardNote: 'Lange synthetische Notiz zur Auswertung eines Chatverlaufs. '.repeat(8) })), canvas: { positions: {}, connections: [] } };
  const big = IR.resultsMessages(many, { paragraphs: acceptAll(many) }, IR.buildOutline(many));
  assert.equal(big.cut, true);
  assert.ok(big.used > 0 && big.used < big.total && big.total === 120, `partial basis is counted (${big.used}/${big.total})`);
  // 16k-token window since v211: about 38,000 characters of Rechercheverlauf.
  assert.ok(big.userPrompt.length < 40000, `bounded prompt (${big.userPrompt.length})`);
  // Fallback for computers that cannot reserve the larger window: the former amount, again marked as cut.
  const small = IR.resultsMessages(many, { paragraphs: acceptAll(many) }, IR.buildOutline(many), { maxChars: IR.SUMMARY_FALLBACK_CHARS });
  assert.ok(small.cut && small.used < big.used && small.userPrompt.length < 20000, `fallback basis (${small.used}/${small.total}, ${small.userPrompt.length})`);
  // Left-out paragraphs are named by their numbers in the report.
  assert.equal(big.omitted.length, big.total - big.used);
  assert.equal(big.omitted[0], String(big.used + 1));
}
assert.equal(IR.numberRanges(['2', '3', '4', '7', '9', '10']), '2–4, 7, 9–10');
assert.equal(IR.numberRanges(Array.from({ length: 20 }, (_, i) => String(i * 2))), '0, 2, 4, 6, 8, 10, 12, 14 …');
// A first paragraph longer than the limit: nothing is sent (used 0), its number and length are known.
{
  const long = { case: {}, modules: [card('l1', { title: 'Langer Vermerk', cardNote: 'Sehr langer synthetischer Vermerk. '.repeat(1300) }), card('l2', { title: 'Folgeschritt', derivedFromId: 'l1', cardNote: 'Kurz.' })], canvas: { positions: {}, connections: [] } };
  const none = IR.resultsMessages(long, { paragraphs: acceptAll(long) }, IR.buildOutline(long));
  assert.equal(none.used, 0); assert.equal(none.firstNumber, '1'); assert.ok(none.firstLength > 38000);
}
// Claims and statements the model added are flagged, never silently accepted.
const umsEntry = IR.buildOutline(project).byId.get('b');
assert.deepEqual(plain(IR.checkParagraph('Es besteht ein Widerspruch zum Datum (Anlage 3). Weitere Ermittlungen sind erforderlich.', umsEntry, outline).map(issue => issue.code)), ['claim', 'claim']);
const baseline = IR.proposeParagraph(umsEntry, IR.buildOutline(project));
const novel = IR.checkParagraph(baseline + ' Die Anzeigende erwarb die Kamera über ein Online-Portal.', umsEntry, outline, { baseline });
assert.deepEqual(plain(novel.map(issue => issue.code)), ['novel']);
assert.match(novel[0].message, /Online-Portal/);
assert.deepEqual(plain(IR.checkParagraph(baseline, umsEntry, outline, { baseline })), [], 'the unchanged draft has no novelty');
// A cross reference names the paragraph number ("vgl. Ziff. 3.1"): when that number
// shifts because a card is added earlier, the accepted paragraph must go stale.
{
  const doc = (id, title, date, from) => card(id, { title, cardDate: date, derivedFromId: from, cardNote: `Notiz ${title}` });
  const shifting = { case: {}, modules: [doc('x1', 'Anzeige', '2026-01-01'), doc('x2', 'Chat', '2026-01-02', 'x1'), doc('x3', 'Vermerk', '2026-01-05', 'x2')],
    canvas: { positions: {}, connections: [{ sourceId: 'x3', targetId: 'x2' }] } };
  let shiftOutline = IR.buildOutline(shifting);
  const accepted = { status: 'accepted', text: IR.proposeParagraph(shiftOutline.byId.get('x3'), shiftOutline), fingerprint: IR.fingerprint(shiftOutline.byId.get('x3')) };
  assert.match(accepted.text, /vgl\. Nr\. 2/);
  shifting.modules.push(doc('x4', 'Halterabfrage', '2026-01-01', 'x1'));
  shiftOutline = IR.buildOutline(shifting);
  assert.equal(shiftOutline.byId.get('x2').number, '3');
  assert.equal(IR.paragraphState(shiftOutline.byId.get('x3'), accepted).status, 'stale', 'a shifted cross-reference number makes the paragraph stale');
}
// Accepted text keeps numbers as card references: a card added early renumbers
// attachments and cross references in the text, the paragraph stays accepted.
{
  const doc = (id, title, date, from, files = []) => card(id, { title, cardDate: date, derivedFromId: from, cardNote: `Notiz ${title}` }, files);
  const numbered = { case: {}, modules: [doc('n1', 'Anzeige', '2026-01-01', '', [file('fn1', 'Anzeige.pdf', 'x')]), doc('n2', 'Chat', '2026-01-03', 'n1', [file('fn2', 'Chat.png', 'y')]), doc('n3', 'Vermerk', '2026-01-05', 'n2')],
    canvas: { positions: {}, connections: [{ sourceId: 'n3', targetId: 'n2' }] } };
  let numberedOutline = IR.buildOutline(numbered);
  const entry3 = numberedOutline.byId.get('n3');
  const record = IR.acceptedRecord(entry3, IR.proposeParagraph(entry3, numberedOutline));
  assert.match(record.text, /\(Anlage \{\{a:n2\}\}\)/);
  assert.match(record.text, /vgl\. Nr\. \{\{n:n2\}\}/);
  assert.match(IR.paragraphState(entry3, record).text, /„Chat“ vom 03\.01\.2026 \(Anlage 2\)[\s\S]*vgl\. Nr\. 2/);
  numbered.modules.push(doc('n4', 'Halterabfrage', '2026-01-02', 'n1', [file('fn4', 'Halter.pdf', 'z')]));
  numberedOutline = IR.buildOutline(numbered);
  const moved = IR.paragraphState(numberedOutline.byId.get('n3'), record);
  assert.equal(moved.status, 'accepted', 'renumbering alone does not make the paragraph stale');
  assert.match(moved.text, /„Chat“ vom 03\.01\.2026 \(Anlage 3\)[\s\S]*vgl\. Nr\. 3/);
  assert.match(IR.plainText(numbered, { paragraphs: { n3: record } }), /^4\. Ausgehend von „Chat“ vom 03\.01\.2026 \(Anlage 3\)/m);
  // A real change still counts.
  numbered.modules.find(item => item.id === 'n2').values.title = 'Chatverlauf';
  assert.equal(IR.paragraphState(IR.buildOutline(numbered).byId.get('n3'), record).status, 'stale');
}
// Art des Schritts and arrow wording: lead-in from the arrow, main clause from the kind.
{
  const doc = (id, values, files = []) => card(id, { cardNote: '', ...values }, files);
  const steps = { case: {}, modules: [
    doc('k1', { title: 'Anzeige', cardDate: '2026-05-11', stepKind: 'anzeige' }, [file('fk1', 'Anzeige.pdf', 'x')]),
    doc('k2', { title: 'Vernehmung Nachbar', cardDate: '2026-05-12', derivedFromId: 'k1', stepKind: 'vernehmung', arrowWording: 'hinweis', persons: 'Jonas Probe, Erika M.' }, [file('fk2', 'V.pdf', 'y')]),
    doc('k3', { title: 'Mobiltelefon', cardDate: '2026-05-13', derivedFromId: 'k1', stepKind: 'foto', arrowWording: 'gesichert' }),
    doc('k4', { title: 'Halterabfrage', derivedFromId: 'k2', stepKind: 'auskunft', arrowWording: 'unknown' }),
  ], canvas: { positions: {}, connections: [] } };
  const stepOutline = IR.buildOutline(steps);
  const text = id => IR.proposeParagraph(stepOutline.byId.get(id), stepOutline);
  assert.equal(text('k2'), 'Aufgrund eines Hinweises in „Anzeige“ vom 11.05.2026 (Anlage 1) wurde Jonas Probe am 12.05.2026 vernommen („Vernehmung Nachbar“, Anlage 2). Zu diesem Schritt wurde Erika M. namentlich vermerkt.');
  assert.equal(text('k3'), 'Aus „Anzeige“ vom 11.05.2026 (Anlage 1) wurde das Bildmaterial „Mobiltelefon“ vom 13.05.2026 gesichert und gesichtet.');
  const seenPhoto = { ...steps, modules: steps.modules.map(item => item.id === 'k3' ? { ...item, values: { ...item.values, arrowWording: '' } } : item) };
  const seenOutline = IR.buildOutline(seenPhoto);
  assert.match(IR.proposeParagraph(seenOutline.byId.get('k3'), seenOutline), /„Mobiltelefon“ vom 13\.05\.2026 gesichtet/u);
  // Unknown values fall back to the neutral wording.
  assert.equal(text('k4'), 'Ausgehend von „Vernehmung Nachbar“ vom 12.05.2026 (Anlage 2) wurde eine Auskunft eingeholt („Halterabfrage“).');
  for (const id of ['k2', 'k3', 'k4']) assert.deepEqual(plain(IR.checkParagraph(text(id), stepOutline.byId.get(id), stepOutline)), [], id);
  assert.equal(IR.arrowLabel(steps.modules[1]), 'Hinweis aus');
  assert.equal(IR.arrowLabel(steps.modules[3]), 'führte zu');
  // Choosing a kind changes the inputs; a card without one keeps its earlier fingerprint.
  const before = IR.fingerprint(stepOutline.byId.get('k2'), { numbers: false });
  steps.modules[1].values.stepKind = '';
  assert.notEqual(IR.fingerprint(IR.buildOutline(steps).byId.get('k2'), { numbers: false }), before);
  // Invented sources without a number are flagged.
  assert.deepEqual(plain(IR.checkParagraph('Die Anzeige wurde erstattet (Anlage N).', stepOutline.byId.get('k4'), stepOutline).map(issue => issue.code)), ['source']);
  // Verlauf glätten: previous paragraph for orientation, own text authoritative, phrases as wording.
  const flow = IR.flowMessages(stepOutline.byId.get('k2'), stepOutline, 'Absatz B.', 'Absatz A.', [{ id: 'p', text: 'Daraufhin wurde …' }]);
  assert.match(flow.userPrompt, /Vorheriger Absatz \(nur zur Orientierung, nicht wiederholen\):\nAbsatz A\.\nAbsatz \(inhaltlich maßgeblich\):\nAbsatz B\./);
  assert.match(flow.userPrompt, /Bevorzugte Formulierungen[^\n]*\n- Daraufhin wurde …/);
  assert.match(flow.systemPrompt, /Erfinde keine Fundstellen/);
}
// The report distinguishes the documented examination from a securing step.
{
  const source = card('aus', { title: 'Sicherungsbericht' });
  const secondary = card('ver', { title: 'Vermerk' });
  const chat = card('chat', { title: 'Nachrichtenexport', cardDate: '2026-04-03', derivedFromId: 'aus', stepKind: 'chat' });
  const device = card('disk', { title: 'Abbild der Festplatte', cardDate: '2026-04-05', derivedFromId: 'chat',
    stepKind: 'datentraeger', cardNote: 'Im ausgewerteten Material wurden keine weiteren Nachrichten zum untersuchten Zeitraum festgestellt' });
  const project = { modules: [source, secondary, chat, device], canvas: { positions: {}, connections: [] } };
  let out = IR.buildOutline(project);
  const text = id => IR.proposeParagraph(out.byId.get(id), out);
  assert.equal(text('chat'), 'Ausgehend von „Sicherungsbericht“ wurde der Chatverlauf „Nachrichtenexport“ vom 03.04.2026 ausgewertet.');
  assert.match(text('disk'), /wurden am 05\.04\.2026 die Daten eines Datenträgers ausgewertet.*Im ausgewerteten Material wurden keine weiteren Nachrichten zum untersuchten Zeitraum festgestellt\.$/);
  const prior = IR.acceptedRecord(out.byId.get('chat'), 'Bereits übernommene Fassung.');
  assert.equal(IR.paragraphState(out.byId.get('chat'), prior).text, 'Bereits übernommene Fassung.');
  chat.values.arrowWording = 'gesichert';
  out = IR.buildOutline(project);
  assert.match(text('chat'), /wurde der Chatverlauf gesichert und ausgewertet/);
  source.values.cardDate = chat.values.cardDate;
  out = IR.buildOutline(project);
  assert.equal(text('chat'), 'Aus „Sicherungsbericht“ wurde der Chatverlauf gesichert und ausgewertet („Nachrichtenexport“ vom 03.04.2026).');
  source.values.cardDate = '';
  project.canvas.connections.push({ id: 'second', sourceId: 'ver', targetId: 'chat' });
  out = IR.buildOutline(project);
  assert.equal(text('chat'), 'Auf Grundlage von „Sicherungsbericht“ und „Vermerk“ wurde der Chatverlauf „Nachrichtenexport“ vom 03.04.2026 ausgewertet.');
  for (const prompt of [IR.smoothMessages(out.byId.get('chat'), out, text('chat')), IR.flowMessages(out.byId.get('chat'), out, text('chat'), 'Vorheriger Absatz.'), IR.resultsMessages(project, {}, out)]) {
    assert.match(prompt.systemPrompt, /Aussagen von Personen durch Quellenangabe und indirekte Rede/);
    assert.match(prompt.systemPrompt, /Negativbefund auf den dokumentierten Untersuchungsumfang/);
  }
}
// Several sources to one step: the common comparison follows all of them and
// names them; no source is told as a jump back ("führte zurück").
{
  const ad = card('ad', { title: 'Anzeige', cardDate: '2026-03-03' }, [file('fad', 'Anzeige.pdf', 'Anzeige')]);
  const pay = card('pay', { title: 'Zahlungsbeleg', cardDate: '2026-03-05' }, [file('fpay', 'Beleg.pdf', 'Beleg')]);
  const cmp = card('cmp', { title: 'Abgleich', cardDate: '2026-03-10', derivedFromId: 'ad', cardNote: 'Der Abgleich ergab dieselbe Kontonummer' }, [file('fcmp', 'Abgleich.pdf', 'Abgleich')]);
  // Two start cards.
  const twoStarts = { modules: [ad, pay, cmp], canvas: { positions: {}, connections: [{ id: 'k1', sourceId: 'pay', targetId: 'cmp' }] } };
  let out = IR.buildOutline(twoStarts);
  assert.deepEqual(plain(out.entries.map(entry => entry.card.id)), ['ad', 'pay', 'cmp'], 'both sources before their comparison');
  assert.deepEqual(plain(out.byId.get('cmp').predecessors.map(item => item.id)), ['ad', 'pay']);
  const text = IR.proposeParagraph(out.byId.get('cmp'), out);
  assert.match(text, /^Ausgehend von „Anzeige“ vom 03\.03\.2026 \(Anlage 1\) und „Zahlungsbeleg“ vom 05\.03\.2026 \(Anlage 2\) wurde „Abgleich“ vom 10\.03\.2026 \(Anlage 3\) ausgewertet\. Der Abgleich ergab dieselbe Kontonummer\.$/u, text);
  assert.ok(out.entries.every(entry => !IR.proposeParagraph(entry, out).includes('führte zurück')), 'no jump back');
  assert.deepEqual(plain(IR.checkParagraph(text, out.byId.get('cmp'), out)), []);
  // The second source reached from the first one, comparison dated before it.
  const pay2 = card('pay', { title: 'Zahlungsbeleg', cardDate: '2026-03-12', derivedFromId: 'ad' }, [file('fpay', 'Beleg.pdf', 'Beleg')]);
  out = IR.buildOutline({ modules: [ad, pay2, cmp], canvas: { positions: {}, connections: [{ id: 'k1', sourceId: 'pay', targetId: 'cmp' }] } });
  assert.deepEqual(plain(out.entries.map(entry => entry.card.id)), ['ad', 'pay', 'cmp'], 'waits for the later source as well');
  assert.equal(out.byId.get('pay').crossRefs.length, 0);

  // Paragraphs accepted under the earlier order (Anzeige, Abgleich, Zahlungsbeleg → "führte zurück"):
  // the two affected ones are marked as changed basis, the untouched one stays,
  // and stored numbers follow the new order.
  out = IR.buildOutline(twoStarts);
  const old = { attachments: [{ number: 1, cardId: 'ad' }, { number: 2, cardId: 'cmp' }, { number: 3, cardId: 'pay' }],
    entries: [{ number: '1', card: ad }, { number: '2', card: cmp }, { number: '3', card: pay }] };
  const oldEntry = (entryCard, predecessors, crossRefs) => Object.defineProperty({ card: entryCard, predecessors, crossRefs }, 'outline', { value: old });
  const stored = {
    ad: IR.acceptedRecord(oldEntry(ad, [], []), 'Ausgangspunkt war „Anzeige“ vom 03.03.2026 (Anlage 1).'),
    cmp: IR.acceptedRecord(oldEntry(cmp, [ad], []), 'Ausgehend von „Anzeige“ (Anlage 1) wurde „Abgleich“ (Anlage 2) ausgewertet.'),
    pay: IR.acceptedRecord(oldEntry(pay, [], [cmp]), 'Ausgangspunkt war „Zahlungsbeleg“ (Anlage 3). Dies führte zurück zu „Abgleich“ (vgl. Nr. 2).'),
  };
  const state = id => IR.paragraphState(out.byId.get(id), stored[id]);
  assert.equal(state('ad').status, 'accepted', 'an unaffected paragraph stays accepted');
  assert.equal(state('cmp').status, 'stale', 'the comparison now has two sources: new proposal');
  assert.equal(state('pay').status, 'stale', 'the jump back is gone: new proposal');
  // Old texts are kept and their numbers point to the same cards in the new order.
  assert.equal(state('pay').text, 'Ausgangspunkt war „Zahlungsbeleg“ (Anlage 2). Dies führte zurück zu „Abgleich“ (vgl. Nr. 3).');
  assert.equal(state('cmp').text, 'Ausgehend von „Anzeige“ (Anlage 1) wurde „Abgleich“ (Anlage 3) ausgewertet.');
  // The copied text holds only the current accepted paragraph; the two changed ones are counted as open.
  const copied = IR.plainText(twoStarts, { paragraphs: stored, results: '' });
  assert.match(copied, /Ausgangspunkt war „Anzeige“/u);
  assert.doesNotMatch(copied, /führte zurück/u);
  assert.equal(IR.pendingCount(twoStarts, { paragraphs: stored }), 2);
}

// A source whose arrow leads to a card told later (reached meanwhile over another
// source) is no jump back: chat → witness → comparison and chat → comparison.
{
  const chat = card('ch', { title: 'Chat', cardDate: '2026-04-12' });
  const witness = card('wi', { title: 'Vernehmung', cardDate: '2026-04-15', derivedFromId: 'ch' });
  const compare = card('co', { title: 'Abgleich', cardDate: '2026-04-16', derivedFromId: 'ch' });
  const out = IR.buildOutline({ modules: [chat, witness, compare], canvas: { positions: {}, connections: [{ id: 'w2', sourceId: 'wi', targetId: 'co' }] } });
  assert.deepEqual(plain(out.entries.map(entry => entry.card.id)), ['ch', 'wi', 'co']);
  assert.equal(out.byId.get('ch').crossRefs.length, 0, 'no "führte zurück" for a forward arrow');
  assert.doesNotMatch(IR.proposeParagraph(out.byId.get('ch'), out), /führte zurück/u);
  assert.deepEqual(plain(out.byId.get('co').predecessors.map(item => item.id)), ['ch', 'wi'], 'the comparison names both sources');
}

// A real cycle keeps its neutral cross reference.
{
  const a = card('a', { title: 'Hinweis', cardDate: '2026-04-01' });
  const b = card('b', { title: 'Vernehmung', cardDate: '2026-04-02', derivedFromId: 'a' });
  const c = card('c', { title: 'Nachtrag', cardDate: '2026-04-03', derivedFromId: 'b' });
  const out = IR.buildOutline({ modules: [a, b, c], canvas: { positions: {}, connections: [{ id: 'k', sourceId: 'c', targetId: 'b' }] } });
  assert.deepEqual(plain(out.entries.map(entry => entry.card.id)), ['a', 'b', 'c']);
  assert.match(IR.proposeParagraph(out.byId.get('c'), out), /Dies führte zurück zu „Vernehmung“ \(vgl\. Nr\. 2\)\./u);
}
// Ergebnisse and the copied text share one basis; a changed or partial basis is reported.
{
  const out = IR.buildOutline(project);
  const some = { paragraphs: acceptAll(project, ['a', 'b']), results: '' };
  const copiedLines = IR.plainText(project, some).split('\n');
  const source = IR.summarySource(project, some, out);
  assert.equal(source.total, 2);
  for (const line of source.paragraphs) assert.ok(copiedLines.includes(line) || copiedLines.includes(line.replace(/^\d+\. /u, '')), `in the copied text: ${line}`);
  assert.ok(!source.paragraphs.some(line => line.includes('Vernehmung Zeugin')), 'an open proposal is not part of the basis');
  const stored = { ...some, resultsBasis: plain(IR.resultsBasisRecord(source)) };
  assert.deepEqual(plain(IR.resultsStatus(project, stored, out)), { changed: false, partial: false, used: 2, total: 2, current: 2 });
  const more = { ...stored, paragraphs: acceptAll(project, ['a', 'b', 'd']), results: 'Mein Ergebnistext.' };
  assert.equal(IR.resultsStatus(project, more, out).changed, true, 'one more accepted paragraph changes the basis');
  assert.equal(more.results, 'Mein Ergebnistext.');
  const edited = plain(stored); edited.paragraphs.a.text += ' Ergänzt.';
  assert.equal(IR.resultsStatus(project, edited, out).changed, true, 'an edited paragraph changes the basis');
  const partial = { ...some, resultsBasis: { version: 1, fingerprint: source.fingerprint, used: 1, total: 2 } };
  assert.equal(IR.resultsStatus(project, partial, out).partial, true);
  assert.equal(IR.resultsStatus(project, { ...some, resultsBasis: plain(IR.resultsBasisRecord(source, true)) }, out).partial, false, 'checked by the officer');
  assert.equal(IR.resultsStatus(project, some, out), null, 'no basis stored: nothing claimed');
}
// The summary check uses only the text the model saw: a value that stands only
// on a card outside the copied Rechercheverlauf is not known.
{
  const out = IR.buildOutline(project);
  const onlyA = { paragraphs: acceptAll(project, ['a']) };
  // 1.200 € stands only on "Kontoumsätze", which is not accepted here.
  const codes = plain(IR.checkResults('Es wurden 1.200 € überwiesen (Anlage 1).', project, onlyA, out).map(issue => issue.code));
  assert.ok(codes.includes('number'), JSON.stringify(codes));
  // The same sentence passes once that paragraph is part of the output.
  const withB = { paragraphs: acceptAll(project, ['a', 'b']) };
  assert.deepEqual(plain(IR.checkResults('Es wurden 1.200 € überwiesen (Anlage 3).', project, withB, out).map(issue => issue.code)).filter(code => code !== 'novel'), []);
  // An unconnected card ("Foto ohne Bezug") never counts as a source of the summary.
  assert.ok(plain(IR.checkResults('Ein Foto ohne Bezug lag vor.', project, onlyA, out).map(issue => issue.code)).includes('novel'));
  // Partial processing: only the paragraphs the model was given count.
  const seenFirst = IR.summarySource(project, withB, out).paragraphs.slice(0, 1);
  assert.ok(plain(IR.checkResults('Es wurden 1.200 € überwiesen (Anlage 3).', project, withB, out, seenFirst).map(issue => issue.code)).includes('number'));
}
// A Fundstelle belongs to the paragraph the statement comes from (structure of
// the E-Bike example: the register result has no file, the bank enquiry has).
{
  const bank = card('bank', { title: 'Bankauskunft', cardDate: '2026-03-18', stepKind: 'auskunft', cardNote: 'Kontoinhaber des Kontos mit der Endung 4711 ist laut Bankauskunft Max Mustermann', persons: 'Max Mustermann' }, [file('fbank', 'Bankauskunft.png', 'Kontoinhaber Max Mustermann')]);
  const register = card('reg', { title: 'Vermerk Melderegister', derivedFromId: 'bank', stepKind: 'auskunft', arrowWording: 'ermittlung', cardNote: 'Die Abfrage zu Max Mustermann im Melderegister ergab die Anschrift Musterweg 5 in Musterstadt' });
  const ebike = { case: {}, modules: [bank, register], canvas: { positions: {}, connections: [] } };
  const out = IR.buildOutline(ebike), inv = { paragraphs: acceptAll(ebike) };
  const codes = text => plain(IR.checkResults(text, ebike, inv, out).map(issue => issue.code));
  // Wrong: the register result cited with the bank enquiry's attachment.
  assert.ok(codes('Die Abfrage im Melderegister ergab für Max Mustermann die Anschrift Musterweg 5 in Musterstadt (Anlage 1).').includes('source-mismatch'));
  // Right: each statement with its own source; the register note has no attachment.
  assert.ok(!codes('Laut Bankauskunft ist Max Mustermann Kontoinhaber des Kontos mit der Endung 4711 (Anlage 1). Die Abfrage im Melderegister ergab die Anschrift Musterweg 5 in Musterstadt.').includes('source-mismatch'));
  // A name shared by both paragraphs alone is no mismatch.
  assert.ok(!codes('Kontoinhaber ist Max Mustermann (Anlage 1).').includes('source-mismatch'));
}
// An attachment number without a card is named at its sentence, in a paragraph and in the results.
{
  const out = IR.buildOutline(project), entry = out.byId.get('b');
  const issues = plain(IR.checkParagraph('Ausgehend von „Anzeige“ (Anlage 1) wurde „Kontoumsätze“ (Anlage 3) ausgewertet. Siehe auch Anlage 99.', entry, out));
  assert.ok(issues.some(issue => issue.code === 'source' && /Anlage 99 gibt es in diesem Bericht nicht: „Siehe auch Anlage 99\.“/u.test(issue.message)), JSON.stringify(issues));
  assert.ok(!issues.some(issue => /Anlage [13] gibt es/u.test(issue.message)), 'existing numbers are fine');
  const results = plain(IR.checkResults('Die Geschädigte zeigte einen Betrug an (Anlage 99).', project, { paragraphs: acceptAll(project) }, out));
  assert.ok(results.some(issue => /Anlage 99 gibt es in diesem Bericht nicht/u.test(issue.message)), JSON.stringify(results));
}
// Quellenzuschreibung (E-Bike structure, counter-tests): the source of
// an attributed statement is kept in a rewritten paragraph and in the results.
{
  const complaint = card('ca', { title: 'Strafanzeige', cardDate: '2026-03-03', stepKind: 'anzeige', cardNote: 'Die Geschädigte zeigte an, ein E-Bike über eine Kleinanzeige bezahlt und nicht erhalten zu haben' }, [file('fca', 'Anzeige.txt', 'Anzeige')]);
  const witness = card('cw', { title: 'Vernehmung Zeugin', cardDate: '2026-03-20', derivedFromId: 'ca', stepKind: 'vernehmung', persons: 'Lena Beispiel',
    cardNote: 'Die Zeugin Lena Beispiel gab an, das Telefonat mitgehört zu haben; der Verkäufer habe sich als Max vorgestellt. Der Kontoauszug weist eine Überweisung an Max Mustermann aus' }, [file('fcw', 'Vernehmung.txt', 'Vernehmung')]);
  const ebike = { case: {}, modules: [complaint, witness], canvas: { positions: {}, connections: [] } };
  const out = IR.buildOutline(ebike);
  const check = (id, text) => plain(IR.checkParagraph(text, out.byId.get(id), out, { baseline: IR.proposeParagraph(out.byId.get(id), out) })).filter(issue => issue.code === 'attribution').map(issue => issue.message);
  // The complainant's statement becomes a fact: flagged.
  assert.match(check('ca', 'Ausgangspunkt war die Strafanzeige vom 03.03.2026 (Anlage 1). Die Geschädigte bezahlte ein E-Bike über eine Kleinanzeige und erhielt es nicht.').join(), /Angabe als Tatsache dargestellt/u);
  // Kept: unchanged draft, other usual form.
  assert.deepEqual(check('ca', IR.proposeParagraph(out.byId.get('ca'), out)), []);
  assert.deepEqual(check('ca', 'Ausgangspunkt war die Strafanzeige vom 03.03.2026 (Anlage 1). Nach Angaben der Geschädigten wurde ein E-Bike über eine Kleinanzeige bezahlt und nicht erhalten.'), []);
  const lead = 'Ausgehend von „Strafanzeige“ vom 03.03.2026 (Anlage 1) wurde Lena Beispiel am 20.03.2026 vernommen (Anlage 2).';
  // The witness statement as a fact, or with another source: flagged.
  assert.match(check('cw', `${lead} Die Zeugin hörte das Telefonat mit; der Verkäufer stellte sich als Max vor.`).join(), /Angabe als Tatsache dargestellt/u);
  assert.match(check('cw', `${lead} Laut Bankauskunft hörte die Zeugin das Telefonat mit; der Verkäufer stellte sich als Max vor.`).join(), /Andere Quelle genannt/u);
  // Usual forms: "zufolge", split into two sentences with a pronoun and reported speech.
  assert.deepEqual(check('cw', `${lead} Der Zeugin zufolge hörte sie das Telefonat mit; der Verkäufer habe sich als Max vorgestellt.`), []);
  assert.deepEqual(check('cw', `${lead} Sie gab an, das Telefonat mitgehört zu haben. Der Verkäufer habe sich dabei als Max vorgestellt.`), []);
  // Split, but the second sentence turns the statement into a fact: flagged.
  assert.match(check('cw', `${lead} Die Zeugin gab an, das Telefonat mitgehört zu haben. Der Verkäufer stellte sich dabei als Max vor.`).join(), /Angabe als Tatsache dargestellt: „Der Verkäufer stellte sich/u);
  // Mixed paragraph: what the statement of account documents may be said directly.
  assert.deepEqual(check('cw', `${lead} Die Zeugin gab an, das Telefonat mitgehört zu haben; der Verkäufer habe sich als Max vorgestellt. Eine Überweisung an Max Mustermann ist im Kontoauszug ausgewiesen.`), []);
  // Results: the witness' observation told as an event is flagged too.
  const inv = { paragraphs: acceptAll(ebike) };
  assert.ok(plain(IR.checkResults('Der Verkäufer stellte sich am Telefon als Max vor, wie die Zeugin mithörte (Anlage 2).', ebike, inv, out)).some(issue => issue.code === 'attribution'));
  assert.ok(!plain(IR.checkResults('Die Zeugin Lena Beispiel gab an, das Telefonat mitgehört zu haben; der Verkäufer habe sich als Max vorgestellt (Anlage 2).', ebike, inv, out)).some(issue => issue.code === 'attribution'));
}
// Synthetic attribution checks for an E-Bike transaction:
// correct model wordings pass, statements turned into facts are flagged.
{
  const card2 = (id, values, files = [file(`f${id}`, `${id}.txt`, id)]) => card(id, values, files);
  const anzeige2 = card2('an', { title: 'Strafanzeige', cardDate: '2025-11-04', stepKind: 'anzeige', persons: 'Erika Musterfrau', cardNote: 'Die Geschädigte zeigte an, ein E-Bike über eine Kleinanzeige bezahlt und nicht erhalten zu haben' });
  const chat2 = card2('ch', { title: 'Chatverlauf Kleinanzeigen', cardDate: '2025-10-28', derivedFromId: 'an', stepKind: 'chat', arrowWording: 'hinweis', cardNote: 'Der Verkäufer pedalwind_63 sagte am 28.10.2025 den Versand gegen Vorkasse zu' });
  const zeugin2 = card2('ze', { title: 'Vernehmung Zeugin', cardDate: '2025-11-07', derivedFromId: 'ch', persons: 'Lena Beispiel', stepKind: 'vernehmung', arrowWording: 'hinweis', cardNote: 'Die Zeugin Lena Beispiel gab an, das Telefonat mitgehört zu haben; der Verkäufer habe sich als Max vorgestellt' });
  const konto2 = card2('ko', { title: 'Kontoauszug der Geschädigten', derivedFromId: 'an', arrowWording: 'anschluss', cardNote: 'Überweisung von 1.476,35 Euro am 29.10.2025 an Max Mustermann, Konto mit der Endung 4711', persons: 'Max Mustermann' });
  const bank2 = card2('ba', { title: 'Bankauskunft', cardDate: '2025-11-12', derivedFromId: 'ko', stepKind: 'auskunft', arrowWording: 'anfrage', cardNote: 'Kontoinhaber des Kontos mit der Endung 4711 ist laut Bankauskunft Max Mustermann', persons: 'Max Mustermann' });
  const ebike = { case: {}, modules: [anzeige2, chat2, zeugin2, konto2, bank2], canvas: { positions: {}, connections: [{ id: 'q', sourceId: 'ch', targetId: 'ba' }] } };
  const out = IR.buildOutline(ebike);
  const check = (id, text) => plain(IR.checkParagraph(text, out.byId.get(id), out, { baseline: IR.proposeParagraph(out.byId.get(id), out) })).filter(issue => issue.code === 'attribution');
  // Gemma's wordings from the acceptance run keep the source: no hint.
  assert.deepEqual(check('an', 'Ausgangspunkt der Ermittlungen war die Strafanzeige vom 04.11.2025 (Anlage 1). Erika Musterfrau gab an, ein E-Bike im Rahmen einer Kleinanzeige bezahlt und dieses nicht erhalten zu haben.'), []);
  assert.deepEqual(check('ze', 'Im Rahmen der Ermittlungen wurde Lena Beispiel am 07.11.2025 vernommen (Anlage 3). Die Zeugin gab an, ein Telefongespräch mitverfolgt zu haben, bei dem sich der Verkäufer mit dem Namen Max vorgestellt habe.'), []);
  assert.deepEqual(check('ba', 'Auf Grundlage des „Chatverlaufs Kleinanzeigen“ (Anlage 2) und des „Kontoauszugs der Geschädigten“ (Anlage 4) wurde am 12.11.2025 eine Bankauskunft eingeholt (Anlage 5). Die Bankauskunft ergab, dass Max Mustermann Kontoinhaber des Kontos mit der Endung 4711 ist.'), []);
  // Counter-examples: statement as a fact, or the witness replaced by the bank.
  assert.equal(check('an', 'Die Geschädigte erhielt das bezahlte E-Bike nicht (Anlage 1).').length, 1);
  assert.equal(check('ze', 'Der Verkäufer stellte sich als Max vor (Anlage 3).').length, 1);
  assert.match(check('ze', 'Laut Bankauskunft hörte die Zeugin das Telefonat mit; der Verkäufer stellte sich als Max vor (Anlage 3).')[0]?.message || '', /Andere Quelle genannt/u);
  assert.deepEqual(check('ze', 'Die Zeugin gab an, der Verkäufer habe sich als Max vorgestellt (Anlage 3).'), []);
  // Mixed sources (witness and statement of account in one paragraph).
  const mixed = card2('mx', { title: 'Vernehmung Zeugin', cardDate: '2025-11-07', derivedFromId: 'mxa', stepKind: 'vernehmung', persons: 'Lena Beispiel',
    cardNote: 'Die Zeugin gab an, der Verkäufer habe den Zahlungseingang bestritten. Der Kontoauszug dokumentiert eine Überweisung von 1.476,35 Euro an Max Mustermann' });
  const mixedCase = { case: {}, modules: [card2('mxa', { title: 'Strafanzeige', stepKind: 'anzeige' }), mixed], canvas: { positions: {}, connections: [] } }, mixedOut = IR.buildOutline(mixedCase);
  const checkMixed = text => plain(IR.checkParagraph(text, mixedOut.byId.get('mx'), mixedOut, { baseline: IR.proposeParagraph(mixedOut.byId.get('mx'), mixedOut) })).filter(issue => issue.code === 'attribution');
  assert.deepEqual(checkMixed('Am 07.11.2025 wurde „Vernehmung Zeugin“ ausgewertet (Anlage 1). Bei der Befragung gab die Zeugin an, der Verkäufer habe den Zahlungseingang bestritten. Ein Kontoauszug dokumentierte eine Überweisung von 1.476,35 Euro an Max Mustermann.'), []);
  assert.equal(checkMixed('Der Verkäufer bestritt den Zahlungseingang (Anlage 1).').length, 1);
  assert.deepEqual(checkMixed('Laut der Zeugin bestritt der Verkäufer den Zahlungseingang (Anlage 1).'), []);
  // Results: the summary from the acceptance run tells the witness' observation as an event.
  const inv = { paragraphs: acceptAll(ebike) };
  const resultIssues = text => plain(IR.checkResults(text, ebike, inv, out)).filter(issue => issue.code === 'attribution').map(issue => issue.message);
  const anlage = id => out.attachments.find(item => item.cardId === id).number;
  assert.match(resultIssues(`Eine Zeugin hörte ein Telefonat, in dem sich der Verkäufer als Max vorstellte (Anlage ${anlage('ze')}).`).join(), /Angabe als Tatsache dargestellt/u);
  assert.deepEqual(resultIssues(`Die Geschädigte erstattete Anzeige wegen Nichtlieferung eines E-Bikes nach einer Kleinanzeige (Anlage ${anlage('an')}). Die Bankauskunft bestätigte Max Mustermann als Kontoinhaber des Kontos (Anlage ${anlage('ba')}).`), []);
}
// Native acceptance with Gemma 4 26B (synthetic evaluation case, 18.11.2026):
// correct results sentences must not be flagged, another party must be.
{
  const ch = card('ch', { title: 'Skype-Chat', cardDate: '2026-04-12', stepKind: 'chat', cardNote: 'Aus dem Chat geht nur hervor, dass der Teilnehmer Mustermann1 aus Hessen kommen soll' }, [file('fch', 'Chat.txt', 'Chat')]);
  const wi = card('wi', { title: 'Vernehmung Zeuge', cardDate: '2026-04-15', derivedFromId: 'ch', stepKind: 'vernehmung', persons: 'Jonas Beispiel', cardNote: 'Jonas Beispiel gab an, den Teilnehmer Mustermann1 nur aus dem Chat zu kennen' }, [file('fwi', 'Vernehmung.pdf', 'Vernehmung')]);
  const co = card('co', { title: 'Abgleich Teilnehmerdaten', cardDate: '2026-04-16', derivedFromId: 'ch', stepKind: 'auskunft', cardNote: 'Laut Auskunft des Anbieters ließ sich der Klarname des Teilnehmers Mustermann1 bislang nicht feststellen' }, [file('fco', 'Auskunft.pdf', 'Auskunft')]);
  const proj = { case: {}, modules: [ch, wi, co], canvas: { positions: {}, connections: [{ id: 'w2', sourceId: 'wi', targetId: 'co' }] } };
  const out = IR.buildOutline(proj), inv = { paragraphs: acceptAll(proj) };
  const anl = id => out.attachments.find(item => item.cardId === id).number;
  const attribution = text => plain(IR.checkResults(text, proj, inv, out)).filter(issue => issue.code === 'attribution').map(issue => issue.message);
  assert.deepEqual(attribution(`Der Zeuge gab in der „Vernehmung Zeuge“ (Anlage ${anl('wi')}) an, den Teilnehmer Mustermann1 nur aus dem Chat zu kennen. Laut „Abgleich Teilnehmerdaten“ (Anlage ${anl('co')}) ließ sich der Klarname des Teilnehmers Mustermann1 bislang nicht feststellen.`), []);
  assert.equal(attribution(`Der Verkäufer gab an, den Teilnehmer Mustermann1 nur aus dem Chat zu kennen (Anlage ${anl('wi')}).`).length, 1, 'another party is not the witness');
  assert.equal(attribution(`Der Klarname des Teilnehmers Mustermann1 ließ sich bislang nicht feststellen (Anlage ${anl('co')}).`).length, 1, 'the enquiry as a plain fact is flagged');
}

// Stress test structure (TEST-M3-KA-4401, synthetic): reported speech after the
// attribution belongs to the witness; long verbatim texts raise no false alarm.
{
  const wit = card('wt', { title: 'Angaben der Zeugin zum Telefonat', cardDate: '2026-11-17', stepKind: 'vernehmung', persons: 'Mira Testhain',
    cardNote: 'Die Zeugin Mira Testhain gab an, ein Telefonat mitgehört zu haben. Der Gesprächspartner habe sich als Fernwald vorgestellt. Eine Stimme könne sie keiner bestimmten Person zuordnen' }, [file('fwt', 'Zeugin.docx', 'Zeugin')]);
  const chat = card('ct', { title: 'Chat zur Kaufabrede', cardDate: '2026-11-14', stepKind: 'chat',
    cardNote: 'Im Chat schrieb das Profil fernwald77, ein Versand sei nach Zahlung möglich. Die als Versandnachweis bezeichnete Zeichenfolge lautete TEST-VS-04401' }, [file('fct', 'Chat.txt', 'Chat')]);
  const proj = { case: {}, modules: [chat, Object.assign(wit, { values: { ...wit.values, derivedFromId: 'ct' } })], canvas: { positions: {}, connections: [] } };
  const out = IR.buildOutline(proj), inv = { paragraphs: acceptAll(proj) };
  const results = text => plain(IR.checkResults(text, proj, inv, out)).filter(issue => issue.code === 'attribution').map(issue => issue.message);
  // Unchanged drafts and the verbatim paragraphs: no hint.
  for (const entry of out.entries) { const draft = IR.proposeParagraph(entry, out); assert.deepEqual(plain(IR.checkParagraph(draft, entry, out, { baseline: draft })).filter(issue => issue.code === 'attribution'), [], entry.card.id); }
  assert.deepEqual(results(IR.summarySource(proj, inv, out).paragraphs.map(line => line.replace(/^\d+\. /u, '')).join(' ')), []);
  // The self-introduction told as an event, or with another source: flagged.
  assert.match(results('Ein Mann stellte sich am Telefon als Fernwald vor.').join(), /Angabe als Tatsache dargestellt/u);
  assert.match(results('Laut Bankauskunft stellte sich der Anrufer als Fernwald vor.').join(), /Andere Quelle genannt/u);
  assert.deepEqual(results('Die Zeugin gab an, der Gesprächspartner habe sich als Fernwald vorgestellt.'), []);
}

// Sentence starts for the note: by kind of step, with the first person; optional only.
{
  assert.deepEqual(plain(IR.noteStarters(card('v', { stepKind: 'vernehmung', persons: 'Lena Beispiel, Max M.' }))), ['Lena Beispiel gab an, ', 'Die Zeugin gab an, ', 'Der Zeuge gab an, ']);
  assert.deepEqual(plain(IR.noteStarters(card('v', { stepKind: 'vernehmung' }))), ['Die Zeugin gab an, ', 'Der Zeuge gab an, ']);
  assert.deepEqual(plain(IR.noteStarters(card('k', { title: 'Kontoauszug der Geschädigten' }))), ['Laut „Kontoauszug der Geschädigten“ ']);
  assert.deepEqual(plain(IR.noteStarters(card('a', { stepKind: 'auskunft' }))), ['Laut Auskunft ', 'Die Auskunft ergab, dass ']);
  const examinationStarts = plain(IR.noteStarters(card('a', { stepKind: 'datentraeger' })));
  assert.deepEqual(examinationStarts, ['Die Auswertung ergab, dass ', 'Bei der Auswertung wurden ', 'Im ausgewerteten Material wurden keine ', 'Anhand der vorliegenden Daten ließ sich nicht feststellen, ob ']);
  // Every source-attributing start is recognised by the check.
  const sourceStarts = ['vernehmung', 'anzeige', 'auskunft', 'chat', 'vermerk']
    .flatMap(kind => IR.noteStarters(card('x', { stepKind: kind, persons: 'Lena Beispiel', title: 'Unterlage' })))
    .concat(examinationStarts[0]);
  for (const start of sourceStarts) {
    const draft = `${start}der Verkäufer habe die Ware nicht versandt und den Kontakt abgebrochen.`;
    const entry = { card: card('x', {}), predecessors: [], crossRefs: [], number: '1' };
    assert.equal(plain(IR.checkParagraph('Der Verkäufer versandte die Ware nicht und brach den Kontakt ab.', entry, { entries: [], attachments: [] }, { baseline: draft })).filter(issue => issue.code === 'attribution').length, 1, start);
  }
}
// Vorbehalte (Härtetest Süßwarenverpackungen): a summary that drops "SW-C
// wurde nicht untersucht" or the open assignment reads firmer than the record.
{
  const doc = (id, title, date, from, note, number) => card(id, { title, cardDate: date, derivedFromId: from, cardNote: note, attachmentNumber: number }, [file(`f${id}`, `${title}.pdf`, note)]);
  const cards = [
    doc('e1', 'Eingangsvermerk', '2026-11-12', '', 'Ein Hinweis auf eine Übergabe dreier Beutel ging ein. Der Hinweis benannte keine sicher identifizierte Person.', 1),
    doc('a4', 'Asservatenprotokoll', '2026-11-13', 'e1', 'Das Protokoll führt je einen Beutel mit den Probenkennungen SW-A, SW-B und SW-C.', 2),
    doc('f5', 'Fotodokumentation', '2026-11-13', 'a4', 'Das Bildmaterial erlaubt keine Feststellung über den Inhalt.', 3),
    doc('l7', 'Laborbefund', '2026-11-16', 'a4', 'In Probe SW-A wurde ein kontrollierter Wirkstoff nachgewiesen. In Probe SW-B wurde keiner der geprüften Zielstoffe nachgewiesen. Probe SW-C wurde nicht untersucht.', 4),
    doc('v9', 'Auswertevermerk', '2026-11-18', 'l7', 'Eine Zuordnung der abgebildeten Verpackung zu SW-A blieb offen.', 5),
  ];
  const sweets = { case: { caseNumber: 'QA-SW' }, modules: cards, canvas: { positions: {}, connections: [] } };
  const sweetsOutline = IR.buildOutline(sweets);
  const num = id => sweetsOutline.attachments.find(item => item.cardId === id).number;
  const seen = sweetsOutline.entries.map(entry => `${entry.number}. ${IR.proposeParagraph(entry, sweetsOutline)}`);
  const seenIds = sweetsOutline.entries.map(entry => entry.card.id);
  const reservations = text => plain(IR.checkResults(text, sweets, {}, sweetsOutline, seen, seenIds)).filter(issue => issue.code === 'missing-reservation').map(issue => issue.message);
  const paragraphOf = id => sweetsOutline.byId.get(id).number;
  const like = `Der Hinweis (Anlage ${num('e1')}) betraf die Übergabe dreier Beutel. Laut Asservatenprotokoll (Anlage ${num('a4')}) und Fotodokumentation (Anlage ${num('f5')}) wurden Beutel mit SW-A, SW-B und SW-C gesichert. Der Laborbefund (Anlage ${num('l7')}) wies in Probe SW-A einen kontrollierten Wirkstoff nach, während in Probe SW-B keiner der geprüften Zielstoffe nachgewiesen wurde.`;
  const missing = reservations(like);
  // Core reservations first, each quoted from its source with the paragraph number.
  assert.equal(missing[0], `Vorbehalt fehlt im Vorschlag (Absatz ${paragraphOf('l7')}): „Probe SW-C wurde nicht untersucht.“`);
  assert.equal(missing[1], `Vorbehalt fehlt im Vorschlag (Absatz ${paragraphOf('v9')}): „Eine Zuordnung der abgebildeten Verpackung zu SW-A blieb offen.“`);
  // Plain negations count where the summary cites that paragraph's attachment.
  assert.ok(missing.some(message => message.includes('erlaubt keine Feststellung über den Inhalt')));
  assert.ok(missing.some(message => message.includes('keine sicher identifizierte Person')));
  // SW-B is kept: "keiner" stands in the SW-B clause; SW-A "nachgewiesen" does not keep the open SW-A assignment.
  assert.ok(!missing.some(message => message.includes('SW-B')));
  assert.equal(IR.aiStatus(IR.checkResults(like, sweets, {}, sweetsOutline, seen, seenIds)), 'KI-Vorschlag unvollständig');
  const complete = `${like} Probe SW-C wurde nicht untersucht (Anlage ${num('l7')}). Die Fotodokumentation erlaubt keine Feststellung über den Inhalt. Der Hinweis benannte keine sicher identifizierte Person. Welche Probe der abgebildete Beutel war, blieb offen.`;
  assert.deepEqual(reservations(complete), []);
  assert.equal(IR.aiStatus(IR.checkResults(complete, sweets, {}, sweetsOutline, seen, seenIds).filter(issue => issue.code === 'missing-reservation')), 'Neuer KI-Vorschlag zur Prüfung');
  // Without citing Anlage 3 the summary may leave out the photo's plain negation.
  assert.ok(!reservations(like.replace(` und Fotodokumentation (Anlage ${num('f5')})`, '')).some(message => message.includes('erlaubt keine Feststellung')));

  // Regression: swapped findings of SW-B and SW-C are no kept reservations.
  const lab = 'In Probe SW-A wurde ein Wirkstoff nachgewiesen. In Probe SW-B wurde keiner der geprüften Zielstoffe nachgewiesen. Probe SW-C wurde nicht untersucht.';
  const swapped = plain(IR.reservationIssues('In SW-C wurde keiner der geprüften Zielstoffe nachgewiesen. Probe SW-B wurde nicht untersucht und war nicht Teil des Prüfauftrags.', [{ text: lab, all: true }])).map(issue => issue.message);
  assert.deepEqual(swapped, ['Vorbehalt zu SW-B anders wiedergegeben – bitte mit dem Verlauf abgleichen: „In Probe SW-B wurde keiner der geprüften Zielstoffe nachgewiesen.“',
    'Vorbehalt zu SW-C anders wiedergegeben – bitte mit dem Verlauf abgleichen: „Probe SW-C wurde nicht untersucht.“']);
  assert.deepEqual(plain(IR.reservationIssues('In Probe SW-B wurde kein Zielstoff nachgewiesen. Probe SW-C wurde nicht untersucht.', [{ text: lab, all: true }])), [], 'shorter wording, same finding');
  // "offenblieb" in one word is an open point; the paraphrase keeps it.
  assert.deepEqual(reservations(`${complete.replace('Welche Probe der abgebildete Beutel war, blieb offen.', '')} Der Vermerk hält fest, dass eine Zuordnung der abgebildeten Verpackung zu SW-A offenblieb.`), []);

  // One paragraph rewritten by the model keeps every reservation of its draft.
  const draft = 'Im Befund wurde in Probe SW-A ein Wirkstoff nachgewiesen. In Probe SW-B wurde keiner der Zielstoffe nachgewiesen. Probe SW-C wurde nicht untersucht.';
  assert.deepEqual(plain(IR.reservationIssues('Im Befund wurde in Probe SW-A ein Wirkstoff nachgewiesen, in Probe SW-B keiner der Zielstoffe, während Probe SW-C nicht untersucht wurde.', [{ text: draft, all: true }])), []);
  assert.equal(IR.reservationIssues('Im Befund wurde in Probe SW-A ein Wirkstoff nachgewiesen, in Probe SW-B keiner der Zielstoffe.', [{ text: draft, all: true }]).length, 1);
  // "Sie gehörte nicht …" continues the sentence before it (same identifier).
  assert.deepEqual(plain(IR.reservationIssues('SW-C gehörte nicht zum Prüfauftrag.', [{ text: 'Probe SW-C blieb in Verwahrung. Sie gehörte nicht zum Prüfauftrag.', all: true }])), []);
  // Hedges and limits count on their own; "nicht nur" is no reservation.
  assert.equal(IR.reservationIssues('Die Person war vor Ort.', [{ text: 'Die Person könnte vor Ort gewesen sein.', all: true }]).length, 1);
  assert.equal(IR.reservationIssues('Belegt ist damit das Bestehen des Kontos.', [{ text: 'Belegt ist damit nur das Bestehen des Kontos.', all: true }]).length, 1);
  assert.deepEqual(plain(IR.reservationIssues('Er kaufte Brot und Milch.', [{ text: 'Er kaufte nicht nur Brot.', all: true }])), []);
  // A model rewrite of one paragraph is checked against its draft through checkParagraph.
  const entry = { card: card('x', {}), predecessors: [], crossRefs: [], number: '1' };
  assert.equal(plain(IR.checkParagraph('Die Person war vor Ort.', entry, { entries: [], attachments: [] }, { baseline: 'Die Person könnte vor Ort gewesen sein.' })).filter(issue => issue.code === 'missing-reservation').length, 1);
}
{
  const source = card('source', { title: 'Synthetische Quelle' }, [file('pdf', 'Beleg.pdf', '')]);
  const target = card('target', { title: 'Zweiter Schritt', derivedFromId: 'source' });
  const linked = { modules: [source, target], canvas: { positions: { source: { x: 0, y: 0 }, target: { x: 300, y: 0 } } } };
  const report = IR.buildOutline(linked);
  const page = { paragraphId: 'source', sourceId: 'source', assetId: 'pdf', page: 37, sha256: 'a'.repeat(64), crop: [1200, 2000, 5000, 5500] };
  const records = { paragraphs: {
    source: IR.acceptedRecord(report.byId.get('source'), 'Der Beleg wurde ausgewertet.'),
  }, evidence: [page, { ...page, paragraphId: 'target' }, { ...page, paragraphId: 'target', page: 5 }] };
  assert.equal(IR.validEvidence(records.evidence), true);
  assert.equal(IR.validEvidence([{ ...page, crop: [8000, 0, 5000, 5000] }]), false);
  assert.equal(IR.validEvidence([{ ...page, page: 0 }]), false);
  assert.deepEqual(plain(IR.evidencePages('2, 35–37, 36', 41)), [2, 35, 36, 37]);
  assert.throws(() => IR.evidencePages('37–42', 41), /PDF-Seiten/);
  assert.throws(() => IR.evidencePages('1–101', 200), /Höchstens/);
  const pending = IR.evidencePlan(report, records, IR.outputParagraphs(linked, records, report));
  assert.deepEqual(pending.entries.map(item => item.number).join(','), '1a');
  records.paragraphs.target = IR.acceptedRecord(report.byId.get('target'), 'Die Zuordnung wurde festgehalten.');
  const all = IR.evidencePlan(report, records, IR.outputParagraphs(linked, records, report));
  assert.equal(all.entries.length, 2);
  assert.equal(all.byParagraph.get('target')[0], all.entries[0]);
  assert.match(IR.plainText(linked, records), /Die Zuordnung wurde festgehalten\.\nSiehe Anlage 1a \(Originalseite 37\), Anlage 1b \(Originalseite 5\)/u);
  const preceding = card('new', { title: 'Erster Schritt' }, [file('another', 'Weitere Quelle.pdf', '')]);
  source.values.derivedFromId = 'new';
  linked.modules.push(preceding);
  const reordered = IR.buildOutline(linked);
  assert.equal(IR.evidencePlan(reordered, records, [{ id:'source', number:'2' }]).entries[0].number, '2a');
  source.attachments[0].includeInReport = false;
  assert.deepEqual(plain(IR.evidencePlan(reordered, records, [{ id:'source', number:'2' }]).missing), ['2']);
}

// "Nur im Canvas": a card left out is not told, not numbered and not listed;
// an arrow through it leads straight to the next card.
{
  const start = card('s', { title: 'Anzeige', cardDate: '2026-01-02' }, [file('fs', 'Anzeige.pdf', 'Anzeige')]);
  const middle = card('m', { title: 'Zwischenschritt', derivedFromId: 's', reportExcluded: true }, [file('fm', 'Notiz.pdf', 'Notiz')]);
  const end = card('z', { title: 'Auswertung', derivedFromId: 'm' }, [file('fz', 'Auswertung.pdf', 'Auswertung')]);
  const alone = card('o', { title: 'Lose Notiz', reportExcluded: true });
  const bridged = { case: {}, modules: [start, middle, end, alone], canvas: { positions: { s: { x: 0, y: 0 }, m: { x: 300, y: 0 }, z: { x: 600, y: 0 }, o: { x: 0, y: 300 } }, connections: [] } };
  const report = IR.buildOutline(bridged);
  assert.deepEqual(plain(report.entries.map(entry => entry.card.id)), ['s', 'z']);
  assert.deepEqual(plain(report.byId.get('z').predecessors.map(item => item.id)), ['s'], 'the arrow through the left-out card is bridged');
  assert.deepEqual(plain(report.excluded.map(item => item.id)), ['o', 'm'], 'in canvas order');
  assert.deepEqual(plain(report.unconnected), [], 'a left-out card is no open point');
  assert.deepEqual(plain(report.attachments.map(item => [item.number, item.cardId])), [[1, 's'], [2, 'z']]);
  assert.match(IR.proposeParagraph(report.byId.get('z'), report), /^Ausgehend von „Anzeige“ vom 02\.01\.2026 \(Anlage 1\)/u);
  assert.doesNotMatch(IR.plainText(bridged, {}, { includeOpen: true }), /Zwischenschritt|Notiz\.pdf/u);
  assert.equal(IR.isExcluded(middle), true);
  delete middle.values.reportExcluded;
  assert.deepEqual(plain(IR.buildOutline(bridged).entries.map(entry => entry.card.id)), ['s', 'm', 'z'], 'taken back in, the card is told again');
}

// Own "Art des Schritts" / "Pfeil hierher" entries: the report words them neutrally.
{
  const make = (stepKind, arrowWording) => {
    const first = card('p', { title: 'Anzeige', cardDate: '2026-01-02', stepKind: 'anzeige' });
    const next = card('q', { title: 'Wohnung Nord', derivedFromId: 'p', stepKind, arrowWording, cardNote: 'Die Wohnung war leer' });
    const owner = { case: {}, modules: [first, next], canvas: { positions: { p: { x: 0, y: 0 }, q: { x: 300, y: 0 } }, connections: [] } };
    const report = IR.buildOutline(owner);
    return { text: IR.proposeParagraph(report.byId.get('q'), report), print: IR.fingerprint(report.byId.get('q')) };
  };
  const own = make('eigen:abc', 'eigen:def'), neutral = make('', '');
  assert.equal(own.text, neutral.text);
  assert.equal(own.text, 'Ausgehend von „Anzeige“ vom 02.01.2026 wurde „Wohnung Nord“ ausgewertet. Die Wohnung war leer.');
  assert.doesNotMatch(own.text, /eigen:/u);
  assert.equal(own.print, make('eigen:other', 'eigen:else').print, 'renaming an own entry does not touch the report');
}

// Further blocks in one card (several flats of one person): told in order in the same paragraph.
{
  const start = card('s', { title: 'Anzeige', cardDate: '2026-01-02' });
  const flats = card('w', { title: 'Wohnung Nord', derivedFromId: 's', cardNote: 'Die Wohnung war leer', blocks: [
    { id: 'b1', title: 'Wohnung Süd', stepKind: 'sicherstellung', cardDate: '2026-01-05', cardNote: 'Ein Laptop wurde sichergestellt', persons: 'Max M.' },
    { id: 'b2', title: '', stepKind: '', cardNote: '', cardDate: '', persons: '' },
    { id: 'b3', title: 'Garage', stepKind: 'eigen:x', cardNote: '', cardDate: '', persons: '' },
  ] });
  const owner = { case: {}, modules: [start, flats], canvas: { positions: { s: { x: 0, y: 0 }, w: { x: 300, y: 0 } }, connections: [] } };
  const report = IR.buildOutline(owner);
  const entry = report.byId.get('w');
  const text = IR.proposeParagraph(entry, report);
  assert.equal(text, 'Ausgehend von „Anzeige“ vom 02.01.2026 wurde „Wohnung Nord“ ausgewertet. Die Wohnung war leer. Zudem wurde am 05.01.2026 eine Sicherstellung vorgenommen („Wohnung Süd“). Ein Laptop wurde sichergestellt. Hierzu wurde Max M. namentlich vermerkt. Zudem wurde „Garage“ ausgewertet.');
  assert.deepEqual(plain(IR.checkParagraph(text, entry, report)), [], 'block dates, names and notes are sources of the paragraph');
  assert.equal(IR.cardBlocks(flats).length, 2, 'empty blocks are left out');
  const before = IR.fingerprint(entry);
  flats.values.blocks[0].cardNote = 'Zwei Laptops wurden sichergestellt';
  assert.notEqual(IR.fingerprint(IR.buildOutline(owner).byId.get('w')), before, 'a changed block makes an accepted paragraph stale');
  const plainCard = card('n', { title: 'Ohne Blöcke', derivedFromId: 's' });
  const withEmpty = card('n', { title: 'Ohne Blöcke', derivedFromId: 's', blocks: [{ id: 'x', title: '', cardNote: '' }] });
  const print = item => IR.fingerprint(IR.buildOutline({ case: {}, modules: [start, item], canvas: { positions: {}, connections: [] } }).byId.get('n'));
  assert.equal(print(withEmpty), print(plainCard), 'cards without filled blocks keep their earlier fingerprint');
  assert.match(IR.smoothMessages(entry, report, text).userPrompt, /Weiterer Block: Wohnung Süd · 05\.01\.2026 · Personen: Max M\./u);
}

// Two cards A → B, A kept "Nur im Canvas": B stays told as a starting point (review finding).
{
  const a = card('a2', { title: 'Hinweis', reportExcluded: true });
  const b = card('b2', { title: 'Auswertung', derivedFromId: 'a2', cardNote: 'Nichts gefunden' });
  const pair = { case: {}, modules: [a, b], canvas: { positions: {}, connections: [] } };
  const report = IR.buildOutline(pair);
  assert.deepEqual(plain(report.entries.map(entry => entry.card.id)), ['b2']);
  assert.deepEqual(plain(report.unconnected), []);
  assert.equal(IR.proposeParagraph(report.byId.get('b2'), report), 'Ausgangspunkt war „Auswertung“. Nichts gefunden.');
}

// An arrow to a whole group: one paragraph with a list; arrows out of a member count for the group.
{
  const source = card('k', { title: 'Kontoauszug', cardDate: '2026-03-01' }, [file('fk', 'Konto.pdf', 'Konto')]);
  const bankB = card('bb', { title: 'Bank B', cardDate: '2026-03-12', cardNote: 'Kein Konto', persons: 'Max M.' }, [file('fbb', 'B.pdf', 'B')]);
  const bankA = card('ba', { title: 'Bank A', cardDate: '2026-03-10', cardNote: 'Konto 4711 von Max M.', derivedFromId: 'k' }, [file('fba', 'A.pdf', 'A')]);
  const bankC = card('bc', { title: 'Bank C', blocks: [{ id: 'x', title: 'Filiale Süd', cardNote: 'Geschlossen', cardDate: '', persons: '', stepKind: '' }] });
  const follow = card('f', { title: 'Vernehmung', derivedFromId: 'ba', stepKind: 'vernehmung', persons: 'Max M.' });
  const loose = card('l', { title: 'Lose' });
  const banks = { case: {}, modules: [source, bankB, bankA, bankC, follow, loose],
    canvas: { positions: { k: { x: 0, y: 0 }, ba: { x: 400, y: 0 }, bb: { x: 700, y: 0 }, bc: { x: 1000, y: 0 }, f: { x: 1400, y: 0 }, l: { x: 0, y: 900 } }, connections: [],
      groups: [{ id: 'g', title: 'Bankabfragen', x: 380, y: -40, width: 900, height: 300, members: ['ba', 'bb', 'bc'] }], groupArrows: [{ id: 'ga', sourceId: 'k', groupId: 'g' }] } };
  const report = IR.buildOutline(banks);
  assert.deepEqual(plain(report.entries.map(entry => [entry.number, entry.card.id])), [['1', 'k'], ['2', 'g'], ['3', 'f']]);
  assert.deepEqual(plain(report.attachments.map(item => [item.number, item.cardId])), [[1, 'k'], [2, 'ba'], [3, 'bb']]);
  const text = IR.proposeParagraph(report.byId.get('g'), report);
  assert.equal(text, [
    'Ausgehend von „Kontoauszug“ vom 01.03.2026 (Anlage 1) wurden folgende Schritte durchgeführt („Bankabfragen“):',
    '– „Bank A“ vom 10.03.2026 (Anlage 2): Konto 4711 von Max M.',
    '– „Bank B“ vom 12.03.2026 (Anlage 3): Kein Konto. Personen: Max M.',
    '– „Bank C“: „Filiale Süd“: Geschlossen.',
  ].join('\n'));
  assert.deepEqual(plain(IR.checkParagraph(text, report.byId.get('g'), report)), [], 'member dates, numbers and notes are sources');
  assert.match(IR.proposeParagraph(report.byId.get('f'), report), /^Ausgehend von „Bankabfragen“ wurde Max M\. vernommen/u, 'a card after a member follows the group');
  assert.deepEqual(plain(report.unconnected.map(item => item.id)), ['l']);
  assert.match(IR.plainText(banks, {}, { includeOpen: true }), /\n– „Bank A“ vom 10\.03\.2026 \(Anlage 2\)/u);
  const before = IR.fingerprint(report.byId.get('g'));
  bankB.values.cardNote = 'Ein Konto';
  assert.notEqual(IR.fingerprint(IR.buildOutline(banks).byId.get('g')), before, 'a changed member makes the group paragraph stale');
  // A member kept "Nur im Canvas" leaves the list; without the group arrow the cards are told one by one again.
  bankB.values.reportExcluded = true;
  assert.doesNotMatch(IR.proposeParagraph(IR.buildOutline(banks).byId.get('g'), IR.buildOutline(banks)), /Bank B/u);
  banks.canvas.groupArrows = [];
  assert.deepEqual(plain(IR.buildOutline(banks).entries.map(entry => entry.card.id)), ['k', 'ba', 'f']);
}

console.log('Investigation report: two-part outline, proposals, rule check, staleness, hints, attachment list, copy text, passages, key data, summary prompt and bound, several sources before their common step, cycles, results from the copied basis, summary checked against the text the model saw, Fundstelle bound to its paragraph, unknown attachment numbers, source attribution kept, note sentence starts, reservations kept in summary and rewrite, cards left out and bridged, own step and arrow entries worded neutrally, further blocks in one card, a lone successor of a left-out card, arrows to a group: ok');

// A new draft may shorten repeated references but must preserve a source's
// identity, the current step date, the reservation and explicit arrow wording.
{
  const a = card('first', { title: 'Auskunft', cardDate: '2026-04-10' });
  const b = card('second', { title: 'Auskunft', cardDate: '2026-04-11' });
  const c = card('check', { title: 'Abgleich', stepKind: 'vermerk', derivedFromId: a.id,
    cardDate: '2026-04-12', cardNote: 'Eine Zuordnung war nicht möglich.' });
  const outline = IR.buildOutline({ modules: [a,b,c], canvas: { positions: {}, connections: [{sourceId:b.id,targetId:c.id}] } });
  const entry = outline.byId.get(c.id);
  const draft = IR.proposeParagraph(entry, outline);
  assert.match(draft, /^Der Vermerk „Abgleich“ vom 12.04.2026 bezieht sich auf „Auskunft“ vom 10.04.2026 und „Auskunft“ vom 11.04.2026[.] Eine Zuordnung war nicht möglich[.]$/u);
  assert.equal(IR.checkParagraph(draft, entry, outline).length, 0);
  c.values.arrowWording = 'abgleich';
  assert.match(IR.proposeParagraph(entry, outline), /^Zum Abgleich mit/u);
}

// Manual paragraph order changes numbering, never the meaning of the arrows.
{
  const owner = plain(project);
  const old = IR.buildOutline(owner);
  const paragraphs = Object.fromEntries(old.entries.map(entry => [entry.card.id,
    IR.acceptedRecord(entry, 'Schritt ' + entry.card.id + ' – Anlage 1, vgl. Nr. 1')]));
  owner.investigation = { paragraphs, paragraphOrder:['gone','c','b','d','a'] };
  const moved = IR.buildOutline(owner);
  assert.deepEqual(plain(moved.entries.map(e=>e.card.id)), ['c','b','d','a']);
  assert.deepEqual(plain(moved.byId.get('b').predecessors.map(c=>c.id)), ['a']);
  assert.equal(moved.startCardId,'a');
  assert.equal(moved.attachments[2].cardId, 'a');
  const output = IR.outputParagraphs(owner,owner.investigation,moved);
  assert.equal(output.length,4);
  assert.match(output[0].line,/Schritt c – Anlage 3, vgl\. Nr\. 4/);
  assert.equal(IR.buildOutline(owner).entries.length,4);
}
