// The conversation budget (components/chat/budget.ts): the website's
// conversationSize and updateConversationBudget, word for word — hidden
// under 90%, then "Approaching…", "At the conversation limit…" and "…
// exceeded. Sending is blocked." — and the website's limit check. The box
// working it out per keystroke, and blocking Send, is held by
// chat-redesign.spec.js's budget test in the browser build.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { budgetLevel, budgetText, conversationSize, validLimit, WARN_AT } = require('../src/components/chat/budget.ts');

const TAIL = ' Nothing is truncated or automatically summarized. Save or download this chat, then choose New chat.';

test('the thresholds: under 90% nothing; 90% and over, near; the limit itself; over it', () => {
  assert.equal(WARN_AT, 0.9);
  assert.equal(budgetLevel(899, 1000), 'none');
  assert.equal(budgetLevel(900, 1000), 'near');
  assert.equal(budgetLevel(999, 1000), 'near');
  assert.equal(budgetLevel(1000, 1000), 'at');
  assert.equal(budgetLevel(1001, 1000), 'over');
  assert.equal(budgetLevel(5000, null), 'none', 'no limit from the server: no warning');
});

test('the website\'s words, verbatim', () => {
  assert.equal(budgetText('none'), '');
  assert.equal(budgetText('near'), 'Approaching the conversation limit (90% or more used).' + TAIL);
  assert.equal(budgetText('at'), 'At the conversation limit. Any additional input will exceed it.' + TAIL);
  assert.equal(budgetText('over'), 'Conversation limit exceeded. Sending is blocked.' + TAIL);
  const web = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'clinicalAssistant.js'), 'utf8');
  for (const words of ['Conversation limit exceeded. Sending is blocked.', 'At the conversation limit. Any additional input will exceed it.',
    'Approaching the conversation limit (90% or more used).', TAIL.trim()]) {
    assert.ok(web.includes(words), `the website no longer says "${words}"`);
  }
  // The website's own budgetLevel (redesign W1): 'near' from 90% of the limit.
  assert.ok(web.includes('var BUDGET_WARN_RATIO = 0.9;') && web.includes('if (used >= limit * BUDGET_WARN_RATIO) return \'near\';'), 'the website\'s 90% test moved; recheck budgetLevel');
});

test('the count is every message\'s characters (the box\'s are added by the Composer); the limit as the website accepts it', () => {
  assert.equal(conversationSize([{ content: 'abc' }, { content: 'de' }]), 5);
  assert.equal(conversationSize([]), 0);
  assert.equal(validLimit(1000), 1000);
  assert.equal(validLimit(1_000_000), 1_000_000);
  assert.equal(validLimit(999), null);
  assert.equal(validLimit(1000.5), null);
  assert.equal(validLimit('5000'), null);
  assert.equal(validLimit(undefined), null);
});
