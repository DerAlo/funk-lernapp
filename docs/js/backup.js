// Sicherung des Fortschritts: Export/Import als Datei, Notfallkopien, Wiederherstellen älterer Stände.
// Reine Funktionen ohne DOM, damit sie in node:test laufen.
import { newEntry } from './srs.js';
import { emptyProgress, mergeProgress, normalizeProgress } from './store.js';

export const EXPORT_KIND = 'funk-a-progress';

/** Dateiname und Inhalt für den Export. */
export function exportFile(progress, userName, now = Date.now()) {
  const day = new Date(now).toISOString().slice(0, 10);
  const safeName = String(userName ?? 'nutzer').toLowerCase().replace(/[^a-z0-9äöüß_-]+/g, '-').replace(/^-+|-+$/g, '') || 'nutzer';
  const payload = { kind: EXPORT_KIND, version: 1, exportedAt: now, user: userName ?? null, progress };
  return { name: `funk-a-fortschritt-${safeName}-${day}.json`, text: JSON.stringify(payload, null, 1) };
}

/**
 * Liest eine Sicherungsdatei: Export dieser App oder eine rohe Fortschrittsdatei (z. B. aus dem Gist).
 * Liefert { progress, exportedAt, user }; wirft bei allem anderen.
 */
export function parseImport(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Die Datei ist kein gültiges JSON.');
  }
  if (data?.kind === EXPORT_KIND && data.progress && typeof data.progress === 'object') {
    return { progress: normalizeProgress(data.progress), exportedAt: data.exportedAt ?? null, user: data.user ?? null };
  }
  if (data && typeof data === 'object' && data.questions && typeof data.questions === 'object' && !Array.isArray(data.questions)) {
    return { progress: normalizeProgress(data), exportedAt: null, user: null };
  }
  throw new Error('Das ist keine Fortschrittsdatei dieser App.');
}

/** Kurzbeschreibung eines Stands: gesehene Fragen und jüngste Änderung. */
export function summarize(progress) {
  const p = progress ?? emptyProgress();
  let seen = 0;
  let lastAt = 0;
  for (const e of Object.values(p.questions ?? {})) {
    if (e?.seen > 0) seen += 1;
    lastAt = Math.max(lastAt, e?.updatedAt ?? 0);
  }
  for (const group of [p.settings, p.marks, p.notes, p.history]) {
    for (const e of Object.values(group ?? {})) lastAt = Math.max(lastAt, e?.updatedAt ?? 0);
  }
  return { seen, lastAt: lastAt || null };
}

/**
 * Ersetzt den aktuellen Stand durch einen älteren so, dass der Ersatz beim Zusammenführen mit anderen
 * Geräten gewinnt: Alle Einträge des älteren Stands bekommen updatedAt = now, Einträge, die nur im
 * aktuellen Stand stehen, werden mit now zurückgesetzt (Frage ungesehen, Markierung/Notiz leer).
 * Tagesaktivität, Prüfungen und Meldungen bleiben vereinigt (reine Statistik).
 */
export function replaceProgress(current, restored, now = Date.now()) {
  const cur = normalizeProgress(current);
  const old = normalizeProgress(restored);
  const stamp = (group) => Object.fromEntries(Object.entries(group).map(([k, v]) => [k, { ...v, updatedAt: now }]));
  const out = {
    ...mergeProgress(cur, old),
    questions: stamp(old.questions),
    settings: { ...cur.settings, ...stamp(old.settings) },
    marks: stamp(old.marks),
    notes: stamp(old.notes),
    history: { ...cur.history, ...stamp(old.history) },
  };
  for (const id of Object.keys(cur.questions)) out.questions[id] ??= { ...newEntry(), updatedAt: now };
  for (const k of Object.keys(cur.marks)) out.marks[k] ??= { updatedAt: now };
  for (const k of Object.keys(cur.notes)) out.notes[k] ??= { text: '', updatedAt: now };
  return out;
}
