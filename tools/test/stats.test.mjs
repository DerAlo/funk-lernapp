import assert from 'node:assert/strict';
import { test } from 'node:test';
import { days, ranking, stages, tally } from '../../docs/js/stats.js';

const q = {
  a: { box: 4, seen: 3, correct: 3, wrong: 0 },
  b: { box: 1, seen: 2, correct: 0, wrong: 2 },
};

test('tally und stages zählen nur gesehene Fragen und ändern den Stand nicht', () => {
  const before = JSON.stringify(q);
  assert.deepEqual(tally(['a', 'b', 'c'], q), { total: 3, seen: 2, sure: 1, right: 3, answers: 5, rate: 0.6 });
  assert.deepEqual(stages(['a', 'b', 'c'], q), [1, 1, 0, 0, 1]);
  assert.equal(JSON.stringify(q), before);
});

test('days rechnet den Stand „gesehen“ rückwärts, auch über Monatsgrenzen', () => {
  const list = days({ '2027-01-01': { n: 5, new: 2 }, '2026-12-31': { n: 1, new: 1 } }, 3, 10, '2027-01-01');
  assert.deepEqual(list.map((d) => d.seen), [7, 8, 10]);
});

test('ranking trennt Stärken und Baustellen', () => {
  const r = ranking([{ title: 'gut', ids: ['a'] }, { title: 'schwer', ids: ['b'] }], q, { minAnswers: 2 });
  assert.deepEqual([r.strong.map((g) => g.title), r.weak.map((g) => g.title)], [['gut'], ['schwer']]);
});
