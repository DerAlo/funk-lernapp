// Prüft ein Inhaltspaket auf innere Stimmigkeit. Liefert Listen von Fehlern und Warnungen.

const TEILE = new Set(['V', 'B', 'N', 'E', 'A']);
const CALC = new Set(['rechnen', 'zahlenwissen', 'nein']);

export function validateContent(content, formelIndex = null) {
  const errors = [];
  const warnings = [];
  const questions = content.questions ?? {};
  const sectionList = Array.isArray(content.sections) ? content.sections : Object.values(content.sections ?? {});
  const sections = new Map(sectionList.map((s) => [s.id, s]));
  const fsIds = formelIndex ? new Set(Object.keys(formelIndex.formulas ?? {})) : null;
  const inSection = new Map();

  if (!content.paths?.length) errors.push('content.paths fehlt oder ist leer');
  for (const s of sections.values()) {
    for (const qid of s.questionIds ?? []) {
      if (!questions[qid]) errors.push(`Abschnitt ${s.id}: Frage ${qid} fehlt`);
      else if (questions[qid].section !== s.id) errors.push(`Frage ${qid}: section=${questions[qid].section}, steht aber in ${s.id}`);
      if (inSection.has(qid)) errors.push(`Frage ${qid} steht in ${inSection.get(qid)} und ${s.id}`);
      inSection.set(qid, s.id);
    }
  }
  for (const p of content.paths ?? []) {
    if (!p.teile?.length || p.teile.some((t) => !TEILE.has(t))) errors.push(`Pfad ${p.id}: ungültige teile`);
    const seen = new Set();
    for (const ch of p.chapters ?? []) {
      for (const sid of ch.sections ?? []) {
        if (!sections.has(sid)) errors.push(`Pfad ${p.id}, Kapitel ${ch.id}: Abschnitt ${sid} fehlt`);
        if (seen.has(sid)) errors.push(`Pfad ${p.id}: Abschnitt ${sid} kommt doppelt vor`);
        seen.add(sid);
      }
    }
  }
  for (const [id, q] of Object.entries(questions)) {
    if (q.id !== id) errors.push(`Frage ${id}: id-Feld passt nicht (${q.id})`);
    if (!inSection.has(id)) warnings.push(`Frage ${id}: keinem Abschnitt zugeordnet`);
    if (!TEILE.has(q.teil)) errors.push(`Frage ${id}: unbekannter Prüfungsteil ${q.teil}`);
    if (!Array.isArray(q.answers) || q.answers.length !== 4) errors.push(`Frage ${id}: braucht genau 4 Antworten`);
    if (q.answerImages && q.answerImages.length !== 4) errors.push(`Frage ${id}: answerImages braucht 4 Einträge`);
    if (typeof q.isCalc === 'string' && !CALC.has(q.isCalc)) errors.push(`Frage ${id}: isCalc ${q.isCalc} unbekannt`);
    for (const f of q.formulas ?? []) {
      const fsId = typeof f === 'string' ? f : f.fs_id;
      const formula = formelIndex?.formulas?.[fsId];
      if (fsIds && !formula) warnings.push(`Frage ${id}: Formel ${fsId} nicht in der Formelsammlung`);
      if (formula && f.teilformel != null && !formula.teil?.[f.teilformel]) warnings.push(`Frage ${id}: Teilformel ${f.teilformel} von ${fsId} fehlt`);
    }
    if (q.reviewed === false && !q.raw?.length && !q.explanation) warnings.push(`Frage ${id}: ungeprüft und ohne Rohtexte`);
  }
  return { errors, warnings };
}
