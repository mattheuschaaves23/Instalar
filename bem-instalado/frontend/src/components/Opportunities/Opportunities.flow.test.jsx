// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import Opportunities from './Opportunities';
import api from '../../services/api';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../contexts/SubscriptionContext', () => ({ useSubscription: () => ({ refreshSubscription: vi.fn().mockResolvedValue() }) }));
vi.mock('../Layout/panelBadgeCounts', () => ({ notifyPanelBadgeCountsChanged: vi.fn() }));
vi.mock('../Subscription/PlanUsage', () => ({ default: () => null }));
vi.mock('./MarketplaceProposal', () => ({ default: () => null }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const url = 'https://wa.me/5548988888888?text=Mensagem%20de%20teste';
const order = { id: 42, service_label: 'Instalação de papel', status: 'open', city: 'Palhoça', state: 'SC', can_contact_on_interest: true };
let popup;
beforeEach(() => {
  popup = { closed: false, location: { replace: vi.fn() }, close: vi.fn() };
  vi.spyOn(window, 'open').mockReturnValue(popup);
  api.get.mockReset(); api.post.mockReset();
  api.get.mockResolvedValue({ data: { opportunities: [order], eligibility: { can_express_interest: true } } });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const open = async () => {
  render(<MemoryRouter><Opportunities /></MemoryRouter>);
  await screen.findByRole('button', { name: /Chamar no WhatsApp|Tenho interesse/ });
};

describe('interesse e abertura manual do WhatsApp', () => {
  it('mostra o atalho de compartilhar o link antes da lista de pedidos', async () => {
    await open();
    const link = screen.getByRole('link', { name: 'Link para clientes' });
    expect(link.getAttribute('href')).toBe('/profile#link-para-clientes');
    expect(link.compareDocumentPosition(screen.getByRole('tabpanel')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('registra uma vez, abre o rascunho e troca para Meus interesses', async () => {
    let finish;
    api.post.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await open();
    const button = screen.getByRole('button', { name: 'Chamar no WhatsApp' });
    fireEvent.click(button); fireEvent.click(button);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(popup.location.replace).not.toHaveBeenCalled();
    expect(window.open).toHaveBeenCalledWith('about:blank', '_blank');
    await act(async () => finish({ data: { opportunity: { ...order, interested_by_me: true, interest_whatsapp_url: url } } }));
    expect(popup.location.replace).toHaveBeenCalledWith(url);
    expect(popup.opener).toBeNull();
    expect(screen.getByRole('tab', { name: /Meus interesses/ }).getAttribute('aria-selected')).toBe('true');
    expect(api.post.mock.calls[0][0]).toBe('/opportunities/42/interest');
  });
  it('permite registrar e montar o orçamento antes de abrir o WhatsApp', async () => {
    api.post.mockResolvedValue({ data: { opportunity: { ...order, interested_by_me: true, interest_whatsapp_url: url } } });
    render(<MemoryRouter initialEntries={['/opportunities']}><Routes>
      <Route path="/opportunities" element={<Opportunities />} />
      <Route path="/budgets/opportunity/42" element={<p>Orçamento do pedido 42</p>} />
    </Routes></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Criar orçamento para WhatsApp' }));
    expect(await screen.findByText('Orçamento do pedido 42')).toBeTruthy();
    expect(api.post).toHaveBeenCalledOnce();
    expect(window.open).not.toHaveBeenCalled();
  });
  it('em Meus interesses mantém as opções de mensagem simples e com orçamento', async () => {
    api.get.mockResolvedValue({ data: { opportunities: [{ ...order, interested_by_me: true, interest_whatsapp_url: url }] } });
    render(<MemoryRouter initialEntries={['/opportunities?pedido=42']}><Opportunities /></MemoryRouter>);
    const quote = await screen.findByRole('link', { name: 'Criar orçamento para WhatsApp' });
    expect(quote.getAttribute('href')).toBe('/budgets/opportunity/42');
    expect(screen.getByText('Chamar no WhatsApp')).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
  });
  it('fecha a aba em branco quando o servidor recusa o interesse', async () => {
    api.post.mockRejectedValue({ response: { status: 403, data: { error: 'Complete seu perfil.' } } });
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Chamar no WhatsApp' }));
    await waitFor(() => expect(popup.close).toHaveBeenCalledOnce());
    expect(popup.location.replace).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: /Novas/ }).getAttribute('aria-selected')).toBe('true');
  });
  it('indica o valor já salvo e permite retomar o orçamento', async () => {
    api.get.mockResolvedValue({ data: { opportunities: [{ ...order, interested_by_me: true, interest_whatsapp_url: url, my_quote_total: 250 }] } });
    render(<MemoryRouter initialEntries={['/opportunities?pedido=42']}><Opportunities /></MemoryRouter>);
    expect((await screen.findByRole('link', { name: 'Revisar e enviar orçamento' })).getAttribute('href')).toBe('/budgets/opportunity/42');
    expect(screen.getByText(/Orçamento salvo:.*250,00/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chamar no WhatsApp' })).toBeTruthy();
    expect(screen.queryByText('Abrir WhatsApp com orçamento')).toBeNull();
    expect(window.open).not.toHaveBeenCalled();
  });
  it('confere a autorização novamente ao chamar, sem repetir o interesse', async () => {
    const saved = { ...order, interested_by_me: true, interest_whatsapp_url: url };
    api.get.mockResolvedValueOnce({ data: { opportunities: [saved] } })
      .mockResolvedValue({ data: { opportunities: [{ ...saved, interest_whatsapp_url: null }] } });
    render(<MemoryRouter initialEntries={['/opportunities?pedido=42']}><Opportunities /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Chamar no WhatsApp' }));
    await waitFor(() => expect(popup.close).toHaveBeenCalledOnce());
    expect(popup.location.replace).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });
  it('sem consentimento do cliente não abre WhatsApp e continua nas três abas', async () => {
    api.get.mockResolvedValue({ data: { opportunities: [{ ...order, can_contact_on_interest: false }], eligibility: { can_express_interest: true } } });
    api.post.mockResolvedValue({ data: { opportunity: order } });
    await open();
    expect(screen.queryByRole('button', { name: 'Criar orçamento para WhatsApp' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Chamar no WhatsApp' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Tenho interesse/ }));
    await waitFor(() => expect(screen.getByRole('tab', { name: /Meus interesses/ }).getAttribute('aria-selected')).toBe('true'));
    expect(window.open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('tab', { name: /Escolheram você/ }));
    expect(screen.getByRole('tab', { name: /Escolheram você/ }).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(api.get.mock.calls.at(-1)[1].params.status).toBe('selected'));
  });
  it('a notificação de pedido direto reabre o rascunho do instalador, sem novo aceite', async () => {
    api.get.mockResolvedValue({ data: { opportunities: [{
      ...order, is_direct: true, status: 'selected', selected_by_me: true, linked_budget_id: 554, linked_budget_status: 'draft',
    }] } });
    render(<MemoryRouter initialEntries={['/opportunities?pedido=42']}><Opportunities /></MemoryRouter>);
    const link = await screen.findByRole('link', { name: 'Completar orçamento' });
    expect(link.getAttribute('href')).toBe('/budgets/554/complete');
    expect(api.get).toHaveBeenCalledWith('/opportunities', expect.objectContaining({ params: { status: 'all', request_id: '42', limit: 1 } }));
    expect(api.post).not.toHaveBeenCalled();
  });
});
