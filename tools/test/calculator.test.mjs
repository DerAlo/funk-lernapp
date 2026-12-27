import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CalcError,
  Editor,
  decimalParts,
  engParts,
  evaluate,
  evaluateRow,
  evaluateValue,
  exactForm,
  formatNumber,
  formatSI,
  formatScientific,
  hasDecimalInput,
  refine,
  rowToText,
  struct,
  textToRow,
  toFloat,
} from '../../docs/js/calculator.js';

const close = (actual, expected, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= eps * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);

test('Grundrechenarten und Vorrang', () => {
  assert.equal(evaluate('1+2*3'), 7);
  assert.equal(evaluate('(1+2)*3'), 9);
  assert.equal(evaluate('10−4−3'), 3);
  assert.equal(evaluate('12÷4×3'), 9);
  assert.equal(evaluate('2^3^2'), 512);
  assert.equal(evaluate('-2^2'), -4);
  assert.equal(evaluate('2^-1'), 0.5);
  assert.equal(evaluate('2·-3'), -6);
  assert.equal(evaluate('((2+3)'), 5, 'fehlende Klammer am Ende wird ergänzt');
});

test('Dezimalkomma, Dezimalpunkt und Exponent', () => {
  assert.equal(evaluate('1,5+0.5'), 2);
  assert.equal(evaluate(',5*2'), 1);
  close(evaluate('1e-3'), 0.001);
  close(evaluate('2,5E3'), 2500);
});

test('SI-Präfixe an Zahlen', () => {
  close(evaluate('2,2k'), 2200);
  close(evaluate('100n'), 100e-9);
  close(evaluate('47µ'), 47e-6);
  close(evaluate('47u'), 47e-6);
  close(evaluate('4u7'), 4.7e-6);
  close(evaluate('2k2'), 2200);
  close(evaluate('3p'), 3e-12);
  close(evaluate('5M'), 5e6);
  close(evaluate('1,2G'), 1.2e9);
  close(evaluate('90m*100'), 9);
});

test('Funktionen, Konstanten, Postfix', () => {
  close(evaluate('√16'), 4);
  close(evaluate('sqrt(2)^2'), 2);
  close(evaluate('3²'), 9);
  close(evaluate('4⁻¹'), 0.25);
  close(evaluate('2π'), 2 * Math.PI);
  close(evaluate('2pi'), 2 * Math.PI);
  close(evaluate('3(1+2)'), 9);
  close(evaluate('log(1000)'), 3);
  close(evaluate('ln(exp(2))'), 2);
  close(evaluate('10^(2)'), 100);
  close(evaluate('sin(30)'), 0.5);
  assert.equal(evaluate('sin(180)'), 0);
  assert.equal(evaluate('cos(90)'), 0);
  close(evaluate('tan(45)'), 1);
  close(evaluate('asin(0,5)'), 30);
  close(evaluate('ans*2', { ans: 21 }), 42);
  close(evaluate('2√2'), 2 * Math.SQRT2);
});

test('Parallelschaltung', () => {
  close(evaluate('100∥100'), 50);
  close(evaluate('1k || 1k'), 500);
  close(evaluate('100∥100∥100'), 100 / 3);
  close(evaluate('50 + 100∥100'), 100); // bindet stärker als +
  close(evaluate('200∥2*100'), 100); // bindet schwächer als ×
  close(evaluate('50∥200'), 40);
});

test('Dezibel-Funktionen', () => {
  close(evaluate('p2db(100)'), 20);
  close(evaluate('u2db(100)'), 40);
  close(evaluate('db2p(3)'), 1.9952623149688795);
  close(evaluate('db2u(6)'), 1.9952623149688795);
  close(evaluate('w2dbm(1)'), 30);
  close(evaluate('dbm2w(30)'), 1);
  close(evaluate('dbm2w(0)'), 1e-3);
  close(evaluate('w2dbw(100)'), 20);
  close(evaluate('dbw2w(10)'), 10);
  close(evaluate('dbi2dbd(5)'), 2.85);
  close(evaluate('dbd2dbi(0)'), 2.15);
});

