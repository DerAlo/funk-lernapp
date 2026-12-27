// Oberfläche des Taschenrechners nach dem Vorbild eines Casio fx-991DE (ClassWiz) im MATH-Modus:
// Eingabe im Lehrbuchformat mit Kästchen (Bruch, Wurzel, Potenz), Cursor-Wippe, SHIFT-Ebene,
// Ergebnis exakt (Bruch, Wurzel) oder dezimal (S⇔D), ENG mit SI-Präfix, Verlauf.
// Die Rechen- und Editorlogik steckt in calculator.js; hier wird nur gezeichnet und bedient.
import {
  CalcError,
  Editor,
  FUNCTIONS,
  FUNCTION_LABELS,
  PREFIX_EXP,
  cloneRow,
  decimalParts,
  deserializeValue,
  engParts,
  engShiftAllowed,
  evaluateRow,
  exactForm,
  formatSI,
  hasDecimalInput,
  isFn,
  refine,
  serializeValue,
  struct,
  textToRow,
  toFloat,
} from './calculator.js';
import { h } from './dom.js';

const HISTORY_SIZE = 30;
const ANGLE_KEY = 'fla.calc.angle';
const TOUCH = matchMedia('(pointer: coarse)');

// ---- Tastenfeld ----

const BOX = '<span class="ck-box"></span>';
/** Taste: Beschriftung (HTML aus diesem Modul), Aktion, Klasse, SHIFT-Beschriftung, SHIFT-Aktion. */
const K = (label, act, cls = '', sLabel = null, sAct = null) => ({ label, act, cls, sLabel, sAct });
const FRAC_LABEL = `<span class="ck-frac">${BOX}<span class="ck-bar"></span>${BOX}</span>`;

// Drei Funktionsreihen à 7 Tasten (statt vier à 6): so bleiben die Tasten auch im halben Sheet auf dem
// Handy groß genug. DEG/RAD und Verlauf sitzen als Schalter in der Statuszeile der Anzeige, ∥ bei den Präfixen.
const KEY_ROWS = [
  ['fn', [K('SHIFT', 'shift', 'shift'), K('◀', 'left', 'nav'), K('▲', 'up', 'nav'), K('▼', 'down', 'nav'), K('▶', 'right', 'nav'), K('ENG', 'eng', '', '←ENG', 'engBack'), K('S⇔D', 'sd')]],
  [
    'fn',
    [
      K(FRAC_LABEL, 'frac', '', `|${BOX}|`, 'abs'),
      K(`√${BOX}`, 'sqrt', '', `∛${BOX}`, 'cbrt'),
      K('x<sup>2</sup>', 'sq', '', 'x<sup>3</sup>', 'cube'),
      K(`x<sup>${BOX}</sup>`, 'pow', '', `<sup>${BOX}</sup>√${BOX}`, 'root'),
      K('log', 'fn:log', '', `10<sup>${BOX}</sup>`, 'pow10'),
      K('ln', 'fn:ln', '', `<i>e</i><sup>${BOX}</sup>`, 'epow'),
      K('(', '(', '', 'log<sub>2</sub>', 'fn:log2'),
    ],
  ],
  [
    'fn',
    [
      K('(−)', 'neg'),
      K('x<sup>−1</sup>', 'inv', '', 'x!', 'fact'),
      K('sin', 'fn:sin', '', 'sin<sup>−1</sup>', 'fn:asin'),
      K('cos', 'fn:cos', '', 'cos<sup>−1</sup>', 'fn:acos'),
      K('tan', 'fn:tan', '', 'tan<sup>−1</sup>', 'fn:atan'),
      K('π', 'pi', '', '<i>e</i>', 'e'),
      K(')', ')'),
    ],
  ],
  ['pfx', [...['p', 'n', 'µ', 'm', 'k', 'M', 'G'].map((p) => K(p, `pfx:${p}`, 'pfx')), K('<span class="cm-par"></span>', 'par', 'op')]],
  ['num', [K('7', 'd:7', 'num'), K('8', 'd:8', 'num'), K('9', 'd:9', 'num'), K('DEL', 'del', 'del'), K('AC', 'ac', 'ac')]],
  ['num', [K('4', 'd:4', 'num'), K('5', 'd:5', 'num'), K('6', 'd:6', 'num'), K('×', '×', 'op'), K('÷', '÷', 'op')]],
  ['num', [K('1', 'd:1', 'num'), K('2', 'd:2', 'num'), K('3', 'd:3', 'num'), K('+', '+', 'op'), K('−', '−', 'op')]],
  ['num', [K('0', 'd:0', 'num'), K(',', ',', 'num'), K('×10<sup>x</sup>', 'exp10'), K('Ans', 'ans'), K('=', 'eq', 'eq', '≈', 'approx')]],
];

