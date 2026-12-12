// Lektion eines Abschnitts: Lernhinweis, Lehrtext, Formeln, Kernpunkte, Merkhilfen.
// Drei Verwendungen: im Lernfluss (session.js), als Blatt über einer Frage (openLessonSheet, „Zurück zur Frage“
// lässt die Frage unverändert) und als eigene Seite #/lektion/<abschnitt> (aus der Kapitelliste).
import { h } from '../dom.js';
import { sectionFormulas } from '../flow.js';
import { formulaCards } from '../formula-cards.js';
import { mdToHtml } from '../md.js';
import { WIDE } from '../tools.js';
import { pageHeader } from './widgets.js';

// Wird die Seite bei offenem Lektionsblatt über die Navigation verlassen, bleibt dessen Verlaufseintrag zurück
// (gleiche Adresse wie die Frage). Er wird übersprungen, sonst täte ein „Zurück“ sichtbar nichts.
let openSheets = 0;
globalThis.window?.addEventListener('popstate', () => {
  if (history.state?.flaLesson && !openSheets) history.back();
});

/** Kapitel, Fragen-IDs (im Lernpfad) und Formeln eines Abschnitts. */
export function lessonInfo(ctx, pv, sectionId, chapterId) {
  const s = ctx.content.section(sectionId);
  if (!s) return null;
  const ch = (chapterId && pv.chapter(chapterId)) || pv.chapters.find((c) => c.sections.some((x) => x.section.id === sectionId));
  const ids = ch?.sections.find((x) => x.section.id === sectionId)?.questionIds ?? s.questionIds ?? [];
  // Formeln des Abschnitts: kuratierte Lektions-Formeln, sonst Vereinigung der Formeln seiner Fragen
  const formulas = Array.isArray(s.formulas)
    ? s.formulas.map((f) => ({ fs_id: f.fs_id, teilformel: f.teilformel ?? null }))
    : sectionFormulas(ids.map((id) => pv.question(id) ?? ctx.content.question(id)));
  return { s, ch, ids, formulas };
}

/** Inhalt der Lektionskarte (ohne Knöpfe). first: Kapiteleinführung (abstract) davor zeigen. */
export function lessonBody(ctx, { s, ch, formulas }, { first = false, tools = ctx.tools } = {}) {
  return [
    h('p', { class: 'eyebrow', text: ch ? `Lektion · ${ch.title}` : 'Lektion' }),
    first && ch?.abstract && h('div', { class: 'abstract', html: mdToHtml(ch.abstract) }),
    h('h2', { text: s.title }),
    s.lernhinweis && h('div', { class: 'lernhinweis', html: mdToHtml(s.lernhinweis) }),
    s.lessonHtml && h('div', { class: 'prose', html: s.lessonHtml }),
    formulas.length > 0 && formulaCards(formulas, tools, true),
    (s.kernpunkte?.length > 0 || s.merkhilfen?.length > 0) &&
      h(
        'section',
        { class: 'key-card' },
        s.kernpunkte?.length > 0 && h('h3', { text: 'Kernpunkte' }),
        s.kernpunkte?.length > 0 && h('ul', { class: 'kernpunkte' }, s.kernpunkte.map((k) => h('li', { html: mdToHtml(k) }))),
        ...(s.merkhilfen ?? []).map((m) => h('div', { class: 'mnemonic' }, h('span', { class: 'mnemonic-label', text: 'Merkhilfe' }), h('div', { html: mdToHtml(m.md) }))),
      ),
  ];
}

/**
 * Zeigt die Lektion zum Abschnitt einer Frage, ohne die Frage anzutasten: Die Fragekarte bleibt im DOM
 * (nur verborgen), Antwortreihenfolge, gewählte Antwort, Hilfe und Werkzeuge bleiben, wie sie sind.
 * Handy/Tablet: Vollbild-Blatt über allem. PC: an Stelle der Frage, der Arbeitsplatz rechts bleibt.
 * Ein eigener Verlaufseintrag sorgt dafür, dass Browser-Zurück (Android-Geste) nur das Blatt schließt.
 * Liefert { close, destroy }; destroy räumt ohne Verlaufsschritt ab (Sitzung wird verlassen).
 */
