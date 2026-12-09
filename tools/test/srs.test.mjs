import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, applyAnswer, countStates, dayString, effectiveNewLimit, isDue, isWeak, mastery, migrateEntryV3, newEntry, nextDue, recommendedNewPerDay, stageInfo, stageText, streak, teilReadiness } from '../../docs/js/srs.js';
import { normalizeProgress } from '../../docs/js/store.js';

const NOW = new Date(2026, 11, 8, 10, 0).getTime();
const TODAY = '2026-12-08';

test('Datumshilfen', () => {
  assert.equal(dayString(NOW), TODAY);
  assert.equal(addDays(TODAY, 1), '2026-12-09');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

const DAY = 86400000;
const at = (days) => NOW + days * DAY;

test('Richtig nur bei Fälligkeit: neu → 2, dann 3, 4 … mit 3, 7, 16, 35, 90 Tagen', () => {
  let e = newEntry();
  // [Tag der Antwort, erwarteter Kasten, erwartete Fälligkeit]
  const expected = [
    [0, 2, '2026-12-11'],
    [3, 3, '2026-12-18'],
    [10, 4, '2027-01-03'],
    [26, 5, '2027-02-07'],
    [61, 6, '2027-05-08'],
    [151, 6, '2027-08-06'],
  ];
  for (const [day, box, due] of expected) {
    e = applyAnswer(e, { correct: true }, at(day));
    assert.equal(e.box, box, `Tag ${day}`);
    assert.equal(e.due, due, `Tag ${day}`);
  }
  assert.equal(e.seen, 6);
  assert.equal(e.correct, 6);
  assert.equal(e.updatedAt, at(151));
});

test('Mehrfach richtig am selben Tag: Kasten und Fälligkeit bleiben (Zusatzübung)', () => {
  let e = applyAnswer(newEntry(), { correct: true }, NOW);
  for (let i = 1; i <= 5; i++) e = applyAnswer(e, { correct: true }, NOW + i * 60000);
  assert.equal(e.box, 2);
  assert.equal(e.due, '2026-12-11');
  assert.equal(e.seen, 6);
  assert.equal(e.correct, 6);
  // vor der Fälligkeit (Tag 2) ebenfalls nicht
  e = applyAnswer(e, { correct: true }, at(2));
  assert.equal(e.box, 2);
  assert.equal(e.due, '2026-12-11');
  // überfällig zählt
  e = applyAnswer(e, { correct: true }, at(5));
  assert.equal(e.box, 3);
  assert.equal(e.due, '2026-12-20');
});

test('Sicher = dreimal ohne Hilfe richtig an verschiedenen Tagen (0, +3, +7)', () => {
  let e = applyAnswer(newEntry(), { correct: true }, NOW);
  e = applyAnswer(e, { correct: true }, at(3));
  assert.ok(e.box < 4);
  e = applyAnswer(e, { correct: true }, at(10));
  assert.equal(e.box, 4);
});

test('Erste Antwort falsch: Kasten 1, morgen wieder', () => {
  const e = applyAnswer(newEntry(), { correct: false }, NOW);
  assert.equal(e.box, 1);
  assert.equal(e.due, '2026-12-09');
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
  const e = applyAnswer({ ...newEntry(), box: 3, seen: 3, due: TODAY }, { correct: true, assisted: true }, NOW);
  assert.equal(e.box, 1);
  assert.equal(e.correct, 1);
  assert.equal(e.due, '2026-12-09');
  const fresh = applyAnswer(newEntry(), { correct: true, assisted: true }, NOW);
  assert.equal(fresh.box, 1, 'neu, aber geraten: nicht Kasten 2');
  const early = applyAnswer({ ...newEntry(), box: 3, seen: 3, due: '2026-12-20' }, { correct: true, assisted: true }, NOW);
  assert.equal(early.box, 1, 'auch vor der Fälligkeit zurück auf 1');
  assert.equal(early.due, '2026-12-09');
});

test('Falsch vor der Fälligkeit: ebenfalls Kasten 1', () => {
  const e = applyAnswer({ ...newEntry(), box: 3, seen: 3, due: '2026-12-20' }, { correct: false }, NOW);
  assert.equal(e.box, 1);
  assert.equal(e.due, '2026-12-09');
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
  assert.equal(e.due, '2026-12-09');
});

test('Schwachstelle: letzte Antwort falsch oder mit Hilfe; richtig ohne Hilfe nimmt sie heraus', () => {
  assert.equal(isWeak(undefined), false);
  let e = applyAnswer(newEntry(), { correct: false }, NOW);
  assert.equal(isWeak(e), true);
  e = applyAnswer(e, { correct: true, assisted: true }, NOW + 1);
  assert.equal(isWeak(e), true, 'mit Hilfe bleibt sie drin');
  e = applyAnswer(e, { correct: true }, NOW + 2);
  assert.equal(isWeak(e), false);
  assert.equal(isWeak({ ...newEntry(), seen: 3, box: 1 }), false, 'ohne letzte Antwort keine Schwachstelle');
});

test('Anzeige nach der Antwort: Stufe, nächste Wiederholung, Zusatzübung', () => {
  const a = applyAnswer(newEntry(), { correct: true }, NOW);
  const i1 = stageInfo(newEntry(), a, TODAY);
  assert.deepEqual(i1, { stage: 2, sure: false, inDays: 3, extra: false });
  assert.equal(stageText(i1), 'Stufe 2 von 4 bis sicher · nächste Wiederholung in 3 Tagen');
  const b = applyAnswer(a, { correct: true }, NOW + 1000);
  const i2 = stageInfo(a, b, TODAY);
  assert.equal(i2.extra, true);
  assert.match(stageText(i2), /^Stufe 2 von 4 bis sicher · nächste Wiederholung in 3 Tagen · Zusatzübung/);
  const w = applyAnswer(a, { correct: false }, NOW + 2000);
  assert.equal(stageText(stageInfo(a, w, TODAY)), 'Stufe 1 von 4 bis sicher · nächste Wiederholung morgen');
  const sure = { ...newEntry(), seen: 3, box: 3, due: TODAY };
  const s4 = applyAnswer(sure, { correct: true }, NOW);
  assert.equal(stageText(stageInfo(sure, s4, TODAY)), 'sicher ✓ · nächste Wiederholung in 16 Tagen');
});

test('Migration auf Version 3: Kästen über 2 gekappt, fällig letzter Antworttag + 3 (frühestens heute)', () => {
  const recent = { ...newEntry(), seen: 5, box: 5, due: '2027-02-01', lastAnswer: { at: NOW - DAY, correct: true }, updatedAt: NOW - DAY };
  assert.deepEqual(migrateEntryV3(recent, TODAY), { ...recent, box: 2, due: '2026-12-10' });
  const old = { ...newEntry(), seen: 3, box: 3, due: '2026-12-20', lastAnswer: { at: NOW - 10 * DAY, correct: true }, updatedAt: 1 };
  assert.equal(migrateEntryV3(old, TODAY).due, TODAY);
  const low = { ...newEntry(), seen: 1, box: 2, due: '2026-12-09' };
  assert.equal(migrateEntryV3(low, TODAY), low, 'Kasten ≤ 2 bleibt unverändert');

  const p = normalizeProgress({ version: 2, questions: { a: recent, b: low } }, TODAY);
  assert.equal(p.version, 3);
  assert.equal(p.questions.a.box, 2);
  assert.equal(p.questions.a.updatedAt, recent.updatedAt, 'updatedAt bleibt: alle Geräte migrieren gleich');
  const again = normalizeProgress(p, TODAY);
  assert.deepEqual(again, p, 'Version 3 wird nicht erneut migriert');
  const fresh = normalizeProgress({ version: 3, questions: { a: recent } }, TODAY);
  assert.equal(fresh.questions.a.box, 5);
});

test('Prüfungstermin: Fälligkeit wird in den Endspurt gezogen', () => {
  const exam = '2027-01-30'; // Endspurt ab 2027-01-16, letzte reguläre Fälligkeit 2027-01-27
  assert.equal(nextDue(TODAY, 3, exam), '2026-12-15', 'liegt vor dem Termin: unverändert');
  const due = nextDue(TODAY, 6, exam, 5);
  assert.ok(due >= '2027-01-16' && due <= '2027-01-27', due);
  assert.equal(nextDue('2027-01-20', 6, exam), addDays('2027-01-20', 90), 'im Endspurt selbst normal');
  assert.equal(nextDue(TODAY, 6, null), addDays(TODAY, 90));
  const e = applyAnswer({ ...newEntry(), box: 5, seen: 5, due: TODAY }, { correct: true }, NOW, exam);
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