/** Namen für Screenreader, wo die Beschriftung nicht reicht. */
const ARIA = {
  frac: 'Bruch',
  abs: 'Betrag',
  sqrt: 'Wurzel',
  cbrt: 'Kubikwurzel',
  sq: 'Quadrat',
  cube: 'hoch 3',
  pow: 'Potenz',
  root: 'n-te Wurzel',
  pow10: '10 hoch',
  epow: 'e hoch',
  neg: 'Vorzeichen minus',
  inv: 'Kehrwert',
  'fn:asin': 'arcsin',
  'fn:log2': 'Logarithmus zur Basis 2',
  'fn:acos': 'arccos',
  'fn:atan': 'arctan',
  par: 'parallel',
  exp10: 'mal 10 hoch',
  drg: 'Winkelmaß DEG/RAD',
  left: 'Cursor links',
  right: 'Cursor rechts',
  up: 'Cursor hoch / Verlauf zurück',
  down: 'Cursor runter / Verlauf vor',
  del: 'Löschen (DEL)',
  ac: 'Alles löschen (AC)',
  approx: 'Ergebnis dezimal',
};

/** Nach „=“ rechnen diese Tasten mit dem Ergebnis weiter (Ans davor), alle anderen beginnen neu. */
const CONTINUE = new Set(['+', '−', '×', '÷', 'par', 'pow', 'sq', 'cube', 'inv', 'fact', 'frac']);

/** Tastatur am PC → Aktion. Buchstaben werden gesondert behandelt. */
const KEYBOARD = {
  '+': '+',
  '-': '−',
  '−': '−',
  '*': '×',
  '×': '×',
  ':': '÷',
  '÷': '÷',
  '/': 'frac',
  '^': 'pow',
  '²': 'sq',
  '³': 'cube',
  '!': 'fact',
  '(': '(',
  ')': ')',
  ',': ',',
  '.': ',',
  '|': 'par',
  '∥': 'par',
  'π': 'pi',
  '√': 'sqrt',
  Backspace: 'del',
  Delete: 'delFwd',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  Home: 'home',
  End: 'end',
  Enter: 'eq',
  '=': 'eq',
};

// ---- Zeichnen des Eingabebaums ----

const CHAR_VIEW = {
  '+': ['+', 'op'],
  '−': ['−', 'op'],
  '×': ['×', 'op'],
  '÷': ['÷', 'op'],
  '∥': ['∥', 'op'],
  neg: ['−', 'neg'],
  Ans: ['Ans', 'const'],
  π: ['π', 'const'],
  e: ['e', 'const e'],
  '(': ['(', 'par'],
  ')': [')', 'par'],
};

const pathKey = (path) => JSON.stringify(path);
const samePath = (a, b) => a.length === b.length && a.every(([i, s], k) => b[k][0] === i && b[k][1] === s);

function radical() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'cm-rad');
  svg.setAttribute('viewBox', '0 0 10 20');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M0.5 12 L2.6 10.8 L5.4 19.2 L9.8 0.6 L10 0.6');
  svg.append(path);
  return svg;
}

const cursorEl = () => h('span', { class: 'cm-cur', 'aria-hidden': 'true' });

/** Zeile → DOM-Knoten. cur = { path, idx } oder null (kein Cursor). */
function renderRow(row, path, cur, top = false) {
  const here = cur && samePath(cur.path, path);
  if (!row.length) {
    if (top) return here ? [cursorEl()] : [];
    const ph = h('span', { class: `cm-ph${here ? ' on' : ''}`, dataset: { p: pathKey(path), i: '0', ph: '1' } });
    if (here) ph.append(cursorEl());
    return [ph];
  }
  const out = [];
  row.forEach((item, i) => {
    if (here && cur.idx === i) out.push(cursorEl());
    out.push(renderItem(item, path, i, cur));
  });
  if (here && cur.idx === row.length) out.push(cursorEl());
  return out;
}

