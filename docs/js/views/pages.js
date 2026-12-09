// Textseiten: Lernplan und Über/Quellen.
import { h, setHtml } from '../dom.js';
import { mdToHtml } from '../md.js';
import { pageHeader } from './widgets.js';

const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' })[c])
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Lernplan; anchor (z. B. „regeln“) springt zum ersten Abschnitt, dessen Überschrift-Kennung damit beginnt oder ihn enthält. */
export function renderLernplan(main, ctx, anchor = '') {
  const text = ctx.content.lernplanMd.replace(/^#\s+.*\n/, ''); // Titel steht schon in der Kopfzeile der Seite
  const article = setHtml(h('article', { class: 'card prose' }), mdToHtml(text));
  for (const el of article.querySelectorAll('h2, h3')) el.id ||= slug(el.textContent);
  main.append(pageHeader('Lernplan'), article);
  const target = anchor && [...article.querySelectorAll('h2, h3')].find((el) => el.id.includes(slug(anchor)));
  if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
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
