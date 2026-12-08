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
    store.js, sync.js    Fortschritt (localStorage) und Abgleich mit einem privaten Gist
    srs.js, flow.js      Wiederholung (Kästen 0–6), Lernfluss und Modi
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

## Nutzer anlegen

```
node tools/add-user.mjs <name> <passwort>      # anlegen oder Passwort ändern
node tools/add-user.mjs --remove <name>
```

## Sync

`gist.token` (Token mit Gist-Recht) und `gist.id` (privater Gist) in `tools/secrets.json`, danach neu bauen. Jeder
Nutzer bekommt eine Datei `progress-<sha256(name) kurz>.json` im Gist. Ohne Gist bleibt der Fortschritt lokal.

## Entwickeln und testen

```
npm test                 # Rechner, SRS, Lernfluss, Merge, Sync (Stub), Markdown, Crypto Node↔Browser
npm run serve            # http://localhost:8123 (Service Worker auf localhost aus)
```
