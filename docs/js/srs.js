// Spaced Repetition nach dem Kastenprinzip (Leitner), Fortschritt und Prüfungsreife. Reine Funktionen.

export const INTERVAL_DAYS = [0, 1, 3, 7, 16, 35, 90];
export const MAX_BOX = INTERVAL_DAYS.length - 1;
export const SURE_BOX = 4;
/** Endspurt: In den letzten FINAL_DAYS vor der Prüfung kommt jede Frage mindestens einmal dran. */
export const FINAL_DAYS = 14;
const FINAL_GAP = 3; // letzte reguläre Fälligkeit spätestens so viele Tage vor dem Termin
const BACKLOG_START = 100; // ab so vielen fälligen Fragen gibt es weniger neue

/** Lokales Datum als YYYY-MM-DD. */
export function dayString(date = new Date()) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return dayString(new Date(y, m - 1, d + n));
}

export function daysBetween(from, to) {
  const [a, b] = [from, to].map((s) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  });
  return Math.round((b - a) / 86400000);
}

export function newEntry() {
  return { box: 0, due: null, seen: 0, correct: 0, wrong: 0, lapses: 0, lastAnswer: null, updatedAt: 0, deferred: false };
}

/**
 * Nächste Fälligkeit. Mit Prüfungstermin: Würde die Frage erst nach (Termin − 3 Tage) wieder drankommen
 * und liegt heute noch vor dem Endspurt, wird sie in den Endspurt verlegt (verteilt über dessen Tage).
 */
export function nextDue(today, box, examDate = null, spread = 0) {
  const due = addDays(today, INTERVAL_DAYS[box]);
  if (!examDate) return due;
  const finalStart = addDays(examDate, -FINAL_DAYS);
  const latest = addDays(examDate, -FINAL_GAP);
  if (today >= finalStart || due <= latest) return due;
  const span = FINAL_DAYS - FINAL_GAP + 1;
  return addDays(finalStart, Math.abs(Math.floor(spread)) % span);
}

/**
 * Wertet eine Antwort aus und liefert einen neuen Eintrag.
 * Der Kasten steigt nur, wenn die Frage neu oder fällig ist (due <= heute). Richtig vor der Fälligkeit
 * (Zusatzübung: Schwachstellen, Kapitelwahl, Wiederholung am selben Tag) lässt Kasten und Fälligkeit stehen.
 * Neue Frage beim ersten Mal ohne Hilfe richtig: gleich Kasten 2 (nächste Wiederholung nach 3 Tagen).
 * Sicher (Kasten 4) heißt damit: dreimal ohne Hilfe richtig an verschiedenen Tagen (erste Antwort, nach 3, nach 7 Tagen).
 * assisted: Hilfe genutzt oder geraten → höchstens Kasten 1.
 * retry: Wiederholung in der Fehler-Schleife derselben Sitzung → zählt nicht erneut als Rückfall.
 */
export function applyAnswer(entry, { correct, assisted = false, retry = false }, now = Date.now(), examDate = null) {
  const e = { ...newEntry(), ...entry };
  const today = dayString(now);
  const fresh = !isSeen(e);
  const due = fresh || !e.due || e.due <= today;
  e.seen += 1;
  if (correct) e.correct += 1;
  else e.wrong += 1;
  if (!correct && !retry) e.lapses += 1;

  let box = e.box;
  if (!correct || assisted || retry) box = 1; // falsch, mit Hilfe/geraten oder Fehler-Schleife
  else if (fresh) box = 2;
  else if (due) box = Math.min(MAX_BOX, e.box + 1);
  // Neu planen, wenn sich der Kasten ändert oder die Frage dran war; sonst (Zusatzübung) bleibt alles.
  if (!correct || due || box !== e.box) {
    e.box = box;
    e.due = nextDue(today, box, examDate, now / 1000);
  }
  e.lastAnswer = { at: now, correct, assisted };
  e.deferred = false;
  e.updatedAt = now;
  return e;
}

/**
 * Stand einer Frage für die Anzeige nach einer Antwort.
 * Liefert { stage (0..4), sure, inDays (bis zur nächsten Wiederholung), extra (richtig, aber Zusatzübung) }.
 */
export function stageInfo(before, after, today = dayString()) {
  const stage = Math.min(after.box, SURE_BOX);
  const inDays = after.due ? Math.max(0, daysBetween(today, after.due)) : null;
  const a = after.lastAnswer ?? {};
  const extra = !!(a.correct && !a.assisted && isSeen(before) && before.box === after.box && before.due === after.due);
  return { stage, sure: after.box >= SURE_BOX, inDays, extra };
}

