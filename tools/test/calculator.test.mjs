import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CalcError, evaluate, formatNumber, formatSI, formatScientific } from '../../docs/js/calculator.js';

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
