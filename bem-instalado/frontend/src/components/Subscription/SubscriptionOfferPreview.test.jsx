// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import api from '../../services/api';
import SubscriptionOfferPreview from './SubscriptionOfferPreview';

vi.mock('../../services/api', () => ({ default: { post: vi.fn() } }));

const offer = {
  trial_days: 7, annual_discount_percent: 10, checkout_available: false,
  options: { monthly: { amount: 49.90 }, yearly: { amount: 538.92, savings: 59.88 } },
};

afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('permite retomar um checkout ainda pendente e consultar o status sem criar cobrança', async () => {
  const onRefresh = vi.fn();
  api.post.mockResolvedValue({ data: { state: 'pending' } });
  render(<SubscriptionOfferPreview offer={{ ...offer, managed_trial: {
    state: 'pending', first_due_on: '2026-12-04',
    checkout_url: 'https://sandbox.asaas.com/checkoutSession/show?id=checkout-fixture',
  } }} features={[]} onRefresh={onRefresh} />);
  expect(screen.getByText('Primeiro vencimento: 04/12/2026.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Continuar no Asaas' }).href).toContain('https://sandbox.asaas.com/');
  expect(screen.queryByRole('button', { name: 'Preparar checkout de teste' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Conferir status no Asaas' }));
  await waitFor(() => expect(onRefresh).toHaveBeenCalledOnce());
  expect(api.post).toHaveBeenCalledExactlyOnceWith('/subscriptions/managed-trial/refresh');
});

it('não oferece contratação quando a prévia está pausada', () => {
  render(<SubscriptionOfferPreview offer={offer} features={[]} isPro={false} />);
  expect(screen.getByText('A contratação ainda não está disponível.', { exact: false })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Preparar checkout de teste' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Conferir status no Asaas' })).toBeNull();
});

it('explica por que a cobrança anterior impede uma nova adesão', () => {
  render(<SubscriptionOfferPreview offer={{ ...offer, checkout_environment: 'production',
    previous_billing: true, managed_trial: { state: 'eligible' },
  }} features={[]} />);
  expect(screen.getByText(/Já existe uma assinatura ou cobrança anterior/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Preparar checkout no Asaas' })).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
});

it('distingue o piloto real do Sandbox e exige consentimento do valor escolhido', async () => {
  api.post.mockResolvedValue({ data: {
    url: 'https://asaas.com/checkoutSession/show?id=pilot-fixture',
    first_charge_on: '2026-12-05', amount: 538.92,
  } });
  render(<SubscriptionOfferPreview offer={{ ...offer, checkout_available: true, checkout_environment: 'production',
    consent_version: 'asaas-pilot-v2', first_charge_on: '2026-12-05', managed_trial: { state: 'eligible' },
  }} features={[]} />);
  screen.getByText('Piloto de produção.');
  screen.getByText(/Primeira cobrança: 05\/12\/2026/);
  expect(screen.queryByText(/Use somente o cartão fictício/)).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: /Anual/ }));
  const accept = screen.getByRole('checkbox', { name: /cobrança recorrente de R\$\s*538,92 por ano/ });
  fireEvent.click(accept);
  fireEvent.click(screen.getByRole('button', { name: 'Preparar checkout no Asaas' }));
  expect(await screen.findByRole('link', { name: 'Continuar para o checkout do Asaas' })).toBeTruthy();
  expect(api.post).toHaveBeenCalledExactlyOnceWith('/subscriptions/trial-checkout', {
    plan: 'yearly', accepted: true, consent_version: 'asaas-pilot-v2', amount_cents: 53892, first_charge_on: '2026-12-05',
  });
});

it('descarta o aceite se a data da primeira cobrança mudar durante a leitura', () => {
  const view = date => <SubscriptionOfferPreview offer={{
    ...offer, checkout_available: true, checkout_environment: 'production',
    consent_version: 'asaas-pilot-v2', first_charge_on: date, managed_trial: { state: 'eligible' },
  }} features={[]} />;
  const { rerender } = render(view('2026-12-05'));
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByRole('checkbox').checked).toBe(true);
  rerender(view('2026-12-06'));
  expect(screen.getByRole('checkbox').checked).toBe(false);
  expect(screen.getByRole('button', { name: 'Preparar checkout no Asaas' }).disabled).toBe(true);
});

