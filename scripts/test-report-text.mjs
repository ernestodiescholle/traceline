// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import "../report-text.js";
import assert from "node:assert/strict";

const R = globalThis.ReportText;
const account = {
  id: "instagram-1",
  kind: "instagram",
  platform: "Instagram",
  label: "Instagram",
  subjectNoun: "Profil",
  idLabel: "Instagram-ID",
  values: { username: "max_demo", displayName: "Max Beispiel", email: "max@example.com", profileId: "IG-42" },
  source: { id: "person-1", label: "Person" },
  relationBasis: ["username", "email", "profileImage"],
  attributionAllowed: true,
  status: "probable",
};

const short = R.generateEntity({ ...account, style: "short" });
const standard = R.generateEntity({ ...account, style: "standard" });
const detailed = R.generateEntity({ ...account, style: "detailed" });
assert.notEqual(short, standard);
assert.notEqual(standard, detailed);
assert.equal(R.analyze(short).sentenceCount <= 2, true);
assert.equal(R.analyze(standard).sentenceCount >= 3, true);
assert.equal(detailed.length > standard.length && standard.length > short.length, true);
assert.equal(short.includes("IG-42"), false);
assert.equal(standard.includes("Anzeigename"), true);
assert.equal(detailed.includes("E-Mail-Adresse"), true);

const forbidden = ["Fundstelle", "Folgefund", "Ausgangsfund", "Handle", "fiktiver Registrierungshinweis", "strukturiertes Rechercheergebnis", "künstliche Testdaten"];
[short, standard, detailed].forEach((text) => forbidden.forEach((term) => assert.equal(text.includes(term), false, `${term} darf nicht erzeugt werden`)));

for (const [status, expected, forbiddenTerm] of [
  ["existenceOnly", "belastbare", "eindeutig"],
  ["unresolved", "reichen", "eindeutig"],
  ["probable", "hoher Wahrscheinlichkeit", "eindeutig"],
  ["definite", "zugeordnet", "hoher Wahrscheinlichkeit"],
]) {
  const text = R.generateEntity({ ...account, status, style: "standard" });
  assert.equal(text.includes(expected), true, `${status}: erwartete Formulierung fehlt`);
  assert.equal(text.includes(forbiddenTerm), false, `${status}: Bewertung ist zu stark oder unpassend`);
}

const chain = [
  { id: "email", kind: "email", label: "E-Mail-Adresse", heading: "E-Mail-Adresse", values: { email: "max@example.com" }, source: { isCaseRoot: true }, relationBasis: [], status: "definite", style: "standard", includeAssessment: false },
  { ...account, id: "instagram", source: { id: "email" }, style: "standard" },
  { id: "site", kind: "urlEntity", label: "Webseite", heading: "Webseite – example.com", values: { title: "example.com", url: "https://example.com" }, source: { id: "instagram" }, relationBasis: ["url"], status: "probable", style: "standard", includeAssessment: false },
  { id: "domain", kind: "domain", label: "Domain", heading: "Domain – example.com", values: { domain: "example.com", registeredTo: "Example Digital Solutions" }, source: { id: "site" }, relationBasis: ["url", "organization"], status: "probable", style: "standard" },
];
const planned = R.planParagraphs(chain);
assert.equal(planned.length, 3);
assert.deepEqual(planned.at(-1).moduleIds, ["site", "domain"]);
assert.equal(planned.at(-1).text.includes("Example Digital Solutions"), true);

const socialChain = [
  { ...account, id: "instagram", source: { id: "email" }, style: "standard" },
  { ...account, id: "reddit", kind: "reddit", platform: "Reddit", label: "Reddit", values: { username: "max_demo" }, source: { id: "instagram" }, relationBasis: ["username"], style: "standard" },
  { ...account, id: "facebook", kind: "facebook", platform: "Facebook", label: "Facebook", values: { displayName: "Max Beispiel" }, source: { id: "instagram" }, relationBasis: ["profileImage", "displayName"], style: "standard" },
];
const socialPlan = R.planParagraphs(socialChain);
assert.equal(socialPlan.length, 2, "An account without the shared username must not inherit it.");
assert.deepEqual(socialPlan[0].moduleIds, ["instagram", "reddit"]);
assert.deepEqual(socialPlan[1].moduleIds, ["facebook"]);
assert.equal(socialPlan[0].text.includes("Instagram") && socialPlan[0].text.includes("Reddit"), true);

