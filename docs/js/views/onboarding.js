// Pfadwahl: beim ersten Start („Was hast du vor?“) und in den Einstellungen.
import { TEILE } from '../content.js';
import { h } from '../dom.js';

/** Liste der Lernpfade als Auswahlkarten. onChoose(pathId). */
export function pathChooser(ctx, onChoose) {
  const currentId = ctx.store.setting('path');
  return h(
    'div',
    { class: 'path-list' },
    ctx.content.paths.map((p) => {
      const count = ctx.content.forPath(p.id).questionIds.length;
      return h(
        'button',
        { type: 'button', class: `path-card${p.id === currentId ? ' current' : ''}`, 'aria-pressed': String(p.id === currentId), onclick: () => onChoose(p.id) },
        h('strong', { text: p.title }),
        h('span', { class: 'muted small', text: p.abstract ?? p.description }),
        h('span', { class: 'small', text: `${p.teile.map((t) => TEILE[t]).join(', ')} · ${count} Fragen` }),
      );
    }),
  );
}

export function renderOnboarding(main, ctx, onDone) {
  main.append(
    h(
      'section',
      { class: 'card onboarding' },
      h('h1', { text: 'Was hast du vor?' }),
      h('p', { class: 'muted', text: 'Wähle deinen Weg zur Prüfung. Er bestimmt Reihenfolge, Kapitel und Prüfungsteile. Du kannst ihn später in den Einstellungen ändern; dein Fortschritt je Frage bleibt erhalten.' }),
      pathChooser(ctx, (id) => {
        ctx.store.setSetting('path', id);
        onDone();
      }),
    ),
  );
}
