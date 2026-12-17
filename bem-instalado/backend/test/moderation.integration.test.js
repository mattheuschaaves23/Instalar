const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const moderation = require('../services/moderation');

async function fixture() {
  const target = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname), 'Use PostgreSQL local isolado.');
  const sql = new (require('pg').Client)({ connectionString: target.href, ssl: false });
  await sql.connect();
  const query = (text, args) => sql.query(text, args);
  const db = { query, connect: async () => ({ query, release() {} }) };
  try {
  await query(`
    CREATE TEMP TABLE users (
      id serial PRIMARY KEY, name text NOT NULL, business_name text, account_type text NOT NULL,
      is_admin boolean NOT NULL DEFAULT false, public_profile boolean, certification_verified boolean,
      public_profile_approved_at timestamptz, deleted_at timestamptz, city text, state text,
      latitude numeric, longitude numeric, service_radius_km int DEFAULT 80
    );
    CREATE TEMP TABLE service_requests (
      id serial PRIMARY KEY, client_user_id int REFERENCES users(id) ON DELETE CASCADE,
      direct_installer_id int REFERENCES users(id) ON DELETE CASCADE,
      selected_installer_id int REFERENCES users(id) ON DELETE CASCADE,
      selected_at timestamptz,
      client_name text, client_phone text, details text, client_access_token text, service_label text, status text,
      expires_at timestamptz, latitude numeric, longitude numeric, city text, state text, neighborhood text,
      rooms text[], place_type text, photo_urls jsonb DEFAULT '[]', created_at timestamptz DEFAULT now()
    );
    CREATE TEMP TABLE service_request_interests (
      id serial PRIMARY KEY, request_id int REFERENCES service_requests(id) ON DELETE CASCADE,
      installer_id int REFERENCES users(id) ON DELETE CASCADE, status text, quote_preview jsonb, created_at timestamptz DEFAULT now()
    );
    CREATE TEMP TABLE installer_reviews (
      id serial PRIMARY KEY, installer_id int REFERENCES users(id) ON DELETE CASCADE,
      reviewer_user_id int REFERENCES users(id) ON DELETE CASCADE, comment text
    );
    CREATE TEMP TABLE budgets (id int PRIMARY KEY, source_service_request_id int UNIQUE, user_id int, status text);
    CREATE TEMP TABLE service_proposals (service_request_id int PRIMARY KEY, installer_id int, status text);
    INSERT INTO users(name,business_name,account_type,public_profile,certification_verified,city,state) VALUES
      ('Cliente teste',null,'client',false,false,'Palhoça','SC'),
      ('Instalador teste','Empresa teste','installer',true,true,'Palhoça','SC'),
      ('Instalador reservado',null,'installer',false,false,'Palhoça','SC'),
      ('Admin fictício',null,'installer',false,false,'Palhoça','SC'),
      ('Outro cliente',null,'client',false,false,'Palhoça','SC');
    UPDATE users SET is_admin = true WHERE id = 4;
    INSERT INTO service_requests(client_user_id,direct_installer_id,selected_installer_id,client_name,client_phone,
      client_access_token,details,service_label,status,expires_at,city,state) VALUES
      (1,null,null,'Nome privado','telefone privado','token privado','endereço privado',
        'Papel de parede','open',now()+interval '1 day','Palhoça','SC'),
      (null,2,null,'Nome privado','telefone privado','token privado','endereço privado',
        'Papel de parede','direct_pending',now()+interval '1 day','Palhoça','SC'),
      (5,3,null,'Nome privado','telefone privado','token privado','endereço privado',
        'Papel de parede','direct_pending',now()+interval '1 day','Palhoça','SC'),
      (1,null,3,'Nome privado','telefone privado','token privado','endereço privado',
        'Papel de parede','selected',now()+interval '1 day','Palhoça','SC'),
      (5,null,null,'Nome privado','telefone privado','token privado','endereço privado',
        'Papel de parede','open',now()+interval '1 day','Goiânia','GO');
    INSERT INTO service_request_interests(request_id,installer_id,status) VALUES (4,3,'selected');
    INSERT INTO installer_reviews(installer_id,reviewer_user_id,comment) VALUES (2,1,'Avaliação teste'),(3,5,'Privada teste');
  `);
  const migration = readFileSync(path.join(__dirname, '../db/migrations/032_content_moderation.sql'), 'utf8');
  await query(migration.replaceAll('CREATE TABLE ', 'CREATE TEMP TABLE '));
  return { db, close: () => sql.end() };
  } catch (error) { await sql.end(); throw error; }
}