function renderItem(item, path, i, cur) {
  const data = { p: pathKey(path), i: String(i) };
  if (item === '∥') return h('span', { class: 'cm-c op', dataset: data }, h('span', { class: 'cm-par', 'aria-label': '∥' }));
  if (typeof item === 'string') {
    const [text, cls] = CHAR_VIEW[item] ?? [item, item in PREFIX_EXP && !/\d/.test(item) ? 'pfx' : ''];
    return h('span', { class: `cm-c ${cls}`.trim(), dataset: data, text });
  }
  if (isFn(item)) return h('span', { class: 'cm-c cm-fn', dataset: data, text: `${FUNCTION_LABELS[item.name] ?? item.name}(` });
  const slot = (s) => renderRow(item.s[s], [...path, [i, s]], cur);
  switch (item.t) {
    case 'frac':
      return h('span', { class: 'cm-frac' }, h('span', { class: 'cm-num' }, slot(0)), h('span', { class: 'cm-den' }, slot(1)));
    case 'sqrt':
      return h('span', { class: 'cm-sqrt' }, radical(), h('span', { class: 'cm-arg' }, slot(0)));
    case 'root':
      return h('span', { class: 'cm-root' }, h('span', { class: 'cm-idx' }, slot(0)), h('span', { class: 'cm-sqrt' }, radical(), h('span', { class: 'cm-arg' }, slot(1))));
    case 'abs':
      return h('span', { class: 'cm-abs' }, slot(0));
    case 'pow':
      return h('span', { class: 'cm-sup' }, slot(0));
    case 'pow10':
      return h('span', { class: 'cm-base' }, h('span', { class: 'cm-c', dataset: data, text: '10' }), h('span', { class: 'cm-sup' }, slot(0)));
    case 'exp10':
      return h('span', { class: 'cm-base' }, h('span', { class: 'cm-c cm-x10', dataset: data, text: '×10' }), h('span', { class: 'cm-sup' }, slot(0)));
  }
  return h('span', { text: '?' });
}

// ---- Zeichnen eines Ergebnisses ----

const minus = (text) => String(text).replace('-', '−');
/** Dezimalzahl wie beim Casio: unter 0,001 wissenschaftlich (4,7×10⁻⁶). */
const decimal = (x) => decimalParts(x, 1e-3);

function decimalNodes(x) {
  const { mant, exp } = decimal(x);
  return exp === null ? [minus(mant)] : [`${minus(mant)}×10`, h('span', { class: 'cm-sup', text: minus(exp) })];
}

function radNodes(coef, rad) {
  const nodes = [];
  if (coef !== '1' || rad === '1') nodes.push(coef);
  if (rad !== '1') nodes.push(h('span', { class: 'cm-sqrt' }, radical(), h('span', { class: 'cm-arg', text: rad })));
  return nodes;
}

/** SI-Präfix-Form, wenn sie etwas bringt (große oder kleine Zahlen), z. B. „1,499 k“. */
const siText = (x) => {
  const a = Math.abs(x);
  if (a === 0 || (a >= 0.1 && a < 1000)) return null;
  const si = formatSI(x);
  return /\s\D+$/.test(si) ? si : null;
};

/**
 * Ergebnis je Ansicht: 'auto' (exakt, wenn möglich), 'dec' (dezimal), 'eng' (Technik-Notation).
 * Standard ist 'auto' bei ganzzahligen/Bruch-Eingaben, 'dec' bei Eingaben mit Komma, SI-Präfix oder ×10ˣ.
 * Liefert { main: Knoten, sub: Text der Zusatzzeile, exact: gibt es eine exakte Form }.
 */
function resultView(value, view, eng) {
  const x = toFloat(value);
  const ef = exactForm(value);
  if (view === 'eng') {
    const p = engParts(x, eng);
    const main = [`${minus(p.mant)}×10`, h('span', { class: 'cm-sup', text: minus(p.exp) })];
    return { main, sub: p.prefix ? `= ${minus(p.mant)} ${p.prefix}` : '', exact: !!ef };
  }
  if (view === 'auto' && ef) {
    const top = radNodes(ef.coef, ef.rad);
    const body = ef.den === '1' ? top : [h('span', { class: 'cm-frac' }, h('span', { class: 'cm-num' }, top), h('span', { class: 'cm-den', text: ef.den }))];
    const si = siText(x);
    return { main: [ef.neg ? '−' : '', ...body], sub: [`≈ ${decimal(x).exp === null ? minus(decimal(x).mant) : minus(formatSI(x))}`, si && minus(si)].filter(Boolean).join(' · '), exact: true };
  }
  return { main: decimalNodes(x), sub: minus(siText(x) ?? ''), exact: !!ef };
}

