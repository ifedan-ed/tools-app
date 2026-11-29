// The five tabs (src/app/(app)/(tabs)/_layout.tsx): Assistant, Scribe, Tools,
// Resources, More. Resources is a tab with its own stack, so a resource, New
// and My files push over it at the same addresses as before (/resources/…);
// Notes left the bar for a row in More and is a page pushed over the tabs at
// /notes. Nothing else may claim those addresses (an expo-router clash).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '../src');
const APP = path.join(SRC, 'app/(app)');
const read = (p) => fs.readFileSync(path.join(SRC, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(APP, p));

test('the tab bar is Assistant, Scribe, Tools, Resources, More, in that order', () => {
  const layout = read('app/(app)/(tabs)/_layout.tsx');
  const tabs = [...layout.slice(layout.indexOf('const TABS'), layout.indexOf('];')).matchAll(/\["(\w+)", "([^"]+)", "(\w+)"\]/g)].map((m) => m.slice(1));
  assert.deepEqual(tabs, [
    ['index', 'Assistant', 'brain'],
    ['scribe', 'Scribe', 'mic'],
    ['tools', 'Tools', 'steth'],
    ['resources', 'Resources', 'book'],
    ['more', 'More', 'menu'],
  ]);
  // Each tab's icon is one the Icon set draws.
  const icons = read('components/Icon.tsx');
  for (const [, , icon] of tabs) assert.match(icons, new RegExp(`\\n  ${icon}: '`), icon);
});

test('Resources is a stack inside the tabs, and owns /resources alone', () => {
  for (const f of ['_layout.tsx', 'index.tsx', '[id].tsx', 'new.tsx', 'files.tsx']) assert.ok(exists(`(tabs)/resources/${f}`), f);
  assert.ok(!exists('resources'), 'no second /resources stack outside the tabs');
  assert.ok(!exists('(tabs)/resources.tsx'), 'no tab file beside the folder');
  assert.match(read('app/(app)/(tabs)/resources/_layout.tsx'), /initialRouteName: "index"/);
  // The tab's home has no back arrow; the pages pushed over it do.
  assert.doesNotMatch(read('app/(app)/(tabs)/resources/index.tsx'), /<Header\b/);
  for (const f of ['[id].tsx', 'new.tsx', 'files.tsx']) assert.match(read(`app/(app)/(tabs)/resources/${f}`), /<Header\b/, f);
});

test('every link to /resources… in the app is a screen of the Resources tab', () => {
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) && files.push(path.join(d, e.name)); };
  walk(SRC);
  const screens = new Set(['/resources', '/resources/new', '/resources/files']);
  let seen = 0;
  for (const f of files) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/router\.(?:push|replace|navigate)\(\s*[`"](\/resources[^`"]*)[`"]/g)) {
      seen++;
      const href = m[1].replace(/\$\{[^}]+\}/, '1');
      assert.ok(screens.has(href) || /^\/resources\/[^/]+$/.test(href), `${path.relative(SRC, f)}: ${m[1]}`);
    }
  }
  assert.ok(seen >= 3);
});

test('Notes is a page pushed from More, with a back arrow, where My Resources was', () => {
  assert.ok(exists('notes.tsx'));
  assert.ok(!exists('(tabs)/notes.tsx'), 'Notes is no longer a tab');
  assert.match(read('app/(app)/notes.tsx'), /<Header title="Notes"/);
  const more = read('app/(app)/(tabs)/more.tsx');
  assert.match(more, /<Row icon="note" title="Notes" inApp onPress=\{\(\) => router\.push\("\/notes"\)\} \/>/);
  assert.doesNotMatch(more, /My Resources/);
  // Every tool is in the app: no "Open on the web" on More, none on Tools.
  assert.doesNotMatch(more, /Open on the web/);
  assert.doesNotMatch(read('app/(app)/(tabs)/tools.tsx'), /on the web/);
});

test('an update waiting goes in from a tab\'s own page: Resources now, not Notes', () => {
  const root = read('app/_layout.tsx');
  assert.match(root, /const TAB_PAGES = new Set\(\["\/", "\/scribe", "\/tools", "\/resources", "\/more"\]\);/);
});
