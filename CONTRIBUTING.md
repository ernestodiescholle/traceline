# Entwicklung

TraceLine besteht aus klassischen Browser-Skripten mit gemeinsamem Gültigkeitsbereich, Tauri 2, Rust und einem optionalen lokalen C++-Worker. Die Reihenfolge in index.html ist relevant. Die gemeinsame Normalisierung und die Speicherprüfungen müssen beim Wechsel zwischen Versionen erhalten bleiben.

Für den lokalen Testlauf sind Node.js 22, Rust mit Cargo, die Systemvoraussetzungen für Tauri 2 und die Playwright-Browser erforderlich. Für die lokale KI-Laufzeit kommen CMake und ein C++-Compiler hinzu.

```sh
npm ci
npm run check
npm run desktop:assets
npm run release:check
npx playwright install chromium webkit
npx playwright test --project=chromium --project=webkit
cd src-tauri
cargo fmt --all --check
cargo clippy --workspace --locked --all-targets -- -D warnings
cargo test --workspace --locked
```

`npm run release:check` prüft den Herkunftsnachweis gegen den aktuellen Git-Commit und läuft deshalb nur in einem Git-Checkout, nicht in einem Export ohne `.git`. Dort genügen `npm run check`, `npm run desktop:assets` und `node scripts/check-release.mjs`. `--workspace` schließt die Bausteine document-text und platform-documents unter `src-tauri/crates/` ein.

Für die Desktop-Entwicklung im Projektstamm bei Bedarf mit `npm run desktop:runtime` die festgelegten Laufzeitquellen abrufen und danach `npm run desktop:dev` verwenden. Im Repository liegen keine Modellgewichte. Die Datei scripts/build-windows.yml.example ist eine inaktive Testvorlage.

Für Änderungen an Abhängigkeiten die Lockdateien prüfen. Nach npm ci und cargo fetch --locked im Rust-Projekt lässt sich das Inventar mit Python ab 3.11 im Projektstamm über `python3 scripts/license-inventory.py` erneuern. Die vollständigen Lizenztexte der ausgelieferten Komponenten erzeugt `node scripts/build-third-party-licenses.mjs`; `release:check` meldet über `--check`, wenn die Datei nicht mehr zu den Lockdateien passt.

## Lizenz und Beiträge

TraceLine steht unter der GPL-3.0-or-later. Neue eigene Quelldateien bekommen dieselbe Kopfzeile wie die bestehenden (`SPDX-License-Identifier: GPL-3.0-or-later`, Urhebervermerk). Beiträge werden unter derselben Lizenz angenommen; bestehende Urhebervermerke bleiben erhalten.

Nur synthetische Testdaten verwenden. Keine lokalen Profile, privaten Ablagen, vollständigen Protokolle oder personenbezogenen Bildschirmfotos einchecken. Änderungen an Import und Speicherlogik mit unterschiedlichen und identischen Fassungen testen. Bei Konflikten müssen die Originale erhalten bleiben.

## Desktop bauen

Installiere die [Systemvoraussetzungen für Tauri 2](https://v2.tauri.app/start/prerequisites/) für dein Betriebssystem. Verwende einen sauberen Git-Checkout und führe zuerst `npm ci` aus. Die folgenden Befehle bereiten auch den lokalen KI-Worker vor und benötigen CMake, einen C++-Compiler sowie beim ersten Lauf Zugriff auf die festgelegten Quellen.

| Ziel auf dem jeweiligen System | Befehl |
| --- | --- |
| macOS ab 12, DMG | `npm run desktop:build:dmg` |
| Windows, NSIS mit WebView2 | `npm run desktop:build:windows` |

Für veröffentlichte Pakete wird macOS als Universal-Build für Apple Silicon und Intel erzeugt. Dafür werden die Rust-Ziele `aarch64-apple-darwin` und `x86_64-apple-darwin` benötigt:

```sh
npm run desktop:runtime && npm run desktop:assets
npm run release:build -- --target universal-apple-darwin --bundles app,dmg
npm run release:collect
```

Unter Windows folgt auf `npm run desktop:build:windows` ebenfalls `npm run release:collect`. Das Sammeln prüft die Programmdatei auf lokale Build-Pfade, verweigert Artefakte aus einem anderen Quellstand und legt die Pakete mit `BUILD_PROVENANCE.json` und `SHA256SUMS.txt` unter `release/<Version>/` ab.

Verwende für die Entwicklung ein separates Betriebssystemkonto mit synthetischen Daten. Installationen mit gleicher Anwendungskennung können dieselbe Ablage verwenden.

## Kompatibilität

Die Tests für ältere Weitergaben und Profile verwenden synthetische Dateien. Für einen optionalen Rundlauf kann `TRACELINE_V227_SOURCE` auf einen vertrauenswürdigen kompatiblen Quellordner zeigen. Ohne zusätzliche Testbestände bleiben die entsprechenden Prüfungen aus. Verwende dabei ausschließlich erfundene Daten. Bestehende Speicherschlüssel, Formatkennungen und Prüfsummen sind für die Lesbarkeit älterer Sicherungen relevant.

## Änderungen einreichen

Beschreibe das Problem, deine Lösung und die tatsächlich ausgeführten Prüfungen. Trenne funktionale Änderungen von reiner Formatierung. Ergänze für Fehler nach Möglichkeit einen Regressionstest. Prüfe vor dem Einreichen auch neue Dateien auf lokale Pfade und echte Daten. Beachte den [Verhaltenskodex](CODE_OF_CONDUCT.md) und [SECURITY.md](SECURITY.md).
