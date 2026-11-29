// The chats drawer's groups come from the website's own module
// (public/js/assistant/chatGroups.js, synced into src/shared): Pinned first,
// then Today, Yesterday, Previous 3 days, Previous 7 days, Previous 30 days,
// then months. Search keeps the groups.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { groupChats, searchChats } = require('../src/lib/chatGroups.ts');

const NOW = new Date(2026, 9, 8, 15, 0, 0);
const at = (daysAgo) => new Date(2026, 9, 8 - daysAgo, 9, 0, 0).toISOString();
const CHATS = [
  { id: 1, title: 'Croup: nebulized epinephrine', updated_at: at(0), pinned: false },
  { id: 2, title: 'Sepsis bolus', updated_at: at(20), pinned: true },
  { id: 3, title: 'Febrile neonate', updated_at: at(1), pinned: false },
  { id: 4, title: 'Head injury CT rules', updated_at: at(3), pinned: false },
  { id: 5, title: 'UTI imaging', updated_at: at(6), pinned: false },
  { id: 6, title: 'Status epilepticus', updated_at: at(25), pinned: false },
  { id: 7, title: 'Intussusception reduction', updated_at: new Date(2026, 8, 2).toISOString(), pinned: false },
  { id: 8, title: 'Croup scoring', updated_at: new Date(2025, 10, 2).toISOString(), pinned: false },
];

const labels = (groups) => groups.map((g) => [g.label, g.chats.map((c) => c.id)]);

test('Pinned first, then the website\'s recency groups and months', () => {
  assert.deepEqual(labels(groupChats(CHATS, NOW)), [
    ['Pinned', [2]],
    ['Today', [1]],
    ['Yesterday', [3]],
    ['Previous 3 days', [4]],
    ['Previous 7 days', [5]],
    ['Previous 30 days', [6]],
    ['September', [7]],
    ['November 2025', [8]],
  ]);
});

test('the same groups as the website\'s own module, run as the website runs it', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'assistant', 'chatGroups.js'), 'utf8');
  const web = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));
  assert.deepEqual(labels(groupChats(CHATS, NOW)), labels(web.groupSavedChats(CHATS, NOW, (c) => !!c.pinned)));
});

test('search: titles holding the text, any case, still in their groups', () => {
  const found = searchChats(CHATS, 'CROUP');
  assert.deepEqual(found.map((c) => c.id), [1, 8]);
  assert.deepEqual(labels(groupChats(found, NOW)), [['Today', [1]], ['November 2025', [8]]]);
  assert.deepEqual(searchChats(CHATS, '  ').length, CHATS.length, 'an empty search is every chat');
  assert.deepEqual(searchChats(CHATS, 'otitis'), []);
});
