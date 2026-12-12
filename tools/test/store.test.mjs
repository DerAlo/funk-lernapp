import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chapterMark, createStore, DEFAULT_SETTINGS, emptyProgress, mergeProgress, sectionMark } from '../../docs/js/store.js';

function memoryStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
}

test('Merge: je Frage gewinnt der neuere Stand, beide Seiten bleiben erhalten', () => {
  const a = { ...emptyProgress(), questions: { q1: { box: 2, updatedAt: 100 }, q2: { box: 1, updatedAt: 300 } } };
  const b = { ...emptyProgress(), questions: { q1: { box: 4, updatedAt: 200 }, q2: { box: 5, updatedAt: 250 }, q3: { box: 1, updatedAt: 1 } } };
  const m = mergeProgress(a, b);
  assert.equal(m.questions.q1.box, 4);
  assert.equal(m.questions.q2.box, 1);
  assert.equal(m.questions.q3.box, 1);
  assert.deepEqual(mergeProgress(b, a), m, 'Reihenfolge egal');
});

test('Merge: Einstellungen, Marken, Verlauf nach updatedAt; Aktivität als Maximum; Simulationen vereinigt', () => {
  const a = {
    ...emptyProgress(),
    settings: { calcMode: { value: 'sofort', updatedAt: 10 }, autoFormula: { value: false, updatedAt: 50 } },
    marks: { 's:x': { lessonAt: 5, updatedAt: 5 } },
    activity: { '2026-12-07': { n: 4, new: 2 }, '2026-12-08': { n: 1, new: 1 } },
    history: { '2026-12-08': { m: 0.2, updatedAt: 10 } },
    exams: { N: [{ at: 1, right: 20, total: 25 }] },
  };
  const b = {
    ...emptyProgress(),
    settings: { calcMode: { value: 'gesammelt', updatedAt: 20 } },
    marks: { 's:x': { lessonAt: 5, updatedAt: 9 }, 'c:N:k': { doneAt: 9, updatedAt: 9 } },
    activity: { '2026-12-08': { n: 7, new: 0 } },
    history: { '2026-12-08': { m: 0.3, updatedAt: 20 } },
    exams: { N: [{ at: 1, right: 20, total: 25 }, { at: 2, right: 23, total: 25 }], E: [{ at: 3, right: 10, total: 25 }] },
  };
  const m = mergeProgress(a, b);
  assert.equal(m.settings.calcMode.value, 'gesammelt');
  assert.equal(m.settings.autoFormula.value, false);
  assert.ok(m.marks['c:N:k']);
  assert.deepEqual(m.activity, { '2026-12-07': { n: 4, new: 2 }, '2026-12-08': { n: 7, new: 1 } });
  assert.equal(m.history['2026-12-08'].m, 0.3);
  assert.deepEqual(m.exams.N.map((x) => x.at), [1, 2]);
  assert.equal(m.exams.E.length, 1);
});

test('Merge mit unvollständigem Fremdstand', () => {
  const m = mergeProgress(emptyProgress(), { questions: { q1: { updatedAt: 1 } } });
  assert.deepEqual(m.settings, {});
  assert.deepEqual(m.exams, {});
  assert.ok(m.questions.q1);
});

test('Store: Antworten mit Tageszählern und Verlauf, Einstellungen, Marken, Persistenz pro Nutzer', () => {
  const storage = memoryStorage();
  const store = createStore('abc', storage);
  const events = [];
  store.onChange((kind) => events.push(kind));
  const now = new Date(2026, 11, 8, 9).getTime();

  assert.equal(store.setting('calcMode'), DEFAULT_SETTINGS.calcMode);
  store.setSetting('path', 'NE', 1);
  store.recordAnswer('NA101', { correct: true }, { now, snapshot: () => ({ path: 'NE', m: 0.25 }) });
  store.recordAnswer('NA101', { correct: false, retry: true }, { now });
  store.setDeferred('NB504', true, 2);
  store.mark(sectionMark('s1'), 'lessonAt', 3);
  store.mark(chapterMark('NE', 'k1'), 'doneAt', 4);
  store.addExam('N', { right: 20, total: 25 }, 5);
  assert.deepEqual(events, ['setting', 'answer', 'answer', 'defer', 'mark', 'mark', 'exam']);

  const again = createStore('abc', storage);
  assert.equal(again.setting('path'), 'NE');
  assert.equal(again.entry('NA101').box, 1);
  assert.equal(again.entry('NA101').lapses, 0, 'Schleifen-Fehler ist kein Rückfall');
  assert.deepEqual(again.progress.activity['2026-12-08'], { n: 2, new: 1 });
  assert.equal(again.progress.history['2026-12-08'].m, 0.25);
  assert.equal(again.entry('NB504').deferred, true);
  assert.equal(again.progress.marks['s:s1'].lessonAt, 3);
  assert.equal(again.progress.marks['c:NE:k1'].doneAt, 4);
  assert.equal(again.progress.exams.N[0].right, 20);
  assert.equal(createStore('anderer', storage).entry('NA101'), undefined);
});

test('Mehrere Namen auf einem Gerät: Fortschritt je Nutzer-ID getrennt', () => {
  const storage = memoryStorage();
  const alfons = createStore('7d9a743f9802763d', storage);
  alfons.recordAnswer('q1', { correct: true }, { now: 1000 });
  const other = createStore('0123456789abcdef', storage);
  assert.deepEqual(other.progress.questions, {}, 'anderer Name sieht nichts');
  other.recordAnswer('q2', { correct: false }, { now: 2000 });
  const again = createStore('7d9a743f9802763d', storage);
  assert.deepEqual(Object.keys(again.progress.questions), ['q1']);
  assert.ok(storage.getItem('fla.progress.7d9a743f9802763d'));
  assert.ok(storage.getItem('fla.progress.0123456789abcdef'));
});
