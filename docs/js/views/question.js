// Eine Prüfungsfrage: Antworten (gemischt), Hilfe, Auswertung mit Kernaussage, Erklärung, Lösungsweg.
import { imageSrc } from '../content.js';
import { h, isTyping, setHtml } from '../dom.js';
import { shuffle } from '../flow.js';
import { formulaCards } from '../formula-cards.js';
import { mdInline, mdToHtml } from '../md.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const BOOK_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5z"/><path d="M12 6.5v13"/></svg>';

const md = (text, cls = '') => setHtml(h('div', { class: cls }), mdToHtml(text));

function figure(image, alt) {
  const src = imageSrc(image);
  return src && h('figure', { class: 'figure' }, h('img', { src, alt }));
}

export function sourceBadges(content, keys) {
  const list = (keys ?? []).filter(Boolean);
  if (!list.length) return null;
  return h(
    'p',
    { class: 'badges' },
    list.map((k) => {
      const url = content.sourceUrl(k);
      const label = content.sourceLabel(k);
      return url ? h('a', { class: 'badge', href: url, target: '_blank', rel: 'noopener', text: label }) : h('span', { class: 'badge', text: label });
    }),
  );
}

function noteList(content, title, notes) {
  if (!notes?.length) return null;
  return h(
    'section',
    { class: 'note-block' },
    h('h3', { text: title }),
    ...notes.map((n) => h('div', { class: 'note' }, md(n.md ?? n.html), sourceBadges(content, [n.source]))),
  );
}

const CALC_LABEL = /Im Rechner:\s*$/;

/**
 * Macht aus „Im Rechner: `…`“ (auch „**Im Rechner:** `…`“, so steht es im Inhalt) einen Knopf, der den Ausdruck
 * in den Rechner übernimmt. Direkt folgende weitere Ausdrücke („`a` und `b`“) werden ebenfalls Knöpfe.
 */
function linkCalculator(el, tools) {
  const button = (expr, label) =>
    h('button', { type: 'button', class: 'btn small calc-take', title: 'In den Rechner übernehmen', onclick: () => tools.useExpression(expr) }, label, h('code', { text: expr }));
  for (const code of el.querySelectorAll('code')) {
    let before = code.previousSibling;
    // „**Im Rechner:** `…`“: Leerzeichen, davor <strong>Im Rechner:</strong>
    if (before?.nodeType === Node.TEXT_NODE && !before.textContent.trim() && before.previousSibling?.nodeType === Node.ELEMENT_NODE) before = before.previousSibling;
    if (before && CALC_LABEL.test(before.textContent)) {
      const expr = code.textContent;
      if (before.nodeType === Node.TEXT_NODE) before.textContent = before.textContent.replace(CALC_LABEL, '');
      else before.remove();
      code.replaceWith(button(expr, 'Im Rechner: '));
      continue;
    }
    // weiterer Ausdruck direkt danach: „… und `20/3`“
    const prevButton = code.previousSibling?.previousSibling;
    if (code.previousSibling?.nodeType === Node.TEXT_NODE && /^\s*(und|oder|,)\s*$/.test(code.previousSibling.textContent) && prevButton?.classList?.contains('calc-take')) {
      code.replaceWith(button(code.textContent, ''));
    }
  }
  return el;
}

function explanationBlocks(q, ctx) {
  const { content, tools } = ctx;
  const unreviewed = q.reviewed === false;
  const fold = (title, open, ...body) => h('details', { class: 'fold', open }, h('summary', { text: title }), ...body);
  return [
    (q.kernaussage || q.mnemonics.length > 0) &&
      h(
        'section',
        { class: 'key-card' },
        q.kernaussage && md(q.kernaussage, 'kernaussage'),
        ...q.mnemonics.map((n) => h('div', { class: 'mnemonic' }, h('span', { class: 'mnemonic-label', text: 'Eselsbrücke' }), md(n.md ?? n.html), sourceBadges(content, [n.source]))),
      ),
    unreviewed && h('p', { class: 'unreviewed', text: 'Erklärung noch nicht geprüft' }),
    q.explanation && fold('Erklärung', true, md(q.explanation), sourceBadges(content, q.sources)),
    ...(unreviewed ? q.raw ?? [] : []).map((r, i) =>
      h(
        'details',
        { class: 'fold raw', open: i === 0 && !q.explanation },
        h('summary', {}, 'Rohtext ', h('span', { class: 'badge', text: content.sourceLabel(r.source) })),
        r.md != null ? md(r.md) : setHtml(h('div', { class: 'prose' }), r.html),
        r.url && h('p', { class: 'raw-link' }, h('a', { href: r.url, target: '_blank', rel: 'noopener', text: r.title ?? 'Quelle öffnen' })),
      ),
    ),
    q.solution && fold('Lösungsweg', false, linkCalculator(md(q.solution), tools)),
    ctx.store.note(q.id) && h('section', { class: 'own-note' }, h('h3', { text: 'Deine Notiz' }), h('p', { text: ctx.store.note(q.id) })),
    q.tips.length > 0 && fold('Tipps', false, ...q.tips.map((n) => h('div', { class: 'note' }, md(n.md ?? n.html), sourceBadges(content, [n.source])))),
    !q.explanation && !unreviewed && sourceBadges(content, q.sources),
  ];
}

