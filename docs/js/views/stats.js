// Statistik: was vorangeht, was sitzt, wo es hakt. Liest den Lernstand nur.
import { TEILE } from '../content.js';
import { h } from '../dom.js';
import { dayString, mastery, streak } from '../srs.js';
import { days, ranking, stages, tally, totals } from '../stats.js';
import { barLegend, pageHeader, percent, progressPercent, stackBar } from './widgets.js';

const DAYS = 14;
const num = (n) => n.toLocaleString('de-DE');
const dayLabel = (day) => new Date(`${day}T12:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });
const tile = (value, label) => h('div', { class: 'tile' }, h('strong', { text: value }), h('span', { text: label }));
const card = (title, ...body) => h('section', { class: 'card' }, h('h2', { text: title }), ...body);
const hint = (text) => h('p', { class: 'muted small', text });

/** Zeile mit Beschriftung, Balken (0..1) und Wert. */
function row(label, share, value) {
  return h(
    'li',
    {},
    h('span', { class: 'stat-label', text: label }),
    h('span', { class: 'meter' }, h('span', { style: `width:${share * 100}%` })),
    h('span', { class: 'stat-value', text: value }),
  );
}

/** Säulen je Tag; Antippen oder Überfahren zeigt den Wert des Tages. */
function columns(list, key, unit, title) {
  const max = Math.max(1, ...list.map((d) => d[key]));
  const text = (d) => `${dayLabel(d.day)}: ${num(d[key])} ${unit}`;
  const readout = h('p', { class: 'muted small', 'aria-live': 'polite', text: `heute: ${num(list.at(-1)[key])} ${unit}` });
  return h(
    'div',
    { class: 'stat-chart' },
    h('h3', { text: title }),
    h(
      'div',
      { class: 'cols' },
      list.map((d) => {
        const show = () => (readout.textContent = text(d));
        return h(
          'button',
          { type: 'button', title: text(d), 'aria-label': text(d), onclick: show, onmouseenter: show },
          h('span', { style: `height:${(100 * d[key]) / max}%` }),
        );
      }),
    ),
    h('p', { class: 'cols-axis muted small' }, h('span', { text: dayLabel(list[0].day) }), h('span', { text: 'heute' })),
    readout,
  );
}

export function renderStats(main, ctx) {
  const pv = ctx.pathView();
  const p = ctx.store.progress;
  const ids = pv.questionIds;
  const all = tally(ids, p.questions);
  const m = mastery(ids, p.questions);
  const sum = totals(p.activity);
  const run = streak(p.activity);
  const recent = days(p.activity, DAYS, all.seen, dayString());
  const week = recent.slice(-7);
  const weekNew = week.reduce((s, d) => s + d.new, 0);
  const weekAnswers = week.reduce((s, d) => s + d.n, 0);
  const share = (n, total) => (total ? n / total : 0);

  const overview = h(
    'section',
    { class: 'tiles stats-tiles', 'aria-label': 'Überblick' },
    tile(progressPercent(m.value), 'Fortschritt'),
    tile(`${num(all.seen)} / ${num(all.total)}`, 'Fragen gesehen'),
    tile(num(all.sure), 'davon sicher'),
    tile(all.rate == null ? '–' : percent(all.rate), 'Antworten richtig'),
    tile(num(sum.answers), 'Antworten insgesamt'),
    tile(num(sum.days), sum.days === 1 ? 'Lerntag' : 'Lerntage'),
  );

  const moving = card(
    'Es geht vorwärts',
    h('p', {}, 'In den letzten 7 Tagen: ', h('strong', { text: `${num(weekNew)} neue Fragen` }), ` und ${num(weekAnswers)} Antworten. Serie: ${run} ${run === 1 ? 'Tag' : 'Tage'}. Dein bester Tag: ${num(sum.best)} Antworten.`),
    columns(recent, 'seen', 'Fragen gesehen', 'Gesehene Fragen insgesamt'),
    columns(recent, 'new', 'neue Fragen', 'Neue Fragen pro Tag'),
    columns(recent, 'n', 'Antworten', 'Antworten pro Tag'),
  );

  const st = stages(ids, p.questions);
  const stageCard = card(
    'Wie fest sitzt es?',
    h('ul', { class: 'stat-rows' }, ['noch neu', 'Stufe 1', 'Stufe 2', 'Stufe 3', 'sicher'].map((label, i) => row(label, share(st[i], all.total), num(st[i])))),
    hint('Eine Frage wird erst nach mehreren Tagen „sicher“. Viele Fragen auf Stufe 2 oder 3 sind also kein Rückstand, sondern unterwegs.'),
  );

  const kinds = [
    ['Text', (q) => !q.isCalc && !q.image && !q.answerImages],
    ['mit Bild', (q) => !q.isCalc && (q.image || q.answerImages)],
    ['Rechnen', (q) => q.isCalc],
  ].map(([label, test]) => [label, tally(ids.filter((id) => test(pv.question(id))), p.questions)]);
  const kindCard = card(
    'Richtig nach Fragenart',
    h('ul', { class: 'stat-rows' }, kinds.map(([label, t]) => row(label, t.rate ?? 0, t.rate == null ? '–' : percent(t.rate)))),
    hint('Anteil richtiger Antworten, Wiederholungen mitgezählt.'),
  );

  const sections = pv.chapters.flatMap((ch) => ch.sections.map((x) => ({ title: x.section.title, chapterId: ch.id, ids: x.questionIds })));
  const { strong, weak } = ranking(sections, p.questions);
  const list = (items) =>
    h(
      'ul',
      { class: 'stat-list' },
      items.map((g) => h('li', {}, h('a', { href: `#/kapitel/${encodeURIComponent(g.chapterId)}`, text: g.title }), h('span', { class: 'muted small', text: ` ${percent(g.rate)} richtig bei ${g.answers} Antworten` }))),
    );
  const strengths = card('Das kannst du schon', strong.length ? list(strong) : hint('Erscheint, sobald ein Abschnitt ein paar Antworten hat.'));
  const sites = card('Deine Baustellen', weak.length ? list(weak) : hint('Gerade keine: Alle geübten Abschnitte liegen bei mindestens 85 % richtig.'));

  const chapters = card(
    'Je Kapitel',
    h(
      'ul',
      { class: 'chapter-list' },
      pv.chapters.map((ch) => {
        const t = tally(ch.questionIds, p.questions);
        if (!t.total) return null;
        return h(
          'li',
          { class: 'chapter-item' },
          h('a', { href: `#/kapitel/${encodeURIComponent(ch.id)}` }, h('span', { class: 'chapter-head' }, h('span', { class: 'chapter-title', text: ch.title })), stackBar({ total: t.total, sure: t.sure, learned: t.seen - t.sure, new: t.total - t.seen }, ch.title)),
          h('p', { class: 'muted small', text: `${t.seen} von ${t.total} gesehen · ${t.sure} sicher${t.rate == null ? '' : ` · ${percent(t.rate)} richtig`}` }),
        );
      }),
    ),
    barLegend(),
  );

  const sims = pv.teile.flatMap((teil) => (p.exams[teil] ?? []).map((x) => ({ teil, ...x }))).sort((a, b) => b.at - a.at);
  const simCard = card(
    'Prüfungssimulationen',
    sims.length
      ? h('ul', { class: 'stat-list' }, sims.map((x) => h('li', { text: `${new Date(x.at).toLocaleDateString('de-DE')} · ${TEILE[x.teil]}: ${x.right} von ${x.total} richtig` })))
      : h('p', {}, h('a', { href: '#/pruefung', text: 'Noch keine. Hier geht es zur ersten.' })),
  );

  main.append(pageHeader('Statistik'), overview, moving, stageCard, strengths, sites, kindCard, chapters, simCard);
}
