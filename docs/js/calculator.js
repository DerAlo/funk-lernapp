// Rechenkern des Taschenrechners (ohne DOM, ohne eval). Vorbild: Casio fx-991DE (ClassWiz) im MATH-Modus.
//
// 1. Zahlen: exakt als n/d·√r (BigInt, gekürzt, r quadratfrei) oder als Gleitkommazahl. So bleiben
//    1/3 + 1/6 = 1/2 und √2·√6 = 2√3 exakt; Funktionen wie sin oder log rechnen mit Gleitkomma.
// 2. Ausdrücke: Tokenizer und Pratt-Parser → Syntaxbaum (AST) → Wert. Textsyntax wie in den Lösungswegen:
//    Dezimalkomma und -punkt, Exponent (1e-3), SI-Präfixe direkt an Zahlen (2,2k 100n 47µ/47u 4u7 2k2),
//    + − × ÷ / ^, Klammern, R1 ∥ R2 (auch ||), Postfix ² ³ ⁻¹ !, implizite Multiplikation (2π, 3(4+5)),
//    Konstanten π/pi, e, Ans, Funktionen (FUNCTIONS).
// 3. Eingabebaum wie beim Casio (Natural Display): eine Zeile ist eine Liste aus Zeichen (Strings) und
//    Bausteinen ({ t: 'frac', s: [Zähler, Nenner] } usw.). Die Klasse Editor hält Baum und Cursor und
//    setzt die Tastenlogik um; calculator-ui.js zeichnet nur.

export class CalcError extends Error {
  /** kind: 'math' (Math ERROR, z. B. Division durch null) oder 'syntax' (Syntax ERROR). */
  constructor(message, kind = 'math') {
    super(message);
    this.kind = kind;
  }
}
const syntaxError = (message) => new CalcError(message, 'syntax');

export const PREFIX_EXP = { p: -12, n: -9, µ: -6, μ: -6, u: -6, m: -3, k: 3, M: 6, G: 9, T: 12 };
const EXP_PREFIX = { '-12': 'p', '-9': 'n', '-6': 'µ', '-3': 'm', 0: '', 3: 'k', 6: 'M', 9: 'G', 12: 'T' };

// =====================================================================================================
// 1. Zahlen
// =====================================================================================================

const MAX_BITS = 3000; // größere exakte Zahlen werden zu Gleitkommazahlen
const babs = (n) => (n < 0n ? -n : n);
const bitLength = (n) => (n === 0n ? 0 : babs(n).toString(2).length);

