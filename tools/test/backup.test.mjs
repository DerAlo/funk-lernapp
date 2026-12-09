// Sicherung: Export/Import, Zusammenfassung, Ersetzen älterer Stände, Notfallkopien.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXPORT_KIND, exportFile, parseImport, replaceProgress, summarize } from '../../docs/js/backup.js';
import { addBackup, createStore, emptyProgress, mergeProgress } from '../../docs/js/store.js';

function memoryStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
}

function sample() {
  const p = emptyProgress();
  p.questions.NA101 = { box: 3, seen: 4, correct: 3, wrong: 1, due: '2030-01-01', updatedAt: 1000 };
  p.questions.NA102 = { box: 0, seen: 0, updatedAt: 500, deferred: true };
  p.notes.NA101 = { text: 'Merke: Ohm', updatedAt: 1500 };
  p.marks['s:1'] = { lessonAt: 900, updatedAt: 900 };
  return p;
}

test('Export und Import: Rundreise, Dateiname, rohe Gist-Datei geht auch', () => {
  const now = Date.UTC(2026, 11, 9, 10);
  const { name, text } = exportFile(sample(), 'Alfons M.', now);
  assert.equal(name, 'funk-a-fortschritt-alfons-m-2026-12-09.json');
  const data = JSON.parse(text);
  assert.equal(data.kind, EXPORT_KIND);
  const back = parseImport(text);
  assert.equal(back.exportedAt, now);
  assert.equal(back.user, 'Alfons M.');
  assert.equal(back.progress.questions.NA101.box, 3);
  assert.deepEqual(back.progress.exams, {}, 'normalisiert');

  const raw = parseImport(JSON.stringify(sample()));
  assert.equal(raw.exportedAt, null);
  assert.equal(raw.progress.notes.NA101.text, 'Merke: Ohm');
});

test('Import lehnt Fremdes ab', () => {
  assert.throws(() => parseImport('kein json'), /kein gültiges JSON/);
  assert.throws(() => parseImport('{"foo":1}'), /keine Fortschrittsdatei/);
  assert.throws(() => parseImport('[1,2]'), /keine Fortschrittsdatei/);
  assert.throws(() => parseImport('{"questions":[]}'), /keine Fortschrittsdatei/);
});

test('summarize zählt gesehene Fragen und findet die jüngste Änderung', () => {
  assert.deepEqual(summarize(sample()), { seen: 1, lastAt: 1500 });
  assert.deepEqual(summarize(emptyProgress()), { seen: 0, lastAt: null });
});

test('replaceProgress: älterer Stand gewinnt auch beim späteren Zusammenführen', () => {
  const old = sample();
  const current = sample();
  current.questions.NA101 = { box: 5, seen: 9, updatedAt: 9000 };
  current.questions.NB201 = { box: 2, seen: 2, updatedAt: 9000 }; // erst nach dem alten Stand gelernt
  current.notes.NB201 = { text: 'neu', updatedAt: 9000 };
  current.marks['c:a:1'] = { doneAt: 9000, updatedAt: 9000 };
  current.activity['2026-12-08'] = { n: 40, new: 10 };

  const now = 10_000;
  const replaced = replaceProgress(current, old, now);
  assert.equal(replaced.questions.NA101.box, 3);
  assert.equal(replaced.questions.NA101.updatedAt, now);
  assert.equal(replaced.questions.NB201.seen, 0, 'später Gelerntes ist wieder neu');
  assert.equal(replaced.notes.NB201.text, '');
  assert.equal(replaced.marks['c:a:1'].doneAt, undefined);
  assert.equal(replaced.activity['2026-12-08'].n, 40, 'Statistik bleibt');

  // Ein anderes Gerät mit dem neueren Stand führt zusammen: der Ersatz gewinnt.
  const merged = mergeProgress(current, replaced);
  assert.equal(merged.questions.NA101.box, 3);
  assert.equal(merged.questions.NB201.seen, 0);
});

test('Notfallkopien: je drei automatische und gezielte, Doppelte übersprungen, im Store gespeichert', () => {
  let list = [];
  for (let i = 0; i < 7; i++) {
    const p = emptyProgress();
    p.questions.X = { box: i, seen: 1, updatedAt: i };
    list = addBackup(list, p, { at: i, reason: i === 1 ? 'import' : 'sync' });
  }
  assert.deepEqual(list.map((b) => b.at), [1, 4, 5, 6], 'Import bleibt trotz vieler Syncs');
  assert.equal(addBackup(list, list.at(-1).progress, { at: 99 }), list, 'gleicher Stand nicht doppelt');

  const storage = memoryStorage();
  const store = createStore('u1', storage);
  assert.deepEqual(store.backups(), []);
  store.recordAnswer('NA101', { correct: true }, { now: 1000 });
  store.saveBackup('import', 2000);
  store.saveBackup('sync', 3000);
  assert.equal(store.backups().length, 1);
  assert.equal(store.backups()[0].reason, 'import');
  assert.equal(store.backups()[0].progress.questions.NA101.box, 2);
  storage.setItem('fla.backup.u1', 'kaputt');
  assert.deepEqual(store.backups(), []);
});
