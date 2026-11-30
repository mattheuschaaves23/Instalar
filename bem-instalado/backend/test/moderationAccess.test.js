const assert = require('node:assert/strict');
const test = require('node:test');
const { blockPairAllowedSql, isUserPairBlocked } = require('../services/moderationAccess');

test('bloqueios são avaliados de ambos os lados por identificadores do servidor', async () => {
  assert.equal(await isUserPairBlocked({
    async query(sql, values) {
      assert.match(sql, /blocker_user_id = \$1::integer AND moderation_block.blocked_user_id = \$2::integer/);
      assert.match(sql, /blocker_user_id = \$2::integer AND moderation_block.blocked_user_id = \$1::integer/);
      assert.deepEqual(values, [101, 202]);
      return { rows: [{ blocked: true }] };
    },
  }, 101, 202), true);
  assert.match(blockPairAllowedSql('u.id', '$9'), /NOT EXISTS/);
  assert.match(blockPairAllowedSql('u.id', '$9'), /\$9::integer/);
});

test('convidados sem identidade e a própria conta não são tratados como bloqueados', async () => {
  const db = { query() { assert.fail('não consulta pares sem identidade'); } };
  assert.equal(await isUserPairBlocked(db, null, 202), false);
  assert.equal(await isUserPairBlocked(db, 101, null), false);
  assert.equal(await isUserPairBlocked(db, 101, 101), false);
});
