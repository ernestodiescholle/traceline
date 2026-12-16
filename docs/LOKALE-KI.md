# Optionale lokale Texthilfe

Du kannst sämtliche Recherchen und Berichte ohne Sprachmodell bearbeiten. Wenn du Formulierungshilfe möchtest, brauchst du die Desktop-App mit dem lokalen Worker und eine separat beschaffte, kompatible GGUF-Datei.

1. Prüfe Herkunft, Modelllizenz und verfügbare Prüfsummen. Eine in der Oberfläche genannte Variante ist Gemma 3 12B in der Quantisierung Q4_K_M. Beachte die Angaben des [Modellanbieters](https://ai.google.dev/gemma) und des jeweiligen GGUF-Anbieters.
2. Wähle die lokale Modelldatei in den Einstellungen aus. TraceLine liefert keine Modellgewichte mit. Der Speicherbedarf hängt von Modellgröße, Quantisierung und Kontextlänge ab. Plane neben dem Modell Platz für Kontext und Betriebssystem ein.
3. Teste mit einem kurzen erfundenen Absatz. Prüfe besonders Namen, Zahlen, Quellen und Unsicherheiten vor der Übernahme. Sprachmodelle können plausible, aber unbelegte Aussagen erzeugen.

Der Worker verwendet [llama.cpp b10516 unter MIT](../THIRD_PARTY_NOTICES.md) und verarbeitet die übergebenen Texte lokal. Die Lizenz von TraceLine gilt nicht automatisch für ein separat bezogenes Modell. Teile bei Problemen nur Modellbezeichnung, Plattform, Fehlermeldung und ein erfundenes Beispiel.
