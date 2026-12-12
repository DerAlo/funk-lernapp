// Einziger Zugriffspunkt auf das entschlüsselte Inhaltspaket. Ändert sich das Format, nur hier anpassen.
//
// Paket (Kurzform, Details im README):
// { version, builtAt, quellenvermerk[], lernplanMd, sources?{key:{title,url}},
//   paths:    [{ id, title, description, teile[], chapters: [{ id, title, abstract, sections: [sectionId] }] }],
//   sections: { id: { id, chapter, title, lessonHtml, kernpunkte[md], merkhilfen[{md,source}], lernhinweis, formulas?[{fs_id,teilformel}], questionIds[], paths[] } },
//   questions:{ id: { id, teil, chapter, section, text, answers[4] (0 = richtig), image, answerImages,
//                     isCalc ('rechnen'|'zahlenwissen'|'nein'), formulas[{fs_id, teilformel}], kernaussage, explanation,
//                     solution, mnemonics[{md,source}], tips[{md,source}], hint, sources[], reviewed, raw[{source, md|html}] } } }

export const TEILE = { V: 'Vorschriften', B: 'Betrieb', N: 'Technik N', E: 'Technik E', A: 'Technik A' };
export const EXAM = { size: 25, pass: 19, goal: 22, minutes: { V: 45, B: 45, N: 45, E: 45, A: 60 } };

const SOURCE_LABELS = { '50ohm': '50ohm', '12db': '12dB', funklehrer: 'Funklehrer', lichtblick: 'Lichtblick', kruecken: 'Krücken', eigene: 'eigene' };

function normalizeQuestion(q) {
  return {
    ...q,
    calcKind: typeof q.isCalc === 'string' ? q.isCalc : q.isCalc ? 'rechnen' : 'nein',
    isCalc: q.isCalc === true || q.isCalc === 'rechnen',
    formulas: (q.formulas ?? []).map((f) => (typeof f === 'string' ? { fs_id: f, teilformel: null } : f)),
    mnemonics: q.mnemonics ?? [],
    tips: q.tips ?? [],
    sources: q.sources ?? [],
  };
}

const hasLesson = (s) => !!(s.lessonHtml || s.kernpunkte?.length || s.merkhilfen?.length || s.lernhinweis);

export function createContent(raw) {
  const questions = Object.fromEntries(Object.entries(raw.questions).map(([id, q]) => [id, normalizeQuestion(q)]));
  const sectionList = Array.isArray(raw.sections) ? raw.sections : Object.values(raw.sections ?? {});
  const sections = new Map(sectionList.map((s) => [s.id, s]));
  const paths = raw.paths ?? [];
  const views = new Map();

  /** Sicht auf einen Lernpfad: Kapitel und Abschnitte in Pfadreihenfolge, Fragen nach Prüfungsteilen gefiltert. */
  function forPath(pathId) {
    if (views.has(pathId)) return views.get(pathId);
    const path = paths.find((p) => p.id === pathId);
    if (!path) return null;
    const teile = new Set(path.teile);
    const chapterOf = new Map();
    const chapters = path.chapters
      .map((ch) => {
        const secs = ch.sections
          .map((sid) => sections.get(sid))
          .filter(Boolean)
          .map((s) => {
            const questionIds = (s.questionIds ?? []).filter((id) => questions[id] && teile.has(questions[id].teil));
            const lessonInPath = !s.paths || s.paths.includes(pathId);
            return { section: s, questionIds, showLesson: hasLesson(s) && (questionIds.length > 0 || lessonInPath) };
          })
          .filter((x) => x.questionIds.length || x.showLesson);
        const questionIds = secs.flatMap((x) => x.questionIds);
        for (const id of questionIds) chapterOf.set(id, ch.id);
        return { ...ch, sections: secs, questionIds };
      })
      .filter((ch) => ch.sections.length);
    const chapterIndex = new Map(chapters.map((c, i) => [c.id, i]));
    const questionIds = [...chapterOf.keys()];
    const position = new Map(questionIds.map((id, i) => [id, i]));
    const teilIds = (t) => Object.keys(questions).filter((id) => questions[id].teil === t);
    const view = {
      id: path.id,
      title: path.title,
      description: path.description,
      abstract: path.abstract,
      url: path.url,
      teile: path.teile,
      chapters,
      questionIds,
      question: (id) => questions[id],
      chapter: (id) => chapters[chapterIndex.get(id)],
      chapterOf: (qid) => chapterOf.get(qid),
      /** Sortiert Fragen-IDs in Pfadreihenfolge. */
      order: (ids) => [...ids].sort((a, b) => (position.get(a) ?? Infinity) - (position.get(b) ?? Infinity)),
      teilQuestionIds: teilIds,
    };
    views.set(pathId, view);
    return view;
  }

  return {
    version: raw.version,
    builtAt: raw.builtAt,
    quellenvermerk: raw.quellenvermerk ?? [],
    lernplanMd: raw.lernplanMd ?? '',
    paths,
    forPath,
    question: (id) => questions[id],
    section: (id) => sections.get(id),
    /** Hat der Abschnitt eine Lektion (Lehrtext, Kernpunkte, Merkhilfen oder Lernhinweis)? */
    hasLesson: (id) => !!sections.get(id) && hasLesson(sections.get(id)),
    sourceLabel: (key) => raw.sources?.[key]?.title ?? SOURCE_LABELS[String(key).toLowerCase()] ?? key,
    sourceUrl: (key) => raw.sources?.[key]?.url ?? null,
    sources: raw.sources ?? {},
  };
}

/** Bildangabe aus dem Paket (SVG-Text, data:-URI oder Pfad relativ zu docs/) als img-src. */
export function imageSrc(image) {
  if (!image) return null;
  const trimmed = image.trimStart();
  if (trimmed.startsWith('<')) return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(trimmed)}`;
  return image;
}