const direct = {
  ...offer, self_service: true, checkout_available: true, checkout_environment: 'production',
  consent_version: 'asaas-site-v1', first_charge_on: '2027-01-06', managed_trial: null,
};
const directResult = {
  url: 'https://asaas.com/checkoutSession/show?id=adesao-1', first_charge_on: '2027-01-06', amount: 49.90,
};

it('permite escolher o anual sem cadastro prévio e abre apenas o destino validado, com novo aceite', async () => {
  const navigate = vi.fn();
  api.post.mockResolvedValue({ data: { ...directResult, url: directResult.url + '&extra=valor#fragmento', amount: 538.92 } });
  render(<SubscriptionOfferPreview navigateToCheckout={navigate} offer={direct} features={[]} />);
  expect(screen.queryByText(/piloto/i)).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  screen.getByText(/Use o e-mail desta conta e seu próprio CPF\. O teste é limitado a um por CPF\./);
  screen.getByText(/cartão de crédito no Asaas/);
  screen.getByText('Primeira cobrança: 06/01/2027.');
  const start = screen.getByRole('button', { name: 'Começar 7 dias grátis' });
  expect(start.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: /49,90 por mês/ }));
  fireEvent.click(screen.getByRole('radio', { name: /Pro anual/ }));
  expect(start.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: /538,92 por ano/ }));
  fireEvent.click(start);
  fireEvent.click(start);
  await waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith(directResult.url));
  expect(screen.getByRole('link', { name: 'Continuar no Asaas' }).href).toBe(directResult.url);
  expect(api.post).toHaveBeenCalledExactlyOnceWith('/subscriptions/trial-checkout', {
    plan: 'yearly', accepted: true, consent_version: direct.consent_version, amount_cents: 53892, first_charge_on: direct.first_charge_on,
  });
});

it('separa a simulação e envia as condições também ao repetir uma tentativa abandonada', async () => {
  const navigate = vi.fn();
  const url = 'https://sandbox.asaas.com/checkoutSession/show?id=simulacao';
  api.post.mockResolvedValue({ data: { ...directResult, url } });
  render(<SubscriptionOfferPreview navigateToCheckout={navigate} offer={{
    ...direct, checkout_environment: 'sandbox', managed_trial: { state: 'abandoned' },
  }} features={[]} />);
  screen.getByText(/Você pode tentar novamente/);
  screen.getByText(/Simulação · sem cobrança real/);
  expect(screen.queryByText(/Fale com o suporte/)).toBeNull();
  fireEvent.click(screen.getByRole('checkbox', { name: /vou simular/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Simular assinatura no Asaas' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith(url));
  expect(api.post).toHaveBeenCalledExactlyOnceWith('/subscriptions/trial-checkout', {
    plan: 'monthly', accepted: true, consent_version: direct.consent_version, amount_cents: 4990, first_charge_on: direct.first_charge_on,
  });
});

it.each([
  { first_charge_on: '2027-01-07' }, { amount: 59.90 },
  { url: 'https://sandbox.asaas.com/checkoutSession/show?id=simulacao' },
  { url: 'https://asaas.com.exemplo.com/checkoutSession/show?id=falso' },
])('não abre checkout nem mantém o aceite se a resposta não corresponde à oferta: %o', async (change) => {
  const navigate = vi.fn();
  api.post.mockResolvedValue({ data: { ...directResult, ...change } });
  render(<SubscriptionOfferPreview navigateToCheckout={navigate} offer={direct} features={[]} />);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Começar 7 dias grátis' }));
  await screen.findByRole('alert');
  expect(navigate).not.toHaveBeenCalled();
  expect(screen.getByRole('checkbox').checked).toBe(false);
  expect(screen.queryByRole('link', { name: 'Continuar no Asaas' })).toBeNull();
});

it.each([
  { consent_version: null }, { checkout_environment: null }, { first_charge_on: null }, { first_charge_on: '2027-02-31' },
  { previous_billing: true }, { checkout_available: false }, { managed_trial: { state: 'pending' } },
])('não oferece outra adesão com condições incompletas ou indisponíveis: %o', (change) => {
  render(<SubscriptionOfferPreview offer={{ ...direct, ...change }} features={[]} />);
  expect(screen.queryByRole('button', { name: 'Começar 7 dias grátis' })).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
});
