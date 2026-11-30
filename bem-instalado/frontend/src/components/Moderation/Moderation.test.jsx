// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../services/api';
import { BlockedAccounts, ModerationActions } from './Moderation';
import AdminReports from './AdminReports';

afterEach(cleanup);

vi.mock('../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn(), patch: vi.fn() },
}));

const report = { id: 18, targetType: 'review', targetId: 9, targetLabel: 'Avaliação #9',
  reason: 'spam', details: 'Comentário repetido', status: 'open', targetHidden: false, createdAt: '2026-11-27T13:00:00Z' };

describe('moderação no site e no aplicativo', () => {
  beforeEach(() => vi.resetAllMocks());

  it('envia uma denúncia com somente o identificador do conteúdo, motivo e relato', async () => {
    api.post.mockResolvedValue({ data: { id: 18, status: 'open' } });
    render(<ModerationActions targetType="review" targetId={9} authenticated />);
    const trigger = screen.getByRole('button', { name: 'Denunciar' });
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Denunciar avaliação' });
    fireEvent.change(within(dialog).getByLabelText('Motivo'), { target: { value: 'spam' } });
    fireEvent.change(within(dialog).getByLabelText('Detalhes (opcional)'), { target: { value: 'Comentário repetido' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enviar denúncia' }));
    await screen.findByText('Denúncia enviada para a moderação.');
    expect(api.post).toHaveBeenCalledWith('/moderation/reports', {
      targetType: 'review', targetId: 9, reason: 'spam', details: 'Comentário repetido',
    });
    await waitFor(() => expect(trigger).toBe(document.activeElement));
  });

  it('posiciona o foco no diálogo e permite sair com Esc sem enviar', () => {
    render(<ModerationActions targetType="profile" targetId={3} authenticated />);
    const trigger = screen.getByRole('button', { name: 'Denunciar' });
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Denunciar perfil' });
    expect(within(dialog).getByLabelText('Motivo')).toBe(document.activeElement);
    fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toBe(document.activeElement);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('orienta visitantes a entrar sem enviar denúncia ao tocar no botão', () => {
    render(<MemoryRouter><ModerationActions targetType="profile" targetId={3} loginHref="/cliente/entrar" /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Denunciar' }));
    expect(screen.getByRole('link', { name: 'Entrar na minha conta' }).getAttribute('href')).toBe('/cliente/entrar');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('bloqueia só após confirmar, e avisa que os serviços já agendados não serão cancelados', async () => {
    api.put.mockResolvedValue({ data: { id: 12, name: 'Ana' } });
    const onBlocked = vi.fn();
    render(<ModerationActions targetType="service_request" targetId={3} authenticated onBlocked={onBlocked} />);
    fireEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    const dialog = screen.getByRole('dialog', { name: 'Bloquear conta' });
    expect(within(dialog).getByText(/serviços já agendados não serão cancelados/i)).toBeTruthy();
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar bloqueio' }));
    await screen.findByText('Conta bloqueada.');
    expect(api.put).toHaveBeenCalledWith('/moderation/blocks', { targetType: 'service_request', targetId: 3 });
    expect(onBlocked).toHaveBeenCalledWith({ id: 12, name: 'Ana' });
  });

  it('mantém disponível a denúncia de um pedido anônimo, sem oferecer bloqueio', () => {
    render(<ModerationActions targetType="service_request" targetId={3} authenticated canBlock={false} />);
    expect(screen.getByRole('button', { name: 'Denunciar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bloquear' })).toBeNull();
  });

  it('explica a indisponibilidade de bloqueio caso o pedido não tenha uma conta vinculada', async () => {
    api.put.mockRejectedValue({ response: { data: { code: 'BLOCK_TARGET_UNAVAILABLE' } } });
    render(<ModerationActions targetType="service_request" targetId={3} authenticated />);
    fireEvent.click(screen.getByRole('button', { name: 'Bloquear' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar bloqueio' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/não há uma conta que possa ser bloqueada/i);
  });

  it('permite desbloquear a conta pela lista após confirmação', async () => {
    api.get.mockResolvedValue({ data: { items: [{ id: 12, name: 'Ana' }] } });
    api.delete.mockResolvedValue({});
    render(<BlockedAccounts />);
    fireEvent.click(await screen.findByRole('button', { name: 'Desbloquear Ana' }));
    const dialog = screen.getByRole('dialog', { name: 'Desbloquear conta' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar desbloqueio' }));
    expect(await screen.findByText('Conta desbloqueada.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Desbloquear Ana' })).toBeNull();
    expect(api.delete).toHaveBeenCalledWith('/moderation/blocks/12');
  });

  it('mostra a fila administrativa, filtra por tipo e oculta a avaliação após confirmação', async () => {
    api.get.mockResolvedValue({ data: { items: [report], offset: 0, limit: 20, hasMore: false } });
    api.patch.mockResolvedValue({ data: { ...report, targetHidden: true, status: 'resolved' } });
    render(<AdminReports />);
    await screen.findByRole('table', { name: 'Denúncias recebidas' });
    fireEvent.change(screen.getByLabelText('Tipo de conteúdo'), { target: { value: 'review' } });
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/moderation/admin/reports', expect.objectContaining({
      params: { status: 'open', targetType: 'review', offset: 0, limit: 20 },
    })));
    fireEvent.click(await screen.findByRole('button', { name: 'Analisar denúncia #18' }));
    expect(screen.getByText('Comentário repetido')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar conteúdo' }));
    const dialog = screen.getByRole('dialog', { name: 'Ocultar conteúdo' });
    fireEvent.change(within(dialog).getByLabelText('Nota interna'), { target: { value: 'Duplicação confirmada' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar decisão' }));
    await screen.findByText('Decisão registrada.');
    expect(api.patch).toHaveBeenCalledWith('/moderation/admin/reports/18', { action: 'hide', note: 'Duplicação confirmada' });
  });
});
