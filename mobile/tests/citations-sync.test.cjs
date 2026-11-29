// src/shared/citations.js must be the website's public/js/assistant/citations.js,
// unchanged, under a generated header (mobile/scripts/sync-shared.js). This
// fails the moment the two drift — run `node mobile/scripts/sync-shared.js`
// and commit both files to fix it. This replaces a hand-written copy
// (mobile/src/lib/citations.ts) that had already drifted from the website on
// several citation edge cases; see tests/citation-parity.test.cjs for those.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('src/shared/citations.js is the website\'s citations.js, byte for byte, after the header', () => {
  const { assistantCitationsModule } = require('../scripts/sync-shared.js');
  const generated = fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'citations.js'), 'utf8');
  assert.equal(generated, assistantCitationsModule(), 'mobile/src/shared/citations.js no longer matches public/js/assistant/citations.js — run node mobile/scripts/sync-shared.js');
});

test('the copy really is the website file with only a header added — not a hand-edit that happens to match sync-shared.js\'s own idea of it', () => {
  const generated = fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'citations.js'), 'utf8');
  const website = read('public/js/assistant/citations.js');
  assert.ok(generated.endsWith(website), 'the generated copy should end with the website file verbatim');
  assert.ok(generated.length - website.length < 500, 'only a short header should precede the website file');
});
