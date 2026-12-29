const { getBillingConfig, providerClient, assertProductionDestination } = require('../services/managedAsaasTrial');

// Only the production release which enables self-service depends on this
// check. Disabling new signups never depends on Asaas being reachable.
async function checkPublicCheckout(env, client = providerClient) {
  if (env.VERCEL_ENV !== 'production' || env.ASAAS_PUBLIC_CHECKOUT_ENABLED !== 'true') return false;
  const config = getBillingConfig({ ...env, NODE_ENV: 'production' });
  if (!config?.publicCheckout) throw new Error('receiver');
  const read = client(config);
  await assertProductionDestination(config, async (method, path) => {
    if (method !== 'GET') throw new Error('not-read-only');
    try {
      return await read(method, path);
    } catch {
      throw new Error('provider-read');
    }
  });
  return true;
}

if (require.main === module) {
  checkPublicCheckout(process.env).then(enabled => {
    if (enabled) console.log('[checkout-site] OK: conta, carteira e configuração dos eventos conferidas. Nenhuma cobrança criada.');
  }).catch(error => {
    // Never log raw provider responses, request headers or environment values.
    const reason = ['receiver', 'provider-read'].includes(error.message) ? error.message : 'destination-or-events';
    console.error('[checkout-site] Bloqueado:', reason);
    process.exitCode = 1;
  });
}

module.exports = checkPublicCheckout;
