// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { readFileSync } from 'node:fs';
import { expect } from './workspace-test-fixture.mjs';

// An invented documentation case: complaint, chat, account statement, bank
// information, witness statement and a register note, with a second source
// leading to the bank step and one paragraph already accepted. All persons,
// accounts and files are fictitious.
const files = {
  pdf: readFileSync(new URL('./fixtures/qa.pdf', import.meta.url)).toString('base64'),
  xlsx: readFileSync(new URL('./fixtures/zahlungsabgleich.xlsx', import.meta.url)).toString('base64'),
  png: readFileSync(new URL('../../assets/qa.png', import.meta.url)).toString('base64'),
};

export async function openSyntheticDocumentation(page) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  await page.evaluate(async files => {
    const createDocCard = window.eval('createDocCard'), createAttachment = window.eval('createAttachment');
    const readAsDataUrl = window.eval('readAsDataUrl'), hashFile = window.eval('hashFile');
    const lastModified = Date.UTC(2026, 2, 21);
    const text = (name, content) => new File([content], name, { type: name.endsWith('.csv') ? 'text/csv' : 'text/plain', lastModified });
    const binary = (name, type, base64) => new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], name, { type, lastModified });
    const card = async (key, values, file) => {
      const module = createDocCard(values);
      module.id = `syn-dok-${key}`;
      if (file?.type.startsWith('image/')) {
        const [dataUrl, sha256] = await Promise.all([readAsDataUrl(file), hashFile(file)]);
        module.images.push({ id: `syn-dok-${key}-bild`, name: file.name, caption: '', dataUrl, addedAt: '2026-03-21T10:00:00.000Z', type: file.type, size: file.size, lastModified, sha256 });
      } else if (file) module.attachments.push(await createAttachment(file));
      return module;
    };
    const cards = [
      await card('anzeige', { title: 'Anzeige', cardDate: '2026-03-03', stepKind: 'anzeige', persons: 'Petra Prüffall',
        cardNote: 'Die Anzeigende gab an, ein Fahrrad über eine Kleinanzeige bezahlt und nicht erhalten zu haben' },
        text('Anzeige_2026-03-03.txt', 'Anzeige vom 03.03.2026 (synthetisch)\nAnzeigende: Petra Prüffall\nDie Anzeigende gab an, am 01.03.2026 für ein Fahrrad 850,00 Euro überwiesen zu haben.')),
      await card('chat', { title: 'Chatverlauf Kleinanzeigen', cardDate: '2026-02-28', derivedFromId: 'syn-dok-anzeige', stepKind: 'chat', arrowWording: 'hinweis',
        cardNote: 'Der Verkäufer kranich_qa sagte am 28.02.2026 den Versand gegen Vorkasse zu' },
        text('Chatverlauf.txt', 'Chatverlauf (synthetisch)\n28.02.2026 14:12 kranich_qa: Das Fahrrad ist noch da, Preis 850 Euro.\n28.02.2026 14:31 kranich_qa: Nur Versand gegen Vorkasse, Konto endet auf 0815.')),
      await card('konto', { title: 'Kontoauszug der Anzeigenden', derivedFromId: 'syn-dok-anzeige', arrowWording: 'anschluss',
        cardNote: 'Überweisung von 850,00 Euro am 01.03.2026 an Jonas Testlauf, Konto mit der Endung 0815', persons: 'Jonas Testlauf' },
        text('Kontoauszug_Maerz_2026.csv', 'Buchungstag;Empfänger;Verwendungszweck;Betrag\n01.03.2026;Jonas Testlauf;Fahrrad Kleinanzeige;-850,00 EUR')),
      await card('bank', { title: 'Bankauskunft', cardDate: '2026-03-18', derivedFromId: 'syn-dok-konto', stepKind: 'auskunft', arrowWording: 'anfrage',
        cardNote: 'Kontoinhaber des Kontos mit der Endung 0815 ist laut Bankauskunft Jonas Testlauf', persons: 'Jonas Testlauf' },
        binary('Bankauskunft_Scan.png', 'image/png', files.png)),
      await card('zeugin', { title: 'Vernehmung Zeugin', cardDate: '2026-03-20', derivedFromId: 'syn-dok-chat', persons: 'Mira Musterfeld', stepKind: 'vernehmung', arrowWording: 'hinweis',
        cardNote: 'Die Zeugin Mira Musterfeld gab an, das Telefonat mitgehört zu haben; der Verkäufer habe sich als Jonas vorgestellt' },
        text('Vernehmung_Zeugin.txt', 'Vernehmung vom 20.03.2026 (synthetisch)\nZeugin: Mira Musterfeld\nDie Zeugin gab an, das Telefonat mitgehört zu haben.')),
      await card('vermerk', { title: 'Vermerk Melderegister', derivedFromId: 'syn-dok-bank', stepKind: 'auskunft', arrowWording: 'ermittlung',
        cardNote: 'Die Abfrage zu Jonas Testlauf im Melderegister ergab die Anschrift Hafenweg 1 in Musterstadt; weitere Treffer ergaben sich nicht' }),
    ];
    cards[0].attachments.push(await createAttachment(binary('Anzeige_2026-03-03.pdf', 'application/pdf', files.pdf)));
    cards[1].attachments.push(await createAttachment(new File([JSON.stringify({ auszug: 'Synthetischer Nachrichtenauszug', zeitzone: 'Europe/Berlin',
      nachrichten: [{ zeit: '2026-02-28T14:31:00+01:00', richtung: 'eingehend', konto: 'kranich_qa', text: 'Nur Versand gegen Vorkasse, Konto endet auf 0815.' }] }, null, 2)],
      'Handyauswertung_Nachrichtenauszug.json', { type: 'application/json', lastModified })));
    cards[1].values.cardNote += '. Der Nachrichtenauszug enthält ebenfalls die eingehende Nachricht vom 28.02.2026 mit der Kontoendung 0815';
    cards[2].attachments.push(await createAttachment(binary('Zahlungsabgleich.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', files.xlsx)));
    const positions = { 'syn-dok-anzeige': { x: 0, y: 340 }, 'syn-dok-chat': { x: 560, y: 0 }, 'syn-dok-konto': { x: 560, y: 680 },
      'syn-dok-zeugin': { x: 1120, y: 0 }, 'syn-dok-bank': { x: 1120, y: 680 }, 'syn-dok-vermerk': { x: 1680, y: 680 } };
    const item = window.eval('normalizeProject')({
      id: 'syn-dokumentation', version: 6, mode: 'documentationReport',
      case: { caseNumber: 'QA-SYN-DOK', subject: 'Fahrradkauf ohne Lieferung (synthetisch)', caseOfficer: 'QA Bearbeitung',
        providedInfo: 'Anzeige vom 03.03.2026', assignmentSupplement: 'Zahlungsempfänger ermitteln und Kommunikation sichern' },
      modules: cards,
      canvas: { coordinateVersion: 2, positions, connections: [{ id: 'syn-dok-zweite-quelle', sourceId: 'syn-dok-chat', targetId: 'syn-dok-bank', relationBasis: ['other'], relationType: 'derived', includeInReport: true }] },
    });
    const outline = InvestigationReport.buildOutline(item);
    const first = outline.entries[0];
    item.investigation.paragraphs[first.card.id] = InvestigationReport.acceptedRecord(first, InvestigationReport.proposeParagraph(first, outline), { confirmedIssues: false });
    window.eval('(item => { project = item; projectIsDetached = false; workView = "canvas"; showWorkarea(); resetHistory(); readPendingCardContents(); })')(item);
  }, files);
  // Text evidence is read like after an import; wait until nothing is pending.
  await page.waitForFunction(() => window.eval('project.modules.flatMap(cardAssets).every(asset => asset.content?.status !== "pending")'));
  expect(await page.evaluate(() => window.eval('saveDraft()'))).toBe(true);
  await page.waitForFunction(() => window.eval('project?.mode') === 'documentationReport');
  await expect(page.locator('#caseWorkarea')).toBeVisible();
}