test('Fehler mit verständlicher Meldung', () => {
  const fails = (expr, re) => assert.throws(() => evaluate(expr), (e) => e instanceof CalcError && re.test(e.message));
  fails('1/0', /Division durch null/);
  fails('log(0)', /positive/);
  fails('√-1', /Wurzel/);
  fails('tan(90)', /nicht definiert/);
  fails('2 3', /Operator fehlt/);
  fails('1+', /unvollständig/);
  fails('2)', /Klammer zu viel/);
  fails('foo(2)', /Unbekannt/);
  fails('2$', /Unerwartetes Zeichen/);
  fails('', /Kein Ausdruck/);
  fails('100∥-100', /Summe ist null/);
});

test('Anzeige: Hauptzahl, SI-Präfix, wissenschaftlich', () => {
  assert.equal(formatNumber(20.7), '20,7');
  assert.equal(formatNumber(0.1 + 0.2), '0,3');
  assert.equal(formatNumber(1234567), '1 234 567');
  assert.equal(formatNumber(-0.00047), '-0,00047');
  assert.equal(formatNumber(2e-9), '2 · 10⁻⁹');
  assert.equal(formatSI(0.00047), '470 µ');
  assert.equal(formatSI(2200), '2,2 k');
  assert.equal(formatSI(9), '9');
  assert.equal(formatSI(999.99), '1 k');
  assert.equal(formatSI(1.5e-11), '15 p');
  assert.equal(formatSI(-3.3e6), '-3,3 M');
  assert.equal(formatScientific(0.00047), '4,7 · 10⁻⁴');
  assert.equal(formatScientific(12345678), '1,23457 · 10⁷');
});

// ---- Exakte Rechnung wie beim Casio (MATH-Modus) ----

/** Anzeigeform als kurzer Text: „1/2“, „2√3“, „√2/2“, „−5/3“; null = Dezimalanzeige. */
function shown(input, options) {
  const ef = exactForm(refine(evaluateValue(input, options)));
  if (!ef) return null;
  const top = `${ef.coef !== '1' || ef.rad === '1' ? ef.coef : ''}${ef.rad !== '1' ? `√${ef.rad}` : ''}`;
  return `${ef.neg ? '−' : ''}${top}${ef.den !== '1' ? `/${ef.den}` : ''}`;
}
const NNBSP = ' '; // Tausendertrenner

test('Brüche bleiben exakt und werden gekürzt', () => {
  assert.equal(shown('1/3+1/6'), '1/2');
  assert.equal(shown('2/4'), '1/2');
  assert.equal(shown('1/3-1'), '−2/3');
  assert.equal(shown('(2/3)^2'), '4/9');
  assert.equal(shown('2^-2'), '1/4');
  assert.equal(shown('0,1+0,2'), '3/10');
  assert.equal(shown('2,2k||4,7k'), '103400/69');
  assert.equal(shown('1/3*3'), null, 'ganze Zahl → Dezimalanzeige');
  assert.equal(evaluate('1/3*3'), 1);
  assert.equal(shown('4,7µ'), null, 'großer Nenner → Dezimalanzeige');
  assert.equal(shown('1/7+1/123457'), null, 'zu viele Ziffern → Dezimalanzeige');
});

test('Wurzeln: einfache Wurzelformen', () => {
  assert.equal(shown('sqrt(12)'), '2√3');
  assert.equal(shown('sqrt(1/2)'), '√2/2');
  assert.equal(shown('sqrt(2)*sqrt(6)'), '2√3');
  assert.equal(shown('1/sqrt(3)'), '√3/3');
  assert.equal(shown('sqrt(2)^2'), null);
  assert.equal(evaluate('sqrt(2)^2'), 2);
  assert.equal(evaluate('sqrt(8)/sqrt(2)'), 2);
  assert.equal(shown('sqrt(9/4)'), '3/2');
});

test('Gleitkommaergebnisse werden zu kleinen Brüchen/Wurzeln (wie sin 30° = 1/2)', () => {
  assert.equal(shown('sin(30)'), '1/2');
  assert.equal(shown('cos(45)'), '√2/2');
  assert.equal(shown('sin(60)'), '√3/2');
  assert.equal(shown('log(2)'), null);
  assert.equal(shown('pi'), null);
  assert.equal(evaluate('log(100)'), 2);
  assert.equal(evaluate('log(0,001)'), -3);
});

