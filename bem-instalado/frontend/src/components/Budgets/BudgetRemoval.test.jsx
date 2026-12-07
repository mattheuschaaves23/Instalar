// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import BudgetForm from './BudgetForm';
import api from '../../services/api';

vi.mock('../../contexts/SubscriptionContext', () => ({
  useSubscription: () => ({ isPro: true, refreshSubscription: vi.fn() }),
}));
vi.mock('../Layout/panelBadgeCounts', () => ({ notifyPanelBadgeCountsChanged: vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

beforeEach(() => {
  vi.resetAllMocks();
  api.get.mockImplementation(async (url) => {
    if (url === '/clients') return { data: [{ id: 7, name: 'Cliente QA' }, { id: 8, name: 'João Silva', phone: '+55 (48) 99999-1234', email: 'joao@example.test' }] };
    if (url === '/users/profile') return { data: { default_price_per_roll: 80, default_removal_price: 50 } };
    if (url === '/products') return { data: [{ id: 4, name: 'Instalação premium', price: '125.50' }] };
    return { data: { request: {
      id: 32, is_direct: true, client_name: 'Cliente QA',
      direct_quote_details: { environments: [
        { name: 'Sala', width: 4, height: 2, rolls: 2, removal: 'yes' },
      ] },
    } } };
  });
});
afterEach(cleanup);

const change = (name, value) => fireEvent.change(screen.getByLabelText(name, { exact: true }), { target: { value } });
const click = (name) => fireEvent.click(screen.getByRole('button', { name, exact: true }));
const selectMode = (name = /^Por rolo/) => fireEvent.click(screen.getByRole('button', { name }));

it('organiza os tipos de cobrança em ordem e mantém os controles de pagamento funcionando', async () => {
  render(<MemoryRouter><BudgetForm /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('radio', { name: 'Cliente QA' }));
  click('Continuar para o cálculo');
  const choices = within(screen.getByRole('region', { name: 'Tipo de cobrança' })).getAllByRole('button');
  expect(choices.map((choice) => choice.querySelector('strong').textContent)).toEqual(['Produtos', 'Por rolo', 'Por m²']);
  selectMode();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Aceitar parcelamento' }));
  change('Máximo de parcelas', '5');
  change('Sem juros até', '2');
  expect(screen.getByText(/Sem juros até 2x/)).toBeTruthy();
  const paymentOptions = screen.getByText('Mais opções de pagamento');
  fireEvent.click(paymentOptions);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Pix', exact: true }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Boleto', exact: true }));
  change('Desconto no Pix', '5');
  change('Desconto: Boleto', '2');
  expect(screen.getByLabelText('Desconto no Pix').value).toBe('5');
  expect(screen.getByLabelText('Desconto: Boleto').value).toBe('2');
});

it('calcula por m² pela área informada, sem exigir largura e altura ou um valor fechado', async () => {
  api.post.mockResolvedValue({ data: { id: 55 } });
  render(<MemoryRouter><BudgetForm /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('radio', { name: 'Cliente QA' }));
  click('Continuar para o cálculo');
  expect(screen.getByRole('heading', { name: 'Como você quer montar o orçamento?' })).toBeTruthy();
  selectMode(/^Por m²/);
  expect(screen.queryByRole('checkbox', { name: 'Informar total sem medidas' })).toBeNull();
  expect(screen.getByRole('spinbutton', { name: 'Área total (m²)' }).required).toBe(true);
  click('Revisar orçamento');
  expect(screen.queryByRole('button', { name: 'Continuar para salvar' })).toBeNull();
  change('Área total (m²)', '12.50');
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Preço por m²' }), { target: { value: '20' } });
  click('Revisar orçamento');
  expect(screen.getByText(/Área informada.*12,50 m²/)).toBeTruthy();
  click('Continuar para salvar');
  click('Salvar orçamento');
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/budgets', expect.objectContaining({
    client_id: 7, pricing_mode: 'square_meter', price_per_square_meter: 20,
    environments: [expect.objectContaining({ height: null, width: null, area_manual: 12.5 })],
  })));
  expect(api.post.mock.calls[0][1]).not.toHaveProperty('manual_price');
});