function gcd(a, b) {
  a = babs(a);
  b = babs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

function ratioToFloat(n, d) {
  const nb = bitLength(n);
  const db = bitLength(d);
  if (nb < 1000 && db < 1000) return Number(n) / Number(d);
  const shift = nb - db - 64;
  const q = shift > 0 ? n / (d << BigInt(shift)) : (n << BigInt(-shift)) / d;
  return Number(q) * 2 ** shift;
}

/** Gleitkommawert (näherungsweise). */
export const approx = (x) => ({ x });

/** Exakter Wert n/d·√r; r muss quadratfrei sein. */
export function exact(n, d = 1n, r = 1n) {
  if (d === 0n) throw new CalcError('Division durch null');
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  if (n === 0n) return { n: 0n, d: 1n, r: 1n };
  const g = gcd(n, d);
  if (g !== 1n) {
    n /= g;
    d /= g;
  }
  if (bitLength(n) + bitLength(d) + bitLength(r) > MAX_BITS) {
    const q = ratioToFloat(n, d);
    return approx(r === 1n ? q : q * Math.sqrt(ratioToFloat(r, 1n)));
  }
  return { n, d, r };
}

export const isExact = (v) => v.x === undefined;

export function toFloat(v) {
  if (!isExact(v)) return v.x;
  const q = ratioToFloat(v.n, v.d);
  return v.r === 1n ? q : q * Math.sqrt(ratioToFloat(v.r, 1n));
}

/** Zahl oder Wert → Wert (ganze Zahlen exakt). */
export function toValue(x) {
  if (typeof x !== 'number') return x;
  return Number.isSafeInteger(x) ? exact(BigInt(x)) : approx(x);
}

const ZERO = exact(0n);
const ONE = exact(1n);
const TEN = exact(10n);
const PI = approx(Math.PI);
const E = approx(Math.E);

const isZero = (v) => (isExact(v) ? v.n === 0n : v.x === 0);
const signOf = (v) => (isExact(v) ? (v.n > 0n ? 1 : v.n < 0n ? -1 : 0) : Math.sign(v.x));
const isInteger = (v) => isExact(v) && v.d === 1n && v.r === 1n;
const isRational = (v) => isExact(v) && v.r === 1n;

function add(a, b) {
  if (isExact(a) && isExact(b)) {
    if (a.n === 0n) return b;
    if (b.n === 0n) return a;
    if (a.r === b.r) return exact(a.n * b.d + b.n * a.d, a.d * b.d, a.r);
  }
  return approx(toFloat(a) + toFloat(b));
}

const neg = (a) => (isExact(a) ? { n: -a.n, d: a.d, r: a.r } : approx(-a.x));
const sub = (a, b) => add(a, neg(b));

function mul(a, b) {
  if (isExact(a) && isExact(b)) {
    // √r1·√r2 = g·√(r1/g · r2/g) mit g = ggT(r1, r2); das Produkt bleibt quadratfrei
    const g = gcd(a.r, b.r);
    return exact(a.n * b.n * g, a.d * b.d, (a.r / g) * (b.r / g));
  }
  if (isZero(a) || isZero(b)) return ZERO;
  return approx(toFloat(a) * toFloat(b));
}

function inv(a) {
  if (isZero(a)) throw new CalcError('Division durch null');
  // 1/(n/d·√r) = d·√r/(n·r)
  return isExact(a) ? exact(a.d, a.n * a.r, a.r) : approx(1 / a.x);
}

function div(a, b) {
  if (isZero(b)) throw new CalcError('Division durch null');
  return mul(a, inv(b));
}

function parallel(a, b) {
  const sum = add(a, b);
  if (isZero(sum)) throw new CalcError('Parallelschaltung: Summe ist null');
  return div(mul(a, b), sum);
}

function isqrt(n) {
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

/** m = s²·t mit t quadratfrei, oder null, wenn m zu groß zum Zerlegen ist. */
function squarePart(m) {
  if (m <= 9007199254740991n) {
    let x = Number(m);
    let s = 1;
    let t = 1;
    for (let p = 2; p * p * p <= x; p += p === 2 ? 1 : 2) {
      while (x % (p * p) === 0) {
        x /= p * p;
        s *= p;
      }
      if (x % p === 0) {
        x /= p;
        t *= p;
      }
    }
    // Rest: 1, eine Primzahl, ein Primzahlquadrat oder ein Produkt zweier verschiedener Primzahlen
    const w = Math.round(Math.sqrt(x));
    if (w * w === x) s *= w;
    else t *= x;
    return { s: BigInt(s), t: BigInt(t) };
  }
  const w = isqrt(m);
  return w * w === m ? { s: w, t: 1n } : null;
}

function sqrtV(a) {
  if (signOf(a) < 0) throw new CalcError('Wurzel nur für Zahlen ≥ 0');
  if (isRational(a)) {
    // √(n/d) = √(n·d)/d
    const sp = squarePart(a.n * a.d);
    if (sp) return exact(sp.s, a.d, sp.t);
  }
  return approx(Math.sqrt(toFloat(a)));
}

/** Ganzzahlige k-te Wurzel von n ≥ 0, falls exakt, sonst null. */
function intRoot(n, k) {
  const guess = BigInt(Math.round(Number(n) ** (1 / Number(k))));
  for (const c of [guess - 1n, guess, guess + 1n]) if (c >= 0n && c ** k === n) return c;
  return null;
}

function rootV(k, a) {
  if (isInteger(k) && k.n === 2n) return sqrtV(a);
  if (isZero(k)) throw new CalcError('Wurzelexponent darf nicht null sein');
  const s = signOf(a);
  const oddInt = isInteger(k) && babs(k.n) % 2n === 1n;
  if (s < 0 && !oddInt) throw new CalcError('Gerade Wurzel nur für Zahlen ≥ 0');
  if (isInteger(k) && k.n > 0n && k.n <= 64n && isRational(a)) {
    const num = intRoot(babs(a.n), k.n);
    const den = intRoot(a.d, k.n);
    if (num !== null && den !== null) return exact(s < 0 ? -num : num, den);
  }
  const x = toFloat(a);
  const r = Math.abs(x) ** (1 / toFloat(k));
  return approx(s < 0 ? -r : r);
}

function pow(a, b) {
  if (isInteger(b) && isExact(a)) {
    const e = b.n;
    if (isZero(a)) {
      if (e < 0n) throw new CalcError('Division durch null');
      return e === 0n ? ONE : ZERO;
    }
    const k = babs(e);
    const size = (bitLength(a.n) + bitLength(a.d) + bitLength(a.r)) * Number(k);
    if (k <= 100000n && size <= MAX_BITS) {
      // (n/d·√r)^k = n^k · r^(k div 2) · √r^(k mod 2) / d^k
      const res = exact(a.n ** k * a.r ** (k / 2n), a.d ** k, k % 2n ? a.r : 1n);
      return e < 0n ? inv(res) : res;
    }
  }
  if (isRational(b) && b.d === 2n && isExact(a) && babs(b.n) <= 1000n) return pow(sqrtV(a), exact(b.n));
  const x = toFloat(a);
  const y = toFloat(b);
  if (x === 0 && y < 0) throw new CalcError('Division durch null');
  if (x < 0 && !Number.isInteger(y)) {
    // ungerade Wurzel aus negativer Zahl, z. B. (−8)^(1/3)
    if (isRational(b) && b.d % 2n === 1n) {
      const r = (-x) ** y;
      return approx(b.n % 2n === 0n ? r : -r);
    }
    throw new CalcError('Potenz einer negativen Zahl nicht definiert');
  }
  return approx(x ** y);
}

function factorial(a) {
  if (!isInteger(a) || a.n < 0n) throw new CalcError('x! nur für natürliche Zahlen');
  if (a.n > 1000n) throw new CalcError('Ergebnis zu groß');
  let r = 1n;
  for (let i = 2n; i <= a.n; i++) r *= i;
  return exact(r);
}

function absV(a) {
  return signOf(a) < 0 ? neg(a) : a;
}

const DEG = Math.PI / 180;

/** Winkel in Grad; im Bogenmaß Vielfache von 1° einrasten (sin π = 0). */
function degreesOf(x, angle) {
  if (angle === 'deg') return x;
  const d = x / DEG;
  const r = Math.round(d);
  return Math.abs(d - r) < 1e-9 * Math.max(1, Math.abs(d)) ? r : d;
}
const radians = (x, angle) => (angle === 'deg' ? x * DEG : x);

function sinOf(x, angle) {
  return degreesOf(x, angle) % 180 === 0 ? 0 : Math.sin(radians(x, angle));
}
function cosOf(x, angle) {
  return (degreesOf(x, angle) - 90) % 180 === 0 ? 0 : Math.cos(radians(x, angle));
}
function tanOf(x, angle) {
  const d = degreesOf(x, angle);
  if ((d - 90) % 180 === 0) throw new CalcError('tan ist bei 90° nicht definiert');
  return d % 180 === 0 ? 0 : Math.tan(radians(x, angle));
}
function inverseTrig(f) {
  return (x, angle) => {
    if (f !== Math.atan && Math.abs(x) > 1) throw new CalcError('Nur für Werte von −1 bis 1');
    const r = f(x);
    return angle === 'deg' ? r / DEG : r;
  };
}

function positive(x) {
  if (x <= 0) throw new CalcError('Logarithmus nur für positive Zahlen');
  return x;
}

function logV(a) {
  if (signOf(a) <= 0) throw new CalcError('Logarithmus nur für positive Zahlen');
  if (isRational(a)) {
    // Zehnerpotenzen exakt: log(1000) = 3, log(0,01) = −2
    if (a.d === 1n && /^10*$/.test(String(a.n))) return exact(BigInt(String(a.n).length - 1));
    if (a.n === 1n && /^10*$/.test(String(a.d))) return exact(-BigInt(String(a.d).length - 1));
  }
  return approx(Math.log10(toFloat(a)));
}

const float = (f) => (v, env) => approx(f(toFloat(v), env.angle));
const log10 = (x) => Math.log10(positive(x));

/** Funktionen mit einem Argument: (Wert, { angle }) → Wert. Namen in Ausdrücken klein geschrieben. */
export const FUNCTIONS = {
  sqrt: sqrtV,
  log: logV,
  lg: logV,
  log2: float((x) => Math.log2(positive(x))), // Bit je Symbol: log2(Zustände)
  ln: float((x) => Math.log(positive(x))),
  exp: float(Math.exp),
  abs: absV,
  sin: float(sinOf),
  cos: float(cosOf),
  tan: float(tanOf),
  asin: float(inverseTrig(Math.asin)),
  acos: float(inverseTrig(Math.acos)),
  atan: float(inverseTrig(Math.atan)),
  // Dezibel
  p2db: float((x) => 10 * log10(x)), // Leistungsverhältnis → dB
  db2p: float((x) => 10 ** (x / 10)), // dB → Leistungsverhältnis
  u2db: float((x) => 20 * log10(x)), // Spannungsverhältnis → dB
  db2u: float((x) => 10 ** (x / 20)), // dB → Spannungsverhältnis
  w2dbm: float((x) => 10 * log10(x / 1e-3)), // Leistung in W → dBm
  dbm2w: float((x) => 1e-3 * 10 ** (x / 10)), // dBm → W
  w2dbw: float((x) => 10 * log10(x)), // Leistung in W → dBW
  dbw2w: float((x) => 10 ** (x / 10)), // dBW → W
  dbi2dbd: float((x) => x - 2.15), // Gewinn bezogen auf Isotropstrahler → Dipol
  dbd2dbi: float((x) => x + 2.15),
};

/** Anzeigenamen der Funktionen im Eingabebaum (ohne die öffnende Klammer). */
export const FUNCTION_LABELS = {
  asin: 'sin⁻¹',
  log2: 'log₂',
  acos: 'cos⁻¹',
  atan: 'tan⁻¹',
  abs: 'Abs',
  p2db: 'P→dB',
  db2p: 'dB→P',
  u2db: 'U→dB',
  db2u: 'dB→U',
  w2dbm: 'W→dBm',
  dbm2w: 'dBm→W',
  w2dbw: 'W→dBW',
  dbw2w: 'dBW→W',
  dbi2dbd: 'dBi→dBd',
  dbd2dbi: 'dBd→dBi',
};

/** Kettenbruch: p/q mit q ≤ maxDen, falls |x − p/q| ≤ tol·|x|. */
function rationalize(x, maxDen, tol) {
  if (!Number.isFinite(x) || Math.abs(x) >= 1e15) return null;
  if (Number.isInteger(x)) return [x, 1];
  let [h0, h1, k0, k1] = [0, 1, 1, 0];
  let y = x;
  for (let i = 0; i < 40; i++) {
    const a = Math.floor(y);
    const h2 = a * h1 + h0;
    const k2 = a * k1 + k0;
    if (k2 > maxDen) return null;
    [h0, h1, k0, k1] = [h1, h2, k1, k2];
    if (Math.abs(x - h1 / k1) <= tol * Math.abs(x)) return [h1, k1];
    const rest = y - a;
    if (rest === 0) return null;
    y = 1 / rest;
  }
  return null;
}

/**
 * Gleitkommaergebnis, das (bis auf Rundungsfehler) ein kleiner Bruch oder eine einfache Wurzel ist,
 * exakt machen – wie der Casio: sin 30° = 1/2, cos 45° = √2/2. Exakte Werte bleiben unverändert.
 */
export function refine(v) {
  if (isExact(v)) return v;
  const q = rationalize(v.x, 10000, 4 * Number.EPSILON);
  if (q) return exact(BigInt(q[0]), BigInt(q[1]));
  const sq = rationalize(v.x * v.x, 1000, 16 * Number.EPSILON);
  if (sq && sq[0] > 0 && sq[0] < 1e6) {
    const root = sqrtV(exact(BigInt(sq[0]), BigInt(sq[1])));
    if (isExact(root) && root.r > 1n && root.r <= 10000n) {
      const candidate = v.x < 0 ? neg(root) : root;
      if (Math.abs(toFloat(candidate) - v.x) <= 16 * Number.EPSILON * Math.abs(v.x)) return candidate;
    }
  }
  return v;
}

// =====================================================================================================
// 2. Ausdrücke: Tokenizer, Parser, Auswertung
// =====================================================================================================

const BINARY = {
  '+': { prec: 1, fn: add },
  '-': { prec: 1, fn: sub },
  '∥': { prec: 2, fn: parallel },
  '*': { prec: 3, fn: mul },
  '/': { prec: 3, fn: div },
  '÷': { prec: 3, fn: div },
  '^': { prec: 5, right: true, fn: pow },
};
const PREC_MUL = 3;
const PREC_UNARY = 4;

const OP_ALIASES = { '−': '-', '–': '-', '×': '*', '·': '*', '⋅': '*', ':': '÷', '||': '∥' };
const POSTFIX = { '²': 2n, '³': 3n, '⁻¹': -1n, '!': 'fact' };

const isDigit = (c) => c >= '0' && c <= '9';
const isLetter = (c) => !!c && /[A-Za-zµμ_]/.test(c);

function numberLiteral(intDigits, fracDigits, exp10) {
  const digits = BigInt(intDigits + fracDigits || '0');
  const e = exp10 - fracDigits.length;
  if (Math.abs(e) > 400) return approx(Number(`${intDigits || 0}.${fracDigits || 0}e${exp10}`));
  return e >= 0 ? exact(digits * 10n ** BigInt(e)) : exact(digits, 10n ** BigInt(-e));
}

export function tokenize(input) {
  const tokens = [];
  const s = input;
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (isDigit(c) || ((c === ',' || c === '.') && isDigit(s[i + 1]))) {
      const start = i;
      let intDigits = '';
      let fracDigits = '';
      let exp = 0;
      let hasSep = false;
      let hasExp = false;
      while (isDigit(s[i])) intDigits += s[i++];
      if (s[i] === ',' || s[i] === '.') {
        hasSep = true;
        i++;
        while (isDigit(s[i])) fracDigits += s[i++];
      }
      if ((s[i] === 'e' || s[i] === 'E') && (isDigit(s[i + 1]) || (/[+\-−]/.test(s[i + 1]) && isDigit(s[i + 2])))) {
        hasExp = true;
        i++;
        let sign = 1;
        if (/[+\-−]/.test(s[i])) sign = s[i++] === '+' ? 1 : -1;
        let e = '';
        while (isDigit(s[i])) e += s[i++];
        exp = sign * Number(e);
      }
      const p = s[i];
      if (p in PREFIX_EXP && !isLetter(s[i + 1])) {
        i++;
        // Schreibweise wie auf Bauteilen: 4u7 = 4,7 µ, 2k2 = 2,2 k
        if (!hasSep && !hasExp) while (isDigit(s[i])) fracDigits += s[i++];
        exp += PREFIX_EXP[p];
      }
      tokens.push({ type: 'num', value: numberLiteral(intDigits, fracDigits, exp), src: s.slice(start, i) });
      continue;
    }
    if (isLetter(c)) {
      const start = i;
      while (isLetter(s[i]) || isDigit(s[i])) i++;
      const raw = s.slice(start, i);
      const name = raw.toLowerCase();
      if (name === 'pi') tokens.push({ type: 'const', name: 'π' });
      else if (name === 'ans') tokens.push({ type: 'const', name: 'ans' });
      else if (name === 'e') tokens.push({ type: 'const', name: 'e' });
      else if (name in FUNCTIONS) i = funcToken(tokens, name, s, i);
      else throw syntaxError(`Unbekannt: ${raw}`);
      continue;
    }
    if (c === 'π') {
      tokens.push({ type: 'const', name: 'π' });
      i++;
      continue;
    }
    if (c === '√') {
      i = funcToken(tokens, 'sqrt', s, i + 1);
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
    else throw syntaxError(`Unerwartetes Zeichen „${c}“`);
    i++;
  }
  return tokens;
}

/** Funktion; eine direkt folgende Klammer gehört zur Funktion (wie beim Casio „sin(“). */
function funcToken(tokens, name, s, i) {
  let j = i;
  while (/\s/.test(s[j] ?? '')) j++;
  const paren = s[j] === '(';
  tokens.push({ type: 'func', name, paren });
  return paren ? j + 1 : i;
}

const startsOperand = (t) =>
  t && (t.type === 'num' || t.type === 'const' || t.type === 'func' || t.type === '(' || t.type === 'node' || (t.type === 'op' && t.op === 'neg'));

/**
 * Pratt-Parser über Tokens → AST. Knoten: num, const, neg, bin, pow, fact, fn, sqrt, root, abs, frac,
 * pow10, exp10, paren.
 */
function parseTokens(tokens) {
  if (!tokens.length) throw syntaxError('Kein Ausdruck');
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function closeParen() {
    if (peek()?.type === ')') {
      next();
      return true;
    }
    if (peek()) throw syntaxError('Klammer fehlt');
    return false; // fehlende schließende Klammern am Ende werden ergänzt
  }

  function prefix() {
    const t = next();
    if (!t) throw syntaxError('Ausdruck unvollständig');
    switch (t.type) {
      case 'num':
        return { k: 'num', v: t.value, src: t.src };
      case 'const':
        return { k: 'const', name: t.name };
      case 'node':
        return t.ast;
      case 'exp10':
        return { k: 'exp10', a: null, b: t.exp };
      case 'func': {
        let a;
        if (t.paren) {
          a = expr(0);
          closeParen();
        } else {
          a = expr(PREC_UNARY);
        }
        return t.name === 'sqrt' ? { k: 'sqrt', a } : { k: 'fn', name: t.name, a };
      }
      case '(': {
        const a = expr(0);
        return { k: 'paren', a, closed: closeParen() };
      }
      case 'op':
        if (t.op === '-' || t.op === 'neg') return { k: 'neg', a: expr(PREC_UNARY), style: t.op };
        if (t.op === '+') return expr(PREC_UNARY);
        break;
    }
    throw syntaxError('Operand fehlt');
  }

  function expr(minPrec) {
    let left = prefix();
    for (;;) {
      const t = peek();
      if (!t) break;
      if (t.type === 'postfix') {
        next();
        left = POSTFIX[t.op] === 'fact' ? { k: 'fact', a: left } : { k: 'pow', a: left, b: { k: 'num', v: exact(POSTFIX[t.op]), src: String(POSTFIX[t.op]) } };
      } else if (t.type === 'pow') {
        next();
        left = { k: 'pow', a: left, b: t.exp };
      } else if (t.type === 'exp10') {
        next();
        left = { k: 'exp10', a: left, b: t.exp };
      } else if (t.type === 'op' && t.op !== 'neg') {
        const op = BINARY[t.op];
        if (op.prec < minPrec) break;
        next();
        const right = expr(op.right ? op.prec : op.prec + 1);
        left = t.op === '^' ? { k: 'pow', a: left, b: right } : { k: 'bin', op: t.op, a: left, b: right };
      } else if (startsOperand(t) && t.type !== 'num' && PREC_MUL >= minPrec) {
        left = { k: 'bin', op: '*', implicit: true, a: left, b: expr(PREC_MUL + 1) }; // 2π, 3(1+2), 2√2
      } else if (t.type === 'num') {
        throw syntaxError('Operator fehlt');
      } else {
        break;
      }
    }
    return left;
  }

  const ast = expr(0);
  if (pos < tokens.length) throw syntaxError(tokens[pos].type === ')' ? 'Klammer zu viel' : 'Ausdruck unklar');
  return ast;
}

/** Text → AST. */
export function parse(input) {
  return parseTokens(tokenize(input));
}

function ev(node, env) {
  switch (node.k) {
    case 'num':
      return node.v;
    case 'const':
      return node.name === 'π' ? PI : node.name === 'e' ? E : env.ans;
    case 'neg':
      return neg(ev(node.a, env));
    case 'paren':
      return ev(node.a, env);
    case 'bin':
      return BINARY[node.op].fn(ev(node.a, env), ev(node.b, env));
    case 'frac':
      return div(ev(node.a, env), ev(node.b, env));
    case 'pow':
      return pow(ev(node.a, env), ev(node.b, env));
    case 'pow10':
      return pow(TEN, ev(node.b, env));
    case 'exp10':
      return mul(node.a ? ev(node.a, env) : ONE, pow(TEN, ev(node.b, env)));
    case 'fact':
      return factorial(ev(node.a, env));
    case 'fn':
      return FUNCTIONS[node.name](ev(node.a, env), env);
    case 'sqrt':
      return sqrtV(ev(node.a, env));
    case 'root':
      return rootV(ev(node.n, env), ev(node.a, env));
    case 'abs':
      return absV(ev(node.a, env));
  }
  throw syntaxError('Ausdruck unklar');
}

function finish(v) {
  const x = toFloat(v);
  if (Number.isNaN(x)) throw new CalcError('Ergebnis nicht definiert');
  if (!(Math.abs(x) < 1e100)) throw new CalcError('Ergebnis zu groß'); // Grenze wie beim Casio
  return v;
}

function environment({ ans = 0, angle = 'deg' } = {}) {
  return { ans: toValue(ans), angle };
}

/** Wertet einen Text aus und liefert den (womöglich exakten) Wert. */
export function evaluateValue(input, options) {
  return finish(ev(parse(input), environment(options)));
}

/** Wertet einen Text aus. ans = letztes Ergebnis, angle = 'deg' | 'rad'. Wirft CalcError mit deutscher Meldung. */
export function evaluate(input, options) {
  return toFloat(evaluateValue(input, options));
}

// =====================================================================================================
// 3. Eingabebaum
// =====================================================================================================

/** Anzahl der Kästchen je Baustein. */
const SLOTS = { frac: 2, sqrt: 1, root: 2, pow: 1, pow10: 1, exp10: 1, abs: 1 };
/** Zeichen, die im Baum als eigene Tokens gelten (nicht mit Nachbarn zu einer Zahl verschmelzen). */
const CHAR_TOKENS = {
  π: { type: 'const', name: 'π' },
  e: { type: 'const', name: 'e' },
  Ans: { type: 'const', name: 'ans' },
  neg: { type: 'op', op: 'neg' },
};
export const isStruct = (item) => typeof item === 'object' && item.t !== 'fn';
export const isFn = (item) => typeof item === 'object' && item.t === 'fn';

export function struct(t, slots, extra) {
  return { t, s: slots ?? Array.from({ length: SLOTS[t] }, () => []), ...extra };
}

function rowTokens(row) {
  const tokens = [];
  let buf = '';
  const flush = () => {
    if (buf) tokens.push(...tokenize(buf));
    buf = '';
  };
  for (const item of row) {
    if (typeof item === 'string') {
      if (item in CHAR_TOKENS) {
        flush();
        tokens.push(CHAR_TOKENS[item]);
      } else {
        buf += item;
      }
      continue;
    }
    flush();
    const [a, b] = item.s ?? [];
    switch (item.t) {
      case 'fn':
        tokens.push({ type: 'func', name: item.name, paren: true });
        break;
      case 'frac':
        tokens.push({ type: 'node', ast: { k: 'frac', a: rowAst(a), b: rowAst(b) } });
        break;
      case 'sqrt':
        tokens.push({ type: 'node', ast: { k: 'sqrt', a: rowAst(a) } });
        break;
      case 'root':
        tokens.push({ type: 'node', ast: { k: 'root', n: rowAst(a), a: rowAst(b) } });
        break;
      case 'abs':
        tokens.push({ type: 'node', ast: { k: 'abs', a: rowAst(a) } });
        break;
      case 'pow10':
        tokens.push({ type: 'node', ast: { k: 'pow10', b: rowAst(a) } });
        break;
      case 'pow':
        tokens.push({ type: 'pow', exp: rowAst(a) });
        break;
      case 'exp10':
        tokens.push({ type: 'exp10', exp: rowAst(a) });
        break;
    }
  }
  flush();
  return tokens;
}

function rowAst(row) {
  if (!row.length) throw syntaxError('Leeres Kästchen');
  return parseTokens(rowTokens(row));
}

/** Wertet einen Eingabebaum aus. */
export function evaluateRow(row, options) {
  if (!row.length) throw syntaxError('Kein Ausdruck');
  return finish(ev(rowAst(row), environment(options)));
}

// ---- Text → Baum ----

const strip = (ast) => (ast.k === 'paren' ? ast.a : ast);
const OP_CHAR = { '+': '+', '-': '−', '*': '×', '÷': '÷', '∥': '∥' };

function literalChars(src) {
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if ((c === 'e' || c === 'E') && i > 0) {
      out.push(struct('exp10', [literalChars(src.slice(i + 1).replace(/^\+/, '')).map((x) => (x === '-' ? '−' : x))]));
      break;
    }
    out.push(c === '.' ? ',' : c === 'u' || c === 'μ' ? 'µ' : c);
  }
  return out;
}

function astRow(ast) {
  switch (ast.k) {
    case 'num':
      return ast.src.startsWith('-') ? ['−', ...literalChars(ast.src.slice(1))] : literalChars(ast.src);
    case 'const':
      return [ast.name === 'ans' ? 'Ans' : ast.name];
    case 'neg':
      return [ast.style === 'neg' ? 'neg' : '−', ...astRow(ast.a)];
    case 'paren':
      return ['(', ...astRow(ast.a), ...(ast.closed ? [')'] : [])];
    case 'bin':
      if (ast.op === '/') return [struct('frac', [astRow(strip(ast.a)), astRow(strip(ast.b))])];
      return [...astRow(ast.a), ...(ast.implicit ? [] : [OP_CHAR[ast.op]]), ...astRow(ast.b)];
    case 'frac':
      return [struct('frac', [astRow(ast.a), astRow(ast.b)])];
    case 'pow':
      return [...astRow(ast.a), struct('pow', [astRow(strip(ast.b))])];
    case 'pow10':
      return [struct('pow10', [astRow(ast.b)])];
    case 'exp10':
      return [...(ast.a ? astRow(ast.a) : []), struct('exp10', [astRow(ast.b)])];
    case 'fact':
      return [...astRow(ast.a), '!'];
    case 'fn':
      return [{ t: 'fn', name: ast.name }, ...astRow(strip(ast.a)), ')'];
    case 'sqrt':
      return [struct('sqrt', [astRow(strip(ast.a))])];
    case 'root':
      return [struct('root', [astRow(ast.n), astRow(ast.a)])];
    case 'abs':
      return [struct('abs', [astRow(ast.a)])];
  }
  return [];
}

/** Zeichenweise Übernahme, wenn der Text (noch) kein gültiger Ausdruck ist. */
function charsRow(text) {
  const map = { '*': '×', '·': '×', '/': '÷', ':': '÷', '-': '−', '.': ',', u: 'µ', μ: 'µ' };
  const out = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (/\s/.test(c)) continue;
    if (text.startsWith('||', i)) {
      out.push('∥');
      i++;
    } else {
      out.push(map[c] ?? c);
    }
  }
  return out;
}

