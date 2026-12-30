// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
const STORAGE_KEY = "osint-berichtsbaukasten.project.v1";
const CASE_STORE_KEY = "osint-berichtsbaukasten.cases.v2";
let storageLoadFailed = false;
const reportGraphCaches = new WeakMap();
let reportGraphNoticeTimer = null;
let reportGraphGeneration = 0;
let reportGraphRequest = null;

function assertStorageWritable() {
  if (storageLoadFailed) throw new Error("Die lokale Ablage konnte nicht vollständig gelesen werden. Speichern ist zum Schutz der Originaldaten gesperrt. Bitte die Ablage sichern und wiederherstellen, bevor Sie weiterarbeiten.");
}

function errorText(error, fallback = "unbekannter Fehler") {
  const message = typeof error === "string" ? error : error?.message;
  if (typeof message === "string" && message.trim()) return message;
  const detail = error == null ? "" : String(error);
  return detail.trim() && detail !== "[object Object]" ? detail : fallback;
}

function writeCaseStore() {
  if (typeof DualReport !== "undefined" && DualReport.isClient) return;
  assertStorageWritable();
  localStorage.setItem(CASE_STORE_KEY, serializeWithoutBinaries(caseStore));
}
const PROFILE_STORE_KEY = "osint-berichtsbaukasten.profiles.v1";
const THEME_STORE_KEY = "osint-berichtsbaukasten.theme.v1";
const TEXT_GENERATION_STORE_KEY = "osint-berichtsbaukasten.text-generation.v1";
const ASSET_DB_NAME = "osint-berichtsbaukasten-assets";
const ASSET_DB_STORE = "assets";
const CASE_ROOT_ID = "case-information-root";
const CANVAS_WIDTH = 12000;
const CANVAS_HEIGHT = 8000;
const CANVAS_SCROLL_MARGIN = 800;
const canvasViewportOffset = { x: CANVAS_SCROLL_MARGIN, y: CANVAS_SCROLL_MARGIN };
const CANVAS_ORIGIN = { x: CANVAS_WIDTH / 2, y: CANVAS_HEIGHT / 2 };
const CANVAS_SCALE_MODE = CanvasViewport.scaleMode([
  globalThis.navigator?.userAgentData?.platform,
  globalThis.navigator?.platform,
  globalThis.navigator?.userAgent,
].filter(Boolean).join(" "));
const ROOT_LOGICAL_POSITION = { x: -135, y: -58 };
const REPORT_LAYOUT = Object.freeze({
  marginMm: Object.freeze({ top: 20, right: 21, bottom: 20, left: 21 }),
  font: "Arial",
  bodyPt: 10.5,
  headingPt: 11,
  titlePt: 17,
});
const STANDARD_ASSIGNMENT = "Mithilfe einer Open Source- / Social Media Recherche sollten mehr Informationen über die Person gesammelt werden.";
const relationOptions = [
  { key: "profileImage", label: "Übereinstimmendes Profilbild" },
  { key: "username", label: "Identischer Benutzername" },
  { key: "email", label: "Verknüpfte E-Mail-Adresse" },
  { key: "phone", label: "Übereinstimmende Rufnummer" },
  { key: "displayName", label: "Übereinstimmender Anzeigename" },
  { key: "url", label: "Identische oder verknüpfte URL" },
  { key: "organization", label: "Gemeinsamer Organisationsbezug" },
  { key: "location", label: "Übereinstimmender Ortsbezug" },
  { key: "identifier", label: "Übereinstimmende technische Kennung" },
  // Economic link (purchase, transfer, payment account). Never an identity feature.
  { key: "payment", label: "Bezahlt mit / durch" },
  { key: "other", label: "Sonstige übereinstimmende Merkmale" },
];
// Length limit of "Was führte zu diesem Fund?" at a connection. Declared with
// the other constants: normalizeProject() runs during start-up.
const RELATION_FINDING_MAX = 500;
const connectionLabelPresets = [
  "Gleiche E-Mail-Adresse",
  "Gleicher Benutzername",
  "Übereinstimmendes Profilbild",
  "Übereinstimmender Anzeigename",
  "Gemeinsamer Organisationsbezug",
];
const relationTypes = [
  { key: "derived", label: "Ergab sich aus / führte zu", arrow: "führte zu", report: "über diese Information ermittelt" },
  { key: "linked", label: "Verknüpft mit", arrow: "verknüpft mit", report: "verknüpft mit" },
  { key: "uses", label: "Verwendet", arrow: "verwendet", report: "verwendet" },
  { key: "belongsTo", label: "Gehört zu", arrow: "gehört zu", report: "gehört zu" },
  { key: "assignedTo", label: "Ist zugeordnet", arrow: "ist zugeordnet", report: "ist zugeordnet" },
  { key: "published", label: "Veröffentlichte", arrow: "veröffentlichte", report: "veröffentlichte" },
  { key: "locatedAt", label: "Befindet sich an", arrow: "befindet sich an", report: "befindet sich an" },
  { key: "registeredWith", label: "Registriert mit", arrow: "registriert mit", report: "registriert mit" },
  { key: "evidencedBy", label: "Belegt durch", arrow: "belegt durch", report: "belegt durch" },
  { key: "depicts", label: "Zeigt / bildet ab", arrow: "zeigt", report: "zeigt beziehungsweise bildet ab" },
  { key: "mentions", label: "Erwähnt", arrow: "erwähnt", report: "erwähnt" },
  { key: "communicatesWith", label: "Kommuniziert mit", arrow: "kommuniziert mit", report: "kommuniziert mit" },
  { key: "sameEntity", label: "Identisch mit", arrow: "identisch mit", report: "identisch mit" },
];

const caseFields = [
  { key: "caseNumber", label: "Referenznummer / Vorgangsnummer", placeholder: "z. B. 2026-001" },
  { key: "subject", label: "Gegen", placeholder: "Name oder Bezeichnung" },
  { key: "caseOfficer", label: "Verantwortliche Person", placeholder: "Name, Funktion" },
  { key: "department", label: "Organisation", placeholder: "z. B. Fachbereich Analyse" },
  { key: "author", label: "OSINT Recherche durch", placeholder: "Name, Funktion" },
  { key: "extension", label: "Durchwahl", placeholder: "Optional" },
  { key: "date", label: "Berichtsdatum", type: "date" },
  { key: "providedInfo", label: "Informationsgrundlage – eine Angabe pro Zeile", type: "textarea", placeholder: "Name: …\nGeburtsdatum: …\nAnschrift: …\nE-Mail-Adresse: …\nRufnummer: …" },
  { key: "standardAssignment", label: "Rechercheauftrag (anpassbar)", type: "textarea", placeholder: "Optional" },
  { key: "assignmentSupplement", label: "Ergänzung zum Standardauftrag", type: "textarea", placeholder: "Optional: zusätzliche konkrete Fragestellung oder Zielrichtung" },
];
const organizationProfileFields = [
  { key: "authority", label: "Institution", placeholder: "z. B. Fachbereich Sicherheit" },
  { key: "directorate", label: "Abteilung", placeholder: "Optional" },
  { key: "organizationalUnit", label: "Organisationseinheit", placeholder: "z. B. Team Recherche" },
  { key: "organizationExtra", label: "Zusätzliche Kopfzeile", placeholder: "Optional" },
];
const profileFieldKeys = ["caseOfficer", "department", "author", "extension", "standardAssignment", "assignmentSupplement", ...organizationProfileFields.map((field) => field.key)];

function normalizeProfileLogo(logo) {
  if (!logo || typeof logo !== "object") return null;
  const source = String(logo.dataUrl || logo.source || "").trim();
  if (!source || (!source.startsWith("data:image/") && !/^(?:\.\/)?assets\//.test(source))) return null;
  return {
    name: String(logo.name || "Organisationslogo"),
    type: String(logo.type || (source.startsWith("data:image/png") ? "image/png" : "image/jpeg")),
    ...(source.startsWith("data:") ? { dataUrl: source } : { source: source.replace(/^\.\//, "") }),
    width: Math.max(0, Number(logo.width) || 0),
    height: Math.max(0, Number(logo.height) || 0),
  };
}

function cloneProfileLogo(logo) {
  const normalized = normalizeProfileLogo(logo);
  return normalized ? { ...normalized } : null;
}

function profileLogoSource(logo) {
  const normalized = normalizeProfileLogo(logo);
  return localAssetSource(normalized?.dataUrl || normalized?.source || "");
}

const moduleTypes = {
  facebook: {
    label: "Facebook",
    icon: "f",
    fields: [
      { key: "profileName", label: "Profilname", placeholder: "Angezeigter Name" },
      { key: "profileId", label: "Facebook-ID", placeholder: "Numerische ID" },
      { key: "url", label: "Profil-URL", type: "url", placeholder: "https://www.facebook.com/…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  googleProfile: {
    label: "Google-Profil",
    icon: "G",
    fields: [
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Profilname" },
      { key: "email", label: "Verknüpfte E-Mail-Adresse", type: "email", placeholder: "name@example.org" },
      { key: "profileId", label: "Google-ID", placeholder: "Profil- oder Nutzer-ID" },
      { key: "url", label: "Profil-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  snapchat: {
    label: "Snapchat",
    icon: "S",
    fields: [
      { key: "username", label: "Benutzername", placeholder: "Benutzername des Kontos" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Name" },
      { key: "email", label: "Verknüpfte E-Mail-Adresse", type: "email", placeholder: "name@example.org" },
      { key: "url", label: "Profil-URL", type: "url", placeholder: "https://www.snapchat.com/add/…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  instagram: {
    label: "Instagram",
    icon: "I",
    fields: [
      { key: "username", label: "Benutzername", placeholder: "@benutzername" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Name" },
      { key: "profileId", label: "Instagram-ID", placeholder: "Numerische Profil-ID" },
      { key: "url", label: "Profil-URL", type: "url", placeholder: "https://www.instagram.com/…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  tiktok: {
    label: "TikTok",
    icon: "T",
    fields: [
      { key: "username", label: "Benutzername", placeholder: "@benutzername" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Name" },
      { key: "url", label: "Profil-URL", type: "url", placeholder: "https://www.tiktok.com/@…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  linkedin: {
    label: "LinkedIn",
    icon: "in",
    fields: [
      { key: "profileName", label: "Profilname", placeholder: "Name des Profils" },
      { key: "headline", label: "Angezeigte Tätigkeit", placeholder: "Berufsbezeichnung oder Unternehmen" },
      { key: "url", label: "Profil-URL", type: "url", placeholder: "https://www.linkedin.com/in/…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  xProfile: {
    label: "X",
    icon: "X",
    fields: [
      { key: "username", label: "Benutzername", placeholder: "@benutzername" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Name" },
      { key: "profileId", label: "X-ID", placeholder: "Numerische Profil-ID" },
      { key: "url", label: "Profil-URL", type: "url", placeholder: "https://x.com/…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  pinterest: {
    label: "Pinterest",
    icon: "P",
    fields: [
      { key: "username", label: "Benutzername", placeholder: "Benutzername" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Name" },
      { key: "url", label: "Profil-URL", type: "url", placeholder: "https://www.pinterest.de/…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  reddit: {
    label: "Reddit",
    icon: "r",
    fields: [
      { key: "username", label: "Benutzername", placeholder: "u/benutzername" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Name" },
      { key: "profileId", label: "Nutzer-ID", placeholder: "Technische Kennung, sofern bekannt" },
      { key: "url", label: "Profil-URL", type: "url", placeholder: "https://www.reddit.com/user/…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  telegram: {
    label: "Telegram",
    icon: "T",
    fields: [
      { key: "username", label: "Benutzername", placeholder: "@benutzername" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Name" },
      { key: "profileId", label: "Nutzer-/Kanal-ID", placeholder: "Technische Kennung" },
      { key: "url", label: "Profil- oder Kanal-URL", type: "url", placeholder: "https://t.me/…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  discord: {
    label: "Discord",
    icon: "D",
    fields: [
      { key: "username", label: "Benutzername", placeholder: "Benutzername" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Name" },
      { key: "profileId", label: "Nutzer-/Server-ID", placeholder: "Discord-Snowflake-ID" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  youtube: {
    label: "YouTube",
    icon: "▶",
    fields: [
      { key: "displayName", label: "Kanalname", placeholder: "Angezeigter Kanalname" },
      { key: "username", label: "Handle", placeholder: "@kanalname" },
      { key: "profileId", label: "Kanal-ID", placeholder: "UC…" },
      { key: "url", label: "Kanal-URL", type: "url", placeholder: "https://www.youtube.com/…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  github: {
    label: "GitHub",
    icon: "GH",
    fields: [
      { key: "username", label: "Benutzername / Organisation", placeholder: "GitHub-Handle" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Name" },
      { key: "profileId", label: "Account-ID", placeholder: "Numerische GitHub-ID" },
      { key: "url", label: "Profil-URL", type: "url", placeholder: "https://github.com/…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  teams: {
    label: "Microsoft Teams",
    icon: "T",
    fields: [
      { key: "email", label: "E-Mail-Adresse / Konto", type: "email", placeholder: "name@example.org" },
      { key: "displayName", label: "Anzeigename", placeholder: "In Teams angezeigter Name" },
      { key: "tenant", label: "Organisation / Mandant", placeholder: "Erkannte Organisation" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  microsoft: {
    label: "Microsoft-Konto",
    icon: "M",
    fields: [
      { key: "email", label: "E-Mail-Adresse", type: "email", placeholder: "name@example.org" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Kontoname" },
      { key: "accountId", label: "Konto-ID", placeholder: "Microsoft-Konto-ID" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  zoom: {
    label: "Zoom",
    icon: "Z",
    fields: [
      { key: "email", label: "Verknüpfte E-Mail-Adresse", type: "email", placeholder: "name@example.org" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Name" },
      { key: "meetingId", label: "Persönliche Meeting-ID", placeholder: "Meeting-ID" },
      { key: "url", label: "Profil- oder Meeting-URL", type: "url", placeholder: "https://zoom.us/…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  phone: {
    label: "Telefonnummer",
    icon: "☎",
    fields: [
      { key: "number", label: "Rufnummer", placeholder: "+49 …" },
      { key: "country", label: "Land / Vorwahl", placeholder: "Deutschland / +49" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter oder recherchierter Name" },
      { key: "source", label: "Quelle", placeholder: "Datenbank, Webseite oder Suchdienst" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
      { key: "assignedTo", label: "Gefundener Bezug", placeholder: "Name, Profil oder sonstige gefundene Zuordnung" },
      { key: "note", label: "Notiz", type: "textarea", placeholder: "Zusätzliche manuelle Feststellungen" },
    ],
  },
  email: {
    label: "E-Mail-Adresse",
    icon: "@",
    fields: [
      { key: "email", label: "E-Mail-Adresse", type: "email", placeholder: "name@example.org" },
      { key: "source", label: "Quelle", placeholder: "Suchmaschine, Plattform oder Datenbank" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
      { key: "linkedTo", label: "Gefundener Bezug", placeholder: "Verknüpftes Konto, Name oder Fundstelle" },
    ],
  },
  domain: {
    label: "Domain / Subdomain",
    icon: "⌁",
    fields: [
      { key: "domain", label: "Domain / Subdomain", placeholder: "sub.example.org" },
      { key: "registrar", label: "Registrar / Provider", placeholder: "Manuell festgestellter Anbieter" },
      { key: "source", label: "Abfragedienst", placeholder: "WHOIS, DNS, RIPE …" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
      { key: "registeredTo", label: "Gefundener Bezug", placeholder: "Registrierung, Betreiber oder Hosting-Zuordnung" },
      { key: "note", label: "Notiz", type: "textarea", placeholder: "Zusätzliche manuelle Feststellungen" },
    ],
  },
  ipAddress: {
    label: "IP-Adresse",
    icon: "IP",
    fields: [
      { key: "ip", label: "IP-Adresse", placeholder: "192.0.2.1 / 2001:db8::1" },
      { key: "ipVersion", label: "Version", placeholder: "IPv4 oder IPv6" },
      { key: "provider", label: "Provider / ASN", placeholder: "Manuell festgestellter Netzbetreiber" },
      { key: "source", label: "Quelle", placeholder: "RIPE, ARIN, Logdatei …" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "note", label: "Notiz", type: "textarea", placeholder: "Zusätzliche manuelle Feststellungen" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  hostname: {
    label: "Hostname / Server",
    icon: "H",
    fields: [
      { key: "hostname", label: "Hostname", placeholder: "host.example.org" },
      { key: "server", label: "Server / Dienst", placeholder: "Bezeichnung oder erkannter Dienst" },
      { key: "ip", label: "IP-Adresse", placeholder: "Zugeordnete IP-Adresse" },
      { key: "source", label: "Quelle", placeholder: "DNS, Zertifikat, Header …" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "note", label: "Notiz", type: "textarea", placeholder: "Zusätzliche manuelle Feststellungen" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  urlEntity: {
    label: "URL / Webseite",
    icon: "↗",
    fields: [
      { key: "title", label: "Bezeichnung", placeholder: "Seitentitel oder Beschreibung" },
      { key: "url", label: "URL", type: "url", placeholder: "https://…" },
      { key: "publisher", label: "Betreiber / Herausgeber", placeholder: "Person oder Organisation" },
      { key: "source", label: "Quelle / Herkunft", placeholder: "Rechercheweg oder Bereitstellung" },
      { key: "note", label: "Notiz", type: "textarea", placeholder: "Relevanter Inhalt" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  fileHash: {
    label: "Datei-Hash",
    icon: "#",
    fields: [
      { key: "hash", label: "Hashwert", placeholder: "SHA-256, SHA-1 oder MD5" },
      { key: "algorithm", label: "Algorithmus", placeholder: "SHA-256" },
      { key: "fileName", label: "Dateiname", placeholder: "Zugehörige Datei" },
      { key: "source", label: "Quelle", placeholder: "Fundstelle oder Bereitstellung" },
      { key: "note", label: "Notiz", type: "textarea", placeholder: "Zusätzliche manuelle Feststellungen" },
    ],
  },
  technicalIdentifier: {
    label: "Technische Kennung",
    icon: "ID",
    fields: [
      { key: "identifier", label: "Kennung", placeholder: "Geräte-, Werbe-, Sitzungs- oder sonstige ID" },
      { key: "identifierType", label: "Kennungstyp", placeholder: "IMEI, UUID, Werbe-ID …" },
      { key: "context", label: "Kontext / System", placeholder: "Plattform, Gerät oder Dienst" },
      { key: "source", label: "Quelle", placeholder: "Fundstelle oder Bereitstellung" },
      { key: "note", label: "Notiz", type: "textarea", placeholder: "Zusätzliche manuelle Feststellungen" },
    ],
  },
  person: {
    label: "Person",
    icon: "P",
    fields: [
      { key: "name", label: "Name", placeholder: "Vollständiger Name" },
      { key: "birthDate", label: "Geburtsdatum", type: "date" },
      { key: "address", label: "Anschrift", type: "textarea", placeholder: "Manuell dokumentierte Anschrift" },
      { key: "alias", label: "Alias", placeholder: "Dokumentierte weitere Namen" },
      { key: "number", label: "Telefonnummer", placeholder: "+49 …" },
      { key: "email", label: "E-Mail-Adresse", type: "email", placeholder: "name@example.org" },
      { key: "occupation", label: "Tätigkeit / Funktion", placeholder: "Beruf oder öffentliche Funktion" },
      { key: "source", label: "Quelle", placeholder: "Register, Webseite oder sonstige Quelle" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
      { key: "reference", label: "Gefundener Bezug", placeholder: "Registereintrag, Profilbezeichnung oder Tätigkeit" },
    ],
  },
  genericAccount: {
    label: "Weiteres Online-Konto",
    icon: "K",
    fields: [
      { key: "accountCategory", label: "Kontokategorie", placeholder: "Zahlungsdienst, Messenger, Marktplatz …" },
      { key: "platform", label: "Plattform / Dienst", placeholder: "z. B. GitHub, Reddit, Telegram …" },
      { key: "username", label: "Benutzername", placeholder: "Benutzername oder Handle" },
      { key: "displayName", label: "Anzeigename", placeholder: "Angezeigter Name" },
      { key: "profileId", label: "Konto- oder Profil-ID", placeholder: "Technische Kennung" },
      { key: "email", label: "Verknüpfte E-Mail-Adresse", type: "email", placeholder: "name@example.org" },
      { key: "number", label: "Verknüpfte Rufnummer", placeholder: "+49 …" },
      { key: "description", label: "Feststellung", type: "textarea", placeholder: "Sachlich dokumentierte Feststellung" },
      { key: "source", label: "Quelle", placeholder: "Rechercheweg oder Dienst" },
      { key: "url", label: "Profil-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  usernameEntity: {
    label: "Benutzername / Handle",
    icon: "@",
    fields: [
      { key: "username", label: "Benutzername", placeholder: "@benutzername" },
      { key: "platform", label: "Plattform / Kontext", placeholder: "Fundstelle oder verwendeter Dienst" },
      { key: "source", label: "Quelle", placeholder: "Suchdienst oder Rechercheweg" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  alias: {
    label: "Alias / Pseudonym",
    icon: "A",
    fields: [
      { key: "alias", label: "Alias oder Pseudonym", placeholder: "Festgestellte Namensvariante" },
      { key: "context", label: "Kontext", placeholder: "Wo und in welchem Zusammenhang verwendet" },
      { key: "source", label: "Quelle", placeholder: "Fundstelle" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  organization: {
    label: "Organisation / Unternehmen",
    icon: "O",
    fields: [
      { key: "organization", label: "Bezeichnung", placeholder: "Unternehmen, Verein oder Behörde" },
      { key: "registerId", label: "Register- oder Unternehmens-ID", placeholder: "Handelsregister, LEI …" },
      { key: "reference", label: "Gefundener Bezug", placeholder: "Funktion, Tätigkeit oder Verbindung" },
      { key: "source", label: "Quelle", placeholder: "Register oder Webseite" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  sourceEntity: {
    label: "Quelle / Webseite",
    icon: "Q",
    fields: [
      { key: "title", label: "Bezeichnung der Quelle", placeholder: "Webseite, Register, Artikel …" },
      { key: "url", label: "URL", type: "url", placeholder: "https://…" },
      { key: "publisher", label: "Betreiber / Herausgeber", placeholder: "Organisation oder Person" },
      { key: "reference", label: "Relevanter Inhalt", placeholder: "Kurze Beschreibung des Fundes" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  location: {
    label: "Ort / Geoposition",
    icon: "⌖",
    fields: [
      { key: "location", label: "Ort / Bezeichnung", placeholder: "Ort, Gebäude oder Gebiet" },
      { key: "coordinates", label: "Koordinaten", placeholder: "Breitengrad, Längengrad" },
      { key: "reference", label: "Gefundener Bezug", placeholder: "Warum ist der Ort relevant?" },
      { key: "source", label: "Quelle", placeholder: "Karte, Bild, Beitrag …" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  address: {
    label: "Anschrift",
    icon: "⌂",
    fields: [
      { key: "address", label: "Anschrift", placeholder: "Straße, Hausnummer, Ort" },
      { key: "assignedTo", label: "Gefundener Bezug", placeholder: "Person, Organisation oder Konto" },
      { key: "source", label: "Quelle", placeholder: "Register oder Fundstelle" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  vehicle: {
    label: "Fahrzeug",
    icon: "F",
    fields: [
      { key: "manufacturer", label: "Hersteller", placeholder: "Hersteller" },
      { key: "model", label: "Modell", placeholder: "Modell / Baureihe" },
      { key: "plate", label: "Kennzeichen", placeholder: "Amtliches Kennzeichen" },
      { key: "color", label: "Farbe", placeholder: "Farbe" },
      { key: "vin", label: "VIN / Fahrgestellnummer", placeholder: "Sofern bekannt" },
      { key: "assignedTo", label: "Gefundener Bezug", placeholder: "Person, Organisation oder Ort" },
      { key: "source", label: "Quelle", placeholder: "Bild, Beitrag oder Register" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
      { key: "note", label: "Notiz", type: "textarea", placeholder: "Weitere Merkmale" },
    ],
  },
  cryptoWallet: {
    label: "Krypto-Wallet / Blockchain",
    icon: "₿",
    fields: [
      { key: "wallet", label: "Wallet-Adresse / Transaktions-ID", placeholder: "Blockchain-Kennung" },
      { key: "network", label: "Netzwerk", placeholder: "Bitcoin, Ethereum …" },
      { key: "reference", label: "Festgestellter Bezug", placeholder: "Transaktion, Dienst oder Zuordnung" },
      { key: "source", label: "Abfragedienst", placeholder: "Blockchain-Explorer …" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  evidence: {
    label: "Bild / Beleg",
    icon: "B",
    fields: [
      { key: "title", label: "Bezeichnung", placeholder: "Screenshot, Foto oder sonstiger Beleg" },
      { key: "description", label: "Beschreibung", type: "textarea", placeholder: "Was ist auf dem Beleg erkennbar?" },
      { key: "source", label: "Quelle / Herkunft", placeholder: "Fundstelle oder bereitgestellte Datei" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  document: {
    label: "Dokument / Datei",
    icon: "D",
    fields: [
      { key: "title", label: "Dokumentbezeichnung", placeholder: "Dateiname oder Titel" },
      { key: "identifier", label: "Referenznummer / Dokument-ID", placeholder: "Kennung, Hash oder Versionsnummer" },
      { key: "publisher", label: "Herausgeber / Urheber", placeholder: "Organisation oder Person" },
      { key: "reference", label: "Relevanter Inhalt", placeholder: "Kurze Zusammenfassung" },
      { key: "source", label: "Quelle / Herkunft", placeholder: "Bereitstellung oder Fundstelle" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  media: {
    label: "Video / Medienbeleg",
    icon: "▶",
    fields: [
      { key: "title", label: "Medienbezeichnung", placeholder: "Dateiname oder Titel" },
      { key: "description", label: "Beschreibung", type: "textarea", placeholder: "Was ist in der Mediendatei zu sehen oder zu hören?" },
      { key: "source", label: "Quelle / Herkunft", placeholder: "Fundstelle oder bereitgestellte Datei" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  todoCard: { label: "Checkliste", icon: "☑", fields: [] },
  // Documentation uses one card type for every file or note.
  docCard: {
    label: "Kärtchen",
    icon: "▤",
    fields: [
      { key: "title", label: "Titel", placeholder: "Kurze Bezeichnung, z. B. Anzeige vom 03.03." },
      // Art des Schritts and the wording of the incoming arrow shape the report sentence.
      // Own entries are kept per case (investigation.vocabulary); the report words them neutrally.
      { key: "stepKind", label: "Art des Schritts", type: "select", options: () => docStepOptions() },
      { key: "arrowWording", label: "Pfeil hierher", type: "select", options: () => docArrowOptions(), onlyWithPredecessor: true },
      { key: "cardNote", label: "Notiz", type: "textarea", placeholder: "Was zeigt das, warum ist es wichtig – in eigenen Worten" },
      { key: "cardDate", label: "Datum", type: "date" },
      { key: "persons", label: "Beteiligte Personen", placeholder: "Namen, durch Komma getrennt" },
    ],
  },
  freeText: {
    label: "Freier Recherchebaustein",
    icon: "¶",
    fields: [
      { key: "heading", label: "Überschrift", placeholder: "Bezeichnung der Recherche" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
      { key: "text", label: "Berichtstext", type: "textarea", placeholder: "Frei formulierter Recherchefund" },
    ],
  },
  custom: {
    label: "Benutzerdefiniert",
    icon: "◆",
    fields: [
      { key: "customTypeName", label: "Eigener Typname", placeholder: "z. B. Forum-Beitrag oder Gerätenummer" },
      { key: "title", label: "Titel", placeholder: "Kurze Bezeichnung der Entität" },
      { key: "customIcon", label: "Icon / Kürzel", placeholder: "Optional, z. B. FB oder #" },
      { key: "customColor", label: "Canvas-Farbe", type: "color" },
      { key: "source", label: "Quelle", placeholder: "Fundstelle oder Bereitstellung" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "note", label: "Notiz", type: "textarea", placeholder: "Zusätzliche Beschreibung" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  searchResult: {
    label: "Suchanfrage / Suchtreffer",
    icon: "⌕",
    fields: [
      { key: "platform", label: "Suchmaschine / Dienst", placeholder: "Google, Bing oder weiterer Dienst" },
      { key: "query", label: "Suchanfrage", placeholder: "Verwendeter Suchbegriff" },
      { key: "title", label: "Trefferbezeichnung", placeholder: "Titel des relevanten Treffers" },
      { key: "description", label: "Relevanter Inhalt", type: "textarea", placeholder: "Sachliche Zusammenfassung" },
      { key: "url", label: "Treffer-URL", type: "url", placeholder: "https://…" },
      { key: "source", label: "Quelle", placeholder: "Ergebnisliste oder Rechercheweg" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  contentEntry: {
    label: "Beitrag / Kommentar",
    icon: "¶",
    fields: [
      { key: "platform", label: "Plattform / Community", placeholder: "Forum, Blog oder Bewertungsportal" },
      { key: "title", label: "Titel / Bezeichnung", placeholder: "Beitrag oder Kommentar" },
      { key: "username", label: "Veröffentlichender Benutzername", placeholder: "Benutzername, sofern vorhanden" },
      { key: "description", label: "Relevanter Inhalt", type: "textarea", placeholder: "Sachliche Zusammenfassung" },
      { key: "url", label: "Direktlink", type: "url", placeholder: "https://…" },
      { key: "source", label: "Quelle", placeholder: "Plattform oder Rechercheweg" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  dnsRecord: {
    label: "DNS-Eintrag",
    icon: "DNS",
    fields: [
      { key: "domain", label: "Domain / Name", placeholder: "example.org" },
      { key: "recordType", label: "Record-Typ", placeholder: "A, AAAA, MX, TXT …" },
      { key: "recordValue", label: "Wert", placeholder: "Dokumentierter DNS-Wert" },
      { key: "source", label: "Abfragedienst", placeholder: "DNS-Abfrage oder Dokumentation" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  whoisRecord: {
    label: "WHOIS-/Registrierungsdaten",
    icon: "W",
    fields: [
      { key: "domain", label: "Domain", placeholder: "example.org" },
      { key: "registrar", label: "Registrar", placeholder: "Dokumentierter Registrar" },
      { key: "registeredTo", label: "Registrierungsangabe", placeholder: "Nur tatsächlich sichtbare Angabe" },
      { key: "period", label: "Datum / Zeitraum", placeholder: "Registrierungs- oder Änderungsdatum" },
      { key: "source", label: "Abfragedienst", placeholder: "WHOIS- oder RDAP-Dienst" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  emailInfrastructure: {
    label: "E-Mail-Infrastruktur",
    icon: "MX",
    fields: [
      { key: "domain", label: "Domain", placeholder: "example.org" },
      { key: "hostname", label: "Mailserver / Hostname", placeholder: "mail.example.org" },
      { key: "ip", label: "IP-Adresse", placeholder: "Dokumentierte IP-Adresse" },
      { key: "provider", label: "Provider / Dienst", placeholder: "Festgestellter Anbieter" },
      { key: "source", label: "Quelle", placeholder: "DNS-, Header- oder Zertifikatsprüfung" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  transactionReference: {
    label: "Zahlungs-/Transaktionsreferenz",
    icon: "€",
    fields: [
      { key: "platform", label: "Zahlungsdienst / Netzwerk", placeholder: "Manuell dokumentierter Dienst" },
      { key: "identifier", label: "Transaktions- oder Referenz-ID", placeholder: "Vorhandene Referenz" },
      { key: "period", label: "Datum / Zeitraum", placeholder: "Soweit dokumentiert" },
      { key: "description", label: "Festgestellter Bezug", type: "textarea", placeholder: "Keine Transaktionen oder Zuordnungen vermuten" },
      { key: "source", label: "Quelle", placeholder: "Vorliegender Beleg oder Dienst" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
  dataBreach: {
    label: "Datenleck / Data Breach",
    icon: "DB",
    fields: [
      { key: "title", label: "Bezeichnung", placeholder: "Bezeichnung des Datenlecks" },
      { key: "service", label: "Betroffener Dienst / Plattform", placeholder: "Dienst oder Plattform" },
      { key: "period", label: "Datum / Zeitraum", placeholder: "Bekannter Zeitraum" },
      { key: "email", label: "E-Mail-Adresse", type: "email", placeholder: "name@example.org" },
      { key: "username", label: "Benutzername", placeholder: "Betroffener Benutzername" },
      { key: "number", label: "Telefonnummer", placeholder: "+49 …" },
      { key: "dataTypes", label: "Art der enthaltenen Daten", type: "textarea", placeholder: "Dokumentierte Datenarten" },
      { key: "referenceId", label: "ID / Referenz", placeholder: "Interne oder externe Referenz" },
      { key: "description", label: "Beschreibung / gefundener Bezug", type: "textarea", placeholder: "Sachliche Beschreibung der vorhandenen Information" },
      { key: "source", label: "Quelle", placeholder: "Quelle der bereits vorliegenden Information" },
      { key: "url", label: "Quellen-URL", type: "url", placeholder: "https://…" },
      { key: "internalNotes", label: "Notizen", type: "textarea", placeholder: "Interne Recherchehinweise", canvas: false, report: false },
      { key: "accessed", label: "Abrufzeitpunkt", type: "datetime-local" },
    ],
  },
};

const platformModuleTypes = new Set([
  "facebook", "googleProfile", "snapchat", "instagram", "tiktok", "linkedin", "xProfile", "pinterest",
  "reddit", "telegram", "discord", "youtube", "github", "genericAccount", "teams", "microsoft", "zoom",
]);
platformModuleTypes.forEach((type) => {
  const definition = moduleTypes[type];
  if (!definition.fields.some((field) => ["profileId", "accountId"].includes(field.key))) {
    const accessedIndex = definition.fields.findIndex((field) => field.key === "accessed");
    definition.fields.splice(accessedIndex < 0 ? definition.fields.length : accessedIndex, 0, { key: "profileId", label: "Profil- / Konto-ID", placeholder: "Plattformspezifische Kennung" });
  }
  if (!definition.fields.some((field) => field.key === "internalNotes")) {
    const accessedIndex = definition.fields.findIndex((field) => field.key === "accessed");
    definition.fields.splice(accessedIndex < 0 ? definition.fields.length : accessedIndex, 0, { key: "internalNotes", label: "Notizen", type: "textarea", placeholder: "Interne Recherchehinweise", canvas: false, report: false });
  }
});

const moduleCategories = [
  { label: "Social Media", types: ["facebook", "googleProfile", "snapchat", "instagram", "tiktok", "xProfile", "pinterest", "youtube"] },
  { label: "Communities", types: ["reddit", "discord"] },
  { label: "Beruf / Portfolio", types: ["linkedin", "github"] },
  { label: "Konten & Kommunikation", types: ["telegram", "teams", "microsoft", "zoom", "genericAccount", "email", "phone"] },
  { label: "Beiträge & Recherchetreffer", types: ["contentEntry", "searchResult"] },
  { label: "Technik & Kennungen", types: ["usernameEntity", "alias", "domain", "ipAddress", "hostname", "dnsRecord", "whoisRecord", "emailInfrastructure", "urlEntity", "fileHash", "technicalIdentifier", "cryptoWallet", "transactionReference"] },
  { label: "Personen & Strukturen", types: ["person", "organization", "address", "location", "vehicle"] },
  { label: "Quellen & Belege", types: ["sourceEntity", "dataBreach", "evidence", "media", "document"] },
  { label: "Arbeitsunterlagen", types: ["freeText", "custom"] },
];

const entityPresets = Object.freeze({
  threads: { label: "Threads", icon: "@", type: "genericAccount", category: "Social Media", values: { entityPresetLabel: "Threads", entityPresetIcon: "@", accountCategory: "Soziales Netzwerk", platform: "Threads" } },
  bluesky: { label: "Bluesky", icon: "B", type: "genericAccount", category: "Social Media", values: { entityPresetLabel: "Bluesky", entityPresetIcon: "B", accountCategory: "Soziales Netzwerk", platform: "Bluesky" } },
  mastodon: { label: "Mastodon", icon: "M", type: "genericAccount", category: "Social Media", values: { entityPresetLabel: "Mastodon", entityPresetIcon: "M", accountCategory: "Soziales Netzwerk", platform: "Mastodon" } },
  bereal: { label: "BeReal", icon: "B", type: "genericAccount", category: "Social Media", values: { entityPresetLabel: "BeReal", entityPresetIcon: "B", accountCategory: "Soziales Netzwerk", platform: "BeReal" } },
  vk: { label: "VK", icon: "VK", type: "genericAccount", category: "Social Media", values: { entityPresetLabel: "VK", entityPresetIcon: "VK", accountCategory: "Soziales Netzwerk", platform: "VK" } },
  knuddels: { label: "Knuddels", icon: "K", type: "genericAccount", category: "Communities", values: { entityPresetLabel: "Knuddels", entityPresetIcon: "K", accountCategory: "Community", platform: "Knuddels" } },
  tumblr: { label: "Tumblr", icon: "t", type: "genericAccount", category: "Communities", values: { entityPresetLabel: "Tumblr", entityPresetIcon: "t", accountCategory: "Community", platform: "Tumblr" } },
  line: { label: "LINE", icon: "L", type: "genericAccount", category: "Messenger", values: { entityPresetLabel: "LINE", entityPresetIcon: "L", accountCategory: "Messenger", platform: "LINE" } },
  wechat: { label: "WeChat", icon: "W", type: "genericAccount", category: "Messenger", values: { entityPresetLabel: "WeChat", entityPresetIcon: "W", accountCategory: "Messenger", platform: "WeChat" } },
  whatsappChannel: { label: "WhatsApp Channel", icon: "W", type: "genericAccount", category: "Messenger", values: { entityPresetLabel: "WhatsApp Channel", entityPresetIcon: "W", accountCategory: "Öffentlicher Kanal", platform: "WhatsApp" } },
  twitch: { label: "Twitch", icon: "T", type: "genericAccount", category: "Content / Creator", values: { entityPresetLabel: "Twitch", entityPresetIcon: "T", accountCategory: "Creator / Streaming", platform: "Twitch" } },
  soundcloud: { label: "SoundCloud", icon: "S", type: "genericAccount", category: "Content / Creator", values: { entityPresetLabel: "SoundCloud", entityPresetIcon: "S", accountCategory: "Creator / Musik", platform: "SoundCloud" } },
  flickr: { label: "Flickr", icon: "F", type: "genericAccount", category: "Beruf / Portfolio", values: { entityPresetLabel: "Flickr", entityPresetIcon: "F", accountCategory: "Portfolio", platform: "Flickr" } },
  behance: { label: "Behance", icon: "B", type: "genericAccount", category: "Beruf / Portfolio", values: { entityPresetLabel: "Behance", entityPresetIcon: "B", accountCategory: "Portfolio", platform: "Behance" } },
  steam: { label: "Steam", icon: "S", type: "genericAccount", category: "Gaming", values: { entityPresetLabel: "Steam", entityPresetIcon: "S", accountCategory: "Gaming", platform: "Steam" } },
  otherCommunity: { label: "Weitere Plattform / Community", icon: "@", type: "genericAccount", category: "Weitere Plattform", values: { entityPresetLabel: "Weitere Plattform / Community", entityPresetIcon: "@", accountCategory: "Community" } },
  paypal: { label: "PayPal", icon: "P", type: "genericAccount", category: "Online-Konten & Zahlungen", values: { entityPresetLabel: "PayPal", entityPresetIcon: "P", accountCategory: "Zahlungsdienst", platform: "PayPal" } },
  paymentAccount: { label: "Weiteres Zahlungskonto", icon: "€", type: "genericAccount", category: "Online-Konten & Zahlungen", values: { entityPresetLabel: "Zahlungskonto", entityPresetIcon: "€", accountCategory: "Zahlungsdienst" } },
  marketplace: { label: "Weiterer Marktplatz / Shop", icon: "M", type: "genericAccount", category: "Marktplätze & Shops", values: { entityPresetLabel: "Marktplatz / Online-Shop", entityPresetIcon: "M", accountCategory: "Marktplatz / Online-Shop" } },
  ebay: { label: "eBay", icon: "e", type: "genericAccount", category: "Marktplätze & Shops", values: { entityPresetLabel: "eBay", entityPresetIcon: "e", accountCategory: "Marktplatz", platform: "eBay" } },
  kleinanzeigen: { label: "Kleinanzeigen", icon: "K", type: "genericAccount", category: "Marktplätze & Shops", values: { entityPresetLabel: "Kleinanzeigen", entityPresetIcon: "K", accountCategory: "Marktplatz", platform: "Kleinanzeigen" } },
  amazon: { label: "Amazon", icon: "A", type: "genericAccount", category: "Marktplätze & Shops", values: { entityPresetLabel: "Amazon", entityPresetIcon: "A", accountCategory: "Online-Shop", platform: "Amazon" } },
  etsy: { label: "Etsy", icon: "E", type: "genericAccount", category: "Marktplätze & Shops", values: { entityPresetLabel: "Etsy", entityPresetIcon: "E", accountCategory: "Marktplatz", platform: "Etsy" } },
  whatsapp: { label: "WhatsApp", icon: "W", type: "genericAccount", category: "Messenger", values: { entityPresetLabel: "WhatsApp", entityPresetIcon: "W", accountCategory: "Messenger", platform: "WhatsApp" } },
  signal: { label: "Signal", icon: "S", type: "genericAccount", category: "Messenger", values: { entityPresetLabel: "Signal", entityPresetIcon: "S", accountCategory: "Messenger", platform: "Signal" } },
  messenger: { label: "Weiterer Messenger", icon: "M", type: "genericAccount", category: "Messenger", values: { entityPresetLabel: "Messenger-Konto", entityPresetIcon: "M", accountCategory: "Messenger" } },
  cloudStorage: { label: "Cloudspeicher / Filesharing", icon: "C", type: "genericAccount", category: "Weitere Online-Dienste", values: { entityPresetLabel: "Cloudspeicher / Filesharing", entityPresetIcon: "C", accountCategory: "Cloudspeicher / Filesharing" } },
  gaming: { label: "Gaming-Konto", icon: "G", type: "genericAccount", category: "Weitere Online-Dienste", values: { entityPresetLabel: "Gaming-Konto", entityPresetIcon: "G", accountCategory: "Gaming" } },
  streaming: { label: "Streaming-Dienst", icon: "▶", type: "genericAccount", category: "Weitere Online-Dienste", values: { entityPresetLabel: "Streaming-Konto", entityPresetIcon: "▶", accountCategory: "Streaming" } },
  dating: { label: "Dating-Plattform", icon: "♥", type: "genericAccount", category: "Weitere Online-Dienste", values: { entityPresetLabel: "Dating-Plattform", entityPresetIcon: "♥", accountCategory: "Dating" } },
  rating: { label: "Bewertungsportal", icon: "★", type: "genericAccount", category: "Weitere Online-Dienste", values: { entityPresetLabel: "Bewertungsportal", entityPresetIcon: "★", accountCategory: "Bewertungsportal" } },
  maps: { label: "Karten-/Ortsdienst", icon: "⌖", type: "genericAccount", category: "Weitere Online-Dienste", values: { entityPresetLabel: "Karten-/Ortsdienst", entityPresetIcon: "⌖", accountCategory: "Karten-/Ortsdienst" } },
});

function entityPickerOptions(keepType = "") {
  const presetsByCategory = Object.entries(entityPresets).reduce((groups, [key, preset]) => {
    (groups[preset.category] ||= []).push([key, preset]);
    return groups;
  }, {});
  return `${Object.entries(presetsByCategory).map(([category, presets]) => `<optgroup label="${escapeHtml(category)}">${presets.map(([key, preset]) => `<option value="preset:${key}">${escapeHtml(preset.label)}</option>`).join("")}</optgroup>`).join("")}${moduleTypeOptions("", keepType)}`;
}

function modulePresetKey(module) {
  if (module?.type !== "genericAccount" || !module.values?.entityPresetLabel) return "";
  return Object.keys(entityPresets).find(key => entityPresets[key].values.entityPresetLabel === module.values.entityPresetLabel) || "";
}

// Same choices as the canvas picker, with the module's current preset or type selected.
function entityTypeSelectOptions(module) {
  const presetKey = modulePresetKey(module);
  const selected = presetKey ? `preset:${presetKey}` : module.type;
  return entityPickerOptions(module.type).replace(`value="${selected}"`, `value="${selected}" selected`);
}

// Legacy-only types stay listed for the entity that already uses them (keepType).
function moduleTypeOptions(selectedType = "", keepType = selectedType) {
  return moduleCategories.map((category) => `<optgroup label="${escapeHtml(category.label)}">${category.types
    .filter(type => !["technicalIdentifier", "emailInfrastructure"].includes(type) || type === keepType)
    .map((type) => `<option value="${type}" ${selectedType === type ? "selected" : ""}>${escapeHtml(moduleTypes[type].label)}</option>`)
    .join("")}</optgroup>`).join("");
}

function moduleDataFields(module) {
  return moduleTypes[module.type].fields.filter(field => {
    if (["note", "notes", "internalNotes"].includes(field.key)) return false;
    if (field.onlyWithPredecessor && !module.values.derivedFromId) return false;
    // Phone linkage is useful for messengers, but not an empty default on every
    // creator/community preset. Existing populated values remain editable.
    if (module.type === "genericAccount" && module.values.entityPresetLabel && field.key === "number") {
      return Boolean(module.values.number) || module.values.accountCategory === "Messenger";
    }
    return true;
  });
}

function moduleCategoryForType(type) {
  return moduleCategories.find((category) => category.types.includes(type))?.label || "Sonstige";
}

function moduleDisplayLabel(module) {
  if (module?.type === "docCard") return docStepLabel(module) || ((module.images?.length || module.attachments?.length) ? "Datei" : "Notiz");
  return module?.type === "custom" && module.values.customTypeName?.trim()
    ? module.values.customTypeName.trim()
    : module?.values?.entityPresetLabel?.trim() || moduleTypes[module?.type]?.label || "Entität";
}

function moduleDisplayIcon(module) {
  return module?.type === "custom" && module.values.customIcon?.trim()
    ? module.values.customIcon.trim().slice(0, 3)
    : module?.values?.entityPresetIcon?.trim()?.slice(0, 3) || moduleTypes[module?.type]?.icon || "?";
}

function renderCanvasFilters() {
  elements.canvasCategoryFilter.innerHTML = `<option value="all">Alle Entitätsgruppen</option>${moduleCategories
    .map((category) => `<option value="${escapeHtml(category.label)}" ${canvasCategoryFilter === category.label ? "selected" : ""}>${escapeHtml(category.label)}</option>`)
    .join("")}`;
  elements.canvasSearchInput.value = canvasSearchQuery;
  updateCanvasFilterStatus();
}

// Paragraphs written in the document editor are report text, not research
// findings: they never appear on the Canvas, in its exports or as a source.
function isDocumentBlock(module) {
  return module?.type === "freeText" && module.values?.documentOnly === true;
}

// A chapter or sub-chapter from the document editor may consist of its heading only.
function isDocumentHeading(module) {
  return isDocumentBlock(module) && ["chapter", "sub", "intermediate"].includes(module.values.documentKind) && Boolean(String(module.values.reportHeading || "").trim());
}

function canvasModuleVisible(module) {
  if (isDocumentBlock(module)) return false;
  if (canvasCategoryFilter !== "all" && moduleCategoryForType(module.type) !== canvasCategoryFilter) return false;
  if (!canvasSearchQuery) return true;
  const customValues = Array.isArray(module.values.customFields) ? module.values.customFields.flatMap((field) => [field.key, field.value]) : [];
  const taskTexts = module.type === "todoCard" ? module.values.items.map(item => item.text)
    : module.type === "docCard" ? InvestigationReport.cardBlocks(module).flatMap(block => [block.title, block.cardNote, block.persons, block.cardDate]) : [];
  const searchable = [...taskTexts, moduleDisplayLabel(module), moduleTitle(module), ...Object.values(module.values || {}), ...customValues, module.type === "docCard" ? cardContentText(module) : ""]
    .filter((value) => typeof value === "string" || typeof value === "number")
    .join(" ")
    .toLocaleLowerCase("de-DE");
  return searchable.includes(canvasSearchQuery);
}

function updateCanvasFilterStatus() {
  const visible = project.modules.filter(canvasModuleVisible).length;
  const filtering = Boolean(canvasSearchQuery || canvasCategoryFilter !== "all");
  elements.canvasFilterStatus.textContent = filtering ? `${visible} von ${project.modules.length} Knoten sichtbar` : "Alle Knoten sichtbar";
}

function canvasLogicalPoint(clientX, clientY) {
  const rect = elements.graphSurface.getBoundingClientRect();
  return {
    x: (clientX - rect.left) / canvasZoom - CANVAS_ORIGIN.x,
    y: (clientY - rect.top) / canvasZoom - CANVAS_ORIGIN.y,
  };
}

function focusCanvasNode(id, { fitTarget = false } = {}) {
  if (fitTarget) {
    endCanvasWheelInteraction();
    stopCanvasViewportMotion();
  }
  ensureCanvasPositions();
  const position = graphNodeSurfacePosition(id);
  const module = project.modules.find((item) => item.id === id);
  if (id === CASE_ROOT_ID) openCaseDetails();
  selectedModuleId = module?.id || null;
  if (module) renderInspector();
  renderCanvas();
  let dimensions = graphNodeDimensions(id);
  const topInset = fitTarget && document.body.classList.contains('canvas-fullscreen') ? elements.canvasFocusToolbar.offsetHeight : 0;
  if (fitTarget) {
    // Overview navigation must leave the distant "show all" zoom behind.
    // Fit the target, not the whole graph, using the shared camera helpers.
    setCanvasZoom(Math.min(1,
      Math.max(100, elements.graphViewport.clientWidth - 80) / dimensions.width,
      Math.max(100, elements.graphViewport.clientHeight - topInset - 80) / dimensions.height));
    // CSS layout zoom (Windows) can change rounded font/layout dimensions.
    // Center the actual target at its final zoom, not its distant-view size.
    dimensions = graphNodeDimensions(id);
  }
  scrollCanvasTo({
    left: (position.x + dimensions.width / 2) * canvasZoom - elements.graphViewport.clientWidth / 2 + canvasViewportOffset.x,
    top: (position.y + dimensions.height / 2) * canvasZoom - (elements.graphViewport.clientHeight + topInset) / 2 + canvasViewportOffset.y,
    behavior: "instant",
  });
}

function focusCanvasLinkTarget(id) {
  const module = project.modules.find(item => item.id === id);
  if (!module) return;
  if (workView !== "canvas") setWorkView("canvas");
  if (!canvasModuleVisible(module)) {
    canvasSearchQuery = "";
    canvasCategoryFilter = "all";
    renderCanvasFilters();
  }
  focusCanvasNode(id, { fitTarget: true });
  elements.graphNodes.querySelector(`[data-graph-node="${CSS.escape(id)}"]`)
    ?.querySelector("button:not([disabled]), [tabindex]")?.focus({ preventScroll: true });
}

function explorerItemMarkup(id, icon, title, subtitle = "", file = false) {
  return `<button class="explorer-item ${file ? "file" : ""} ${selectedModuleId === id ? "active" : ""}" data-explorer-node="${escapeHtml(id)}"><span class="explorer-item-icon">${escapeHtml(icon)}</span><span class="explorer-item-text"><strong>${escapeHtml(title)}</strong>${subtitle ? `<small>${escapeHtml(subtitle)}</small>` : ""}</span></button>`;
}

function renderCaseExplorer() {
  if (!elements.caseExplorerTree) return;
  const findings = project.modules.filter((module) => !isDocumentBlock(module) && !module.values.canvasNote && module.type !== "freeText");
  const notes = project.modules.filter((module) => !isDocumentBlock(module) && (module.values.canvasNote || module.type === "freeText"));
  const files = project.modules.flatMap((module) => [
    ...module.images.map((file) => ({ module, file, icon: "IMG" })),
    ...(module.attachments || []).map((file) => ({ module, file, icon: attachmentExtension(file.name).slice(0, 4).toUpperCase() || "DAT" })),
  ]);
  const section = (label, items, open = true, lead = "") => `<details class="explorer-section" ${open ? "open" : ""}><summary>${escapeHtml(label)}<span class="explorer-count">${items.length}</span></summary><div class="explorer-items">${lead}${items.join("") || '<div class="canvas-context-empty">Noch keine Einträge</div>'}</div></details>`;
  elements.caseExplorerTree.innerHTML = `${isDocumentationCase() ? "" : explorerItemMarkup(CASE_ROOT_ID, "i", "Informationsgrundlage", caseDisplayTitle(project))}
    ${section(isDocumentationCase() ? "Kärtchen" : "Recherchefunde", findings.map((module) => explorerItemMarkup(module.id, moduleDisplayIcon(module), moduleTitle(module), moduleDisplayLabel(module))))}
    ${section("Dateien und Anhänge", files.map(({ module, file, icon }) => explorerItemMarkup(module.id, icon, file.name, isDocumentBlock(module) ? `Nur Bericht · ${usedReportHeading(module) || "Freier Absatz"}` : moduleTitle(module), true)), true,
      `<button type="button" class="explorer-gallery-button" data-open-evidence-gallery><span aria-hidden="true">▦</span>Beleggalerie öffnen</button>`)}
    ${section("Notizen", notes.map((module) => explorerItemMarkup(module.id, "¶", moduleTitle(module), "Canvas-Notiz")), false)}`;
  elements.caseExplorerTree.querySelectorAll("[data-explorer-node]").forEach((button) => button.addEventListener("click", () => {
    const id = button.dataset.explorerNode;
    const mod = project.modules.find((item) => item.id === id);
    if (isDocumentBlock(mod)) showReportDocumentBlock(id);
    else focusCanvasNode(id);
  }));
  elements.caseExplorerTree.querySelector("[data-open-evidence-gallery]")?.addEventListener("click", openEvidenceGallery);
}

function toggleCaseExplorer(force) {
  const view = captureCanvasView();
  const nextCollapsed = typeof force === "boolean" ? !force : !document.body.classList.contains("explorer-collapsed");
  document.body.classList.toggle("explorer-collapsed", nextCollapsed);
  elements.toggleExplorerButton.classList.toggle("active", !nextCollapsed);
  elements.fullscreenExplorerButton.classList.toggle("active", !nextCollapsed);
  restoreCanvasViewAfterLayout(view);
  requestAnimationFrame(renderCanvasEdges);
}

function updateCanvasMiniMapViewport() {
  if (!miniMapGeometry?.viewport.isConnected) return;
  const { minX, minY, scale, offsetX, offsetY, viewport } = miniMapGeometry;
  const viewX = (elements.graphViewport.scrollLeft - canvasViewportOffset.x) / canvasZoom - CANVAS_ORIGIN.x;
  const viewY = (elements.graphViewport.scrollTop - canvasViewportOffset.y) / canvasZoom - CANVAS_ORIGIN.y;
  viewport.setAttribute("x", offsetX + (viewX - minX) * scale);
  viewport.setAttribute("y", offsetY + (viewY - minY) * scale);
  viewport.setAttribute("width", Math.max(8, elements.graphViewport.clientWidth / canvasZoom * scale));
  viewport.setAttribute("height", Math.max(8, elements.graphViewport.clientHeight / canvasZoom * scale));
}

function renderCanvasMiniMap(viewportOnly = false) {
  if (!miniMapVisible || elements.canvasMiniMap.hidden) return;
  // Scrolling and zooming change only the visible rectangle, not node geometry.
  // Keep the SVG and avoid measuring every entity on each trackpad frame.
  if (viewportOnly && miniMapGeometry?.viewport.isConnected) {
    updateCanvasMiniMapViewport();
    return;
  }
  ensureCanvasPositions();
  const entries = [...(isDocumentationCase() ? [] : [CASE_ROOT_ID]), ...project.modules.filter(canvasModuleVisible).map((module) => module.id)].map((id) => {
    const position = graphNodePosition(id);
    const dimensions = graphNodeDimensions(id);
    return { id, x: position.x, y: position.y, width: dimensions.width, height: dimensions.height };
  });
  if (!entries.length) return;
  const minX = Math.min(...entries.map((item) => item.x)) - 120;
  const minY = Math.min(...entries.map((item) => item.y)) - 90;
  const maxX = Math.max(...entries.map((item) => item.x + item.width)) + 120;
  const maxY = Math.max(...entries.map((item) => item.y + item.height)) + 90;
  const logicalWidth = Math.max(500, maxX - minX);
  const logicalHeight = Math.max(320, maxY - minY);
  const mapWidth = 190;
  const mapHeight = 125;
  const scale = Math.min(mapWidth / logicalWidth, mapHeight / logicalHeight);
  const offsetX = (mapWidth - logicalWidth * scale) / 2;
  const offsetY = (mapHeight - logicalHeight * scale) / 2;
  const mapX = (value) => offsetX + (value - minX) * scale;
  const mapY = (value) => offsetY + (value - minY) * scale;
  const viewX = (elements.graphViewport.scrollLeft - canvasViewportOffset.x) / canvasZoom - CANVAS_ORIGIN.x;
  const viewY = (elements.graphViewport.scrollTop - canvasViewportOffset.y) / canvasZoom - CANVAS_ORIGIN.y;
  const viewWidth = elements.graphViewport.clientWidth / canvasZoom;
  const viewHeight = elements.graphViewport.clientHeight / canvasZoom;
  elements.canvasMiniMap.innerHTML = `<svg viewBox="0 0 ${mapWidth} ${mapHeight}" aria-label="Mini-Map des Canvas">${entries.map((item) => `<rect class="minimap-node ${item.id === CASE_ROOT_ID ? "root" : ""} ${item.id === selectedModuleId || selectedCanvasNodeIds.has(item.id) ? "selected" : ""}" x="${mapX(item.x)}" y="${mapY(item.y)}" width="${Math.max(3, item.width * scale)}" height="${Math.max(3, item.height * scale)}" rx="1.5"></rect>`).join("")}<rect class="minimap-viewport" x="${mapX(viewX)}" y="${mapY(viewY)}" width="${Math.max(8, viewWidth * scale)}" height="${Math.max(8, viewHeight * scale)}" rx="2"></rect></svg>`;
  elements.canvasMiniMap.onclick = (event) => {
    const rect = elements.canvasMiniMap.getBoundingClientRect();
    const logicalX = minX + ((event.clientX - rect.left - offsetX) / scale);
    const logicalY = minY + ((event.clientY - rect.top - offsetY) / scale);
    scrollCanvasTo({
      left: (logicalX + CANVAS_ORIGIN.x) * canvasZoom - elements.graphViewport.clientWidth / 2 + canvasViewportOffset.x,
      top: (logicalY + CANVAS_ORIGIN.y) * canvasZoom - elements.graphViewport.clientHeight / 2 + canvasViewportOffset.y,
      behavior: "smooth",
    });
  };
  miniMapGeometry = { minX, minY, scale, offsetX, offsetY, viewport: elements.canvasMiniMap.querySelector(".minimap-viewport") };
}

function scheduleMiniMapRender(viewportOnly = false) {
  if (!miniMapVisible) return;
  // A queued geometry change takes precedence over later scroll events.
  miniMapNeedsGeometry ||= !viewportOnly;
  // Group movement changes positions, not the view. Publish its map once on release.
  if (canvasGroupGeometry) return;
  if (miniMapFrame) return;
  miniMapFrame = requestAnimationFrame(() => {
    miniMapFrame = 0;
    if (canvasGroupGeometry) return;
    const rebuild = miniMapNeedsGeometry;
    miniMapNeedsGeometry = false;
    renderCanvasMiniMap(!rebuild);
  });
}

function toggleCanvasMiniMap() {
  miniMapVisible = !miniMapVisible;
  elements.canvasMiniMap.hidden = !miniMapVisible;
  elements.toggleMiniMapButton.classList.toggle("active", miniMapVisible);
  elements.fullscreenMiniMapButton.classList.toggle("active", miniMapVisible);
  if (miniMapVisible) renderCanvasMiniMap();
}

function hideCanvasContextMenu() {
  elements.canvasContextMenu.hidden = true;
  canvasContextPosition = null;
}

const edgeColors = { standard: "Standard", blue: "Blau", green: "Grün", yellow: "Gelb", orange: "Orange", red: "Rot", violet: "Violett", gray: "Grau" };
function safeEdgeColor(value) { return Object.hasOwn(edgeColors, value) ? value : "standard"; }
function edgeColorControl(value, extra = false) {
  return `<label class="field">Verbindungsfarbe<select data-edge-color="${extra ? 'extra' : 'primary'}">${Object.entries(edgeColors).map(([key,label]) => `<option value="${key}" ${safeEdgeColor(value) === key ? 'selected' : ''}>${label}</option>`).join('')}</select><span class="hint">Nur Darstellung – keine Änderung von Zuordnung oder Bericht.</span></label>`;
}
function setEdgeColor(id, extra, color) {
  const target = extra ? project.canvas.connections.find(item => item.id === id) : project.modules.find(item => item.id === id)?.values;
  if (!target) return;
  target[extra ? 'color' : 'edgeColor'] = safeEdgeColor(color);
  requestCanvasEdgesRender(); scheduleSave();
}
function showEdgeContextMenu(event, id, extra) {
  if (presentationMode) return;
  event.preventDefault(); event.stopPropagation();
  const connection = extra ? project.canvas.connections.find(item => item.id === id) : null;
  const module = project.modules.find(item => item.id === (extra ? connection?.targetId : id));
  if (!module) return;
  selectedModuleId = module.id; selectedEdgeTargetId = extra ? null : id; selectedExtraConnectionId = extra ? id : null;
  // Keep the open panel on the edge the menu refers to, never on a previous one.
  renderInspector(); requestCanvasEdgesRender();
  const menu = elements.canvasContextMenu;
  menu.innerHTML = `<strong>Verbindung</strong><div class="context-entity-actions"><button data-edge-action="edit">Verbindung bearbeiten</button><button class="danger" data-edge-action="remove">Verbindung lösen</button></div>${edgeColorControl(extra ? connection.color : module.values.edgeColor, extra)}`;
  menu.hidden = false;
  menu.style.left = `${Math.max(12,event.clientX)}px`; menu.style.top = `${Math.max(12,event.clientY)}px`;
  menu.querySelector('[data-edge-action="edit"]').onclick = () => { hideCanvasContextMenu(); openModuleDetails(module.id, 'relation'); };
  menu.querySelector('[data-edge-action="remove"]').onclick = () => { hideCanvasContextMenu(); extra ? removeExtraCanvasConnection(id) : removeCanvasConnection(id); };
  menu.querySelector('[data-edge-color]').onchange = event => { setEdgeColor(id,extra,event.target.value); if (selectedModuleId === module.id) renderInspector(); };
  requestAnimationFrame(() => {
    const box = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(12, Math.min(event.clientX, innerWidth - box.width - 12))}px`;
    menu.style.top = `${Math.max(12, Math.min(event.clientY, innerHeight - box.height - 12))}px`;
    menu.querySelector('button')?.focus();
  });
  renderCanvasEdges();
}

function duplicateCanvasModule(id) {
  duplicateCanvasSelection(selectedCanvasNodeIds.has(id) ? [...selectedCanvasNodeIds] : [id]);
}

function duplicateCanvasSelection(ids, source = project, offset = 42) {
  const copies = CanvasOrganization.cloneSelection(source, ids, createId, offset);
  if (!copies.modules.length) return;
  lastHistoryAt = 0;
  project.modules.push(...copies.modules);
  Object.assign(project.canvas.positions, copies.positions);
  project.canvas.connections.push(...copies.connections);
  selectedCanvasNodeIds = new Set(copies.modules.map(module => module.id));
  selectedModuleId = copies.modules.at(-1).id;
  selectedEdgeTargetId = null; selectedExtraConnectionId = null;
  renderModules(); renderInspector(); scheduleSave();
  showToast(`${copies.modules.length} Entität(en) dupliziert`);
}

function deleteCanvasModule(id) {
  deleteCanvasModules([id]);
}

function deleteCanvasModules(ids) {
  const removableIds = new Set(ids.filter((id) => id && id !== CASE_ROOT_ID && project.modules.some((module) => module.id === id)));
  if (!removableIds.size) return;
  const firstIndex = Math.min(...[...removableIds].map((id) => project.modules.findIndex((module) => module.id === id)).filter((index) => index >= 0));
  lastHistoryAt = 0;
  project.modules = project.modules.filter((module) => !removableIds.has(module.id));
  if (project.investigation?.evidence) {
    const remaining = project.investigation.evidence.filter(item => !removableIds.has(item.paragraphId));
    if (remaining.length) project.investigation.evidence = remaining;
    else delete project.investigation.evidence;
  }
  removableIds.forEach((id) => delete project.canvas.positions[id]);
  project.modules.forEach((item) => {
    if (Array.isArray(item.values.pinnedFindIds)) item.values.pinnedFindIds = item.values.pinnedFindIds.filter(id => !removableIds.has(id));
    if (!removableIds.has(item.values.derivedFromId)) return;
    item.values.derivedFromId = "";
    delete item.values.relationEvaluation;
    item.values.relationBasis = [];
    delete item.values.relationType;
    delete item.values.connectionFromSide;
    delete item.values.connectionToSide;
    delete item.values.connectionLabel;
    delete item.values.relationFinding;
    syncReportGraph({ notify: true });
  });
  project.canvas.connections = project.canvas.connections.filter((connection) => !removableIds.has(connection.sourceId) && !removableIds.has(connection.targetId));
  removableIds.forEach((id) => selectedCanvasNodeIds.delete(id));
  project.canvas.groups?.forEach(group => { group.members = group.members.filter(id => !removableIds.has(id)); });
  selectedExtraConnectionId = null;
  selectedEdgeTargetId = null;
  selectedModuleId = project.modules[firstIndex]?.id || project.modules[firstIndex - 1]?.id || null;
  if (removableIds.has(armedModuleDeleteId)) armedModuleDeleteId = null;
  clearTimeout(armedModuleDeleteTimer);
  renderModules();
  renderInspector();
  scheduleSave();
  showToast(removableIds.size === 1 ? "Entität entfernt" : `${removableIds.size} Entitäten entfernt`);
}

function armModuleDeletion(id, rerender) {
  if (armedModuleDeleteId === id) return true;
  armedModuleDeleteId = id;
  clearTimeout(armedModuleDeleteTimer);
  armedModuleDeleteTimer = setTimeout(() => {
    if (armedModuleDeleteId !== id) return;
    armedModuleDeleteId = null;
    rerender?.();
  }, 5000);
  rerender?.();
  showToast("Zum endgültigen Entfernen erneut bestätigen");
  return false;
}

function renderEntityContextMenu(id) {
  const module = project.modules.find((item) => item.id === id);
  if (!module) return;
  const deleteArmed = armedModuleDeleteId === id;
  elements.canvasContextMenu.innerHTML = `<div class="canvas-context-head"><strong>${escapeHtml(moduleDisplayLabel(module))} · ${escapeHtml(moduleTitle(module))}</strong></div>
    <div class="canvas-entity-actions">
      <button data-entity-action="edit"><span>✎</span>Bearbeiten</button>
      ${module.type === "todoCard" ? "" : '<button data-entity-action="connect"><span>↗</span>Verbindung erstellen</button>'}
      <button data-entity-action="duplicate"><span>⧉</span>Duplizieren</button>
      ${module.type === "todoCard" ? "" : '<button data-entity-action="evidence"><span>＋</span>Screenshot/Beleg hinzufügen</button>'}
      ${isDocumentationWorkCard(module) ? "" : '<button data-entity-action="report"><span>≡</span>Berichtsdaten bearbeiten</button>'}
      ${module.type === "person" && !isDocumentationCase() ? '<button data-entity-action="person">Personenübersicht öffnen</button>' : ""}
      ${selectedCanvasNodeIds.size > 1 ? '<button data-entity-action="group">Gruppe erstellen</button>' : ""}
      ${project.canvas.groups?.some(group => group.members.includes(id)) ? '<button data-entity-action="ungroup">Aus Gruppe entfernen</button>' : project.canvas.groups?.length ? '<button data-entity-action="join">Zu Gruppe hinzufügen</button>' : ""}
      <button class="danger ${deleteArmed ? "delete-armed" : ""}" data-entity-action="delete"><span>×</span>${deleteArmed ? "Wirklich löschen?" : "Löschen"}</button>
    </div>`;
  elements.canvasContextMenu.querySelectorAll("[data-entity-action]").forEach((button) => button.addEventListener("click", () => {
    const action = button.dataset.entityAction;
    if (action === "delete") {
      if (!armModuleDeletion(id, () => { if (!elements.canvasContextMenu.hidden) renderEntityContextMenu(id); })) return;
      hideCanvasContextMenu();
      deleteCanvasModule(id);
      return;
    }
    hideCanvasContextMenu();
    if (action === "edit") openModuleDetails(id, "data");
    else if (action === "connect") {
      selectedModuleId = id;
      connectingFromId = id;
      renderCanvas();
      showToast("Zielknoten anklicken oder Anschlusskreis dorthin ziehen");
    } else if (action === "duplicate") duplicateCanvasModule(id);
    else if (action === "evidence") {
      pendingAttachmentModuleId = id;
      elements.canvasFileInput.click();
    } else if (action === "report") openModuleDetails(id, "report");
    else if (action === "person") openResearchOverview("people", id);
    else if (action === "group") openCanvasGroupDialog();
    else if (action === "ungroup") removeNodeFromGroup(id);
    else if (action === "join") openGroupMembershipDialog(id);
  }));
}

function canvasGroupRects() {
  ensureCanvasPositions();
  const nodes = new Map([...elements.graphNodes.querySelectorAll('[data-graph-node]')].map(node => [node.dataset.graphNode, node]));
  return new Map(project.modules.map(module => {
    const node = nodes.get(module.id);
    // Mounted cards already have their enforced minimum size; don't remeasure
    // every child again just to refit a group after a geometry update.
    const size = node ? { width: node.offsetWidth, height: node.offsetHeight } : canvasNodeMinimums(module);
    return [module.id, { ...project.canvas.positions[module.id], width: node ? size.width : Math.max(size.width, Number(module.values.canvasWidth) || 0),
      height: node ? size.height : Math.max(size.height, Number(module.values.canvasHeight) || 0) }];
  }));
}

function fitCanvasGroups(rects = canvasGroupRects()) {
  project.canvas.groups ||= [];
  project.canvas.groups.forEach(group => Object.assign(group, CanvasOrganization.fitGroup(group, rects)));
}

function commitCanvasGroupChange(message) {
  lastHistoryAt = 0;
  renderCanvas();
  scheduleSave();
  showToast(message);
}

function smallCanvasDialog(title, content, onSubmit) {
  hideCanvasContextMenu();
  const dialog = document.createElement('dialog');
  dialog.className = 'canvas-action-dialog';
  dialog.innerHTML = `<form class="form-stack"><h2>${escapeHtml(title)}</h2>${content}<div class="inspector-actions"><button class="button primary" type="submit">Speichern</button><button class="button secondary" type="button" data-dialog-cancel>Abbrechen</button></div></form>`;
  document.body.append(dialog);
  dialog.querySelector('[data-dialog-cancel]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelector('form').onsubmit = event => { event.preventDefault(); if (onSubmit(new FormData(event.currentTarget)) !== false) dialog.close(); };
  const colorInput = dialog.querySelector('input[type="color"]');
  if (colorInput) {
    const updateColor = () => { dialog.querySelector('[data-color-preview]').style.backgroundColor = colorInput.value; dialog.querySelector('[data-color-value]').textContent = colorInput.value.toUpperCase(); };
    colorInput.addEventListener('input', updateColor); updateColor();
  }
  dialog.showModal();
  return dialog;
}

function openCanvasGroupDialog(groupId = '') {
  const group = project.canvas.groups?.find(item => item.id === groupId);
  const members = [...selectedCanvasNodeIds].filter(id => project.modules.some(m => m.id === id));
  if (!group && members.length < 2) return showToast('Zuerst mindestens zwei Entitäten mit Umschalt-Klick markieren.');
  smallCanvasDialog(group ? 'Gruppe bearbeiten' : 'Gruppe erstellen', `<label class="field">Name<input name="title" required maxlength="120" value="${escapeHtml(group?.title || '')}" placeholder="Zum Beispiel: Geschäftliches Umfeld" /></label><label class="field">Gruppenfarbe<span class="group-color-control"><input name="color" type="color" value="${escapeHtml(group?.color || '#6688aa')}" /><span class="group-color-preview" data-color-preview aria-hidden="true"></span><output data-color-value></output></span></label><p class="hint">Gruppen ordnen den Canvas. Sie erzeugen keine Personenzuordnung und keine Berichtsaussage.</p>`, data => {
    const title = String(data.get('title')).trim() || 'Gruppe', color = String(data.get('color'));
    if (group) { group.title = title; group.color = color; }
    else {
      project.canvas.groups ||= [];
      project.canvas.groups.forEach(g => { g.members = g.members.filter(id => !members.includes(id)); });
      const created = CanvasOrganization.fitGroup({ id: createId(), title, color, x: 0, y: 0, width: 240, height: 160, members }, canvasGroupRects(), true);
      project.canvas.groups.push(created);
    }
    commitCanvasGroupChange('Gruppe gespeichert');
  });
}

function removeNodeFromGroup(id) {
  project.canvas.groups?.forEach(g => { g.members = g.members.filter(member => member !== id); });
  commitCanvasGroupChange('Entität aus Gruppe entfernt');
}

function openGroupMembershipDialog(id) {
  smallCanvasDialog('Zu Gruppe hinzufügen', `<label class="field">Gruppe<select name="group">${(project.canvas.groups || []).map(g => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.title)}</option>`).join('')}</select></label>`, data => {
    const group = project.canvas.groups.find(g => g.id === data.get('group'));
    if (!group) return;
    project.canvas.groups.forEach(g => { g.members = g.members.filter(member => member !== id); });
    group.members.push(id);
    fitCanvasGroups();
    commitCanvasGroupChange('Entität zur Gruppe hinzugefügt');
  });
}

function renderCanvasGroups() {
  let layer = document.querySelector('#canvasGroups');
  if (!layer) { layer = document.createElement('div'); layer.id = 'canvasGroups'; elements.graphSurface.prepend(layer); }
  fitCanvasGroups();
  layer.innerHTML = project.canvas.groups.map(group => `<section class="canvas-group" data-canvas-group="${escapeHtml(group.id)}" style="left:${group.x + CANVAS_ORIGIN.x}px;top:${group.y + CANVAS_ORIGIN.y}px;width:${group.width}px;height:${group.height}px;--group-color:${group.color}"><header><button class="canvas-group-move" data-group-move="${escapeHtml(group.id)}" aria-label="Gruppe ${escapeHtml(group.title)} verschieben" title="Hier ziehen, um die Gruppe mit allen Entitäten zu verschieben">✥ Gruppe verschieben</button><strong title="${escapeHtml(group.title)}">${escapeHtml(group.title)}</strong><span>${group.members.length} ${isDocumentationCase() ? "Kärtchen" : "Entitäten"}</span><button data-group-edit="${escapeHtml(group.id)}" aria-label="Gruppe bearbeiten">✎</button><button data-group-remove="${escapeHtml(group.id)}" title="Gruppe auflösen; Entitäten bleiben erhalten" aria-label="Gruppe auflösen">×</button></header><button class="canvas-group-resize" data-group-resize="${escapeHtml(group.id)}" aria-label="Gruppenfläche vergrößern">◢</button></section>`).join('');
  layer.querySelectorAll('[data-group-move], [data-group-resize]').forEach(handle => handle.addEventListener('pointerdown', startCanvasGroupGesture));
  layer.querySelectorAll('[data-group-edit]').forEach(button => { button.onclick = () => openCanvasGroupDialog(button.dataset.groupEdit); });
  layer.querySelectorAll('[data-group-remove]').forEach(button => { button.onclick = () => {
    project.canvas.groups = project.canvas.groups.filter(g => g.id !== button.dataset.groupRemove);
    // Arrows to the dissolved group go with it.
    if (project.canvas.groupArrows) { project.canvas.groupArrows = project.canvas.groupArrows.filter(arrow => arrow.groupId !== button.dataset.groupRemove); if (!project.canvas.groupArrows.length) delete project.canvas.groupArrows; }
    commitCanvasGroupChange('Gruppe aufgelöst – Entitäten bleiben erhalten');
  }; });
}

function trackCanvasPointerGesture(event, move, finish) {
  const owner = project, pointerId = event.pointerId, captureTarget = event.currentTarget;
  let active = true, latest = event;
  const matches = next => next.pointerId === pointerId;
  const stop = (next = latest, cancelled = false) => {
    if (!active) return;
    active = false;
    activeCanvasGestures.delete(cancel);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("blur", onBlur);
    captureTarget?.removeEventListener("lostpointercapture", onCancel);
    if (captureTarget?.hasPointerCapture?.(pointerId)) captureTarget.releasePointerCapture(pointerId);
    // A completed gesture must never write into another case opened meanwhile.
    finish(next, cancelled, project === owner);
  };
  const onMove = next => {
    if (!matches(next)) return;
    if (project !== owner) { stop(next, true); return; }
    latest = next;
    move(next);
  };
  const onUp = next => { if (matches(next)) stop(next); };
  const onCancel = next => { if (matches(next)) stop(latest, true); };
  const onBlur = () => stop(latest, true);
  const cancel = () => stop(latest, true);
  activeCanvasGestures.add(cancel);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
  window.addEventListener("blur", onBlur);
  captureTarget?.addEventListener("lostpointercapture", onCancel);
  try { captureTarget?.setPointerCapture?.(pointerId); } catch { /* Synthetic events have no active native pointer. */ }
  return cancel;
}

function cancelCanvasGestures() {
  [...activeCanvasGestures].forEach(cancel => cancel());
  cancelCanvasPointerPan?.();
  canvasSpacePanning = false;
  elements.graphViewport.classList.remove("pan-ready");
}

function hasCanvasTextSelection() {
  const selection = window.getSelection();
  return Boolean(selection && !selection.isCollapsed && elements.graphViewport.contains(selection.anchorNode));
}

function hasDocumentTextSelection() {
  const selection = window.getSelection();
  return Boolean(selection && !selection.isCollapsed && String(selection).trim());
}

function clearCanvasTextSelection() {
  if (hasCanvasTextSelection()) window.getSelection().removeAllRanges();
}

function startCanvasGroupGesture(event) {
  if (event.button !== 0) return;
  event.preventDefault(); event.stopPropagation();
  const id = event.currentTarget.dataset.groupMove || event.currentTarget.dataset.groupResize;
  const group = project.canvas.groups.find(g => g.id === id);
  if (!group) return;
  const resizing = Boolean(event.currentTarget.dataset.groupResize), start = { ...group };
  const rects = canvasGroupRects(), nodes = new Map([...elements.graphNodes.querySelectorAll('[data-graph-node]')].map(n => [n.dataset.graphNode, n]));
  const box = event.currentTarget.closest('.canvas-group'), origin = { x: event.clientX, y: event.clientY };
  // The group gesture never resizes its cards. Reuse their dimensions instead of
  // forcing layout reads again after every position/SVG update.
  canvasGroupGeometry = new Map([CASE_ROOT_ID, ...nodes.keys()].map(nodeId => [nodeId, graphNodeDimensions(nodeId)]));
  let frame = 0, latest = origin, changed = false;
  const apply = () => {
    frame = 0;
    const dx = (latest.x - origin.x) / canvasZoom, dy = (latest.y - origin.y) / canvasZoom;
    changed ||= Math.abs(dx) + Math.abs(dy) > 2;
    if (resizing) {
      const size = CanvasOrganization.resizeGroup(start, start.width + dx, start.height + dy, rects);
      // Capture loss can finish a resize after a group edit replaced its DOM.
      // A geometry gesture must not restore old membership, title or color.
      group.width = size.width; group.height = size.height;
    }
    else {
      const x = start.x + dx;
      const y = start.y + dy;
      group.x = x; group.y = y;
      for (const member of group.members) {
        const r = rects.get(member); if (!r) continue;
        const position = { x: r.x + x - start.x, y: r.y + y - start.y };
        project.canvas.positions[member] = position;
        const node = nodes.get(member);
        if (node) { node.style.left = `${position.x + CANVAS_ORIGIN.x}px`; node.style.top = `${position.y + CANVAS_ORIGIN.y}px`; }
      }
    }
    box.style.left = `${group.x + CANVAS_ORIGIN.x}px`; box.style.top = `${group.y + CANVAS_ORIGIN.y}px`;
    box.style.width = `${group.width}px`; box.style.height = `${group.height}px`;
    requestCanvasEdgesRender();
  };
  const move = e => { if (e.pointerId !== event.pointerId) return; latest = { x: e.clientX, y: e.clientY }; if (!frame) frame = requestAnimationFrame(apply); };
  const stop = (_event, _cancelled, sameOwner) => {
    if (frame) cancelAnimationFrame(frame);
    if (!sameOwner) { canvasGroupGeometry = null; return; }
    apply();
    canvasGroupGeometry = null;
    requestCanvasEdgesRender();
    if (changed) { lastHistoryAt = 0; scheduleSave(); scheduleMiniMapRender(); }
  };
  trackCanvasPointerGesture(event, move, stop);
}

function renderCanvasContextMenu(query = "") {
  if (isDocumentationCase()) {
    elements.canvasContextMenu.innerHTML = `<div class="canvas-context-head"><strong>Im Canvas hinzufügen</strong></div>
    <div class="canvas-context-actions">
      <button type="button" data-context-card data-context-doc="card">▤ Kärtchen</button>
      <button type="button" data-context-doc="note">¶ Notiz</button>
      <button type="button" data-context-doc="todo">☑ Checkliste</button>
      <button type="button" data-context-doc="person">P Person</button>
      <button type="button" data-context-file>＋ Datei oder Bild</button>
    </div>
    <p class="canvas-context-empty">Dateien lassen sich auch direkt in den Graphen ziehen. Jede Datei wird ein Kärtchen mit Anlage-Nr.</p>`;
    const add = { card: addDocCard, note: createCanvasNote, todo: openChecklistDialog, person: position => addModule("person", position) };
    elements.canvasContextMenu.querySelectorAll("[data-context-doc]").forEach(button => {
      button.addEventListener("click", () => {
        const position = canvasContextPosition;
        hideCanvasContextMenu();
        add[button.dataset.contextDoc](position);
      });
    });
    elements.canvasContextMenu.querySelector("[data-context-file]").addEventListener("click", () => { pendingCanvasFilePoint = canvasContextPosition; hideCanvasContextMenu(); elements.canvasFileInput.click(); });
    return;
  }
  const normalized = query.trim().toLocaleLowerCase("de-DE");
  const presetMatches = Object.entries(entityPresets).filter(([, preset]) => !normalized || `${preset.label} ${preset.category}`.toLocaleLowerCase("de-DE").includes(normalized));
  const presetGroup = [...new Set(presetMatches.map(([, preset]) => preset.category))].map(category => `<div class="canvas-context-group"><strong>${escapeHtml(category)}</strong><div>${presetMatches.filter(([, preset]) => preset.category === category).map(([key, preset]) => `<button class="canvas-context-item" data-context-preset="${key}"><span>${escapeHtml(preset.icon)}</span>${escapeHtml(preset.label)}</button>`).join("")}</div></div>`).join("");
  const groups = moduleCategories.map((category) => {
    const types = category.types.filter((type) => !["freeText", "technicalIdentifier", "emailInfrastructure"].includes(type) && (!normalized || moduleTypes[type].label.toLocaleLowerCase("de-DE").includes(normalized)));
    if (!types.length) return "";
    return `<div class="canvas-context-group"><strong>${escapeHtml(category.label)}</strong><div>${types.map((type) => `<button class="canvas-context-item" data-context-type="${type}"><span>${escapeHtml(moduleTypes[type].icon)}</span>${escapeHtml(moduleTypes[type].label)}</button>`).join("")}</div></div>`;
  }).join("");
  elements.canvasContextMenu.innerHTML = `<div class="canvas-context-head"><strong>Im Canvas hinzufügen</strong><input type="search" data-context-search placeholder="Entität suchen …" value="${escapeHtml(query)}" /></div>
    <div class="canvas-context-actions"><button data-context-note>¶ Notiz</button><button type="button" data-context-todo>☑ Checkliste</button><button data-context-file>＋ Datei oder Bild</button></div>
    <div class="canvas-context-list">${presetGroup}${groups || (!presetGroup ? '<div class="canvas-context-empty">Keine passende Entität</div>' : "")}</div>`;
  elements.canvasContextMenu.querySelectorAll("[data-context-preset]").forEach((button) => button.addEventListener("click", () => {
    const position = canvasContextPosition;
    hideCanvasContextMenu();
    addEntitySelection(`preset:${button.dataset.contextPreset}`, position);
  }));
  elements.canvasContextMenu.querySelectorAll("[data-context-type]").forEach((button) => button.addEventListener("click", () => {
    const position = canvasContextPosition;
    hideCanvasContextMenu();
    addModule(button.dataset.contextType, position);
  }));
  elements.canvasContextMenu.querySelector("[data-context-note]").addEventListener("click", () => {
    const position = canvasContextPosition;
    hideCanvasContextMenu();
    createCanvasNote(position);
  });
  elements.canvasContextMenu.querySelector("[data-context-todo]").addEventListener("click", () => {
    const position = canvasContextPosition;
    hideCanvasContextMenu();
    openChecklistDialog(position);
  });
  elements.canvasContextMenu.querySelector("[data-context-file]").addEventListener("click", () => {
    pendingCanvasFilePoint = canvasContextPosition;
    hideCanvasContextMenu();
    elements.canvasFileInput.click();
  });
  const search = elements.canvasContextMenu.querySelector("[data-context-search]");
  search.addEventListener("input", () => {
    const value = search.value;
    renderCanvasContextMenu(value);
    const nextSearch = elements.canvasContextMenu.querySelector("[data-context-search]");
    nextSearch.focus();
    nextSearch.setSelectionRange(value.length, value.length);
  });
}

function openCanvasContextMenuAt(canvasX, canvasY, menuX = canvasX, menuY = canvasY) {
  canvasContextPosition = canvasLogicalPoint(canvasX, canvasY);
  renderCanvasContextMenu();
  elements.canvasContextMenu.hidden = false;
  elements.canvasContextMenu.style.left = `${Math.max(12, menuX)}px`;
  elements.canvasContextMenu.style.top = `${Math.max(12, menuY)}px`;
  requestAnimationFrame(() => {
    const bounds = elements.canvasContextMenu.getBoundingClientRect();
    elements.canvasContextMenu.style.left = `${Math.max(12, Math.min(menuX, window.innerWidth - bounds.width - 12))}px`;
    elements.canvasContextMenu.style.top = `${Math.max(12, Math.min(menuY, window.innerHeight - bounds.height - 12))}px`;
    elements.canvasContextMenu.querySelector("[data-context-search], [data-context-doc]")?.focus();
  });
}

function showCanvasContextMenu(event) {
  if (presentationMode || event.target.closest(".graph-node, .graph-edge-group, .canvas-focus-toolbar")) return;
  event.preventDefault();
  openCanvasContextMenuAt(event.clientX, event.clientY);
}

function showEntityContextMenu(event, id) {
  if (presentationMode || id === CASE_ROOT_ID) return;
  event.preventDefault();
  event.stopPropagation();
  selectedModuleId = id;
  if (!selectedCanvasNodeIds.has(id)) selectedCanvasNodeIds.clear();
  renderEntityContextMenu(id);
  elements.canvasContextMenu.hidden = false;
  elements.canvasContextMenu.style.left = `${Math.max(12, event.clientX)}px`;
  elements.canvasContextMenu.style.top = `${Math.max(12, event.clientY)}px`;
  requestAnimationFrame(() => {
    const bounds = elements.canvasContextMenu.getBoundingClientRect();
    elements.canvasContextMenu.style.left = `${Math.max(12, Math.min(event.clientX, window.innerWidth - bounds.width - 12))}px`;
    elements.canvasContextMenu.style.top = `${Math.max(12, Math.min(event.clientY, window.innerHeight - bounds.height - 12))}px`;
  });
  renderCanvas();
}

const desktopInvoke = window.__TAURI__?.core?.invoke
  ? (command, payload = {}) => window.__TAURI__.core.invoke(command, payload)
  : null;
const isDesktopApp = Boolean(desktopInvoke);
const desktopSaveDialog = window.__TAURI__?.dialog?.save || null;
const desktopOpenDialog = window.__TAURI__?.dialog?.open || null;
let textGenerationSettings = { provider: localStorage.getItem(TEXT_GENERATION_STORE_KEY) === "localLlm" ? "localLlm" : "ruleBased", model: null, runtimeAvailable: false, status: "missing" };

function serializeWithoutBinaries(value, spacing = 0) {
  return JSON.stringify(value, (key, item) => key === "dataUrl" ? undefined : item, spacing);
}

function cloneWithoutBinaries(value) {
  return JSON.parse(serializeWithoutBinaries(value));
}

function openAssetDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error("IndexedDB ist nicht verfügbar"));
    const request = indexedDB.open(ASSET_DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(ASSET_DB_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function indexedDbAsset(action, key, value) {
  const database = await openAssetDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(ASSET_DB_STORE, action === "get" ? "readonly" : "readwrite");
    const store = transaction.objectStore(ASSET_DB_STORE);
    const request = action === "get" ? store.get(key) : store.put(value, key);
    let result;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => { database.close(); resolve(result); };
    transaction.onabort = () => { database.close(); reject(transaction.error || new Error("Anlagenspeicherung abgebrochen")); };
    transaction.onerror = () => reject(transaction.error || new Error("Anlagenspeicherung fehlgeschlagen"));
  });
}

function projectAssets(item) {
  return item.modules.flatMap((module) => [
    ...module.images.map((asset) => ({ asset, category: "Screenshots" })),
    ...(module.attachments || []).map((asset) => ({ asset, category: "Belege" })),
  ]);
}

function localAssetSource(value) {
  const source = String(value || "");
  if (/^data:[\w.+/-]+(?:;charset=[\w-]+)?;base64,[a-z\d+/=\s]*$/i.test(source)) return source;
  // Only bundled assets, never absolute URLs, traversal, queries or redirects.
  if (/^(?:\.\/)?assets\/[a-z\d_./-]+$/i.test(source) && !source.split("/").includes("..")) return source;
  return "";
}

// WebKit (Safari, macOS-WebView) rejects fetch() of data: URLs above roughly
// 32–64 MiB with "Load failed". Embedded evidence is decoded directly instead,
// in 4-MiB slices, so large files still import, hash and preview.
function dataUrlResponse(url) {
  const comma = url.indexOf(",");
  const meta = url.slice(5, comma);
  const type = meta.split(";")[0] || "application/octet-stream";
  const body = url.slice(comma + 1).replace(/\s+/gu, "");
  const parts = [];
  for (let offset = 0; offset < body.length; offset += 4 * 1024 * 1024) {
    const text = atob(body.slice(offset, offset + 4 * 1024 * 1024));
    const bytes = new Uint8Array(text.length);
    for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index);
    parts.push(bytes);
  }
  return new Response(new Blob(parts, { type }), { headers: { "Content-Type": type } });
}

async function fetchLocalAsset(value) {
  const source = localAssetSource(value);
  if (!source) throw new Error("Externe oder ungültige Anlagenquelle wurde blockiert.");
  if (source.startsWith("data:")) {
    try { return dataUrlResponse(source); }
    catch { throw new Error("Eine eingebettete Anlage ist beschädigt und konnte nicht gelesen werden."); }
  }
  // Desktop HTML delivery includes CSP transformations. Use the original bytes
  // for legacy local HTML references, retaining the documented SHA-256.
  const transport = isDesktopApp && /^(?:\.\/)?assets\/demo\/[\w-]+\/[\w./-]+\.html$/.test(source)
    ? `${source}.source` : source;
  return fetch(transport, { redirect: "error" });
}

async function normalizeAssetDataUrl(asset) {
  if (!asset.dataUrl || asset.dataUrl.startsWith("data:")) return;
  const response = await fetchLocalAsset(asset.dataUrl);
  if (!response.ok) throw new Error(`Anlage konnte nicht gelesen werden (${response.status})`);
  asset.dataUrl = await readBlobAsDataUrl(await response.blob());
}

async function persistProjectAssets(item, assetPrefix = "") {
  for (const { asset, category } of projectAssets(item)) {
    assertStorageWritable();
    if (!asset.dataUrl || asset.storageRef) continue;
    const identical = projectAssets(item).find(({ asset: other }) => other !== asset && other.storageRef && other.dataUrl === asset.dataUrl);
    if (identical) { asset.storageRef = { ...identical.asset.storageRef }; continue; }
    await normalizeAssetDataUrl(asset);
    assertStorageWritable();
    const storageAssetId = assetPrefix ? `${assetPrefix}-${asset.id}` : asset.id;
    if (isDesktopApp) {
      const path = await desktopInvoke("save_case_asset", {
        caseId: item.id,
        category,
        assetId: storageAssetId,
        fileName: asset.name || "anlage",
        dataUrl: asset.dataUrl,
      });
      asset.storageRef = { kind: "desktop-file", path };
    } else {
      const key = `${item.id}/${storageAssetId}`;
      await indexedDbAsset("put", key, asset.dataUrl);
      asset.storageRef = { kind: "indexeddb", key };
    }
  }
}

async function hydrateProjectAssets(item) {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    await DualReport.hydrateAssets(item);
    return item;
  }
  for (const { asset } of projectAssets(item)) {
    await hydrateAsset(asset, item.id);
  }
  return item;
}

async function hydrateAsset(asset, caseId) {
  if (asset.dataUrl || !asset.storageRef) return asset;
  try {
    asset.dataUrl = asset.storageRef.kind === "desktop-file"
      ? await desktopInvoke("read_case_asset", { caseId, relativePath: asset.storageRef.path, mimeType: asset.type || "" })
      : await indexedDbAsset("get", asset.storageRef.key);
    asset.missing = !asset.dataUrl;
  } catch {
    asset.missing = true;
  }
  return asset;
}

function releasePersistedAssetData(item) {
  projectAssets(item).forEach(({ asset }) => {
    pdfPreviewCache.delete(asset);
    htmlPreviewCache.delete(asset);
    docxPreviewCache.delete(asset);
    textAttachmentCache.delete(asset);
    if (asset.storageRef) delete asset.dataUrl;
  });
}

async function persistProjectData(item, assetPrefix = "") {
  if (typeof DualReport !== "undefined" && DualReport.isClient) return;
  assertStorageWritable();
  await persistProjectAssets(item, assetPrefix);
  assertStorageWritable();
  if (isDesktopApp) {
    await desktopInvoke("save_case_project", { caseId: item.id, projectJson: serializeWithoutBinaries(item, 2) });
  }
}

function loadProfileStore() {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    return { version: 2, defaultProfileId: "", profiles: [], phrases: [] };
  }
  try {
    const parsed = JSON.parse(localStorage.getItem(PROFILE_STORE_KEY) || "null");
    if (parsed && Array.isArray(parsed.profiles)) return ProfileStore.normalizeStore(parsed, createId);
    if (parsed !== null) storageLoadFailed = true;
  } catch { storageLoadFailed = true; }
  return { version: 2, defaultProfileId: "", profiles: [], phrases: [] };
}

let profileStore = loadProfileStore();
let selectedProfileId = profileStore.defaultProfileId || profileStore.profiles[0]?.id || "";
let profileSaveQueue = Promise.resolve();

async function persistProfiles(store = profileStore) {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    await DualReport.rpc("saveProfiles", { store: JSON.parse(JSON.stringify(store)) });
    return;
  }
  assertStorageWritable();
  const snapshot = JSON.stringify(store);
  const save = profileSaveQueue.catch(() => {}).then(async () => {
    assertStorageWritable();
    if (isDesktopApp) await desktopInvoke("save_profiles", { profilesJson: snapshot });
    try { localStorage.setItem(PROFILE_STORE_KEY, snapshot); }
    catch (error) {
      if (!isDesktopApp) throw error;
      showToast("Profil nativ gespeichert; der lokale Übersichtscache konnte nicht aktualisiert werden.");
    }
  });
  // Also notify an open dual report window when profiles change in the main window.
  const finishProfiles = () => { if (typeof DualReport !== "undefined") DualReport.notifyHostProfilesUpdated(); };
  profileSaveQueue = save;
  try { await save; finishProfiles(); }
  catch (error) {
    elements.saveStatus.textContent = "Profil nicht gespeichert";
    showToast(`Profil konnte nicht gespeichert werden: ${errorText(error)}. Bitte erneut speichern.`);
    throw error;
  }
}

function defaultProfileValues() {
  const values = profileStore.profiles.find((profile) => profile.id === profileStore.defaultProfileId)?.values || {};
  return { ...values, logo: null, reportProfileId: profileStore.defaultProfileId || "" };
}

function caseProfileLogo(caseData = project.case) {
  const profileLogo = profileStore.profiles.find((profile) => profile.id === caseData.reportProfileId)?.values?.logo;
  return cloneProfileLogo(caseData.logo) || cloneProfileLogo(profileLogo);
}


// Old card-only cases use the same workflow as documentation with a report.
const CASE_MODES = {
  osint: { label: "OSINT-Recherche", short: "OSINT", description: "Sammle und verknüpfe Funde aus öffentlichen Quellen, etwa Online-Profile oder Webseiten. Erstelle daraus bei Bedarf einen Recherchebericht." },
  documentationReport: { label: "Dokumentation", short: "Dokumentation", description: "Halte fest, was du geprüft hast, etwa bei der Auswertung eines Chatverlaufs. Lege pro Schritt Dateien und Notizen ab und erstelle bei Bedarf einen Recherchebericht." },
};
const CASE_MODE_DEFAULT_KEY = "osint-berichtsbaukasten.case-mode-default.v1";
const canonicalCaseMode = mode => mode === "documentation" ? "documentationReport" : mode;
const caseMode = (item = project) => canonicalCaseMode(item?.mode) === "documentationReport" ? "documentationReport" : "osint";
const isDocumentationCase = (item = project) => caseMode(item) === "documentationReport";

function isDocumentationWorkCard(module, owner = project) {
  return module?.type === "todoCard" || (module?.type === "person" && isDocumentationCase(owner));
}
const storedCaseModeDefault = () => {
  try { return caseMode({ mode: localStorage.getItem(CASE_MODE_DEFAULT_KEY) }); }
  catch { return "osint"; }
};

const defaultProject = () => ({
  id: createId(),
  version: 6,
  updatedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  archived: false,
  mode: "osint",
  reportEnabled: true,
  investigation: { paragraphs: {}, results: "", assessment: "" },
  case: {
    caseNumber: "",
    subject: "",
    caseOfficer: "",
    department: "",
    author: "",
    extension: "",
    organization: "",
    authority: "",
    directorate: "",
    organizationalUnit: "",
    organizationExtra: "",
    date: new Date().toLocaleDateString("sv-SE"),
    providedInfo: "",
    standardAssignment: "",
    assignmentSupplement: "",
    ...defaultProfileValues(),
  },
  onboarding: false,
  modules: [],
  report: { intro: { text: "", provider: "manual" }, conclusion: { text: "", provider: "manual" }, includeEvidenceAppendix: true, includeConfidenceScores: false, transitions: [] },
  canvas: { positions: {}, connections: [], groups: [], coordinateVersion: 2, textScale: 1, rootColor: "#846b2f" },
});

// Keep the input only through desktop startup. Normalization supplies defaults
// for absent grades and timestamps that are not evidence of a saved change.
const startupSources = new Map();
function normalizeStartupProject(raw) {
  const item = normalizeProject(raw);
  if (isDesktopApp) startupSources.set(item, raw);
  return item;
}

let caseStore = loadCaseStore();
let projectIsDetached = false;
let project = caseStore.cases.find((item) => item.id === caseStore.activeCaseId) || caseStore.cases[0];
if (!project) {
  project = defaultProject();
  projectIsDetached = true;
}
let selectedModuleId = project.modules[0]?.id || null;
let selectedCanvasNodeIds = new Set();
let draggedModuleId = null;
let connectingFromId = null;
let selectedEdgeTargetId = null;
let selectedExtraConnectionId = null;
// "Verbindung lösen" appears where the user just pointed (e.g. after a context
// menu). It needs a second, deliberate click before a relation is removed.
let armedEdgeRemoveKey = null;
let armedEdgeRemoveTimer = null;
let dashboardTrashView = false;
let trashEntries = [];
let trashUsage = null;
let trashLoadError = "";
let trashLoading = false;
let trashMutationActive = false;
let dashboardArchiveView = false;
let armedModuleDeleteId = null;
let armedModuleDeleteTimer = null;
let inspectorTab = "data";
let workView = "canvas";

let reportRedactionSession = null;
let inspectorNarrativeProposal = null;
let localLlmGenerationActive = false;
const reportRedactionInstruction = "Formuliere den Bericht flüssiger und sachlich. Variiere die Satzanfänge, insbesondere statt wiederholt mit Ausgehend zu beginnen. Erhalte alle Fakten und Bewertungen.";
const reportRedactionDrafts = new Map();
let canvasZoom = 1;
let canvasZoomFrame = 0;
let canvasRenderFrame = 0;
let canvasEdgesFrame = 0;
let canvasGroupGeometry = null;
let pendingCanvasZoomFactor = 1;
let pendingCanvasZoomPoint = null;
let canvasPanFrame = 0;
let pendingCanvasPanX = 0;
let pendingCanvasPanY = 0;
let canvasWheelEndTimer = 0;
let canvasWheelMode = null;
let canvasZoomGestureAnchor = null;
let nativeCanvasGestureActive = false;
let nativeCanvasGestureStartZoom = 1;
let cancelCanvasPointerPan = null;
const activeCanvasGestures = new Set();
let canvasSpacePanning = false;
let canvasContextPosition = null;
let pendingCanvasFilePoint = null;
let pendingAttachmentModuleId = null;
const docxPreviewCache = new WeakMap();
const pdfPreviewCache = new WeakMap();
const htmlPreviewCache = new WeakMap();
let pdfJsPromise = null;
let miniMapVisible = false;
let miniMapFrame = 0;
let miniMapGeometry = null;
let miniMapNeedsGeometry = false;
let canvasNodeResizeObserver = null;
let presentationMode = false;
let presentationTargetId = null;
let suppressConnectClickUntil = 0;
let suppressNodeClickUntil = 0;
let canvasViewProjectId = "";
let saveTimer;
let noteSaveTimer;
let saveInFlight = null;
let saveQueued = false;
let toastTimer;
let canvasSearchQuery = "";
let canvasCategoryFilter = "all";
let undoStack = [];
let redoStack = [];
let historySnapshot = "";
let lastHistoryAt = 0;
let applyingHistory = false;

const elements = {
  caseForm: document.querySelector("#caseForm"),
  modulePalette: document.querySelector("#modulePalette"),
  reportCanvas: document.querySelector("#reportCanvas"),
  reportLayout: document.querySelector("#reportLayout"),
  reportContext: document.querySelector("#reportContext"),
  reportContextBody: document.querySelector("#reportContextBody"),
  reportContextZoom: document.querySelector("#reportContextZoom"),
  toggleReportContext: document.querySelector("#toggleReportContext"),
  inspector: document.querySelector("#inspector"),
  saveStatus: document.querySelector("#saveStatus"),
  themeSelect: document.querySelector("#themeSelect"),
  printReport: document.querySelector("#printReport"),
  toast: document.querySelector("#toast"),
  projectFileInput: document.querySelector("#projectFileInput"),
  previewOverlay: document.querySelector("#previewOverlay"),
  previewContent: document.querySelector("#previewContent"),
  caseDashboard: document.querySelector("#caseDashboard"),
  workspaceDesk: document.querySelector("#workspaceDesk"),
  workspaceDeskToggle: document.querySelector("#workspaceDeskToggle"),
  caseWorkarea: document.querySelector("#caseWorkarea"),
  caseGrid: document.querySelector("#caseGrid"),
  caseCounter: document.querySelector("#caseCounter"),
  caseSearchInput: document.querySelector("#caseSearchInput"),
  archiveFilterButton: document.querySelector("#archiveFilterButton"),
  caseModeFilter: document.querySelector("#caseModeFilter"),
  activeCaseTitle: document.querySelector("#activeCaseTitle"),
  activeCaseParallel: document.querySelector("#activeCaseParallel"),
  graphToolbar: document.querySelector("#graphToolbar"),
  canvasWorkbench: document.querySelector("#canvasWorkbench"),
  graphViewport: document.querySelector("#graphViewport"),
  graphScrollArea: document.querySelector("#graphScrollArea"),
  graphSurface: document.querySelector("#graphSurface"),
  graphEdges: document.querySelector("#graphEdges"),
  graphEdgeOverlay: document.querySelector("#graphEdgeOverlay"),
  graphNodes: document.querySelector("#graphNodes"),
  canvasFocusToolbar: document.querySelector("#canvasFocusToolbar"),
  focusCaseTitle: document.querySelector("#focusCaseTitle"),
  canvasZoomLabel: document.querySelector("#canvasZoomLabel"),
  presentationModeButton: document.querySelector("#presentationModeButton"),
  canvasTextSmallerButton: document.querySelector("#canvasTextSmallerButton"),
  canvasTextSizeButton: document.querySelector("#canvasTextSizeButton"),
  canvasTextLargerButton: document.querySelector("#canvasTextLargerButton"),
  fullscreenOriginButton: document.querySelector("#fullscreenOriginButton"),
  canvasSearchInput: document.querySelector("#canvasSearchInput"),
  canvasCategoryFilter: document.querySelector("#canvasCategoryFilter"),
  canvasFilterStatus: document.querySelector("#canvasFilterStatus"),
  canvasFileInput: document.querySelector("#canvasFileInput"),
  canvasQuickAddButton: document.querySelector("#canvasQuickAddButton"),
  canvasMiniMap: document.querySelector("#canvasMiniMap"),
  toggleMiniMapButton: document.querySelector("#toggleMiniMapButton"),
  fullscreenMiniMapButton: document.querySelector("#fullscreenMiniMapButton"),
  canvasContextMenu: document.querySelector("#canvasContextMenu"),
  caseExplorer: document.querySelector("#caseExplorer"),
  caseExplorerTree: document.querySelector("#caseExplorerTree"),
  toggleExplorerButton: document.querySelector("#toggleExplorerButton"),
  fullscreenExplorerButton: document.querySelector("#fullscreenExplorerButton"),
  closeExplorerButton: document.querySelector("#closeExplorerButton"),
  toggleCasePanelButton: document.querySelector("#toggleCasePanelButton"),
  toggleInspectorPanelButton: document.querySelector("#toggleInspectorPanelButton"),
  fullscreenReportButton: document.querySelector("#fullscreenReportButton"),
  undoButton: document.querySelector("#undoButton"),
  redoButton: document.querySelector("#redoButton"),
  fullscreenUndoButton: document.querySelector("#fullscreenUndoButton"),
  fullscreenRedoButton: document.querySelector("#fullscreenRedoButton"),
  previewReview: document.querySelector("#previewReview"),
  previewCasesButton: document.querySelector("#previewCasesButton"),
  exportResult: document.querySelector("#exportResult"),
  mediaPreviewOverlay: document.querySelector("#mediaPreviewOverlay"),
  mediaPreviewTitle: document.querySelector("#mediaPreviewTitle"),
  mediaPreviewContent: document.querySelector("#mediaPreviewContent"),
  closeMediaPreviewButton: document.querySelector("#closeMediaPreviewButton"),
  openCaseFolderButton: document.querySelector("#openCaseFolderButton"),
  profileOverlay: document.querySelector("#profileOverlay"),
  profileList: document.querySelector("#profileList"),
  profileForm: document.querySelector("#profileForm"),
  settingsOverlay: document.querySelector("#settingsOverlay"),
  wikiOverlay: document.querySelector("#wikiOverlay"),
  openWikiButton: document.querySelector("#openWikiButton"),
  aboutOverlay: document.querySelector("#aboutOverlay"),
  aboutDocument: document.querySelector("#aboutDocument"),
  phraseLibraryOverlay: document.querySelector("#phraseLibraryOverlay"),
  evidenceGalleryOverlay: document.querySelector("#evidenceGalleryOverlay"),
  caseSearchHits: document.querySelector("#caseSearchHits"),
  textProviderSelect: document.querySelector("#textProviderSelect"),
  localModelStatusBadge: document.querySelector("#localModelStatusBadge"),
  localModelName: document.querySelector("#localModelName"),
  localModelFile: document.querySelector("#localModelFile"),
  localModelPath: document.querySelector("#localModelPath"),
  selectLocalModelButton: document.querySelector("#selectLocalModelButton"),
  testLocalModelButton: document.querySelector("#testLocalModelButton"),
  removeLocalModelButton: document.querySelector("#removeLocalModelButton"),
  localModelFileInput: document.querySelector("#localModelFileInput"),
  localModelTestResult: document.querySelector("#localModelTestResult"),
};

const systemThemeMedia = window.matchMedia("(prefers-color-scheme: dark)");

applyTheme(localStorage.getItem(THEME_STORE_KEY) || document.documentElement.dataset.themePreference);
elements.themeSelect.addEventListener("change", () => applyTheme(elements.themeSelect.value, { persist: true }));
systemThemeMedia.addEventListener?.("change", () => {
  if (document.documentElement.dataset.themePreference === "system") applyTheme("system");
});

function loadCaseStore() {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    return { version: 6, activeCaseId: "", cases: [] };
  }
  try {
    const savedStore = localStorage.getItem(CASE_STORE_KEY);
    if (savedStore) {
      const candidate = JSON.parse(savedStore);
      if (!candidate || !Array.isArray(candidate.cases)) throw new Error("Ungültige Fallablage");
      const cases = Array.isArray(candidate.cases) ? candidate.cases.map(normalizeStartupProject) : [];
      return { version: 6, activeCaseId: candidate.activeCaseId || cases[0]?.id || "", cases };
    }
    const legacyDraft = localStorage.getItem(STORAGE_KEY);
    if (legacyDraft) {
      const migrated = normalizeStartupProject(JSON.parse(legacyDraft));
      return { version: 6, activeCaseId: migrated.id, cases: [migrated] };
    }
  } catch {
    // Never replace unreadable originals with an empty store on startup.
    storageLoadFailed = true;
  }
  return { version: 6, activeCaseId: "", cases: [] };
}

function normalizeReportDocument(candidate = {}) {
  return ReportWorkspace.normalizeDocument(candidate, createId);
}

function normalizeCanvasPositions(input) {
  if (input == null) return {};
  if (typeof input !== "object" || Array.isArray(input)) throw new Error("Ungültige Canvas-Positionen; Vorgang unverändert lassen.");
  const coordinate = value => {
    // Older exports may contain decimal strings. Convert them before any HTML
    // interpolation; never let imported CSS/markup become a node position.
    if ((typeof value !== "number" && typeof value !== "string") || String(value).trim() === ""
      || (typeof value === "string" && !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(value.trim()))
      || !Number.isFinite(Number(value)) || Math.abs(Number(value)) > Number.MAX_SAFE_INTEGER) {
      throw new Error("Ungültige Canvas-Koordinate; Vorgang unverändert lassen.");
    }
    return Number(value);
  };
  return Object.fromEntries(Object.entries(input).map(([id, position]) => {
    if (!position || typeof position !== "object" || Array.isArray(position)) throw new Error("Ungültige Canvas-Position; Vorgang unverändert lassen.");
    return [id, { x: coordinate(position.x), y: coordinate(position.y) }];
  }));
}

function validatePersistedProject(candidate) {
  const record = value => value && typeof value === "object" && !Array.isArray(value);
  const textFields = (value, keys) => keys.every(key => value?.[key] == null || typeof value[key] === "string");
  if (candidate?.canvas?.groupArrows != null && (!Array.isArray(candidate.canvas.groupArrows)
    || !candidate.canvas.groupArrows.every(arrow => record(arrow) && typeof arrow.sourceId === "string" && typeof arrow.groupId === "string" && (arrow.id == null || typeof arrow.id === "string")))) {
    throw new Error("Ungültige Pfeile zu Gruppen. Originaldaten bleiben unverändert.");
  }
  if (!record(candidate) || (candidate.case != null && !record(candidate.case))
    || (candidate.modules != null && !Array.isArray(candidate.modules))
    || (candidate.version != null && (!Number.isInteger(candidate.version) || candidate.version < 0 || candidate.version > 6))
    || (candidate.workspaceId != null && candidate.workspaceId !== "" && !ProfileStore.validWorkspaceId(candidate.workspaceId))
    || (candidate.templateId != null && !ProfileStore.validWorkspaceId(candidate.templateId))
    || (candidate.handover != null && !validCaseHandover(candidate.handover))
    || (candidate.reportEnabled != null && typeof candidate.reportEnabled !== "boolean")
    || (candidate.mode != null && !Object.hasOwn(CASE_MODES, canonicalCaseMode(candidate.mode)))
    || (candidate.investigation != null && !validInvestigation(candidate.investigation))
    || !textFields(candidate.case, [...caseFields, ...organizationProfileFields].map(field => field.key).concat(["organization", "reportProfileId", "assignment"]))) {
    throw new Error("Nicht unterstützte oder beschädigte Vorgangsdaten. Originaldaten bleiben unverändert.");
  }
  const pending = [[candidate, 0]];
  while (pending.length) {
    const [value, depth] = pending.pop();
    if (!value || typeof value !== "object") continue;
    if (depth > 64) throw new Error("Vorgangsdaten sind zu tief verschachtelt.");
    for (const [key, child] of Object.entries(value)) {
      if (["__proto__", "constructor", "prototype"].includes(key)) throw new Error("Unzulässiger Schlüssel in Vorgangsdaten.");
      if (child && typeof child === "object") pending.push([child, depth + 1]);
    }
  }
  const moduleIds = new Set(), assetIds = new Set();
  const customCriteria = values => (values?.customRelationBasis == null || (Array.isArray(values.customRelationBasis) && values.customRelationBasis.every(item => typeof item === 'string')))
    && (values?.customRelationBasisEnabled == null || (Array.isArray(values.customRelationBasisEnabled) && values.customRelationBasisEnabled.every(item => typeof item === 'boolean') && values.customRelationBasisEnabled.length === values.customRelationBasis?.length))
    && (values?.relationIncludeInReport == null || typeof values.relationIncludeInReport === 'boolean')
    && (values?.relationEvaluation == null || (record(values.relationEvaluation) && values.relationEvaluation.version === 1
      && typeof values.relationEvaluation.sourceId === 'string' && typeof values.relationEvaluation.targetId === 'string'
      && ['existenceOnly','unresolved','probable','definite'].includes(values.relationEvaluation.status)
      && (values.relationEvaluation.scope == null || ['relationship', 'accountHolder'].includes(values.relationEvaluation.scope))));
  for (const edge of candidate.canvas?.connections || []) if (!customCriteria(edge)) throw new Error('Ungültige eigene Verknüpfungsmerkmale. Originaldaten bleiben unverändert.');
  for (const module of candidate.modules || []) {
    if (!record(module) || !Object.hasOwn(moduleTypes, module.type)
      || (module.values != null && !record(module.values))
      || (module.id != null && (typeof module.id !== "string" || !module.id || module.id === "case-information-root" || moduleIds.has(module.id)))) {
      throw new Error("Unbekannter Bausteintyp, beschädigter Baustein oder doppelte ID. Vorgang wird nicht verändert.");
    }
    if (module.id) moduleIds.add(module.id);
    if (module.type === "docCard" && module.values?.blocks != null && (!Array.isArray(module.values.blocks)
      || !module.values.blocks.every(block => record(block) && textFields(block, ["id", "title", "stepKind", "cardNote", "cardDate", "persons"])))) {
      throw new Error("Ungültige Blöcke eines Kärtchens. Originaldaten bleiben unverändert.");
    }
    if (module.type === "todoCard" && (!textFields(module.values, ["title"])
      || (module.values?.items != null && (!Array.isArray(module.values.items)
        || !module.values.items.every(item => record(item) && textFields(item, ["text"])
          && (item.done == null || typeof item.done === "boolean")))))) {
      throw new Error("Ungültige Checkliste. Originaldaten bleiben unverändert.");
    }
    if (!customCriteria(module.values)) throw new Error('Ungültige eigene Verknüpfungsmerkmale. Originaldaten bleiben unverändert.');
    if (module.type === 'contentEntry' && module.values?.links != null && (!Array.isArray(module.values.links) || !module.values.links.every(link => record(link) && typeof link.url === 'string' && textFields(link, ['label'])))) throw new Error('Ungültige Linkliste. Originaldaten bleiben unverändert.');
    if (module.values?.reportTextProvenance != null && (!record(module.values.reportTextProvenance) || !textFields(module.values.reportTextProvenance, ['lastChange', 'manualSourceText', 'llmSourceText', 'operation', 'noteSourceText', 'reportSourceText']))) throw new Error('Ungültige Berichtstext-Herkunft. Originaldaten bleiben unverändert.');
    if (module.values?.reportManualFacts != null && (!Array.isArray(module.values.reportManualFacts) || !module.values.reportManualFacts.every(value => typeof value === 'string'))) throw new Error('Ungültige freigegebene Berichtsinformationen. Originaldaten bleiben unverändert.');
    if (module.values?.includeSource != null && typeof module.values.includeSource !== 'boolean') throw new Error('Ungültige Sichtbarkeit der Quelle. Originaldaten bleiben unverändert.');
    for (const field of ["images", "attachments"]) {
      if (module[field] != null && !Array.isArray(module[field])) throw new Error("Ungültige Anlagenliste.");
      for (const asset of module[field] || []) {
        if (!record(asset) || typeof asset.id !== "string" || !asset.id || assetIds.has(asset.id)) throw new Error("Ungültige oder doppelte Anlagen-ID.");
        if (!textFields(asset, ["name", "type", "sha256", "dataUrl", "caption"])) throw new Error("Ungültige Anlagenmetadaten. Originaldaten bleiben unverändert.");
        if (asset.includeInReport != null && typeof asset.includeInReport !== "boolean") throw new Error("Ungültige Berichtsauswahl einer Anlage. Originaldaten bleiben unverändert.");
        assetIds.add(asset.id);
      }
    }
  }
}

function normalizeProject(candidate) {
  validatePersistedProject(candidate);
  const fallback = defaultProject();
  const importedCase = candidate.case || {};
  const migratedCase = { ...fallback.case, ...importedCase, logo: cloneProfileLogo(importedCase.logo) };
  migratedCase.standardAssignment = typeof importedCase.standardAssignment === "string" ? importedCase.standardAssignment : STANDARD_ASSIGNMENT;
  if (!migratedCase.assignmentSupplement && importedCase.assignment && importedCase.assignment !== STANDARD_ASSIGNMENT) {
    migratedCase.assignmentSupplement = importedCase.assignment;
  }
  const normalizedProject = {
    id: candidate.id || createId(),
    version: 6,
    updatedAt: candidate.updatedAt || fallback.updatedAt,
    createdAt: candidate.createdAt || candidate.updatedAt || fallback.createdAt,
    archived: candidate.archived === true,
    ...(candidate.workspaceId ? { workspaceId: candidate.workspaceId } : {}),
    ...(candidate.templateId ? { templateId: candidate.templateId } : {}),
    ...(candidate.handover ? { handover: { lineageId: candidate.handover.lineageId, base: candidate.handover.base, seen: [...candidate.handover.seen],
      ...(candidate.handover.parallelFrom ? { parallelFrom: handoverAuthor(candidate.handover.parallelFrom) } : {}) } } : {}),
    onboarding: candidate.onboarding === true,
    mode: caseMode(candidate),
    // Kept on the wire for existing backups and handover hashes. UI availability follows the case mode.
    reportEnabled: candidate.reportEnabled !== false,
    investigation: normalizeInvestigation(candidate.investigation),
    case: migratedCase,
    report: normalizeReportDocument(candidate.report),
    canvas: {
      positions: normalizeCanvasPositions(candidate.canvas?.positions),
      connections: Array.isArray(candidate.canvas?.connections)
        ? candidate.canvas.connections.filter((connection) => connection && connection.sourceId && connection.targetId).map((connection) => ({
          ...connection,
          color: safeEdgeColor(connection.color),
          includeInReport: connection.includeInReport === true,
          customRelationBasis: Array.isArray(connection.customRelationBasis) ? connection.customRelationBasis.filter(value => typeof value === 'string') : [],
        }))
        : [],
      coordinateVersion: candidate.canvas?.coordinateVersion || 1,
      textScale: Number.isFinite(Number(candidate.canvas?.textScale))
        ? Math.max(.8, Math.min(1.3, Number(candidate.canvas.textScale)))
        : 1,
      rootColor: /^#[0-9a-f]{6}$/i.test(String(candidate.canvas?.rootColor || "")) ? candidate.canvas.rootColor : "#846b2f",
    },
    modules: Array.isArray(candidate.modules)
      ? candidate.modules
          .filter((module) => module && moduleTypes[module.type])
          .map((module, index) => {
            if (module.type === "todoCard") {
              const values = module.values || {};
              return {
                ...module, id: module.id || createId(), narrative: "", autoText: false,
                images: module.images || [], attachments: module.attachments || [],
                values: {
                  ...values, title: values.title ?? "", includeInReport: false,
                  items: (values.items || []).map(item => ({ ...item, text: item.text ?? "", done: item.done === true })),
                },
              };
            }
            let normalizedType = module.type;
            const migratedValues = { ...(module.values || {}) };
            migratedValues.edgeColor = safeEdgeColor(migratedValues.edgeColor);
            if (module.type === "domain" && migratedValues.target) {
              const looksLikeIp = /^(?:\d{1,3}\.){3}\d{1,3}$|:/.test(migratedValues.target);
              normalizedType = looksLikeIp ? "ipAddress" : "domain";
              migratedValues[looksLikeIp ? "ip" : "domain"] ||= migratedValues.target;
            }
            if (module.type === "vehicle") {
              migratedValues.plate ||= migratedValues.identifier || "";
            }
            if (normalizedType === "custom") {
              migratedValues.customFields = Array.isArray(migratedValues.customFields)
                ? migratedValues.customFields.filter((field) => field && typeof field === "object").map((field) => ({
                  id: field.id || createId(), key: String(field.key || ""), value: String(field.value || ""),
                  ...(typeof field.report === "boolean" ? { report: field.report } : {}),
                }))
                : [];
              migratedValues.canvasColor ||= migratedValues.customColor || "#123c66";
              migratedValues.customColor = migratedValues.canvasColor;
            }
            if (platformModuleTypes.has(normalizedType)) {
              migratedValues.profileId ||= migratedValues.accountId || "";
            }
            // Canonical internal note: merge once, retaining both original
            // contents when different. Retired keys must not re-enter reports.
            let internalNotes = String(migratedValues.internalNotes || "");
            for (const key of ["note", "notes", ...(module.type === "vehicle" ? ["description"] : [])]) {
              const legacy = String(migratedValues[key] || "");
              if (legacy.trim() && legacy.trim() !== internalNotes.trim() && !internalNotes.split(/\n\s*\n/).some(part => part.trim() === legacy.trim())) internalNotes = internalNotes.trim() ? `${internalNotes}\n\n${legacy}` : legacy;
              delete migratedValues[key];
            }
            migratedValues.internalNotes = internalNotes;
            const retiredReportFinding = migratedValues.includeReportFinding === true
              ? String(migratedValues.reportFinding || "").trim()
              : "";
            delete migratedValues.reportFinding;
            delete migratedValues.includeReportFinding;
            if (["evidence", "media", "document"].includes(normalizedType) || module.images?.length) {
              migratedValues.researchObjectRole = ["researchObject", "evidence", "reference"].includes(migratedValues.researchObjectRole)
                ? migratedValues.researchObjectRole
                : normalizedType === "evidence" ? "researchObject" : "evidence";
            }
            const normalized = {
              id: module.id || createId(),
              type: normalizedType,
              values: migratedValues,
              narrative: String(module.narrative || ""),
              autoText: module.autoText !== false,
              images: (Array.isArray(module.images) ? module.images : []).map(asset => ({ ...asset, includeInReport: asset.includeInReport !== false })),
              attachments: (Array.isArray(module.attachments) ? module.attachments : []).map(asset => ({ ...asset, includeInReport: asset.includeInReport !== false })),
            };
            // Documentation: only an explicit "Nur im Canvas" is stored.
            if (normalized.type === "docCard" && normalized.values.reportExcluded !== true) delete normalized.values.reportExcluded;
            if (normalized.type === "docCard" && Array.isArray(normalized.values.blocks)) {
              normalized.values.blocks = normalized.values.blocks.map(block => ({ id: block.id || createId(),
                ...Object.fromEntries(["title", "stepKind", "cardNote", "cardDate", "persons"].map(key => [key, String(block[key] ?? "")])) }));
              if (!normalized.values.blocks.length) delete normalized.values.blocks;
            }
            if (normalized.type === "docCard" && normalized.values.cardNoteHtml != null) {
              if (typeof normalized.values.cardNoteHtml === "string") normalized.values.cardNoteHtml = NoteEditor.sanitize(normalized.values.cardNoteHtml);
              else delete normalized.values.cardNoteHtml;
            }
            if (normalized.type === 'freeText' && normalized.values.canvasNote === true && typeof normalized.values.noteHtml === 'string') {
              normalized.values.noteHtml = NoteEditor.sanitize(normalized.values.noteHtml);
            }
            if (retiredReportFinding) {
              if (!normalized.narrative.includes(retiredReportFinding)) normalized.narrative = [normalized.narrative.trim(), retiredReportFinding].filter(Boolean).join(" ");
              normalized.autoText = false;
              normalized.values.narrativeProvider = "manual";
            }
            normalized.values.relationBasis = Array.isArray(normalized.values.relationBasis)
              ? normalized.values.relationBasis
              : [];
            normalized.values.customRelationBasis = Array.isArray(normalized.values.customRelationBasis)
              ? normalized.values.customRelationBasis.filter(value => typeof value === 'string') : [];
            if (normalized.values.reportTextProvenance) {
              const prior = normalized.values.reportTextProvenance;
              normalized.values.reportTextProvenance = {
                lastChange: ['manual', 'localLlm', 'ruleBased'].includes(prior.lastChange) ? prior.lastChange : normalized.values.narrativeProvider || 'manual',
                ...(typeof prior.manualSourceText === 'string' ? { manualSourceText: prior.manualSourceText } : {}),
                ...(typeof prior.llmSourceText === 'string' ? { llmSourceText: prior.llmSourceText } : {}),
                ...(['transform', 'noteMerge'].includes(prior.operation) ? { operation: prior.operation } : {}),
                ...(typeof prior.noteSourceText === 'string' ? { noteSourceText: prior.noteSourceText } : {}),
                ...(typeof prior.reportSourceText === 'string' ? { reportSourceText: prior.reportSourceText } : {}),
              };
            }
            normalized.values.researchOverviewVisibility = ['yes', 'no'].includes(normalized.values.researchOverviewVisibility)
              ? normalized.values.researchOverviewVisibility : 'auto';
            if (normalizedType === 'contentEntry') {
              const links = Array.isArray(normalized.values.links) ? normalized.values.links
                .filter(link => link && typeof link.url === 'string')
                .map(link => ({ url: link.url, label: typeof link.label === 'string' ? link.label : '' })) : [];
              const legacyUrl = String(normalized.values.url || '');
              if (legacyUrl && !links.some(link => link.url === legacyUrl)) links.unshift({ url: legacyUrl, label: '' });
              normalized.values.links = links;
              normalized.values.url = links[0]?.url || '';
            }
            normalized.values.relationType = normalized.values.derivedFromId === CASE_ROOT_ID
              ? "derived"
              : normalized.values.derivedFromId && relationTypes.some((item) => item.key === normalized.values.relationType)
                ? normalized.values.relationType
                : normalized.values.derivedFromId ? "derived" : "";
            normalized.values.includeAccessed = normalized.values.includeAccessed === true;
            normalized.values.includeInReport = normalized.values.includeInReport !== false;
            normalized.values.narrativeStyle = ReportText.normalizeStyle(normalized.values.narrativeStyle);
            normalized.values.narrativeVariant = Number.isInteger(Number(normalized.values.narrativeVariant))
              ? Math.max(0, Number(normalized.values.narrativeVariant))
              : 0;
            normalized.values.localLlmInstruction = String(normalized.values.localLlmInstruction || "").slice(0, 2000);
            normalizeRelationFinding(normalized.values, "relationFinding");
            normalized.values.attributionStatus = normalized.values.attributionStatus
              || (normalized.values.probableMatch === false ? "definite" : normalized.values.probableMatch === true ? "probable" : "unresolved");
            const minimums = canvasNodeMinimums(normalized);
            if (Number.isFinite(Number(normalized.values.canvasWidth))) normalized.values.canvasWidth = Math.max(minimums.width, Number(normalized.values.canvasWidth));
            if (Number.isFinite(Number(normalized.values.canvasHeight))) normalized.values.canvasHeight = Math.max(minimums.height, Number(normalized.values.canvasHeight));
            return normalized;
          })
      : [],
  };
  normalizedProject.canvas.groups = CanvasOrganization.normalizeGroups(candidate.canvas?.groups, normalizedProject.modules);
  // Documentation: arrows from a card to a whole group, kept only while both exist.
  {
    const groupIds = new Set(normalizedProject.canvas.groups.map(group => group.id));
    const cards = new Set(normalizedProject.modules.filter(module => module.type === "docCard").map(module => module.id));
    const seen = new Set();
    const arrows = (Array.isArray(candidate.canvas?.groupArrows) ? candidate.canvas.groupArrows : [])
      .filter(arrow => cards.has(arrow.sourceId) && groupIds.has(arrow.groupId) && !seen.has(`${arrow.sourceId}>${arrow.groupId}`) && seen.add(`${arrow.sourceId}>${arrow.groupId}`))
      .map(arrow => ({ id: arrow.id || createId(), sourceId: arrow.sourceId, groupId: arrow.groupId }));
    if (arrows.length) normalizedProject.canvas.groupArrows = arrows;
  }
  normalizedProject.modules.forEach(module => {
    if (module.type === 'person' && Object.hasOwn(module.values, 'pinnedFindIds')) module.values.pinnedFindIds = CanvasOrganization.normalizePinnedFinds(module.values.pinnedFindIds, normalizedProject.modules, module.id);
  });
  // Edge selection, editing and report relations are keyed by connection id.
  // Imported data without (or with duplicate) ids would share one hit target.
  const connectionIds = new Set();
  normalizedProject.canvas.connections.forEach(edge => {
    if (typeof edge.id !== 'string' || !edge.id.trim() || connectionIds.has(edge.id)) edge.id = createId();
    connectionIds.add(edge.id);
    normalizeRelationFinding(edge, "finding");
  });
  normalizedProject.canvas.connections.forEach(edge => {
    if (!edge.personAssessment) return;
    const assessment = CanvasOrganization.normalizeAssessment(edge.personAssessment, normalizedProject.modules, edge.sourceId, edge.targetId);
    // Invalid or orphaned review data must not become an affirmative ownership edge.
    edge.personAssessment = assessment || { status: 'rejected', reason: `Zuordnung unvollständig – erneut prüfen. ${String(edge.personAssessment.reason || '').slice(0, 1900)}`, evidenceIds: [], updatedAt: '' };
    edge.relationType = assessment && assessment.status !== 'rejected' ? 'assignedTo' : 'linked';
    edge.includeInReport = false;
  });
  return normalizedProject;
}

// "Was führte zu diesem Fund?" at a connection: plain text, at most
// RELATION_FINDING_MAX characters; an empty value is not stored.
function normalizeRelationFinding(holder, key) {
  if (!holder || !Object.hasOwn(holder, key)) return;
  const value = typeof holder[key] === "string" ? holder[key].replace(/\s+/gu, " ").trim().slice(0, RELATION_FINDING_MAX) : "";
  if (value) holder[key] = value; else delete holder[key];
}

function createId() {
  return globalThis.crypto?.randomUUID?.() || `module-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDate(value, includeTime = false) {
  if (!value) return "";
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(includeTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(date);
}

function valueOrPlaceholder(value, placeholder = "–") {
  return value?.trim?.() ? value.trim() : placeholder;
}

function sentenceValue(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}


function attributionLabel(module) {
  return {
    existenceOnly: "Nur Existenz",
    unresolved: "Nicht belastbar zuordenbar",
    probable: "Hohe Wahrscheinlichkeit",
    definite: "Eindeutig zugeordnet",
  }[module.values.attributionStatus] || "Hohe Wahrscheinlichkeit";
}

function confidenceAssessment(module) {
  return {
    existenceOnly: { level: 0, label: "Nur Existenz – keine Zuordnung" },
    unresolved: { level: 1, label: "Nicht belastbar zugeordnet" },
    probable: { level: 2, label: "Hohe Wahrscheinlichkeit" },
    definite: { level: 3, label: "Eindeutig zugeordnet" },
  }[module?.values?.attributionStatus] || { level: 2, label: "Hohe Wahrscheinlichkeit" };
}

function entityNoun(type) {
  return {
    facebook: "Facebook-Profil",
    googleProfile: "Google-Profil",
    snapchat: "Snapchat-Konto",
    instagram: "Instagram-Profil",
    tiktok: "TikTok-Konto",
    linkedin: "LinkedIn-Profil",
    xProfile: "X-Profil",
    pinterest: "Pinterest-Profil",
    reddit: "Reddit-Konto",
    telegram: "Telegram-Konto",
    discord: "Discord-Konto",
    youtube: "YouTube-Kanal",
    github: "GitHub-Konto",
    teams: "Microsoft-Teams-Konto",
    microsoft: "Microsoft-Konto",
    zoom: "Zoom-Konto",
    phone: "Rufnummer",
    email: "E-Mail-Adresse",
    domain: "Domain",
    ipAddress: "IP-Adresse",
    hostname: "Hostname",
    urlEntity: "Webseite",
    fileHash: "Datei-Hash",
    technicalIdentifier: "technische Kennung",
    person: "Person",
    genericAccount: "Online-Konto",
    searchResult: "Suchtreffer",
    contentEntry: "Beitrag oder Kommentar",
    dnsRecord: "DNS-Eintrag",
    whoisRecord: "Registrierungsangaben",
    emailInfrastructure: "E-Mail-Infrastruktur",
    transactionReference: "Zahlungs- oder Transaktionsreferenz",
    usernameEntity: "Benutzernamen",
    alias: "Alias/Pseudonym",
    organization: "Organisations- oder Unternehmenseintrag",
    sourceEntity: "Quelleneintrag",
    location: "Orts- oder Geopositionseintrag",
    address: "Anschrifteintrag",
    vehicle: "Fahrzeug- oder Kennzeicheneintrag",
    cryptoWallet: "Wallet- oder Blockchain-Eintrag",
    evidence: "Bild- oder Belegeintrag",
    media: "Video- oder Medieneintrag",
    document: "Dokumenteintrag",
    dataBreach: "Eintrag zu einem Datenleck",
    custom: "Angaben",
  }[type] || "Rechercheergebnis";
}

const accountReportConfig = {
  facebook: ["Facebook", "Profil", "Facebook-ID"], googleProfile: ["Google", "Profil", "Google-ID"],
  snapchat: ["Snapchat", "Konto", "Snapchat-ID"], instagram: ["Instagram", "Profil", "Instagram-ID"],
  tiktok: ["TikTok", "Konto", "TikTok-ID"], linkedin: ["LinkedIn", "Profil", "LinkedIn-ID"],
  xProfile: ["X", "Profil", "X-ID"], pinterest: ["Pinterest", "Profil", "Pinterest-ID"],
  reddit: ["Reddit", "Konto", "Kennung"], telegram: ["Telegram", "Konto", "Kennung"],
  discord: ["Discord", "Konto", "Kennung"], youtube: ["YouTube", "Kanal", "Kanal-ID"],
  github: ["GitHub", "Konto", "Kennung"], teams: ["Microsoft Teams", "Konto", "Teams-ID"],
  microsoft: ["Microsoft", "Konto", "Microsoft-ID"], zoom: ["Zoom", "Konto", "Zoom-ID"],
};

function accountHolderPair(sourceId, targetId, relationType = 'derived') {
  const fact = id => {
    const module = project.modules.find(item => item.id === id);
    return module && {kind: module.type, platform: accountReportConfig[module.type]?.[0] || module.values.platform,
      subjectNoun: accountReportConfig[module.type]?.[1]};
  };
  return ReportWorkspace.isAccountHolderPair(fact(sourceId), fact(targetId), relationType || 'derived');
}

function explicitRelationEvaluation(sourceId, targetId, status, relationType) {
  return {version: 1, sourceId, targetId, status,
    ...(['probable', 'definite'].includes(status) && accountHolderPair(sourceId, targetId, relationType) ? {scope: 'accountHolder'} : {})};
}

// A stored link to a report paragraph (older 0.24 test data) is no derivation source.
function derivationSource(module, moduleIndex = null) {
  const id = module.values.derivedFromId;
  const source = moduleIndex instanceof Map ? moduleIndex.get(id) : project.modules.find((item) => item.id === id);
  return isDocumentBlock(source) ? undefined : source;
}

function reportAttributionContext(module) {
  const source = derivationSource(module);
  const knownBasis = new Set(["profileImage", "username", "email", "phone", "displayName", "url", "organization", "location", "identifier", "payment"]);
  const basis = Array.isArray(module.values.relationBasis) ? module.values.relationBasis.filter(key => knownBasis.has(key)) : [];
  const customBasis = activeCustomRelationBasis(module.values);
  const explicitRelation = Boolean(source && (basis.length || customBasis.length));
  // A payment documents an economic link between two parties, not one person.
  const identityBasis = Boolean(source && (basis.some(key => key !== "payment") || customBasis.length));
  const relationshipOnlyType = ["domain", "ipAddress", "hostname", "dnsRecord", "whoisRecord", "emailInfrastructure", "transactionReference", "organization", "location", "sourceEntity", "document", "urlEntity", "searchResult", "contentEntry"].includes(module.type);
  // A stored grade only evaluates the documented relationship. Personal
  // identity requires a suitable explicit primary relation to a person.
  // Direct person relations count in both directions, never transitively.
  const personRelation = Boolean(source) && ReportWorkspace.personRelation({ kind: source.type }, { kind: module.type }, module.values.relationType || "derived");
  return {
    identityAllowed: identityBasis && personRelation,
    assessmentAllowed: explicitRelation,
    assessmentMode: relationshipOnlyType || (explicitRelation && !personRelation) ? "relationship" : "identity",
  };
}

function reportFactFromModule(module, moduleIndex = null) {
  const source = derivationSource(module, moduleIndex);
  const sourceConfig = source ? accountReportConfig[source.type] : null;
  const attribution = reportAttributionContext(module);
  const config = accountReportConfig[module.type];
  const ownFields = module.type === "custom" ? [] : ReportWorkspace.reportedCustomFields(module.type, module.values.customFields);
  const label = module.type === "usernameEntity" ? "Benutzername" : module.type === "custom" ? module.values.customTypeName?.trim() || "Weitere Angaben" : moduleDisplayLabel(module);
  const title = moduleTitle(module);
  const primaryValue = module.values.identifier || module.values.ip || module.values.hostname || module.values.wallet
    || module.values.hash || module.values.plate || module.values.name || module.values.title || "";
  const freeTextNarrative = module.type === "freeText"
    ? String(module.values.text || module.narrative || "").trim()
    : "";
  const manualNarrative = freeTextNarrative || (module.autoText === false ? String(module.narrative || "").trim() : "");
  return {
    id: module.id,
    kind: module.type,
    label,
    heading: module.values.reportHeading?.trim() || (title && title !== label ? `${label} – ${title}` : label),
    hasCustomHeading: Boolean(module.values.reportHeading?.trim()),
    platform: config?.[0] || (module.type === "genericAccount" ? module.values.platform : ""),
    subjectNoun: config?.[1] || (module.type === "genericAccount" ? "Konto" : ""),
    idLabel: config?.[2] || "Kennung",
    subject: module.type === "custom" ? module.values.customTypeName || "Angaben" : entityNoun(module.type),
    assessmentSubject: {
      domain: "die Domain", ipAddress: "die IP-Adresse", hostname: "der technische Bezug",
      usernameEntity: "der Benutzername", alias: "die Namensform", organization: "der Organisationsbezug",
      location: "der Ortsbezug", address: "die Anschrift", vehicle: "der Fahrzeugbezug",
      cryptoWallet: "die Blockchain-Kennung", technicalIdentifier: "die Kennung", fileHash: "der Hashwert",
      person: "die Personenangaben", custom: "der beschriebene Zusammenhang",
      dataBreach: "der dokumentierte Zusammenhang",
    }[module.type] || "das Ergebnis",
    assessmentMode: attribution.assessmentMode,
    primaryValue,
    values: { ...module.values, ...(Array.isArray(module.values.customFields) ? { customFields: ReportWorkspace.reportedCustomFields(module.type, module.values.customFields) } : {}) },
    ...(ownFields.length ? { ownFields } : {}),
    fields: moduleTypes[module.type].fields.filter(field => field.report !== false && !["note", "notes", "internalNotes", "source", "url", "accessed", "customColor", "customIcon"].includes(field.key))
      .map(field => ({ key: field.key, label: field.label, value: String(module.values[field.key] || "").trim() })).filter(field => field.value),
    hasEvidence: [...(module.images || []), ...(module.attachments || [])].some(file => file.includeInReport !== false),
    status: module.values.derivedFromId ? ReportWorkspace.relationGrade(project, module.values, module.values.derivedFromId, module.id, true).status : module.values.attributionStatus || "unresolved",
    relationType: module.values.relationType || "",
    relationLabel: module.values.connectionLabel?.trim() || (module.values.derivedFromId && module.values.derivedFromId !== CASE_ROOT_ID ? relationTypeDefinition(module.values.relationType || "derived").report : ""),
    relationBasis: [...(module.values.relationBasis || []).filter(key => key !== "other"), ...(attribution.assessmentAllowed && activeCustomRelationBasis(module.values).length ? ["other"] : [])],
    customRelationBasis: module.values.derivedFromId ? activeCustomRelationBasis(module.values) : [],
    // One text scope for every report text. A "narrativeStyle" stored by older
    // versions stays in the case data but is no longer evaluated.
    style: "standard",
    includeAllFindingDetails: true,
    attributionAllowed: attribution.identityAllowed,
    includeAssessment: attribution.assessmentAllowed && !["freeText", "sourceEntity", "urlEntity", "document", "evidence", "media", "searchResult", "contentEntry"].includes(module.type),
    researchObjectRole: module.values.researchObjectRole || "",
    additionalRelations: project.canvas.connections
      .filter((connection) => connection.includeInReport === true && connection.targetId === module.id && (connection.connectionLabel?.trim() || activeCustomRelationBasis(connection).length))
      .flatMap((connection) => {
        const relationSource = project.modules.find((item) => item.id === connection.sourceId);
        if (!relationSource && connection.sourceId !== CASE_ROOT_ID) return [];
        return [{
          sourceId: connection.sourceId,
          sourceLabel: relationSource ? moduleTitle(relationSource) : "Informationsgrundlage des Vorgangs",
          targetLabel: moduleTitle(module),
          label: connection.connectionLabel?.trim() || '',
          customRelationBasis: activeCustomRelationBasis(connection),
        }];
      }),
    source: module.values.derivedFromId === CASE_ROOT_ID
      ? { id: CASE_ROOT_ID, isCaseRoot: true, label: "den bereitgestellten Informationen" }
      : source ? {
        id: source.id,
        label: sourceConfig?.[0] || moduleDisplayLabel(source),
        subjectNoun: sourceConfig?.[1] || entityNoun(source.type),
        title: moduleTitle(source),
        reference: `„${moduleTitle(source)}“`,
        wasReported: source.values.includeInReport !== false && isModuleComplete(source),
      } : {},
    manualText: module.type === "freeText" || module.autoText === false ? manualNarrative : "",
    details: [
      module.values.provider ? `Als Provider oder Netzbezug wird „${module.values.provider}“ genannt.` : "",
      module.values.server ? `Als Server oder Dienst ist „${module.values.server}“ angegeben.` : "",
      module.values.ip ? `Die zugehörige IP-Adresse lautet ${module.values.ip}.` : "",
      module.values.identifierType ? `Die Kennung ist als „${module.values.identifierType}“ eingeordnet.` : "",
      module.values.context ? `Sie steht im Zusammenhang mit „${module.values.context}“.` : "",
      module.values.reference ? sentenceValue(module.values.reference) : "",
    ].filter(Boolean),
  };
}

function relationBasisText(keys = []) {
  const grammar = {
    profileImage: "des übereinstimmenden Profilbildes",
    username: "des identischen Benutzernamens",
    email: "der verknüpften E-Mail-Adresse",
    phone: "der übereinstimmenden Rufnummer",
    displayName: "des übereinstimmenden Anzeigenamens",
    url: "der identischen oder verknüpften URL",
    organization: "des gemeinsamen Organisationsbezugs",
    location: "des übereinstimmenden Ortsbezugs",
    identifier: "der übereinstimmenden technischen Kennung",
    payment: "der dokumentierten Zahlung",
    other: "weiterer übereinstimmender Merkmale",
  };
  const parts = keys.map((key) => grammar[key]).filter(Boolean);
  if (!parts.length) return "aufgrund des festgestellten Zusammenhangs";
  if (parts.length === 1) return `anhand ${parts[0]}`;
  return `anhand ${parts.slice(0, -1).join(", ")} und ${parts.at(-1)}`;
}

function relationTypeDefinition(key) {
  return relationTypes.find((item) => item.key === key) || relationTypes[0];
}

function suggestRelationType(source, target) {
  if (!source) return "derived";
  const accountTypes = new Set(["facebook", "googleProfile", "snapchat", "instagram", "tiktok", "linkedin", "xProfile", "pinterest", "reddit", "telegram", "discord", "youtube", "github", "teams", "microsoft", "zoom", "genericAccount"]);
  if (["evidence", "document", "sourceEntity", "urlEntity"].includes(target.type)) return "evidencedBy";
  if (source.type === "evidence") return "depicts";
  if (["sourceEntity", "document", "urlEntity"].includes(source.type)) return "mentions";
  if (["location", "address"].includes(target.type)) return "locatedAt";
  if (target.type === "organization") return "belongsTo";
  if (source.type === "person" && accountTypes.has(target.type)) return "uses";
  if (accountTypes.has(source.type) && ["email", "phone", "usernameEntity", "alias"].includes(target.type)) return "registeredWith";
  return "linked";
}

function normalizedComparison(value) {
  return String(value || "").trim().toLocaleLowerCase("de-DE").replace(/^@/, "").replace(/\s+/g, " ");
}

function suggestRelationBasis(source, target) {
  if (!source || !target) return [];
  const matches = [];
  const compare = (sourceKeys, targetKeys, relationKey) => {
    const sourceValues = sourceKeys.map((key) => normalizedComparison(source.values[key])).filter(Boolean);
    const targetValues = targetKeys.map((key) => normalizedComparison(target.values[key])).filter(Boolean);
    if (sourceValues.some((value) => targetValues.includes(value))) matches.push(relationKey);
  };
  compare(["email"], ["email"], "email");
  compare(["username", "profileName"], ["username", "profileName"], "username");
  compare(["displayName", "profileName", "name"], ["displayName", "profileName", "name"], "displayName");
  compare(["number"], ["number"], "phone");
  compare(["url"], ["url"], "url");
  compare(["organization", "tenant", "publisher"], ["organization", "tenant", "publisher"], "organization");
  compare(["address", "location", "coordinates"], ["address", "location", "coordinates"], "location");
  compare(["identifier", "registerId", "profileId", "accountId", "meetingId", "wallet", "hash", "ip", "hostname", "plate", "vin"], ["identifier", "registerId", "profileId", "accountId", "meetingId", "wallet", "hash", "ip", "hostname", "plate", "vin"], "identifier");
  return [...new Set(matches)];
}

function generateNarrative(module) {
  if (module.type === "docCard") return "";
  if (module.type === "freeText") {
    return module.values.text?.trim() || "[Berichtstext ergänzen]";
  }
  return ReportText.generateEntity(reportFactFromModule(module), ReportText.createContext());
}

function syncReportGraph({ notify = false } = {}) {
  if (!project?.modules || !project.report) return null;
  if (caseMode() !== "osint") return { plans: new Map(), updated: [] };
  const previous = reportGraphCaches.get(project);
  const moduleIndex = new Map(project.modules.map(module => [module.id, module]));
  // To-do cards are canvas work aids, never report facts.
  const graph = ReportWorkspace.buildFactGraph({ ...project, modules: project.modules.filter(module => !isDocumentationWorkCard(module)) }, { registry: moduleTypes, relationRegistry: relationTypes, basisRegistry: relationOptions,
    factForModule: module => reportFactFromModule(module, moduleIndex), rootId: CASE_ROOT_ID });
  project.report.graph ||= { version: 1, sections: Object.create(null) };
  const cache = ReportWorkspace.reconcileGraph(graph, project.report.graph, previous, checkedGraphRuleDraft, project.modules);
  // Legacy cases derived the displayed paragraph on demand. Capture it only
  // while the original inputs are still known, before the next canvas edit.
  for (const module of project.modules) {
    const entry = project.report.graph.sections[module.id];
    if (entry?.acceptedInputFingerprint && entry.acceptedInputFingerprint === entry.currentInputFingerprint && !isDocumentBlock(module)) {
      entry.acceptedHeading = reportFactFromModule(module).heading;
      entry.acceptedTitle = moduleTitle(module);
      if (typeof rawReportSourceText === 'function') entry.acceptedSource = rawReportSourceText(module);
      else if (typeof reportSourceText === 'function') entry.acceptedSource = reportSourceText(module);
      entry.acceptedLevel = confidenceAssessment(module).level;
      entry.acceptedLabels = [...module.images,...(module.attachments || [])].map(file => [file.id,file.caption || '',file.name]);
    }
    if (entry?.legacy && entry.legacyText === undefined && module.autoText !== false && !module.narrative
        && entry.acceptedInputFingerprint === entry.currentInputFingerprint && isModuleComplete(module)) {
      entry.legacyText = generateNarrative(module);
      entry.legacyHeading = reportFactFromModule(module).heading;
    }
  }
  reportGraphCaches.set(project, cache);
  if (cache.updated.length && notify && hasOsintReport()) {
    const owner = project;
    // A panel opened after this change already shows the new proposal. Replacing
    // it on the delayed notice can swallow a click between pointerdown and up.
    const outdatedPanels = reportGraphPanelNodes();
    clearTimeout(reportGraphNoticeTimer);
    reportGraphNoticeTimer = setTimeout(() => {
      if (project !== owner) return;
      const count = reportGraphPendingIds().length;
      if (!count) return;
      showToast(`${count} Berichtsvorschlag${count === 1 ? "" : "e"} aktualisiert`);
      const button = document.createElement("button");
      button.type = "button"; button.className = "button secondary small"; button.textContent = "Ansehen";
      button.onclick = () => DocumentEditor.direct() ? DocumentEditor.reviewChange(reportGraphPendingIds()[0]) : openModuleDetails(reportGraphPendingIds()[0], "report");
      elements.toast.append(" ", button);
      refreshReportGraphPanels(outdatedPanels);
    }, 450);
  }
  return cache;
}

function checkedGraphRuleDraft(plan) {
  const text = ReportText.graphRuleDraft(plan);
  const module = project.modules.find(item => item.id === plan.id);
  const review = LocalLlmProvider.reviewOutput(text, reportFactFromModule(module), {sourceText:text, reportPlan:plan});
  if (!review.ok) throw new Error(`Für diesen Abschnitt konnte kein geprüfter Vorschlag erzeugt werden. Bitte die Hinweise und Angaben der Verbindung prüfen. Details: ${review.errors.join(' ')}`);
  return text;
}

function reportGraphPendingIds() {
  return project.modules.filter(module => module.values.includeInReport !== false && project.report.graph?.sections[module.id]?.proposal).map(module => module.id);
}

function reportGraphHints(module) {
  const plan = reportGraphCaches.get(project)?.plans.get(module.id);
  const hints = plan ? ReportText.graphInputHints(plan, ReportText.reviewGraphContract(reportModuleText(module), plan).conflicts) : [];
  const feature = ["GRADE_WITHOUT_FEATURE", "OTHER_WITHOUT_TEXT", "PERSON_RELATION_UNGRADED"];
  return hints.length ? `<ul class="hint report-graph-hints" aria-label="Bearbeitungshinweise">${hints.map(hint => `<li><span>${escapeHtml(hint.message)}</span>${hint.relationId
    ? ` <button type="button" class="button secondary small" data-open-relation="${escapeHtml(hint.relationId)}">${feature.includes(hint.code) ? "Merkmal ergänzen" : "Verbindung öffnen"}</button>` : ""}</li>`).join("")}</ul>` : "";
}

function reportReleasedTexts(module) {
  return (Array.isArray(module.values.reportManualFacts) ? module.values.reportManualFacts : [module.values.reportTextProvenance?.noteSourceText])
    .filter(text => typeof text === "string" && text.trim());
}

// Released statements are kept word for word in graph proposals. The analyst
// can withdraw each release; the accepted report text itself stays unchanged.
function reportReleasedStatements(module) {
  const released = reportReleasedTexts(module);
  if (!released.length) return "";
  return `<details class="report-released-statements"><summary>Freigegebene Aussagen (${released.length})</summary><ul>${released.map(text => `<li><span>${escapeHtml(text)}</span> <button type="button" class="button secondary small" data-release-revoke="${escapeHtml(ReportWorkspace.inputFingerprint(text))}">Freigabe zurückziehen</button></li>`).join("")}</ul></details>`;
}

// "Grundlage anzeigen": what this paragraph may say, read from the current
// section plan – connections with direction, features and grade, released
// notes, evidence and connections that stay on the canvas only.
function reportBasisMarkup(module, stale) {
  const plan = reportGraphCaches.get(project)?.plans.get(module.id);
  if (!plan) return "";
  const name = id => id === CASE_ROOT_ID ? "Informationsgrundlage" : (module => module ? `${moduleDisplayLabel(module)} „${moduleTitle(module)}“` : "unbekannt")(project.modules.find(item => item.id === id));
  const grades = { definite: "eindeutig", probable: "mit hoher Wahrscheinlichkeit", existenceOnly: "nur Existenznachweis", unresolved: "nicht bewertet" };
  const relations = plan.sectionRelations.map(edge => `<li><strong>${escapeHtml(name(edge.sourceId))} → ${escapeHtml(name(edge.targetId))}</strong> · ${escapeHtml(relationTypeDefinition(edge.type).arrow || edge.type)}${edge.primary ? "" : " (zusätzliche Verbindung)"}<br><span class="hint">Merkmale: ${escapeHtml([...edge.features.map(feature => feature.label), ...edge.customFeatures].join(", ") || "keine")} · Bewertung: ${escapeHtml(grades[edge.evaluation] || edge.evaluation)}</span></li>`).join("");
  const findings = plan.sectionRelations.filter(edge => edge.finding).map(edge => `<li><strong>${escapeHtml(name(edge.sourceId))} → ${escapeHtml(name(edge.targetId))}</strong>: ${escapeHtml(edge.finding)}</li>`).join("");
  const target = plan.sectionFacts.find(entity => entity.id === module.id);
  const notes = (target?.manualFacts || []).map(note => `<li>${escapeHtml(note.text)}</li>`).join("");
  const evidence = (target?.evidence || []).map(item => `<li>${escapeHtml(item.name)}</li>`).join("");
  const canvasOnly = (plan.canvasOnly || []).map(item => `<li>${escapeHtml(name(item.source.id))} → ${escapeHtml(name(module.id))}</li>`).join("");
  return `<details class="report-basis"><summary>Grundlage anzeigen</summary>
    ${stale ? '<p class="hint">Der verwendete Berichtstext beruht auf einem älteren Stand dieser Grundlage.</p>' : ""}
    <strong>Verbindungen</strong>${relations ? `<ul>${relations}</ul>` : '<p class="hint">Keine Verbindung für den Bericht.</p>'}
    ${findings ? `<strong>Was zum Fund führte</strong><ul>${findings}</ul>` : ""}
    ${notes ? `<strong>Freigegebene Notizen</strong><ul>${notes}</ul>` : ""}
    ${evidence ? `<strong>Belege</strong><ul>${evidence}</ul>` : ""}
    ${canvasOnly ? `<strong>Nur im Canvas (nicht im Bericht)</strong><ul>${canvasOnly}</ul>` : ""}
  </details>`;
}

// "Text unverändert": the model returned the rule text word for word. Kept
// out of the saved case; valid only for the research basis it was asked on.
const reportGraphUnchanged = new Map();
const reportGraphUnchangedKey = (projectId, id, fingerprint) => `${projectId}::${id}::${fingerprint}`;

const graphManualDrafts = new WeakMap();

function graphManualDraft(module, entry) {
  const draft = graphManualDrafts.get(entry);
  if (!draft || draft.proposal !== entry.proposal || draft.inputFingerprint !== entry.currentInputFingerprint
    || draft.original.text !== reportModuleText(module) || draft.model !== textGenerationSettings.model
    || draft.provider !== textGenerationSettings.provider) return null;
  return draft;
}

function renderGraphManualDraft(module, entry) {
  const draft = graphManualDraft(module, entry);
  if (!draft) return "";
  const actions = `<button type="button" class="button ${draft.armed ? "danger" : "primary"} small" data-graph-manual-accept>${draft.armed ? "Trotz Hinweis übernehmen" : "Übernehmen"}</button>
    <button type="button" class="button secondary small" data-graph-manual-discard>Verwerfen</button>`;
  return renderOsintProposedVersion(draft.original, draft.suggestion, actions);
}

function reportGraphPanel(module, { compact = false, compare = false } = {}) {
  const entry = project.report.graph?.sections[module.id];
  if (!entry) return "";
  const unchanged = reportGraphUnchanged.get(reportGraphUnchangedKey(project.id, module.id, entry.currentInputFingerprint));
  const reviewed = paragraphReviewed(module, entry);
  const stale = entry.acceptedInputFingerprint !== entry.currentInputFingerprint && !reviewed;
  const confirm = reportParagraphNeedsReview(module) ? `<button type="button" class="button secondary small" data-paragraph-reviewed="${paragraphReviewKey(module, entry)}">${compact ? "Bisherigen Text bestätigen" : "Absatz geprüft"}</button>` : "";
  const statusLabel = entry.status === "ERROR" && !entry.proposal ? "Kein geprüfter Vorschlag möglich" : reviewed ? "Absatz geprüft" : !stale ? "Berichtstext aktuell"
    : entry.status === "PROPOSAL_REJECTED" ? "Absatz prüfen" : "Aktualisierung verfügbar";
  return `<section class="report-graph-proposal${compact ? " report-graph-compact" : ""}${stale ? " is-stale" : ""}" data-graph-proposal="${escapeHtml(module.id)}" ${compare ? "data-compare" : ""} aria-label="Berichtsvorschlag aus Recherchegrundlage">
    <div class="research-notes-heading"><strong>${statusLabel}</strong><span>${entry.status === "PROPOSAL_GENERATING" ? "Lokale Redaktion läuft …" : entry.status === "PROPOSAL_REJECTED" ? "Vorschlag verworfen" : ""}</span></div>
    ${reportGraphHints(module)}
    ${reportReleasedStatements(module)}
    ${reportBasisMarkup(module, stale)}
    ${compact && entry.proposal ? "" : confirm}
    ${stale ? `<p class="hint">${!reportModuleText(module).trim() ? "Für diesen Abschnitt fehlt noch der Berichtstext." : entry.staleStatus === "MANUAL_TEXT_STALE" ? "Recherchegrundlage geändert – manueller oder übernommener Text bleibt erhalten." : "Recherchegrundlage geändert – bisheriger Berichtstext bleibt erhalten."}</p>` : ""}
    ${entry.error ? `<p class="hint">${escapeHtml(entry.error)} ${entry.proposal ? entry.proposal.provider === 'ruleBased' ? 'Der regelbasierte Vorschlag bleibt verfügbar.' : 'Der zuvor geprüfte KI-Vorschlag bleibt verfügbar.' : 'Kein geprüfter Vorschlag verfügbar.'}</p>` : ""}
    ${unchanged ? `<p class="hint" role="status" data-graph-unchanged>${escapeHtml(InvestigationReport.AI_STATUS.unchanged)}: Die KI hat den Regeltext wortgleich zurückgegeben. Der regelbasierte Vorschlag bleibt; ein neuer Versuch formuliert ihn erneut.</p>` : ""}
    ${compact ? renderGraphManualDraft(module, entry) : ""}
    ${entry.proposal ? `<strong data-graph-proposal-status>${entry.proposal.provider === 'localLlm' ? escapeHtml(InvestigationReport.AI_STATUS.fresh) : 'Geprüfter regelbasierter Vorschlag'}</strong>${compact && entry.proposal.provider === 'localLlm'
      ? renderOsintProposedVersion({ text: reportModuleText(module) }, { text: entry.proposal.text }, "")
      : `<p class="graph-proposal-text">${escapeHtml(entry.proposal.text || "Dieser Abschnitt ist nicht mehr für den Bericht vorgesehen.")}</p>${compare && entry.proposal.provider !== "localLlm" && entry.proposal.text && reportModuleText(module).trim() && reportModuleText(module).trim() !== entry.proposal.text.trim()
        ? `<details class="graph-proposal-diff"><summary>Unterschiede zum aktuellen Text anzeigen</summary><p class="investigation-reading">${investigationWordDiff(reportModuleText(module), entry.proposal.text)}</p></details>`
        : ""}`}
      <details><summary>Warum wurde dieser Vorschlag erzeugt?</summary><ul>${(entry.proposal.changeReasons || []).map(reason => `<li>${escapeHtml(reason)}</li>`).join("")}</ul></details>
      <div class="inspector-actions">
        <button type="button" class="button primary small" data-graph-accept>Vorschlag übernehmen</button>
        ${compact ? confirm : ""}
        <button type="button" class="button secondary small" data-graph-reject>Verwerfen</button>
        <button type="button" class="button secondary small" data-graph-refine ${reportLlmUnavailableReason() || reportGraphRequest ? "disabled" : ""}>Mit lokaler KI formulieren</button>
        ${entry.status === "PROPOSAL_GENERATING" ? '<button type="button" class="button secondary small" data-graph-cancel>Abbrechen</button>' : ""}
      </div>` : ""}
  </section>`;
}

function bindReportGraphPanels(container) {
  container.querySelectorAll("[data-graph-proposal]").forEach(panel => {
    const id = panel.dataset.graphProposal;
    const shown = project.report.graph.sections[id]?.proposal;
    const owner = project;
    panel.querySelectorAll("[data-open-relation]").forEach(button => button.addEventListener("click", () => {
      if (project === owner) openRelationEditor(id, button.dataset.openRelation);
    }));
    panel.querySelector("[data-paragraph-reviewed]")?.addEventListener("click", event => {
      if (project !== owner || !panel.isConnected) return;
      syncReportGraph();
      const module = project.modules.find(item => item.id === id);
      const entry = project.report.graph.sections[id];
      if (!module || !reportParagraphNeedsReview(module) || event.currentTarget.dataset.paragraphReviewed !== paragraphReviewKey(module, entry)) {
        return showToast("Der Absatz hat sich geändert. Bitte erneut prüfen.");
      }
      if (reportInlineDrafts.get(module)?.text !== undefined) return showToast("Bitte zuerst den Entwurf übernehmen oder abbrechen.");
      entry.reviewedParagraph = paragraphReviewKey(module, entry);
      renderInspector(); renderModules(); scheduleSave();
      showToast("Verwendete Fassung als geprüft markiert.");
    });
    panel.querySelector("[data-graph-accept]")?.addEventListener("click", () => {
      const cache = syncReportGraph();
      const module = project.modules.find(item => item.id === id);
      if (!shown || project.report.graph.sections[id]?.proposal !== shown) {
        refreshReportGraphPanels();
        return showToast("Recherchegrundlage geändert. Bitte den aktuellen Vorschlag prüfen.");
      }
      if (reportInlineDrafts.get(module)?.text !== undefined) {
        document.querySelector("#liveReportTools [data-report-narrative]")?.focus();
        return showToast("Eigener Entwurf offen. Bitte zuerst Text übernehmen oder Abbrechen wählen.");
      }
      const proposal = ReportWorkspace.acceptGraphProposal(project.report.graph.sections[id], cache.plans.get(id)?.inputFingerprint, shown);
      if (!module || !proposal) return showToast("Recherchegrundlage geändert. Bitte den aktuellen Vorschlag prüfen.");
      setReportModuleText(module, proposal.text, proposal.provider, { operation: "graphProposal" });
      renderInspector(); renderModules(); scheduleSave();
      showToast("Berichtsvorschlag übernommen");
    });
    panel.querySelector("[data-graph-reject]")?.addEventListener("click", () => {
      syncReportGraph();
      if (project.report.graph.sections[id]?.proposal === shown) ReportWorkspace.rejectGraphProposal(project.report.graph.sections[id]);
      refreshReportGraphPanels(); reportChanged({ ids: [id], art: "data" }); scheduleSave();
    });
    panel.querySelector("[data-graph-refine]")?.addEventListener("click", () => refineGraphProposal(id));
    panel.querySelector("[data-graph-manual-accept]")?.addEventListener("click", () => {
      syncReportGraph();
      const module = project.modules.find(item => item.id === id);
      const entry = project.report.graph.sections[id];
      const draft = module && entry && graphManualDraft(module, entry);
      if (!draft) {
        refreshReportGraphPanels();
        showToast("Recherchegrundlage geändert. Bitte einen neuen Vorschlag erstellen.");
        return;
      }
      if (!draft.armed) {
        draft.armed = true;
        refreshReportGraphPanels();
        DocumentEditor.focusPanel("[data-graph-manual-accept]");
        return;
      }
      graphManualDrafts.delete(entry);
      lastHistoryAt = 0;
      setReportModuleText(module, draft.suggestion.text, "manual", { operation: "graphProposal" });
      scheduleSave();
      renderInspector();
      renderModules();
      showToast("Vorschlag als manuelle Fassung übernommen");
    });
    panel.querySelector("[data-graph-manual-discard]")?.addEventListener("click", () => {
      graphManualDrafts.delete(project.report.graph.sections[id]);
      refreshReportGraphPanels();
    });
    panel.querySelectorAll("[data-release-revoke]").forEach(button => button.addEventListener("click", () => {
      const module = project.modules.find(item => item.id === id);
      if (!module) return;
      if (!Array.isArray(module.values.reportManualFacts)) module.values.reportManualFacts = reportReleasedTexts(module);
      const released = module.values.reportManualFacts;
      const index = released.findIndex(text => ReportWorkspace.inputFingerprint(text) === button.dataset.releaseRevoke);
      if (index < 0) return refreshReportGraphPanels();
      const [text] = released.splice(index, 1);
      if (module.values.reportTextProvenance?.noteSourceText === text) delete module.values.reportTextProvenance.noteSourceText;
      syncReportGraph(); renderInspector(); renderModules(); scheduleSave();
      showToast("Freigabe zurückgezogen – der Berichtstext bleibt unverändert");
    }));
    panel.querySelector("[data-graph-cancel]")?.addEventListener("click", () => {
      if (reportGraphRequest) reportGraphRequest.cancelled = true;
      desktopInvoke("local_llm_cancel").catch(() => {});
      const entry = project.report.graph.sections[id];
      entry.status = "PROPOSAL_READY"; refreshReportGraphPanels(); scheduleSave();
    });
  });
}

function reportGraphPanelNodes() {
  const roots = [elements.inspector, elements.reportCanvas, document.getElementById("liveReportTools")];
  return [...new Set(roots.filter(Boolean).flatMap(container => [...container.querySelectorAll("[data-graph-proposal]")]))];
}

function refreshReportGraphPanels(panels = reportGraphPanelNodes()) {
  for (const panel of panels) {
    if (!panel.isConnected) continue;
    const module = project.modules.find(item => item.id === panel.dataset.graphProposal);
    if (!module) continue;
    const template = document.createElement("template");
    template.innerHTML = reportGraphPanel(module, { compact: panel.classList.contains("report-graph-compact"), compare: panel.hasAttribute("data-compare") });
    bindReportGraphPanels(template.content);
    panel.replaceWith(template.content);
  }
}

function requestReportGraphProposal(module) {
  const cache = syncReportGraph();
  const plan = cache.plans.get(module.id);
  const entry = project.report.graph.sections[module.id];
  let text;
  try { text = checkedGraphRuleDraft(plan); }
  catch (error) {
    if (!entry.proposal) entry.status = "ERROR";
    entry.error = errorText(error);
    refreshReportGraphPanels();
    throw error;
  }
  delete entry.error;
  entry.revision = (entry.revision || 0) + 1;
  entry.proposal = { candidateId: `${module.id}:${entry.revision}:${plan.inputFingerprint}`, revision:entry.revision, text, inputFingerprint: plan.inputFingerprint, provider: "ruleBased", changeReasons: ["Vorschlag ausdrücklich angefordert"] };
  entry.status = "PROPOSAL_READY";
  delete entry.rejectedInputFingerprint;
  return { provider: "ruleBased", previewOnly: true };
}

async function refineGraphProposal(id) {
  const cache = syncReportGraph();
  const owner = project, entry = owner.report.graph.sections[id], plan = cache.plans.get(id);
  if (!entry?.proposal || reportGraphRequest) return;
  const reason = reportLlmUnavailableReason();
  if (reason) { entry.error = reason; refreshReportGraphPanels(); return; }
  const module = project.modules.find(item => item.id === id);
  const request = { id: ++reportGraphGeneration, inputFingerprint: plan.inputFingerprint, cancelled: false, owner,
    proposal: entry.proposal, text: module.narrative, model: textGenerationSettings.model, provider: textGenerationSettings.provider };
  graphManualDrafts.delete(entry);
  reportGraphRequest = request; entry.status = "PROPOSAL_GENERATING"; refreshReportGraphPanels();
  const current = () => project === owner && !request.cancelled && reportGraphRequest === request
    && project.modules.includes(module) && module.narrative === request.text
    && entry.proposal === request.proposal
    && textGenerationSettings.model === request.model && textGenerationSettings.provider === request.provider
    && syncReportGraph().plans.get(id)?.inputFingerprint === request.inputFingerprint;
  try {
    const fact = reportFactFromModule(module);
    const sourceText = checkedGraphRuleDraft(plan);
    if (sourceText.length > 12000) throw new Error("Dieser Rechercheabschnitt ist für einen lokalen Modellauftrag zu lang.");
    const options = { sourceText, reportPlan: plan, instruction: "Formuliere den vollständigen fachlichen Entwurf flüssig. Erhalte jeden Rechercheweg, jedes Verknüpfungsmerkmal, Herkunft und Bewertungsgrenzen." };
    let review, proseReview;
    for (let attempt = 0; attempt < 2; attempt++) {
      let output;
      try { output = await requestLocalLlmText(LocalLlmProvider.buildMessages(fact, options), 768); }
      catch (error) {
        if (!current()) return;
        if (!/^MODEL_OUTPUT_INCOMPLETE(?::|$)/u.test(errorText(error)) || attempt > 0) throw error;
        options.validationFeedback = ['Das Ausgabeformat war unvollständig. Gib ausschließlich einen vollständigen Absatz zwischen <berichtstext> und </berichtstext> aus. Erhalte alle Fakten; keine Vorrede oder nachgestellte Erklärung.'];
        continue; // One shared retry budget; never retry cancellation or I/O/OOM.
      }
      if (!current()) return;
      review = LocalLlmProvider.reviewOutput(output, fact, options);
      proseReview = review.ok ? ReportText.reviewGraphProse(review.text, plan, sourceText) : null;
      if (review.ok && proseReview.ok) break;
      options.previousCandidate = output;
      options.validationFeedback = LocalLlmProvider.correctionFeedback(review, proseReview);
    }
    if (!review.ok || !proseReview.ok) {
      const original = { text: reportModuleText(module) };
      if (LocalLlmProvider.isReviewableModelDraft(review.text) && review.text !== original.text) {
        graphManualDrafts.set(entry, { original, proposal: request.proposal, inputFingerprint: request.inputFingerprint,
          model: request.model, provider: request.provider,
          suggestion: { text: review.text, reviewIssues: review.ok ? proseReview.errors : review.errors } });
      }
    }
    if (!review.ok) throw new Error(localLlmReviewMessage(review));
    if (!proseReview.ok) throw new Error('Der Modellvorschlag enthält noch sprachliche Wiederholungen oder Formularsprache. Der bisherige Berichtstext und der bisherige Vorschlag bleiben erhalten. ' + proseReview.errors.join(' '));
    // Word for word the rule text or the proposal already shown: no new proposal.
    const same = value => String(value || "").replace(/\s+/gu, " ").trim();
    if ([sourceText, request.proposal.text].some(value => same(value) === same(review.text))) {
      reportGraphUnchanged.set(reportGraphUnchangedKey(owner.id, id, plan.inputFingerprint), true);
      delete entry.error;
      return;
    }
    reportGraphUnchanged.delete(reportGraphUnchangedKey(owner.id, id, plan.inputFingerprint));
    entry.revision = (entry.revision || 0) + 1;
    entry.proposal = { ...entry.proposal, candidateId:`${id}:${entry.revision}:${plan.inputFingerprint}`, revision:entry.revision, text: review.text, provider: "localLlm", generationId: request.id };
    delete entry.error;
  } catch (error) {
    if (current()) { entry.error = errorText(error); entry.status = "ERROR"; }
  } finally {
    if (entry.status === "PROPOSAL_GENERATING") entry.status = "PROPOSAL_READY";
    if (reportGraphRequest === request) reportGraphRequest = null;
    if (project === owner) { refreshReportGraphPanels(); scheduleSave(); }
  }
}

function localLlmReviewMessage(review) {
  const details = review.errors.join(" ");
  if (details.includes("nicht freigegebene konkrete Werte")) {
    return "Das Modell hat konkrete Angaben ergänzt, die nicht in dieser Entität gespeichert sind. Der bisherige Text wurde deshalb nicht verändert.";
  }
  if (details.includes("Zuordnungsgrad") || details.includes("positive Zuordnung")) {
    return "Das Modell hat die hinterlegte Zuordnung stärker formuliert als erlaubt. Der bisherige Text wurde deshalb nicht verändert.";
  }
  if (details.includes("keine der hinterlegten konkreten Kernangaben")) {
    return "Der Modelltext enthielt keine erkennbare Angabe zu dieser Entität. Ein allgemeiner Text wird nicht automatisch übernommen; der bisherige Text bleibt erhalten.";
  }
  return `Der Modelltext wurde nicht übernommen, weil er die fachliche Prüfung nicht bestanden hat. Der bisherige Text bleibt erhalten. ${details}`;
}

function setNarrativeLoading(active, startedAt = 0) {
  const loading = elements.inspector.querySelector("#narrativeLoading");
  const textarea = elements.inspector.querySelector("#module-narrative");
  const buttons = elements.inspector.querySelectorAll(".narrative-action-button");
  if (!loading || !textarea || !buttons.length) return;
  loading.hidden = !active;
  textarea.toggleAttribute("aria-busy", active);
  textarea.readOnly = active;
  buttons.forEach((button) => {
    if (active) {
      if (!("disabledBeforeGeneration" in button.dataset)) button.dataset.disabledBeforeGeneration = button.disabled ? "true" : "false";
      button.disabled = true;
    } else {
      button.disabled = button.dataset.disabledBeforeGeneration === "true";
      delete button.dataset.disabledBeforeGeneration;
    }
  });
  const elapsed = loading.querySelector("[data-generation-elapsed]");
  if (elapsed && active) elapsed.textContent = `${Math.max(0, Math.floor((performance.now() - startedAt) / 1000))} Sekunden`;
  if (active && !loading.querySelector("[data-cancel-model]")) {
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "button secondary small";
    cancel.dataset.cancelModel = "";
    cancel.textContent = "Generierung abbrechen";
    cancel.onclick = () => { cancel.disabled = true; desktopInvoke("local_llm_cancel").catch(error => showToast(`Abbruch konnte nicht bestätigt werden. ${errorText(error)}`)); };
    loading.append(cancel);
  }
  if (!active) loading.querySelector("[data-cancel-model]")?.remove();
}

async function generateLocalNarrative(module, options = {}) {
  const originalProject = project;
  const sourceSnapshot = () => inspectorNarrativeSourceFingerprint(module);
  const originalSource = sourceSnapshot();
  const stale = () => project !== originalProject || !project.modules.includes(module) || sourceSnapshot() !== originalSource;
  await refreshLocalLlmStatus();
  if (!textGenerationSettings.model || !["available", "ready"].includes(textGenerationSettings.status)) {
    openSettings();
    throw new Error("Noch kein lokales Sprachmodell eingerichtet. Wähle ein Modell aus oder stelle die Textgenerierung auf „Regelbasiert“.");
  }
  const fact = reportFactFromModule(module);
  const canonicalSourceText = options.task ? String(options.sourceText || "") : generateNarrative(module).trim();
  const startedAt = performance.now();
  setNarrativeLoading(true, startedAt);
  const elapsedTimer = window.setInterval(() => setNarrativeLoading(true, startedAt), 1000);
  try {
    let review;
    if (options.task === "rewrite") {
      // The inspector uses the same current-source, retry and field-review path
      // as the report editor, rather than the shorter first-generation prompt.
      const job = { kind: "module", key: module.id, target: "text", original: { heading: fact.heading, text: options.sourceText, fact } };
      const suggestion = await generateReportRedactionProposal(job, options.instruction, [], stale);
      if (ReportWorkspace.isUnchangedProposal(job, suggestion)) throw new Error("Das Modell hat den sichtbaren Berichtstext trotz erneuter Aufforderung nicht verändert. Bitte den Änderungsauftrag konkreter formulieren oder ein leistungsfähigeres Modell verwenden.");
      review = { ok: !suggestion.reviewIssues?.length, text: suggestion.text,
        errors: suggestion.reviewIssues || [], warnings: suggestion.warnings || [] };
    } else {
      const generationOptions = { ...options, sourceText: canonicalSourceText };
      const messages = LocalLlmProvider.buildMessages(fact, generationOptions);
      const maxTokens = options.task === "noteMerge" ? 620 : fact.style === "short" ? 140 : fact.style === "detailed" ? 420 : 260;
      const output = await requestLocalLlmText(messages, maxTokens);
      review = LocalLlmProvider.reviewOutput(output, fact, { task: options.task, sourceText: canonicalSourceText, noteText: options.noteText || "", instruction: options.instruction || "" });
    }
    let fallbackReason = "";
    if (!review.ok && !options.task) {
      const safeText = generateNarrative(module).trim();
      if (safeText && safeText !== "[Berichtstext ergänzen]") {
        fallbackReason = localLlmReviewMessage(review);
        review = { ok: true, text: safeText, warnings: review.warnings || [], fallback: "ruleBased" };
      }
    }
    if (!review.ok) throw Object.assign(new Error(localLlmReviewMessage(review)), { rejectedText: review.text || "" });
    if (stale()) throw new Error("Text, Auftrag, Falldaten oder Modellmodus wurden während der Bearbeitung geändert. Der Vorschlag wurde nicht übernommen; bitte erneut starten.");
    // Every model action is a proposal, including fresh generation and notes.
    // Only the existing explicit acceptance handler may update the report text.
    inspectorNarrativeProposal = { projectId: originalProject.id, moduleId: module.id,
      sourceText: canonicalSourceText || module.narrative, instruction: options.instruction || "",
      noteText: options.noteText || "", operation: review.fallback === "ruleBased" ? "ruleBasedFallback" : options.task === "noteMerge" ? "noteMerge" : "transform",
      provider: review.fallback === "ruleBased" ? "ruleBased" : "localLlm", fallbackReason,
      sourceFingerprint: originalSource, text: review.text };
    return { provider: "localLlm", warnings: review.warnings, text: review.text, previewOnly: true };
  } finally {
    window.clearInterval(elapsedTimer);
    setNarrativeLoading(false, startedAt);
  }
}

async function regenerateNarrative(module) {
  return requestReportGraphProposal(module);
}

function moduleTitle(module) {
  const v = module.values;
  if (module.type === "docCard") return String(v.title || "").trim() || String([...(module.images || []), ...(module.attachments || [])][0]?.name || "").replace(/\.[^.]+$/, "") || "Neues Kärtchen";
  if (module.type === "person" && String(v.name || "").trim()) return v.name;
  if (!v.heading) {
    if (module.type === "hostname" && v.hostname) return v.hostname;
    if (module.type === "phone" && v.number) return v.number;
    if (module.type === "dataBreach" && v.title) return v.title;
    if (module.type === "genericAccount" && v.platform && moduleDisplayLabel(module) !== v.platform && v.email && !v.username && !v.displayName && !v.profileName) return [v.platform, v.email].join(" · ");
  }
  return v.heading || v.profileName || v.username || v.displayName || v.number || v.email || v.target || v.name
    || v.platform || v.alias || v.organization || v.title || v.query || v.location || v.address || v.identifier || v.wallet || v.coordinates
    || v.domain || v.ip || v.hostname || v.hash || v.fileName || v.customTypeName || v.plate
    || moduleDisplayLabel(module);
}

function fieldTemplate(field, value, scope, id = "") {
  const controlId = `${scope}-${field.key}-${id}`;
  const attributes = `id="${escapeHtml(controlId)}" data-field="${field.key}" placeholder="${escapeHtml(field.placeholder || "")}"`;
  const control = field.type === "textarea"
    ? `<textarea ${attributes}>${escapeHtml(value || "")}</textarea>`
    : field.type === "select"
    ? `<select id="${escapeHtml(controlId)}" data-field="${field.key}">${field.options().map(([key, label]) => `<option value="${escapeHtml(key)}" ${key === (value || "") ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}</select>`
    : `<input ${attributes} type="${field.type || "text"}" value="${escapeHtml(value || (field.type === "color" ? "#123c66" : ""))}" />`;
  return `<div class="field"><label for="${escapeHtml(controlId)}">${escapeHtml(field.label)}</label>${control}</div>`;
}

function firstHttpUrl(...values) {
  const match = values.map((value) => String(value || "")).join("\n").match(/https?:\/\/[^\s<>„“"']+/iu);
  return match?.[0]?.replace(/[),.;!?]+$/u, "") || "";
}

function renderResearchNotesControls(module, section = "notes") {
  const canvasNote = module.type === "freeText" && module.values.canvasNote === true;
  const detectedUrl = firstHttpUrl(module.values.internalNotes, canvasNote ? module.values.text : "");
  if (section === "notes") {
    if (canvasNote) return '<section class="research-notes-box"><div class="research-notes-heading"><strong>Interne Arbeitsnotiz</strong><span>nur Canvas</span></div><p class="hint">Der sichtbare Notizzettel wird nicht automatisch in den Bericht übernommen.</p></section>';
    return `<section class="research-notes-box">
      <div class="research-notes-heading"><strong>Recherche-Notizen</strong><span>nur intern</span></div>
      <div class="field">
      <label for="internalNotesInput">Interne Recherche-Notiz</label>
      <textarea id="internalNotesInput" placeholder="Links, Arbeitshinweise, offene Fragen oder kurze Notizen">${escapeHtml(module.values.internalNotes || "")}</textarea>
      <span class="hint">Bleibt ausschließlich im Vorgang und wird niemals automatisch exportiert.</span>
      </div>
      <button class="button secondary small" id="promoteNoteUrlButton" type="button" data-note-url="${escapeHtml(detectedUrl)}" ${detectedUrl ? "" : "hidden"}>↗ URL als Webseite übernehmen</button>
    </section>`;
  }
  return "";
}

function renderResearchObjectRole(module) {
  // Legacy role values are retained for reproducible existing image narratives.
  return "";
}

function profileFieldDefinitions() {
  return [
    ...organizationProfileFields,
    ...caseFields.filter((field) => profileFieldKeys.includes(field.key)),
  ];
}

async function applyProfileToProject(profileId) {
  const profile = profileStore.profiles.find((item) => item.id === profileId);
  if (!profile) return;
  const owner = project;
  const previousLogo = cloneProfileLogo(caseProfileLogo());
  const conflicts = profileFieldDefinitions().filter(field => String(project.case[field.key] || "").trim()
    && String(project.case[field.key] || "").trim() !== String(profile.values[field.key] || "").trim());
  const logoConflict = previousLogo && JSON.stringify(previousLogo) !== JSON.stringify(cloneProfileLogo(profile.values.logo));
  let choice = "replace";
  if (conflicts.length || logoConflict) {
    choice = await new Promise(resolve => {
      const dialog = smallCanvasDialog("Profil anwenden", `<p>Diese Angaben unterscheiden sich: ${escapeHtml([...conflicts.map(field => field.label), ...(logoConflict ? ["Organisationslogo"] : [])].join(", "))}.</p><p>Vorhandene Vorgangsangaben ersetzen oder beibehalten?</p>`, () => { resolve("replace"); });
      dialog.querySelector('[type="submit"]').textContent = "Profil übernehmen";
      const keep = document.createElement("button");
      keep.type = "button"; keep.className = "button secondary"; keep.textContent = "Vorhandene Angaben behalten";
      keep.onclick = () => { resolve("keep"); dialog.close(); };
      dialog.querySelector(".inspector-actions").prepend(keep);
      dialog.addEventListener("close", () => resolve("cancel"), { once: true });
    });
  }
  if (project !== owner || choice === "cancel") { if (project === owner) renderCaseForm(); return; }
  profileFieldDefinitions().forEach((field) => {
    if (choice !== "keep" || !String(project.case[field.key] || "").trim()) project.case[field.key] = profile.values[field.key] || "";
  });
  project.case.reportProfileId = profile.id;
  project.case.logo = choice === "keep" ? previousLogo : null;
  renderCaseForm();
  scheduleSave();
  showToast(`Profil „${profile.name}“ angewendet`);
}

async function profileLogoFromFile(file) {
  if (!file || !["image/png", "image/jpeg"].includes(file.type)) {
    throw new Error("Unterstützt werden PNG und JPEG");
  }
  if (file.size > 5 * 1024 * 1024) throw new Error("Das Logo darf höchstens 5 MB groß sein");
  const dataUrl = await readAsDataUrl(file);
  const dimensions = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("Die Bilddatei konnte nicht gelesen werden"));
    image.src = dataUrl;
  });
  return normalizeProfileLogo({ name: file.name, type: file.type, dataUrl, ...dimensions });
}

function profileLogoEditor(profile) {
  const logo = normalizeProfileLogo(profile.values.logo);
  const source = profileLogoSource(logo);
  return `<section class="profile-logo-section">
    <div class="profile-logo-heading"><div><strong>Eigenes Organisationslogo</strong><span>Optional; wird im Berichtskopf verwendet.</span></div></div>
    ${source ? `<div class="profile-logo-preview"><img src="${escapeHtml(source)}" alt="Vorschau des Organisationslogos" /><div><strong>${escapeHtml(logo.name)}</strong><span>${logo.width && logo.height ? `${logo.width} × ${logo.height} px · ` : ""}${escapeHtml(logo.type)}</span></div></div>` : '<div class="profile-logo-empty">Kein Logo hinterlegt. Berichte werden ohne Logo erzeugt.</div>'}
    <div class="profile-logo-actions"><button class="button secondary small" id="importProfileLogoButton" type="button">${source ? "Logo ändern" : "Logo importieren"}</button>${source ? '<button class="button danger small" id="removeProfileLogoButton" type="button">Logo entfernen</button>' : ""}<input id="profileLogoInput" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" hidden /></div>
  </section>`;
}

async function exportProfiles() {
  try {
    const backup = ProfileStore.createBackup(profileStore);
    const date = new Date().toISOString().slice(0, 10);
    if (await saveJsonExport(backup, `OSINT-Profile_${date}.json`, "Profile (JSON)")) {
      showToast(`${backup.store.profiles.length} Profil(e) gesichert`);
    }
  } catch (error) {
    showToast(`Profile konnten nicht gespeichert werden. ${errorText(error)}`);
  }
}

async function importProfiles(file) {
  const previous = profileStore;
  let candidateStore;
  try {
    if (file.size > 64 * 1024 * 1024) throw new Error("Profilsicherung größer als 64 MiB.");
    const candidate = JSON.parse(await file.text());
    const result = ProfileStore.importBackup(profileStore, candidate, createId);
    candidateStore = result.store;
    profileStore = candidateStore;
    selectedProfileId = result.importedIds[0] || selectedProfileId;
    await persistProfiles();
    renderProfileManager();
    showToast(`${result.importedCount} Profil(e) importiert${result.conflictCount ? ` · ${result.conflictCount} Konflikt(e) als Kopie` : ""}`);
  } catch (error) {
    if (profileStore === candidateStore) profileStore = previous;
    alert(errorText(error, "Die Profilsicherung konnte nicht importiert werden."));
  }
}

function renderProfileManager() {
  if (!selectedProfileId || !profileStore.profiles.some((profile) => profile.id === selectedProfileId)) selectedProfileId = profileStore.profiles[0]?.id || "";
  elements.profileList.innerHTML = `<div class="profile-list-actions"><button class="button primary small" id="newProfileButton" type="button">＋ Neues Profil</button><div><button class="button secondary small" id="exportProfilesButton" type="button" ${profileStore.profiles.length ? "" : "disabled"}>Profile exportieren</button><button class="button secondary small" id="importProfilesButton" type="button">Profile importieren</button></div><input id="profileBackupInput" type="file" accept="application/json,.json" hidden /></div>${profileStore.profiles.map((profile) => `<button class="profile-list-item ${profile.id === selectedProfileId ? "active" : ""}" data-profile-id="${escapeHtml(profile.id)}" type="button"><span><strong>${escapeHtml(profile.name)}</strong><small>${profile.id === profileStore.defaultProfileId ? "Standardprofil" : "Lokales Profil"}</small></span><span>›</span></button>`).join("") || '<div class="canvas-context-empty">Noch kein Profil angelegt</div>'}`;
  const profile = profileStore.profiles.find((item) => item.id === selectedProfileId);
  elements.profileForm.innerHTML = profile ? `<div class="field"><label for="profileNameInput">Profilname</label><input id="profileNameInput" value="${escapeHtml(profile.name)}" placeholder="z. B. Organisation Berlin" /></div>
    ${profileFieldDefinitions().map((field) => fieldTemplate(field, profile.values[field.key], "profile", profile.id)).join("")}
    ${profileLogoEditor(profile)}
    <label class="checkbox-field"><input id="defaultProfileCheckbox" type="checkbox" ${profile.id === profileStore.defaultProfileId ? "checked" : ""} /><span>Als Standardprofil für neue Vorgänge verwenden</span></label>
    <div class="profile-form-actions"><button class="button primary" id="saveProfileButton" type="button">Profil speichern</button><button class="button secondary" id="duplicateProfileButton" type="button">Duplizieren</button><button class="button danger" id="deleteProfileButton" type="button">Profil löschen</button></div>` : `<div class="inspector-empty"><div class="empty-icon">＋</div><p>Lege ein Profil für regelmäßig wiederkehrende Falldaten an.</p></div>`;
  elements.profileList.querySelector("#newProfileButton").addEventListener("click", () => {
    const next = { id: createId(), name: "Neues Profil", values: { ...Object.fromEntries(profileFieldDefinitions().map((field) => [field.key, project.case[field.key] || ""])), logo: caseProfileLogo(project.case) } };
    profileStore.profiles.push(next);
    selectedProfileId = next.id;
    renderProfileManager();
  });
  elements.profileList.querySelector("#exportProfilesButton").addEventListener("click", exportProfiles);
  elements.profileList.querySelector("#importProfilesButton").addEventListener("click", () => elements.profileList.querySelector("#profileBackupInput").click());
  elements.profileList.querySelector("#profileBackupInput").addEventListener("change", (event) => {
    const [file] = event.target.files;
    if (file) importProfiles(file);
    event.target.value = "";
  });
  elements.profileList.querySelectorAll("[data-profile-id]").forEach((button) => button.addEventListener("click", () => {
    selectedProfileId = button.dataset.profileId;
    renderProfileManager();
  }));
  if (!profile) return;
  elements.profileForm.querySelector("#importProfileLogoButton").addEventListener("click", () => elements.profileForm.querySelector("#profileLogoInput").click());
  elements.profileForm.querySelector("#profileLogoInput").addEventListener("change", async (event) => {
    const [file] = event.target.files;
    if (!file) return;
    try {
      profile.values.logo = await profileLogoFromFile(file);
      await persistProfiles();
      renderProfileManager();
      showToast("Logo lokal im Profil gespeichert");
    } catch (error) {
      alert(errorText(error, "Das Logo konnte nicht importiert werden."));
    }
  });
  elements.profileForm.querySelector("#removeProfileLogoButton")?.addEventListener("click", async () => {
    profile.values.logo = null;
    try { await persistProfiles(); } catch { return; }
    renderProfileManager();
    showToast("Logo aus Profil entfernt");
  });
  elements.profileForm.querySelector("#saveProfileButton").addEventListener("click", async () => {
    profile.name = elements.profileForm.querySelector("#profileNameInput").value.trim() || "Unbenanntes Profil";
    elements.profileForm.querySelectorAll("[data-field]").forEach((control) => { profile.values[control.dataset.field] = control.value; });
    if (elements.profileForm.querySelector("#defaultProfileCheckbox").checked) profileStore.defaultProfileId = profile.id;
    else if (profileStore.defaultProfileId === profile.id) profileStore.defaultProfileId = "";
    try { await persistProfiles(); } catch { return; }
    renderProfileManager();
    showToast("Profil gespeichert");
  });
  elements.profileForm.querySelector("#duplicateProfileButton").addEventListener("click", async () => {
    const copy = { id: createId(), name: `${profile.name} – Kopie`, values: { ...profile.values, logo: cloneProfileLogo(profile.values.logo) } };
    profileStore.profiles.push(copy);
    selectedProfileId = copy.id;
    try { await persistProfiles(); }
    catch {
      profileStore.profiles = profileStore.profiles.filter(item => item.id !== copy.id);
      selectedProfileId = profile.id;
      renderProfileManager();
      return;
    }
    renderProfileManager();
  });
  elements.profileForm.querySelector("#deleteProfileButton").addEventListener("click", async () => {
    const referenced = () => caseStore.cases.some(item => item.case.reportProfileId === profile.id);
    if (referenced()) {
      showToast("Dieses Profil wird noch von Vorgängen verwendet. Bitte dort zuerst ein anderes Profil anwenden.");
      return;
    }
    if (!await confirmAction(`Profil „${profile.name}“ wirklich löschen?`)) return;
    if (referenced()) return;
    const previousProfiles = profileStore.profiles;
    const previousDefault = profileStore.defaultProfileId;
    profileStore.profiles = profileStore.profiles.filter((item) => item.id !== profile.id);
    if (profileStore.defaultProfileId === profile.id) profileStore.defaultProfileId = "";
    selectedProfileId = profileStore.profiles[0]?.id || "";
    try { await persistProfiles(); }
    catch {
      profileStore.profiles = previousProfiles;
      profileStore.defaultProfileId = previousDefault;
      selectedProfileId = profile.id;
      renderProfileManager();
      return;
    }
    renderProfileManager();
  });
}

function openProfileManager() {
  profileReturnFocus = document.activeElement;
  renderProfileManager();
  elements.profileOverlay.hidden = false;
  lockBackgroundForOverlay();
  requestAnimationFrame(() => document.querySelector("#closeProfilesButton").focus({ preventScroll: true }));
}

function closeProfileManager() {
  elements.profileOverlay.hidden = true;
  unlockBackgroundAfterOverlay();
  restoreOverlayFocus(profileReturnFocus, document.querySelector("#manageProfilesButton"));
  // Let the overlay observer unlock the report before reopening a modal header draft.
  queueMicrotask(() => elements.profileOverlay.dispatchEvent(new Event("profilesclosed")));
}

function finishCaseOnboarding() {
  project.onboarding = false;
  document.body.classList.remove("case-onboarding", "case-panel-open");
  canvasViewProjectId = null;
  canvasCenterOnStart = true;
  setWorkView("canvas");
  renderAll();
  scheduleSave();
  showToast(isDocumentationCase() ? "Falldaten gespeichert – Dokumentation kann beginnen" : "Falldaten gespeichert – Recherche kann beginnen");
}

// Documentation cases need only what identifies the case; the OSINT fields
// (Informationsgrundlage, Rechercheauftrag, report header) stay stored but hidden.
const DOCUMENTATION_CASE_FIELDS = new Set(["caseNumber", "subject", "caseOfficer"]);

function renderCaseForm() {
  const documentation = isDocumentationCase();
  const splitAt = documentation ? -1 : 7;
  const fields = documentation ? caseFields.filter(field => DOCUMENTATION_CASE_FIELDS.has(field.key)).map(field => field.key === "subject" ? { ...field, label: "Betreff / Gegen" } : field) : caseFields;
  const profileOptions = profileStore.profiles.map((profile) => `<option value="${escapeHtml(profile.id)}">${escapeHtml(profile.name)}${profile.id === profileStore.defaultProfileId ? " · Standard" : ""}</option>`).join("");
  elements.caseForm.innerHTML = documentation ? `${fields.map(field => fieldTemplate(field, project.case[field.key], "case")).join("")}<p class="hint">Bei Bedarf kannst du aus den Kärtchen einen Recherchebericht erstellen.</p>${project.onboarding ? '<div class="case-start-actions"><button class="button primary" id="startResearchButton" type="button">Falldaten speichern &amp; Dokumentation starten</button><span class="hint">Alle Angaben können später weiterhin geändert werden.</span></div>' : ""}` : `${profileStore.profiles.length ? `<div class="case-profile-toolbar"><div class="field"><label for="caseProfileSelect">Profil anwenden</label><select id="caseProfileSelect"><option value="">Profil auswählen …</option>${profileOptions}</select></div><button class="button secondary small" id="manageProfilesFromCaseButton" type="button">Verwalten</button></div>` : `<button class="button secondary small" id="manageProfilesFromCaseButton" type="button">Wiederkehrende Falldaten als Profil verwalten</button>`}${caseFields.map((field, index) =>
    `${index === splitAt ? '<div class="section-divider"></div>' : ""}${fieldTemplate(field, project.case[field.key], "case")}${field.key === "standardAssignment" ? '<p class="hint">Dieser Auftrag wird im Bericht verwendet. Ein leeres Feld bleibt ohne Auftrag. Bestehende Einleitungstexte bleiben unverändert.</p>' : ""}`,
  ).join("")}<div class="canvas-appearance-box case-root-appearance"><strong>Informationsgrundlage im Canvas</strong><div class="field"><label for="caseRootColorInput">Farbe</label><input id="caseRootColorInput" type="color" value="${escapeHtml(project.canvas.rootColor || "#846b2f")}" /></div></div>${project.onboarding ? '<div class="case-start-actions"><button class="button primary" id="startResearchButton" type="button">Falldaten speichern &amp; Recherche starten</button><span class="hint">Alle Angaben können später weiterhin geändert werden.</span></div>' : ""}`;

  elements.caseForm.querySelector("#caseProfileSelect")?.addEventListener("change", (event) => applyProfileToProject(event.target.value));
  elements.caseForm.querySelector("#manageProfilesFromCaseButton")?.addEventListener("click", openProfileManager);
  elements.caseForm.querySelector("#startResearchButton")?.addEventListener("click", finishCaseOnboarding);
  elements.caseForm.querySelector("#caseRootColorInput")?.addEventListener("input", (event) => {
    project.canvas.rootColor = event.target.value;
    renderCanvas();
    scheduleSave();
  });

  elements.caseForm.querySelectorAll("[data-field]").forEach((control) => {
    control.addEventListener("input", () => {
      project.case[control.dataset.field] = control.value;
      updateCaseContext();
      if (control.dataset.field === "providedInfo") {
        const body = elements.graphNodes.querySelector('.case-root .graph-node-body');
        if (body) body.firstElementChild.outerHTML = canvasInformationList(control.value);
      }
      scheduleNoteSave();
    });
  });
}

function caseDisplayTitle(item) {
  return item.case.caseNumber?.trim() || item.case.subject?.trim() || "Neuer Vorgang";
}

function caseDisplaySubtitle(item) {
  const parallelFrom = item.handover?.parallelFrom;
  const parts = [item.case.subject?.trim(), item.case.caseOfficer?.trim(), parallelFrom && `Fassung von ${parallelFrom}, parallel bearbeitet`].filter(Boolean);
  return parts.join(" · ") || "Noch ohne weitere Falldaten";
}

function updateCaseContext() {
  elements.activeCaseTitle.textContent = caseDisplayTitle(project);
  const parallelFrom = project.handover?.parallelFrom;
  elements.activeCaseParallel.hidden = !parallelFrom;
  elements.activeCaseParallel.title = parallelFrom ? `Fassung von ${parallelFrom}, parallel bearbeitet` : "";
  const modeChip = document.querySelector("#activeCaseMode");
  if (modeChip) { modeChip.textContent = CASE_MODES[caseMode()].label; modeChip.dataset.caseMode = caseMode(); }
}

function renderDashboard() {
  renderWorkspaceDesk();
  const archiveButton = elements.archiveFilterButton;
  const sort = document.querySelector("#caseSort");
  sort.disabled = dashboardTrashView;
  document.querySelector("#activeFilterButton").setAttribute("aria-pressed", String(!dashboardArchiveView && !dashboardTrashView));
  archiveButton.setAttribute("aria-pressed", String(dashboardArchiveView));
  archiveButton.classList.toggle("active", dashboardArchiveView);
  const trashButton = document.querySelector("#trashFilterButton");
  trashButton.setAttribute("aria-pressed", String(dashboardTrashView));
  trashButton.classList.toggle("active", dashboardTrashView);
  elements.caseSearchInput.disabled = dashboardTrashView;
  elements.caseModeFilter.disabled = dashboardTrashView;
  if (dashboardTrashView) { renderCaseSearchHits(elements.caseSearchHits, caseContentSearch([], ""), "", []); renderCaseTrash(); return; }
  const query = caseSearchNormalize(elements.caseSearchInput.value).trim();
  const visibleCases = [...caseStore.cases]
    .filter((item) => caseWorkspaceId(item) === activeWorkspaceId && item.archived === dashboardArchiveView)
    .filter((item) => !elements.caseModeFilter?.value || caseMode(item) === elements.caseModeFilter.value)
    .sort((a, b) => {
      if (sort.value === "title") return caseDisplayTitle(a).localeCompare(caseDisplayTitle(b), "de", { numeric:true });
      const newest = String(b.updatedAt).localeCompare(String(a.updatedAt));
      return sort.value === "oldest" ? -newest : newest;
    });
  // Content hits (cards, values, URLs, file names) widen the case list; the
  // former search by case number, subject and officer stays as it was.
  const contentSearch = caseContentSearch(visibleCases, query);
  renderCaseSearchHits(elements.caseSearchHits, contentSearch, query, visibleCases);
  const cases = visibleCases.filter((item) => !query || caseSearchMetaMatches(item, query) || contentSearch.caseIds.has(item.id));
  elements.caseCounter.removeAttribute("title");
  elements.caseCounter.textContent = cases.length === 1
    ? `1 ${dashboardArchiveView ? "archivierter" : "aktiver"} Vorgang`
    : `${cases.length} ${dashboardArchiveView ? "archivierte" : "aktive"} Vorgänge`;
  elements.caseGrid.innerHTML = cases.length ? cases.map((item) => `
    <article class="case-card" data-case-id="${escapeHtml(item.id)}">
      <div class="case-card-top">
        <div><span class="eyebrow">${item.case.caseNumber ? "Vorgang" : "Entwurf"}</span><h3>${escapeHtml(caseDisplayTitle(item))}</h3><p>${escapeHtml(caseDisplaySubtitle(item))}</p></div>
        <span class="case-card-badges"><span class="case-status">${item.archived ? "Archiviert" : "Aktiv"}</span><span class="case-mode-chip" data-case-mode="${caseMode(item)}">${escapeHtml(CASE_MODES[caseMode(item)].short)}</span></span>
      </div>
      <div class="case-card-meta">
        <div><span>${caseMode(item) === "osint" ? "Recherchefunde" : "Kärtchen"}</span><strong>${caseMode(item) === "osint" ? item.modules.filter(module => module.type !== "todoCard").length : item.modules.length}</strong></div>
        <div><span>Geändert</span><strong>${escapeHtml(formatDate(item.updatedAt, true))}</strong></div>
      </div>
      <div class="case-card-actions">
        <button class="button secondary small" data-open-case="${escapeHtml(item.id)}">Bearbeiten</button>
        <details class="dashboard-menu case-actions-menu">
          <summary class="button secondary small" aria-label="Aktionen für ${escapeHtml(caseDisplayTitle(item))}" title="Weitere Aktionen">•••</summary>
          <div>
            <button class="button secondary small" data-archive-case="${escapeHtml(item.id)}">${item.archived ? "Reaktivieren" : "Archivieren"}</button>
            <button class="button secondary small" data-transfer-case="${escapeHtml(item.id)}" title="Vorgang einer anderen Person auf diesem Rechner zuordnen">An Kollegen übergeben</button>
            <button class="button secondary small" data-handover-case="${escapeHtml(item.id)}" title="Vorgang mit allen Anlagen als Datei für einen anderen Rechner speichern">Für anderen Rechner speichern</button>
            <button class="button secondary small" data-delete-case="${escapeHtml(item.id)}">In Papierkorb</button>
          </div>
        </details>
      </div>
    </article>`).join("") : `<div class="case-empty"><div class="empty-icon">⌕</div><h3>${dashboardArchiveView ? "Keine archivierten Vorgänge" : "Kein aktiver Vorgang gefunden"}</h3><p>${query ? "Suchbegriff ändern." : dashboardArchiveView ? "Archivierte Vorgänge erscheinen nach Abschluss hier." : "Einen neuen Vorgang anlegen oder das Archiv öffnen."}</p></div>`;
  elements.caseGrid.querySelectorAll("[data-open-case]").forEach((button) => button.addEventListener("click", () => openCase(button.dataset.openCase)));
  elements.caseGrid.querySelectorAll("[data-archive-case]").forEach((button) => button.addEventListener("click", () => setCaseArchived(button.dataset.archiveCase)));
  elements.caseGrid.querySelectorAll("[data-transfer-case]").forEach(button => button.onclick = () => openCaseTransfer(button.dataset.transferCase));
  elements.caseGrid.querySelectorAll("[data-handover-case]").forEach(button => button.onclick = () => exportCaseHandover(button.dataset.handoverCase));
  elements.caseGrid.querySelectorAll("[data-delete-case]").forEach((button) => button.addEventListener("click", () => deleteCase(button.dataset.deleteCase)));
}

let caseArchiveInFlight = false;
async function setCaseArchived(id) {
  if (storageLoadFailed || fullBackupActive || importInFlight || activeAssetImports || caseArchiveInFlight) {
    showToast("Archivieren ist momentan gesperrt. Bitte den laufenden Vorgang beenden oder den Speicherfehler prüfen.");
    return false;
  }
  const item = caseStore.cases.find((candidate) => candidate.id === id);
  if (!item) return false;
  // Drain the shared save queue before taking the archive snapshot. While this
  // operation runs, a navigation/unload save must not overwrite it with old state.
  const flush = saveDraft();
  caseArchiveInFlight = true;
  const wasInert = document.body.inert;
  document.body.inert = true;
  try {
    if (!await flush) return false;
    const snapshot = JSON.parse(JSON.stringify(item));
    snapshot.archived = !item.archived;
    snapshot.updatedAt = new Date(Math.max(Date.now(), (Date.parse(item.updatedAt) || 0) + 1)).toISOString();
    await persistProjectData(snapshot);
    const previous = { archived: item.archived, updatedAt: item.updatedAt };
    item.archived = snapshot.archived;
    item.updatedAt = snapshot.updatedAt;
    try { writeCaseStore(); }
    catch (error) {
      if (!isDesktopApp) { Object.assign(item, previous); throw error; }
      // Native publication succeeded. Keep that committed state, but disclose a
      // failed cache update; startup will prefer this newer native revision.
      renderDashboard();
      elements.saveStatus.textContent = "Nativ gespeichert · Cachefehler";
      showToast("Archivstatus nativ gespeichert; der lokale Übersichtscache konnte nicht aktualisiert werden.");
      return true;
    }
    renderDashboard();
    showToast(item.archived ? "Vorgang archiviert" : "Vorgang reaktiviert");
    return true;
  } catch (error) {
    elements.saveStatus.textContent = "Archivstatus nicht gespeichert";
    showToast(`Archivstatus konnte nicht gespeichert werden. ${errorText(error)}`);
    renderDashboard();
    return false;
  } finally {
    caseArchiveInFlight = false;
    document.body.inert = wasInert;
  }
}

function trashOperationBlocked() {
  return storageLoadFailed || fullBackupActive || importInFlight || activeAssetImports || activeReportExports || localLlmGenerationActive || caseArchiveInFlight || trashMutationActive;
}

function renderCaseTrash() {
  elements.caseCounter.textContent = elements.caseCounter.title = `Papierkorb · ${activeWorkspace().name}`;
  if (trashLoading || trashLoadError) {
    elements.caseGrid.innerHTML = `<p role="status">${escapeHtml(trashLoadError || "Papierkorb wird geladen …")}</p>`;
    return;
  }
  elements.caseGrid.innerHTML = `<div class="case-trash-summary">
    <p>${storageCount(trashEntries.length, "gelöschter Vorgang", "gelöschte Vorgänge")}${trashUsage ? ` · ${isDesktopApp ? "Papierkorb gesamt · " : ""}${storageUsageMarkup(trashUsage)}` : ""}</p>
    ${trashEntries.length ? '<button class="button danger small" type="button" data-empty-trash>Papierkorb leeren</button>' : ""}
  </div>${trashEntries.map(entry => `<article class="case-card">
    <div class="case-card-top"><div><h3>${escapeHtml(caseDisplayTitle(entry.project))}</h3>
    <p>${escapeHtml(caseDisplaySubtitle(entry.project))}</p></div></div>
    <p>Gelöscht am ${escapeHtml(storageDate(entry.deletedAtMs))}${entry.deletedBy ? ` · ${escapeHtml(entry.deletedBy.name)}` : ""}</p>
    <div class="case-card-actions">
      <button class="button secondary small" type="button" data-restore-trash="${escapeHtml(entry.token)}">Wiederherstellen</button>
      <button class="button danger small" type="button" data-purge-trash="${escapeHtml(entry.token)}">Endgültig löschen</button>
    </div></article>`).join("")}`;
  elements.caseGrid.querySelector("[data-empty-trash]")?.addEventListener("click", () => changeCaseTrash("empty"));
  elements.caseGrid.querySelectorAll("[data-restore-trash]").forEach(button => button.onclick = () => changeCaseTrash("restore", button.dataset.restoreTrash));
  elements.caseGrid.querySelectorAll("[data-purge-trash]").forEach(button => button.onclick = () => changeCaseTrash("purge", button.dataset.purgeTrash));
}

async function loadCaseTrash() {
  if (trashLoading) return;
  trashLoading = true;
  trashLoadError = "";
  renderDashboard();
  try {
    if (isDesktopApp) {
      trashEntries = (await readCaseTrash()).filter(entry => caseWorkspaceId(entry.project) === activeWorkspaceId);
      try { trashUsage = JSON.parse(await desktopInvoke("desktop_safety_storage")).trash; }
      catch { trashUsage = null; }
    } else {
      trashEntries = browserTrash().filter(entry => caseWorkspaceId(entry.project) === activeWorkspaceId).sort((a, b) => b.deletedAtMs - a.deletedAtMs);
      const assetBytes = trashEntries.flatMap(item => projectAssets(item.project))
        .reduce((total, { asset }) => total + (Number(asset.size) || 0), 0);
      trashUsage = {
        path: "Browserprofil · geschätzter Umfang",
        bytes: trashEntries.length ? new Blob([serializeWithoutBinaries(trashEntries)]).size + assetBytes : 0,
      };
    }
  } catch (error) { trashLoadError = `Papierkorb konnte nicht geladen werden. ${errorText(error)}`; }
  finally { trashLoading = false; renderDashboard(); }
}

async function changeCaseTrash(action, token) {
  if (trashOperationBlocked()) { showToast("Bitte den laufenden Vorgang beenden oder die Ablage prüfen."); return; }
  trashMutationActive = true;
  const wasInert = document.body.inert;
  document.body.inert = true;
  try {
    if (action === "restore") {
      if (!await saveDraft()) return;
      const result = await restoreStoredCase(token);
      if (isDesktopApp) {
        caseStore.cases.push(normalizeProject(result.project));
        try { writeCaseStore(); } catch { /* Die Desktop-Ablage ist maßgeblich. */ }
      }
      const restoredMessage = result.copied ? "Als wiederhergestellte Kopie gespeichert" : "Vorgang wiederhergestellt";
      showToast(result.profileMissing ? `${restoredMessage} · Früheres Berichtsprofil fehlt` : restoredMessage);
    } else {
      const empty = action === "empty";
      const entry = trashEntries.find(item => item.token === token);
      if (!empty && !entry) return;
      const subject = empty ? `Papierkorb des Arbeitsbereichs „${activeWorkspace().name}“` : `„${caseDisplayTitle(entry.project)}“`;
      const confirmation = await confirmStorageChange(empty ? "Papierkorb leeren" : "Vorgang endgültig löschen",
        `<p>${escapeHtml(subject)} einschließlich der zugehörigen Dateien endgültig löschen?</p>`,
        empty ? "LEEREN" : "LÖSCHEN", empty ? "Jetzt leeren" : "Jetzt endgültig löschen");
      if (!confirmation) return;
      if (isDesktopApp) {
        if (empty) await desktopInvoke("empty_case_trash", { confirmation, tokens: trashEntries.map(item => item.token) });
        else await desktopInvoke("purge_trashed_case", { token, confirmation });
      } else await purgeBrowserTrash(new Set(empty ? trashEntries.map(item => item.token) : [token]));
      showToast(empty ? "Papierkorb geleert" : "Vorgang endgültig gelöscht");
    }
  } catch (error) { showToast(errorText(error)); }
  finally {
    trashMutationActive = false;
    await loadCaseTrash();
    document.body.inert = wasInert;
  }
}

async function deleteCase(id) {
  if (trashOperationBlocked()) { showToast("Bitte den laufenden Vorgang beenden oder die Ablage prüfen."); return; }
  const item = caseStore.cases.find(candidate => candidate.id === id);
  if (!item) return;
  const flush = saveDraft();
  trashMutationActive = true;
  caseArchiveInFlight = true;
  const wasInert = document.body.inert;
  document.body.inert = true;
  try {
    if (!await flush) return;
    if (isDesktopApp) {
      await desktopInvoke("trash_case", { caseId: id, deletedBy: workspaceActor() });
      caseStore.cases = caseStore.cases.filter(candidate => candidate.id !== id);
    } else moveBrowserCaseToTrash(item);
    if (project.id === id) {
      const replacement = caseStore.cases.find(item => caseWorkspaceId(item) === activeWorkspaceId);
      project = replacement || defaultProject();
      projectIsDetached = !replacement;
      selectedModuleId = replacement?.modules[0]?.id || null;
      connectingFromId = null;
      selectedEdgeTargetId = null;
      selectedExtraConnectionId = null;
      resetHistory();
    }
    caseStore.activeCaseId = projectIsDetached ? "" : project.id;
    try { writeCaseStore(); } catch { /* Aktiver Bestand und Papierkorb wurden bereits gespeichert. */ }
    renderDashboard();
    showToast("Vorgang in den Papierkorb verschoben");
  } catch (error) { showToast(errorText(error)); }
  finally { caseArchiveInFlight = false; trashMutationActive = false; document.body.inert = wasInert; }
}

let caseNavigationToken = 0;

async function showDashboard() {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    DualReport.requestCloseFromClient?.();
    return;
  }
  if (typeof DualReport !== "undefined" && DualReport.isHostOpen()) {
    if (!await DualReport.ensureSynced("Wechsel zur Vorgangsübersicht", { keepLocked: true })) return false;
  }
  const token = ++caseNavigationToken;
  previewLoadToken++;
  if (reportRedactionSession?.active) reportRedactionSession.cancelRequested = true;
  if (!await saveDraft() || caseNavigationToken !== token) {
    if (typeof DualReport !== "undefined" && DualReport.isHostOpen()) DualReport.notifyHostCaseSwitched();
    return false;
  }
  if (typeof DualReport !== "undefined" && DualReport.isHostOpen()) {
    DualReport.notifyHostCaseSwitched({ closed: true });
  }
  if (!projectIsDetached) releasePersistedAssetData(project);
  DocumentEditor.close();
  elements.previewOverlay.hidden = true;
  elements.profileOverlay.hidden = true;
  elements.settingsOverlay.hidden = true;
  elements.phraseLibraryOverlay.hidden = true;
  document.body.style.overflow = "";
  document.body.classList.remove("work-focus", "work-canvas-view", "work-report-view", "case-panel-open", "inspector-panel-open", "case-onboarding", "canvas-fullscreen", "canvas-details-open", "canvas-case-open", "presentation-active");
  document.documentElement.classList.remove("work-report-root", "canvas-fullscreen-root");
  elements.caseDashboard.hidden = false;
  elements.caseWorkarea.hidden = true;
  renderDashboard();
  return true;
}

function showWorkarea() {
  if (reportRedactionSession?.active && reportRedactionSession.projectId !== project.id) reportRedactionSession.cancelRequested = true;
  elements.caseDashboard.hidden = true;
  elements.workspaceDeskToggle.hidden = true;
  elements.caseWorkarea.hidden = false;
  document.body.classList.add("work-focus");
  document.body.classList.toggle("case-onboarding", project.onboarding === true);
  if (project.onboarding) document.body.classList.add("case-panel-open");
  updateCaseContext();
  renderAll();
  resetHistory();
}

async function openCase(id, { skipDualSync = false, skipDualNotify = false } = {}) {
  if (!skipDualSync && typeof DualReport !== "undefined" && DualReport.isHostOpen() && project?.id !== id) {
    if (!await DualReport.ensureSynced("Vorgangswechsel", { keepLocked: true })) return false;
  }
  const token = ++caseNavigationToken;
  const workspaceId = activeWorkspaceId;
  const stillRequested = () => token === caseNavigationToken && workspaceId === activeWorkspaceId;
  const releaseDualLock = () => { if (!skipDualSync && typeof DualReport !== "undefined" && DualReport.isHostOpen()) DualReport.unlockClientFlush(); };
  if (!await saveDraft() || !stillRequested()) { releaseDualLock(); return false; }
  const next = caseStore.cases.find((item) => item.id === id && caseWorkspaceId(item) === workspaceId);
  if (!next) { releaseDualLock(); return false; }
  await hydrateProjectAssets(next);
  if (!stillRequested() || !caseStore.cases.includes(next) || caseWorkspaceId(next) !== workspaceId) { releaseDualLock(); return false; }
  if (project !== next) releasePersistedAssetData(project);
  cancelCanvasGestures();
  project = next;
  if (isDocumentationCase()) workView = "canvas";
  projectIsDetached = false;
  caseStore.activeCaseId = next.id;
  selectedModuleId = project.modules[0]?.id || null;
  connectingFromId = null;
  selectedEdgeTargetId = null;
  selectedExtraConnectionId = null;
  inspectorTab = "data";
  persistCaseStore();
  showWorkarea();
  if (!skipDualNotify && typeof DualReport !== "undefined" && DualReport.isHostOpen()) {
    DualReport.notifyHostCaseSwitched();
  }
  readPendingCardContents();
  return true;
}

function renderPalette() {
  elements.modulePalette.innerHTML = `<div class="entity-picker-main">
    <label for="entityTypePicker">Neue Entität</label>
    <select id="entityTypePicker" aria-label="Entitätstyp auswählen">${entityPickerOptions()}</select>
    <button class="button secondary" id="addSelectedEntityButton" type="button">＋ Hinzufügen</button>
  </div><p class="entity-picker-hint">Plattformspezifische Profile, eigenständige Kennungen, Orte, Organisationen sowie Quellen und Belege lassen sich miteinander verknüpfen.</p>`;
  elements.modulePalette.querySelector("#addSelectedEntityButton").addEventListener("click", () => addEntitySelection(elements.modulePalette.querySelector("#entityTypePicker").value));
}

function addEntitySelection(selection, logicalPosition = null) {
  const presetKey = String(selection || "").startsWith("preset:") ? String(selection).slice(7) : "";
  const preset = entityPresets[presetKey];
  return addModule(preset?.type || selection, logicalPosition, presetKey);
}

function addModule(type, logicalPosition = null, presetKey = "") {
  const preset = entityPresets[presetKey];
  if (!moduleTypes[type]) return null;
  const includeInReport = !["email", "evidence"].includes(type) && !(type === "person" && isDocumentationCase());
  const module = { id: createId(), type, values: { attributionStatus: "unresolved", relationBasis: [], includeAccessed: false, includeInReport, internalNotes: "", narrativeStyle: "standard", narrativeVariant: 0, localLlmInstruction: "", ...(platformModuleTypes.has(type) ? { profileId: "" } : {}), ...(type === "custom" ? { customFields: [], customColor: "#123c66", canvasColor: "#123c66" } : {}), ...(preset?.values || {}) }, narrative: "", autoText: true, images: [], attachments: [] };
  module.narrative = generateNarrative(module, project.modules.length);
  project.modules.push(module);
  const column = (project.modules.length - 1) % 3;
  const row = Math.floor((project.modules.length - 1) / 3);
  project.canvas.positions[module.id] = logicalPosition
    ? {
        x: logicalPosition.x,
        y: logicalPosition.y,
      }
    : { x: 220 + column * 315, y: -60 + row * 280 };
  selectedModuleId = module.id;
  inspectorTab = "data";
  renderWorkContent();
  openModuleDetails(module.id);
  scheduleSave();
  const owner = project, dataPanel = elements.inspector.querySelector("[data-inspector-panel='data']");
  const previousFocus = document.activeElement;
  requestAnimationFrame(() => {
    if (project !== owner || selectedModuleId !== module.id || !owner.modules.includes(module)
      || !dataPanel?.isConnected || dataPanel.hidden) return;
    // A user may already be typing before this frame runs (notably WebKit).
    // Never redirect that input to the initial entity-type selector.
    if (elements.inspector.contains(document.activeElement)
      || (document.activeElement !== previousFocus && document.activeElement !== document.body)) return;
    dataPanel.querySelector("input:not([type='checkbox']):not([type='hidden']), textarea, select")?.focus();
  });
  showToast(`${preset?.label || moduleTypes[type].label} hinzugefügt`);
  return module;
}

function createWebEntityFromModuleNotes(sourceModule, url) {
  if (!sourceModule || !url) return;
  const normalizedUrl = String(url).trim().replace(/\/$/u, "").toLocaleLowerCase("de-DE");
  const existing = project.modules.find((module) => module.type === "urlEntity"
    && String(module.values.url || "").trim().replace(/\/$/u, "").toLocaleLowerCase("de-DE") === normalizedUrl);
  if (existing) {
    selectedModuleId = existing.id;
    inspectorTab = "data";
    renderInspector();
    renderCanvas();
    showToast("Diese URL ist bereits als Webseiten-Entität vorhanden");
    return;
  }
  const position = project.canvas.positions[sourceModule.id] || { x: 0, y: 0 };
  const website = addModule("urlEntity", { x: position.x + 340, y: position.y + 35 });
  if (!website) return;
  let title = "Webseite aus Recherche-Notiz";
  try { title = new URL(url).hostname || title; } catch {}
  website.values.title = title;
  website.values.url = url;
  website.values.source = "Aus einer Recherche-Notiz manuell übernommen";
  website.values.derivedFromId = sourceModule.id;
  website.values.relationType = "derived";
  website.values.relationBasis = ["url"];
  website.values.includeInReport = true;
  website.narrative = generateNarrative(website);
  renderModules();
  renderInspector();
  scheduleSave();
  showToast("URL als Webseiten-Entität übernommen");
}

function defaultCanvasPosition(index) {
  return { x: 220 + (index % 3) * 320, y: -60 + Math.floor(index / 3) * 280 };
}

function ensureCanvasPositions(item = project) {
  const canvas = item.canvas ||= { positions: {}, connections: [] };
  canvas.positions ||= {};
  canvas.connections ||= [];
  if (canvas.coordinateVersion !== 2) {
    const previousRoot = canvas.positions[CASE_ROOT_ID] || { x: 45, y: 70 };
    Object.entries(canvas.positions).forEach(([id, position]) => {
      canvas.positions[id] = {
        x: position.x - previousRoot.x + ROOT_LOGICAL_POSITION.x,
        y: position.y - previousRoot.y + ROOT_LOGICAL_POSITION.y,
      };
    });
    canvas.coordinateVersion = 2;
  }
  canvas.positions[CASE_ROOT_ID] ||= { ...ROOT_LOGICAL_POSITION };
  item.modules.forEach((module, index) => {
    canvas.positions[module.id] ||= defaultCanvasPosition(index);
  });
}

function graphNodePosition(id) {
  ensureCanvasPositions();
  return project.canvas.positions[id];
}

function surfacePositionFromLogical(position) {
  return { x: position.x + CANVAS_ORIGIN.x, y: position.y + CANVAS_ORIGIN.y };
}

function graphNodeSurfacePosition(id) {
  return surfacePositionFromLogical(graphNodePosition(id));
}

function relationBasisLabel(module) {
  if (module.values.connectionLabel?.trim()) return module.values.connectionLabel.trim();
  if (module.values.derivedFromId === CASE_ROOT_ID) return "Ausgangspunkt";
  return relationTypeDefinition(module.values.relationType || "derived").arrow;
}

function graphEntityDetails(module, limit = 6, canvasOnly = true) {
  if (module.type === "docCard") {
    const v = module.values;
    return [
      String(v.cardNote || "").trim() && { label: "Notiz", value: String(v.cardNote).trim(), ...(canvasOnly && docNoteHtml(module) ? { html: docNoteHtml(module) } : {}) },
      String(v.cardDate || "").trim() && { label: "Datum", value: /^\d{4}-\d{2}-\d{2}$/.test(v.cardDate) ? v.cardDate.split("-").reverse().join(".") : String(v.cardDate) },
      String(v.persons || "").trim() && { label: "Personen", value: String(v.persons).trim() },
      // The overview lists further blocks; the canvas draws them as their own boxes.
      ...(canvasOnly ? [] : InvestigationReport.cardBlocks(module).map(block => ({ label: String(block.title || "").trim() || "Weiterer Block",
        value: [/^\d{4}-\d{2}-\d{2}$/.test(block.cardDate) ? block.cardDate.split("-").reverse().join(".") : String(block.cardDate || "").trim(), String(block.persons || "").trim(), String(block.cardNote || "").trim()].filter(Boolean).join(" · ") || "—" }))),
      // The unreadable-file hint belongs to the details, not on the canvas card.
      ...(canvasOnly ? [] : cardAssets(module)).filter(asset => cardContentState(asset).tone === "warning").slice(0, 1).map(asset => ({ label: "Hinweis", value: cardContentState(asset).label })),
    ].filter(Boolean).slice(0, limit);
  }
  const structured = moduleTypes[module.type].fields
    .filter((field) => !(module.type === 'contentEntry' && field.key === 'url') && (!canvasOnly || field.canvas !== false && field.key !== 'accessed') && !["customTypeName", "customIcon", "customColor"].includes(field.key) && String(module.values[field.key] || "").trim())
    .map((field) => ({ label: field.label, value: String(module.values[field.key]).trim(), webField: field.type === "url" ? "url" : field.key === "domain" && "domain" }));
  // Fields left over from an earlier type carry no report flag; they stay
  // editable in the details but never appear on an existing card by themselves.
  const custom = (Array.isArray(module.values.customFields) ? module.values.customFields : [])
    .filter((field) => (module.type === "custom" || typeof field?.report === "boolean") && String(field?.key || "").trim() && String(field?.value || "").trim())
    .map((field) => ({ label: String(field.key).trim(), value: String(field.value).trim(), ...(field.report === false ? { internal: true } : {}) }));
  const links = module.type === 'contentEntry' ? contentLinks(module) : [];
  const urls = (canvasOnly ? links.slice(0, 1) : links).map((link, index) => ({ label: link.label || `Link ${index + 1}${canvasOnly && links.length > 1 ? ` (von ${links.length})` : ''}`, value: link.url, webField: "url" }));
  // On a full card up to three own fields keep their place.
  const reserved = module.type === "custom" ? 0 : Math.min(custom.length, 3);
  return [...[...structured, ...urls].slice(0, limit - reserved), ...custom].slice(0, limit);
}

function contentLinks(module) {
  return Array.isArray(module.values.links) ? module.values.links : module.values.url ? [{ url: module.values.url, label: '' }] : [];
}

function renderContentLinks(module) {
  if (module.type !== 'contentEntry') return '';
  return `<section class="form-stack"><strong>Links</strong>${contentLinks(module).map((link, index) => `<div class="form-stack">
    <div class="field"><label for="content-url-${index}">URL</label><input id="content-url-${index}" type="url" data-content-url="${index}" value="${escapeHtml(link.url)}" placeholder="https://…"></div>
    <label class="field">Bezeichnung (optional)<input data-content-label="${index}" value="${escapeHtml(link.label)}"></label>
    <button type="button" class="button secondary small" data-remove-content-link="${index}">Link entfernen</button></div>`).join('')}
    <button type="button" class="button secondary small" data-add-content-link>Link hinzufügen</button></section>`;
}

function attachmentExtension(name = "") {
  return String(name).split(".").pop()?.toLocaleLowerCase("de-DE") || "datei";
}

function attachmentKind(file) {
  const extension = attachmentExtension(file?.name);
  const type = String(file?.type || "").toLocaleLowerCase("de-DE");
  if (type.startsWith("video/") || ["mp4", "webm", "mov", "m4v"].includes(extension)) return "video";
  if (type.startsWith("audio/") || ["mp3", "wav", "m4a", "ogg", "flac", "aac"].includes(extension)) return "audio";
  if (type === "application/pdf" || extension === "pdf") return "pdf";
  if (type.includes("html") || ["html", "htm"].includes(extension)) return "html";
  if (extension === "rtf" || type.includes('rtf')) return "rtf";
  if (type.startsWith("text/") || ["txt", "md", "csv", "tsv", "json", "xml", "log"].includes(extension)) return "text";
  if (["doc", "docx", "odt", "rtf"].includes(extension)) return "word";
  if (["xls", "xlsx", "ods"].includes(extension)) return "sheet";
  if (["ppt", "pptx", "odp"].includes(extension)) return "slides";
  return "file";
}

function attachmentPreviewKind(attachment) {
  const kind = attachmentKind(attachment);
  const extension = attachmentExtension(attachment.name);
  if (["rtf", "audio"].includes(kind)) return kind;
  if (kind === "word" && extension === "docx") return "word";
  if (["word", "sheet", "slides"].includes(kind)
    || /^(docm|dotx|dot|ott|xlsm|xlt|ots|pptm|ppsx|pps|otp|eml|emlx|msg|oft|mbox|mbx|mht|mhtml|epub)$/.test(extension)) return "extracted";
  return attachment.previewKind || kind;
}

const extractedPreviewCache = new WeakMap();

function extractedAttachmentContent(attachment) {
  const cached = extractedPreviewCache.get(attachment);
  if (isDesktopApp && attachment.storageRef?.kind === "desktop-file") {
    // Read from the original to preserve positions of empty spreadsheet cells.
    return cached?.status === "desktopOnly" ? null : cached;
  }
  return attachment.content?.status === "ok" ? attachment.content : cached;
}

async function ensureExtractedAttachmentPreview(attachment, caseId) {
  const cached = extractedAttachmentContent(attachment);
  if (cached) return cached;
  const content = await readAssetContent(attachment, caseId).catch(() => ({ status: "error" }));
  extractedPreviewCache.set(attachment, content);
  return content;
}

function extractedAttachmentPart(part, kind) {
  if (!part) return "";
  if (!["spreadsheet", "open_document_spreadsheet"].includes(kind)) return `<pre>${escapeHtml(part.text)}</pre>`;
  const lines = part.text.split("\n");
  const rows = lines.slice(0, 500).map(line => line.split("\t"));
  const columns = Math.min(64, Math.max(...rows.map(row => row.length)));
  return `<table class="attachment-preview-table" aria-label="${escapeHtml(part.label || "Tabelleninhalt")}"><tbody>${rows.map(row =>
    `<tr>${Array.from({ length: columns }, (_, index) => `<td>${escapeHtml(row[index] || "")}</td>`).join("")}</tr>`).join("")}</tbody></table>
    ${lines.length > 500 || rows.some(row => row.length > columns) ? '<p class="hint">Vorschau auf 500 Zeilen und 64 Spalten je Abschnitt begrenzt.</p>' : ""}`;
}

function extractedAttachmentMarkup(content) {
  if (!content) return '<p>Dateiinhalt wird gelesen …</p>';
  const parts = content.status === "ok" ? content.parts || [] : [];
  if (!parts.length) return `<p>${content.status === "desktopOnly" ? "Die integrierte Vorschau dieses Formats ist in der Desktop-App verfügbar." : "Aus dieser Datei konnte kein Inhalt für die Vorschau gelesen werden."}</p>`;
  return `<div class="attachment-preview-heading">${parts.length > 1
    ? `<label>Abschnitt <select data-attachment-preview-part>${parts.map((part, index) => `<option value="${index}">${escapeHtml(part.label || `Abschnitt ${index + 1}`)}</option>`).join("")}</select></label>`
    : `<strong>${escapeHtml(parts[0].label || "Dateiinhalt")}</strong>`}<small>Ausgelesener Inhalt${content.truncated ? " · gekürzt" : ""}</small></div>
    <div data-attachment-preview-content>${extractedAttachmentPart(parts[0], content.kind)}</div>`;
}

function bindExtractedAttachmentPreview(container, content) {
  container.querySelector("[data-attachment-preview-part]")?.addEventListener("change", event => {
    container.querySelector("[data-attachment-preview-content]").innerHTML =
      extractedAttachmentPart(content.parts[Number(event.target.value)], content.kind);
  });
}

const canvasEvidenceSelection = new WeakMap();
function canvasEvidence(module) {
  const files = [...module.images, ...(module.attachments || [])];
  const selected = canvasEvidenceSelection.get(module) || (module.values.documentPreviewOpen ? module.attachments?.[0]?.id : null);
  const index = Math.max(0, files.findIndex(file => file.id === selected));
  return { files, index, current: files[index] };
}
function graphEvidenceMarkup(module) {
  const {files,index,current} = canvasEvidence(module);
  if (!current) return '';
  const image = module.images.includes(current);
  const companion = image && module.attachments?.find(file => ['pdf','html','text','rtf','word','extracted'].includes(attachmentPreviewKind(file)));
  return `${image ? `<figure class="graph-entity-image"><img src="${escapeHtml(localAssetSource(current.dataUrl || current.source))}" draggable="false" alt="${escapeHtml(current.caption || current.name || moduleTitle(module))}"></figure>` : graphAttachmentPreview(module,current)}${companion ? `<button class="graph-file-open" data-toggle-document-preview="${escapeHtml(companion.id)}" data-preview-module="${escapeHtml(module.id)}" type="button">${escapeHtml(attachmentExtension(companion.name).toUpperCase())} im Canvas öffnen</button>` : ''}${files.length > 1 ? `<nav class="graph-evidence-nav" aria-label="Belege durchblättern"><button type="button" data-evidence-step="-1" aria-label="Vorheriger Beleg">←</button><span>${index + 1} / ${files.length}</span><button type="button" data-evidence-step="1" aria-label="Nächster Beleg">→</button></nav>` : ''}`;
}
function bindEvidencePreview(container, module) {
  const attachment = canvasEvidence(module).current;
  if (attachment) bindExtractedAttachmentPreview(container, extractedAttachmentContent(attachment));
  container.querySelectorAll('[data-evidence-step]').forEach(button => button.onclick = event => {
    event.stopPropagation();
    const {files,index,current} = canvasEvidence(module);
    if (current) { pdfPreviewCache.delete(current); htmlPreviewCache.delete(current); docxPreviewCache.delete(current); textAttachmentCache.delete(current); }
    canvasEvidenceSelection.set(module, files[(index + Number(button.dataset.evidenceStep) + files.length) % files.length].id);
    module.values.documentPreviewOpen = false;
    updateEvidencePreview(module);
  });
  container.querySelectorAll('[data-toggle-document-preview]').forEach(button => button.onclick = event => {
    event.preventDefault(); event.stopPropagation();
    toggleDocumentPreview(module.id, button.dataset.toggleDocumentPreview).catch(() => showToast('Die Dokumentvorschau konnte nicht geöffnet werden'));
  });
  container.querySelectorAll('[data-open-attachment]').forEach(button => button.onclick = event => {
    event.stopPropagation();
    openAttachmentPreview(module.id, button.dataset.openAttachment).catch(() => showToast('Die Belegvorschau konnte nicht geöffnet werden'));
  });
}
function updateEvidencePreview(module) {
  const node = elements.graphNodes.querySelector(`[data-graph-node="${CSS.escape(module.id)}"]`);
  const container = node?.querySelector('.graph-evidence-preview');
  if (!container) return;
  const minimum = canvasNodeMinimums(module);
  node.style.width = `${Math.max(Number(module.values.canvasWidth) || 0, minimum.width)}px`;
  node.style.minHeight = `${Math.max(Number(module.values.canvasHeight) || 0, minimum.height)}px`;
  node.classList.toggle('document-preview-expanded', module.values.documentPreviewOpen === true);
  container.innerHTML = graphEvidenceMarkup(module);
  bindEvidencePreview(container,module); requestCanvasEdgesRender();
}

function graphAttachmentPreview(module, attachment) {
  const previewKind = attachmentPreviewKind(attachment);
  const kind = previewKind === "extracted" ? attachmentKind(attachment) : previewKind;
  const icon = { video: "▶", audio: "♪", pdf: "PDF", html: "HTML", text: "TXT", rtf: "RTF" }[kind] || attachmentExtension(attachment.name).toUpperCase();
  const label = { video: "Videodatei", audio: "Audiodatei", pdf: "PDF-Dokument", html: "HTML-Dokument (isoliert)", text: "Textdokument", rtf: "RTF (Textvorschau)", word: "Word-Dokument", sheet: "Tabellendokument", slides: "Präsentation", file: "Dokumentdatei" }[kind] || "Dokumentdatei";
  const previewable = ["video", "pdf", "html", "text", "rtf", "word", "extracted"].includes(previewKind);
  const expanded = module.values.documentPreviewOpen === true && previewable;
  let inline = "";
  if (expanded && kind === "pdf") {
    const preview = pdfPreviewCache.get(attachment);
    inline = preview?.pages?.length
      ? `<div class="graph-document-inline graph-inline-pdf">${preview.pages.map((dataUrl, index) => `<img src="${dataUrl}" alt="Seite ${index + 1} von ${escapeHtml(attachment.name)}" />`).join("")}<span>${preview.pages.length < preview.pageCount ? `${preview.pages.length} von ${preview.pageCount} Seiten dargestellt` : `${preview.pageCount} ${preview.pageCount === 1 ? "Seite" : "Seiten"}`}</span></div>`
      : `<div class="graph-document-inline graph-inline-loading">${preview?.error ? `PDF-Vorschau nicht verfügbar: ${escapeHtml(preview.error)}` : "PDF-Vorschau wird vorbereitet …"}</div>`;
  }
  else if (expanded && kind === "html") inline = `<iframe class="graph-document-inline" sandbox="allow-same-origin" referrerpolicy="no-referrer" srcdoc="${escapeHtml(htmlPreviewCache.get(attachment) || sanitizeHtmlPreview(attachment.textPreview || "<p>HTML-Vorschau wird vorbereitet …</p>", true))}" title="HTML ${escapeHtml(attachment.name)}"></iframe>`;
  else if (expanded && ["text", "rtf"].includes(kind)) inline = `<pre class="graph-document-inline graph-inline-text">${escapeHtml(textAttachmentCache.get(attachment) || "Textvorschau wird vorbereitet …")}</pre>`;
  else if (expanded && previewKind === "word") inline = `<div class="graph-document-inline graph-inline-docx">${docxPreviewCache.get(attachment) || "<p>DOCX-Vorschau wird vorbereitet …</p>"}</div>`;
  if (expanded && previewKind === "extracted") inline = `<div class="graph-document-inline attachment-preview-body">${extractedAttachmentMarkup(extractedAttachmentContent(attachment))}</div>`;
  const action = ["video", "audio"].includes(kind)
    ? `<button class="graph-file-open" data-open-attachment="${escapeHtml(attachment.id)}" type="button">${kind === "video" ? "Play" : "Wiedergeben"}</button>`
    : previewable ? `<button class="graph-file-open" data-toggle-document-preview="${escapeHtml(attachment.id)}" data-preview-module="${escapeHtml(module.id)}" type="button">${expanded ? "Einklappen" : "Im Canvas öffnen"}</button>` : `<button class="graph-file-open" data-open-attachment="${escapeHtml(attachment.id)}" type="button">Datei ansehen</button>`;
  return `<div class="graph-document-preview graph-file-card ${kind === "video" ? "graph-video-card" : ""} ${expanded ? "expanded" : ""}"><div class="graph-file-summary"><div class="graph-file-icon">${escapeHtml(icon.slice(0, 5))}</div><div><strong title="${escapeHtml(attachment.name)}">${escapeHtml(attachment.name)}</strong><span>${escapeHtml(label)}${attachment.size ? ` · ${escapeHtml(formatFileSize(attachment.size))}` : ""}</span></div>${action}</div>${inline}</div>`;
}

async function toggleDocumentPreview(moduleId, attachmentId) {
  const module = project.modules.find((item) => item.id === moduleId);
  const attachment = module?.attachments?.find((item) => item.id === attachmentId);
  if (!module || !attachment) return;
  const opening = module.values.documentPreviewOpen !== true;
  const owner = project;
  canvasEvidenceSelection.set(module, attachment.id);
  const kind = attachmentPreviewKind(attachment);
  module.values.documentPreviewOpen = opening;
  if (opening) {
    const minimums = canvasNodeMinimums(module);
    module.values.canvasWidth = Math.max(Number(module.values.canvasWidth) || 0, minimums.width);
    module.values.canvasHeight = Math.max(Number(module.values.canvasHeight) || 0, minimums.height);
  }
  updateEvidencePreview(module);
  if (!opening) {
    pdfPreviewCache.delete(attachment);
    htmlPreviewCache.delete(attachment);
    docxPreviewCache.delete(attachment);
    textAttachmentCache.delete(attachment);
    if (attachment.storageRef) delete attachment.dataUrl;
    scheduleSave();
    return;
  }
  if (kind !== "extracted" && !attachment.dataUrl && attachment.storageRef) await hydrateAsset(attachment, project.id);
  if (project !== owner || module.values.documentPreviewOpen !== true || canvasEvidenceSelection.get(module) !== attachment.id) return;
  if (["text", "rtf"].includes(kind)) await ensureTextAttachmentPreview(attachment);
  if (kind === "extracted") await ensureExtractedAttachmentPreview(attachment, owner.id);
  if (opening && kind === "pdf" && attachment.dataUrl && !pdfPreviewCache.has(attachment)) {
    try { await ensurePdfPreview(attachment); }
    catch (error) {
      console.error("PDF-Vorschau konnte nicht gerendert werden");
      pdfPreviewCache.set(attachment, { error: errorText(error) });
      showToast("Die erste PDF-Seite konnte nicht gerendert werden");
    }
  }
  if (opening && kind === "html" && attachment.dataUrl && !htmlPreviewCache.has(attachment)) {
    try {
      const rawHtml = await (await fetchLocalAsset(attachment.dataUrl)).text();
      htmlPreviewCache.set(attachment, sanitizeHtmlPreview(rawHtml, true));
    } catch (error) {
      htmlPreviewCache.set(attachment, `<p>Die HTML-Vorschau konnte nicht erzeugt werden: ${escapeHtml(errorText(error))}</p>`);
    }
  }
  if (kind === "word") await ensureDocxAttachmentPreview(attachment);
  if (project !== owner || module.values.documentPreviewOpen !== true || canvasEvidenceSelection.get(module) !== attachment.id) return;
  updateEvidencePreview(module);
  scheduleSave();
}

const textAttachmentCache = new WeakMap();
async function ensureDocxAttachmentPreview(attachment) {
  if (!docxPreviewCache.has(attachment)) {
    try {
      const buffer = await (await fetchLocalAsset(attachment.dataUrl)).arrayBuffer();
      const result = await globalThis.mammoth.convertToHtml({ arrayBuffer: buffer }, { includeDefaultStyleMap: true });
      docxPreviewCache.set(attachment, sanitizeHtmlPreview(result.value, true));
    } catch {
      docxPreviewCache.set(attachment, "<p>Die DOCX-Vorschau konnte nicht erzeugt werden.</p>");
    }
  }
  return docxPreviewCache.get(attachment);
}

async function ensureTextAttachmentPreview(attachment) {
  if (textAttachmentCache.has(attachment)) return textAttachmentCache.get(attachment);
  const response = await fetchLocalAsset(attachment.dataUrl || attachment.source);
  if (!response.ok) throw new Error('Textbeleg konnte nicht gelesen werden');
  const blob = await response.blob();
  const bytes = new Uint8Array(await blob.slice(0, AttachmentText.byteLimit).arrayBuffer());
  const text = AttachmentText.preview(bytes, attachmentKind(attachment) === 'rtf', blob.size);
  textAttachmentCache.set(attachment, text || 'Leeres Textdokument.');
  return textAttachmentCache.get(attachment);
}

async function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import("./vendor/pdf.mjs").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.mjs", globalThis.location.href).href;
      return pdfjs;
    });
  }
  return pdfJsPromise;
}

async function ensurePdfPreview(attachment) {
  if (pdfPreviewCache.has(attachment)) return pdfPreviewCache.get(attachment);
  const pdfjs = await loadPdfJs();
  const bytes = new Uint8Array(await (await fetchLocalAsset(attachment.dataUrl)).arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data: bytes });
  try {
    const pdf = await loadingTask.promise;
    const pages = [];
    const renderCount = Math.min(pdf.numPages, 30);
    for (let pageNumber = 1; pageNumber <= renderCount; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale: 1.25 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvasContext: canvas.getContext("2d", { alpha: false }), viewport }).promise;
        pages.push(canvas.toDataURL("image/jpeg", .88));
      } finally {
        page.cleanup();
      }
    }
    const result = { pages, pageCount: pdf.numPages };
    pdfPreviewCache.set(attachment, result);
    return result;
  } finally {
    await loadingTask.destroy();
  }
}

let mediaPreviewToken = 0;

function attachmentZoomButtons() {
  return `<button type="button" class="button secondary small" data-attachment-zoom-out aria-label="Vorschau verkleinern">−</button>
    <span aria-live="polite"><span class="visually-hidden">Zoomstufe </span><span data-attachment-zoom-level>100 %</span></span>
    <button type="button" class="button secondary small" data-attachment-zoom-in aria-label="Vorschau vergrößern">+</button>
    <button type="button" class="button secondary small" data-attachment-zoom-fit>Einpassen</button>`;
}

function bindAttachmentZoom(controls, resize) {
  const smaller = controls.querySelector("[data-attachment-zoom-out]");
  const larger = controls.querySelector("[data-attachment-zoom-in]");
  const fit = controls.querySelector("[data-attachment-zoom-fit]");
  const output = controls.querySelector("[data-attachment-zoom-level]");
  let scale = 1;
  function set(next) {
    scale = next;
    smaller.disabled = scale === 1;
    larger.disabled = scale === 4;
    output.textContent = `${scale * 100} %`;
    resize(scale);
  }
  smaller.onclick = () => set(Math.max(1, scale - .25));
  larger.onclick = () => set(Math.min(4, scale + .25));
  fit.onclick = () => set(1);
  set(1);
  return () => set(1);
}

function bindImagePreviewZoom() {
  const content = elements.mediaPreviewContent;
  const image = content.querySelector(".media-image-preview img");
  if (!image) return;
  let fittedWidth = 0, drag = null, dragged = false;
  image.draggable = false;

  function resize(width, anchorX, anchorY) {
    const before = image.getBoundingClientRect();
    if (!before.width || !before.height) return;
    const zoomed = width > fittedWidth + 1;
    content.classList.toggle("media-zoomed", zoomed);
    image.style.width = zoomed ? width + "px" : "";
    image.title = zoomed ? "Klicken: Bild einpassen" : "Klicken: Bild vergrößern";
    if (!zoomed) { content.scrollTo(0, 0); return; }

    const x = anchorX ?? (before.left + before.width / 2);
    const y = anchorY ?? (before.top + before.height / 2);
    const fractionX = (x - before.left) / before.width;
    const fractionY = (y - before.top) / before.height;
    const after = image.getBoundingClientRect();
    content.scrollTo(content.scrollLeft + after.left + fractionX * after.width - x,
      content.scrollTop + after.top + fractionY * after.height - y);
  }

  function toggleZoom() {
    if (content.classList.contains("media-zoomed")) { resize(0); return; }
    fittedWidth = image.getBoundingClientRect().width;
    resize(Math.ceil(Math.max(image.naturalWidth, fittedWidth * 1.65)));
  }

  image.addEventListener("click", () => { if (!dragged) toggleZoom(); });
  image.addEventListener("wheel", event => {
    if (!content.classList.contains("media-zoomed")) fittedWidth = image.getBoundingClientRect().width;
    const delta = normalizedWheelDelta(event, event.deltaY);
    if (!delta || !fittedWidth) return;
    event.preventDefault();
    const factor = Math.exp(Math.max(-2, Math.min(2, -delta * .004)));
    const limit = Math.max(image.naturalWidth, fittedWidth * 10);
    resize(Math.min(limit, image.getBoundingClientRect().width * factor), event.clientX, event.clientY);
  }, { passive: false });
  image.addEventListener("pointerdown", event => {
    dragged = false;
    if (event.button !== 0 || event.pointerType === "touch") return;
    if (content.scrollWidth <= content.clientWidth && content.scrollHeight <= content.clientHeight) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  image.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!event.buttons) { drag = null; return; }
    if (!dragged) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return;
      dragged = true;
      image.setPointerCapture(event.pointerId);
    }
    content.scrollBy(drag.x - event.clientX, drag.y - event.clientY);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    image.addEventListener(type, event => { if (event.pointerId === drag?.id) drag = null; });
  }
}

async function openAttachmentPreview(moduleId, attachmentId) {
  const token = ++mediaPreviewToken, owner = project;
  mediaReturnFocus = document.activeElement;
  let module = project.modules.find((item) => item.id === moduleId);
  let attachment = [...(module?.attachments || []), ...(module?.images || [])].find((item) => item.id === attachmentId);
  if (!attachment) {
    module = project.modules.find((item) => [...(item.attachments || []), ...(item.images || [])].some(file => file.id === attachmentId));
    attachment = [...(module?.attachments || []), ...(module?.images || [])].find(item => item.id === attachmentId);
  }
  if (!attachment) {
    showToast("Die ausgewählte Anlage wurde nicht mehr im Vorgang gefunden");
    return;
  }
  const kind = attachmentPreviewKind(attachment);
  if (kind !== "extracted" && !attachment.dataUrl && attachment.storageRef) await hydrateAsset(attachment, owner.id);
  if (token !== mediaPreviewToken || project !== owner) return;
  const originalMissing = attachment.missing && !localAssetSource(attachment.dataUrl || attachment.source);
  elements.mediaPreviewTitle.textContent = attachment.name || "Anlage";
  elements.mediaPreviewContent.classList.remove("media-zoomed");
  elements.mediaPreviewContent.scrollTo(0, 0);
  if (originalMissing) {
    elements.mediaPreviewContent.innerHTML = '<div class="media-preview-unavailable"><p>Die Originaldatei wurde in der Ablage nicht gefunden.</p></div>';
  } else if (module.images?.includes(attachment)) {
    const source = localAssetSource(attachment.dataUrl || attachment.source);
    if (!source) throw new Error('Bilddaten fehlen');
    elements.mediaPreviewContent.innerHTML = `<figure class="media-image-preview"><img src="${escapeHtml(source)}" alt="${escapeHtml(attachment.name)}" title="Klicken: Bild vergrößern"><figcaption>${escapeHtml(attachment.caption || '')}</figcaption></figure>`;
    await ReportPdf.preloadImages(elements.mediaPreviewContent);
    if (token !== mediaPreviewToken || project !== owner) return;
    bindImagePreviewZoom();
  } else if (["audio", "video"].includes(kind) && attachment.dataUrl) {
    elements.mediaPreviewContent.innerHTML = `<${kind} controls preload="metadata" src="${escapeHtml(localAssetSource(attachment.dataUrl))}"></${kind}>`;
  } else if (kind === "pdf" && attachment.dataUrl) {
    try {
      const preview = await ensurePdfPreview(attachment);
      if (token !== mediaPreviewToken || project !== owner) return;
      elements.mediaPreviewContent.innerHTML = `<div class="media-pdf-preview">${preview.pages.map((dataUrl, index) => `<img src="${dataUrl}" alt="Seite ${index + 1} von ${escapeHtml(attachment.name)}" />`).join("")}<span>${preview.pages.length < preview.pageCount ? `${preview.pages.length} von ${preview.pageCount} Seiten dargestellt` : `${preview.pageCount} ${preview.pageCount === 1 ? "Seite" : "Seiten"}`}</span></div>`;
    } catch {
      if (token !== mediaPreviewToken || project !== owner) return;
      elements.mediaPreviewContent.innerHTML = `<div class="media-preview-unavailable"><strong>${escapeHtml(attachment.name)}</strong><p>Die PDF-Vorschau konnte nicht gerendert werden.</p></div>`;
    }
  } else if (kind === "html") {
    if (!htmlPreviewCache.has(attachment) && attachment.dataUrl) {
      const rawHtml = await (await fetchLocalAsset(attachment.dataUrl)).text();
      if (token !== mediaPreviewToken || project !== owner) return;
      htmlPreviewCache.set(attachment, sanitizeHtmlPreview(rawHtml, true));
    }
    elements.mediaPreviewContent.innerHTML = `<iframe sandbox="allow-same-origin" referrerpolicy="no-referrer" srcdoc="${escapeHtml(htmlPreviewCache.get(attachment) || sanitizeHtmlPreview(attachment.textPreview || "<p>Keine HTML-Vorschau verfügbar.</p>", true))}" title="Isolierte HTML-Vorschau"></iframe>`;
  } else if (["text", "rtf"].includes(kind)) {
    const text = await ensureTextAttachmentPreview(attachment);
    if (token !== mediaPreviewToken || project !== owner) return;
    elements.mediaPreviewContent.innerHTML = `<pre>${escapeHtml(text)}</pre>`;
  } else if (kind === "word" && attachment.dataUrl) {
    const preview = await ensureDocxAttachmentPreview(attachment);
    if (token !== mediaPreviewToken || project !== owner) return;
    elements.mediaPreviewContent.innerHTML = `<iframe sandbox="allow-same-origin" referrerpolicy="no-referrer" srcdoc="${escapeHtml(preview)}" title="Isolierte Word-Vorschau"></iframe>`;
  } else if (kind === "extracted") {
    const content = await ensureExtractedAttachmentPreview(attachment, owner.id);
    if (token !== mediaPreviewToken || project !== owner) return;
    elements.mediaPreviewContent.innerHTML = `<div class="attachment-preview-body media-extracted-preview">${extractedAttachmentMarkup(content)}</div>`;
    bindExtractedAttachmentPreview(elements.mediaPreviewContent, content);
  } else {
    elements.mediaPreviewContent.innerHTML = `<div class="media-preview-unavailable"><strong>${escapeHtml(attachment.name)}</strong><p>Für diesen Dateityp ist keine integrierte Vorschau verfügbar.</p><small>${escapeHtml(attachment.type || attachmentExtension(attachment.name))}${attachment.size ? ` · ${escapeHtml(formatFileSize(attachment.size))}` : ""}</small></div>`;
  }
  if (token !== mediaPreviewToken || project !== owner) return;
  const zoom = document.querySelector("#mediaAttachmentZoom");
  const tablePreview = elements.mediaPreviewContent.querySelector(".media-extracted-preview:has(.attachment-preview-table)");
  zoom.hidden = !tablePreview;
  if (tablePreview) {
    zoom.innerHTML = attachmentZoomButtons();
    bindAttachmentZoom(zoom, scale => {
      tablePreview.style.setProperty("--attachment-zoom", String(scale));
      if (scale === 1) tablePreview.scrollLeft = elements.mediaPreviewContent.scrollTop = 0;
    });
  } else zoom.replaceChildren();
  const saveOriginal = document.querySelector("#saveMediaOriginalButton");
  saveOriginal.disabled = originalMissing || (!attachment.storageRef && !localAssetSource(attachment.dataUrl || attachment.source));
  saveOriginal.onclick = () => saveAttachmentOriginal(attachment, owner.id)
    .catch(error => showToast(`Originaldatei konnte nicht gespeichert werden. ${errorText(error)}`));
  elements.mediaPreviewOverlay.hidden = false;
  lockBackgroundForOverlay();
  requestAnimationFrame(() => elements.closeMediaPreviewButton.focus({ preventScroll: true }));
}

async function saveAttachmentOriginal(attachment, caseId) {
  const fileName = String(attachment.name || "").split(/[/\\]/).pop() || "Anlage";
  const filePath = isDesktopApp ? await desktopSaveDialog?.({ defaultPath: fileName }) : null;
  if (isDesktopApp && !filePath) return;
  await hydrateAsset(attachment, caseId);
  const response = await fetchLocalAsset(attachment.dataUrl || attachment.source);
  if (!response.ok) throw new Error("Anlage konnte nicht gelesen werden");
  const blob = await response.blob();
  if (filePath) {
    await desktopInvoke("save_export_to_path", { filePath, base64Data: await blobToBase64(blob) });
    showToast("Originaldatei gespeichert");
  } else downloadBlob(blob, fileName);
}

function closeAttachmentPreview() {
  mediaPreviewToken++;
  elements.mediaPreviewContent.querySelector("audio, video")?.pause();
  document.querySelector("#saveMediaOriginalButton").onclick = null;
  elements.mediaPreviewOverlay.hidden = true;
  elements.mediaPreviewContent.innerHTML = "";
  unlockBackgroundAfterOverlay();
  restoreOverlayFocus(mediaReturnFocus);
}

// From a hint straight to the connection it is about, with the features unfolded.
function openRelationEditor(id, relationId) {
  const module = project.modules.find(item => item.id === id);
  if (!module) return;
  if (DocumentEditor.direct()) DocumentEditor.openReview(module, true);
  const extra = relationId.startsWith("extra:");
  selectedExtraConnectionId = extra ? relationId.slice(6) : null;
  selectedEdgeTargetId = extra ? null : id;
  if (DocumentEditor.direct()) { inspectorTab = "relation"; renderInspector(); }
  else { openModuleDetails(id, "relation"); renderCanvasEdges(); }
  const features = elements.inspector.querySelector(".relation-feature-more");
  if (!features) return;
  features.open = true;
  features.scrollIntoView({ block: "center" });
  features.querySelector("input,summary")?.focus({ preventScroll: true });
}

function openModuleDetails(id, tab = "data") {
  const module = project.modules.find((item) => item.id === id);
  if (!module) return;
  if (workView === "report") selectReportContext(id);
  selectedModuleId = module.id;
  inspectorTab = tab;
  renderInspector();
  if (document.body.classList.contains("canvas-fullscreen")) {
    document.body.classList.remove("canvas-case-open");
    document.body.classList.add("canvas-details-open");
  } else {
    document.body.classList.remove("case-panel-open");
    document.body.classList.add("inspector-panel-open");
    elements.toggleCasePanelButton.classList.remove("active");
    elements.toggleInspectorPanelButton.classList.add("active");
  }
  elements.graphNodes.querySelectorAll('[data-graph-node]').forEach(node => node.classList.toggle('selected', node.dataset.graphNode === module.id));
  if (module.type === 'freeText' && module.values.canvasNote) {
    autosizeCanvasNote(elements.graphNodes.querySelector(`[data-graph-note="${CSS.escape(module.id)}"]`));
  }
  requestCanvasEdgesRender();
}

function openCaseDetails() {
  selectedModuleId = null;
  selectedCanvasNodeIds.clear();
  selectedEdgeTargetId = null;
  selectedExtraConnectionId = null;
  renderInspector();
  if (document.body.classList.contains("canvas-fullscreen")) {
    document.body.classList.remove("canvas-details-open");
    document.body.classList.add("canvas-case-open");
  } else {
    document.body.classList.remove("inspector-panel-open");
    document.body.classList.add("case-panel-open");
    elements.toggleCasePanelButton.classList.add("active");
    elements.toggleInspectorPanelButton.classList.remove("active");
  }
}

function clearCanvasSelection(closeInspector = true) {
  resetCanvasSelectionState();
  if (closeInspector) {
    document.body.classList.remove("canvas-details-open", "canvas-case-open", "inspector-panel-open", "case-panel-open");
    elements.toggleCasePanelButton.classList.remove("active");
    elements.toggleInspectorPanelButton.classList.remove("active");
  }
  renderInspector();
  renderCanvas();
}

function resetCanvasSelectionState() {
  cancelCanvasGestures();
  clearCanvasTextSelection();
  selectedModuleId = null;
  selectedCanvasNodeIds.clear();
  selectedEdgeTargetId = null;
  selectedExtraConnectionId = null;
  connectingFromId = null;
  presentationTargetId = null;
  hideCanvasContextMenu();
  closeAttachmentPreview();
  document.body.classList.remove("canvas-details-open", "canvas-case-open", "inspector-panel-open", "case-panel-open");
  elements.toggleCasePanelButton.classList.remove("active");
  elements.toggleInspectorPanelButton.classList.remove("active");
}

function applyPresentationPath() {
  elements.graphNodes.querySelectorAll(".graph-node").forEach((node) => node.classList.remove("path-active"));
  edgeLayerQueryAll(".graph-edge-group").forEach((edge) => edge.classList.remove("path-active"));
  if (!presentationMode || !presentationTargetId) return;
  let currentId = presentationTargetId;
  const visited = new Set();
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    elements.graphNodes.querySelector(`[data-graph-node="${CSS.escape(currentId)}"]`)?.classList.add("path-active");
    if (currentId === CASE_ROOT_ID) break;
    const module = project.modules.find((item) => item.id === currentId);
    edgeLayerQueryAll(`[data-edge-target="${CSS.escape(currentId)}"]`).forEach(edge => edge.classList.add("path-active"));
    currentId = module?.values.derivedFromId || "";
  }
}

function startCanvasPan(event) {
  const forcePan = event.button === 1 || (event.button === 0 && canvasSpacePanning);
  if (!forcePan && event.button !== 0) return;
  if (!forcePan && event.target.closest(".graph-node, .graph-edge-group, .canvas-focus-toolbar, .canvas-group header, .canvas-group-resize")) return;
  if (!forcePan && event.target.closest("input, textarea, select, button, [contenteditable='true']")) return;
  if (!forcePan && event.shiftKey) {
    startCanvasMarquee(event);
    return;
  }
  if (!forcePan && (selectedModuleId || selectedCanvasNodeIds.size || hasCanvasTextSelection() || selectedEdgeTargetId || selectedExtraConnectionId || document.body.classList.contains("canvas-details-open") || document.body.classList.contains("canvas-case-open") || document.body.classList.contains("inspector-panel-open") || document.body.classList.contains("case-panel-open"))) {
    clearCanvasSelection();
  }
  event.preventDefault();
  stopCanvasViewportMotion();
  flushCanvasZoom();
  flushCanvasPan();
  cancelCanvasPointerPan?.();
  const startX = event.clientX;
  const startY = event.clientY;
  const startLeft = elements.graphViewport.scrollLeft - canvasViewportOffset.x;
  const startTop = elements.graphViewport.scrollTop - canvasViewportOffset.y;
  elements.graphViewport.classList.add("panning");
  const pointerId = event.pointerId;
  elements.graphViewport.setPointerCapture?.(pointerId);
  let active = true;
  let frame = 0;
  let latestX = startX;
  let latestY = startY;
  const apply = () => {
    frame = 0;
    scrollCanvasTo({ left: startLeft - (latestX - startX) + canvasViewportOffset.x, top: startTop - (latestY - startY) + canvasViewportOffset.y });
  };
  const move = (moveEvent) => {
    if (moveEvent.pointerId !== pointerId) return;
    latestX = moveEvent.clientX;
    latestY = moveEvent.clientY;
    if (!frame) frame = requestAnimationFrame(apply);
  };
  const stop = (stopEvent) => {
    if (stopEvent?.pointerId != null && stopEvent.pointerId !== pointerId) return;
    if (!active) return;
    active = false;
    if (frame) cancelAnimationFrame(frame);
    apply();
    elements.graphViewport.classList.remove("panning");
    if (elements.graphViewport.hasPointerCapture?.(pointerId)) elements.graphViewport.releasePointerCapture(pointerId);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", stop);
    window.removeEventListener("pointercancel", stop);
    window.removeEventListener("blur", stop);
    elements.graphViewport.removeEventListener("lostpointercapture", stop);
    if (cancelCanvasPointerPan === stop) cancelCanvasPointerPan = null;
    scheduleMiniMapRender(true);
  };
  cancelCanvasPointerPan = stop;
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", stop);
  window.addEventListener("pointercancel", stop);
  window.addEventListener("blur", stop, { once: true });
  elements.graphViewport.addEventListener("lostpointercapture", stop, { once: true });
}

function startCanvasMarquee(event) {
  event.preventDefault();
  cancelCanvasGestures();
  clearCanvasTextSelection();
  const startX = event.clientX;
  const startY = event.clientY;
  const marquee = document.createElement("div");
  marquee.className = "canvas-selection-marquee";
  document.body.appendChild(marquee);
  let frame = 0;
  let pendingPoint = { x: startX, y: startY };
  const apply = () => {
    frame = 0;
    const left = Math.min(startX, pendingPoint.x);
    const top = Math.min(startY, pendingPoint.y);
    const right = Math.max(startX, pendingPoint.x);
    const bottom = Math.max(startY, pendingPoint.y);
    Object.assign(marquee.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
    selectedCanvasNodeIds.clear();
    elements.graphNodes.querySelectorAll("[data-graph-node]").forEach((node) => {
      if (node.dataset.graphNode === CASE_ROOT_ID) return;
      const rect = node.getBoundingClientRect();
      if (rect.right >= left && rect.left <= right && rect.bottom >= top && rect.top <= bottom) selectedCanvasNodeIds.add(node.dataset.graphNode);
    });
    selectedModuleId = [...selectedCanvasNodeIds].at(-1) || null;
    elements.graphNodes.querySelectorAll("[data-graph-node]").forEach((node) => {
      node.classList.toggle("multi-selected", selectedCanvasNodeIds.has(node.dataset.graphNode));
      node.classList.toggle("selected", selectedModuleId === node.dataset.graphNode);
    });
  };
  const update = (moveEvent) => {
    pendingPoint = { x: moveEvent.clientX, y: moveEvent.clientY };
    if (!frame) frame = requestAnimationFrame(apply);
  };
  const stop = (_event, cancelled, sameOwner) => {
    if (frame) cancelAnimationFrame(frame);
    marquee.remove();
    if (!sameOwner) return;
    if (cancelled) { selectedCanvasNodeIds.clear(); selectedModuleId = null; }
    else apply();
    renderCanvas();
    renderInspector();
    if (selectedCanvasNodeIds.size) showToast(`${selectedCanvasNodeIds.size} Knoten ausgewählt`);
  };
  trackCanvasPointerGesture(event, update, stop);
}

function isImageFile(file) {
  return file?.type?.startsWith("image/") || /\.(avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i.test(file?.name || "");
}

function isVideoFile(file) {
  return file?.type?.startsWith("video/") || /\.(m4v|mov|mp4|webm)$/i.test(file?.name || "");
}

function isDocumentFile(file) {
  return ["pdf", "html", "word", "extracted", "rtf", "text"].includes(attachmentPreviewKind(file))
    || file?.type === "application/json";
}

function isSupportedCanvasFile(file) {
  return isImageFile(file) || isVideoFile(file) || attachmentKind(file) === "audio" || isDocumentFile(file);
}

function sanitizeHtmlPreview(rawHtml, allowEmbeddedImages = false) {
  try {
    const documentPreview = new DOMParser().parseFromString(String(rawHtml), "text/html");
    documentPreview.querySelectorAll("script, iframe, frame, object, embed, link, base, form, meta[http-equiv], animate, animateMotion, animateTransform, set").forEach((element) => element.remove());
    documentPreview.querySelectorAll("*").forEach((element) => {
      [...element.attributes].forEach((attribute) => {
        const name = attribute.name.toLocaleLowerCase("de-DE");
        const embeddedImage = allowEmbeddedImages && ["src", "srcset"].includes(name) && /^data:image\//i.test(attribute.value);
        // Only an existing target in this very document can be navigated to.
        // Sanitization removes external navigation; sandbox/CSP prohibit scripts
        // and external resources. SVG animation must not reintroduce URLs.
        const localAnchor = name === "href" && element.localName === "a" && /^#[a-z][\w:.-]*$/i.test(attribute.value) && documentPreview.getElementById(attribute.value.slice(1));
        if (name.startsWith("on") || ["target", "ping", "srcdoc", "xlink:href"].includes(name) || (!embeddedImage && !localAnchor && ["src", "srcset", "href", "action", "formaction"].includes(name))) element.removeAttribute(attribute.name);
      });
    });
    const policy = documentPreview.createElement("meta");
    policy.setAttribute("http-equiv", "Content-Security-Policy");
    policy.setAttribute("content", "default-src 'none'; script-src 'none'; object-src 'none'; form-action 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; media-src data:");
    documentPreview.head.prepend(policy);
    // With allow-same-origin (NEVER allow-scripts), local fragment navigation
    // works in WebKit/Chromium. The fixed base avoids inheriting the app URL.
    // Sanitization and CSP also apply to imported textPreview fallbacks above.
    const localBase = documentPreview.createElement("base");
    localBase.setAttribute("href", "about:srcdoc");
    documentPreview.head.prepend(localBase);
    return documentPreview.documentElement.outerHTML;
  } catch {
    return `<pre>${escapeHtml(String(rawHtml).slice(0, 80000))}</pre>`;
  }
}

async function createAttachment(file) {
  const [dataUrl, sha256] = await Promise.all([readAsDataUrl(file), hashFile(file)]);
  const previewKind = attachmentKind(file);
  let textPreview = "";
  if (previewKind === "text") {
    try {
      const content = AttachmentText.preview(new Uint8Array(await file.slice(0, AttachmentText.byteLimit).arrayBuffer()), false, file.size);
      textPreview = content;
    } catch {
      textPreview = "";
    }
  }
  return { id: createId(), name: file.name, dataUrl, textPreview, previewKind, addedAt: new Date().toISOString(), type: file.type, size: file.size, lastModified: file.lastModified, sha256 };
}

let activeAssetImports = 0;
async function trackAssetImport(operation) {
  if (fullBackupActive || storageLoadFailed) { showToast("Die Ablage ist momentan für Dateiimporte gesperrt."); return; }
  activeAssetImports++;
  try { return await operation(); } finally { activeAssetImports--; }
}
function addModuleFiles(module, files, options = {}) {
  return trackAssetImport(() => addModuleFilesData(module, files, options));
}
async function addModuleFilesData(module, files, { includeInReport = undefined, imagesOnly = false } = {}) {
  const owner = project;
  const supportedFiles = files.filter(imagesOnly ? isImageFile : isSupportedCanvasFile);
  if (!supportedFiles.length) return showToast(imagesOnly ? "Kein unterstütztes Bild erkannt" : "Kein unterstütztes Bild, Video oder Dokument erkannt");
  const maxBytes = 50 * 1024 * 1024;
  const images = [], attachments = [];
  for (const file of supportedFiles) {
    if (file.size > maxBytes) {
      showToast(`${file.name}: maximal 50 MB`);
      continue;
    }
    if (isImageFile(file)) {
      const [dataUrl, sha256] = await Promise.all([readAsDataUrl(file), hashFile(file)]);
      images.push({
        id: createId(), name: file.name, caption: "", dataUrl, addedAt: new Date().toISOString(),
        type: file.type, size: file.size, lastModified: file.lastModified, sha256,
        ...(includeInReport !== undefined ? { includeInReport: Boolean(includeInReport) } : {}),
      });
    } else {
      attachments.push(await createAttachment(file));
    }
    if (project !== owner) return showToast("Vorgang gewechselt. Bitte den Dateiimport erneut starten.");
    if (!owner.modules.includes(module)) return showToast("Die Karte wurde entfernt. Bitte den Dateiimport erneut starten.");
  }
  const count = images.length + attachments.length;
  if (!count) return;
  module.images.push(...images);
  (module.attachments ||= []).push(...attachments);
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    try {
      await DualReport.addModuleAssets(module, { images, attachments });
    } catch (error) {
      // Roll back locally if host rejected the asset (e.g. case switched).
      module.images = module.images.filter((i) => !images.includes(i));
      module.attachments = module.attachments.filter((a) => !attachments.includes(a));
      return showToast(`Bild konnte nicht im Hauptfenster gespeichert werden: ${errorText(error)}`);
    }
    if (project !== owner || !owner.modules.includes(module)) return;
    renderInspector();
    DocumentEditor?.syncRemote?.({ changedIds: [module.id] });
    showToast(`${count} ${imagesOnly ? (count === 1 ? "Bild" : "Bilder") : (count === 1 ? "Datei" : "Dateien")} hinzugefügt`);
    return;
  }
  try { await persistProjectAssets(owner); } catch (error) { showToast(`Anlage konnte noch nicht ausgelagert werden: ${errorText(error)}`); }
  if (project !== owner || !owner.modules.includes(module)) return;
  renderInspector();
  renderModules();
  scheduleSave();
  DocumentEditor?.syncRemote?.({ changedIds: [module.id] });
  if (module.type === "docCard") readCardContents(module);
  showToast(`${count} ${imagesOnly ? (count === 1 ? "Bild" : "Bilder") : (count === 1 ? "Datei" : "Dateien")} hinzugefügt`);
}

function formatFileSize(bytes) {
  if (!Number.isFinite(Number(bytes))) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function hashFile(file) {
  try {
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return "";
  }
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function openNewCaseModeDialog() {
  document.querySelector(".case-mode-dialog")?.remove();
  const preselected = storedCaseModeDefault();
  const templates = caseTemplatesFor(workspaceForNewCase());
  const dialog = document.createElement("dialog");
  dialog.className = "canvas-action-dialog case-mode-dialog";
  dialog.setAttribute("aria-labelledby", "caseModeDialogTitle");
  dialog.innerHTML = `<form method="dialog" class="form-stack"><h2 id="caseModeDialogTitle">Neuen Vorgang anlegen</h2><p class="hint">Möchtest du online recherchieren oder deine Arbeitsschritte dokumentieren?</p><div class="case-mode-tiles" role="radiogroup" aria-label="Art des Vorgangs">${Object.entries(CASE_MODES).map(([key, mode]) => `<label class="case-mode-tile"><input type="radio" name="caseMode" value="${key}" ${key === preselected ? "checked" : ""} /><strong>${escapeHtml(mode.label)}</strong><span>${escapeHtml(mode.description)}</span></label>`).join("")}</div><label class="field" data-case-template-field ${preselected === "documentationReport" && templates.length ? "" : "hidden"}>Vorgangsvorlage<select name="template"><option value="">Leer</option>${templates.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("")}</select></label><div class="inspector-actions"><button class="button primary" type="submit" data-case-mode-create>Vorgang anlegen</button><button class="button secondary" type="button" data-dialog-cancel>Abbrechen</button></div></form>`;
  document.body.append(dialog);
  dialog.querySelector("[data-dialog-cancel]").onclick = () => dialog.close();
  dialog.addEventListener("close", () => dialog.remove());
  const form = dialog.querySelector("form");
  form.querySelectorAll("[name=caseMode]").forEach(radio => radio.addEventListener("change", () => {
    form.querySelector("[data-case-template-field]").hidden = radio.value !== "documentationReport" || !templates.length;
  }));
  form.onsubmit = event => {
    event.preventDefault();
    const data = new FormData(form), mode = data.get("caseMode");
    dialog.close();
    createNewProject(mode, templates.find(item => item.id === data.get("template")));
  };
  dialog.showModal();
  dialog.querySelector("input:checked")?.focus();
  return dialog;
}

async function createNewProject(mode = "osint", template) {
  mode = caseMode({ mode });
  if (!await saveDraft()) return;
  if (!projectIsDetached) releasePersistedAssetData(project);
  const workspaceId = workspaceForNewCase();
  openWorkspaceForNewCase(workspaceId);
  project = defaultProject();
  project.workspaceId = workspaceId;
  project.mode = mode;
  if (isDocumentationCase()) {
    if (template?.workspaceId === workspaceId) applyCaseTemplate(project, template);
    workView = "canvas";
  }
  try { localStorage.setItem(CASE_MODE_DEFAULT_KEY, mode); } catch { /* optional convenience */ }
  project.onboarding = true;
  projectIsDetached = false;
  caseStore.cases.push(project);
  caseStore.activeCaseId = project.id;
  selectedModuleId = null;
  connectingFromId = null;
  selectedEdgeTargetId = null;
  selectedExtraConnectionId = null;
  inspectorTab = "data";
  showWorkarea();
  saveDraft();
  if (isDesktopApp) desktopInvoke("ensure_case_directory", { caseId: project.id }).catch(() => {});
  showToast("Neuer Vorgang – bitte zuerst die Falldaten erfassen");
}

function showToast(message) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add("visible");
  toastTimer = setTimeout(() => elements.toast.classList.remove("visible"), 2200);
}

function renderAll() {
  applyCaseMode();
  renderCaseForm();
  renderPalette();
  renderCanvasFilters();
  renderModules();
  renderInspector();
  updateCaseContext();
  setWorkView(workView, false);
}

function hasOsintReport(item = project) {
  return caseMode(item) === "osint";
}

function applyCaseMode() {
  if (typeof DualReport !== "undefined") DualReport.updateHostButtons();
  else document.getElementById('dualReportButton').hidden = true;
  document.body.classList.toggle("case-mode-documentation", isDocumentationCase());
  elements.canvasQuickAddButton.title = isDocumentationCase() ? "Kärtchen, Notiz, Checkliste, Person oder Datei hinzufügen" : "Entität, Notiz, Checkliste oder Datei hinzufügen";
  const overviewName = isDocumentationCase() ? "Vorgangsübersicht" : "Rechercheübersicht";
  document.querySelector('#canvasOverviewSelect option[value="research"]').textContent = overviewName;
  document.querySelector("#presentationModeButton").textContent = `◎ ${overviewName}`;
  const peopleOption = document.querySelector('#canvasOverviewSelect option[value="people"]');
  if (peopleOption) { peopleOption.hidden = isDocumentationCase(); peopleOption.disabled = isDocumentationCase(); }
  const switchCanvas = document.querySelector('.view-switch [data-work-view="canvas"]');
  if (switchCanvas) switchCanvas.textContent = isDocumentationCase() ? "Canvas" : "Recherche-Canvas";
}

function setWorkView(view, shouldRender = true) {
  if (view === 'report' && hasOsintReport() && elements.previewOverlay.hidden) return openLiveReport();
  hideCanvasContextMenu();
  const nextView = view === "report" ? "report" : "canvas";
  if (nextView !== "canvas") resetCanvasSelectionState();
  workView = nextView;
  const printButton = document.querySelector("#printButton");
  // Documentation exports only in its report tab (text file, PDF); a card list copy no longer exists (v262).
  printButton.hidden = isDocumentationCase();
  document.body.classList.toggle("work-canvas-view", workView === "canvas");
  document.body.classList.toggle("work-report-view", workView === "report");
  document.documentElement.classList.toggle("work-report-root", workView === "report" && !document.body.classList.contains("canvas-fullscreen"));
  document.body.classList.remove("case-panel-open", "inspector-panel-open", "canvas-details-open", "canvas-case-open");
  elements.toggleCasePanelButton.classList.remove("active");
  elements.toggleInspectorPanelButton.classList.remove("active");
  document.querySelectorAll("[data-work-view]").forEach((button) => {
    const active = button.dataset.workView === workView;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  const canvasActive = workView === "canvas";
  elements.modulePalette.hidden = true;
  elements.canvasWorkbench.hidden = !canvasActive;
  elements.graphToolbar.hidden = !canvasActive;
  elements.graphViewport.hidden = !canvasActive;
  const showList = !canvasActive && isDocumentationCase();
  elements.reportCanvas.hidden = elements.reportLayout.hidden = !showList;
  if (!isDocumentationCase() && elements.reportCanvas.childElementCount) elements.reportCanvas.replaceChildren();
  if (shouldRender) renderModules();
  if (canvasActive) centerCanvasOnOrigin();
}

function toggleWorkPanel(panel) {
  const casePanel = panel === "case";
  const className = casePanel ? "case-panel-open" : "inspector-panel-open";
  const otherClass = casePanel ? "inspector-panel-open" : "case-panel-open";
  const willOpen = !document.body.classList.contains(className);
  if (!casePanel && willOpen) {
    if (workView === "report") {
      const id = reportContextCardId(elements.reportCanvas.querySelector(".report-context-selected"));
      if (id) return openModuleDetails(id, isDocumentationCase() ? "data" : "report");
    }
    if (!selectedModuleId || workView === "report") {
      showToast("Zuerst einen Baustein auswählen");
      return;
    }
  }
  document.body.classList.remove(otherClass);
  document.body.classList.toggle(className, willOpen);
  elements.toggleCasePanelButton.classList.toggle("active", casePanel && willOpen);
  elements.toggleInspectorPanelButton.classList.toggle("active", !casePanel && willOpen);
}

function closeWorkPanels() {
  document.body.classList.remove("case-panel-open", "inspector-panel-open", "canvas-details-open", "canvas-case-open");
  elements.toggleCasePanelButton.classList.remove("active");
  elements.toggleInspectorPanelButton.classList.remove("active");
}

function createCanvasNote(position) {
  const module = {
    id: createId(),
    type: "freeText",
    values: {
      heading: "Notiz",
      text: "",
      canvasNote: true,
      canvasWidth: 480,
      canvasHeight: 320,
      includeAccessed: false,
      includeInReport: false,
      internalNotes: "",
      relationBasis: [],
    },
    narrative: "",
    autoText: false,
    images: [],
    attachments: [],
  };
  project.canvas.positions[module.id] = {
    x: position.x - 120,
    y: position.y - 55,
  };
  project.modules.push(module);
  selectedModuleId = module.id;
  selectedEdgeTargetId = null;
  inspectorTab = "data";
  renderModules();
  renderInspector();
  scheduleSave();
  requestAnimationFrame(() => elements.graphNodes.querySelector(`[data-graph-note="${CSS.escape(module.id)}"]`)?.focus());
  showToast("Notizzettel hinzugefügt");
}

function addCanvasNoteAt(event) {
  if (presentationMode || event.target.closest(".graph-node, .graph-edge-group, .canvas-focus-toolbar")) return;
  createCanvasNote(canvasLogicalPoint(event.clientX, event.clientY));
}

// Placeholders a dropped file starts with. A type change removes them only while
// they are still untouched, so they never leak into another entity's text.
const DROPPED_FILE_PLACEHOLDERS = Object.freeze({
  image: "Als Rechercheunterlage im Fall-Canvas abgelegt",
  video: "Videodatei als Medienbeleg im Recherche-Canvas",
  document: "Dokumentdatei im Recherche-Canvas",
  source: "Lokal abgelegte Datei",
});

function addCanvasFiles(files, clientX, clientY) {
  return trackAssetImport(() => addCanvasFilesData(files, clientX, clientY));
}
async function addCanvasFilesData(files, clientX, clientY) {
  const owner = project;
  const supportedFiles = files.filter(isSupportedCanvasFile);
  if (!supportedFiles.length) return showToast("Kein unterstütztes Bild, Video oder Dokument erkannt");
  const rect = elements.graphSurface.getBoundingClientRect();
  const baseX = (clientX - rect.left) / canvasZoom - CANVAS_ORIGIN.x;
  const baseY = (clientY - rect.top) / canvasZoom - CANVAS_ORIGIN.y;
  const additions = [];
  for (const [index, file] of supportedFiles.entries()) {
    if (file.size > 50 * 1024 * 1024) {
      showToast(`${file.name}: maximal 50 MB`);
      continue;
    }
    const imageFile = isImageFile(file);
    const videoFile = isVideoFile(file);
    const module = isDocumentationCase() ? createDocCard({ title: file.name.replace(/\.[^.]+$/, "") }) : {
      id: createId(),
      type: imageFile ? "evidence" : videoFile ? "media" : "document",
      values: {
        title: file.name.replace(/\.[^.]+$/, ""),
        description: imageFile ? DROPPED_FILE_PLACEHOLDERS.image : videoFile ? DROPPED_FILE_PLACEHOLDERS.video : DROPPED_FILE_PLACEHOLDERS.document,
        source: DROPPED_FILE_PLACEHOLDERS.source,
        attributionStatus: "unresolved",
        includeAccessed: false,
        includeInReport: false,
        internalNotes: "",
        researchObjectRole: imageFile ? "researchObject" : "evidence",
        needsClassification: imageFile,
        relationBasis: [],
        canvasWidth: 290,
      },
      narrative: "",
      autoText: true,
      images: [],
      attachments: [],
    };
    if (imageFile) {
      const [dataUrl, sha256] = await Promise.all([readAsDataUrl(file), hashFile(file)]);
      module.images.push({ id: createId(), name: file.name, caption: "", dataUrl, addedAt: new Date().toISOString(), type: file.type, size: file.size, lastModified: file.lastModified, sha256 });
    } else {
      module.attachments.push(await createAttachment(file));
    }
    if (project !== owner) return showToast("Vorgang gewechselt. Bitte den Dateiimport erneut starten.");
    additions.push({ module, position: { x: baseX + index * 34, y: baseY + index * 38 } });
  }
  if (!additions.length) return;
  for (const { module, position } of additions) {
    owner.canvas.positions[module.id] = position;
    owner.modules.push(module);
    module.narrative = generateNarrative(module);
    selectedModuleId = module.id;
  }
  try { await persistProjectAssets(owner); } catch (error) { showToast(`Anlage konnte noch nicht ausgelagert werden: ${errorText(error)}`); }
  if (project !== owner) return;
  inspectorTab = "data";
  renderModules();
  renderInspector();
  scheduleSave();
  readPendingCardContents();
  const added = additions.length;
  showToast(isDocumentationCase() ? `${added} Datei${added === 1 ? "" : "en"} als Kärtchen abgelegt` : `${added} Datei${added === 1 ? "" : "en"} als Canvas-Knoten abgelegt`);
}

document.querySelectorAll("[data-workspace-picker]").forEach(button => button.onclick = () => openWorkspacePicker());
document.querySelector("#casesButton").addEventListener("click", showDashboard);
document.querySelector("#newProjectButton").addEventListener("click", () => openNewCaseModeDialog());
document.querySelector("#dashboardNewCaseButton").addEventListener("click", () => openNewCaseModeDialog());
// Keep each action attached to its original button and persistence handler.
function closeDashboardMenus(except = null) {
  for (const menu of document.querySelectorAll(".dashboard-menu[open]")) {
    if (menu !== except) menu.open = false;
  }
}
document.addEventListener("click", event => {
  const menu = event.target.closest(".dashboard-menu");
  const action = menu && event.target.closest("button");
  if (action) menu.querySelector("summary").focus({preventScroll:true});
  closeDashboardMenus(action ? null : menu);
}, true);
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const menu = document.querySelector(".dashboard-menu[open]");
  if (!menu) return;
  event.preventDefault();
  event.stopPropagation();
  menu.open = false;
  menu.querySelector("summary").focus();
}, true);
document.addEventListener("focusin", event => closeDashboardMenus(event.target.closest(".dashboard-menu")));
document.addEventListener("toggle", event => {
  const menu = event.target;
  if (!menu.matches?.(".dashboard-menu[open]")) return;
  const panel = menu.querySelector("div");
  panel.style.removeProperty("translate");
  const rect = panel.getBoundingClientRect();
  const dx = Math.max(12 - rect.left, Math.min(0, innerWidth - 12 - rect.right));
  const dy = rect.bottom > innerHeight - 12 && rect.top > rect.height + menu.offsetHeight + 20
    ? -rect.height - menu.offsetHeight - 12 : 0;
  panel.style.translate = dx + "px " + dy + "px";
  if (!dy && rect.bottom > innerHeight - 12) panel.scrollIntoView({block:"nearest"});
}, true);
document.querySelector("#dashboardOpenProjectButton").addEventListener("click", restoreFullBackup);
if (isDesktopApp) {
  const storageUsageButton = document.querySelector("#storageUsageButton");
  storageUsageButton.hidden = false;
  storageUsageButton.addEventListener("click", showSafetyStorage);
  document.querySelector("#dashboardBackupButton").textContent = "Vollsicherung (.zip)";
  document.querySelector("#dashboardBackupButton").title = "Vorgänge, Bilder, Belege, Profile/Logos und verwaltete Exporte vollständig sichern";
  document.querySelector("#dashboardOpenProjectButton").textContent = "ZIP wiederherstellen";
  document.querySelector("#dashboardOpenProjectButton").title = "Komplette Ablage aus einer ZIP-Sicherung wiederherstellen; bisherigen Stand als Rückfall erhalten";
}
document.querySelector("#dashboardBackupButton").addEventListener("click", exportFullBackup);
document.querySelector("#manageProfilesButton").addEventListener("click", openProfileManager);
document.querySelector("#closeProfilesButton").addEventListener("click", closeProfileManager);
elements.profileOverlay.addEventListener("click", (event) => { if (event.target === elements.profileOverlay) closeProfileManager(); });
document.querySelector("#openSettingsButton").addEventListener("click", openSettings);
document.querySelector("#openAboutButton").addEventListener("click", event => {
  openAbout({ returnFocus: event.currentTarget.closest(".topbar-more")?.querySelector("summary") || event.currentTarget });
});
document.querySelector("#closeAboutButton").addEventListener("click", closeAbout);
elements.aboutOverlay.addEventListener("click", (event) => { if (event.target === elements.aboutOverlay) closeAbout(); });
for (const button of elements.aboutOverlay.querySelectorAll("[data-about-document]")) button.addEventListener("click", () => showAboutDocument(button));
document.getElementById("openPhraseLibraryButton").addEventListener("click", event => {
  openPhraseLibrary({ returnFocus: event.currentTarget.closest(".topbar-more")?.querySelector("summary") || event.currentTarget });
});
document.getElementById("closePhraseLibraryButton").addEventListener("click", closePhraseLibrary);
elements.phraseLibraryOverlay.addEventListener("click", event => { if (event.target === elements.phraseLibraryOverlay) closePhraseLibrary(); });
elements.phraseLibraryOverlay.addEventListener("keydown", trapPhraseLibraryTab);
document.getElementById("closeEvidenceGalleryButton").addEventListener("click", () => closeEvidenceGallery());
elements.evidenceGalleryOverlay.addEventListener("click", event => {
  if (event.target === elements.evidenceGalleryOverlay) closeEvidenceGallery();
  else handleEvidenceGalleryClick(event);
});
elements.evidenceGalleryOverlay.addEventListener("keydown", trapEvidenceGalleryTab);
document.getElementById("evidenceGallerySearch").addEventListener("input", renderEvidenceGallery);
document.getElementById("evidenceGalleryType").addEventListener("change", renderEvidenceGallery);
elements.caseSearchHits.addEventListener("click", event => {
  const hit = event.target.closest("[data-search-hit]");
  if (hit) openCaseSearchPreview(hit);
});
document.querySelector("#closeSettingsButton").addEventListener("click", closeSettings);
elements.settingsOverlay.addEventListener("click", (event) => { if (event.target === elements.settingsOverlay) closeSettings(); });
elements.textProviderSelect.addEventListener("change", (event) => {
  if (reportRedactionSession?.active) reportRedactionSession.cancelRequested = true;
  textGenerationSettings.provider = event.target.value === "localLlm" ? "localLlm" : "ruleBased";
  localStorage.setItem(TEXT_GENERATION_STORE_KEY, textGenerationSettings.provider);
  if (textGenerationSettings.provider === "localLlm" && !textGenerationSettings.model) {
    elements.localModelTestResult.textContent = "Noch kein lokales Sprachmodell eingerichtet. Bitte wähle zuerst eine GGUF-Datei aus.";
    elements.localModelTestResult.classList.add("error");
    elements.localModelTestResult.hidden = false;
  }
  renderInspector();
  renderModules();
  showToast(textGenerationSettings.provider === "ruleBased"
    ? "Regelbasierte Erzeugung aktiviert. Vorhandene manuelle und lokal formulierte Texte bleiben erhalten."
    : "Lokales Sprachmodell aktiviert. Vorhandene Texte bleiben erhalten.");
});
elements.selectLocalModelButton.addEventListener("click", chooseLocalModel);
document.querySelector("#selectDocumentationModelButton")?.addEventListener("click", chooseDocumentationModel);
document.querySelector("#addPhraseButton")?.addEventListener("click", () => openPhraseEditor());
document.querySelector("#removeDocumentationModelButton")?.addEventListener("click", removeDocumentationModel);
elements.testLocalModelButton.addEventListener("click", testLocalModel);
elements.removeLocalModelButton.addEventListener("click", removeLocalModel);
document.querySelector("#backToCasesButton").addEventListener("click", showDashboard);
const saveProjectButton = document.querySelector("#saveProjectButton");
if (!isDesktopApp) {
  saveProjectButton.hidden = false;
  saveProjectButton.addEventListener("click", exportProject);
}
document.querySelector("#openProjectButton").addEventListener("click", openProjectImport);
document.querySelector("#saveCaseTemplateButton").addEventListener("click", openSaveCaseTemplate);
document.querySelector("#caseTemplatesButton").addEventListener("click", () => openCaseTemplates(activeWorkspaceId));
bindWorkspaceDesk();
document.querySelector("#checklistTemplatesButton").addEventListener("click", () => openChecklistDialog());
document.querySelectorAll(".topbar-more-menu button").forEach((button) => button.addEventListener("click", () => button.closest("details")?.removeAttribute("open")));
const topbarMore = document.querySelector(".topbar-more");
function positionTopbarMoreMenu() {
  if (!topbarMore?.open) return;
  const rect = topbarMore.querySelector("summary").getBoundingClientRect();
  const right = Math.max(10, window.innerWidth - rect.right);
  topbarMore.style.setProperty("--topbar-menu-top", `${Math.min(window.innerHeight - 150, rect.bottom + 8)}px`);
  topbarMore.style.setProperty("--topbar-menu-right", `${right}px`);
}
topbarMore?.addEventListener("toggle", () => {
  if (!topbarMore.open) return;
  document.querySelector("#saveCaseTemplateButton").hidden = elements.caseWorkarea.hidden || projectIsDetached || !isDocumentationCase();
  requestAnimationFrame(positionTopbarMoreMenu);
});
window.addEventListener("resize", positionTopbarMoreMenu);
document.querySelector("#printButton").addEventListener("click", () => {
  if (!isDocumentationCase()) printProject();
});

document.querySelector("#closePreviewButton").addEventListener("click", closePreview);
elements.previewCasesButton.addEventListener("click", closePreviewToDashboard);
elements.closeMediaPreviewButton.addEventListener("click", closeAttachmentPreview);
elements.mediaPreviewOverlay.addEventListener("click", (event) => { if (event.target === elements.mediaPreviewOverlay) closeAttachmentPreview(); });
document.querySelector("#systemPrintButton").addEventListener("click", exportPdfReport);
document.querySelector("#arrangeCanvasButton").addEventListener("click", goToCanvasOrigin);
elements.canvasQuickAddButton.addEventListener("click", () => {
  const viewportRect = elements.graphViewport.getBoundingClientRect();
  const buttonRect = elements.canvasQuickAddButton.getBoundingClientRect();
  openCanvasContextMenuAt(
    viewportRect.left + viewportRect.width / 2,
    viewportRect.top + viewportRect.height / 2,
    buttonRect.left,
    buttonRect.top,
  );
});
document.querySelector("#addCanvasFilesButton").addEventListener("click", () => {
  pendingCanvasFilePoint = null;
  elements.canvasFileInput.click();
});
elements.canvasFileInput.addEventListener("change", () => {
  if (pendingAttachmentModuleId) {
    const module = project.modules.find((item) => item.id === pendingAttachmentModuleId);
    pendingAttachmentModuleId = null;
    if (module) addModuleFiles(module, [...elements.canvasFileInput.files]);
    elements.canvasFileInput.value = "";
    return;
  }
  const viewportRect = elements.graphViewport.getBoundingClientRect();
  const surfaceRect = elements.graphSurface.getBoundingClientRect();
  const clientPoint = pendingCanvasFilePoint
    ? {
        x: surfaceRect.left + (pendingCanvasFilePoint.x + CANVAS_ORIGIN.x) * canvasZoom,
        y: surfaceRect.top + (pendingCanvasFilePoint.y + CANVAS_ORIGIN.y) * canvasZoom,
      }
    : { x: viewportRect.left + viewportRect.width / 2, y: viewportRect.top + viewportRect.height / 2 };
  addCanvasFiles([...elements.canvasFileInput.files], clientPoint.x, clientPoint.y);
  pendingCanvasFilePoint = null;
  elements.canvasFileInput.value = "";
});
document.querySelector("#openCanvasFullscreenButton").addEventListener("click", enterCanvasFullscreen);
document.querySelector("#closeCanvasFullscreenButton").addEventListener("click", exitCanvasFullscreen);
document.querySelector("#hideCanvasToolbarButton").addEventListener("click", () => setCanvasToolbarHidden(true, { focus: true }));
document.querySelector("#showCanvasToolbarButton").addEventListener("click", () => setCanvasToolbarHidden(false, { focus: true }));
document.querySelector("#zoomOutButton").addEventListener("click", () => queueCanvasZoom(1 / 1.18));
document.querySelector("#zoomInButton").addEventListener("click", () => queueCanvasZoom(1.18));
elements.fullscreenOriginButton.addEventListener("click", goToCanvasOrigin);
document.querySelectorAll('[data-canvas-start]').forEach(button => button.addEventListener('click', goToResearchStart));
document.querySelectorAll('[data-canvas-fit]').forEach(button => button.addEventListener('click', () => fitCanvasToView('auto')));
elements.toggleCasePanelButton.addEventListener("click", () => toggleWorkPanel("case"));
elements.toggleInspectorPanelButton.addEventListener("click", () => toggleWorkPanel("inspector"));
document.querySelector("#closeCasePanelButton").addEventListener("click", closeWorkPanels);
document.querySelector("#closeInspectorPanelButton").addEventListener("click", closeWorkPanels);
elements.toggleExplorerButton.addEventListener("click", () => toggleCaseExplorer());
elements.fullscreenExplorerButton.addEventListener("click", () => toggleCaseExplorer());
elements.closeExplorerButton.addEventListener("click", () => toggleCaseExplorer(false));
elements.toggleMiniMapButton.addEventListener("click", toggleCanvasMiniMap);
elements.fullscreenMiniMapButton.addEventListener("click", toggleCanvasMiniMap);
elements.fullscreenReportButton.addEventListener("click", () => {
  if (!hasOsintReport()) return;
  exitCanvasFullscreen();
  openLiveReport();
});
elements.openCaseFolderButton.addEventListener("click", async () => {
  if (!isDesktopApp) return;
  const owner = project;
  elements.openCaseFolderButton.disabled = true;
  try {
    if (!await saveDraft()) throw new Error('Der Vorgang konnte zuvor nicht gespeichert werden.');
    if (project !== owner) return;
    const path = await desktopInvoke("open_case_directory", { caseId: owner.id });
    showToast(`Vorgangsordner an Finder/Explorer übergeben: ${path}`);
  } catch (error) {
    showToast(`Vorgangsordner konnte nicht geöffnet werden: ${errorText(error)}`);
  } finally {
    elements.openCaseFolderButton.disabled = false;
  }
});
elements.undoButton.addEventListener("click", undoProject);
elements.redoButton.addEventListener("click", redoProject);
elements.fullscreenUndoButton.addEventListener("click", undoProject);
elements.fullscreenRedoButton.addEventListener("click", redoProject);
elements.presentationModeButton.addEventListener("click", togglePresentationMode);
document.querySelector('#fullscreenHtmlExportButton').addEventListener('click', openCanvasHtmlExportDialog);
document.querySelector('#fullscreenPeopleButton').addEventListener('click', () => openResearchOverview('people', project.modules.find(module => module.id === selectedModuleId && module.type === 'person')?.id || ''));
document.querySelector('#canvasOverviewSelect').addEventListener('change', event => {
  if (event.target.value === 'html-export') openCanvasHtmlExportDialog();
  else if (event.target.value) openResearchOverview(event.target.value);
  event.target.value = '';
});
elements.canvasTextSmallerButton.addEventListener("click", () => stepCanvasTextScale(-1));
elements.canvasTextSizeButton.addEventListener("click", () => setCanvasTextScale(1));
elements.canvasTextLargerButton.addEventListener("click", () => stepCanvasTextScale(1));
document.getElementById('dualReportButton').onclick = async () => {
  if (!hasOsintReport()) return;
  await DualReport.openHost({ focusId: DocumentEditor.direct() ? DocumentEditor.selectedId() : selectedModuleId });
};

function openLiveReport() {
  return loadReportPreview(null, true);
}
document.querySelectorAll("[data-work-view]").forEach((button) => button.addEventListener("click", () => setWorkView(button.dataset.workView)));
elements.modulePalette.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || !event.target.matches("#entityTypePicker")) return;
  event.preventDefault();
  addEntitySelection(event.target.value);
});
elements.caseSearchInput.addEventListener("input", renderDashboard);
elements.caseModeFilter.addEventListener("change", renderDashboard);
document.querySelector("#caseSort").addEventListener("change", renderDashboard);
document.querySelector("#activeFilterButton").addEventListener("click", () => {
  dashboardTrashView = dashboardArchiveView = false;
  renderDashboard();
});
document.querySelector("#trashFilterButton").addEventListener("click", () => {
  dashboardTrashView = !dashboardTrashView;
  dashboardArchiveView = false;
  if (dashboardTrashView) void loadCaseTrash();
  else renderDashboard();
});
elements.archiveFilterButton.addEventListener("click", () => {
  dashboardTrashView = false;
  dashboardArchiveView = !dashboardArchiveView;
  renderDashboard();
});
elements.canvasSearchInput.addEventListener("input", () => {
  canvasSearchQuery = elements.canvasSearchInput.value.trim().toLocaleLowerCase("de-DE");
  requestCanvasRender();
});
elements.canvasCategoryFilter.addEventListener("change", () => {
  canvasCategoryFilter = elements.canvasCategoryFilter.value;
  requestCanvasRender();
});
elements.graphViewport.addEventListener("dragover", (event) => {
  if ([...(event.dataTransfer?.types || [])].includes("Files")) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    elements.graphViewport.classList.add("file-dragover");
  }
});
elements.graphViewport.addEventListener("dragleave", (event) => {
  if (!elements.graphViewport.contains(event.relatedTarget)) elements.graphViewport.classList.remove("file-dragover");
});
elements.graphViewport.addEventListener("drop", (event) => {
  elements.graphViewport.classList.remove("file-dragover");
  if (![...(event.dataTransfer?.files || [])].some(isSupportedCanvasFile)) return;
  event.preventDefault();
  const targetId = event.target.closest?.("[data-graph-node]")?.dataset.graphNode;
  const targetModule = project.modules.find((module) => module.id === targetId);
  if (targetModule) {
    selectedModuleId = targetModule.id;
    addModuleFiles(targetModule, [...event.dataTransfer.files]);
    return;
  }
  addCanvasFiles([...event.dataTransfer.files], event.clientX, event.clientY);
});
elements.graphNodes.addEventListener("click", (event) => {
  const button = event.target.closest?.("[data-open-attachment]");
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  const moduleId = button.closest("[data-graph-node]")?.dataset.graphNode;
  openAttachmentPreview(moduleId, button.dataset.openAttachment).catch((error) => {
    console.error("Dateivorschau fehlgeschlagen");
    showToast("Die Dateivorschau konnte nicht geöffnet werden");
  });
});
elements.graphNodes.addEventListener("dragstart", (event) => {
  if (event.target.closest?.("[data-graph-node]")) event.preventDefault();
});
document.addEventListener("dragover", (event) => {
  if ([...(event.dataTransfer?.types || [])].includes("Files")) event.preventDefault();
});
elements.graphViewport.addEventListener("pointerdown", startCanvasPan);
elements.graphViewport.addEventListener("contextmenu", showCanvasContextMenu);
elements.graphViewport.addEventListener("scroll", () => scheduleMiniMapRender(true), { passive: true });
elements.graphViewport.addEventListener("wheel", (event) => {
  const zoomIntent = event.ctrlKey || event.metaKey;
  const preview = event.target.closest?.(".graph-document-inline, .canvas-todo-list");
  if (!zoomIntent && preview?.matches(".graph-inline-pdf, .canvas-todo-list")) {
    // Native scrolling keeps trackpad motion inside the PDF or checklist, including at its edges.
    if (!CSS.supports("overscroll-behavior", "contain")) {
      event.preventDefault();
      preview.scrollTop += normalizedWheelDelta(event, event.deltaY);
    }
    return;
  }
  event.preventDefault();
  if (nativeCanvasGestureActive && zoomIntent) return;
  if (canvasWheelMode && canvasWheelMode !== (zoomIntent ? "zoom" : "pan")) endCanvasWheelInteraction();
  if (!canvasWheelMode) {
    stopCanvasViewportMotion();
    canvasWheelMode = zoomIntent ? "zoom" : "pan";
    if (zoomIntent) canvasZoomGestureAnchor = canvasZoomAnchorAt(event.clientX, event.clientY);
  }
  const rawX = normalizedWheelDelta(event, event.deltaX);
  const rawY = normalizedWheelDelta(event, event.deltaY);
  if (zoomIntent) {
    const delta = Math.max(-80, Math.min(80, rawY));
    queueCanvasZoom(Math.exp(-delta * .0026), canvasZoomGestureAnchor);
    scheduleCanvasWheelEnd();
    return;
  }
  const horizontalOnly = event.shiftKey && Math.abs(rawX) < Math.abs(rawY);
  let x = horizontalOnly ? rawY : rawX;
  let y = horizontalOnly ? 0 : rawY;
  // Hand over only the movement the inline preview can actually use.
  if (preview) {
    const { scrollLeft, scrollTop } = preview;
    preview.scrollLeft += x;
    preview.scrollTop += y;
    x -= preview.scrollLeft - scrollLeft;
    y -= preview.scrollTop - scrollTop;
  }
  if (x || y) queueCanvasPan(x, y);
  scheduleCanvasWheelEnd();
}, { passive: false });
elements.graphViewport.addEventListener("gesturestart", (event) => {
  event.preventDefault();
  endCanvasWheelInteraction();
  stopCanvasViewportMotion();
  nativeCanvasGestureActive = true;
  nativeCanvasGestureStartZoom = canvasZoom;
  canvasWheelMode = "zoom";
  canvasZoomGestureAnchor = canvasZoomAnchorAt(event.clientX, event.clientY);
}, { passive: false });
elements.graphViewport.addEventListener("gesturechange", (event) => {
  if (!nativeCanvasGestureActive || !Number.isFinite(event.scale)) return;
  event.preventDefault();
  flushCanvasPan();
  flushCanvasZoom();
  applyCanvasZoom(nativeCanvasGestureStartZoom * event.scale, canvasZoomGestureAnchor);
}, { passive: false });
const endNativeCanvasGesture = (event) => {
  if (!nativeCanvasGestureActive) return;
  event?.preventDefault?.();
  nativeCanvasGestureActive = false;
  endCanvasWheelInteraction();
};
elements.graphViewport.addEventListener("gestureend", endNativeCanvasGesture, { passive: false });
elements.graphViewport.addEventListener("gesturecancel", endNativeCanvasGesture, { passive: false });
document.addEventListener("pointerdown", (event) => {
  if (!elements.canvasContextMenu.hidden && !event.target.closest("#canvasContextMenu")) hideCanvasContextMenu();
  if (!event.target.closest(".topbar-more")) document.querySelector(".topbar-more")?.removeAttribute("open");
});
elements.projectFileInput.addEventListener("change", () => {
  const [file] = elements.projectFileInput.files;
  if (file) importProject(file);
  elements.projectFileInput.value = "";
});
elements.previewReview.addEventListener("click", handlePreviewReviewClick);
setupReportDividers();
elements.reportCanvas.addEventListener("click", toggleReportReview);
elements.reportCanvas.addEventListener("click", handleReportEditorialClick);
elements.reportCanvas.addEventListener("click", followReportContext, true);
elements.reportCanvas.addEventListener("focusin", followReportContext);
elements.toggleReportContext.addEventListener("click", toggleReportContext);
elements.reportContextZoom.addEventListener("click", changeReportContextZoom);
elements.reportContextBody.addEventListener("wheel", handleReportContextWheel, { passive: false });
elements.reportContextBody.addEventListener("dblclick", openReportContextDetails);
elements.reportContextBody.addEventListener("click", setReportContextPathMode);
elements.reportContextBody.addEventListener("keydown", openReportContextDetails);
for (const type of ["gesturestart", "gesturechange", "gestureend", "gesturecancel"]) elements.reportContextBody.addEventListener(type, handleReportContextGesture, { passive: false });
elements.reportContextBody.addEventListener("pointerdown", startReportContextDrag);
elements.reportContextBody.addEventListener("pointermove", moveReportContextDrag);
elements.reportContextBody.addEventListener("pointerup", endReportContextDrag);
elements.reportContextBody.addEventListener("pointercancel", endReportContextDrag);

window.addEventListener("beforeprint", () => renderPrintReport());
// The existing debounced note path also covers typed inspector fields; blur
// flushes to the same history/cache/native-save pipeline, never a second store.
[elements.inspector, elements.caseForm].forEach(container => container.addEventListener('focusout', () => {
  if (!noteSaveTimer) return;
  flushNoteSave();
  renderCaseExplorer();
}));
window.addEventListener("beforeunload", saveDraft);

function eventTargetsTextEditor(event) {
  const editableSelector = "input, textarea, select, [contenteditable='true'], [role='textbox']";
  return event.composedPath?.().some((target) => target?.matches?.(editableSelector))
    || event.target?.closest?.(editableSelector)
    || document.activeElement?.closest?.(editableSelector);
}

let canvasClipboard = null;
function canvasClipboardActive(event) {
  return !eventTargetsTextEditor(event) && !elements.caseWorkarea.hidden && workView === 'canvas' && !presentationMode
    && !document.querySelector('dialog[open]')
    && appOverlayStack().every(([overlay]) => overlay.hidden);
}
window.addEventListener('copy', event => {
  if (hasDocumentTextSelection()) { canvasClipboard = null; return; }
  if (!canvasClipboardActive(event) || !event.clipboardData) return;
  const ids = selectedCanvasNodeIds.size ? [...selectedCanvasNodeIds] : [selectedModuleId].filter(Boolean);
  if (!ids.length) return;
  const token = `osint-canvas:${createId()}`;
  const source = { modules: project.modules.filter(module => ids.includes(module.id)), canvas: {
    positions: Object.fromEntries(ids.map(id => [id, graphNodePosition(id)])),
    connections: project.canvas.connections.filter(edge => ids.includes(edge.sourceId) && ids.includes(edge.targetId)),
  } };
  canvasClipboard = { token, ids, source: JSON.parse(JSON.stringify(source)), caseId: project.id, count: 0 };
  // Only an opaque session token leaves the application, never case content.
  event.clipboardData.setData('application/x-osint-canvas', token);
  event.preventDefault();
});
window.addEventListener('paste', event => {
  if (!canvasClipboardActive(event) || !event.clipboardData) return;
  const files = [...event.clipboardData.files];
  if (!files.length) for (const item of event.clipboardData.items || []) {
    if (item.kind === 'file') { const file = item.getAsFile(); if (file) files.push(file); }
  }
  if (files.length) {
    event.preventDefault();
    const rect = elements.graphViewport.getBoundingClientRect();
    addCanvasFiles(files, rect.left + rect.width / 2, rect.top + rect.height / 2)
      .catch(error => showToast(`Einfügen fehlgeschlagen: ${errorText(error)}`));
    return;
  }
  const token = event.clipboardData.getData('application/x-osint-canvas');
  if (!canvasClipboard || token !== canvasClipboard.token) return;
  event.preventDefault();
  if (canvasClipboard.caseId !== project.id) { showToast('Die kopierten Entitäten gehören zu einem anderen Vorgang. Bitte dort erneut kopieren.'); return; }
  duplicateCanvasSelection(canvasClipboard.ids, canvasClipboard.source, 42 * ++canvasClipboard.count);
});

document.addEventListener("pointerdown", () => investigationPointerChanged(true), true);
for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => investigationPointerChanged(false), true);
{
  const overlayObserver = new MutationObserver(syncOverlayInert);
  for (const [overlay] of appOverlayStack()) overlayObserver.observe(overlay, { attributes: true, attributeFilter: ["hidden"] });
}

window.addEventListener("keydown", async (event) => {
  // Native overview/group dialogs own their keyboard; never edit the canvas behind them.
  if (document.querySelector('dialog[open]')) return;
  if (event.key === "F1" && elements.wikiOverlay?.hidden) {
    event.preventDefault();
    window.openWikiForCurrentContext?.();
    return;
  }
  const overlay = appOverlayStack().find(([element]) => !element.hidden);
  if (overlay) {
    // Inside the report editor Escape leaves the field, then the panel. The document closes only through "Zum Canvas".
    if (event.key === "Escape" && overlay[0] === elements.previewOverlay && DocumentEditor.direct()) { event.preventDefault(); if (eventTargetsTextEditor(event)) event.target.blur(); else DocumentEditor.escape(); return; }
    if (event.key === "Escape") { event.preventDefault(); overlay[1](); }
    else if (!eventTargetsTextEditor(event) && (["Delete", "Backspace"].includes(event.key)
      || ((event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())))) event.preventDefault();
    return;
  }
  const modifier = event.ctrlKey || event.metaKey;
  const editableTarget = eventTargetsTextEditor(event);
  if (modifier && !editableTarget && canvasClipboardActive(event) && ['a', 'd'].includes(event.key.toLowerCase())) {
    event.preventDefault();
    if (event.key.toLowerCase() === 'a') {
      window.getSelection()?.removeAllRanges();
      selectedCanvasNodeIds = new Set(project.modules.filter(canvasModuleVisible).map(module => module.id));
      selectedModuleId = [...selectedCanvasNodeIds].at(-1) || null;
      selectedEdgeTargetId = null; selectedExtraConnectionId = null;
      renderModules(); renderInspector();
    } else duplicateCanvasSelection(selectedCanvasNodeIds.size ? [...selectedCanvasNodeIds] : [selectedModuleId]);
  } else if (modifier && event.shiftKey && event.key.toLowerCase() === "l" && !editableTarget && document.body.classList.contains("canvas-fullscreen")) {
    event.preventDefault();
    setCanvasToolbarHidden(!document.body.classList.contains("canvas-toolbar-hidden"));
  } else if (event.key === "Escape" && document.querySelector(".topbar-more[open]")) {
    document.querySelector(".topbar-more")?.removeAttribute("open");
  } else if (event.code === "Space" && !editableTarget && !elements.caseWorkarea.hidden && workView === "canvas") {
    event.preventDefault();
    canvasSpacePanning = true;
    elements.graphViewport.classList.add("pan-ready");
  } else if (modifier && event.shiftKey && ["+", "="].includes(event.key) && !elements.caseWorkarea.hidden && workView === "canvas") {
    event.preventDefault();
    stepCanvasTextScale(1);
  } else if (modifier && event.shiftKey && ["-", "_"].includes(event.key) && !elements.caseWorkarea.hidden && workView === "canvas") {
    event.preventDefault();
    stepCanvasTextScale(-1);
  } else if (modifier && event.shiftKey && event.key === "0" && !elements.caseWorkarea.hidden && workView === "canvas") {
    event.preventDefault();
    setCanvasTextScale(1);
  } else if (modifier && event.key === "0" && !elements.caseWorkarea.hidden && workView === "canvas") {
    event.preventDefault();
    fitCanvasToView();
  } else if (modifier && event.key.toLocaleLowerCase() === "z" && !editableTarget) {
    event.preventDefault();
    if (event.shiftKey) redoProject();
    else undoProject();
  } else if (modifier && event.key.toLocaleLowerCase() === "y" && !editableTarget) {
    event.preventDefault();
    redoProject();
  } else if (modifier && event.key.toLocaleLowerCase() === "f" && !elements.caseWorkarea.hidden && workView === "canvas") {
    event.preventDefault();
    elements.canvasSearchInput.focus();
  } else if (["Delete", "Backspace"].includes(event.key) && !editableTarget && workView === "canvas" && (selectedCanvasNodeIds.size || selectedModuleId)) {
    event.preventDefault();
    const ids = selectedCanvasNodeIds.size ? [...selectedCanvasNodeIds] : [selectedModuleId];
    const question = ids.length === 1 ? "Ausgewählte Entität wirklich löschen?" : `${ids.length} ausgewählte Entitäten wirklich löschen?`;
    const owner = project;
    if (await confirmAction(question) && project === owner) deleteCanvasModules(ids);
  } else if (event.key === "Escape" && !elements.canvasContextMenu.hidden) hideCanvasContextMenu();
  else if (event.key === "Escape" && !elements.settingsOverlay.hidden) closeSettings();
  else if (event.key === "Escape" && !elements.profileOverlay.hidden) closeProfileManager();
  else if (event.key === "Escape" && !elements.mediaPreviewOverlay.hidden) closeAttachmentPreview();
  else if (event.key === "Escape" && !elements.previewOverlay.hidden) closePreview();
  else if (event.key === "Escape" && !editableTarget && (selectedModuleId || selectedCanvasNodeIds.size || activeCanvasGestures.size || hasCanvasTextSelection() || selectedEdgeTargetId || selectedExtraConnectionId || document.body.classList.contains("canvas-details-open") || document.body.classList.contains("canvas-case-open") || document.body.classList.contains("inspector-panel-open") || document.body.classList.contains("case-panel-open"))) clearCanvasSelection();
  else if (event.key === "Escape" && document.body.classList.contains("canvas-fullscreen")) exitCanvasFullscreen();
});
window.addEventListener("keyup", (event) => {
  if (event.code !== "Space") return;
  canvasSpacePanning = false;
  elements.graphViewport.classList.remove("pan-ready");
});
window.addEventListener("blur", () => {
  cancelCanvasGestures();
  canvasSpacePanning = false;
  elements.graphViewport.classList.remove("pan-ready");
  cancelCanvasPointerPan?.();
  nativeCanvasGestureActive = false;
  endCanvasWheelInteraction();
});
if ("serviceWorker" in navigator && location.protocol.startsWith("http") && !(typeof DualReport !== "undefined" && DualReport.isClient)) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

async function initializePersistentStorage() {
  if (typeof DualReport !== "undefined" && DualReport.isClient) {
    DualReport.startClient();
    return;
  }
  document.body.inert = true;
  try {
    if (!isDesktopApp) {
      const exclusive = navigator.locks && await new Promise((resolve, reject) => {
        navigator.locks.request("osint-storage-owner", { ifAvailable: true }, lock => {
          resolve(Boolean(lock));
          return lock ? new Promise(() => {}) : undefined;
        }).catch(reject);
      }).catch(() => null);
      if (exclusive == null) throw Object.assign(new Error("Exklusive Browsersperre nicht verfügbar"), { code: "BROWSER_LOCKS_UNAVAILABLE" });
      if (!exclusive) throw Object.assign(new Error("Ablage bereits in anderem Fenster geöffnet"), { code: "BROWSER_STORAGE_IN_USE" });
    }
    if (isDesktopApp) await reconcileDesktopGeneration();
    assertStorageWritable();
    if (isDesktopApp) {
      elements.openCaseFolderButton.disabled = false;
      await refreshLocalLlmStatus();
      const storagePath = await desktopInvoke("desktop_storage_info");
      elements.openCaseFolderButton.title = `Im Finder beziehungsweise Explorer öffnen: ${storagePath}`;
      const savedProfiles = await desktopInvoke("load_profiles");
      if (savedProfiles) {
        const parsedProfiles = JSON.parse(savedProfiles);
        if (!parsedProfiles || !Array.isArray(parsedProfiles.profiles)) throw new Error("Ungültiger Profilbestand");
        profileStore = ProfileStore.normalizeStore(parsedProfiles, createId);
      }
      const storedProjects = (await desktopInvoke("load_case_projects"))
        .map((json) => normalizeStartupProject(JSON.parse(json)));
      const merged = new Map(storedProjects.map((item) => [item.id, item]));
      for (const localCase of caseStore.cases) {
        const native = merged.get(localCase.id);
        if (native) assertCompatibleDesktopCache(localCase, native, startupSources.get(localCase), startupSources.get(native));
      }
      for (const localCase of caseStore.cases) {
        if (!merged.has(localCase.id)) {
          await persistProjectData(localCase);
          merged.set(localCase.id, localCase);
        }
      }
      caseStore.cases = [...merged.values()];
    } else {
      elements.openCaseFolderButton.disabled = true;
      elements.openCaseFolderButton.title = "Nur in der Desktopversion verfügbar";
      await Promise.all(caseStore.cases.map(item => persistProjectAssets(item)));
    }
    writeCaseStore();
    initializeWorkspace();
  } catch (error) {
    storageLoadFailed = true;
    const browserIssue = error?.code === "BROWSER_LOCKS_UNAVAILABLE" || error?.code === "BROWSER_STORAGE_IN_USE";
    elements.saveStatus.textContent = browserIssue ? "Ablage geschützt – Speichern gesperrt" : "Ablage nicht lesbar – Speichern gesperrt";
    showToast(browserIssue ? "Die Ablage ist momentan zum Speichern gesperrt." : "Die lokale Ablage konnte nicht vollständig geladen werden. Originaldaten bleiben unverändert. Bitte vor weiterer Bearbeitung sichern und wiederherstellen.");
    console.error("Lokale Speicherung konnte nicht initialisiert werden; Originaldaten wurden nicht ersetzt.");
    renderDashboard();
    const recovery = document.createElement("section");
    recovery.className = "report-editorial has-issues";
    recovery.setAttribute("role", "alert");
    recovery.innerHTML = `<h2>Ablage geschützt</h2><p>Die Ablage ist nicht lesbar oder bereits in einem anderen Fenster geöffnet. Änderungen werden nicht gespeichert. Andere Fenster schließen und erneut laden. Bei beschädigten Daten zuerst die Originalablage sichern; anschließend eine geprüfte Sicherung wiederherstellen.</p><button class="button secondary" data-recovery-reload>Erneut laden</button><button class="button secondary" data-recovery-backup>${isDesktopApp ? "Ablageordner öffnen" : "Unveränderte Browserdaten sichern"}</button>`;
    const instructions = recovery.querySelector("p");
    if (error?.code === "BROWSER_STORAGE_IN_USE") {
      instructions.textContent = "Ein anderer TraceLine-Tab oder ein anderes Fenster verwendet diese Ablage. Schließe dort TraceLine und klicke hier auf „Erneut laden“. Das verhindert, dass sich Änderungen gegenseitig überschreiben.";
    } else if (error?.code === "BROWSER_LOCKS_UNAVAILABLE") {
      instructions.textContent = location.protocol === "file:"
        ? "Der Browser konnte die Ablage beim direkten Öffnen der index.html nicht absichern. Starte die Browserfassung im TraceLine-Ordner mit npm start und öffne http://127.0.0.1:4273. Falls du über die Datei bereits gearbeitet hast, sichere die Browserdaten vorher."
        : "TraceLine kann die Ablage in diesem Browser gerade nicht gegen gleichzeitige Änderungen absichern. Falls du schon Vorgänge in diesem Browser gespeichert hast, sichere die Browserdaten, bevor du TraceLine in einem anderen Browser öffnest.";
    } else if (error?.code === "STORAGE_CACHE_DIVERGENCE") {
      elements.caseDashboard.hidden = true;
      for (const id of ["newProjectButton", "openProjectButton", "casesButton"]) {
        document.getElementById(id).disabled = true;
      }
      elements.saveStatus.textContent = "Fassungen unterscheiden sich – Speichern gesperrt";
      instructions.textContent = "Die Vorgangsliste ist ausgeblendet, weil sich bei mindestens einem Vorgang der Zwischenstand und die gespeicherte Datei unterscheiden. Beide Fassungen bleiben erhalten. Sichere zuerst den Zwischenstand als Rohdaten. Öffne dann den Ablageordner, beende TraceLine und kopiere den gesamten Ordner an einen sicheren Ort. Die Rohdaten allein enthalten nicht alle Belege.";
    }
    if (isDesktopApp || error?.code === "STORAGE_CACHE_DIVERGENCE") {
      const saveCache = document.createElement("button");
      saveCache.className = "button secondary";
      saveCache.textContent = "Zwischenstand als Rohdaten sichern";
      saveCache.dataset.recoveryCache = "";
      saveCache.onclick = () => exportRecoveryCache("TraceLine-Zwischenstand-Recovery.json");
      recovery.append(saveCache);
    }
    document.body.prepend(recovery);
    recovery.querySelector("[data-recovery-reload]").onclick = () => location.reload();
    recovery.querySelector("[data-recovery-backup]").onclick = async () => {
      if (isDesktopApp) await desktopInvoke("open_storage_directory").catch(error => showToast(`Ablageordner konnte nicht geöffnet werden. ${errorText(error)}`));
      else await exportRecoveryCache("OSINT-Rohdaten-Recovery.json");
    };
  } finally {
    startupSources.clear();
    document.body.inert = false;
  }
}

new ResizeObserver(() => {
  const height = elements.canvasFocusToolbar.offsetHeight;
  if (height) document.body.style.setProperty('--canvas-toolbar-height', `${height}px`);
}).observe(elements.canvasFocusToolbar);

renderDashboard();
renderLocalLlmSettings();
initializePersistentStorage();