const context = R.createContext();
R.generateEntity({ ...chain[0], style: "standard" }, context);
const repeated = R.generateEntity({ ...account, style: "standard" }, context);
assert.equal(repeated.includes("Ausgehend von den zuvor dokumentierten Personenangaben"), true);
assert.equal(repeated.match(/max@example\.com/g)?.length || 0, 0);

const linkedTikTok = {
  id: "tiktok-linked", kind: "tiktok", platform: "TikTok", label: "TikTok", subjectNoun: "Konto", idLabel: "TikTok-ID",
  values: { username: "@lukashammelink", displayName: "Lukas Hammelink", profileId: "1124124" },
  source: { id: "facebook-linked", label: "Facebook", subjectNoun: "Profil", title: "Lukas Hammelink", wasReported: true },
  relationType: "derived", relationLabel: "über diese Information ermittelt", relationBasis: ["displayName"],
  attributionAllowed: true, includeAssessment: true, assessmentMode: "relationship", status: "definite", style: "standard",
};
const linkedTikTokText = R.generateEntity(linkedTikTok);
assert.match(linkedTikTokText, /Facebook-Profil „Lukas Hammelink“/);
assert.match(linkedTikTokText, /übereinstimmenden Anzeigenamens „Lukas Hammelink“/);
assert.match(linkedTikTokText, /TikTok-Konto „@lukashammelink“/);
assert.match(linkedTikTokText, /belegen diesen Zusammenhang eindeutig/iu);
const probableLinkedTikTokText = R.generateEntity({ ...linkedTikTok, status: "probable" });
assert.match(probableLinkedTikTokText, /hoher Wahrscheinlichkeit für diesen Zusammenhang/iu);
assert.doesNotMatch(probableLinkedTikTokText, /eindeutig/iu);
const existenceLinkedTikTokText = R.generateEntity({ ...linkedTikTok, status: "existenceOnly" });
assert.match(existenceLinkedTikTokText, /nur den Rechercheweg/iu);
assert.doesNotMatch(existenceLinkedTikTokText, /hoher Wahrscheinlichkeit|belegen diesen Zusammenhang eindeutig/iu);
const customLinkedTikTokText = R.generateEntity({ ...linkedTikTok, customRelationBasis: ["gleiche Hochzeitsaufnahme"], relationBasis: ["displayName", "other"] });
assert.match(customLinkedTikTokText, /gleiche Hochzeitsaufnahme/iu);
const disconnectedTikTokText = R.generateEntity({ ...linkedTikTok, source: {}, relationType: "", relationLabel: "", relationBasis: [] });
assert.doesNotMatch(disconnectedTikTokText, /Facebook|Abgleich|übereinstimmenden Anzeigenamens/);
assert.match(disconnectedTikTokText, /Auf TikTok/);

const hiddenSource = R.generateEntity({ ...account, source: { id: "email-hidden", wasReported: false }, style: "standard" });
assert.equal(hiddenSource.includes("bekannten E-Mail-Adresse „max@example.com“"), true);
assert.equal(hiddenSource.includes("zuvor genannte E-Mail-Adresse"), false);
assert.equal(hiddenSource.includes("wurde die Recherche fortgeführt"), false);
assert.equal(hiddenSource.includes("wurde auf Instagram ein Profil"), true);
const recovery = R.generateEntity({ kind: 'genericAccount', platform: 'Facebook', status: 'existenceOnly', values: { email: 'qa@example.org', source: 'Kontowiederherstellung', description: 'Ein Konto ist vorhanden, ein Name wird nicht angezeigt.' }, relationBasis: ['email'] });
assert.match(recovery, /Kontowiederherstellung/);
assert.match(recovery, /Ein Konto ist vorhanden/);
assert.doesNotMatch(recovery, /Profil identifiziert|dieselbe E-Mail-Adresse hinterlegt/);

const manuallyOrdered = R.planParagraphs([chain[3], chain[0], chain[1]]);
assert.deepEqual(manuallyOrdered.flatMap((paragraph) => paragraph.moduleIds), ["domain", "email", "instagram"]);

