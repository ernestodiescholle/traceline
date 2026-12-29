// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
(() => {
  "use strict";

  // The illustration generator reads these step tuples (icon, label, instruction).
  const WIKI_CHAPTERS = [
    {
      id: "schnelleinstieg",
      num: "01",
      title: "Schnelleinstieg",
      summary: "Lege einen Vorgang an und sammle deine Funde auf dem Canvas. Im Bericht kannst du direkt in den Text klicken und schreiben.",
      figure: {
        src: "assets/wiki/01-dashboard.png",
        caption: "Wie entsteht mein erster Bericht?",
        steps: [
          ["folder", "Vorgang anlegen", "Wähle „Neuer Vorgang“ und für eine Recherche den Modus OSINT."],
          ["graph", "Funde verbinden", "Lege für jeden Fund eine Karte an. Halte in den Details fest, woher die Information stammt."],
          ["pen", "Bericht schreiben", "Öffne „Bericht“ und ergänze den Text direkt im Dokument."],
          ["pdf", "PDF speichern", "Öffne die Exportprüfung, gehe die Hinweise durch und kontrolliere die fertige PDF."]
        ],
      },
      callouts: [
        {
          kind: "tip",
          title: "Welchen Modus wähle ich?",
          text: "Wähle OSINT, wenn du zum Beispiel den Weg von einem Profil zu einer E-Mail-Adresse zeigen willst. Wähle Dokumentation, wenn du einen zeitlichen Ablauf mit Notizen und Anlagen festhältst.",
        },
        {
          kind: "safety",
          title: "Wo liegen meine Daten?",
          text: "TraceLine speichert lokal. Eine exportierte Datei bleibt eine eigenständige Kopie. Wenn du später etwas im Vorgang korrigierst, erstelle die Ausgabe erneut.",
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
            { control: "Arbeitsbereich-Chip", does: "Zeigt den aktiven Arbeitsbereich (Name, Farbe und optional Bearbeiter) und öffnet den Wechsler für Arbeitsbereiche oder geöffnete Sicherungen.", hint: "Trennt Vorgänge organisatorisch" },
            { control: "Bericht exportieren", does: "Öffnet den Bericht. Dort kannst du noch schreiben und anschließend die PDF speichern.", hint: "Prüfe vor der Weitergabe die fertige Datei." },
          ],
        },
        {
          id: "mehr-menue",
          title: "Einträge im Menü „Mehr“",
          rows: [
            { control: "Vorgang importieren", does: "Öffnet die Dateiauswahl für einen einzelnen Vorgang. Prüfe bei einer Weitergabe, ob schon eine Fassung auf dem Rechner liegt.", hint: "Vergleiche bei paralleler Bearbeitung beide Fassungen." },
            { control: "Vorgang sichern (.json)", does: "Speichert in der Browserversion einen einzelnen Vorgang. In der Desktop-App nutzt du für den Rechnerwechsel die Weitergabe als ZIP.", hint: "Für die Sicherung aller Vorgänge nutze „Verwalten“." },
            { control: "Als Vorlage speichern …", does: "Speichert die Struktur des offenen Vorgangs (Gruppen, Karten, Checklisten) ohne Fallinhalte als wiederverwendbare eigene Vorlage.", hint: "Nur sichtbar bei geöffnetem Vorgang" },
            { control: "Eigene Vorlagen", does: "Verwaltet gespeicherte Vorgangs-Vorlagen: Vorschau ansehen, Karten/Gruppen bearbeiten, umbenennen oder löschen.", hint: "Unterstützt auch Checklisten-Karten" },
            { control: "Checklisten-Vorlagen", does: "Verwaltet wiederverwendbare Aufgabenlisten, die du auf jedem Canvas mit wenigen Klicks anlegen oder als JSON importieren/exportieren kannst.", hint: "Checklisten erscheinen nie im Bericht" },
            { control: "Formulierungsbausteine", does: "Öffnet die globale Baustein-Bibliothek. Bausteine stehen in allen Arbeitsbereichen zur Verfügung.", hint: "Platzhalter wie [Datum] selbst ausfüllen" },
            { control: "Einstellungen", does: "Öffnet die lokalen Einstellungen für Textgenerierung (regelbasiert vs. lokales Sprachmodell) und GGUF-Modelldateien.", hint: "Siehe Kapitel 08 & 10" },
            { control: "Hilfe & Wiki (F1)", does: "Öffnet dieses Offline-Wiki direkt im passenden Kapitel zur aktuellen Ansicht.", hint: "Tastenkürzel: F1" },
            { control: "Über TraceLine", does: "Zeigt Versionsnummer (0.27.0), Urheberhinweis sowie die mitgelieferten Lizenztexte (GPL-3.0, Drittanbieter, Komponenten).", hint: "Vollständig offline lesbar" },
            { control: "Speicherübersicht", does: "Zeigt im Browser-/Desktopbetrieb die genutzte Speichergröße an (wird nur angezeigt, wenn verfügbar).", hint: "Reine Information" },
          ],
        },
      ],
      uiFigures: [
        {
          id: "ui-dashboard-mehr",
          pathHint: "Kopfleiste → Mehr → Hilfe & Wiki (F1) / Einstellungen",
          caption: "Hier findest du Menü „Mehr“, Einstellungen, Wiki und Suche",
          src: "assets/wiki/ui-dashboard-mehr.png",
          alt: "Übersicht mit geöffnetem Menü Mehr, Einstellungen, Hilfe & Wiki (F1) und Suchfeld (synthetische Ansicht)",
          pins: [
            { n: 1, x: 85.5, y: 5, title: "Menü „Mehr“", label: "Bündelt Einstellungen, Bausteine, Vorlagen und das Offline-Wiki." },
            { n: 2, x: 84.6, y: 55.4, title: "Einstellungen", label: "Schaltet zwischen regelbasiertem Modus und lokalem Sprachmodell um." },
            { n: 3, x: 84.6, y: 63.1, title: "Hilfe & Wiki (F1)", label: "Öffnet dieses Handbuch kontextsensitiv zur aktuellen Ansicht." },
            { n: 4, x: 50.5, y: 74, title: "Globale Suche", label: "Durchsucht Vorgänge, Karten, Werte, URLs und angehängte Belege." },
          ],
        },
      ],
    },
    {
      id: "uebersicht",
      num: "02",
      title: "Vorgänge & Aufgaben",
      summary: "Du kennst nur noch einen Benutzernamen oder eine Internetadresse? Suche danach in der Vorgangsübersicht und grenze die Treffer ein.",
      figure: {
        src: "assets/wiki/02-workspaces.png",
        caption: "Wie finde ich einen älteren Vorgang?",
        steps: [
          ["search", "Suchen", "Gib einen markanten Teil des Namens, der URL oder der Vorgangsnummer ein."],
          ["filter", "Eingrenzen", "Prüfe den Modus und wechsle bei Bedarf von „Aktiv“ zu „Archiviert“."],
          ["folder", "Öffnen", "Öffne den passenden Treffer. Im Menü der Vorgangskarte findest du die Weitergabe."]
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
            { control: "Suchfeld (⌕)", does: "Durchsucht nicht nur Vorgangstitel und Aktenzeichen, sondern auch Karteninhalte, Werte, URLs und Dateinamen. Treffer erscheinen darunter im Bereich „Treffer in Karten und Belegen“.", hint: "Klick auf einen Treffer öffnet direkt die Vorschau oder Karte." },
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
      title: "Canvas & Steckbrief",
      summary: "Mit der Personenübersicht stellst du ausgewählte Funde zu einer Person zusammen. Die Rechercheübersicht zeigt dagegen, wie du von einem Fund zum nächsten gelangt bist.",
      figure: {
        src: "assets/wiki/03-canvas.png",
        caption: "Welche Funde gehören in den Steckbrief?",
        steps: [
          ["person", "Person auswählen", "Öffne im Canvas „Übersichten …“ und dann „Personenübersicht“. Wähle die Person."],
          ["pin", "Funde anheften", "Öffne „Funde hinzufügen / verwalten“. Markiere die passenden Karten und speichere."],
          ["photo", "Als PNG speichern", "Prüfe die Zusammenstellung und speichere den Steckbrief als Bild."]
        ],
      },
      uiFigures: [
        {
          id: "ui-canvas-uebersichten",
          pathHint: "Vorgang öffnen → Recherche-Canvas → Übersichten …",
          caption: "Original-Oberfläche: Kontextleiste, Gruppen und Menü „Übersichten …“",
          src: "assets/wiki/ui-canvas-uebersichten.png",
          alt: "Synthetischer Recherche-Canvas mit Kontextleiste, Gruppen und Auswahlmenü Übersichten",
          pins: [
            { n: 1, x: 49.9, y: 5, title: "Falldaten", label: "Öffnet links Aktenzeichen, Gegen, Auftrag und Profil." },
            { n: 2, x: 56, y: 5, title: "Details", label: "Öffnet rechts die vollständigen Angaben der gewählten Karte." },
            { n: 3, x: 73.9, y: 5, title: "Bericht", label: "Wechselt direkt in den Live-Berichtseditor." },
            { n: 4, x: 68.8, y: 28, title: "Übersichten …", label: "Startet Rechercheübersicht, Personenübersicht (Steckbrief) und HTML-Export." },
          ],
        },
      ],
      sections: [
        {
          id: "steckbrief",
          title: "Steckbrief erstellen und als Bild speichern",
          rows: [
            { control: "Personenübersicht öffnen", does: "Am schnellsten per Rechtsklick auf eine Personenkarte → „Personenübersicht öffnen“ – alternativ im Canvas über „Übersichten …“ → „Personenübersicht“. Fehlt die Person, lege zuerst eine Karte vom Typ „Person“ an.", hint: "Das erste Bild der Personenkarte dient als Porträt; Stammdaten kommen aus den Kartendetails." },
            { control: "Funde hinzufügen / verwalten", does: "Möchtest du etwa zwei Konten und eine E-Mail-Adresse gebündelt zeigen, suche nach Name, Typ oder Benutzername. Markiere die gewünschten Treffer und klicke auf „Speichern“.", hint: "Mit den Filtern „Kategorie“ und „Auswahl“ („Alle Funde“, „Ausgewählt“, „Nicht ausgewählt“) grenzt du lange Listen ein." },
            { control: "Angeheftet vs. fachlich bestätigt", does: "Angeheftete Funde sind deine persönliche Zusammenstellung für den Steckbrief. Sie beweisen keine Inhaberschaft und verändern weder Berichtstexte noch Bewertungen. Eine fachliche Zuordnung dokumentierst du separat im Reiter „Verknüpfung“ oder über „Zuordnung prüfen“.", hint: "Klick auf einen Fund öffnet die Angaben; „Im Recherchecanvas öffnen“ springt zur Karte." },
            { control: "Fund entfernen", does: "Öffne „Funde hinzufügen / verwalten“, wähle bei „Auswahl“ den Filter „Ausgewählt“, entferne den Haken und speichere.", hint: "Die Karte selbst bleibt im Canvas vollständig erhalten." },
            { control: "Als PNG speichern", does: "Prüfe Porträt, Stammdaten und angeheftete Funde. Speichere den Steckbrief mit „Als PNG speichern“ – etwa als Übersichtsgrafik für eine Besprechung oder Anlage.", hint: "Das PNG zeigt den exakten Stand zum Zeitpunkt der Ausgabe." },
          ],
        },
        {
          id: "weg",
          title: "Wie kam ich von einem Profil zu diesem Fund?",
          rows: [
            { control: "Rechercheübersicht", does: "Öffne „Übersichten …“ und „Rechercheübersicht“. Folge den Verbindungen vom Ausgangspunkt zu den Funden.", hint: "Unterschied zur Personenübersicht: Sie zeigt den Weg der Recherche statt einer einzelnen Personenzusammenstellung." },
            { control: "Rechercheweg filtern", does: "Wähle eine Person, um den Pfad einzugrenzen. „Gesamter Vorgang“ stellt die Übersicht wieder her.", hint: "„Zum Ausgangspunkt“ bringt dich zum Anfang zurück." },
            { control: "Einpassen und als PNG speichern", does: "Mit „Einpassen“ siehst du die Übersicht im verfügbaren Platz. Klick auf eine Karte öffnet Details und „Im Recherchecanvas öffnen“. Speichere den Verlauf bei Bedarf als PNG.", hint: "Für eine anklickbare Ansicht des Canvas wähle den HTML-Export." },
          ],
        },
        {
          id: "gruppen-verbindungen",
          title: "Gruppen, Verbindungen & Vorlagen nutzen",
          rows: [
            { control: "Mehrere Karten auswählen", does: "Halte Umschalt (oder Strg/⌘) beim Anklicken gedrückt oder ziehe einen Auswahlrahmen auf der freien Canvas-Fläche.", hint: "Alle markierten Karten tragen den Hinweis „Ausgewählt“." },
            { control: "Gruppe erstellen & pflegen", does: "Klicke bei mehr als einer gewählten Karte per Rechtsklick auf eine Karte → „Gruppe erstellen“. Vergib „Name“ und „Gruppenfarbe“. Ziehe an „✥ Gruppe verschieben“, bearbeite per „✎“ oder wähle „×“ („Gruppe auflösen“ – Karten bleiben erhalten). Einzelne Karten nimmst du per Rechtsklick über „Zu Gruppe hinzufügen“ bzw. „Aus Gruppe entfernen“ mit.", hint: "Gruppen ordnen nur optisch – sie erzeugen keine Personenzuordnung und keine Berichtsaussage." },
            { control: "Verbindungen ziehen & unterscheiden", does: "Ziehe von einem der vier Punkte (Ports) einer Karte zu einer anderen. Ein Klick auf eine Linie öffnet „Verbindung bearbeiten“, „Verbindung lösen“ und die Farbauswahl. Unterschied: Verbindungen zeigen den Rechercheweg, Gruppen bündeln optisch, Personenzuordnungen bewerten fachlich.", hint: "Geprüfte Personenzuordnungen lassen sich nicht einfach auf andere Karten umhängen." },
            { control: "Vorgangsstruktur, Mini-Map & Checklisten", does: "Mit „Vorgangsstruktur“ springst du links direkt zu jedem Fund, mit „Mini-Map“ behältst du bei großen Graphen den Überblick. Checklisten („＋ Aufgabe hinzufügen“, „Als Vorlage speichern“) dienen rein zur Arbeitsorganisation.", hint: "Checklisten erscheinen nie im fertigen Bericht." },
            { control: "Vorlagen am Beispiel nutzen", does: "Beispiel: Du baust einmal eine Standardstruktur mit den Gruppen „Ausgangslage“, „Social Media“ und „Checkliste Erstprüfung“. Wähle „Mehr“ → „Als Vorlage speichern …“ (ohne Falldaten). Beim nächsten Vorgang startest du unter „Mehr“ → „Eigene Vorlagen“ direkt mit dieser Struktur.", hint: "Checklisten-Vorlagen lassen sich zudem als JSON importieren und exportieren." },
          ],
        },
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
      title: "Details & Quellen",
      summary: "Trenne die Fundstelle von deiner Bewertung. Eine Internetadresse zeigt, wo du etwas gefunden hast. Im Bericht erklärst du, was du daraus ableitest.",
      figure: {
        src: "assets/wiki/04-inspector.png",
        caption: "Wie dokumentiere ich eine Quelle?",
        steps: [
          ["graph", "Karte wählen", "Klicke die Karte auf dem Canvas an und öffne „Details“."],
          ["link", "Quelle eintragen", "Trage unter „Daten“ die Quelle und, falls vorhanden, das Abrufdatum ein."],
          ["eye", "Ausgabe prüfen", "Prüfe „Quelle im Bericht anzeigen“ und die Quellenzeile im fertigen Dokument."]
        ],
      },
      uiFigures: [
        {
          id: "ui-details-quelle",
          pathHint: "Karte anklicken → Details → Reiter „Daten“",
          caption: "Wo stelle ich Quelle und Sichtbarkeit im Bericht ein?",
          src: "assets/wiki/ui-details-quelle.png",
          alt: "Detailansicht einer synthetischen E-Mail-Karte mit Feld Quelle und Option Quelle im Bericht anzeigen",
          pins: [
            { n: 1, x: 16.4, y: 24.5, title: "Reiter „Daten“", label: "Hier stehen Fachfelder, Quelle und eigene Zusatzfelder." },
            { n: 2, x: 70.8, y: 24.5, title: "Reiter „Belege“", label: "Steuert Abrufdatum, Bilder und Berichtsausgabe pro Beleg." },
            { n: 3, x: 93.5, y: 51.4, title: "Quelle", label: "Leer = keine Ersatzquelle. Trage nur dokumentierte Quellen ein." },
            { n: 4, x: 93.5, y: 88.4, title: "Quelle im Bericht anzeigen", label: "Blendet eine dokumentierte Quelle aus, ohne sie intern zu löschen." },
          ],
        },
      ],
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
      title: "Belege & Galerie",
      summary: "Ein Screenshot kann für die Recherche wichtig sein, auch wenn er im Bericht keinen Platz braucht.",
      figure: {
        src: "assets/wiki/05-evidence-gallery.png",
        caption: "Wie behalte ich ein Bild nur im Vorgang?",
        steps: [
          ["photo", "Bild finden", "Wähle die Karte und öffne in den Details „Belege“."],
          ["eye", "Ausgabe ändern", "Entferne beim gewünschten Bild den Haken für die Berichtsausgabe. Das Bild bleibt auf der Karte."],
          ["pdf", "PDF prüfen", "Prüfe den Absatz und das Anlagenverzeichnis. Eine bereits gespeicherte PDF musst du neu erstellen."]
        ],
      },
      uiFigures: [
        {
          id: "ui-beleggalerie",
          pathHint: "Vorgangsstruktur links → Beleggalerie öffnen",
          caption: "Original-Oberfläche: Beleggalerie mit Filter und SHA-256-Nachweis",
          src: "assets/wiki/ui-beleggalerie.png",
          alt: "Beleggalerie mit Suchfeld, Dateitypfilter, Kacheln und SHA-256-Detailansicht",
          pins: [
            { n: 1, x: 60.2, y: 20.4, title: "Suche", label: "Filtert Belege sofort nach Dateiname, Karte oder Quelle." },
            { n: 2, x: 90.8, y: 20.4, title: "Dateityp", label: "Grenzt die Galerie auf Bilder, PDFs oder weitere Dateitypen ein." },
            { n: 3, x: 17.5, y: 28.8, title: "Belegkachel", label: "Klick zeigt Details; Doppelklick öffnet die Dateivorschau." },
            { n: 4, x: 97, y: 26.5, title: "Belegdetails & SHA-256", label: "Zeigt Herkunft, Prüfsumme und den Sprung zur Karte oder zum Absatz." },
          ],
        },
      ],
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
      title: "Bericht schreiben",
      summary: "Ordne die Rechercheergebnisse, schreibe die Übergänge und prüfe zum Schluss, ob Belege und Quellen zu den Aussagen passen.",
      figure: {
        src: "assets/wiki/06-report-editor.png",
        caption: "Wie wird aus den Funden ein lesbarer Bericht?",
        steps: [
          ["list", "Gliedern", "Öffne „Gliederung“ und verschiebe die Abschnitte in die gewünschte Reihenfolge."],
          ["pen", "Direkt schreiben", "Klicke in einen Absatz. Markiere Text zum Formatieren oder füge einen Baustein ein."],
          ["check", "Fassung prüfen", "Vergleiche offene Änderungen, prüfe die Quellen und öffne vor dem Speichern die Exportprüfung."]
        ],
      },
      uiFigures: [
        {
          id: "ui-exporteinstellungen",
          pathHint: "Bericht → Einstellungen ▾ → Exporteinstellungen",
          caption: "Original-Oberfläche: Werkzeugleiste und Exporteinstellungen im Bericht",
          src: "assets/wiki/ui-exporteinstellungen.png",
          alt: "Live-Berichtseditor mit oberer Werkzeugleiste und geöffneter Seitenleiste Exporteinstellungen",
          pins: [
            { n: 1, x: 61.3, y: 9.9, title: "Änderungen", label: "Bündelt Text-, Quellen- und Beschriftungsfreigaben." },
            { n: 2, x: 76.9, y: 9.9, title: "Exportprüfung", label: "Prüft vor dem PDF-Export auf offene Hinweise und fehlende Angaben." },
            { n: 3, x: 97, y: 24.1, title: "Exporteinstellungen", label: "Steuert Confidence, Änderungsprüfung, Nummerierung und Anlagenverzeichnis." },
            { n: 4, x: 97, y: 5, title: "PDF speichern (.pdf)", label: "Erzeugt die fertige PDF mit exakt diesem Stand." },
          ],
        },
      ],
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
            { control: "Exportprüfung", does: "Zeigt Hinweise zum Bericht. Öffne die betroffenen Abschnitte und vergleiche Fakten und Belege vor der Ausgabe.", hint: "Die fachliche Prüfung bleibt bei dir." },
            { control: "Änderungen", does: "Öffnet das gemeinsame Fenster „Änderungen“ mit allen offenen Recherche-Aktualisierungen und Änderungsvorschlägen für den Bericht. Enthält den Schalter „Änderungsprüfung aktiv“ sowie „Alle offenen Texte bestätigen“.", hint: "Schützt manuelle Berichtstexte" },
            { control: "Änderungsprüfung aktiv / Alle offenen Texte bestätigen", does: "Gilt ausschließlich für die Wortlaut-Prüfung bestehender Berichtstexte (KI-Prüfung bleibt aktiv). Abweichende Quellen und Bild-/Dateibeschriftungen bleiben in Vorschau, „Änderungen“, „Exportprüfung“ und „Details“ jederzeit sichtbar und einzeln freigebbar („Entfernung übernehmen“ / „Quelle übernehmen“ / „Beschriftungen übernehmen“ / „Überschrift übernehmen“).", hint: "Auch unter Exporteinstellungen verfügbar" },
            { control: "PDF speichern (.pdf)", does: "Speichert eine feste Fassung deines Berichts. Öffne die fertige PDF und prüfe Seitenumbrüche, Bilder und Quellen.", hint: "Nach Änderungen erneut speichern." },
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
          id: "bildpaar",
          title: "Zwei Bilder nebeneinander zeigen",
          rows: [
            { control: "Bilder vorbereiten", does: "Ordne beide Bilder derselben Karte zu und prüfe in „Belege“, dass beide im Bericht erscheinen dürfen.", hint: "Die Auswahl erscheint ab zwei eingebundenen Bildern derselben Karte. Auch „3 pro Reihe“ ist möglich." },
            { control: "Breite anpassen", does: "Klicke im Bericht auf das Bild, wähle „2 pro Reihe“ und passe die Größe am Anfasser an. Mit „Standard“ setzt du die Größe zurück.", hint: "Kontrolliere, ob die Beschriftung in der PDF noch lesbar ist." },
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
      title: "Zwei Monitore",
      summary: "Lass die Recherche im Hauptfenster geöffnet. Ziehe das Berichtsfenster auf den zweiten Bildschirm.",
      figure: {
        src: "assets/wiki/07-dual-monitor.png",
        caption: "Wie arbeite ich gleichzeitig am Canvas und am Bericht?",
        steps: [
          ["monitor", "Canvas öffnen", "Öffne einen OSINT-Vorgang. Das Hauptfenster bleibt für die Recherche verfügbar."],
          ["windows", "Fenster trennen", "Wähle im Bericht „In eigenem Fenster“ und verschiebe das neue Fenster."],
          ["sync", "Auswahl koppeln", "Mit „Auswahl synchronisieren“ folgt die andere Ansicht deiner Auswahl. Ohne Haken bleiben die Inhalte synchron."]
        ],
      },
      uiFigures: [
        {
          id: "ui-dual-monitor",
          pathHint: "Canvas / Bericht → Bericht in eigenem Fenster öffnen",
          caption: "Original-Oberfläche: Ausgelagertes Berichtsfenster für den zweiten Monitor",
          src: "assets/wiki/ui-dual-monitor.png",
          alt: "Ausgelagertes Berichtsfenster mit Auswahl synchronisieren, Änderungen, Exportprüfung und PDF speichern",
          pins: [
            { n: 1, x: 11.9, y: 5.7, title: "Fenster schließen", label: "Bestätigt offene Änderungen und schließt nur das Berichtsfenster." },
            { n: 2, x: 23.6, y: 5.7, title: "Auswahl synchronisieren", label: "Koppelt Navigation; Daten bleiben auch ohne Haken immer live synchron." },
            { n: 3, x: 55.7, y: 16, title: "Änderungen", label: "Offene Rechercheänderungen erscheinen live auf dem zweiten Monitor." },
            { n: 4, x: 97, y: 7.1, title: "PDF speichern (.pdf)", label: "Wartet vor dem Export auf die bestätigte Synchronisierung." },
          ],
        },
      ],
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
      title: "Profile & Bausteine",
      summary: "Ein Profil enthält Angaben für den Briefkopf. Ein Baustein liefert Text für einen Absatz. Eine Vorlage hilft dir beim Start eines weiteren Vorgangs.",
      figure: {
        src: "assets/wiki/08-settings.png",
        caption: "Wie spare ich mir wiederkehrende Eingaben?",
        steps: [
          ["person", "Profil", "Öffne „Verwalten“ und „Profile verwalten“. Prüfe im Bericht die Kopfzeile und das Logo."],
          ["pen", "Baustein", "Öffne „Mehr“ und „Formulierungsbausteine“. Speichere häufige Formulierungen mit einem kurzen Titel."],
          ["folder", "Vorlage", "Über „Mehr“ und „Als Vorlage speichern …“ kannst du eine wiederkehrende Struktur vorbereiten."]
        ],
      },
      uiFigures: [
        {
          id: "ui-einstellungen",
          pathHint: "Kopfleiste → Mehr → Einstellungen",
          caption: "Original-Oberfläche: Lokale Einstellungen & KI-Modellverwaltung",
          src: "assets/wiki/ui-einstellungen.png",
          alt: "Dialog Einstellungen mit Textgenerierung, Modell auswählen, Modell testen und Dokumentationsmodell",
          pins: [
            { n: 1, x: 93.3, y: 27, title: "Textgenerierung", label: "Schaltet zwischen „Regelbasiert“ und „Lokales Sprachmodell“ um." },
            { n: 2, x: 24.5, y: 79.8, title: "Modell auswählen", label: "Bindet eine lokale GGUF-Datei vollständig offline ein." },
            { n: 3, x: 42.2, y: 79.8, title: "Modell testen", label: "Prüft Erreichbarkeit und Antwortzeit des lokalen Workers." },
          ],
        },
        {
          id: "ui-profile",
          pathHint: "Vorgänge → Verwalten → Profile verwalten",
          caption: "Original-Oberfläche: Briefkopf- und Bearbeiterprofile verwalten",
          src: "assets/wiki/ui-profile.png",
          alt: "Dialog Profile verwalten mit synthetischem Profil Referat Beispiel und Profilangaben",
          pins: [
            { n: 1, x: 25.3, y: 15.5, title: "Profil-Liste", label: "Wählt ein gespeichertes Profil für Briefkopf und Bearbeiterdaten." },
            { n: 2, x: 96.6, y: 20.3, title: "Profilangaben", label: "Name, Organisation, Bearbeiter, Briefkopfzeilen und weiter unten das Logo pflegen." },
            { n: 3, x: 12.9, y: 19.6, title: "Export / Import", label: "Sichert oder übernimmt Profile auf einen anderen Arbeitsplatz." },
          ],
        },
      ],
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
      title: "Dokumentation",
      summary: "Nutze den Modus Dokumentation, wenn du Arbeitsschritte mit Datum, Notizen und Anlagen in einer nachvollziehbaren Reihenfolge festhalten möchtest.",
      figure: {
        src: "assets/wiki/09-documentation.png",
        caption: "Wie dokumentiere ich einen Ablauf?",
        steps: [
          ["folder", "Kärtchen anlegen", "Erstelle einen Vorgang im Modus „Dokumentation“ und lege das erste Kärtchen an."],
          ["list", "Blöcke ordnen", "Ergänze Notizen und Belege. Verschiebe zusammengehörige Blöcke in die richtige Reihenfolge."],
          ["check", "Ausgabe festlegen", "Prüfe „Im Bericht ausgeben“ für jedes Kärtchen und kontrolliere den Verlauf in der Vorgangsübersicht."]
        ],
      },
      uiFigures: [
        {
          id: "ui-dokumentation",
          pathHint: "Neuer Vorgang → Dokumentation → Kärtchen & Details",
          caption: "Original-Oberfläche: Dokumentations-Kärtchen, Verbindung und Details",
          src: "assets/wiki/ui-dokumentation.png",
          alt: "Synthetischer Dokumentationsvorgang mit zwei verbundenen Kärtchen und Details-Seitenleiste",
          pins: [
            { n: 1, x: 66.9, y: 25.2, title: "Vorgangsübersicht", label: "Öffnet den zeitlichen Verlauf und den PNG-Export." },
            { n: 2, x: 38.5, y: 50.3, title: "Erstes Kärtchen", label: "Trägt Datum, Notiz und angehängte Originaldateien (Anlagennummer)." },
            { n: 3, x: 60.2, y: 50.3, title: "Folgekärtchen", label: "Über „führte zu“ bzw. einen eigenen Pfeiltext mit dem Vorgänger verknüpft." },
            { n: 4, x: 97, y: 11.7, title: "Kärtchen-Details", label: "Steuert Datum, Kategorie, Blöcke und „Im Bericht ausgeben“." },
          ],
        },
      ],
      sections: [
        {
          id: "doku-ablauf",
          title: "Dokumentation aufbauen & als PNG teilen",
          rows: [
            { control: "OSINT vs. Dokumentation", does: "Nutze OSINT, wenn du Herleitungen zwischen Profilen, Konten und Domains darstellst. Nutze Dokumentation, wenn du einen zeitlichen Ablauf (z. B. Anzeige → Chat → Kontoauszug → Bankauskunft) mit Notizen und Anlagen sauber dokumentierst.", hint: "Der Modus wird beim Anlegen des Vorgangs gewählt." },
            { control: "Kärtchen, Datum & Blöcke", does: "Lege für jeden Arbeitsschritt ein Kärtchen an (oder ziehe Dateien direkt auf den Canvas). Trage Datum, Art des Schritts und Notiz ein; mit „＋ Block hinzufügen“, „↑“/„↓“ und „Block entfernen“ unterteilst du umfangreiche Schritte.", hint: "Jede abgelegte Datei erhält automatisch eine Anlagennummer." },
            { control: "Verbindung „führte zu“ & Gruppenpfeil", does: "Verbinde aufeinanderfolgende Kärtchen mit „führte zu“ (oder einem eigenen Pfeiltext). Zeigt ein Pfeil auf eine ganze Gruppe, werden die Kärtchen im Bericht gemeinsam als Absatz mit Liste zusammengefasst.", hint: "Beim Lösen des Pfeils erhält jedes Kärtchen wieder einen eigenen Absatz." },
            { control: "Vorgangsübersicht & PNG-Export", does: "Öffne im Canvas „Übersichten …“ → „Vorgangsübersicht“. Prüfe den zeitlichen Verlauf und speichere ihn bei Bedarf über „Als PNG speichern“ als feste Übersichtsgrafik.", hint: "Klick auf ein Kärtchen öffnet Details und „Im Canvas öffnen“." },
          ],
        },
        {
          id: "doku-anlagen",
          title: "PDF-Ausschnitte & Bildbereiche markieren",
          rows: [
            { control: "Anlage auswählen", does: "Öffne am gewünschten Absatz im Dokumentationsbericht „Anlage auswählen“ und wähle oben die „Originaldatei“ (eigene Karte und direkte Vorgänger stehen zuerst).", hint: "Originaldateien bleiben dabei unverändert." },
            { control: "PDF-Seiten einbinden", does: "Blättere mit „←“ und „→“ durch die Seiten oder öffne „Mehrere Seiten hinzufügen“, trage z. B. „2, 4–6“ ein und klicke auf „PDF-Seiten hinzufügen“.", hint: "Das Einbinden ganzer Seiten spart manuelle Screenshots." },
            { control: "Ausschnitt & Markierung auf Bild/PDF", does: "Wähle unter „Werkzeuge“ entweder „Verschieben“, „Ausschnitt“ (zieht einen Rahmen um den relevanten Teil) oder „Markieren“ (hebt eine Stelle hervor). Optional trägst du exakte Werte unter „Bereich in Prozent eingeben“ („Links“, „Oben“, „Breite“, „Höhe“ → „Bereich setzen“) ein.", hint: "Mit „Ausschnitt entfernen“ bzw. „Markierung entfernen“ löschst du die Markierung wieder." },
            { control: "Übernehmen & prüfen", does: "Klicke auf „Auswahl hinzufügen“ und kontrolliere die Liste unter „Gewählte Anlagen“ (einzeln über „Entfernen“ löschbar). Schließe den Dialog mit „Fertig“.", hint: "Mehrere Ausschnitte derselben Datei lassen sich nacheinander hinzufügen." },
          ],
        },
        {
          id: "doku-tabellen",
          title: "Excel- und Tabellenanlagen auswerten",
          rows: [
            { control: "Tabellenblatt wählen", does: "In der Desktop-App öffnest du eine Excel-/Tabellendatei über „Anlage auswählen“ und wählst oben das passende „Tabellenblatt“. Bei großen Tabellen nutzt du „Weitere Zeilen laden“ oder „Weitere Spalten laden“.", hint: "Nur in der installierten Desktop-App verfügbar." },
            { control: "Bereich aufziehen (auch mehrfach)", does: "Wähle „Bereich aufziehen“ und markiere Zellen mit der Maus. Halte die Umschalttaste (Shift) gedrückt, um weitere getrennte Zellbereiche hinzuzuziehen.", hint: "Alle gewählten Bereiche erscheinen als Chips unter der Auswahl." },
            { control: "Zellen gelb hervorheben", does: "Schalte auf „Zellen gelb hervorheben“ um und klicke oder ziehe über wichtige Werte; ein erneuter Klick entfernt die Markierung. Ohne eigenen Bereich wählt TraceLine automatisch das kleinste Rechteck um die hervorgehobenen Zellen.", hint: "Ideal, um z. B. einzelne Überweisungen hervorzuheben." },
            { control: "Bereich eintippen & übernehmen", does: "Für exakte Angaben öffnest du „Bereich eintippen“, trägst „Zellbereiche“ (z. B. B4:F12, H4:H12) und optional „Hervorgehobene Zellen“ (z. B. B4, D5:D7) ein und bestätigst mit „Eingabe übernehmen“. Danach „Zum Absatz hinzufügen“ (oder „Zurücksetzen“).", hint: "Ausgeblendete Zeilen/Spalten werden beim Lesen deutlich gekennzeichnet." },
          ],
        },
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
            { control: "Verlauf glätten (KI) / Anhalten", does: "Schlägt im Dokumentationsbericht flüssigere Übergänge zwischen mehreren Absätzen vor (jeder Absatz einzeln zu prüfen). Mit „Anhalten“ beendest du den Lauf jederzeit.", hint: "Nur sichtbar bei mehr als einem Absatz" },
          ],
        },
      ],
    },
    {
      id: "lokale-ki",
      num: "10",
      title: "Mit lokaler KI formulieren",
      summary: "Lass einen Satz umformulieren oder prüfe mehrere Abschnitte nacheinander. Du entscheidest, welche Vorschläge du übernimmst.",
      callouts: [
        {
          kind: "safety",
          title: "Datenschutz & Endkontrolle",
          text: "Sämtliche KI-Aufrufe laufen ausschließlich über den lokalen Worker auf deinem Gerät – ohne Internetverbindung und ohne Cloud-Fallback. Die KI darf keine neuen Tatsachen oder stärkere Zuordnungen erfinden; die fachliche Endkontrolle liegt immer beim Sachbearbeiter.",
        },
      ],
      sections: [
        {
          id: "ki-wahl",
          title: "Wie viel Text möchte ich bearbeiten?",
          rows: [
            { control: "Einen Satz umformulieren", does: "Markiere die Passage im Bericht und öffne das Kontextmenü per Rechtsklick. Vergleiche den Vorschlag mit deinem Text.", hint: "Kopiere den Vorschlag, wenn du ihn noch anpassen möchtest." },
            { control: "Einen Abschnitt überarbeiten", does: "Öffne am Abschnitt „Mit KI“. Wähle den Umfang und beschreibe den Auftrag, etwa „Kürze die Sätze und erhalte die Zeitangaben.“", hint: "Eine Textmarkierung ist dafür nicht nötig." },
            { control: "Mehrere Abschnitte prüfen", does: "Öffne „KI-Redaktion“ im Bericht. Prüfe die Auswahl der Abschnitte vor dem Start und die Ergebnisse vor der Übernahme.", hint: "Vergleiche insbesondere Zahlen, Verneinungen und die Zuordnung von Aussagen." },
          ],
        },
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
      title: "HTML, PDF & Sicherungen",
      summary: "Soll jemand den Bericht lesen, Zusammenhänge erkunden oder selbst weiterarbeiten? Wähle die Datei nach dem Zweck.",
      callouts: [
        {
          kind: "rule",
          title: "Was kann der Empfänger einer HTML-Datei sehen?",
          text: "Eine exportierte HTML-Datei zeigt die Karten, Verbindungen, Gruppen, eingebettete skalierte Bildvorschauen und Hinweise auf Dateianlagen (keine herunterladbaren Originaldateien). Standardmäßig bleiben interne Notizen, Notizzettel und interne eigene Datenfelder ausgeschlossen – erst mit „Interne Notizen und Notizzettel einschließen“ landen sie in der Datei.",
        },
      ],
      uiFigures: [
        {
          id: "ui-html-export",
          pathHint: "Recherche-Canvas → Übersichten … → Canvas als HTML exportieren …",
          caption: "Original-Oberfläche: Dialog „Canvas als HTML exportieren“",
          src: "assets/wiki/ui-html-export.png",
          alt: "Dialog Canvas als HTML exportieren mit Optionen für interne Notizen und Berichtsentitäten",
          pins: [
            { n: 1, x: 12.1, y: 52.3, title: "Interne Notizen einschließen", label: "Standardmäßig aus. Erst aktiviert landen Notizzettel & interne Felder im HTML." },
            { n: 2, x: 12.1, y: 69.2, title: "Nur Entitäten aus dem Bericht", label: "Beschränkt den Export auf Karten, die für den Bericht aktiviert sind." },
            { n: 3, x: 17.9, y: 85.8, title: "Exportieren", label: "Erzeugt eine einzelne offline lesbare HTML-Datei ohne Originaldateien." },
          ],
        },
      ],
      sections: [
        {
          id: "dateiwahl",
          title: "Welche Datei brauche ich?",
          rows: [
            { control: "Bericht lesen · PDF", does: "Für eine fertig formulierte Fassung mit Überschriften, Bildern und Quellen wählst du im Bericht „PDF speichern“.", hint: "Zum Lesen oder Drucken." },
            { control: "Steckbrief zeigen · PNG", does: "In der Personenübersicht speicherst du einen Steckbrief, in der Rechercheübersicht einen Rechercheweg als PNG.", hint: "Ein festes Bild für eine Anlage." },
            { control: "Canvas erkunden · HTML", does: "Der Empfänger kann Karten öffnen und Verbindungen verfolgen. Dafür genügt ein Browser.", hint: "Ohne TraceLine und ohne Internet." },
            { control: "Weiterarbeiten · ZIP", does: "Über das Menü der Vorgangskarte kannst du den Vorgang mit seinen Belegen an einen anderen Rechner mit TraceLine übergeben.", hint: "Für alle Vorgänge nutze die Vollsicherung." },
          ],
        },
        {
          id: "html",
          title: "Canvas als HTML exportieren und offline öffnen",
          rows: [
            { control: "HTML-Export öffnen", does: "Wähle im Canvas „Übersichten …“ und „Canvas als HTML exportieren …“. Im Vollbild gibt es dafür „HTML-Export“.", hint: "Beispiel für eine Besprechung ohne installierte App." },
            { control: "Umfang festlegen", does: "Im OSINT-Modus beschränkt „Nur Entitäten aus dem Bericht“ die Auswahl auf aufgenommene Karten. Ohne Haken können auch Funde außerhalb des Berichts enthalten sein.", hint: "Die HTML-Ansicht zeigt Kartendaten und kann mehr enthalten als die PDF." },
            { control: "Interne Angaben prüfen", does: "„Interne Notizen und Notizzettel einschließen“ ist zunächst aus. Damit bleiben Notizzettel, interne Notizen und interne eigene Datenfelder außen vor. Aktiviert werden diese mit in die HTML-Datei aufgenommen.", hint: "Prüfe diese Option separat, auch bei „Nur Entitäten aus dem Bericht“." },
            { control: "Exportieren", does: "Klicke auf „Exportieren“. Die Datei enthält skalierte Bildvorschauen und Metadaten zu Dateianlagen – jedoch keine herunterladbaren Originaldateien. Öffne die HTML-Datei im Browser und prüfe Falldaten, Bilder und Kartendetails vor der Weitergabe.", hint: "Der Export ist eine Momentaufnahme. Änderungen erscheinen erst in einem neuen Export." },
            { control: "HTML-Datei bedienen", does: "Klicke auf eine Karte und folge den Verbindungen im Detailbereich. Verschiebe die Ansicht mit der Maus. Mit + und − zoomst du. Escape schließt die Details.", hint: "Die Datei dient zum Ansehen. Für Originalanlagen und die weitere Bearbeitung nutze die Weitergabe als ZIP." },
          ],
        },
        {
          id: "export-arten",
          title: "Berichts- und Canvas-Exporte",
          rows: [
            { control: "PDF speichern (.pdf)", does: "Speichert eine feste Fassung deines Berichts. Öffne die fertige PDF und prüfe Seitenumbrüche, Bilder und Quellen.", hint: "Nach Änderungen erneut speichern." },
            { control: "Kann ich als Word-Datei (DOCX) speichern?", does: "Im OSINT-Bericht steht kein Word-Export zur Verfügung. Bearbeite den Text direkt im Bericht und speichere die fertige Fassung als PDF.", hint: "Zum Weiterbearbeiten in TraceLine nutze die Weitergabe als ZIP." },
            { control: "Canvas als HTML exportieren …", does: "Erzeugt eine eigenständige, lesbare HTML-Datei des Recherche-Canvas zum Ansehen im Browser.", hint: "Erreichbar über „Übersichten …“ oder Vollbild" },
            { control: "Exportprüfung", does: "Zeigt Hinweise zum Bericht. Öffne die betroffenen Abschnitte und vergleiche Fakten und Belege vor der Ausgabe.", hint: "Die fachliche Prüfung bleibt bei dir." },
          ],
        },
        {
          id: "wechsel",
          title: "Einen Vorgang auf einem anderen Rechner weiterbearbeiten",
          rows: [
            { control: "Auf dem ersten Rechner", does: "Öffne in der Vorgangsübersicht das Menü der Karte und wähle „Für anderen Rechner speichern“. Wähle nur die benötigten Zusatzdaten aus und speichere die ZIP-Datei.", hint: "Prüfe insbesondere die Auswahl der Formulierungsbausteine." },
            { control: "Auf dem Zielrechner", does: "Öffne in TraceLine „Mehr“ und „Vorgang importieren“. Wähle die Weitergabe-ZIP und prüfe anschließend die Karten, den Bericht und einige Belege.", hint: "Die Rechner gleichen spätere Bearbeitungen nicht automatisch ab." },
          ],
        },
        {
          id: "sicherung-vergleich",
          title: "Sicherungs- und Übergabeformate im Vergleich",
          rows: [
            { control: "Vorgang sichern (.json)", does: "Speichert in der Browserversion einen einzelnen Vorgang. In der Desktop-App nutzt du für den Rechnerwechsel die Weitergabe als ZIP.", hint: "Für die Sicherung aller Vorgänge nutze „Verwalten“." },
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
            { control: "Warum erscheint eine alte Quelle noch im Bericht?", does: "Wegen der Freigabelogik wird bei offenen Rechercheänderungen zunächst die früher angenommene Quelle beibehalten. Klicke auf „Änderung prüfen“ (öffnet „Änderungen“) und dort auf „Entfernung übernehmen“ bzw. „Quelle übernehmen“ (auch direkt in „Details“ verfügbar), oder blende sie über „Quelle ausblenden“ aus. Das Deaktivieren der Wortlaut-Änderungsprüfung versteckt veraltete Quellen nicht.", hint: "Verhindert stillschweigende Faktenänderung" },
            { control: "Änderung im Canvas wird im Berichtsfenster nicht sichtbar?", does: "Datensynchronisierung ist immer aktiv – auch wenn „Auswahl synchronisieren“ aus ist. Prüfe, ob beide Fenster denselben Vorgang anzeigen und kein Hinweisbanner wegen fehlender Verbindung oben im Berichtsfenster steht.", hint: "Bei Bedarf „Erneut versuchen“" },
            { control: "„Änderungen werden noch gespeichert“-Dialog beim Beenden", does: "Tritt auf, wenn das Berichtsfenster eine letzte Texteingabe noch nicht bestätigt hat. Nutze „Erneut versuchen“ oder „Zum Bericht“, um deine Eingabe zu sichern.", hint: "Schützt gegen Textverlust" },
            { control: "Lokales Modell reagiert nicht / nicht gefunden", does: "Prüfe unter Einstellungen → „Modell testen“, ob die GGUF-Datei noch am ursprünglichen Pfad liegt und ausreichend RAM frei ist. Du kannst jederzeit auf „Regelbasiert“ umschalten.", hint: "Vorhandene Texte bleiben erhalten" },
            { control: "Arabischer oder mehrsprachiger Text in der PDF", does: "TraceLine erkennt nicht-lateinische und rechtsläufige Zeichen automatisch und bettet diese Absätze hochauflösend ein. Regulärer deutscher/lateinischer Text bleibt durchsuchbarer Vektor-Text.", hint: "Kein zusätzliches Schriftpaket nötig" },
          ],
        },
      ],
    },
  ];

  for (const { figure } of WIKI_CHAPTERS) {
    if (!figure) continue;
    figure.alt = figure.steps.map(([, title]) => title).join(" → ");
    figure.pins = figure.steps.map(([, title, label], index) => ({
      n: index + 1, x: (index + 0.5) * 100 / figure.steps.length, y: 80, title, label,
    }));
  }

  const wikiState = {
    chapterId: WIKI_CHAPTERS[0].id,
    query: "",
    activePin: null,
    returnFocus: null,
    lightboxFigureId: null,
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
      parts.push(chapter.figure.caption, chapter.figure.alt, ...chapter.figure.pins.map((p) => `${p.title} ${p.label}`));
    }
    for (const uiFig of chapter.uiFigures || []) {
      parts.push(uiFig.pathHint || "", uiFig.caption, uiFig.alt, ...(uiFig.pins || []).map((p) => `${p.title} ${p.label}`));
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
    for (const uiFig of chapter.uiFigures || []) {
      check(`${uiFig.pathHint || ""} ${uiFig.caption} ${(uiFig.pins || []).map((p) => `${p.title} ${p.label}`).join(" ")}`);
    }
    for (const s of chapter.sections || []) {
      for (const r of s.rows || []) check(`${s.title} ${r.control} ${r.does} ${r.hint || ""}`);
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

  // Stable chapter and section IDs also support contextual F1 links.
  const quickTopics = [
    ["Steckbrief erstellen", "canvas", "steckbrief"],
    ["Canvas als HTML teilen", "export-sicherung", "html"],
    ["Rechercheweg zeigen", "canvas", "weg"],
    ["Bilder nebeneinander", "bericht", "bildpaar"],
    ["Bausteine verwenden", "einstellungen", "bausteine"],
    ["Vorgang weitergeben", "export-sicherung", "wechsel"],
    ["Mit KI formulieren", "lokale-ki", "ki-wahl"],
    ["Dateiformat wählen", "export-sicherung", "dateiwahl"],
  ];
  const chapterTopics = [
    ["Gruppen & Vorlagen", "canvas", "gruppen-verbindungen"],
    ["Ablauf & PNG-Übersicht", "dokumentation", "doku-ablauf"],
    ["PDF- & Bildausschnitte", "dokumentation", "doku-anlagen"],
    ["Tabellen auswerten", "dokumentation", "doku-tabellen"],
  ];
  const walkthroughs = new Set([
    "steckbrief", "weg", "gruppen-verbindungen", "bildpaar", "ki-wahl",
    "dateiwahl", "html", "wechsel", "doku-ablauf", "doku-anlagen", "doku-tabellen",
  ]);

  function renderTopics(chapter) {
    const topics = chapter.id === "schnelleinstieg"
      ? quickTopics
      : [...quickTopics, ...chapterTopics].filter(([, id]) => id === chapter.id);
    if (!topics.length) return "";
    return `<nav class="wiki-topics" aria-label="Schnellzugriff">${topics.map(([title, id, section]) =>
      `<button type="button" data-wiki-jump="${id}" data-wiki-jump-section="${section}">${escapeWiki(title)} <span aria-hidden="true">→</span></button>`
    ).join("")}</nav>`;
  }

  function renderFigure(figure, interactive = true, figureId = "workflow") {
    if (!figure) return "";
    const isActive = (n) => interactive && wikiState.activePin?.figureId === figureId && wikiState.activePin?.n === n;
    const pins = (figure.pins || []).map((pin) => {
      const active = isActive(pin.n) ? " is-active" : "";
      return `<button type="button" class="wiki-pin${active}" data-wiki-figure-ref="${escapeWiki(figureId)}" data-wiki-pin="${pin.n}" style="left:${pin.x}%;top:${pin.y}%;" title="${escapeWiki(`${pin.n}: ${pin.label}`)}" aria-label="${escapeWiki(`Nummer ${pin.n}: ${pin.label}`)}">${pin.n}</button>`;
    }).join("");
    const legend = interactive && figure.pins?.length
      ? `<ol class="wiki-legend">${figure.pins.map((pin) => `<li><button type="button" class="wiki-legend-item${isActive(pin.n) ? " is-active" : ""}" data-wiki-figure-ref="${escapeWiki(figureId)}" data-wiki-legend="${pin.n}"><span class="wiki-legend-num">${pin.n}</span><span><strong>${escapeWiki(pin.title)}</strong>${escapeWiki(pin.label)}</span></button></li>`).join("")}</ol>`
      : "";
    const pathBar = figure.pathHint
      ? `<div class="wiki-figure-path"><span>Pfad im Programm:</span> <strong>${escapeWiki(figure.pathHint)}</strong></div>`
      : "";
    return `<figure class="wiki-figure${figure.pathHint ? " wiki-ui-figure" : ""}" data-wiki-figure-id="${escapeWiki(figureId)}">
      <figcaption>${escapeWiki(figure.caption)}
        <button type="button" class="wiki-zoom-button" data-wiki-zoom="${escapeWiki(figureId)}" aria-label="Beispielbild vergrößern">⤢ Vergrößern</button>
      </figcaption>
      ${pathBar}
      <div class="wiki-figure-stage">
        <img src="${escapeWiki(figure.src)}" alt="${escapeWiki(figure.alt)}" loading="lazy" />
        ${pins}
      </div>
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
            const hay = `${sec.title} ${row.control} ${row.does} ${row.hint || ""}`.toLocaleLowerCase("de-DE");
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
      if (walkthroughs.has(sec.id)) {
        const tag = sec.id === "dateiwahl" || sec.id === "ki-wahl" ? "ul" : "ol";
        return `<section class="wiki-section wiki-guide" data-wiki-section-id="${sec.id}">
          <h3>${highlightMatches(sec.title, q)}</h3>
          <${tag}>${sec.rows.map(r => `<li><strong>${highlightMatches(r.control, q)}</strong>
            <p>${highlightMatches(r.does, q)}</p><small>${highlightMatches(r.hint, q)}</small></li>`).join("")}</${tag}>
        </section>`;
      }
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

    const uiFiguresHtml = (chapter.uiFigures || []).map((fig) => renderFigure(fig, true, fig.id)).join("");

    els.content.innerHTML = `${searchBanner}
      <header class="wiki-chapter-header">
        <span class="eyebrow">Kapitel ${escapeWiki(chapter.num)} von ${WIKI_CHAPTERS.length}</span>
        <h2>${escapeWiki(chapter.title)}</h2>
        <p class="wiki-summary">${escapeWiki(chapter.summary)}</p>
      </header>
      ${q ? "" : renderTopics(chapter)}
      ${renderFigure(chapter.figure, true, "workflow")}
      ${uiFiguresHtml}
      ${callouts}
      ${sections}
      ${pager}`;

    if (sectionId) {
      const target = els.content.querySelector(`[data-wiki-section-id="${CSS.escape(sectionId)}"]`);
      if (target) {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
        els.content.scrollTop += target.getBoundingClientRect().top - els.content.getBoundingClientRect().top - 12;
        return;
      }
    }
    els.content.scrollTop = 0;
  }

  function resolveChapterFigure(chapter, figureId) {
    if (!chapter) return null;
    if (!figureId || figureId === "workflow") return chapter.figure || null;
    return (chapter.uiFigures || []).find((f) => f.id === figureId) || chapter.figure || null;
  }

  function highlightPin(figureId, num) {
    const same = wikiState.activePin?.figureId === figureId && wikiState.activePin?.n === num;
    wikiState.activePin = same ? null : { figureId, n: num };
    const els = wikiElements();
    for (const pin of els.content.querySelectorAll("[data-wiki-pin]")) {
      const match = wikiState.activePin && pin.dataset.wikiFigureRef === wikiState.activePin.figureId && Number(pin.dataset.wikiPin) === wikiState.activePin.n;
      pin.classList.toggle("is-active", Boolean(match));
    }
    for (const item of els.content.querySelectorAll("[data-wiki-legend]")) {
      const match = wikiState.activePin && item.dataset.wikiFigureRef === wikiState.activePin.figureId && Number(item.dataset.wikiLegend) === wikiState.activePin.n;
      item.classList.toggle("is-active", Boolean(match));
    }
  }

  function openLightbox(figureId = "workflow") {
    const chapter = WIKI_CHAPTERS.find((c) => c.id === wikiState.chapterId);
    const figure = resolveChapterFigure(chapter, figureId);
    const els = wikiElements();
    if (!figure || !els.lightbox || !els.lightboxFrame) return;
    wikiState.lightboxFigureId = figureId;
    const isActive = (n) => wikiState.activePin?.figureId === figureId && wikiState.activePin?.n === n;
    const pins = (figure.pins || []).map((pin) => `<span class="wiki-pin wiki-pin-static${isActive(pin.n) ? " is-active" : ""}" style="left:${pin.x}%;top:${pin.y}%;" title="${escapeWiki(`${pin.n}: ${pin.label}`)}">${pin.n}</span>`).join("");
    els.lightboxCaption.textContent = figure.pathHint ? `${figure.caption} · ${figure.pathHint}` : figure.caption;
    els.lightboxFrame.innerHTML = `<div class="wiki-figure-stage wiki-lightbox-img-wrap">
      <img src="${escapeWiki(figure.src)}" alt="${escapeWiki(figure.alt)}" />
      ${pins}
    </div>
    <ol class="wiki-legend wiki-lightbox-legend">${(figure.pins || []).map((p) => `<li><span class="wiki-legend-num">${p.n}</span><span><strong>${escapeWiki(p.title)}:</strong> ${escapeWiki(p.label)}</span></li>`).join("")}</ol>`;
    els.lightbox.hidden = false;
    els.closeLightbox?.focus({ preventScroll: true });
  }

  function closeLightbox() {
    const els = wikiElements();
    if (!els.lightbox || els.lightbox.hidden) return false;
    const targetId = wikiState.lightboxFigureId;
    els.lightbox.hidden = true;
    els.lightboxFrame.innerHTML = "";
    wikiState.lightboxFigureId = null;
    const btn = targetId ? els.content?.querySelector(`[data-wiki-zoom="${CSS.escape(targetId)}"]`) : els.content?.querySelector("[data-wiki-zoom]");
    btn?.focus({ preventScroll: true });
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
    const fallback = document.querySelector(".topbar-more > summary") || document.getElementById("openWikiButton");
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
      const returnTarget = event.currentTarget.closest(".topbar-more")?.querySelector("summary") || event.currentTarget;
      openWikiForCurrentContext();
      wikiState.returnFocus = returnTarget;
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
        restoreOverlayFocus(wikiState.returnFocus, document.querySelector(".topbar-more > summary") || document.getElementById("openWikiButton"), { immediate: true });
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
        wikiState.query = "";
        els.search.value = "";
        wikiState.chapterId = jumpBtn.dataset.wikiJump;
        wikiState.activePin = null;
        renderNav();
        renderChapterContent(jumpBtn.dataset.wikiJumpSection || null);
        return;
      }
      const pinBtn = event.target.closest("[data-wiki-pin]");
      if (pinBtn) {
        const figId = pinBtn.dataset.wikiFigureRef || "workflow";
        const num = Number(pinBtn.dataset.wikiPin);
        highlightPin(figId, num);
        const item = els.content.querySelector(`[data-wiki-figure-ref="${CSS.escape(figId)}"][data-wiki-legend="${num}"]`);
        item?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }
      const legendBtn = event.target.closest("[data-wiki-legend]");
      if (legendBtn) {
        highlightPin(legendBtn.dataset.wikiFigureRef || "workflow", Number(legendBtn.dataset.wikiLegend));
        return;
      }
      const zoomBtn = event.target.closest("[data-wiki-zoom]");
      if (zoomBtn) {
        openLightbox(zoomBtn.dataset.wikiZoom || "workflow");
        return;
      }
      if (event.target.tagName === "IMG" && event.target.closest(".wiki-figure-stage") && !event.target.closest(".wiki-lightbox")) {
        const figId = event.target.closest("[data-wiki-figure-id]")?.dataset.wikiFigureId || "workflow";
        openLightbox(figId);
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
