// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import EmailVerification from './EmailVerification';

const { verifyEmailRequest, retryProfile } = vi.hoisted(() => ({
  verifyEmailRequest: vi.fn(),
  retryProfile: vi.fn(),
}));

vi.mock('../../services/auth', () => ({ verifyEmailRequest, resendEmailVerificationRequest: vi.fn() }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ retryProfile }) }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn() } }));

afterEach(() => { cleanup(); vi.resetAllMocks(); });

function openVerification() {
  render(<StrictMode><MemoryRouter initialEntries={['/auth/confirmar-email?token=fixture']}><EmailVerification /></MemoryRouter></StrictMode>);
}

it('orienta a entrar na conta certa e reabrir o link quando a sessão é necessária', async () => {
  verifyEmailRequest.mockRejectedValue({ response: { status: 401, data: { code: 'AUTH_TOKEN_MISSING' } } });
  openVerification();
  const installerLink = await screen.findByRole('link', { name: 'Entrar como instalador' });
  expect(installerLink.getAttribute('href')).toBe('/instalador/entrar');
  expect(screen.getByRole('link', { name: 'Entrar como cliente' }).getAttribute('href')).toBe('/cliente/entrar');
  expect(screen.getByText(/abra este link novamente/i)).not.toBeNull();
  expect(retryProfile).not.toHaveBeenCalled();
});

it('exibe confirmação e atualiza a sessão quando a API aceita o link', async () => {
  verifyEmailRequest.mockResolvedValue({ success: true });
  retryProfile.mockResolvedValue(null);
  openVerification();
  expect(await screen.findByRole('heading', { name: 'E-mail confirmado' })).not.toBeNull();
  expect(retryProfile).toHaveBeenCalledTimes(1);
  expect(verifyEmailRequest).toHaveBeenCalledTimes(1);
});
