const test = require('node:test');
const assert = require('node:assert/strict');

const enabled = Boolean(process.env.TEST_DATABASE_URL);
const location = { street: 'Rua protegida', house_number: '123', neighborhood: 'Centro', zip_code: '88130-000' };

async function requestJson(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

test('cadastro, pagamento, proposta, contratação e conclusão com SMTP simulado', { skip: !enabled }, async (t) => {
  const target = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname), 'Teste de escrita exige PostgreSQL local/isolado.');
  process.env.DATABASE_URL = target.toString();
  process.env.DATABASE_SSL = 'false';
  process.env.NODE_ENV = 'test';
  process.env.EXPOSE_PASSWORD_RESET_TOKEN_FOR_TESTS = 'true';
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-test-secret-with-at-least-32-characters';
  process.env.ALLOW_MANUAL_SUBSCRIPTION_CONFIRMATION = 'true';
  process.env.FRONTEND_URL = 'http://127.0.0.1:3000';
  process.env.DB_POOL_MAX = '4';
  process.env.SMTP_HOST = 'smtp.example.test';
  process.env.SMTP_USER = 'qa@example.test';
  process.env.SMTP_PASSWORD = 'local-test-only';
  const sentMail = [];
  t.mock.method(require('nodemailer'), 'createTransport', () => ({
    async sendMail(message) {
      assert.match(message.to, /@example\.test$/);
      sentMail.push(message);
      return { messageId: 'local-test-only' };
    },
    close() {},
  }));

  const pool = require('../config/database');
  const { app, ensureRuntimeSchema } = require('../server');
  await ensureRuntimeSchema();
  // Isolated TEST_DATABASE_URL only: repeated local runs must not consume the
  // previous fixture's quota. The real limiter remains enabled during requests.
  await pool.query("DELETE FROM api_rate_limits WHERE scope LIKE 'POST:/api/public:/service-requests%'");

  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const email = `fluxo-${suffix}@example.test`;
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const { UGC_TERMS_VERSION } = require('../services/moderation');
  const moderationCall = (path, headers, method, data) => requestJson(baseUrl, '/api/moderation' + path, {
    method, headers, ...(data ? { body: JSON.stringify(data) } : {}),
  });

  let installerId = null;
  let secondInstallerId = null;
  let clientId = null;
  try {
    const docs = require('../../shared/legalDocuments.json');
    const acceptance = { terms: docs.terms.version, privacy: docs.privacy.version };
    const missingTerms = await requestJson(baseUrl, '/api/auth/register', {
      method: 'POST', body: JSON.stringify({
        name: 'Instalador Teste', email, password: 'TesteSeguro123!', phone: '48999999999', business_name: 'Teste Papel',
      }),
    });
    assert.equal(missingTerms.body.code, 'ACCOUNT_TERMS_REQUIRED', JSON.stringify(missingTerms.body));
    const registration = await requestJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Instalador Teste',
        email,
        password: 'TesteSeguro123!',
        phone: '48999999999',
        business_name: 'Teste Papel',
        platform: 'android',
        legal_acceptance: acceptance,
      }),
    });
    assert.equal(registration.response.status, 201, JSON.stringify(registration.body));
    installerId = registration.body.user.id;
    assert.equal(registration.body.email_verification.delivery, 'sent');
    const verificationToken = new URL(sentMail.find((mail) => mail.to === email).text.match(/http:\/\/[^\s]+/)[0]).searchParams.get('token');
    const token = registration.body.token;
    const authHeaders = { Authorization: `Bearer ${token}` };
    const verified = await requestJson(baseUrl, '/api/auth/verify-email', {
      method: 'POST', headers: authHeaders, body: JSON.stringify({ token: verificationToken }),
    });
    assert.equal(verified.response.status, 200, JSON.stringify(verified.body));
    const registerAudit = await pool.query("SELECT action FROM audit_logs WHERE actor_user_id = $1 AND action IN ('auth.register_success', 'auth.email_verified')", [installerId]);
    assert.equal(registerAudit.rowCount, 2);
    const termsAudit = await pool.query("SELECT metadata FROM audit_logs WHERE actor_user_id = $1 AND action = 'auth.terms_accepted'", [installerId]);
    assert.deepEqual(termsAudit.rows.map(row => row.metadata), [
      { ...acceptance, accountType: 'installer', source: 'password_registration' },
    ]);
    const installerProfile = await requestJson(baseUrl, '/api/users/profile', { headers: authHeaders });
    assert.equal(installerProfile.response.status, 200, JSON.stringify(installerProfile.body));
    assert.ok(Array.isArray(installerProfile.body.installation_gallery));
    assert.equal(installerProfile.response.headers.get('Cache-Control'), 'private, no-store');
    const csrfResponse = await requestJson(baseUrl, '/api/auth/csrf');
    assert.equal(csrfResponse.response.headers.get('Cache-Control'), 'private, no-store');
    const invalidJson = await requestJson(baseUrl, '/api/auth/login', { method: 'POST', body: '{"email":' });
    assert.equal(invalidJson.response.status, 400);
    assert.deepEqual(invalidJson.body, { error: 'Requisição inválida.' });

    const support = await requestJson(baseUrl, '/api/support/me', { headers: authHeaders });
    assert.equal(support.response.status, 200, JSON.stringify(support.body));
    assert.equal(support.body.conversation.installer_id, installerId);
    const sentMessage = await requestJson(baseUrl, '/api/support/messages', {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ body: 'Mensagem fictícia para validar o suporte local.' }),
    });
    assert.equal(sentMessage.response.status, 201, JSON.stringify(sentMessage.body));
    const supportHistory = await requestJson(baseUrl, '/api/support/me', { headers: authHeaders });
    assert.equal(supportHistory.response.status, 200, JSON.stringify(supportHistory.body));
    assert.equal(supportHistory.body.messages.length, 1);
    assert.equal(supportHistory.body.messages[0].body, 'Mensagem fictícia para validar o suporte local.');

    assert.deepEqual((await moderationCall('/terms', authHeaders)).body, { version: UGC_TERMS_VERSION, accepted: false });
    const unconsentedProfile = await requestJson(baseUrl, '/api/users/profile', {
      method: 'PUT', headers: authHeaders, body: JSON.stringify({ bio: 'Perfil fictício' }),
    });
    assert.equal(unconsentedProfile.response.status, 409);
    assert.equal((await moderationCall('/terms', authHeaders, 'PUT', { version: UGC_TERMS_VERSION })).response.status, 200);
    const unsafeCertificate = await requestJson(baseUrl, '/api/users/profile', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ certificate_file: 'https://example.test/captura-token.pdf' }),
    });
    assert.equal(unsafeCertificate.response.status, 400, JSON.stringify(unsafeCertificate.body));

    const clientRegistration = await requestJson(baseUrl, '/api/auth/register/client', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Cliente Conta Teste',
        email: `cliente-${email}`,
        password: 'ClienteSeguro123!',
        phone: '48988888888',
        platform: 'android',
      }),
    });
    assert.equal(clientRegistration.response.status, 201, JSON.stringify(clientRegistration.body));
    clientId = clientRegistration.body.user.id;
    assert.equal(clientRegistration.body.user.account_type, 'client');
    const clientHeaders = { Authorization: `Bearer ${clientRegistration.body.token}` };

    await pool.query(
      'UPDATE users SET email_verified_at = NOW() WHERE id = $1',
      [clientId]
    );

    const payment = await requestJson(baseUrl, '/api/subscriptions/pay', {
      method: 'POST', headers: authHeaders, body: JSON.stringify({}),
    });
    assert.equal(payment.response.status, 200, JSON.stringify(payment.body));
    assert.ok(payment.body.payment?.external_id);

    const confirmation = await requestJson(
      baseUrl,
      `/api/subscriptions/payment/${encodeURIComponent(payment.body.payment.external_id)}/confirm`,
      { method: 'POST', headers: authHeaders, body: JSON.stringify({}) }
    );
    assert.equal(confirmation.response.status, 200, JSON.stringify(confirmation.body));
    assert.equal(confirmation.body.status, 'paid');

    await pool.query(
      `UPDATE users SET city = 'Palhoça', state = 'SC', latitude = -27.6453, longitude = -48.6679,
        service_radius_km = 80, certificate_file = $1,
        certification_verified = TRUE, public_profile = TRUE WHERE id = $2`,
      ['https://example.test/certificado.pdf', installerId]
    );

    const search = await requestJson(baseUrl, '/api/public/installers?city=Palhoca&state=SC');
    assert.equal(search.response.status, 200, JSON.stringify(search.body));
    const publicInstaller = search.body.installers.find((item) => item.id === installerId);
    assert.ok(publicInstaller);
    assert.equal(publicInstaller.phone, undefined);
    assert.equal(publicInstaller.whatsapp_link, null);

    const secondRegistration = await requestJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Segundo Instalador Teste',
        email: `segundo-${email}`,
        password: 'TesteSeguro123!',
        phone: '48977777777',
        business_name: 'Outro Papel Teste',
        platform: 'android',
      }),
    });
    assert.equal(secondRegistration.response.status, 201, JSON.stringify(secondRegistration.body));
    secondInstallerId = secondRegistration.body.user.id;
    const secondInstallerHeaders = { Authorization: `Bearer ${secondRegistration.body.token}` };

    await pool.query(
      'UPDATE users SET email_verified_at = NOW() WHERE id = $1',
      [secondInstallerId]
    );

    await pool.query(
      `UPDATE users SET city = 'Palhoça', state = 'SC', latitude = -27.6460, longitude = -48.6685,
        service_radius_km = 80, certificate_file = $1,
        certification_verified = FALSE, public_profile = FALSE, is_admin = FALSE WHERE id = $2`,
      [null, secondInstallerId]
    );

    const walls = [
      { room: 'Sala', width: '3,20', height: '2.60', rolls: '2' },
      { room: 'Sala', width: 1, height: 2.6 },
      { room: 'Quarto', width: 2, height: 2.8 },
    ];
    const environments = [
      { name: 'Sala · Parede 1', width: 3.2, height: 2.6, rolls: 2 },
      { name: 'Sala · Parede 2', width: 1, height: 2.6, rolls: null },
      { name: 'Quarto', width: 2, height: 2.8, rolls: null },
    ];
    const order = await requestJson(baseUrl, '/api/public/service-requests', {
      method: 'POST',
      body: JSON.stringify({
        client_name: 'Cliente Teste',
        client_email: `cliente-${email}`,
        client_phone: '48988888888',
        whatsapp_contact_consent: true,
        service: 'wallpaper',
        service_label: 'Instalação de papel de parede',
        rooms: ['Sala', 'Quarto'],
        measurement_status: 'known', wall_measurements: walls,
        city: 'Palhoça',
        state: 'SC',
        latitude: -27.6450,
        longitude: -48.6682,
        ...location,
        details: 'Detalhes privados do ambiente',
        photo_urls: ['https://example.test/foto-privada.jpg'],
        privacy_consent: true,
      }),
    });
    assert.equal(order.response.status, 201, JSON.stringify(order.body));
    const serviceRequest = order.body.service_request;
    assert.ok(serviceRequest.client_access_token);
    const guestCookie = order.response.headers.get('set-cookie').split(';')[0];
    assert.match(guestCookie, /^instalarpro_choice=/);
    assert.ok(!guestCookie.includes(serviceRequest.client_access_token));

    const claim = await requestJson(baseUrl, `/api/public/service-requests/${serviceRequest.id}/claim`, {
      method: 'POST',
      headers: {
        ...clientHeaders,
        'X-Client-Request-Token': serviceRequest.client_access_token,
      },
      body: JSON.stringify({}),
    });
    assert.equal(claim.response.status, 200, JSON.stringify(claim.body));

    const myRequests = await requestJson(baseUrl, '/api/public/service-requests/mine', {
      headers: clientHeaders,
    });
    assert.equal(myRequests.response.status, 200, JSON.stringify(myRequests.body));
    assert.ok(myRequests.body.requests.some((item) => item.id === serviceRequest.id));

    const available = await requestJson(baseUrl, '/api/opportunities?status=open', {
      headers: authHeaders,
    });
    assert.equal(available.response.status, 200, JSON.stringify(available.body));
    const privateOpportunity = available.body.opportunities.find((item) => item.id === serviceRequest.id);
    assert.ok(privateOpportunity);
    assert.equal(privateOpportunity.client_name, null);
    assert.equal(privateOpportunity.client_phone, null);
    assert.equal(privateOpportunity.can_contact_on_interest, true);
    assert.equal(privateOpportunity.interest_whatsapp_url, null);
    assert.equal(privateOpportunity.address_reference, null);
    assert.equal(privateOpportunity.details, 'Detalhes privados do ambiente');
    assert.deepEqual(privateOpportunity.photo_urls, ['https://example.test/foto-privada.jpg']);
    assert.ok(privateOpportunity.distance_km < 1);

    const interest = await requestJson(baseUrl, `/api/opportunities/${serviceRequest.id}/interest`, {
      method: 'POST', headers: authHeaders, body: JSON.stringify({}),
    });
    assert.equal(interest.response.status, 200, JSON.stringify(interest.body));
    const chat = new URL(interest.body.opportunity.interest_whatsapp_url);
    assert.equal(chat.origin, 'https://wa.me');
    assert.equal(chat.pathname, '/5548988888888');
    assert.match(chat.searchParams.get('text'), /Escolher este instalador/);
    assert.ok(chat.searchParams.get('text').includes(`/installers/${installerId}?pedido=${serviceRequest.id}`));
    const profileUrl = new URL(chat.searchParams.get('text').split('\n').at(-1));
    assert.match(profileUrl.hash, /^#escolha=[A-Za-z0-9_-]{43}$/);
    assert.equal(profileUrl.search, '?pedido=' + serviceRequest.id);
    assert.ok(!chat.searchParams.get('text').includes(serviceRequest.client_access_token));
    assert.equal(interest.body.opportunity.address_reference, null);
    assert.equal(interest.body.opportunity.client_email, null);
    const myInterests = await requestJson(baseUrl, '/api/opportunities?status=interested', { headers: authHeaders });
    assert.equal(myInterests.body.opportunities.find((item) => item.id === serviceRequest.id)?.interest_whatsapp_url, chat.href);
    const quotePath = `/api/budgets/opportunity/${serviceRequest.id}`;
    const firstQuote = await requestJson(baseUrl, quotePath, { headers: authHeaders });
    assert.deepEqual(firstQuote.body.request.direct_quote_details, { environments });
    assert.ok(!JSON.stringify(firstQuote.body).includes(location.street));
    const preview = { price_per_roll: 150, environments: [{ name: 'Sala', height: 3, width: 4 }], total_amount: 1,
      upfront_payment_terms: [{ method: 'pix', discount_percent: 5 }] };
    const savePreview = (headers) => requestJson(baseUrl, quotePath, { method: 'PUT', headers, body: JSON.stringify(preview) });
    assert.equal((await savePreview(secondInstallerHeaders)).response.status, 404);
    const quoteResponse = await savePreview(authHeaders);
    assert.equal(quoteResponse.response.status, 200, JSON.stringify(quoteResponse.body));
    const prepared = new URL(quoteResponse.body.link);
    assert.equal(prepared.pathname, chat.pathname);
    const message = prepared.searchParams.get('text');
    assert.equal(message.split('\n').at(-1), profileUrl.href);
    assert.ok(message.includes(`/installers/${installerId}?pedido=${serviceRequest.id}`));
    assert.match(message, /• Sala · 3 rolos — R\$ 450,00/);
    assert.doesNotMatch(message, /rolo\(s\)|Tenho interesse|Veja meu perfil:/);
    assert.match(message, /Escolher este instalador/);
    assert.match(message, /Total: R\$ 450,00/);
    assert.match(message, /Pix.*5%/i);
    assert.ok(!message.includes(serviceRequest.client_access_token));
    const savedQuote = (await requestJson(baseUrl, quotePath, { headers: authHeaders })).body.request;
    assert.equal(savedQuote.quote_preview.total_amount, 450);
    const listed = await requestJson(baseUrl, '/api/opportunities?status=interested', { headers: authHeaders });
    assert.equal(listed.body.opportunities.find((item) => item.id === serviceRequest.id)?.my_quote_total, 450);
    for (const field of ['client_phone', 'client_email', 'street', 'zip_code', 'address_reference', 'client_access_token']) {
      assert.equal(savedQuote[field], undefined);
    }
    const repeatedInterest = await requestJson(baseUrl, `/api/opportunities/${serviceRequest.id}/interest`, {
      method: 'POST', headers: authHeaders, body: JSON.stringify({}),
    });
    assert.equal(repeatedInterest.response.status, 200, JSON.stringify(repeatedInterest.body));
    assert.equal(repeatedInterest.body.opportunity.interest_whatsapp_url, chat.href);
    const remoteProfile = await requestJson(baseUrl, '/api/public' + profileUrl.pathname + profileUrl.search, {
      headers: { 'X-Guest-Choice': String(installerId), 'X-WhatsApp-Choice': new URLSearchParams(profileUrl.hash.slice(1)).get('escolha') },
    });
    assert.equal(remoteProfile.body.guest_choice?.requires_address, true, 'pedido de conta também aceita link sem login');
    assert.ok(!JSON.stringify(remoteProfile.body).includes(serviceRequest.client_access_token));
    const interestMail = sentMail.filter((mail) => mail.subject.includes('Novo instalador interessado'));
    assert.equal(interestMail.length, 1);
    const profilePath = `/installers/${installerId}?pedido=${serviceRequest.id}`;
    assert.ok(interestMail[0].text.includes(
      `${profilePath}#pedido=${serviceRequest.id}&acesso=${serviceRequest.client_access_token}`
    ));
    const clientNotices = await requestJson(baseUrl, '/api/notifications', { headers: clientHeaders });
    assert.equal(clientNotices.response.status, 200);
    assert.equal(clientNotices.body.filter((item) => item.action_path === profilePath).length, 1);

    const secondInterest = await requestJson(baseUrl, `/api/opportunities/${serviceRequest.id}/interest`, {
      method: 'POST', headers: secondInstallerHeaders, body: JSON.stringify({}),
    });
    assert.equal(secondInterest.response.status, 200, JSON.stringify(secondInterest.body));
    assert.equal((await requestJson(baseUrl, quotePath, { headers: secondInstallerHeaders })).body.request.quote_preview, null);
    const otherList = await requestJson(baseUrl, '/api/opportunities?status=interested', { headers: secondInstallerHeaders });
    assert.equal(otherList.body.opportunities.find((item) => item.id === serviceRequest.id)?.my_quote_total, null);
    const minimalProfile = await requestJson(baseUrl, '/api/users/profile', { headers: secondInstallerHeaders });
    assert.equal(minimalProfile.body.order_readiness.ready, true);
    assert.equal(minimalProfile.body.certification_verified, false);
    assert.equal(minimalProfile.body.public_profile, false);
    assert.equal(minimalProfile.body.is_admin, false);
    assert.equal(minimalProfile.body.certificate_file, null);
    const minimalEligibility = await requestJson(baseUrl, '/api/opportunities', { headers: secondInstallerHeaders });
    assert.equal(minimalEligibility.body.eligibility.can_express_interest, true);

    // Check every essential field on the server: no hidden certificate,
    // portfolio or public-directory requirement can stand in for these.
    for (const [field, value, missingField] of [
      ['name', ' ', 'name'], ['phone', '123', 'phone'], ['city', '', 'city'],
      ['state', 'XX', 'state'], ['email_verified_at', null, 'email_verified'],
    ]) {
      const original = minimalProfile.body[field];
      await pool.query(`UPDATE users SET ${field} = $1 WHERE id = $2`, [value, secondInstallerId]);
      const blocked = await requestJson(baseUrl, `/api/opportunities/${serviceRequest.id}/interest`, {
        method: 'POST', headers: secondInstallerHeaders, body: '{}',
      });
      assert.equal(blocked.response.status, 403, JSON.stringify(blocked.body));
      if (field === 'email_verified_at') {
        assert.equal(blocked.body.code, 'EMAIL_VERIFICATION_REQUIRED');
      } else {
        assert.equal(blocked.body.code, 'PROFILE_ESSENTIALS_REQUIRED');
        assert.ok(blocked.body.missing_fields.includes(missingField));
      }
      await pool.query(`UPDATE users SET ${field} = $1 WHERE id = $2`, [original, secondInstallerId]);
    }

    // The WhatsApp URL must not make an unpublished installer's profile public.
    const privateProfile = `/api/public/installers/${secondInstallerId}`;
    const linkedPrivateProfile = `${privateProfile}?pedido=${serviceRequest.id}`;
    const accessHeaders = { 'X-Client-Request-Token': serviceRequest.client_access_token };
    for (const [path, headers] of [
      [privateProfile, {}],
      [linkedPrivateProfile, {}],
      [linkedPrivateProfile, authHeaders],
      [linkedPrivateProfile, { Cookie: guestCookie, 'X-Guest-Choice': String(secondInstallerId) }], // already claimed
      [linkedPrivateProfile, { 'X-Client-Request-Token': 'invalid-token' }],
      [`${privateProfile}?pedido=${serviceRequest.id + 1}`, accessHeaders],
    ]) {
      const blockedProfile = await requestJson(baseUrl, path, { headers });
      assert.equal(blockedProfile.response.status, 404, JSON.stringify(blockedProfile.body));
    }
    for (const headers of [clientHeaders, accessHeaders]) {
      const allowedProfile = await requestJson(baseUrl, linkedPrivateProfile, { headers });
      assert.equal(allowedProfile.response.status, 200, JSON.stringify(allowedProfile.body));
      assert.equal(allowedProfile.body.installer.id, secondInstallerId);
      assert.equal(allowedProfile.body.installer.phone, undefined);
      assert.match(allowedProfile.response.headers.get('cache-control'), /no-store/);
      assert.equal(allowedProfile.body.installer.certificate_verified, false);
    }

    const interested = await requestJson(
      baseUrl,
      `/api/public/service-requests/${serviceRequest.id}/interests`,
      { headers: clientHeaders }
    );
    assert.equal(interested.response.status, 200, JSON.stringify(interested.body));
    assert.equal(interested.body.interests.length, 2);
    const chosenInterest = interested.body.interests.find((item) => item.installer_id === installerId);
    assert.ok(chosenInterest);

    const unauthorizedSelection = await requestJson(
      baseUrl,
      `/api/public/service-requests/${serviceRequest.id}/interests/${chosenInterest.id}/select`,
      { method: 'POST', headers: authHeaders, body: JSON.stringify({}) }
    );
    assert.equal(unauthorizedSelection.response.status, 400);

    assert.equal((await pool.query('SELECT id FROM budgets WHERE source_service_request_id = $1', [serviceRequest.id])).rowCount, 0);
    const selectPath = `/api/public/service-requests/${serviceRequest.id}/interests`;
    const selectionOptions = {
      method: 'POST',
      headers: { 'X-Client-Request-Token': serviceRequest.client_access_token },
      body: '{}',
    };
    const [selection, retriedSelection] = await Promise.all([
      requestJson(baseUrl, `${selectPath}/${chosenInterest.id}/select`, selectionOptions),
      requestJson(baseUrl, `${selectPath}/${chosenInterest.id}/select`, selectionOptions),
    ]);
    assert.equal(selection.response.status, 200, JSON.stringify(selection.body));
    assert.equal(retriedSelection.response.status, 200);
    assert.equal(selection.body.selected_interest.selected, true);
    assert.equal((await savePreview(authHeaders)).response.status, 404, 'o pedido escolhido usa o rascunho, não a prévia');
    assert.ok(selection.body.selected_interest.whatsapp_url);

    const draftList = await requestJson(baseUrl, '/api/budgets?include_drafts=true', { headers: authHeaders });
    assert.equal(draftList.response.status, 200, JSON.stringify(draftList.body));
    const drafts = draftList.body.filter((budget) => budget.source_service_request_id === serviceRequest.id);
    assert.equal(drafts.length, 1);
    const [draft] = drafts;
    assert.equal(draft.status, 'draft');
    assert.equal(draft.client_id, null);
    assert.equal(draft.client_name, 'Cliente Teste');
    const selectedFromWorkspace = await requestJson(baseUrl, `/api/opportunities?status=all&request_id=${serviceRequest.id}`, { headers: authHeaders });
    assert.equal(selectedFromWorkspace.response.status, 200, JSON.stringify(selectedFromWorkspace.body));
    assert.equal(selectedFromWorkspace.body.opportunities[0].linked_budget_id, draft.id);
    assert.equal(selectedFromWorkspace.body.opportunities[0].linked_budget_status, 'draft');
    assert.deepEqual((await requestJson(baseUrl, '/api/budgets', { headers: authHeaders })).body, []);
    assert.equal((await pool.query('SELECT id FROM clients WHERE user_id = $1', [installerId])).rowCount, 0);
    const draftPath = `/api/budgets/${draft.id}/draft`;
    const draftDetails = await requestJson(baseUrl, draftPath, { headers: authHeaders });
    assert.equal(draftDetails.response.status, 200, JSON.stringify(draftDetails.body));
    assert.equal(draftDetails.response.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(draftDetails.body.request.rooms, ['Sala', 'Quarto']);
    assert.match(draftDetails.body.request.measurement_detail, /Sala · Parede 1: 3,2 m × 2,6 m · 2 rolos/);
    assert.deepEqual(draftDetails.body.request.direct_quote_details.environments, environments);
    assert.equal(draftDetails.body.request.client_access_token, undefined);
    assert.equal(draftDetails.body.request.quote_preview.total_amount, 450);
    assert.equal(draftDetails.body.request.direct_quote_details.street, location.street);
    assert.equal(draftDetails.body.request.direct_quote_details.house_number, location.house_number);
    assert.equal((await requestJson(baseUrl, draftPath, { headers: secondInstallerHeaders })).response.status, 404);
    assert.equal((await requestJson(baseUrl, draftPath, { headers: clientHeaders })).response.status, 403);
    const getAlerts = (headers) => requestJson(baseUrl, '/api/notifications', { headers });
    const orderActionPath = `/opportunities?pedido=${serviceRequest.id}`;
    const alerts = (await getAlerts(authHeaders)).body.filter((item) => item.action_path === orderActionPath);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].title, 'Você foi escolhido');
    assert.equal(alerts[0].read, false);
    assert.equal((await getAlerts(secondInstallerHeaders)).body.some((item) => item.action_path === orderActionPath), false);
    assert.equal((await requestJson(baseUrl, `/api/budgets/${draft.id}/pdf`, { headers: authHeaders })).response.status, 409);
    assert.equal((await requestJson(baseUrl, `/api/budgets/${draft.id}/whatsapp`, { headers: authHeaders })).response.status, 409);
    assert.equal((await requestJson(baseUrl, `/api/budgets/${draft.id}/approve`, { method: 'PUT', headers: authHeaders, body: '{}' })).response.status, 409);

    const saveDraft = (headers, payload) => requestJson(baseUrl, draftPath, { method: 'PUT', headers, body: JSON.stringify(payload) });
    const complete = { price_per_roll: 150, environments: [{ name: 'Sala', height: 3, width: 4 }] };
    assert.equal((await saveDraft(authHeaders, { environments: complete.environments })).response.status, 400);
    assert.equal((await saveDraft(secondInstallerHeaders, complete)).response.status, 404);
    const completions = await Promise.all([
      saveDraft(authHeaders, complete),
      saveDraft(authHeaders, complete),
    ]);
    assert.deepEqual(completions.map(({ response }) => response.status), [200, 200], JSON.stringify(completions.map(({ body }) => body)));
    assert.deepEqual(completions[0].body, completions[1].body);
    const completed = completions[0].body;
    assert.equal(completed.id, draft.id);
    assert.equal(completed.status, 'pending');
    assert.equal(Number(completed.total_amount), 450);
    const shareBudget = () => requestJson(baseUrl, `/api/budgets/${draft.id}/whatsapp`, { headers: authHeaders });
    const share = await shareBudget();
    assert.equal(share.response.status, 200, JSON.stringify(share.body));
    assert.match(share.response.headers.get('cache-control'), /no-store/);
    const shared = new URL(share.body.link);
    assert.equal(shared.pathname, chat.pathname);
    assert.match(shared.searchParams.get('text'), /Sala.*450,00/);
    assert.ok(shared.searchParams.get('text').includes(`Orçamento #${draft.id}`));
    assert.equal((await pool.query('SELECT id FROM clients WHERE user_id = $1', [installerId])).rowCount, 1);
    const savedAddress = await pool.query('SELECT street, house_number, neighborhood, zip_code FROM clients WHERE user_id = $1', [installerId]);
    assert.deepEqual(savedAddress.rows[0], { ...location, zip_code: '88130000' });
    assert.equal((await pool.query('SELECT id FROM environments WHERE budget_id = $1', [draft.id])).rowCount, 1);
    assert.equal((await requestJson(baseUrl, `/api/budgets/${draft.id}/pdf`, { headers: authHeaders })).response.status, 200);
    assert.equal((await pool.query('SELECT id FROM service_proposals WHERE service_request_id = $1', [serviceRequest.id])).rowCount, 0);

    const minimalOrder = await requestJson(baseUrl, '/api/public/service-requests', {
      method: 'POST', headers: clientHeaders,
      body: JSON.stringify({
        client_name: 'Cliente do perfil essencial', client_phone: '48988888888',
        ...location, service: 'wallpaper', city: 'Palhoça', state: 'SC', privacy_consent: true,
      }),
    });
    assert.equal(minimalOrder.response.status, 201, JSON.stringify(minimalOrder.body));
    const minimalRequest = minimalOrder.body.service_request;
    const minimalInterest = await requestJson(baseUrl, `/api/opportunities/${minimalRequest.id}/accept`, {
      method: 'POST', headers: secondInstallerHeaders, body: '{}',
    });
    assert.equal(minimalInterest.response.status, 200, JSON.stringify(minimalInterest.body));
    assert.equal((await requestJson(baseUrl, `/api/budgets/opportunity/${minimalRequest.id}`, {
      headers: secondInstallerHeaders, method: 'PUT', body: JSON.stringify(preview),
    })).response.status, 404, 'não autoriza orçamento por WhatsApp sem consentimento');
    const minimalInterests = await requestJson(baseUrl, `/api/public/service-requests/${minimalRequest.id}/interests`, { headers: clientHeaders });
    assert.equal(minimalInterests.response.status, 200, JSON.stringify(minimalInterests.body));
    const selectable = minimalInterests.body.interests.find((row) => row.installer_id === secondInstallerId);
    assert.ok(selectable);
    const chooseMinimal = await requestJson(baseUrl, `/api/public/service-requests/${minimalRequest.id}/interests/${selectable.id}/select`, {
      method: 'POST', headers: clientHeaders, body: '{}',
    });
    assert.equal(chooseMinimal.response.status, 200, JSON.stringify(chooseMinimal.body));
    assert.equal(chooseMinimal.body.selected_interest.installer_id, secondInstallerId);
    const freeBudgets = (await requestJson(baseUrl, '/api/budgets?include_drafts=true', { headers: secondInstallerHeaders })).body;
    const minimalDraft = freeBudgets.find((item) => item.source_service_request_id === minimalRequest.id);
    assert.ok(minimalDraft);
    const freeAccess = (await requestJson(baseUrl, '/api/subscriptions', { headers: secondInstallerHeaders })).body.plan_access;
    assert.equal(freeAccess.usage.monthly_budgets, 0);
    assert.equal(freeAccess.usage.clients, 0);
    const cancelMinimal = await requestJson(baseUrl, `/api/public/service-requests/${minimalRequest.id}/status`, {
      method: 'PATCH', headers: clientHeaders, body: JSON.stringify({ status: 'canceled' }),
    });
    assert.equal(cancelMinimal.response.status, 200, JSON.stringify(cancelMinimal.body));
    const canceledDraft = await requestJson(baseUrl, `/api/budgets/${minimalDraft.id}/draft`, {
      method: 'PUT', headers: secondInstallerHeaders, body: JSON.stringify(complete),
    });
    assert.equal(canceledDraft.response.status, 409);

    await t.test('nova aba escolhe apenas o interessado do pedido anônimo, sem repassar a chave privada', async (t) => {
      // Isolate this guest browser's quota from the other sessions sharing the test IP.
      const resetGuestQuota = () => pool.query("DELETE FROM api_rate_limits WHERE scope LIKE 'POST:/api/public:/service-requests%'");
      await resetGuestQuota();
      t.after(resetGuestQuota);
      const created = await requestJson(baseUrl, '/api/public/service-requests', {
        method: 'POST', body: JSON.stringify({ client_name: 'Cliente sem conta', client_phone: '48988888888',
          ...location, service: 'wallpaper', city: 'Palhoça', state: 'SC', privacy_consent: true }),
      });
      assert.equal(created.response.status, 201);
      const guest = created.body.service_request;
      const cookie = created.response.headers.get('set-cookie');
      assert.match(cookie, /HttpOnly/);
      assert.match(cookie, /SameSite=Strict/);
      assert.doesNotMatch(cookie, /Expires|Max-Age/);
      const headers = { Cookie: cookie.split(';')[0], 'X-Guest-Choice': String(secondInstallerId) };
      const path = `${privateProfile}?pedido=${guest.id}`;
      const orderPath = `/api/public/service-requests/${guest.id}/interests`;
      const result = await requestJson(baseUrl, `/api/opportunities/${guest.id}/interest`, {
        method: 'POST', headers: secondInstallerHeaders, body: '{}',
      });
      assert.equal(result.response.status, 200);
      const profile = await requestJson(baseUrl, path, { headers });
      assert.equal(profile.response.status, 200);
      const choice = profile.body.guest_choice;
      assert.equal(choice.request_id, guest.id);
      assert.equal(choice.status, 'open');
      assert.ok(!JSON.stringify(profile.body).includes(guest.client_access_token));
      assert.equal((await requestJson(baseUrl, orderPath, { headers })).response.status, 400);
      const select = (extra) => requestJson(baseUrl, `${orderPath}/${choice.interest_id}/select`, {
        method: 'POST', headers: { ...headers, ...extra }, body: '{}',
      });
      for (const extra of [
        { Cookie: '' }, { Cookie: headers.Cookie + 'a' }, { 'X-Guest-Choice': '' },
        { 'X-Guest-Choice': String(installerId) }, { 'Sec-Fetch-Site': 'cross-site' }, secondInstallerHeaders,
      ]) {
        assert.equal((await requestJson(baseUrl, path, { headers: { ...headers, ...extra } })).body.guest_choice, undefined);
        assert.ok([400, 404].includes((await select(extra)).response.status));
      }
      const selected = await select({});
      assert.equal(selected.response.status, 200);
      assert.deepEqual(selected.body.request, { id: guest.id, status: 'selected', selected_installer_id: secondInstallerId });
      assert.equal((await requestJson(baseUrl, path, { headers })).body.guest_choice.status, 'selected');
      const destination = `/opportunities?pedido=${guest.id}`;
      const inbox = (await getAlerts(secondInstallerHeaders)).body;
      assert.equal(inbox.filter((item) => item.title === 'Você foi escolhido' && item.action_path === destination).length, 1);
      const chosenOrder = await requestJson(baseUrl, `/api/opportunities?status=all&request_id=${guest.id}`,
        { headers: secondInstallerHeaders });
      const [opportunity] = chosenOrder.body.opportunities;
      assert.equal(opportunity.id, guest.id);
      assert.equal(opportunity.selected_by_me, true);
      assert.equal(new URL(opportunity.whatsapp_url).pathname, '/5548988888888');
      assert.equal(opportunity.linked_budget_status, 'draft');
      const forgot = await requestJson(baseUrl, '/api/public/service-requests/forget-choice', {
        method: 'POST', headers: { ...headers, 'X-Guest-Choice': 'forget' },
      });
      assert.equal(forgot.response.status, 204);
      assert.match(forgot.response.headers.get('set-cookie'), /instalarpro_choice=;/);
    });

    await t.test('WhatsApp em outro navegador exige o endereço e limita os dados e tentativas', async (t) => {
      const reset = () => pool.query("DELETE FROM api_rate_limits WHERE scope LIKE 'POST:/api/public:/service-requests%'");
      await reset();
      t.after(reset);
      const created = await requestJson(baseUrl, '/api/public/service-requests', {
        method: 'POST', body: JSON.stringify({ ...location, client_name: 'Cliente Teste', client_phone: '48988888888',
          service: 'wallpaper', city: 'Palhoça', state: 'SC', privacy_consent: true, whatsapp_contact_consent: true }),
      });
      assert.equal(created.response.status, 201);
      const order = created.body.service_request;
      const result = await requestJson(baseUrl, `/api/opportunities/${order.id}/interest`, {
        method: 'POST', headers: authHeaders, body: '{}',
      });
      const text = new URL(result.body.opportunity.interest_whatsapp_url).searchParams.get('text');
      const link = new URL(text.split('\n').at(-1));
      const path = '/api/public' + link.pathname + link.search;
      const key = new URLSearchParams(link.hash.slice(1)).get('escolha');
      const headers = { 'X-Guest-Choice': String(installerId), 'X-WhatsApp-Choice': key };
      const profile = (extra) => requestJson(baseUrl, path, { headers: { ...headers, ...extra } });
      const payload = (await profile()).body;
      const choice = payload.guest_choice;
      assert.equal(choice.requires_address, true);
      assert.ok(!JSON.stringify(payload).includes(order.client_access_token));
      const original = await profile({ Cookie: created.response.headers.get('set-cookie').split(';')[0] });
      assert.equal(original.body.guest_choice.requires_address, false);
      const altered = { 'X-WhatsApp-Choice': (key[0] === 'a' ? 'b' : 'a') + key.slice(1) };
      for (const extra of [altered, authHeaders, { 'Sec-Fetch-Site': 'cross-site' }]) {
        assert.equal((await profile(extra)).body.guest_choice, undefined);
      }
      const interests = `/api/public/service-requests/${order.id}/interests`;
      assert.equal((await requestJson(baseUrl, interests, { headers })).response.status, 400);
      const select = (data, extra = {}) => requestJson(baseUrl, `${interests}/${choice.interest_id}/select`, {
        method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(data),
      });
      const correct = { zip_code: '88130000', house_number: '123' };
      assert.equal((await select(correct, altered)).response.status, 404);
      for (const data of [{}, { ...correct, zip_code: '88130001' }, { ...correct, house_number: '124' }]) {
        const denied = await select(data);
        assert.equal(denied.response.status, 422);
        assert.equal(denied.body.code, 'CHOICE_ADDRESS_MISMATCH');
      }
      assert.equal((await profile()).body.guest_choice.status, 'open');
      const choices = await Promise.all([select(correct), select(correct)]);
      for (const response of choices) {
        assert.equal(response.response.status, 200);
        assert.deepEqual(response.body.request, { id: order.id, status: 'selected', selected_installer_id: installerId });
        assert.deepEqual(response.body.selected_interest, { id: choice.interest_id, installer_id: installerId, selected: true });
      }
      assert.equal((await select(correct)).response.status, 429);
      assert.equal((await profile()).body.guest_choice.status, 'selected');
      const notices = (await getAlerts(authHeaders)).body.filter(
        (item) => item.title === 'Você foi escolhido' && item.action_path === '/opportunities?pedido=' + order.id);
      assert.equal(notices.length, 1);
      assert.equal((await pool.query('SELECT id FROM budgets WHERE source_service_request_id = $1', [order.id])).rowCount, 1);
    });

    await t.test('cliques simultâneos não duplicam interesses nem permitem dois escolhidos', async () => {
      const created = await requestJson(baseUrl, '/api/public/service-requests', {
        method: 'POST', headers: clientHeaders,
        body: JSON.stringify({ client_name: 'Cliente concorrência QA', client_phone: '48988888888',
          ...location, service: 'wallpaper', city: 'Palhoça', state: 'SC', privacy_consent: true }),
      });
      assert.equal(created.response.status, 201, JSON.stringify(created.body));
      const raceRequest = created.body.service_request;
      const interestedPath = `/api/opportunities/${raceRequest.id}/interest`;
      const simultaneous = await Promise.all([authHeaders, authHeaders, secondInstallerHeaders].map((headers) =>
        requestJson(baseUrl, interestedPath, { method: 'POST', headers, body: '{}' })));
      for (const result of simultaneous) assert.equal(result.response.status, 200, JSON.stringify(result.body));
      const interestRows = await pool.query('SELECT * FROM service_request_interests WHERE request_id = $1', [raceRequest.id]);
      assert.equal(interestRows.rowCount, 2);
      const selectionPath = (id) => `/api/public/service-requests/${raceRequest.id}/interests/${id}/select`;
      const unauthorized = await requestJson(baseUrl, selectionPath(interestRows.rows[0].id), {
        method: 'POST', headers: { 'X-Client-Request-Token': 'wrong-test-token' }, body: '{}',
      });
      assert.equal(unauthorized.response.status, 404);
      const choices = await Promise.all(interestRows.rows.map((row) => requestJson(baseUrl, selectionPath(row.id), {
        method: 'POST', headers: clientHeaders, body: '{}',
      })));
      assert.deepEqual(choices.map(({ response }) => response.status).sort(), [200, 409]);
      const winner = choices.find(({ response }) => response.status === 200).body.selected_interest;
      const loser = choices.find(({ response }) => response.status === 409);
      assert.equal(loser.body.code, 'INSTALLER_ALREADY_SELECTED');
      const selectedRows = await pool.query("SELECT * FROM service_request_interests WHERE request_id = $1 AND status = 'selected'", [raceRequest.id]);
      assert.equal(selectedRows.rowCount, 1);
      assert.equal(selectedRows.rows[0].installer_id, winner.installer_id);
      const notices = await pool.query("SELECT COUNT(*)::int AS count FROM notifications WHERE title = 'Você foi escolhido' AND message LIKE $1", [`%pedido #${raceRequest.id}.%`]);
      assert.equal(notices.rows[0].count, 1);
      // Retrying after a lost response remains safe even when the original
      // opportunity deadline has elapsed. An open expired request stays blocked.
      await pool.query("UPDATE service_requests SET expires_at = NOW() - INTERVAL '1 day' WHERE id = $1", [raceRequest.id]);
      const retry = await requestJson(baseUrl, selectionPath(winner.id), { method: 'POST', headers: clientHeaders, body: '{}' });
      assert.equal(retry.response.status, 200, JSON.stringify(retry.body));
      const afterRetry = await pool.query("SELECT COUNT(*)::int AS count FROM notifications WHERE title = 'Você foi escolhido' AND message LIKE $1", [`%pedido #${raceRequest.id}.%`]);
      assert.equal(afterRetry.rows[0].count, 1);
      const raceBudgets = await pool.query(
        'SELECT user_id, status FROM budgets WHERE source_service_request_id = $1',
        [raceRequest.id]
      );
      assert.deepEqual(raceBudgets.rows, [{ user_id: winner.installer_id, status: 'draft' }]);
    });

    const selectedOpportunities = await requestJson(baseUrl, '/api/opportunities?status=selected', {
      headers: authHeaders,
    });
    const selectedOpportunity = selectedOpportunities.body.opportunities.find((item) => item.id === serviceRequest.id);
    assert.equal(selectedOpportunity.client_name, 'Cliente Teste');
    assert.equal(selectedOpportunity.address_reference, 'Rua protegida, 123');
    assert.equal(selectedOpportunity.photo_urls.length, 1);

    const notSelectedOpportunities = await requestJson(baseUrl, '/api/opportunities?status=interested', {
      headers: secondInstallerHeaders,
    });
    assert.equal(notSelectedOpportunities.response.status, 200, JSON.stringify(notSelectedOpportunities.body));
    const notSelectedOpportunity = notSelectedOpportunities.body.opportunities.find(
      (item) => item.id === serviceRequest.id
    );
    assert.ok(notSelectedOpportunity);
    assert.equal(notSelectedOpportunity.not_selected, true);
    assert.equal(notSelectedOpportunity.client_phone, null);
    assert.equal(notSelectedOpportunity.interest_whatsapp_url, null);
    assert.equal(notSelectedOpportunity.address_reference, null);

    const proposalPath = `/api/opportunities/${serviceRequest.id}/proposal`;
    const responsePath = `/api/public/service-requests/${serviceRequest.id}/proposal/respond`;
    const proposed = {
      amount: 400, scope: 'Instalação fictícia',
      materials: 'Fornecidos pelo cliente',
      conditions: { payment: 'Pix', warranty: 'Um ano', cancellation: 'Reembolso integral',
        visit: 'Sem custo', rescheduling: 'Avisar um dia antes' },
      scheduled_start: new Date(Date.now() + 20 * 86400000).toISOString(),
      scheduled_end: new Date(Date.now() + 20 * 86400000 + 3600000).toISOString(),
    };
    let revision;
    const sendProposal = async () => {
      const result = await requestJson(baseUrl, proposalPath, { method: 'POST', headers: authHeaders, body: JSON.stringify(proposed) });
      if (result.response.ok) revision = result.body.proposal.revision;
      return result;
    };
    const respond = (decision, message = '', seen = revision) => requestJson(baseUrl, responsePath, { method: 'POST', headers: clientHeaders,
      body: JSON.stringify({ decision, message, revision: seen, terms_version: require('../../shared/legalDocuments.json').terms.version }) });
    const invalidProposal = overrides => requestJson(baseUrl, proposalPath, {
      method: 'POST', headers: authHeaders, body: JSON.stringify({ ...proposed, ...overrides }),
    });
    assert.equal((await invalidProposal({ conditions: {} })).body.code, 'PROPOSAL_CONDITIONS_REQUIRED');
    assert.equal((await invalidProposal({ amount: '' })).response.status, 400);
    const sent = await sendProposal();
    assert.equal(sent.response.status, 201, JSON.stringify(sent.body));
    const unauthorizedProposal = await requestJson(baseUrl, proposalPath, { method: 'POST', headers: secondInstallerHeaders, body: JSON.stringify(proposed) });
    assert.equal(unauthorizedProposal.response.status, 404);
    const readProposal = await requestJson(baseUrl, `/api/public/service-requests/${serviceRequest.id}/proposal`, { headers: clientHeaders });
    assert.equal(readProposal.body.proposal.amount, 400);
    assert.deepEqual(readProposal.body.proposal.conditions, proposed.conditions);
    assert.equal((await respond('accept', '', 0)).body.code, 'PROPOSAL_CHANGED');
    assert.equal((await moderationCall('/blocks', clientHeaders, 'PUT', { targetType: 'profile', targetId: installerId })).response.status, 200);
    const blockedProposal = await sendProposal();
    assert.equal(blockedProposal.response.status, 409);
    assert.equal(blockedProposal.body.code, 'REQUEST_INTERACTION_UNAVAILABLE');
    const blockedResponse = await respond('accept');
    assert.equal(blockedResponse.response.status, 409);
    assert.equal(blockedResponse.body.code, 'REQUEST_INTERACTION_UNAVAILABLE');
    assert.equal((await moderationCall('/blocks/' + installerId, clientHeaders, 'DELETE')).response.status, 204);
    // Cenários independentes executados em sequência no banco descartável
    // compartilham a mesma janela; preserve a configuração real do limitador.
    await pool.query('DELETE FROM api_rate_limits WHERE scope = $1', ['POST:/api/public:/service-requests/:id/proposal/respond:default']);
    for (const decision of ['request_changes', 'reject']) {
      const reply = await respond(decision, 'Resposta fictícia');
      assert.equal(reply.response.status, 200, JSON.stringify(reply.body));
      assert.equal(reply.body.proposal.status, decision === 'reject' ? 'rejected' : 'change_requested');
      const mine = await requestJson(baseUrl, '/api/public/service-requests/mine', { headers: clientHeaders });
      assert.equal(mine.response.status, 200, JSON.stringify(mine.body));
      assert.equal(mine.body.requests.find((item) => item.id === serviceRequest.id)?.proposal_status, reply.body.proposal.status);
      assert.equal((await respond(decision, 'Resposta fictícia')).response.status, 200);
      assert.equal((await sendProposal()).response.status, 201);
    }
    await pool.query("UPDATE service_requests SET status = 'canceled' WHERE id = $1", [serviceRequest.id]);
    const canceledReply = await respond('accept');
    assert.equal(canceledReply.response.status, 409);
    assert.equal(canceledReply.body.code, 'REQUEST_NOT_ACTIVE');
    assert.equal((await pool.query('SELECT id FROM service_bookings WHERE service_request_id = $1', [serviceRequest.id])).rowCount, 0);
    await pool.query("UPDATE service_requests SET status = 'proposal_sent' WHERE id = $1", [serviceRequest.id]);
    await pool.query("UPDATE service_proposals SET scheduled_start = NOW() - INTERVAL '2 days', scheduled_end = NOW() - INTERVAL '1 day' WHERE service_request_id = $1", [serviceRequest.id]);
    const expiredReply = await respond('accept');
    assert.equal(expiredReply.response.status, 409);
    assert.equal(expiredReply.body.code, 'PROPOSAL_TIME_EXPIRED');
    assert.equal((await sendProposal()).response.status, 201);
    const accepted = await respond('accept');
    assert.equal(accepted.response.status, 200, JSON.stringify(accepted.body));
    assert.equal(accepted.body.proposal.booking_status, 'scheduled');
    assert.equal(accepted.body.proposal.accepted_terms_version, require('../../shared/legalDocuments.json').terms.version);
    const snapshot = await pool.query('SELECT accepted_snapshot FROM service_proposals WHERE id = $1', [accepted.body.proposal.id]);
    assert.deepEqual(snapshot.rows[0].accepted_snapshot.conditions, proposed.conditions);
    const schedule = await requestJson(baseUrl, '/api/schedules', { headers: authHeaders });
    assert.equal(schedule.response.status, 200, JSON.stringify(schedule.body));
    assert.ok(schedule.body.some((item) => item.source === 'marketplace' && item.service_request_id === serviceRequest.id && item.status === 'scheduled'));
    const booked = schedule.body.find((item) => item.source === 'marketplace' && item.service_request_id === serviceRequest.id);
    for (const field of ['rooms', 'measurement_detail', 'wall_size', 'roll_count', 'budget_summary']) {
      assert.ok(field in booked, `a agenda precisa devolver ${field} do pedido`);
    }
    const notificationCount = (await pool.query('SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1', [installerId])).rows[0].count;
    const acceptedAgain = await respond('accept');
    assert.equal(acceptedAgain.response.status, 200, JSON.stringify(acceptedAgain.body));
    assert.equal((await pool.query('SELECT COUNT(*)::int AS count FROM service_bookings WHERE service_request_id = $1', [serviceRequest.id])).rows[0].count, 1);
    assert.equal((await pool.query('SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1', [installerId])).rows[0].count, notificationCount);
    assert.equal((await sendProposal()).response.status, 409);
    const blocked = await moderationCall('/blocks', clientHeaders, 'PUT', { targetType: 'profile', targetId: installerId });
    assert.equal(blocked.response.status, 200, JSON.stringify(blocked.body));
    assert.deepEqual((await moderationCall('/blocks', authHeaders)).body.items, []);
    assert.equal((await moderationCall('/blocks', clientHeaders)).body.items[0].id, installerId);
    const bookedDespiteBlock = await requestJson(baseUrl, '/api/opportunities?status=selected', { headers: authHeaders });
    const selectedDespiteBlock = bookedDespiteBlock.body.opportunities.find(row => row.id === serviceRequest.id);
    assert.equal(selectedDespiteBlock.status, 'scheduled');
    assert.equal(selectedDespiteBlock.whatsapp_url, null);
    assert.equal((await shareBudget()).response.status, 404, 'bloqueio também impede o envio pela lista de orçamentos');
    const nextOrder = await requestJson(baseUrl, '/api/public/service-requests', {
      method: 'POST', headers: clientHeaders,
      body: JSON.stringify({
        client_name: 'Cliente Teste', client_email: `cliente-${email}`, client_phone: '48988888888',
        ...location, service: 'wallpaper', city: 'Palhoça', state: 'SC', details: 'Um segundo pedido da mesma conta, para teste.',
        latitude: -27.6450, longitude: -48.6682, privacy_consent: true,
      }),
    });
    assert.equal(nextOrder.response.status, 201, JSON.stringify(nextOrder.body));
    const newOrderId = nextOrder.body.service_request.id;
    const getNewOpportunity = (headers) => requestJson(baseUrl, `/api/opportunities?status=all&request_id=${newOrderId}`, { headers });
    assert.deepEqual((await getNewOpportunity(authHeaders)).body.opportunities, []);
    assert.equal((await getNewOpportunity(secondInstallerHeaders)).body.opportunities[0].id, newOrderId);
    for (const status of ['in_progress', 'completed']) {
      const progress = await requestJson(baseUrl, `/api/opportunities/${serviceRequest.id}/service-status`, {
        method: 'PATCH', headers: authHeaders, body: JSON.stringify({ status }),
      });
      assert.equal(progress.response.status, 200, JSON.stringify(progress.body));
      assert.equal(progress.body.booking.status, status);
      const retry = await requestJson(baseUrl, `/api/opportunities/${serviceRequest.id}/service-status`, {
        method: 'PATCH', headers: authHeaders, body: JSON.stringify({ status }),
      });
      assert.equal(retry.response.status, 200, JSON.stringify(retry.body));
    }

    assert.equal((await moderationCall('/blocks/' + installerId, clientHeaders, 'DELETE')).response.status, 204);
    assert.equal((await getNewOpportunity(authHeaders)).body.opportunities[0].id, newOrderId);
    assert.equal((await moderationCall('/terms', clientHeaders, 'PUT', { version: UGC_TERMS_VERSION })).response.status, 200);
    const review = await requestJson(baseUrl, `/api/public/installers/${installerId}/reviews`, {
      method: 'POST',
      headers: clientHeaders,
      body: JSON.stringify({
        service_request_id: serviceRequest.id,
        rating: 5,
        comment: 'Servico concluido com sucesso.',
      }),
    });
    assert.equal(review.response.status, 201, JSON.stringify(review.body));
    const report = await moderationCall('/reports', authHeaders, 'POST', { targetType: 'review', targetId: review.body.id, reason: 'other', details: 'Teste local.' });
    assert.equal(report.response.status, 201, JSON.stringify(report.body));
    assert.equal((await moderationCall('/admin/reports', authHeaders)).response.status, 403);
    assert.equal((await moderationCall('/admin/reports', {})).response.status, 401);
    await pool.query('UPDATE users SET is_admin = TRUE WHERE id = $1', [secondInstallerId]);
    const queue = await moderationCall('/admin/reports?status=open&targetType=review', secondInstallerHeaders);
    assert.equal(queue.response.status, 200, JSON.stringify(queue.body));
    assert.equal(queue.response.headers.get('Cache-Control'), 'private, no-store');
    assert.ok(queue.body.items.some(row => row.id === report.body.id));
    for (const [action, hidden] of [['hide', true], ['restore', false]]) {
      const decision = await moderationCall('/admin/reports/' + report.body.id, secondInstallerHeaders, 'PATCH', { action, note: 'Validação em ambiente local.' });
      assert.equal(decision.response.status, 200, JSON.stringify(decision.body));
      const view = await requestJson(baseUrl, `/api/public/installers/${installerId}`);
      assert.equal(view.response.status, 200, JSON.stringify(view.body));
      assert.equal(view.body.reviews.some(row => row.id === review.body.id), !hidden);
    }

    const forgotPassword = await requestJson(baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email, account_type: 'installer' }),
    });
    assert.equal(forgotPassword.response.status, 200, JSON.stringify(forgotPassword.body));
    assert.ok(forgotPassword.body.reset_token);
    const repeatReset = await requestJson(baseUrl, '/api/auth/forgot-password', {
      method: 'POST', body: JSON.stringify({ email, account_type: 'installer' }),
    });
    assert.equal(repeatReset.response.status, 200);
    assert.equal(repeatReset.body.reset_token, undefined);
    const unknownReset = await requestJson(baseUrl, '/api/auth/forgot-password', {
      method: 'POST', body: JSON.stringify({ email: `desconhecido-${email}`, account_type: 'installer' }),
    });
    assert.deepEqual(repeatReset.body, unknownReset.body);
    assert.equal(sentMail.filter((mail) => mail.to === email && /senha/i.test(mail.subject)).length, 1);

    const resetPassword = await requestJson(baseUrl, '/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token: forgotPassword.body.reset_token, password: 'NovaSenhaSegura456!' }),
    });
    assert.equal(resetPassword.response.status, 200, JSON.stringify(resetPassword.body));
    assert.equal((await pool.query("SELECT id FROM audit_logs WHERE actor_user_id = $1 AND action = 'auth.password_reset_success'", [installerId])).rowCount, 1);
    assert.ok(sentMail.some((mail) => /Nova proposta/.test(mail.subject)));
    const { deliverySummary, processEmailDeliveries } = require('../services/outboundDelivery');
    const { rows: [queued] } = await pool.query(
      `INSERT INTO outbound_deliveries (channel, recipient, payload, category, idempotency_key, max_attempts, next_attempt_at)
       VALUES ('email', $1, '{"subject":"Atrasada","text":"Exemplo"}', 'test', $2, 5, NOW() - INTERVAL '19 minutes') RETURNING id`,
      [email, suffix]
    );
    assert.ok((await deliverySummary()).max_wait_seconds >= 19 * 60);
    const runs = await Promise.all([1, 2].map(() => processEmailDeliveries({ onlyDeliveryId: queued.id })));
    assert.equal(runs[0].sent + runs[1].sent, 1);
    assert.ok(Math.max(...runs.map(row => row.max_wait_seconds)) >= 19 * 60);
    assert.equal(sentMail.filter(mail => mail.subject === 'Atrasada').length, 1);
    assert.equal((await pool.query("SELECT id FROM outbound_deliveries WHERE recipient = $1 AND status <> 'sent'", [email])).rowCount, 0);

    const reusedResetToken = await requestJson(baseUrl, '/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token: forgotPassword.body.reset_token, password: 'OutraSenhaSegura789!' }),
    });
    assert.equal(reusedResetToken.response.status, 400, JSON.stringify(reusedResetToken.body));

    const revokedSession = await requestJson(baseUrl, '/api/users/profile', { headers: authHeaders });
    assert.equal(revokedSession.response.status, 401, JSON.stringify(revokedSession.body));
    assert.equal(revokedSession.body.code, 'AUTH_SESSION_REVOKED');

    const loginAfterReset = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'NovaSenhaSegura456!', account_type: 'installer', platform: 'android' }),
    });
    assert.equal(loginAfterReset.response.status, 200, JSON.stringify(loginAfterReset.body));
    // Contas criadas antes da retirada da verificação em duas etapas
    // continuam acessíveis somente com a senha, sem migrar ou apagar dados.
    await pool.query('UPDATE users SET two_factor_enabled = true WHERE id = $1', [installerId]);
    const passwordOnlyLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'NovaSenhaSegura456!', account_type: 'installer', platform: 'android' }),
    });
    assert.equal(passwordOnlyLogin.response.status, 200, JSON.stringify(passwordOnlyLogin.body));
    assert.equal(Object.hasOwn(passwordOnlyLogin.body.user, 'two_factor_enabled'), false);
  } finally {
    if (installerId) await pool.query('DELETE FROM users WHERE id = $1', [installerId]);
    if (secondInstallerId) await pool.query('DELETE FROM users WHERE id = $1', [secondInstallerId]);
    if (clientId) await pool.query('DELETE FROM users WHERE id = $1', [clientId]);
    await pool.query('DELETE FROM service_requests WHERE client_name IN ($1, $2, $3)', ['Cliente Teste', 'Cliente do perfil essencial', 'Cliente concorrência QA']);
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
});