it('calcula a área por m² ao informar largura e altura e não pede a área de novo', async () => {
  render(<MemoryRouter><BudgetForm /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('radio', { name: 'Cliente QA' }));
  click('Continuar para o cálculo');
  selectMode(/^Por m²/);
  change('Ambiente', 'Sala');
  change('Área total (m²)', '12.50');
  change('Largura (m)', '4');
  click('Revisar orçamento');
  expect(screen.queryByRole('button', { name: 'Continuar para salvar' })).toBeNull();
  change('Altura (m)', '2');
  expect(screen.queryByRole('spinbutton', { name: 'Área total (m²)' })).toBeNull();
  click('Revisar orçamento');
  expect(screen.getByText(/4,00 m × 2,00 m · 8,00 m²/)).toBeTruthy();
});

it('usa a quantidade informada quando não há medidas, sem pedir valor fechado', async () => {
  api.post.mockResolvedValue({ data: { id: 55 } });
  render(<MemoryRouter><BudgetForm /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('radio', { name: 'Cliente QA' }));
  click('Continuar para o cálculo');
  selectMode();
  expect(screen.queryByRole('checkbox', { name: 'Informar total sem medidas' })).toBeNull();
  expect(screen.getByRole('spinbutton', { name: 'Rolos' }).required).toBe(true);
  click('Revisar orçamento');
  expect(screen.queryByRole('button', { name: 'Continuar para salvar' })).toBeNull();
  change('Rolos', '2.5');
  click('Revisar orçamento');
  expect(screen.queryByRole('button', { name: 'Continuar para salvar' })).toBeNull();
  change('Rolos', '3');
  expect(screen.getByRole('region', { name: 'Resumo do cálculo' }).textContent).toMatch(/Total estimado\s*R\$\s*240,00/);
  click('Revisar orçamento');
  expect(screen.getByText(/Medidas não informadas.*3 rolos/)).toBeTruthy();
  click('Continuar para salvar');
  click('Salvar orçamento');
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/budgets', expect.objectContaining({
    client_id: 7, pricing_mode: 'roll', price_per_roll: 80,
    environments: [expect.objectContaining({ height: null, width: null, rolls_manual: 3 })],
  })));
  expect(api.post.mock.calls[0][1]).not.toHaveProperty('manual_price');
});

it('não descarta uma medida preenchida e mantém a quantidade opcional quando o par está completo', async () => {
  render(<MemoryRouter><BudgetForm /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('radio', { name: 'Cliente QA' }));
  click('Continuar para o cálculo');
  selectMode();
  change('Ambiente', 'Sala');
  change('Largura (m)', '4');
  change('Rolos', '3');
  click('Revisar orçamento');
  expect(screen.queryByRole('button', { name: 'Continuar para salvar' })).toBeNull();
  change('Altura (m)', '2');
  change('Rolos (opcional)', '');
  expect(screen.getByRole('spinbutton', { name: 'Rolos (opcional)' }).required).toBe(false);
  click('Revisar orçamento');
  expect(screen.getByRole('button', { name: 'Continuar para salvar' })).toBeTruthy();
});

it('reabre o orçamento por rolo sem transformar ausência de medidas em zeros editáveis', async () => {
  api.get.mockResolvedValueOnce({ data: {
    id: 25, status: 'pending', client_id: 7, pricing_mode: 'roll', price_per_roll: '80.00',
    environments: [{ name: 'Ambiente 1', height: '0.00', width: '0.00', rolls_manual: 3 }],
  } });
  render(<MemoryRouter initialEntries={['/budgets/25/edit']}><Routes>
    <Route path="/budgets/:budgetId/edit" element={<BudgetForm />} />
  </Routes></MemoryRouter>);
  expect((await screen.findByRole('radio', { name: 'Cliente QA' })).checked).toBe(true);
  click('Continuar para o cálculo');
  selectMode();
  expect(screen.getByRole('spinbutton', { name: 'Largura (m)' }).value).toBe('');
  expect(screen.getByRole('spinbutton', { name: 'Altura (m)' }).value).toBe('');
  expect(screen.getByRole('spinbutton', { name: 'Rolos' }).value).toBe('3');
  click('Revisar orçamento');
  expect(screen.getByText(/Medidas não informadas.*3 rolos/)).toBeTruthy();
});

