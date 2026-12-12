// Werkzeuge neben der Frage: Formelsammlung, Rechner, Notizblock.
//
// PC (≥ 1100 px): Rechen-Arbeitsplatz rechts neben der Frage, alle drei Werkzeuge gleichzeitig
//   (Formelsammlung | Rechner über Notizblock). Trennlinien ziehbar, Werkzeuge einklappbar, Layout gemerkt.
//   Bei Nicht-Rechenfragen bleibt der Arbeitsplatz eingeklappt (Einstellung).
// Handy/Tablet: Leiste unten mit Tabs, öffnet ein Bottom-Sheet in halber oder voller Höhe.
import { createCalculatorPanel } from './calculator-ui.js';
import { h, isTyping } from './dom.js';
import { createFormulaViewer } from './formulas.js';
import { createNotepad } from './notepad.js';

export const WIDE = matchMedia('(min-width: 1100px)');
const LAYOUT_KEY = 'fla.layout';
const DEFAULT_LAYOUT = { qW: 460, fsW: 0.5, calcH: 0.72, collapsed: {} };
const SHORTCUTS = { f: 'formulas', r: 'calc', n: 'notes' };

function loadLayout() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}');
    // Alter Standard (0,62) war für den neuen Rechner zu niedrig: ungeänderte Werte anheben.
    if (saved.calcH === 0.62) delete saved.calcH;
    return { ...DEFAULT_LAYOUT, ...saved };
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