const noInvented = R.generateEntity({ ...account, values: { username: "known_user" }, style: "detailed" });
assert.equal(noInvented.includes("Max Beispiel"), false);
assert.equal(noInvented.includes("max@example.com"), false);
assert.equal(noInvented.includes("IG-42"), false);

const manual = R.planParagraphs([{ ...account, id: "manual", manualText: "Manuell formulierter Text bleibt unverändert.", style: "standard" }]);
assert.equal(manual[0].text, "Manuell formulierter Text bleibt unverändert.");

const lint = R.analyze("Fundstelle wurde geprüft. Fundstelle wurde geprüft.", "probable");
assert.equal(lint.forbiddenTerms.length > 0, true);
assert.equal(lint.duplicateSentences.length > 0, true);
assert.deepEqual(R.analyze('Die Adresse lautet „https://beispiel.test/fundstelle/handle“.').forbiddenTerms, []);

const structuredFindings = {
  ipAddress: { ip:'192.0.2.14', ipVersion:'IPv4', provider:'Testnetz Nord' },
  hostname: { hostname:'post.beispiel.test', server:'Mailserver Nord', ip:'192.0.2.14' },
  fileHash: { hash:'a'.repeat(64), algorithm:'SHA-256', fileName:'qa-beleg.pdf' },
  technicalIdentifier: { identifier:'QA-42', identifierType:'Gerätekennung', context:'Testbestand Nord' },
  dnsRecord: { domain:'beispiel.test', recordType:'MX', recordValue:'10 post.beispiel.test' },
  whoisRecord: { domain:'beispiel.test', registrar:'Beispielregistrar', registeredTo:'Redacted for Privacy', period:'25.11.2026' },
  emailInfrastructure: { domain:'beispiel.test', hostname:'post.beispiel.test', ip:'192.0.2.14', provider:'Testnetz Nord' },
  vehicle: { manufacturer:'Beispielmotor', model:'Modell N2', plate:'QA-Z 42', color:'blau', vin:'TEST0000000000042', assignedTo:'Beispielbetrieb' },
  cryptoWallet: { wallet:'0x' + '1'.repeat(40), network:'Ethereum', reference:'Auskunft QA-12' },
  searchResult: { platform:'Beispiel-Suchdienst', query:'Nordufer', title:'Veranstaltung Nordufer', description:'Der Treffer nennt das Datum des Treffens.' },
  transactionReference: { platform:'Beispiel-Zahlungsdienst', identifier:'QA-PAY-42', period:'25.11.2026', description:'Im Beleg steht eine Zahlung von 20 Euro.' },
  dataBreach: { title:'Hinweis auf eine Datenoffenlegung', service:'Beispieldienst', period:'Herbst 2026',
    email:'qa@beispiel.test', username:'nordufer.qa', number:'+1 202 555 0142', dataTypes:'Kontaktdaten', referenceId:'QA-2026-17',
    description:'Der Quellenbericht nennt die E-Mail-Adresse als betroffene Angabe.' },
};
for (const [kind, values] of Object.entries(structuredFindings)) {
  const fact = { kind, style:'standard', includeAssessment:false, includeAllFindingDetails:true,
    values:{...values, internalNotes:'PRIVAT'}, fields:Object.entries(values).map(([key, value]) => ({key, value, label:key})) };
  for (const graphReport of [false, true]) {
    const text = R.generateEntity({...fact, graphReport});
    for (const value of Object.values(values)) assert.ok(text.includes(value), `${kind}: value missing: ${value}`);
    assert.doesNotMatch(text, /Dokumentiert sind folgende Angaben|PRIVAT/u, kind);
  }
  for (const [key, value] of Object.entries(values)) {
    assert.ok(R.generateEntity({...fact, values:{[key]:value}, fields:[]}).includes(value), `${kind}: single ${key}`);
  }
  assert.equal(R.generateEntity({...fact, values:{}, fields:[]}), '', kind);
}
const allCustomFields = ['Kundenkennung','Ort','Zeitraum','Weiterer Bezug'].map((key,i) => ({key,value:`QA-${i}`}));
const customComplete = R.generateEntity({ kind:'custom', values:{customFields:allCustomFields}, includeAllFindingDetails:true });
for (const {key,value} of allCustomFields) assert.ok(customComplete.includes(key) && customComplete.includes(value), value);
assert.equal(R.analyze("Das Profil ist eindeutig zuzuordnen.", "probable").contradictoryAssessment, true);
assert.equal(R.analyze(`${"Wort ".repeat(31).trim()}.`).longSentenceCount, 1);

