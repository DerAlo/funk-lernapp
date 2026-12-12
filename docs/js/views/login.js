// Anmeldefenster: nur der Name. Beim ersten Mal auf einem Gerät zusätzlich der Zugangscode.
// Unbekannte Namen werden im Formular bestätigt (gegen Tippfehler, die sonst ein leeres Profil anlegen).
import { DeviceLockedError, deviceNames, hasDeviceKey, login, LoginError, NAME_MAX, unlockDevice, UnknownNameError } from '../auth.js';
import { h } from '../dom.js';

function heading() {
  return h('h1', {}, 'Funk A', h('span', { class: 'muted', text: ' · Amateurfunk Klasse A' }));
}

const errorText = (err) => (err instanceof LoginError ? err.message : `Fehlgeschlagen: ${err.message}`);

/**
 * opts.error: Meldung, die gleich angezeigt wird (z. B. falscher Code im Link);
 * opts.unlocked: Gerät wurde eben über den Link entsperrt.
 */
export function renderLogin(main, onSuccess, { error: initialError = null, unlocked = false } = {}) {
  const wrap = h('div', { class: 'login-wrap' });
  main.append(wrap);
  show(initialError, unlocked);

  function show(message, justUnlocked) {
    const needsCode = !hasDeviceKey();
    const error = h('p', { class: 'form-error', role: 'alert', hidden: !message, text: message ?? '' });
    const button = h('button', { class: 'btn primary block', type: 'submit', text: needsCode ? 'Entsperren und weiter' : 'Weiter' });
    const nameInput = h('input', { name: 'name', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true, maxlength: String(NAME_MAX) });
    const codeInput = needsCode && h('input', { name: 'code', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', required: true });
    const confirmText = h('p', { class: 'confirm-text' });
    const confirmBox = h(
      'div',
      { class: 'login-confirm', role: 'alertdialog', 'aria-live': 'assertive', hidden: true },
      confirmText,
      h(
        'div',
        { class: 'actions' },
        h('button', { class: 'btn primary', type: 'button', text: 'Ja, neu anlegen', onclick: () => submit({ create: true }) }),
        h('button', { class: 'btn', type: 'button', text: 'Nein, Namen korrigieren', onclick: cancelConfirm }),
      ),
    );
    const names = deviceNames();
    const recent =
      !needsCode &&
      names.length > 0 &&
      h(
        'div',
        { class: 'login-recent' },
        h('span', { class: 'muted small', text: 'Auf diesem Gerät:' }),
        names.map((n) =>
          h('button', {
            class: 'chip',
            type: 'button',
            text: n,
            onclick: () => {
              nameInput.value = n;
              submit();
            },
          }),
        ),
      );

    const form = h(
      'form',
      { class: 'card login', autocomplete: 'on' },
      heading(),
      justUnlocked && !needsCode && h('p', { class: 'notice small', role: 'status', text: 'Dieses Gerät ist entsperrt. Ab jetzt reicht dein Name.' }),
      needsCode &&
        h('p', { class: 'muted small', text: 'Beim ersten Mal auf diesem Gerät brauchst du den Zugangscode (steht auch im Einladungslink). Danach reicht dein Name.' }),
      needsCode && h('label', { class: 'field' }, 'Zugangscode', codeInput),
      h('label', { class: 'field' }, 'Dein Name', nameInput),
      recent,
      error,
      confirmBox,
      button,
    );
    nameInput.addEventListener('input', () => {
      if (!confirmBox.hidden) cancelConfirm(false);
    });

    let busy = false;
    async function submit({ create = false } = {}) {
      if (busy) return;
      busy = true;
      error.hidden = true;
      const idle = button.textContent;
      button.disabled = true;
      for (const b of confirmBox.querySelectorAll('button')) b.disabled = true;
      button.textContent = codeInput && !hasDeviceKey() ? 'Wird entsperrt …' : 'Wird geladen …';
      try {
        if (codeInput && !hasDeviceKey()) {
          await unlockDevice(codeInput.value);
          // Code stimmt: Feld bleibt sichtbar, aber gesperrt, falls gleich noch der Name nachgefragt wird.
          codeInput.disabled = true;
        }
        onSuccess(await login(nameInput.value, { create }));
        return;
      } catch (err) {
        if (err instanceof DeviceLockedError) return show(err.message);
        if (err instanceof UnknownNameError) {
          confirmText.textContent = `Profil „${err.profile}“ gibt es noch nicht. Neu anlegen?${err.offline ? ' (Ohne Netz lässt sich nicht prüfen, ob es den Namen auf einem anderen Gerät schon gibt.)' : ''}`;
          confirmBox.hidden = false;
          button.hidden = true;
        } else {
          error.textContent = errorText(err);
          error.hidden = false;
          cancelConfirm(false);
        }
      } finally {
        busy = false;
        button.disabled = false;
        button.textContent = idle;
        for (const b of confirmBox.querySelectorAll('button')) b.disabled = false;
        // Erst jetzt fokussieren: Solange die Knöpfe gesperrt sind, greift focus() nicht (Enter = „Ja“).
        if (!confirmBox.hidden && confirmBox.isConnected) confirmBox.querySelector('.btn.primary').focus();
      }
    }

    function cancelConfirm(focus = true) {
      confirmBox.hidden = true;
      button.hidden = false;
      if (focus) {
        nameInput.focus();
        nameInput.select();
      }
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      submit();
    });
    wrap.replaceChildren(form);
    (codeInput || nameInput).focus();
  }
}
