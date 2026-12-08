// Rechenkern des Taschenrechners: eigener Tokenizer und Pratt-Parser (kein eval).
//
// Unterstützt: Dezimalkomma und -punkt, Exponent (1e-3), SI-Präfixe direkt an Zahlen
// (2,2k  100n  47µ/47u  4u7 = 4,7µ  2k2 = 2,2k), + − × ÷ ^, Klammern, R1 ∥ R2 (auch ||),
// Postfix ² ³ ⁻¹, implizite Multiplikation (2π, 3(4+5)), Konstanten π/pi und ans,
// Funktionen (siehe FUNCTIONS), Winkel in Grad.

export class CalcError extends Error {}

const PREFIX_EXP = { p: -12, n: -9, µ: -6, μ: -6, u: -6, m: -3, k: 3, M: 6, G: 9, T: 12 };
const EXP_PREFIX = { '-12': 'p', '-9': 'n', '-6': 'µ', '-3': 'm', 0: '', 3: 'k', 6: 'M', 9: 'G', 12: 'T' };

const DEG = Math.PI / 180;
const log10 = (x) => {
  if (x <= 0) throw new CalcError('Logarithmus nur für positive Zahlen');
  return Math.log10(x);
};

function sinDeg(x) {
  return x % 180 === 0 ? 0 : Math.sin(x * DEG);
}
function cosDeg(x) {
  return (x - 90) % 180 === 0 ? 0 : Math.cos(x * DEG);
}
function tanDeg(x) {
  if ((x - 90) % 180 === 0) throw new CalcError('tan ist bei 90° nicht definiert');
  return x % 180 === 0 ? 0 : Math.tan(x * DEG);
}

/** Funktionen mit einem Argument. Namen in Ausdrücken klein geschrieben. */
export const FUNCTIONS = {
  sqrt: (x) => {
    if (x < 0) throw new CalcError('Wurzel nur für Zahlen ≥ 0');
    return Math.sqrt(x);
  },
  log: log10,
  lg: log10,
  ln: (x) => {
    if (x <= 0) throw new CalcError('Logarithmus nur für positive Zahlen');
    return Math.log(x);
  },
  exp: Math.exp,
  abs: Math.abs,
  sin: sinDeg,
  cos: cosDeg,
  tan: tanDeg,
  asin: (x) => Math.asin(x) / DEG,
  acos: (x) => Math.acos(x) / DEG,
  atan: (x) => Math.atan(x) / DEG,
  // Dezibel
  p2db: (x) => 10 * log10(x), // Leistungsverhältnis → dB
  db2p: (x) => 10 ** (x / 10), // dB → Leistungsverhältnis
  u2db: (x) => 20 * log10(x), // Spannungsverhältnis → dB
  db2u: (x) => 10 ** (x / 20), // dB → Spannungsverhältnis
  w2dbm: (x) => 10 * log10(x / 1e-3), // Leistung in W → dBm
  dbm2w: (x) => 1e-3 * 10 ** (x / 10), // dBm → W
  w2dbw: (x) => 10 * log10(x), // Leistung in W → dBW
  dbw2w: (x) => 10 ** (x / 10), // dBW → W
  dbi2dbd: (x) => x - 2.15, // Gewinn bezogen auf Isotropstrahler → Dipol
  dbd2dbi: (x) => x + 2.15,
};

const BINARY = {
  '+': { prec: 1, fn: (a, b) => a + b },
  '-': { prec: 1, fn: (a, b) => a - b },
  '∥': {
    prec: 2,
    fn: (a, b) => {
      if (a + b === 0) throw new CalcError('Parallelschaltung: Summe ist null');
      return (a * b) / (a + b);
    },
  },
  '*': { prec: 3, fn: (a, b) => a * b },
  '/': {
    prec: 3,
    fn: (a, b) => {
      if (b === 0) throw new CalcError('Division durch null');
      return a / b;
    },
  },
  '^': { prec: 5, right: true, fn: (a, b) => a ** b },
};
const PREC_MUL = 3;
const PREC_UNARY = 4;

const OP_ALIASES = { '−': '-', '–': '-', '×': '*', '·': '*', '⋅': '*', '÷': '/', ':': '/', '||': '∥' };
const POSTFIX = { '²': (x) => x * x, '³': (x) => x ** 3, '⁻¹': (x) => BINARY['/'].fn(1, x) };

const isDigit = (c) => c >= '0' && c <= '9';
const isLetter = (c) => !!c && /[A-Za-zµμ_]/.test(c);

