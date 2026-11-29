// The ask-back (lib/askBack.ts): an answer that is one short question and
// two to four options under "I can take it from any of these:", as the
// server's ask_back writes it and the website reads it
// (public/js/assistant/askBack.js, the same pattern; kept apart, on its own
// branch).
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { askBackParts } = require('../src/lib/askBack.ts');

const ASK = 'Which MAS do you mean?\n\nI can take it from any of these:\n- Macrophage activation syndrome\n- Meconium aspiration syndrome';

test('an ask-back is read from its text; anything else is an answer', () => {
  assert.deepEqual(askBackParts(ASK), { question: 'Which MAS do you mean?', options: ['Macrophage activation syndrome', 'Meconium aspiration syndrome'] });
  assert.equal(askBackParts(ASK + '\n').options.length, 2);
  assert.equal(askBackParts('Causes:\n\n- Sepsis [1]\n- Trauma [2]'), null);
  assert.equal(askBackParts('Which?\n\nI can take it from any of these:\n- Only one'), null);
  assert.equal(askBackParts('Which?\n\nI can take it from any of these:\n- a\n- b\n- c\n- d\n- e'), null);
  assert.equal(askBackParts('\n\nI can take it from any of these:\n- a\n- b'), null);
  assert.equal(askBackParts('Which?\n\nI can take it from any of these:\n- a\n- b\n\nMore.'), null);
});
