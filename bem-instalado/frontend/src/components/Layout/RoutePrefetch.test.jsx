// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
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

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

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
