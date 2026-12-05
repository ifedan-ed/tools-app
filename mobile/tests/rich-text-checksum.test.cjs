// The rich text module (modules/rich-text) is shared: other apps carry
// copies of the same folder, which must stay identical (its README, "One
// module, several copies"). Its CHECKSUM records the folder's hash; this
// fails when the folder here no longer matches it, so a copy changed on its
// own is seen at once. After a deliberate change, record the new hash with
// `node modules/rich-text/checksum.cjs --write` and copy the whole folder to
// the other apps.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { moduleChecksum, recordedChecksum } = require('../modules/rich-text/checksum.cjs');

test('the rich text module matches its recorded checksum', () => {
  assert.equal(moduleChecksum(), recordedChecksum());
});
