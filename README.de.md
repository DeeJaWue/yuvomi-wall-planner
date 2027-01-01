# Wandplaner für Yuvomi

[English](README.md) · **Deutsch**

Ein interaktiver Familien-Wandkalender für ein Tablet, als Modul für [Yuvomi](https://github.com/ulsklyc/yuvomi). Auf Englisch heißt er in Yuvomi **Wall Planner**.

## Über dieses Projekt

**Ich habe dieses Modul für meine eigene Familie machen lassen, genau für das, was wir zu Hause brauchen.** Ich bin kein Entwickler: Ich beschreibe, was wir brauchen, und Claude, eine KI von Anthropic, schreibt den Code. Ich teile es, weil es vielleicht auch anderen nützt 🙂

- Es ist für unseren Alltag gemacht. Zu eurem passt es vielleicht nicht.
- Fehlermeldungen und Anregungen sind willkommen.
- Ich kann nicht versprechen, dass ich die Zeit finde, sie anzugehen, oder dass etwas behoben oder gebaut wird.

![Hauptansicht mit heute, morgen, Aufgaben, Einkaufsliste, Geburtstagen und Müllabfuhr, englische Oberfläche](docs/main.png)

## Kein Ersatz für Yuvomis Wand-Modus

Yuvomi hat einen eigenen Wand-Modus für ein gekoppeltes Tablet. Dieses Modul soll ihm keine Konkurrenz machen. Auch deshalb hat es einen eigenen Namen: Wandplaner, auf Englisch Wall Planner.

- **Yuvomis Wand-Modus kann bewusst weniger.** Er zeigt den Haushalt an. Auf einem gekoppelten Tablet kann man außerdem Aufgaben abhaken und Belohnungen beantragen. Er braucht am Tablet kein Passwort und hat wenige Rechte. Wem das reicht, der nimmt am besten ihn.
- **Der Wandplaner kann viel mehr, und das hat einen Preis.** Wer vor dem Tablet steht, kann für die ganze Familie Termine, Aufgaben, Einkäufe und Geburtstage eintragen, auch Kinder, die das vielleicht nicht sollen. Eine PIN kann neue Einträge schützen, ist aber kein echter Zugriffsschutz.

Ob und wie Yuvomi etwas davon übernimmt, entscheidet allein dessen Entwickler.

## Was er kann

- Uhr, Wetter, heute, morgen, Aufgaben, Einkaufsliste, Geburtstage und Müllabfuhr auf einem Bildschirm
- Aufgaben und Einkäufe abhaken, 8 Sekunden lang rückgängig zu machen. Ist unklar, wer eine Aufgabe erledigt hat, fragt er nach
- Termine, Aufgaben, Einkäufe und Geburtstage eintragen
- Beim Eintippen eines Einkaufs schlägt er vor, was ihr schon einmal eingetragen habt. Antippen fügt es hinzu, in derselben Kategorie wie beim letzten Mal
- Für jeden neuen Termin eine Erinnerung setzen ([Grenzen bei wiederkehrenden Terminen](#erinnerungen))
- Tafel mit einem Stift für jede Person; eine neue Zeichnung erscheint als Kachel, bis jemand auf „Gesehen“ tippt
- Spiegel über die Frontkamera. Nichts wird aufgenommen oder gesendet
- Einstellungen hinter einer PIN mit 4 oder 6 Ziffern: Personen, Kacheln, Tage im Voraus, vorausgewählte Erinnerung, Einkaufsliste, Helligkeit nachts
- Auf Wunsch dieselbe PIN für neue Termine, Aufgaben, Einkäufe oder Geburtstage
- Deutsch und Englisch, je nach Sprache in Yuvomi

| Tafel | Einstellungen |
|---|---|
| ![Tafel mit einer Kinderzeichnung](docs/board.png) | ![Einstellungen mit Personen und Kacheln](docs/settings.png) |

## Welche Tablets

Nur Querformat, nur dunkles Design, ab 8 Zoll. Die Aufteilung richtet sich nach dem Platz, nicht nach dem Gerät:

| Platz | Aufteilung |
|---|---|
| ab 840 Pixel Breite | drei Spalten |
| weniger | zwei Spalten; ist auch wenig Höhe da, teilen sich Aufgaben und Einkauf eine Kachel mit Umschalter |
| schmale Spalten oder wenig Höhe | Geburtstage und Müll werden zu einer Zeile am unteren Rand, „Morgen“ ist eventuell eingeklappt |
| große Wanddisplays | größere Schrift und Knöpfe und mehr Einträge |

Die Schrift wird nie kleiner als auf einem 10-Zoll-Tablet. Wer die Schrift im Browser oder System vergrößert, bekommt die nächste Aufteilung früher.

Geprüft in Chrome am Computer mit 14 Größen von 637 × 477 bis 1920 × 1080 CSS-Pixeln, teils mit auf 130 und 150 % vergrößerter Schrift. Das sollte übliche Android-Tablets von 8 bis 12 Zoll, das iPad mit 11 Zoll, Wanddisplays mit 10 Zoll und Displays mit 21,5 Zoll abdecken. **Auf all diesen Geräten ausprobiert ist er nicht.** Wer eines davon nutzt: [Schreib uns, wie es aussieht](../../issues/new/choose).

![Dieselbe Ansicht auf einem 8-Zoll-Tablet](docs/8-inch.png)

## Voraussetzungen

Yuvomi 2.101.1 oder neuer. Für diese Version wurde das Modul geschrieben.

Ein Modul läuft im Browser mit der Anmeldung der Person, die es öffnet. Lies den Code, bevor du es installierst, wie bei jedem Modul.

## Installation

**Über die Einstellungen von Yuvomi:** Wenn deine Installation es erlaubt (`MODULES_ALLOW_WEB_INSTALL=true`), füge die Adresse dieses Repositorys unter Einstellungen → Module → Eigenes Modul hinzufügen ein. Schalte das Modul danach unter Aktive Module ein.

**Von Hand:** Kopiere den Ordner `wall-planner` in den Ordner `modules/` von Yuvomi. Yuvomi findet ihn ohne Neustart.

Öffne ihn unter `/m/wall-planner`. Mit `?kiosk=1` am Ende wird das Menü von Yuvomi verdeckt.

**Aktualisieren:** Von allein aktualisiert sich nichts. Installiere die neue Version auf demselben Weg wie vorher. Einen von Hand kopierten Ordner ersetzt Yuvomi nicht; lösche ihn zuerst, wenn du auf die Installation über die Einstellungen wechseln willst.

### Konto für das Tablet

Lege in Yuvomi ein normales Mitglied für das Tablet an und gib ihm diese Rechte:

| Modul | Recht |
|---|---|
| Wandplaner, Kalender (enthält Geburtstage), Aufgaben, Einkauf | Schreiben |
| Notizen | Schreiben (für die Einstellungen) |
| Entsorgung | Nur lesen |

Steht das Recht für den Wandplaner selbst auf „Nur lesen“, zeigt Yuvomi darüber einen irreführenden Hinweis, dass man nur lesen kann. Mit dem Recht für Notizen kann das Tablet auch Notizen lesen, die für alle freigegeben sind. Lege die PIN am Tablet selbst fest, damit die Notiz mit den Einstellungen seinem Konto gehört.

Das Konto des Tablets lässt sich unter Einstellungen → Personen ausschalten, damit ihm niemand etwas zuweisen kann.

## Einstellungen und PIN

Tippe auf das Zahnrad. Beim ersten Mal wählst du eine PIN, danach wird sie jedes Mal abgefragt.

Im Abschnitt „PIN“ wählst du, welche neuen Einträge dieselbe PIN brauchen: Termine, Aufgaben, Einkäufe, Geburtstage. Anfangs sind alle vier ausgeschaltet.

- Termine, Aufgaben und Geburtstage: Plus antippen, PIN eingeben, dann öffnet sich das Formular.
- Einkauf: Erst tippen, die PIN wird beim Hinzufügen abgefragt. Danach gehen 2 Minuten lang weitere Einkäufe ohne PIN.
- Abhaken geht immer ohne PIN.
- Nach 5 falschen Versuchen gibt es eine Pause von 30 Sekunden.
- Lässt sich die PIN nicht aus Yuvomi lesen, bleibt gesperrt, was sie schützt.

Die PIN hat 4 Ziffern. Wenn du lieber 6 möchtest, ändere im selben Abschnitt „Länge der PIN“: Der Wandplaner fragt dann zweimal nach einer neuen PIN. Zurück auf 4 Ziffern geht es genauso. Die alte PIN gilt, bis die neue gespeichert ist.

**Die PIN gilt nur am Wandplaner.** Wer Yuvomi selbst öffnet, kann dort weiterhin Einträge anlegen.

Module haben in Yuvomi keinen eigenen Speicher auf dem Server. Deshalb stehen die Einstellungen und die PIN in einer gesperrten Notiz in Yuvomi mit dem Namen „Wandplaner – Einstellungen (Name des Kontos)“ (auf Englisch „Wall Planner – settings (…)“). Ändern können sie nur das Konto, das sie angelegt hat, und Administratoren, aber **alle, die Notizen lesen dürfen, können die PIN lesen**. Sie hält kleine Kinder davon ab, Einstellungen zu ändern oder etwas einzutragen. Sie ist kein Sicherheitsmerkmal.

**Mehrere Tablets:** Gib jedem ein eigenes Konto, dann hat jedes seine eigene PIN und eigene Einstellungen. Ein Tablet, an dem noch nie Einstellungen gespeichert wurden, nutzt die aus der ältesten Notiz. Um es zu trennen, tippe auf das Zahnrad, gib deren PIN ein und speichere einmal. Tablets mit demselben Konto teilen sich alles. Ein Update des Moduls lässt die Notizen unverändert.

PIN vergessen? Lies sie in der Notiz des Tablets nach oder lass sie dort von einem Administrator ändern, auf 4 oder 6 Ziffern.

## Erinnerungen

Der Wandplaner speichert die Erinnerung in Yuvomi, und Yuvomi verschickt sie. Bei wiederkehrenden Terminen erinnert Yuvomi nur an den ersten, egal wo du sie anlegst. Es gibt einen [Wunsch, das zu ändern](https://github.com/ulsklyc/yuvomi/discussions/3862).

## Helligkeit nachts

Das Abdunkeln braucht den [Fully Kiosk Browser](https://www.fully-kiosk.com/) mit eingeschalteter JavaScript-Schnittstelle. Beschränke die Schnittstelle in der URL-Whitelist von Fully auf die Adresse deines Yuvomi. In anderen Browsern, auch in Safari auf dem iPad, bewirkt diese Einstellung nichts.

## Wo die Daten liegen

Alles liegt in Yuvomi, außer der Zeichnung und einer Kopie der Einstellungen (ohne die PIN). Diese bleiben im Browser des Tablets. Das Modul nimmt keinen Kontakt zu anderen Servern auf.

## Entfernen

Lösche das Modul in den Einstellungen von Yuvomi oder den Ordner `modules/wall-planner`, wenn du ihn von Hand kopiert hast. Lösche danach die Notizen „Wandplaner – Einstellungen“.

## Verwendete Schnittstellen von Yuvomi

Lesen: `dashboard`, `calendar`, `tasks`, `shopping`, `shopping/suggestions`, `birthdays`, `waste/occurrences`, `weather`, `notes`.
Schreiben: `calendar`, `tasks`, `tasks/{id}/status`, `shopping/{id}/items`, `shopping/items/{id}`, `birthdays`, `reminders`, `notes`.

## Fragen, Fehler, Ideen

Bitte über die [Issues](../../issues), gern auf Deutsch. So kannst du helfen: [CONTRIBUTING.md](CONTRIBUTING.md). Was sich geändert hat: [CHANGELOG.md](CHANGELOG.md) (beide auf Englisch).

Dieses Projekt gehört nicht zum Yuvomi-Projekt.

## Lizenz

[MIT](LICENSE)
