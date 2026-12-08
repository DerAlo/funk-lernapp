// Kleiner Markdown-Renderer für die Inhaltstexte, sicher per Konstruktion:
// Jedes HTML im Quelltext wird maskiert; erzeugt werden nur die Tags unten.
// Formeln in $…$ und $$…$$ bleiben unangetastet und werden danach von KaTeX gesetzt.
//
// Unterstützt: Absätze (einfacher Zeilenumbruch = <br>), # Überschriften, - / 1. Listen (zweistufig),
// | Tabellen |, > Zitat, ``` Code-Block, **fett**, *kursiv*, `code`, [Text](https://…).

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

const SAFE_URL = /^(https?:\/\/|mailto:|#)/i;

/** Schützt Code und Formeln vor der Markdown-Verarbeitung (Platzhalter \u0000n\u0000). */
function protect(src) {
  const saved = [];
  const keep = (html) => `\u0000${saved.push(html) - 1}\u0000`;
  let text = src.replace(/`([^`\n]+)`/g, (_, code) => keep(`<code>${escapeHtml(code)}</code>`));
  text = text.replace(/\$\$[\s\S]+?\$\$/g, (m) => keep(escapeHtml(m)));
  text = text.replace(/(^|[^\\$])(\$[^$\n]+?\$)/g, (_, pre, m) => pre + keep(escapeHtml(m)));
  return { text, restore: (html) => html.replace(/\u0000(\d+)\u0000/g, (_, i) => saved[i]) };
}

function inline(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s](?:[^*]*[^*\s])?)\*/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\s](?:[^_]*[^_\s])?)_(?=$|[\s).,;:!?])/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
      const href = url.replace(/&amp;/g, '&');
      return SAFE_URL.test(href) ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${label}</a>` : label;
    });
}

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function splitRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => inline(c.trim()));
}

function renderList(lines) {
  // lines: [{indent, ordered, text}] → verschachtelte Listen nach Einrückung
  let html = '';
  const stack = [];
  for (const item of lines) {
    while (stack.length && item.indent < stack.at(-1).indent) html += `</li></${stack.pop().tag}>`;
    const top = stack.at(-1);
    if (!top || item.indent > top.indent) {
      const tag = item.ordered ? 'ol' : 'ul';
      stack.push({ indent: item.indent, tag });
      html += `<${tag}><li>`;
    } else {
      html += '</li><li>';
    }
    html += inline(item.text);
  }
  while (stack.length) html += `</li></${stack.pop().tag}>`;
  return html;
}

function blocks(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      flush();
    } else if (line.startsWith('```')) {
      flush();
      const code = [];
      while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i]);
      out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
    } else if (/^#{1,4}\s/.test(line)) {
      flush();
      const level = Math.min(line.match(/^#+/)[0].length + 1, 4); // # wird zu h2: h1 gehört der Seite
      out.push(`<h${level}>${inline(line.replace(/^#+\s*/, ''))}</h${level}>`);
    } else if (line.trimStart().startsWith('|') && TABLE_SEP.test(lines[i + 1] ?? '')) {
      flush();
      const head = splitRow(line);
      const rows = [];
      i += 1;
      while (i + 1 < lines.length && lines[i + 1].trimStart().startsWith('|')) rows.push(splitRow(lines[++i]));
      out.push(
        `<div class="table-wrap"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead>` +
          `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`,
      );
    } else if (LIST_ITEM.test(line)) {
      flush();
      const items = [];
      while (i < lines.length && LIST_ITEM.test(lines[i])) {
        const [, indent, marker, body] = lines[i].match(LIST_ITEM);
        items.push({ indent: indent.length, ordered: /\d/.test(marker), text: body });
        i++;
      }
      i--;
      out.push(renderList(items));
    } else if (line.startsWith('>')) {
      flush();
      const quote = [];
      while (i < lines.length && lines[i].startsWith('>')) quote.push(lines[i++].replace(/^>\s?/, ''));
      i--;
      out.push(`<blockquote>${blocks(quote.join('\n'))}</blockquote>`);
    } else {
      para.push(line);
    }
  }
  flush();
  return out.join('');
}

/** Markdown → HTML (Blöcke). */
export function mdToHtml(src) {
  if (!src) return '';
  const { text, restore } = protect(src);
  return restore(blocks(text));
}

/** Markdown → HTML ohne Absätze, z. B. für Antworten. Zeilenumbrüche werden zu <br>. */
export function mdInline(src) {
  if (!src) return '';
  const { text, restore } = protect(src);
  return restore(text.split('\n').map(inline).join('<br>'));
}
