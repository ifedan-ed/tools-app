// Percentiles said as ordinals (src/lib/format.ts): the blood-pressure and
// BMI results showed "31th", "91th", "43th".
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ordinal } = require('../src/lib/format.ts');

test('whole percentiles take st, nd, rd or th; 11 to 13 take th', () => {
  const cases = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 11: '11th', 12: '12th', 13: '13th', 21: '21st', 31: '31st', 43: '43rd', 50: '50th', 91: '91st', 92: '92nd', 97: '97th', 99: '99th', 101: '101st', 111: '111th' };
  for (const [n, want] of Object.entries(cases)) assert.equal(ordinal(Number(n)), want);
});

test('a percentile with a fraction is said with th', () => {
  assert.equal(ordinal(87.29), '87.29th');
  assert.equal(ordinal(91.5), '91.5th');
  assert.equal(ordinal(99.99), '99.99th');
});
