# Komponenten von Drittanbietern

TraceLine by Scholle 0.23.0 · TraceLine selbst steht unter der [GPL-3.0-or-later](LICENSE).

Die **[vollständigen Lizenztexte und Urhebervermerke](licenses/THIRD_PARTY_LICENSES.txt)** aller Komponenten, die in ein Desktop-Paket gelangen, erzeugt `scripts/build-third-party-licenses.mjs` aus den Lockdateien: Rust-Pakete aller Zielplattformen, Rust-Standardbibliothek, die JavaScript-Bibliotheken samt der darin gebündelten Pakete, Schrift, llama.cpp-Bestandteile und Windows-Installer. In der App stehen sie unter „Mehr“ → „Über TraceLine“.

Das [Inventar der Lockdateien](licenses/dependencies.json) listet zusätzlich alle Pakete einschließlich der Entwicklungswerkzeuge mit Version, Lizenzangabe und Quelle.

Bei Paketen mit Lizenzwahl nutzt TraceLine die MIT-Lizenz (zum Beispiel jszip) beziehungsweise Apache-2.0 (DOMPurify).

| Komponente | Nachweis |
|---|---|
| Tauri 2.11.5 | MIT oder Apache-2.0 laut Cargo-Manifest, siehe Inventar |
| jsPDF 4.2.1 | [MIT](vendor/jspdf.LICENSE) |
| html2pdf.js 0.14.0 | [MIT](licenses/html2pdf.js.txt) und [Bündelhinweise](vendor/html2pdf.bundle.min.js.LICENSE.txt) |
| PDF.js 5.4.149 | [Apache-2.0](licenses/pdfjs-dist.txt) |
| docx 9.7.1 | [MIT](licenses/docx.txt) |
| Mammoth 1.12.1 | [BSD-2-Clause](licenses/mammoth.txt) |
| Liberation Sans | [Schriftlizenz](vendor/LICENSE_LIBERATION) |
| llama.cpp b10516 | [MIT](licenses/llama.cpp.txt), [Quellstand](https://github.com/ggml-org/llama.cpp/tree/b95502ba9aa0eb73a2f4fc8878d7fbe6a847a0b9) |
| nlohmann/json 3.12.0 im llama.cpp-Quellstand | [MIT](licenses/nlohmann-json.txt) |
| cpp-httplib im llama.cpp-Quellstand | [MIT](licenses/cpp-httplib.txt) |
| subprocess.h im llama.cpp-Quellstand | [Unlicense](licenses/subprocess-h.txt) |
| NSIS (Windows-Installer) | zlib/libpng, siehe vollständige Lizenztexte |
| Microsoft Edge WebView2 Runtime (Offline-Installer im Windows-Paket) | Lizenzbedingungen von Microsoft: https://developer.microsoft.com/microsoft-edge/webview2/ |

## Rust-Pakete mit MPL-2.0

[Lizenztext](licenses/MPL-2.0.txt) und Originalquellen der festgelegten Versionen

- [cssparser 0.36.0](https://crates.io/api/v1/crates/cssparser/0.36.0/download)
- [cssparser-macros 0.6.1](https://crates.io/api/v1/crates/cssparser-macros/0.6.1/download)
- [dtoa-short 0.3.5](https://crates.io/api/v1/crates/dtoa-short/0.3.5/download)
- [option-ext 0.2.0](https://crates.io/api/v1/crates/option-ext/0.2.0/download)
- [selectors 0.36.1](https://crates.io/api/v1/crates/selectors/0.36.1/download)

Die Komponenten document-text und platform-documents unter `src-tauri/crates/` sind eigener Code desselben Urhebers und stehen wie TraceLine unter der GPL-3.0-or-later. Sprachmodelle werden separat ausgewählt und sind hier nicht enthalten.
