// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// Synthetic OSINT case with the structure of a classic marketplace fraud
// research (seller account → e-mail from a subscriber request → payment
// accounts, username search → video profile and forum post → website imprint
// → social profile, location hint → address, person). All names, numbers and
// places are invented. Entities marked "nur Canvas" mirror a typical case.
export function marketplaceCase(h) {
  const { module, project, primary, extra } = h;
  const seller = module('seller', 'genericAccount', { platform: 'Kleinanzeigen.de', username: 'Nordlicht77', displayName: 'Nordlicht77', profileId: '700800', email: 'nordlicht77@example.org', url: 'www.kleinanzeigen.example/profile-id=700800',
    reportManualFacts: ['Die E-Mail-Adresse nordlicht77@example.org lieferte die Bestandsdatenauskunft bei Kleinanzeigen.de.'] });
  const mail = module('mail', 'email', { email: 'nordlicht77@example.org', source: 'Mailanbieter', includeInReport: false });
  const pay = module('pay', 'genericAccount', { platform: 'PayPal', email: 'nordlicht77@example.org' });
  const leak = module('leak', 'dataBreach', { service: 'Shop A, Forum B', email: 'nordlicht77@example.org', includeInReport: false });
  const klarna = module('klarna', 'genericAccount', { platform: 'Klarna', profileId: '55443322', email: 'nordlicht77@example.org' });
  const user = module('user', 'usernameEntity', { username: 'Nordlicht77', platform: 'Kleinanzeigen.de', includeInReport: false });
  const video = module('video', 'tiktok', { username: 'nordlicht77', displayName: 'Nordlicht', profileId: '909090', url: 'www.tiktok.example/@nordlicht77' });
  const post = module('post', 'contentEntry', { platform: 'Eisenbahnfreunde', title: 'Mein Hafen in Spur N', username: 'nordlicht77', source: 'eisenbahnfreunde.example', description: 'Liefert Link im Beitrag zur privaten Homepage: modellhafen.example' });
  const site = module('site', 'urlEntity', { url: 'www.modellhafen.example', publisher: 'Nils Beispiel', source: 'Forumbeitrag eisenbahnfreunde.example' });
  const place = module('place', 'location', { coordinates: 'Hafenstraße 7, 20000 Musterstadt', source: 'Kartendienst' });
  const fb = module('fb', 'facebook', { profileName: 'Nils Beispiel', profileId: '123123', url: 'www.facebook.example/profile-id=123123' });
  const person = module('person', 'person', { name: 'Nils Beispiel', birthDate: '1990-01-01', address: 'Hafenstraße 7 in Musterstadt', email: 'nordlicht77@example.org' });
  primary({ id: 'case-information-root' }, seller, { basis: ['other'], status: 'definite' });
  primary(seller, mail, { type: 'uses', basis: ['email'], status: 'definite' });
  primary(mail, pay, { type: 'registeredWith', basis: ['email'], status: 'existenceOnly' });
  primary(mail, leak, { basis: ['email'], status: 'definite' });
  primary(leak, klarna, { type: 'registeredWith', basis: ['email'], status: 'existenceOnly' });
  primary(seller, user, { type: 'uses', basis: ['username'], status: 'definite' });
  primary(user, video, { basis: ['username'], status: 'probable' });
  primary(user, post, { basis: ['username'], status: 'probable' });
  primary(post, site, { type: 'mentions', basis: ['url'], status: 'definite' });
  primary(video, place, { type: 'published', basis: ['location'], status: 'probable' });
  primary(site, fb, { basis: ['displayName'], status: 'probable' });
  primary(leak, person, { basis: ['profileImage', 'email', 'location'], status: 'existenceOnly' });
  const modules = [seller, mail, pay, klarna, leak, user, video, post, site, place, fb, person];
  const connections = [extra('c1', site, place, { basis: ['organization'], status: 'definite' }), extra('c2', site, person, { basis: ['other'] })];
  return { project: project(modules, connections), included: modules.filter(item => item.values.includeInReport !== false).map(item => item.id) };
}

// Measures for OSINT paragraphs: grade sentences, "zuordnen" sentences,
// form-like lines and sentences per paragraph.
export function osintMeasures(R, paragraphs) {
  const sentences = paragraphs.flatMap(text => R.splitSentences(text));
  const count = pattern => sentences.filter(sentence => pattern.test(sentence)).length;
  return {
    paragraphs: paragraphs.length,
    sentences: sentences.length,
    gradeSentences: count(/eindeutig|mit hoher Wahrscheinlichkeit/u),
    assignSentences: count(/zuordnen|zuzuordnen/u),
    formLines: count(/Dokumentiert sind folgende Angaben|Als enthaltene Datenarten|angegebenen Koordinaten lauten/u),
    connectionBasisLines: count(/^Die Verbindung beruht auf/u),
    meanWords: Math.round(sentences.reduce((sum, sentence) => sum + sentence.split(/\s+/).length, 0) / Math.max(1, sentences.length) * 10) / 10,
  };
}