const FEEDBACK_KINDS = ['Erklärung falsch', 'Unverständlich', 'Formel falsch zugeordnet', 'Eselsbrücke schlecht', 'Bild fehlt', 'Sonstiges'];

/** „⋯“: Inhalt melden (wird mit dem Fortschritt gesynct) und eigene Notiz zur Frage. */
function feedbackMenu(q, ctx) {
  const { store, content } = ctx;
  let kind = null;
  const text = h('textarea', { rows: '2', placeholder: 'Was stimmt nicht? (optional)' });
  const sent = h('p', { class: 'muted small', hidden: true, text: 'Danke, gemeldet.' });
  const chips = FEEDBACK_KINDS.map((k) =>
    h('button', {
      type: 'button',
      class: 'chip',
      'aria-pressed': 'false',
      text: k,
      onclick: (e) => {
        kind = k;
        for (const c of chips) c.setAttribute('aria-pressed', String(c === e.currentTarget));
      },
    }),
  );
  const note = h('textarea', { rows: '2', placeholder: 'Nur für dich, erscheint beim nächsten Mal unter der Erklärung', text: store.note(q.id) });
  note.addEventListener('change', () => store.setNote(q.id, note.value.trim()));
  return h(
    'details',
    { class: 'more-menu' },
    h('summary', { 'aria-label': 'Melden oder Notiz', title: 'Melden oder Notiz', text: '⋯' }),
    h(
      'div',
      { class: 'more-panel' },
      h('h3', { text: 'Inhalt melden' }),
      h('div', { class: 'chips' }, chips),
      text,
      h('button', {
        type: 'button',
        class: 'btn small',
        text: 'Melden',
        onclick: () => {
          if (!kind && !text.value.trim()) return;
          store.addFeedback({ qid: q.id, kind: kind ?? 'Sonstiges', text: text.value.trim(), contentVersion: content.version });
          text.value = '';
          sent.hidden = false;
        },
      }),
      sent,
      h('h3', { text: 'Eigene Notiz' }),
      note,
    ),
  );
}

/**
 * Baut die Fragekarte.
 * opts: exam (ohne Rückmeldung), label (Zusatzetikett), onAnswer({correct, assisted}) → optional Stufen-Text,
 *       onNext(), onDefer(), onSkip(), onLesson(knopf) (Lektion zum Abschnitt zeigen; ohne: kein Knopf)
 */