/** Text (Syntax der Lösungswege) → Eingabebaum. Ungültiger Text wird zeichenweise übernommen. */
export function textToRow(text) {
  try {
    return astRow(parse(text));
  } catch (err) {
    if (err instanceof CalcError) return charsRow(text);
    throw err;
  }
}

// ---- Baum → Text (für Verlauf, Kopieren, Screenreader) ----

const TEXT_CHAR = { '×': '*', '÷': ':', '−': '-', neg: '-', Ans: 'Ans', π: 'pi' };

function wrapText(row) {
  const t = rowToText(row);
  return /^[\d,]+[pnµmkMGT]?$|^[a-zA-Zπ]+$/.test(t) ? t : `(${t})`;
}

export function rowToText(row) {
  let out = '';
  for (const item of row) {
    if (typeof item === 'string') {
      const t = TEXT_CHAR[item] ?? item;
      // Konstanten nicht mit Nachbarn verschmelzen (2·e statt 2e, pi·e statt pie)
      out += item in CHAR_TOKENS && item !== 'neg' && /[a-z\d]$/i.test(out) ? `*${t}` : t;
      continue;
    }
    const [a, b] = item.s ?? [];
    switch (item.t) {
      case 'fn':
        out += `${item.name}(`;
        break;
      case 'frac':
        out += `(${wrapText(a)}/${wrapText(b)})`;
        break;
      case 'sqrt':
        out += `sqrt(${rowToText(a)})`;
        break;
      case 'root':
        out += `${wrapText(b)}^(1/${wrapText(a)})`;
        break;
      case 'abs':
        out += `abs(${rowToText(a)})`;
        break;
      case 'pow':
        out += `^${wrapText(a)}`;
        break;
      case 'pow10':
        out += `10^${wrapText(a)}`;
        break;
      case 'exp10':
        out += `*10^${wrapText(a)}`;
        break;
    }
  }
  return out;
}