test('moderation inputs accept only safe domain identifiers, categories and bounded text', () => {
  assert.deepEqual(moderation.parseTarget({ targetType: 'review', targetId: '2' }), { targetType: 'review', targetId: 2 });
  for (const input of [
    { targetType: 'users', targetId: 1 }, { targetType: 'review', targetId: true },
    { targetType: 'profile', targetId: '1e3' }, { targetType: 'profile', targetId: 2147483648 },
    { targetType: 'service_request', targetId: 0 },
  ]) assert.throws(() => moderation.parseTarget(input), { status: 400 });
});

test('reports and blocks enforce scoped targets, avoid duplicates and preserve request and review records',
  { skip: !process.env.TEST_DATABASE_URL }, async () => {
    const { db, close } = await fixture();
    try {
      const profile = { targetType: 'profile', targetId: 2 };
      const report = { ...profile, reason: 'privacy', details: 'Verificar exposição no perfil.' };
      const created = await moderation.createReport(db, 1, report);
      assert.deepEqual(await moderation.createReport(db, 1, report), created);
      await assert.rejects(moderation.createReport(db, 1, { ...report, reason: 'inventado' }), { status: 400 });
      await assert.rejects(moderation.createReport(db, 1, { ...report, details: 'x'.repeat(1001) }), { status: 400 });
      await assert.rejects(moderation.createReport(db, 2, report), { status: 422 });
      await assert.rejects(moderation.createReport(db, 5, { ...report, targetId: 3 }), { status: 404 });
      await assert.rejects(moderation.createReport(db, 5, { ...report, targetType: 'review', targetId: 2 }), { status: 422 });
      await assert.rejects(moderation.createReport(db, 2, { ...report, targetType: 'service_request', targetId: 3 }), { status: 404 });
      await assert.rejects(moderation.createReport(db, 2, { ...report, targetType: 'service_request', targetId: 5 }), { status: 404 });
      assert.equal((await moderation.createReport(db, 1, { ...report, targetId: 3 })).status, 'open');
      const guest = { targetType: 'service_request', targetId: 2 };
      assert.equal((await moderation.createReport(db, 2, { ...guest, reason: 'spam' })).status, 'open');
      await assert.rejects(moderation.blockTarget(db, 2, guest), { status: 422, code: 'BLOCK_TARGET_UNAVAILABLE' });
      assert.deepEqual(await moderation.blockTarget(db, 1, profile), { id: 2, name: 'Empresa teste' });
      assert.deepEqual(await moderation.blockTarget(db, 1, profile), { id: 2, name: 'Empresa teste' });
      assert.deepEqual(await moderation.listBlocks(db, 1), [{ id: 2, name: 'Empresa teste' }]);
      assert.deepEqual(await moderation.listBlocks(db, 2), []);
      const authenticatedOrder = { targetType: 'service_request', targetId: 1 };
      assert.deepEqual(await moderation.blockTarget(db, 2, authenticatedOrder), { id: 1, name: 'Cliente teste' });
      assert.deepEqual(await moderation.blockTarget(db, 2, { targetType: 'review', targetId: 1 }), { id: 1, name: 'Cliente teste' });
      await moderation.unblockUser(db, 1, 2);
      await moderation.unblockUser(db, 1, 2);
      assert.deepEqual(await moderation.listBlocks(db, 1), []);
      assert.equal((await moderation.listBlocks(db, 2)).length, 1);
      assert.equal((await db.query('SELECT count(*)::int AS total FROM service_requests')).rows[0].total, 5);
      assert.equal((await db.query('SELECT count(*)::int AS total FROM installer_reviews')).rows[0].total, 2);
    } finally { await close(); }
  });