const breach = R.generateEntity({ id: "breach", kind: "dataBreach", label: "Datenleck / Data Breach", subject: "der Eintrag", values: { title: "Bekanntes Datenleck", service: "Beispieldienst", email: "known@example.com", dataTypes: "E-Mail-Adresse und Benutzername", internalNotes: "Nicht in den Bericht übernehmen" }, status: "existenceOnly", relationBasis: [], style: "detailed" });
assert.equal(breach.includes("Beispieldienst"), true);
assert.equal(breach.includes("known@example.com"), true);
assert.equal(breach.includes("Nicht in den Bericht"), false);

const relatedFinding = R.generateEntity({
  ...account,
  style: "standard",
  additionalRelations: [{ sourceLabel: "Instagram-Profil", targetLabel: "Recherchebild", label: "Gleiches Bild" }],
});
assert.equal(relatedFinding.includes("Gleiches Bild"), true);
const customFact={...account,status:'existenceOnly',customRelationBasis:['identische Portfolioaufnahme'],additionalRelations:[{sourceLabel:'Ausgangsbeleg',targetLabel:'Profil',customRelationBasis:['gleicher Beschreibungstext']}]};
const customBefore=JSON.stringify(customFact),customText=R.generateEntity(customFact);
assert.match(customText,/Vom Bearbeiter angegebene Verknüpfungsmerkmale/);
assert.match(customText,/identische Portfolioaufnahme/);assert.match(customText,/gleicher Beschreibungstext/);
assert.doesNotMatch(customText,/eindeutig|hoher Wahrscheinlichkeit/);assert.equal(JSON.stringify(customFact),customBefore);

const researchImage = R.generateEntity({ id: "image", kind: "evidence", label: "Bild / Beleg", values: { title: "Profilbild", description: "Das Bild wurde auf der Profilseite angezeigt." }, researchObjectRole: "researchObject", includeAssessment: false, status: "existenceOnly", relationBasis: [], style: "standard" });
assert.equal(researchImage.includes("Recherchebild"), true);

const manualParagraph = R.planParagraphs([{ ...account, id: "manual-account", manualText: "Manuell geprüfter Berichtstext. Diese Ergänzung gehört sichtbar zum Bericht." }]);
assert.equal(manualParagraph[0].text, "Manuell geprüfter Berichtstext. Diese Ergänzung gehört sichtbar zum Bericht.");

for (const manualField of ["manualText", "hasCustomHeading"]) {
  const accountPair = socialChain.slice(0, 2).map(item => ({ ...item }));
  accountPair[1][manualField] = manualField === "manualText" ? "Manueller Zusatz muss erhalten bleiben." : true;
  accountPair[1].heading = "Meine eigene Überschrift";
  const parts = R.planParagraphs(accountPair);
  assert.equal(parts.length, 2, `${manualField} is a grouping boundary.`);
  assert.equal(parts[1].title, "Meine eigene Überschrift");
  if (manualField === "manualText") assert.equal(parts[1].text, accountPair[1].manualText);
  const webPair = chain.slice(2).map(item => ({ ...item }));
  webPair[1][manualField] = accountPair[1][manualField];
  assert.equal(R.planParagraphs(webPair).length, 2, `Web chain preserves ${manualField}.`);
}
const differentAccounts = [
  { ...account, id: "a", values: { username: "alice_qa" }, source: { id: "source-a" }, relationBasis: ["profileImage"], style: "detailed" },
  { ...account, id: "b", kind: "tiktok", platform: "TikTok", values: { username: "bob_qa" }, source: { id: "source-b" }, relationBasis: ["profileImage"], style: "detailed" },
];
assert.equal(R.planParagraphs(differentAccounts).length, 2, "Shared basis flags do not establish an inter-account relationship.");
differentAccounts[1].values.username = "alice_qa";
assert.equal(R.planParagraphs(differentAccounts).length, 2, "Same username without documented common source still stays separate.");
differentAccounts[1].source.id = "source-a";
differentAccounts[0].values.profileId = "IG-111";
differentAccounts[1].values.profileId = "TK-222";
const groupedFacts = R.planParagraphs(differentAccounts);
assert.equal(groupedFacts.length, 1);
assert.match(groupedFacts[0].text, /IG-111/);
assert.match(groupedFacts[0].text, /TK-222/);
assert.doesNotMatch(groupedFacts[0].text, /zusätzlich dasselbe Profilbild/);