/**
 * Enthält die Eingabe eine Dezimalzahl (Komma), ein SI-Präfix an einer Zahl oder ×10ˣ?
 * Dann zeigt der Rechner das Ergebnis zuerst dezimal (Messwerte), sonst exakt (Bruch, Wurzel).
 * ansDecimal: ob Ans aus einer solchen Rechnung stammt.
 */
export function hasDecimalInput(row, { ansDecimal = false } = {}) {
  return row.some((item, i) => {
    if (typeof item === 'string') {
      if (item === ',') return true;
      if (item === 'Ans') return ansDecimal;
      return PREFIX_CHARS.has(item) && typeof row[i - 1] === 'string' && /^[\d,]$/.test(row[i - 1]);
    }
    if (item.t === 'exp10') return true;
    return (item.s ?? []).some((slot) => hasDecimalInput(slot, { ansDecimal }));
  });
}

export const cloneRow = (row) => JSON.parse(JSON.stringify(row));

/** Zeile an einem Pfad [[Elementindex, Kästchenindex], …]. */
export function rowAt(root, path) {
  let row = root;
  for (const [i, s] of path) row = row[i].s[s];
  return row;
}

const PREFIX_CHARS = new Set(['p', 'n', 'µ', 'm', 'k', 'M', 'G', 'T']);
const OPERAND_CHARS = /^[\d,π]$|^e$|^Ans$|^!$/;
const isOperandItem = (item) => (typeof item === 'string' ? OPERAND_CHARS.test(item) || PREFIX_CHARS.has(item) : isStruct(item));