export function createTools(aside, ctx) {
  const layoutEl = aside.parentElement;
  const mainSplit = layoutEl.querySelector('.layout-split');
  const layout = loadLayout();
  const defs = [
    { id: 'formulas', label: 'Formeln', title: 'Formelsammlung', create: (el) => createFormulaViewer(el, ctx) },
    { id: 'calc', label: 'Rechner', title: 'Rechner', create: (el) => createCalculatorPanel(el, ctx) },
    { id: 'notes', label: 'Notizen', title: 'Notizblock', create: (el) => createNotepad(el, ctx) },
  ];
  const tools = new Map();
  let active = 'calc'; // Tab auf dem Handy
  let question = null;
  let attached = null; // Schlüssel der angezeigten Frage oder Lektion

  // ---- Aufbau ----

  const bar = h('div', { class: 'tools-bar', role: 'tablist' });
  const sizeButton = h('button', { class: 'tools-icon', type: 'button', 'aria-label': 'Größe umschalten', text: '⤢', onclick: () => setSheet(aside.dataset.sheet === 'full' ? 'half' : 'full') });
  const closeButton = h('button', { class: 'tools-icon', type: 'button', 'aria-label': 'Werkzeuge schließen', text: '✕', onclick: () => setSheet('closed') });
  const openWorkspace = h('button', { class: 'ws-open', type: 'button', title: 'Arbeitsplatz öffnen', onclick: () => setCompact(false) }, h('span', { text: 'Werkzeuge' }));
  const workspace = h('div', { class: 'ws' });
  const rightCol = h('div', { class: 'ws-col' });

  for (const def of defs) {
    const body = h('div', { class: 'ws-body' });
    const collapse = h('button', { class: 'ws-toggle', type: 'button', 'aria-label': `${def.title} ein-/ausklappen`, onclick: () => toggleCollapsed(def.id) });
    const panel = h('section', { class: 'ws-panel', dataset: { tool: def.id } }, h('header', { class: 'ws-head' }, h('span', { text: def.title }), collapse), body);
    const tab = h('button', {
      class: 'tools-tab',
      type: 'button',
      role: 'tab',
      'aria-selected': 'false',
      text: def.label,
      onclick: () => (aside.dataset.sheet !== 'closed' && active === def.id ? setSheet('closed') : showTab(def.id)),
    });
    bar.append(tab);
    tools.set(def.id, { def, body, panel, tab, api: null });
  }
  bar.append(sizeButton, closeButton);
  const splitV = h('div', { class: 'ws-split v', role: 'separator', 'aria-orientation': 'vertical' });
  const splitH = h('div', { class: 'ws-split h', role: 'separator', 'aria-orientation': 'horizontal' });
  rightCol.append(tools.get('calc').panel, splitH, tools.get('notes').panel);
  workspace.append(tools.get('formulas').panel, splitV, rightCol);
  aside.append(bar, openWorkspace, workspace);
  aside.dataset.sheet = 'closed';

  function tool(id) {
    const t = tools.get(id);
    if (!t.api) {
      t.api = t.def.create(t.body);
      t.api.onQuestion?.(question);
    }
    return t.api;
  }

  // ---- Layout am PC ----

  function applyLayout() {
    layoutEl.style.setProperty('--q-w', `${layout.qW}px`);
    workspace.style.setProperty('--fs-w', `${layout.fsW * 100}%`);
    workspace.style.setProperty('--calc-h', `${layout.calcH * 100}%`);
    for (const [id, t] of tools) t.panel.dataset.collapsed = String(!!layout.collapsed[id]);
    workspace.dataset.fsCollapsed = String(!!layout.collapsed.formulas);
    workspace.dataset.rightCollapsed = String(!!(layout.collapsed.calc && layout.collapsed.notes));
    rightCol.dataset.calcCollapsed = String(!!layout.collapsed.calc);
    rightCol.dataset.notesCollapsed = String(!!layout.collapsed.notes);
  }
  function saveLayout() {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      // Layout ist verzichtbar
    }
  }
  function toggleCollapsed(id) {
    layout.collapsed[id] = !layout.collapsed[id];
    applyLayout();
    saveLayout();
    if (!layout.collapsed[id]) tool(id).onShow?.();
  }

  /** Ziehbare Trennlinie: onMove(dx, dy, start) bekommt die Verschiebung seit Beginn. */
  function draggable(el, read, onMove) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const start = { x: e.clientX, y: e.clientY, value: read() };
      el.classList.add('dragging');
      const move = (ev) => onMove(ev.clientX - start.x, ev.clientY - start.y, start.value);
      const up = () => {
        el.classList.remove('dragging');
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        saveLayout();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
  }
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  draggable(mainSplit, () => layout.qW, (dx, _dy, v) => {
    layout.qW = clamp(v + dx, 340, Math.min(760, window.innerWidth - 520));
    applyLayout();
  });
  draggable(splitV, () => layout.fsW, (dx, _dy, v) => {
    layout.fsW = clamp(v + dx / workspace.clientWidth, 0.25, 0.75);
    applyLayout();
  });
  draggable(splitH, () => layout.calcH, (_dx, dy, v) => {
    layout.calcH = clamp(v + dy / rightCol.clientHeight, 0.2, 0.8);
    applyLayout();
  });

  function setCompact(compact) {
    aside.dataset.compact = String(compact);
    document.body.classList.toggle('tools-compact', compact);
    if (!compact) for (const id of tools.keys()) if (!layout.collapsed[id]) tool(id).onShow?.();
  }

  // ---- Bottom-Sheet auf dem Handy ----

  function setSheet(state) {
    aside.dataset.sheet = state;
    document.body.dataset.sheet = WIDE.matches ? 'closed' : state;
    if (state !== 'closed') tool(active).onShow?.();
  }

  function showTab(id, size) {
    active = id;
    for (const [tid, t] of tools) {
      t.tab.setAttribute('aria-selected', String(tid === id));
      t.panel.dataset.active = String(tid === id);
      if (tid === id) t.tab.classList.remove('has-news');
    }
    tool(id);
    setSheet(size ?? (aside.dataset.sheet === 'closed' ? 'half' : aside.dataset.sheet));
  }

  let swipe = null;
  bar.addEventListener('pointerdown', (e) => (swipe = e.clientY));
  bar.addEventListener('pointerup', (e) => {
    if (swipe === null) return;
    const dy = e.clientY - swipe;
    swipe = null;
    const order = ['closed', 'half', 'full'];
    const i = order.indexOf(aside.dataset.sheet);
    if (dy > 40) setSheet(order[Math.max(0, i - 1)]);
    else if (dy < -40) setSheet(order[Math.min(2, i + 1)]);
  });

  // ---- Fokus per Tastatur: F, R, N ----

  function focusTool(id) {
    if (WIDE.matches) {
      setCompact(false);
      if (layout.collapsed[id]) toggleCollapsed(id);
    } else {
      showTab(id);
    }
    tool(id).focus?.();
  }
  document.addEventListener('keydown', (e) => {
    if (aside.hidden || isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const id = SHORTCUTS[e.key.toLowerCase()];
    if (id) {
      e.preventDefault();
      focusTool(id);
    }
  });

  WIDE.addEventListener('change', () => {
    setSheet(aside.dataset.sheet);
    for (const t of tools.values()) t.api?.onShow?.();
  });
  applyLayout();
  showTab('calc');
  setSheet('closed');

  return {
    /**
     * Zeigt die Werkzeuge für eine Frage oder ohne Frage (q = null, z. B. Lektion).
     * formulas: Formeln einer Lektion ([{ fs_id, teilformel }]); die Formelsammlung springt dann zur ersten.
     */
    attach(q, { formulas = null } = {}) {
      const refs = q ? q.formulas : formulas ?? [];
      const key = q ? `q:${q.id}` : refs.length ? `l:${refs.map((r) => r.fs_id).join(',')}` : null;
      const changed = key !== attached;
      attached = key;
      question = q;
      aside.hidden = false;
      mainSplit.hidden = false;
      document.body.classList.add('with-tools');
      if (!changed) return;
      for (const t of tools.values()) t.api?.onQuestion?.(q);
      const showFormulas = refs.length > 0 && ctx.store.setting('autoFormula') && (!!q?.isCalc || !q);
      setCompact(!(q?.isCalc || showFormulas) && ctx.store.setting('compactNonCalc'));
      if (!WIDE.matches && ctx.store.setting('mobileSplit') && aside.dataset.sheet === 'closed') showTab(active, 'half');
      if (showFormulas) {
        tool('formulas').openFormula(refs);
        // Auf dem Handy würde das Sheet die Frage verdecken: dort den Tab nur markieren.
        if (!WIDE.matches) tools.get('formulas').tab.classList.add('has-news');
      }
    },
    detach() {
      question = null;
      attached = null;
      aside.hidden = true;
      mainSplit.hidden = true;
      setSheet('closed');
      document.body.classList.remove('with-tools', 'tools-compact');
    },
    /** refs: [{ fs_id, teilformel }] */
    openFormula(refs) {
      if (WIDE.matches) focusTool('formulas');
      else showTab('formulas');
      tool('formulas').openFormula(refs);
    },
    /** Übernimmt einen Ausdruck (z. B. aus dem Lösungsweg) in den Rechner. */
    useExpression(expr) {
      focusTool('calc');
      tool('calc').setExpression(expr);
    },
  };
}
