// Expressions passed to these helpers are SQL authored by this application,
// never request data. User-supplied values are bound parameters at the caller.
function blockPairAllowedSql(left, right) {
  const a = `${left}::integer`;
  const b = `${right}::integer`;
  return `NOT EXISTS (
    SELECT 1 FROM user_blocks moderation_block
    WHERE (moderation_block.blocker_user_id = ${a} AND moderation_block.blocked_user_id = ${b})
       OR (moderation_block.blocker_user_id = ${b} AND moderation_block.blocked_user_id = ${a})
  )`;
}

function activeModerationProfileSql(userId) {
  return `NOT EXISTS (
    SELECT 1 FROM users moderation_owner
    WHERE moderation_owner.id = ${userId} AND moderation_owner.moderation_hidden_at IS NOT NULL
  )`;
}

async function isUserPairBlocked(db, left, right) {
  if (left == null || right == null || Number(left) === Number(right)) return false;
  const { rows } = await db.query(`SELECT NOT (${blockPairAllowedSql('$1', '$2')}) AS blocked`, [left, right]);
  return rows[0]?.blocked === true;
}

module.exports = { blockPairAllowedSql, activeModerationProfileSql, isUserPairBlocked };
