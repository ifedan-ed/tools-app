// New decks are offered only the themes the server lists (GET
// /api/my-resources/options "themes": the offered ones). Themes kept only for
// older decks (teaching-amber, slate, high-contrast) are never named in the
// app, so it cannot offer them; a deck already in one is shown, previewed and
// downloaded as the server renders it, with no theme picker of the app's own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? walk(path.join(dir, d.name)) : /\.(ts|tsx|js)$/.test(d.name) ? [path.join(dir, d.name)] : []);

test('the new-deck picker lists the options\' themes only, and sends only one of them', () => {
  const page = read('app/(app)/(tabs)/resources/new.tsx');
  assert.ok(page.includes('const themes = o?.themes || [];'));
  assert.ok(page.includes('const chosenTheme = themes.some((t) => t.id === theme) ? theme : themes[0]?.id || "";'),
    'a choice the list no longer has is never sent');
  assert.ok(page.includes('options={themes.map((t) => ({ value: t.id, name: t.name, about: t.description }))}'));
});

test('no theme list of the app\'s own: no catalogue theme id is written anywhere in the app', () => {
  const ids = ['clinical-blue', 'teaching-amber', 'ward-teal', 'slate', 'high-contrast', 'grand-rounds', 'board-review'];
  for (const file of walk(SRC)) {
    if (file.endsWith('.json')) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const id of ids) assert.ok(!text.includes(`"${id}"`) && !text.includes(`'${id}'`), `${path.relative(SRC, file)} names ${id}`);
  }
});

test('a resource\'s page has no re-skin picker: a deck in a hidden theme keeps it, previewed and downloaded as rendered', () => {
  const page = read('app/(app)/(tabs)/resources/[id].tsx');
  assert.doesNotMatch(page, /\/theme`|setTheme|Picker label="Theme"/);
  assert.match(page, /previewPageUrl\(rid, n\)/);
});
