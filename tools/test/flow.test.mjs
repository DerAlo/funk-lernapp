import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContent } from '../../docs/js/content.js';
import { calcQueue, chapterSteps, examQueue, nextLearnStep, reviewedToday, reviewQueue, sectionFormulas, todaysNewLimit, weakQueue } from '../../docs/js/flow.js';
import { chapterMark, emptyProgress, sectionMark } from '../../docs/js/store.js';

const TODAY = '2026-12-08';
const q = (id, section, teil, isCalc = 'nein') => ({ id, section, teil, answers: ['a', 'b', 'c', 'd'], isCalc, text: id });
const content = createContent({
  paths: [
    { id: 'N', title: 'N', teile: ['N', 'B'], chapters: [{ id: 'k1', title: 'Eins', sections: ['s1', 's2'] }, { id: 'k2', title: 'Zwei', sections: ['s3'] }] },
    { id: 'E', title: 'E', teile: ['E'], chapters: [{ id: 'k1', title: 'Eins', sections: ['s1', 's2', 'sx'] }] },
  ],
  sections: {
    s1: { id: 's1', title: 'S1', lessonHtml: '<p>L1</p>', questionIds: ['n1', 'n2', 'e1'], paths: ['N', 'E'] },
    s2: { id: 's2', title: 'S2', lessonHtml: '<p>L2</p>', questionIds: ['n3c', 'n4'], paths: ['N'] },
    s3: { id: 's3', title: 'S3', questionIds: ['b1'] },
    sx: { id: 'sx', title: 'Nur E', lessonHtml: '<p>E</p>', questionIds: [], paths: ['E'] },
  },
  questions: {
    n1: q('n1', 's1', 'N'),
    n2: q('n2', 's1', 'N', 'rechnen'),
    e1: q('e1', 's1', 'E'),
    n3c: q('n3c', 's2', 'N', 'rechnen'),
    n4: q('n4', 's2', 'N'),
    b1: q('b1', 's3', 'B'),
  },
});
const N = content.forPath('N');
const E = content.forPath('E');
const seen = (box, due, extra = {}) => ({ seen: 1, box, due, lapses: 0, updatedAt: 1, ...extra });
const settings = (calcMode = 'sofort', newPerDay = 30) => ({ calcMode, newPerDay });

test('Pfadsicht: Reihenfolge, Teile-Filter, Abschnitte nur im passenden Pfad', () => {
  assert.deepEqual(N.questionIds, ['n1', 'n2', 'n3c', 'n4', 'b1']);
  assert.deepEqual(E.questionIds, ['e1']);
  assert.deepEqual(E.chapters[0].sections.map((s) => s.section.id), ['s1', 'sx'], 's2 hat keine E-Fragen und gehört nicht zu E');
  assert.equal(N.chapterOf('b1'), 'k2');
  assert.equal(content.question('n2').isCalc, true);
  assert.deepEqual(N.teilQuestionIds('N'), ['n1', 'n2', 'n3c', 'n4']);
});

test('Lernfluss: Lektion je Abschnitt, Fragen, Zusammenfassung, nächstes Kapitel', () => {
  const p = emptyProgress();
  assert.deepEqual(nextLearnStep(N, p, settings(), {}, TODAY).step, { type: 'lesson', sectionId: 's1', chapterId: 'k1', first: true });
  p.marks[sectionMark('s1')] = { lessonAt: 1 };
  assert.deepEqual(nextLearnStep(N, p, settings(), {}, TODAY).step, { type: 'question', id: 'n1', reason: 'new' });
  p.questions.n1 = seen(1, '2026-12-09');
  p.questions.n2 = seen(1, '2026-12-09');
  assert.deepEqual(nextLearnStep(N, p, settings(), {}, TODAY).step, { type: 'lesson', sectionId: 's2', chapterId: 'k1', first: false });
  p.marks[sectionMark('s2')] = { lessonAt: 1 };
  p.questions.n3c = seen(1, '2026-12-09');
  p.questions.n4 = seen(1, '2026-12-09');
  assert.deepEqual(nextLearnStep(N, p, settings(), {}, TODAY).step, { type: 'summary', chapterId: 'k1' });
  p.marks[chapterMark('N', 'k1')] = { doneAt: 2 };
  assert.deepEqual(nextLearnStep(N, p, settings(), {}, TODAY).step, { type: 'question', id: 'b1', reason: 'new' }, 'k2 ohne Lektion');
});

