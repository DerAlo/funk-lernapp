// Übersicht der Prüfungssimulationen je Prüfungsteil des Lernpfads.
import { EXAM, TEILE } from '../content.js';
import { h } from '../dom.js';
import { pageHeader } from './widgets.js';

export function renderExamOverview(main, ctx) {
  const pv = ctx.pathView();
  const exams = ctx.store.progress.exams;
  main.append(
    pageHeader('Prüfungssimulation', h('p', { class: 'muted', text: `Je Teil ${EXAM.size} Zufallsfragen mit Zeitlimit, ohne Rückmeldung bis zum Ende. Bestanden ab ${EXAM.pass} richtigen. Formelsammlung und Rechner sind erlaubt.` })),
    h(
      'section',
      { class: 'card' },
      h(
        'ul',
        { class: 'exam-list' },
        pv.teile.map((t) => {
          const last = (exams[t] ?? []).slice(-3).map((x) => `${x.right}/${x.total}`).join(' · ');
          return h(
            'li',
            {},
            h('span', {}, h('strong', { text: TEILE[t] }), h('span', { class: 'muted small', text: ` ${EXAM.minutes[t]} min${last ? ` · zuletzt ${last}` : ''}` })),
            h('a', { class: 'btn small', href: `#/pruefung/${t}`, text: 'Starten' }),
          );
        }),
      ),
    ),
  );
}