export function openLessonSheet(ctx, pv, q, { returnFocus = null } = {}) {
  const info = lessonInfo(ctx, pv, q.section, pv.chapterOf(q.id));
  if (!info) return null;
  const main = document.getElementById('main');
  const scrollY = window.scrollY;
  let open = true;

  // Auf dem Handy liegt die Formelsammlung unter dem Blatt: erst zurück zur Frage, dann öffnen.
  const tools = {
    ...ctx.tools,
    openFormula: (refs) => {
      if (!WIDE.matches) close();
      ctx.tools.openFormula(refs);
    },
  };
  const backButton = h('button', { class: 'btn primary small lesson-back', type: 'button', onclick: () => close() }, h('span', { 'aria-hidden': 'true', text: '‹' }), 'Zurück zur Frage');
  const sheet = h(
    'div',
    { class: 'lesson-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Lektion: ${info.s.title}` },
    h('div', { class: 'lesson-sheet-bar' }, backButton, h('span', { class: 'muted small lesson-sheet-q', text: `Frage ${q.id}` })),
    h('article', { class: 'card lesson' }, ...lessonBody(ctx, info, { tools })),
    h('div', { class: 'actions lesson-sheet-foot' }, h('button', { class: 'btn primary', type: 'button', text: 'Zurück zur Frage', onclick: () => close() })),
  );

  function onKey(e) {
    // PC: Rechner und Notizblock rechts bleiben bedienbar
    if (e.target instanceof Element && e.target.closest('#tools')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
    // Tasten der Frage (A–D, 1–4, H, S, Enter) und Werkzeug-Kürzel nicht durchreichen
    e.stopPropagation();
  }

  function teardown() {
    if (!open) return;
    open = false;
    openSheets -= 1;
    window.removeEventListener('popstate', onPop);
    window.removeEventListener('keydown', onKey, true);
    sheet.remove();
    document.body.classList.remove('lesson-open');
    window.scrollTo(0, scrollY);
    returnFocus?.focus({ preventScroll: true });
  }
  function onPop() {
    teardown();
  }
  function close() {
    if (!open) return;
    if (history.state?.flaLesson) history.back(); // popstate → teardown
    else teardown();
  }

  openSheets += 1;
  history.pushState({ ...(history.state ?? {}), flaLesson: true }, '');
  window.addEventListener('popstate', onPop);
  window.addEventListener('keydown', onKey, true);
  main.append(sheet);
  document.body.classList.add('lesson-open');
  window.scrollTo(0, 0);
  sheet.scrollTop = 0;
  backButton.focus({ preventScroll: true });

  return {
    close,
    destroy() {
      // Sitzung wird verlassen: Blatt weg; der Verlaufseintrag zeigt auf dieselbe Adresse und schadet nicht.
      teardown();
    },
  };
}

/** Lektionen eines Kapitels (Abschnitte mit Lektion) in Pfadreihenfolge. */
export function chapterLessons(ch) {
  return ch.sections.filter((x) => x.showLesson).map((x) => x.section);
}

/** Eigene Seite #/lektion/<abschnitt>: Lektion lesen, ohne den Lernfluss zu berühren. */
export function renderLessonPage(main, ctx, sectionId) {
  const pv = ctx.pathView();
  const info = lessonInfo(ctx, pv, sectionId);
  if (!info?.ch) {
    main.append(pageHeader('Lektion nicht gefunden'), h('a', { class: 'btn', href: '#/kapitel', text: 'Zur Kapitelliste' }));
    return null;
  }
  const all = pv.chapters.flatMap((ch) => chapterLessons(ch).map((s) => ({ s, ch })));
  const at = all.findIndex((x) => x.s.id === sectionId);
  const prev = all[at - 1];
  const next = all[at + 1];
  const link = (x, label) => x && h('a', { class: 'btn', href: `#/lektion/${encodeURIComponent(x.s.id)}`, title: x.s.title, text: label });
  ctx.tools.attach(null, { formulas: info.formulas });
  main.append(
    h('div', { class: 'session-head' }, h('h1', { text: info.ch.title }), h('a', { class: 'btn small quiet', href: '#/kapitel', text: 'Kapitelliste' })),
    h(
      'article',
      { class: 'card lesson' },
      ...lessonBody(ctx, info, { first: chapterLessons(info.ch)[0]?.id === sectionId }),
      h(
        'div',
        { class: 'actions' },
        info.ids.length > 0 && h('a', { class: 'btn primary', href: `#/kapitel/${encodeURIComponent(info.ch.id)}`, text: 'Kapitel üben' }),
        link(prev, '‹ Vorherige Lektion'),
        link(next, 'Nächste Lektion ›'),
      ),
    ),
  );
  return () => ctx.tools.detach();
}
