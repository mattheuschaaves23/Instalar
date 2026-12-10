// App do iPhone: o backend responde aos limites do plano Gratis com upgrade_required e um
// texto que cita o Pro ("no Pro, o cadastro de clientes e ilimitado"). No iPhone a API do app
// troca esse texto por um equivalente sem plano; no Android e no site o texto segue igual.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fx = vi.hoisted(() => ({ platform: 'ios' }));
vi.mock('../utils/safeStorage', () => ({
  clearAuthToken: vi.fn().mockResolvedValue(undefined),
  getAuthToken: vi.fn(() => null),
  getAuthSessionVersion: vi.fn(() => 0),
}));
vi.mock('../utils/nativePlatform', () => ({
  isNativeStoreApp: () => fx.platform !== 'web',
  isIosInstallerApp: () => fx.platform === 'ios',
  getNativeStorePlatform: () => fx.platform,
}));
vi.mock('./sentry', () => ({ captureFrontendException: vi.fn() }));

import api from './api';

// Respostas reais do backend (controllers/*.js) quando a conta Gratis chega ao limite.
const limitErrors = [
  { code: 'FREE_CLIENT_LIMIT', feature: 'clients', error: 'O plano Grátis permite até 15 clientes. Você pode editar ou excluir os atuais; no Pro, o cadastro de clientes é ilimitado.' },
  { code: 'FREE_INTEREST_LIMIT', feature: 'monthly_interests', error: 'O plano Grátis permite 5 novos interesses por mês. Os contatos já conquistados continuam liberados.' },
  { code: 'FREE_BUDGET_LIMIT', feature: 'monthly_budgets', error: 'O plano Grátis permite 5 novos orçamentos por mês. Seus orçamentos atuais continuam disponíveis.' },
  { code: 'FREE_PORTFOLIO_LIMIT', feature: 'portfolio_photos', error: 'O plano Grátis permite até 3 fotos no portfólio. No Pro, você pode publicar até 10.' },
  { code: 'FREE_AVAILABILITY_LIMIT', feature: 'availability_slots', error: 'O plano Grátis permite até 6 horários futuros. Exclua um horário para adicionar outro; no Pro, não há limite de horários.' },
  { code: 'PDF_BRANDING_PRO_REQUIRED', feature: 'pdf_branding', error: 'A personalização do PDF é exclusiva do plano Pro.' },
  { code: 'PRO_MULTI_ENVIRONMENT_REQUIRED', feature: 'multi_environment', error: 'Orçamentos com vários ambientes estão disponíveis no plano Pro.' },
  { code: 'CODIGO_NOVO_DO_BACKEND', feature: 'novo', error: 'Recurso novo exclusivo do plano Pro.' },
];

async function rejectWith(data) {
  const error = await api.post('/clients', {}, {
    adapter: async (config) => { throw { config, response: { status: 403, data: { upgrade_required: true, plan_access: {}, ...data } } }; },
  }).catch((reason) => reason);
  return error.response.data;
}

beforeEach(() => { fx.platform = 'ios'; });

describe('limite do plano Grátis no iPhone', () => {
  it.each(limitErrors)('$code: mensagem sem plano, Pro ou assinatura', async (item) => {
    const data = await rejectWith(item);
    expect(data.error).not.toMatch(/plano|\bPro\b|assin|gr[aá]tis/i);
    expect(data.error.length).toBeGreaterThan(20);
    expect(data.code).toBe(item.code);
  });

  it('erro que não é de plano passa sem mudança', async () => {
    const data = await api.post('/clients', {}, {
      adapter: async (config) => { throw { config, response: { status: 400, data: { error: 'Nome é obrigatório.' } } }; },
    }).catch((reason) => reason.response.data);
    expect(data.error).toBe('Nome é obrigatório.');
  });
});

describe.each(['android', 'web'])('limite do plano Grátis no %s', (platform) => {
  it.each(limitErrors)('$code: mensagem do backend sem mudança', async (item) => {
    fx.platform = platform;
    expect((await rejectWith(item)).error).toBe(item.error);
  });
});