/**
 * Editor: Eingabebaum mit Cursor. Der Cursor steht in der Zeile rowAt(root, path) vor dem Element idx.
 * Alle Methoden ändern den Zustand direkt.
 */
export class Editor {
  constructor(row = []) {
    this.load(row);
  }

  load(row) {
    this.root = cloneRow(row);
    this.path = [];
    this.idx = this.root.length;
  }

  clear() {
    this.load([]);
  }

  get row() {
    return rowAt(this.root, this.path);
  }

  isEmpty() {
    return this.root.length === 0;
  }

  setCursor(path, idx) {
    this.path = path;
    this.idx = Math.max(0, Math.min(idx, this.row.length));
  }

  home() {
    this.setCursor([], 0);
  }

  end() {
    this.setCursor([], this.root.length);
  }

  /** Zeichen oder Funktion einfügen ('7', ',', '+', 'π', { t: 'fn', name: 'sin' } …). */
  insert(item) {
    this.row.splice(this.idx, 0, item);
    this.idx++;
  }

  /** Mehrere Elemente einfügen (z. B. eine übernommene Zeile); Cursor dahinter. */
  insertRow(items) {
    this.row.splice(this.idx, 0, ...cloneRow(items));
    this.idx += items.length;
  }

  /** Baustein einfügen; Cursor ins Kästchen slot oder (slot = null) hinter den Baustein. */
  insertStruct(node, slot = 0) {
    this.row.splice(this.idx, 0, node);
    if (slot === null) {
      this.idx++;
    } else {
      this.path = [...this.path, [this.idx, slot]];
      this.idx = 0;
    }
  }