it('encontra clientes sem acentos e por telefone formatado', async () => {
  render(<MemoryRouter><BudgetForm /></MemoryRouter>);
  await screen.findByRole('radio', { name: 'João Silva' });
  const search = screen.getByRole('searchbox', { name: 'Buscar cliente' });
  fireEvent.change(search, { target: { value: 'joao silva' } });
  expect(screen.queryByRole('radio', { name: 'Cliente QA' })).toBeNull();
  expect(screen.getByRole('radio', { name: 'João Silva' })).toBeTruthy();
  fireEvent.change(search, { target: { value: '48 99999-1234' } });
  fireEvent.click(screen.getByRole('radio', { name: 'João Silva' }));
  fireEvent.change(search, { target: { value: '' } });
  expect(screen.getByRole('radio', { name: 'João Silva' }).checked).toBe(true);
});

it('mostra o total ao calcular e permite corrigir o pagamento sem perder as medidas', async () => {
  render(<MemoryRouter><BudgetForm /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('radio', { name: 'Cliente QA' }));
  click('Continuar para o cálculo');
  selectMode();
  change('Ambiente', 'Sala');
  change('Largura (m)', '2');
  change('Altura (m)', '3');
  expect(screen.getByRole('region', { name: 'Resumo do cálculo' }).textContent).toMatch(/Total estimado\s*R\$\s*160,00/);
  click('Revisar orçamento');
  click('Editar pagamento');
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Pagamento' }));
  expect(screen.getByLabelText('Largura (m)').value).toBe('2');
});

it('mantém a remoção independente da instalação e valida antes de revisar', async () => {
  api.post.mockResolvedValue({ data: { id: 55 } });
  render(<MemoryRouter><BudgetForm /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('radio', { name: 'Cliente QA' }));
  click('Continuar para o cálculo');
  selectMode();
  expect(screen.queryByText('Cartão à vista')).toBeNull();
  expect(screen.getByText('Cartão de débito')).toBeTruthy();
  expect(screen.getByText('Cartão de crédito à vista')).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: 'Aceitar parcelamento' })).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: /^Pix/ }));
  change('Ambiente', 'Sala');
  change('Largura (m)', '4');
  change('Altura (m)', '2');
  change('Rolos (opcional)', '2');
  expect(screen.queryByRole('spinbutton', { name: 'Rolos a remover' })).toBeNull();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Remover papel' }));
  const input = screen.getByRole('spinbutton', { name: 'Rolos a remover' });
  expect(input.disabled).toBe(false);
  expect(input.placeholder).toBe('2');
  expect(screen.getByText(/2 rolos • R\$\s*100,00/)).toBeTruthy();

  change('Rolos a remover', '2.5');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  click('Revisar orçamento');
  expect(screen.queryByRole('button', { name: 'Continuar para salvar' })).toBeNull();

  change('Rolos a remover', '1');
  expect(screen.getByText(/1 rolo • R\$\s*50,00/)).toBeTruthy();
  change('Rolos a remover', '');
  expect(screen.getByText(/2 rolos • R\$\s*100,00/)).toBeTruthy();
  change('Rolos a remover', '3');
  expect(screen.getByText(/3 rolos • R\$\s*150,00/)).toBeTruthy();
  expect(screen.getByLabelText('Rolos (opcional)').value).toBe('2');

  click('Revisar orçamento');
  expect(screen.getByText('Remoção (3 rolos)')).toBeTruthy();
  click('Continuar para salvar');
  click('Salvar orçamento');
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/budgets', expect.objectContaining({
    removal_rolls: 3,
    removal_price_per_roll: 50,
    upfront_payment_terms: [{ method: 'pix', label: 'Pix', discount_percent: 0 }],
    environments: [expect.objectContaining({ rolls_manual: 2, removal_included: true })],
  })));
});

