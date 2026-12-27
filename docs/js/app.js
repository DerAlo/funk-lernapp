// Einstieg: Anmeldung, Pfadwahl, dann Navigation über den URL-Hash.
import { forgetDevice, LoginError, logout, parseAccessCode, restoreSession, unlockDevice } from './auth.js';
import { createContent } from './content.js';
import { clear, focusQuietly, h } from './dom.js';
import { createStore } from './store.js';
import { createSync } from './sync.js';
import { createSyncIndicator } from './sync-indicator.js';
import { createTools } from './tools.js';
import { renderChapters } from './views/chapters.js';
import { renderDashboard } from './views/dashboard.js';
import { renderExamOverview } from './views/exam.js';
import { renderLessonPage } from './views/lesson.js';
import { renderLogin } from './views/login.js';
import { renderOnboarding } from './views/onboarding.js';
import { renderAbout, renderLernplan } from './views/pages.js';
import { renderSession } from './views/session.js';
import { renderSettings } from './views/settings.js';
import { renderStats } from './views/stats.js';

const main = document.getElementById('main');
const topbar = document.querySelector('.topbar');
const mainnav = topbar.querySelector('.mainnav');
const menu = document.getElementById('menu');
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
  ['statistik', 'Statistik', true],
  ['pruefung', 'Prüfung', true],
  ['lernplan', 'Lernplan', false],
  ['einstellungen', 'Einstellungen', false],
  ['ueber', 'Über', false],
];

let ctx = null; // { user, content, store, config, sync, tools, syncStatus, pathView(), logout(), forgetDevice() }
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
  lektion: (arg) => renderLessonPage(main, ctx, arg),
  lernplan: (arg) => renderLernplan(main, ctx, arg),
  einstellungen: () => renderSettings(main, ctx),
  ueber: () => renderAbout(main, ctx),
  statistik: () => renderStats(main, ctx),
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
  const navPath = path === 'lektion' ? 'kapitel' : path;
  for (const a of document.querySelectorAll('nav a[data-path]')) {
    if (a.dataset.path === navPath) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
  focusQuietly(main);
}

function closeMenu() {
  menu.classList.remove('open');
  menuButton.setAttribute('aria-expanded', 'false');
}

const syncIndicator = createSyncIndicator(syncButton, { onSyncNow: () => ctx?.sync.syncNow() });

function showSyncStatus(status) {
  ctx.syncStatus = status;
  syncIndicator.update(status);
  document.dispatchEvent(new CustomEvent('fla:sync', { detail: status }));
}

function start({ user, content: raw, config }) {
  const content = createContent(raw);
  const store = createStore(user.id.slice(0, 16));
  ctx = { user, content, store, config, syncStatus: { state: 'local', lastOk: null } };
  ctx.pathView = () => content.forPath(store.setting('path'));
  ctx.tools = createTools(document.getElementById('tools'), ctx);
  ctx.sync = createSync({ gist: config.gist, userId: user.id, store, onStatus: showSyncStatus });
  // Vor dem Verlassen noch abgleichen; „Name wechseln“ behält den Geräteschlüssel, „Gerät vergessen“ nicht.
  const leave = (clearStorage) =>
    ctx.sync.syncNow().finally(() => {
      clearStorage();
      history.replaceState(null, '', location.pathname + location.search); // ohne „#“ und ohne hashchange
      location.reload();
    });
  ctx.logout = () => leave(logout);
  ctx.forgetDevice = () => leave(forgetDevice);

  const link = ([path, label]) => h('a', { href: `#/${path}`, text: label, dataset: { path } });
  mainnav.replaceChildren(...NAV.filter((n) => n[2]).map(link));
  menu.replaceChildren(
    ...NAV.map(link),
    h('button', { class: 'menu-action', type: 'button', text: 'Name wechseln', title: `Angemeldet als ${user.name}`, onclick: () => ctx.logout() }),
  );
  bottomnav.replaceChildren(
    ...NAV.filter((n) => ['', 'lernen', 'wiederholen'].includes(n[0])).map(link),
    h('button', { type: 'button', text: 'Mehr', 'aria-controls': 'menu', onclick: (e) => (e.stopPropagation(), toggleMenu('bottom')) }),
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

/** anchor: 'top' (Knopf in der Kopfzeile) oder 'bottom' („Mehr“ in der Leiste unten) – dort öffnet das Menü. */
function toggleMenu(anchor = 'top') {
  menu.dataset.anchor = anchor;
  const open = menu.classList.toggle('open');
  menuButton.setAttribute('aria-expanded', String(open));
}
menuButton.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleMenu('top');
});
document.addEventListener('click', (e) => {
  if (!menu.contains(e.target) || e.target.closest('.menu a')) closeMenu();
});
// Capture: Escape gehört dem offenen Menü, nicht der Ansicht darunter.
document.addEventListener(
  'keydown',
  (e) => {
    if (e.key !== 'Escape' || !menu.classList.contains('open')) return;
    e.stopPropagation();
    closeMenu();
    menuButton.focus();
  },
  true,
);

/**
 * Zugangscode aus dem Link (#code=…): sofort aus der Adresszeile nehmen (replaceState ersetzt den Verlaufseintrag,
 * der Code landet so weder im Verlauf noch in Lesezeichen) und das Gerät damit entsperren.
 * Liefert null (kein Code) oder { unlocked } bzw. { error }.
 */
async function takeCodeFromUrl() {
  const code = parseAccessCode(location.hash);
  if (!code) return null;
  history.replaceState(history.state, '', location.pathname + location.search);
  try {
    await unlockDevice(code);
    return { unlocked: true };
  } catch (err) {
    return { error: err instanceof LoginError ? 'Der Zugangscode im Link stimmt nicht. Bitte von Hand eingeben.' : `Entsperren fehlgeschlagen: ${err.message}` };
  }
}

// Link mit Code in einen schon offenen Tab eingefügt: Code ebenso abfangen (läuft vor dem Router).
window.addEventListener('hashchange', async () => {
  const result = await takeCodeFromUrl();
  if (result && !ctx) {
    clear(main);
    renderLogin(main, start, result);
  }
});

async function boot() {
  const fromLink = await takeCodeFromUrl();
  try {
    const session = await restoreSession();
    if (session) return start(session);
  } catch (err) {
    clear(main).append(h('div', { class: 'card' }, h('p', { text: 'Die Inhalte konnten nicht geladen werden.' }), h('p', { class: 'muted', text: String(err.message ?? err) })));
    return;
  }
  clear(main);
  renderLogin(main, start, fromLink ?? {});
}

boot();

// Offline-Fähigkeit (PWA); auf localhost aus, damit Entwicklungsstände nicht im Cache hängen.
if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service Worker nicht registriert', err));
}
