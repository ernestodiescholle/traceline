# Änderungen

## 0.27.0 · 29.12.2026 · macOS und Windows

- **Vollständiger Zweimonitorbetrieb („Bericht in eigenem Fenster öffnen“):** Auf macOS und Windows lässt sich der vollständige Live-Berichtseditor in einem zweiten Fenster neben dem unveränderten Recherche-Canvas öffnen. Das Hauptfenster bleibt die einzige maßgebliche Datenhaltung und Speicherstelle. Änderungen werden bidirektional live synchronisiert; die Auswahl-Synchronisierung bleibt optional abschaltbar.
- **Datenschutz bei Fensterwechsel, Export und Schließen:** Vorgangswechsel, Arbeitsbereichswechsel, Beenden und PDF-/DOCX-Exporte warten auf bestätigte Übertragung aus dem Berichtsfenster, schützen ungesicherte Eingaben bei Verzögerung, Konflikt oder Verbindungsabbruch und trennen Belegdaten eindeutig pro Vorgang, Arbeitsbereich und Prüfsumme.
- **Windows-WebView2-Kompatibilität:** Das zweite Berichtsfenster übernimmt dieselben Browser-Argumente wie das Hauptfenster, sodass der Zweimonitorbetrieb unter Windows zuverlässig geöffnet bleibt.
- **Quellensteuerung im Bericht:** Neue Option „Quelle im Bericht anzeigen“ pro Entität (standardmäßig aktiviert für bestehende Bestände). Leere Quellenfelder erzeugen keine automatischen Anbieter-Ersatzquellen mehr; bei offenen Änderungsvorschlägen wird transparent angezeigt, warum eine frühere Quelle noch im Bericht steht und wie sie ausgeblendet werden kann.
- **Bilder direkt im Berichtsbereich hinzufügen:** Entitäten und freie Berichtsabschnitte bieten in der Aktionsleiste nun „Bild“. Bei Entitäten wird das Bild unter „Belege“ gespeichert; bei freien Berichtsabschnitten bleibt es ausschließlich im Abschnitt und ist in der Beleggalerie als „Nur Bericht“ gekennzeichnet, ohne im Canvas zu erscheinen.
- **PDF-Export mit internationalen Schriften:** Nicht-lateinische und rechtsläufige Schriften (z. B. Arabisch, Hebräisch, CJK, Emojis) werden ohne Exportabbruch in hoher Auflösung dargestellt, während reguläre Textabschnitte durchsuchbarer Vektor-Text bleiben.
- **Bedienung & Darstellung:** Offene Detailbereiche und Scrollpositionen bleiben bei Live-Aktualisierungen erhalten, aufgeklappte Abschnittsmenüs („Mehr ▾“) überlagern weder benachbarte Abschnitte noch Bildwerkzeuge oder Größenanfasser, die Berichts-Werkzeugleiste hält Prüf-/Einstellungsbuttons kompakt rechts zusammen, „Im Canvas zeigen“ fokussiert die Entität im Hauptfenster ohne das Berichtsfenster zu schließen, und lange Exporte oder Speicherdialoge lösen keine vorzeitige Verbindungswarnung mehr aus.
- **Steuerbare Änderungsprüfung für Berichtstexte:** Im Bereich „Änderungen“ und in den Exporteinstellungen lässt sich die Wortlaut-Prüfung bestehender Texte pro Vorgang deaktivieren (Exportprüfung nennt dies als Hinweis, KI-Prüfung bleibt aktiv). Zusätzlich gibt es „Alle offenen Texte bestätigen“ sowie automatische Wortlaut-Bestätigung nach direktem Tippen und Verlassen eines Absatzes. Abweichende Quellen, Bild-/Dateibeschriftungen und Überschriften bleiben davon getrennt sichtbar und lassen sich gezielt übernehmen („Entfernung übernehmen“, „Quelle übernehmen“, „Beschriftungen übernehmen“, „Überschrift übernehmen“).
- **Integriertes Offline-Wiki & Funktionsreferenz (`Mehr → Hilfe & Wiki` / `F1`):** 12 strukturierte Kapitel erklären sämtliche Schaltflächen, Einstellungen, Tastenkürzel und Abläufe mit Ablaufgrafiken, fokussierten synthetischen Programm-Screenshots inkl. Pfadhinweis und nummerierten Legenden, Volltextsuche, Bild-Lightbox und kontextsensitiven `?`-Direktlinks.
- **Berichtseditor-Layout & Vorschlagstrennung:** Korrigiertes Werkzeugleisten-Layout in WebKit/macOS (kein Abschneiden umbrochener Zeilen, keine überzählige Trennlinie, einzeilige Schaltfläche „Aktionen“ auch bei schmaler Seitenleiste). Manuelle Änderungen im Berichtseditor erscheinen nicht mehr durchgestrichen im Kasten „Geprüfter regelbasierter Vorschlag“, sondern bleiben getrennt über „Unterschiede zum aktuellen Text anzeigen“ vergleichbar.
- **Zweimonitor-Synchronisierung „Im Bericht ausgeben“:** Wird der Haken „Im Bericht ausgeben“ in den Canvas-Details einer Entität entfernt oder wieder gesetzt, übernimmt das geöffnete Berichtsfenster dies sofort – auch dann, wenn der Cursor dort zuletzt im Absatz genau dieser Entität stand. Dabei bleibt die Scrollposition am nächsten verbleibenden sichtbaren Abschnitt verankert (kein Sprung).
- **Berichtsfenster in der Vorgangsübersicht schließen:** Das ausgelagerte Berichtsfenster zeigt nach dem Wechsel zur Vorgangsübersicht sauber „Fenster schließen“ (ohne PDF-Button), lässt sich ohne Fehlermeldung schließen und übernimmt beim Öffnen eines anderen Vorgangs den neuen Fall. Bei einer echten Vorgangsabweichung bietet der Dialog nun „Verknüpften Vorgang öffnen“ (ohne ungesicherte Eingaben zu überschreiben) sowie eine bestätigungspflichtige Option zum Fortfahren.
- **Autosave-Schutz bei Vorgangsabweichung (Zweimonitorbetrieb):** Erkennt die automatische Speicherung im Berichtsfenster einen inzwischen erfolgten Vorgangs- oder Arbeitsbereichswechsel im Hauptfenster, bleibt der ungesicherte Entwurf vollständig geschützt und wird nicht durch den neuen Vorgang ersetzt. Über „Verknüpften Vorgang öffnen“ lässt sich der ursprüngliche Vorgang wiederherstellen und der Entwurf sofort speichern; ein Verwerfen ist nur nach ausdrücklicher Bestätigung möglich. Auch bei einer vorübergehenden Verbindungsunterbrechung bleibt „Vorgang wiederherstellen“ sichtbar, und sobald wieder Antworten eingehen, kehrt der Banner automatisch zum Schutzhinweis zurück.

