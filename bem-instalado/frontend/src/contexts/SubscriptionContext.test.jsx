// @vitest-environment jsdom
// Call de 15/12/2026: com o Pro ativo, o painel mostrava "Plano Grátis" por alguns segundos, ou até recarregar.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import api from '../services/api';
import { clearAuthToken, getAuthSessionVersion } from '../utils/safeStorage';
import { SidebarContent } from '../components/Layout/InstallerPanelShell';
import Subscription from '../components/Subscription/Subscription';
import { ConfirmProvider } from './ConfirmContext';
import { SubscriptionProvider, useSubscription } from './SubscriptionContext';

const auth = vi.hoisted(() => ({ user: null }));
vi.mock('./AuthContext', () => ({ useAuth: () => ({ user: auth.user, logout: vi.fn() }) }));
vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const conta = (id) => ({ id, account_type: 'installer', name: `Conta ${id}` });
const resposta = (id, pro, extra) => ({
  headers: { 'x-panel-owner': String(id) },
  data: {
    plan: pro ? 'pro' : 'free', access_mode: pro ? 'pro' : 'free', pricing: { amount: 49.9, period: 'mês' },
    expires_at: null, pending_payment: null,
    plan_access: { plan: pro ? 'pro' : 'free', is_pro: pro, limits: { clients: pro ? null : 15 }, usage: { clients: 4 } }, ...extra,
  },
});
const pendente = () => {
  let resolve; let reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
};
const tela = () => (
  <MemoryRouter><ConfirmProvider><SubscriptionProvider>
    <SidebarContent initials="C" userName="Conta" /><Subscription />
  </SubscriptionProvider></ConfirmProvider></MemoryRouter>
);
const texto = () => document.body.textContent;
let proxima = 500;

beforeEach(() => {
  localStorage.clear();
  auth.user = conta(proxima += 1);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.resetAllMocks(); });

// Simula recarregar a página: some tudo o que está em memória, fica o que está no aparelho.
async function visitaAnterior(pro, extra) {
  api.get.mockResolvedValue(resposta(auth.user.id, pro, extra));
  render(tela());
  await screen.findByText(pro ? 'Instalador Pro' : 'Instalador Grátis');
  cleanup();
  const guardado = { ...localStorage };
  await clearAuthToken();
  Object.entries(guardado).forEach(([chave, valor]) => localStorage.setItem(chave, valor));
  api.get.mockReset();
}

it('nunca mostra "Grátis" enquanto o servidor não respondeu', async () => {
  const espera = pendente();
  api.get.mockReturnValue(espera.promise);
  render(tela());
  expect(texto()).not.toContain('Grátis');
  expect(screen.getByText('Consultando plano')).toBeTruthy();
  expect(screen.getByText('Consultando o seu plano…')).toBeTruthy();
  await act(async () => espera.resolve(resposta(auth.user.id, true)));
  expect(screen.getByText('Instalador Pro')).toBeTruthy();
  expect(screen.getByText('Seu Pro está ativo')).toBeTruthy();
});

it('se a consulta falha, continua neutro e tenta de novo sozinho, sem recarregar', async () => {
  vi.useFakeTimers();
  api.get.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(resposta(auth.user.id, true));
  render(tela());
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(texto()).not.toContain('Grátis');
  expect(screen.getByText('Não deu para consultar o seu plano')).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
  expect(screen.getByText('Seu Pro está ativo')).toBeTruthy();
});

it('ao recarregar, abre no último estado conhecido e confere por trás', async () => {
  await visitaAnterior(true);
  const espera = pendente();
  api.get.mockReturnValue(espera.promise);
  render(tela());
  expect(screen.getByText('Instalador Pro')).toBeTruthy();
  expect(screen.getByText('Seu Pro está ativo')).toBeTruthy();
  // O servidor manda: se o plano acabou, a tela acompanha.
  await act(async () => espera.resolve(resposta(auth.user.id, false)));
  expect(screen.getByText('Instalador Grátis')).toBeTruthy();
});

it('com o estado guardado, uma falha de rede não derruba o Pro da tela', async () => {
  await visitaAnterior(true);
  api.get.mockRejectedValue(new Error('offline'));
  render(tela());
  await act(async () => {});
  expect(screen.getByText('Instalador Pro')).toBeTruthy();
});

it('não restaura o resumo do plano guardado há mais de cinco minutos', async () => {
  await visitaAnterior(true);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 301000);
  try {
    api.get.mockReturnValue(pendente().promise);
    render(tela());
    expect(screen.getByText('Consultando plano')).toBeTruthy();
    expect(JSON.stringify({ ...localStorage })).not.toContain('is_pro');
  } finally {
    clock.mockRestore();
  }
});

it('não usa o estado guardado de um Pro já vencido nem o de outra conta', async () => {
  await visitaAnterior(true, { expires_at: '2020-01-01T00:00:00Z' });
  api.get.mockReturnValue(pendente().promise);
  render(tela());
  expect(screen.getByText('Consultando plano')).toBeTruthy();
  cleanup();
  await visitaAnterior(true);
  auth.user = conta(proxima += 1);
  api.get.mockReturnValue(pendente().promise);
  render(tela());
  expect(screen.getByText('Consultando plano')).toBeTruthy();
});

it('sair da conta apaga o estado guardado, e o pagamento nunca vai para o aparelho', async () => {
  api.get.mockResolvedValue(resposta(auth.user.id, true, {
    pending_payment: { ticketUrl: 'https://pagamento.example/segredo' },
    offer_preview: null,
  }));
  render(tela());
  await screen.findByText('Instalador Pro');
  expect(JSON.stringify({ ...localStorage })).toContain('is_pro');
  expect(JSON.stringify({ ...localStorage })).not.toContain('pagamento.example');
  await clearAuthToken();
  expect(JSON.stringify({ ...localStorage })).not.toContain('is_pro');
});

it('trocar de conta na mesma aba não mostra o plano da anterior', async () => {
  api.get.mockResolvedValue(resposta(auth.user.id, true));
  const { rerender } = render(tela());
  await screen.findByText('Instalador Pro');
  expect(getAuthSessionVersion()).toBeGreaterThanOrEqual(0);
  await clearAuthToken();
  auth.user = conta(proxima += 1);
  api.get.mockReturnValue(pendente().promise);
  rerender(tela());
  expect(screen.getByText('Consultando plano')).toBeTruthy();
  expect(texto()).not.toContain('Seu Pro está ativo');
});

it('sem conta de instalador não há consulta nem plano desconhecido', () => {
  auth.user = null;
  const Ver = () => <p>{String(useSubscription().planUnknown)}</p>;
  render(<SubscriptionProvider><Ver /></SubscriptionProvider>);
  expect(screen.getByText('false')).toBeTruthy();
  expect(api.get).not.toHaveBeenCalled();
});
