const test = require('node:test');
const assert = require('node:assert/strict');

test('exclusão de conta preserva o vínculo até confirmar o cancelamento no Asaas',
  { skip: !process.env.TEST_DATABASE_URL }, async (t) => {
    const account = 'bbbbbbbb-3333-4333-8333-123456789012';
    Object.assign(process.env, {
      NODE_ENV: 'test', DATABASE_URL: process.env.TEST_DATABASE_URL, DATABASE_SSL: 'false',
      ASAAS_MANAGED_TRIAL_SANDBOX: 'true', ASAAS_MANAGED_TRIAL_ISOLATED_DB: 'true',
      ASAAS_TRIAL_SANDBOX_API_KEY: '$aact_hmlg_test_only_synthetic',
      ASAAS_MANAGED_TRIAL_WEBHOOK_TOKEN: 'a'.repeat(40), ASAAS_MANAGED_TRIAL_ACCOUNT_ID: account,
      ASAAS_MANAGED_TRIAL_IDENTITY_KEY: 'b'.repeat(64), ASAAS_MANAGED_TRIAL_RETURN_ORIGIN: 'https://qa.example.com',
    });
    const pool = require('../config/database');
    const { ensureRuntimeSchema } = require('../server');
    const { deleteOwnAccount } = require('../controllers/userController');
    const { deleteUser } = require('../controllers/adminController');
    await ensureRuntimeSchema();
    const originalFetch = global.fetch;
    const created = [];
    t.after(async () => {
      global.fetch = originalFetch;
      await pool.query('DELETE FROM asaas_managed_trials WHERE account_id = $1', [account]);
      await pool.query('DELETE FROM users WHERE id = ANY($1::int[])', [created]);
      await pool.end();
    });

    async function seed(state, checkoutId, subId) {
      const n = created.length + 1;
      const { rows: [user] } = await pool.query(`INSERT INTO users (name, email, password, account_type)
        VALUES ('Teste', $1, 'fixture', 'installer') RETURNING id`, ['deletion-' + Date.now() + '-' + n + '@example.test']);
      created.push(user.id);
      await pool.query(`INSERT INTO asaas_managed_trials (account_id,user_id,identity_digest,customer_id,state,
          reference,checkout_id,subscription_id,plan,amount_cents,first_due_on,trial_confirmed)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'monthly',4990,CURRENT_DATE+7,TRUE)`,
        [account, user.id, String(n).padStart(64, '0'), 'cus_' + n, state, 'ref_' + n, checkoutId, subId]);
      return user.id;
    }

    async function remove(userId, admin = false) {
      const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { return { ...body, status: this.statusCode }; } };
      const req = { userId, body: { confirmation: 'EXCLUIR' } };
      return admin ? deleteUser({ userId: -1, params: { id: userId } }, res) : deleteOwnAccount(req, res);
    }

    let confirm = false;
    let deleted = false;
    let cancellations = 0;
    global.fetch = async (url, { method }) => {
      const { origin, pathname } = new URL(url);
      assert.equal(origin, 'https://api-sandbox.asaas.com');
      if (method === 'GET' && pathname === '/v3/subscriptions') return Response.json({
        data: [{ id: 'sub_paid', customer: 'cus_3', deleted, billingType: 'CREDIT_CARD',
          cycle: 'MONTHLY', status: 'ACTIVE', value: 49.9 }], hasMore: false });
      if (pathname.endsWith('/payments')) return Response.json({ data: [], hasMore: false });
      if (method === 'POST' && pathname === '/v3/checkouts/co_test/cancel') {
        return Response.json({ id: confirm ? 'co_test' : 'co_other', status: 'CANCELED' });
      }
      if (method === 'DELETE' && pathname === '/v3/subscriptions/sub_paid') {
        cancellations++;
        deleted = true;
        throw new Error('Resposta perdida depois da remoção');
      }
      assert.fail(method + ' ' + pathname);
    };
    const open = await seed('pending', null, null);
    assert.equal((await remove(open)).code, 'ACCOUNT_DELETE_BILLING_CLEANUP_FAILED');
    assert.equal((await pool.query("SELECT id FROM audit_logs WHERE actor_user_id = $1 AND action = 'account.deletion_billing_pending'", [open])).rowCount, 1);
    const pending = await seed('pending', 'co_test', null);
    assert.equal((await remove(pending)).status, 502);
    confirm = true;
    assert.equal((await remove(pending)).success, true);
    const paid = await seed('paid', 'co_paid', 'sub_paid');
    assert.equal((await remove(paid, true)).status, 409);
    assert.equal((await remove(paid)).status, 502);
    assert.equal((await remove(paid)).success, true);
    assert.equal(cancellations, 1);
    assert.deepEqual((await pool.query('SELECT id FROM users WHERE id = ANY($1::int[])', [created])).rows, [{ id: open }]);
  });
