// @vitest-environment jsdom
import { StrictMode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import api from '../../services/api';
import { SubscriptionProvider } from '../../contexts/SubscriptionContext';
import { LAST_KNOWN_KEY } from '../../utils/safeStorage';
import Subscription from './Subscription';

const session = vi.hoisted(() => ({ user: { account_type: 'installer', id: 810 }, store: false }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => session }));
vi.mock('../../contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }));
vi.mock('../../utils/nativePlatform', () => ({ isNativeStoreApp: () => session.store }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

function plan(state, pro = false) {
  return {
    headers: { 'x-panel-owner': String(session.user.id) },
    data: {
      plan: pro ? 'pro' : 'free', plan_access: { is_pro: pro }, pending_payment: null,
      offer_preview: {
        checkout_available: false, trial_days: 7, annual_discount_percent: 10,
        options: { monthly: { amount: 49.90 }, yearly: { amount: 538.92, savings: 59.88 } },
        managed_trial: state ? { state, plan: 'monthly' } : null,
      },
    },
  };
}

function CurrentRoute() {
  const { pathname, search, hash } = useLocation();
  return <span>{pathname}{search}{hash}</span>;
}

function openSubscription(query = '?trial_checkout=success') {
  render(
    <StrictMode>
      <MemoryRouter initialEntries={['/subscription' + query]}>
        <SubscriptionProvider><Subscription /><CurrentRoute /></SubscriptionProvider>
      </MemoryRouter>
    </StrictMode>
  );
}

beforeEach(() => {
  session.user.id += 1;
  session.store = false;
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('confere a adesão pendente uma vez, preserva o restante da URL e só libera o Pro pelo plano do servidor', async () => {
  api.get.mockResolvedValue(plan('pending'));
  api.post.mockResolvedValue({ data: { state: 'paid' } });
  openSubscription('?trial_checkout=success&origem=perfil#plano');

  await screen.findByText('/subscription?origem=perfil#plano');
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  expect(api.post).toHaveBeenCalledExactlyOnceWith('/subscriptions/managed-trial/refresh');
  expect(screen.queryByText('Seu Pro está ativo')).toBeNull();
  expect(screen.getByText('Aguardando a confirmação da assinatura no Asaas.')).toBeTruthy();

  api.get.mockResolvedValue(plan('trial', true));
  fireEvent.click(await screen.findByRole('button', { name: 'Conferir status no Asaas' }));
  await screen.findByText('Seu Pro está ativo');
  expect(api.post).toHaveBeenCalledTimes(2);
});

it('mantém a conferência manual disponível se a conciliação falhar, sem repetir o POST', async () => {
  api.get.mockResolvedValue(plan('pending'));
  api.post.mockRejectedValueOnce(new Error('offline'));
  openSubscription();
  await screen.findByText('Não foi possível conferir o status no Asaas.');
  expect(api.post).toHaveBeenCalledOnce();
  expect(screen.getByRole('button', { name: 'Conferir status no Asaas' }).disabled).toBe(false);
  expect(screen.queryByText('Seu Pro está ativo')).toBeNull();
});

it('não dispara uma consulta pelo resumo pendente do aparelho se o servidor já confirmou a adesão', async () => {
  const saved = plan('pending').data;
  delete saved.pending_payment;
  localStorage.setItem(LAST_KNOWN_KEY, JSON.stringify({
    path: '/subscriptions', owner: String(session.user.id), time: Date.now(), data: saved,
  }));
  api.get.mockResolvedValue(plan('trial', true));
  openSubscription();
  expect(screen.getByText('Aguardando a confirmação da assinatura no Asaas.')).toBeTruthy();
  await screen.findByText('Seu Pro está ativo');
  expect(api.post).not.toHaveBeenCalled();
});

it.each([
  ['', 'pending', false],
  ['?trial_checkout=cancel', 'pending', false],
  ['?trial_checkout=expired', 'pending', false],
  ['?trial_checkout=success', null, false],
  ['?trial_checkout=success', 'eligible', false],
  ['?trial_checkout=success', 'cancelled', false],
  ['?trial_checkout=success', 'trial', false],
  ['?trial_checkout=success', 'pending', true],
])('não consulta o Asaas em %s com estado %s e app de loja %s', async (query, state, store) => {
  session.store = store;
  api.get.mockResolvedValue(plan(state));
  openSubscription(query);
  await screen.findByText('Seu uso no plano Grátis');
  expect(api.post).not.toHaveBeenCalled();
  expect(screen.queryByText('Seu Pro está ativo')).toBeNull();
});
