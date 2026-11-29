// What each chat menu holds (owner decisions): the + menu keeps Camera,
// Photos, Export PDF, Download transcript (admins only) and the Return key
// switch (Patient take home is on each answer's row); the header's ⋯ holds only Rename,
// Pin / Unpin and Delete; a drawer row's long-press holds Rename, Pin /
// Unpin, Export PDF and Delete — also its accessibility actions.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { plusMenuItems, chatMenuItems, rowMenuItems } = require('../src/components/chat/menus.ts');

const keys = (items) => items.map((i) => i.key);
const labels = (items) => items.map((i) => i.label);

test('+ menu: everything, Download transcript for admins only', () => {
  const admin = plusMenuItems({ photos: 0, maxPhotos: 4, hasAnswer: true, isAdmin: true });
  assert.deepEqual(labels(admin), ['Camera', 'Photos', 'Export PDF', 'Download transcript', 'Return key sends']);
  const clinician = plusMenuItems({ photos: 0, maxPhotos: 4, hasAnswer: true, isAdmin: false });
  assert.deepEqual(keys(clinician), ['camera', 'photos', 'exportPdf', 'returnSends']);
});

test('+ menu: nothing to export before an answer; four photos fill it', () => {
  const fresh = plusMenuItems({ photos: 0, maxPhotos: 4, hasAnswer: false, isAdmin: false });
  const exportPdf = fresh.find((i) => i.key === 'exportPdf');
  assert.equal(exportPdf.disabled, true);
  assert.equal(exportPdf.sub, 'Ask a question first');
  const full = plusMenuItems({ photos: 4, maxPhotos: 4, hasAnswer: true, isAdmin: false });
  for (const key of ['camera', 'photos']) {
    const tile = full.find((i) => i.key === key);
    assert.equal(tile.disabled, true);
    assert.equal(tile.sub, '4 of 4 photos');
  }
  assert.equal(full.find((i) => i.key === 'returnSends').sub, 'Off: Return adds a new line');
  assert.deepEqual(keys(plusMenuItems({ photos: 0, maxPhotos: 4, hasAnswer: true, isAdmin: false, canCamera: false })).slice(0, 2), ['photos', 'exportPdf'], 'no camera in a browser');
  // Create image is retired: the assistant draws figures with its answers.
  assert.ok(!plusMenuItems({ photos: 0, maxPhotos: 4, hasAnswer: true, isAdmin: true }).some((i) => /image/i.test(i.label)));
});

test('⋯ chat menu: Rename, Pin / Unpin and Delete only', () => {
  assert.deepEqual(labels(chatMenuItems({ pinned: false })), ['Rename', 'Pin', 'Delete']);
  assert.deepEqual(labels(chatMenuItems({ pinned: true })), ['Rename', 'Unpin', 'Delete']);
  assert.equal(chatMenuItems({ pinned: false }).find((i) => i.key === 'delete').danger, true);
});

test('a drawer row: Rename, Pin / Unpin, Export PDF, Delete — the same four as its accessibility actions', () => {
  assert.deepEqual(labels(rowMenuItems({ pinned: false })), ['Rename', 'Pin', 'Export PDF', 'Delete']);
  assert.deepEqual(labels(rowMenuItems({ pinned: true })), ['Rename', 'Unpin', 'Export PDF', 'Delete']);
  const drawer = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'chat', 'ChatDrawer.tsx'), 'utf8');
  assert.ok(drawer.includes('const menu = rowMenuItems({ pinned: !!c.pinned });'));
  assert.ok(drawer.includes('accessibilityActions={menu.map((m) => ({ name: m.key, label: m.label }))}'), 'the row\'s actions are the menu\'s');
  assert.ok(drawer.includes('items={rowMenuItems({ pinned: !!menuFor?.pinned })}'), 'the long-press shows the same');
  const screen = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'chat', 'ChatScreen.tsx'), 'utf8');
  assert.ok(screen.includes('items={chatMenuItems({ pinned: pinnedChat })}'), 'the header ⋯ shows the chat menu');
  const composer = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'Composer.tsx'), 'utf8');
  assert.ok(composer.includes('items={plusMenuItems({ photos: list.length, maxPhotos: MAX_PICTURES, hasAnswer, isAdmin, canCamera: canUseCamera })}'), 'the box\'s + shows the + menu');
});