export function tokenize(input) {
  const tokens = [];
  let i = 0;
  const s = input;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (isDigit(c) || ((c === ',' || c === '.') && isDigit(s[i + 1]))) {
      const start = i;
      while (isDigit(s[i])) i++;
      let hasSep = false;
      if (s[i] === ',' || s[i] === '.') {
        hasSep = true;
        i++;
        while (isDigit(s[i])) i++;
      }
      let text = s.slice(start, i).replace(',', '.');
      if ((s[i] === 'e' || s[i] === 'E') && (isDigit(s[i + 1]) || (/[+-]/.test(s[i + 1]) && isDigit(s[i + 2])))) {
        const expStart = i;
        i += 2;
        while (isDigit(s[i])) i++;
        text += s.slice(expStart, i);
      }
      let value = Number(text);
      const p = s[i];
      if (p in PREFIX_EXP && !isLetter(s[i + 1])) {
        i++;
        if (!hasSep && isDigit(s[i])) {
          // Schreibweise wie auf Bauteilen: 4u7 = 4,7 µ
          const fracStart = i;
          while (isDigit(s[i])) i++;
          value = Number(`${text}.${s.slice(fracStart, i)}`);
        }
        value *= 10 ** PREFIX_EXP[p];
      }
      tokens.push({ type: 'num', value });
      continue;
    }
    if (isLetter(c)) {
      const start = i;
      while (isLetter(s[i]) || isDigit(s[i])) i++;
      const name = s.slice(start, i).toLowerCase();
      if (name === 'pi') tokens.push({ type: 'const', name: 'π' });
      else if (name === 'ans') tokens.push({ type: 'const', name: 'ans' });
      else if (name in FUNCTIONS) tokens.push({ type: 'func', name });
      else throw new CalcError(`Unbekannt: ${s.slice(start, i)}`);
      continue;
    }
    if (c === 'π') {
      tokens.push({ type: 'const', name: 'π' });
      i++;
      continue;
    }
    if (c === '√') {
      tokens.push({ type: 'func', name: 'sqrt' });
      i++;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two in OP_ALIASES || two in POSTFIX) {
      tokens.push(two in POSTFIX ? { type: 'postfix', op: two } : { type: 'op', op: OP_ALIASES[two] });
      i += 2;
      continue;
    }
    if (c in POSTFIX) tokens.push({ type: 'postfix', op: c });
    else if (c in OP_ALIASES) tokens.push({ type: 'op', op: OP_ALIASES[c] });
    else if (c in BINARY || c === '∥') tokens.push({ type: 'op', op: c });
    else if (c === '(' || c === ')') tokens.push({ type: c });
    else throw new CalcError(`Unerwartetes Zeichen „${c}“`);
    i++;
  }
  return tokens;
}

/** Wertet einen Ausdruck aus. ans = letztes Ergebnis. Wirft CalcError mit deutscher Meldung. */
export function evaluate(input, { ans = 0 } = {}) {
  const tokens = tokenize(input);
  if (!tokens.length) throw new CalcError('Kein Ausdruck');
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  const startsOperand = (t) => t && (t.type === 'num' || t.type === 'const' || t.type === 'func' || t.type === '(');

  function prefix() {
    const t = next();
    if (!t) throw new CalcError('Ausdruck unvollständig');
    switch (t.type) {
      case 'num':
        return t.value;
      case 'const':
        return t.name === 'π' ? Math.PI : ans;
      case 'func':
        return FUNCTIONS[t.name](expr(PREC_UNARY));
      case '(': {
        const v = expr(0);
        if (peek()?.type === ')') next();
        else if (peek()) throw new CalcError('Klammer fehlt');
        return v; // fehlende schließende Klammern am Ende werden ergänzt
      }
      case 'op':
        if (t.op === '-') return -expr(PREC_UNARY);
        if (t.op === '+') return expr(PREC_UNARY);
        break;
    }
    throw new CalcError('Operand fehlt');
  }

  function expr(minPrec) {
    let left = prefix();
    for (;;) {
      const t = peek();
      if (!t) break;
      if (t.type === 'postfix') {
        next();
        left = POSTFIX[t.op](left);
      } else if (t.type === 'op') {
        const op = BINARY[t.op];
        if (op.prec < minPrec) break;
        next();
        left = op.fn(left, expr(op.right ? op.prec : op.prec + 1));
      } else if (startsOperand(t) && t.type !== 'num' && PREC_MUL >= minPrec) {
        left *= expr(PREC_MUL + 1); // implizite Multiplikation: 2π, 3(1+2), 2√2
      } else if (t.type === 'num') {
        throw new CalcError('Operator fehlt');
      } else {
        break;
      }
    }
    return left;
  }

  const value = expr(0);
  if (pos < tokens.length) throw new CalcError(tokens[pos].type === ')' ? 'Klammer zu viel' : 'Ausdruck unklar');
  if (Number.isNaN(value)) throw new CalcError('Ergebnis nicht definiert');
  if (!Number.isFinite(value)) throw new CalcError('Ergebnis zu groß');
  return value;
}

// ---- Ausgabe ----

const SUPERSCRIPT = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

function trimZeros(text) {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

function german(text) {
  return text.replace('.', ',');
}

/** Wissenschaftliche Schreibweise, z. B. „4,7 · 10⁻⁴“. */
export function formatScientific(x, digits = 6) {
  if (x === 0) return '0';
  const [m, e] = x.toExponential(digits - 1).split('e');
  const exp = String(Number(e)).replace(/./g, (ch) => SUPERSCRIPT[ch]);
  return `${german(trimZeros(m))} · 10${exp}`;
}

/** Mit SI-Präfix, z. B. 0,00047 → „470 µ“. */
export function formatSI(x, digits = 4) {
  if (x === 0) return '0';
  let exp = Math.floor(Math.log10(Math.abs(x)) / 3) * 3;
  exp = Math.max(-12, Math.min(12, exp));
  let mant = Number((x / 10 ** exp).toPrecision(digits));
  if (Math.abs(mant) >= 1000 && exp < 12) {
    exp += 3;
    mant = Number((x / 10 ** exp).toPrecision(digits));
  }
  const prefix = EXP_PREFIX[exp];
  return `${german(trimZeros(String(mant)))}${prefix ? ` ${prefix}` : ''}`;
}

/** Hauptanzeige: bis zu 10 gültige Stellen, sehr große/kleine Zahlen wissenschaftlich. */
export function formatNumber(x) {
  const abs = Math.abs(x);
  if (x !== 0 && (abs >= 1e12 || abs < 1e-6)) return formatScientific(x, 10);
  const text = trimZeros(Number(x.toPrecision(10)).toFixed(Math.max(0, 9 - Math.floor(Math.log10(abs || 1)))));
  const [int, frac] = text.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return frac ? `${grouped},${frac}` : grouped;
}

export function formatResult(x) {
  return { main: formatNumber(x), si: formatSI(x), sci: formatScientific(x) };
}
