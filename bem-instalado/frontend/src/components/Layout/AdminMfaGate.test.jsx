// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AdminMfaGate from './AdminMfaGate';
import api from '../../services/api';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('não mostra conteúdo ADM antes do segundo fator e libera após confirmação', async () => {
  api.get.mockResolvedValue({ data: { enabled: true, ready: true, verifiedUntil: 0 } });
  api.post.mockResolvedValue({ data: { verifiedUntil: Date.now() + 60000 } });
  render(<AdminMfaGate><h2>Painel de administração</h2></AdminMfaGate>);
  const field = await screen.findByLabelText('Código do autenticador');
  expect(screen.queryByRole('heading', { name: 'Painel de administração' })).toBeNull();
  fireEvent.change(field, { target: { value: '123 456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Liberar painel' }));
  expect(await screen.findByRole('heading', { name: 'Painel de administração' })).toBeTruthy();
  expect(api.post).toHaveBeenCalledWith('/auth/admin-mfa/verify', { code: '123456' });
});

it('permite usar recuperação e mostra erro em vez de liberar o painel', async () => {
  api.get.mockResolvedValue({ data: { enabled: true, ready: true, verifiedUntil: 0 } });
  api.post.mockRejectedValue({ response: { data: { error: 'Código já utilizado.' } } });
  render(<AdminMfaGate><h2>Painel de administração</h2></AdminMfaGate>);
  fireEvent.click(await screen.findByRole('button', { name: 'Usar código de recuperação' }));
  fireEvent.change(screen.getByLabelText('Código de recuperação'), { target: { value: 'codigo-ficticio' } });
  fireEvent.click(screen.getByRole('button', { name: 'Liberar painel' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Código já utilizado.');
  expect(screen.queryByRole('heading', { name: 'Painel de administração' })).toBeNull();
});

it('só ativa após vincular o autenticador e exibe os códigos uma vez', async () => {
  api.get.mockResolvedValue({ data: { canEnroll: true, ready: true, enabled: false, verifiedUntil: 0 } });
  api.post.mockResolvedValueOnce({ data: { setup: 'configuracao-ficticia', secret: 'SEGREDOFICTICIO' } })
    .mockResolvedValueOnce({ data: { recovery: ['recuperacao-ficticia'], verifiedUntil: Date.now() + 60000 } });
  render(<AdminMfaGate><h2>Painel de administração</h2></AdminMfaGate>);
  fireEvent.change(await screen.findByLabelText('Código de ativação'), { target: { value: 'ativacao-ficticia' } });
  fireEvent.click(screen.getByRole('button', { name: 'Vincular autenticador' }));
  fireEvent.change(await screen.findByLabelText('Código do autenticador'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar ativação' }));
  expect(await screen.findByText('recuperacao-ficticia')).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Painel de administração' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Já guardei os códigos' }));
  expect(screen.getByRole('heading', { name: 'Painel de administração' })).toBeTruthy();
  expect(screen.queryByText('recuperacao-ficticia')).toBeNull();
});

it('não libera o painel quando a política é obrigatória e falta a ativação', async () => {
  api.get.mockResolvedValue({ data: { enabled: false, required: true, canEnroll: false, ready: true, verifiedUntil: 0 } });
  render(<AdminMfaGate><h2>Painel de administração</h2></AdminMfaGate>);
  expect((await screen.findByRole('alert')).textContent).toContain('O segundo fator é obrigatório');
  expect(screen.queryByRole('button', { name: 'Configurar depois' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Painel de administração' })).toBeNull();
});