test('Rechenaufgaben: am Kapitelende als Block, gesammelt zurückgestellt', () => {
  const p = emptyProgress();
  p.marks[sectionMark('s1')] = { lessonAt: 1 };
  p.marks[sectionMark('s2')] = { lessonAt: 1 };
  p.questions.n1 = seen(1, '2026-12-09');
  const end = nextLearnStep(N, p, settings('kapitelende'), {}, TODAY);
  assert.deepEqual(end.step, { type: 'question', id: 'n4', reason: 'new' }, 'n2 und n3c übersprungen');
  p.questions.n4 = seen(1, '2026-12-09');
  assert.deepEqual(nextLearnStep(N, p, settings('kapitelende'), {}, TODAY).step, { type: 'question', id: 'n2', reason: 'calc' });
  const collected = nextLearnStep(N, p, settings('gesammelt'), {}, TODAY);
  assert.deepEqual(collected.defer, ['n2', 'n3c']);
  assert.deepEqual(collected.step, { type: 'summary', chapterId: 'k1' });
});

test('Lernfluss: fällige Wiederholungen zuerst am Block, dann Neues bis zum Tageslimit', () => {
  const p = emptyProgress();
  p.marks[sectionMark('s1')] = { lessonAt: 1 };
  p.questions.n1 = seen(1, '2026-12-07');
  assert.deepEqual(nextLearnStep(N, p, settings(), {}, TODAY).step, { type: 'question', id: 'n1', reason: 'review' });
  p.activity[TODAY] = { n: 30, new: 30 };
  assert.equal(nextLearnStep(N, p, settings(), {}, TODAY).step.reason, 'review', 'Limit erreicht: Wiederholungen trotzdem');
  p.questions.n1 = seen(2, '2026-12-20');
  assert.deepEqual(nextLearnStep(N, p, settings(), {}, TODAY).step, { type: 'limit', newToday: 30 });
  assert.equal(nextLearnStep(N, p, settings(), { ignoreLimit: true }, TODAY).step.id, 'n2');
});

test('Tagesrunde: erst neue, dann begrenzt Wiederholungen, dann Schluss', () => {
  const at = new Date(`${TODAY}T12:00:00`).getTime();
  const round = (roundNew, roundReviews) => ({ ...settings(), dayRound: true, roundNew, roundReviews });
  const p = emptyProgress();
  p.marks[sectionMark('s1')] = { lessonAt: 1 };
  p.marks[sectionMark('s2')] = { lessonAt: 1 };
  p.questions.n1 = seen(2, '2026-12-05');
  p.questions.n4 = seen(2, '2026-12-06');
  assert.equal(nextLearnStep(N, p, settings(), {}, TODAY).step.reason, 'review', 'ausgeschaltet wie bisher');
  assert.deepEqual(nextLearnStep(N, p, round(1, 1), {}, TODAY).step, { type: 'question', id: 'n2', reason: 'new' }, 'Neues zuerst');
  p.questions.n2 = { ...seen(2, '2026-12-11'), lastAnswer: { at, correct: true } };
  p.activity[TODAY] = { n: 1, new: 1 };
  assert.equal(reviewedToday(N, p, TODAY), 0, 'neue Frage zählt nicht als Wiederholung');
  assert.deepEqual(nextLearnStep(N, p, round(1, 1), {}, TODAY).step, { type: 'question', id: 'n1', reason: 'review' });
  p.questions.n1 = { ...seen(1, '2026-12-09'), lastAnswer: { at, correct: false } };
  p.activity[TODAY] = { n: 3, new: 1 };
  assert.equal(reviewedToday(N, p, TODAY), 1);
  assert.deepEqual(nextLearnStep(N, p, round(1, 1), {}, TODAY).step, { type: 'limit', newToday: 1, round: true }, 'n4 bleibt liegen');
  assert.equal(nextLearnStep(N, p, round(1, 2), {}, TODAY).step.id, 'n4');
  assert.equal(nextLearnStep(N, p, round(1, 1), { ignoreLimit: true }, TODAY).step.id, 'n4', 'trotzdem weiter: normale Reihenfolge');
});

test('Tagesrunde: ohne neuen Stoff nur Wiederholungen, am Ende fertig', () => {
  const p = emptyProgress();
  const round = (roundReviews) => ({ ...settings(), dayRound: true, roundNew: 8, roundReviews });
  p.marks[chapterMark('N', 'k1')] = { doneAt: 1 };
  p.marks[chapterMark('N', 'k2')] = { doneAt: 1 };
  p.questions.n1 = seen(2, '2026-12-05');
  assert.equal(nextLearnStep(N, p, round(5), {}, TODAY).step.reason, 'review');
  assert.equal(nextLearnStep(N, p, round(0), {}, TODAY).step.type, 'limit');
  p.questions.n1 = seen(3, '2026-12-20');
  assert.deepEqual(nextLearnStep(N, p, round(5), {}, TODAY).step, { type: 'done' });
});

