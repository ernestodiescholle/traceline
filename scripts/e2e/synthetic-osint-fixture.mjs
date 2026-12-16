// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { expect } from './workspace-test-fixture.mjs';

// A fully invented OSINT case for tests that need a larger research graph:
// a sales complaint, an e-mail address, usernames and social accounts, a
// website with imprint, a person, a domain chain and a second trader. Every
// name, address, number and domain is fictitious (reserved example domains,
// documentation IP range, film number range).
const png = readFileSync(new URL('./fixtures/screenshot.png', import.meta.url));
const pdf = readFileSync(new URL('./fixtures/qa.pdf', import.meta.url));

function asset(id, name, type, bytes, caption = '') {
  return { id, name, type, size: bytes.length, lastModified: 1796700000000, addedAt: '2026-09-03T11:00:00.000Z', caption,
    sha256: createHash('sha256').update(bytes).digest('hex'), dataUrl: `data:${type};base64,${bytes.toString('base64')}` };
}
const image = (id, caption) => asset(`${id}-bild`, `${id}.png`, 'image/png', png, caption);
const page = (id, title) => asset(`${id}-seite`, `${id}.html`, 'text/html', Buffer.from(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1><p>Synthetische gesicherte Seite.</p></body></html>`));
const document = (id, name) => asset(`${id}-pdf`, name, 'application/pdf', pdf);

// [id, type, parent, relationType, relationBasis, attributionStatus, includeInReport, values, narrative, files]
const SPEC = [
  ['syn-claimant', 'person', 'case-information-root', 'derived', [], 'definite', false, { name: 'Petra Prüffall', reference: 'Anzeigende', source: 'Anzeige' }],
  ['syn-complaint', 'document', 'syn-claimant', 'derived', [], 'existenceOnly', true, { title: 'Anzeige · Fahrradkauf ohne Lieferung', identifier: 'QA-ANZ-01', publisher: 'Anzeigende', reference: 'Vorgang QA-SYN', source: 'Anzeige', reportHeading: 'Anzeige' },
    'Die Anzeigende gab an, ein Fahrrad bezahlt, aber nicht erhalten zu haben.', [image('syn-complaint', 'Anzeige, erste Seite'), page('syn-complaint', 'Anzeige')]],
  ['syn-birth', 'custom', 'syn-complaint', 'derived', [], 'existenceOnly', false, { customTypeName: 'Angabe', title: 'Geburtsdatum laut Anzeige', source: 'Anzeige', customFields: [{ id: 'birth', key: 'Geburtsdatum', value: '01.01.1990' }] }],
  ['syn-offer', 'urlEntity', 'syn-complaint', 'derived', [], 'existenceOnly', true, { title: 'Verkaufsanzeige · Fahrrad', url: 'https://markt.example.org/anzeige/qa-01', publisher: 'Marktplatz', source: 'Anzeige', note: 'Anzeige zum Abrufzeitpunkt online', reportHeading: 'Verkaufsanzeige' },
    'Die Verkaufsanzeige bot ein Fahrrad zum Festpreis an.', [image('syn-offer', 'Verkaufsanzeige'), page('syn-offer', 'Verkaufsanzeige')]],
  ['syn-email', 'email', 'syn-offer', 'derived', [], 'existenceOnly', false, { email: 'kranich.qa@example.org', source: 'Verkaufsanzeige' }],
  ['syn-recovery', 'genericAccount', 'syn-email', 'derived', ['email'], 'existenceOnly', false, { accountCategory: 'Soziales Netzwerk', platform: 'Testnetz', email: 'kranich.qa@example.org', description: 'Konto zur Wiederherstellung', url: 'https://testnetz.example.com/kranich', source: 'Passwort-Rücksetzung', reportHeading: 'Wiederherstellung' },
    'Für die E-Mail-Adresse bestand ein Konto bei Testnetz.', [image('syn-recovery', 'Rücksetzungsseite'), page('syn-recovery', 'Rücksetzung')]],
  ['syn-handle1', 'usernameEntity', 'syn-email', 'derived', ['username'], 'unresolved', false, { username: 'kranich_qa', platform: 'mehrere', source: 'E-Mail-Präfix' }],
  ['syn-tiktok', 'tiktok', 'syn-handle1', 'derived', ['username'], 'unresolved', true, { username: 'kranich_qa', displayName: 'Jonas T.', url: 'https://social.example.com/@kranich_qa', reportHeading: 'TikTok-Profil' },
    'Unter dem Benutzernamen kranich_qa bestand ein TikTok-Profil.', [image('syn-tiktok', 'TikTok-Profil'), page('syn-tiktok', 'TikTok-Profil')]],
  ['syn-facebook', 'facebook', 'syn-handle1', 'derived', ['username', 'profileImage'], 'probable', true, { profileName: 'Jonas Testlauf', profileId: '100000000000001', url: 'https://social.example.com/profile/100000000000001', reportHeading: 'Facebook-Profil' },
    'Ein Facebook-Profil mit gleichem Profilbild war abrufbar.', [image('syn-facebook', 'Facebook-Profil'), page('syn-facebook', 'Facebook-Profil')]],
  ['syn-portrait', 'evidence', 'syn-tiktok', 'depicts', ['profileImage'], 'existenceOnly', false, { title: 'Profilbild', description: 'Profilbild des TikTok-Profils', url: 'https://social.example.com/@kranich_qa/bild', source: 'TikTok-Profil' }, '', [image('syn-portrait', 'Profilbild')]],
  ['syn-image-search', 'searchResult', 'syn-portrait', 'derived', ['profileImage'], 'existenceOnly', false, { title: 'Bildersuche Profilbild', platform: 'Bildsuche', query: 'Profilbild kranich_qa', description: 'Ein Treffer', url: 'https://suche.example.net/?q=qa', source: 'Bildersuche', reportHeading: 'Bildersuche' },
    'Die Bildersuche ergab einen Treffer.', [image('syn-image-search', 'Suchergebnis'), page('syn-image-search', 'Suchergebnis')]],
  ['syn-instagram', 'instagram', 'syn-image-search', 'derived', ['profileImage', 'displayName'], 'probable', true, { username: 'kranich.werk', displayName: 'Kranichwerk', url: 'https://social.example.com/kranich.werk', reportHeading: 'Instagram-Profil' },
    'Das Bild fand sich auch im Instagram-Profil kranich.werk.', [image('syn-instagram', 'Instagram-Profil'), page('syn-instagram', 'Instagram-Profil')]],
  ['syn-website', 'urlEntity', 'syn-instagram', 'linked', ['url'], 'probable', true, { title: 'Kranichwerk · Startseite', url: 'https://kranichwerk.example/', publisher: 'Kranichwerk', source: 'Instagram-Profil', note: 'Im Profil verlinkt', reportHeading: 'Webseite' },
    'Das Instagram-Profil verlinkte auf die Webseite des Kranichwerks.', [image('syn-website', 'Webseite'), page('syn-website', 'Webseite')]],
  ['syn-imprint', 'urlEntity', 'syn-website', 'derived', ['email', 'displayName'], 'definite', true, { title: 'Kranichwerk · Impressum', url: 'https://kranichwerk.example/impressum', publisher: 'Kranichwerk', source: 'Webseite', note: 'Impressum mit Kontaktdaten', reportHeading: 'Impressum' },
    'Im Impressum war Jonas Testlauf als Inhaber genannt.', [image('syn-imprint', 'Impressum'), page('syn-imprint', 'Impressum')]],
  ['syn-brochure', 'document', 'syn-website', 'evidencedBy', ['displayName'], 'probable', false, { title: 'Kranichwerk · Veranstaltungsprogramm', identifier: 'QA-BR-01', publisher: 'Kranichwerk', reference: 'Download', source: 'Webseite', url: 'https://kranichwerk.example/broschuere.pdf', reportHeading: 'Broschüre' },
    'Die Broschüre nennt denselben Anzeigenamen.', [document('syn-brochure', 'broschuere.pdf')]],
  ['syn-person', 'person', 'syn-imprint', 'derived', ['email', 'displayName'], 'probable', false, { name: 'Jonas Testlauf', birthDate: '1990-01-01', occupation: 'Fahrradhändler', reference: 'Impressum', source: 'Impressum', url: 'https://kranichwerk.example/impressum' }],
  ['syn-address', 'address', 'syn-imprint', 'locatedAt', [], 'definite', false, { address: 'Hafenweg 1, 00000 Musterstadt', assignedTo: 'Kranichwerk', source: 'Impressum', url: 'https://kranichwerk.example/impressum' }],
  ['syn-contact', 'email', 'syn-imprint', 'uses', [], 'definite', false, { email: 'kontakt@kranichwerk.example', source: 'Impressum', url: 'https://kranichwerk.example/impressum' }],
  ['syn-phone', 'phone', 'syn-imprint', 'uses', [], 'definite', false, { number: '+49 30 23125002', source: 'Impressum', url: 'https://kranichwerk.example/impressum' }],
  ['syn-handle2', 'usernameEntity', 'syn-instagram', 'derived', ['username'], 'unresolved', false, { username: 'kranich_werk', platform: 'mehrere', source: 'Instagram-Profil', url: 'https://social.example.com/kranich.werk' }],
  ['syn-x', 'xProfile', 'syn-handle2', 'derived', ['username', 'profileImage'], 'probable', false, { username: 'kranich_werk', displayName: 'Kranichwerk', url: 'https://social.example.com/x/kranich_werk', reportHeading: 'X-Profil' },
    'Ein X-Profil mit gleichem Namen war abrufbar.', [image('syn-x', 'X-Profil'), page('syn-x', 'X-Profil')]],
  ['syn-reddit', 'reddit', 'syn-handle2', 'derived', ['username'], 'unresolved', true, { username: 'kranich_werk', url: 'https://forum.example.com/u/kranich_werk', reportHeading: 'Reddit-Konto' },
    'Ein Reddit-Konto mit gleichem Benutzernamen bestand.', [image('syn-reddit', 'Reddit-Konto'), page('syn-reddit', 'Reddit-Konto')]],
  ['syn-behance', 'genericAccount', 'syn-handle2', 'derived', ['username', 'profileImage'], 'probable', false, { accountCategory: 'Portfolio', platform: 'Mappe', username: 'kranich_werk', displayName: 'Kranichwerk', description: 'Portfolio mit Fahrradbildern', url: 'https://mappe.example.com/kranich_werk', source: 'Suche', reportHeading: 'Portfolio' },
    'Ein Portfolio mit gleichem Namen war abrufbar.', [image('syn-behance', 'Portfolio'), page('syn-behance', 'Portfolio')]],
  ['syn-portfolio', 'document', 'syn-website', 'evidencedBy', [], 'existenceOnly', false, { title: 'Preisliste', identifier: 'QA-PL-01', publisher: 'Kranichwerk', reference: 'Download', source: 'Webseite', url: 'https://kranichwerk.example/preise.pdf' }, '', [document('syn-portfolio', 'preise.pdf')]],
  ['syn-domain', 'domain', 'syn-website', 'derived', [], 'existenceOnly', false, { domain: 'kranichwerk.example', source: 'Webseite', url: 'https://kranichwerk.example/' }],
  ['syn-dns', 'dnsRecord', 'syn-domain', 'derived', [], 'existenceOnly', false, { domain: 'kranichwerk.example', recordType: 'A', recordValue: '192.0.2.10', source: 'DNS-Abfrage', reportHeading: 'DNS-Eintrag' },
    'Der A-Eintrag der Domain verwies auf 192.0.2.10.', [image('syn-dns', 'DNS-Abfrage'), page('syn-dns', 'DNS-Abfrage')]],
  ['syn-ip', 'ipAddress', 'syn-dns', 'derived', [], 'existenceOnly', false, { ip: '192.0.2.10', ipVersion: 'IPv4', provider: 'Testhosting', source: 'DNS-Abfrage' }],
  ['syn-host', 'organization', 'syn-ip', 'registeredWith', [], 'existenceOnly', false, { organization: 'Testhosting GmbH', reference: 'Netzbetreiber', source: 'Whois' }],
  ['syn-seller', 'genericAccount', 'syn-offer', 'derived', [], 'probable', true, { platform: 'Marktplatz', username: 'radhandel_qa', displayName: 'Radhandel', description: 'Verkäuferkonto der Anzeige', url: 'https://markt.example.org/nutzer/radhandel_qa', source: 'Verkaufsanzeige', reportHeading: 'Verkäuferkonto' },
    'Die Anzeige stammte vom Konto radhandel_qa.', [image('syn-seller', 'Verkäuferkonto'), page('syn-seller', 'Verkäuferkonto')]],
  ['syn-shop', 'urlEntity', 'syn-seller', 'derived', [], 'probable', true, { title: 'Radhandel · Impressum', url: 'https://radhandel.example/impressum', publisher: 'Radhandel', source: 'Verkäuferkonto', note: 'Im Konto verlinkt', reportHeading: 'Händlerseite' },
    'Das Verkäuferkonto verlinkte auf das Impressum des Radhandels.', [image('syn-shop', 'Händlerseite'), page('syn-shop', 'Händlerseite')]],
  ['syn-trader', 'person', 'syn-shop', 'derived', [], 'probable', false, { name: 'Mira Musterfeld', occupation: 'Händlerin', reference: 'Impressum', source: 'Händlerseite', url: 'https://radhandel.example/impressum' }],
  ['syn-shop-contact', 'email', 'syn-shop', 'derived', [], 'definite', false, { email: 'kontakt@radhandel.example', source: 'Händlerseite' }],
];

export function syntheticOsintCase() {
  const depth = new Map([['case-information-root', 0]]);
  const row = new Map();
  const positions = { 'case-information-root': { x: -1000, y: -1200 } };
  const modules = SPEC.map(([id, type, parent, relationType, relationBasis, attributionStatus, includeInReport, values, narrative = '', files = []], index) => {
    const level = depth.get(parent) + 1;
    depth.set(id, level);
    const slot = row.get(level) || 0;
    row.set(level, slot + 1);
    positions[id] = { x: level * 1000 - 1000, y: slot * 620 - 1200 };
    return {
      id, type, narrative, autoText: false,
      values: { includeInReport, includeAccessed: includeInReport, attributionStatus, relationType, relationBasis, internalNotes: '', canvasWidth: 480,
        narrativeProvider: 'manual', derivedFromId: parent, accessed: `2026-09-03T${String(8 + Math.floor(index / 6)).padStart(2, '0')}:${String(index * 7 % 60).padStart(2, '0')}`, ...values },
      images: files.filter(file => file.type.startsWith('image/')),
      attachments: files.filter(file => !file.type.startsWith('image/')),
    };
  });
  return {
    id: 'syn-osint', version: 6, mode: 'osint', createdAt: '2026-09-03T08:00:00.000Z', updatedAt: '2026-09-03T13:00:00.000Z', archived: false, onboarding: false,
    case: { caseNumber: 'QA-SYN-OSINT', subject: 'Fahrradkauf ohne Lieferung (synthetisch)', date: '2026-09-03', author: 'QA Recherche', caseOfficer: 'QA Bearbeitung',
      providedInfo: 'Synthetischer Testfall.' },
    report: { intro: { text: 'Ausgangspunkt ist eine synthetische Anzeige wegen eines nicht gelieferten Fahrrads.', provider: 'manual' },
      conclusion: { text: 'Die Verkaufsanzeige verweist auf zwei mögliche Händler.', provider: 'manual' } },
    canvas: { coordinateVersion: 2, textScale: 1, rootColor: '#846b2f', positions, groups: [],
      connections: [
        { id: 'syn-c1', sourceId: 'syn-birth', targetId: 'syn-brochure', relationType: 'mentions', includeInReport: false },
        { id: 'syn-c2', sourceId: 'syn-brochure', targetId: 'syn-person', relationType: 'mentions', includeInReport: false },
        { id: 'syn-c3', sourceId: 'syn-website', targetId: 'syn-behance', relationType: 'depicts', includeInReport: false },
      ] },
    modules,
  };
}

// Opens the case in the browser fixture the way an import does: normalised,
// assets persisted, history reset.
// With { logo: true } the case uses a report profile that carries a logo.
export async function openSyntheticOsint(page, transform, { logo = false } = {}) {
  await page.goto('/');
  await page.waitForFunction(() => !document.body.inert);
  const data = syntheticOsintCase();
  if (transform) transform(data);
  if (logo) {
    const dataUrl = `data:image/png;base64,${readFileSync(new URL('../../assets/qa.png', import.meta.url)).toString('base64')}`;
    await page.evaluate(async dataUrl => {
      window.eval('profileStore').profiles.push({ id: 'syn-profil', name: 'QA Profil mit Logo', values: { organization: 'QA Organisation', logo: { name: 'qa.png', type: 'image/png', dataUrl } } });
      await window.eval('persistProfiles')();
    }, dataUrl);
    data.case.reportProfileId = 'syn-profil';
  }
  await page.evaluate(data => window.eval(`project=normalizeProject(${JSON.stringify(data)});projectIsDetached=false;workView='canvas';showWorkarea();resetHistory();`), data);
  expect(await page.evaluate(() => window.eval('saveDraft()'))).toBe(true);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.locator('#caseWorkarea')).toBeVisible();
}

// Transform for openSyntheticOsint: six canvas groups and pinned finds per
// person, like a worked-through case.
const GROUPS = [
  ['Ausgangslage und Angebot', ['syn-claimant', 'syn-complaint', 'syn-offer', 'syn-email']],
  ['Öffentliche Profilspuren', ['syn-handle1', 'syn-tiktok', 'syn-facebook', 'syn-portrait', 'syn-image-search', 'syn-instagram']],
  ['Abgleich Kranichwerk', ['syn-website', 'syn-imprint', 'syn-brochure', 'syn-person', 'syn-address', 'syn-contact', 'syn-phone']],
  ['Verkaufsauftritt Radhandel', ['syn-seller', 'syn-shop', 'syn-trader', 'syn-shop-contact']],
  ['Weitere und offene Treffer', ['syn-handle2', 'syn-x', 'syn-behance']],
  ['Technik und ergänzende Belege', ['syn-portfolio', 'syn-domain', 'syn-dns']],
];

// Pinned finds per person, as in a worked-through case.
const PINS = {
  'syn-claimant': ['syn-complaint', 'syn-offer'],
  'syn-person': ['syn-email', 'syn-tiktok', 'syn-facebook', 'syn-instagram', 'syn-website', 'syn-imprint', 'syn-brochure', 'syn-x', 'syn-behance'],
  'syn-trader': ['syn-seller', 'syn-shop', 'syn-shop-contact', 'syn-offer'],
};
export function withCanvasGroups(data) {
  for (const [id, pins] of Object.entries(PINS)) data.modules.find(module => module.id === id).values.pinnedFindIds = pins;
  data.canvas.groups = GROUPS.map(([title, members], index) => {
    const points = members.map(id => data.canvas.positions[id]);
    const x = Math.min(...points.map(point => point.x)) - 60, y = Math.min(...points.map(point => point.y)) - 90;
    return { id: `syn-group-${index + 1}`, title, color: '#526c78', x, y, members,
      width: Math.max(...points.map(point => point.x)) + 540 - x, height: Math.max(...points.map(point => point.y)) + 500 - y };
  });
}
