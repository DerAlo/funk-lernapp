// Sync-Anzeige in der Kopfzeile: Wolke mit Zustand, Klick öffnet ein kleines Fenster mit Uhrzeit und „Jetzt synchronisieren“.
import { formatTime, h } from './dom.js';

const CLOUD = 'M7 18.5h10.2a4.3 4.3 0 0 0 .6-8.56A6.2 6.2 0 0 0 5.9 9.1 4.7 4.7 0 0 0 7 18.5z';
const BADGES = {
  ok: 'M9.2 13.6l2.1 2.1 3.9-3.9',
  syncing: 'M14.9 12.4a3 3 0 1 1-1.1-2.2M14.2 8.8l-.3 1.6 1.6.3',
  offline: 'M4 4.5l16 15',
  error: 'M12 10.2v3.3M12 16.1v.1',
};
const TITLES = {
  ok: 'Synchronisiert',
  syncing: 'Synchronisiert gerade …',
  offline: 'Offline',
  error: 'Sync-Fehler',
};

function icon(state) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '24');
  svg.setAttribute('height', '24');
  svg.setAttribute('aria-hidden', 'true');
  for (const [d, cls] of [
    [CLOUD, 'cloud'],
    [BADGES[state] ?? BADGES.ok, 'badge'],
  ]) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', cls);
    svg.append(path);
  }
  return svg;
}

function details(status) {
  const last = status.lastOk ? `Zuletzt synchronisiert um ${formatTime(status.lastOk)}.` : 'In dieser Sitzung noch nicht synchronisiert.';
  switch (status.state) {
    case 'offline':
      return [last, 'Kein Netz: Der Fortschritt bleibt auf diesem Gerät gespeichert und wird abgeglichen, sobald du wieder online bist.'];
    case 'error':
      return [last, `Letzter Versuch fehlgeschlagen (${status.message ?? 'Fehler'}). Neuer Versuch folgt automatisch.`];
    case 'syncing':
      return [last];
    default:
      return [last, 'Dein Fortschritt liegt auch im Gist und auf deinen anderen Geräten.'];
  }
}

/**
 * Verdrahtet den Knopf .sync-indicator. onSyncNow() startet einen Abgleich.
 * Liefert { update(status) } für die Statusmeldungen aus sync.js.
 */
export function createSyncIndicator(button, { onSyncNow }) {
  let status = { state: 'local', lastOk: null };
  const popover = h('div', { class: 'sync-popover', id: 'sync-popover', role: 'dialog', 'aria-label': 'Synchronisation', hidden: true });
  button.after(popover);
  button.setAttribute('aria-controls', 'sync-popover');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-haspopup', 'dialog');

  function renderPopover() {
    const syncing = status.state === 'syncing';
    popover.replaceChildren(
      h('p', { class: 'sync-popover-title', dataset: { state: status.state } }, icon(status.state), h('strong', { text: TITLES[status.state] ?? 'Synchronisation' })),
      ...details(status).map((text) => h('p', { class: 'small', text })),
      h(
        'div',
        { class: 'sync-popover-actions' },
        h('button', { class: 'btn small primary', type: 'button', text: syncing ? 'Läuft …' : 'Jetzt synchronisieren', disabled: syncing, onclick: () => onSyncNow() }),
        h('a', { class: 'small', href: '#/einstellungen', text: 'Sicherung' }),
      ),
    );
  }

  function setOpen(open) {
    popover.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) renderPopover();
  }

  button.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(popover.hidden);
  });
  document.addEventListener('click', (e) => {
    if (popover.hidden) return;
    // composedPath: der Knopf im Fenster wird beim Neuzeichnen ersetzt, e.target hängt dann nicht mehr im DOM
    const path = e.composedPath();
    if (!path.includes(popover) || path.some((el) => el.tagName === 'A')) setOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !popover.hidden) {
      setOpen(false);
      button.focus();
    }
  });

  return {
    update(next) {
      status = next;
      const label = `${TITLES[status.state] ?? ''}${status.lastOk ? `, zuletzt ${formatTime(status.lastOk)}` : ''}`;
      button.hidden = status.state === 'local';
      button.dataset.state = status.state;
      button.title = label;
      button.setAttribute('aria-label', `Synchronisation: ${label}`);
      button.replaceChildren(icon(status.state));
      if (!popover.hidden) renderPopover();
    },
  };
}
