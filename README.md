# Funk A – Lern-App Amateurfunk Klasse A

Private Lern-Web-App für die deutsche Amateurfunkprüfung (Klassen N, E, A). Statische Seite für GitHub Pages
(`main:/docs`), Vanilla-JS als ES-Module, kein Build-Schritt für den App-Code. Die Inhalte sind verschlüsselt und
werden erst nach der Anmeldung im Browser entschlüsselt.

## Aufbau

```
docs/                    veröffentlichte Seite
  index.html, sw.js, manifest.webmanifest, icons/
  css/app.css
  js/                    App (ES-Module)
    app.js               Start, Anmeldung, Router (#/…)
    auth.js, crypto.js   Anmeldung, Web-Crypto (AES-GCM, PBKDF2)
    content.js           einziger Zugriff auf das Inhaltspaket (Pfade, Abschnitte, Fragen)
    store.js, sync.js    Fortschritt (localStorage, Notfallkopien) und Abgleich mit einem privaten Gist
    registry.js          selbst registrierte Nutzer (users-registry.json im Gist)
    backup.js            Export/Import, Ersetzen älterer Stände
    sync-indicator.js    Sync-Wolke in der Kopfzeile mit Popover
    srs.js, flow.js      Wiederholung (Kästen 0–6; Kasten steigt nur, wenn die Frage neu oder fällig ist,
                         sicher = Kasten 4), Lernfluss und Modi; Regeln für Nutzer in build/lernplan.md
    md.js                Markdown + LaTeX ($…$) für Inhaltstexte
    tools.js             Werkzeuge: Arbeitsplatz (PC) bzw. Bottom-Sheet (Handy)
    calculator*.js, notepad.js, formulas.js, formula-cards.js, fsindex.js
    views/               Seiten (Übersicht, Sitzung, Frage, Einstellungen …)
  vendor/katex/          KaTeX 0.16.11 (gepinnt, MIT)
  data/                  users.json, content.enc, config.enc, formelsammlung/, img/
tools/                   Node-Skripte (nur node:-Builtins)
  build-content.mjs      build/content.json + tools/secrets.json → docs/data/*.enc, users.json
  add-user.mjs           Nutzer anlegen/ändern/entfernen ohne Neuverschlüsselung
  lib/                   Verschlüsselung (pack.mjs), Pfade, Paketprüfung
  test/                  node:test (npm test)
```

## Inhalte bauen

1. `build/content.json` erzeugen (Format: Kommentar in `docs/js/content.js`).
2. `tools/secrets.example.json` nach `tools/secrets.json` kopieren, Nutzer und Gist eintragen.
3. `node tools/build-content.mjs` prüft das Paket und schreibt `docs/data/content.enc`, `config.enc`, `users.json`.

Der Inhaltsschlüssel liegt in `build/content-key.b64` und wird wiederverwendet. Geht er verloren, entsteht beim
nächsten Bauen ein neuer und alle Nutzer müssen sich neu anmelden (Fortschritt bleibt erhalten).

## Nutzer

Zwei Quellen, beim Anmelden werden beide gelesen:

- **Fest eingebaut** (`docs/data/users.json`, aus `tools/secrets.json`):
  ```
  node tools/add-user.mjs <name> <passwort>      # anlegen oder Passwort ändern
  node tools/add-user.mjs --remove <name>
  ```
- **Selbst registriert** mit Einladungscode: `"invite": "<code>"` in `tools/secrets.json` (und Gist-Sync) eintragen,
  neu bauen. Der Build legt in `users.json` zusätzlich `invite` (K mit dem Code eingepackt), `registry` (Gist-ID)
  und `registryOwner` (GitHub-Login für die raw-URL; aus `gist.owner` oder per API) ab. Im Anmeldefenster:
  „Neu hier? Mit Einladungscode registrieren“ → Code entsperrt K und damit `config.enc` mit dem Gist-Token, der
  neue Eintrag (K mit eigenem Passwort, Schlüssel `sha256(name)`) kommt in die Gist-Datei `users-registry.json`.
  Vergebene Namen (auch fest eingebaute) werden abgelehnt.
- **Passwort ändern** geht in den Einstellungen unter Konto und schreibt immer einen Eintrag in
  `users-registry.json`. Der Registry-Eintrag wird beim Anmelden zuerst probiert; bei fest eingebauten Nutzern
  bleibt das alte Passwort aus `users.json` zusätzlich gültig, bis es dort geändert oder entfernt wird.
- Die Registry wird vor der Anmeldung ohne Token gelesen: GitHub-API (`?t=` gegen den 60-s-Cache, 60 Anfragen/h
  je IP), sonst raw-URL (`gist.githubusercontent.com`, bis 5 min CDN-Cache), sonst der zuletzt gelesene Stand
  aus localStorage. Einladungscode ändern = `invite` ändern und neu bauen; Nutzer entfernen = Eintrag aus
  `users-registry.json` im Gist löschen.

Achtung: Mit `registry` steht die Gist-ID im Klartext auf der Seite. Der Gist (geheim, aber nicht privat) ist
damit für jeden lesbar, der die Seite kennt: gewrappte Schlüssel und Fortschrittsdateien inklusive eigener Notizen.

## Sync und Sicherung

`gist.token` (Token mit Gist-Recht) und `gist.id` (privater Gist) in `tools/secrets.json`, danach neu bauen. Jeder
Nutzer bekommt eine Datei `progress-<sha256(name) kurz>.json` im Gist. Ohne Gist bleibt der Fortschritt lokal.
Abgleich: nach 10 Antworten, 60 s nach der letzten Änderung, beim Wieder-online-Gehen und von Hand; Zusammenführen
je Eintrag nach `updatedAt` (`mergeProgress` in `store.js`).

- **Sync-Wolke** oben rechts: Haken = synchronisiert, Pfeil = läuft, durchgestrichen = offline, Ausrufezeichen =
  Fehler. Klick zeigt „Zuletzt synchronisiert um …“ und „Jetzt synchronisieren“.
- **Einstellungen → Sicherung:**
  - *Fortschritt herunterladen* (JSON-Datei) und *Sicherung einlesen* (Vorschau, dann Zusammenführen; nie
    Überschreiben). Rohe `progress-*.json` aus dem Gist lassen sich ebenso einlesen.
  - *Ältere Stände (Gist):* jede Sync-Schreibung ist eine Gist-Revision (`GET /gists/<id>/commits`). Angezeigt
    werden die Revisionen, in denen sich der eigene Stand geändert hat, mit gesehenen Fragen und Fortschritt %.
    *Zusammenführen* oder *Ersetzen* (mit Bestätigung). Ersetzen stempelt den alten Stand mit „jetzt“ und setzt
    später Gelerntes zurück, damit er auch beim Abgleich mit anderen Geräten gewinnt (`replaceProgress`).
  - *Notfallkopien (dieses Gerät):* vor jedem Sync-Schreiben, Import und Wiederherstellen legt die App den
    bisherigen Stand in localStorage (`fla.backup.<id>`) ab, je drei automatische und drei gezielte.

## Entwickeln und testen

```
npm test                 # Rechner, SRS, Lernfluss, Merge, Sync (Stub), Markdown, Crypto Node↔Browser
npm run serve            # http://localhost:8123 (Service Worker auf localhost aus)
```
