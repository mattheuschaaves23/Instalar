import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import api from '../../services/api';
import { readDashboardOverview, requestDashboardOverview, warmDashboardOverview } from './dashboardOverviewResource';

const session = vi.hoisted(() => ({ version: 0 }));
vi.mock('../../utils/safeStorage', () => ({ getAuthSessionVersion: () => session.version }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));

const installer = { id: 81, email_verified: true };
const overview = { month: '2026-12', months: [], upcoming: [], owner_id: installer.id };

beforeEach(() => {
  session.version += 1;
  api.get.mockReset();
  api.get.mockResolvedValue({ data: overview });
});
afterEach(() => vi.useRealTimers());

it('compartilha a mesma consulta entre a antecipação e a abertura do painel', async () => {
  let send;
  api.get.mockImplementationOnce(() => new Promise((resolve) => { send = resolve; }));
  const warming = warmDashboardOverview(installer);
  const opening = requestDashboardOverview(installer);
  expect(api.get).toHaveBeenCalledTimes(1);
  send({ data: overview });
  await expect(opening).resolves.toEqual(overview);
  await warming;
  await warmDashboardOverview(installer);
  expect(api.get).toHaveBeenCalledTimes(1);
});

it('expira os indicadores em memória e não reutiliza respostas sem conta confirmada', async () => {
  vi.useFakeTimers();
  await requestDashboardOverview(installer);
  expect(readDashboardOverview(installer)).toEqual(overview);
  vi.setSystemTime(Date.now() + 46_000);
  expect(readDashboardOverview(installer)).toBeNull();
  api.get.mockResolvedValueOnce({ data: { ...overview, owner_id: undefined } });
  await expect(requestDashboardOverview(installer)).resolves.toHaveProperty('month', '2026-12');
  expect(readDashboardOverview(installer)).toBeNull();
});

it('não reutiliza dados para outra conta nem quando a sessão muda', async () => {
  await requestDashboardOverview(installer);
  expect(readDashboardOverview(installer)).toEqual(overview);
  expect(readDashboardOverview({ ...installer, id: 102 })).toBeNull();
  let send;
  api.get.mockImplementationOnce(() => new Promise((resolve) => { send = resolve; }));
  const oldRequest = requestDashboardOverview(installer);
  session.version += 1;
  send({ data: overview });
  await expect(oldRequest).rejects.toThrow('Dashboard session changed');
  expect(readDashboardOverview(installer)).toBeNull();
});

it('não guarda uma resposta inválida da API', async () => {
  api.get.mockResolvedValueOnce({ data: { owner_id: installer.id } });
  await expect(requestDashboardOverview(installer)).rejects.toThrow('Invalid dashboard data');
  expect(readDashboardOverview(installer)).toBeNull();
});
