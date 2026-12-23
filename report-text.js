// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
(function attachReportText(root) {
  const styles = new Set(["short", "standard", "detailed"]);
  const accountKinds = new Set([
    "facebook", "googleProfile", "snapchat", "instagram", "tiktok", "linkedin", "xProfile",
    "pinterest", "reddit", "telegram", "discord", "youtube", "github", "teams", "microsoft",
    "zoom", "genericAccount",
  ]);
  const forbiddenLanguage = [
    /\bFundstelle\b/iu, /\bFolgefund\b/iu, /\bAusgangsfund\b/iu, /\bHandle\b/iu,
    /fiktiver Registrierungshinweis/iu, /strukturiertes Rechercheergebnis/iu,
    /künstliche(?:n|r|s)? Testdaten/iu, /\bDomainzuordnung\b/iu,
    /\bPersonenentität\b/iu, /\bbenutzerdefinierte Entität\b/iu,
    /\b(?:Entität|Objekt)\b[^.!?]{0,35}\b(?:angelegt|erstellt|hinzugefügt)\b/iu,
    /(?:der Recherche|dem Canvas|im Canvas) hinzugefügt/iu,
    /\b(?:Node|Custom Entity|Datenfeld|Datensatz|strukturiertes Rechercheobjekt)\b/iu,
  ];

  function normalizeStyle(value) { return styles.has(value) ? value : "standard"; }
  function cleanPart(value) { return String(value || "").trim(); }
  function sentence(value) {
    const text = cleanPart(value);
    return !text || /[.!?…]$/.test(text) ? text : `${text}.`;
  }
  function quote(value) { return cleanPart(value) ? `„${cleanPart(value)}“` : ""; }
  function joinNatural(items) {
    const values = items.map(cleanPart).filter(Boolean);
    if (values.length < 2) return values[0] || "";
    return `${values.slice(0, -1).join(", ")} und ${values.at(-1)}`;
  }
  function normalizeValue(value) {
    return cleanPart(value).toLocaleLowerCase("de-DE").replace(/^@/, "").replace(/\s+/g, " ");
  }

  function createContext() { return { mentions: new Set(), reportedIds: new Set() }; }
  function mentionKey(kind, value) { return `${kind}:${normalizeValue(value)}`; }
  function wasMentioned(context, kind, value) { return Boolean(value && context?.mentions?.has(mentionKey(kind, value))); }
  function remember(context, kind, value) { if (value) context?.mentions?.add(mentionKey(kind, value)); }
  function rememberFact(context, fact, text) {
    const values = fact.values || {};
    if (text && fact.id) context.reportedIds.add(fact.id);
    [["name", values.name || values.displayName || values.profileName], ["email", values.email], ["username", values.username], ["phone", values.number], ["url", values.url], ["domain", values.domain], ["organization", values.organization || values.tenant || values.publisher], ["location", values.location || values.address]].forEach(([kind, value]) => {
      if (value && normalizeValue(text).includes(normalizeValue(value))) remember(context, kind, value);
    });
  }

  function basisLabels(keys = []) {
    const labels = { profileImage: "Profilbild", username: "Benutzername", email: "E-Mail-Adresse", phone: "Rufnummer", displayName: "Anzeigename", url: "Webadresse", organization: "Organisationsbezug", location: "Ortsangabe", identifier: "Kennung", payment: "Zahlung", other: "weitere Angaben" };
    return [...new Set(keys.map((key) => labels[key]).filter(Boolean))];
  }

  function relationMatchDescription(fact, context) {
    const values = fact.values || {};
    const custom = (fact.customRelationBasis || []).map(cleanPart).filter(Boolean);
    const relationValue = (key, value) => {
      const mentionKind = { displayName: "name", profileName: "name", number: "phone" }[key] || key;
      return wasMentioned(context, mentionKind, value) ? "" : value;
    };
    const descriptions = [...new Set((fact.relationBasis || []).map((key) => {
      const entries = {
        profileImage: ["des übereinstimmenden Profilbildes", ""],
        username: ["des identischen Benutzernamens", relationValue("username", values.username)],
        email: ["der verknüpften E-Mail-Adresse", relationValue("email", values.email)],
        phone: ["der übereinstimmenden Rufnummer", relationValue("number", values.number)],
        displayName: ["des übereinstimmenden Anzeigenamens", relationValue("displayName", values.displayName || values.profileName)],
        url: ["der identischen oder verknüpften Webadresse", relationValue("url", values.url)],
        organization: ["des gemeinsamen Organisationsbezugs", relationValue("organization", values.organization || values.tenant || values.publisher)],
        location: ["des übereinstimmenden Ortsbezugs", relationValue("location", values.location || values.address)],
        identifier: ["der übereinstimmenden Kennung", values.identifier || values.profileId || values.accountId || values.meetingId || values.ip || values.hostname],
        payment: ["der dokumentierten Zahlung", ""],
      };
      const [description, value] = entries[key] || [];
      return description ? `${description}${cleanPart(value) ? ` ${quote(value)}` : ""}` : "";
    }).filter(Boolean))];
    if (custom.length) descriptions.push(...custom.map((value) => `des dokumentierten Merkmals ${quote(value)}`));
    if (!descriptions.length) return "";
    if (descriptions.length === 1) return descriptions[0];
    return `anhand ${joinNatural(descriptions)}`;
  }

  function relationSourceDescription(source = {}) {
    const label = cleanPart(source.label);
    const noun = cleanPart(source.subjectNoun);
    const base = label && noun ? `${label}-${noun}` : label || noun || "Rechercheergebnis";
    const title = cleanPart(source.title);
    return `${base}${title && normalizeValue(title) !== normalizeValue(label) ? ` ${quote(title)}` : ""}`;
  }

  function relationSourceDative(source = {}) {
    const description = relationSourceDescription(source);
    if (normalizeValue(source.label) === "person") return `den zuvor dokumentierten Personenangaben${cleanPart(source.title) ? ` zu ${quote(source.title)}` : ""}`;
    return `dem zuvor dokumentierten ${description}`;
  }

  function relationSourceLead(source = {}) {
    if (normalizeValue(source.label) === "person") return `von den zuvor dokumentierten Personenangaben${cleanPart(source.title) ? ` zu ${quote(source.title)}` : ""}`;
    return `vom zuvor dokumentierten ${relationSourceDescription(source)}`;
  }

  function relationTargetDescription(fact) {
    const values = fact.values || {};
    const platform = cleanPart(fact.platform || fact.label);
    const noun = cleanPart(fact.subjectNoun || fact.subject || "Ergebnis");
    const base = platform && noun && normalizeValue(platform) !== normalizeValue(noun) ? `${platform}-${noun}` : platform || noun;
    const reference = cleanPart(values.username || values.displayName || values.profileName || values.email || values.number || values.url || values.identifier || values.profileId || values.accountId);
    return `${base}${reference ? ` ${quote(reference)}` : ""}`;
  }

  function assessmentText(status, subject, basis = [], style = "standard", plural = false, relationshipOnly = false) {
    const normalizedStyle = normalizeStyle(style);
    const item = subject || (plural ? "die Profile" : "das Ergebnis");
    const labels = basisLabels(basis);
    const concrete = joinNatural(labels);
    if (status === "existenceOnly") {
      if (relationshipOnly) return "Die Verbindung dokumentiert damit nur den Rechercheweg; eine belastbare Zuordnung der Rechercheergebnisse ist daraus nicht abzuleiten.";
      return normalizedStyle === "short"
        ? "Eine belastbare persönliche Zuordnung ist jedoch nicht möglich."
        : "Eine belastbare Zuordnung zur recherchierten Person ist anhand der vorliegenden Informationen jedoch nicht möglich.";
    }
    if (status === "unresolved") {
      if (relationshipOnly) return "Die dokumentierten Verknüpfungsmerkmale reichen für eine belastbare Zuordnung der Rechercheergebnisse nicht aus.";
      return labels.length && normalizedStyle !== "short"
        ? `Bei ${concrete} bestehen einzelne Übereinstimmungen. Diese reichen für eine belastbare Zuordnung jedoch nicht aus.`
        : "Eine belastbare Zuordnung ist anhand der dokumentierten Angaben nicht möglich.";
    }
    if (!labels.length) return "";
    if (status === "definite") {
      if (relationshipOnly) return "Die dokumentierten Verknüpfungsmerkmale belegen diesen Zusammenhang eindeutig.";
      if (labels.length && normalizedStyle === "detailed") return `Aufgrund der eindeutigen Übereinstimmungen bei ${concrete} ${plural ? "können" : "kann"} ${item} der recherchierten Person zugeordnet werden.`;
      return `${item[0].toLocaleUpperCase("de-DE")}${item.slice(1)} ${plural ? "können" : "kann"} aufgrund der eindeutigen übereinstimmenden Angaben der recherchierten Person zugeordnet werden.`;
    }
    if (relationshipOnly) return "Die dokumentierten Verknüpfungsmerkmale sprechen mit hoher Wahrscheinlichkeit für diesen Zusammenhang.";
    if (labels.length && normalizedStyle !== "short") {
      return `Die Übereinstimmungen bei ${concrete} sprechen mit hoher Wahrscheinlichkeit dafür, dass ${plural ? `${item} derselben Person zuzuordnen sind` : `${item} derselben Person zugeordnet werden kann`}.`;
    }
    return `Die übereinstimmenden Angaben sprechen mit hoher Wahrscheinlichkeit für eine Zuordnung ${plural ? "zur selben Person" : "zur recherchierten Person"}.`;
  }

  function relationContext(fact, style, context) {
    const source = fact.source || {};
    const basis = basisLabels(fact.relationBasis || []);
    const values = fact.values || {};
    if (!source.id || source.isCaseRoot) {
      if (style !== "detailed") return "";
      if (values.email) return `Die bekannte E-Mail-Adresse ${quote(values.email)} bildete den Ausgangspunkt der Recherche.`;
      if (values.username) return `Der bekannte Benutzername ${quote(values.username)} diente als Suchansatz.`;
      return "";
    }
    // Older stored facts and isolated tests may only carry a source id. In
    // that case retain the established e-mail/username wording instead of
    // inventing a generic source description. Current app facts always add
    // the concrete source label, noun and title.
    const hasDescriptiveSource = Boolean(cleanPart(source.label || source.subjectNoun || source.title));
    const match = hasDescriptiveSource ? relationMatchDescription(fact, context) : "";
    if (match) {
      const sourceDescription = relationSourceDescription(source);
      const sourceDative = relationSourceDative(source);
      const targetDescription = relationTargetDescription(fact);
      if (fact.relationType === "derived" || !fact.relationType) {
        return `Ausgehend ${relationSourceLead(source)} führte der Abgleich ${match} zum ${targetDescription}.`;
      }
      const relationLabel = cleanPart(fact.relationLabel);
      return relationLabel
        ? `Zwischen dem zuvor dokumentierten ${sourceDescription} und dem ${targetDescription} ist die Beziehung ${quote(relationLabel)} dokumentiert. Grundlage ist der Abgleich ${match}.`
        : `Der ${targetDescription} wurde ${match} mit ${sourceDative} verknüpft.`;
    }
    if (basis.includes("E-Mail-Adresse")) {
      if (style === "short") return "";
      return source.wasReported !== false
        ? "Die zuvor genannte E-Mail-Adresse wurde als Rechercheansatz genutzt."
        : values.email ? `Die bekannte E-Mail-Adresse ${quote(values.email)} diente als Rechercheansatz.` : "Eine bekannte E-Mail-Adresse diente als Rechercheansatz.";
    }
    if (basis.includes("Benutzername")) {
      if (style === "short") return "";
      return source.wasReported !== false
        ? "Der zuvor genannte Benutzername wurde als Rechercheansatz genutzt."
        : values.username ? `Der bekannte Benutzername ${quote(values.username)} diente als Rechercheansatz.` : "Ein bekannter Benutzername diente als Rechercheansatz.";
    }
    if (basis.includes("Profilbild")) return style === "detailed" ? "Das bereits dokumentierte Profilbild wurde für den weiteren Abgleich herangezogen." : "";
    if (basis.includes("Webadresse")) return style === "short" ? "" : "Die dort hinterlegte Webadresse bot einen weiteren Rechercheansatz.";
    if (source.reference && style === "detailed") return `Die Angaben zu ${source.reference} bildeten den Ausgangspunkt dieses Rechercheabschnitts.`;
    return "";
  }

  // The analyst's own fields, named exactly as entered.
  function ownFieldFindings(fact) {
    const fields = (fact.ownFields || []).filter(field => cleanPart(field.key) && cleanPart(field.value));
    if (!fields.length) return [];
    if (fields.length === 1) return [`Als ${cleanPart(fields[0].key)} ist ${quote(fields[0].value)} angegeben.`];
    return [`Als weitere Angaben sind ${joinNatural(fields.map(field => `${cleanPart(field.key)} ${quote(field.value)}`))} dokumentiert.`];
  }

  function explicitFindings(fact) {
    const findings = ownFieldFindings(fact);
    const custom = (fact.customRelationBasis || []).filter(value => typeof value === 'string' && value.trim());
    if (custom.length) findings.push(`Vom Bearbeiter angegebene Verknüpfungsmerkmale: ${custom.map(quote).join('; ')}.`);
    (fact.additionalRelations || []).forEach((relation) => {
      const criteria = (relation.customRelationBasis || []).filter(value => typeof value === 'string' && value.trim());
      if (criteria.length) findings.push(`Vom Bearbeiter angegebene Verknüpfungsmerkmale zwischen ${quote(relation.sourceLabel)} und ${quote(relation.targetLabel)}: ${criteria.map(quote).join('; ')}.`);
      if (!relation?.sourceLabel || !relation?.targetLabel || !relation?.label) return;
      findings.push(`Zwischen ${quote(relation.sourceLabel)} und ${quote(relation.targetLabel)} ist der Zusammenhang ${quote(relation.label)} dokumentiert.`);
    });
    return findings;
  }

  function accountFinding(fact, context, style) {
    const values = fact.values || {};
    const platform = fact.platform || (fact.kind === "genericAccount" ? "dem angegebenen Dienst" : fact.label) || "dem angegebenen Dienst";
    const username = cleanPart(values.username);
    const displayName = cleanPart(values.displayName || values.profileName);
    const noun = fact.subjectNoun || "Profil";
    const source = fact.source || {};
    const relationBasis = fact.relationBasis || [];
    if (!["username", "displayName", "profileName", "profileId", "accountId", "email", "number", "url", "description", "headline", "tenant", "meetingId"].some(key => cleanPart(values[key]))) return ownFieldFindings(fact);
    // A recovery result is not a public profile. Only use this wording when the
    // recorded source explicitly identifies the recovery method.
    if (fact.kind === "genericAccount" && /kontowiederherstellung|recovery|konto finden/iu.test([values.source, values.url, values.platform].join(" "))) {
      return [
        values.email ? `Über die Kontowiederherstellung bei ${platform} wurde die E-Mail-Adresse ${quote(values.email)} geprüft.` : `Eine Prüfung über die Kontowiederherstellung bei ${platform} wurde dokumentiert.`,
        values.description ? sentence(`Die dokumentierte Rückmeldung lautet: ${values.description}`) : "",
        ...explicitFindings(fact),
        fact.includeAssessment === false ? "" : assessmentText(fact.status, "das Konto", fact.relationBasis, style),
      ].filter(Boolean);
    }
    let discovery;
    let relation = relationContext(fact, style, context);
    const hasStructuredRelation = Boolean(
      cleanPart(source.label || source.subjectNoun || source.title)
      && relationMatchDescription(fact, context),
    );
    if (hasStructuredRelation && relation) {
      discovery = "";
    } else if (style !== "short" && relationBasis.includes("email")) {
      if (source.wasReported !== false) discovery = `Die zuvor genannte E-Mail-Adresse führte zu einem ${noun} auf ${platform}.`;
      else if (values.email) discovery = `Zur bekannten E-Mail-Adresse ${quote(values.email)} wurde auf ${platform} ein ${noun} gefunden.`;
      relation = "";
    } else if (style !== "short" && relationBasis.includes("username") && username) {
      discovery = source.wasReported !== false
        ? `Auf ${platform} fand sich ein weiteres ${noun} unter dem zuvor genannten Benutzernamen.`
        : `Die Suche nach ${quote(username)} ergab auf ${platform} ein ${noun}.`;
      relation = "";
    } else if (username) discovery = wasMentioned(context, "username", username) ? `Unter demselben Benutzernamen ${quote(username)} war auf ${platform} ein ${noun} auffindbar.` : `Auf ${platform} wurde unter dem Benutzernamen ${quote(username)} ein ${noun} festgestellt.`;
    else if (displayName) discovery = `Auf ${platform} war ein ${noun} mit dem Anzeigenamen ${quote(displayName)} auffindbar.`;
    else if (values.profileId || values.accountId) discovery = `Auf ${platform} ist ein ${noun} mit der Kennung ${quote(values.profileId || values.accountId)} dokumentiert.`;
    else if (values.email) discovery = `Bei ${platform} liegt ein Kontohinweis zur E-Mail-Adresse ${quote(values.email)} vor.`;
    else if (values.number) discovery = `Bei ${platform} ist die Rufnummer ${quote(values.number)} als Kontobezug angegeben.`;
    else if (values.url) discovery = `Als Adresse bei ${platform} ist ${quote(values.url)} angegeben.`;
    else discovery = sentence(values.description || values.headline || values.tenant || values.meetingId);
    if (fact.graphIntroduced) discovery = "";
    const identity = displayName && !discovery.includes(quote(displayName)) && !relation.includes(quote(displayName)) && (fact.graphReport ? displayName !== username : normalizeValue(displayName) !== normalizeValue(username)) && !fact.graphNamedValues?.includes(displayName) ? `Als Anzeigename wird ${quote(displayName)} verwendet.` : "";
    const details = [
      values.email && discovery.includes(quote(values.email)) ? "" : values.email && (wasMentioned(context, "email", values.email) || (fact.relationBasis || []).includes("email"))
        ? "Dort ist dieselbe E-Mail-Adresse hinterlegt."
        : values.email ? `Im ${noun} ist die E-Mail-Adresse ${quote(values.email)} hinterlegt.` : "",
      values.profileId && !discovery.includes(quote(values.profileId)) ? `Dem ${noun} ist die ${fact.idLabel || "Profil-ID"} ${quote(values.profileId)} zugeordnet.` : "",
      values.accountId && values.accountId !== values.profileId && !discovery.includes(quote(values.accountId)) ? `Als Konto-ID ist ${quote(values.accountId)} angegeben.` : "",
      values.headline ? `Als berufliche Angabe wird ${quote(values.headline)} genannt.` : "",
      values.tenant ? `Das Konto weist einen Bezug zur Organisation ${quote(values.tenant)} auf.` : "",
      values.meetingId ? `Als persönliche Meeting-ID ist ${quote(values.meetingId)} hinterlegt.` : "",
      values.number ? `Als Rufnummer ist ${quote(values.number)} angegeben.` : "",
      values.url ? `Die Adresse des ${noun === "Profil" ? "Profils" : noun === "Kanal" ? "Kanals" : "Kontos"} lautet ${quote(values.url)}.` : "",
    ].filter(Boolean);
    const relationshipOnly = fact.assessmentMode === "relationship";
    const assessment = fact.includeAssessment === false || (!relationshipOnly && fact.attributionAllowed !== true)
      ? ""
      : assessmentText(fact.status, `das ${noun}`, fact.relationBasis, style, false, relationshipOnly);
    const explicit = [values.description && sentence(values.description) !== discovery ? sentence(values.description) : "", ...explicitFindings(fact)].filter(Boolean);
    if (fact.graphReport) {
      const address = values.url && !discovery.includes(quote(values.url)) ? quote(values.url) : "";
      const id = values.profileId && !discovery.includes(quote(values.profileId))
        ? `die ${fact.idLabel || "Profil-ID"} ${quote(values.profileId)}` : "";
      const other = [
        values.accountId && values.accountId !== values.profileId && !discovery.includes(quote(values.accountId)) ? `die Konto-ID ${quote(values.accountId)}` : "",
        values.email && !discovery.includes(quote(values.email)) && !fact.graphSharedEmail ? `die E-Mail-Adresse ${quote(values.email)}` : "",
        values.number && !discovery.includes(quote(values.number)) ? `die Rufnummer ${quote(values.number)}` : "",
        address && !fact.graphShortAccount ? `die Adresse ${address}` : "",
        values.headline ? `die berufliche Angabe ${quote(values.headline)}` : "",
        values.tenant ? `der Organisationsbezug ${quote(values.tenant)}` : "",
        values.meetingId ? `die persönliche Meeting-ID ${quote(values.meetingId)}` : "",
      ].filter(Boolean);
      // Use a short subject only when the path unambiguously introduced it.
      if (fact.graphShortAccount && !other.length) {
        const subject = noun === "Kanal" ? "Der Kanal" : "Das " + noun;
        const names = [identity && `den Anzeigenamen ${quote(displayName)}`, id].filter(Boolean);
        const details = names.length ? `${subject} trägt ${joinNatural(names)}.` : "";
        return [details, address && `Die ${noun}adresse lautet ${address}.`, ...explicit].filter(Boolean);
      }
      const items = [identity && `der Anzeigename ${quote(displayName)}`, id, ...other].filter(Boolean);
      const qualified = cleanPart(fact.platform) ? `${cleanPart(fact.platform)}-${noun}` : noun;
      const holder = fact.graphShortAccount ? `${noun === "Kanal" ? "diesen" : "dieses"} ${noun}` : `${noun === "Kanal" ? "den" : "das"} ${qualified}`;
      const bundle = items.length ? `Für ${holder} ${items.length > 1 ? "sind" : "ist"} ${joinNatural(items)} angegeben.` : "";
      return [fact.graphIntroduced ? "" : discovery, bundle, fact.graphShortAccount && address && `Die ${noun}adresse lautet ${address}.`, ...explicit].filter(Boolean);
    }
    if (style === "short") return [relation || discovery, assessment].filter(Boolean);
    if (style === "standard") return [...[relation, discovery, identity, ...details].filter(Boolean).slice(0, 3), ...explicit, assessment].filter(Boolean);
    return [relation, discovery, identity, ...details, ...explicit, assessment].filter(Boolean);
  }

  // Report dates use DD.MM.YYYY instead of YYYY-MM-DD.
  function germanIsoDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(String(value || '').trim());
    return match ? `${match[3]}.${match[2]}.${match[1]}` : value;
  }

  function genericFinding(fact, context, style) {
    const v = fact.values || {};
    const subject = fact.subject || fact.label || "Die Information";
    const findings = [];
    const fullFinding = fact.graphReport || fact.includeAllFindingDetails;
    const has = (key) => Boolean(cleanPart(v[key]));
    const add = (key, wording) => {
      if (!has(key)) return;
      // In a graph paragraph the relationship may already have introduced the
      // named finding. Keep its other fields, not a second introduction.
      if (fact.graphIntroduced && ['username','alias','domain','organization','location','address','title','email','number','hostname'].includes(key)
        && graphObjectLabel(fact).endsWith(quote(v[key]))) return;
      findings.push(sentence(wording(quote(v[key]))));
    };
    switch (fact.kind) {
      case "person": {
        const core = [v.birthDate && `das Geburtsdatum ${quote(germanIsoDate(v.birthDate))}`, v.address && `die Anschrift ${quote(v.address)}`].filter(Boolean);
        if (fact.graphSharedEmail && core.length && v.name && graphObjectLabel(fact).endsWith(quote(v.name))) {
          findings.push(`Für diese Person ${core.length === 1 ? "ist" : "sind"} ${joinNatural(core)} angegeben.`);
        } else if (v.name && (core.length || !fact.graphIntroduced || !graphObjectLabel(fact).endsWith(quote(v.name)))) findings.push(style !== "short" && core.length
          ? `Zu ${quote(v.name)} ${core.length === 1 ? "ist" : "sind"} ${joinNatural(core)} angegeben.`
          : `Als Name ist ${quote(v.name)} angegeben.`);
        else if (core.length) findings.push(`Dokumentiert ${core.length === 1 ? "ist" : "sind"} ${joinNatural(core)}.`);
        add("alias", value => `Als weitere Namensform ist ${value} bekannt`);
        const contacts = [v.number && `die Rufnummer ${quote(v.number)}`, v.email && (fact.graphSharedEmail ? "die bereits genannte E-Mail-Adresse" : `die E-Mail-Adresse ${quote(v.email)}`)].filter(Boolean);
        if (contacts.length) findings.push(`Hinterlegt ${contacts.length === 1 ? "ist" : "sind"} ${joinNatural(contacts)}.`);
        add("occupation", value => `Zur beruflichen Tätigkeit ist ${value} vermerkt`);
        add("reference", value => `Als Referenz ist ${value} angegeben`);
        break;
      }
      case "custom": {
        const title = cleanPart(v.title || v.customTypeName);
        const available = (v.customFields || []).filter(field => cleanPart(field.key) && cleanPart(field.value));
        const limit = style === "short" ? 1 : style === "standard" && !fullFinding ? 3 : available.length;
        const fields = available.slice(0, limit)
          .map(field => `${cleanPart(field.key)} ${quote(field.value)}`);
        if (fields.length === 1 && fact.graphIntroduced) {
          findings.push(`Als ${cleanPart(available[0].key)} ist ${quote(available[0].value)} angegeben.`);
        } else if (fields.length) findings.push(`${title ? `Zu ${quote(title)}` : "Hierzu"} ${fields.length === 1 ? "ist" : "sind"} ${joinNatural(fields)} dokumentiert.`);
        else if (title) findings.push(`Als Bezeichnung ist ${quote(title)} angegeben.`);
        add("description", () => v.description);
        break;
      }
      case "email": add("email", value => `Als E-Mail-Adresse ist ${value} bekannt`); add("linkedTo", value => `Die Adresse steht in Verbindung mit ${value}`); break;
      case "phone": add("number", value => `Als Rufnummer ist ${value} bekannt`); add("displayName", value => `Als Anzeigename ist ${value} hinterlegt`); add("country", value => /^\+?\d/u.test(v.country) ? `Die Vorwahl lautet ${value}` : `Als Land ist ${value} angegeben`); add("assignedTo", value => `Die Rufnummer wird im Zusammenhang mit ${value} genannt`); break;
      case "usernameEntity": add("username", value => `Als Benutzername ist ${value} bekannt`); add("platform", value => `Er wird im Zusammenhang mit ${value} verwendet`); break;
      case "alias": add("alias", value => `Als weitere Namensform wurde ${value} festgestellt`); add("context", value => `Der Alias wird im Zusammenhang mit ${value} verwendet`); break;
      case "urlEntity":
        if (fact.graphIntroduced && v.url) {
          findings.push(`Die Webseite ist unter ${quote(v.url)} erreichbar${v.publisher ? ` und nennt ${quote(v.publisher)} als Betreiber oder Herausgeber` : ""}.`);
          break;
        }
        else if (v.title || v.url) findings.push(`Die Webseite ${quote(v.title || v.url)}${v.title && v.url ? ` ist unter ${quote(v.url)} erreichbar` : " ist als Recherchequelle angegeben"}.`);
        add("publisher", value => `Als Betreiber oder Herausgeber wird ${value} genannt`); break;
      case "domain": add("domain", value => `Als Domain ist ${value} bekannt`); add("registrar", value => `Als Registrar oder Provider ist ${value} angegeben`); add("registeredTo", value => `Die Registrierungsangaben nennen ${value} als zugehörige Person oder Organisation`); break;
      case "ipAddress":
        add("ip", value => `Die dokumentierte IP-Adresse lautet ${value}${has("ipVersion") ? ` (Version ${quote(v.ipVersion)})` : ""}`);
        if (!has("ip")) add("ipVersion", value => `Als IP-Version ist ${value} angegeben`);
        add("provider", value => `Als Netzangabe ist ${value} vermerkt`);
        break;
      case "hostname":
        add("hostname", value => `Als Hostname ist ${value} angegeben`);
        add("ip", value => `Die zugehörige IP-Adresse lautet ${value}`);
        add("server", value => `Als Server oder Dienst ist ${value} vermerkt`);
        break;
      case "fileHash":
        add("hash", value => `${has("fileName") ? `Für die Datei ${quote(v.fileName)}` : "Zum Dateibefund"} ist der ${has("algorithm") ? `${v.algorithm}-Hashwert` : "Hashwert"} ${value} dokumentiert`);
        if (!has("hash")) {
          add("fileName", value => `Als Dateiname ist ${value} angegeben`);
          add("algorithm", value => `Als Hashalgorithmus ist ${value} vermerkt`);
        }
        break;
      case "technicalIdentifier":
        if (fact.graphIntroduced && has("identifier") && graphObjectLabel(fact).endsWith(quote(v.identifier))) {
          add("identifierType", value => `Als Kennungstyp ist ${value} dokumentiert`);
        } else add("identifier", value => `Die Kennung ${value} ist${has("identifierType") ? ` als ${quote(v.identifierType)}` : ""} dokumentiert`);
        if (!has("identifier")) add("identifierType", value => `Als Kennungstyp ist ${value} dokumentiert`);
        add("context", value => `Als Kontext ist ${value} angegeben`);
        break;
      case "dnsRecord": {
        const type = has("recordType") ? ` vom Typ ${quote(v.recordType)}` : "";
        const record = has("recordValue") ? ` mit dem Wert ${quote(v.recordValue)}` : "";
        const scope = has("domain") ? `Für ${quote(v.domain)}` : "In der DNS-Dokumentation";
        if (has("domain") || type || record) findings.push(`${scope} ist ein DNS-Eintrag${type}${record} dokumentiert.`);
        break;
      }
      case "whoisRecord":
        if (has("domain") && has("registrar")) findings.push(`Die WHOIS-Angaben zu ${quote(v.domain)} nennen ${quote(v.registrar)} als Registrar.`);
        else {
          add("domain", value => `Die WHOIS-Angaben beziehen sich auf ${value}`);
          add("registrar", value => `Als Registrar ist ${value} angegeben`);
        }
        add("registeredTo", value => `In den Registrierungsangaben steht ${value}`);
        add("period", value => `Zur Registrierung liegt die Zeitangabe ${value} vor`);
        break;
      case "emailInfrastructure":
        if (has("domain") && has("hostname")) findings.push(`Für ${quote(v.domain)} ist ${quote(v.hostname)} als Mailserver angegeben.`);
        else {
          add("domain", value => `Die Angaben zur E-Mail-Infrastruktur betreffen ${value}`);
          add("hostname", value => `Als Mailserver ist ${value} angegeben`);
        }
        add("ip", value => `Die dokumentierte IP-Adresse lautet ${value}`);
        add("provider", value => `Als Anbieter ist ${value} vermerkt`);
        break;
      case "vehicle": {
        const details = [
          has("manufacturer") && `der Hersteller ${quote(v.manufacturer)}`,
          has("model") && `das Modell ${quote(v.model)}`,
          has("color") && `die Farbe ${quote(v.color)}`,
        ].filter(Boolean);
        const vehicle = has("plate") ? `Zum Kennzeichen ${quote(v.plate)}` : "Zum Fahrzeug";
        if (details.length) findings.push(`${vehicle} ${details.length === 1 ? "ist" : "sind"} ${joinNatural(details)} dokumentiert.`);
        else add("plate", value => `Als Kennzeichen ist ${value} angegeben`);
        add("vin", value => `Als Fahrzeug-Identifizierungsnummer ist ${value} vermerkt`);
        add("assignedTo", value => `Als Bezug zum Fahrzeug ist ${value} dokumentiert`);
        break;
      }
      case "cryptoWallet":
        add("wallet", value => `Die Blockchain-Kennung ${value} ist${has("network") ? ` für das Netzwerk ${quote(v.network)}` : ""} dokumentiert`);
        if (!has("wallet")) add("network", value => `Als Netzwerk ist ${value} vermerkt`);
        add("reference", value => `Als Bezug ist ${value} angegeben`);
        break;
      case "transactionReference": {
        const named = fact.graphIntroduced && has("identifier") && graphObjectLabel(fact).endsWith(quote(v.identifier));
        if (!named) add("identifier", value => `Die Transaktionsreferenz ${value} ist${has("platform") ? ` für ${quote(v.platform)}` : ""} dokumentiert`);
        if (named || !has("identifier")) add("platform", value => `Als Zahlungsdienst oder Netzwerk ist ${value} angegeben`);
        add("period", value => /^\d{2}\.\d{2}\.\d{4}$/u.test(v.period)
          ? `Als Datum der Transaktion ist der ${v.period} angegeben` : `Für die Transaktion ist ${value} vermerkt`);
        add("description", () => v.description);
        break;
      }
      case "searchResult": {
        const service = has("platform") ? ` bei ${quote(v.platform)}` : "";
        if (has("query") && has("title")) findings.push(`Die Suche nach ${quote(v.query)}${service} ergab den Treffer ${quote(v.title)}.`);
        else if (has("query")) findings.push(`Als Suchbegriff${service} ist ${quote(v.query)} dokumentiert.`);
        else if (has("title")) findings.push(`Der Treffer ${quote(v.title)} ist${service} dokumentiert.`);
        else add("platform", value => `Als Suchdienst ist ${value} angegeben`);
        add("description", () => v.description);
        break;
      }
      case "organization": add("organization", value => `Es besteht ein dokumentierter Bezug zur Organisation ${value}`); add("registerId", value => `Als Register- oder Unternehmenskennung ist ${value} angegeben`); add("reference", value => `Als Referenz ist ${value} angegeben`); break;
      case "location": add("location", value => `Als Ortsbezug wurde ${value} festgestellt`); add("coordinates", value => /\p{L}{3,}/u.test(v.coordinates) ? `Als Anschrift ist ${value} angegeben` : `Die angegebenen Koordinaten lauten ${value}`); add("reference", value => `Als Referenz ist ${value} angegeben`); break;
      case "address": add("address", value => `Als Anschrift wurde ${value} festgestellt`); add("assignedTo", value => `Sie steht im Zusammenhang mit ${value}`); break;
      case "document":
        if (has("title") && has("identifier") && !fact.graphIntroduced) {
          findings.push(`Das Dokument ${quote(v.title)} trägt die Kennung ${quote(v.identifier)}.`);
        } else {
          add("title", value => `Das vorliegende Dokument trägt die Bezeichnung ${value}`);
          add("identifier", value => `Die Dokumentkennung lautet ${value}`);
        }
        add("publisher", value => `Als Herausgeber oder Urheber wird ${value} genannt`);
        add("reference", value => `Als Referenz ist ${value} angegeben`);
        break;
      case "dataBreach":
        add("title", value => `Das bekannte Datenleck trägt die Bezeichnung ${value}`);
        add("service", value => `Betroffen ist der Dienst ${value}`); add("period", value => `Als Zeitraum ist ${value} dokumentiert`);
        add("email", value => `In den vorliegenden Angaben ist die E-Mail-Adresse ${value} enthalten`); add("username", value => `Als Benutzername ist ${value} angegeben`); add("number", value => `Die Rufnummer ${value} ist enthalten`);
        add("dataTypes", value => `Als enthaltene Datenarten sind ${value} dokumentiert`); add("referenceId", value => `Als Referenz ist ${value} angegeben`); add("description", () => v.description); break;
      case "contentEntry": {
        // A post is told as such, not as a list of form fields.
        const title = cleanPart(v.title), platform = cleanPart(v.platform), user = cleanPart(v.username);
        const by = fact.graphPublishedBy;
        if (by) {
          // The "veröffentlicht" relation already told who published the post
          // on which account. Only values that differ from that account follow.
          const platformKey = value => String(value || '').toLowerCase().replace(/\.(?:de|com|net|org|at|ch)$/u, '').replace(/[^\p{L}\p{N}]/gu, '');
          const userKey = value => String(value || '').trim().replace(/^@/u, '');
          if (platform && platformKey(platform) !== platformKey(by.platform)) findings.push(`Als Plattform ist ${quote(platform)} angegeben.`);
          if (user && userKey(user) !== userKey(by.username)) findings.push(`Als Benutzername ist ${quote(user)} angegeben.`);
        }
        else if (fact.graphIntroduced && title && !user && platform && graphObjectLabel(fact).endsWith(quote(title))) {
          if (has("url")) {
            findings.push(`Auf ${quote(platform)} ist der Beitrag unter ${quote(v.url)} abrufbar.`);
            if (v.description) findings.push(sentence(v.description));
            break;
          }
          findings.push(`Veröffentlicht wurde der Beitrag auf ${quote(platform)}.`);
        } else if (title || platform || user) findings.push(`${title && !fact.graphUsernamePath ? `Der Beitrag ${quote(title)}` : "Der Beitrag"} wurde${platform ? ` auf ${quote(platform)}` : ""}${user ? ` unter dem Benutzernamen ${quote(user)}` : ""} veröffentlicht.`);
        add("url", value => by ? `Die Beitragsadresse lautet ${value}` : `Abrufbar ist der Beitrag unter ${value}`);
        if (v.description) findings.push(sentence(v.description));
        break;
      }
      case "sourceEntity": add("title", value => `Als Quelle liegt ${value} vor`); add("publisher", value => `Als Betreiber oder Herausgeber wird ${value} genannt`); add("reference", value => `Als Referenz ist ${value} angegeben`); break;
      case "evidence": case "media": {
        const objectLabel = fact.kind === "media" ? "Die Mediendatei" : fact.researchObjectRole === "researchObject" ? "Das Recherchebild" : fact.researchObjectRole === "reference" ? "Die Arbeitsunterlage" : "Der Beleg";
        add("title", value => `${objectLabel} trägt die Bezeichnung ${value}`);
        if (v.description) findings.push(sentence(v.description));
        break;
      }
      default: {
        // Only explicitly reportable registry fields enter this fallback. Canvas
        // metadata, internal notes and empty defaults are never report facts.
        const fields = (fact.fields || []).filter(field => cleanPart(field.value));
        if (fields.length) {
          const limit = style === "short" ? 1 : style === "standard" && !fullFinding ? 3 : fields.length;
          findings.push(`Dokumentiert sind folgende Angaben: ${fields.slice(0, limit).map(field => `${field.label}: ${quote(field.value)}`).join("; ")}.`);
        } else {
          const main = fact.primaryValue || v.title || v.identifier || v.ip || v.hostname || v.wallet || v.name;
          if (main) findings.push(`${subject}: ${quote(main)}.`);
          (fact.details || []).filter(Boolean).forEach(detail => findings.push(sentence(detail)));
        }
      }
    }
    if (!findings.length) return ownFieldFindings(fact);
    const assessment = fact.includeAssessment === false || (fact.assessmentMode !== "relationship" && fact.attributionAllowed !== true)
      ? "" : assessmentText(fact.status, fact.assessmentSubject || subject.toLocaleLowerCase("de-DE"), fact.relationBasis, style, fact.kind === "person", fact.assessmentMode === "relationship");
    const explicit = explicitFindings(fact);
    const relation = relationContext(fact, style, context);
    if (style === "short") return [relation || findings[0], assessment || (!relation ? findings[1] : "")].filter(Boolean);
    if (style === "standard" && !fullFinding) return [...[relation, ...findings].filter(Boolean).slice(0, 3), ...explicit, assessment].filter(Boolean);
    return [relation, ...findings, ...explicit, assessment].filter(Boolean);
  }

  function generateEntity(fact, context = createContext()) {
    const style = normalizeStyle(fact.style);
    const referenceKind = (fact.relationBasis || []).includes("email") ? "email" : (fact.relationBasis || []).includes("username") ? "username" : "";
    const sourceKnown = fact.source?.wasReported !== false && (referenceKind
      ? wasMentioned(context, referenceKind, fact.values?.[referenceKind])
      : context.reportedIds.has(fact.source?.id));
    fact = { ...fact, source: { ...fact.source, wasReported: sourceKnown } };
    const parts = accountKinds.has(fact.kind) ? accountFinding(fact, context, style) : genericFinding(fact, context, style);
    const text = parts.map(sentence).filter(Boolean).join(" ");
    rememberFact(context, fact, text);
    return text;
  }

  function canGroupAccounts(group, next) {
    if (!group.length || !accountKinds.has(next.kind) || next.manualText || next.hasCustomHeading) return false;
    const first = group[0];
    if (first.manualText || first.hasCustomHeading || group.some(item => item.hasEvidence || item.values?.description || item.ownFields?.length) || next.hasEvidence || next.values?.description || next.ownFields?.length) return false;
    if (first.style !== next.style || first.status !== next.status) return false;
    const username = normalizeValue(next.values?.username);
    if (!username || !group.every(item => normalizeValue(item.values?.username) === username)) return false;
    // A shared checkbox (e.g. "profile image") is not a relationship between
    // these accounts. Require the same documented source or a direct link.
    return group.some(item => next.source?.id === item.id || item.source?.id === next.id
      || (next.source?.id && !next.source.isCaseRoot && next.source.id === item.source?.id));
  }

  function phraseParagraph(facts, context) {
    // A shared assessment is allowed only for the exact same recorded basis
    // and level. Identifiers/descriptions still belong to each individual account.
    const first = facts[0];
    const sharedAssessment = facts.length > 1 && facts.every(fact => accountKinds.has(fact.kind)
      && fact.attributionAllowed === true && fact.includeAssessment !== false && fact.status === first.status
      && JSON.stringify([...(fact.relationBasis || [])].sort()) === JSON.stringify([...(first.relationBasis || [])].sort()));
    if (sharedAssessment) return [...facts.map(fact => generateEntity({ ...fact, includeAssessment: false }, context)),
      assessmentText(first.status, "die Konten", first.relationBasis, first.style, true)].filter(Boolean).join(" ");
    return facts.map(fact => generateEntity(fact, context)).join(" ");
  }

  function canGroupWebChain(group, next) {
    if (!group.length || !["urlEntity", "domain", "organization", "location"].includes(next.kind)) return false;
    return !next.manualText && !next.hasCustomHeading && !group[0].hasCustomHeading
      && !group.some(item => item.manualText || item.hasEvidence || item.values?.description) && !next.hasEvidence && !next.values?.description
      && next.source?.id === group.at(-1).id && next.style === group[0].style && next.status === group[0].status;
  }

  function planParagraphs(facts = []) {
    // Plan boundaries from facts/relations first, then phrase in report order.
    // These internal functions never become labels in the document.
    const plan = [];
    for (let index = 0; index < facts.length;) {
      const fact = facts[index];
      if (fact.manualText) {
        plan.push({ facts: [fact], title: fact.heading, manual: true });
        index += 1; continue;
      }
      if (accountKinds.has(fact.kind)) {
        const group = [fact];
        while (index + group.length < facts.length && group.length < 4 && canGroupAccounts(group, facts[index + group.length])) group.push(facts[index + group.length]);
        if (group.length > 1) {
          plan.push({ facts: group, title: joinNatural(group.map(item => item.platform || item.label)) });
          index += group.length; continue;
        }
      }
      if (["urlEntity", "domain"].includes(fact.kind)) {
        const group = [fact];
        while (index + group.length < facts.length && group.length < 4 && canGroupWebChain(group, facts[index + group.length])) group.push(facts[index + group.length]);
        if (group.length > 1) {
          plan.push({ facts: group, title: group[0].heading });
          index += group.length; continue;
        }
      }
      plan.push({ facts: [fact], title: fact.heading });
      index += 1;
    }
    const context = createContext();
    return plan.flatMap(entry => {
      const first = entry.facts[0];
      const text = entry.manual ? first.manualText : phraseParagraph(entry.facts, context);
      if (entry.manual) rememberFact(context, first, text);
      if (!text && !entry.facts.some(fact => fact.hasEvidence)) return [];
      return [{ id: first.id, moduleIds: entry.facts.map(fact => fact.id), title: entry.title, text,
        style: entry.manual ? "manual" : first.style, status: first.status }];
    });
  }

  function compose({ opening = "", identity = "", coreDetails = [], extraDetails = [], assessment = "", style = "standard", context = "" } = {}) {
    const normalizedStyle = normalizeStyle(style);
    const core = coreDetails.map(cleanPart).filter(Boolean);
    const extras = extraDetails.map(cleanPart).filter(Boolean);
    const parts = normalizedStyle === "short" ? [opening, identity || core[0], assessment] : normalizedStyle === "detailed" ? [context, opening, identity, ...core, ...extras, assessment] : [opening, identity, ...core.slice(0, 2), ...extras.slice(0, 1), assessment];
    return parts.map(sentence).filter(Boolean).join(" ");
  }

  function analyze(value, status = "") {
    const text = cleanPart(value);
    if (!text) return { sentenceCount: 0, longSentenceCount: 0, maxWords: 0, forbiddenTerms: [], repeatedOpenings: [], duplicateSentences: [], contradictoryAssessment: false };
    const sentences = text.split(/(?<=[.!?])\s+/).map(cleanPart).filter(Boolean);
    const wordCounts = sentences.map((item) => item.split(/\s+/).filter(Boolean).length);
    const openings = sentences.map((item) => normalizeValue(item).split(" ").slice(0, 4).join(" "));
    const repeatedOpenings = openings.filter((opening, index) => opening && index > 0 && opening === openings[index - 1]);
    const normalizedSentences = sentences.map(normalizeValue);
    const duplicateSentences = normalizedSentences.filter((item, index) => item.length > 20 && normalizedSentences.indexOf(item) !== index);
    const prose = text.replace(/\b(?:https?:\/\/|www\.)[^\s<>„“”"'«»]+/giu, " ");
    const forbiddenTerms = forbiddenLanguage.filter((pattern) => pattern.test(prose)).map((pattern) => pattern.source.replaceAll("\\b", ""));
    const contradictoryAssessment = /eindeutig|zweifelsfrei|sicher zuzuordnen/iu.test(text) && !["definite", ""].includes(status);
    return { sentenceCount: sentences.length, longSentenceCount: wordCounts.filter((count) => count > 30).length, maxWords: Math.max(0, ...wordCounts), forbiddenTerms, repeatedOpenings, duplicateSentences, contradictoryAssessment };
  }

  function graphObjectLabel(entity) {
    if (entity.kind === "caseRoot") return "Informationsgrundlage";
    const reference = graphReferenceValue(entity, false);
    const nouns = {urlEntity:'Webseite',usernameEntity:'Benutzername',alias:'Alias',phone:'Rufnummer',organization:'Organisation',location:'Ort',evidence:'Beleg',document:'Dokument',media:'Mediendatei',vehicle:'Fahrzeug',address:'Anschrift',
      domain:'Domain',hostname:'Hostname',sourceEntity:'Quelle',freeText:'Notiz',custom:'Recherchebaustein',searchResult:'Suchtreffer',contentEntry:'Beitrag',
      fileHash:'Datei-Hash',technicalIdentifier:'technische Kennung',cryptoWallet:'Krypto-Wallet',dnsRecord:'DNS-Eintrag',whoisRecord:'WHOIS-Auskunft',
      emailInfrastructure:'E-Mail-Infrastruktur',transactionReference:'Transaktionsreferenz',dataBreach:'Datenleck'};
    const label = entity.platform && entity.subjectNoun ? `${entity.platform}-${entity.subjectNoun}` : nouns[entity.kind] || entity.label || entity.subject;
    return reference ? `${label} ${quote(reference)}` : label;
  }

  // A documented match may be phrased as a statement ("dasselbe Profilbild",
  // "die Profilfotos stimmen überein", "übereinstimmende Profilbilder und
  // Anzeigenamen"), not only with the form label. The noun must still name
  // the documented feature; negation and invented features stay rejected.
  function graphFeatureMatch(noun) {
    const same = '(?:übereinstimm\\p{L}*|identisch\\p{L}*|gleich\\p{L}*|dasselbe|denselben|dieselben?|de[mn]selben|das gleiche|den gleichen|die gleichen?|dem gleichen)';
    const agree = '(?:stimm(?:t|en|te|ten)\\s+(?:\\p{L}+\\s+)?überein|übereinstimm(?:t|en|te|ten)|(?:ist|sind|war|waren)\\s+(?:\\p{L}+\\s+)?(?:identisch|gleich|übereinstimmend))';
    // The other item of a pair may have two words ("technische Kennungen").
    const item = '(?:technisch\\p{L}*\\s+)?\\p{L}+', and = '\\s+(?:und|sowie|als auch)\\s+(?:de[rsmn]\\s+|die\\s+)?';
    return new RegExp([
      `${same}\\s+(?:\\p{L}+\\s+)?${noun}`,
      `${same}\\s+${item}(?:,\\s*${item})*${and}${noun}`,
      `${noun}(?:\\s+(?:beider|der beiden)\\s+\\p{L}+)?\\s+${agree}`,
      `${noun}${and}${item}(?:\\s+beider\\s+\\p{L}+)?\\s+${agree}`,
      `\\p{L}+${and}${noun}(?:\\s+beider\\s+\\p{L}+)?\\s+${agree}`,
      `Übereinstimmung (?:der|des|von)\\s+(?:${item}${and})?${noun}`,
    ].join('|'), 'iu');
  }
  const graphFeatureLanguage = {
    profileImage: {noun: 'Profilbilder', claim: 'übereinstimmende Profilbilder', match: graphFeatureMatch('Profil(?:bild|foto)\\p{L}*')},
    username: {noun:'Benutzernamen', claim:'übereinstimmende Benutzernamen', match: graphFeatureMatch('Benutzername(?:n|ns)?')},
    displayName: {noun:'Anzeigenamen', claim:'übereinstimmende Anzeigenamen', match: graphFeatureMatch('Anzeigename(?:n|ns)?')},
    email: {noun:'E-Mail-Adressen', claim:'verknüpfte E-Mail-Adressen', match: /(?:verknüpft\w*|übereinstimm\w*|identisch\w*|gleich\w*)\s+E-Mail-Adressen?|\bVerknüpfung\s+(?:der|von)\s+E-Mail-Adressen\b/iu},
    phone: {noun:'Rufnummern', claim:'übereinstimmende Rufnummern', match: graphFeatureMatch('(?:Ruf|Telefon)nummer(?:n)?')},
    url: {noun:'URLs', claim:'identische oder verknüpfte URLs', match: /(?:identisch\w*\s+oder\s+)?verknüpft\w*\s+URLs?|identisch\w*\s+URLs?|URLs?\s+(?:sind\s+)?identisch\s+oder\s+verknüpft/iu},
    organization: {noun:'Organisationsbezug', claim:'ein gemeinsamer Organisationsbezug', match: /gemeinsam\w*\s+Organisationsbezug|Organisationsbezug\w*\s+(?:ist|sind)\s+gemeinsam|dieselbe Organisation|derselben Organisation/iu},
    location: {noun:'Ortsbezug', claim:'ein übereinstimmender Ortsbezug', match: /(?:übereinstimm\w*|gemeinsam\w*|gleich\w*|derselbe\w*|denselben)\s+Ortsbezug|Ortsbezug\w*\s+stimm(?:t|en)\s+überein|Ortsangaben\s+stimm(?:t|en)\s+überein/iu},
    identifier: {noun:'technische Kennungen', claim:'übereinstimmende technische Kennungen', match: graphFeatureMatch('technisch\\p{L}*\\s+Kennung(?:en)?')},
    // An economic link, not a match: "bezahlt mit/durch/über", "Zahlung", "Überweisung".
    // Word-bounded so that "Zahlungskonto" or "Transaktionsreferenz" (object labels) never count.
    payment: {noun:'Zahlung', claim:'eine dokumentierte Zahlung', match: /(?:^|[^\p{L}])(?:(?:be)?zahlt\p{L}*(?:\s+wurden?)?\s+(?:mit|durch|über|per)|(?:mit|durch|über|per)\s[^.!?]{1,80}?(?:be)?zahlt(?![\p{L}])|(?:be)?zahlung(?:en)?|überweisung(?:en)?|zahlungsvorg[aä]nge?|zahlte\p{L}*|überwies\p{L}*)(?![\p{L}])/iu},
  };
  // Additional wording for advisory checks only. These variants cannot
  // substitute for a documented feature in a generated proposal.
  const emailEquality = graphFeatureMatch('E-Mail-Adresse(?:n)?');
  const comparisonClaims = {
    identifier:graphFeatureMatch('Kennung(?:en)?'),

    username:/\b(?:derselbe\s+Benutzername|der Benutzername ist bei beiden (?:Profilen|Konten) derselbe)\b/iu,
  };
  function graphValueNoun(entity, item) {
    const key = String(item.key || '');
    if (/^(?:profileId|accountId)$/u.test(key)) return entity.idLabel || 'Kennung';
    return {url:'Webadresse', email:'E-Mail-Adresse', number:'Rufnummer', username:'Benutzername', displayName:'Anzeigename', profileName:'Anzeigename'}[key]
      || (/date|datum/iu.test(key) ? 'Datum' : /amount/iu.test(key) ? 'Betrag' : /id$/iu.test(key) ? 'Kennung' : (item.label && item.label !== key ? item.label : 'Angabe'));
  }
  function graphRequiredValues(entity) {
    return Object.entries(entity.values).filter(([key, value]) => /id$|username|profileName|displayName|email|date|datum|amount|^url$|^number$/iu.test(key)
      && typeof value === 'string' && value).map(([key, value]) => ({key, value: /date|datum/iu.test(key) ? germanIsoDate(value) : value, label:(entity.fields || []).find(field => field.key === key)?.label || key}));
  }
  function graphAccount(entity) {
    return !!entity && (accountKinds.has(entity.kind) || (!!entity.platform && /^(?:Profil|Konto|Kanal)$/u.test(entity.subjectNoun || '')));
  }
  function graphReference(entity, form = '') {
    const label = graphObjectLabel(entity), dative = graphPhrase(entity,'dat');
    return form === 'from' ? ('von ' + dative).replace(/^von dem /u,'vom ')
      : form === 'to' ? ('zu ' + dative).replace(/^zu dem /u,'zum ').replace(/^zu der /u,'zur ') : label;
  }
  // Compare only structured values of the same kind. A selected feature and
  // even a definite grade do not establish that different spellings match.
  function comparisonReason(key, source, target, dative = false) {
    const read = ({email:v => v.email, username:v => v.username, phone:v => v.number, identifier:v => v.identifier || v.profileId || v.accountId || v.meetingId || v.ip || v.hostname,
      displayName:v => v.displayName || v.profileName})[key];
    if (!read) return '';
    const normalize = value => key === 'username' ? String(value).trim().toLowerCase()
      : key === 'email' ? String(value).trim().replace(/@[^@]+$/u, domain => domain.toLowerCase())
      : key === 'phone' ? String(value).replace(/[ ()\/-]/gu, '') : String(value).trim();
    const a = read(source.values), b = read(target.values);
    if (!a || !b || !normalize(a) || !normalize(b) || normalize(a) === normalize(b)) return '';
    return (dative ? 'einem Vergleich der ' : 'eines Vergleichs der ') +
      (key === 'identifier' ? 'technischen Kennungen' : graphFeatureLanguage[key].noun);
  }

  function matchingDisplayNames(source, target) {
    const name = source.values.displayName || source.values.profileName;
    return Boolean(name && name === (target.values.displayName || target.values.profileName));
  }

  function graphFeatureReason(key) {
    return {profileImage:'der übereinstimmenden Profilbilder', username:'der übereinstimmenden Benutzernamen',
      displayName:'der übereinstimmenden Anzeigenamen', email:'der verknüpften E-Mail-Adressen',
      phone:'der übereinstimmenden Rufnummern', url:'der identischen oder verknüpften URLs',
      organization:'des gemeinsamen Organisationsbezugs', location:'des übereinstimmenden Ortsbezugs',
      identifier:'der übereinstimmenden technischen Kennungen', payment:'der dokumentierten Zahlung'}[key];
  }
  // Dative for "Die Verbindung beruht auf …" (ungraded standard features).
  function graphFeatureDative(key) {
    return {profileImage:'übereinstimmenden Profilbildern', username:'übereinstimmenden Benutzernamen',
      displayName:'übereinstimmenden Anzeigenamen', email:'verknüpften E-Mail-Adressen',
      phone:'übereinstimmenden Rufnummern', url:'identischen oder verknüpften URLs',
      organization:'einem gemeinsamen Organisationsbezug', location:'einem übereinstimmenden Ortsbezug',
      identifier:'übereinstimmenden technischen Kennungen', payment:'einer dokumentierten Zahlung'}[key];
  }
  function graphShortNoun(entity) {
    if (graphAccount(entity)) return entity.platform ? entity.platform + '-' + (entity.subjectNoun || 'Konto') : '';
    return {urlEntity:'Webseite', email:'E-Mail-Adresse', phone:'Rufnummer', organization:'Organisation', document:'Dokument', domain:'Domain', media:'Mediendatei'}[entity.kind] || '';
  }
  // "die Webseite", "dem Facebook-Profil": a short back-reference only when
  // exactly one object of that kind is in the section; otherwise the full label.
  function graphShortPhrase(entity, form, contract) {
    const noun = graphShortNoun(entity);
    if (!noun || contract.entities.filter(other => other.kind !== 'caseRoot' && graphShortNoun(other) === noun).length !== 1) return graphPhrase(entity, form);
    return graphArticle(entity, form) + ' ' + noun;
  }
  function graphRootFeatureReason(key) {
    return {profileImage:'des übereinstimmenden Profilbildes', username:'des übereinstimmenden Benutzernamens',
      displayName:'des übereinstimmenden Anzeigenamens', email:'der verknüpften E-Mail-Adresse',
      phone:'der übereinstimmenden Rufnummer', url:'der identischen oder verknüpften URL',
      organization:'des gemeinsamen Organisationsbezugs', location:'des übereinstimmenden Ortsbezugs',
      identifier:'der übereinstimmenden technischen Kennung', payment:'der dokumentierten Zahlung'}[key];
  }
  function graphArticle(entity, form = 'nom') {
    const gender = entity.subjectNoun === 'Kanal' ? 'm' : graphAccount(entity) ? 'n'
      : ['caseRoot','person','urlEntity','domain','email','phone','organization','address','media','freeText','ipAddress','sourceEntity','technicalIdentifier','cryptoWallet','whoisRecord','emailInfrastructure','transactionReference'].includes(entity.kind) ? 'f'
        : ['usernameEntity','alias','location','evidence','hostname','fileHash','custom','searchResult','contentEntry','dnsRecord'].includes(entity.kind) ? 'm' : 'n';
    return {nom:{m:'der',f:'die',n:'das'},acc:{m:'den',f:'die',n:'das'},dat:{m:'dem',f:'der',n:'dem'}}[form][gender];
  }
  function graphPhrase(entity, form = 'nom') {
    let label = graphObjectLabel(entity);
    if (form !== 'nom' && entity.kind === 'usernameEntity') label = label.replace(/^Benutzername(?= |$)/u,'Benutzernamen');
    if (form !== 'nom' && entity.kind === 'hostname') label = label.replace(/^Hostname(?= |$)/u,'Hostnamen');
    if (entity.kind === 'technicalIdentifier' && form === 'dat') label = label.replace(/^technische /u, 'technischen ');
    return graphArticle(entity, form) + ' ' + label;
  }
  function graphSurface(entity) {
    return graphAccount(entity) || ['urlEntity','domain'].includes(entity.kind) ? 'auf'
      : ['document','sourceEntity','dataBreach','freeText','evidence','media'].includes(entity.kind) ? 'in' : '';
  }
  const upperFirst = value => value.charAt(0).toLocaleUpperCase('de-DE') + value.slice(1);
  // Sentence boundaries only outside German quotation marks: „M. Probe“ or a
  // quoted note remain one value. Unbalanced quotes keep the former split.
  function splitSentences(value) {
    const text = String(value || '');
    if ((text.match(/„/gu) || []).length !== (text.match(/“/gu) || []).length) return text.split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ])/u);
    const parts = [];
    let depth = 0, start = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '„') depth++;
      else if (text[i] === '“') depth = Math.max(0, depth - 1);
      else if (!depth && /\s/u.test(text[i]) && /[.!?]/u.test(text[i - 1] || '')) {
        let next = i;
        while (next < text.length && /\s/u.test(text[next])) next++;
        if (/[A-ZÄÖÜ]/u.test(text[next] || '')) { parts.push(text.slice(start, i)); start = next; i = next - 1; }
      }
    }
    parts.push(text.slice(start));
    return parts;
  }
  function graphReferenceValue(entity, fallback = true) {
    const v = entity.values || {};
    if (entity.kind === 'phone' && v.number) return v.number;
    if (entity.kind === 'hostname' && v.hostname) return v.hostname;
    return v.title || v.name || v.username || v.profileName || v.displayName || v.email || v.number || v.domain || v.ip || v.hostname || v.alias || v.organization || v.address || v.location || v.plate || v.identifier || v.fileName || entity.primaryValue || (fallback && entity.kind !== 'caseRoot' ? graphObjectLabel(entity) : '');
  }
  // Position of an endpoint in a sentence. Qualified labels come first, so
  // equal or nested values (same username, e-mail prefix) stay distinct.
  function graphMentionIndex(sentence, entity) {
    if (entity.kind === 'caseRoot') return sentence.search(/Ausgangsinformationen|Informationsgrundlage/iu);
    const ref = graphReferenceValue(entity);
    const names = [graphObjectLabel(entity), graphPhrase(entity,'dat').replace(/^(?:der|dem) /u,''), ref ? quote(ref) : '', ref].filter(Boolean);
    for (const name of names) { const index = sentence.indexOf(name); if (index >= 0) return index; }
    return -1;
  }
  // Bounded coreference: "die Webseite" or "das TikTok-Konto" is replaced by
  // the qualified label only if exactly one object of that kind is in the
  // section and it was already named in full. Ambiguous nouns stay as written.
  function graphResolveShortReferences(text, contract) {
    const nouns = new Map();
    const add = (noun, entity) => nouns.set(noun, [...(nouns.get(noun) || []), entity]);
    for (const entity of contract.entities) {
      if (entity.kind === 'caseRoot') continue;
      if (graphAccount(entity)) {
        const noun = entity.subjectNoun || 'Konto';
        if (entity.platform) add(entity.platform + '-' + noun, entity);
        add(noun, entity);
      } else {
        const noun = {urlEntity:'Webseite', email:'E-Mail-Adresse', phone:'Rufnummer', organization:'Organisation', document:'Dokument', domain:'Domain', person:'Person', media:'Mediendatei'}[entity.kind];
        if (noun) add(noun, entity);
      }
    }
    // Released sentences are compared word for word: never rewrite them.
    const shielded = [];
    let result = String(text || '');
    for (const fact of contract.facts.filter(fact => fact.verbatim || fact.quote)) {
      const core = fact.quote ? quote(fact.value) : verbatimCore(fact.value);
      if (core && result.includes(core)) { result = result.split(core).join(`\u0000${shielded.length}\u0000`); shielded.push(core); }
    }
    const unshield = value => value.replace(/\u0000(\d+)\u0000/gu, (match, index) => shielded[Number(index)]);
    for (const [noun, entities] of nouns) {
      if (entities.length !== 1) continue;
      const label = graphObjectLabel(entities[0]);
      const escaped = noun.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`(^|[^\\p{L}-])((?:[Dd](?:ie|er|as|em|en|es)|[Dd]iese[mnrs]?)\\s+)${escaped}(?:es|s)?(?![\\p{L}-])(?!\\s*[„"])`, 'gu');
      result = result.replace(pattern, (match, lead, determiner, offset, whole) => {
        const introduced = whole.indexOf(label);
        return introduced >= 0 && introduced < offset ? lead + determiner + label : match;
      });
    }
    // A sentence-initial pronoun ("Es zeigt …", "Dieses lässt sich …") refers
    // to the section's finding only if that finding was the last object named
    // in the previous sentence. Anything less certain stays unresolved.
    const target = contract.byId.get(contract.sectionId);
    if (!target || target.kind === 'caseRoot') return unshield(result);
    const phrase = graphPhrase(target), label = graphObjectLabel(target);
    const pronouns = {das:'Es|Dieses', die:'Sie|Diese', der:'Er|Dieser'}[phrase.split(' ')[0].toLowerCase()];
    const sentences = splitSentences(result);
    if (sentences.length < 2) return unshield(result);
    const labels = contract.entities.filter(entity => entity.kind !== 'caseRoot').map(entity => ({entity, label:graphObjectLabel(entity)}));
    let changed = false;
    for (let i = 1; i < sentences.length; i++) {
      const previous = sentences[i-1];
      const last = labels.map(item => ({...item, at:previous.lastIndexOf(item.label)})).filter(item => item.at >= 0).sort((a,b) => b.at - a.at)[0];
      // "Von dort (aus) …" continues from the object named last before.
      if (last && /^Von dort(?: aus)?\s/u.test(sentences[i])) {
        sentences[i] = sentences[i].replace(/^Von dort(?: aus)?\s/u, 'Ausgehend ' + graphReference(last.entity, 'from') + ' '); changed = true; continue;
      }
      if (!pronouns || last?.entity !== target) continue;
      if (/^Es\s+\p{L}+\s[^.!?]*,\s*dass\b/u.test(sentences[i])) continue;
      // Released sentences stay word for word; "Es liegt/gibt/handelt …" is expletive.
      if (contract.facts.some(fact => fact.verbatim && sentences[i].includes(verbatimCore(fact.value)))
        || /^Es\s+(?:liegt|liegen|gibt|handelt|besteht|bestehen|fehlt|fehlen|bleibt|bleiben|geht|kommt|heißt|folgt|ergibt)\b/u.test(sentences[i])) continue;
      // Singular verb only: "Sie zeigen …" would be the plural "both".
      const next = sentences[i].replace(new RegExp(`^(?:${pronouns})\\s+(?=\\p{Ll}+t\\b)`, 'u'), upperFirst(phrase) + ' ');
      if (next !== sentences[i]) { sentences[i] = next; changed = true; }
    }
    return unshield(changed ? sentences.join(' ') : result);
  }
  // Relation direction is always source -> target. An arrow caption is not a
  // predicate and must never silently change the meaning of a registered type.
  function neutralPersonLink(edge, source, target) {
    return !edge.primary && !edge.identityAllowed && ['assignedTo','belongsTo'].includes(edge.type)
      && (source.kind === 'person' || target.kind === 'person');
  }
  function graphRelationSentence(edge, source, target, reason, cyclic) {
    const s = graphPhrase(source), t = graphPhrase(target), sd = graphPhrase(source,'dat'), td = graphPhrase(target,'dat');
    if (neutralPersonLink(edge, source, target)) return `Zwischen ${sd} und ${td} ist eine Verbindung dokumentiert.`;
    const surface = graphSurface(source);
    const at = surface === 'in' && sd.startsWith('dem ') ? 'Im ' + sd.slice(4) : surface ? upperFirst(surface + ' ' + sd) : '';
    switch (edge.type) {
      // A path through stations that are not in the report: named as such, no features, no grade.
      case 'derived': if (edge.bridged) return source.kind === 'caseRoot'
          ? `Ausgehend von den Ausgangsinformationen führte die Recherche über Zwischenschritte ${graphReference(target,'to')}.`
          : `Ausgehend ${graphReference(source,'from')} führte die Recherche über Zwischenschritte ${graphReference(target,'to')}.`;
        return cyclic ? `${upperFirst(t)} wurde über ${graphPhrase(source,'acc')} ermittelt.`
        : source.kind === 'caseRoot' ? `Die Ausgangsinformationen führten${reason} ${graphReference(target,'to')}.`
          // A search term (e-mail, username, phone, alias) is searched for: "Die Suche nach …".
          : ['email','phone','usernameEntity','alias'].includes(source.kind) ? `Die Suche nach ${graphPhrase(source,'dat')} führte${reason} ${graphReference(target,'to')}.`
          : !reason && source.kind === 'document' && graphAccount(target) ? `Über ${graphPhrase(source,'acc')} wurde ${t} ermittelt.`
          : !reason && source.kind === 'media' && target.kind === 'contentEntry' ? `Die Recherche zur ${graphObjectLabel(source)} führte ${graphReference(target,'to')}.`
          : !reason && graphAccount(source) && !graphAccount(target) ? `Über ${graphPhrase(source,'acc')} wurde ${t} ermittelt.`
          : `Ausgehend ${graphReference(source,'from')} führte die Recherche${reason} ${graphReference(target,'to')}.`;
      case 'linked': return `${upperFirst(s)} ist mit ${td} verknüpft.`;
      case 'uses': return surface ? `${at} wird ${t} verwendet.` : `${upperFirst(s)} verwendet ${graphPhrase(target,'acc')}.`;
      // A graded direct person relation carries its grade in the same clause.
      case 'belongsTo': return `${upperFirst(s)} gehört ${edge.grade ? edge.grade + ' ' : ''}${('zu '+td).replace(/^zu der /u,'zur ').replace(/^zu dem /u,'zum ')}.`;
      case 'assignedTo': return `${upperFirst(s)} ist ${edge.grade ? edge.grade + ' ' : ''}${td} zugeordnet.`;
      case 'published':
        if (surface && target.kind === 'location') return `${at} wurden Angaben ${graphReference(target,'to')} veröffentlicht.`;
        return surface ? `${at} wurde ${t} veröffentlicht.` : `${upperFirst(s)} veröffentlichte ${graphPhrase(target,'acc')}.`;
      case 'locatedAt': return `${upperFirst(s)} befindet sich ${('an '+td).replace(/^an dem /u,'am ')}.`;
      // "Unter der E-Mail-Adresse … ist das PayPal-Konto … registriert."
      case 'registeredWith': return `Unter ${sd} ist ${t} registriert.`;
      case 'evidencedBy': return `${upperFirst(s)} wird durch ${graphPhrase(target,'acc')} belegt.`;
      case 'depicts': return `${upperFirst(s)} zeigt ${graphPhrase(target,'acc')}.`;
      case 'mentions': return surface ? `${at} wird ${t} erwähnt.` : `${upperFirst(s)} erwähnt ${graphPhrase(target,'acc')}.`;
      case 'communicatesWith': return graphAccount(source) ? `Über ${graphPhrase(source,'acc')} wurde mit ${td} kommuniziert.` : `${upperFirst(s)} kommuniziert mit ${td}.`;
      case 'sameEntity': return `${upperFirst(s)} ist${edge.evaluation === 'probable' ? ' mit hoher Wahrscheinlichkeit' : ''} mit ${td} identisch.`;
      default: return `Zwischen ${graphObjectLabel(source)} und ${graphObjectLabel(target)} ist die Beziehung ${quote(edge.label)} dokumentiert.`;
    }
  }
  // An entered comparison remains the analyst's explicit fact. Recognize a
  // bounded adjective + noun phrase, not arbitrary instructions or reasoning.
  // No dictionary of case-specific names, no inferred ownership or new values.
  function graphCustomComparison(value) {
    const match = /^(identisch|gleich|übereinstimmend|gemeinsam)(er|es|e) ([\p{Lu}][\p{L}\p{N} -]{1,70}(?: \([\p{L} -]{1,30}\))?)$/iu.exec(value.trim());
    if (!match || /\b(?:Person|Inhaber|Betreiber|Identität|Täter|Schuld|nicht|kein|ohne|vermutlich|wahrscheinlich|möglich)\b/iu.test(match[3])) return null;
    const [,stem,ending,topic] = match;
    const plural = /(?:daten|angaben|bilder|namen|nummern|adressen|merkmale|links|follower|kontakte|freunde|fotos|videos|beiträge|interessen|hobbys|vereine|posts|hashtags|bekannte|texte)$/iu.test(topic);
    // "gleich" reads as "the same object"; the documented comparison is a match.
    const adjective = stem.toLowerCase() === 'gleich' ? 'übereinstimmend' : stem.toLowerCase();
    const prefix = plural ? `${adjective}e` : ending === 'er' ? `einen ${adjective}en` : ending === 'es' ? `ein ${adjective}es` : `eine ${adjective}e`;
    const reason = /^Impressum$/iu.test(topic) ? `des ${adjective}en Impressums` : '';
    // Weak masculine nouns take -n in the accusative: "einen übereinstimmenden Anzeigenamen".
    const object = !plural && ending === 'er' && /name$/iu.test(topic) ? `${topic}n` : topic;
    return {topic, stem:stem.toLocaleLowerCase('de-DE'), phrase:`${prefix} ${object}`, claim:`Beide weisen ${prefix} ${object} auf.`, reason};
  }
  // A complete affirmative "Beide …" sentence entered by the analyst is kept
  // word for word as a sentence. Uncertain, negated or personal claims remain
  // quoted hints; no other free text is interpreted.
  function graphCustomStatement(value) {
    const text = String(value || '').trim();
    if (!/^Beide\s+\p{Ll}+\s+[^„“"]{3,160}$/u.test(text) || /[?:;]/u.test(text)) return '';
    if (/\b(?:Person\w*|Inhaber\w*|Betreiber\w*|Eigentümer\w*|Identität\w*|Täter\w*|nicht|kein\w*|ohne|vermutlich|wahrscheinlich\w*|möglich\w*|eventuell|evtl|wohl|vielleicht)\b/iu.test(text)) return '';
    return sentence(text);
  }
  const verbatimCore = value => String(value || '').trim().replace(/[.!?]+$/u, '');
  function graphComparisonMatches(text, comparison) {
    const normalized = text.toLocaleLowerCase('de-DE');
    const topic = comparison.topic.toLocaleLowerCase('de-DE');
    // Inflection of the noun in a reason is allowed; its spelling/content is
    // otherwise retained, including user-supplied qualifiers in parentheses.
    if (!normalized.includes(topic) && !(topic === 'impressum' && /impress(?:en|umsangaben)/iu.test(text))) return false;
    const equality = /identisch\w*|gleich\w*|übereinstimm\w*|stimm\w*[^.!?]*überein/iu;
    return (comparison.stem === 'gemeinsam' ? /gemeinsam\w*/iu : equality).test(text);
  }
  // The account label itself can be the registration address. In that case
  // the platform and the address together identify both ends in one clause.
  function registrationByEmail(edge, source, target) {
    if (edge.type !== 'registeredWith' || edge.bridged || edge.evaluation !== 'existenceOnly'
      || source.kind !== 'email' || !source.values.email || !graphAccount(target)
      || target.subjectNoun !== 'Konto' || !target.platform || target.values.email !== source.values.email
      || graphObjectLabel(target) !== target.platform + '-Konto ' + quote(source.values.email)
      || edge.features.length !== 1 || edge.features[0].key !== 'email' || edge.customFeatures.length) return '';
    return `Unter ${graphPhrase(source, 'dat')} ist ein ${target.platform}-Konto registriert.`;
  }
  function graphLinkBasisSentence(source, destinationPhrase, key) {
    const basis = key === 'payment' ? 'Eine dokumentierte Zahlung verbindet' : 'Identische oder verknüpfte URLs verbinden';
    return `${basis} ${graphPhrase(source, 'acc')} mit ${destinationPhrase}.`;
  }
  function graphRelationSupported(text, edge, byId) {
    const source = byId.get(edge.sourceId), target = byId.get(edge.targetId);
    if (!source || !target || /\b(?:nicht|kein\w*|niemals)\b/iu.test(text)) return false;
    if (neutralPersonLink(edge, source, target)) return text === graphRelationSentence(edge, source, target, '', false);
    if (text && text === registrationByEmail(edge, source, target)) return true;
    if (edge.type === 'linked' && edge.features.length === 1 && ['url', 'payment'].includes(edge.features[0].key)
      && text === graphLinkBasisSentence(source, graphPhrase(target, 'dat'), edge.features[0].key)) return true;
    let shape = text;
    // Replace the entire qualified reference before matching predicates. Two
    // accounts with the same username are still distinct endpoints.
    for (const [entity, marker] of [[source,'§S§'],[target,'§T§']]) {
      const names = [...new Set([graphObjectLabel(entity), graphPhrase(entity,'dat').replace(/^(?:der|dem) /u,''), entity.kind === 'urlEntity'
        ? graphObjectLabel(entity).replace(/^Webseite/u,'URL / Webseite') : ''])].filter(Boolean).sort((a,b)=>b.length-a.length);
      for (const name of names) shape = shape.replaceAll(name, marker);
    }
    if (!shape.includes('§S§') || !shape.includes('§T§')) return false;
    const bothEnd = Math.max(shape.indexOf('§S§'),shape.indexOf('§T§')) + 3;
    const continuation = /,\s*(?:welche[rs]?|das|die|der|wobei)\b/iu.exec(shape.slice(bothEnd));
    if (continuation) shape = shape.slice(0,bothEnd+continuation.index);
    const rules = {
      linked: [/§S§.*(?:mit|und).*§T§.*verknüpft/iu, /§S§.*verknüpft.*(?:mit|und).*§T§/iu, /§T§.*(?:mit|und).*§S§.*verknüpft/iu, /§T§.*verknüpft.*mit.*§S§/iu],
      uses: [/§S§.*(?:verwendet|nutzt).*§T§/iu, /(?:auf|in|im).*§S§.*§T§.*(?:verwendet|genutzt)/iu, /§T§.*(?:von|auf|in|im).*§S§.*(?:verwendet|genutzt)/iu],
      belongsTo: [/§S§.*gehört (?:[^.!?]*? )?(?:zu|zum|zur)\b.*§T§/iu],
      assignedTo: [/§S§.*§T§.*(?:zugeordnet|zuzuordnen)/iu],
      published: [/§S§.*veröffentlichte.*§T§/iu, /(?:auf|in|im).*§S§.*§T§.*veröffentlicht/iu, /§T§.*(?:auf|in|im|von).*§S§.*veröffentlicht/iu],
      locatedAt: [/§S§.*(?:befindet sich|liegt|steht|ist gelegen).*§T§/iu],
      registeredWith: [/§S§.*mit.*§T§.*registriert/iu, /§S§.*registriert.*mit.*§T§/iu, /\bunter\b.*§S§.*§T§.*registriert/iu],
      evidencedBy: [/§S§.*durch.*§T§.*belegt/iu, /§S§.*belegt.*durch.*§T§/iu, /§T§.*belegt.*§S§/iu],
      depicts: [/§S§.*zeigt.*§T§/iu, /§S§.*bildet.*§T§.*ab/iu, /§T§.*(?:auf|in|im).*§S§.*(?:abgebildet|zu sehen)/iu],
      mentions: [/§S§.*(?:erwähnt|nennt).*§T§/iu, /§S§,?\s+(?:welches|welche|welcher|das|die|der)\s+[^.!?]*§T§[^.!?]*erwähnt/iu, /(?:auf|in|im).*§S§.*§T§.*(?:erwähnt|genannt)/iu, /§T§.*(?:auf|in|im|von).*§S§.*(?:erwähnt|genannt)/iu],
      communicatesWith: [/§S§.*kommuniziert.*mit.*§T§/iu, /(?:über|zwischen).*§S§.*(?:mit|und).*§T§.*(?:kommuniziert|Kommunikation)/iu, /§T§.*kommuniziert.*mit.*§S§/iu],
      sameEntity: [/§S§.*mit.*§T§.*identisch/iu, /§S§.*identisch.*mit.*§T§/iu, /§T§.*mit.*§S§.*identisch/iu, /§T§.*identisch.*mit.*§S§/iu],
    };
    return (rules[edge.type] || []).some(rule=>rule.test(shape));
  }
  function graphStructuralAttributions(plan) {
    // Exempt only complete, exact non-person clauses from the legacy blanket
    // ownership heuristic, never a paragraph or an arbitrary model paraphrase.
    const contract = graphContract(plan);
    // An account target is an object, not a holder: "Die E-Mail-Adresse gehört
    // zum Facebook-Profil" names no person. Person endpoints stay excluded.
    return contract.relations.filter(edge => edge.type === 'belongsTo'
      && contract.byId.get(edge.sourceId)?.kind !== 'person'
      && !['person','caseRoot'].includes(contract.byId.get(edge.targetId)?.kind))
      .map(edge => graphRelationSentence(edge,contract.byId.get(edge.sourceId),contract.byId.get(edge.targetId),'',false));
  }
  function graphRelationStatement(edge, byId, cyclic = false) {
    return graphRelationSentence(edge, byId.get(edge.sourceId), byId.get(edge.targetId), '', cyclic);
  }
  // A narrow observation parser, not general natural-language inference. Only a
  // complete affirmative account-link sentence is recognized. Uncertainty,
  // negation, quotes from third parties and extra clauses stay verbatim hints.
  function graphAccountLink(value, entities, candidate = false) {
    let input = String(value || '').trim().replace(/[.!]$/, '');
    // Both noun orders name the same platform account. Only normalize the
    // candidate's noun phrase; endpoint identity and direction still match the
    // authorized observation below (including unknown/removed counterparts).
    if (candidate) input = input.replace(/\b(Account|Konto|Profil) (?:bei|auf) ([\p{L}\p{N}]+)\b/giu, '$2-$1');
    if (candidate) input = input.replace(/, wie durch die (?:freigegebene|dokumentierte) Beobachtung dokumentiert$/u, '');
    if (candidate) input = input.replace(/, was eine beobachtete Kontoverlinkung darstellt$/u, '');
    // A joined conclusion is validated separately against the exact pair and
    // grade below; extracting the observed link does not authorize it.
    if (candidate) input = input.replace(/, (?:wodurch|weshalb) beide Konten (?:eindeutig|mit hoher Wahrscheinlichkeit) derselben Person (?:gehören|zuzuordnen sind)$/iu, '');
    const mentions = [...input.matchAll(/([\p{L}\p{N}]+)[ -]+(Account|Konto|Profil)(?:\s+[„"]([^“"]+)[“"])?/giu)];
    if (mentions.length !== 2) return null;
    const refs = [];
    for (const mention of mentions) {
      const candidates = entities.filter(entity => graphAccount(entity)
        && String(entity.platform || '').toLocaleLowerCase('de-DE') === mention[1].toLocaleLowerCase('de-DE')
        && (!mention[3] || [entity.values.username, entity.values.profileName, entity.values.displayName].includes(mention[3])));
      if (candidates.length > 1) return null;
      const entity = candidates[0];
      if (mention[3] && !entity) return null;
      refs.push({entityId:entity?.id, platform:entity?.platform || mention[1], noun:entity?.subjectNoun || 'Konto',
        name:mention[3] || '', key:entity ? 'entity:' + entity.id : 'platform:' + mention[1].toLocaleLowerCase('de-DE')});
    }
    if (!refs.some(ref => ref.entityId) || refs[0].key === refs[1].key) return null;
    let shape = input;
    for (let i = mentions.length - 1; i >= 0; i--) shape = shape.slice(0, mentions[i].index) + '@' + i + shape.slice(mentions[i].index + mentions[i][0].length);
    shape = shape.toLocaleLowerCase('de-DE').replace(/\b(?:der|die|das|dem|den|diesem|dieses|ein|einem|einen)\s+/gu, '').replace(/\s+/g, ' ').trim();
    let from, to;
    if (/^@0 (?:verlinkt(?: direkt)?(?: auf)?|verweist auf) @1$/u.test(shape) || /^@0 enthält (?:einen )?(?:link|verweis) (?:zu|auf) @1$/u.test(shape)) [from,to] = [0,1];
    else if (/^@0 ist (?:auf|in) @1 verlinkt$/u.test(shape)) [from,to] = [1,0];
    else if (/^(?:auf|in) @0 ist @1 verlinkt$/u.test(shape)) [from,to] = [0,1];
    else return null;
    return {source:refs[from], target:refs[to]};
  }
  function graphLinkSentence(link) {
    const name = ref => ref.platform + '-' + ref.noun + (ref.name ? ' ' + quote(ref.name) : '');
    return 'Auf dem ' + name(link.source) + ' ist das ' + name(link.target) + ' verlinkt.';
  }
  function graphPathSentences(sentences) {
    const paths = [...sentences];
    for (let i = 0; i < sentences.length - 1; i++) {
      // "Die Recherche begann beim A. … stieß sie auf B." is one path in two sentences.
      if (/\bRecherche begann (?:mit|beim|bei)\b/iu.test(sentences[i])
        && /identifiziert|festgestellt|gefunden|ermittelt|stieß|stießen|führte|erreicht/iu.test(sentences[i+1])
        && !/\b(?:nicht|kein\w*)\b/iu.test(sentences[i+1])) paths.push(sentences[i] + ' ' + sentences[i+1]);
    }
    return paths;
  }
  // What a reworded sentence says, not how it is built. One place for the few
  // words that turn, strengthen or weaken a statement.
  const wording = {
    // "nicht nur …", "nicht bloß …" and "kein Zweifel" do not negate anything.
    aside: /\bnicht\s+(?:nur|bloß|lediglich|allein)\b[^,;.!?]*|\b(?:kein\p{L}*|ohne)\s+(?:\p{L}+\s+)?Zweifel\b/giu,
    reversed: /\b(?:nicht|kein\p{L}*|weder|niemals|ausgeschlossen|auszuschließen|ausschließen|widerlegt|widerlegen|verneint|verneinen|unwahrscheinlich|fehl(?:t|te|en|ten|end\p{L}*))\b/iu,
    stronger: /\b(?:gesichert\p{L}*|sicher|Sicherheit|erwiesen\p{L}*|definitiv\p{L}*|ausschließlich)\b|\baußer\s+(?:\p{L}+\s+)?Zweifel\b|\bsteht\s+(?:\p{L}+\s+)?fest\b/iu,
    weaker: /\b(?:möglich(?:e|er|en|es|erweise)?|womöglich|allenfalls|höchstens|eventuell|vielleicht|denkbar\p{L}*|angeblich\p{L}*|scheinbar\p{L}*|\p{L}*hypothese\p{L}*|vermut\p{L}*|geringe[rn]?)\b/iu,
    open: /^\s*ob\b|\b(?:offen|unklar|ungeklärt|unbekannt)\b/iu,
    former: /\b(?:früher|ehemals|einst|zuvor|nicht\s+mehr)\b/iu,
  };
  const unquote = value => value.replace(/„[^“]*“/gu, '„“');
  const plainWording = value => unquote(value).replace(wording.aside, ' ');
  const isReversed = value => wording.reversed.test(plainWording(value));
  const wordStems = value => (String(value).toLocaleLowerCase('de-DE').match(/[\p{L}\p{N}]+(?:[.,:/-][\p{L}\p{N}]+)*/gu) || [])
    .map(word => word.length > 4 ? word.replace(/(?:en|er|es|em|e|n|s)$/u, '') : word);
  // "Verifiziert", "Verifizierung" and "unverifiziert" name one property.
  const propertyRoot = stem => stem.replace(/^ge(?=\p{L}{4})/u, '').replace(/^(ab|an|auf|aus|bei|ein|fest|her|hin|mit|nach|um|vor|zu)ge(?=\p{L}{3})/u, '$1').replace(/(?:ierung|iert|ung|t)$/u, '');
  const namesProperty = (stems, key) => key.every(part => {
    const base = propertyRoot(part);
    return stems.some(stem => stem === part || (base.length > 4 && propertyRoot(stem.replace(/^un(?=\p{L}{5})/u, '')).startsWith(base)));
  });
  const deniesProperty = (stems, key) => stems.some(stem => /^un/u.test(stem) && namesProperty([stem.slice(2)], key.slice(-1)));
  const coordinated = value => value.split(/[,;]\s*|\s+(?:und|sowie|als auch|aber|jedoch|sondern|während|wobei)\s+/u).filter(part => part.trim());
  // Nouns that name an object of this section in running text.
  function graphEntityNouns(entity) {
    if (graphAccount(entity)) return entity.platform ? [`${entity.platform}-${entity.subjectNoun || 'Konto'}`, entity.platform] : [];
    const label = graphObjectLabel(entity).replace(/\s*„[\s\S]*$/u, '');
    return [label, ...({ email: ['Mailadresse', 'Adresse'], phone: ['Telefonnummer', 'Handynummer', 'Nummer'] }[entity.kind] || [])];
  }
  const namesEntity = (part, entity) => Boolean(graphReferenceValue(entity) && part.includes(graphReferenceValue(entity)))
    || graphEntityNouns(entity).some(noun => new RegExp(`(?<![\\p{L}-])${noun.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}-])`, 'u').test(part));
  /** '' while the statement of an own field is kept, else what to look at. */
  function ownFieldIssue(text, field, target = null, others = []) {
    const value = cleanPart(field.value), key = wordStems(field.key), segments = coordinated(value).map(wordStems).filter(part => part.length);
    const flag = /^(?:ja|nein)$/iu.test(value) ? value.toLocaleLowerCase('de-DE') : '';
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), exact = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}${/^\p{Ll}+$/u.test(value) ? '(?:e[mnrs]?)?' : ''}(?![\\p{L}\\p{N}])`, 'u');
    // Identifiers and single words stay literal; a description may be reworded.
    const literal = !flag && wordStems(value).length < 3;
    const certain = part => !(wording.weaker.test(plainWording(part)) && !wording.weaker.test(value)) && !(wording.former.test(part) && !wording.former.test(value)) && !(wording.open.test(part) && !wording.open.test(value));
    let issue = 'missing';
    const found = new Set();
    for (const sentence of splitSentences(text)) {
      const parts = literal && exact.test(sentence) ? sentence.split(/;\s*|,\s+(?![^„]*“)/u) : coordinated(sentence);
      let subject = '';
      const hits = [];
      for (const [index, part] of parts.entries()) {
        const foreign = others.some(entity => namesEntity(part, entity));
        const own = target && (namesEntity(part, target) || (graphAccount(target) && /(?<![\p{L}-])(?:Profil|Konto|Account|Kanal)/u.test(part)));
        if (own) subject = 'target'; else if (foreign) subject = 'other';
        const stems = wordStems(part), named = flag && namesProperty(stems, key);
        let hit = false, right = true;
        if (flag) {
          if (!key.length || !named) continue;
          const stated = stems.find(stem => stem === 'ja' || stem === 'nein');
          hit = true;
          const attribute = (plainWording(part).match(/(?:(?<!\p{L})nicht\s+)?(?<!\p{L})\p{Ll}{4,}e[mnrs]?(?=\s+\p{Lu})/gu) || []).find(word => namesProperty(wordStems(word), key));
          right = stated ? stated === flag : (attribute ? /^nicht\s/u.test(attribute) || deniesProperty(wordStems(attribute), key) : isReversed(part) || deniesProperty(stems, key)) === (flag === 'nein') && certain(part);
        } else if (literal) {
          hit = exact.test(part); if (hit) found.add(0);
          right = isReversed(part.replace(value, '')) === false && certain(part);
        } else segments.forEach((segment, number) => {
          if (!segment.every(stem => stems.includes(stem))) return;
          hit = true; found.add(number);
          right &&= isReversed(part) === isReversed(value) && certain(part);
        });
        if (!hit) continue;
        hits.push(index);
        if (!right) return 'changed';
        if (subject === 'other') return 'subject';
        if (flag) issue = '';
      }
      // "Kratzer, zwei Dellen und Aufkleber": a bare extra item inside the list.
      if (hits.length > 1 && parts.slice(hits[0], hits.at(-1)).some((part, offset) => !hits.includes(hits[0] + offset)
        && /^\s*(?:\p{Ll}+\s+){0,2}\p{Lu}[\p{L}-]+\s*$/u.test(part))) return 'changed';
    }
    return flag ? issue : found.size === (literal ? 1 : segments.length) ? '' : 'missing';
  }
  // Statements a rewording must not turn around. Both texts are compared only
  // where they speak of the same thing: what is told in other words stays free,
  // and what the source itself says both ways is never judged.
  const rootOf = word => {
    const stem = wordStems(word)[0] || '', root = propertyRoot(stem);
    return root.length > 3 ? root : stem;
  };
  const leading = /^(?:De[rmns]|Die|Das|Ein\p{L}*|Kein\p{L}*|Dies\p{L}*|Beide\p{L}*|Alle\p{L}*|Auch|Damit|Daher|Anhand|Hinter|Für|Über|I[mn]|A[mn]|Beim?|Vo[nmr]|Zu[mr]?|Au[sf]|Mit|Nach|Unter|Durch|Seit|Laut|Als)$/u;
  const sameRoot = (left, right) => {
    const [short, long] = left.length < right.length ? [left, right] : [right, left];
    return short.length > 3 && long.startsWith(short) && long.length - short.length < 3;
  };
  const says = (line, root) => (line.match(/[\p{L}-]+/gu) || []).some(word => sameRoot(rootOf(word), root));
  const nounsOf = value => [...unquote(value).matchAll(/(?<![\p{L}-])\p{Lu}[\p{L}-]{2,}/gu)].filter(match => !leading.test(match[0])).map(match => rootOf(match[0])).filter(root => root.length > 3);
  const literal = value => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  // The sentence denies, excludes, plans or leaves open what it speaks of.
  const unsettled = /(?<!\p{L})(?:nicht\p{L}*|nein|kein\p{L}*|nie(?:mand\p{L}*|mals)?|weder|ohne|kaum|null|ob|(?:wird|werden)\s+noch|noch\s(?=[^.!?]*t\s+(?:wird|werden)(?!\p{L}))|offen\p{L}*|fehl\p{L}*|vergeblich\p{L}*|mangels|abgesehen|verzicht\p{L}*|vernein\p{L}*|widerleg\p{L}*|ausschließen|ausgeschlossen|ausgenommen|außen\s+vor|aus(?=\s*(?:[.,;!?]|$))|aussteh\p{L}*|ausgeblieben|unterblieb\p{L}*|entf(?:iel|ällt|allen)|soll\p{L}*|muss\p{L}*|müss\p{L}*|könnte\p{L}*|wäre\p{L}*|würde\p{L}*|erforderlich|notwendig|nötig|geplant|vorgesehen|beabsichtigt|empf(?:ohlen|iehlt|ehlen)|angeregt|un(?!ter|ser|iver)\p{Ll}{4,}|\p{L}{3,}los(?:e[nrs]?)?|(?:zu\s+|\p{Ll}+zu)(?!zuordn|zurechn|weiter|ander|beid|dies|sein|ihr)\p{Ll}{3,}en)(?!\p{L})/iu;
  // A word that is itself on the list ("erforderlich") does not settle its own case.
  const leftOpen = (line, root) => unsettled.test(line.replace(/[\p{L}-]+/gu, word => sameRoot(rootOf(word), root) ? '' : word));
  // "nach Eingang", "bei Abschluss" name a moment, they do not claim it has come.
  const claimed = line => line.replace(/(?<!\p{L})(?:nach|bei|vor|bis)\s+(?:(?:dem|der|einer|einem|zum|zur)\s+)?\p{Lu}[\p{L}-]+/giu, ' ');
  const limited = /(?<!\p{L})(?:nur|lediglich|ausschließlich|allein|einzig\p{L}*|beschränk\p{L}*|begrenz\p{L}*|bis|zuletzt|früher|ehemals)(?!\p{L})/iu;
  // What exactly is denied: "kein Hinweis", "nicht bekannt", "unbekannt".
  const deniedIn = line => [
    ...line.matchAll(/(?<!\p{L})(?:[Kk]ein\p{L}*|[Oo]hne)\s+(\p{Lu}[\p{L}-]{3,})/gu),
    ...line.matchAll(/(?<!\p{L})[Nn]icht\s+(?:bislang\s+|bisher\s+|mehr\s+)?(?!abschließend|zwischen|gegen|neben|durch|immer)(\p{Ll}{5,})/gu),
    ...line.matchAll(/(?<!\p{L})(?:[Uu]n|[Ii]n)(\p{Ll}{4,})/gu),
  ].map(match => rootOf(match[1])).filter(root => root.length > 3);
  // Something named here is missing or did not happen: "liegt nicht vor", "steht aus".
  const absent = /(?<!\p{L})(?:(?:lieg|lag)\p{L}*\s(?:[^.,;]*\s)?nicht\s+vor|nicht\s+vorhanden|erfolgt\p{L}*\s+(?:bislang\s+|bisher\s+)?nicht|(?:fand|fanden)\s(?:[^.,;]*\s)?nicht\s+statt|(?:steht|stehen|stand|blieb|blieben)\s(?:[^.,;]*\s)?aus|aussteh\p{L}*|fehl(?:t|te|en|ten)|unterblieb\p{L}*)(?!\p{L})/iu;
  const present = /(?<!\p{L})(?:(?:lieg|lag)\p{L}*\s(?:[^.,;]*\s)?(?:vor|bei)|vorhanden|beigefügt|erfolgt\p{L}*|durchgeführt|vorgenommen|aufgenommen|abgeschlossen|erteilt|eingegangen|stattgefunden|erledigt)(?!\p{L})/iu;
  // "Eine Bestätigung steht noch aus": the named step has not happened.
  const pendingIn = line => /(?<!\p{L})(?:ist|sind|wäre|bleibt)\s(?:[^.,;]*\s)?(?:noch\s+(?:\p{Ll}+\s+)?|\p{Ll}*)(?:vorzunehmen|durchzuführen|einzuholen|nachzuholen|abzuwarten)(?!\p{L})|(?<!\p{L})(?:(?:steht|stand|blieb)\s(?:[^.,;]*\s)?aus(?!\p{L})|fehl(?:t|te|en|ten)|aussteh\p{L}*|unterblieb\p{L}*)(?!\p{L})/iu.test(line)
    ? (line.match(/(?<![\p{L}-])\p{Lu}\p{L}{3,}ung(?!\p{L})/gu) || []).map(rootOf) : [];
  const inquiry = /(?<!\p{L})(?:zu\s+|\p{Ll}*zu|(?:soll|muss|müss)\p{L}*\s[^.!?]*|noch\s[^.!?]*)(?:über)?(?:ge)?(?:prüf|klär|untersuch|verifizier|bestätig)/iu;
  const outcome = /(?<!\p{L})(?:bestätigt|erwiesen|belegt|nachgewiesen|festgestellt|geklärt|gesichert|verifiziert|bewiesen)(?!\p{L})/iu;
  const opposites = [
    [/übereinstimm|stimm\p{L}*\s[^.!?]*überein(?!\p{L})|identisch|deckungsgleich/iu, /abweich|weich\p{L}*\s[^.!?]*(?<!\p{L})ab(?!\p{L})|widersprech|unterscheid|unterschiedlich/iu],
    [/bestätigt|erhärtet|bekräftigt/iu, /widerlegt|entkräftet/iu],
    [/(?<!\p{L})öffentlich/iu, /(?<!\p{L})privat/iu],
  ];
  const guess = /(?<!\p{L})(?:möglicherweise|womöglich|eventuell|vielleicht|vermutlich|mutmaßlich|angeblich|könnten?|dürften?)(?!\p{L})/iu;
  const hedged = /könn|dürft|möglich|eventuell|vielleicht|denkbar|angeblich|schein|offenbar|vermut|mutmaß|wahrscheinlich|annahme|anzunehmen|verdacht|indiz|deute|dafür|nahe|anhaltspunkt|hinweis|auszuschließen/iu;
  const counted = ['zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn', 'zwanzig'];
  const amountsIn = text => [...unquote(text).matchAll(new RegExp(`(?<![\\p{L}\\d.,-])(${counted.map(word => `[${word[0]}${word[0].toUpperCase()}]${word.slice(1)}`).join('|')}|\\d{1,3})\\s+(?:\\p{Ll}+\\s+){0,2}(\\p{Lu}[\\p{L}-]{2,})`, 'gu'))]
    .map(([, number, noun]) => ({ number, noun, count: counted.includes(number.toLowerCase()) ? counted.indexOf(number.toLowerCase()) + 2 : Number(number),
      root: rootOf(noun).replace(/(?:profil|account|kan[aä]l|kont)\p{L}*$/u, 'konto') }));
  const days = [[/(?:selben|gleichen)\s+Tag(?!\p{L})|taggleich/iu, 'am selben Tag'], [/Folgetag|nächsten\s+Tag(?!\p{L})|Tag\s+(?:darauf|danach|später)|tags\s+darauf/iu, 'am Folgetag'], [/Vortag|Tag\s+(?:zuvor|davor)|tags\s+zuvor/iu, 'am Vortag'], [/(?:Tage|Wochen?|Monate?|Jahre?)\s+(?:später|danach|darauf|zuvor|davor)/iu, 'Tage später']];
  const dayIn = text => days.filter(([pattern]) => pattern.test(text)).map(([, label]) => label);
  const relatives = '(?:Bruder|Brüder|Schwester|Geschwister|Mutter|Vater|Eltern|Sohn|Söhne|Tochter|Töchter|Kind|Ehe|Partner|Lebensgefährt|Freund|Bekannte|Verwandt|Angehörig|Nachbar|Kolleg|Mitbewohner|Begleiter|Mittäter|Komplize)';
  const further = '(?:weitere|andere|dritte|zweite|unbekannte)\\p{L}*\\s+(?:Person|Beteiligte|Zeug)';
  // Quoted values and names of persons: the ones something is said about.
  const holdersIn = text => [...new Set([
    ...[...text.matchAll(/„([^„“]{2,60})“/gu)].map(match => match[1]),
    ...[...unquote(text).matchAll(/(?<![\p{L}-])\p{Lu}\p{Ll}+(?:[ -]\p{Lu}\p{Ll}+)+(?![\p{L}-])/gu)]
      .map(match => match[0].split(' ').filter((word, index) => index || !leading.test(word)).join(' ')).filter(name => name.includes(' ')),
  ])];
  // Names of persons only: an opening "Weitere Treffer" or "Laut Impressum" is
  // none, nor is a term such as "Social Media", alone or before another noun.
  const personNames = text => [...new Set([...unquote(text).matchAll(/(?<![\p{L}-])\p{Lu}\p{Ll}+(?:\s\p{Lu}\p{Ll}+)+(?![\p{L}-])/gu)].map(match => {
    const words = match[0].split(' ').filter((word, index) => index || !leading.test(word));
    while (words.length > 2 && /^(?:Herrn?|Frau|Person|Name|Zeuge|Kunde|\p{L}{3,}(?:in|er))$/u.test(words[0])) words.shift();
    return words.length === 2 && !/(?:e|e[mnrs])$|^(?:Social|Open|Google|Bad|New|Laut|Trotz|Ohne|Gemäß|Gegen|Bis|Insgesamt|Bislang|Zudem|Zwei|Drei|Fünf|Zwölf|Elf)$/u.test(words[0]) ? words.join(' ') : '';
  }).filter(Boolean))];
  const labelsIn = text => [...text.matchAll(/(?<![\p{L}-])(\p{Lu}[\p{L}-]{2,})(?:\s*:|\s+(?:ist|lautet|mit|als|war))?\s+„([^„“]+)“/gu)]
    .map(([, label, value]) => ({ label, value })).filter(({ label }) => !/^(?:Profil|Konto|Account|Kanal|Adresse|Nummer|Name|Angabe|Wert)$/u.test(label));
  // What a clause speaks of, without the words that deny, limit or merely connect.
  const topicOf = line => [...new Set((line.replace(new RegExp(unsettled.source, 'giu'), ' ').match(/(?<!\p{L})\p{L}[\p{L}-]{4,}/gu) || [])
    .filter(word => !/^(?:wurden?|worden|werden|k[oö]nn\p{L}*|haben|hatten?|waren|dies\p{L}*|eine[mnrs]?|damit|dabei|davon|dafür|jedoch|bereits|bislang|bisher|sollen?|sollten?|abschließend)$/iu.test(word)).map(rootOf))];
  const clausesOf = line => line.split(/[,;:]\s*/u).flatMap(coordinated).filter(Boolean);
  /** One short message for each statement the rewording turned around. */
  function meaningChanges(source, output, ownKeys = []) {
    const flat = value => String(value || '').replace(/\s+/gu, ' ').trim(), from = flat(source), to = flat(output);
    const before = splitSentences(from), after = splitSentences(to), sources = before.map(plainWording), told = after.map(plainWording);
    const cite = line => quote(line.replace(/„/gu, '‚').replace(/“/gu, '‘').slice(0, 160)), opposite = line => `Der Vorschlag könnte hier das Gegenteil sagen. Im Ausgangstext steht: ${cite(line)}`;
    // "Er ließ sich nicht bestätigen." still belongs to the sentence before.
    // A follow-up the source contains as well is a statement of its own.
    const repeated = line => sources.some(other => (line.match(/\p{L}{5,}/gu) || []).every(word => says(other, rootOf(word))));
    const passages = told.map((line, index) => /^\s*(?:Diese[rs]?|Er|Sie|Es|Dies)\s/u.test(told[index + 1] || '') && !repeated(told[index + 1]) ? `${line} ${told[index + 1]}` : line);
    const own = ownKeys.map(rootOf), skip = root => own.some(key => sameRoot(key, root));
    const shared = (line, nouns) => nouns.filter(noun => says(line, noun)).length;
    const messages = new Set();
    // What each settled clause speaks of, read once for all comparisons.
    const settled = lines => lines.filter(value => !unsettled.test(value.replace(/(?<=reich\p{L}*\s[^.,;]*)aus(?!\p{L})/iu, '')) && !hedged.test(value))
      .flatMap(clausesOf).map(topicOf).filter(roots => roots.length > 1);
    const settledBefore = settled(sources), settledAfter = settled(told);
    for (const [index, line] of sources.entries()) {
      const pending = pendingIn(line);
      for (const root of [...pending, ...deniedIn(line)]) {
        if (skip(root) || sources.some(other => says(other, root) && !leftOpen(other, root))) continue;
        const nouns = nounsOf(line).filter(noun => !sameRoot(noun, root)), named = passages.filter(value => says(claimed(value), root));
        // "nicht mehr abrufbar" may be told as "war abrufbar".
        if (/nicht\s+mehr/iu.test(line) && named.some(value => /(?<!\p{L})(?:war|waren|wurden?)(?!\p{L})/iu.test(value))) continue;
        if (!named.length || named.some(value => leftOpen(value, root) || limited.test(value)) || (nouns.length && !named.some(value => shared(value, nouns)))) continue;
        messages.add(pending.includes(root) ? `Im Ausgangstext ist das noch offen: ${cite(before[index])}` : opposite(before[index]));
      }
      // The first noun is what is missing; the proposal tells it as existing or done.
      const nouns = nounsOf(line), named = (value, noun) => says(value, noun) || (value.match(/\p{Lu}\p{L}{5,}/gu) || []).some(word => rootOf(word).length > 5 && noun.startsWith(rootOf(word)));
      const listed = lines => lines.filter(value => named(value, nouns[0]));
      if (absent.test(line) && nouns.length && !sources.some(value => says(value, nouns[0]) && !unsettled.test(value)) && listed(passages).some(value => present.test(value) && nouns.slice(1).every(noun => named(value, noun))) && !listed(passages).some(value => unsettled.test(value))) messages.add(`Im Ausgangstext ist das noch offen: ${cite(before[index])}`);
      if (present.test(line) && !unsettled.test(line) && nouns.length && !listed(sources).some(value => unsettled.test(value))) {
        // A completed step in a prepositional phrase is not the outstanding step.
        const mentions = listed(passages);
        if (mentions.length && mentions.every(value => coordinated(value).some(clause => {
          const subject = clause.replace(/(?<!\p{L})(?:trotz|nach|bei)\s+(?:(?:der|dem|einer|einem)\s+)?abgeschlossen\p{L}*\s+[\p{L}-]+/giu, ' ');
          return named(subject, nouns[0]) && absent.test(subject);
        }))) messages.add(opposite(before[index]));
      }
      // "sollen geprüft werden" is a plan, "wurden geprüft" is done.
      const plan = /(?<!\p{L})soll(?:en)?\s[^.!?]*?(\p{Ll}{4,})\s+werden(?!\p{L})/iu.exec(line)?.[1]
        || (/empf(?:ohlen|iehlt)|angeregt/iu.test(line) && /(\p{Ll}{4,}en)\s+zu\s+lassen|(?<!\p{L})zu\s+(\p{Ll}{4,}en)|(?<!\p{L})\p{Lu}\p{L}{3,}ung/u.exec(line)?.slice(0, 3).reverse().find(Boolean));
      if (plan && nouns.length && passages.some(value => says(value, rootOf(plan)) && /(?<!\p{L})(?:wurden?|worden|ist|sind|hat|haben)(?!\p{L})/iu.test(value) && !unsettled.test(value) && shared(value, nouns))) messages.add(`Im Ausgangstext ist das noch offen: ${cite(before[index])}`);
      // "ausschließlich öffentliche Quellen" became "neben öffentlichen Quellen auch …".
      const scope = /(?<!\p{L})(?:nur|lediglich|ausschließlich)\s+(?:\p{Ll}+\s+){0,2}/iu.exec(line);
      if (scope && !told.some(value => limited.test(value)) && told.some(value => /(?<!\p{L})(?:neben\s[^.!?]*\sauch|nicht\s+(?:nur|bloß|allein)|sowohl)(?!\p{L})/iu.test(value) && shared(value, nouns))) messages.add(`Im Ausgangstext ist das eingeschränkt: ${cite(before[index])}`);
      // The same clause again, only without what kept it open or denied it.
      for (const clause of clausesOf(line)) {
        const topic = topicOf(clause);
        if (!unsettled.test(clause) || absent.test(clause) || limited.test(clause) || /nicht\s+(?:mehr|nur|bloß|allein)|(?<!\p{L})(?:null|offen\p{L}*)(?!\p{L})/iu.test(clause) || topic.length < 2) continue;
        // It must repeat what was denied, not just the documented attributes before it.
        const repeats = roots => roots.length <= topic.length && topic.length - roots.length < 2 && roots.every(root => topic.some(other => sameRoot(root, other))) && roots.some(root => sameRoot(root, topic.at(-1)));
        if (settledAfter.some(repeats) && !settledBefore.some(repeats)) messages.add(/(?<!\p{L})ob(?!\p{L})/iu.test(clause) ? `Im Ausgangstext ist das noch offen: ${cite(before[index])}` : opposite(before[index]));
      }
      const sameTopic = value => nouns.length > 0 && shared(value, nouns) >= Math.min(2, nouns.length);
      if (inquiry.test(line) && !sources.some(value => outcome.test(value)) && told.some(value => outcome.test(value) && !unsettled.test(value) && sameTopic(value))) messages.add(`Im Ausgangstext ist das noch zu prüfen: ${cite(before[index])}`);
      if (guess.test(line) && nouns.length > 1 && told.some(sameTopic) && !told.some(value => hedged.test(value) || unsettled.test(value))) messages.add(`Im Ausgangstext ist das nur eine Vermutung: ${cite(before[index])}`);
    }
    // Only an additional denial can turn something around that the source affirms.
    const denials = lines => lines.filter(line => unsettled.test(line)).length;
    if (denials(told) > denials(sources)) for (const line of passages) for (const root of deniedIn(line)) {
      if (skip(root) || (line.match(new RegExp(unsettled.source, 'giu')) || []).length > 1 || passages.some(value => says(value, root) && !unsettled.test(value))) continue;
      const named = sources.flatMap((value, index) => says(value, root) ? [index] : []);
      if (named.some(index => unsettled.test(sources[index]))) continue;
      const found = named.find(index => {
        const only = limited.exec(sources[index]);
        // "nur öffentliche Quellen" limits exactly the word now denied.
        if (only) return says(sources[index].slice(only.index + only[0].length).split(' ').slice(0, 4).join(' '), root);
        const nouns = nounsOf(sources[index]).filter(noun => !sameRoot(noun, root));
        return !nouns.length || shared(line, nouns) > 0;
      });
      if (found !== undefined) messages.add(opposite(before[found]));
    }
    // "ohne Anmeldung" qualifies the login, not "öffentlich" in the same sentence.
    const negated = line => /(?<!\p{L})(?:nicht|kein\p{L}*|weder|ohne)(?!\p{L})/iu.test(
      line.replace(/(?<!\p{L})[Oo]hne\s+\p{Lu}[\p{L}-]+/gu, ' ')
    );
    for (const [same, other] of opposites) {
      const sign = line => same.test(line) === other.test(line) ? 0 : (same.test(line) ? 1 : -1) * (negated(line) ? -1 : 1);
      const only = lines => { const signs = [...new Set(lines.flatMap(coordinated).map(sign).filter(Boolean))]; return signs.length === 1 ? signs[0] : 0; };
      if (only(sources) && only(sources) === -only(told)) messages.add(opposite(before[sources.findIndex(line => sign(line))]));
    }
    // "zwei Konten" became "drei Konten".
    const amounts = amountsIn(from), retold = amount => amountsIn(to).some(other => other.count === amount.count) || new RegExp(`(?<!\\p{L})${amount.number}(?!\\p{L})`, 'iu').test(to) || (amount.count === 2 && /(?<!\p{L})beide/iu.test(to));
    const single = [...unquote(to).matchAll(/(?<!\p{L})([Ee]ine?[mnrs]?)\s+(?:\p{Ll}+\s+)?(\p{Lu}[\p{L}-]{2,})/gu)].map(([, number, noun]) => ({ number, noun, count: 1, root: amountsIn(`zwei ${noun}`)[0].root }));
    for (const item of [...amountsIn(to), ...single.filter(one => single.filter(other => sameRoot(other.root, one.root)).length === 1)]) {
      const known = amounts.filter(other => sameRoot(other.root, item.root));
      const lost = known.find(other => !retold(other));
      if (lost && known.every(other => other.count !== item.count)) messages.add(`Bitte die Anzahl prüfen: Im Ausgangstext steht „${lost.number} ${lost.noun}“, im Vorschlag „${item.number} ${item.noun}“.`);
    }
    // "Zwei davon waren nicht erreichbar" became "Drei davon …".
    const numberIn = line => (line.match(new RegExp(`(?<!\\p{L})(?:${counted.join('|')})(?!\\p{L})`, 'giu')) || []).map(word => word.toLowerCase());
    const numbered = lines => lines.map(line => [numberIn(line), line]).filter(([words]) => words.length === 1)
      .map(([words, line]) => [words, topicOf(line).filter(root => !counted.some(word => sameRoot(root, rootOf(word))))]);
    const numbersBefore = numbered(sources);
    for (const [now, left] of numbered(told)) for (const [was, right] of numbersBefore) {
      if (now[0] !== was[0] && left.length && left.length === right.length && left.every(root => right.some(item => sameRoot(root, item)))
        && !numberIn(to).includes(was[0]) && !amounts.some(item => item.number.toLowerCase() === was[0])) messages.add(`Bitte die Anzahl prüfen: Im Ausgangstext steht „${was[0]}“, im Vorschlag „${now[0]}“.`);
    }
    const part = /(?<!\p{L})(?:\p{L}+\s+(?:davon|von\s+ihnen)|einige|manche|teilweise|zum\s+Teil)(?!\p{L})/iu, whole = /(?<!\p{L})(?:alle[nr]?|sämtliche\p{L}*|jede[mnrs]?)(?!\p{L})/iu;
    if (part.test(from) && !whole.test(from) && !part.test(to) && told.some(line => whole.test(line) && sources.some(value => part.test(value) && (value.match(/\p{Ll}{5,}/gu) || []).some(word => says(line, rootOf(word)))))) messages.add(`Bitte die Anzahl prüfen: Im Ausgangstext ist nur ein Teil genannt: ${cite(before[sources.findIndex(line => part.test(line))])}`);
    if (dayIn(from).length === 1 && dayIn(to).some(label => !dayIn(from).includes(label))) messages.add(`Bitte den Zeitpunkt prüfen: Im Ausgangstext steht „${dayIn(from)[0]}“.`);
    for (const [, noun] of unquote(from).matchAll(/(?<!\p{L})[Vv]or\s+(?:(?:de[rmn]|einer|einem)\s+)?(\p{Lu}\p{L}{4,})/gu)) {
      const placed = (text, word) => new RegExp(`(?<!\\p{L})${word}\\s+(?:(?:de[rmn]|einer|einem)\\s+)?${noun}(?!\\p{L})`, 'iu').test(unquote(text));
      if (placed(to, 'nach') && !placed(to, 'vor') && !placed(from, 'nach')) messages.add(`Bitte die Reihenfolge prüfen: Im Ausgangstext steht „vor“, im Vorschlag „nach“ (${noun}).`);
    }
    // A person nobody mentioned: "und ihrem Bruder", "eine weitere Person".
    for (const [phrase] of unquote(to).matchAll(new RegExp(`(?<!\\p{L})(?:(?:ihr|sein|deren|dessen|ein)\\p{L}*\\s+(?:\\p{Ll}+\\s+)?${relatives}|${further})\\p{L}*`, 'giu'))) {
      const noun = phrase.split(' ').at(-1);
      const known = new RegExp(further, 'iu').test(phrase) ? new RegExp(`${further}|(?:zwei|drei|mehrere|beide)\\p{L}*\\s+(?:\\p{Ll}+\\s+)?(?:Person|Beteiligte|Zeug)`, 'iu').test(from) : says(from, rootOf(noun));
      if (/^\p{Lu}/u.test(noun) && !known) messages.add(`Bitte die Beteiligten prüfen: ${quote(phrase)} steht nicht im Ausgangstext.`);
    }
    // „dunkelgrün“ moved from "Lackierung" to "Schaden".
    const labels = labelsIn(from), alike = (left, right) => sameRoot(rootOf(left), rootOf(right));
    for (const { label, value } of labelsIn(to)) {
      const right = labels.filter(item => item.value === value), here = labels.filter(item => alike(item.label, label));
      if (right.length && here.length && !right.some(item => alike(item.label, label))) { messages.add(`Bitte die Angaben prüfen: ${quote(value)} steht im Ausgangstext bei „${right[0].label}“, im Vorschlag bei „${label}“.`); break; }
    }
    const holders = holdersIn(from).filter(name => !/^(?:ja|nein)$/iu.test(name));
    // The name of a person, a user name and a display name are three things.
    const roles = { 'der Name einer Person': '(?<!\\p{L})(?:heiß(?:t|en)|hieß|namens|Herrn?|Frau)\\s+(?:\\p{L}+\\s+){0,2}', 'ein Benutzername': '(?:[Bb]enutzer|[Nn]utzer|[Uu]ser)name\\p{L}*:?\\s+(?:\\p{Ll}+\\s+){0,2}', 'ein Anzeigename': '(?:[Aa]nzeige|[Pp]rofil)name\\p{L}*:?\\s+(?:\\p{Ll}+\\s+){0,2}' };
    for (const name of new Set([...holders, ...holdersIn(to)])) {
      const [was, now] = [from, to].map(text => Object.keys(roles).filter(role => new RegExp(`${roles[role]}„?${literal(name)}`, 'u').test(text)));
      if (was.length === 1 && now.length === 1 && was[0] !== now[0]) messages.add(`Bitte die Bezeichnung prüfen: ${quote(name)} ist im Ausgangstext ${was[0]}, im Vorschlag ${now[0]}.`);
    }
    // Who did what: a statement made only about one name moved to another one.
    // "Die Zeugin Petra Wald" may be told as "Petra Wald".
    const kept = [...new Set(holders.map(name => { const words = name.split(' '); return words.map((_, index) => words.slice(index).join(' ')).find((rest, index) => (!index || rest.includes(' ')) && to.includes(rest)); }).filter(Boolean))];
    if (kept.length > 1) {
      const parts = text => splitSentences(text).flatMap(coordinated).map(part => ({ names: kept.filter(name => part.includes(name)),
        roots: (kept.reduce((value, name) => value.replaceAll(name, ' '), part).match(/\p{L}[\p{L}-]{3,}/gu) || []).map(rootOf).filter(root => root.length > 3) }));
      const has = (roots, wanted) => wanted.some(root => roots.some(other => sameRoot(other, root))), all = parts(from);
      const only = new Map(kept.map(name => {
        const mine = item => item.names.length === 1 && item.names[0] === name;
        return [name, all.filter(mine).flatMap(item => item.roots).filter(root => !all.some(item => !mine(item) && has(item.roots, [root])))];
      }));
      const moved = parts(to).filter(item => item.names.length === 1 && !has(item.roots, only.get(item.names[0])))
        .flatMap(item => kept.filter(name => name !== item.names[0] && has(item.roots, only.get(name))).map(name => [name, item.names[0]]));
      let pair = moved.find(([left, right]) => moved.some(other => other[0] === right && other[1] === left));
      // "die Anzeige von Max Ast" although the report came from somebody else.
      if (!pair) for (const name of kept) for (const [, noun] of to.matchAll(new RegExp(`(\\p{Lu}[\\p{L}-]+)\\s+von\\s+(?:(?:Herrn?|Frau)\\s+)?„?${literal(name)}`, 'gu')))
        pair ||= kept.filter(other => other !== name && has([rootOf(noun)], only.get(other))).map(other => [other, name])[0];
      if (pair) messages.add(`Bitte prüfen, was über ${quote(pair[0])} und was über ${quote(pair[1])} gesagt wird. Die Angaben könnten vertauscht sein.`);
    }
    // One sentence of the source, one hint: the first names it most precisely.
    const cited = before.map(cite);
    const about = message => cited.findIndex(line => message.endsWith(line));
    return [...messages].filter((message, index, all) => about(message) < 0 || all.findIndex(other => about(other) === about(message)) === index);
  }
  // Role of an object in a described search, read from the words before it:
  // "Suche nach X", "ausgehend von X" start there, "führte zu X" ends there.
  function graphPathRole(sentence, entity) {
    const index = graphMentionIndex(sentence, entity);
    if (index < 0) return '';
    const lead = sentence.slice(0, index).replace(/(?<=\s)(?!Such|Recherch)\p{Lu}[\p{L}-]*\s*$/u, '')
      .replace(/(?<=^|\s)(?:de[rmns]|die|das|diese[mnrs]?|eine[mnrs]?)\s*$/iu, '').trimEnd();
    // "Recherche zu X" starts at X, "führte die Recherche zu X" ends there.
    const toward = /(?<!\p{L})(?:zu|zum|zur|auf)$/iu.test(lead);
    if (toward && pathVerb.test(unquote(lead))) return 'target';
    if (/(?:such|recherch|abfrag|prüf|auswert|analys|eingab)\p{L}*(?:\s+(?:nach|zu|zum|zur|mit|von|vom|über|bei|beim))?$/iu.test(lead)
      || /\bgesucht\s+(?:\p{L}+\s+){0,2}nach$/iu.test(lead) || /\b(?:begann|startete)\s+(?:mit|bei|beim)$/iu.test(lead)
      || /(?<!\p{L})(?:von|vom|über|durch|mithilfe|mittels|anhand)$/iu.test(lead)) return 'start';
    return toward ? 'target' : '';
  }
  const pathVerb = /(?<!\p{L})(?:(?:weiter|hin)?ge?führt|führ(?:t|te|ten|en)|erg(?:ab|aben|ibt)|brachten?|lieferten?|stie(?:ß|ßen)|(?:auf)?(?:gefunden|find(?:en|et|bar))|fand(?:en)?|ermittel\p{L}*|identifizier\p{L}*|fest(?:zu)?(?:ge)?stell\p{L}*|entdeck\p{L}*|erreich\p{L}*|ausgehend|ausging\p{L}*|gelangten?|geschlossen|schließen|schloss|zurückgeführt|in\s+Verbindung\s+(?:gebracht|bringen)|begann|folgte|verlief|verwies\p{L}*|ging(?:en)?|kam(?:en)?)(?!\p{L})/iu;
  // "das nicht zugelassene Fahrzeug" denies nothing about the search.
  const attributes = value => value.replace(/(?<=(?<!\p{L})(?:de[rmns]|die|das|eine?[mnrs]?)\s)nicht\s+\p{Ll}{4,}e[mnrs]?(?=[,\s])/giu, '');
  /** 'kept', 'reversed' or 'missing' for the documented step source -> target. */
  function graphPathState(sentences, source, target) {
    let state = 'missing';
    const passages = sentences.flatMap((sentence, index) => [{ passage: sentence, joined: false },
      ...(index ? [{ passage: `${sentences[index - 1]} ${sentence}`, joined: true }] : [])]);
    for (const { passage, joined } of passages) {
      if (!pathVerb.test(unquote(passage)) || /\b(?:könnten?|würden?)\b/iu.test(passage)) continue;
      const from = graphPathRole(passage, source), to = graphPathRole(passage, target);
      if (graphMentionIndex(passage, source) < 0 || graphMentionIndex(passage, target) < 0) continue;
      // Two untitled notes share one name: their direction cannot be read here.
      if (graphMentionIndex(passage, source) === graphMentionIndex(passage, target)) { if (!isReversed(passage)) state = 'kept'; continue; }
      // Two sentences form one step only if the first really opens a search.
      if (joined && from !== 'start') continue;
      if (from === 'target' || to === 'start') { if (!joined) return 'reversed'; continue; }
      if (isReversed(attributes(passage))) continue;
      // "ein Zusammenhang zwischen A und B wurde festgestellt" tells no search.
      // "B wurde im Zusammenhang mit A gefunden" does: B is the find.
      if (!from && !to && /\b(?:Zusammenhang|Verbindung|Verknüpfung|Bezug)\b(?!\s+mit\s+(?:der|dem|dieser|diesem)\b[^.!?]*(?:gefunden|ermittelt|identifiziert|entdeckt))/u.test(passage) && !/\b(?:Suche|Recherche)\b/u.test(passage)) continue;
      state = 'kept';
    }
    return state;
  }
  function graphContract(plan) {
    const entities = plan.sectionFacts || plan.facts;
    const relations = plan.sectionRelations || plan.relations;
    const byId = new Map(entities.map(entity => [entity.id, entity]));
    const facts = [];
    for (const edge of relations) {
      const participants = [edge.sourceId, edge.targetId];
      facts.push({id:edge.id, kind:'relation', participants, value:edge.type, origin:'documented-edge', approval:'explicit', edge});
      for (const feature of edge.features.filter(item => item.key !== 'other')) facts.push({
        id:edge.id + ':' + feature.key, kind:'feature', participants, value:feature.key, origin:'selected-feature', quote:false, negated:false, relationId:edge.id, approval:'explicit'
      });
      for (const value of edge.customFeatures) {
        const comparison = graphCustomComparison(value);
        const statement = comparison ? '' : graphCustomStatement(value);
        facts.push({id:edge.id + ':custom:' + value, kind:'customFeature', participants, value, origin:'analyst-input', quote:!comparison && !statement,
          comparison, ...(statement ? {statement, verbatim:true} : {}), relationId:edge.id, approval:'explicit'});
      }
      // "Was führte zu diesem Fund?": the analyst's sentence, word for word,
      // bound to this one pair (like a released note).
      if (edge.finding) facts.push({id:edge.id + ':finding', kind:'releasedNote', participants, value:edge.finding, origin:'analyst-input', quote:false, verbatim:true, relationId:edge.id, approval:'explicit'});
      if (['probable','definite'].includes(edge.evaluation) && (edge.features.some(f=>f.key!=='other') || edge.customFeatures.length)) facts.push({
        id:edge.id + ':evaluation', kind:'evaluation', participants, value:edge.evaluation, origin:edge.evaluationOrigin, relationId:edge.id, approval:'explicit', identityAllowed:edge.identityAllowed, accountHolderAllowed:edge.accountHolderAllowed
      });
    }
    for (const entity of entities.filter(entity => entity.id === plan.id)) {
      const description = entity.values.description;
      if (entity.kind === 'transactionReference' && cleanPart(description)) {
        facts.push({id:entity.id + ':description', kind:'verbatimFinding', origin:'structured-finding',
          participants:[entity.id], value:cleanPart(description), quote:false});
      } else if (description && /\bverlink\w*|\bverweist auf|\b(?:Link|Verweis) (?:zu|auf)\b/iu.test(description)) {
        const link = graphAccountLink(description, entities);
        facts.push({id:entity.id + ':description', kind:link ? 'accountLink' : 'verbatimFinding', origin:'structured-finding',
          participants:link ? [link.source.entityId,link.target.entityId].filter(Boolean) : [entity.id], value:description, quote:false, ...(link ? {link} : {})});
      }
      for (const note of entity.manualFacts || []) {
        const link = graphAccountLink(note.text, entities);
        // A released note is the analyst's own report sentence: kept word for
        // word inside the paragraph, without a "Recherchehinweis" frame.
        facts.push(link ? {...note, kind:'accountLink', origin:'released-note', participants:[link.source.entityId, link.target.entityId].filter(Boolean), value:note.text, quote:false, link}
          : {...note, participants:[entity.id], value:note.text, quote:false, verbatim:true});
      }
    }
    return {version:1, sectionId:plan.id, entities, relations, facts, byId};
  }
  function graphRuleDraft(plan, definiteSentences = null, linkAssessments = null) {
    const target = plan.targetObjects[0], contract = graphContract(plan);
    const {byId} = contract, parts = [], assessments = [];
    // Keep an explicit finding with its original research path. Otherwise lead
    // with the primary edge, without changing traversal or stored fingerprints.
    const relations = contract.relations.every(edge => edge.targetId === target.id && !edge.bridged && !(edge.type === 'derived' && !edge.primary && edge.finding))
      ? [...contract.relations].sort((a,b) => Number(b.primary) - Number(a.primary)) : contract.relations;
    const shortAccount = graphAccount(target) && ['Profil', 'Konto', 'Kanal'].includes(target.subjectNoun)
      && contract.entities.filter(entity => graphAccount(entity) && (entity.subjectNoun || 'Konto') === target.subjectNoun).length === 1;
    const shortWeb = target.kind === 'urlEntity' && contract.entities.filter(entity => entity.kind === 'urlEntity').length === 1;
    // A profile introduced by its display name need not repeat that same name
    // in a separate form-like sentence. Distinct usernames/display names stay.
    const displayName = target.values.displayName || target.values.profileName;
    const namedValues = displayName && graphObjectLabel(target).endsWith(quote(displayName)) ? [displayName] : [];
    let sharedEmail = false, usernamePath = false;
    const blockEnds = [];
    // Further documented paths to the same finding are told as separate
    // paths ("Ein weiterer dokumentierter Rechercheweg …"), never as one joint
    // approach. Plain ones (no feature, no grade) are told together in one
    // sentence that still names each starting point; a path with a feature or
    // grade keeps its own sentence and its own grade.
    // Only combine plain edges to the same finding. An assessment, feature
    // or observation belongs to its own edge and must keep its own sentence.
    const bundled = new Map();
    if (!plan.limitations.length) for (const type of ['linked', 'mentions']) {
      const group = relations.filter(edge => edge.targetId === target.id && edge.type === type
        && !edge.bridged && !edge.finding && !edge.features.length && !edge.customFeatures.length
        && (edge.evaluation === 'unresolved' || (edge.evaluation === 'existenceOnly' && !graphAccount(target)))
        && byId.get(edge.sourceId).kind !== 'caseRoot');
      if (group.length < 2) continue;
      const sources = group.map(edge => byId.get(edge.sourceId));
      if (type === 'mentions' && !sources.every(source => source.kind === 'document')) continue;
      if (new Set(sources.map(graphObjectLabel)).size !== sources.length) continue;
      for (const edge of group) bundled.set(edge, group);
    }
    const plainPaths = []; let plainAt = -1;
    for (const edge of relations) {
      const source = byId.get(edge.sourceId), destination = byId.get(edge.targetId);
      if (bundled.has(edge)) {
        const group = bundled.get(edge);
        if (edge === group[0]) {
          const mentions = edge.type === 'mentions';
          const names = group.map(item => graphPhrase(byId.get(item.sourceId), mentions ? 'dat' : 'nom'));
          parts.push(mentions ? `${upperFirst(joinNatural(names.map(name => name.replace(/^dem /u, 'im '))))} wird ${graphPhrase(destination)} genannt.`
            : `${upperFirst(joinNatural(names))} sind mit ${graphPhrase(destination, 'dat')} verknüpft.`);
        }
        continue;
      }
      const features = edge.features.filter(feature => feature.key !== 'other');
      const fromRoot = source.kind === 'caseRoot';
      // Only a documented match to the same address supplies this value for
      // both objects. Other e-mail addresses still belong to their own object.
      const emailMatch = edge.type === 'derived' && !plan.limitations.length && !edge.bridged
        && source.kind === 'email' && destination.id === target.id && graphAccount(target)
        && target.values.email && target.values.email === source.values.email
        && features.some(feature => feature.key === 'email');
      if (emailMatch) sharedEmail = true;
      const neutralName = !fromRoot && features.some(feature => feature.key === 'displayName')
        && !matchingDisplayNames(source, destination);
      const sameEmail = source.values.email && source.values.email === destination.values.email;
      const featureBasis = (key, dative = false) => {
        const comparison = comparisonReason(key, source, destination, dative);
        if (comparison) return comparison;
        if (key === 'displayName' && neutralName) return dative ? 'dem dokumentierten Anzeigenamen' : 'des dokumentierten Anzeigenamens';
        if (key === 'email' && sameEmail) return 'der übereinstimmenden E-Mail-Adresse';
        return dative ? graphFeatureDative(key) : graphFeatureReason(key);
      };
      const reasons = features.map(feature => {
        if (feature.key === 'displayName') {
          const a = source.values.displayName || source.values.profileName, b = destination.values.displayName || destination.values.profileName;
          if (a && a === b) { namedValues.push(a); return 'des übereinstimmenden Anzeigenamens ' + quote(a); }
        }
        // The case information has no second profile: one matching value.
        return fromRoot ? graphRootFeatureReason(feature.key) : featureBasis(feature.key);
      }).filter(Boolean);
      const custom = contract.facts.filter(fact => fact.kind === 'customFeature' && fact.relationId === edge.id);
      const inReason = edge.type === 'derived' && !plan.limitations.length;
      if (inReason) reasons.push(...custom.map(fact=>fact.comparison?.reason).filter(Boolean));
      const reason = reasons.length ? ' anhand ' + joinNatural(reasons) : '';
      const graded = (features.length || edge.customFeatures.length) && ['probable','definite'].includes(edge.evaluation);
      const inlineGrade = graded && edge.identityAllowed && ['assignedTo','belongsTo'].includes(edge.type);
      const relationSentence = graphRelationSentence(inlineGrade ? {...edge, grade:edge.evaluation === 'probable' ? 'mit hoher Wahrscheinlichkeit' : 'eindeutig'} : edge,
        source, destination, reason, plan.limitations.length > 0);
      // A second documented path to the same finding is told as such, each
      // with its own features and grade, instead of a repeated opening.
      const secondPath = edge.type === 'derived' && !fromRoot && !plan.limitations.length
        && relations.some(other => other !== edge && other.type === 'derived' && other.targetId === edge.targetId && relations.indexOf(other) < relations.indexOf(edge) && byId.get(other.sourceId)?.kind !== 'caseRoot');
      const linkBasis = !graded && !fromRoot && edge.type === 'linked' && features.length === 1
        && !custom.length && ['url', 'payment'].includes(features[0].key);
      // Lead with a shared value only for a direct, ungraded account path.
      // A selected comparison alone is not proof of literal equality.
      const simpleMatch = inReason && !graded && !edge.bridged && graphAccount(source) && graphAccount(destination)
        && features.length === 1 && !edge.customFeatures.length;
      const registration = registrationByEmail(edge, source, destination);
      usernamePath = relations.length === 1 && inReason && graded && !edge.bridged && !edge.finding
        && source.kind === 'usernameEntity' && (graphAccount(destination) || destination.kind === 'contentEntry')
        && features.length === 1 && features[0].key === 'username' && !edge.customFeatures.length
        && source.values.username && destination.values.username
        && source.values.username.toLowerCase() === destination.values.username.toLowerCase();
      if (registration) {
        parts.push(registration);
        sharedEmail = true;
      } else if (usernamePath) {
        parts.push(`Die Suche nach ${graphPhrase(source,'dat')} führte ${graphReference(destination,'to')}.`);
      } else if (linkBasis) {
        const known = destination.id === target.id && parts.some(part => part.includes(graphObjectLabel(destination)));
        const reference = known && shortAccount ? 'dem ' + target.subjectNoun
          : known && shortWeb ? 'der Webseite' : graphPhrase(destination, 'dat');
        parts.push(graphLinkBasisSentence(source, reference, features[0].key));
      } else if (secondPath) {
        const furtherPath = `ausgehend ${graphReference(source,'from')}${reason}`;
        if (!features.length && !edge.customFeatures.length && !graded && !edge.finding) {
          if (plainAt < 0) plainAt = parts.length;
          plainPaths.push(source);
          blockEnds.push({edge, end:parts.length});
          continue;
        }
        parts.push(`Ein weiterer dokumentierter Rechercheweg führte ${furtherPath} ebenfalls ${graphReference(destination,'to')}.`);
      } else if (simpleMatch && features[0].key === 'username' && source.values.username
        && source.values.username === destination.values.username) {
        parts.push(`Der übereinstimmende Benutzername führte ${graphReference(source,'from')} ${graphReference(destination,'to')}.`);
      } else if (simpleMatch && features[0].key === 'displayName' && matchingDisplayNames(source, destination)) {
        const name = source.values.displayName || source.values.profileName;
        parts.push(`${upperFirst(graphReference(source,'from'))} führte der übereinstimmende Anzeigename ${quote(name)} ${graphReference(destination,'to')}.`);
      } else if (inReason && !fromRoot && destination.kind === 'phone' && features.length === 1 && features[0].key === 'phone'
          && !comparisonReason('phone', source, destination) && destination.values.number && !custom.length) {
        parts.push(`Ausgehend ${graphReference(source,'from')} wurde die übereinstimmende ${graphObjectLabel(destination)} ermittelt.`);
      } else if (emailMatch && reasons.length === 1 && !custom.length) {
        parts.push(graded
          ? `Die Suche nach der übereinstimmenden ${graphObjectLabel(source)} führte ${graphReference(destination,'to')}.`
          : `Über die übereinstimmende ${graphObjectLabel(source)} wurde ${graphPhrase(destination)} ermittelt.`);
      } else parts.push(relationSentence);
      // The documented finding follows its own connection directly.
      const finding = contract.facts.find(fact => fact.kind === 'releasedNote' && fact.relationId === edge.id);
      if (finding) parts.push(sentence(finding.value));
      // Matching features and clear own comparisons form one sentence about
      // both endpoints instead of a separate "Der Abgleich ergab" form line.
      // Own comparisons read as the analyst's observation ("Beide weisen ein
      // identisches Impressum auf"). Standard features of a non-derived edge
      // become the basis of the assignment sentence below, not a form line.
      const looseFeatures = inReason || linkBasis || registration ? [] : features;
      const claims = !fromRoot ? [] : looseFeatures.map(feature => (graphFeatureLanguage[feature.key]?.claim || feature.label).replace(/^ein gemeinsamer/u,'einen gemeinsamen').replace(/^ein übereinstimmender/u,'einen übereinstimmenden'));
      for (const fact of custom) if (fact.comparison && (!inReason || !fact.comparison.reason)) claims.push(fact.comparison.phrase);
      if (claims.length) parts.push((fromRoot ? 'Der Abgleich ergab ' + joinNatural(claims) : 'Beide weisen ' + joinNatural(claims) + ' auf') + '.');
      for (const fact of custom) {
        if (fact.statement) parts.push(fact.statement);
        else if (!fact.comparison) parts.push('Als Vergleichshinweis wurde ' + quote(fact.value) + ' festgehalten.');
      }
      const basis = !fromRoot && looseFeatures.length ? looseFeatures.map(feature => featureBasis(feature.key)).filter(Boolean) : [];
      const datives = looseFeatures.map(feature => featureBasis(feature.key, true)).filter(Boolean);
      if ((!graded || inlineGrade) && !fromRoot && looseFeatures.length) parts.push((inlineGrade ? 'Die Zuordnung' : 'Die Verbindung') + ' beruht auf ' + joinNatural(datives) + '.');
      if (graded && !inlineGrade) {
        const probable = edge.evaluation === 'probable', grade = probable ? 'mit hoher Wahrscheinlichkeit' : 'eindeutig';
        let assessment;
        // Meaning of the grade depends on the pair: same holder for an
        // approved account pair, direct person assignment, agreement with the
        // case information, otherwise the documented connection itself.
        if (edge.accountHolderAllowed && datives.length && !fromRoot) parts.push('Die Verbindung beruht auf ' + joinNatural(datives) + '.');
        if (usernamePath) assessment = `Aufgrund der übereinstimmenden Benutzernamen besteht ${grade} ein Zusammenhang.`;
        else if (edge.accountHolderAllowed) assessment = 'Hinter ' + (relations.length === 1 ? 'beiden Konten' : graphPhrase(source,'dat') + ' und ' + graphPhrase(destination,'dat')) + ' steht ' + grade + ' dieselbe Person.';
        else if (edge.identityAllowed) {
          const [object, person] = source.kind === 'person' ? [destination, source] : [source, destination];
          assessment = (basis.length ? 'Anhand ' + joinNatural(basis) + ' ist ' + graphPhrase(object) : upperFirst(graphPhrase(object)) + ' ist') + ' ' + grade + ' ' + graphPhrase(person,'dat') + ' zuzuordnen.';
        } else if (source.kind === 'person' || destination.kind === 'person') {
          // Without a person approval "zuordnen" would read as an identity claim.
          const pair = relations.length > 1 ? ` zwischen ${graphPhrase(source, 'dat')} und ${graphPhrase(destination, 'dat')}` : '';
          assessment = `Der Zusammenhang${pair} ist${basis.length ? ' aufgrund ' + joinNatural(basis) : ''} ${grade} gegeben.`;
          if (pair) linkAssessments?.push(assessment);
        } else if (graphAccount(source) && graphAccount(destination)) {
          // Two accounts without an approved holder grade: "zuordnen" would read
          // as "same person". The grade concerns the documented link only.
          const pair = 'die Verknüpfung zwischen ' + graphShortPhrase(source, 'dat', contract) + ' und ' + graphShortPhrase(destination, 'dat', contract);
          // Not "belegt": that verb is the documented evidencedBy relation.
          const verdict = probable ? 'mit hoher Wahrscheinlichkeit gegeben' : 'eindeutig gegeben';
          assessment = basis.length ? 'Anhand ' + joinNatural(basis) + ' ist ' + pair + ' ' + verdict + '.' : upperFirst(pair) + ' ist damit ' + verdict + '.';
        } else {
          // The grade is part of the statement: "Die Webseite lässt sich damit
          // eindeutig dem Facebook-Profil zuordnen." No separate verdict line.
          // A grade between two things (not persons, not an account pair) names both
          // and says what it is: a connection ("Zusammenhang"), not an assignment.
          assessment = 'Zwischen ' + (fromRoot ? 'den Ausgangsinformationen' : graphShortPhrase(source, 'dat', contract)) + ' und ' + graphShortPhrase(destination, 'dat', contract)
            + ' besteht' + (basis.length ? ' aufgrund ' + joinNatural(basis) : probable ? '' : ' damit') + ' ' + grade + ' ein Zusammenhang.';
        }
        if (!probable && definiteSentences) definiteSentences.push(assessment);
        // A single approved account pair closes the paragraph after the
        // findings; every other grade stays directly next to its own pair.
        if (edge.accountHolderAllowed && relations.length === 1) assessments.push(assessment); else parts.push(assessment);
      }
      // "Nur Existenz" at an account: say what it proves and no more.
      if (edge.evaluation === 'existenceOnly' && edge.evaluationOrigin === 'edge' && !fromRoot && graphAccount(destination)) {
        parts.push(graphAccount(source) && graphAccount(destination) ? 'Belegt ist damit nur das Bestehen der Konten.' : 'Belegt ist damit nur das Bestehen des Kontos.');
      }
      blockEnds.push({edge, end:parts.length});
    }
    // The finding was reached through stations that are not in the report and
    // from which no reported path starts: said honestly, nothing named.
    if (plan.untoldOrigin) {
      const toldPath = relations.some(edge => edge.type === 'derived' && edge.targetId === target.id);
      const origin = toldPath ? 'Ein weiterer Rechercheweg verlief über Zwischenschritte.'
        : `${upperFirst(graphPhrase(target))} wurde über Zwischenschritte ermittelt.`;
      const after = blockEnds.find(block => block.edge.targetId === target.id && block.edge.type === 'derived');
      parts.splice(toldPath && after ? after.end : 0, 0, origin);
      for (const block of blockEnds) if (block.end >= (toldPath && after ? after.end : 0) && block !== after) block.end += 1;
      if (plainAt >= (toldPath && after ? after.end : 0)) plainAt += 1;
    }
    if (plainPaths.length) {
      const destination = byId.get(target.id);
      const paths = plainPaths.map(source => 'ausgehend ' + graphReference(source, 'from'));
      const second = plainPaths[0];
      const another = `Auch über ${graphPhrase(second, 'acc')} wurde ${graphPhrase(destination)} ermittelt.`;
      parts.splice(plainAt, 0, paths.length === 1 ? another
        : `Weitere dokumentierte Recherchewege führten ${paths.slice(0, -1).join(', ')} sowie ${paths.at(-1)} ebenfalls ${graphReference(destination,'to')}.`);
      for (const block of blockEnds) if (block.end > plainAt) block.end += 1;
    }
    // A source is named, never quoted: its description, note text or custom
    // fields belong to its own section (or stay internal if it is excluded).
    const introduced = (plan.untoldOrigin && graphAccount(target)) || relations.some(edge => edge.targetId === target.id);
    // Keep an explicit finding verbatim instead of repeating its address.
    if (target.kind === 'person' && target.values.email) {
      const addresses = contract.entities.filter(entity => entity.kind === 'email');
      sharedEmail = addresses.length === 1 && addresses[0].values.email === target.values.email
        && parts.some(part => part.includes(graphObjectLabel(addresses[0])));
    }
    if (graphAccount(target) && target.values.email && introduced) {
      const email = target.values.email;
      if ((graphObjectLabel(target).endsWith(quote(email)) && !target.values.username) || contract.facts.some(fact =>
        fact.kind === 'releasedNote' && !fact.relationId && fact.verbatim
        && fact.value.split(/[\s„“<>,;]+/u).includes(email))) sharedEmail = true;
    }
    const publishedEdge = relations.find(edge => edge.type === 'published' && edge.targetId === target.id && !edge.bridged);
    const publisher = publishedEdge && byId.get(publishedEdge.sourceId);
    const publishedBy = publisher && graphAccount(publisher) ? { platform: publisher.platform || publisher.values?.platform, username: publisher.values?.username } : null;
    const entityText = target.kind === "freeText" ? sentence(target.values.text || "")
      : generateEntity({...target, graphReport:true, graphIntroduced:introduced, graphUsernamePath:usernamePath, graphShortAccount:introduced && shortAccount, graphPublishedBy:publishedBy, graphNamedValues:namedValues, graphSharedEmail:sharedEmail, source:{}, relationBasis:[], customRelationBasis:[], additionalRelations:[], includeAssessment:false, attributionAllowed:false, manualText:""});
    // With several relations the finding follows its research path directly;
    // further observations (mentions, second sources) come afterwards.
    // Hidden intermediate steps come first; insert after the target's own path.
    const ownPath = blockEnds.findIndex(block => block.edge.targetId === target.id && block.edge.type === 'derived');
    if (entityText) {
      if (ownPath >= 0 && ownPath < blockEnds.length - 1 && !(target.kind === 'person' && plainPaths.length && relations.every(edge => edge.type === 'derived'))) parts.splice(blockEnds[ownPath].end, 0, entityText);
      else parts.push(entityText);
    }
    // Check the entire paragraph, not only the entity template: the username
    // or common display name may already have been introduced by the path.
    if (plan.limitations.includes('cycle') && relations.some(edge => edge.type === 'derived')) {
      parts.push('Die zeitliche Reihenfolge der Funde ist offen.');
    }
    const missingValues = graphRequiredValues(target).filter(item =>
      !(sharedEmail && item.key === 'email') && !parts.join(' ').includes(item.value));
    for (const item of missingValues) {
      if (item.key === 'url' && !graphAccount(target) && !['urlEntity', 'usernameEntity'].includes(target.kind)) {
        parts.push(`Die Angabe stammt aus der Quelle ${quote(item.value)}.`);
      } else parts.push('Als ' + graphValueNoun(target, item) + ' ist ' + quote(item.value) + ' angegeben.');
    }
    for (const fact of contract.facts.filter(fact => fact.kind === 'accountLink' || fact.kind === 'releasedNote')) {
      if (fact.kind === 'accountLink') {
        if (fact.origin !== 'structured-finding' && !contract.facts.some(other => other.origin === 'structured-finding' && other.link?.source.key === fact.link.source.key && other.link?.target.key === fact.link.target.key)) parts.push(graphLinkSentence(fact.link));
      }
      else if (fact.value.trim() && !fact.relationId) parts.push(sentence(fact.value));
    }
    parts.push(...assessments);
    // Two consecutive sentences about the same short subject ("Die Webseite …
    // Die Webseite …"): the second continues with a pronoun.
    // Released sentences stay word for word, and the noun must be followed by
    // a verb, not by a value ("Die Webseite www.… wurde …").
    const released = new Set(contract.facts.filter(fact => fact.verbatim).map(fact => sentence(fact.value)));
    for (let i = 1; i < parts.length; i++) {
      if (released.has(parts[i])) continue;
      const subject = /^(Die|Das|Der) ([\p{L}-]+) (?!„)(?=\p{Ll}+(?:\s|,|$))/u.exec(parts[i]);
      if (subject && parts[i - 1].startsWith(subject[0]) && graphShortNoun(target) === subject[2]) {
        parts[i] = {Die:'Sie', Das:'Es', Der:'Er'}[subject[1]] + ' ' + parts[i].slice(subject[0].length);
      }
    }
    return parts.join(" ");
  }

  // Visible editing hints for inputs that would otherwise silently vanish or
  // read badly. They never change case data, direction or the used report.
  function graphInputHints(plan, conflicts = []) {
    const contract = graphContract(plan), hints = [];
    const add = (code, level, message, edge) => hints.push({code, level, message, relationId:edge.id});
    const compact = value => String(value || '').toLocaleLowerCase('de-DE').replace(/^@/u, '').replace(/[^\p{L}\p{N}+]+/gu, '');
    const actionless = new Set(['email','phone','usernameEntity','alias','location','address','vehicle']);
    const evidenceLike = new Set(['evidence','document','media','sourceEntity','searchResult','contentEntry','dataBreach','urlEntity']);
    for (const edge of contract.relations.filter(item => item.targetId === plan.id)) {
      const source = contract.byId.get(edge.sourceId), target = contract.byId.get(edge.targetId);
      if (!source || !target) continue;
      const pair = graphObjectLabel(source) + ' → ' + graphObjectLabel(target);
      const features = edge.features.filter(feature => feature.key !== 'other');
      const grade = {definite:'Eindeutig', probable:'Sehr wahrscheinlich'}[edge.evaluation];
      for (const feature of features) if (comparisonReason(feature.key, source, target)) {
        const conflict = conflicts.find(item => item.relationId === edge.id && item.feature === feature.key);
        if (conflict) {
          add('COMPARISON_CONFLICT', 'warning', `${pair}: ${conflict.message}`, edge);
          continue;
        }
        add('DIFFERENT_VALUES', 'warning', `${pair}: Die ${graphFeatureLanguage[feature.key].noun} weichen voneinander ab. Bitte Merkmal und Bewertung prüfen.`, edge);
      }
      if (edge.accountHolderAllowed && !edge.customFeatures.length && features.length && features.every(f => ['displayName','location','organization','url'].includes(f.key))) {
        add('WEAK_HOLDER_BASIS', 'warning', `${pair}: Bitte prüfen, ob diese Merkmale für die Zuordnung zum selben Kontoinhaber ausreichen.`, edge);
      }
      if (grade && contract.relations.some(other => other.sourceId === edge.sourceId && other.targetId === edge.targetId
          && other.evaluation !== edge.evaluation && ['probable','definite'].includes(other.evaluation) && other.id < edge.id)) {
        add('CONFLICTING_GRADES', 'warning', `${pair}: Die Verbindungen sind unterschiedlich bewertet. Bitte die Bewertungen vergleichen.`, edge);
      }
      if (grade && edge.evaluationOrigin === 'edge' && !features.length && !edge.customFeatures.length) {
        add('GRADE_WITHOUT_FEATURE', 'warning', `${pair}: Die Bewertung „${grade}“ erscheint nicht im Bericht, weil kein konkretes Verknüpfungsmerkmal angegeben ist. Bitte ein Merkmal auswählen oder unter „Sonstige“ beschreiben.`, edge);
      } else if (edge.features.some(feature => feature.key === 'other') && !edge.customFeatures.length) {
        add('OTHER_WITHOUT_TEXT', 'info', `${pair}: „Sonstige übereinstimmende Merkmale“ ist ohne Beschreibung ausgewählt und erscheint deshalb nicht im Bericht.`, edge);
      }
      for (const fact of contract.facts.filter(item => item.kind === 'customFeature' && item.relationId === edge.id && item.quote)) {
        if (/\b(?:Person\w*|Inhaber\w*|Betreiber\w*|Eigentümer\w*|Identität\w*)\b/iu.test(fact.value)) add('CUSTOM_PERSON_CLAIM', 'warning', `${pair}: Das eigene Merkmal „${fact.value}“ enthält eine Personen- oder Inhaberaussage. Eine solche Zuordnung entsteht nur aus der Bewertung einer geeigneten Verbindung; bitte das beobachtete Merkmal beschreiben, etwa „Übereinstimmendes Profilbild“.`, edge);
        else add('CUSTOM_QUOTED', 'info', `${pair}: Das eigene Merkmal „${fact.value}“ wird wörtlich als Vergleichshinweis zitiert. Natürlicher wird es als Vergleich („Identisches …“, „Gleiche …“) oder als vollständiger Satz mit „Beide …“.`, edge);
      }
      if (source.kind === 'caseRoot' && compact(source.values.text)) {
        const keys = {username:['username'], displayName:['displayName','profileName'], email:['email'], phone:['number']};
        for (const feature of features) {
          const values = (keys[feature.key] || []).map(key => target.values[key]).filter(Boolean);
          if (values.length && !values.some(value => compact(source.values.text).includes(compact(value)))) {
            add('ROOT_VALUE_NOT_IN_INFO', 'info', `${pair}: Merkmal „${feature.label}“ – ${values.map(quote).join(' / ')} ist in der Informationsgrundlage nicht enthalten. Bitte prüfen, worauf sich die Übereinstimmung stützt.`, edge);
          }
        }
      }
      if ((source.kind === 'person' || target.kind === 'person') && ['assignedTo','belongsTo'].includes(edge.type) && !edge.identityAllowed) {
        if (!edge.primary) {
          add('PERSON_SECONDARY', 'info', `${pair}: Die Zusatzverbindung beschreibt einen Bezug zur Person. Nur die Hauptverbindung kann eine Zuordnung zur Person begründen.`, edge);
        } else add('PERSON_RELATION_UNGRADED', 'warning', `${pair}: Eine Zuordnung zur Person wird erst formuliert, wenn ein Verknüpfungsmerkmal und die Bewertung „Eindeutig“ oder „Sehr wahrscheinlich“ angegeben sind.`, edge);
      }
      const unusual = (['published','mentions','uses','communicatesWith','depicts'].includes(edge.type) && actionless.has(source.kind))
        || (edge.type === 'locatedAt' && !['location','address','organization'].includes(target.kind))
        || (edge.type === 'registeredWith' && !graphAccount(source) && source.kind !== 'domain' && graphAccount(target))
        || (edge.type === 'evidencedBy' && !evidenceLike.has(target.kind));
      // "veröffentlichte" says the account itself published a place, address or
      // person. A post that only gave the clue for the research is "führte zu".
      if (edge.type === 'published' && ['location','address','person'].includes(target.kind) && (graphAccount(source) || source.kind === 'contentEntry')) {
        hints.push({code:'TYPE_CLAIMS_MORE', level:'warning', relationId:edge.id, suggestedType:'derived', message:`${pair}: „veröffentlichte“ bedeutet, dass ${graphPhrase(source)} ${graphPhrase(target,'acc')} selbst veröffentlicht hat. Lieferte ein Beitrag nur den Anhaltspunkt für die weitere Recherche, passt „Ergab sich aus / führte zu“ besser. Den Beziehungstyp änderst du an der Verbindung.`});
      }
      else if (unusual && source.kind !== 'caseRoot') add('DIRECTION_UNUSUAL', 'warning', `Die Beziehung wird im Bericht so formuliert: „${graphRelationSentence(edge, source, target, '', false)}“ Bitte Richtung oder Beziehungstyp prüfen.`, edge);
    }
    // Two objects with the same designation ("die Notiz", "die Webseite")
    // cannot be told apart in prose; the paragraph needs distinct titles.
    const labels = contract.entities.filter(entity => entity.kind !== 'caseRoot').map(entity => graphObjectLabel(entity));
    const duplicates = [...new Set(labels.filter((label, index) => labels.indexOf(label) !== index))];
    if (duplicates.length) hints.push({code:'AMBIGUOUS_LABELS', level:'warning', relationId:'', message:`Mehrere beteiligte Objekte heißen im Bericht gleich (${duplicates.join(', ')}). Bitte Titel oder Kennungen ergänzen, damit Beziehungen und Bewertungen eindeutig zugeordnet werden können.`});
    if (plan.internalSources?.length) hints.push({code:'INTERNAL_SOURCE', level:'info', relationId:'', message:'Dieser Fund wurde aus einer internen, nicht im Bericht ausgegebenen Notiz hergeleitet. Der Bericht nennt diese Notiz nicht; den Ausgangspunkt bei Bedarf als eigene Aussage ergänzen oder die Notiz in den Bericht aufnehmen.'});
    for (const item of plan.canvasOnly || []) {
      hints.push({code:'canvasOnly', level:'info', relationId:item.relationId,
        message:`Die Verbindung von ${graphObjectLabel(item.source)} zu diesem Fund ist nur im Canvas und erscheint nicht im Bericht. Falls sie eine weitere Quelle ist: im Verbindungseditor „Zusammenhang im Bericht berücksichtigen“ wählen.`});
    }
    return hints;
  }

  // Editorial checks are deliberately separate from the factual contract.
  // Do not rewrite model output here or relax a factual failure for good style.
  function reviewGraphProse(text, plan, sourceText = graphRuleDraft(plan)) {
    const contract = graphContract(plan), errors = [];
    const maskQuotes = value => contract.facts.filter(fact => fact.quote || fact.verbatim).reduce(
      (result, fact) => result.split(fact.quote ? quote(fact.value) : verbatimCore(fact.value)).join('„Recherchehinweis“'), String(value));
    const candidate = maskQuotes(text), source = maskQuotes(sourceText);
    const sentences = value => splitSentences(value).map(part => part.trim()).filter(Boolean);
    const count = (value, token) => value.split(token).length - 1;
    for (const sentence of new Set(sentences(candidate))) {
      if (sentence.length > 35 && count(candidate, sentence) > Math.max(1, count(source, sentence))) {
        errors.push('Ein vollständiger Satz wird wiederholt. Führe seine Aussage nur einmal aus.'); break;
      }
    }
    // Only exact identifiers/addresses, never repeated human names or common
    // short values. Repetition already required by the source remains allowed.
    const identifiers = contract.entities.flatMap(entity => [...graphRequiredValues(entity), ...(entity.fields || [])])
      .filter(item => /(?:\bID\b|Kennung|URL|Adresse|Rufnummer)/iu.test(item.label) && typeof item.value === 'string' && item.value.length >= 5);
    if (identifiers.some(item => count(candidate, item.value) > Math.max(1, count(source, item.value)))) {
      errors.push('Eine Kennung oder Adresse wird zusätzlich wiederholt. Nenne sie einmal beim richtigen Fund; erhalte alle übrigen Angaben.');
    }
    if (contract.entities.some(entity => {
      const label = graphObjectLabel(entity);
      return label.includes('„') && count(candidate, label) > Math.max(2, count(source, label));
    })) errors.push('Ein bereits vorgestellter Fund wird mehrfach vollständig benannt. Verbinde die Aussagen und nutze eindeutige Rückbezüge, ohne Paarzuordnungen zu verändern.');
    // Any documented value (username, alias, place, name) quoted a third time
    // restates the same finding. Repetition required by the source stays.
    const quotedValues = [...new Set(contract.entities.flatMap(entity => [graphReferenceValue(entity), ...graphRequiredValues(entity).map(item => item.value)])
      .filter(value => typeof value === 'string' && value && !value.includes('„')))];
    if (quotedValues.some(value => count(candidate, quote(value)) > Math.max(2, count(source, quote(value))))) {
      errors.push('Eine Angabe wird mehr als zweimal genannt. Stelle jeden Fund einmal vor und verbinde weitere Aussagen mit eindeutigen Rückbezügen.');
    }
    const form = /Zwischen [^.!?]+ ist die Beziehung [^.!?]+ dokumentiert|Die Beziehung zwischen den genannten (?:Objekten|Konten) ist (?:dokumentiert|abgeleitet)/iu;
    if (form.test(candidate) && !form.test(source)) errors.push('Beschreibe die konkrete Handlung mit ihrem Verb und ihrer Richtung statt die Dokumentation einer Beziehung.');
    return {ok: errors.length === 0, errors};
  }

  // Bounded linguistic contract, deliberately not a general semantic oracle.
  // Known features permit controlled variants; free assertions remain quoted.
  // A name (display name, username, person name or any bare proper name) as
  // owner or user of a finding is a person identity claim. It is allowed only
  // through an explicitly graded person relation, never via a display name.
  function nameIdentityClaims(text, names = []) {
    const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const known = [...new Set(names.filter(value => typeof value === 'string' && value.trim().length >= 3).map(value => value.trim()))];
    const name = `(?:${known.length ? `„?(?:${known.map(escape).join('|')})“?|` : ''}(?!(?:Der|Die|Das|Dem|Den|Des|Ein|Eine|Einer|Einem|Diese\\p{L}*|Beide\\p{L}*|Auch|Damit|Daher|Anhand|Hinter|Für|Über)\\b)\\p{Lu}\\p{Ll}+(?:\\s+\\p{Lu}\\p{Ll}+)+)`;
    const objects = '(?:Konten|Konto|Profil\\p{L}*|Kan(?:al|äle)|Accounts?|Webseite|E-Mail-Adresse|Rufnummer)';
    // Object mentions ("Facebook-Profil „Max Probe“", "Anzeigename „Max Probe“") name an object, not an owner.
    const bare = String(text || '').replace(/([\p{L}-]*(?:Profil|Konto|Kanal|Webseite|Person|Anzeigenam|Benutzernam|Profilnam|Nam|Adresse|Rufnummer|ID|Kennung|Alias|Organisation)\p{L}*)\s+„[^“]*“/gu, '$1 §');
    const patterns = [
      new RegExp(`\\bgehör(?:t|en)\\s+(?:(?:eindeutig|zweifelsfrei|mit hoher Wahrscheinlichkeit|sehr wahrscheinlich|wahrscheinlich|vermutlich|damit|daher|somit|also|beide|jeweils|ebenfalls|auch)\\s+)*${name}`, 'u'),
      /\b(?:Inhaber|Betreiber|Eigentümer|Nutzer)\p{L}*\b[^.!?]{0,40}\b(?:heißt|heißen|namens|lautet|lauten)\b/u,
      /\bName\p{L}*\s+(?:des|der)\s+(?:Inhaber|Betreiber|Nutzer|Eigentümer)/u,
      new RegExp(`\\b(?:von|durch)\\s+${name}\\s+(?:\\p{L}+\\s+){0,2}(?:genutzt|verwendet|benutzt|betrieben|geführt|angelegt|erstellt|besessen)\\b`, 'u'),
      new RegExp(`(?:^|[^\\p{L}„])${name}\\s+(?:\\p{L}+\\s+)?(?:nutzt|benutzt|verwendet|betreibt|führt|besitzt)\\b[^.!?]*\\b${objects}`, 'u'),
      new RegExp(`\\b${objects}\\s+von\\s+${name}`, 'u'),
      new RegExp(`^(?:Er|Sie)\\s+(?:verwendet|nutzt|benutzt|betreibt|besitzt)\\b[^.!?]*\\b${objects}`, 'u'),
    ];
    return splitSentences(bare).map(value => value.trim()).filter(sentence => patterns.some(pattern => pattern.test(sentence)));
  }
  function reviewGraphContract(input, plan) {
    const contract = graphContract(plan), errors = [], findings = [], conflicts = [];
    // Unambiguous short references are checked like their qualified label, so
    // natural back-references pass and misplaced values are still attributed.
    const text = graphResolveShortReferences(input, contract);
    let originalSentences, knownValues;
    const fail = (fact, code, message, span = '') => { errors.push(message); findings.push({factId:fact.id, code, participants:fact.participants, span, message}); };
    const sentences = splitSentences(text);
    const pathSentences = graphPathSentences(sentences);
    const reference = graphReferenceValue;
    // A platform name ("zwischen Facebook und X") names an account when that
    // platform occurs only once in this paragraph.
    const platformOnce = entity => entity?.platform && contract.entities.filter(other => other.platform === entity.platform).length === 1;
    const mentions = (sentence, id) => {
      const entity = contract.byId.get(id), ref = reference(entity);
      return (ref && sentence.includes(ref)) || (platformOnce(entity) && new RegExp(`(?:^|[^\\p{L}-])${entity.platform.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?![\\p{L}])`, 'u').test(sentence));
    };
    const scopedSentence = (sentence, fact) => {
      const refs = fact.participants.map(id=>reference(contract.byId.get(id))).filter(Boolean);
      if (refs.every(ref=>sentence.includes(ref)) || fact.participants.every(id => mentions(sentence, id))) return true;
      // With a single documented pair there is nothing else the sentence could refer to.
      if (contract.relations.length === 1 && fact.participants.every(id => contract.relations[0].sourceId === id || contract.relations[0].targetId === id)) {
        // … unless it names another object ("einem anderen Konto").
        if (/\b(?:ander|weiter|dritt|fremd)\p{L}*\s+(?:\p{L}+-)?(?:Profil|Konto|Kanal|Webseite|Person|Account)/iu.test(sentence)) return false;
        const plural = /\b(?:beide[nrs]?|diese[rn]?|der|den|die)\s+(?:Profile[n]?|Konten|Accounts|Kanäle)\b/iu.test(sentence);
        const noObject = !/(?:^|[^\p{L}-])(?:\p{L}+-)?(?:Profil|Profile|Profilen|Konto|Konten|Kanal|Webseite|Person|Account)(?![\p{L}])/u.test(sentence);
        if (plural || noObject || fact.participants.some(id => mentions(sentence, id))) return true;
      }
      if (pathSentences.some(path=>path.includes(sentence) && refs.every(ref=>path.includes(ref)))) return true;
      // "Zu demselben Konto führte …" takes up the object of the sentence before.
      const earlier = sentences[sentences.indexOf(sentence) - 1] || '';
      if (/\b(?:dasselbe|demselben|diese[ms])\s+(?:\p{L}+-)?(?:Profil|Konto|Account|Kanal)/iu.test(sentence)
        && fact.participants.some(id => mentions(sentence, id)) && fact.participants.every(id => mentions(sentence, id) || mentions(earlier, id))) return true;
      if (!/beide|Abgleich|Bezug|Beziehung|Verbindung|Verknüpfung|Zuordnung|Zusammenhang|Übereinstimmung|Hinter/iu.test(sentence)) return false;
      for (let index=0;index<sentences.length;index++) {
        if (sentences[index] !== sentence) continue;
        for (let i=index-1;i>=0;i--) {
          const mentioned = contract.relations.filter(edge => [edge.sourceId,edge.targetId].every(id=>{
            const entity=contract.byId.get(id), ref=reference(entity);
            return ref ? sentences[i].includes(ref) : /Ausgangsinformationen|Informationsgrundlage/iu.test(sentences[i]);
          }));
          if (mentioned.length) {
            const specific = mentioned.length > 1 ? mentioned.filter(edge => edge.type === 'derived'
              ? /führte|führten|ergab|ausgehend/iu.test(sentences[i]) : graphRelationSupported(sentences[i],edge,contract.byId)) : mentioned;
            if (specific.length === 1 && specific[0].id === fact.relationId) return true;
            break;
          }
        }
      }
      return false;
    };
    for (const fact of contract.facts) {
      const refs = fact.participants.map(id=>reference(contract.byId.get(id))).filter(Boolean);
      if (refs.some(value=>!text.includes(value))) fail(fact,'ENDPOINT_MISSING','Bitte die genannten Funde prüfen: Eine Seite der Verbindung fehlt oder ist anders geschrieben.');
      if (fact.kind === 'relation') {
        const source = reference(contract.byId.get(fact.edge.sourceId)), target = reference(contract.byId.get(fact.edge.targetId));
        if (fact.value === 'derived' && !plan.limitations.length && contract.byId.get(fact.edge.sourceId).kind === 'caseRoot') {
          // "Das Profil wurde identifiziert" keeps the step once the text names its basis.
          if (!/(?:Ausgangsinformationen|Informationsgrundlage)/iu.test(text)
            || !sentences.some(sentence => sentence.includes(target) && pathVerb.test(unquote(sentence)) && !isReversed(sentence))) {
            fail(fact,'ROOT_PATH_MISSING','Der Weg von den Ausgangsinformationen zum Fund ist im Vorschlag nicht mehr erkennbar.');
          }
        }
        if (fact.value === 'derived' && !plan.limitations.length && source && target && fact.edge.sourceId !== fact.edge.targetId) {
          const from = contract.byId.get(fact.edge.sourceId), to = contract.byId.get(fact.edge.targetId), state = graphPathState(sentences, from, to);
          if (state !== 'kept') fail(fact, 'PATH_DIRECTION', state === 'reversed'
            ? `Bitte die Richtung des Recherchewegs prüfen. Dokumentiert ist: von ${graphObjectLabel(from)} zu ${graphObjectLabel(to)}.`
            : `Der Rechercheweg von ${graphObjectLabel(from)} zu ${graphObjectLabel(to)} ist im Vorschlag nicht mehr erkennbar.`);
        }
        if (fact.value !== 'derived' && !sentences.some(sentence => graphRelationSupported(sentence, fact.edge, contract.byId))) fail(fact,'RELATION_MEANING','Bitte die Beziehung prüfen: Art oder Richtung könnten sich verändert haben.');
      } else if (fact.kind === 'feature') {
        const language = graphFeatureLanguage[fact.value];
        if (!language) { fail(fact,'UNKNOWN_FEATURE','Dieses Merkmal lässt sich nicht automatisch vergleichen. Bitte selbst prüfen.'); continue; }
        // A quoted value ("muster.zahlung@…") is data, not a mention of the payment.
        const related = contract.relations.find(edge => edge.id === fact.relationId);
        const first = contract.byId.get(related.sourceId), second = contract.byId.get(related.targetId);
        const comparisons = [false,true].map(dative => comparisonReason(fact.value, first, second, dative)).filter(Boolean);
        // "Profilbilder und Kennungen stimmen überein": the noun and the match in
        // one sentence are enough unless the noun itself is said to differ.
        const noun = { profileImage: 'Profil(?:bild|foto)\\p{L}*', username: '(?:Benutzer|Nutzer)name\\p{L}*', displayName: 'Anzeigename\\p{L}*', email: '(?:E-Mail-Adresse|Mailadresse)\\p{L}*',
          phone: '(?:Ruf|Telefon|Handy|Mobil)nummer\\p{L}*', identifier: 'Kennung\\p{L}*' }[fact.value];
        const looseFeature = noun && !comparisonReason(fact.value, contract.byId.get(contract.relations.find(edge => edge.id === fact.relationId).sourceId), contract.byId.get(contract.relations.find(edge => edge.id === fact.relationId).targetId))
          ? sentence => new RegExp(`(?<![\\p{L}-])${noun}(?!\\s*„)`, 'iu').test(sentence)
            && /(?:übereinstimm|überein(?!\p{L})|identisch|gleich(?!zeitig|falls|wohl)|verknüpf)/iu.test(unquote(sentence))
            && !new RegExp(`(?:abweichend|unterschiedlich|verschieden|weder)\\p{L}*\\s+(?:\\p{L}+\\s+){0,2}${noun}|\\bnoch\\s+(?:\\p{L}+\\s+)?${noun}`, 'iu').test(sentence)
          : () => false;
        const matches = sentences.filter(sentence => looseFeature(sentence) || language.match.test(fact.value === 'payment' ? sentence.replace(/„[^“]*“/gu,'') : sentence)
          || (fact.value === 'email' && sentence && sentence === registrationByEmail(related, first, second))
          || comparisons.some(value => sentence.includes(value))
          || (fact.value === 'displayName' && /dokumentierten Anzeigenamens?\b/u.test(sentence)));
        // A neutral comparison elsewhere does not justify a separate assertion of equality.
        // Keep this advisory, independent of the contract errors that can block a proposal.
        if (comparisons.length) {
          const claim = sentences.find(line => {
            const prose = line.replace(/„[^“]*“|«[^»]*»|"[^"]*"|“[^”]*”/gu, '')
              .replace(/\b(?:Ab|Ver)gleichs?\b/giu, '');
            const equality = fact.value === 'email' ? emailEquality : language.match;
            if (!equality.test(prose) && !comparisonClaims[fact.value]?.test(prose)) return false;
            if (/\b(?:nicht|kein\p{L}*|weder|ungleich\p{L}*|unterschiedlich\p{L}*|abweichend\p{L}*)\b/iu.test(prose)) return false;
            if (/^\s*Alle (?:drei|3) (?:Profile|Konten|Accounts)\b/iu.test(prose)) {
              const ids = new Set(contract.relations.flatMap(edge => [edge.sourceId, edge.targetId]));
              return ids.size === 3 && [...ids].every(id => graphAccount(contract.byId.get(id)));
            }
            if (contract.relations.length > 1 && !fact.participants.every(id => mentions(line, id))) return false;
            return scopedSentence(line, fact);
          });
          if (claim) {
            // Quote the actual text, never an expanded reference added by the checker.
            originalSentences ??= splitSentences(input);
            const span = originalSentences.length === sentences.length ? originalSentences[sentences.indexOf(claim)] : '';
            const message = `Die ${language.noun} weichen voneinander ab. Der Absatz nennt möglicherweise eine Übereinstimmung.`;
            conflicts.push({ relationId: related.id, feature: fact.value, span,
              message: span ? `${message} Bitte prüfe diesen Satz: „${span}“` : message });
          }
        }
        if (comparisons.length && !matches.some(line => comparisons.some(value => line.includes(value)) && scopedSentence(line, fact))) {
          fail(fact,'COMPARISON_CHANGED','Bitte die Übereinstimmung prüfen: Die dokumentierten Angaben weichen voneinander ab.');
        }
        if (!matches.length) fail(fact,'FEATURE_MISSING',`Das dokumentierte Merkmal „${language.noun}“ ist im Vorschlag nicht mehr als Übereinstimmung erkennbar.`);
        if (fact.value === 'url' && matches.some(sentence => !/identisch\w*\s+oder\s+verknüpft|verknüpft\w*\s+oder\s+identisch/iu.test(sentence))) {
          fail(fact,'URL_ALTERNATIVE_LOST','Bitte die Angabe zu den URLs prüfen: Dokumentiert ist „identische oder verknüpfte URLs“, nicht nur eines davon.');
        }
        if (!comparisons.length && matches.some(sentence=>/\b(?:nicht|kein\p{L}*)\b/iu.test(plainWording(sentence)))) fail(fact,'FEATURE_NEGATED',`Die dokumentierte Übereinstimmung „${language.noun}“ könnte im Vorschlag verneint sein.`,matches.join(' '));
        const scoped = matches.some(sentence => scopedSentence(sentence, fact));
        if (matches.length && !scoped) fail(fact,'FEATURE_ENDPOINTS','Bitte prüfen, zwischen welchen Funden die Übereinstimmung besteht.');
      } else if (fact.kind === 'customFeature' && fact.comparison) {
        const matches = sentences.filter(sentence=>graphComparisonMatches(sentence, fact.comparison));
        if (!matches.some(sentence=>scopedSentence(sentence,fact))) fail(fact,'CUSTOM_COMPARISON_MISSING','Bitte die eigene Übereinstimmung prüfen: Sie fehlt oder bezieht sich auf andere Funde.');
        if (matches.some(sentence=>/\b(?:nicht|kein\w*|abweichend\w*|unterschiedlich\w*)\b/iu.test(sentence))) fail(fact,'CUSTOM_COMPARISON_NEGATED','Bitte die eigene Übereinstimmung prüfen: Sie könnte verneint oder verändert sein.');
      } else if (fact.verbatim) {
        // Released notes and complete "Beide …" statements: word for word.
        if (!text.includes(verbatimCore(fact.value))) fail(fact,'VERBATIM_CHANGED',`Die freigegebene Aussage muss wortgleich als Satz erhalten bleiben: ${sentence(fact.value)}`);
      } else if (['customFeature','releasedNote'].includes(fact.kind)) {
        if (!text.includes(quote(fact.value))) fail(fact,'CUSTOM_CHANGED','Bitte die eigene Angabe prüfen: Sie wurde verändert oder nicht als Zitat übernommen.');
        else if (!sentences.some(sentence => sentence.includes(quote(fact.value)) && /Hinweis|Angabe|festgehalten|notiert|dokumentiert|Bearbeiter/iu.test(sentence))) fail(fact,'CUSTOM_ORIGIN','Die eigene Angabe muss als Recherchehinweis erkennbar bleiben.');
      } else if (fact.kind === 'verbatimFinding' && !text.includes(fact.value)) fail(fact,'FINDING_CHANGED','Die dokumentierte Feststellung muss wortgleich erhalten bleiben.');
      else if (fact.kind === 'evaluation') {
        const marker = fact.value === 'definite' ? /eindeutig|kein\p{L}*\s+Zweifel|zweifelsfrei|außer\s+(?:\p{L}+\s+)?Zweifel/iu : /hohe[rn]? Wahrscheinlichkeit|sehr wahrscheinlich/iu;
        const link = /Bewert|bewertet|Bearbeiter|eingeschätzt|Übereinstimmung|zutreffend|zusammenh|h[äi]ng|verknüpf|verb(?:ind|und)|\bbezug|beziehung|zuordn|zugeordnet|zuzurechnen|zugerechnet|gehör/iu;
        // An assessment names both sides and no object the case does not contain.
        knownValues ??= JSON.stringify([plan, contract.entities]).toLocaleLowerCase('de-DE');
        const foreign = sentence => [...sentence.matchAll(/„([^„“”"]{2,})[“”"]/gu)].some(match => !knownValues.includes(match[1].toLocaleLowerCase('de-DE')));
        const incomplete = /^\s*(?:Diese[rs]?|Er|Sie|Es)\s+(?:ist|sind|war|waren|wurde|wurden)\s[^„]*\b(?:zuzuordnen|zugeordnet)\s*[.!]?\s*$/iu;
        const graded = sentences.filter(sentence => marker.test(sentence)
          || (fact.value === 'definite' && fact.accountHolderAllowed && /(?:gehören|zugeordnet|zuzuordnen)[^.!?]*derselben Person|derselben Person[^.!?]*(?:gehören|zugeordnet|zuzuordnen)/iu.test(sentence) && !/wahrscheinlich/iu.test(sentence)));
        const scopes = graded.filter(sentence => !incomplete.test(sentence) && !foreign(sentence)
          && (link.test(unquote(sentence)) || (fact.accountHolderAllowed && /(?:derselben|dieselbe) Person/iu.test(sentence)) || (fact.value === 'definite' && /kein\p{L}*\s+Zweifel/iu.test(sentence)))
          && (refs.every(value=>sentence.toLocaleLowerCase('de-DE').includes(value.toLocaleLowerCase('de-DE')))
            || scopedSentence(sentence,fact)
            || (contract.relations.length===1 && /\bbeide[nr]?\b|\b(?:dies|damit|diese[rs]?)\b/iu.test(sentence) && refs.every(value=>text.includes(value)))
            // One pair only: a sentence without any name speaks of this link.
            || (contract.relations.length===1 && !/„/u.test(sentence) && /\b(?:Verknüpfung|Verbindung|Zuordnung|Zusammenhang)\b/u.test(sentence) && refs.every(value=>text.includes(value)))
            // One pair only: "… lässt sich ihm … zuordnen" names one endpoint, the pronoun the other.
            || (contract.relations.length===1 && refs.some(value=>sentence.includes(value)) && /\b(?:ihm|ihr|ihnen|diesem|dieser)\b/iu.test(sentence) && refs.every(value=>text.includes(value)))));
        // The clause that carries the assessment, and "Diese steht außer Zweifel." right after it.
        const shifted = sentence => {
          const clause = plainWording(sentence).replace(/(zwischen\s[^,;]*?)\s+und\s+/iu, '$1 / ').split(/[,;:]\s*|\s+(?:und|aber|jedoch|sondern|während|wobei)\s+(?=(?:de[rmns]|die|das|es|ein\p{L}*|weitere|nicht|kein\p{L}*)\s)/u)
            .filter(part => marker.test(part) || /zusammenhang|verbindung|verknüpf/iu.test(part));
          const next = plainWording(sentences[sentences.indexOf(sentence) + 1] || '');
          // The pronoun may already stand resolved as the object just named.
          const follows = /^\s*(?:Diese[rs]?|Dies|Er|Sie|Es)\s+(?:ist|steht|gilt|wäre|erscheint|bleibt)(?!\p{L})/u.test(next)
            || /^\s*(?:Der|Die|Das)\s+[\p{L}-]+\s+„“\s+(?:ist|steht|gilt|wäre|erscheint|bleibt)\s+(?:[\p{L}-]+\s*){1,3}[.!]?\s*$/u.test(next);
          const ownNext = (contract.byId.get(plan.id)?.ownFields || []).some(field => namesProperty(wordStems(next), wordStems(field.key)));
          const about = [...clause, ...plainWording(sentence).split(/,\s*/u).slice(1).filter(part => /^(?:die|der|das|welche[rs]?|wobei|ist|gilt|bleibt|aber|jedoch|allerdings|wenn)\s/u.test(part)), ...(follows && !ownNext ? [next] : [])];
          // "…, der noch nicht geprüft ist" limits the statement it belongs to.
          const limited = /(?:zusammenhang|verbindung|verknüpfung|bezug),\s*(?:die|der|das|welche[rs]?)\s[^,;]*/iu.exec(plainWording(sentence))?.[0];
          return clause.some(part => wording.reversed.test(part) || wording.open.test(part)) || (limited && wording.reversed.test(limited)) || about.some(part => wording.stronger.test(part) || wording.weaker.test(part));
        };
        const changed = scopes.find(shifted);
        const documentedGrade = `${fact.value === 'definite' ? '„eindeutig“' : '„mit hoher Wahrscheinlichkeit“'} für ${joinNatural(fact.participants.map(id => graphObjectLabel(contract.byId.get(id)))) || 'diese Verbindung'}`;
        if (!scopes.length) fail(fact,'EVALUATION_SCOPE',`Bitte die Bewertung prüfen. Dokumentiert ist ${documentedGrade}.`);
        else if (changed) fail(fact,'EVALUATION_CHANGED',`Die Bewertung könnte sich verändert haben. Dokumentiert ist ${documentedGrade}.`,changed);
        // With several connections, a grade must not move to an ungraded one.
        if (contract.relations.length > 1) {
          const same = new Set(contract.facts.filter(other => other.kind === 'evaluation' && other.value === fact.value).flatMap(other => other.participants));
          const moved = graded.find(sentence => contract.entities.some(entity => entity.kind !== 'caseRoot' && !same.has(entity.id) && mentions(sentence, entity.id)
              // An equal name on a graded object is that object, not another one.
              && (sentence.includes(graphObjectLabel(entity)) || ![...same].some(id => reference(contract.byId.get(id)) === reference(entity))))
            && !(pathVerb.test(unquote(sentence)) && refs.every(value => sentence.includes(value))));
          if (moved) fail(fact,'EVALUATION_MOVED',`Bitte prüfen, auf welche Verbindung sich die Bewertung bezieht. Dokumentiert ist ${documentedGrade}.`,moved);
        }
      }
    }
    for (const entity of contract.entities.filter(entity=>entity.id===plan.id)) {
      for (const {key,value} of graphRequiredValues(entity)) {
        if (!text.includes(value)) {
          fail({id:entity.id+':'+key,participants:[entity.id]},'VALUE_MISSING',`Konkrete Angabe fehlt: ${value}`);
        }
      }
      // An own field may hold a short word ("ja"): it must stand on its own.
      for (const field of entity.ownFields || []) {
        const value = cleanPart(field.value);
        const issue = ownFieldIssue(text, field, entity, contract.entities.filter(other => other.id !== entity.id && other.kind !== 'caseRoot'));
        if (issue === 'subject') fail({id:entity.id+':own:'+field.key,participants:[entity.id]},'OWN_FIELD_SUBJECT',`Die Angabe zu ${quote(field.key)} könnte sich im Vorschlag auf etwas anderes beziehen als ${graphObjectLabel(entity)}.`);
        else if (issue) {
          fail({id:entity.id+':own:'+field.key,participants:[entity.id]},'VALUE_MISSING',`Bitte die Angabe zu ${quote(field.key)} prüfen. Dokumentiert ist: ${value}`);
        }
      }
    }
    // Presence of a value is not enough: a model must not move the target's
    // ID, URL or display name into the source object's apposition. Check
    // explicit qualified mentions, not unbounded pronoun/coreference guesses.
    for (const sentence of sentences) {
      const mentions = contract.entities.flatMap(entity => {
        const names = [...new Set([graphObjectLabel(entity),graphPhrase(entity,'dat').replace(/^(?:der|dem) /u,'')])];
        return names.flatMap(name=>[...sentence.matchAll(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gu'))]
          .map(match=>({entity,start:match.index,end:match.index+name.length})));
      }).sort((a,b)=>a.start-b.start);
      for (const match of sentence.matchAll(/\b(Anzeigenam(?:e|en|ens)|Benutzernam(?:e|en|ens))\s+„([^“]+)“/gu)) {
        const owner = mentions.filter(mention=>mention.start<=match.index).at(-1)?.entity
          || (mentions.length===1 ? mentions[0].entity : contract.byId.get(plan.id));
        const expected = match[1].startsWith('Anzeige') ? [owner?.values.displayName,owner?.values.profileName] : [owner?.values.username];
        const own = (contract.byId.get(plan.id)?.ownFields || []).some(field => cleanPart(field.value) === match[2] && cleanPart(field.key).endsWith(match[1]));
        if (!own && !expected.includes(match[2])) fail({id:plan.id,participants:owner ? [owner.id] : []},'VALUE_ROLE_CHANGED','Bitte Benutzername und Anzeigename prüfen: Sie könnten vertauscht oder ergänzt sein.',sentence);
      }
      if (!mentions.length) continue;
      // A value inside a longer documented value is part of that value
      // ("Lichtwinkel" in the operator „Lichtwinkel Studio“), not a mention
      // of its own; standing alone it is still checked.
      // The analyst's own features and released sentences count as well: „Inhaberauskunft für P-4710“
      // quoted word for word carries the identifier inside it (Härtetest Nordlicht).
      const documented = [...new Set([...contract.entities.flatMap(entity => [...graphRequiredValues(entity).map(item => item.value),
        ...Object.values(entity.values || {}).filter(value => typeof value === 'string')]),
        ...contract.facts.filter(fact => fact.kind === 'customFeature' || fact.verbatim).map(fact => String(fact.value || ''))].map(value => value.trim()).filter(value => value && value.length <= 300))];
      // Only documented values count: a new quoted wording around the value
      // („Profil Lichtwinkel“) is no exception.
      const spans = documented.flatMap(value => [...sentence.matchAll(new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gu'))]
        .map(match => ({value, start:match.index, end:match.index + value.length})));
      for (const entity of contract.entities) for (const {key,value} of graphRequiredValues(entity)) {
        if (value === reference(entity)) continue;
        for (const match of sentence.matchAll(new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gu'))) {
          if (mentions.some(mention=>match.index>=mention.start && match.index<mention.end)) continue;
          if (spans.some(span => span.value.length > value.length && span.value !== value && span.start <= match.index && match.index + value.length <= span.end)) continue;
          const before = mentions.filter(mention=>mention.end<=match.index).at(-1);
          let owner = before || mentions.find(mention=>mention.start>match.index);
          // In "A ist mit B verknüpft und trägt die ID ...", the coordinated
          // subject is still A, not the most recently named object B. Relative
          // clauses ("B, welches ...") have their own subject and stay separate.
          if (mentions.length > 1 && /^(?:Der|Die|Das|Diese[rs]?)\s*$/u.test(sentence.slice(0,mentions[0].start))) {
            const tail = sentence.slice(mentions[1].end,match.index);
            if (/\bund (?:ist|hat|trägt|verwendet|nutzt|führt)\b/iu.test(tail)
              && !/\b(?:welche[rs]?|wobei)\b|,\s*(?:das|die|der)\b/iu.test(tail)) owner = mentions[0];
          }
          // An identifier (with digits) that the owner's own documented text
          // names as a whole word is repeated, not reassigned: a note naming
          // "P-4710" (Härtetest Nordlicht). Names inside longer values
          // ("Lichtwinkel" in „Lichtwinkel Studio“) stay checked.
          const escaped = value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
          const repeated = /\d/u.test(value) && (owner?.entity.fields || []).some(field => new RegExp(`(?<![\\p{L}\\p{N}-])${escaped}(?![\\p{L}\\p{N}-])`,'u').test(String(field.value || '')));
          if (owner && owner.entity.id !== entity.id && !repeated && !(owner.entity.fields || []).some(field=>field.value===value))
            fail({id:entity.id+':'+key,participants:[entity.id,owner.entity.id]},'VALUE_WRONG_OBJECT',`Die Angabe ${value} gehört zu ${graphObjectLabel(entity)}, nicht zu ${graphObjectLabel(owner.entity)}.`,sentence);
        }
      }
    }
    if (/\bdefinit(?:e)?\b/iu.test(text)) fail({id:plan.id},'INTERNAL_ENUM','Interner Bewertungswert statt einer fachlichen Aussage.');
    const assessmentText = contract.facts.filter(fact=>fact.quote || fact.verbatim).reduce((value,fact)=>value.replaceAll(fact.quote ? quote(fact.value) : verbatimCore(fact.value),''),text);
    const definitive = assessmentText.match(/\b(?:eindeutig|zweifelsfrei|zweifelslos)\b/giu) || [];
    if (definitive.length > contract.facts.filter(fact=>fact.kind==='evaluation' && fact.value==='definite').length) fail({id:plan.id},'UNSUPPORTED_GRADE','Bitte die Bewertung prüfen: „eindeutig“ ist im Vorgang nicht dokumentiert.');
    // Only the literal, documented sentence is exempt. Additional assertions
    // elsewhere in the paragraph must still pass the feature check.
    const literals = [contract.byId.get(plan.id)?.values.description,
      ...contract.facts.filter(fact => fact.verbatim).map(fact => fact.value)];
    let featureProse = String(input || '');
    for (const value of literals.filter(Boolean)) {
      const literal = sentence(value);
      const start = featureProse.indexOf(literal);
      if (start === 0 || (start > 0 && /[.!?]\s+$/u.test(featureProse.slice(0,start)))) {
        featureProse = featureProse.slice(0,start) + ' ' + featureProse.slice(start + literal.length);
      }
    }
    // An own field may be called "Zahlung": its name is data, not a claimed match.
    const ownSentences = ownFieldFindings(contract.byId.get(plan.id) || {}).map(line => line.replace(/„[^“]*“/gu,''));
    for (const [key, language] of Object.entries(graphFeatureLanguage)) {
      // Quoted values ("muster.zahlung@…") are data, never a mention of a payment.
      if (language.match.test(key === 'payment' ? featureProse.replace(/„[^“]*“/gu,'') : featureProse) && !contract.facts.some(fact=>fact.kind==='feature' && fact.value===key)
        && !contract.facts.some(fact=>fact.kind==='customFeature' && language.match.test(fact.value))
        && !ownSentences.some(line => language.match.test(line))) fail({id:plan.id},'INVENTED_FEATURE','Bitte die genannte Übereinstimmung prüfen: Sie ist im Vorgang nicht dokumentiert.');
    }
    if (/Gesichtserkennung|biometrisch\w*/iu.test(text) && !contract.entities.some(entity=>JSON.stringify(entity.values).match(/Gesichtserkennung|biometrisch/iu))) fail({id:plan.id},'INVENTED_METHOD','Bitte die genannte Untersuchung prüfen: Sie ist im Vorgang nicht dokumentiert.');
    const definiteSentences = [], linkAssessments = [];
    const documented = graphResolveShortReferences(graphRuleDraft(plan, definiteSentences, linkAssessments), contract);
    // A documented payment says only that the two objects are linked by it.
    // Amount, currency and who paid whom must come from the case data.
    if (contract.facts.some(fact=>fact.kind==='feature' && fact.value==='payment')) {
      const known = documented + ' ' + contract.entities.map(entity=>JSON.stringify(entity.values || {})).join(' ');
      const digits = value => value.replace(/[^\d]/gu,'');
      for (const amount of assessmentText.match(/\d[\d.,]*\s*(?:€|EUR|Euro|USD|US-Dollar|Dollar|CHF|GBP|BTC|ETH|USDT)(?![\p{L}])|(?:€|\$)\s*\d[\d.,]*/giu) || [])
        if (!known.replace(/[^\d]/gu,' ').split(/\s+/u).includes(digits(amount))) fail({id:plan.id},'PAYMENT_DETAIL_ADDED','Betrag oder Währung der Zahlung sind nicht dokumentiert.',amount);
      for (const sentence of splitSentences(assessmentText).map(value => value.replace(/„[^“]*“/gu,'„“')))
        if ((/(?:^|[^\p{L}])(?:zahlte\p{L}*|überwies\p{L}*)(?![\p{L}])|Zahlung(?:en)?\s+(?:von\s+[^.!?]+\s+)?an\s/iu.test(sentence)
          || /(?:^|[^\p{L}])(?:sandte|schickte|erhielt|empfing)(?![\p{L}])/iu.test(sentence) && /Zahlung|Geld|Betrag/iu.test(sentence))
          && !documented.includes(sentence.replace(/[.!?]$/u,''))) fail({id:plan.id},'PAYMENT_DIRECTION_ADDED','Wer an wen gezahlt hat, ist nicht dokumentiert.',sentence);
    }
    for (const method of text.match(/\b[\p{L}]+-Suche\b|\b(?:Bilder|Plattform|Profil|Namens|Google|Reverse)[- ]?suche\b/giu) || []) {
      if (!documented.toLocaleLowerCase('de-DE').includes(method.toLocaleLowerCase('de-DE'))) fail({id:plan.id},'INVENTED_SEARCH','Bitte die genannte Suchmethode prüfen: Sie ist im Vorgang nicht dokumentiert.',method);
    }
    const instructionEcho = /Aussagegrenze|positive Zuordnungsbewertung|redaktionelle Grenzen|(?:positive )?Bewertung (?:ist )?(?:nicht |keinesfalls )?freigegeben|(?:keine|ohne) (?:positive |abschließende )?Bewertung\b|Bewertung\b[^.!?]{0,50}\b(?:liegt nicht vor|fehlt|nicht vorhanden|ausstehend)/iu;
    if ((instructionEcho.test(text) && !instructionEcho.test(documented))
      || /keine\s+(?:Personenidentität|Identitätszuordnung)[^.!?]*(?:behauptet|formuliert|abgeleitet)/iu.test(text)) fail({id:plan.id},'INSTRUCTION_ECHO','Der Text erläutert Modellanweisungen statt dokumentierte Rechercheergebnisse.');
    const prose = contract.facts.filter(fact=>fact.quote || fact.verbatim || fact.kind === 'verbatimFinding').reduce((value,fact)=>value.replaceAll(fact.quote ? quote(fact.value) : fact.verbatim ? verbatimCore(fact.value) : fact.value,''),text)
      // A masked sentence leaves its final period behind; drop it so the
      // previous sentence is not merged with it.
      .replace(/(^|[.!?])\s*[.!?]+(?=\s|$)/gu, '$1');
    const proseSentences = splitSentences(prose);
    for (const sentence of proseSentences) {
      if (!contract.relations.some(edge=>contract.byId.get(edge.targetId)?.kind==='caseRoot')
        && /(?:Informationsgrundlage|Ausgangsinformationen)\s+(?:leitete[n]? sich|ergab(?:en)? sich)\s+(?:von|aus)|(?:dieses?\s+(?:[\p{L}\p{N}-]+-)?(?:Profil|Konto|Kanal)(?:\s+„[^“]*“)?|dieser\s+Fund)\s+führte\s+zur\s+Informationsgrundlage/iu.test(sentence))
        fail({id:plan.id},'ROOT_PATH_REVERSED','Bitte die Richtung des Recherchewegs prüfen. Dokumentiert ist: von den Ausgangsinformationen zum Fund.',sentence);
      if (/\b(?:keine?\w*|nicht)\b/iu.test(sentence) && /\b(?:[\p{L}-]*verlinkung\w*|Beobachtung\w*|Fund\w*|Funde|Erkenntnisse)\b/iu.test(sentence)
        && !documented.includes(sentence)) fail({id:plan.id},'ABSENCE_INVENTED','Eine leere Datenliste belegt nicht das Fehlen weiterer Funde oder Verlinkungen.',sentence);
    }
    for (const sentence of proseSentences) {
      const comparison = /\b(?:beide|beiden)\b[^.!?]*?\b(?:identisch|gleich|übereinstimmend|gemeinsam)(?:en|es|er|e)\s+(.+?)\s+auf[.!]?$/iu.exec(sentence);
      if (comparison && !contract.facts.some(fact => (fact.comparison && graphComparisonMatches(sentence,fact.comparison))
        || (fact.kind === 'feature' && graphFeatureLanguage[fact.value]?.match.test(sentence))) && !documented.includes(sentence)) fail({id:plan.id},'CUSTOM_COMPARISON_INVENTED','Bitte den genannten Vergleich prüfen: Er ist im Vorgang nicht dokumentiert.',sentence);
    }
    for (const sentence of proseSentences) {
      if (/\bregistriert\b/iu.test(sentence.replace(/„[^“]*“/gu,''))
        && !contract.relations.some(edge=>edge.type==='registeredWith')
        && !documented.includes(sentence.replace(/[.!?]$/u,''))) {
        fail({id:plan.id},'REGISTRATION_ADDED','Bitte die Registrierung prüfen: Sie ist im Vorgang nicht dokumentiert.',sentence);
      }
      const explicitReferences = sentence.match(/(?:[\p{L}\p{N}-]+-(?:Konto|Profil|Kanal)|Webseite|Person|E-Mail-Adresse|Rufnummer|Benutzernamen?|Alias|Organisation|Beleg|Dokument|Mediendatei|Fahrzeug|Anschrift|Ort)\s+„[^“]+“/gu) || [];
      if (explicitReferences.length < 2 || !/\b(?:veröffentlichte|veröffentlicht|erwähnt|kommuniziert|registriert|zeigt|verwendet|nutzt|belegt|verknüpft|verbindet|verbinden|identisch|zugeordnet|gehört|befindet|liegt|steht|abgebildet)\b/iu.test(sentence)) continue;
      if (documented.includes(sentence)) continue; // Exact, explicitly entered finding.
      const actions = [['published',/\bveröffentlicht(?:e)?\b/iu],['mentions',/\berwähnt\b/iu],
        ['communicatesWith',/\bkommuniziert(?:e)?\b/iu],['registeredWith',/\bregistriert\b/iu],
        ['depicts',/\bzeigt|\babgebildet\b/iu],['uses',/\b(?:verwendet|nutzt)\b/iu],['locatedAt',/\b(?:befindet|liegt)\b/iu]];
      for (const [type,verb] of actions) {
        if (verb.test(sentence) && contract.relations.some(edge=>graphRelationSupported(sentence,{...edge,type},contract.byId))
          && !contract.relations.some(edge=>edge.type===type && graphRelationSupported(sentence,edge,contract.byId)))
          fail({id:plan.id},'RELATION_ACTION_ADDED','Bitte die Beziehung prüfen: So ist sie im Vorgang nicht dokumentiert.',sentence);
      }
      // "A zeigt dasselbe Profilbild wie B" states the documented feature of
      // this pair; the verb does not add a depicts/uses relation.
      if (/\b(?:zeig|verwende|nutz|trag|führ)(?:t|en)\s+(?:\p{L}+\s+)?(?:dasselbe|denselben|dieselben?|das gleiche|den gleichen|die gleichen?|ein identisches|identische\p{L}*|übereinstimmende\p{L}*)\b/iu.test(sentence)
        && contract.facts.some(fact=>(fact.kind==='feature' && graphFeatureLanguage[fact.value]?.match.test(sentence) || fact.comparison && graphComparisonMatches(sentence,fact.comparison)) && scopedSentence(sentence,fact))) continue;
      // Equal profile pictures/custom attributes are not identical entities.
      if (/\bidentisch\b/iu.test(sentence) && !actions.some(([,verb])=>verb.test(sentence))
        && contract.facts.some(fact=>(fact.kind==='feature' && graphFeatureLanguage[fact.value]?.match.test(sentence) || fact.comparison && graphComparisonMatches(sentence,fact.comparison)) && scopedSentence(sentence,fact))) continue;
      // A directly authorized personal attribution is reviewed pair by pair
      // below; it is not an invented assignedTo edge. No other verb is exempt.
      if (/\bzugeordnet\b/iu.test(sentence) && !/veröffentlich|erwähnt|kommuniziert|registriert|zeigt|verwendet|nutzt|belegt|verknüpft(?!e)|identisch|gehört|befindet|liegt|steht|abgebildet/iu.test(sentence)
        && contract.relations.some(edge=>edge.identityAllowed && [edge.sourceId,edge.targetId].every(id=>sentence.includes(graphObjectLabel(contract.byId.get(id)))))) continue;
      // "A steht mit B in Verbindung" names the documented link, no new one.
      if (/\bsteh(?:t|en)\b[^.!?]*\b(?:Verbindung|Zusammenhang|Bezug|Beziehung)\b/iu.test(sentence)
        && contract.relations.some(edge=>edge.evaluation && [edge.sourceId,edge.targetId].every(id=>mentions(sentence,id)))) continue;
      // "sind eindeutig verknüpft", "steht eindeutig fest": the graded link itself.
      if (/verknüpf|verb(?:ind|und)|zusammenh/iu.test(unquote(sentence)) && !isReversed(sentence) && !wording.open.test(unquote(sentence)) && !actions.some(([, verb]) => verb.test(unquote(sentence))) && !/\b(?:identisch|zugeordnet|gehört)\b/iu.test(unquote(sentence)) && !/\bbelegt\b(?<!(?:Verknüpfung|Verbindung|Zusammenhang)\b[^.!?]*belegt)/iu.test(unquote(sentence))
        && contract.relations.some(edge=>edge.evaluation && [edge.sourceId,edge.targetId].every(id=>mentions(sentence,id)))) continue;
      // "gehört zur Person" states the same graded attribution.
      if (/\bgehör(?:t|en)\b[^.!?]*\bzu[rm]?\s+Person\b/iu.test(sentence)
        && contract.relations.some(edge=>edge.identityAllowed && edge.evaluation && [edge.sourceId,edge.targetId].every(id=>sentence.includes(graphObjectLabel(contract.byId.get(id)))))) continue;
      if (!contract.relations.some(edge=>edge.type !== 'derived' && graphRelationSupported(sentence,edge,contract.byId))) fail({id:plan.id},'RELATION_INVENTED','Bitte die Beziehung prüfen: So oder in dieser Richtung ist sie nicht dokumentiert.',sentence);
    }
    const expectedLinks = contract.facts.filter(fact=>fact.kind==='accountLink');
    const observedLinks = [];
    for (const sentence of proseSentences.filter(value => /\bverlink\w*|\bverweist auf|\b(?:Link|Verweis) (?:zu|auf)\b/iu.test(value))) {
      const link = graphAccountLink(sentence.replace(/^Auch\s+/u,''), contract.entities, true);
      if (!link) fail({id:plan.id},'LINK_UNRESOLVED','Die Kontoverlinkung lässt sich nicht eindeutig auf eine freigegebene Beobachtung zurückführen.',sentence);
      else if (!expectedLinks.some(fact => fact.link.source.key === link.source.key && fact.link.target.key === link.target.key)) fail({id:plan.id},'LINK_INVENTED','Bitte die Verlinkung prüfen: So oder in dieser Richtung ist sie nicht dokumentiert.',sentence);
      else observedLinks.push(link);
    }
    for (const fact of expectedLinks) if (!observedLinks.some(link => fact.link.source.key === link.source.key && fact.link.target.key === link.target.key)) fail(fact,'LINK_MISSING','Bitte die Verlinkung prüfen: Sie fehlt oder ihre Richtung hat sich verändert.');
    if (!contract.facts.some(fact => fact.kind === 'evaluation') && proseSentences.some(sentence => /Verbindung|Zusammenhang|Zuordnung/iu.test(sentence) && /wahrscheinlich|Wahrscheinlichkeit|mögliche|eindeutig|zweifelsfrei/iu.test(sentence))
      && !/Verbindung|Zusammenhang|Zuordnung/iu.test(documented.replace(/\bzugeordnet\b/giu,''))) fail({id:plan.id},'ASSESSMENT_INVENTED','Bitte die Bewertung prüfen: Für diese Verbindung ist keine dokumentiert.');
    // Pair authorization is independent of research direction and never
    // transitive. A display name is not a civil-person identity permission.
    // "das Profil „Max Probe“" names the same account as its full label.
    const namedIn = (sentence, entity) => sentence.includes(graphObjectLabel(entity))
      || (graphAccount(entity) && reference(entity) && sentence.includes((entity.subjectNoun || 'Konto') + ' ' + quote(reference(entity))));
    // "die Adresse „a@b“" names the same e-mail address as its full label.
    const shortNouns = {email:'(?:E-Mail|Mailadresse|Adresse)', phone:'(?:Telefonnummer|Mobilnummer|Handynummer|Nummer)'};
    const namedShort = (sentence, entity) => Boolean(shortNouns[entity.kind] && reference(entity))
      && contract.entities.filter(other => reference(other) === reference(entity)).length === 1
      && new RegExp(`(?<![\\p{L}-])${shortNouns[entity.kind]} ${quote(reference(entity)).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}`,'u').test(sentence);
    // "Die Adresse ist … der Person zuzuordnen": with one graded pair both short
    // names are clear. A quoted name is always checked against the record.
    const shortPerson = sentence => {
      const edge = contract.relations.length === 1 && contract.relations[0].identityAllowed ? contract.relations[0] : null;
      if (!edge || !/\b(?:der|dieser) Person\b(?!\s*\p{Lu})/u.test(sentence)) return null;
      const ends = [edge.sourceId, edge.targetId].map(id => contract.byId.get(id)), other = ends.find(entity => entity?.kind !== 'person');
      // Either short name may already stand resolved with its own value.
      if ([...sentence.matchAll(/„([^“]*)“/gu)].some(([, value]) => !ends.some(entity => reference(entity) === value))) return null;
      return other && [edge.sourceId, edge.targetId].every(id => mentions(text, id)) && namesEntity(unquote(sentence), other) ? edge : null;
    };
    // Quoted values (a display name "Probe Person") are names, not claims.
    const unquoted = value => value.replace(/„[^“]*“/gu, '„…“');
    // A documented connection is not proof of personal ownership.
    const ownerRole = /\b(?:ist|war)\s+(?:(?:mit hoher Wahrscheinlichkeit|wahrscheinlich|eindeutig|vermutlich)\s+)?(?:(?:der|die)\s+)?(?:Inhaber|Eigentümer|Betreiber)(?:in)?\s+(?:des|der|von)\s+(?:[\p{L}\d-]+-)?(?:Kontos?|Konten|Profils?|Accounts?|Kanals?)\b/iu;
    for (const sentence of proseSentences) {
      if (ownerRole.test(unquoted(sentence)) && !documented.includes(sentence)) {
        fail({id:plan.id},'PERSON_EXTRA_CLAIM','Bitte prüfen, wem das Konto zugeschrieben wird. Ein Inhaber ist nicht dokumentiert.',sentence);
      }
    }
    for (const sentence of proseSentences.filter(value => unquoted(value).match(/(?:derselb\w*|dieselb\w*|denselb\w*|gleich\w*|identisch\w*|gemeinsam\w*)\s+(?:Person(?:en)?|Inhaber(?:n)?|Nutzer(?:n)?|Betreiber(?:n)?)\b|(?:Inhaber|Betreiber)\s+ist|(?:gehört|gehören|zugeordnet|zuzuordnen)\b[^.!?]*\b(?:Person|Inhaber|Nutzer)|\bPerson\b[^.!?]*\b(?:zugeordnet|zuzuordnen)|hinter\b[^.!?]*\bsteht|\bvon\b(?![^.!?]*\bzu[mr]?\s[^.!?]*\bgeführt)[^.!?]*\b(?:betrieben|geführt)|\bbetreibt\b[^.!?]*\b(?:Konten|Profile)|(?:Inhaber|Betreiber|Eigentümer)\w*\b[^.!?]{0,60}\bist\b|\bvon\s+(?:einer|derselben|der gleichen)\s+(?:einzigen\s+)?Person\b|\b(?:gesucht|recherchiert|betroffen)\w*\s+Person\b|\bZielperson\b/iu))) {
      const directPerson = shortPerson(sentence) || contract.relations.find(edge => edge.identityAllowed && [edge.sourceId,edge.targetId].every(id => {
        const entity = contract.byId.get(id);
        return entity.kind === 'person' ? sentence.includes('Person ' + quote(reference(entity))) : namedIn(sentence, entity) || namedShort(sentence, entity);
      }));
      if (directPerson) {
        if (/\b(?:nicht|kein\w*)\b/iu.test(sentence)) fail({id:directPerson.id},'PERSON_POLARITY','Bitte die Zuordnung der genannten Person prüfen: Sie könnte verneint sein.',sentence);
        if (directPerson.evaluation === 'probable' && (!/mit hoher Wahrscheinlichkeit|sehr wahrscheinlich/iu.test(sentence) || /\b(?:sicher|eindeutig|zweifelsfrei|zweifelslos|definitiv)\b/iu.test(sentence))) fail({id:directPerson.id},'PERSON_GRADE_STRENGTHENED','Die Bewertung könnte verstärkt worden sein. Dokumentiert ist „mit hoher Wahrscheinlichkeit“.',sentence);
        if (/\bvon\b[^.!?]*\b(?:betrieben|geführt)|\bbetreibt\b|\b(?:Inhaber|Betreiber) ist\b|\b(?:namens|nämlich|bürgerlich)\b/iu.test(sentence)) fail({id:directPerson.id},'PERSON_EXTRA_CLAIM','Bitte prüfen, ob die Person als Inhaber dargestellt wird. Dokumentiert ist nur die Zuordnung.',sentence);
        continue;
      }
      const candidates = contract.entities.filter(entity => graphAccount(entity) && namedIn(sentence, entity));
      const pair = candidates.length === 2 ? candidates.map(entity => entity.id)
        : candidates.length === 0 && contract.relations.length === 1 && /beide[nr]?\s+(?:Konten|Profile[n]?)/iu.test(sentence)
          ? [contract.relations[0].sourceId, contract.relations[0].targetId] : [];
      const approved = contract.relations.find(edge => edge.accountHolderAllowed && pair.length === 2 && pair.includes(edge.sourceId) && pair.includes(edge.targetId));
      const civilIdentity = unquoted(sentence).match(/(?:namens|nämlich|bürgerlich)|(?:Inhaber|Betreiber)\s+ist|(?:Inhaber|Betreiber|Eigentümer)\w*\b[^.!?]{0,60}\bist\b|hinter\b(?![^.!?]*\b(?:dieselbe|die gleiche)\s+Person)[^.!?]*\bsteht\s+(?!(?:eindeutig\s+|mit\s+hoher\s+Wahrscheinlichkeit\s+|sehr\s+wahrscheinlich\s+)?(?:dieselbe|die gleiche)\s+Person)|\bPerson\s+(?!(?:zugeordnet|zuzuordnen|zu|gehören|gehört|stehen|steht|betrieben|geführt|hin)\b)[^.!?]|\bvon\s+(?!derselben Person\b)[^.!?]*\b(?:betrieben|geführt)|\bbetreibt\b[^.!?]*\b(?:Konten|Profile)/iu) !== null;
      if (civilIdentity) fail({id:plan.id},'CIVIL_IDENTITY_ADDED','Bitte die Zuordnung der genannten Person prüfen. So ist sie nicht dokumentiert.',sentence);
      if (/\b(?:nicht|kein\w*)\b/iu.test(sentence)) fail({id:plan.id},'HOLDER_POLARITY','Bitte die Zuordnung der Konten prüfen: Sie könnte verneint sein.',sentence);
      if (!approved && pair.length === 2) fail({id:plan.id},'HOLDER_PAIR_UNAPPROVED','Bitte die Zuordnung prüfen: Für diese beiden Konten ist dieselbe Person nicht dokumentiert.',sentence);
      else if (!approved) fail({id:plan.id},'PERSON_CLAIM_UNAPPROVED','Bitte die Zuordnung zu einer Person prüfen: Für diesen Fund ist keine dokumentiert.',sentence);
      else if (approved.evaluation === 'probable' && (!/mit hoher Wahrscheinlichkeit|sehr wahrscheinlich/iu.test(sentence) || /\b(?:sicher|eindeutig|zweifelsfrei|zweifelslos|definitiv)\b/iu.test(sentence))) fail({id:approved.id,participants:pair},'HOLDER_GRADE_STRENGTHENED','Die Bewertung der Konten könnte verstärkt worden sein. Dokumentiert ist „mit hoher Wahrscheinlichkeit“.',sentence);
    }
    const personEntities = contract.relations.filter(edge => edge.identityAllowed).flatMap(edge => [edge.sourceId, edge.targetId])
      .map(id => contract.byId.get(id)).filter(entity => entity?.kind === 'person');
    const knownNames = [...(plan.facts || []), ...contract.entities].flatMap(entity => ['displayName','profileName','username','name','fullName']
      .map(key => entity.values?.[key])).concat(personEntities.map(entity => reference(entity)));
    for (const sentence of splitSentences(prose)) {
      // A directly graded person relation names its own person; checked above.
      if (personEntities.some(entity => sentence.includes(reference(entity)))) continue;
      if (nameIdentityClaims(sentence, knownNames).length) fail({id:plan.id},'NAME_IDENTITY_ADDED','Ein Name oder Anzeigename wird als Inhaber oder Nutzer eines Fundes dargestellt. Ein Anzeigename belegt keine Personenidentität; eine Personenzuordnung ist nur über eine bewertete Personenrelation zulässig.',sentence);
    }
    for (const sentence of graphPathSentences(proseSentences).filter(value => /\b(?:Recherche|ausgehend)\b[^.!?]*\b(?:führte|führten|zum|zur|zu)|\bRecherche begann\b[\s\S]*\b(?:folgte|identifiziert|festgestellt|gefunden|ermittelt|stieß)|(?:^|[^\p{L}])[Üü]ber\s.+\b(?:gefunden|festgestellt|ermittelt|identifiziert|aufgefunden|entdeckt|erreicht)\b/iu.test(value)
      && !documented.includes(value))) {
      // An observed hyperlink does not authorize an invented or removed
      // research path. Check every path claim even if no edge is left.
      const relevant = /(?:Konto|Profil|Informationsgrundlage|Ausgangsinformationen)|„[^“]+“[^.!?]*„[^“]+“/u.test(sentence);
      const allowed = contract.relations.some(edge => edge.type === 'derived' && !plan.limitations.length
        && [edge.sourceId,edge.targetId].every(id => {
          const entity = contract.byId.get(id);
          return entity.kind === 'caseRoot' ? /Ausgangsinformationen|Informationsgrundlage/iu.test(sentence) : sentence.includes(reference(entity));
        }));
      // "Über verknüpfte E-Mail-Adressen wurde das Profil gefunden" names the find
      // only; its start stands elsewhere in the text, so nothing was added.
      const findOnly = contract.relations.some(edge => edge.type === 'derived' && !plan.limitations.length && edge.targetId === plan.id && mentions(sentence, plan.id)
        && (contract.byId.get(edge.sourceId).kind === 'caseRoot' ? /Ausgangsinformationen|Informationsgrundlage/iu.test(text) : mentions(text, edge.sourceId)))
        && !contract.entities.some(entity => entity.id !== plan.id && mentions(sentence, entity.id))
        && [...sentence.matchAll(/„([^“]+)“/gu)].every(([, value]) => Object.values(contract.byId.get(plan.id)?.values || {}).includes(value) || value === reference(contract.byId.get(plan.id)));
      // A documented pair told backwards was already pointed out above.
      if (relevant && !allowed && !findOnly) fail({id:plan.id},'PATH_INVENTED','Bitte den Rechercheweg prüfen. Diese Verbindung ist im Vorgang so nicht dokumentiert.',sentence);
    }
    // Only exact, current edge assessments can explain a stronger word than
    // the card-level grade. Never exempt additional prose or a changed pair.
    const strong = splitSentences(input).filter(line => /eindeutig|zweifelsfrei|sicher zuzuordnen/iu.test(line));
    const exactGrades = strong.length > 0 && strong.every(line => {
      const index = definiteSentences.indexOf(line);
      if (index < 0) return false;
      definiteSentences.splice(index, 1);
      return true;
    });
    return {ok:!errors.length, errors:[...new Set(errors)], findings, exactGrades, conflicts, linkAssessments};
  }

  root.ReportText = { analyze, assessmentText, basisLabels, compose, createContext, generateEntity, normalizeStyle, planParagraphs, graphObjectLabel, graphRuleDraft, ownFieldIssue, isReversed, meaningChanges, personNames, sharesTopic: (source, output) => nounsOf(source).some(root => says(output, root)), graphContract, reviewGraphContract, reviewGraphProse, graphRelationSupported, graphRelationStatement, graphLinkStatement: graphLinkSentence, graphStructuralAttributions, graphInputHints, splitSentences, nameIdentityClaims };
})(globalThis);
