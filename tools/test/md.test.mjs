import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mdInline, mdToHtml } from '../../docs/js/md.js';

test('Absätze, Zeilenumbrüche, Hervorhebungen', () => {
  assert.equal(mdToHtml('Hallo **Welt**\nzweite *Zeile*\n\nNeu'), '<p>Hallo <strong>Welt</strong><br>zweite <em>Zeile</em></p><p>Neu</p>');
  assert.equal(mdInline('a_b_c und _kursiv_'), 'a_b_c und <em>kursiv</em>');
});

test('HTML wird maskiert, unsichere Links entfernt', () => {
  assert.equal(mdToHtml('<script>x</script>'), '<p>&lt;script&gt;x&lt;/script&gt;</p>');
  assert.equal(mdInline('[a](javascript:alert)'), 'a');
  assert.equal(mdInline('[50ohm](https://50ohm.de/x?a=1&b=2)'), '<a href="https://50ohm.de/x?a=1&amp;b=2" target="_blank" rel="noopener">50ohm</a>');
});

test('Formeln und Code bleiben unangetastet', () => {
  assert.equal(mdInline('$a_1 * b_2 * c$ und $$x^*$$'), '$a_1 * b_2 * c$ und $$x^*$$');
  assert.equal(mdInline('$I < U$'), '$I &lt; U$');
  assert.equal(mdInline('Im Rechner: `2,2k || 4,7k`'), 'Im Rechner: <code>2,2k || 4,7k</code>');
});

test('Listen (verschachtelt), Tabellen, Überschriften, Zitat', () => {
  assert.equal(mdToHtml('- a\n- b\n  - c\n- d'), '<ul><li>a</li><li>b<ul><li>c</li></ul></li><li>d</li></ul>');
  assert.equal(mdToHtml('1. x\n2. y'), '<ol><li>x</li><li>y</li></ol>');
  assert.equal(mdToHtml('| A | B |\n|---|---|\n| 1 | **2** |'), '<div class="table-wrap"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td><strong>2</strong></td></tr></tbody></table></div>');
  assert.equal(mdToHtml('# Titel\n## Unter'), '<h2>Titel</h2><h3>Unter</h3>');
  assert.equal(mdToHtml('> Zitat'), '<blockquote><p>Zitat</p></blockquote>');
});