console.log("Report-text generator, planning and language lint: ok");

// September 2026: factual fallbacks, empty inputs and private notes.
const personValues = [
  { name: "Leonard Muster" },
  { name: "Leonard Muster", birthDate: "03.05.1991" },
  { name: "Leonard Muster", address: "Musterstraße 12, Musterstadt" },
  { name: "Leonard Muster", birthDate: "03.05.1991", address: "Musterstraße 12, Musterstadt", occupation: "Fotograf", alias: "LM", number: "01234567", email: "lm@example.test" },
];
for (const values of personValues) {
  const text = R.generateEntity({ kind: "person", values, style: "detailed", includeAssessment: false });
  Object.values(values).forEach(value => assert(text.includes(value), `Missing person fact: ${value}`));
  assert.equal(R.analyze(text).forbiddenTerms.length, 0);
  for (const value of Object.values(personValues.at(-1)).filter(value => !Object.values(values).includes(value))) assert(!text.includes(value));
}
for (const values of [{}, { note: "Privat", internalNotes: "Privat" }, { canvasColor: "#ffffff" }]) {
  for (const kind of ["person", "custom", "email", "phone", "domain", "document", "evidence", "dataBreach", "instagram"]) {
    assert.equal(R.generateEntity({ kind, values, status: "probable" }), "", `${kind}: empty entity has no filler or assessment`);
  }
}
const customFields = ["Kundennummer", "E-Mail", "Zeitraum", "Kontakt"].map((key, i) => ({ key, value: `Prüfwert${i}` }));
for (const count of [0, 1, 4]) {
  const text = R.generateEntity({ kind: "custom", values: { title: "Kundenkonto Beispielshop", customFields: customFields.slice(0, count), note: "PRIVAT", internalNotes: "PRIVAT" }, style: "detailed", includeAssessment: false });
  assert.match(text, /Kundenkonto Beispielshop/);
  for (const field of customFields.slice(0, count)) { assert(text.includes(field.key)); assert(text.includes(field.value)); }
  assert.doesNotMatch(text, /PRIVAT|benutzerdefinierte Entität/);
}
for (const fact of [{ kind: "person", values: personValues.at(-1) }, { kind: "custom", values: { title: "Kundenkonto", customFields } }]) {
  const texts = ["short", "standard", "detailed"].map(style => R.generateEntity({ ...fact, style, status: "unresolved" }));
  assert(texts[2].length > texts[1].length && texts[1].length > texts[0].length);
  texts.forEach(text => { assert.doesNotMatch(text, /reichen.*nicht aus|eindeutig|hoher Wahrscheinlichkeit/, "Ohne Relation darf keine Zuordnungsbewertung entstehen."); });
}
for (const phrase of ["Personenentität", "Entität wurde angelegt", "Entität wurde erstellt", "der Recherche hinzugefügt", "dem Canvas hinzugefügt", "benutzerdefinierte Entität", "Node", "Datenfeld", "Datensatz", "Custom Entity"]) assert(R.analyze(phrase).forbiddenTerms.length, phrase);
assert.equal(R.planParagraphs([{ kind: "person", values: {}, heading: "Person" }]).length, 0);
for (const boundary of [{ hasEvidence: true }, { values: { ...socialChain[1].values, description: "Abweichender Name" } }, { status: "unresolved" }]) {
  assert.equal(R.planParagraphs([socialChain[0], { ...socialChain[1], ...boundary }]).length, 2);
}
const mentionOrder = R.planParagraphs([account, chain[0]]);
assert(!mentionOrder[0].text.includes("zuvor genannte"), "A later email cannot already have been mentioned");
const partialMention = R.createContext();
R.generateEntity({ id: "source", kind: "person", values: { name: "Leonard Muster" }, style: "short", status: "unresolved" }, partialMention);
assert(!R.generateEntity({ ...account, source: { id: "source" } }, partialMention).includes("zuvor genannte"), "Mentioning a person does not mean all of their fields were reported");
console.log("Factual person/custom fallbacks, style limits, empty entities, note isolation and planning boundaries: ok");
