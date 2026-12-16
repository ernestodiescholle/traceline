// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Synthetic test set for report wording (Dokumentation mit Bericht). Every
// name, number, account and place is invented. Each card lists the facts the
// paragraph must keep. `kind` (type of step) and `via` (arrow wording) are
// filled in for the planned sentence templates and ignored until then.
//
// card: [id, title, date, note, persons, fileText, from, kind, via, facts]
const C = (id, title, date, note, persons = '', fileText = '', from = '', kind = '', via = '', facts = []) => ({ id, title, date, note, persons, fileText, from, kind, via, facts });

export const CASES = [
  { id: 'warenbetrug-ebike', subject: 'Warenbetrug E-Bike', cards: [
    C('a', 'Strafanzeige', '2025-11-04', 'Die Geschädigte Erika Musterfrau zeigte an, ein E-Bike über eine Kleinanzeige bezahlt und nicht erhalten zu haben', 'Erika Musterfrau', 'Strafanzeige vom 04.11.2025 ...', '', 'anzeige', '', ['Erika Musterfrau', '04.11.2025']),
    C('b', 'Chatverlauf Kleinanzeigen', '2025-10-28', 'Der Verkäufer pedalwind_63 sagte am 28.10.2025 den Versand gegen Vorkasse zu', '', 'pedalwind_63: Versand nach Zahlung', 'a', 'chat', 'gesichert aus', ['pedalwind_63', '28.10.2025']),
    C('c', 'Kontoauszug', '2025-10-29', 'Überweisung von 1.476,35 Euro am 29.10.2025 auf ein Konto mit der Endung 4711', 'Max Mustermann', '29.10.2025;-1.476,35 EUR;Max Mustermann', 'a', 'auswertung', 'führte zu', ['1.476,35 Euro', '4711']),
    C('d', 'Bankauskunft', '2025-11-12', 'Kontoinhaber des Kontos mit der Endung 4711 ist Max Mustermann', 'Max Mustermann', 'Kontoinhaber: Max Mustermann', 'c', 'auskunft', 'Anfrage aufgrund', ['Max Mustermann', '4711']),
  ] },
  { id: 'phishing-bank', subject: 'Phishing Onlinebanking', cards: [
    C('a', 'Anzeige', '2026-04-02', 'Der Geschädigte Paul Beispiel meldete drei unberechtigte Abbuchungen über insgesamt 2.980,00 Euro', 'Paul Beispiel', '', '', 'anzeige', '', ['Paul Beispiel', '2.980,00 Euro']),
    C('b', 'Phishing-SMS', '2026-03-30', 'SMS mit Link zur Seite banking-sicher-login.example angeblich von der Hausbank', '', 'Ihr Konto wird gesperrt: banking-sicher-login.example', 'a', 'foto', 'Hinweis aus', ['banking-sicher-login.example']),
    C('c', 'Domainabfrage', '2026-04-05', 'Die Domain banking-sicher-login.example wurde am 29.03.2026 registriert, Registrant anonymisiert', '', 'Created: 2026-03-29', 'b', 'auskunft', 'Anfrage aufgrund', ['29.03.2026']),
    C('d', 'Umsatzliste Bank', '2026-04-06', 'Die Abbuchungen gingen auf ein Konto mit der Endung 0815 bei der Beispielbank', '', '', 'a', 'auskunft', 'führte zu', ['0815']),
  ] },
  { id: 'schockanruf', subject: 'Schockanruf', cards: [
    C('a', 'Anzeige', '2026-05-11', 'Die Geschädigte Hildegard Muster übergab nach einem Schockanruf 15.000,00 Euro an einen Abholer', 'Hildegard Muster', '', '', 'anzeige', '', ['Hildegard Muster', '15.000,00 Euro']),
    C('b', 'Vernehmung Nachbar', '2026-05-12', 'Der Nachbar Jonas Probe sah gegen 16:40 Uhr einen dunklen Kleinwagen mit dem Teilkennzeichen MS-AB', 'Jonas Probe', 'gegen 16:40 Uhr ... MS-AB', 'a', 'vernehmung', 'Hinweis aus', ['Jonas Probe', '16:40 Uhr', 'MS-AB']),
    C('c', 'Halterabfrage', '2026-05-13', 'Die Abfrage zum Teilkennzeichen MS-AB ergab 14 mögliche Fahrzeuge', '', '', 'b', 'auskunft', 'Anfrage aufgrund', ['14']),
    C('d', 'Verbindungsdaten', '2026-05-20', 'Der Anruf kam am 11.05.2026 um 14:02 Uhr von einer Rufnummer mit der Endung 7731', '', '', 'a', 'auskunft', 'führte zu', ['14:02 Uhr', '7731']),
  ] },
  { id: 'bedrohung-messenger', subject: 'Bedrohung über Messenger', cards: [
    C('a', 'Anzeige', '2026-06-01', 'Die Anzeigende Sara Test erhielt Drohnachrichten über einen Messenger', 'Sara Test', '', '', 'anzeige', '', ['Sara Test']),
    C('b', 'Screenshots Nachrichten', '2026-05-30', 'Fünf Nachrichten vom Profil schatten_77 zwischen 22:10 Uhr und 23:45 Uhr', '', 'schatten_77 22:10 ... 23:45', 'a', 'chat', 'gesichert aus', ['schatten_77', '22:10 Uhr', '23:45 Uhr']),
    C('c', 'Bestandsdatenauskunft', '2026-06-09', 'Das Profil schatten_77 ist mit einer Rufnummer mit der Endung 4402 verknüpft', '', '', 'b', 'auskunft', 'Anfrage aufgrund', ['4402']),
    C('d', 'Vernehmung Anzeigende', '2026-06-03', 'Die Anzeigende gab an, den Absender nicht zu kennen', 'Sara Test', '', 'a', 'vernehmung', 'Im Anschluss an', ['nicht zu kennen']),
  ] },
  { id: 'unfallflucht', subject: 'Unfallflucht Parkplatz', cards: [
    C('a', 'Unfallaufnahme', '2026-02-14', 'Am geparkten Pkw des Geschädigten Tim Beispiel entstand ein Schaden am linken Kotflügel', 'Tim Beispiel', '', '', 'anzeige', '', ['Tim Beispiel', 'linken Kotflügel']),
    C('b', 'Videoaufzeichnung Markt', '2026-02-15', 'Die Aufzeichnung zeigt um 10:21 Uhr einen weißen Transporter beim Ausparken', '', '', 'a', 'foto', 'Hinweis aus', ['10:21 Uhr', 'weißen Transporter']),
    C('c', 'Halterabfrage', '2026-02-16', 'Halter des Transporters mit dem Kennzeichen XY-TR 123 ist die Muster Logistik GmbH', '', '', 'b', 'auskunft', 'Ermittlung über', ['XY-TR 123', 'Muster Logistik GmbH']),
  ] },
  { id: 'handy-einbruch', subject: 'Auswertung Mobiltelefon Einbruch', cards: [
    C('a', 'Sicherstellung Mobiltelefon', '2026-07-02', 'Bei der Festnahme wurde ein Mobiltelefon des Beschuldigten Lars Probe sichergestellt', 'Lars Probe', '', '', 'sicherstellung', '', ['Lars Probe']),
    C('b', 'Extraktion Chats', '2026-07-05', 'Im Chat mit dem Kontakt Kumpel K. wurde am 30.06.2026 die Adresse Musterweg 12 genannt', 'Kumpel K.', '', 'a', 'datentraeger', 'gesichert aus', ['30.06.2026', 'Musterweg 12']),
    C('c', 'Fotos Galerie', '2026-07-05', 'Drei Fotos vom 30.06.2026 zeigen die Rückseite des Hauses Musterweg 12', '', '', 'a', 'foto', 'gesichert aus', ['Drei Fotos', 'Musterweg 12']),
    C('d', 'Standortdaten', '2026-07-06', 'Das Telefon war am 01.07.2026 zwischen 02:10 Uhr und 02:55 Uhr in der Funkzelle Musterweg eingebucht', '', '', 'a', 'datentraeger', 'gesichert aus', ['02:10 Uhr', '02:55 Uhr']),
  ] },
  { id: 'fakeshop', subject: 'Fake-Shop', cards: [
    C('a', 'Sammelanzeige', '2026-08-01', 'Sieben Geschädigte bestellten im Shop technik-schnaeppchen.example und erhielten keine Ware', '', '', '', 'anzeige', '', ['Sieben Geschädigte', 'technik-schnaeppchen.example']),
    C('b', 'Impressum Shop', '2026-08-02', 'Das Impressum nennt eine Firma Beispiel Handel UG mit Sitz in Musterstadt', '', 'Beispiel Handel UG, Musterstadt', 'a', 'foto', 'führte zu', ['Beispiel Handel UG']),
    C('c', 'Handelsregister', '2026-08-04', 'Eine Firma Beispiel Handel UG ist im Handelsregister nicht eingetragen', '', '', 'b', 'auskunft', 'Abgleich mit', ['nicht eingetragen']),
  ] },
  { id: 'love-scam', subject: 'Love-Scam', cards: [
    C('a', 'Anzeige', '2026-09-10', 'Der Geschädigte Bernd Muster überwies einer Online-Bekanntschaft in vier Zahlungen 8.400,00 Euro', 'Bernd Muster', '', '', 'anzeige', '', ['Bernd Muster', '8.400,00 Euro']),
    C('b', 'Chatverlauf', '2026-09-10', 'Die Kontaktperson nannte sich Anna und gab an, als Ärztin im Ausland zu arbeiten', '', '', 'a', 'chat', 'gesichert aus', ['Anna', 'Ärztin']),
    C('c', 'Bildersuche Profilfoto', '2026-09-12', 'Das Profilfoto wurde auf einer Stockfoto-Seite gefunden', '', '', 'b', 'foto', 'Abgleich mit', ['Stockfoto-Seite']),
  ] },
  { id: 'identitaet-konto', subject: 'Kontoeröffnung mit fremden Daten', cards: [
    C('a', 'Hinweis Bank', '2026-10-01', 'Die Musterbank meldete eine Kontoeröffnung auf den Namen Clara Beispiel mit abweichender Anschrift', 'Clara Beispiel', '', '', 'anzeige', '', ['Clara Beispiel']),
    C('b', 'Vernehmung Clara Beispiel', '2026-10-04', 'Frau Beispiel gab an, kein Konto bei der Musterbank eröffnet zu haben', 'Clara Beispiel', '', 'a', 'vernehmung', 'Im Anschluss an', ['kein Konto']),
    C('c', 'Video-Ident-Protokoll', '2026-10-06', 'Beim Video-Ident am 25.09.2026 wurde ein Ausweis mit der Endung 3391 vorgezeigt', '', '', 'a', 'auskunft', 'Anfrage aufgrund', ['25.09.2026', '3391']),
  ] },
  { id: 'beleidigung-social', subject: 'Beleidigung Social Media', cards: [
    C('a', 'Anzeige', '2026-03-20', 'Der Anzeigende Kai Probe wurde in Kommentaren unter seinem Beitrag beleidigt', 'Kai Probe', '', '', 'anzeige', '', ['Kai Probe']),
    C('b', 'Screenshots Kommentare', '2026-03-19', 'Zwölf Kommentare des Profils nachtwind_x vom 19.03.2026', '', '', 'a', 'foto', 'gesichert aus', ['Zwölf Kommentare', 'nachtwind_x', '19.03.2026']),
    C('c', 'Bestandsdatenanfrage', '2026-03-27', 'Die Plattform teilte eine E-Mail-Adresse nachtwind@example.org mit', '', '', 'b', 'auskunft', 'Anfrage aufgrund', ['nachtwind@example.org']),
  ] },
  { id: 'kryptobetrug', subject: 'Anlagebetrug Kryptowährung', cards: [
    C('a', 'Anzeige', '2026-04-14', 'Die Geschädigte Ina Muster investierte über eine Plattform 22.000,00 Euro und kann nichts auszahlen', 'Ina Muster', '', '', 'anzeige', '', ['Ina Muster', '22.000,00 Euro']),
    C('b', 'Überweisungsbelege', '2026-04-14', 'Vier Überweisungen an eine Zahlungsdienstleisterin in Musterland', '', '', 'a', 'auswertung', 'führte zu', ['Vier Überweisungen']),
    C('c', 'Wallet-Analyse', '2026-04-20', 'Die Einzahlungen wurden an die Wallet mit der Endung 9f3a weitergeleitet', '', '', 'b', 'auswertung', 'Ermittlung über', ['9f3a']),
  ] },
  { id: 'ladendiebstahl', subject: 'Ladendiebstahl', cards: [
    C('a', 'Anzeige Filiale', '2026-01-08', 'Die Filiale meldete den Diebstahl von zwei Kopfhörern im Wert von je 249,00 Euro', '', '', '', 'anzeige', '', ['zwei Kopfhörern', '249,00 Euro']),
    C('b', 'Videoaufzeichnung', '2026-01-08', 'Die Aufzeichnung zeigt um 17:32 Uhr eine Person in roter Jacke an der Auslage', '', '', 'a', 'foto', 'Hinweis aus', ['17:32 Uhr', 'roter Jacke']),
    C('c', 'Vernehmung Mitarbeiter', '2026-01-09', 'Der Mitarbeiter Ole Beispiel erkannte die Person als Stammkundin wieder', 'Ole Beispiel', '', 'b', 'vernehmung', 'Im Anschluss an', ['Ole Beispiel', 'Stammkundin']),
  ] },
  { id: 'fahrrad-kleinanzeige', subject: 'Fahrraddiebstahl, Angebot online', cards: [
    C('a', 'Anzeige', '2026-05-02', 'Dem Geschädigten Felix Test wurde ein Rennrad mit der Rahmennummer WTU123456 gestohlen', 'Felix Test', '', '', 'anzeige', '', ['Felix Test', 'WTU123456']),
    C('b', 'Inserat Kleinanzeige', '2026-05-06', 'Ein Inserat bot ein baugleiches Rennrad für 450 Euro an', '', '', 'a', 'foto', 'Hinweis aus', ['450 Euro']),
    C('c', 'Scheinkauf Vermerk', '2026-05-08', 'Beim vereinbarten Treffen wurde das Rad mit der Rahmennummer WTU123456 festgestellt', '', '', 'b', 'vermerk', 'Im Anschluss an', ['WTU123456']),
  ] },
  { id: 'unterschlagung-firma', subject: 'Unterschlagung im Betrieb', cards: [
    C('a', 'Anzeige Firma', '2026-06-15', 'Die Muster GmbH zeigte fehlende Kasseneinnahmen von 3.120,00 Euro an', '', '', '', 'anzeige', '', ['Muster GmbH', '3.120,00 Euro']),
    C('b', 'Kassenprotokolle', '2026-06-16', 'Die Fehlbeträge traten an elf Tagen in Schichten der Kasse 2 auf', '', '', 'a', 'auswertung', 'führte zu', ['elf Tagen', 'Kasse 2']),
    C('c', 'Dienstplan', '2026-06-17', 'An allen elf Tagen war die Mitarbeiterin Nina Probe an Kasse 2 eingeteilt', 'Nina Probe', '', 'b', 'auswertung', 'Abgleich mit', ['Nina Probe', 'elf Tagen']),
  ] },
  { id: 'erpressung-mail', subject: 'Erpressung per E-Mail', cards: [
    C('a', 'Anzeige', '2026-07-21', 'Der Anzeigende Uwe Muster erhielt eine E-Mail mit Zahlungsaufforderung über 0,05 Bitcoin', 'Uwe Muster', '', '', 'anzeige', '', ['Uwe Muster', '0,05 Bitcoin']),
    C('b', 'E-Mail-Header', '2026-07-21', 'Die E-Mail wurde über einen Server mit der Adresse 203.0.113.17 versandt', '', 'Received: from 203.0.113.17', 'a', 'auswertung', 'gesichert aus', ['203.0.113.17']),
  ] },
  { id: 'stalking', subject: 'Nachstellung', cards: [
    C('a', 'Anzeige', '2026-08-11', 'Die Anzeigende Mia Beispiel wird seit Juli von ihrem früheren Partner verfolgt', 'Mia Beispiel', '', '', 'anzeige', '', ['Mia Beispiel', 'seit Juli']),
    C('b', 'Anrufliste', '2026-08-11', 'Zwischen dem 01.08.2026 und dem 10.08.2026 gingen 63 Anrufe einer Rufnummer mit der Endung 5521 ein', '', '', 'a', 'datentraeger', 'gesichert aus', ['63 Anrufe', '5521']),
    C('c', 'Vernehmung Zeugin', '2026-08-14', 'Die Kollegin Lea Test sah den früheren Partner am 12.08.2026 vor dem Arbeitsplatz', 'Lea Test', '', 'a', 'vernehmung', 'Hinweis aus', ['Lea Test', '12.08.2026']),
  ] },
  { id: 'koerperverletzung', subject: 'Körperverletzung vor Gaststätte', cards: [
    C('a', 'Einsatzbericht', '2026-09-05', 'Nach einer Auseinandersetzung vor der Gaststätte Zum Muster wurde Jan Probe mit einer Platzwunde versorgt', 'Jan Probe', '', '', 'anzeige', '', ['Zum Muster', 'Jan Probe', 'Platzwunde']),
    C('b', 'Vernehmung Zeuge', '2026-09-06', 'Der Zeuge Erik Beispiel sah einen Mann in grauem Kapuzenpullover zuschlagen', 'Erik Beispiel', '', 'a', 'vernehmung', 'Im Anschluss an', ['Erik Beispiel', 'grauem Kapuzenpullover']),
    C('c', 'Ärztliches Attest', '2026-09-07', 'Das Attest bestätigt eine Platzwunde von 3 cm an der Stirn', '', '', 'a', 'auskunft', 'führte zu', ['3 cm']),
  ] },
  { id: 'paketbetrug', subject: 'Warenkreditbetrug Paketstation', cards: [
    C('a', 'Anzeige Versandhändler', '2026-10-12', 'Der Händler meldete 18 unbezahlte Bestellungen mit Lieferung an Paketstationen', '', '', '', 'anzeige', '', ['18 unbezahlte Bestellungen']),
    C('b', 'Bestellliste', '2026-10-13', 'Alle Bestellungen nutzten die Kundennummer 774411 und die Paketstation 112', '', '', 'a', 'auswertung', 'führte zu', ['774411', 'Paketstation 112']),
    C('c', 'Auskunft Paketdienst', '2026-10-20', 'Die Abholungen erfolgten mit einem Kundenkonto auf den Namen Tom Muster', 'Tom Muster', '', 'b', 'auskunft', 'Anfrage aufgrund', ['Tom Muster']),
  ] },
  { id: 'sachbeschaedigung-graffiti', subject: 'Sachbeschädigung Graffiti', cards: [
    C('a', 'Anzeige Stadtwerke', '2026-11-02', 'An drei Bushaltestellen wurden Graffiti mit dem Schriftzug ZETA angebracht', '', '', '', 'anzeige', '', ['drei Bushaltestellen', 'ZETA']),
    C('b', 'Fotodokumentation', '2026-11-02', 'Die Fotos zeigen identische Schriftzüge in silberner Farbe', '', '', 'a', 'foto', 'gesichert aus', ['silberner Farbe']),
    C('c', 'Abgleich Vorgänge', '2026-11-05', 'Der Schriftzug ZETA ist aus zwei früheren Vorgängen bekannt', '', '', 'b', 'vermerk', 'Abgleich mit', ['zwei früheren Vorgängen']),
  ] },
  { id: 'enkeltrick-geldautomat', subject: 'Abhebungen nach Kartendiebstahl', cards: [
    C('a', 'Anzeige', '2026-12-01', 'Dem Geschädigten Otto Beispiel wurde die Geldbörse mit Bankkarte gestohlen', 'Otto Beispiel', '', '', 'anzeige', '', ['Otto Beispiel']),
    C('b', 'Kontoumsätze', '2026-12-01', 'Am 30.11.2026 wurden um 18:05 Uhr und 18:07 Uhr je 500,00 Euro abgehoben', '', '', 'a', 'auskunft', 'führte zu', ['18:05 Uhr', '18:07 Uhr', '500,00 Euro']),
    C('c', 'Bilder Geldautomat', '2026-12-03', 'Die Kamera des Geldautomaten zeigt eine Person mit Basecap und Schal', '', '', 'b', 'foto', 'Anfrage aufgrund', ['Basecap']),
  ] },
];

// Project shape the app uses, built from a case.
export function caseProject(item) {
  const modules = item.cards.map(card => ({ id: card.id, type: 'docCard',
    values: { title: card.title, cardDate: card.date, cardNote: card.note, persons: card.persons, derivedFromId: card.from || '', stepKind: card.kind || '', arrowWording: VIA[card.via] ?? '' },
    images: [], attachments: card.fileText ? [{ id: `f${card.id}`, name: `${card.title}.pdf`, sha256: 'a'.repeat(64), content: { status: 'ok', parts: [{ label: 'Seite 1', page: 1, ocr: false, text: card.fileText }] } }] : [] }));
  return { case: { caseNumber: `QA-${item.id}`, subject: item.subject }, modules, canvas: { positions: {}, connections: [] } };
}
// Arrow wording labels in the cases → keys of InvestigationReport.ARROW_WORDINGS.
const VIA = { '': '', 'führte zu': '', 'Hinweis aus': 'hinweis', 'Anfrage aufgrund': 'anfrage', 'Im Anschluss an': 'anschluss', 'Abgleich mit': 'abgleich', 'gesichert aus': 'gesichert', 'Ermittlung über': 'ermittlung' };