/** Kurzform eines Ergebnisses für den Verlauf. */
function shortResult(value, dec = false) {
  const ef = !dec && exactForm(value);
  if (ef) {
    const top = `${ef.coef !== '1' || ef.rad === '1' ? ef.coef : ''}${ef.rad !== '1' ? `√${ef.rad}` : ''}`;
    return `${ef.neg ? '−' : ''}${top}${ef.den !== '1' ? `/${ef.den}` : ''}`;
  }
  const { mant, exp } = decimal(toFloat(value));
  const sup = String(exp).replace(/./g, (c) => '⁻⁰¹²³⁴⁵⁶⁷⁸⁹'['-0123456789'.indexOf(c)]);
  return exp === null ? minus(mant) : `${minus(mant)}×10${sup}`;
}

// ---- Panel ----

export function createCalculatorPanel(container, ctx) {
  const storageKey = `fla.calc.${ctx.user.id.slice(0, 16)}`;
  let history = loadHistory();
  const last = history.at(-1);
  let ans = last ? entryValue(last) : deserializeValue(null);
  let ansDecimal = !!last?.dec;
  let angle = loadAngle();

  const ed = new Editor();
  let phase = 'edit'; // 'edit' | 'result'
  let result = null; // { value, view, eng }
  let preview = null; // Wert während der Eingabe
  let error = null; // CalcError
  let shift = false;
  let histPos = null; // Index beim Blättern im Verlauf
  let histOpen = false;

  function loadHistory() {
    try {
      const list = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(list) ? list.filter((e) => e && (e.tree || typeof e.expr === 'string')) : [];
    } catch {
      return [];
    }
  }
  function entryValue(entry) {
    return entry.exact ? deserializeValue(entry.exact) : deserializeValue({ x: entry.value });
  }
  const entryTree = (entry) => entry.tree ?? textToRow(entry.expr);
  function saveHistory() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(history.slice(-HISTORY_SIZE)));
    } catch {
      // Verlauf ist verzichtbar
    }
  }
  function loadAngle() {
    try {
      return localStorage.getItem(ANGLE_KEY) === 'rad' ? 'rad' : 'deg';
    } catch {
      return 'deg';
    }
  }
  function saveAngle() {
    try {
      localStorage.setItem(ANGLE_KEY, angle);
    } catch {
      // Einstellung ist verzichtbar
    }
  }

  // ---- Aufbau ----

  const statusShift = h('span', { class: 'calc-flag shift', text: 'S' });
  const statusAngle = h('button', { type: 'button', class: 'calc-flag angle', title: 'Winkelmaß umschalten (DEG/RAD)', onclick: () => press('drg') });
  const statusInfo = h('span', { class: 'calc-flag info' });
  const statusHist = h('button', { type: 'button', class: 'calc-flag hist', text: 'Verlauf', title: 'Verlauf zeigen (▲ blättert zurück)', onclick: () => press('hist') });
  const inArea = h('div', { class: 'calc-in calc-math', 'aria-hidden': 'true' });
  const outArea = h('div', { class: 'calc-out calc-math', 'aria-live': 'polite' });
  const subArea = h('div', { class: 'calc-sub' });
  const kbd = h('input', {
    class: 'calc-kbd',
    type: 'text',
    'aria-label': 'Rechenausdruck (Tastatur)',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    inputmode: 'none',
  });
  const screen = h(
    'div',
    { class: 'calc-screen' },
    h('div', { class: 'calc-status' }, statusShift, statusAngle, statusInfo, statusHist),
    inArea,
    h('div', { class: 'calc-result' }, subArea, outArea),
    kbd,
  );
  const historyList = h('ol', { class: 'calc-history', 'aria-label': 'Verlauf' });
  const historyHead = h(
    'div',
    { class: 'calc-hist-head' },
    h('strong', { text: 'Verlauf' }),
    h('button', { type: 'button', class: 'calc-hist-btn', text: 'Leeren', onclick: clearHistory }),
    h('button', { type: 'button', class: 'calc-hist-btn', text: 'Schließen', onclick: () => press('hist') }),
  );
  const historyBox = h('div', { class: 'calc-hist' }, historyHead, historyList);
  const keyButtons = [];
  const pad = h(
    'div',
    { class: 'calc-pad' },
    KEY_ROWS.map(([cls, keys]) =>
      h(
        'div',
        { class: `calc-row ${cls}`, style: `--cols:${keys.length}` },
        keys.map((key) => {
          const button = h('button', {
            type: 'button',
            class: `ck ${key.cls}${key.sLabel ? ' has-s' : ''}`,
            dataset: { act: key.act },
            'aria-label': ariaLabel(key),
            // pointerdown verhindern: Fokus bleibt auf der Tastatureingabe
            onpointerdown: (e) => e.preventDefault(),
            onclick: () => onKey(key),
          });
          button.innerHTML = `${key.sLabel ? `<span class="ck-s">${key.sLabel}</span>` : ''}<span class="ck-m">${key.label}</span>`;
          keyButtons.push([key, button]);
          return button;
        }),
      ),
    ),
  );
  const root = h('div', { class: 'calc' }, historyBox, screen, pad);
  container.append(root);

  function ariaLabel(key) {
    const name = (act, html) => ARIA[act] ?? html.replace(/<span class="ck-box"><\/span>/g, '□').replace(/<[^>]+>/g, '');
    const main = name(key.act, key.label);
    return key.sAct ? `${main} (SHIFT: ${name(key.sAct, key.sLabel)})` : main;
  }

  // ---- Bedienung ----

  function onKey(key) {
    const act = shift && key.sAct ? key.sAct : key.act;
    if (act !== 'shift') shift = false;
    press(act);
    if (!TOUCH.matches) kbd.focus({ preventScroll: true });
  }

  /** Vor einer Eingabe: nach „=“ entweder mit Ans weiterrechnen oder neu beginnen. */
  function beginEdit(act) {
    if (phase === 'result') {
      if (CONTINUE.has(act)) ed.load(['Ans']);
      else ed.clear();
      phase = 'edit';
      result = null;
    }
    histPos = null;
  }

  const EDIT = {
    ',': () => ed.insert(','),
    '+': () => ed.insert('+'),
    '−': () => ed.insert('−'),
    '×': () => ed.insert('×'),
    '÷': () => ed.insert('÷'),
    '(': () => ed.insert('('),
    ')': () => ed.insert(')'),
    par: () => ed.insert('∥'),
    neg: () => ed.insert('neg'),
    pi: () => ed.insert('π'),
    e: () => ed.insert('e'),
    ans: () => ed.insert('Ans'),
    fact: () => ed.insert('!'),
    frac: () => ed.fraction(),
    sqrt: () => ed.insertStruct(struct('sqrt')),
    cbrt: () => ed.insertStruct(struct('root', [['3'], []]), 1),
    root: () => ed.insertStruct(struct('root')),
    abs: () => ed.insertStruct(struct('abs')),
    sq: () => ed.power(['2']),
    cube: () => ed.power(['3']),
    inv: () => ed.power(['−', '1']),
    pow: () => ed.power(),
    pow10: () => ed.insertStruct(struct('pow10')),
    epow: () => {
      ed.insert('e');
      ed.power();
    },
    exp10: () => ed.insertStruct(struct('exp10')),
  };

  function editAction(act) {
    if (act.startsWith('d:')) return () => ed.insert(act.slice(2));
    if (act.startsWith('pfx:')) return () => ed.insert(act.slice(4));
    if (act.startsWith('fn:')) return () => ed.insert({ t: 'fn', name: act.slice(3) });
    return EDIT[act];
  }

  function press(act) {
    error = null;
    if (act !== 'hist') histOpen = false;
    switch (act) {
      case 'shift':
        shift = !shift;
        break;
      case 'hist':
        histOpen = !histOpen;
        break;
      case 'drg':
        angle = angle === 'deg' ? 'rad' : 'deg';
        saveAngle();
        if (phase === 'edit') updatePreview();
        break;
      case 'eq':
        commit(null);
        break;
      case 'approx':
        commit('dec');
        break;
      case 'sd':
        // während der Eingabe: rechnen und gleich die andere Form zeigen (wie beim Casio)
        if (phase !== 'result' && !commit(null)) break;
        if (result.view === 'eng') result.view = result.dec ? 'dec' : 'auto';
        else if (exactForm(result.value)) result.view = result.view === 'dec' ? 'auto' : 'dec';
        break;
      case 'eng':
      case 'engBack': {
        if (phase !== 'result' && !commit(null)) break;
        const step = act === 'eng' ? -1 : 1;
        if (result.view !== 'eng') result = { ...result, view: 'eng', eng: 0 };
        else if (engShiftAllowed(toFloat(result.value), result.eng + step)) result.eng += step;
        break;
      }
      case 'ac':
        ed.clear();
        phase = 'edit';
        result = null;
        histPos = null;
        preview = null;
        break;
      case 'left':
      case 'right':
      case 'home':
      case 'end':
        if (phase === 'result') {
          // wie beim Casio: ◀ bearbeitet die Rechnung vom Ende, ▶ vom Anfang her
          phase = 'edit';
          result = null;
          histPos = null;
          if (act === 'left' || act === 'end') ed.end();
          else ed.home();
          updatePreview();
        } else {
          ({ left: () => ed.left(), right: () => ed.right(), home: () => ed.home(), end: () => ed.end() })[act]();
        }
        break;
      case 'up':
      case 'down':
        if (phase === 'edit' && ed.vertical(act === 'up' ? -1 : 1)) break;
        if (phase === 'result' || ed.isEmpty()) browse(act === 'up' ? -1 : 1);
        break;
      case 'del':
      case 'delFwd':
        if (phase === 'result') {
          phase = 'edit';
          result = null;
          histPos = null;
          ed.end();
        } else if (act === 'del') {
          ed.backspace();
        } else {
          ed.deleteForward();
        }
        updatePreview();
        break;
      default: {
        const fn = editAction(act);
        if (!fn) return;
        beginEdit(act);
        if (leavesExponent(act)) ed.right();
        fn();
        updatePreview();
      }
    }
    render();
  }

  /** Im ×10ˣ-Kästchen stehen nur Ziffern (wie beim Casio): Operatoren und Präfixe gehen dahinter. */
  function leavesExponent(act) {
    if (!ed.path.length || ed.idx !== ed.row.length || !ed.row.length) return false;
    const [i] = ed.path.at(-1);
    const parent = ed.path.slice(0, -1);
    let row = ed.root;
    for (const [j, k] of parent) row = row[j].s[k];
    if (row[i].t !== 'exp10') return false;
    return /^(pfx:|[+−×÷)]$|par$|frac$|pow$|sq$|cube$|inv$|fact$)/.test(act);
  }

  function evaluateTree() {
    try {
      return refine(evaluateRow(ed.root, { ans, angle }));
    } catch (err) {
      if (err instanceof CalcError) throw err;
      throw new CalcError(err instanceof RangeError ? 'Ergebnis zu groß' : 'Rechenfehler');
    }
  }

  function updatePreview() {
    preview = null;
    if (ed.isEmpty()) return;
    try {
      preview = evaluateTree();
    } catch {
      preview = null; // halbe Ausdrücke sind beim Tippen normal
    }
  }

  const decimalInput = () => hasDecimalInput(ed.root, { ansDecimal });

  /** „=“: rechnen, Ergebnis zeigen, in den Verlauf. view = null: Standardansicht. true bei Erfolg. */
  function commit(view) {
    if (ed.isEmpty()) return false;
    try {
      const value = evaluateTree();
      const dec = decimalInput();
      ans = value;
      ansDecimal = dec;
      result = { value, view: view ?? (dec ? 'dec' : 'auto'), eng: 0, dec };
      phase = 'result';
      histPos = null;
      preview = null;
      history.push({ tree: cloneRow(ed.root), expr: ed.toText(), value: toFloat(value), exact: serializeValue(value), dec });
      history = history.slice(-HISTORY_SIZE);
      saveHistory();
      renderHistory();
      return true;
    } catch (err) {
      error = err;
      return false;
    }
  }

  /** ▲/▼ im Ergebnis: frühere Rechnungen ansehen (wie die Casio-Wiedergabe). */
  function browse(dir) {
    if (!history.length) return;
    let pos = histPos ?? (phase === 'result' ? history.length - 1 : history.length);
    pos += dir;
    if (pos < 0) pos = 0;
    if (pos >= history.length) {
      if (histPos === null) return;
      press('ac');
      return;
    }
    showEntry(pos);
  }

  function showEntry(pos) {
    const entry = history[pos];
    ed.load(entryTree(entry));
    result = { value: entryValue(entry), view: entry.dec ? 'dec' : 'auto', eng: 0, dec: !!entry.dec };
    phase = 'result';
    histPos = pos;
    preview = null;
  }

  function clearHistory() {
    history = [];
    histPos = null;
    saveHistory();
    renderHistory();
    render();
  }

  // ---- Tastatur am PC ----

  function typeLetter(ch) {
    if (ch === 'u') ch = 'µ';
    const prev = phase === 'edit' ? ed.row[ed.idx - 1] : undefined;
    if ((ch === 'e' || ch === 'E') && typeof prev === 'string' && /^[\d,]$/.test(prev)) return press('exp10');
    if (ch === 'x' && prev !== 'e') return press('×');
    beginEdit('letter');
    ed.insert(ch);
    const { word } = ed.lettersBefore();
    if (/pi$/i.test(word)) {
      ed.replaceLetters(ed.idx - 2);
      ed.insert('π');
    } else if (/ans$/i.test(word)) {
      ed.replaceLetters(ed.idx - 3);
      ed.insert('Ans');
    }
    updatePreview();
    render();
  }

  /** „(“ nach einem Funktionsnamen (sin, sqrt, log …) wird zur Funktion. */
  function typeParen() {
    if (phase === 'edit') {
      const { start, word } = ed.lettersBefore();
      for (let k = 0; k < word.length; k++) {
        const name = word.slice(k).toLowerCase();
        if (!(name in FUNCTIONS)) continue;
        ed.replaceLetters(start + k);
        if (name === 'sqrt') ed.insertStruct(struct('sqrt'));
        else if (name === 'abs') ed.insertStruct(struct('abs'));
        else ed.insert({ t: 'fn', name });
        updatePreview();
        return render();
      }
    }
    press('(');
  }

  /** „)“ am Ende eines Kästchens ohne offene Klammer (z. B. nach sqrt(2) getippt): Kästchen verlassen. */
  const BINARY_KEYS = new Set(['+', '−', '×', '÷', 'par']);

  /** Cursor im Nenner eines Bruchs oder im Exponenten einer Potenz? */
  function leavesOnOperator() {
    const [i, s] = ed.path[ed.path.length - 1];
    let parent = ed.root;
    for (const [pi, ps] of ed.path.slice(0, -1)) parent = parent[pi].s[ps];
    const node = parent[i];
    return (node?.t === 'frac' && s === 1) || ['pow', 'pow10', 'exp10'].includes(node?.t);
  }

  function closesSlot() {
    if (!ed.path.length || ed.idx !== ed.row.length) return false;
    let depth = 0;
    for (const item of ed.row) {
      if (item === '(' || isFn(item)) depth++;
      else if (item === ')') depth--;
    }
    return depth <= 0;
  }

  kbd.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    let act = KEYBOARD[e.key];
    if (e.key === 'Escape') {
      e.preventDefault();
      if (ed.isEmpty() && phase === 'edit' && !histOpen) kbd.blur(); // zurück zur Frage (Tasten 1-4)
      else press(histOpen ? 'hist' : 'ac');
      return;
    }
    if (/^\d$/.test(e.key)) act = `d:${e.key}`;
    const letter = /^[A-Za-zµ]$/.test(e.key);
    if (!act && !letter) return; // Tab, Funktionstasten usw. normal behandeln
    e.preventDefault();
    if (e.key === '(') return typeParen();
    if (e.key === ')' && phase === 'edit' && closesSlot()) return press('right');
    // Tastatur: „1/3+1/6“ meint (1/3)+(1/6). Ein Rechenzeichen am Ende eines gefüllten Nenners bzw.
    // Exponenten verlässt das Kästchen zuerst (die Bildschirmtasten bleiben beim Casio-Verhalten).
    if (BINARY_KEYS.has(act) && phase === 'edit' && ed.row.length && closesSlot() && leavesOnOperator()) press('right');
    if (e.key === '|' && phase === 'edit' && ed.row[ed.idx - 1] === '∥') return; // „||“ ergibt ein ∥
    if (act) return press(act);
    typeLetter(e.key);
  });
  kbd.addEventListener('input', () => (kbd.value = ''));
  kbd.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = e.clipboardData?.getData('text') ?? '';
    if (!text.trim()) return;
    beginEdit('paste');
    ed.insertRow(textToRow(text.trim()));
    updatePreview();
    render();
  });
  kbd.addEventListener('copy', (e) => {
    const value = phase === 'result' ? result.value : preview;
    const d = value && decimalParts(toFloat(value));
    e.clipboardData?.setData('text/plain', d ? `${d.mant.replace(/\s/g, '')}${d.exp === null ? '' : `e${d.exp}`}` : ed.toText());
    e.preventDefault();
  });
  kbd.addEventListener('focus', () => root.classList.add('focused'));
  kbd.addEventListener('blur', () => root.classList.remove('focused'));

  // Tippen/Klicken in die Anzeige: Cursor an diese Stelle
  screen.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    if (!TOUCH.matches) kbd.focus({ preventScroll: true });
    const el = e.target.closest('[data-i]');
    if (!el || !inArea.contains(el)) return;
    const path = JSON.parse(el.dataset.p);
    let idx = Number(el.dataset.i);
    if (!el.dataset.ph) {
      const rect = el.getBoundingClientRect();
      if (e.clientX > rect.left + rect.width / 2) idx++;
    }
    if (phase === 'result') {
      phase = 'edit';
      result = null;
      histPos = null;
    }
    ed.setCursor(path, idx);
    error = null;
    updatePreview();
    render();
  });

  // ---- Anzeige ----

  function render() {
    root.dataset.shift = String(shift);
    root.dataset.hist = String(histOpen);
    statusShift.hidden = !shift;
    statusAngle.textContent = angle === 'deg' ? 'DEG' : 'RAD';
    statusHist.setAttribute('aria-pressed', String(histOpen));
    let info = '';
    if (histPos !== null) info = `Verlauf ${histPos + 1}/${history.length}`;
    else if (phase === 'result' && result.view === 'dec' && exactForm(result.value)) info = 'S⇔D: exakt';
    else if (phase === 'result' && result.view === 'eng') info = 'ENG';
    statusInfo.textContent = info;

    inArea.replaceChildren(...renderRow(ed.root, [], phase === 'edit' ? { path: ed.path, idx: ed.idx } : null, true));
    kbd.setAttribute('aria-description', ed.toText());

    subArea.title = '';
    outArea.classList.toggle('error', !!error);
    outArea.classList.toggle('preview', !error && phase !== 'result');
    if (error) {
      outArea.replaceChildren(error.kind === 'syntax' ? 'Syntax ERROR' : 'Math ERROR');
      subArea.textContent = error.message;
      subArea.title = 'AC: löschen, ◀ ▶ oder DEL: korrigieren';
    } else if (phase === 'result') {
      const view = resultView(result.value, result.view, result.eng);
      outArea.replaceChildren(...view.main);
      subArea.textContent = view.sub;
    } else if (preview) {
      const view = resultView(preview, decimalInput() ? 'dec' : 'auto', 0);
      outArea.replaceChildren(...view.main);
      subArea.textContent = '';
    } else {
      outArea.replaceChildren();
      subArea.textContent = '';
    }
    keepCursorVisible();
  }

  function keepCursorVisible() {
    const cur = inArea.querySelector('.cm-cur');
    if (!cur) {
      inArea.scrollLeft = phase === 'result' ? 0 : inArea.scrollWidth;
      return;
    }
    const box = inArea.getBoundingClientRect();
    const c = cur.getBoundingClientRect();
    if (c.right > box.right - 8) inArea.scrollLeft += c.right - box.right + 24;
    else if (c.left < box.left + 8) inArea.scrollLeft -= box.left - c.left + 24;
  }

  function renderHistory() {
    if (!history.length) {
      historyList.replaceChildren(h('li', { class: 'calc-hist-empty', text: 'Noch keine Rechnungen. Mit ▲ blätterst du später zurück.' }));
      return;
    }
    historyList.replaceChildren(
      ...history.map((entry, pos) => {
        let tree;
        try {
          tree = entryTree(entry);
        } catch {
          tree = [];
        }
        return h(
          'li',
          {},
          h(
            'button',
            {
              type: 'button',
              title: 'Rechnung übernehmen',
              onclick: () => {
                histOpen = false;
                showEntry(pos);
                render();
                if (!TOUCH.matches) kbd.focus({ preventScroll: true });
              },
            },
            h('span', { class: 'calc-math calc-hist-expr' }, renderRow(tree, [], null, true)),
            h('span', { class: 'calc-hist-res', text: `= ${shortResult(entryValue(entry), entry.dec)}` }),
          ),
        );
      }),
    );
    historyList.scrollTop = historyList.scrollHeight;
  }

  renderHistory();
  render();

  return {
    /** Übernimmt einen Ausdruck in Textsyntax (z. B. „2,2k || 4,7k“ aus dem Lösungsweg). */
    setExpression(expr) {
      ed.load(textToRow(String(expr ?? '')));
      phase = 'edit';
      result = null;
      error = null;
      histPos = null;
      histOpen = false;
      updatePreview();
      render();
    },
    focus: () => kbd.focus({ preventScroll: true }),
    onShow: () => render(),
  };
}
