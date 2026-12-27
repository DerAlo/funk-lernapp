// Auswertungen für die Statistikseite. Reine Funktionen: Sie lesen den Lernstand nur und ändern nichts.
import { addDays, dayString, isSeen, MAX_BOX, SURE_BOX } from './srs.js';

/** Antworten, richtige Antworten und gesehene Fragen für eine Liste von Frage-IDs. */
export function tally(ids, questions) {
  const t = { total: ids.length, seen: 0, sure: 0, right: 0, answers: 0 };
  for (const id of ids) {
    const e = questions[id];
    if (!isSeen(e)) continue;
    t.seen += 1;
    if (e.box >= SURE_BOX) t.sure += 1;
    t.right += e.correct ?? 0;
    t.answers += (e.correct ?? 0) + (e.wrong ?? 0);
  }
  t.rate = t.answers ? t.right / t.answers : null;
  return t;
}

/** Anzahl je Stufe: neu, Stufe 1 bis 3, sicher. */
export function stages(ids, questions) {
  const out = [0, 0, 0, 0, 0];
  for (const id of ids) {
    const e = questions[id];
    if (!isSeen(e)) out[0] += 1;
    else out[Math.max(1, Math.min(e.box ?? 1, SURE_BOX, MAX_BOX))] += 1;
  }
  return out;
}

/** Die letzten n Tage (heute zuletzt) mit Antworten, neuen Fragen und Stand „gesehen“ am Tagesende. */
export function days(activity, n, seenNow, today = dayString()) {
  const out = [];
  let seen = seenNow;
  for (let i = 0; i < n; i++) {
    const day = addDays(today, -i);
    const a = activity[day] ?? {};
    out.unshift({ day, n: a.n ?? 0, new: a.new ?? 0, seen: Math.max(0, seen) });
    seen -= a.new ?? 0;
  }
  return out;
}

/** Summen über alle Lerntage. */
export function totals(activity) {
  const list = Object.values(activity).filter((a) => a.n > 0);
  return { days: list.length, answers: list.reduce((s, a) => s + a.n, 0), best: Math.max(0, ...list.map((a) => a.n)) };
}

/** Stärken und Baustellen: Abschnitte mit mindestens minAnswers Antworten, nach Anteil richtig. */
export function ranking(groups, questions, { minAnswers = 4, count = 3 } = {}) {
  const rated = groups.map((g) => ({ ...g, ...tally(g.ids, questions) })).filter((g) => g.answers >= minAnswers);
  rated.sort((a, b) => b.rate - a.rate || b.answers - a.answers);
  const strong = rated.filter((g) => g.rate >= 0.85).slice(0, count);
  const weak = rated.filter((g) => g.rate < 0.85).slice(-count).reverse();
  return { strong, weak };
}