/** Kurztext nach einer Antwort: „Stufe 2 von 4 bis sicher · nächste Wiederholung in 3 Tagen“ bzw. „sicher ✓ …“. */
export function stageText(info) {
  const when = info.inDays == null ? '' : info.inDays === 0 ? 'heute' : info.inDays === 1 ? 'morgen' : `in ${info.inDays} Tagen`;
  const head = info.sure ? 'sicher ✓' : `Stufe ${info.stage} von ${SURE_BOX} bis sicher`;
  const next = when ? ` · nächste Wiederholung ${when}` : '';
  return `${head}${next}${info.extra ? ' · Zusatzübung: Die Stufe steigt erst, wenn die Frage fällig ist.' : ''}`;
}

/**
 * Schwachstelle: letzte Antwort falsch oder mit Hilfe/geraten. Eine richtige Antwort ohne Hilfe nimmt die Frage heraus.
 */
export function isWeak(entry) {
  const a = entry?.lastAnswer;
  return isSeen(entry) && !!a && (!a.correct || !!a.assisted);
}

/**
 * Einmalige Umstellung auf die Regeln ab Fortschritt-Version 3: Bisher stieg der Kasten bei jeder richtigen
 * Antwort, auch mehrfach am selben Tag. Kästen über 2 werden auf 2 gekappt, fällig dann am letzten Antworttag
 * + 3 Tage (frühestens heute). updatedAt bleibt, damit alle Geräte dasselbe Ergebnis erhalten.
 */
export function migrateEntryV3(entry, today = dayString()) {
  if (!entry || !(entry.box > 2)) return entry;
  const at = entry.lastAnswer?.at ?? entry.updatedAt;
  const due = at ? addDays(dayString(at), INTERVAL_DAYS[2]) : today;
  return { ...entry, box: 2, due: due < today ? today : due };
}

export function isSeen(entry) {
  return !!entry && entry.seen > 0;
}

export function isDue(entry, today = dayString()) {
  return isSeen(entry) && !!entry.due && entry.due <= today;
}

/** Zählt neu / gelernt / sicher / fällig / zurückgestellt für eine Liste von Frage-IDs. */
export function countStates(questionIds, progressQuestions, today = dayString()) {
  const s = { total: 0, new: 0, learned: 0, sure: 0, due: 0, deferred: 0 };
  for (const id of questionIds) {
    const e = progressQuestions[id];
    s.total += 1;
    if (!isSeen(e)) s.new += 1;
    else if (e.box >= SURE_BOX) s.sure += 1;
    else s.learned += 1;
    if (isDue(e, today)) s.due += 1;
    if (e?.deferred) s.deferred += 1;
  }
  return s;
}

/** Beherrschung 0..1: je Frage min(Kasten, 4) / 4, gemittelt. Dazu Anteile gesehen und sicher. */
export function mastery(questionIds, progressQuestions) {
  let sum = 0;
  let seen = 0;
  let sure = 0;
  for (const id of questionIds) {
    const e = progressQuestions[id];
    if (!isSeen(e)) continue;
    seen += 1;
    sum += Math.min(e.box, SURE_BOX) / SURE_BOX;
    if (e.box >= SURE_BOX) sure += 1;
  }
  const n = questionIds.length || 1;
  return { value: sum / n, seen: seen / n, sure: sure / n };
}

/**
 * Prüfungsreife eines Prüfungsteils: Anteil sicher und die letzten drei Simulationen.
 * Ziel: drei Simulationen in Folge mit mindestens `goal` richtigen und mindestens 90 % sicher.
 */
export function teilReadiness(questionIds, progressQuestions, exams = [], { size = 25, goal = 22 } = {}) {
  const sure = mastery(questionIds, progressQuestions).sure;
  const last3 = exams.slice(-3);
  const simsOk = last3.length === 3 && last3.every((x) => x.right / x.total >= goal / size);
  return { sure, last3, ready: simsOk && sure >= 0.9 };
}

/** Wie viele neue Fragen heute? Bei großem Wiederholungsstapel weniger (ab 200 fälligen keine). */
export function effectiveNewLimit(limit, dueCount) {
  if (dueCount <= BACKLOG_START) return limit;
  return Math.max(0, Math.round((limit * (2 * BACKLOG_START - dueCount)) / BACKLOG_START));
}

/** Empfehlung für neue Fragen pro Tag, damit vor dem Endspurt alles einmal gesehen ist. */
export function recommendedNewPerDay(newCount, examDate, today = dayString()) {
  if (!examDate || !newCount) return null;
  const days = daysBetween(today, examDate) - FINAL_DAYS;
  return days > 0 ? Math.ceil(newCount / days) : newCount;
}

/** Lernserie: aufeinanderfolgende Tage mit Antworten bis heute (oder gestern, wenn heute noch nichts war). */
export function streak(activity, today = dayString()) {
  const active = (day) => (activity[day]?.n ?? 0) > 0;
  let day = active(today) ? today : addDays(today, -1);
  let n = 0;
  while (active(day)) {
    n += 1;
    day = addDays(day, -1);
  }
  return n;
}
