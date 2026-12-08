// Einstieg: Anmeldung, Pfadwahl, dann Navigation über den URL-Hash.
import { logout, restoreSession } from './auth.js';
import { createContent } from './content.js';
import { clear, focusQuietly, formatTime, h } from './dom.js';
import { createStore } from './store.js';
import { createSync } from './sync.js';
import { createTools } from './tools.js';
import { renderChapters } from './views/chapters.js';
import { renderDashboard } from './views/dashboard.js';
import { renderExamOverview } from './views/exam.js';
import { renderLogin } from './views/login.js';
import { renderOnboarding } from './views/onboarding.js';
import { renderAbout, renderLernplan } from './views/pages.js';
import { renderSession } from './views/session.js';
import { renderSettings } from './views/settings.js';

const main = document.getElementById('main');
const topbar = document.querySelector('.topbar');
const mainnav = topbar.querySelector('.mainnav');
const menu = topbar.querySelector('.menu');
const menuButton = topbar.querySelector('.menu-button');
const syncButton = topbar.querySelector('.sync-indicator');
const bottomnav = document.querySelector('.bottomnav');

// [Pfad, Beschriftung, in der Hauptleiste (Desktop)]
const NAV = [
  ['', 'Übersicht', true],
  ['lernen', 'Lernen', true],
  ['wiederholen', 'Wiederholen', true],
  ['rechnen', 'Rechenaufgaben', false],
  ['schwachstellen', 'Schwachstellen', false],
  ['kapitel', 'Kapitel', true],
  ['pruefung', 'Prüfung', true],
  ['lernplan', 'Lernplan', false],
  ['einstellungen', 'Einstellungen', false],
  ['ueber', 'Über', false],
];

let ctx = null; // { user, content, store, sync, tools, syncStatus, pathView(), logout() }
let cleanupView = null;

function route() {
  const [, path = '', arg = ''] = location.hash.match(/^#\/?([^/]*)\/?(.*)$/) ?? [];
  return { path, arg: decodeURIComponent(arg) };
}

const VIEWS = {
  '': () => renderDashboard(main, ctx),
  lernen: () => renderSession(main, ctx, { mode: 'learn' }),
  wiederholen: () => renderSession(main, ctx, { mode: 'review' }),
  rechnen: () => renderSession(main, ctx, { mode: 'calc' }),
  schwachstellen: () => renderSession(main, ctx, { mode: 'weak' }),
  pruefung: (arg) => (arg ? renderSession(main, ctx, { mode: 'exam', teil: arg }) : renderExamOverview(main, ctx)),
  kapitel: (arg) => (arg ? renderSession(main, ctx, { mode: 'chapter', chapterId: arg }) : renderChapters(main, ctx)),
  lernplan: () => renderLernplan(main, ctx),
  einstellungen: () => renderSettings(main, ctx),
  ueber: () => renderAbout(main, ctx),
};

function render() {
  cleanupView?.();
  cleanupView = null;
  closeMenu();
  clear(main);
  ctx.tools.detach();
  let { path, arg } = route();
  if (!ctx.pathView()) {
    renderOnboarding(main, ctx, render);
    return;
  }
  if (path === 'pruefung' && arg && !ctx.pathView().teile.includes(arg)) arg = '';
  cleanupView = (VIEWS[path] ?? VIEWS[''])(arg) ?? null;
  for (const a of document.querySelectorAll('nav a[data-path]')) {
    if (a.dataset.path === path) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
  focusQuietly(main);
}

function closeMenu() {
  menu.classList.remove('open');
  menuButton.setAttribute('aria-expanded', 'false');
}

function showSyncStatus(status) {
  ctx.syncStatus = status;
  const labels = {
    local: 'Nur lokal gespeichert',
    syncing: 'Synchronisiert …',
    ok: `Synchronisiert ${status.at ? formatTime(status.at) : ''}`,
    error: `Sync fehlgeschlagen (${status.message ?? 'Fehler'}), neuer Versuch später`,
  };
  syncButton.hidden = status.state === 'local';
  syncButton.dataset.state = status.state;
  syncButton.title = labels[status.state];
  syncButton.setAttribute('aria-label', labels[status.state]);
  document.dispatchEvent(new CustomEvent('fla:sync', { detail: status }));
}

function start({ user, content: raw, config }) {
  const content = createContent(raw);
  const store = createStore(user.id.slice(0, 16));
  ctx = { user, content, store, syncStatus: { state: 'local' } };
  ctx.pathView = () => content.forPath(store.setting('path'));
  ctx.tools = createTools(document.getElementById('tools'), ctx);
  ctx.sync = createSync({ gist: config.gist, userId: user.id, store, onStatus: showSyncStatus });
  ctx.logout = () => {
    ctx.sync.syncNow().finally(() => {
      logout();
      location.hash = '';
      location.reload();
    });
  };

  const link = ([path, label]) => h('a', { href: `#/${path}`, text: label, dataset: { path } });
  mainnav.replaceChildren(...NAV.filter((n) => n[2]).map(link));
  menu.replaceChildren(...NAV.map(link));
  bottomnav.replaceChildren(
    ...NAV.filter((n) => ['', 'lernen', 'wiederholen'].includes(n[0])).map(link),
    h('button', { type: 'button', text: 'Mehr', 'aria-controls': 'menu', onclick: (e) => (e.stopPropagation(), toggleMenu()) }),
  );
  topbar.hidden = false;
  bottomnav.hidden = false;
  window.addEventListener('hashchange', render);
  // Pfadwahl kann per Sync von einem anderen Gerät kommen
  store.onChange((kind) => {
    if (kind === 'replace' && !main.querySelector('.session-head')) render();
  });
  render();
  ctx.sync.syncNow();
}

function toggleMenu() {
  const open = menu.classList.toggle('open');
  menuButton.setAttribute('aria-expanded', String(open));
}
menuButton.addEventListener('click', toggleMenu);
syncButton.addEventListener('click', () => ctx?.sync.syncNow());
document.addEventListener('click', (e) => {
  if (!topbar.contains(e.target) || e.target.closest('.menu a')) closeMenu();
});

async function boot() {
  try {
    const session = await restoreSession();
    if (session) return start(session);
  } catch (err) {
    clear(main).append(h('div', { class: 'card' }, h('p', { text: 'Die Inhalte konnten nicht geladen werden.' }), h('p', { class: 'muted', text: String(err.message ?? err) })));
    return;
  }
  clear(main);
  renderLogin(main, start);
}

boot();

// Offline-Fähigkeit (PWA); auf localhost aus, damit Entwicklungsstände nicht im Cache hängen.
if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service Worker nicht registriert', err));
}