test('Lernfluss: eine zurückgestellte Wiederholung kommt nicht sofort wieder', () => {
  const p = emptyProgress();
  p.marks[sectionMark('s1')] = { lessonAt: 1 };
  p.questions.n2 = seen(1, '2026-12-06', { deferred: true });
  p.questions.n1 = seen(1, '2026-12-07');
  assert.deepEqual(nextLearnStep(N, p, settings(), {}, TODAY).step, { type: 'question', id: 'n1', reason: 'review' });
  p.questions.n1 = seen(2, '2026-12-20');
  assert.deepEqual(nextLearnStep(N, p, settings(), {}, TODAY).step.sectionId, 's2', 'weiter mit Neuem');
  assert.deepEqual(calcQueue(N, p), ['n2'], 'wartet im Modus Rechenaufgaben');
});

test('Tageslimit: heute schon Wiederholtes zählt weiter zum Rückstand', () => {
  const at = new Date(`${TODAY}T12:00:00`).getTime();
  const pv = { questionIds: Array.from({ length: 150 }, (_, i) => `q${i}`) };
  const p = emptyProgress();
  for (const id of pv.questionIds) p.questions[id] = seen(1, '2026-12-01');
  const before = todaysNewLimit(pv, p, 30, TODAY);
  assert.ok(before < 30, 'großer Rückstand bremst');
  for (const id of pv.questionIds) p.questions[id] = { ...seen(2, '2026-12-30'), lastAnswer: { at, correct: true } };
  assert.equal(todaysNewLimit(pv, p, 30, TODAY), before, 'nach dem Block gleich hoch');
});

test('Wiederholen, Rechenaufgaben, Schwachstellen, Kapitelübung, Simulation', () => {
  const p = emptyProgress();
  p.questions.n1 = seen(1, '2026-12-01', { lapses: 1, lastAnswer: { at: 1, correct: false, assisted: false } });
  p.questions.n2 = { deferred: true, updatedAt: 1 };
  p.questions.n4 = seen(4, '2027-01-01', { lapses: 2, lastAnswer: { at: 1, correct: true, assisted: true } });
  p.questions.b1 = seen(5, '2027-01-01', { lapses: 3, lastAnswer: { at: 1, correct: true, assisted: false } });
  assert.deepEqual(reviewQueue(N, p, { today: TODAY }), ['n1']);
  assert.deepEqual(calcQueue(N, p), ['n2']);
  assert.deepEqual(weakQueue(N, p), ['n4', 'n1'], 'falsch oder mit Hilfe; häufigste Rückfälle zuerst; b1 zuletzt richtig ohne Hilfe');
  assert.deepEqual(
    chapterSteps(N, p, 'k1', TODAY).map((s) => s.sectionId ?? s.id),
    ['s1', 'n2', 'n1', 's2', 'n3c', 'n4'],
  );
  const exam = examQueue(N, 'N', 25);
  assert.equal(exam.length, 4);
  assert.equal(new Set(exam).size, 4);
});

test('Schwachstellen: eine richtige Antwort ohne Hilfe nimmt die Frage heraus', () => {
  const p = emptyProgress();
  p.questions.n1 = seen(1, '2026-12-09', { lapses: 1, wrong: 1, lastAnswer: { at: 1, correct: false, assisted: false } });
  p.questions.n4 = seen(1, '2026-12-09', { lapses: 1, wrong: 2, lastAnswer: { at: 1, correct: false, assisted: false } });
  assert.deepEqual(weakQueue(N, p), ['n4', 'n1'], 'gleich viele Rückfälle: mehr Fehler zuerst');
  p.questions.n4 = { ...p.questions.n4, lastAnswer: { at: 2, correct: true, assisted: false } };
  assert.deepEqual(weakQueue(N, p), ['n1']);
});

test('Formeln eines Abschnitts: Vereinigung, häufigste zuerst, Teilformel nur wenn eindeutig', () => {
  const qs = [
    { formulas: [{ fs_id: 'A', teilformel: 0 }] },
    { formulas: [{ fs_id: 'B', teilformel: null }, { fs_id: 'C', teilformel: 1 }] },
    { formulas: [{ fs_id: 'C', teilformel: 1 }, { fs_id: 'A', teilformel: 2 }] },
    { formulas: [{ fs_id: 'C', teilformel: 1 }] },
    { formulas: [] },
    undefined,
  ];
  assert.deepEqual(sectionFormulas(qs), [
    { fs_id: 'C', teilformel: 1 },
    { fs_id: 'A', teilformel: null },
    { fs_id: 'B', teilformel: null },
  ]);
  assert.deepEqual(sectionFormulas([]), []);
});
