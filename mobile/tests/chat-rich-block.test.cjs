// RichBlock's page (components/chat/richHtml.ts): the website's own
// libraries from the server (/vendor/mermaid.min.js, /vendor/katex with
// mhchem) and Chart.js from the website's URL; nothing bundled; the source
// can't break out of its script.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { richHtml, richKind, CHART_JS } = require('../src/components/chat/richHtml.ts');

test('fences the website draws: mermaid, chart and chartjs', () => {
  assert.equal(richKind('mermaid'), 'mermaid');
  assert.equal(richKind('chart'), 'chart');
  assert.equal(richKind('ChartJS'), 'chart');
  assert.equal(richKind('js'), null);
  assert.equal(richKind(''), null);
});

test('the libraries come from the server and the website\'s Chart.js URL', () => {
  const index = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');
  assert.ok(index.includes(CHART_JS), 'the website\'s Chart.js URL moved');
  assert.match(richHtml('mermaid', 'graph TD; A-->B', 'https://pedshub.example/'), /src="https:\/\/pedshub\.example\/vendor\/mermaid\.min\.js"/);
  const math = richHtml('math', '\\ce{H2O}', 'https://pedshub.example');
  assert.match(math, /vendor\/katex\/katex\.min\.js/);
  assert.match(math, /vendor\/katex\/contrib\/mhchem\.min\.js/);
  assert.match(math, /vendor\/katex\/katex\.min\.css/);
  assert.ok(richHtml('chart', '{}', 'x').includes(CHART_JS));
});

test('the source is data: a closing script tag in it stays inside the string', () => {
  const html = richHtml('mermaid', 'graph TD; A["</script><script>alert(1)</script>"]', 'https://s');
  assert.equal(html.includes('</script><script>alert(1)'), false);
  assert.ok(html.includes('\\u003c/script>'));
});

test('offline, on error or after 8 s the raw code shows; the browser build always shows it', () => {
  const block = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'chat', 'RichBlock.tsx'), 'utf8');
  assert.ok(block.includes('export const RICH_TIMEOUT_MS = 8000;'));
  assert.ok(block.includes('if (!online || state === "failed") return <CodeBlock'));
  const web = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'chat', 'RichBlock.web.tsx'), 'utf8');
  assert.ok(web.includes('return <CodeBlock'));
});
