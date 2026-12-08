// Lernfortschritt eines Nutzers: lokal in localStorage, zusammenführbar mit anderen Geräten.
//
// Format (so auch im Gist):
// { version: 2,
//   questions: { <id>: srs-Eintrag mit updatedAt },
//   settings:  { <name>: { value, updatedAt } },
//   marks:     { 's:<abschnitt>': { lessonAt, updatedAt }, 'c:<pfad>:<kapitel>': { doneAt, updatedAt } },
//   activity:  { <YYYY-MM-DD>: { n: Antworten, new: neue Fragen } },
//   history:   { <YYYY-MM-DD>: { path, m: Beherrschung, seen, sure, updatedAt } },
//   exams:     { <Teil>: [{ at, right, total }] },
//   feedback:  [{ qid, kind, text, at, contentVersion }],   Meldungen zu Inhalten
//   notes:     { <id>: { text, updatedAt } } }             eigene Notizen je Frage
import { applyAnswer, dayString, isSeen, newEntry } from './srs.js';

export const DEFAULT_SETTINGS = {
  path: null, // gewählter Lernpfad (null = Onboarding zeigen)
  calcMode: 'kapitelende', // 'sofort' | 'kapitelende' | 'gesammelt'
  newPerDay: 30,
  examDate: null, // YYYY-MM-DD
  autoFormula: true,
  formulaCards: true, // Formel-Ausschnitt unter der Frage aufgeklappt
  compactNonCalc: true, // PC: Arbeitsplatz bei Nicht-Rechenfragen eingeklappt
  mobileSplit: false, // Handy: Werkzeug-Sheet bei Fragen halb offen lassen
  notepadPerQuestion: false,
  notepadClearOnNext: true,
};
const EXAMS_KEPT = 20;

export function emptyProgress() {
  return { version: 2, questions: {}, settings: {}, marks: {}, activity: {}, history: {}, exams: {}, feedback: [], notes: {} };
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
    version: 2,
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

export function normalizeProgress(p) {
  return mergeProgress(emptyProgress(), p ?? {});
}

export function createStore(userKey, storage = globalThis.localStorage) {
  const key = `fla.progress.${userKey}`;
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
    /** Übernimmt einen zusammengeführten Stand (Sync). */
    replace(next) {
      progress = normalizeProgress(next);
      commit('replace');
    },
  };
}

export const sectionMark = (sectionId) => `s:${sectionId}`;
export const chapterMark = (pathId, chapterId) => `c:${pathId}:${chapterId}`;
