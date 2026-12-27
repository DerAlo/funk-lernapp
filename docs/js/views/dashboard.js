// Startseite: Fortschritt, was heute dran ist, Prüfungsreife je Teil.
import { EXAM, TEILE } from '../content.js';
import { h } from '../dom.js';
import { calcQueue, currentChapter, reviewedToday, reviewQueue, todaysNewLimit, weakQueue } from '../flow.js';
import { addDays, countStates, dayString, daysBetween, mastery, recommendedNewPerDay, streak, teilReadiness } from '../srs.js';
import { barLegend, chapterList, percent, progressPercent, trendChart } from './widgets.js';

const TREND_DAYS = 30;

function tile(value, label, href) {
  const body = [h('strong', { text: String(value) }), h('span', { text: label })];
  return href ? h('a', { class: 'tile', href }, ...body) : h('div', { class: 'tile' }, ...body);
}

/** Tageswerte der Beherrschung für diesen Pfad; Lücken übernehmen den Vortag. */
function trend(history, pathId, current, today) {
  const values = [];
  let last = 0;
  const earlier = Object.keys(history).filter((d) => d < addDays(today, -(TREND_DAYS - 1)) && history[d].path === pathId).sort();
  if (earlier.length) last = history[earlier.at(-1)].m;
  for (let i = TREND_DAYS - 1; i > 0; i--) {
    const day = addDays(today, -i);
    if (history[day]?.path === pathId) last = history[day].m;
    values.push(last);
  }
  return { values: [...values, current], yesterday: last };
}

/** Kurze Erklärung der Zustände (ausführlich im Lernplan unter „Wann sitzt eine Frage?“). */
function stateLegend() {
  const item = (term, text) => h('li', {}, h('strong', { text: term }), ` ${text}`);
  return h(
    'details',
    { class: 'info' },
    h('summary', { text: 'Was heißt gesehen, sicher, Schwachstelle?' }),
    h(
      'ul',
      {},
      item('gesehen:', 'mindestens einmal beantwortet.'),
      item('sicher:', 'Stufe 4 von 4. Dreimal ohne Hilfe richtig an verschiedenen Tagen mit wachsendem Abstand (beim ersten Mal, nach 3 Tagen, nach einer Woche). Falsch setzt auf Stufe 1 zurück.'),
      item('Schwachstelle:', 'letzte Antwort falsch oder mit Hilfe/geraten. Einmal ohne Hilfe richtig, und sie ist raus.'),
      item('Zusatzübung:', 'Richtig vor dem Wiederholungstag (Schwachstellen, Kapitel frei, Fehler-Schleife) übt, ändert die Stufe aber nicht.'),
    ),
    h('p', { class: 'small' }, h('a', { href: '#/lernplan/wann-sitzt', text: 'Genaue Regeln im Lernplan' })),
  );
}

