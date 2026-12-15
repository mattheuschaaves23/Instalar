const test = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../config/database');
const { getSchedules } = require('../controllers/scheduleController');

test('o contador da agenda devolve só o total de instalações ativas da conta', async (t) => {
  const calls = [];
  t.mock.method(pool, 'query', async (sql, params) => {
    calls.push({ sql, params });
    return { rows: [{ active_count: 4 }] };
  });
  const res = {
    set() { return this; },
    json(data) { this.body = data; return this; },
    status(code) { this.statusCode = code; return this; },
  };
  await getSchedules({ userId: 71, query: { summary: '1' } }, res);
  assert.deepEqual(res.body, { active_count: 4 });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].params, [71]);
  assert.match(calls[0].sql, /s\.user_id = \$1/);
  assert.match(calls[0].sql, /sb\.installer_id = \$1/);
  assert.match(calls[0].sql, /'completed'.*'canceled'.*'cancelled'/);
  assert.doesNotMatch(calls[0].sql, /client_address|SELECT\s+\*/i);
});

test('a agenda começa as duas consultas sem esperar a resposta da primeira', async (t) => {
  let finishManual;
  const query = t.mock.method(pool, 'query', (sql) => {
    if (sql.includes('FROM schedules s')) {
      return new Promise((resolve) => { finishManual = resolve; });
    }
    return Promise.resolve({ rows: [] });
  });
  const res = { json(data) { this.body = data; return this; } };
  const pending = getSchedules({ userId: 71, query: {} }, res);
  const startedTogether = query.mock.callCount() === 2;
  finishManual({ rows: [] });
  await pending;
  assert.equal(startedTogether, true);
  assert.deepEqual(res.body, []);
});