## 0.26.0 · 23.12.2026 · macOS und Windows

- „Bericht“ öffnet direkt das Dokument mit Gliederung, Entitätsdetails, Formulierungsbausteinen und Exportprüfung.
- Die Gliederung ist von Anfang an farbig: Ohne Kapitel hat jeder Abschnitt seine eigene Farbe, ein Kapitel teilt seine Farbe mit allem, was dazugehört. Unterkapitel und Einträge sind eingerückt und mit Linien verbunden.
- Jede OSINT-Entität kann bis zu 20 eigene Felder mit frei gewähltem Namen erhalten. Sie erscheinen auf der Karte, in der Suche und im Bericht; die lokale KI übernimmt sie, und ein fehlender oder geänderter Wert im Vorschlag wird gemeldet. Pro Feld lässt sich „Im Bericht ausgeben“ abschalten. Bestehende Vorgänge bleiben unverändert. Schon verwendete Feldnamen des Vorgangs werden zum Anklicken angeboten.
- Hinweis zur Weitergabe: Versionen vor 0.26 behalten eigene Felder, zeigen sie aber außer bei „Weitere Angabe“ nur in der Suche. Bei „Weitere Angabe“ geht dort die Einstellung „Im Bericht ausgeben“ verloren. Vorgänge mit internen eigenen Feldern deshalb nur an Version 0.26 oder neuer weitergeben.
- Die Entitätsdetails nennen im Titel die geöffnete Entität und beginnen mit ihren Angaben und eigenen Feldern. Weitere leere Felder sind eingeklappt; Bausteintyp und angeheftete Funde stehen darunter. Im geöffneten Vorgang führt „← Vorgänge“ zur Übersicht, der doppelte Knopf in der Kopfzeile entfällt.
- Behoben: Eine Vollsicherung mit mehr als zehn Vorgängen, die als eigener Arbeitsbereich geöffnet wurde, endete mit „Ungültiges Journal des ZIP-Imports“, und TraceLine startete danach nicht mehr. Die Daten blieben erhalten; eine so blockierte Ablage öffnet diese Version wieder.
- Die Wiederherstellung nach einem unterbrochenen Import prüft zuerst alle Angaben und lässt sich nach einer erneuten Unterbrechung fortsetzen. Bei Widersprüchen bleibt alles unverändert liegen, und TraceLine nennt beim Start den Ordner, der gesichert werden sollte. Ein intakter Profilkatalog geht dabei nicht verloren, abweichende Profilkopien bleiben erhalten.
- Die KI-Redaktion im Bericht akzeptiert mehr natürliche Umformulierungen, etwa andere Satzstellung, Kurzformen, geteilte Sätze und eigene Felder in anderen Worten. Hinweise nennen die Stelle, die zu prüfen ist, und erscheinen je Abweichung nur einmal: umgekehrte Recherchewege oder Aussagen, veränderte Bewertungen und Anzahlen, vertauschte Angaben, neue Namen, Beteiligte, Kennungen oder Übereinstimmungen. Der Vorschlag bleibt immer sichtbar und lässt sich nach eigener Prüfung übernehmen. Die Prüfung ist eine Hilfe und keine vollständige Faktenkontrolle.
- „Änderungen“ bündelt Recherche- und KI-Vorschläge. Für die KI-Redaktion lassen sich einzelne Abschnitte auswählen.
- In den Entitätsdetails lassen sich unter „Bericht“ Formulierungsbausteine an der Schreibstelle einfügen. „Verknüpfung“ ist in drei Fragen gegliedert, seltene Optionen sind eingeklappt.
- Bei neuen OSINT-Vorgängen ist die Confidence-Anzeige zunächst ausgeschaltet.
- Markierter Text in Auftrag, Einleitung, Rechercheabsätzen und Abschluss lässt sich fett, kursiv, unterstrichen, durchgestrichen oder farbig hervorgehoben ausgeben. Aufzählungen und nummerierte Listen sind eingerückt und bleiben auch in der PDF erhalten; Unterebenen mit Tab und Umschalt+Tab.
- Die Formatierung gehört zur jeweiligen Textfassung. Bei einer vollständig ersetzten Fassung bitte Hervorhebungen neu prüfen.
- Bei der Weitergabe bleiben Export und Abbrechen auch mit vielen Formulierungsbausteinen sichtbar. Bausteine lassen sich suchen und gesammelt auswählen; vorausgewählt ist keiner.
- Das Fenster der Formulierungsbausteine und die Bearbeitung eines Bausteins sind größer und besser lesbar.

