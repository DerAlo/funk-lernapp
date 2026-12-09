// Einstellungen → Sicherung (Export/Import, ältere Stände aus dem Gist, Notfallkopien) und Passwort ändern.
import { changePassword, LoginError, MIN_PASSWORD } from '../auth.js';
import { exportFile, parseImport, replaceProgress, summarize } from '../backup.js';
import { h } from '../dom.js';
import { mastery } from '../srs.js';
import { mergeProgress, normalizeProgress } from '../store.js';
import { percent } from './widgets.js';

const REASONS = { sync: 'vor Sync', import: 'vor Import', restore: 'vor Wiederherstellen' };

// Wiederherstellen löst ein Neuzeichnen der Seite aus (store.replace); die Meldung überlebt das hier.
let flash = null;

const formatDateTime = (ts) =>
  new Date(ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** „123 Fragen gesehen · 45 %“ für einen Stand im aktuellen Lernpfad. */
function describe(ctx, progress) {
  const { seen } = summarize(progress);
  const m = mastery(ctx.pathView().questionIds, progress.questions);
  return `${seen} ${seen === 1 ? 'Frage' : 'Fragen'} gesehen · Fortschritt ${percent(m.value)}`;
}

function apply(ctx, progress, mode, label) {
  const { store } = ctx;
  store.saveBackup(mode === 'import' ? 'import' : 'restore');
  const next = mode === 'replace' ? replaceProgress(store.progress, progress) : mergeProgress(store.progress, progress);
  flash = mode === 'replace' ? `Ersetzt durch: ${label}. Der vorherige Stand liegt als Notfallkopie bereit.` : `Zusammengeführt: ${label}.`;
  store.replace(next);
  ctx.sync.syncNow();
}

/** Zeile mit Stand und Knöpfen „Zusammenführen“ / „Ersetzen …“ (mit Bestätigung im UI). */
function restoreRow(ctx, { title, progress, label, allowReplace = true }) {
  const actions = h('div', { class: 'restore-actions' });
  const showButtons = () =>
    actions.replaceChildren(
      h('button', { class: 'btn small', type: 'button', text: 'Zusammenführen', onclick: () => apply(ctx, progress, 'merge', label) }),
      allowReplace && h('button', { class: 'btn small quiet', type: 'button', text: 'Ersetzen …', onclick: confirmReplace }),
    );
  function confirmReplace() {
    actions.replaceChildren(
      h('p', { class: 'small confirm-text', text: 'Aktuellen Stand durch diesen ersetzen? Später Gelerntes gilt dann wieder als neu (auch auf deinen anderen Geräten). Der jetzige Stand wird vorher als Notfallkopie gesichert.' }),
      h('button', { class: 'btn small primary', type: 'button', text: 'Ja, ersetzen', onclick: () => apply(ctx, progress, 'replace', label) }),
      h('button', { class: 'btn small quiet', type: 'button', text: 'Abbrechen', onclick: showButtons }),
    );
  }
  showButtons();
  return h('li', { class: 'restore-row' }, h('div', {}, h('strong', { text: title }), h('span', { class: 'muted small', text: describe(ctx, progress) })), actions);
}

function exportBlock(ctx) {
  return h('button', {
    class: 'btn',
    type: 'button',
    text: 'Fortschritt herunterladen',
    onclick: () => {
      const { name, text } = exportFile(ctx.store.progress, ctx.user.name);
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = h('a', { href: url, download: name, hidden: true });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
  });
}

function importBlock(ctx) {
  const preview = h('div', { class: 'import-preview', hidden: true });
  const input = h('input', { type: 'file', accept: 'application/json,.json', class: 'visually-hidden', id: 'import-file' });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    preview.hidden = false;
    try {
      const { progress, exportedAt, user } = parseImport(await file.text());
      const { seen, lastAt } = summarize(progress);
      const at = exportedAt ?? lastAt;
      const who = user && user !== ctx.user.name ? ` · exportiert von ${user}` : '';
      preview.replaceChildren(
        h('p', { text: `${file.name}: ${seen} ${seen === 1 ? 'Frage' : 'Fragen'}${at ? `, Stand vom ${formatDateTime(at)}` : ''}${who}` }),
        h('p', { class: 'muted small', text: 'Zusammenführen behält bei jeder Frage den neueren Stand; nichts wird blind überschrieben.' }),
        h(
          'div',
          { class: 'actions' },
          h('button', { class: 'btn small primary', type: 'button', text: 'Zusammenführen', onclick: () => apply(ctx, progress, 'import', `Datei ${file.name}`) }),
          h('button', { class: 'btn small quiet', type: 'button', text: 'Abbrechen', onclick: () => (preview.hidden = true) }),
        ),
      );
    } catch (err) {
      preview.replaceChildren(h('p', { class: 'form-error', text: err.message }));
    }
  });
  return h('div', {}, h('label', { class: 'btn', for: 'import-file', text: 'Sicherung einlesen …' }), input, preview);
}

