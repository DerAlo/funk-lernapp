// Freie Kapitelwahl im gewählten Lernpfad.
import { h } from '../dom.js';
import { barLegend, chapterList, pageHeader } from './widgets.js';

export function renderChapters(main, ctx) {
  const pv = ctx.pathView();
  main.append(
    pageHeader('Kapitel', h('p', { class: 'muted', text: `${pv.title}: ein Kapitel wählen, um Lektionen und Fragen unabhängig vom Lernfluss zu üben, oder unter „Lektionen“ eine Lektion direkt lesen.` })),
    h('section', { class: 'card' }, chapterList(ctx, pv, { lessons: true }), barLegend()),
  );
}
