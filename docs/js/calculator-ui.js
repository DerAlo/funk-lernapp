// Oberfläche des Taschenrechners: Eingabezeile, Tastenfeld, Verlauf.
import { CalcError, evaluate, formatResult } from './calculator.js';
import { h } from './dom.js';

const HISTORY_SIZE = 30;
const TOUCH = matchMedia('(pointer: coarse)');

// [Beschriftung, Einfügetext oder Aktion, Klasse]
const MAIN_KEYS = [
  ['C', { action: 'clear' }, 'fn'], ['(', '('], [')', ')'], ['∥', '||', 'op'], ['⌫', { action: 'back' }, 'fn'],
  ['7', '7'], ['8', '8'], ['9', '9'], ['÷', '÷', 'op'], ['xʸ', '^', 'op'],
  ['4', '4'], ['5', '5'], ['6', '6'], ['×', '×', 'op'], ['x²', '²', 'op'],
  ['1', '1'], ['2', '2'], ['3', '3'], ['−', '−', 'op'], ['√', '√(', 'op'],
  ['0', '0'], [',', ','], ['π', 'π'], ['+', '+', 'op'], ['=', { action: 'eval' }, 'eq'],
];
const EXTRA_KEYS = {
  Funktionen: [
    ['1/x', '⁻¹'], ['10ˣ', '10^('], ['eˣ', 'exp('], ['log', 'log('], ['ln', 'ln('], ['Ans', 'Ans'],
    ['sin', 'sin('], ['cos', 'cos('], ['tan', 'tan('], ['×10ⁿ', 'e'], ['x³', '³'], ['|x|', 'abs('],
  ],
  Präfixe: [
    ['p', 'p'], ['n', 'n'], ['µ', 'µ'], ['m', 'm'], ['k', 'k'], ['M', 'M'],
    ['G', 'G'], ['T', 'T'], ['', null], ['', null], ['', null], ['', null],
  ],
  dB: [
    ['P→dB', 'p2db('], ['dB→P', 'db2p('], ['U→dB', 'u2db('], ['dB→U', 'db2u('], ['W→dBm', 'w2dbm('], ['dBm→W', 'dbm2w('],
    ['W→dBW', 'w2dbw('], ['dBW→W', 'dbw2w('], ['dBi→dBd', 'dbi2dbd('], ['dBd→dBi', 'dbd2dbi('], ['', null], ['', null],
  ],
};
const STARTS_WITH_OPERATOR = /^[+\-−×÷*/^²³∥|]|^⁻¹/;

