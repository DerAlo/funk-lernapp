// Lernfortschritt eines Nutzers: lokal in localStorage, zusammenführbar mit anderen Geräten.
//
// Format (so auch im Gist):
// { version: 3,   (3: Kasten steigt nur bei fälligen Fragen; ältere Stände migriert normalizeProgress)
//   questions: { <id>: srs-Eintrag mit updatedAt },
//   settings:  { <name>: { value, updatedAt } },
//   marks:     { 's:<abschnitt>': { lessonAt, updatedAt }, 'c:<pfad>:<kapitel>': { doneAt, updatedAt } },
//   activity:  { <YYYY-MM-DD>: { n: Antworten, new: neue Fragen } },
//   history:   { <YYYY-MM-DD>: { path, m: Beherrschung, seen, sure, updatedAt } },
//   exams:     { <Teil>: [{ at, right, total }] },
//   feedback:  [{ qid, kind, text, at, contentVersion }],   Meldungen zu Inhalten
//   notes:     { <id>: { text, updatedAt } } }             eigene Notizen je Frage
import { applyAnswer, dayString, isSeen, migrateEntryV3, newEntry } from './srs.js';

export const DEFAULT_SETTINGS = {
  path: null, // gewählter Lernpfad (null = Onboarding zeigen)
  calcMode: 'kapitelende', // 'sofort' | 'kapitelende' | 'gesammelt'
  newPerDay: 30,
  dayRound: false, // kurze Tagesrunde: erst roundNew neue Fragen, dann höchstens roundReviews Wiederholungen
  roundNew: 8,
  roundReviews: 22,
  examDate: null, // YYYY-MM-DD
  autoFormula: true,
  formulaCards: false, // Formel-Ausschnitt unter der Frage aufgeklappt (sonst zugeklappt, selbst aufklappen)
  compactNonCalc: true, // PC: Arbeitsplatz bei Nicht-Rechenfragen eingeklappt
  mobileSplit: false, // Handy: Werkzeug-Sheet bei Fragen halb offen lassen
  notepadPerQuestion: false,
  notepadClearOnNext: true,
};
const EXAMS_KEPT = 20;
export const BACKUPS_KEPT = 3; // je Art: automatische (vor Sync) und gezielte (vor Import/Wiederherstellen)

export const PROGRESS_VERSION = 3;

export function emptyProgress() {
  return { version: PROGRESS_VERSION, questions: {}, settings: {}, marks: {}, activity: {}, history: {}, exams: {}, feedback: [], notes: {} };
}

function newerWins(a = {}, b = {}) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (!out[k] || (v?.updatedAt ?? 0) > (out[k].updatedAt ?? 0)) out[k] = v;
  }
  return out;
}

function mergeActivity(a = {}, b = {}) {
  const out = { ...a };
  for (const [day, v] of Object.entries(b)) {
    const x = out[day] ?? {};
    out[day] = { n: Math.max(x.n ?? 0, v.n ?? 0), new: Math.max(x.new ?? 0, v.new ?? 0) };
  }
  return out;
}

function mergeExams(a = {}, b = {}) {
  const out = {};
  for (const teil of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const byTime = new Map([...(a[teil] ?? []), ...(b[teil] ?? [])].map((x) => [x.at, x]));
    out[teil] = [...byTime.values()].sort((x, y) => x.at - y.at).slice(-EXAMS_KEPT);
  }
  return out;
}

function mergeFeedback(a = [], b = []) {
  const byKey = new Map([...a, ...b].map((x) => [`${x.at}|${x.qid}`, x]));
  return [...byKey.values()].sort((x, y) => x.at - y.at);
}

/** Führt zwei Fortschrittsstände zusammen: je Eintrag gewinnt der neuere (updatedAt). */
export function mergeProgress(a, b) {
  return {
    version: PROGRESS_VERSION,
    questions: newerWins(a.questions, b.questions),
    settings: newerWins(a.settings, b.settings),
    marks: newerWins(a.marks, b.marks),
    activity: mergeActivity(a.activity, b.activity),
    history: newerWins(a.history, b.history),
    exams: mergeExams(a.exams, b.exams),
    feedback: mergeFeedback(a.feedback, b.feedback),
    notes: newerWins(a.notes, b.notes),
  };
}

/** Bringt einen Stand (lokal, Gist, Sicherung) auf das aktuelle Format; ältere Versionen werden migriert. */
export function normalizeProgress(p, today = dayString()) {
  let src = p ?? {};
  if (p && typeof p.version === 'number' && p.version < 3 && p.questions) {
    src = { ...p, questions: Object.fromEntries(Object.entries(p.questions).map(([id, e]) => [id, migrateEntryV3(e, today)])) };
  }
  return mergeProgress(emptyProgress(), src);
}

