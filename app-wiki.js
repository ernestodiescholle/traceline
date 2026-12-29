// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
(() => {
  "use strict";

  // Coordinates are percentages (x, y) measured from the real 1280×760 synthetic captures.
  // They are refreshed automatically by scripts/generate-wiki-screenshots.mjs.
  const WIKI_CHAPTERS = [
    {
      id: "schnelleinstieg",
      num: "01",
      title: "Schnelleinstieg & Kopfleiste",
      summary: "Aufbau der oberen Navigationsleiste, des Mehr-Menüs und der empfohlene Ablauf von der Recherche bis zur fertigen PDF.",
      figure: {
        src: "assets/wiki/01-dashboard.png",
        alt: "TraceLine Startansicht mit Kopfleiste, Speicherstatus, Vorgangsnavigation und Hauptaktionen",
        caption: "Abb. 1: Startansicht mit Kopfleiste und zentralen Aktionen (synthetischer Demovorgang).",
        pins: [
          { n: 1, x: 56.0, y: 4.4, label: "Darstellung (System / Hell / Dunkel)" },
          { n: 2, x: 63.4, y: 4.4, label: "Vorgänge" },
          { n: 3, x: 71.2, y: 4.4, label: "Neuer Vorgang" },
          { n: 4, x: 78.2, y: 4.4, label: "? Hilfe (F1)" },
          { n: 5, x: 83.4, y: 4.4, label: "Mehr-Menü" },
          { n: 6, x: 92.5, y: 4.4, label: "Arbeitsbereich" },
        ],
      },
      callouts: [
        {
          kind: "tip",
          title: "Empfohlener 5-Schritte-Ablauf",
          text: "1) Vorgang anlegen → 2) Entitäten, Verbindungen und Belege auf dem Recherche-Canvas sammeln → 3) Quellen, Confidence und Herleitungen in den Details prüfen → 4) Im Live-Bericht (optional im zweiten Fenster) Texte redigieren und Bilder anordnen → 5) Exportprüfung ansehen und als PDF oder DOCX exportieren.",
        },
        {
          kind: "safety",
          title: "100 % lokal und offline",
          text: "TraceLine speichert sämtliche Vorgänge, Belege, Profile und Bausteine ausschließlich lokal auf deinem Gerät. Es gibt keine Cloud-Verbindung, keine Telemetrie und keinen Online-KI-Fallback.",
        },
      ],
      sections: [
        {
          id: "kopfleiste",
          title: "Schaltflächen der Kopfleiste",
          rows: [
            { control: "Lokal gespeichert", does: "Zeigt den aktuellen Speicherstatus der laufenden Sitzung an (z. B. gespeichert, Speichern läuft oder Warnung bei Schreib-/Cachefehler). Bei Klick/Hover hilft der Text bei der Einordnung.", hint: "Kein manueller Speichern-Knopf nötig" },
            { control: "Darstellung (◐)", does: "Schaltet die Oberfläche zwischen „System“, „Hell“ und „Dunkel“ um. Die Einstellung gilt sofort und bleibt dauerhaft lokal gespeichert.", hint: "Nur visuell, beeinflusst keine PDF-Ausgabe" },
            { control: "Vorgänge", does: "Wechselt jederzeit zurück zur lokalen Fallablage (Vorgangsübersicht). Ausstehende Änderungen werden vorher sicher gespeichert.", hint: "Im Dual-Client schließt dies sicher ab" },
            { control: "Neuer Vorgang", does: "Öffnet den Anlege-Dialog für einen neuen OSINT-Recherche- oder Dokumentationsvorgang (optional aus einem Profil oder einer Vorlage).", hint: "Wählt den aktuellen Arbeitsbereich" },
            { control: "? Hilfe", does: "Öffnet dieses Offline-Wiki direkt im passenden Kapitel zur aktuellen Ansicht.", hint: "Tastenkürzel: F1" },
            { control: "Arbeitsbereich-Chip", does: "Zeigt den aktiven Arbeitsbereich (Name, Farbe und optional Bearbeiter) und öffnet den Wechsler für Arbeitsbereiche oder geöffnete Sicherungen.", hint: "Trennt Vorgänge organisatorisch" },
            { control: "Bericht exportieren", does: "Öffnet die Berichtsvorschau bzw. den direkten Live-Berichtseditor zum Prüfen und Exportieren als PDF oder DOCX.", hint: "Verfügbar, sobald ein Vorgang offen ist" },
          ],
        },
        {
          id: "mehr-menue",
          title: "Einträge im Menü „Mehr“",
          rows: [
            { control: "Vorgang importieren", does: "Liest eine einzelne Vorgangsdatei (.json) oder ein Weitergabe-Paket (.zip) als neuen Vorgang ein.", hint: "Bestehende Vorgänge bleiben unangetastet" },
            { control: "Vorgang sichern (.json)", does: "Exportiert den aktuell geöffneten Vorgang als JSON-Sicherungsdatei.", hint: "Nur sichtbar bei geöffnetem Vorgang" },
            { control: "Als Vorlage speichern …", does: "Speichert die Struktur des offenen Vorgangs (Gruppen, Karten, Checklisten) ohne Fallinhalte als wiederverwendbare eigene Vorlage.", hint: "Nur sichtbar bei geöffnetem Vorgang" },
            { control: "Eigene Vorlagen", does: "Verwaltet gespeicherte Vorgangs-Vorlagen: Vorschau ansehen, Karten/Gruppen bearbeiten, umbenennen oder löschen.", hint: "Unterstützt auch Checklisten-Karten" },
            { control: "Checklisten-Vorlagen", does: "Verwaltet wiederverwendbare Aufgabenlisten, die du auf jedem Canvas mit wenigen Klicks anlegen oder als JSON importieren/exportieren kannst.", hint: "Checklisten erscheinen nie im Bericht" },
            { control: "Formulierungsbausteine", does: "Öffnet die globale Baustein-Bibliothek. Bausteine stehen in allen Arbeitsbereichen zur Verfügung.", hint: "Platzhalter wie [Datum] selbst ausfüllen" },
            { control: "Einstellungen", does: "Öffnet die lokalen Einstellungen für Textgenerierung (regelbasiert vs. lokales Sprachmodell) und GGUF-Modelldateien.", hint: "Siehe Kapitel 08 & 10" },
            { control: "Über TraceLine", does: "Zeigt Versionsnummer (0.27.0), Urheberhinweis sowie die mitgelieferten Lizenztexte (GPL-3.0, Drittanbieter, Komponenten).", hint: "Vollständig offline lesbar" },
            { control: "Speicherübersicht", does: "Zeigt im Browser-/Desktopbetrieb die genutzte Speichergröße an (wird nur angezeigt, wenn verfügbar).", hint: "Reine Information" },
          ],
        },
      ],
    },
    {
      id: "uebersicht",
      num: "02",
      title: "Vorgänge, Arbeitsbereiche & Aufgaben",
      summary: "Vorgänge suchen, filtern, sortieren, archivieren, an Kollegen übergeben, als Vollsicherung speichern und mit der Aufgabenleiste arbeiten.",
      figure: {
        src: "assets/wiki/02-workspaces.png",
        alt: "Vorgangsübersicht mit Suchfeld, Filtern, Verwalten-Menü, Vorgangskarten und Aufgabenleiste",
        caption: "Abb. 2: Lokale Fallablage mit Filterleiste, Vorgangsmenü und optionaler Aufgabenleiste.",
        pins: [
          { n: 1, x: 73.7, y: 26.6, label: "Verwalten (Profile & Backups)" },
          { n: 2, x: 86.9, y: 26.6, label: "+ Neuen Vorgang anlegen" },
          { n: 3, x: 28.7, y: 48.7, label: "Volltextsuche (Vorgang, Karte, URL, Datei)" },
          { n: 4, x: 72.6, y: 48.7, label: "Modusfilter (Alle / OSINT / Dokumentation)" },
          { n: 5, x: 88.5, y: 48.7, label: "Sortierung" },
          { n: 6, x: 50.0, y: 55.5, label: "Statusfilter (Aktiv / Archiviert / Papierkorb)" },
          { n: 7, x: 28.5, y: 90.6, label: "Vorgang öffnen (Bearbeiten)" },
          { n: 8, x: 30.8, y: 64.9, label: "Vorgangsaktionen (•••)" },
        ],
      },
      sections: [
        {
          id: "dashboard-kopf",
          title: "Kopfzeile & Menü „Verwalten“",
          rows: [
            { control: "＋ Neuen Vorgang anlegen", does: "Startet die Anlage eines neuen Vorgangs. Du wählst zwischen „OSINT-Recherche“ (Graph + Bericht) und „Dokumentation“ (Kärtchen + Anlagenbericht).", hint: "Optional mit Profil oder Vorlage" },
            { control: "Verwalten → Profile verwalten", does: "Öffnet den Profil-Manager für wiederkehrende Falldaten (Bearbeiter, Organisation, Durchwahl, Briefkopf, Logo).", hint: "Details in Kapitel 08" },
            { control: "Verwalten → Vorgänge sichern", does: "Erstellt eine vollständige Sicherung (Backup) aller Vorgänge samt Belegen, Profilen und Einstellungen.", hint: "Empfohlen vor größeren Änderungen" },
            { control: "Verwalten → Vorgänge wiederherstellen", does: "Liest eine zuvor erstellte Vollsicherung ein und stellt die enthaltenen Vorgänge wieder her.", hint: "Prüft Format und Integrität" },
            { control: "Meine Aufgaben", does: "Blendet rechts die persönliche Aufgaben- und Notizleiste des aktiven Arbeitsbereichs ein oder aus. Aufgaben lassen sich direkt mit Vorgängen verknüpfen.", hint: "Nur sichtbar bei aktivem Arbeitsbereich" },
          ],
        },
        {
          id: "dashboard-filter",
          title: "Suche, Filter & Sortierung",
          rows: [
            { control: "Suchfeld (⌕)", does: "Durchsucht nicht nur Vorgangstitel und Aktenzeichen, sondern auch Karteninhalte, Werte, URLs und Dateinamen. Treffer in Karten/Belegen erscheinen im Bereich darunter.", hint: "Klick auf Treffer springt direkt zur Karte" },
            { control: "Alle Modi / OSINT / Dokumentation", does: "Filtert die Liste nach dem Vorgangstyp.", hint: "Hilfreich bei großen Ablagen" },
            { control: "Sortierung", does: "Sortiert nach „Zuletzt geändert“, „Vorgang A–Z“ oder „Älteste Änderung“.", hint: "Gilt für die aktuelle Ansicht" },
            { control: "Aktiv / Archiviert / Papierkorb", does: "Schaltet zwischen laufenden Fällen, abgeschlossenen Vorgängen im Archiv und gelöschten Fällen im Papierkorb um.", hint: "Zähler zeigt die Trefferanzahl" },
          ],
        },
        {
          id: "dashboard-karte",
          title: "Aktionen auf jeder Vorgangskarte",
          rows: [
            { control: "Bearbeiten", does: "Öffnet den Vorgang im Recherche-Canvas (bzw. Dokumentations-Canvas).", hint: "Speichert vorherige offene Eingaben" },
            { control: "••• → Archivieren / Reaktivieren", does: "Verschiebt abgeschlossene Vorgänge ins Archiv oder holt sie zurück in „Aktiv“. Es gehen keine Daten verloren.", hint: "Wartet auf laufende Speichervorgänge" },
            { control: "••• → An Kollegen übergeben", does: "Ordnet den Vorgang einem anderen Bearbeiter bzw. Arbeitsbereich auf demselben Rechner zu.", hint: "Kein Datei-Export nötig" },
            { control: "••• → Für anderen Rechner speichern", does: "Erstellt eine Weitergabe-ZIP mit sämtlichen Belegen, Bildern, Prüfwerten (SHA-256) und Berichtstexten für einen anderen Arbeitsplatz.", hint: "Siehe Vergleich in Kapitel 11" },
            { control: "••• → In Papierkorb", does: "Verschiebt den Vorgang in den Papierkorb. Von dort kann er wiederhergestellt oder endgültig entfernt werden.", hint: "Sicherheitsnetz gegen versehentliches Löschen" },
          ],
        },
        {
          id: "arbeitsbereiche-aufgaben",
          title: "Arbeitsbereiche & Aufgabenleiste",
          rows: [
            { control: "Arbeitsbereich wählen / anlegen", does: "Über den Arbeitsbereich-Chip oben rechts wechselst du zwischen Personen/Bereichen, legst neue Bereiche an, benennst sie um oder öffnest geschlossene Sicherungen wieder.", hint: "Farbmarkierung erleichtert Orientierung" },
            { control: "Aufgabe hinzufügen (＋)", does: "Legt in „Meine Aufgaben“ einen neuen Merkposten an, optional verknüpft mit einem Vorgang.", hint: "Mit „⋯“ bearbeiten oder löschen" },
            { control: "Notiz hinzufügen", does: "Speichert eine kurze Arbeitsnotiz mit Zeitstempel direkt im Arbeitsbereich (unabhängig vom einzelnen Bericht).", hint: "Mit „Rückgängig“ nach Löschung" },
            { control: "Sicherung schließen", does: "Nimmt eine nur zur Einsicht geöffnete Sicherung wieder aus der Liste der geöffneten Sicherungen.", hint: "Löscht die Sicherungsdatei selbst nicht" },
          ],
        },
      ],
    },
    {
      id: "canvas",
      num: "03",
      title: "Recherche-Canvas & Navigation",
      summary: "Vollständiger Graph-Arbeitsbereich mit Vorgangsstruktur, Filterung, Karten, Verbindungen, Gruppen, Vollbildmodus und Schnell-Anlage.",
      figure: {
        src: "assets/wiki/03-canvas.png",
        alt: "Recherche-Canvas mit Kontextleiste, Werkzeugleiste, Knoten, Verbindungen und Gruppe",
        caption: "Abb. 3: Vollständiger Recherche-Canvas mit Kontextleiste, Werkzeugleiste, Entitätskarten und Verbindungen.",
        pins: [
          { n: 1, x: 5.1, y: 11.9, label: "← Vorgänge" },
          { n: 2, x: 49.9, y: 11.9, label: "Falldaten" },
          { n: 3, x: 56.0, y: 11.9, label: "Details" },
          { n: 4, x: 68.4, y: 11.9, label: "Ansichten: Recherche-Canvas | Bericht" },
          { n: 5, x: 87.3, y: 11.9, label: "Bericht in eigenem Fenster öffnen" },
          { n: 6, x: 7.9, y: 21.7, label: "Vorgangsstruktur" },
          { n: 7, x: 16.2, y: 27.8, label: "Rückgängig / Wiederholen (↶ / ↷)" },
          { n: 8, x: 26.3, y: 27.8, label: "Dateien ablegen" },
          { n: 9, x: 90.0, y: 27.8, label: "⛶ Vollbild öffnen" },
          { n: 10, x: 95.6, y: 92.6, label: "＋ Schnell hinzufügen" },
        ],
      },
      sections: [
        {
          id: "kontextleiste",
          title: "Kontextleiste des geöffneten Vorgangs",
          rows: [
            { control: "← Vorgänge", does: "Führt zurück zur Fallablage. Bei offenem Berichtsfenster werden vorher alle offenen Eingaben sicher bestätigt und gespeichert.", hint: "Kein Datenverlust bei schnellem Wechsel" },
            { control: "Vorgangsordner öffnen", does: "Öffnet in der Desktopversion (macOS Finder / Windows Explorer) den physischen Ablageordner des Vorgangs.", hint: "Im Browser deaktiviert" },
            { control: "Falldaten", does: "Blendet die linke Seitenleiste mit Aktenzeichen, Gegen, Bearbeiter, Auftrag und Informationsgrundlage ein oder aus.", hint: "Bleibt im Bericht erhalten" },
            { control: "Details", does: "Blendet die rechte Detail-Seitenleiste (Inspector) für den ausgewählten Knoten oder die ausgewählte Verbindung ein oder aus.", hint: "Siehe Kapitel 04" },
            { control: "Recherche-Canvas | Bericht", does: "Schaltet im Einzelmonitorbetrieb zwischen dem Canvas und dem Live-Bericht um.", hint: "Für zwei Bildschirme den Knopf daneben nutzen" },
            { control: "Bericht in eigenem Fenster öffnen", does: "Lagert den vollständigen Live-Berichtseditor in ein zweites Fenster aus. Der vollständige Canvas bleibt im Hauptfenster aktiv.", hint: "Details in Kapitel 07" },
          ],
        },
        {
          id: "canvas-toolbar",
          title: "Werkzeugleiste des Canvas",
          rows: [
            { control: "Vorgangsstruktur", does: "Öffnet links den Baum aller Dateien, Recherchefunde und Notizen des aktuellen Vorgangs. Klick springt direkt zur Karte.", hint: "Ausblendbar mit ‹" },
            { control: "Knoten suchen (⌕)", does: "Hebt passende Knoten nach Name, Wert, Notiz oder Quelle hervor und filtert die Darstellung.", hint: "Tastenkürzel: Strg/⌘ + F" },
            { control: "Entitätsgruppe filtern", does: "Zeigt nur Knoten einer bestimmten Kategorie (z. B. Personen, Konten, E-Mails, Infrastruktur) an.", hint: "Statusanzeige nennt sichtbare Knoten" },
            { control: "Rückgängig (↶) / Wiederholen (↷)", does: "Macht Canvas- und Vorgangsänderungen schrittweise rückgängig oder stellt sie wieder her.", hint: "Strg/⌘ + Z · Strg/⌘ + Umschalt + Z" },
            { control: "Dateien ablegen", does: "Öffnet den Dateidialog für Bilder, Videos, PDFs, Office-Dateien oder Textdateien. Alternativ direkt per Drag-and-drop oder Strg/⌘ + V einfügen.", hint: "Berechnet automatisch SHA-256" },
            { control: "Mini-Map", does: "Zeigt unten rechts eine kleine Gesamtübersicht des Graphen zur schnellen Orientierung und Navigation bei großen Fällen.", hint: "Klick/Ziehen verschiebt den Ausschnitt" },
            { control: "Übersichten …", does: "Öffnet die „Rechercheübersicht“ (Pfad-/Beziehungsansicht), die „Personenübersicht“ (manuell angeheftete Funde) oder startet „Canvas als HTML exportieren …“.", hint: "Nur lesende Ansichten bzw. Export" },
            { control: "Canvas-Mitte", does: "Springt zum ursprünglichen Bezugspunkt des Graphen zurück, ohne den Zoomfaktor zu verändern.", hint: "Kein Neuanordnen der Karten" },
            { control: "Rechercheanfang", does: "Zentriert die Ansicht auf die Ausgangskarte (Fallwurzel).", hint: "Praktisch nach weitem Scrollen" },
            { control: "Alles anzeigen", does: "Passt den Zoomfaktor so an, dass alle sichtbaren Karten gleichzeitig im Fenster liegen.", hint: "Tastenkürzel: Strg/⌘ + 0" },
            { control: "⛶ Vollbild öffnen", does: "Maximiert den Canvas auf das gesamte Fenster mit einer kompakten schwebenden Steuerleiste.", hint: "Beenden mit Escape" },
          ],
        },
        {
          id: "vollbild-leiste",
          title: "Zusätzliche Schaltflächen im Canvas-Vollbild",
          rows: [
            { control: "A− / Text 100 % / A+", does: "Verkleinert, setzt zurück oder vergrößert die Schriftgröße auf den Canvas-Karten unabhängig vom Zoom.", hint: "⌘/Strg + Umschalt + (− / 0 / +)" },
            { control: "− / 100 % / ＋", does: "Zoomt aus dem Graphen heraus oder hinein.", hint: "Alternativ Mausrad / Trackpad" },
            { control: "◎ Rechercheübersicht / Personenübersicht / HTML-Export", does: "Direktzugriff auf die Ansichten und den HTML-Export ohne den Vollbildmodus zu verlassen.", hint: "Gleiche Funktion wie im Auswahlmenü" },
            { control: "⌃ Leiste ausblenden / ⌄ einblenden", does: "Versteckt die Vollbild-Leiste für maximale Zeichenfläche und holt sie oben wieder zurück.", hint: "⌘/Strg + Umschalt + L" },
            { control: "Vollbild schließen", does: "Kehrt zur normalen Ansicht mit Kontextleiste zurück.", hint: "Alternativ Escape" },
          ],
        },
        {
          id: "karten-und-kontextmenue",
          title: "Karten-Bedienelemente & Rechtsklick-Menü",
          rows: [
            { control: "＋ (unten rechts) / Rechtsklick auf freie Fläche", does: "Öffnet das Kontextmenü „Im Canvas hinzufügen“ mit Suche, Entitätsvorlagen (z. B. Social-Media-/Zahlungskonten), Basis-Entitäten, „¶ Notiz“, „☑ Checkliste“ und „＋ Datei oder Bild“.", hint: "Platziert neue Elemente an der Klickposition" },
            { control: "4 Verbindungspunkte (Ports)", does: "Erscheinen beim Überfahren einer Karte oben, rechts, unten und links. Ziehen zu einer anderen Karte erstellt eine neue Verbindung bzw. Herleitung.", hint: "Verbindungsklick öffnet Bearbeiten/Lösen/Farbe" },
            { control: "✎ Details bearbeiten", does: "Wählt die Karte aus und öffnet ihre vollständige Detailansicht rechts.", hint: "Funktioniert auch im Zweimonitorbetrieb" },
            { control: "Farbpalette (nur Notizkarten)", does: "Wechselt die Hintergrundfarbe der Notizkarte direkt im Canvas.", hint: "Notiztext direkt in der Karte schreiben" },
            { control: "Beleg(e) ansehen", does: "Öffnet den Reiter „Belege“ dieser Entität, sofern Bilder oder Dokumente hinterlegt sind.", hint: "Zeigt Gesamtanzahl" },
            { control: "✓ Im Bericht / ○ Nur Canvas", does: "Schaltet direkt auf der Karte um, ob diese Entität im Bericht ausgegeben wird. Checklisten bleiben fest auf „Nur Canvas“.", hint: "Synchronisiert sofort mit offenem Bericht" },
            { control: "Größenanfasser (unten rechts in Karte)", does: "Zieht die Karte breiter oder höher, ohne ihren Inhalt zu ändern.", hint: "Nur für die visuelle Canvas-Arbeit" },
            { control: "Verbindung bearbeiten / lösen", does: "Klick auf eine Linie oder Beschriftung erlaubt das Bearbeiten des Beziehungstyps, der Farbe oder das Lösen der Verbindung.", hint: "Unterstützt Haupt- und Zusatzverbindungen" },
            { control: "Checklisten-Buttons", does: "„＋ Aufgabe hinzufügen“, „×“ (Aufgabe löschen) und „Als Vorlage speichern“ verwalten Aufgaben direkt auf der Karte.", hint: "Erscheinen nie im fertigen Bericht" },
          ],
        },
      ],
    },
    {
      id: "details",
      num: "04",
      title: "Entitätsdetails, Verknüpfungen & Falldaten",
      summary: "Alle fünf Reiter der rechten Detailansicht (Daten, Verknüpfung, Bericht, Belege, Canvas), Quellensteuerung und das linke Falldaten-Formular.",
      figure: {
        src: "assets/wiki/04-inspector.png",
        alt: "Canvas mit geöffneter rechter Detailansicht (Inspector) und den fünf Reitern sowie linkem Falldaten-Panel",
        caption: "Abb. 4: Entitätsdetails rechts (5 Reiter) und Falldaten links bei ausgewählter Entität.",
        pins: [
          { n: 1, x: 49.9, y: 11.9, label: "Falldaten-Seitenleiste öffnen" },
          { n: 2, x: 94.3, y: 32.6, label: "Entfernen (Zweistufen-Schutz)" },
          { n: 3, x: 82.1, y: 39.3, label: "Reiter: Daten | Verknüpfung | Bericht | Belege | Canvas" },
          { n: 4, x: 69.1, y: 89.9, label: "Quelle im Bericht anzeigen" },
          { n: 5, x: 93.4, y: 21.4, label: "? Hilfe zu Details" },
          { n: 6, x: 96.2, y: 21.4, label: "Details schließen (×)" },
        ],
      },
      sections: [
        {
          id: "inspector-tabs",
          title: "Kopfzeile & Reiter der Detailansicht",
          rows: [
            { control: "Entfernen → Wirklich entfernen?", does: "Löscht die ausgewählte Karte erst nach einem zweiten bestätigenden Klick (Schutz gegen Fehlklicks).", hint: "Mit Rückgängig (↶) wiederherstellbar" },
            { control: "Reiter „Daten“", does: "Alle fachlichen Felder des gewählten Entitätstyps (z. B. E-Mail, Benutzername, URL, Anschrift), Schnellklassifizierung nach Datei-Import, Quelle, eigene Datenfelder (bis 20) und interne Notizen.", hint: "Leere Zusatzfelder sind eingeklappt" },
            { control: "Reiter „Verknüpfung“", does: "Legt die Hauptverbindung („abgeleitet aus“), zusätzliche Verbindungen und die fachliche Bewertung fest („Nur Existenz / Registrierung“, „mit hoher Wahrscheinlichkeit“, „Eindeutig zugeordnet“).", hint: "Änderungen prüfen abhängige Berichtstexte" },
            { control: "Reiter „Bericht“", does: "Steuert „Im Bericht ausgeben“, „Überschrift im Bericht“, „Text im Bericht“, Bausteine, KI-Überarbeitung sowie den Vergleich bei offenen Änderungsvorschlägen.", hint: "Funktioniert live mit Zweitfenster" },
            { control: "Reiter „Belege“", does: "Verwaltet Abrufdatum, Bilder und angehängte Dokumente samt Beschreibung, Berichtsausgabe-Haken und Drag-and-drop-Upload.", hint: "Nicht bei Notiz-/Checklistenkarten" },
            { control: "Reiter „Canvas“", does: "Passt nur die optische Darstellung der Karte im Graphen an (Farbe, Symbol, Größe, Ausrichtung). Beeinflusst nicht den Bericht.", hint: "Reine Arbeitsansicht" },
          ],
        },
        {
          id: "quelle-und-felder",
          title: "Besondere Bedienelemente in „Daten“ & „Belege“",
          rows: [
            { control: "Was zeigt die Datei? → Übernehmen", does: "Erscheint bei per Drag-and-drop abgelegten Dateien, die noch nicht klassifiziert sind. Wandelt die Karte in den gewünschten Entitätstyp um, ohne Vorschau oder Datei zu verlieren.", hint: "Präzise Typwahl spart Nacharbeit" },
            { control: "Quelle & ☑ Quelle im Bericht anzeigen", does: "Dokumentiert die Recherchequelle. Ist das Feld leer, erscheint keine Ersatzquelle (kein automatisches „Google Mail“). Mit dem Haken blendest du eine dokumentierte Quelle im Bericht aus, ohne sie intern zu löschen.", hint: "Wirkt sofort im Live-Bericht & PDF" },
            { control: "Eigene Datenfelder", does: "Fügt beliebige zusätzliche Name-Wert-Paare hinzu (z. B. Gerätenummer, Aktenhinweis). Jedes Feld kann gezielt ein- oder ausgeblendet werden.", hint: "Bis zu 20 Felder pro Entität" },
            { control: "Abrufdatum & Haken", does: "Speichert Zeitpunkt der Erhebung und steuert ausdrücklich, ob das Abrufdatum im Bericht neben der Quelle ausgegeben wird.", hint: "Abgeschaltet bleibt es intern erhalten" },
            { control: "Vorschau / × / Berichtsausgabe pro Beleg", does: "Ein Klick auf Vorschaubild oder Dateiname öffnet die Großansicht. Das × entfernt die Datei. Der Haken blendet einen Screenshot sofort im Bericht aus oder wieder ein, ohne Größe oder Originaldatei zu verlieren.", hint: "SHA-256 steht direkt unter jedem Anhang" },
          ],
        },
        {
          id: "inspector-bericht",
          title: "Schaltflächen im Reiter „Bericht“",
          rows: [
            { control: "Im Bericht ausgeben", does: "Nimmt die Entität in den Bericht auf oder schließt sie aus (identisch zum Karten-Schalter).", hint: "Original bleibt im Canvas erhalten" },
            { control: "Baustein einfügen …", does: "Öffnet die Auswahl der Formulierungsbausteine und fügt den gewählten Text an der Cursorposition ein.", hint: "Platzhalter selbst prüfen" },
            { control: "Im Dokument öffnen", does: "Springt direkt zu diesem Absatz im geöffneten Live-Bericht (nur im Einzelmonitor-/Entwurfsmodus sichtbar).", hint: "Im Dual-Client ist der Absatz live offen" },
            { control: "Mit KI bearbeiten → Schnellaufträge", does: "„Flüssiger“, „Sachlicher“ und „Wiederholungen vermeiden“ setzen fertige Änderungsaufträge ein; „Vorschlag erstellen“ erzeugt einen prüfbaren Vorschlag ohne den aktuellen Text zu überschreiben.", hint: "Nur sichtbar bei aktivem lokalem Modell" },
            { control: "Notiz als Berichtstext formulieren", does: "Überführt die interne Recherche-Notiz als Vorschlag in den Berichtstext (nur aktiv, wenn eine Notiz existiert).", hint: "Übernahme erfolgt erst nach Prüfung" },
            { control: "Text aus den Falldaten neu erzeugen", does: "Erzeugt den Absatztext frisch aus den aktuellen Entitätsfeldern und Verknüpfungen.", hint: "Vorsicht bei manuellen Umformulierungen" },
          ],
        },
        {
          id: "falldaten",
          title: "Linke Seitenleiste „Falldaten“",
          rows: [
            { control: "Referenznummer / Vorgangsnummer, Gegen, Verantwortliche Person, Organisation", does: "Stammdaten für Briefkopf und Abschnitt „Fallinformationen“ im Bericht.", hint: "Änderungen erscheinen live im Bericht" },
            { control: "Profil laden / speichern", does: "Übernimmt wiederkehrende Bearbeiter-/Organisationsdaten direkt aus einem gespeicherten Profil.", hint: "Verwaltung siehe Kapitel 08" },
            { control: "Informationsgrundlage & Auftrag", does: "Freitextfelder für die Ausgangslage (Aufzählung) und den Rechercheauftrag am Anfang des Berichts.", hint: "Bleiben bei KI-Redaktion geschützt" },
          ],
        },
      ],
    },
    {
      id: "belege",
      num: "05",
      title: "Belege, Bilder & Beleggalerie",
      summary: "Zentrale Übersicht aller Screenshots und Dateien eines Vorgangs, inklusive „Nur Bericht“-Kennzeichnung, Dateivorschau, Zoom und SHA-256-Prüfwert.",
      figure: {
        src: "assets/wiki/05-evidence-gallery.png",
        alt: "Beleggalerie mit Suche, Dateitypfilter, Belegkacheln und Detailseite mit SHA-256",
        caption: "Abb. 5: Beleggalerie eines Vorgangs mit Filter, Detailansicht und Integritätsprüfwert.",
        pins: [
          { n: 1, x: 34.0, y: 23.3, label: "Suche (Dateiname, Karte, Quelle)" },
          { n: 2, x: 73.5, y: 23.3, label: "Dateityp-Filter" },
          { n: 3, x: 89.6, y: 24.4, label: "Trefferzähler" },
          { n: 4, x: 15.2, y: 43.8, label: "Belegkachel (Klick: Details · Doppelklick: Vorschau)" },
          { n: 5, x: 75.3, y: 95.8, label: "Vorschau öffnen" },
          { n: 6, x: 84.6, y: 95.8, label: "Zum Kärtchen / Zum Absatz" },
        ],
      },
      callouts: [
        {
          kind: "rule",
          title: "Unterschied: Entitätsbeleg vs. „Nur Bericht“",
          text: "Fügst du im Bericht über „Bild“ ein Bild bei einer Entität hinzu, wird es fest in den „Belegen“ dieser Entität gespeichert (sichtbar im Canvas, in den Details und im Bericht). Fügst du es bei einem freien Berichtsabschnitt ohne Entitätsbezug hinzu, bleibt es ausschließlich am Abschnitt gespeichert, erscheint nicht im Canvas und wird in der Beleggalerie als „Nur Bericht“ gekennzeichnet.",
        },
      ],
      sections: [
        {
          id: "galerie-funktionen",
          title: "Schaltflächen der Beleggalerie",
          rows: [
            { control: "Suche", does: "Filtert alle Belege des Vorgangs nach Dateiname, zugeordneter Karte, Bildunterschrift oder Quelle.", hint: "Echtzeitfilter" },
            { control: "Dateityp", does: "Beschränkt die Anzeige auf bestimmte Medien (z. B. Bilder, PDF, Office, Text, Videos).", hint: "Zeigt nur vorhandene Typen" },
            { control: "Kachel (Klick / Doppelklick)", does: "Ein Klick öffnet die technischen Details rechts; ein Doppelklick startet sofort die Dateivorschau.", hint: "Unterstützt Tastaturnavigation" },
            { control: "Vorschau / Vorschau öffnen", does: "Öffnet das Vollbild-Vorschaufenster für Bilder, PDFs, Office-/Textdokumente oder Videos.", hint: "Mit Escape schließen" },
            { control: "Zum Kärtchen / Zum Absatz", does: "Schließt die Galerie und springt direkt zur zugehörigen Canvas-Karte oder – bei „Nur Bericht“-Bildern – zum freien Berichtsabschnitt.", hint: "Schnelle Rückverfolgbarkeit" },
          ],
        },
        {
          id: "dateivorschau",
          title: "Schaltflächen in der Dateivorschau",
          rows: [
            { control: "Vorschau-Zoom (− / + / Einpassen)", does: "Skaliert PDF-Seiten oder hochauflösende Screenshots in der Großansicht.", hint: "Nur Anzeige, Datei bleibt unverändert" },
            { control: "Original speichern", does: "Speichert die unveränderte Originaldatei (inkl. identischer SHA-256-Prüfsumme) lokal an einen frei gewählten Ort.", hint: "Verändert keine Bildgröße aus dem Bericht" },
            { control: "× (Schließen)", does: "Beendet die Vorschau und gibt den Fokus sauber an das vorherige Element zurück.", hint: "Alternativ Escape" },
          ],
        },
      ],
    },
    {
      id: "bericht",
      num: "06",
      title: "Live-Berichtseditor, Formatierung & Quellen",
      summary: "Direktes Schreiben im fertigen Dokumentlayout, Gliederung, Abschnittsaktionen, Bildgrößen/-spalten, Formatierungsleiste, Quellenlogik und Exportprüfung.",
      figure: {
        src: "assets/wiki/06-report-editor.png",
        alt: "Live-Berichtseditor mit oberer Werkzeugleiste, Gliederung links, Dokumentpapier und Abschnittsleiste",
        caption: "Abb. 6: Live-Berichtseditor mit Werkzeugleiste, Gliederung, schwebender Abschnittsleiste und Dokumentansicht.",
        pins: [
          { n: 1, x: 5.5, y: 6.1, label: "‹ Zum Canvas" },
          { n: 2, x: 14.0, y: 3.4, label: "Gliederung" },
          { n: 3, x: 23.9, y: 3.4, label: "In eigenem Fenster" },
          { n: 4, x: 36.3, y: 3.4, label: "＋ Einfügen" },
          { n: 5, x: 44.0, y: 3.4, label: "Bausteine" },
          { n: 6, x: 52.1, y: 3.4, label: "KI-Redaktion" },
          { n: 7, x: 18.2, y: 8.7, label: "Exportprüfung" },
          { n: 8, x: 82.1, y: 3.4, label: "Änderungen" },
          { n: 9, x: 92.8, y: 6.1, label: "PDF speichern (.pdf)" },
        ],
      },
      sections: [
        {
          id: "bericht-toolbar",
          title: "Obere Werkzeugleiste im Berichtseditor",
          rows: [
            { control: "‹ Zum Canvas / Fenster schließen", does: "Wechselt zurück zum Canvas (Einzelmonitor) bzw. schließt das ausgelagerte Berichtsfenster erst nach bestätigter Speicherung aller Änderungen.", hint: "Escape schließt zuerst offene Menüs" },
            { control: "Gliederung", does: "Blendet links die ziehbare Dokumentgliederung ein. Per Drag-and-drop oder ↑/↓ änderst du die Reihenfolge, ohne Canvas-Positionen zu verschieben.", hint: "Mit „Reihenfolge zurücksetzen“" },
            { control: "In eigenem Fenster", does: "Öffnet denselben vollständigen Live-Berichtseditor in einem eigenen Zweitfenster neben dem Canvas.", hint: "Siehe Kapitel 07" },
            { control: "＋ Einfügen", does: "Fügt direkt nach dem aktuellen Abschnitt einen neuen freien Absatz, ein Kapitel oder ein Unterkapitel ein (keine neue Canvas-Entität).", hint: "Art jederzeit über „Abschnitt ändern“ anpassbar" },
            { control: "Bausteine", does: "Öffnet die rechte Seitenleiste „Formulierungsbausteine“ mit den Reitern „Alle“, „Favoriten“ und „Zuletzt“ sowie „Verwalten“, „+ Neuer Baustein“, „★“, „Kopieren“ und „Einfügen“.", hint: "Breite per Trennlinie anpassbar" },
            { control: "KI-Redaktion", does: "Öffnet die lokale KI-Redaktion für den gesamten Bericht oder ausgewählte Abschnitte (mit Vorschau und manueller Übernahme).", hint: "Siehe Kapitel 10" },
            { control: "↶ / ↷", does: "Rückgängig und Wiederholen für Berichtstexte, Formatierungen, Bildgrößen und Reihenfolgen.", hint: "Im Zweimonitorbetrieb über beide Fenster" },
            { control: "Einstellungen ▾", does: "Bündelt „Kopfzeile & Logo“, „Profile verwalten“, „Exporteinstellungen“, „Handbuch zum Berichtseditor“ und „Zu den Vorgängen“.", hint: "Verhindert überladene Leisten" },
            { control: "Exportprüfung", does: "Prüft den Bericht vor dem Export auf offene Hinweise, fehlende Angaben, ungeprüfte Änderungen und Quellenstatus.", hint: "Mit Filter-Schaltflächen" },
            { control: "Änderungen", does: "Öffnet das gemeinsame Fenster „Änderungen“ mit allen offenen Recherche-Aktualisierungen und Änderungsvorschlägen für den Bericht. Enthält den Schalter „Änderungsprüfung aktiv“ sowie „Alle offenen Texte bestätigen“.", hint: "Schützt manuelle Berichtstexte" },
            { control: "Änderungsprüfung aktiv / Alle offenen Texte bestätigen", does: "Ausgeschaltet bleiben bestehende Berichtstexte bei Rechercheänderungen automatisch bestätigt (KI-Prüfung bleibt aktiv; Exportprüfung zeigt einen Info-Hinweis). „Alle offenen Texte bestätigen“ hakt alle offenen Recherche-Texte auf einmal ab, ohne ein Wort zu verändern. Auch eigenes direktes Tippen und Verlassen eines Absatzes bestätigt diesen Absatz automatisch.", hint: "Auch unter Exporteinstellungen verfügbar" },
            { control: "PDF speichern (.pdf)", does: "Synchronisiert erst alle offenen Eingaben (bis zu 15 s) und erstellt dann die PDF über den nativen Speicherdialog. Regulärer Text bleibt durchsuchbarer Vektor-Text.", hint: "Unterstützt auch RTL/Arabisch/CJK/Emojis" },
          ],
        },
        {
          id: "abschnittsleiste",
          title: "Schwebende Abschnittsleiste & Menü „Mehr ▾“",
          rows: [
            { control: "Details", does: "Öffnet die vollständigen Entitätsdetails direkt in der Seitenleiste neben dem Bericht. Änderungen an Stammdaten, Quelle oder Bildern synchronisieren live in den Canvas.", hint: "Nur bei Entitätsabschnitten" },
            { control: "Mit KI", does: "Öffnet die KI-Überarbeitung gezielt für diesen Abschnitt.", hint: "Verändert niemals Recherchefakten" },
            { control: "Bild", does: "Fügt direkt hier ein Bild hinzu. Bei Entitäten landet es unter „Belege“, bei freien Abschnitten als „Nur Bericht“-Bild ohne Canvas-Karte.", hint: "Sofort sichtbar und per ↶ rückgängig" },
            { control: "Einfügen", does: "Fügt einen neuen freien Absatz oder ein Kapitel direkt unter diesem Abschnitt ein.", hint: "Reine Berichtsstruktur" },
            { control: "Mehr ▾ → Canvas-Ausschnitt", does: "Zeigt die direkte Umgebung der Entität (direkter Vorgänger oder ganzer Pfad) als kompakten Ausschnitt in der Seitenleiste.", hint: "Zoombar mit − / + / Einpassen" },
            { control: "Mehr ▾ → Im Canvas zeigen", does: "Hebt die Entität im Canvas hervor und zentriert sie. Im Zweimonitorbetrieb bleibt das Berichtsfenster dabei offen!", hint: "Funktioniert auch ohne Auswahl-Sync" },
            { control: "Mehr ▾ → Berichtstext prüfen", does: "Öffnet die Freigabeprüfung bei geänderter Recherchegrundlage (zeigt alte und neue Angaben zum Vergleich).", hint: "Schützt manuelle Texte" },
            { control: "Mehr ▾ → Entwurf bearbeiten", does: "Öffnet den klassischen Absatz-Editor mit Notiz- und Redaktionsfunktionen in der Seitenleiste.", hint: "Alternative zur Direktbearbeitung" },
            { control: "Mehr ▾ → Nach oben / Nach unten", does: "Verschiebt den Abschnitt im Bericht eine Position nach oben oder unten.", hint: "Canvas-Positionen bleiben unverändert" },
            { control: "Mehr ▾ → Aus Bericht entfernen / Absatz entfernen", does: "Blendet eine Entität im Bericht aus (sie bleibt im Canvas erhalten) oder löscht einen freien Berichtsabsatz.", hint: "Mit Rückgängig (↶) sofort umkehrbar" },
          ],
        },
        {
          id: "formatierung-und-bilder",
          title: "Textformatierung, Bildwerkzeuge & Quellenhinweise",
          rows: [
            { control: "Formatierungsleiste (bei Textmarkierung)", does: "B (Fett), I (Kursiv), U (Unterstreichen), S (Durchstreichen), • (Aufzählung), 1. (Nummerierte Liste), ⇤/⇥ (Aus-/Einrücken), Tx (Formatierung entfernen) sowie 5 Textmarker (Gelb, Grün, Blau, Rosa, Orange).", hint: "Strg/⌘ + B / I / U · Tab in Listen" },
            { control: "Schnellmenü (bei Textmarkierung)", does: "„Kopieren“, „KI-Formulierungsvorschlag“ (formuliert nur die Markierung um) und „Als Baustein speichern“.", hint: "Erfordert keine Umformulierung des ganzen Absatzes" },
            { control: "Bildwerkzeuge (Klick auf Abbildung)", does: "− / + (Breite in 5-%-Schritten von 25 % bis 100 %), „Standard“ (Größe zurücksetzen), seitlicher Zieh-Anfasser, Spaltenanzahl (1 / 2 / 3 Bilder pro Reihe), „Entfernen“ und × (Schließen).", hint: "Größe bleibt beim Ein-/Ausblenden erhalten" },
            { control: "Exporteinstellungen", does: "„Confidence anzeigen“, „Änderungsprüfung für Berichtstexte“, „Kapitel nummerieren“, „Unterkapitel nummerieren“, „Entitätsüberschriften nummerieren“, „Kapitel auf neuer Seite beginnen“ und „Anlagenverzeichnis aufnehmen“.", hint: "Gilt identisch für Live-Ansicht & PDF" },
            { control: "Quellenhinweis bei offener Änderung", does: "Bleibt wegen der Freigabelogik noch eine frühere angenommene Quelle sichtbar, zeigt TraceLine eine gelbe Infozeile mit „Änderung prüfen“ und „Quelle ausblenden“.", hint: "Keine stillschweigende Übernahme" },
          ],
        },
      ],
    },
    {
      id: "zweimonitor",
      num: "07",
      title: "Zweimonitorbetrieb (Canvas + Berichtsfenster)",
      summary: "Arbeiten mit dem vollständigen Recherche-Canvas auf Bildschirm 1 und dem vollständigen Live-Berichtseditor auf Bildschirm 2 – sicher synchronisiert über eine zentrale Datenhaltung.",
      figure: {
        src: "assets/wiki/07-dual-monitor.png",
        alt: "Ausgelagertes Berichtsfenster im Zweimonitorbetrieb mit Auswahl synchronisieren und Fenster schließen",
        caption: "Abb. 7: Eigenständiges Berichtsfenster für den zweiten Monitor (vollständiger Live-Berichtseditor).",
        pins: [
          { n: 1, x: 6.5, y: 6.1, label: "Fenster schließen" },
          { n: 2, x: 27.3, y: 3.4, label: "☑ Auswahl synchronisieren" },
          { n: 3, x: 35.7, y: 3.4, label: "? Hilfe zum Zweimonitorbetrieb" },
          { n: 4, x: 56.7, y: 3.4, label: "KI-Redaktion" },
          { n: 5, x: 92.8, y: 6.1, label: "PDF speichern (.pdf)" },
          { n: 6, x: 59.8, y: 27.3, label: "Live-Dokumentfläche" },
        ],
      },
      callouts: [
        {
          kind: "safety",
          title: "Eine zentrale Datenhaltung – niemals zwei Speicherstände",
          text: "Das Hauptfenster (Canvas) ist die einzige maßgebliche Datenhaltung und Speicherstelle. Das Berichtsfenster sendet gezielte Änderungsnachrichten mit Revisionsprüfung an das Hauptfenster. Belegdaten werden streng nach Vorgang, Arbeitsbereich und SHA-256-Prüfsumme getrennt.",
        },
        {
          kind: "tip",
          title: "Wichtiger Unterschied: Daten- vs. Auswahl-Synchronisierung",
          text: "Die Datensynchronisierung (Bilder, Quellen, Confidence, Texte, Details) ist immer aktiv. Der Haken „Auswahl synchronisieren“ steuert ausschließlich, ob ein Klick auf eine Karte zum Berichtsabschnitt scrollt (und umgekehrt). Das Abschalten stoppt niemals die Live-Datenübertragung.",
        },
      ],
      sections: [
        {
          id: "dual-controls",
          title: "Spezielle Bedienelemente im Zweimonitorbetrieb",
          rows: [
            { control: "Bericht in eigenem Fenster öffnen / In eigenem Fenster", does: "Öffnet den vollständigen Berichtseditor in einem zweiten nativen Fenster (macOS & Windows) oder Browser-Popup. Ein zweites paralleles Berichtsfenster wird verhindert.", hint: "Funktioniert auch auf einem Monitor" },
            { control: "☑ Auswahl synchronisieren", does: "Hebt beim Klicken im Canvas den passenden Abschnitt im Bericht hervor (und umgekehrt). Während aktiver Texteingabe erfolgt kein störender Fokuswechsel.", hint: "Frei abschaltbar für unabhängige Navigation" },
            { control: "Fenster schließen", does: "Bestätigt zunächst alle offenen Änderungen mit dem Hauptfenster und schließt dann nur das Berichtsfenster. Der Canvas bleibt geöffnet.", hint: "Kein Verlust des letzten Tastendrucks" },
            { control: "Im Canvas zeigen (aus „Mehr ▾“)", does: "Wählt und zentriert die Entität im Canvas-Fenster – auch bei deaktivierter Auswahl-Synchronisierung – und lässt das Berichtsfenster geöffnet.", hint: "Schneller Quersprung" },
            { control: "Speicherschutz-Dialog bei Verzögerung", does: "Reagiert ein Fenster ausnahmsweise verzögert, schützt der Dialog offene Texte mit: „Erneut versuchen“, „Zum Bericht“, „Abbrechen“ und „Ohne Berichtsfenster fortfahren“.", hint: "Erscheint nur bei echtem Konflikt/Timeout" },
          ],
        },
        {
          id: "dual-sync-regeln",
          title: "Bidirektionale Live-Synchronisierung im Überblick",
          rows: [
            { control: "Canvas → Bericht (Darstellung)", does: "Bild ab-/anwählen, Quelle ausblenden, Abrufdatum an/aus, Confidence und Entität ein-/ausschließen wirken unmittelbar – auch wenn das Berichtsfenster keinen Fokus hat.", hint: "Cursor, Textauswahl & Bildgrößen bleiben erhalten" },
            { control: "Canvas → Bericht (Recherchefakten)", does: "Änderungen an z. B. E-Mail-Adresse, Benutzernamen, Quelle oder Verknüpfung lösen sofort einen prüfbaren Änderungsvorschlag aus, ohne manuelle Texte zu überschreiben.", hint: "Im Bericht & unter „Details“ prüfbar" },
            { control: "Bericht → Canvas (Details)", does: "Änderungen über den Bericht-Button „Details“ (Stammdaten, Quelle, Bilder, Zusatzfelder) aktualisieren sofort die Canvas-Karte und den Inspector.", hint: "Reine Text-/Layoutänderungen ändern den Canvas nicht" },
            { control: "PDF-Export aus dem Berichtsfenster", does: "Wartet zunächst auf die bestätigte Synchronisierung aller letzten Eingaben (inkl. langer nativer Speicherdialoge ohne vorzeitige Abbruchwarnung).", hint: "Verhindert veralteten Exporttext" },
          ],
        },
      ],
    },
    {
      id: "einstellungen",
      num: "08",
      title: "Einstellungen, Profile, Kopfzeilen & Vorlagen",
      summary: "Textgenerierung, lokale Sprachmodelle, wiederkehrende Briefkopf-Profile, Logo, Formulierungsbausteine und eigene Vorgangsvorlagen.",
      figure: {
        src: "assets/wiki/08-settings.png",
        alt: "Einstellungsdialog mit Textgenerierung, lokalem Sprachmodell, Modellstatus und Dokumentationsmodell",
        caption: "Abb. 8: Lokale Einstellungen für Textgenerierung und Offline-Sprachmodelle (GGUF).",
        pins: [
          { n: 1, x: 50.0, y: 29.9, label: "Textgenerierung (Regelbasiert / Lokales Modell)" },
          { n: 2, x: 67.1, y: 47.0, label: "Modellstatus-Anzeige" },
          { n: 3, x: 30.7, y: 82.1, label: "Modell auswählen" },
          { n: 4, x: 41.7, y: 82.1, label: "Modell testen" },
          { n: 5, x: 52.6, y: 82.1, label: "Modell entfernen" },
          { n: 6, x: 50.0, y: 90.6, label: "Dokumentationsmodell (optional)" },
        ],
      },
      sections: [
        {
          id: "einstellungen-dialog",
          title: "Schaltflächen im Dialog „Einstellungen“",
          rows: [
            { control: "Textgenerierung", does: "Wählt zwischen „Regelbasiert“ (schnell, deterministisch, ohne LLM) und „Lokales Sprachmodell“ (lokale GGUF-Datei). Gilt erst für die nächste ausdrücklich gestartete Generierung.", hint: "Bestehende Texte bleiben unverändert" },
            { control: "Modell auswählen", does: "Wählt eine lokal gespeicherte .gguf-Modelldatei (z. B. Gemma 4 12B Q4_K_M) für OSINT-Berichtsfunktionen aus.", hint: "Vollständig offline" },
            { control: "Modell testen", does: "Prüft den lokalen KI-Worker mit dem gewählten Modell und meldet Verfügbarkeit sowie Antwortzeit.", hint: "Aktiv, sobald ein Modell gewählt ist" },
            { control: "Modell entfernen", does: "Trennt das gewählte Modell aus den Einstellungen (löscht die Datei selbst nicht von der Festplatte).", hint: "Danach wird regelbasiert gearbeitet" },
            { control: "Dokumentationsmodell auswählen / Entfernen", does: "Optionales separates Modell ausschließlich für Dokumentationsfälle (empfohlen ab 32 GB RAM, z. B. Gemma 4 26B-A4B). OSINT-Fälle nutzen weiter das Hauptmodell.", hint: "Leer = Hauptmodell wird genutzt" },
          ],
        },
        {
          id: "profile",
          title: "Profile verwalten & Kopfzeile / Logo",
          rows: [
            { control: "Profil anlegen / duplizieren / löschen", does: "Speichert wiederkehrende Behörden-/Teamdaten (Organisation, Abteilung, Bearbeiter, Durchwahl, Briefkopf-Zeilen, Logo) für neue Vorgänge.", hint: "Erreichbar über „Verwalten“ oder Bericht → „Einstellungen ▾“" },
            { control: "Kopfzeile & Logo → Logo wählen / entfernen", does: "Legt das Logo und die Kopfzeilenfelder des aktuellen Berichts fest (mit Live-Aktualisierung im Dokument und im PDF).", hint: "Erscheint oben auf Seite 1" },
            { control: "Als neues Profil speichern", does: "Speichert die aktuell im Bericht eingestellte Kopfzeile direkt als wiederverwendbares Profil.", hint: "Ideal für mehrere Referate/Teams" },
          ],
        },
        {
          id: "bausteine",
          title: "Formulierungsbausteine & Vorlagen",
          rows: [
            { control: "Suche & Kategorie", does: "Filtert gespeicherte Textbausteine nach Titel, Kategorie oder Inhalt.", hint: "Global über alle Arbeitsbereiche" },
            { control: "★ / ☆ (Favorit)", does: "Markiert häufig genutzte Bausteine als Favorit, damit sie im Bericht oben unter „Favoriten“ erscheinen.", hint: "Synchron mit der Bericht-Seitenleiste" },
            { control: "Neuer Baustein / Ersten Baustein anlegen", does: "Erstellt einen Baustein mit Titel, Kategorie und Text. Platzhalter wie [Datum] oder [Dienst] werden beim Einfügen bewusst nicht automatisch geraten.", hint: "Doppelklick/Klick zum Bearbeiten" },
            { control: "Eigene Vorlagen & Checklisten-Vorlagen", does: "Öffnest du über „Mehr“ in der Kopfleiste. Erlaubt Bearbeiten, Umbenennen, Löschen sowie Import/Export von Checklisten als JSON.", hint: "Enthält keine personenbezogenen Falldaten" },
          ],
        },
      ],
    },
    {
      id: "dokumentation",
      num: "09",
      title: "Dokumentationsmodus",
      summary: "Alternativer Vorgangsmodus für Akten- und Anlagendokumentationen mit Kärtchen, Blöcken, automatischen Dateiinhalt-Vorschlägen und Dokumentationsbericht.",
      figure: {
        src: "assets/wiki/09-documentation.png",
        alt: "Dokumentationsmodus mit Kärtchen, Verbindungen und Detailansicht für Blöcke und Dateiinhalt",
        caption: "Abb. 9: Dokumentationsmodus mit Kärtchen-Canvas und strukturierten Blöcken.",
        pins: [
          { n: 1, x: 21.8, y: 11.9, label: "Modus-Kennzeichnung „Dokumentation“" },
          { n: 2, x: 50.0, y: 49.4, label: "Dokumentations-Kärtchen" },
          { n: 3, x: 68.2, y: 47.3, label: "Im Bericht ausgeben (Kärtchen)" },
          { n: 4, x: 82.1, y: 39.3, label: "Reiter: Daten | Belege | Canvas" },
          { n: 5, x: 82.1, y: 92.0, label: "Formatierte Kärtchen-Notiz & Blöcke" },
        ],
      },
      sections: [
        {
          id: "doku-karten",
          title: "Kärtchen, Blöcke & eigenes Vokabular",
          rows: [
            { control: "Erstes Kärtchen anlegen / Dateien ablegen", does: "Startet die Falldokumentation auf einem leeren Canvas. Jede abgelegte Datei wird automatisch zu einem Kärtchen mit Anlagennummer.", hint: "Rechtsklick bietet Kärtchen, Notiz, Checkliste, Person, Datei" },
            { control: "Im Bericht ausgeben (Kärtchen)", does: "Schaltet ein einzelnes Kärtchen im Dokumentationsbericht ein oder aus. Pfeile über ausgeblendete Kärtchen verbinden direkt zum nächsten.", hint: "Schalter auch direkt auf der Karte" },
            { control: "＋ Block hinzufügen / ↑ / ↓ / Block entfernen", does: "Strukturiert ein Kärtchen in mehrere sortierbare Inhaltsblöcke.", hint: "Zweistufen-Schutz beim Entfernen" },
            { control: "Hinzufügen / Umbenennen / Löschen (Kategorien)", does: "Verwaltet eigene Begriffe/Kategorien direkt innerhalb des Vorgangs.", hint: "Löschen zeigt Anzahl betroffener Kärtchen" },
          ],
        },
        {
          id: "doku-dateiinhalt",
          title: "Dateiinhalt & Dokumentationsbericht",
          rows: [
            { control: "Erneut lesen", does: "Liest den Textinhalt der angehängten Datei erneut aus (z. B. nach Anpassungen oder fehlgeschlagenem Erstlauf).", hint: "Vollständig lokal" },
            { control: "Datum übernehmen / ＋ Person", does: "Übernimmt im Dateiinhalt erkannte Datums- oder Personenhinweise per Klick ins Kärtchen.", hint: "Keine automatische Übernahme ohne Klick" },
            { control: "Anlage auswählen / Übernehmen / Trotz Hinweis übernehmen / Verwerfen / Wieder anbieten", does: "Steuert im Dokumentationsbericht die einzelnen Absätze, manuelle Entwürfe sowie KI-Vorschläge. Abgelehnte Absätze bleiben einsehbar und können wieder angeboten werden.", hint: "KI-Vorschlag verdrängt keinen eigenen Entwurf" },
          ],
        },
      ],
    },
    {
      id: "lokale-ki",
      num: "10",
      title: "Lokale KI & Faktenprüfung",
      summary: "Vollständig offline arbeitende Formulierungshilfen, GGUF-Modelle, Abbruch-/Übernahme-Ablauf und klare Grenzen der fachlichen Endkontrolle.",
      callouts: [
        {
          kind: "safety",
          title: "Datenschutz & Endkontrolle",
          text: "Sämtliche KI-Aufrufe laufen ausschließlich über den lokalen Worker auf deinem Gerät – ohne Internetverbindung und ohne Cloud-Fallback. Die KI darf keine neuen Tatsachen oder stärkere Zuordnungen erfinden; die fachliche Endkontrolle liegt immer beim Sachbearbeiter.",
        },
      ],
      sections: [
        {
          id: "ki-einstiege",
          title: "Alle KI-Schaltflächen & ihre Wirkung",
          rows: [
            { control: "Mit KI bearbeiten → Vorschlag erstellen (Inspector)", does: "Erstellt einen Umformulierungsvorschlag für genau diese Entität anhand des Änderungsauftrags oder der Schnellaufträge („Flüssiger“, „Sachlicher“, „Wiederholungen vermeiden“).", hint: "Originaltext bleibt bis zur Übernahme erhalten" },
            { control: "Notiz als Berichtstext formulieren", does: "Bereitet interne Recherche-Notizen als sachlichen Formulierungsvorschlag auf.", hint: "Zuerst immer als Vorschlag" },
            { control: "KI-Formulierungsvorschlag (Textmarkierung)", does: "Formuliert im Live-Bericht ausschließlich die markierte Textstelle um. Mit „Neuer Vorschlag“, „Kopieren“ oder „Übernehmen“.", hint: "Ideal für Feinschliff" },
            { control: "KI-Redaktion → Gesamter Bericht / Ausgewählte Abschnitte", does: "Erzeugt gebündelte Vorschläge für mehrere Abschnitte, inklusive optionaler Einleitung/Abschluss.", hint: "Fortschrittsanzeige mit verstrichener Zeit" },
            { control: "Generierung abbrechen", does: "Beendet den laufenden lokalen Modellprozess sauber. Es wird nichts automatisch übernommen.", hint: "Jederzeit während des Laufs möglich" },
            { control: "Übernehmen / Trotz Hinweis übernehmen / Alle geprüften Vorschläge übernehmen", does: "Übernimmt einzelne oder alle fehlerfrei geprüften Vorschläge. Bei einem Prüfhinweis ist eine bewusste zweite Bestätigung nötig.", hint: "„Verwerfen“ schließt ohne Änderung" },
            { control: "Reihenfolge wiederherstellen", does: "Erscheint, falls du Abschnitte umsortiert hast, während KI-Vorschläge noch offen waren.", hint: "Verhindert falsche Absatz-Zuordnung" },
          ],
        },
      ],
    },
    {
      id: "export-sicherung",
      num: "11",
      title: "Export, Weitergabe & Sicherung",
      summary: "Unterschiede zwischen PDF-Export, DOCX-Export, HTML-Export, .json-Sicherung, Weitergabe-ZIP und Vollsicherung.",
      sections: [
        {
          id: "export-arten",
          title: "Berichts- und Canvas-Exporte",
          rows: [
            { control: "PDF speichern (.pdf)", does: "Erstellt den finalen Bericht mit identischem Layout wie im Live-Dokument. Lateinische Texte bleiben scharfer, durchsuchbarer Vektor-Text; nicht-lateinische und rechtsläufige Schriften (z. B. Arabisch, Hebräisch, CJK, Emojis) werden hochauflösend und ohne Fehler eingebettet.", hint: "Synchronisiert vor dem Export mit dem Hauptfenster" },
            { control: "DOCX-Export (Word)", does: "Erstellt eine bearbeitbare Word-Datei inklusive Gliederung, Bildern, Formatierungen und optionalem Anlagenverzeichnis.", hint: "Ideal für nachgelagerte Behördenvorlagen" },
            { control: "Canvas als HTML exportieren …", does: "Erzeugt eine eigenständige, lesbare HTML-Datei des Recherche-Canvas zum Ansehen im Browser.", hint: "Erreichbar über „Übersichten …“ oder Vollbild" },
            { control: "Exportprüfung", does: "Prüft vor der Ausgabe auf offene Änderungsvorschläge, fehlende Quellenangaben oder ungeprüfte Verknüpfungen.", hint: "Verhindert versehentlich veraltete PDFs" },
          ],
        },
        {
          id: "sicherung-vergleich",
          title: "Sicherungs- und Übergabeformate im Vergleich",
          rows: [
            { control: "Vorgang sichern (.json)", does: "Sichert genau einen geöffneten Vorgang als JSON-Datei (ohne externes ZIP-Container-Format).", hint: "Mehr → Vorgang sichern (.json)" },
            { control: "Für anderen Rechner speichern (Weitergabe-ZIP)", does: "Verpackt einen einzelnen Vorgang samt sämtlicher Belegdateien, Bilder, „Nur Bericht“-Abbildungen und SHA-256-Prüfwerten für einen anderen Rechner.", hint: "Vorgangskarte → •••" },
            { control: "Vorgänge sichern / wiederherstellen (Vollsicherung)", does: "Erstellt oder lädt ein Komplett-Backup aller Vorgänge, Profile, Bausteine und Arbeitsbereiche.", hint: "Übersicht → Verwalten" },
            { control: "An Kollegen übergeben", does: "Überträgt den Vorgang ohne Exportdatei direkt an einen anderen Bearbeiter/Arbeitsbereich auf demselben Rechner.", hint: "Vorgangskarte → •••" },
          ],
        },
      ],
    },
    {
      id: "tastenkuerzel",
      num: "12",
      title: "Tastenkürzel & Fehlerbehebung",
      summary: "Alle wichtigen Tastenkombinationen für macOS (⌘) und Windows (Strg) sowie schnelle Hilfe bei häufigen Fragen.",
      sections: [
        {
          id: "shortcuts",
          title: "Tastenkürzel (macOS & Windows)",
          rows: [
            { control: "F1", does: "Öffnet dieses Wiki kontextsensitiv zum aktuell sichtbaren Bereich (Canvas, Details, Einstellungen, Bericht, Zweimonitor).", hint: "Funktioniert auch über offenen Dialogen" },
            { control: "Escape", does: "Schließt schrittweise: erst Bild-Lightbox → Wiki / Dialog → offenes Menü → Seitenleiste → Auswahl / Vollbild. Im Berichtseditor wird das Dokument nie versehentlich geschlossen.", hint: "Ein Schritt zurück pro Tastendruck" },
            { control: "⌘ / Strg + Z", does: "Rückgängig (außer innerhalb fokussierter Textfelder mit eigenem Browser-Undo).", hint: "Global im Canvas & Bericht" },
            { control: "⌘ / Strg + Umschalt + Z · ⌘ / Strg + Y", does: "Wiederholen.", hint: "Global im Canvas & Bericht" },
            { control: "⌘ / Strg + F", does: "Springt direkt in die Knotensuche des Canvas.", hint: "Im Canvas-Modus" },
            { control: "⌘ / Strg + A · ⌘ / Strg + D", does: "Alle sichtbaren Karten auswählen / Auswahl duplizieren.", hint: "Im Canvas außerhalb von Textfeldern" },
            { control: "⌘ / Strg + C / V", does: "Ausgewählte Karten duplizieren bzw. Dateien/Screenshots direkt aus der Zwischenablage auf den Canvas einfügen.", hint: "Zwischenablage nutzt nur ein internes Token" },
            { control: "Leertaste gedrückt halten + Ziehen", does: "Verschiebt den Canvas-Ausschnitt (Hand-Werkzeug).", hint: "Im Canvas außerhalb von Textfeldern" },
            { control: "Entf / Backspace", does: "Löscht ausgewählte Entität(en) nach Sicherheitsabfrage.", hint: "Im Canvas außerhalb von Textfeldern" },
            { control: "⌘ / Strg + 0", does: "Alle sichtbaren Karten einpassen („Alles anzeigen“).", hint: "Canvas & Vollbild" },
            { control: "⌘ / Strg + Umschalt + (+ / − / 0)", does: "Textgröße der Canvas-Karten vergrößern, verkleinern oder auf 100 % zurücksetzen.", hint: "Canvas & Vollbild" },
            { control: "⌘ / Strg + Umschalt + L", does: "Blendet die schwebende Leiste im Canvas-Vollbild ein oder aus.", hint: "Nur im Vollbildmodus" },
            { control: "⌘ / Strg + B / I / U", does: "Markierten Berichtstext Fett, Kursiv oder Unterstrichen formatieren.", hint: "Im Live-Berichtseditor" },
            { control: "Tab / Umschalt + Tab (in Listen)", does: "Listeneintrag im Live-Bericht einrücken oder ausrücken.", hint: "Sonst regulärer Fokuswechsel" },
          ],
        },
        {
          id: "faq",
          title: "Häufige Fragen & Fehlerbehebung",
          rows: [
            { control: "Warum erscheint eine alte Quelle noch im Bericht?", does: "Wegen der Freigabelogik wird bei offenen Rechercheänderungen zunächst die früher angenommene Quelle beibehalten. Klicke auf „Änderung prüfen“, blende sie über „Quelle ausblenden“ (bzw. unter Daten → „Quelle im Bericht anzeigen“) aus oder deaktiviere bei Bedarf die „Änderungsprüfung“.", hint: "Verhindert stillschweigende Faktenänderung" },
            { control: "Änderung im Canvas wird im Berichtsfenster nicht sichtbar?", does: "Datensynchronisierung ist immer aktiv – auch wenn „Auswahl synchronisieren“ aus ist. Prüfe, ob beide Fenster denselben Vorgang anzeigen und kein Hinweisbanner wegen fehlender Verbindung oben im Berichtsfenster steht.", hint: "Bei Bedarf „Erneut versuchen“" },
            { control: "„Änderungen werden noch gespeichert“-Dialog beim Beenden", does: "Tritt auf, wenn das Berichtsfenster eine letzte Texteingabe noch nicht bestätigt hat. Nutze „Erneut versuchen“ oder „Zum Bericht“, um deine Eingabe zu sichern.", hint: "Schützt gegen Textverlust" },
            { control: "Lokales Modell reagiert nicht / nicht gefunden", does: "Prüfe unter Einstellungen → „Modell testen“, ob die GGUF-Datei noch am ursprünglichen Pfad liegt und ausreichend RAM frei ist. Du kannst jederzeit auf „Regelbasiert“ umschalten.", hint: "Vorhandene Texte bleiben erhalten" },
            { control: "Arabischer oder mehrsprachiger Text in der PDF", does: "TraceLine erkennt nicht-lateinische und rechtsläufige Zeichen automatisch und bettet diese Absätze hochauflösend ein. Regulärer deutscher/lateinischer Text bleibt durchsuchbarer Vektor-Text.", hint: "Kein zusätzliches Schriftpaket nötig" },
          ],
        },
      ],
    },
  ];

  const wikiState = {
    chapterId: WIKI_CHAPTERS[0].id,
    query: "",
    activePin: null,
    returnFocus: null,
    lightboxPin: null,
  };

  function wikiElements() {
    return {
      overlay: document.getElementById("wikiOverlay"),
      nav: document.getElementById("wikiNav"),
      content: document.getElementById("wikiContent"),
      search: document.getElementById("wikiSearchInput"),
      close: document.getElementById("closeWikiButton"),
      lightbox: document.getElementById("wikiLightbox"),
      lightboxCaption: document.getElementById("wikiLightboxCaption"),
      lightboxFrame: document.getElementById("wikiLightboxFrame"),
      closeLightbox: document.getElementById("closeWikiLightboxButton"),
    };
  }

  function escapeWiki(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  function chapterSearchText(chapter) {
    const parts = [chapter.title, chapter.summary];
    if (chapter.figure) {
      parts.push(chapter.figure.caption, ...chapter.figure.pins.map((p) => p.label));
    }
    for (const c of chapter.callouts || []) parts.push(c.title, c.text);
    for (const s of chapter.sections || []) {
      parts.push(s.title);
      for (const r of s.rows || []) parts.push(r.control, r.does, r.hint || "");
    }
    return parts.join(" ").toLocaleLowerCase("de-DE");
  }

  function countMatches(chapter, normalizedQuery) {
    if (!normalizedQuery) return 0;
    const terms = normalizedQuery.split(/\s+/).filter(Boolean);
    let hits = 0;
    const check = (text) => {
      const low = String(text || "").toLocaleLowerCase("de-DE");
      if (terms.every((t) => low.includes(t))) hits += 1;
    };
    check(`${chapter.title} ${chapter.summary}`);
    for (const s of chapter.sections || []) {
      for (const r of s.rows || []) check(`${r.control} ${r.does} ${r.hint || ""}`);
    }
    if (!hits && terms.every((t) => chapterSearchText(chapter).includes(t))) hits = 1;
    return hits;
  }

  function chapterMatches(chapter, normalizedQuery) {
    if (!normalizedQuery) return true;
    const hay = chapterSearchText(chapter);
    return normalizedQuery.split(/\s+/).filter(Boolean).every((term) => hay.includes(term));
  }

  function renderNav() {
    const els = wikiElements();
    if (!els.nav) return;
    const q = wikiState.query.trim().toLocaleLowerCase("de-DE");
    const items = WIKI_CHAPTERS.map((ch) => {
      const matches = chapterMatches(ch, q);
      const count = q ? countMatches(ch, q) : 0;
      const active = ch.id === wikiState.chapterId;
      return `<button type="button" class="wiki-nav-item${active ? " is-active" : ""}${q && !matches ? " is-dimmed" : ""}" data-wiki-chapter="${escapeWiki(ch.id)}" aria-current="${active ? "page" : "false"}">
        <span class="wiki-nav-num">${escapeWiki(ch.num)}</span>
        <span class="wiki-nav-title">${escapeWiki(ch.title)}</span>
        ${q && count ? `<span class="wiki-nav-badge" aria-label="${count} Treffer">${count}</span>` : ""}
      </button>`;
    });
    els.nav.innerHTML = items.join("");
  }

  function renderFigure(figure, interactive = true) {
    if (!figure) return "";
    const pins = (figure.pins || []).map((pin) => {
      const active = interactive && wikiState.activePin === pin.n ? " is-active" : "";
      return `<button type="button" class="wiki-pin${active}" data-wiki-pin="${pin.n}" style="left:${pin.x}%;top:${pin.y}%;" title="${escapeWiki(`${pin.n}: ${pin.label}`)}" aria-label="${escapeWiki(`Nummer ${pin.n}: ${pin.label}`)}">${pin.n}</button>`;
    }).join("");
    const legend = interactive && figure.pins?.length
      ? `<ol class="wiki-legend">${figure.pins.map((pin) => `<li><button type="button" class="wiki-legend-item${wikiState.activePin === pin.n ? " is-active" : ""}" data-wiki-legend="${pin.n}"><span class="wiki-legend-num">${pin.n}</span><span>${escapeWiki(pin.label)}</span></button></li>`).join("")}</ol>`
      : "";
    return `<figure class="wiki-figure">
      <div class="wiki-figure-stage">
        <img src="${escapeWiki(figure.src)}" alt="${escapeWiki(figure.alt)}" loading="lazy" />
        ${pins}
        ${interactive ? `<button type="button" class="wiki-zoom-button" data-wiki-zoom aria-label="Beispielbild vergrößern">⤢ Vergrößern</button>` : ""}
      </div>
      <figcaption>${escapeWiki(figure.caption)}</figcaption>
      ${legend}
    </figure>`;
  }

  function highlightMatches(text, query) {
    const safe = escapeWiki(text);
    const terms = query.trim().split(/\s+/).filter((t) => t.length >= 2);
    if (!terms.length) return safe;
    const escapedTerms = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return safe.replace(new RegExp(`(${escapedTerms.join("|")})`, "gi"), "<mark>$1</mark>");
  }

  function renderChapterContent(sectionId = null) {
    const els = wikiElements();
    if (!els.content) return;
    const q = wikiState.query.trim();
    const lowQ = q.toLocaleLowerCase("de-DE");
    const chapterIndex = WIKI_CHAPTERS.findIndex((c) => c.id === wikiState.chapterId);
    const chapter = WIKI_CHAPTERS[chapterIndex] || WIKI_CHAPTERS[0];
    wikiState.chapterId = chapter.id;

    let searchBanner = "";
    if (q) {
      const matchingRows = [];
      for (const ch of WIKI_CHAPTERS) {
        for (const sec of ch.sections || []) {
          for (const row of sec.rows || []) {
            const hay = `${row.control} ${row.does} ${row.hint || ""}`.toLocaleLowerCase("de-DE");
            if (lowQ.split(/\s+/).filter(Boolean).every((t) => hay.includes(t))) {
              matchingRows.push({ chapter: ch, section: sec, row });
            }
          }
        }
      }
      if (matchingRows.length) {
        searchBanner = `<section class="wiki-search-results" aria-label="Suchtreffer">
          <strong>${matchingRows.length} Treffer für „${escapeWiki(q)}“</strong>
          <div class="wiki-search-hits">${matchingRows.slice(0, 12).map(({ chapter: ch, section: sec, row }) => `<button type="button" class="wiki-search-hit" data-wiki-jump="${escapeWiki(ch.id)}" data-wiki-jump-section="${escapeWiki(sec.id)}">
            <span class="wiki-search-hit-path">${escapeWiki(ch.num)} · ${escapeWiki(ch.title)}</span>
            <strong>${highlightMatches(row.control, q)}</strong>
            <span>${highlightMatches(row.does, q)}</span>
          </button>`).join("")}</div>
          ${matchingRows.length > 12 ? `<p class="wiki-search-more">Weitere ${matchingRows.length - 12} Treffer – wähle links ein markiertes Kapitel.</p>` : ""}
        </section>`;
      } else {
        searchBanner = `<section class="wiki-search-results is-empty" role="status">
          <strong>Keine direkten Treffer für „${escapeWiki(q)}“</strong>
          <p>Versuche einen kürzeren Begriff (z. B. „Quelle“, „PDF“, „SHA-256“, „Zweimonitor“ oder „Profil“).</p>
        </section>`;
      }
    }

    const callouts = (chapter.callouts || []).map((c) => `<aside class="wiki-callout is-${escapeWiki(c.kind || "tip")}">
      <strong>${escapeWiki(c.title)}</strong>
      <p>${escapeWiki(c.text)}</p>
    </aside>`).join("");

    const sections = (chapter.sections || []).map((sec) => {
      const rows = (sec.rows || []).map((r) => {
        const hit = lowQ && lowQ.split(/\s+/).filter(Boolean).every((t) => `${r.control} ${r.does} ${r.hint || ""}`.toLocaleLowerCase("de-DE").includes(t));
        return `<tr class="${hit ? "is-match" : ""}">
          <td><span class="wiki-btn-chip">${highlightMatches(r.control, q)}</span></td>
          <td>${highlightMatches(r.does, q)}</td>
          <td class="wiki-hint-cell">${highlightMatches(r.hint || "–", q)}</td>
        </tr>`;
      }).join("");
      return `<section class="wiki-section" id="wiki-sec-${escapeWiki(chapter.id)}-${escapeWiki(sec.id)}" data-wiki-section-id="${escapeWiki(sec.id)}">
        <h3>${escapeWiki(sec.title)}</h3>
        <div class="wiki-table-wrap">
          <table class="wiki-table">
            <thead><tr><th>Schaltfläche / Option</th><th>Was sie macht</th><th>Hinweis / Tastenkürzel</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </section>`;
    }).join("");

    const prev = WIKI_CHAPTERS[chapterIndex - 1];
    const next = WIKI_CHAPTERS[chapterIndex + 1];
    const pager = `<footer class="wiki-pager">
      ${prev ? `<button type="button" class="button secondary" data-wiki-chapter="${escapeWiki(prev.id)}">← ${escapeWiki(prev.num)} ${escapeWiki(prev.title)}</button>` : "<span></span>"}
      ${next ? `<button type="button" class="button primary" data-wiki-chapter="${escapeWiki(next.id)}">${escapeWiki(next.num)} ${escapeWiki(next.title)} →</button>` : "<span></span>"}
    </footer>`;

    els.content.innerHTML = `${searchBanner}
      <header class="wiki-chapter-header">
        <span class="eyebrow">Kapitel ${escapeWiki(chapter.num)} von ${WIKI_CHAPTERS.length}</span>
        <h2>${escapeWiki(chapter.title)}</h2>
        <p class="wiki-summary">${escapeWiki(chapter.summary)}</p>
      </header>
      ${renderFigure(chapter.figure, true)}
      ${callouts}
      ${sections}
      ${pager}`;

    if (sectionId) {
      const target = els.content.querySelector(`[data-wiki-section-id="${CSS.escape(sectionId)}"]`);
      if (target) {
        requestAnimationFrame(() => target.scrollIntoView({ behavior: "smooth", block: "start" }));
        return;
      }
    }
    els.content.scrollTop = 0;
  }

  function highlightPin(num) {
    wikiState.activePin = wikiState.activePin === num ? null : num;
    const els = wikiElements();
    for (const pin of els.content.querySelectorAll("[data-wiki-pin]")) {
      pin.classList.toggle("is-active", Number(pin.dataset.wikiPin) === wikiState.activePin);
    }
    for (const item of els.content.querySelectorAll("[data-wiki-legend]")) {
      item.classList.toggle("is-active", Number(item.dataset.wikiLegend) === wikiState.activePin);
    }
  }

  function openLightbox() {
    const chapter = WIKI_CHAPTERS.find((c) => c.id === wikiState.chapterId);
    const els = wikiElements();
    if (!chapter?.figure || !els.lightbox || !els.lightboxFrame) return;
    const pins = (chapter.figure.pins || []).map((pin) => `<span class="wiki-pin wiki-pin-static${wikiState.activePin === pin.n ? " is-active" : ""}" style="left:${pin.x}%;top:${pin.y}%;" title="${escapeWiki(`${pin.n}: ${pin.label}`)}">${pin.n}</span>`).join("");
    els.lightboxCaption.textContent = chapter.figure.caption;
    els.lightboxFrame.innerHTML = `<div class="wiki-figure-stage wiki-lightbox-img-wrap">
      <img src="${escapeWiki(chapter.figure.src)}" alt="${escapeWiki(chapter.figure.alt)}" />
      ${pins}
    </div>
    <ol class="wiki-legend wiki-lightbox-legend">${(chapter.figure.pins || []).map((p) => `<li><span class="wiki-legend-num">${p.n}</span><span>${escapeWiki(p.label)}</span></li>`).join("")}</ol>`;
    els.lightbox.hidden = false;
    els.closeLightbox?.focus({ preventScroll: true });
  }

  function closeLightbox() {
    const els = wikiElements();
    if (!els.lightbox || els.lightbox.hidden) return false;
    els.lightbox.hidden = true;
    els.lightboxFrame.innerHTML = "";
    els.content?.querySelector("[data-wiki-zoom]")?.focus({ preventScroll: true });
    return true;
  }

  function detectContextChapter() {
    if (typeof DualReport !== "undefined" && DualReport.isClient) return "zweimonitor";
    const visible = (id) => {
      const el = document.getElementById(id);
      return Boolean(el && !el.hidden);
    };
    if (visible("evidenceGalleryOverlay")) return "belege";
    if (visible("phraseLibraryOverlay")) return "einstellungen";
    if (visible("profileOverlay")) return "einstellungen";
    if (visible("settingsOverlay")) return "einstellungen";
    if (visible("previewOverlay")) return "bericht";
    if (visible("caseWorkarea")) {
      if (typeof isDocumentationCase === "function" && isDocumentationCase()) return "dokumentation";
      if (typeof workView !== "undefined" && workView === "report") return "bericht";
      return "canvas";
    }
    return "schnelleinstieg";
  }

  function openWiki(chapterId, { section = null, returnFocus = document.activeElement, query = "" } = {}) {
    const els = wikiElements();
    if (!els.overlay) return;
    const wasOpen = !els.overlay.hidden;
    if (!wasOpen) wikiState.returnFocus = returnFocus;
    const valid = WIKI_CHAPTERS.some((c) => c.id === chapterId);
    wikiState.chapterId = valid ? chapterId : detectContextChapter();
    wikiState.activePin = null;
    if (typeof query === "string" && els.search) {
      wikiState.query = query;
      els.search.value = query;
    }
    els.overlay.hidden = false;
    if (typeof lockBackgroundForOverlay === "function") lockBackgroundForOverlay();
    if (typeof syncOverlayInert === "function") syncOverlayInert();
    renderNav();
    renderChapterContent(section);
    requestAnimationFrame(() => {
      if (!els.overlay.hidden) {
        (els.search || els.close)?.focus({ preventScroll: true });
      }
    });
  }

  function closeWiki() {
    const els = wikiElements();
    if (!els.overlay || els.overlay.hidden) return;
    if (closeLightbox()) return;
    els.overlay.hidden = true;
    if (typeof syncOverlayInert === "function") syncOverlayInert();
    if (typeof unlockBackgroundAfterOverlay === "function") unlockBackgroundAfterOverlay();
    const fallback = document.getElementById("openWikiButton");
    if (typeof restoreOverlayFocus === "function") {
      restoreOverlayFocus(wikiState.returnFocus, fallback, { immediate: true });
    }
  }

  function openWikiForCurrentContext() {
    openWiki(detectContextChapter());
  }

  function trapWikiTab(event) {
    if (event.key !== "Tab") return;
    const els = wikiElements();
    const scope = els.lightbox && !els.lightbox.hidden ? els.lightbox : els.overlay;
    if (!scope) return;
    const controls = [...scope.querySelectorAll("button, input, a[href], [tabindex]:not([tabindex='-1'])")]
      .filter((el) => !el.disabled && !el.closest("[hidden]") && el.getClientRects().length);
    if (!controls.length) return;
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function bindWikiEvents() {
    const els = wikiElements();
    if (!els.overlay) return;

    document.getElementById("openWikiButton")?.addEventListener("click", (event) => {
      openWikiForCurrentContext();
      wikiState.returnFocus = event.currentTarget;
    });

    document.addEventListener("click", (event) => {
      const trigger = event.target.closest?.("[data-wiki-topic]");
      if (!trigger || els.overlay.contains(trigger)) return;
      event.preventDefault();
      event.stopPropagation();
      openWiki(trigger.dataset.wikiTopic, {
        section: trigger.dataset.wikiSection || null,
        returnFocus: trigger,
      });
    });

    els.close?.addEventListener("click", () => {
      closeLightbox();
      els.overlay.hidden = true;
      if (typeof syncOverlayInert === "function") syncOverlayInert();
      if (typeof unlockBackgroundAfterOverlay === "function") unlockBackgroundAfterOverlay();
      if (typeof restoreOverlayFocus === "function") {
        restoreOverlayFocus(wikiState.returnFocus, document.getElementById("openWikiButton"), { immediate: true });
      }
    });

    els.closeLightbox?.addEventListener("click", () => closeLightbox());
    els.lightbox?.addEventListener("click", (event) => {
      if (event.target === els.lightbox) closeLightbox();
    });

    els.overlay.addEventListener("click", (event) => {
      if (event.target === els.overlay) {
        closeWiki();
        return;
      }
      const chBtn = event.target.closest("[data-wiki-chapter]");
      if (chBtn) {
        wikiState.chapterId = chBtn.dataset.wikiChapter;
        wikiState.activePin = null;
        renderNav();
        renderChapterContent();
        return;
      }
      const jumpBtn = event.target.closest("[data-wiki-jump]");
      if (jumpBtn) {
        wikiState.chapterId = jumpBtn.dataset.wikiJump;
        wikiState.activePin = null;
        renderNav();
        renderChapterContent(jumpBtn.dataset.wikiJumpSection || null);
        return;
      }
      const pinBtn = event.target.closest("[data-wiki-pin]");
      if (pinBtn) {
        highlightPin(Number(pinBtn.dataset.wikiPin));
        const item = els.content.querySelector(`[data-wiki-legend="${Number(pinBtn.dataset.wikiPin)}"]`);
        item?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }
      const legendBtn = event.target.closest("[data-wiki-legend]");
      if (legendBtn) {
        highlightPin(Number(legendBtn.dataset.wikiLegend));
        return;
      }
      if (event.target.closest("[data-wiki-zoom]") || (event.target.tagName === "IMG" && event.target.closest(".wiki-figure-stage") && !event.target.closest(".wiki-lightbox"))) {
        openLightbox();
      }
    });

    els.overlay.addEventListener("keydown", trapWikiTab);

    els.search?.addEventListener("input", () => {
      wikiState.query = els.search.value;
      renderNav();
      renderChapterContent();
    });
  }

  if (typeof window !== "undefined") {
    window.openWiki = openWiki;
    window.closeWiki = closeWiki;
    window.openWikiForCurrentContext = openWikiForCurrentContext;
    window.WIKI_CHAPTERS = WIKI_CHAPTERS;
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", bindWikiEvents, { once: true });
    } else {
      bindWikiEvents();
    }
  }
})();