function revisionsBlock(ctx) {
  const box = h('div', { class: 'revisions' });
  const list = h('ul', { class: 'restore-list' });
  const status = h('p', { class: 'muted small' });
  let page = 0;
  let shown = 0; // Seite = 30 Gist-Versionen, gezeigt werden nur die mit verändertem eigenem Stand
  let lastJson = JSON.stringify(normalizeProgress(ctx.store.progress)); // gleiche Stände wie der aktuelle nicht anzeigen
  let loading = false;
  const more = h('button', { class: 'btn small', type: 'button', text: 'Weitere laden', hidden: true, onclick: () => load() });

  async function load() {
    if (loading) return;
    loading = true;
    more.hidden = true;
    status.textContent = 'Lädt ältere Stände aus dem Gist …';
    try {
      const revisions = await ctx.sync.listRevisions(++page);
      let added = 0;
      for (let i = 0; i < revisions.length; i += 4) {
        const batch = revisions.slice(i, i + 4);
        const states = await Promise.all(batch.map((r) => ctx.sync.readRevision(r.version).catch(() => null)));
        batch.forEach((r, j) => {
          const progress = states[j];
          if (!progress) return;
          const json = JSON.stringify(progress);
          if (json === lastJson) return;
          lastJson = json;
          list.append(restoreRow(ctx, { title: formatDateTime(r.at), progress, label: `Stand vom ${formatDateTime(r.at)}` }));
          added += 1;
          shown += 1;
        });
        status.textContent = `Lädt … (${Math.min(i + 4, revisions.length)} von ${revisions.length})`;
      }
      status.textContent = shown ? '' : 'Im Gist gibt es keine älteren Stände deines Fortschritts.';
      more.hidden = revisions.length < 30;
      if (!added && revisions.length === 30) status.textContent = 'Auf dieser Seite nichts Neues, „Weitere laden“ geht weiter zurück.';
    } catch (err) {
      status.textContent = `Ältere Stände konnten nicht geladen werden (${err.message}).`;
      page -= 1;
      more.hidden = false;
    }
    loading = false;
  }

  const start = h('button', {
    class: 'btn',
    type: 'button',
    text: 'Ältere Stände anzeigen',
    onclick: () => {
      start.remove();
      load();
    },
  });
  box.append(
    h('h3', { text: 'Ältere Stände (Gist)' }),
    h('p', { class: 'muted small', text: 'Jeder Abgleich legt im Gist eine Version an. Hier kannst du einen früheren Stand zurückholen.' }),
    start,
    list,
    status,
    more,
  );
  return box;
}

function localBackupsBlock(ctx) {
  const backups = ctx.store.backups().slice().reverse();
  return h(
    'div',
    {},
    h('h3', { text: 'Notfallkopien (dieses Gerät)' }),
    backups.length
      ? h(
          'ul',
          { class: 'restore-list' },
          backups.map((b) => restoreRow(ctx, { title: `${formatDateTime(b.at)} · ${REASONS[b.reason] ?? b.reason}`, progress: b.progress, label: `Notfallkopie vom ${formatDateTime(b.at)}` })),
        )
      : h('p', { class: 'muted small', text: 'Noch keine. Vor jedem Abgleich, Import und Wiederherstellen legt die App hier den bisherigen Stand ab (je die letzten drei).' }),
  );
}

/** Abschnitt „Sicherung“ für die Einstellungen. */
export function backupSection(ctx) {
  const message = flash && h('p', { class: 'notice', role: 'status', text: flash });
  flash = null;
  const section = h(
    'section',
    { class: 'card', id: 'sicherung' },
    h('h2', { text: 'Sicherung' }),
    message,
    h('p', { class: 'muted small', text: 'Als Datei sichern oder eine Sicherung einlesen. Eingelesene Stände werden mit dem aktuellen zusammengeführt.' }),
    h('div', { class: 'actions' }, exportBlock(ctx), importBlock(ctx)),
    ctx.sync.enabled && revisionsBlock(ctx),
    localBackupsBlock(ctx),
  );
  if (message) requestAnimationFrame(() => section.scrollIntoView({ block: 'start' }));
  return section;
}

/** Formular „Passwort ändern“ (nur mit Gist-Sync, der neue Eintrag landet in users-registry.json). */
export function passwordForm(ctx) {
  if (!ctx.config?.gist?.token) return null;
  const note = h('p', { class: 'small', role: 'status', hidden: true });
  const button = h('button', { class: 'btn', type: 'submit', text: 'Passwort ändern' });
  const field = (label, name, autocomplete) => h('label', { class: 'field' }, label, h('input', { name, type: 'password', autocomplete, required: true }));
  const form = h(
    'form',
    { class: 'password-form' },
    h('h3', { text: 'Passwort ändern' }),
    h('input', { name: 'username', autocomplete: 'username', value: ctx.user.name, hidden: true, readonly: true }),
    field('Bisheriges Passwort', 'current', 'current-password'),
    field(`Neues Passwort (mindestens ${MIN_PASSWORD} Zeichen)`, 'password', 'new-password'),
    field('Neues Passwort wiederholen', 'repeat', 'new-password'),
    note,
    button,
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    note.hidden = true;
    button.disabled = true;
    button.textContent = 'Wird gespeichert …';
    try {
      await changePassword({ user: ctx.user, gist: ctx.config.gist, current: data.get('current'), password: data.get('password'), repeat: data.get('repeat') });
      form.reset();
      note.className = 'small notice';
      note.textContent = 'Passwort geändert. Es gilt ab der nächsten Anmeldung auf allen Geräten.';
    } catch (err) {
      note.className = 'small form-error';
      note.textContent = err instanceof LoginError ? err.message : `Ändern fehlgeschlagen: ${err.message}`;
    }
    note.hidden = false;
    button.disabled = false;
    button.textContent = 'Passwort ändern';
  });
  return form;
}
