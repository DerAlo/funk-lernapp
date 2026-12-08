// Kleine DOM-Helfer.

/**
 * Erzeugt ein Element. attrs: class, text, html, dataset, on<Event>-Handler, sonstige Attribute.
 * Kinder: Knoten, Strings oder false/null (werden übersprungen).
 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') setHtml(el, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

/** Setzt HTML aus dem (selbst gebauten, vertrauenswürdigen) Inhaltspaket und rendert Formeln. */
export function setHtml(el, html) {
  el.innerHTML = html ?? '';
  renderMath(el);
  return el;
}

const MATH_DELIMITERS = [
  { left: '$$', right: '$$', display: true },
  { left: '\\[', right: '\\]', display: true },
  { left: '$', right: '$', display: false },
  { left: '\\(', right: '\\)', display: false },
];

/** LaTeX in $…$ / $$…$$ mit KaTeX setzen (vendor/katex, als klassisches Skript geladen). */
export function renderMath(el) {
  if (!globalThis.renderMathInElement || !el.textContent.match(/\$|\\\(|\\\[/)) return;
  globalThis.renderMathInElement(el, { delimiters: MATH_DELIMITERS, throwOnError: false });
}

export function clear(el) {
  el.replaceChildren();
  return el;
}

/** Fokus ohne Scrollen, z. B. auf Überschriften für Screenreader. */
export function focusQuietly(el) {
  el?.focus({ preventScroll: true });
}

export function isTyping(event) {
  const t = event.target;
  return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

export function formatTime(ts) {
  return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}
