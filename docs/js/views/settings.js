// Einstellungen: Lernpfad, Lernrhythmus, Werkzeuge, Synchronisation, Name und Gerät.
import { formatTime, h } from '../dom.js';
import { countStates, recommendedNewPerDay } from '../srs.js';
import { backupSection } from './backup.js';
import { pathChooser } from './onboarding.js';
import { pageHeader } from './widgets.js';

const TOGGLES = [
  ['autoFormula', 'Formelsammlung automatisch öffnen', 'Bei Rechenaufgaben springt die Formelsammlung auf die passende Formel (auf dem Handy wird der Tab markiert).'],
  ['formulaCards', 'Formel unter der Frage aufgeklappt', 'Der passende Ausschnitt aus der Formelsammlung steht gleich offen unter der Frage. Aus: zugeklappt, du klappst ihn selbst auf.'],
  ['compactNonCalc', 'Arbeitsplatz nur bei Rechenaufgaben (PC)', 'Bei anderen Fragen bleiben Formelsammlung, Rechner und Notizblock eingeklappt.'],
  ['mobileSplit', 'Geteilte Ansicht (Handy)', 'Frage oben, Werkzeug unten: Das Werkzeug-Sheet bleibt bei Fragen halb offen.'],
  ['notepadPerQuestion', 'Notizen je Frage merken', 'Der Notizblock speichert für jede Frage ein eigenes Blatt.'],
  ['notepadClearOnNext', 'Notizblock beim Fragewechsel leeren', 'Gilt für das gemeinsame Blatt, wenn Notizen nicht je Frage gemerkt werden.'],
];
const CALC_MODES = [
  ['sofort', 'sofort', 'Rechenaufgaben kommen im Lernfluss an ihrer Stelle.'],
  ['kapitelende', 'am Kapitelende', 'Die Rechenaufgaben eines Kapitels kommen gesammelt als Rechenblock am Kapitelende (empfohlen).'],
  ['gesammelt', 'gesammelt', 'Alle Rechenaufgaben werden zurückgestellt und im Modus „Rechenaufgaben“ bearbeitet.'],
];

function syncText(status) {
  switch (status.state) {
    case 'local':
      return 'Kein Gist eingerichtet: Der Fortschritt bleibt auf diesem Gerät.';
    case 'syncing':
      return 'Synchronisiert gerade …';
    case 'ok':
      return `Zuletzt synchronisiert um ${formatTime(status.at)}.`;
    case 'offline':
      return `Offline: Der Fortschritt bleibt auf diesem Gerät und wird abgeglichen, sobald wieder Netz da ist.${status.lastOk ? ` Zuletzt synchronisiert um ${formatTime(status.lastOk)}.` : ''}`;
    default:
      return `Letzter Versuch fehlgeschlagen (${status.message}). Neuer Versuch folgt automatisch.`;
  }
}

