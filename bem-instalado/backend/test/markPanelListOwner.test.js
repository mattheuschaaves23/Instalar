const assert = require('node:assert/strict');
const { test } = require('node:test');
const markPanelListOwner = require('../middleware/markPanelListOwner');

test('identifies a private list using the authenticated user, not any client-supplied ID', () => {
  const headers = new Map();
  let calledNext = false;
  markPanelListOwner({ userId: 82, query: { user_id: 99 } }, {
    set: (key, value) => headers.set(key, value),
  }, () => { calledNext = true; });
  assert.equal(headers.get('X-Panel-Owner'), '82');
  assert.equal(headers.get('Cache-Control'), 'private, no-store');
  assert.equal(calledNext, true);
});