test('Winkelmaß DEG/RAD', () => {
  close(evaluate('sin(pi/6)', { angle: 'rad' }), 0.5);
  assert.equal(evaluate('sin(pi)', { angle: 'rad' }), 0);
  close(evaluate('asin(1)', { angle: 'rad' }), Math.PI / 2);
  close(evaluate('asin(1)'), 90);
});

test('Potenzen, Wurzeln, Fakultät, Konstanten', () => {
  assert.equal(evaluate('(−8)^(1/3)'), -2);
  assert.equal(evaluate('4^(1/2)'), 2);
  assert.equal(evaluate('5!'), 120);
  assert.equal(evaluate('-5^2'), -25, 'Vorzeichen bindet schwächer als die Potenz (Casio)');
  assert.equal(evaluate('2e3'), 2000);
  close(evaluate('e'), Math.E);
  close(evaluate('2e'), 2 * Math.E);
});

test('Ans rechnet exakt weiter', () => {
  const ans = evaluateValue('1/3');
  assert.equal(exactForm(evaluateValue('Ans+1/6', { ans })).den, '2');
  assert.equal(evaluate('ans*3', { ans }), 1);
  assert.equal(evaluate('Ans', { ans: 2.5 }), 2.5, 'Ans als Zahl (alter Verlauf)');
});

test('Fehlerarten: Math ERROR und Syntax ERROR', () => {
  const kind = (expr) => {
    try {
      evaluate(expr);
    } catch (err) {
      assert.ok(err instanceof CalcError);
      return err.kind;
    }
    return 'ok';
  };
  assert.equal(kind('1/0'), 'math');
  assert.equal(kind('1/(2-2)'), 'math');
  assert.equal(kind('0^-1'), 'math');
  assert.equal(kind('sqrt(-4)'), 'math');
  assert.equal(kind('ln(-1)'), 'math');
  assert.equal(kind('(-8)^(1/2)'), 'math');
  assert.equal(kind('asin(2)'), 'math');
  assert.equal(kind('10^400'), 'math');
  assert.equal(kind('1+*2'), 'syntax');
  assert.equal(kind('2 3'), 'syntax');
  assert.equal(kind('foo'), 'syntax');
  assert.equal(kind('(1+2))'), 'syntax');
});

// ---- Anzeige: Dezimal, ENG mit SI-Präfix ----

test('ENG: Technik-Notation mit SI-Präfix, Verschieben in Dreierschritten', () => {
  assert.deepEqual(engParts(4.7e-6), { mant: '4,7', exp: -6, prefix: 'µ' });
  assert.deepEqual(engParts(0.00047), { mant: '470', exp: -6, prefix: 'µ' });
  assert.deepEqual(engParts(2200), { mant: '2,2', exp: 3, prefix: 'k' });
  assert.deepEqual(engParts(999.99999999999), { mant: '1', exp: 3, prefix: 'k' });
  assert.deepEqual(engParts(4.7e-6, -1), { mant: `4${NNBSP}700`, exp: -9, prefix: 'n' });
  assert.deepEqual(engParts(4.7e-6, 1), { mant: '0,0047', exp: -3, prefix: 'm' });
  assert.equal(engParts(1.5e20).prefix, null);
  assert.deepEqual(engParts(-3.3e6), { mant: '-3,3', exp: 6, prefix: 'M' });
});

test('Dezimalanzeige: Komma, wissenschaftlich unter einer Grenze', () => {
  assert.deepEqual(decimalParts(0.5), { mant: '0,5', exp: null });
  assert.deepEqual(decimalParts(1498.550724637681), { mant: `1${NNBSP}498,550725`, exp: null });
  assert.deepEqual(decimalParts(4.7e-6, 1e-3), { mant: '4,7', exp: -6 });
  assert.deepEqual(decimalParts(3e12), { mant: '3', exp: 12 });
});

// ---- Textsyntax der Lösungswege → Eingabebaum ----

