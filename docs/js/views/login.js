import { login, LoginError, MIN_PASSWORD, register } from '../auth.js';
import { h } from '../dom.js';

function heading() {
  return h('h1', {}, 'Funk A', h('span', { class: 'muted', text: ' · Amateurfunk Klasse A' }));
}

/** Gemeinsamer Ablauf für Absenden: Knopf sperren, Fehler zeigen. */
function handleSubmit(form, button, error, busyText, action) {
  const idleText = button.textContent;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.hidden = true;
    button.disabled = true;
    button.textContent = busyText;
    try {
      await action(new FormData(form));
    } catch (err) {
      error.textContent = err instanceof LoginError ? err.message : `Fehlgeschlagen: ${err.message}`;
      error.hidden = false;
      button.disabled = false;
      button.textContent = idleText;
    }
  });
}

export function renderLogin(main, onSuccess) {
  const wrap = h('div', { class: 'login-wrap' });
  main.append(wrap);
  showLogin();

  function showLogin() {
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const button = h('button', { class: 'btn primary block', type: 'submit', text: 'Anmelden' });
    const form = h(
      'form',
      { class: 'card login', autocomplete: 'on' },
      heading(),
      h('label', { class: 'field' }, 'Name', h('input', { name: 'name', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true })),
      h('label', { class: 'field' }, 'Passwort', h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
      h('label', { class: 'check' }, h('input', { name: 'remember', type: 'checkbox', checked: true }), 'Angemeldet bleiben'),
      error,
      button,
      h('p', { class: 'login-switch small' }, 'Neu hier? ', h('button', { class: 'link-button', type: 'button', text: 'Mit Einladungscode registrieren', onclick: showRegister })),
    );
    handleSubmit(form, button, error, 'Wird entschlüsselt …', async (data) => {
      onSuccess(await login(data.get('name'), data.get('password'), data.get('remember') === 'on'));
    });
    wrap.replaceChildren(form);
    form.elements.name.focus();
  }

  function showRegister() {
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const button = h('button', { class: 'btn primary block', type: 'submit', text: 'Registrieren' });
    const form = h(
      'form',
      { class: 'card login', autocomplete: 'on' },
      heading(),
      h('h2', { text: 'Registrieren' }),
      h('p', { class: 'muted small', text: 'Den Einladungscode bekommst du von dem, der dich eingeladen hat. Name und Passwort wählst du selbst; damit meldest du dich künftig an und dein Fortschritt wird gespeichert.' }),
      h('label', { class: 'field' }, 'Einladungscode', h('input', { name: 'invite', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', required: true })),
      h('label', { class: 'field' }, 'Name', h('input', { name: 'name', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true, minlength: '2', maxlength: '40' })),
      h('label', { class: 'field' }, `Passwort (mindestens ${MIN_PASSWORD} Zeichen)`, h('input', { name: 'password', type: 'password', autocomplete: 'new-password', required: true, minlength: String(MIN_PASSWORD) })),
      h('label', { class: 'field' }, 'Passwort wiederholen', h('input', { name: 'repeat', type: 'password', autocomplete: 'new-password', required: true })),
      h('label', { class: 'check' }, h('input', { name: 'remember', type: 'checkbox', checked: true }), 'Angemeldet bleiben'),
      error,
      button,
      h('p', { class: 'login-switch small' }, h('button', { class: 'link-button', type: 'button', text: 'Zurück zur Anmeldung', onclick: showLogin })),
    );
    handleSubmit(form, button, error, 'Wird eingerichtet …', async (data) => {
      onSuccess(
        await register({
          invite: data.get('invite'),
          name: data.get('name'),
          password: data.get('password'),
          repeat: data.get('repeat'),
          remember: data.get('remember') === 'on',
        }),
      );
    });
    wrap.replaceChildren(form);
    form.elements.invite.focus();
  }
}
