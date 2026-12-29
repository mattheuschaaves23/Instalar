// @vitest-environment jsdom
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import api from '../../services/api';
import { SubscriptionProvider } from '../../contexts/SubscriptionContext';
import { LAST_KNOWN_KEY } from '../../utils/safeStorage';
import { panelListScope, readPanelList } from '../../utils/panelListCache';
import Subscription from './Subscription';

const session = vi.hoisted(() => ({ user: { account_type: 'installer', id: 810 }, store: false }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => session }));
vi.mock('../../contexts/ConfirmContext', () => ({ useConfirm: () => confirm }));
vi.mock('../../utils/nativePlatform', () => ({ isNativeStoreApp: () => session.store }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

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

function directPlan(state, pro = false) {
  const response = plan(state, pro);
  Object.assign(response.data.offer_preview, {
    checkout_environment: 'production', self_service: true, checkout_available: !state || state === 'abandoned',
    first_charge_on: '2027-01-06', consent_version: 'adesao-v1',
  });
  return response;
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
afterEach(() => { cleanup(); vi.useRealTimers(); vi.resetAllMocks(); });

it.each([
  ['eligible', false, 'Voltar para o plano Grátis?', '/subscriptions'],
  ['trial', true, 'Cancelar assinatura?', '/subscriptions?managed_trial=1'],
])('confirma e cancela o contrato correto quando o piloto está em %s', async (state, canCancel, title, path) => {
  const response = plan(state, true);
  response.data.access_mode = 'pro';
  response.data.offer_preview.managed_trial.can_cancel = canCancel;
  api.get.mockResolvedValue(response);
  confirm.mockResolvedValue(true);
  api.delete.mockResolvedValue({ data: {} });
  openSubscription('');

  fireEvent.click(await screen.findByRole('button', { name: 'Cancelar assinatura' }));
  expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title }));
  await waitFor(() => expect(api.delete).toHaveBeenCalledExactlyOnceWith(path));
});

it.each([
  ['eligible', 'admin', false],
  ['eligible', 'pro', true],
  ['cancelled', 'pro', false],
])('não oferece cancelamento com piloto %s, acesso %s e app de loja %s', async (state, accessMode, store) => {
  session.store = store;
  const response = plan(state, true);
  response.data.access_mode = accessMode;
  response.data.offer_preview.managed_trial.can_cancel = false;
  api.get.mockResolvedValue(response);
  openSubscription('');

  await screen.findByText('Seu Pro está ativo');
  expect(screen.queryByRole('button', { name: 'Cancelar assinatura' })).toBeNull();
  expect(api.delete).not.toHaveBeenCalled();
});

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

it.each(['success', 'cancel', 'expired'])('atualiza a adesão ao voltar de %s e respeita apenas a situação do servidor', async (status) => {
  const active = status === 'success';
  api.get.mockResolvedValueOnce(directPlan('pending')).mockResolvedValue(directPlan(active ? 'trial' : 'abandoned', active));
  api.post.mockResolvedValue({ data: {} });
  openSubscription('?trial_checkout=' + status);
  await screen.findByText(active ? 'Seu Pro está ativo' : 'Começar 7 dias grátis');
  expect(api.post).toHaveBeenCalledExactlyOnceWith('/subscriptions/managed-trial/refresh');
  await screen.findByText('/subscription');
  expect(screen.queryByText(/piloto/i)).toBeNull();
});

it('permite retomar a adesão sem guardar link privado nem dados de cobrança nos caches', async () => {
  const response = directPlan('pending');
  const url = 'https://asaas.com/checkoutSession/show?id=link-privado';
  Object.assign(response.data.offer_preview.managed_trial, { checkout_url: url, customer_id: 'id-privado' });
  api.get.mockResolvedValue(response);
  openSubscription('');
  expect((await screen.findByRole('link', { name: 'Continuar no Asaas' })).href).toBe(url);
  const memory = readPanelList('/subscriptions', panelListScope(session.user));
  for (const snapshot of [memory, JSON.parse(localStorage.getItem(LAST_KNOWN_KEY)).data]) {
    expect(snapshot.offer_preview.checkout_available).toBe(false);
    expect(JSON.stringify(snapshot)).not.toMatch(/link-privado|id-privado|adesao-v1/);
  }
  expect(api.post).not.toHaveBeenCalled();
});

