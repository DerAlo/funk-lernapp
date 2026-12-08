// Formel-Ausschnitte direkt unter der Frage: der echte Ausschnitt aus der Formelsammlung,
// Teilformel farbig markiert, mit Sprung in den Viewer.
import { h } from './dom.js';
import { loadFormelIndex } from './fsindex.js';

const MARGIN = 8; // PDF-Punkte Rand um die Formel
const MAX_SCALE = 2.6; // höchstens so viele CSS-Pixel je PDF-Punkt

const pct = (x) => `${x * 100}%`;

function crop(page, f, teilformel) {
  const [x0, y0, x1, y1] = [f.bbox[0] - MARGIN, f.bbox[1] - MARGIN, f.bbox[2] + MARGIN, f.bbox[3] + MARGIN];
  const bw = x1 - x0;
  const bh = y1 - y0;
  const box = (b) => `left:${pct((b[0] - x0) / bw)};top:${pct((b[1] - y0) / bh)};width:${pct((b[2] - b[0]) / bw)};height:${pct((b[3] - b[1]) / bh)}`;
  const part = teilformel != null ? f.teil?.[teilformel] : null;
  return h(
    'div',
    { class: 'fs-crop', style: `aspect-ratio:${bw} / ${bh};max-width:${Math.round(bw * MAX_SCALE)}px` },
    h('img', { src: page.src, alt: f.title ?? 'Formel', style: `width:${pct(page.w / bw)};left:${pct(-x0 / bw)};top:${pct(-y0 / bh)}` }),
    part && h('span', { class: 'fs-crop-mark', style: box(part) }),
  );
}

/** Karte(n) für die Formeln einer Frage; lädt den Index bei Bedarf nach. open: aufgeklappt. */
export function formulaCards(refs, tools, open) {
  const list = h('div', { class: 'fs-cards' });
  const wrap = h('details', { class: 'fold fs-fold', open }, h('summary', { text: refs.length > 1 ? 'Formeln aus der Formelsammlung' : 'Formel aus der Formelsammlung' }), list);
  loadFormelIndex()
    .then((index) => {
      for (const ref of refs) {
        const f = index.formulas[ref.fs_id];
        const page = f && index.pages.find((p) => p.n === f.page);
        if (!page) continue;
        list.append(
          h(
            'figure',
            { class: 'fs-card' },
            crop(page, f, ref.teilformel),
            h(
              'figcaption',
              {},
              h('span', { class: 'muted small', text: `S. ${f.druckseite ?? page.n} · ${f.title ?? ref.fs_id}` }),
              h('button', { class: 'btn small', type: 'button', text: 'In Formelsammlung zeigen', onclick: () => tools.openFormula([ref]) }),
            ),
          ),
        );
      }
      if (!list.children.length) wrap.remove();
    })
    .catch(() => wrap.remove());
  return wrap;
}
