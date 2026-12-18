// @vitest-environment jsdom
// Redesenho de 05/12/2026: erro escrito na tela (sem aviso flutuante), total fixo no rodape,
// barra de progresso e etapas 3 e 4 sem repeticao. Nenhuma regra de calculo muda.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { MemoryRouter, Routes, Route } from 'react-router';
import toast from 'react-hot-toast';
import BudgetForm from './BudgetForm';
import api from '../../services/api';
import { useSubscription } from '../../contexts/SubscriptionContext';

vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../contexts/SubscriptionContext', () => ({
  useSubscription: vi.fn(),
}));
vi.mock('../Layout/panelBadgeCounts', () => ({ notifyPanelBadgeCountsChanged: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

beforeEach(() => {
  vi.resetAllMocks();
  useSubscription.mockReturnValue({ isPro: true, refreshSubscription: vi.fn() });
  api.get.mockImplementation(async (url) => {
    if (url === '/clients') return { data: [{ id: 7, name: 'Cliente QA' }] };
    if (url === '/users/profile') return { data: { default_price_per_roll: 80, default_removal_price: 50 } };
    if (url === '/products') return { data: [] };
    return { data: {} };
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const change = (name, value) => fireEvent.change(screen.getByLabelText(name, { exact: true }), { target: { value } });
const click = (name) => fireEvent.click(screen.getByRole('button', { name, exact: true }));
const abrir = async () => {
  const view = render(<MemoryRouter><BudgetForm /></MemoryRouter>);
  await screen.findByRole('radio', { name: 'Cliente QA' });
  return view;
};
const irParaCalculo = async () => {
  const view = await abrir();
  fireEvent.click(screen.getByRole('radio', { name: 'Cliente QA' }));
  click('Continuar para o cálculo');
  fireEvent.click(screen.getByRole('button', { name: /^Por m²/ }));
  return view;
};

describe('novo orçamento, redesenho 05/12', () => {
  it.each(['Por rolo', 'Por m²'])('importa e mantém editáveis as paredes do pedido em %s', async (mode) => {
    api.get.mockResolvedValueOnce({ data: { request: {
      id: 42, rooms: ['Sala', 'Quarto'], direct_quote_details: { environments: [
        { name: 'Sala · Parede 1', width: 3.2, height: 2.6, rolls: 2 },
        { name: 'Sala · Parede 2', width: 1, height: 2.6, rolls: null },
        { name: 'Quarto', width: 2, height: 2.8, rolls: null },
      ] },
    } } });
    render(<MemoryRouter initialEntries={['/budgets/opportunity/42']}><Routes>
      <Route path="/budgets/opportunity/:requestId" element={<BudgetForm />} />
    </Routes></MemoryRouter>);
    await screen.findByText('Orçamento da oportunidade');
    click('Continuar para o cálculo');
    fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + mode) }));
    const widths = screen.getAllByLabelText('Largura (m)');
    expect(widths.map((el) => el.value)).toEqual(['3.2', '1', '2']);
    expect(screen.getAllByLabelText('Altura (m)').map((el) => el.value)).toEqual(['2.6', '2.6', '2.8']);
    if (mode === 'Por rolo') expect(screen.getAllByLabelText('Rolos (opcional)')[0].value).toBe('2');
    fireEvent.change(widths[1], { target: { value: '1.8' } });
    expect(widths.map((el) => el.value)).toEqual(['3.2', '1.8', '2']);
  });

  it('não descarta paredes em silêncio quando a conta permite só uma', async () => {
    useSubscription.mockReturnValue({ isPro: false, planAccess: { limits: { budgets: 5 }, usage: { budgets: 0 } }, refreshSubscription: vi.fn() });
    api.get.mockResolvedValueOnce({ data: { request: {
      id: 42, rooms: ['Sala'], direct_quote_details: { environments: [
        { name: 'Sala · Parede 1', width: 3, height: 2 },
        { name: 'Sala · Parede 2', width: 4, height: 2 },
      ] },
    } } });
    render(<MemoryRouter initialEntries={['/budgets/opportunity/42']}><Routes>
      <Route path="/budgets/opportunity/:requestId" element={<BudgetForm />} />
    </Routes></MemoryRouter>);
    await screen.findByText('Orçamento da oportunidade');
    click('Continuar para o cálculo');
    fireEvent.click(screen.getByRole('button', { name: /^Por rolo/ }));
    expect(screen.getByText(/Sua conta permite um ambiente/)).toBeTruthy();
    click('Revisar orçamento');
    expect(screen.getByRole('alert').textContent).toMatch(/uma? ambiente/);
    click('Remover ambiente 1');
    expect(screen.queryByText(/Sua conta permite um ambiente/)).toBeNull();
    expect(screen.getByLabelText('Largura (m)').value).toBe('4');
  });

  it('retoma a prévia da oportunidade no resumo com preço, quantidade e pagamento preservados', async () => {
    api.get.mockResolvedValueOnce({ data: { request: {
      id: 42, client_name: 'Cliente do pedido #42', rooms: ['Sala'], quote_preview: {
        pricing_mode: 'roll', price_per_roll: 150, roll_area: 4.5,
        payment_terms: [{ method: 'pix', discount_percent: 5 }],
        environments: [{ name: 'Sala', height: 3, width: 4, area: 12 }],
      },
    } } });
    const { container } = render(<MemoryRouter initialEntries={['/budgets/opportunity/42']}><Routes>
      <Route path="/budgets/opportunity/:requestId" element={<BudgetForm />} />
    </Routes></MemoryRouter>);
    await screen.findByRole('button', { name: 'Continuar para salvar' });
    expect(container.querySelector('.quote-footer-total').textContent).toMatch(/450,00/);
    expect(container.textContent).toMatch(/Pix.*5%/);
    expect(api.put).not.toHaveBeenCalled();
  });
  it.each(['mensagem', 'só salvar', 'falha ao abrir'])('salva a proposta na oportunidade: %s', async (mode) => {
    const popup = { location: { replace: vi.fn() }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(popup);
    api.get.mockResolvedValueOnce({ data: { request: {
      id: 42, client_name: 'Cliente do pedido #42', rooms: ['Sala'], city: 'Palhoça', state: 'SC',
    } } });
    const link = mode === 'falha ao abrir' ? 'https://example.test/' : 'https://wa.me/5548999999999?text=Perfil+e+orcamento';
    api.put.mockResolvedValueOnce({ data: { link } });
    render(<MemoryRouter initialEntries={['/budgets/opportunity/42']}><Routes>
      <Route path="/budgets/opportunity/:requestId" element={<BudgetForm />} />
      <Route path="/opportunities" element={<p>Pedido salvo</p>} />
    </Routes></MemoryRouter>);
    await screen.findByText('Orçamento da oportunidade');
    click('Continuar para o cálculo');
    fireEvent.click(screen.getByRole('button', { name: /^Por m²/ }));
    change('Área total (m²)', '12.50');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Preço por m²' }), { target: { value: '20' } });
    click('Revisar orçamento');
    click('Continuar para salvar');
    expect(window.open).not.toHaveBeenCalled();
    if (mode === 'só salvar') fireEvent.click(screen.getByLabelText('Abrir WhatsApp ao salvar'));
    click(mode === 'só salvar' ? 'Salvar orçamento' : 'Salvar e abrir WhatsApp');
    expect(await screen.findByText('Pedido salvo')).toBeTruthy();
    expect(api.put).toHaveBeenCalledWith('/budgets/opportunity/42', expect.objectContaining({
      pricing_mode: 'square_meter', price_per_square_meter: 20,
      environments: [expect.objectContaining({ name: 'Sala', area_manual: 12.5 })],
    }));
    expect(api.post).not.toHaveBeenCalled();
    if (mode === 'mensagem') expect(popup.location.replace).toHaveBeenCalledWith(link);
    if (mode === 'só salvar') expect(window.open).not.toHaveBeenCalled();
    if (mode === 'falha ao abrir') {
      expect(popup.close).toHaveBeenCalledOnce();
      expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Orçamento salvo/));
    }
  });
  it('sem cliente escolhido o erro aparece escrito no bloco e junto do botão, sem aviso flutuante', async () => {
    const { container } = await abrir();
    click('Continuar para o cálculo');
    const alerta = screen.getByRole('alert');
    expect(alerta.textContent).toBe('Escolha o cliente antes de montar o orçamento.');
    expect(alerta.closest('.quote-footer')).toBeTruthy();
    expect(container.querySelector('#quote-client-error').textContent).toBe('Escolha o cliente antes de montar o orçamento.');
    expect(screen.getByRole('radiogroup', { name: 'Clientes cadastrados' }).getAttribute('aria-describedby')).toBe('quote-client-error');
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Escolha o cliente' })).toBeTruthy();
    // escolher o cliente apaga o erro
    fireEvent.click(screen.getByRole('radio', { name: 'Cliente QA' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('medida incompleta marca os campos de largura e altura e explica no bloco', async () => {
    const { container } = await irParaCalculo();
    change('Ambiente', 'Sala');
    change('Área total (m²)', '12.50');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Preço por m²' }), { target: { value: '20' } });
    change('Largura (m)', '4');
    click('Revisar orçamento');
    expect(screen.queryByRole('button', { name: 'Continuar para salvar' })).toBeNull();
    const texto = 'Preencha o campo Altura (m).';
    expect(screen.getByRole('alert').textContent).toBe(texto);
    expect(container.querySelector('#quote-measures-error').textContent).toBe(texto);
    expect(screen.getByLabelText('Altura (m)').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Altura (m)').getAttribute('aria-describedby')).toBe('quote-measures-error');
    expect(document.activeElement).toBe(screen.getByLabelText('Altura (m)'));
    expect(container.querySelector('.quote-wizard-form').getAttribute('data-step-error')).toBe('measures');
    expect(toast.error).not.toHaveBeenCalled();
    // corrigir o campo apaga o erro e deixa seguir
    change('Altura (m)', '2');
    expect(screen.queryByRole('alert')).toBeNull();
    click('Revisar orçamento');
    expect(screen.getByRole('button', { name: 'Continuar para salvar' })).toBeTruthy();
  });

  it('o total acompanha a conta no rodapé das etapas 2 e 3 e some na escolha do tipo e na etapa 1', async () => {
    const { container } = await abrir();
    const total = () => container.querySelector('.quote-footer .quote-footer-total');
    expect(total()).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Cliente QA' }));
    click('Continuar para o cálculo');
    expect(total()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Por m²/ }));
    expect(total().textContent).toMatch(/Total estimado.*R\$\s0,00/);
    change('Área total (m²)', '12.50');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Preço por m²' }), { target: { value: '20' } });
    expect(total().textContent).toMatch(/Total estimado.*R\$\s250,00/);
    click('Revisar orçamento');
    expect(total().textContent).toMatch(/Total do orçamento.*R\$\s250,00/);
  });

  it('mostra em que etapa está, com rótulo e barra', async () => {
    const { container } = await abrir();
    const rotulo = () => container.querySelector('.quote-progress-label').textContent;
    const barra = () => container.querySelector('.quote-progress-track > span').style.width;
    expect(rotulo()).toMatch(/Etapa 1 de 4\s*Cliente/);
    expect(barra()).toBe('25%');
    fireEvent.click(screen.getByRole('radio', { name: 'Cliente QA' }));
    click('Continuar para o cálculo');
    expect(rotulo()).toMatch(/Etapa 2 de 4\s*Cálculo/);
    expect(barra()).toBe('50%');
    // a lista de etapas continua no documento para leitor de tela
    expect(within(container.querySelector('.quote-steps')).getAllByRole('listitem')).toHaveLength(4);
  });

  it('a etapa 4 confirma só cliente e total, sem repetir o resumo, e salva o mesmo corpo de antes', async () => {
    api.post.mockResolvedValue({ data: { id: 55 } });
    const { container } = await irParaCalculo();
    change('Área total (m²)', '12.50');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Preço por m²' }), { target: { value: '20' } });
    click('Revisar orçamento');
    click('Continuar para salvar');
    const linha = container.querySelector('.quote-confirm-line');
    expect(linha.textContent).toMatch(/Cliente QA.*R\$\s250,00/);
    expect(container.querySelector('.quote-confirm-rows')).toBeNull();
    expect(container.querySelector('.quote-financial')).toBeNull();
    click('Salvar orçamento');
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/budgets', expect.objectContaining({
      client_id: 7, pricing_mode: 'square_meter', price_per_square_meter: 20,
      environments: [expect.objectContaining({ height: null, width: null, area_manual: 12.5 })],
    })));
  });

  it('a folha do redesenho prende o rodapé ao pé da tela e reserva o espaço dele', () => {
    const css = readFileSync('src/styles/redesenho.css', 'utf8');
    expect(css).toMatch(/\.quote-footer:not\(\.quote-footer--inside\) \{[^}]*position: fixed !important/);
    expect(css).toMatch(/\.quote-wizard-form:has\(\.quote-footer:not\(\.quote-footer--inside\)\) \{[^}]*padding-bottom: calc\(150px/);
    expect(css).toMatch(/\[data-filters='closed'\] \.budget-list-filter-panel \{[^}]*display: none/);
  });
});
