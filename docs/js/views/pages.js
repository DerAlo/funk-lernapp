// Textseiten: Lernplan und Über/Quellen.
import { h, setHtml } from '../dom.js';
import { mdToHtml } from '../md.js';
import { pageHeader } from './widgets.js';

export function renderLernplan(main, ctx) {
  const text = ctx.content.lernplanMd.replace(/^#\s+.*\n/, ''); // Titel steht schon in der Kopfzeile der Seite
  main.append(pageHeader('Lernplan'), setHtml(h('article', { class: 'card prose' }), mdToHtml(text)));
}

export function renderAbout(main, ctx) {
  const { content } = ctx;
  main.append(
    pageHeader('Über diese App'),
    h(
      'section',
      { class: 'card' },
      h('h2', { text: 'Quellen' }),
      ...content.quellenvermerk.map((text) => h('p', { class: 'small', text })),
      Object.keys(content.sources).length > 0 &&
        h(
          'ul',
          { class: 'plain small' },
          Object.entries(content.sources).map(([, s]) => h('li', {}, s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener', text: s.title }) : s.title)),
        ),
      h('p', { class: 'muted small', text: `Inhaltsversion ${content.version}, erstellt ${new Date(content.builtAt).toLocaleString('de-DE')}.` }),
    ),
    h(
      'section',
      { class: 'card' },
      h('h2', { text: 'Technik' }),
      h('p', { class: 'small', text: 'Private Lern-App. Die Inhalte sind verschlüsselt und werden erst nach der Anmeldung im Browser entschlüsselt. Der Lernstand liegt im Browser und, wenn eingerichtet, in einem privaten GitHub Gist.' }),
      h('p', { class: 'small', text: 'Formelsatz: KaTeX (MIT-Lizenz).' }),
    ),
  );
}