test('Text wird in den Eingabebaum übernommen (Bruch, Wurzel, Potenz, Funktion)', () => {
  assert.deepEqual(textToRow('1/3'), [struct('frac', [['1'], ['3']])]);
  assert.deepEqual(textToRow('sqrt(2)^2'), [struct('sqrt', [['2']]), struct('pow', [['2']])]);
  assert.deepEqual(textToRow('2,2k || 4,7k'), ['2', ',', '2', 'k', '∥', '4', ',', '7', 'k']);
  assert.deepEqual(textToRow('10*log(100/1)'), ['1', '0', '×', { t: 'fn', name: 'log' }, struct('frac', [['1', '0', '0'], ['1']]), ')']);
  assert.deepEqual(textToRow('(10-0,6)/(11*2m/200)'), [
    struct('frac', [['1', '0', '−', '0', ',', '6'], [struct('frac', [['1', '1', '×', '2', 'm'], ['2', '0', '0']])]]),
  ]);
  assert.deepEqual(textToRow('2^-1'), ['2', struct('pow', [['−', '1']])]);
  assert.deepEqual(textToRow('4u7'), ['4', 'µ', '7']);
  assert.deepEqual(textToRow('1e-3'), ['1', struct('exp10', [['−', '3']])]);
  assert.deepEqual(textToRow('pi*2'), ['π', '×', '2']);
  // Unvollständiges wird zeichenweise übernommen
  assert.deepEqual(textToRow('sqrt'), ['s', 'q', 'r', 't']);
  assert.deepEqual(textToRow('2*'), ['2', '×']);
});

test('Baum rechnet wie der Text; Baum → Text → gleicher Wert', () => {
  for (const expr of ['1/3+1/6', '2,2k||4,7k', '(15/(10k+(10k||10k))/2)^2*10k', '-3,0-(-3,7)', '1/(2*pi*sqrt(100µ*0,01µ))', '2^3^2', '3!+2', '2e']) {
    const row = textToRow(expr);
    close(toFloat(evaluateRow(row)), evaluate(expr));
    close(evaluate(rowToText(row)), evaluate(expr));
  }
});

// Ausdrücke aus den Lösungswegen („Im Rechner: `…`“), Sollwerte mit dem bisherigen Rechenkern ermittelt.
const LOESUNGSWEGE = [
  ["((15,3+2*0,23)/2)^2/(2*50)", 0.6209440000000002],
  ["((3-1)/(3+1))^2*100", 25],
  ["(0,5/sqrt(2))^2*20", 2.4999999999999996],
  ["(1-((3-1)/(3+1))^2)*100", 75],
  ["(10*(15,3+2*0,23)/2)^2/(2*50)", 62.094400000000014],
  ["(10k||2,5k||500)+600", 1000],
  ["(10n||10n)+5n", 1e-8],
  ["(12-0,6)/(5m/298)", 679440],
  ["(15/(10k+(10k||10k))/2)^2*10k", 0.0025],
  ["(2*(14,9+0,7))^2/(2*(54,1||660))", 9.734127373550663],
  ["(2*3*10/sqrt(2))^2/50", 35.99999999999999],
  ["(2*50/sqrt(2))^2/50", 99.99999999999996],
  ["(2,2k||2,2k)+(220||220)", 1210],
  ["(5*28)^2/30/10^((6+2,15)/10)", 100.03104749655928],
  ["(5*450m)/(13,8*455m)", 0.35833731485905396],
  ["(500+1,5k)||2k", 1000],
  ["(500+500)||1k", 500],
  ["(sqrt(10)+sqrt(1))/(sqrt(10)-sqrt(1))", 1.924950591148529],
  ["-3,0-(-3,7)", 0.7000000000000002],
  ["0,00042/1µ", 420.00000000000006],
  ["0,018*1,8/(0,2^2*pi/4)", 1.0313240312354817],
  ["0,01m/1µ", 10.000000000000002],
  ["0,1^2*300", 3.0000000000000004],
  ["0,1n+1,5n+220p+1p", 1.8210000000000004e-9],
  ["0,1µ+150n+50000p", 3.0000000000000004e-7],
  ["0,22µ/1n", 219.99999999999997],
  ["0,33µ||0,33µ||0,33µ", 1.1e-7],
  ["0,6*10^((11-1+2,15)/10)", 9.843538639197236],
  ["1*10^(16/10)", 39.810717055349734],
  ["1,5+1,5", 3],
  ["1-0,95^2", 0.09750000000000003],
  ["1/(2*pi*100M*100p)", 15.915494309189537],
  ["1/(2*pi*10k*47n)", 338.6275384933943],
  ["1/(2*pi*1k*56p)", 2842052.555212417],
  ["1/(2*pi*sqrt(1,2m*(0,1n+1,5n+220p)))", 107694.57199961235],
  ["1/(2*pi*sqrt(1,2µ*6,8p))", 55715374.271548085],
  ["1/(2*pi*sqrt(100µ*0,01µ))", 159154.94309189534],
  ["1/(2*pi*sqrt(10µ*1n))", 1591549.4309189534],
  ["1/sqrt(2)", 0.7071067811865475],
  ["10*log((pi*0,3/(300/5700))^2*1)", 25.06049456733251],
  ["10*log(0,5k/2,5k)", -6.9897000433601875],
  ["10*log(1/1)+10", 10],
  ["10*log(1/1m)+10", 40],
  ["10/(2*pi*100µ)", 15915.494309189535],
  ["100+(100||(50+50))+(100||(50+50))+50", 250],
  ["120*ln(2*200/2)", 635.7980839857644],
  ["3/sin(45)", 4.242640687119286],
  ["2,7k*log(1+10^(0/10))/log(2)", 2700],
  ["12*(2,2k||8,2k)/(10k+(2,2k||8,2k))", 1.773844641101278],
  ["sqrt(30*40*10^((18+2,15-2)/10))/61", 4.5894515348138185],
  ["300/145/4/sqrt(2,29)", 0.3418027243733223],
  ["200n||(100n+100000p)", 1.0000000000000001e-7],
  ["1k/sqrt(2,2µ/56p)", 5.04524979109513],
];