## 0.25.1 · 21.12.2026 · macOS und Windows

- Automatisch ergänzte Canvas-Standardpositionen reiner Berichtsabsätze und Kapitel lösen beim Start keine Speichersperre mehr aus. Abweichende Berichtstexte und geänderte Kartenpositionen bleiben geschützt.

## 0.25.0 · 19.12.2026 · macOS

- Rückgängig und Wiederholen verwenden im Editor einen gemeinsamen Verlauf pro Textfeld für Eingaben, Bausteine und übernommene Vorschläge.
- Änderungen an Formulierungen sind farblich markiert. Geänderte Zahlen, Beträge, erkannte Kennungen und Links verhindern die Übernahme. Die inhaltliche Prüfung bleibt bei der bearbeitenden Person.
- Gliederung und PDF zählen gleichrangige Einträge fortlaufend. Leere Kapitel erzwingen keine zusätzliche Seite vor dem nächsten Kapitel. Lange Absätze können unter ihrer Überschrift beginnen und auf der nächsten Seite weiterlaufen.
- Mit offenen Seitenleisten steht die Exportprüfung über dem Dokument.
- Im Dokument ersetzen durchsuchbare Formulierungsbausteine den Canvas-Ausschnitt. Die Breite ist anpassbar. Im Reiter Bericht bleibt der Canvas-Ausschnitt verfügbar.
- Markierter Text lässt sich als Baustein speichern oder lokal umformulieren. Erst nach Bestätigung ersetzt ein Vorschlag die Auswahl.
- Innerhalb der Rechercheergebnisse stehen Fließtext, Kapitel, Unterkapitel und Zwischenüberschriften zur Verfügung. Kapitel lassen sich mit ihrem Inhalt verschieben. Nummerierung und PDF-Seitenwechsel sind optional.
- Der Dokumenteditor bietet PDF als Ausgabeformat an. Der Import von Word-Dokumenten bleibt erhalten.

## 0.24.1 · 17.12.2026

- Eigene Abschnitte aus dem Dokument erscheinen auch bei älteren Testständen nicht als Quelle, Personenfund oder Beziehung im Bericht.
- Nur eigene Abschnitte lassen sich im Dokument entfernen, Recherchekarten nie.

## 0.24.0 · 17.12.2026

- Der Bericht lässt sich jetzt direkt im Dokument nachbearbeiten (**Bericht → Dokument bearbeiten**): Texte anpassen, eigene Absätze und Kapitel einfügen. Der Canvas bleibt davon unberührt.
- Die zugeklappte Exportprüfung verdeckt beim Scrollen nicht mehr den Bericht.

## 0.23.0 · 16.12.2026

- Der Recherche-Canvas verbindet Quellen, Personen, Konten und Dokumente mit dem Bericht.
- Arbeitsbereiche, Vorlagen und Profile lassen sich lokal verwalten. Ohne Vorgaben ist beim Anlegen nur das Berichtsdatum vorbelegt.
- Einzelne Vorgänge lassen sich als ZIP weitergeben. Eine Vollsicherung dient zur Übernahme eines Bestands.
- Neben PDF und DOCX steht eine Personenübersicht als PNG zur Verfügung.
- Der Über-Dialog zeigt Urheberschaft, Lizenztexte und Bezugsquellen von Drittkomponenten.
- In der Beleggalerie zeigt ein Klick die Details eines Belegs. Ein Doppelklick oder **Vorschau** öffnet die große Ansicht.
- Die Kopfzeile des Berichts wird unter **Bericht → Exporteinstellungen** mit Live-Vorschau bearbeitet. Ein gewähltes Profil liefert nur die Ausgangswerte und bleibt unverändert.
