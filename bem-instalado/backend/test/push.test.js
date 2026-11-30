const test = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../config/database');
const { getDeviceCapabilities } = require('../controllers/notificationController');
const { sendPushToUser } = require('../services/push');

function env(t, changes) {
  for (const [name, value] of Object.entries(changes)) {
    const previous = process.env[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
}

function capabilities() {
  return getDeviceCapabilities(null, { json: (body) => body });
}

test('canal web disponível não anuncia Firebase Android como configurado', (t) => {
  env(t, {
    FIREBASE_SERVICE_ACCOUNT_JSON: undefined,
    WEB_PUSH_VAPID_PUBLIC_KEY: 'fixture',
    WEB_PUSH_VAPID_PRIVATE_KEY: 'fixture',
    WEB_PUSH_SUBJECT: 'mailto:qa@example.test',
  });
  t.mock.method(require('web-push'), 'setVapidDetails', () => {});
  assert.deepEqual(capabilities(), {
    push_configured: true, native_push_configured: false, web_push_configured: true,
  });
});

test('quando não há canais configurados, o push não abre consulta ao banco', async (t) => {
  env(t, { FIREBASE_SERVICE_ACCOUNT_JSON: 'invalid-json', WEB_PUSH_VAPID_PUBLIC_KEY: undefined });
  const query = t.mock.method(pool, 'query', async () => { throw new Error('consulta inesperada'); });
  assert.equal(capabilities().native_push_configured, false);
  assert.deepEqual(await sendPushToUser({ userId: 12 }), { sent: 0, reason: 'not_configured' });
  assert.equal(query.mock.callCount(), 0);
});

test('FCM usa o canal Android correto e desativa somente os tokens invalidados', async (t) => {
  const projectId = 'instalapro-test-project';
  env(t, {
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      project_id: projectId, client_email: 'test@example.test', private_key: 'not-a-real-key',
    }),
    WEB_PUSH_VAPID_PUBLIC_KEY: undefined,
  });
  const admin = require('firebase-admin/app');
  t.mock.getter(admin, 'getApps', () => () => [{ name: '[DEFAULT]' }]);
  t.mock.getter(admin, 'cert', () => () => ({}));
  const initialize = t.mock.fn((options, name) => {
    assert.equal(options.projectId, projectId);
    assert.equal(name, 'instalapro-push');
    return { name };
  });
  t.mock.getter(admin, 'initializeApp', () => initialize);
  t.mock.method(require('firebase-admin/messaging'), 'getMessaging', (app) => {
    assert.equal(app.name, 'instalapro-push');
    return {
      async sendEachForMulticast(payload) {
        assert.deepEqual(payload.tokens, ['token-without-personal-details', 'invalid-token']);
        assert.equal(payload.android.notification.channelId, 'instalapro_alerts');
        assert.equal(payload.android.notification.visibility, 'private');
        assert.notEqual(payload.android.notification.body, payload.notification.body);
        assert.equal(payload.data.requestId, '42');
        return {
          successCount: 1,
          failureCount: 1,
          responses: [{ success: true }, { error: { code: 'messaging/registration-token-not-registered' } }],
        };
      },
    };
  });
  const updates = [];
  t.mock.method(pool, 'query', async (sql, params) => {
    if (sql.startsWith('UPDATE')) {
      updates.push(params);
      return { rows: [] };
    }
    assert.match(sql, /platform IN \('android', 'ios'\)/);
    assert.deepEqual(params, [12]);
    return { rows: [
      { id: 101, token: 'token-without-personal-details' },
      { id: 102, token: 'invalid-token' },
    ] };
  });
  assert.deepEqual(await sendPushToUser({
    userId: 12, title: 'Pedido direto recebido', body: 'Dados que não devem aparecer na tela bloqueada', data: { requestId: 42 },
  }), { sent: 1, failed: 1, reason: undefined });
  assert.equal(initialize.mock.callCount(), 1);
  assert.deepEqual(updates, [[[102]]]);
});