it('envia a quantidade também ao concluir um rascunho criado de um pedido', async () => {
  api.put.mockResolvedValue({ data: { id: 18 } });
  render(<MemoryRouter initialEntries={['/budgets/18/complete']}><Routes>
    <Route path="/budgets/:draftId/complete" element={<BudgetForm />} />
    <Route path="/budgets" element={<p>Lista de orçamentos</p>} />
  </Routes></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Continuar para o cálculo' }));
  selectMode();
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Preço por rolo' }), { target: { value: '80' } });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Valor por rolo' }), { target: { value: '25' } });
  change('Rolos a remover', '4');
  click('Revisar orçamento');
  click('Continuar para salvar');
  click('Salvar orçamento');
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/budgets/18/draft', expect.objectContaining({
    removal_rolls: 4,
    removal_price_per_roll: 25,
    environments: [expect.objectContaining({ rolls_manual: 2, removal_included: true })],
  })));
});

it('usa produtos do catálogo e envia apenas os identificadores e as quantidades', async () => {
  api.post.mockResolvedValue({ data: { id: 55 } });
  render(<MemoryRouter><BudgetForm /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('radio', { name: 'Cliente QA' }));
  click('Continuar para o cálculo');
  selectMode(/^Produtos/);
  fireEvent.click(await screen.findByRole('button', { name: 'Adicionar Instalação premium' }));
  change('Quantidade de Instalação premium', '2');
  click('Revisar orçamento');
  expect(screen.getByText(/2 × Instalação premium/)).toBeTruthy();
  click('Continuar para salvar');
  click('Salvar orçamento');
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/budgets', expect.objectContaining({
    client_id: 7, pricing_mode: 'fixed', product_items: [{ product_id: 4, quantity: 2 }], environments: [],
  })));
});

it('edita o mesmo orçamento, pré-carrega o cliente e preserva as condições antigas não alteradas', async () => {
  const updatedAt = '2026-11-25T14:00:00.000Z';
  api.get.mockResolvedValueOnce({ data: {
    id: 25, status: 'pending', updated_at: updatedAt, client_id: 7, pricing_mode: 'square_meter', manual_price: '450.00',
    installment_enabled: true, installments_count: 5, interest_free_installments: 3, installment_interest_rate: '1.50',
    payment_terms: [{ method: 'credit_card', discount_percent: 5 }], environments: [],
  } });
  api.put.mockResolvedValue({ data: { id: 25 } });
  render(<MemoryRouter initialEntries={['/budgets/25/edit']}><Routes>
    <Route path="/budgets/:budgetId/edit" element={<BudgetForm />} />
    <Route path="/budgets" element={<p>Lista de orçamentos</p>} />
  </Routes></MemoryRouter>);
  expect((await screen.findByRole('radio', { name: 'Cliente QA' })).checked).toBe(true);
  click('Continuar para o cálculo');
  selectMode(/^Por m²/);
  expect(screen.queryByText('Juros após (% a.m.)')).toBeNull();
  expect(screen.getByLabelText('Sem juros até').value).toBe('3');
  change('Valor do serviço', '550');
  click('Revisar orçamento');
  click('Continuar para salvar');
  click('Salvar orçamento');
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/budgets/25', expect.objectContaining({
    version: updatedAt, manual_price: 550, installment_interest_rate: 1.5,
    upfront_payment_terms: [expect.objectContaining({ method: 'credit_card', discount_percent: 5 })],
  })));
  expect(api.post).not.toHaveBeenCalled();
});
