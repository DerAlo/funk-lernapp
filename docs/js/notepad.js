// Notizblock auf Karopapier: Freihand (Maus, Stift mit Druck, Finger) und Tastatur.
// Tastaturtext liegt im Karoraster (eine Zeile = ein Kästchen) unter der Zeichenebene.
// Striche werden als Vektoren gehalten (CSS-Pixel), damit Neuzeichnen bei Größen- oder Themawechsel scharf bleibt.
// Sobald ein Stift erkannt ist, zeichnet nur noch der Stift; Finger scrollen das Blatt.
import { h } from './dom.js';

const COLORS = { ink: '--ink', blue: '--ink-blue', red: '--ink-red' };
const WIDTHS = [1.5, 3, 6];
const ERASER_FACTOR = 5;
const GROW_STEP = 400;
const GROW_MARGIN = 120;
const MODE_KEY = 'fla.notepad.mode';

function initialMode() {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    if (saved === 'pen' || saved === 'keyboard') return saved;
  } catch {
    // ohne Speicher: Standard
  }
  return matchMedia('(pointer: coarse)').matches ? 'pen' : 'keyboard';
}

export function createNotepad(container, ctx) {
  const prefix = `fla.notes.${ctx.user.id.slice(0, 16)}.`;
  let pageKey = 'sheet';
  let page = { strokes: [], text: '', height: 0 };
  let mode = initialMode();
  let cleared = null; // für „Rückgängig“ nach „Alles löschen“
  let tool = 'pen';
  let color = 'ink';
  let width = WIDTHS[0];
  let current = null;
  let penSeen = false;
  let lastTouchY = null;

  const canvas = h('canvas', { class: 'notepad-canvas', 'aria-label': 'Zeichenfläche', tabindex: '0' });
  const textArea = h('textarea', { class: 'notepad-text', 'aria-label': 'Notizen (Tastatur)', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' });
  const sheet = h('div', { class: 'notepad-sheet' }, textArea, canvas);
  const scroller = h('div', { class: 'notepad-scroll' }, sheet);
  const g = canvas.getContext('2d');

  const toolButton = (name, label) =>
    h('button', { type: 'button', class: 'np-btn', dataset: { tool: name }, 'aria-pressed': String(tool === name), text: label, onclick: () => setTool(name) });
  const colorButton = (name) =>
    h('button', { type: 'button', class: `np-swatch ${name}`, dataset: { color: name }, 'aria-label': `Farbe ${name}`, 'aria-pressed': String(color === name), onclick: () => setColor(name) });
  const widthButton = (w, i) =>
    h('button', { type: 'button', class: 'np-width', dataset: { width: w }, 'aria-label': `Strichbreite ${i + 1}`, 'aria-pressed': String(width === w), onclick: () => setWidth(w) }, h('span', { style: `width:${w + 2}px;height:${w + 2}px` }));

  const toolbar = h(
    'div',
    { class: 'notepad-toolbar' },
    h(
      'span',
      { class: 'np-switch', role: 'group', 'aria-label': 'Eingabe' },
      h('button', { type: 'button', class: 'np-btn', dataset: { mode: 'pen' }, text: '✎ Stift', onclick: () => setMode('pen') }),
      h('button', { type: 'button', class: 'np-btn', dataset: { mode: 'keyboard' }, text: '⌨ Tastatur', onclick: () => setMode('keyboard') }),
    ),
    h(
      'span',
      { class: 'np-group np-pen-only' },
      toolButton('eraser', 'Radierer'),
      ...Object.keys(COLORS).map(colorButton),
      ...WIDTHS.map(widthButton),
    ),
    h('button', { type: 'button', class: 'np-btn', text: '↶', title: 'Rückgängig', 'aria-label': 'Rückgängig', onclick: undo }),
    h('button', { type: 'button', class: 'np-btn', text: 'Alles löschen', onclick: clearAll }),
    h('button', { type: 'button', class: 'np-btn', text: '+', title: 'Blatt nach unten verlängern', 'aria-label': 'Blatt verlängern', onclick: () => grow(GROW_STEP) }),
  );
  container.append(h('div', { class: 'notepad' }, toolbar, scroller));

  function mark(attr, value) {
    for (const b of toolbar.querySelectorAll(`[data-${attr}]`)) b.setAttribute('aria-pressed', String(b.dataset[attr] === String(value)));
  }
  function setMode(m, focus = true) {
    mode = m;
    mark('mode', m);
    sheet.dataset.mode = m;
    toolbar.dataset.mode = m;
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      // Modus ist verzichtbar
    }
    if (m === 'keyboard' && focus) textArea.focus({ preventScroll: true });
  }
  function setTool(t) {
    tool = tool === t && t === 'eraser' ? 'pen' : t; // Radierer-Knopf schaltet um
    mark('tool', tool);
    if (mode !== 'pen') setMode('pen');
  }
  function setColor(c) {
    color = c;
    setTool('pen');
    mark('color', c);
  }
  function setWidth(w) {
    width = w;
    mark('width', w);
  }

  // ---- Zeichnen ----

  const cssColor = (name) => getComputedStyle(container).getPropertyValue(COLORS[name]).trim() || '#000';

  function strokeWidth(stroke, pressure) {
    const base = stroke.tool === 'eraser' ? stroke.width * ERASER_FACTOR : stroke.width;
    return base * (0.4 + 1.2 * pressure);
  }

  function drawSegment(stroke, a, b) {
    g.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
    g.strokeStyle = stroke.tool === 'eraser' ? '#000' : cssColor(stroke.color);
    g.lineWidth = strokeWidth(stroke, (a[2] + b[2]) / 2);
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
  }

  function drawStroke(stroke) {
    const pts = stroke.points;
    if (pts.length === 1) drawSegment(stroke, pts[0], [pts[0][0] + 0.01, pts[0][1], pts[0][2]]);
    for (let i = 1; i < pts.length; i++) drawSegment(stroke, pts[i - 1], pts[i]);
  }

  function redraw() {
    const dpr = window.devicePixelRatio || 1;
    const w = scroller.clientWidth;
    if (!w) return;
    page.height = Math.max(page.height, scroller.clientHeight * 1.5, 600);
    sheet.style.height = `${page.height}px`;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(page.height * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.clearRect(0, 0, w, page.height);
    for (const s of page.strokes) drawStroke(s);
  }

  function grow(by) {
    page.height += by;
    redraw();
    save();
  }

  function point(e) {
    const r = canvas.getBoundingClientRect();
    const pressure = e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5;
    return [Math.round((e.clientX - r.left) * 10) / 10, Math.round((e.clientY - r.top) * 10) / 10, Math.round(pressure * 100) / 100];
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'pen') penSeen = true;
    if (penSeen && e.pointerType === 'touch') {
      lastTouchY = e.clientY; // Finger scrollt, wenn ein Stift benutzt wird
      return;
    }
    if (e.button > 0) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    current = { id: e.pointerId, tool, color, width, points: [point(e)] };
    drawStroke(current);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (lastTouchY !== null && e.pointerType === 'touch') {
      scroller.scrollTop -= e.clientY - lastTouchY;
      lastTouchY = e.clientY;
      return;
    }
    if (!current || e.pointerId !== current.id) return;
    const events = e.getCoalescedEvents?.() ?? [e];
    for (const ev of events.length ? events : [e]) {
      const p = point(ev);
      drawSegment(current, current.points.at(-1), p);
      current.points.push(p);
    }
  });

  function finish(e) {
    if (e.pointerType === 'touch') lastTouchY = null;
    if (!current || e.pointerId !== current.id) return;
    page.strokes.push(current);
    cleared = null;
    const lowest = Math.max(...current.points.map((p) => p[1]));
    current = null;
    if (lowest > page.height - GROW_MARGIN) grow(GROW_STEP);
    else save();
  }
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);

  function undo() {
    if (page.strokes.length) page.strokes.pop();
    else if (cleared) {
      page.strokes = cleared.strokes;
      page.text = cleared.text;
      textArea.value = page.text;
      cleared = null;
    }
    redraw();
    save();
  }

  function clearAll() {
    if (!page.strokes.length && !page.text) return;
    cleared = { strokes: page.strokes, text: page.text };
    page.strokes = [];
    page.text = '';
    textArea.value = '';
    redraw();
    save();
  }

  // ---- Speichern ----

  function save() {
    try {
      if (page.strokes.length || page.text) localStorage.setItem(prefix + pageKey, JSON.stringify(page));
      else localStorage.removeItem(prefix + pageKey);
    } catch {
      // Speicher voll: Notizen sind verzichtbar
    }
  }

  function load(key) {
    pageKey = key;
    cleared = null;
    try {
      page = { strokes: [], text: '', height: 0, ...JSON.parse(localStorage.getItem(prefix + key) ?? 'null') };
    } catch {
      page = { strokes: [], text: '', height: 0 };
    }
    textArea.value = page.text;
    scroller.scrollTop = 0;
    redraw();
  }

  textArea.addEventListener('input', () => {
    page.text = textArea.value;
    cleared = null;
    if (textArea.scrollHeight > page.height - GROW_MARGIN) grow(GROW_STEP);
    else save();
  });
  textArea.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') textArea.blur(); // zurück zur Frage (Tasten 1-4)
  });
  setMode(mode, false);

  new ResizeObserver(redraw).observe(scroller);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
  load('sheet');

  return {
    onQuestion(q) {
      if (!q) return;
      if (ctx.store.setting('notepadPerQuestion')) load(`q.${q.id}`);
      else {
        if (pageKey !== 'sheet') load('sheet');
        if (ctx.store.setting('notepadClearOnNext')) clearAll();
      }
    },
    onShow: redraw,
    focus: () => (mode === 'keyboard' ? textArea : canvas).focus({ preventScroll: true }),
  };
}