export function renderDashboard(main, ctx) {
  const { store } = ctx;
  const pv = ctx.pathView();
  const p = store.progress;
  const today = dayString();
  const m = mastery(pv.questionIds, p.questions);
  const { values, yesterday } = trend(p.history, pv.id, m.value, today);
  const due = reviewQueue(pv, p).length;
  const deferred = calcQueue(pv, p).length;
  const weak = weakQueue(pv, p).length;
  const current = currentChapter(pv, p);
  const days = streak(p.activity);
  const examDate = store.setting('examDate');
  const newToday = p.activity[today]?.new ?? 0;
  const round = store.setting('dayRound');
  const roundNew = store.setting('roundNew');
  const roundReviews = store.setting('roundReviews');
  const limit = round ? roundNew : todaysNewLimit(pv, p, store.setting('newPerDay'), today);
  const reviewed = reviewedToday(pv, p, today);
  const remainingNew = countStates(pv.questionIds, p.questions).new;
  const recommended = recommendedNewPerDay(remainingNew, examDate, today);
  const delta = m.value - yesterday;

  const progress = h(
    'section',
    { class: 'card progress-card' },
    h('p', { class: 'eyebrow' }, pv.title, ' · ', h('a', { href: '#/einstellungen', text: 'ändern' })),
    h('p', { class: 'progress-big' }, h('strong', { text: progressPercent(m.value) }), h('span', { class: `delta${delta > 0 ? ' up' : ''}`, text: `heute ${delta >= 0 ? '+' : '−'}${percent(Math.abs(delta), 1)}` })),
    h('p', { class: 'muted small', text: `gesehen ${percent(m.seen)} · sicher ${percent(m.sure)} · Lernserie ${days} ${days === 1 ? 'Tag' : 'Tage'}` }),
    h('p', {}, h('a', { class: 'btn', href: '#/statistik', text: 'Alle Statistiken ansehen' })),
    stateLegend(),
    values.some((v) => v > 0) ? trendChart(values, `Fortschritt der letzten ${TREND_DAYS} Tage`) : h('p', { class: 'muted small', text: 'Der Verlauf der letzten 30 Tage erscheint ab der ersten Antwort.' }),
    examDate &&
      h(
        'p',
        { class: 'countdown' },
        h('strong', { text: `Prüfung in ${daysBetween(today, examDate)} Tagen` }),
        ` (${new Date(`${examDate}T12:00`).toLocaleDateString('de-DE')})`,
        recommended != null && h('span', { class: 'muted', text: ` · Empfohlen: ${recommended} neue pro Tag` }),
      ),
    !examDate && h('p', { class: 'muted small' }, 'Noch kein Prüfungstermin? ', h('a', { href: '#/einstellungen', text: 'Termin eintragen' }), ', dann plant die App den Endspurt mit.'),
  );

  const next = h(
    'section',
    { class: 'card hero' },
    h('p', { class: 'eyebrow', text: current ? 'Als Nächstes' : 'Lernpfad' }),
    h('h1', { text: current ? current.title : 'Alle Kapitel abgeschlossen' }),
    h(
      'div',
      { class: 'actions' },
      h('a', { class: 'btn primary', href: '#/lernen', text: current ? 'Weiterlernen' : 'Wiederholen' }),
      due > 0 && h('a', { class: 'btn', href: '#/wiederholen', text: `${due} fällige wiederholen` }),
    ),
  );

  // Angebot, sobald mehr fällig ist, als in eine Tagesrunde passt; ändert nur die Einstellung.
  const roundHint =
    !round &&
    due > roundReviews &&
    h(
      'section',
      { class: 'card round-hint' },
      h('h2', { text: 'Zu viele Wiederholungen?' }),
      h('p', { text: `Mit der kurzen Tagesrunde kommen erst ${roundNew} neue Fragen, dann höchstens ${roundReviews} Wiederholungen, und danach ist Schluss. Der Rest bleibt für die nächsten Tage liegen.` }),
      h(
        'div',
        { class: 'actions' },
        h('button', {
          class: 'btn primary',
          type: 'button',
          text: 'Tagesrunde einschalten',
          onclick: () => {
            store.setSetting('dayRound', true);
            main.replaceChildren();
            renderDashboard(main, ctx);
          },
        }),
      ),
      h('p', { class: 'muted small', text: 'Dein Fortschritt bleibt, wie er ist. Ändern oder ausschalten kannst du sie in den Einstellungen.' }),
    );

  const tiles = h(
    'section',
    { class: 'tiles', 'aria-label': 'Heute' },
    round
      ? tile(`${reviewed}/${Math.max(reviewed, Math.min(roundReviews, reviewed + due))}`, 'Wiederholungen heute', due ? '#/lernen' : null)
      : tile(due, 'fällig heute', due ? '#/wiederholen' : null),
    tile(`${newToday}/${limit}`, 'neue Fragen heute'),
    tile(deferred, 'Rechenaufgaben zurückgestellt', deferred ? '#/rechnen' : null),
    tile(weak, 'Schwachstellen', weak ? '#/schwachstellen' : null),
  );

  const readiness = h(
    'section',
    { class: 'card' },
    h('h2', { text: 'Prüfungsreife' }),
    h(
      'ul',
      { class: 'readiness' },
      pv.teile.map((t) => {
        const r = teilReadiness(pv.teilQuestionIds(t), p.questions, p.exams[t], EXAM);
        return h(
          'li',
          {},
          h('span', { class: 'teil-name', text: TEILE[t] }),
          h('span', { class: 'teil-sure' }, h('span', { class: 'meter' }, h('span', { style: `width:${r.sure * 100}%` })), h('span', { class: 'small muted', text: `${percent(r.sure)} sicher` })),
          h('span', { class: 'teil-sims' }, r.last3.length ? r.last3.map((x) => h('span', { class: `sim${x.right / x.total >= EXAM.goal / EXAM.size ? ' good' : ''}`, text: `${x.right}` })) : h('a', { class: 'small', href: `#/pruefung/${t}`, text: 'Simulation' })),
          r.ready && h('span', { class: 'tag ok', text: 'bereit' }),
        );
      }),
    ),
    h('p', { class: 'muted small', text: `Ziel je Teil: drei Simulationen in Folge mit mindestens ${EXAM.goal} von ${EXAM.size} und 90 % der Fragen sicher. Bestanden ist ab ${EXAM.pass}.` }),
  );

  main.append(
    progress,
    next,
    ...(roundHint ? [roundHint] : []),
    tiles,
    readiness,
    h('section', { class: 'card' }, h('h2', { text: 'Kapitel' }), chapterList(ctx, pv), barLegend()),
    h(
      'nav',
      { class: 'mode-links', 'aria-label': 'Weitere Modi' },
      h('a', { class: 'btn', href: '#/pruefung', text: 'Prüfungssimulation' }),
      h('a', { class: 'btn', href: '#/kapitel', text: 'Kapitel frei wählen' }),
      h('a', { class: 'btn', href: '#/lernplan', text: 'Lernplan' }),
    ),
  );
}