  /** Bruch: Eine Zahl links vom Cursor wird zum Zähler (wie beim Casio), sonst leerer Bruch. */
  fraction() {
    const row = this.row;
    const start = this.operandStart();
    const num = row.splice(start, this.idx - start);
    this.idx = start;
    this.insertStruct(struct('frac', [num, []]), num.length ? 1 : 0);
  }

  operandStart() {
    const row = this.row;
    let i = this.idx;
    if (row[i - 1] === ')') {
      let depth = 0;
      for (let j = i - 1; j >= 0; j--) {
        if (row[j] === ')') depth++;
        else if (row[j] === '(' || isFn(row[j])) depth--;
        if (depth === 0) return j;
      }
      return i;
    }
    while (i > 0 && isOperandItem(row[i - 1])) i--;
    return i;
  }

  /** Potenz an das Vorangehende hängen; exp = feste Hochzahl (x², x³, x⁻¹) oder null (Kästchen). */
  power(exp = null) {
    if (exp) this.insertStruct(struct('pow', [exp], { fixed: true }), null);
    else this.insertStruct(struct('pow'));
  }

  right() {
    const row = this.row;
    if (this.idx < row.length) {
      if (isStruct(row[this.idx])) {
        this.path = [...this.path, [this.idx, 0]];
        this.idx = 0;
      } else {
        this.idx++;
      }
      return;
    }
    if (!this.path.length) {
      this.idx = 0; // am Ende: zum Anfang springen (wie beim Casio)
      return;
    }
    const [i, s] = this.path.at(-1);
    const parent = this.path.slice(0, -1);
    const node = rowAt(this.root, parent)[i];
    if (s + 1 < node.s.length) this.setCursor([...parent, [i, s + 1]], 0);
    else this.setCursor(parent, i + 1);
  }

