import { login, LoginError } from '../auth.js';
import { h } from '../dom.js';

export function renderLogin(main, onSuccess) {
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const button = h('button', { class: 'btn primary block', type: 'submit', text: 'Anmelden' });
  const form = h(
    'form',
    { class: 'card login', autocomplete: 'on' },
    h('h1', {}, 'Funk A', h('span', { class: 'muted', text: ' · Amateurfunk Klasse A' })),
    h('label', { class: 'field' }, 'Name', h('input', { name: 'name', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true })),
    h('label', { class: 'field' }, 'Passwort', h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
    h('label', { class: 'check' }, h('input', { name: 'remember', type: 'checkbox', checked: true }), 'Angemeldet bleiben'),
    error,
    button,
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    error.hidden = true;
    button.disabled = true;
    button.textContent = 'Wird entschlüsselt …';
    try {
      onSuccess(await login(data.get('name'), data.get('password'), data.get('remember') === 'on'));
    } catch (err) {
      error.textContent = err instanceof LoginError ? err.message : `Anmeldung fehlgeschlagen: ${err.message}`;
      error.hidden = false;
      button.disabled = false;
      button.textContent = 'Anmelden';
    }
  });

  main.append(h('div', { class: 'login-wrap' }, form));
  form.elements.name.focus();
}
