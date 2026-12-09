// Formel-Ausschnitte direkt unter der Frage: der echte Ausschnitt aus der Formelsammlung,
// Teilformel farbig markiert, mit Sprung in den Viewer.
import { h } from './dom.js';
import { loadFormelIndex } from './fsindex.js';

const MARGIN = 8; // PDF-Punkte Rand um die Formel
const MAX_SCALE = 2.6; // höchstens so viele CSS-Pixel je PDF-Punkt

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  return el;
}

/**
 * Ausschnitt als SVG mit viewBox = Formel-Box (+ Rand) in PDF-Punkten: Seite und Markierung liegen im selben
 * Koordinatensystem, die Skalierung macht der Browser. (Früher: <img> mit Prozent-Versatz in einem Kasten mit
 * aspect-ratio. Der 1-px-Rahmen verkürzte dort die Höhe anders als die Breite, die Formel rutschte nach unten.)
 */
function crop(page, f, teilformel) {
  const [x0, y0, x1, y1] = [f.bbox[0] - MARGIN, f.bbox[1] - MARGIN, f.bbox[2] + MARGIN, f.bbox[3] + MARGIN];
  const bw = x1 - x0;
  const bh = y1 - y0;
  const part = teilformel != null ? f.teil?.[teilformel] : null;
  const el = svg('svg', {
    class: 'fs-crop',
    viewBox: `${x0} ${y0} ${bw} ${bh}`,
    role: 'img',
    'aria-label': f.title ?? 'Formel',
    style: `aspect-ratio:${bw} / ${bh};max-width:${Math.round(bw * MAX_SCALE)}px`,
  });
  el.append(svg('image', { href: page.src, x: 0, y: 0, width: page.w, height: page.h, preserveAspectRatio: 'none' }));
  if (part) el.append(svg('rect', { class: 'fs-crop-mark', x: part[0], y: part[1], width: part[2] - part[0], height: part[3] - part[1], rx: 1.5 }));
  return el;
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