  left() {
    const row = this.row;
    if (this.idx > 0) {
      const item = row[this.idx - 1];
      if (isStruct(item)) {
        this.path = [...this.path, [this.idx - 1, item.s.length - 1]];
        this.idx = item.s.at(-1).length;
      } else {
        this.idx--;
      }
      return;
    }
    if (!this.path.length) {
      this.idx = row.length;
      return;
    }
    const [i, s] = this.path.at(-1);
    const parent = this.path.slice(0, -1);
    if (s > 0) {
      const prev = rowAt(this.root, parent)[i].s[s - 1];
      this.setCursor([...parent, [i, s - 1]], prev.length);
    } else {
      this.setCursor(parent, i);
    }
  }

  /** ▲ (dir = −1) / ▼ (dir = 1) zwischen Zähler und Nenner. false, wenn es nichts zu wechseln gibt. */
  vertical(dir) {
    for (let j = this.path.length - 1; j >= 0; j--) {
      const [i, s] = this.path[j];
      const node = rowAt(this.root, this.path.slice(0, j))[i];
      const target = s + dir;
      if (node.t === 'frac' && target >= 0 && target < 2) {
        const path = [...this.path.slice(0, j), [i, target]];
        const len = rowAt(this.root, path).length;
        this.setCursor(path, j === this.path.length - 1 ? Math.min(this.idx, len) : len);
        return true;
      }
    }
    return false;
  }

  /** DEL: löscht links vom Cursor. Bausteine: leer → weg, sonst hinein; feste Hochzahlen (x²) ganz weg. */
  backspace() {
    const row = this.row;
    if (this.idx > 0) {
      const item = row[this.idx - 1];
      if (isStruct(item) && !item.fixed && item.s.some((r) => r.length)) {
        this.path = [...this.path, [this.idx - 1, item.s.length - 1]];
        this.idx = item.s.at(-1).length;
      } else {
        row.splice(this.idx - 1, 1);
        this.idx--;
      }
      return;
    }
    if (!this.path.length) return;
    const [i, s] = this.path.at(-1);
    const parent = this.path.slice(0, -1);
    const prow = rowAt(this.root, parent);
    const node = prow[i];
    if (node.s.every((r) => !r.length)) {
      prow.splice(i, 1); // leerer Baustein: weg
      this.setCursor(parent, i);
      return;
    }
    if (s > 0) {
      this.setCursor([...parent, [i, s - 1]], node.s[s - 1].length); // ins vorige Kästchen
      return;
    }
    // Am Anfang des ersten Kästchens: Baustein auflösen, Inhalt bleibt stehen
    const glue = node.t === 'frac' && node.s[0].length && node.s[1].length ? ['÷'] : [];
    const flat = node.s.length === 2 ? [...node.s[0], ...glue, ...node.s[1]] : node.s[0];
    prow.splice(i, 1, ...flat);
    this.setCursor(parent, i);
  }

