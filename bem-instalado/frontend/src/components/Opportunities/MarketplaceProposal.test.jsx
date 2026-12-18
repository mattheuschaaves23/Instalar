// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../services/api';
import MarketplaceProposal from './MarketplaceProposal';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const conditions = {
  payment: 'Pix ao concluir', warranty: 'Doze meses', cancellation: 'Devolução integral',
  visit: 'Sem custo', rescheduling: 'Avisar no dia anterior',
};

it('pede todas as condições antes de enviar uma proposta e preserva os centavos', async () => {
  api.get.mockResolvedValue({ data: { proposal: null } });
  api.post.mockResolvedValue({ data: {} });
  render(<MarketplaceProposal requestId={8} requestStatus="selected" />);
  fireEvent.click(screen.getByRole('button', { name: 'Enviar proposta pelo site' }));
  const submit = await screen.findByRole('button', { name: 'Enviar proposta' });
  const data = { amount: '149,90', scope: 'Instalação', materials: 'Do cliente' };
  for (const [key, value] of Object.entries(data)) fireEvent.change(submit.form.elements.namedItem(key), { target: { value } });
  fireEvent.click(submit);
  expect(api.post).not.toHaveBeenCalled();
  for (const [key, value] of Object.entries(conditions)) {
    const input = submit.form.elements.namedItem(key);
    expect(input.required).toBe(true);
    fireEvent.change(input, { target: { value } });
  }
  fireEvent.click(submit);
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/opportunities/8/proposal', expect.objectContaining({ ...data, conditions })));
});

it('reabre o acordo aceito para consulta sem oferecer uma alteração', async () => {
  api.get.mockResolvedValue({ data: { proposal: {
    conditions, materials: 'Do cliente', scope: 'Instalação', status: 'accepted',
    amount: 149.9, scheduled_start: '2030-02-01T09:00', scheduled_end: '2030-02-01T10:00',
  } } });
  render(<MarketplaceProposal requestId={8} requestStatus="scheduled" />);
  fireEvent.click(screen.getByRole('button', { name: 'Ver proposta e serviço' }));
  await screen.findByText('Do cliente');
  for (const value of Object.values(conditions)) expect(screen.getByText(value)).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
});