export function renderQuestion(q, ctx, { exam = false, label, onAnswer, onNext, onDefer, onSkip, onLesson }) {
  const { content, tools } = ctx;
  const order = shuffle([0, 1, 2, 3]);
  const section = content.section(q.section);
  let assisted = false;
  let answered = false;

  const hasHelp = !!(q.hint || q.mnemonics.length || q.tips.length);
  const helpBox = h(
    'div',
    { class: 'help-box', hidden: true },
    q.hint && h('section', { class: 'note-block' }, h('h3', { text: 'Hinweis' }), md(q.hint)),
    noteList(content, 'Eselsbrücken', q.mnemonics),
    noteList(content, 'Tipps', q.tips),
  );
  const feedback = h('p', { class: 'feedback', role: 'status', hidden: true });
  const explain = h('div', { class: 'explain', hidden: true });
  const nextButton = h('button', { class: 'btn primary', type: 'button', text: 'Weiter', onclick: () => onNext() });
  const nextRow = h('div', { class: 'next-row', hidden: true }, !exam && feedbackMenu(q, ctx), nextButton);
  const guessed = h('input', { type: 'checkbox' });

  const answerButtons = order.map((i, pos) =>
    h(
      'button',
      { class: 'answer', type: 'button', onclick: () => choose(pos) },
      h('span', { class: 'answer-letter', text: LETTERS[pos] }),
      h('span', { class: 'answer-body' }, h('span', { html: mdInline(q.answers[i]) }), q.answerImages && figure(q.answerImages[i], `Antwort ${LETTERS[pos]}`)),
    ),
  );

  const helpButton =
    !exam &&
    hasHelp &&
    h('button', {
      class: 'btn small',
      type: 'button',
      text: 'Hilfe',
      title: 'Hinweis und Eselsbrücke zeigen (Taste H). Die Frage zählt dann nur als gesehen.',
      onclick: () => {
        assisted = true;
        helpBox.hidden = false;
        helpButton.disabled = true;
      },
    });
  const deferButton = !exam && q.isCalc && onDefer && h('button', { class: 'btn small', type: 'button', text: 'Später rechnen', title: 'Taste S', onclick: () => onDefer() });
  const actions = h(
    'div',
    { class: 'q-actions' },
    helpButton,
    q.formulas.length > 0 && h('button', { class: 'btn small', type: 'button', text: 'Formel', onclick: () => tools.openFormula(q.formulas) }),
    deferButton,
    exam && onSkip && h('button', { class: 'btn small', type: 'button', text: 'Überspringen', onclick: () => onSkip() }),
    !exam && h('label', { class: 'check small' }, guessed, 'Ich rate'),
  );

  function choose(pos) {
    if (answered) return;
    answered = true;
    const correctPos = order.indexOf(0);
    const correct = pos === correctPos;
    const stage = onAnswer({ correct, assisted: assisted || guessed.checked });
    if (exam) return onNext();

    answerButtons.forEach((b, i) => {
      b.disabled = true;
      if (i === correctPos) b.classList.add('right');
      else if (i === pos) b.classList.add('wrong');
    });
    actions.hidden = true;
    helpBox.hidden = true;
    feedback.hidden = false;
    feedback.className = `feedback ${correct ? 'ok' : 'bad'}`;
    feedback.textContent = correct ? 'Richtig.' : `Leider falsch. Richtig ist ${LETTERS[correctPos]}. Die Frage kommt gleich noch einmal.`;
    if (stage) feedback.append(h('span', { class: 'srs-stage', text: stage }));
    explain.hidden = false;
    explain.append(...explanationBlocks(q, ctx).filter(Boolean));
    nextRow.hidden = false;
    nextButton.focus({ preventScroll: true });
    feedback.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function onKey(event) {
    if (isTyping(event) || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const pos = ['1', '2', '3', '4'].includes(key) ? Number(key) - 1 : ['a', 'b', 'c', 'd'].indexOf(key);
    if (!answered && pos >= 0) {
      event.preventDefault();
      choose(pos);
    } else if (answered && (key === 'enter' || key === ' ') && !document.activeElement?.matches?.('button, summary, a, input')) {
      event.preventDefault();
      onNext();
    } else if (!answered && key === 'h' && helpButton && !helpButton.disabled) {
      helpButton.click();
    } else if (!answered && key === 's' && deferButton) {
      deferButton.click();
    } else if (key === 'l' && lessonButton) {
      event.preventDefault();
      lessonButton.click();
    }
  }
  document.addEventListener('keydown', onKey);

  const meta = [q.id, section?.title, q.isCalc && 'Rechenaufgabe', label].filter(Boolean).join(' · ');
  const lessonButton =
    onLesson &&
    h(
      'button',
      {
        class: 'btn small lesson-open-button',
        type: 'button',
        title: `Lektion „${section?.title ?? ''}“ zeigen (Taste L). Zählt nicht als Hilfe.`,
        onclick: (e) => onLesson(e.currentTarget),
      },
      h('span', { class: 'lesson-icon', 'aria-hidden': 'true', html: BOOK_ICON }),
      'Lektion',
    );
  const el = h(
    'article',
    { class: 'card question' },
    h('div', { class: 'q-top' }, h('p', { class: 'eyebrow' }, meta, q.verified && h('span', { class: 'verified', title: 'Erklärung gegengeprüft', text: '✓' })), lessonButton),
    h('div', { class: 'q-text', html: mdToHtml(q.text) }),
    figure(q.image, 'Abbildung zur Frage'),
    q.formulas.length > 0 && formulaCards(q.formulas, tools, ctx.store.setting('formulaCards')),
    h('div', { class: 'answers' }, answerButtons),
    actions,
    helpBox,
    feedback,
    explain,
    nextRow,
  );
  return { el, destroy: () => document.removeEventListener('keydown', onKey) };
}