  /** Entf: löscht rechts vom Cursor. */
  deleteForward() {
    const row = this.row;
    if (this.idx >= row.length) return;
    const item = row[this.idx];
    if (isStruct(item) && !item.fixed && item.s.some((r) => r.length)) {
      this.path = [...this.path, [this.idx, 0]];
      this.idx = 0;
    } else {
      row.splice(this.idx, 1);
    }
  }

  /** Buchstaben links vom Cursor (für Tastatureingabe wie „sin(“). */
  lettersBefore() {
    const row = this.row;
    let i = this.idx;
    while (i > 0 && typeof row[i - 1] === 'string' && /^[a-zµ]$/i.test(row[i - 1])) i--;
    return { start: i, word: row.slice(i, this.idx).join('') };
  }

  /** Ersetzt die Buchstaben ab start bis zum Cursor. */
  replaceLetters(start) {
    this.row.splice(start, this.idx - start);
    this.idx = start;
  }

  toText() {
    return rowToText(this.root);
  }
}

// =====================================================================================================
// Ausgabe
// =====================================================================================================

const SUPERSCRIPT = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

function trimZeros(text) {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

function german(text) {
  return text.replace('.', ',');
}

const superscript = (n) => String(n).replace(/./g, (ch) => SUPERSCRIPT[ch]);

/** Wissenschaftliche Schreibweise, z. B. „4,7 · 10⁻⁴“. */
export function formatScientific(x, digits = 6) {
  if (x === 0) return '0';
  const [m, e] = x.toExponential(digits - 1).split('e');
  return `${german(trimZeros(m))} · 10${superscript(Number(e))}`;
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

const groupThousands = (text) => {
  const [int, frac] = text.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f'); // schmales geschütztes Leerzeichen
  return frac ? `${grouped},${frac}` : grouped;
};

/** Dezimalanzeige als Teile: Mantisse (mit Dezimalkomma) und Zehnerexponent oder null (wissenschaftlich unter small). */
export function decimalParts(x, small = 1e-6) {
  const abs = Math.abs(x);
  if (x !== 0 && (abs >= 1e12 || abs < small)) {
    const [m, e] = x.toExponential(9).split('e');
    return { mant: german(trimZeros(m)), exp: Number(e) };
  }
  const text = trimZeros(Number(x.toPrecision(10)).toFixed(Math.max(0, 9 - Math.floor(Math.log10(abs || 1)))));
  return { mant: groupThousands(text), exp: null };
}

/** Hauptanzeige: bis zu 10 gültige Stellen, sehr große/kleine Zahlen wissenschaftlich. */
export function formatNumber(x) {
  const { mant, exp } = decimalParts(x);
  return exp === null ? mant : `${mant} · 10${superscript(exp)}`;
}

export function formatResult(x) {
  return { main: formatNumber(x), si: formatSI(x), sci: formatScientific(x) };
}

/**
 * Technik-Notation (ENG): Exponent ein Vielfaches von 3. shift verschiebt den Exponenten in
 * Dreierschritten (ENG: −1, ←ENG: +1). Liefert Mantisse, Exponent und SI-Präfix (oder null).
 */
export function engParts(x, shift = 0) {
  let exp = x === 0 ? 0 : Math.floor(Math.log10(Math.abs(x)) / 3) * 3;
  if (x !== 0 && Math.abs(Number((x / 10 ** exp).toPrecision(10))) >= 1000) exp += 3;
  exp += 3 * shift;
  const mant = Number((x / 10 ** exp).toPrecision(10));
  const text = Math.abs(mant) >= 1e-6 || mant === 0 ? trimZeros(mant.toFixed(Math.max(0, 9 - Math.floor(Math.log10(Math.abs(mant) || 1))))) : String(mant);
  return { mant: groupThousands(text), exp, prefix: exp in EXP_PREFIX ? EXP_PREFIX[exp] : null };
}

/** Grenze für sinnvolle ENG-Verschiebungen (Mantisse nicht absurd groß/klein). */
export function engShiftAllowed(x, shift) {
  if (x === 0) return Math.abs(shift) <= 4;
  const { exp } = engParts(x, 0);
  const m = Math.abs(x) / 10 ** (exp + 3 * shift);
  return m < 1e10 && m >= 1e-6;
}

const digitCount = (n) => babs(n).toString().length;

/**
 * Exakte Anzeigeform wie beim Casio, falls das Ergebnis ein Bruch oder eine einfache Wurzel ist,
 * höchstens 10 Ziffern braucht und der Nenner kleiner als eine Million ist: { neg, coef, rad, den } (als Strings; rad/den '1', wenn nicht vorhanden).
 * Ganze Zahlen und nicht exakte Werte → null (Dezimalanzeige).
 */
export function exactForm(v) {
  if (!isExact(v) || (v.d === 1n && v.r === 1n)) return null;
  const digits = digitCount(v.n) + digitCount(v.d) + (v.r === 1n ? 0 : digitCount(v.r));
  if (digits > 10 || v.d >= 1000000n) return null; // nur kleine Nenner, sonst Dezimalzahl
  return { neg: v.n < 0n, coef: babs(v.n).toString(), rad: v.r.toString(), den: v.d.toString() };
}

/** Wert speichern (JSON) und wiederherstellen. */
export function serializeValue(v) {
  return isExact(v) ? { n: String(v.n), d: String(v.d), r: String(v.r) } : { x: v.x };
}
export function deserializeValue(o) {
  if (o && typeof o.n === 'string') return exact(BigInt(o.n), BigInt(o.d), BigInt(o.r));
  return toValue(typeof o?.x === 'number' ? o.x : 0);
}