test('admin decisions change visibility, keep immutable history and never expose request secrets',
  { skip: !process.env.TEST_DATABASE_URL }, async () => {
    const { db, close } = await fixture();
    try {
      const input = { targetType: 'service_request', targetId: 2, reason: 'privacy', details: 'Revisar pedido.' };
      const created = await moderation.createReport(db, 2, input);
      const queue = await moderation.listReports(db, { status: 'open', limit: 1, offset: 0 });
      assert.equal(queue.items[0].id, created.id);
      assert.equal(queue.items[0].targetLabel, 'Pedido #2');
      assert.equal(queue.items[0].targetPreview, 'Papel de parede');
      assert.doesNotMatch(JSON.stringify(queue), /(nome privado|telefone privado|token privado|endereço privado)/i);
      await assert.rejects(moderation.decideReport(db, 4, created.id, { action: 'hide' }), { status: 400, code: 'MODERATION_NOTE_REQUIRED' });
      await assert.rejects(moderation.decideReport(db, 2, created.id, { action: 'hide', note: 'Acesso restrito.' }), { status: 403 });
      await assert.rejects(moderation.decideReport(db, 4, created.id, { action: 'restore', note: 'Ainda não oculto.' }), { status: 409 });
      const hidden = await moderation.decideReport(db, 4, created.id, { action: 'hide', note: 'Confirmado.' });
      assert.equal(hidden.status, 'resolved');
      assert.equal(hidden.targetHidden, true);
      const restored = await moderation.decideReport(db, 4, created.id, { action: 'restore', note: 'Revisão concluída.' });
      assert.equal(restored.targetHidden, false);
      await assert.rejects(moderation.decideReport(db, 4, created.id, { action: 'restore', note: 'Já restaurado.' }), { status: 409 });
      const audit = (await db.query('SELECT action, actor_user_id FROM moderation_decisions ORDER BY id')).rows;
      assert.deepEqual(audit, [{ action: 'hide', actor_user_id: 4 }, { action: 'restore', actor_user_id: 4 }]);
      assert.equal((await db.query('SELECT status FROM service_requests WHERE id = 2')).rows[0].status, 'direct_pending');
      const later = await moderation.createReport(db, 2, input);
      assert.notEqual(later.id, created.id);
      assert.equal((await moderation.decideReport(db, 4, later.id, { action: 'dismiss', note: 'Sem ação adicional.' })).status, 'dismissed');
      await db.query('DELETE FROM users WHERE id = 2');
      assert.equal((await db.query('SELECT reporter_user_id FROM moderation_reports WHERE id = $1', [created.id])).rows[0].reporter_user_id, null);
      assert.equal((await db.query('SELECT count(*)::int AS total FROM moderation_decisions')).rows[0].total, 3);
    } finally { await close(); }
  });

test('publishing terms acceptance is explicit, current, durable and account-specific',
  { skip: !process.env.TEST_DATABASE_URL }, async () => {
    const { db, close } = await fixture();
    try {
      const version = moderation.UGC_TERMS_VERSION;
      assert.equal(await moderation.hasAcceptedUgcTerms(db, 1), false);
      await assert.rejects(moderation.acceptUgcTerms(db, 1, 'antigo'), { status: 409 });
      await moderation.acceptUgcTerms(db, 1, version);
      await moderation.acceptUgcTerms(db, 1, version);
      assert.equal(await moderation.hasAcceptedUgcTerms(db, 1), true);
      assert.equal(await moderation.hasAcceptedUgcTerms(db, 2), false);
      assert.equal((await db.query('SELECT count(*)::int AS total FROM user_ugc_acceptances')).rows[0].total, 1);
    } finally { await close(); }
  });
