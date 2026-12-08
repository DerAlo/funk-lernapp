// Formelsammlung: vorgerenderte Seiten mit Blättern, Zoom (Knöpfe, Pinch, Strg+Mausrad),
// Inhaltsverzeichnis und farbiger Hervorhebung einzelner Formeln.
//
// docs/data/formelsammlung/index.json:
// { pages: [{ n, druckseite, titel, art, w, h, src }],
//   formulas: { <fs_id>: { page, druckseite, bbox: [x0, y0, x1, y1], title, abschnitt, typ, teil: [bbox, …] } } }
// w, h und bbox in PDF-Punkten, Ursprung oben links; src relativ zu docs/.
// Fragen verweisen mit [{ fs_id, teilformel }] darauf; teilformel = Index in teil[] (oder null).
import { h } from './dom.js';
import { loadFormelIndex } from './fsindex.js';

const MAX_ZOOM = 4;
const FOCUS_WIDTH = 0.85; // hervorgehobene Formel füllt so viel der Breite

export function createFormulaViewer(container, ctx) {
  let index = null;
  let formulas = {};
  let pages = [];
  let fitScale = 1;
  let scale = 1;
  let pending = null; // Sprungziel, bis Index geladen und Fläche sichtbar ist
  let highlighted = [];

  const pageLabel = h('span', { class: 'fs-page-label', text: '–' });
  const zoomLabel = h('span', { class: 'fs-zoom-label', text: '100 %' });
  const toc = h('select', { class: 'fs-toc', 'aria-label': 'Inhaltsverzeichnis' });
  const viewport = h('div', { class: 'fs-viewport', tabindex: '0' });
  const pagesEl = h('div', { class: 'fs-pages' });
  viewport.append(pagesEl);

  const btn = (text, label, onclick) => h('button', { type: 'button', class: 'np-btn', text, 'aria-label': label, title: label, onclick });
  container.append(
    h(
      'div',
      { class: 'formulas' },
      h(
        'div',
        { class: 'fs-toolbar' },
        btn('‹', 'Vorige Seite', () => goToPage(currentPage() - 1)),
        pageLabel,
        btn('›', 'Nächste Seite', () => goToPage(currentPage() + 1)),
        h('span', { class: 'np-group' }, btn('−', 'Verkleinern', () => zoomBy(1 / 1.25)), zoomLabel, btn('+', 'Vergrößern', () => zoomBy(1.25)), btn('↔', 'Auf Breite', () => setScale(fitScale))),
        toc,
      ),
      viewport,
    ),
  );

  toc.addEventListener('change', () => {
    const [kind, value] = toc.value.split(':');
    if (kind === 'f') openFormula([{ fs_id: value, teilformel: null }]);
    else if (kind === 'p') goToPage(Number(value));
    toc.value = '';
  });

  // ---- Laden und Aufbau ----

  const loading = loadFormelIndex()
    .then((data) => {
      index = data;
      formulas = data.formulas ?? {};
      build();
    })
    .catch((err) => {
      pagesEl.replaceChildren(h('p', { class: 'muted', text: `Formelsammlung nicht verfügbar (${err.message}).` }));
    });

  function build() {
    pages = index.pages.map((p) => {
      const el = h('div', { class: 'fs-page', dataset: { n: p.n } }, h('img', { src: p.src, alt: p.titel ?? `Seite ${p.n}`, loading: 'lazy', decoding: 'async', draggable: 'false' }));
      pagesEl.append(el);
      return { ...p, el };
    });
    // Inhaltsverzeichnis: Seiten mit Titel, dann Formeln nach Abschnitt (in Seitenreihenfolge)
    const opts = [h('option', { value: '', text: 'Inhalt …' })];
    let lastTitle = null;
    const pageOpts = pages
      .filter((p) => p.titel !== lastTitle && (lastTitle = p.titel))
      .map((p) => h('option', { value: `p:${p.n}`, text: `${p.titel} (S. ${p.n})` }));
    opts.push(h('optgroup', { label: 'Seiten' }, ...pageOpts));
    const groups = new Map();
    const entries = Object.entries(formulas).filter(([, f]) => f.typ !== 'dokument');
    entries.sort((a, b) => a[1].page - b[1].page || a[1].bbox[1] - b[1].bbox[1]);
    for (const [id, f] of entries) {
      const key = f.abschnitt ?? 'Weitere';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(h('option', { value: `f:${id}`, text: f.title ?? id }));
    }
    for (const [label, list] of groups) opts.push(h('optgroup', { label }, ...list));
    toc.replaceChildren(...opts);
    layout();
  }

  function layout() {
    if (!pages.length || !viewport.clientWidth) return false;
    const maxW = Math.max(...pages.map((p) => p.w));
    const wasFit = scale === fitScale;
    fitScale = (viewport.clientWidth - 16) / maxW;
    applyScale(wasFit || scale < fitScale ? fitScale : scale);
    if (pending) {
      const refs = pending;
      pending = null;
      openFormula(refs);
    }
    return true;
  }

  function applyScale(s) {
    scale = Math.min(Math.max(s, fitScale * 0.5), fitScale * MAX_ZOOM);
    for (const p of pages) {
      p.el.style.width = `${p.w * scale}px`;
      p.el.style.height = `${p.h * scale}px`;
    }
    zoomLabel.textContent = `${Math.round((scale / fitScale) * 100)} %`;
    updatePageLabel();
  }

  /** Zoomt um einen Punkt (Viewport-Koordinaten), der dabei stehen bleibt. */
  function setScale(s, anchorX = viewport.clientWidth / 2, anchorY = viewport.clientHeight / 2) {
    const old = scale;
    const contentX = viewport.scrollLeft + anchorX;
    const contentY = viewport.scrollTop + anchorY;
    applyScale(s);
    const f = scale / old;
    viewport.scrollLeft = contentX * f - anchorX;
    viewport.scrollTop = contentY * f - anchorY;
  }

  function zoomBy(factor) {
    setScale(scale * factor);
  }

  // ---- Navigation ----

  function currentPage() {
    const mid = viewport.scrollTop + viewport.clientHeight / 2;
    const page = pages.find((p) => p.el.offsetTop + p.el.offsetHeight > mid);
    return page?.n ?? pages.at(-1)?.n ?? 1;
  }

  function updatePageLabel() {
    if (pages.length) pageLabel.textContent = `Seite ${currentPage()} / ${pages.length}`;
  }

  function goToPage(n) {
    const page = pages.find((p) => p.n === n);
    if (page) viewport.scrollTo({ top: page.el.offsetTop - 8, behavior: 'smooth' });
  }

  function boxStyle([x0, y0, x1, y1], page) {
    return `left:${(x0 / page.w) * 100}%;top:${(y0 / page.h) * 100}%;width:${((x1 - x0) / page.w) * 100}%;height:${((y1 - y0) / page.h) * 100}%`;
  }

  /**
   * Springt zur ersten Formel, zoomt passend und hebt alle genannten Formeln hervor;
   * eine angegebene Teilformel wird stärker markiert.
   */
  function openFormula(refs) {
    if (!index || !layoutReady()) {
      pending = refs;
      return;
    }
    for (const el of highlighted) el.remove();
    highlighted = [];
    const found = refs.map((r) => ({ ...r, f: formulas[r.fs_id] })).filter((r) => r.f && pages.some((p) => p.n === r.f.page));
    if (!found.length) return;
    for (const { f, teilformel } of found) {
      const page = pages.find((p) => p.n === f.page);
      const boxes = [h('div', { class: 'fs-highlight', title: f.title ?? '', style: boxStyle(f.bbox, page) })];
      const part = teilformel != null ? f.teil?.[teilformel] : null;
      if (part) boxes.push(h('div', { class: 'fs-highlight part', style: boxStyle(part, page) }));
      page.el.append(...boxes);
      highlighted.push(...boxes);
    }
    const { f } = found[0];
    const page = pages.find((p) => p.n === f.page);
    const [x0, y0, x1, y1] = f.bbox;
    const target = (viewport.clientWidth * FOCUS_WIDTH) / (x1 - x0);
    applyScale(Math.max(fitScale, Math.min(target, fitScale * 1.8)));
    const cx = page.el.offsetLeft + ((x0 + x1) / 2) * scale;
    const cy = page.el.offsetTop + ((y0 + y1) / 2) * scale;
    viewport.scrollTo({ left: cx - viewport.clientWidth / 2, top: cy - viewport.clientHeight / 3 });
    updatePageLabel();
  }

  const layoutReady = () => pages.length > 0 && viewport.clientWidth > 0;

  // ---- Gesten ----

  const pointers = new Map();
  let pinch = null;
  viewport.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale };
    }
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!pinch || pointers.size !== 2) return;
    const [a, b] = [...pointers.values()];
    const rect = viewport.getBoundingClientRect();
    setScale((pinch.scale * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.dist, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
  };
  viewport.addEventListener('pointerup', endPointer);
  viewport.addEventListener('pointercancel', endPointer);
  viewport.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) return; // Trackpad-Pinch kommt als Strg+Mausrad
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      setScale(scale * Math.exp(-e.deltaY / 200), e.clientX - rect.left, e.clientY - rect.top);
    },
    { passive: false },
  );
  viewport.addEventListener('scroll', updatePageLabel, { passive: true });
  new ResizeObserver(() => layout()).observe(viewport);

  return {
    openFormula: (refs) => loading.then(() => openFormula(refs)),
    onShow: () => layout(),
    focus: () => viewport.focus({ preventScroll: true }),
  };
}