it('confere o retorno hospedado mais duas vezes, sem recriar checkout nem reabrir o Asaas', async () => {
  vi.useFakeTimers();
  const response = directPlan('pending');
  response.data.offer_preview.managed_trial.checkout_url = 'https://asaas.com/checkoutSession/show?id=pendente';
  api.get.mockResolvedValue(response);
  api.post.mockResolvedValue({ data: {} });
  await act(async () => openSubscription());
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('link', { name: 'Continuar no Asaas' })).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(3999); });
  expect(api.post).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(api.post).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
  await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
  expect(api.post.mock.calls).toEqual(Array(3).fill(['/subscriptions/managed-trial/refresh']));
  expect(screen.getByRole('button', { name: 'Conferir status no Asaas' }).disabled).toBe(false);
  expect(screen.getByRole('link', { name: 'Continuar no Asaas' }).href).toContain('id=pendente');
  expect(screen.queryByText('Seu Pro está ativo')).toBeNull();
});

it('interrompe as conferências quando o servidor confirma o acesso, inclusive após erro 502', async () => {
  vi.useFakeTimers();
  api.get.mockResolvedValueOnce(directPlan('pending')).mockResolvedValueOnce(directPlan('pending'))
    .mockResolvedValue(directPlan('trial', true));
  api.post.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce({ response: { status: 502 } });
  await act(async () => openSubscription());
  await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
  expect(screen.getByText('Seu Pro está ativo')).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('não agenda novas consultas fora do retorno ou depois de sair da tela', async () => {
  vi.useFakeTimers();
  api.get.mockResolvedValue(directPlan('pending'));
  api.post.mockResolvedValue({ data: {} });
  await act(async () => openSubscription(''));
  await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
  expect(api.post).not.toHaveBeenCalled();
  cleanup();
  await act(async () => openSubscription());
  expect(api.post).toHaveBeenCalledTimes(1);
  cleanup();
  await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
  expect(api.post).toHaveBeenCalledTimes(1);
});

it('recupera a pendência após 502 ao abrir o Asaas sem duplicar a tentativa', async () => {
  const response = directPlan('pending');
  response.data.offer_preview.managed_trial.checkout_url = 'https://asaas.com/checkoutSession/show?id=original';
  api.get.mockResolvedValueOnce(directPlan(null)).mockResolvedValue(response);
  api.post.mockRejectedValueOnce({ response: { status: 502 } });
  openSubscription('');
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(screen.getByText('Começar 7 dias grátis'));
  expect((await screen.findByRole('link', { name: 'Continuar no Asaas' })).href).toContain('id=original');
  expect(api.get).toHaveBeenCalledTimes(2);
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Começar 7 dias grátis')).toBeNull();
});

it('se não consegue recuperar o status, permite só reler a tentativa anterior', async () => {
  api.get.mockResolvedValueOnce(directPlan(null)).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(directPlan('pending'));
  api.post.mockRejectedValueOnce({ response: { status: 502 } });
  openSubscription('');
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(screen.getByText('Começar 7 dias grátis'));
  fireEvent.click(await screen.findByRole('button', { name: 'Conferir tentativa' }));
  await screen.findByText('Aguardando a confirmação da assinatura no Asaas.');
  expect(api.get).toHaveBeenCalledTimes(3);
  expect(api.post).toHaveBeenCalledTimes(1);
});

it('oferece suporte se o Asaas cancelar, sem exibir motivo ou vencimento', async () => {
  const response = directPlan('cancelled');
  Object.assign(response.data.offer_preview.managed_trial, { first_due_on: '2027-01-06', reason: 'documento duplicado' });
  api.get.mockResolvedValue(response);
  openSubscription();
  await screen.findByText('Recorrência cancelada no Asaas.');
  expect(screen.getByRole('link', { name: /fale com o suporte/ }).getAttribute('href')).toBe('/support');
  expect(screen.queryByText(/CPF|documento|vencimento/i)).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
});

it('permite cancelar uma adesão em análise sem liberar Pro nem criar outro checkout', async () => {
  const response = directPlan('review');
  response.data.offer_preview.managed_trial.can_cancel = true;
  api.get.mockResolvedValue(response);
  confirm.mockResolvedValue(true);
  api.delete.mockResolvedValue({ data: {} });
  openSubscription('');
  await screen.findByText(/Sua assinatura está em análise/);
  expect(screen.queryByText('Seu Pro está ativo')).toBeNull();
  expect(screen.queryByText('Acesso atual sem cobrança')).toBeNull();
  expect(screen.queryByText('Começar 7 dias grátis')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar assinatura' }));
  await waitFor(() => expect(api.delete).toHaveBeenCalledExactlyOnceWith('/subscriptions?managed_trial=1'));
});

it('não oferece contratação direta em aplicativo de loja', async () => {
  session.store = true;
  api.get.mockResolvedValue(directPlan(null));
  openSubscription();
  await screen.findByText('Seu uso no plano Grátis');
  expect(screen.queryByText('Começar 7 dias grátis')).toBeNull();
  expect(screen.queryByText(/Asaas/)).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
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
