# Funk A – Lern-App Amateurfunk Klasse A

Private Lern-Web-App für die deutsche Amateurfunkprüfung (Klassen N, E, A). Statische Seite für GitHub Pages
(`main:/docs`), Vanilla-JS als ES-Module, kein Build-Schritt für den App-Code. Die Inhalte sind verschlüsselt und
werden erst im Browser entschlüsselt (Gerät einmal mit dem Zugangscode entsperren, danach Anmeldung nur mit Namen).

## Aufbau

```
docs/                    veröffentlichte Seite
  index.html, sw.js, manifest.webmanifest, icons/
  css/app.css
  js/                    App (ES-Module)
    app.js               Start, Anmeldung, Router (#/…)
    auth.js, crypto.js   Gerät entsperren, Anmeldung mit Namen, Web-Crypto (AES-GCM, PBKDF2)
    content.js           einziger Zugriff auf das Inhaltspaket (Pfade, Abschnitte, Fragen)
    store.js, sync.js    Fortschritt (localStorage, Notfallkopien) und Abgleich mit einem privaten Gist
    registry.js          bekannte Namen (users-registry.json im Gist)
    backup.js            Export/Import, Ersetzen älterer Stände
    sync-indicator.js    Sync-Wolke in der Kopfzeile mit Popover
    srs.js, flow.js      Wiederholung (Kästen 0–6; Kasten steigt nur, wenn die Frage neu oder fällig ist,
                         sicher = Kasten 4), Lernfluss und Modi; Regeln für Nutzer in build/lernplan.md
    md.js                Markdown + LaTeX ($…$) für Inhaltstexte
    tools.js             Werkzeuge: Arbeitsplatz (PC) bzw. Bottom-Sheet (Handy)
    calculator*.js, notepad.js, formulas.js, formula-cards.js, fsindex.js
    views/               Seiten (Übersicht, Sitzung, Frage, Lektion, Einstellungen …)
  vendor/katex/          KaTeX 0.16.11 (gepinnt, MIT)
  data/                  users.json, content.enc, config.enc, formelsammlung/, img/
tools/                   Node-Skripte (nur node:-Builtins)
  build-content.mjs      build/content.json + tools/secrets.json → docs/data/*.enc, users.json
  add-user.mjs           Namen fest eintragen/entfernen ohne Neuverschlüsselung
  lib/                   Verschlüsselung (pack.mjs), Pfade, Paketprüfung
  test/                  node:test (npm test)
```

## Inhalte bauen

1. `build/content.json` erzeugen (Format: Kommentar in `docs/js/content.js`).
2. `tools/secrets.example.json` nach `tools/secrets.json` kopieren, Zugangscode (`invite`), Gist und optional fest
   bekannte Namen eintragen.
3. `node tools/build-content.mjs` prüft das Paket und schreibt `docs/data/content.enc`, `config.enc`, `users.json`.

Der Inhaltsschlüssel liegt in `build/content-key.b64` und wird wiederverwendet. Geht er verloren, entsteht beim
nächsten Bauen ein neuer und jedes Gerät braucht wieder den Zugangscode (Fortschritt bleibt erhalten).

## Anmeldung und Geräte

Anmelden geht nur mit dem Namen, ein Passwort gibt es nicht. Geschützt sind die Inhalte durch den gemeinsamen
**Zugangscode** (`"invite"` in `tools/secrets.json`), den jedes Gerät einmal braucht:

- **Gerät entsperren:** Der Build legt in `users.json` den Eintrag `invite` ab (Inhaltsschlüssel K, mit dem
  Zugangscode eingepackt). Beim ersten Mal auf einem Gerät fragt die App nach Zugangscode und Name; danach liegt K
  in localStorage (`fla.device`) und es reicht der Name.
- **Link mit Code** für Neue: `https://deralo.github.io/funk-lernapp/#code=<Zugangscode>`. Das Fragment geht nicht an
  den Server; die App liest den Code, entsperrt das Gerät und nimmt ihn sofort aus der Adresszeile
  (`history.replaceState`), so landet er weder im Verlauf noch in Lesezeichen. Auch `#/code=…` wird erkannt.
  Den Link nur direkt weitergeben (Messenger), nicht öffentlich posten.
- **Name → Fortschritt:** Nutzer-ID = `sha256(name.trim().toLowerCase())`; daran hängen die Gist-Datei
  `progress-<id[0:16]>.json` und der lokale Stand `fla.progress.<id[0:16]>` (Groß-/Kleinschreibung und Leerzeichen
  am Rand egal). Mehrere Namen auf einem Gerät bleiben getrennt.
- **Unbekannter Name:** Die App fragt im Formular „Profil ‚x‘ gibt es noch nicht. Neu anlegen?“ (gegen Tippfehler).
  Bekannt ist ein Name, der in `users.json` steht (fest eingetragen, `node tools/add-user.mjs <name>`), in
  `users-registry.json` im Gist steht, dessen Fortschrittsdatei es gibt oder von dem auf dem Gerät schon ein Stand
  liegt. Neue Namen trägt die App in `users-registry.json` ein (nur die ID, kein Schlüssel; ältere Einträge mit
  `wrappedKey` aus der Passwort-Zeit gelten weiter als bekannt).
- **Einstellungen → Name und Gerät** (und im Menü): *Name wechseln* beendet die Sitzung, das Gerät bleibt
  entsperrt. *Dieses Gerät vergessen* (mit Bestätigung) löscht zusätzlich den Geräteschlüssel; der Fortschritt
  bleibt im Gist und lokal erhalten.
- **Sitzungen aus der Passwort-Zeit** (`fla.session` = `{ name, id, key }`) laufen ohne Code weiter: `key` wird als
  Geräteschlüssel übernommen. Die Sitzung behält `key`, damit ein Zurückrollen des Codes keine Neuanmeldung braucht.
- Zugangscode ändern = `invite` ändern und neu bauen; bereits entsperrte Geräte bleiben entsperrt (K bleibt
  gleich). Alle Geräte aussperren geht nur mit neuem K (`build/content-key.b64` löschen, neu bauen), dann braucht
  jedes Gerät wieder den Code. Name entfernen = Eintrag aus `users-registry.json` und `progress-…json` im Gist löschen.

Achtung: Mit `registry` steht die Gist-ID im Klartext auf der Seite. Der Gist (geheim, aber nicht privat) ist
damit für jeden lesbar, der die Seite kennt: Nutzer-IDs und Fortschrittsdateien inklusive eigener Notizen. Wer
einen Namen kennt, kann sich auf einem entsperrten Gerät damit anmelden; die Namen schützen nur vor Versehen,
nicht vor Absicht.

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
