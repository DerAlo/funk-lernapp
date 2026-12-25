// Planung des Lernflusses und der Übungsmodi über einer Pfadsicht (content.forPath). Reine Funktionen.
import { chapterMark, sectionMark } from './store.js';
import { dayString, effectiveNewLimit, isDue, isSeen, isWeak } from './srs.js';

export function shuffle(list, random = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function treatedChapters(pv, progress) {
  return new Set(
    pv.chapters
      .filter(
        (ch) =>
          progress.marks[chapterMark(pv.id, ch.id)]?.doneAt ||
          ch.sections.some((s) => progress.marks[sectionMark(s.section.id)]?.lessonAt) ||
          ch.questionIds.some((id) => isSeen(progress.questions[id])),
      )
      .map((ch) => ch.id),
  );
}

/** Erstes Kapitel des Pfads, das noch nicht abgeschlossen ist. */
export function currentChapter(pv, progress) {
  return pv.chapters.find((ch) => !progress.marks[chapterMark(pv.id, ch.id)]?.doneAt) ?? null;
}

/**
 * Fällige Wiederholungen; ohne random am längsten fällige zuerst, sonst gemischt.
 * skipDeferred: ohne die mit „Später rechnen“ zurückgestellten (die warten im Modus „Rechenaufgaben“).
 */
export function reviewQueue(pv, progress, { today = dayString(), chapters = null, random = null, skipDeferred = false } = {}) {
  const ids = pv.questionIds.filter(
    (id) => isDue(progress.questions[id], today) && (!chapters || chapters.has(pv.chapterOf(id))) && !(skipDeferred && progress.questions[id].deferred),
  );
  if (random) return shuffle(ids, random);
  return ids.sort((a, b) => progress.questions[a].due.localeCompare(progress.questions[b].due));
}

/** Zurückgestellte Rechenaufgaben in Pfadreihenfolge. */
export function calcQueue(pv, progress) {
  return pv.questionIds.filter((id) => progress.questions[id]?.deferred);
}

/** Heute beantwortete Fragen, die nicht neu waren (jede zählt einmal, egal in welchem Modus). */
export function reviewedToday(pv, progress, today = dayString()) {
  const answered = pv.questionIds.filter((id) => {
    const at = progress.questions[id]?.lastAnswer?.at;
    return at && dayString(at) === today;
  }).length;
  return Math.max(0, answered - (progress.activity[today]?.new ?? 0));
}

/**
 * Tageslimit für neue Fragen. Zum Rückstand zählen auch die heute schon wiederholten Fragen, sonst wäre die
 * Bremse bei großem Rückstand weg, sobald der Wiederholungsblock abgearbeitet ist.
 */
export function todaysNewLimit(pv, progress, newPerDay, today = dayString()) {
  return effectiveNewLimit(newPerDay, reviewQueue(pv, progress, { today }).length + reviewedToday(pv, progress, today));
}

/**
 * Schwachstellen: letzte Antwort falsch oder mit Hilfe/geraten (srs.isWeak). Häufigste Rückfälle zuerst,
 * dann meiste Fehler, sonst Pfadreihenfolge.
 */
export function weakQueue(pv, progress) {
  return pv.questionIds
    .map((id, i) => ({ id, i, e: progress.questions[id] }))
    .filter(({ e }) => isWeak(e))
    .sort((a, b) => (b.e.lapses ?? 0) - (a.e.lapses ?? 0) || (b.e.wrong ?? 0) - (a.e.wrong ?? 0) || a.i - b.i)
    .map(({ id }) => id);
}

/**
 * Formeln eines Abschnitts: Vereinigung der Formeln seiner Fragen, häufigste zuerst (bei Gleichstand in
 * Reihenfolge des ersten Vorkommens). Eine Teilformel bleibt nur, wenn alle Fragen dieselbe meinen.
 */
export function sectionFormulas(questions) {
  const byId = new Map();
  for (const q of questions) {
    for (const ref of new Map((q?.formulas ?? []).map((r) => [r.fs_id, r])).values()) {
      const x = byId.get(ref.fs_id) ?? { fs_id: ref.fs_id, n: 0, parts: new Set(), first: byId.size };
      x.n += 1;
      x.parts.add(ref.teilformel ?? null);
      byId.set(ref.fs_id, x);
    }
  }
  return [...byId.values()]
    .sort((a, b) => b.n - a.n || a.first - b.first)
    .map((x) => ({ fs_id: x.fs_id, teilformel: x.parts.size === 1 ? [...x.parts][0] : null }));
}

/** Freie Kapitelübung: je Abschnitt Lektion, dann Fragen (neue, fällige, dann nach Kasten). */
export function chapterSteps(pv, progress, chapterId, today = dayString()) {
  const ch = pv.chapter(chapterId);
  if (!ch) return [];
  const rank = (id) => {
    const e = progress.questions[id];
    if (!isSeen(e)) return -2;
    if (isDue(e, today)) return -1;
    return e.box;
  };
  return ch.sections.flatMap((s) => [
    ...(s.showLesson ? [{ type: 'lesson', sectionId: s.section.id, chapterId }] : []),
    ...s.questionIds
      .map((id, i) => ({ id, i, r: rank(id) }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map(({ id }) => ({ type: 'question', id })),
  ]);
}

/** Prüfungssimulation eines Teils: zufällige Fragen dieses Teils. */
export function examQueue(pv, teil, size = 25, random = Math.random) {
  return shuffle(pv.teilQuestionIds(teil), random).slice(0, size);
}

/**
 * Nächster Schritt im Lernfluss.
 * settings: { calcMode: 'sofort'|'kapitelende'|'gesammelt', newPerDay, dayRound, roundNew, roundReviews }
 * state: { ignoreLimit }
 * Fällige Wiederholungen kommen zuerst, am Block; erst danach geht es mit dem Neuen weiter.
 * Kurze Tagesrunde (dayRound): umgekehrt, erst roundNew neue, dann höchstens roundReviews Wiederholungen, dann
 * 'limit' mit round: true. Wer danach trotzdem weiterlernt (ignoreLimit), bekommt die normale Reihenfolge.
 * Liefert { step, defer }; defer = Rechenaufgaben, die jetzt zurückgestellt werden (Modus „gesammelt“).
 * step.type: 'question' (reason 'review'|'new'|'calc') | 'lesson' | 'summary' | 'limit' | 'done'
 */
export function nextLearnStep(pv, progress, settings, state = {}, today = dayString()) {
  const defer = [];
  const due = reviewQueue(pv, progress, { today, chapters: treatedChapters(pv, progress), skipDeferred: true });
  const review = due.length ? { type: 'question', id: due[0], reason: 'review' } : null;
  const newToday = progress.activity[today]?.new ?? 0;
  const round = !!settings.dayRound && !state.ignoreLimit;
  if (round && newToday >= settings.roundNew) {
    if (review && reviewedToday(pv, progress, today) < settings.roundReviews) return { step: review, defer };
    if (review || currentChapter(pv, progress)) return { step: { type: 'limit', newToday, round: true }, defer };
  }
  if (review && !round) return { step: review, defer };

  const ch = currentChapter(pv, progress);
  if (!ch) {
    // Tagesrunde ohne neuen Stoff: nur noch Wiederholungen bis zum Tagesmaß
    if (!review) return { step: { type: 'done' }, defer };
    const more = reviewedToday(pv, progress, today) < settings.roundReviews;
    return { step: more ? review : { type: 'limit', newToday, round: true }, defer };
  }

  const limitReached = !round && !state.ignoreLimit && newToday >= todaysNewLimit(pv, progress, settings.newPerDay, today);
  const limit = () => ({ step: { type: 'limit', newToday }, defer });
  const open = (id) => !isSeen(progress.questions[id]) && !progress.questions[id]?.deferred;

  for (const [i, s] of ch.sections.entries()) {
    if (s.showLesson && !progress.marks[sectionMark(s.section.id)]?.lessonAt) {
      if (limitReached) return limit();
      return { step: { type: 'lesson', sectionId: s.section.id, chapterId: ch.id, first: i === 0 }, defer };
    }
    for (const id of s.questionIds) {
      if (!open(id)) continue;
      const q = pv.question(id);
      if (q.isCalc && settings.calcMode === 'gesammelt') {
        defer.push(id);
        continue;
      }
      if (q.isCalc && settings.calcMode === 'kapitelende') continue;
      if (limitReached) return limit();
      return { step: { type: 'question', id, reason: 'new' }, defer };
    }
  }
  if (settings.calcMode === 'kapitelende') {
    const calc = ch.questionIds.find((id) => open(id) && pv.question(id).isCalc);
    if (calc) {
      if (limitReached) return limit();
      return { step: { type: 'question', id: calc, reason: 'calc' }, defer };
    }
  }
  return { step: { type: 'summary', chapterId: ch.id }, defer };
}