test('Ausdrücke aus den Lösungswegen rechnen wie bisher (Text und Eingabebaum)', () => {
  assert.ok(LOESUNGSWEGE.length >= 30);
  for (const [expr, expected] of LOESUNGSWEGE) {
    close(evaluate(expr), expected);
    close(toFloat(evaluateRow(textToRow(expr))), expected);
  }
});

// ---- Editor: Tastenlogik wie beim Casio ----

/** Tippt eine Folge: Zeichen direkt, Aktionen in eckigen Klammern. */
function typeKeys(ed, keys) {
  for (const k of keys) {
    if (k === '[frac]') ed.fraction();
    else if (k === '[right]') ed.right();
    else if (k === '[left]') ed.left();
    else if (k === '[up]') ed.vertical(-1);
    else if (k === '[down]') ed.vertical(1);
    else if (k === '[sqrt]') ed.insertStruct(struct('sqrt'));
    else if (k === '[pow]') ed.power();
    else if (k === '[sq]') ed.power(['2']);
    else if (k === '[del]') ed.backspace();
    else if (k.startsWith('[fn:')) ed.insert({ t: 'fn', name: k.slice(4, -1) });
    else ed.insert(k);
  }
  return ed;
}
const result = (ed, options) => toFloat(evaluateRow(ed.root, options));

test('Editor: Bruch mit Cursor-Wippe (1/3 + 1/6 = 1/2)', () => {
  const ed = typeKeys(new Editor(), ['1', '[frac]', '3', '[right]', '+', '[frac]', '1', '[down]', '6']);
  assert.deepEqual(ed.root, [struct('frac', [['1'], ['3']]), '+', struct('frac', [['1'], ['6']])]);
  assert.deepEqual(exactForm(evaluateRow(ed.root)), { neg: false, coef: '1', rad: '1', den: '2' });
  ed.vertical(-1);
  assert.deepEqual(ed.path, [[2, 0]], '▲ wechselt in den Zähler');
});

test('Editor: Bruch übernimmt Zahl mit Präfix und Klammergruppe als Zähler', () => {
  assert.deepEqual(typeKeys(new Editor(), ['2', ',', '2', 'k', '[frac]', '2']).root, [struct('frac', [['2', ',', '2', 'k'], ['2']])]);
  assert.deepEqual(typeKeys(new Editor(), ['5', '+', '(', '1', '+', '2', ')', '[frac]', '3']).root, ['5', '+', struct('frac', [['(', '1', '+', '2', ')'], ['3']])]);
  assert.deepEqual(typeKeys(new Editor(), ['5', '×', '[frac]']).path, [[2, 0]], 'nach Operator: leerer Zähler');
});

