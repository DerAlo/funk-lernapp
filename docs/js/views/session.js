// Ablauf aller Lernmodi mit Fehler-Schleife: falsch beantwortete Fragen kommen nach 3 bis 6 anderen erneut.
// learn: Lernpfad (flow.nextLearnStep); review/calc/weak/chapter/practice: feste Schrittliste; exam: Teilsimulation.
import { EXAM, TEILE } from '../content.js';
import { clear, h } from '../dom.js';
import { calcQueue, chapterSteps, examQueue, nextLearnStep, reviewQueue, sectionFormulas, weakQueue } from '../flow.js';
import { formulaCards } from '../formula-cards.js';
import { mdInline, mdToHtml } from '../md.js';
import { chapterMark, sectionMark } from '../store.js';
import { countStates, dayString, mastery, stageInfo, stageText } from '../srs.js';
import { renderQuestion } from './question.js';
import { pageHeader, stackBar } from './widgets.js';

const LABELS = { review: 'Wiederholung', retry: 'Noch einmal', calc: 'Rechenblock' };
const TITLES = { learn: 'Lernen', review: 'Wiederholen', calc: 'Rechenaufgaben', weak: 'Schwachstellen', practice: 'Fehler wiederholen' };

export function toast(text) {
  const el = h('div', { class: 'toast', role: 'status', text });
  document.body.append(el);
  setTimeout(() => el.remove(), 3500);
}

const questionSteps = (ids, reason) => ids.map((id) => ({ type: 'question', id, reason }));

