// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import RoutePrefetch from './RoutePrefetch';
import { panelListScope, readPanelList } from '../../utils/panelListCache';

const { get, preloadRoute, useAuth, useSubscription, warmDashboardOverview } = vi.hoisted(() => ({
  get: vi.fn(),
  preloadRoute: vi.fn(),
  useAuth: vi.fn(),
  useSubscription: vi.fn(),
  warmDashboardOverview: vi.fn(),
}));

vi.mock('../../utils/routeModules', async (original) => ({ ...await original(), preloadRoute }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth }));
vi.mock('../../contexts/SubscriptionContext', () => ({ useSubscription }));
vi.mock('../../services/api', () => ({ default: { get } }));
vi.mock('../Dashboard/dashboardOverviewResource', () => ({ warmDashboardOverview }));

const installer = { id: 81, account_type: 'installer', email_verified: true };
let tasks;
let idleId;

beforeEach(() => {
  vi.resetAllMocks();
  preloadRoute.mockResolvedValue([]);
  warmDashboardOverview.mockResolvedValue(undefined);
  useAuth.mockReturnValue({ user: installer, loading: false });
  useSubscription.mockReturnValue({ subscription: null, loading: false });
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

it('preenche os caches das outras telas antes de visitar qualquer uma delas', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  useSubscription.mockReturnValue({ subscription: { status: 'active' }, planAccess: { can_use_app: true }, isPro: true, loading: false });
  const rows = [{ id: 91, name: 'Cliente pronto no cache' }];
  get.mockImplementation(async (path) => ({
    data: path === '/clients' ? rows : path === '/opportunities' ? { opportunities: [] } : [],
    headers: { 'x-panel-owner': '81' },
  }));

  open('/dashboard');
  expect(get).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(800); });
  for (let slot = 0; tasks.size && slot < 24; slot += 1) await runNextIdle();
  expect(get.mock.calls.map(([path]) => path)).toEqual(expect.arrayContaining([
    '/clients', '/budgets', '/schedules', '/products', '/notifications', '/opportunities',
    '/users/reviews-dashboard', '/users/pdf-branding',
  ]));
  expect(get.mock.calls).toHaveLength(8);
  expect(get).toHaveBeenCalledWith('/budgets', expect.objectContaining({ params: { include_drafts: true } }));
  expect(readPanelList('/clients', panelListScope(installer))).toEqual(rows);
});

it('mantém no máximo duas consultas antecipadas e não inicia as demais depois de sair', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  useAuth.mockReturnValue({ user: { ...installer, id: 82 }, loading: false });
  useSubscription.mockReturnValue({ subscription: {}, planAccess: { can_use_app: true }, loading: false });
  const pending = [];
  get.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));

  const page = open('/dashboard');
  await act(async () => { await vi.advanceTimersByTimeAsync(800); });
  for (let slot = 0; tasks.size && slot < 24; slot += 1) await runNextIdle();
  expect(get.mock.calls.map(([path]) => path)).toEqual(['/clients', '/budgets']);

  await act(async () => { pending[0]({ data: [], headers: { 'x-panel-owner': '82' } }); });
  await runNextIdle();
  expect(get.mock.calls.map(([path]) => path)).toEqual(['/clients', '/budgets', '/schedules']);

  page.unmount();
  await act(async () => {
    pending.slice(1).forEach((resolve) => resolve({ data: [], headers: { 'x-panel-owner': '82' } }));
  });
  expect(tasks.size).toBe(0);
  expect(get).toHaveBeenCalledTimes(3);
});

it('pausa as consultas antecipadas com economia de dados ou conta ainda não verificada', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  useSubscription.mockReturnValue({ subscription: {}, planAccess: { can_use_app: true }, loading: false });
  const previous = Object.getOwnPropertyDescriptor(navigator, 'connection');
  try {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true, effectiveType: '4g' } });
    const page = open('/dashboard');
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(get).not.toHaveBeenCalled();
    expect(tasks.size).toBe(0);
    page.unmount();
    delete navigator.connection;

    useAuth.mockReturnValue({ user: { ...installer, email_verified: false }, loading: false });
    open('/dashboard');
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    for (let slot = 0; tasks.size && slot < 24; slot += 1) await runNextIdle();
    expect(get).not.toHaveBeenCalled();
  } finally {
    if (previous) Object.defineProperty(navigator, 'connection', previous);
    else delete navigator.connection;
  }
});
