// Wiederverwendbare Anzeige-Bausteine.
import { h } from '../dom.js';
import { countStates } from '../srs.js';

const pct = (n, total) => `${total ? (100 * n) / total : 0}%`;
export const percent = (x, digits = 0) => `${(x * 100).toLocaleString('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: digits })} %`;

/** Fortschrittswert: unter 10 % mit einer Nachkommastelle, damit kleine Stände nicht als 0 % erscheinen. */
export const progressPercent = (x) => percent(x, x > 0 && x < 0.1 ? 1 : 0);

/** Gestapelter Balken sicher / gelernt / neu. */
export function stackBar(s, label) {
  return h(
    'div',
    { class: 'bar', role: 'img', 'aria-label': `${label}: ${s.sure} sicher, ${s.learned} gelernt, ${s.new} neu` },
    h('span', { class: 'bar-sure', style: `width:${pct(s.sure, s.total)}` }),
    h('span', { class: 'bar-learned', style: `width:${pct(s.learned, s.total)}` }),
  );
}

export function barLegend() {
  return h('p', { class: 'legend' }, h('span', { class: 'dot sure' }), 'sicher', h('span', { class: 'dot learned' }), 'gelernt', h('span', { class: 'dot new' }), 'neu');
}

/** Aufklappbare Liste der Lektionen eines Kapitels (Links auf #/lektion/<abschnitt>). */
function lessonLinks(ch) {
  const lessons = ch.sections.filter((x) => x.showLesson).map((x) => x.section);
  if (!lessons.length) return null;
  return h(
    'details',
    { class: 'chapter-lessons' },
    h('summary', { text: lessons.length === 1 ? '1 Lektion' : `${lessons.length} Lektionen` }),
    h('ol', {}, lessons.map((s) => h('li', {}, h('a', { href: `#/lektion/${encodeURIComponent(s.id)}`, text: s.title })))),
  );
}

/** Kapitel des Lernpfads mit Fortschritt; Klick öffnet die freie Kapitelübung. lessons: Lektionen direkt anbieten. */
export function chapterList(ctx, pv, { lessons = false } = {}) {
  const { store } = ctx;
  return h(
    'ul',
    { class: 'chapter-list' },
    pv.chapters.map((ch) => {
      const s = countStates(ch.questionIds, store.progress.questions);
      const done = store.progress.marks[`c:${pv.id}:${ch.id}`]?.doneAt;
      return h(
        'li',
        { class: 'chapter-item' },
        h(
          'a',
          { href: `#/kapitel/${encodeURIComponent(ch.id)}` },
          h(
            'span',
            { class: 'chapter-head' },
            h('span', { class: 'chapter-title', text: ch.title }),
            done && h('span', { class: 'tag ok', text: 'abgeschlossen' }),
            s.due > 0 && h('span', { class: 'tag due', text: `${s.due} fällig` }),
            h('span', { class: 'chapter-count muted', text: s.total ? `${s.sure}/${s.total}` : 'Lektion' }),
          ),
          s.total > 0 && stackBar(s, ch.title),
        ),
        lessons && lessonLinks(ch),
      );
    }),
  );
}

/** Säulen der letzten Tage (Werte 0..1), heute rechts. */
export function trendChart(values, label) {
  const w = 300;
  const hgt = 48;
  const bw = w / values.length;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${hgt}`);
  svg.setAttribute('class', 'trend');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('preserveAspectRatio', 'none');
  values.forEach((v, i) => {
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    const bh = Math.max(1, v * hgt);
    r.setAttribute('x', String(i * bw + 1));
    r.setAttribute('y', String(hgt - bh));
    r.setAttribute('width', String(Math.max(1, bw - 2)));
    r.setAttribute('height', String(bh));
    if (i === values.length - 1) r.setAttribute('class', 'today');
    svg.append(r);
  });
  return svg;
}

export function pageHeader(title, ...extra) {
  return h('div', { class: 'page-head' }, h('h1', { text: title }), ...extra);
}
