# Optionale lokale Texthilfe

Du kannst sämtliche Recherchen und Berichte ohne Sprachmodell bearbeiten. Wenn du Formulierungshilfe möchtest, brauchst du die Desktop-App mit dem lokalen Worker und eine separat beschaffte, kompatible GGUF-Datei.

1. Lade eine kompatible GGUF-Datei herunter und prüfe Herkunft, Lizenz und Prüfsumme. Mit TraceLine erprobt ist **Gemma 4 12B** von Google in der Quantisierung Q4_K_M (siehe unten).
2. Wähle die lokale Modelldatei in den Einstellungen aus. TraceLine liefert keine Modellgewichte mit. Der Speicherbedarf hängt von Modellgröße, Quantisierung und Kontextlänge ab. Plane neben dem Modell Platz für Kontext und Betriebssystem ein.
3. Teste mit einem kurzen erfundenen Absatz. Prüfe besonders Namen, Zahlen, Quellen und Unsicherheiten vor der Übernahme. Sprachmodelle können plausible, aber unbelegte Aussagen erzeugen.

## Erprobtes Modell

| | |
| --- | --- |
| Modell | Gemma 4 12B, instruktionsoptimiert (`gemma-4-12B-it`) |
| Anbieter und Lizenz | Google DeepMind, [Apache 2.0](https://huggingface.co/google/gemma-4-12B-it) |
| Datei | `gemma-4-12B-it-Q4_K_M.gguf`, 7,7 GB |
| Download | [bartowski/gemma-4-12B-it-GGUF auf Hugging Face](https://huggingface.co/bartowski/gemma-4-12B-it-GGUF/blob/main/gemma-4-12B-it-Q4_K_M.gguf) |
| SHA-256 | `3962624dcd25b947d889dc9ae1bf275b61db6cd4dbe694057f34fffef1671509` |
| Arbeitsspeicher | ab 16 GB |

Die GGUF-Datei ist eine Umwandlung des [Originalmodells von Google](https://huggingface.co/google/gemma-4-12B-it) durch einen Dritten. Sie stammt nicht vom TraceLine-Projekt. Vergleiche nach dem Download die Prüfsumme, zum Beispiel mit `shasum -a 256 gemma-4-12B-it-Q4_K_M.gguf` auf macOS oder `Get-FileHash gemma-4-12B-it-Q4_K_M.gguf` in der Windows-PowerShell.

Für Dokumentationsfälle kann in den Einstellungen zusätzlich ein größeres Modell gewählt werden. Bei 32 GB Arbeitsspeicher oder mehr empfiehlt die App Gemma 4 26B-A4B.

Der Worker verwendet [llama.cpp b10516 unter MIT](../THIRD_PARTY_NOTICES.md) und verarbeitet die übergebenen Texte lokal. Die Lizenz von TraceLine gilt nicht automatisch für ein separat bezogenes Modell. Teile bei Problemen nur Modellbezeichnung, Plattform, Fehlermeldung und ein erfundenes Beispiel.