/**
 * Hängt eine Notfallkopie an (neueste zuletzt) und überspringt Doppelte. Behalten werden je `kept`
 * automatische (reason 'sync') und gezielte Kopien, damit häufige Syncs die gezielten nicht verdrängen.
 */
export function addBackup(list, progress, { at = Date.now(), reason = 'sync', kept = BACKUPS_KEPT } = {}) {
  const json = JSON.stringify(progress);
  const prev = Array.isArray(list) ? list : [];
  if (prev.length && JSON.stringify(prev.at(-1).progress) === json) return prev;
  const all = [...prev, { at, reason, progress: JSON.parse(json) }];
  const auto = all.filter((b) => b.reason === 'sync').slice(-kept);
  const manual = all.filter((b) => b.reason !== 'sync').slice(-kept);
  return all.filter((b) => auto.includes(b) || manual.includes(b));
}

export function createStore(userKey, storage = globalThis.localStorage) {
  const key = `fla.progress.${userKey}`;
  const backupKey = `fla.backup.${userKey}`; // Notfallkopien vor Sync-Schreiben, Import und Wiederherstellen
  const listeners = new Set();
  let progress = emptyProgress();
  try {
    progress = normalizeProgress(JSON.parse(storage.getItem(key) ?? 'null'));
  } catch {
    // Unlesbarer Stand: leer beginnen, der Sync holt ggf. den Stand vom Gist.
  }

  function commit(kind) {
    try {
      storage.setItem(key, JSON.stringify(progress));
    } catch (err) {
      console.warn('Fortschritt konnte nicht gespeichert werden', err);
    }
    for (const fn of listeners) fn(kind);
  }

  const setting = (name) => progress.settings[name]?.value ?? DEFAULT_SETTINGS[name];

  return {
    get progress() {
      return progress;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    entry: (id) => progress.questions[id],
    setting,
    setSetting(name, value, now = Date.now()) {
      progress.settings[name] = { value, updatedAt: now };
      commit('setting');
    },
    /**
     * Speichert eine Antwort. snapshot(progress) liefert optional den Tageswert für den Verlauf
     * ({ path, m, seen, sure }), berechnet nach der Antwort.
     */
    recordAnswer(id, result, { now = Date.now(), snapshot = null } = {}) {
      const before = progress.questions[id];
      progress.questions[id] = applyAnswer({ ...newEntry(), ...before }, result, now, setting('examDate'));
      const day = dayString(now);
      const act = progress.activity[day] ?? { n: 0, new: 0 };
      progress.activity[day] = { n: act.n + 1, new: act.new + (isSeen(before) ? 0 : 1) };
      if (snapshot) progress.history[day] = { ...snapshot(progress), updatedAt: now };
      commit('answer');
    },
    setDeferred(id, deferred, now = Date.now()) {
      progress.questions[id] = { ...newEntry(), ...progress.questions[id], deferred, updatedAt: now };
      commit('defer');
    },
    mark(markKey, field, now = Date.now()) {
      progress.marks[markKey] = { ...progress.marks[markKey], [field]: now, updatedAt: now };
      commit('mark');
    },
    addExam(teil, result, now = Date.now()) {
      progress.exams[teil] = [...(progress.exams[teil] ?? []), { at: now, ...result }].slice(-EXAMS_KEPT);
      commit('exam');
    },
    addFeedback(entry, now = Date.now()) {
      progress.feedback = [...progress.feedback, { ...entry, at: now }];
      commit('feedback');
    },
    note: (id) => progress.notes[id]?.text ?? '',
    setNote(id, text, now = Date.now()) {
      progress.notes[id] = { text, updatedAt: now };
      commit('note');
    },
    /** Lokale Notfallkopien, älteste zuerst: [{ at, reason, progress }]. */
    backups() {
      try {
        const list = JSON.parse(storage.getItem(backupKey) ?? '[]');
        return Array.isArray(list) ? list : [];
      } catch {
        return [];
      }
    },
    /** Legt den aktuellen Stand als Notfallkopie ab (vor Sync-Schreiben, Import, Wiederherstellen). */
    saveBackup(reason = 'sync', now = Date.now()) {
      try {
        storage.setItem(backupKey, JSON.stringify(addBackup(this.backups(), progress, { at: now, reason })));
      } catch (err) {
        console.warn('Notfallkopie konnte nicht gespeichert werden', err);
      }
    },
    /** Übernimmt einen zusammengeführten Stand (Sync). */
    replace(next) {
      progress = normalizeProgress(next);
      commit('replace');
    },
  };
}

export const sectionMark = (sectionId) => `s:${sectionId}`;
export const chapterMark = (pathId, chapterId) => `c:${pathId}:${chapterId}`;
