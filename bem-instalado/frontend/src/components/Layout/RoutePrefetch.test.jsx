// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import RoutePrefetch from './RoutePrefetch';

const { preloadRoute, useAuth, warmDashboardOverview } = vi.hoisted(() => ({
  preloadRoute: vi.fn(),
  useAuth: vi.fn(),
  warmDashboardOverview: vi.fn(),
}));

vi.mock('../../utils/routeModules', async (original) => ({ ...await original(), preloadRoute }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth }));
vi.mock('../Dashboard/dashboardOverviewResource', () => ({ warmDashboardOverview }));

const installer = { id: 81, account_type: 'installer', email_verified: true };
let tasks;
let idleId;

beforeEach(() => {
  vi.resetAllMocks();
  preloadRoute.mockResolvedValue([]);
  warmDashboardOverview.mockResolvedValue(undefined);
  useAuth.mockReturnValue({ user: installer, loading: false });
  tasks = new Map();
  idleId = 0;
  vi.stubGlobal('requestIdleCallback', (task) => { tasks.set(++idleId, task); return idleId; });
  vi.stubGlobal('cancelIdleCallback', (id) => tasks.delete(id));
});

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const open = (path) => render(<MemoryRouter initialEntries={[path]}><RoutePrefetch /></MemoryRouter>);
const runNextIdle = async () => {
  const [id, task] = [...tasks][0];
  tasks.delete(id);
  await act(async () => { task({ timeRemaining: () => 20, didTimeout: false }); });
};

it('adianta uma rota principal por intervalo ocioso, com a Dashboard primeiro', async () => {
  open('/agenda');
  expect(preloadRoute.mock.calls).toEqual([['/agenda']]);
  expect(tasks.size).toBe(1);
  await runNextIdle();
  expect(preloadRoute.mock.calls).toEqual([['/agenda'], ['/dashboard']]);
  expect(warmDashboardOverview).toHaveBeenCalledWith(installer);
  await runNextIdle();
  expect(preloadRoute.mock.calls).toEqual([['/agenda'], ['/dashboard'], ['/budgets']]);
  expect(preloadRoute).not.toHaveBeenCalledWith('/admin');
});

it('começa a carregar os indicadores assim que a rota da Dashboard é aberta', () => {
  open('/dashboard');
  expect(preloadRoute).toHaveBeenCalledWith('/dashboard');
  expect(warmDashboardOverview).toHaveBeenCalledWith(installer);
});

it('não adianta dados do painel em rota pública ou sem conta autorizada', () => {
  const publicPage = open('/cliente');
  expect(tasks.size).toBe(0);
  publicPage.unmount();
  useAuth.mockReturnValue({ user: null, loading: false });
  open('/dashboard');
  expect(tasks.size).toBe(0);
  expect(warmDashboardOverview).not.toHaveBeenCalled();
});

it('não inicia downloads nem consultas especulativas com economia de dados ativa', () => {
  const previous = Object.getOwnPropertyDescriptor(navigator, 'connection');
  Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true, effectiveType: '4g' } });
  try {
    open('/dashboard');
    expect(tasks.size).toBe(0);
    expect(preloadRoute).not.toHaveBeenCalled();
    expect(warmDashboardOverview).not.toHaveBeenCalled();
  } finally {
    if (previous) Object.defineProperty(navigator, 'connection', previous);
    else delete navigator.connection;
  }
});

it('adianta o destino indicado antes do clique e ignora downloads e links externos', () => {
  render(<MemoryRouter initialEntries={['/agenda']}>
    <RoutePrefetch />
    <a href="/dashboard">Ir para o início</a>
    <a download href="/products">Baixar</a>
    <a href="https://example.test/products">Site externo</a>
  </MemoryRouter>);
  fireEvent.focusIn(screen.getByRole('link', { name: 'Ir para o início' }));
  fireEvent.pointerOver(screen.getByRole('link', { name: 'Baixar' }));
  fireEvent.pointerOver(screen.getByRole('link', { name: 'Site externo' }));
  expect(preloadRoute.mock.calls).toEqual([['/agenda'], ['/dashboard']]);
  expect(warmDashboardOverview).toHaveBeenCalledWith(installer);
});

it('tem uma fila espaçada sem requestIdleCallback e a cancela ao sair', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('requestIdleCallback', undefined);
  vi.stubGlobal('cancelIdleCallback', undefined);
  const panel = open('/agenda');
  await act(async () => { await vi.advanceTimersByTimeAsync(349); });
  expect(preloadRoute.mock.calls).toEqual([['/agenda']]);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(preloadRoute.mock.calls).toEqual([['/agenda'], ['/dashboard']]);
  panel.unmount();
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(preloadRoute.mock.calls).toEqual([['/agenda'], ['/dashboard']]);
});