export function renderSession(main, ctx, { mode, chapterId, teil }) {
  const { store, tools } = ctx;
  const pv = ctx.pathView();
  let steps = null;
  if (mode === 'chapter') {
    if (!pv.chapter(chapterId)) {
      main.append(pageHeader('Kapitel nicht gefunden'), h('a', { class: 'btn', href: '#/kapitel', text: 'Zur Kapitelliste' }));
      return null;
    }
    steps = chapterSteps(pv, store.progress, chapterId);
  } else if (mode === 'review') steps = questionSteps(reviewQueue(pv, store.progress, { random: Math.random }), 'review');
  else if (mode === 'calc') steps = questionSteps(calcQueue(pv, store.progress));
  else if (mode === 'weak') steps = questionSteps(weakQueue(pv, store.progress));
  else if (mode === 'exam') steps = questionSteps(examQueue(pv, teil, EXAM.size));

  const title = mode === 'chapter' ? pv.chapter(chapterId).title : mode === 'exam' ? `Simulation ${TEILE[teil]}` : TITLES[mode];
  const heading = h('h1', { text: title });
  const status = h('span', { class: 'session-status muted' });
  const body = h('div', { class: 'session-body' });
  main.append(h('div', { class: 'session-head' }, heading, status, h('a', { class: 'btn small quiet', href: '#/', text: 'Beenden' })), body);

  let index = 0;
  let results = []; // { id, correct }
  let retries = []; // { id, after }
  let answered = 0;
  let lastWasReview = false;
  let ignoreLimit = false;
  const calcIntroShown = new Set();
  let view = null;
  let timer = null;

  const snapshot = (progress) => {
    const m = mastery(pv.questionIds, progress.questions);
    return { path: pv.id, m: m.value, seen: m.seen, sure: m.sure };
  };

  function show(...nodes) {
    view?.destroy?.();
    view = null;
    clear(body).append(...nodes.filter(Boolean));
    window.scrollTo(0, 0);
  }

  function baseStep() {
    if (mode === 'learn') {
      const settings = { calcMode: store.setting('calcMode'), newPerDay: store.setting('newPerDay') };
      const { step, defer } = nextLearnStep(pv, store.progress, settings, { lastWasReview, ignoreLimit });
      for (const id of defer) store.setDeferred(id, true);
      if (defer.length) toast(`${defer.length} Rechenaufgabe${defer.length > 1 ? 'n' : ''} für später zurückgestellt`);
      return step;
    }
    return index < steps.length ? steps[index++] : { type: 'end' };
  }

  function nextStep() {
    const dueRetry = retries.findIndex((r) => r.after <= answered);
    if (dueRetry >= 0) return { type: 'question', id: retries.splice(dueRetry, 1)[0].id, reason: 'retry' };
    const step = baseStep();
    if (step.type !== 'question' && step.type !== 'lesson' && retries.length) {
      // Vor Abschluss erst die offenen Fehler; der Abschlussschritt wird danach neu ermittelt.
      return { type: 'question', id: retries.shift().id, reason: 'retry' };
    }
    return step;
  }

  function next() {
    const step = nextStep();
    if (step.type === 'lesson') return showLesson(step);
    if (step.type === 'question') {
      if (step.reason === 'calc' && !calcIntroShown.has(pv.chapterOf(step.id))) return showCalcIntro(step);
      return showQuestion(step.id, step.reason);
    }
    if (step.type === 'summary') return showSummary(pv.chapter(step.chapterId));
    if (step.type === 'limit') return showLimit(step.newToday);
    return mode === 'exam' ? finishExam() : showEnd(step.type === 'done');
  }

  function updateStatus(id) {
    if (mode === 'learn') {
      const ch = pv.chapter(pv.chapterOf(id));
      const s = countStates(ch.questionIds, store.progress.questions);
      status.textContent = `${ch.title} · ${s.total - s.new} von ${s.total}`;
    } else if (mode !== 'exam') {
      status.textContent = `${Math.min(index, steps.length)} / ${steps.length}${retries.length ? ` · ${retries.length} offen` : ''}`;
    }
  }

  // ---- Lektion ----

  function showLesson({ sectionId, chapterId: chId, first }) {
    const s = ctx.content.section(sectionId);
    const ch = pv.chapter(chId ?? pv.chapterOf(s.questionIds?.[0]));
    const ids = ch?.sections.find((x) => x.section.id === sectionId)?.questionIds ?? s.questionIds ?? [];
    const count = ids.length;
    // Formeln des Abschnitts: Vereinigung der Formeln seiner Fragen; der Arbeitsplatz springt zur ersten.
    const formulas = sectionFormulas(ids.map((id) => pv.question(id) ?? ctx.content.question(id)));
    tools.attach(null, { formulas });
    status.textContent = ch ? ch.title : '';
    show(
      h(
        'article',
        { class: 'card lesson' },
        h('p', { class: 'eyebrow', text: ch ? `Lektion · ${ch.title}` : 'Lektion' }),
        first && ch?.abstract && h('div', { class: 'abstract', html: mdToHtml(ch.abstract) }),
        h('h2', { text: s.title }),
        s.lernhinweis && h('div', { class: 'lernhinweis', html: mdToHtml(s.lernhinweis) }),
        s.lessonHtml && h('div', { class: 'prose', html: s.lessonHtml }),
        formulas.length > 0 && formulaCards(formulas, tools, store.setting('formulaCards')),
        (s.kernpunkte?.length > 0 || s.merkhilfen?.length > 0) &&
          h(
            'section',
            { class: 'key-card' },
            s.kernpunkte?.length > 0 && h('h3', { text: 'Kernpunkte' }),
            s.kernpunkte?.length > 0 && h('ul', { class: 'kernpunkte' }, s.kernpunkte.map((k) => h('li', { html: mdToHtml(k) }))),
            ...(s.merkhilfen ?? []).map((m) => h('div', { class: 'mnemonic' }, h('span', { class: 'mnemonic-label', text: 'Merkhilfe' }), h('div', { html: mdToHtml(m.md) }))),
          ),
        h(
          'div',
          { class: 'actions' },
          h('button', {
            class: 'btn primary',
            type: 'button',
            text: count ? `Zu den Fragen (${count})` : 'Weiter',
            onclick: () => {
              store.mark(sectionMark(sectionId), 'lessonAt');
              next();
            },
          }),
        ),
      ),
    );
  }

  function showCalcIntro(step) {
    const chId = pv.chapterOf(step.id);
    const ch = pv.chapter(chId);
    calcIntroShown.add(chId);
    const open = ch.questionIds.filter((id) => pv.question(id).isCalc && !store.entry(id)?.seen).length;
    tools.attach(null);
    show(
      h(
        'article',
        { class: 'card' },
        h('p', { class: 'eyebrow', text: ch.title }),
        h('h2', { text: 'Rechenblock' }),
        h('p', { text: `${open} Rechenaufgabe${open === 1 ? '' : 'n'} aus diesem Kapitel am Stück. Gegeben und Gesucht notieren, Formel aufschlagen, mit Präfixen rechnen.` }),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', text: 'Los', onclick: () => showQuestion(step.id, step.reason) })),
      ),
    );
  }

  // ---- Frage ----

  function showQuestion(id, reason) {
    const q = pv.question(id);
    tools.attach(q);
    updateStatus(id);
    const isRetry = reason === 'retry';
    const card = renderQuestion(q, ctx, {
      exam: mode === 'exam',
      label: LABELS[reason],
      onAnswer: (r) => {
        answered += 1;
        if (!isRetry) results.push({ id, correct: r.correct });
        if (mode === 'exam') return null;
        const before = store.entry(id) ?? {};
        store.recordAnswer(id, { ...r, retry: isRetry }, { snapshot });
        if (!r.correct) retries.push({ id, after: answered + 3 + Math.floor(Math.random() * 4) });
        return stageText(stageInfo(before, store.entry(id), dayString()));
      },
      onNext: () => {
        lastWasReview = reason === 'review';
        next();
      },
      onDefer:
        mode === 'calc' || mode === 'exam'
          ? null
          : () => {
              store.setDeferred(id, true);
              toast('Zurückgestellt: kommt im Modus „Rechenaufgaben“');
              next();
            },
      onSkip:
        mode === 'exam'
          ? () => {
              steps.push(steps[index - 1]);
              next();
            }
          : null,
    });
    show(card.el);
    view = card;
  }

  // ---- Abschlüsse ----

  function resultLine(list = results) {
    const right = list.filter((r) => r.correct).length;
    return h('p', { class: 'big-numbers' }, h('span', {}, h('strong', { text: right }), ' richtig'), h('span', {}, h('strong', { text: list.length - right }), ' falsch'));
  }

  const wrongIds = (list = results) => [...new Set(list.filter((r) => !r.correct).map((r) => r.id))];

  function wrongList(list = results) {
    const ids = wrongIds(list);
    if (!ids.length) return null;
    return h(
      'section',
      { class: 'card' },
      h('h2', { text: 'Falsch beantwortet' }),
      h('ul', { class: 'wrong-list' }, ids.map((id) => h('li', {}, h('strong', { text: `${id} ` }), h('span', { html: mdInline(pv.question(id).text) })))),
    );
  }

  function practice(ids) {
    mode = 'practice';
    heading.textContent = TITLES.practice;
    steps = questionSteps(ids);
    index = 0;
    results = [];
    retries = [];
    next();
  }

  function chapterRecap(ch, ...buttons) {
    const s = countStates(ch.questionIds, store.progress.questions);
    const points = ch.sections.flatMap((x) => x.section.kernpunkte ?? []);
    return [
      h(
        'article',
        { class: 'card summary' },
        h('p', { class: 'eyebrow', text: 'Kapitelabschluss' }),
        h('h2', { text: ch.title }),
        results.length > 0 && resultLine(),
        stackBar(s, ch.title),
        h('p', { class: 'muted small', text: `${s.sure} sicher · ${s.learned} gelernt · ${s.new} neu${s.deferred ? ` · ${s.deferred} zurückgestellt` : ''}` }),
        points.length > 0 && h('section', { class: 'key-card' }, h('h3', { text: 'Das Wichtigste' }), h('ul', { class: 'kernpunkte' }, points.map((k) => h('li', { html: mdToHtml(k) })))),
        h('div', { class: 'actions' }, ...buttons),
      ),
      wrongList(),
    ];
  }

  function showSummary(ch) {
    tools.detach();
    status.textContent = '';
    results = results.filter((r) => pv.chapterOf(r.id) === ch.id);
    show(
      ...chapterRecap(
        ch,
        h('button', {
          class: 'btn primary',
          type: 'button',
          text: 'Weiter zum nächsten Kapitel',
          onclick: () => {
            store.mark(chapterMark(pv.id, ch.id), 'doneAt');
            results = [];
            next();
          },
        }),
        h('a', { class: 'btn', href: `#/kapitel/${encodeURIComponent(ch.id)}`, text: 'Kapitel noch einmal üben' }),
      ),
    );
  }

  function showLimit(newToday) {
    tools.detach();
    status.textContent = '';
    show(
      h(
        'article',
        { class: 'card summary' },
        h('h2', { text: 'Tagesziel erreicht' }),
        h('p', { text: `Heute ${newToday} neue Fragen. Morgen geht es weiter, dann sind auch die ersten Wiederholungen fällig.` }),
        h(
          'div',
          { class: 'actions' },
          h('a', { class: 'btn primary', href: '#/', text: 'Zur Übersicht' }),
          h('button', {
            class: 'btn',
            type: 'button',
            text: 'Trotzdem weiterlernen',
            onclick: () => {
              ignoreLimit = true;
              next();
            },
          }),
        ),
      ),
    );
  }

  function showEnd(allDone) {
    tools.detach();
    status.textContent = '';
    const home = h('a', { class: 'btn', href: '#/', text: 'Zur Übersicht' });
    if (mode === 'chapter') return show(...chapterRecap(pv.chapter(chapterId), home));
    const messages = {
      learn: allDone ? 'Alle Kapitel dieses Lernpfads sind abgeschlossen und nichts ist fällig.' : 'Für heute ist nichts mehr offen.',
      review: results.length ? 'Alle fälligen Wiederholungen erledigt.' : 'Heute ist nichts fällig.',
      calc: results.length ? 'Alle zurückgestellten Rechenaufgaben erledigt.' : 'Keine Rechenaufgaben zurückgestellt.',
      weak: results.length ? 'Schwachstellen durchgearbeitet.' : 'Keine Schwachstellen: Alles Gesehene sitzt.',
      practice: 'Fehler wiederholt.',
    };
    show(h('article', { class: 'card summary' }, h('h2', { text: 'Fertig' }), h('p', { text: messages[mode] }), results.length > 0 && resultLine(), h('div', { class: 'actions' }, home)), wrongList());
  }

  // ---- Prüfungssimulation ----

  function startTimer() {
    const end = Date.now() + EXAM.minutes[teil] * 60000;
    const tick = () => {
      const left = Math.max(0, end - Date.now());
      status.textContent = `Frage ${Math.min(results.length + 1, steps.length)} von ${new Set(steps.map((x) => x.id)).size} · noch ${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
      if (!left) finishExam();
    };
    tick();
    timer = setInterval(tick, 1000);
  }

  let finished = false;
  function finishExam() {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    timer = null;
    tools.detach();
    const answeredIds = new Set(results.map((r) => r.id));
    const all = [...results, ...steps.filter((s) => !answeredIds.has(s.id)).map((s) => ({ id: s.id, correct: false }))];
    const unique = [...new Map(all.map((r) => [r.id, r])).values()];
    const right = unique.filter((r) => r.correct).length;
    const total = unique.length;
    store.addExam(teil, { right, total });
    const passed = right >= Math.ceil((EXAM.pass / EXAM.size) * total);
    status.textContent = '';
    show(
      h(
        'article',
        { class: 'card summary' },
        h('p', { class: 'eyebrow', text: `Prüfungssimulation ${TEILE[teil]}` }),
        h('h2', { text: `${right} von ${total} richtig` }),
        h('p', {}, h('span', { class: `tag ${passed ? 'ok' : 'bad'}`, text: passed ? 'bestanden' : 'nicht bestanden' }), ` Bestanden ab ${EXAM.pass} von ${EXAM.size}, Ziel für die Prüfungsreife ${EXAM.goal}.`),
        h(
          'div',
          { class: 'actions' },
          wrongIds(all).length > 0 && h('button', { class: 'btn primary', type: 'button', text: 'Falsche jetzt wiederholen', onclick: () => practice(wrongIds(all)) }),
          h('a', { class: 'btn', href: '#/pruefung', text: 'Zur Prüfungsübersicht' }),
        ),
      ),
      wrongList(all),
    );
  }

  if (mode === 'exam') startTimer();
  next();
  return () => {
    clearInterval(timer);
    view?.destroy?.();
    tools.detach();
  };
}