export function renderSettings(main, ctx) {
  const { store, user } = ctx;
  const pv = ctx.pathView();

  const toggles = TOGGLES.map(([name, label, hint]) =>
    h(
      'label',
      { class: 'toggle' },
      h('input', { type: 'checkbox', role: 'switch', checked: store.setting(name), onchange: (e) => store.setSetting(name, e.target.checked) }),
      h('span', {}, h('strong', { text: label }), h('span', { class: 'muted small', text: hint })),
    ),
  );

  const calcModes = h(
    'fieldset',
    { class: 'choices' },
    h('legend', { text: 'Rechenaufgaben' }),
    CALC_MODES.map(([value, label, hint]) =>
      h(
        'label',
        { class: 'choice' },
        h('input', { type: 'radio', name: 'calcMode', value, checked: store.setting('calcMode') === value, onchange: () => store.setSetting('calcMode', value) }),
        h('span', {}, h('strong', { text: label }), h('span', { class: 'muted small', text: hint })),
      ),
    ),
  );

  const recommendation = h('span', { class: 'muted small' });
  const updateRecommendation = () => {
    const n = recommendedNewPerDay(countStates(pv.questionIds, store.progress.questions).new, store.setting('examDate'));
    recommendation.textContent = n != null ? `Empfohlen für deinen Prüfungstermin: ${n} pro Tag.` : 'Ab mehr als 100 fälligen Wiederholungen gibt es weniger neue Fragen.';
  };
  updateRecommendation();

  const roundField = (name, label, max) =>
    h(
      'label',
      { class: 'field inline' },
      label,
      h('input', {
        type: 'number',
        min: '0',
        max: String(max),
        inputmode: 'numeric',
        value: String(store.setting(name)),
        onchange: (e) => {
          const n = Math.max(0, Math.min(max, Math.round(Number(e.target.value) || 0)));
          e.target.value = String(n);
          store.setSetting(name, n);
        },
      }),
    );
  const roundFields = h('div', {}, roundField('roundNew', 'Neue Fragen je Tagesrunde', 100), roundField('roundReviews', 'Wiederholungen je Tagesrunde (höchstens)', 300));
  const showRhythm = () => {
    roundFields.hidden = !store.setting('dayRound');
    numberField.hidden = !!store.setting('dayRound');
  };
  const roundToggle = h(
    'label',
    { class: 'toggle' },
    h('input', {
      type: 'checkbox',
      role: 'switch',
      checked: store.setting('dayRound'),
      onchange: (e) => {
        store.setSetting('dayRound', e.target.checked);
        showRhythm();
      },
    }),
    h('span', {}, h('strong', { text: 'Kurze Tagesrunde' }), h('span', { class: 'muted small', text: 'Erst neue Fragen, dann eine begrenzte Zahl Wiederholungen, dann Schluss. Aus: erst alle fälligen Wiederholungen, dann Neues.' })),
  );

  const numberField = h(
    'label',
    { class: 'field inline' },
    'Neue Fragen pro Tag',
    h('input', {
      type: 'number',
      min: '0',
      max: '300',
      step: '5',
      inputmode: 'numeric',
      value: String(store.setting('newPerDay')),
      onchange: (e) => {
        const n = Math.max(0, Math.min(300, Math.round(Number(e.target.value) || 0)));
        e.target.value = String(n);
        store.setSetting('newPerDay', n);
      },
    }),
    recommendation,
  );
  showRhythm();

  const examField = h(
    'label',
    { class: 'field inline' },
    'Prüfungstermin (optional)',
    h('input', {
      type: 'date',
      value: store.setting('examDate') ?? '',
      onchange: (e) => {
        store.setSetting('examDate', e.target.value || null);
        updateRecommendation();
      },
    }),
    h('span', { class: 'muted small', text: 'Mit Termin kommt jede Frage in den letzten 14 Tagen vor der Prüfung mindestens einmal dran.' }),
  );

  const syncLine = h('p', { text: syncText(ctx.syncStatus) });
  const onSync = (e) => {
    syncLine.textContent = syncText(e.detail);
  };
  document.addEventListener('fla:sync', onSync);

  main.append(
    pageHeader('Einstellungen'),
    h(
      'section',
      { class: 'card' },
      h('h2', { text: 'Lernpfad' }),
      pathChooser(ctx, (id) => {
        store.setSetting('path', id);
        location.hash = '#/';
      }),
    ),
    h('section', { class: 'card' }, h('h2', { text: 'Lernrhythmus' }), roundToggle, roundFields, numberField, examField, calcModes),
    h('section', { class: 'card' }, h('h2', { text: 'Werkzeuge' }), ...toggles),
    h(
      'section',
      { class: 'card' },
      h('h2', { text: 'Synchronisation' }),
      syncLine,
      ctx.sync.enabled && h('button', { class: 'btn', type: 'button', text: 'Jetzt synchronisieren', onclick: () => ctx.sync.syncNow() }),
    ),
    backupSection(ctx),
    accountSection(ctx, user),
  );
  return () => document.removeEventListener('fla:sync', onSync);
}

/** Name wechseln (Gerät bleibt entsperrt) und Gerät vergessen (mit Bestätigung im Seiteninhalt). */
function accountSection(ctx, user) {
  const forgetButton = h('button', { class: 'btn quiet', type: 'button', text: 'Dieses Gerät vergessen …', onclick: () => toggleConfirm(true) });
  const confirm = h(
    'div',
    { class: 'account-confirm', hidden: true },
    h('p', {
      class: 'small confirm-text',
      text: 'Gerät vergessen? Der gespeicherte Schlüssel wird gelöscht; zum nächsten Anmelden braucht dieses Gerät wieder den Zugangscode. Dein Fortschritt bleibt im Gist erhalten.',
    }),
    h(
      'div',
      { class: 'actions' },
      h('button', { class: 'btn danger', type: 'button', text: 'Ja, Gerät vergessen', onclick: (e) => ((e.currentTarget.disabled = true), ctx.forgetDevice()) }),
      h('button', { class: 'btn', type: 'button', text: 'Abbrechen', onclick: () => toggleConfirm(false) }),
    ),
  );
  function toggleConfirm(open) {
    confirm.hidden = !open;
    forgetButton.hidden = open;
  }
  return h(
    'section',
    { class: 'card', id: 'konto' },
    h('h2', { text: 'Name und Gerät' }),
    h('p', { text: `Angemeldet als ${user.name}.` }),
    h('p', { class: 'muted small', text: 'Dieses Gerät ist mit dem Zugangscode entsperrt; zum Anmelden reicht der Name. Unter einem anderen Namen lernt jemand anderes mit eigenem Fortschritt.' }),
    h(
      'div',
      { class: 'actions' },
      h('button', { class: 'btn', type: 'button', text: 'Name wechseln', onclick: (e) => ((e.currentTarget.disabled = true), ctx.logout()) }),
      forgetButton,
    ),
    confirm,
  );
}
