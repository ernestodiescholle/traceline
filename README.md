<div align="center">

<img src="assets/app-icon.svg" width="96" height="96" alt="TraceLine-Symbol">

# TraceLine by Scholle

**Jede Spur nachvollziehbar – von der ersten Quelle bis zum Bericht.**

Idee, Konzept und Entwicklung · [Ernst Schollenberger](https://github.com/ernestodiescholle)

[![Lizenz: GPL-3.0-or-later](https://img.shields.io/badge/Lizenz-GPL--3.0--or--later-2f6f9f)](LICENSE)
![macOS · Windows](https://img.shields.io/badge/Desktop-macOS%20·%20Windows-526c78)
![Lokal und offline](https://img.shields.io/badge/Daten-lokal%20·%20offline-5f6f4a)

[Video](#video) · [Herunterladen](#herunterladen) · [Datenschutz](docs/DATENSCHUTZ.md) · [Lokale KI](docs/LOKALE-KI.md) · [Mitwirken](CONTRIBUTING.md) · [English](#english)

</div>

TraceLine ist eine Desktop-App für Recherchen in öffentlich zugänglichen Quellen (OSINT). Im Modus **Recherche** hältst du Funde mit ihren Belegen als Karten fest, verbindest sie zu einem Rechercheweg und schreibst daraus einen Bericht. Im Modus **Dokumentation** erfasst du Abläufe chronologisch mit Checklisten und Vorlagen.

So bleibt jedes Ergebnis nachvollziehbar: Im Berichtseditor springst du von einem Absatz zur zugehörigen Karte und prüfst dort Quelle, Abrufzeit und Belege. Vor dem Export prüft TraceLine unter anderem, ob Quellen fehlen oder eine Herleitung unklar ist. Alles bleibt auf deinem Rechner, ohne Konto und ohne Cloud.

## Video

https://github.com/user-attachments/assets/4aa4a428-e73a-44fa-8937-16c097b301ba

### Der neue Berichtseditor in TraceLine 0.26

https://github.com/user-attachments/assets/9eaf425c-e8f8-4c48-b519-b5389de07a62

[Release-Notizen zu 0.26.0](https://github.com/ernestodiescholle/traceline/releases/tag/0.26.0)

## Herunterladen

**macOS 0.26.0 · Windows 0.26.0** · Oberfläche auf Deutsch · [Änderungen](CHANGELOG.md)

[![TraceLine für macOS herunterladen](https://img.shields.io/badge/macOS_12+-DMG_herunterladen-2f6f9f?style=for-the-badge)](https://github.com/ernestodiescholle/traceline/releases/download/0.26.0/TraceLine-by-Scholle_0.26.0_universal.dmg)
[![TraceLine für Windows herunterladen](https://img.shields.io/badge/Windows_x64-Setup_0.26.0_herunterladen-2f6f9f?style=for-the-badge)](https://github.com/ernestodiescholle/traceline/releases/download/0.26.0/TraceLine-by-Scholle_0.26.0_x64-setup.exe)

- **macOS** (Apple Silicon und Intel): DMG öffnen und TraceLine in den Ordner „Programme“ ziehen. Meldet macOS beim ersten Start, dass die App nicht überprüft werden konnte, öffne **Systemeinstellungen → Datenschutz & Sicherheit** und wähle **Trotzdem öffnen**.
- **Windows** (x64): Setup starten. Warnt SmartScreen, wähle **Weitere Informationen → Trotzdem ausführen**.

Solche Warnungen erscheinen, weil die Pakete nicht mit einem kostenpflichtigen Entwicklerzertifikat signiert sind. Vergleiche deshalb vor dem Öffnen die SHA-256-Prüfsumme mit der Datei `SHA256SUMS.txt` aus den [Release-Notizen](https://github.com/ernestodiescholle/traceline/releases) der jeweiligen Version. Dort steht auch der Quellstand der Pakete. Kein Paket enthält ein Sprachmodell.

## Was TraceLine kann

| | |
|---|---|
| 🧭 **Recherche-Canvas** | Konten, Adressen, Webseiten, Personen und Dokumente als Karten anlegen und zu einem Rechercheweg verbinden. Jede Karte kann eigene Felder mit frei gewähltem Namen bekommen. Gruppen und eine Mini-Map halten auch große Vorgänge übersichtlich. |
| 📎 **Belege an jeder Karte** | Bildschirmfotos, PDFs und weitere Dateien mit Quelle, Abrufzeit und SHA-256-Prüfsumme. Die Beleggalerie zeigt alle Dateien eines Vorgangs auf einen Blick. |
| 🔗 **Bewertete Verbindungen** | Zu jeder Verbindung hältst du fest, welches Merkmal sie stützt und wie sicher du dir bist. |
| 🔎 **Übersichten** | Die Rechercheübersicht zeigt den Weg vom Hinweis bis zum Ergebnis, die Personenübersicht fasst angeheftete Funde als Steckbrief zusammen. Beide lassen sich als PNG speichern. |
| 📝 **Bericht mit Rückverweis** | Den Bericht direkt im Dokument schreiben, mit farbiger Gliederung, Formulierungsbausteinen, Hervorhebungen und Listen. Mit **Im Canvas zeigen** gelangst du von einem Absatz zur zugehörigen Karte und prüfst die Grundlage. |
| 📄 **PDF-Export** | Vor dem Export prüft TraceLine gezielt, ob Quellen fehlen, eine Herleitung unklar ist oder Belegdateien noch keine Prüfsumme haben. |
| 🗂️ **Dokumentation** | Ein zweiter Modus für chronologische Abläufe mit Checklisten und Vorlagen. |
| 🔁 **Weitergabe und Sicherung** | Einzelne Vorgänge als ZIP weitergeben, Vollsicherungen übernehmen – mit Vergleich vor dem Import. |
| 🤖 **Optionale lokale KI** | Formulierungshilfe mit einem selbst gewählten Sprachmodell, das komplett auf deinem Rechner läuft, zum Beispiel Gemma 4 12B ([Download und Einrichtung](docs/LOKALE-KI.md)). Ohne Modell funktioniert alles genauso. |

**Lokal statt Cloud.** Kein Konto, keine Telemetrie, keine Übertragung an Dritte. Die App funktioniert offline. Deine Daten liegen in einem Ordner auf deinem Rechner. [Wo liegen meine Daten?](docs/DATENSCHUTZ.md)

![Recherche zum fiktiven Stadtgarten Nord. Zwei Pfade führen von der Projektseite über einen Jahresbericht und eine Kontaktadresse zu weiteren Funden.](docs/canvas.png)

*Ein Rechercheweg im Canvas: Die Verbindungen zeigen, wie ein Fund zum nächsten geführt hat, die Karten nennen die jeweilige Quelle. Alle Daten sind erfunden.*

## Verantwortung und Daten

TraceLine ist ein unabhängiges Projekt für Menschen, die etwa im Journalismus, in der Forschung, in der Strafverfolgung oder bei der Aufklärung von Sachverhalten recherchieren. Prüfe vor dem Erfassen und Teilen, welche Informationen du dafür verwenden darfst. Ein öffentlicher Fund kann personenbezogene Daten enthalten. Bewerte jede Zuordnung anhand ihrer Quelle.

Nutze für eine Übernahme immer eine Kopie. Bewahre die Originalablage auf und prüfe nach dem Import auch die Belege. [Ablage, Sicherungen und Löschung](docs/DATENSCHUTZ.md)

## Aus dem Quellcode starten

Das brauchst du nur, wenn du am Code mitarbeiten oder TraceLine ohne Installation im Browser ansehen möchtest.

1. Installiere [Node.js 22](https://nodejs.org/). Dabei wird npm mitinstalliert.
2. Lade den Quellcode herunter: oben auf dieser Seite **Code → Download ZIP**, dann entpacken. Alternativ das Repository mit Git klonen.
3. Öffne ein Terminal in diesem Ordner und führe diese Befehle aus:

   ```sh
   npm ci
   npm start
   ```

4. Öffne im Browser `http://127.0.0.1:4273`, am besten in einem separaten Browserprofil, und lege über **Neuer Vorgang → OSINT-Recherche** einen Test mit erfundenen Daten an.

Mit Strg+C im Terminal beendest du die Browserfassung wieder. Sie ist nur für Tests mit erfundenen Daten gedacht. Für die echte Arbeit nimm die Desktop-App. Wie du sie selbst baust, steht im [Entwicklerleitfaden](CONTRIBUTING.md).

## Mitwirken

Fehlermeldungen, Verbesserungsvorschläge und Beiträge sind willkommen. Bitte verwende dabei ausschließlich erfundene Daten. Beachte die [Hinweise für Beiträge](CONTRIBUTING.md), den [Verhaltenskodex](CODE_OF_CONDUCT.md) und die [vertrauliche Meldung von Sicherheitsproblemen](SECURITY.md).

## English

**TraceLine by Scholle** is a local-first desktop workspace for open-source research. Capture every finding as a card with its evidence (screenshots, files, source, access time, SHA-256), connect the cards into a research trail, and write PDF reports. In the report editor you can jump from a paragraph back to its card and check the sources and evidence. No account, no cloud, works offline. An optional local language model can help with wording; no model is bundled. The interface is in German. Release packages for macOS and Windows are not signed with a developer certificate and the macOS package is not notarized; verify them against `SHA256SUMS.txt`. To try the browser version with fictional data, run `npm ci` and `npm start` with Node.js 22 and visit `http://127.0.0.1:4273`.

## Lizenz

TraceLine by Scholle
Copyright (C) 2026 Ernst Schollenberger

TraceLine ist freie Software: Du kannst sie unter den Bedingungen der GNU General Public License, wie von der Free Software Foundation veröffentlicht, weitergeben und/oder verändern, entweder gemäß Version 3 der Lizenz oder (nach deiner Wahl) jeder späteren Version. TraceLine wird in der Hoffnung bereitgestellt, dass es nützlich ist, aber OHNE JEDE GEWÄHRLEISTUNG – sogar ohne die implizite Gewährleistung der MARKTREIFE oder der EIGNUNG FÜR EINEN BESTIMMTEN ZWECK. Maßgeblich ist der englische [Lizenztext](LICENSE).

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details.

Wer TraceLine verändert weitergibt, muss die Urheberhinweise erhalten und die Änderungen kenntlich machen (GPL-3.0, Abschnitte 4 und 5). Bitte veröffentliche veränderte Fassungen unter einem eigenen Namen, damit sie nicht mit „TraceLine by Scholle“ verwechselt werden.

Komponenten von Drittanbietern behalten ihre eigenen Lizenzen: [Übersicht](THIRD_PARTY_NOTICES.md) und [vollständige Lizenztexte](licenses/THIRD_PARTY_LICENSES.txt). In der App stehen beide unter „Mehr“ → „Über TraceLine“. Die Musik im Vorstellungsvideo ist eigens erzeugt und gehört zum Projekt.
