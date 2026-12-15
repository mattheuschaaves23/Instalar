// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NavLink, Outlet } from 'react-router';
import { Suspense } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App';

const { agendaModule } = vi.hoisted(() => ({ agendaModule: new Promise(() => {}) }));

vi.mock('./contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 81, account_type: 'installer' }, loading: false }),
}));
vi.mock('./components/Auth/NativeOAuthBridge', () => ({ default: () => null }));
vi.mock('./components/Layout/RoutePrefetch', () => ({ default: () => null }));
vi.mock('./components/Public/ClientLanding', () => ({ default: () => null }));
vi.mock('./utils/routeModules', () => ({
  routeModules: new Proxy({
    Dashboard: async () => ({ default: () => <h1>Dashboard atual</h1> }),
    Agenda: () => agendaModule,
    Layout: async () => ({
      default: () => <>
        <nav><NavLink to="/dashboard">Início</NavLink><NavLink to="/agenda">Agenda</NavLink></nav>
        <Suspense fallback={<p role="status">Abrindo a agenda</p>}><Outlet /></Suspense>
      </>,
    }),
  }, {
    get: (modules, key) => modules[key] ?? (async () => ({ default: () => null })),
  }),
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

it('marca o destino na hora e mantém o menu enquanto o código da próxima tela não chegou', async () => {
  window.history.replaceState(null, '', '/dashboard');
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Dashboard atual' })).toBeTruthy();
  const agenda = screen.getByRole('link', { name: 'Agenda' });
  fireEvent.click(agenda);
  expect(agenda.getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('status').textContent).toBe('Abrindo a agenda');
  expect(screen.queryByRole('heading', { name: 'Dashboard atual' })).toBeNull();
});
