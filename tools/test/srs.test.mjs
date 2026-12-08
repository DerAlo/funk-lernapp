import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, applyAnswer, countStates, dayString, effectiveNewLimit, isDue, mastery, newEntry, nextDue, recommendedNewPerDay, streak, teilReadiness } from '../../docs/js/srs.js';

const NOW = new Date(2026, 11, 8, 10, 0).getTime();
const TODAY = '2026-12-08';

test('Datumshilfen', () => {
  assert.equal(dayString(NOW), TODAY);
  assert.equal(addDays(TODAY, 1), '2026-12-09');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('Richtig: Kasten steigt, Intervalle 1, 3, 7, 16, 35, 90 Tage', () => {
  let e = newEntry();
  const expected = [
    [1, '2026-12-09'],
    [2, '2026-12-11'],
    [3, '2026-12-15'],
    [4, '2026-12-24'],
    [5, '2027-01-12'],
    [6, '2027-03-08'],
    [6, '2027-03-08'],
  ];
  for (const [box, due] of expected) {
    e = applyAnswer(e, { correct: true }, NOW);
    assert.equal(e.box, box);
    assert.equal(e.due, due);
  }
  assert.equal(e.seen, 7);
  assert.equal(e.correct, 7);
  assert.equal(e.updatedAt, NOW);
});

test('Falsch: zurück in Kasten 1, lapses zählt', () => {
  let e = { ...newEntry(), box: 5, seen: 5, correct: 5 };
  e = applyAnswer(e, { correct: false }, NOW);
  assert.equal(e.box, 1);
  assert.equal(e.lapses, 1);
  assert.equal(e.wrong, 1);
  assert.equal(e.due, '2026-12-09');
  assert.deepEqual(e.lastAnswer, { at: NOW, correct: false, assisted: false });
});

test('Mit Hilfe oder geraten richtig: höchstens Kasten 1', () => {
  const e = applyAnswer({ ...newEntry(), box: 3, seen: 3 }, { correct: true, assisted: true }, NOW);
  assert.equal(e.box, 1);
  assert.equal(e.correct, 1);
});

test('Antwort hebt Zurückstellung auf', () => {
  const e = applyAnswer({ ...newEntry(), deferred: true }, { correct: true }, NOW);
  assert.equal(e.deferred, false);
});

test('Fälligkeit', () => {
  assert.equal(isDue(undefined, TODAY), false);
  assert.equal(isDue({ ...newEntry(), seen: 1, due: TODAY }, TODAY), true);
  assert.equal(isDue({ ...newEntry(), seen: 1, due: '2026-12-09' }, TODAY), false);
});

test('Zählung neu/gelernt/sicher/fällig', () => {
  const progress = {
    a: { ...newEntry(), seen: 1, box: 1, due: '2026-12-01' },
    b: { ...newEntry(), seen: 4, box: 4, due: '2027-01-01' },
    c: { ...newEntry(), deferred: true },
  };
  assert.deepEqual(countStates(['a', 'b', 'c', 'd'], progress, TODAY), {
    total: 4,
    new: 2,
    learned: 1,
    sure: 1,
    due: 1,
    deferred: 1,
  });
});

test('Fehler-Schleife: Wiederholung in derselben Sitzung zählt nicht doppelt', () => {
  let e = applyAnswer(newEntry(), { correct: false }, NOW);
  e = applyAnswer(e, { correct: false, retry: true }, NOW);
  assert.equal(e.lapses, 1);
  e = applyAnswer(e, { correct: true, retry: true }, NOW);
  assert.equal(e.box, 1, 'richtig in der Schleife: nicht befördert');
});

test('Prüfungstermin: Fälligkeit wird in den Endspurt gezogen', () => {
  const exam = '2027-01-30'; // Endspurt ab 2027-01-16, letzte reguläre Fälligkeit 2027-01-27
  assert.equal(nextDue(TODAY, 3, exam), '2026-12-15', 'liegt vor dem Termin: unverändert');
  const due = nextDue(TODAY, 6, exam, 5);
  assert.ok(due >= '2027-01-16' && due <= '2027-01-27', due);
  assert.equal(nextDue('2027-01-20', 6, exam), addDays('2027-01-20', 90), 'im Endspurt selbst normal');
  assert.equal(nextDue(TODAY, 6, null), addDays(TODAY, 90));
  const e = applyAnswer({ ...newEntry(), box: 5, seen: 5 }, { correct: true }, NOW, exam);
  assert.ok(e.due >= '2027-01-16' && e.due <= '2027-01-27');
});

test('Beherrschung: min(Kasten, 4) / 4 gemittelt', () => {
  const m = mastery(['a', 'b', 'c', 'd'], { a: { seen: 1, box: 2 }, b: { seen: 3, box: 6 }, c: { seen: 1, box: 4 } });
  assert.equal(m.value, (0.5 + 1 + 1) / 4);
  assert.equal(m.seen, 0.75);
  assert.equal(m.sure, 0.5);
});

test('Prüfungsreife je Teil: drei Simulationen ≥ 22/25 und 90 % sicher', () => {
  const ids = Array.from({ length: 10 }, (_, i) => `q${i}`);
  const sure = Object.fromEntries(ids.map((id) => [id, { seen: 4, box: 4 }]));
  const good = [{ right: 22, total: 25 }, { right: 24, total: 25 }, { right: 23, total: 25 }];
  assert.equal(teilReadiness(ids, sure, good).ready, true);
  assert.equal(teilReadiness(ids, sure, [{ right: 21, total: 25 }, ...good.slice(1)]).ready, false);
  assert.equal(teilReadiness(ids, sure, good.slice(1)).ready, false);
  assert.equal(teilReadiness(ids, { ...sure, q0: { seen: 1, box: 1 }, q1: { seen: 1, box: 1 } }, good).ready, false);
});

test('Tageslimit und Empfehlung', () => {
  assert.equal(effectiveNewLimit(30, 50), 30);
  assert.equal(effectiveNewLimit(30, 150), 15);
  assert.equal(effectiveNewLimit(30, 250), 0);
  assert.equal(recommendedNewPerDay(300, null), null);
  assert.equal(recommendedNewPerDay(300, '2027-01-17', TODAY), 12); // 40 Tage − 14 Endspurt = 26 → 300/26 aufgerundet
});

test('Lernserie', () => {
  assert.equal(streak({}, TODAY), 0);
  assert.equal(streak({ '2026-12-08': { n: 3 }, '2026-12-07': { n: 1 }, '2026-12-05': { n: 2 } }, TODAY), 2);
  assert.equal(streak({ '2026-12-07': { n: 1 }, '2026-12-06': { n: 1 } }, TODAY), 2, 'heute noch nichts: Serie läuft bis gestern');
  assert.equal(streak({ '2026-12-06': { n: 1 } }, TODAY), 0);
});