export function createCalculatorPanel(container, ctx) {
  const storageKey = `fla.calc.${ctx.user.id.slice(0, 16)}`;
  let history = [];
  try {
    history = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  } catch {
    history = [];
  }
  let ans = history.at(-1)?.value ?? 0;
  let justEvaluated = false;

  const input = h('input', {
    class: 'calc-input',
    type: 'text',
    'aria-label': 'Rechenausdruck',
    autocomplete: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    placeholder: 'z. B. 2,2k || 4,7k',
    inputmode: TOUCH.matches ? 'none' : 'text',
  });
  const preview = h('div', { class: 'calc-result', 'aria-live': 'polite' });
  const historyList = h('ol', { class: 'calc-history', 'aria-label': 'Verlauf' });

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(history.slice(-HISTORY_SIZE)));
    } catch {
      // Verlauf ist verzichtbar
    }
  }

  function showResult(value, isError = false) {
    preview.replaceChildren();
    preview.classList.toggle('error', isError);
    if (isError) return preview.append(h('span', { text: value }));
    if (value == null) return;
    const f = formatResult(value);
    preview.append(
      h('strong', { class: 'calc-main', text: `= ${f.main}` }),
      h('span', { class: 'calc-alt' }, f.si !== f.main && h('span', { title: 'mit SI-Präfix', text: f.si }), (Math.abs(value) >= 1000 || (value !== 0 && Math.abs(value) < 0.01)) && h('span', { title: 'wissenschaftlich', text: f.sci })),
    );
  }

  function renderHistory() {
    historyList.replaceChildren(
      ...history.map((item) =>
        h(
          'li',
          {},
          h('button', {
            type: 'button',
            title: 'Ausdruck übernehmen',
            onclick: () => {
              input.value = item.expr;
              update();
              input.focus();
            },
            text: `${item.expr} = ${formatResult(item.value).main}`,
          }),
        ),
      ),
    );
    historyList.scrollTop = historyList.scrollHeight;
  }

  function update() {
    justEvaluated = false;
    const expr = input.value.trim();
    if (!expr) return showResult(null);
    try {
      showResult(evaluate(expr, { ans }));
    } catch (err) {
      // Während des Tippens sind halbe Ausdrücke normal: nur echte Fehler anzeigen.
      if (err instanceof CalcError && !/unvollständig|Operand fehlt/.test(err.message)) showResult(err.message, true);
      else showResult(null);
    }
  }

  function commit() {
    const expr = input.value.trim();
    if (!expr) return;
    try {
      const value = evaluate(expr, { ans });
      ans = value;
      history.push({ expr, value });
      history = history.slice(-HISTORY_SIZE);
      save();
      renderHistory();
      input.value = '';
      input.placeholder = `Ans = ${formatResult(value).main}`;
      showResult(value);
      justEvaluated = true;
    } catch (err) {
      showResult(err instanceof CalcError ? err.message : 'Fehler', true);
    }
  }

  function insert(text) {
    // Nach „=“ mit einem Operator weiterrechnen: das Ergebnis voranstellen.
    if (justEvaluated && !input.value && STARTS_WITH_OPERATOR.test(text)) text = `Ans${text}`;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.setRangeText(text, start, end, 'end');
    update();
  }

  function press(key) {
    if (typeof key === 'string') insert(key);
    else if (key.action === 'eval') commit();
    else if (key.action === 'clear') {
      input.value = '';
      update();
    } else if (key.action === 'back') {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      if (start !== end) input.setRangeText('', start, end, 'end');
      else if (start > 0) input.setRangeText('', start - 1, start, 'end');
      update();
    }
    if (!TOUCH.matches) input.focus();
  }

  const keyButton = ([label, key, cls = '']) =>
    key == null
      ? h('span', { class: 'key-gap' })
      : h('button', {
          type: 'button',
          class: `key ${cls}`,
          text: label,
          // pointerdown statt click: Eingabefeld behält Fokus und Cursor
          onpointerdown: (e) => e.preventDefault(),
          onclick: () => press(key),
        });

  const extraPad = h('div', { class: 'calc-keys extra' });
  const extraTabs = h('div', { class: 'calc-extra-tabs', role: 'tablist' });
  function showExtra(name) {
    extraPad.replaceChildren(...EXTRA_KEYS[name].map(keyButton));
    for (const b of extraTabs.children) b.setAttribute('aria-selected', String(b.textContent === name));
  }
  for (const name of Object.keys(EXTRA_KEYS)) {
    extraTabs.append(h('button', { type: 'button', role: 'tab', text: name, onclick: () => showExtra(name) }));
  }
  showExtra('Funktionen');

  input.addEventListener('input', update);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === '=') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      if (input.value) input.value = '';
      else input.blur(); // zurück zur Frage (Tasten 1-4)
      update();
    } else if (e.key.length === 1 && justEvaluated && !input.value && STARTS_WITH_OPERATOR.test(e.key)) {
      e.preventDefault();
      insert(e.key);
    }
  });

  container.append(
    h(
      'div',
      { class: 'calc' },
      historyList,
      h('div', { class: 'calc-display' }, input, preview),
      extraTabs,
      extraPad,
      h('div', { class: 'calc-keys main' }, MAIN_KEYS.map(keyButton)),
    ),
  );
  renderHistory();
  return {
    setExpression(expr) {
      input.value = expr;
      update();
    },
    focus: () => input.focus(),
  };
}