test('Editor: Wurzel, Quadrat, Vorzeichen, Funktion, leeres Kästchen', () => {
  close(result(typeKeys(new Editor(), ['[sqrt]', '2', '[right]', '[sq]'])), 2);
  assert.equal(result(typeKeys(new Editor(), ['neg', '5', '[sq]'])), -25);
  assert.equal(result(typeKeys(new Editor(), ['3', 'neg', '2'])), -6, '(−) nach Zahl: implizite Multiplikation');
  close(result(typeKeys(new Editor(), ['[fn:sin]', '3', '0'])), 0.5);
  close(result(typeKeys(new Editor(), ['[fn:sin]', '3', '0']), { angle: 'rad' }), Math.sin(30));
  close(result(typeKeys(new Editor(), ['2', '[pow]', '1', '0', '[right]', '+', '1'])), 1025);
  close(result(typeKeys(new Editor(), ['1', '0', '×', '[fn:log]', '1', '0', '0', '[frac]', '1', '[right]', ')'])), 20);
  assert.throws(() => result(typeKeys(new Editor(), ['1', '[frac]'])), (e) => e.kind === 'syntax');
});

test('Editor: ◀ ▶ laufen durch Kästchen und springen am Rand um', () => {
  const ed = typeKeys(new Editor(), ['1', '[frac]', '2']);
  assert.deepEqual([ed.path, ed.idx], [[[0, 1]], 1]);
  ed.left();
  ed.left();
  assert.deepEqual([ed.path, ed.idx], [[[0, 0]], 1], 'vom Nennerbeginn ans Zählerende');
  ed.left();
  ed.left();
  assert.deepEqual([ed.path, ed.idx], [[], 0]);
  ed.left();
  assert.deepEqual([ed.path, ed.idx], [[], 1], 'am Anfang: ans Ende springen');
  ed.right();
  assert.deepEqual([ed.path, ed.idx], [[], 0]);
  assert.equal(ed.vertical(-1), false, 'außerhalb eines Bruchs gibt es nichts zu wechseln');
});

test('Editor: DEL löscht Zeichen, leere Kästchen und feste Hochzahlen', () => {
  const ed = typeKeys(new Editor(), ['2', '[sq]']);
  ed.backspace();
  assert.deepEqual(ed.root, ['2'], 'x² geht mit einem DEL weg');
  ed.fraction(); // Zähler 2, Cursor im leeren Nenner
  ed.backspace();
  assert.deepEqual([ed.path, ed.idx], [[[0, 0]], 1], 'aus dem leeren Nenner ans Zählerende');
  ed.backspace();
  ed.backspace();
  assert.deepEqual(ed.root, [], 'leerer Bruch verschwindet');
  const ed2 = typeKeys(new Editor(), ['[sqrt]', '9']);
  ed2.left();
  ed2.backspace();
  assert.deepEqual(ed2.root, ['9'], 'am Kästchenanfang: Wurzel auflösen, Inhalt bleibt');
});

test('Standardanzeige: dezimal bei Komma, SI-Präfix oder ×10ˣ in der Eingabe, sonst exakt', () => {
  const dec = (text, options) => hasDecimalInput(textToRow(text), options);
  assert.equal(dec('1/3+1/6'), false);
  assert.equal(dec('sqrt(12)'), false);
  assert.equal(dec('sin(30)'), false, 'Buchstaben von Funktionen sind keine Präfixe');
  assert.equal(dec('2,2k||4,7k'), true);
  assert.equal(dec('100n*3'), true);
  assert.equal(dec('22*10^1'), false);
  assert.equal(dec('1e-3'), true);
  assert.equal(dec('1/(2*pi*sqrt(100µ*0,01µ))'), true, 'auch tief in Bruch und Wurzel');
  assert.equal(dec('Ans/2'), false);
  assert.equal(dec('Ans/2', { ansDecimal: true }), true, 'Ans aus einer Dezimalrechnung');
  const ed = new Editor();
  ed.insert('2');
  ed.insert('k');
  assert.equal(hasDecimalInput(ed.root), true);
});

test('log2: Logarithmus zur Basis 2 (Bit je Symbol)', () => {
  assert.equal(evaluate('log2(8)'), 3);
  assert.equal(evaluate('log2(1024)'), 10);
});
