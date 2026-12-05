// @vitest-environment jsdom
// Polimento Dia 4 (03/12/2026): organizacao do Invoice Fly (referencia do Leo) nas cores da marca.
// Resumo por mes no topo, botao "Novo orcamento" grande fora do cabecalho, lista separada por mes.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import api from '../../services/api';
import Budgets from './Budgets';
import { formatShortCurrency, getMonthlySummary, groupBudgetsByMonth } from './budgetListView';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock('../../contexts/SubscriptionContext', () => ({ useSubscription: () => ({ isPro: true }) }));
vi.mock('../Layout/panelBadgeCounts', () => ({ notifyPanelBadgeCountsChanged: vi.fn() }));

const at = (y, m, d) => new Date(y, m, d, 12).toISOString();
const records = [
  { id: 2001, client_name: 'Cliente dezembro A', created_at: at(2026, 11, 2), status: 'approved', total_amount: 800 },
  { id: 2002, client_name: 'Cliente dezembro B', created_at: at(2026, 11, 1), status: 'pending', total_amount: 450 },
  { id: 2003, client_name: 'Rascunho dezembro', created_at: at(2026, 11, 1), status: 'draft', source_request_status: 'selected', total_amount: 0 },
  { id: 1990, client_name: 'Cliente novembro', created_at: at(2026, 10, 20), status: 'rejected', total_amount: 1250 },
  { id: 1900, client_name: 'Cliente agosto', created_at: at(2026, 7, 10), status: 'approved', total_amount: 9999 },
];

const now = new Date(2026, 11, 3, 12);
const table = () => within(screen.getByRole('table', { name: 'Lista de orçamentos' }));
const open = async () => {
  render(<MemoryRouter><Budgets /></MemoryRouter>);
  await screen.findByRole('table');
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  api.get.mockReset().mockResolvedValue({ data: records });
  api.put.mockReset().mockResolvedValue({ data: {} });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('resumo por mês (helpers)', () => {
  it('soma os três últimos meses sem rascunho e separa o aprovado', () => {
    const [dez, nov, out] = getMonthlySummary(records, now);
    expect([dez.key, nov.key, out.key]).toEqual(['2026-12', '2026-11', '2026-10']);
    expect(dez).toMatchObject({ total: 1250, count: 2, approvedTotal: 800, from: '2026-12-01', to: '2026-12-31' });
    expect(nov).toMatchObject({ total: 1250, count: 1, approvedTotal: 0, from: '2026-11-01', to: '2026-11-30' });
    expect(out).toMatchObject({ total: 0, count: 0 });
    expect(dez.label).toBe('dez 2026');
  });

  it('vira o ano no resumo', () => {
    const keys = getMonthlySummary([], new Date(2027, 0, 15)).map((m) => m.key);
    expect(keys).toEqual(['2027-01', '2026-12', '2026-11']);
  });

  it('agrupa pela ordem em que a lista já vem', () => {
    const groups = groupBudgetsByMonth(records);
    expect(groups.map((g) => g.label)).toEqual(['Dezembro de 2026', 'Novembro de 2026', 'Agosto de 2026']);
    expect(groups[0].budgets).toHaveLength(3);
  });

  it('valor do cartão sem centavos e sem arredondar para mil', () => {
    expect(formatShortCurrency(450)).toBe('R$ 450');
    expect(formatShortCurrency(1250)).toBe('R$ 1.250');
    expect(formatShortCurrency(1995.5)).toBe('R$ 1.996');
  });
});

describe('lista de orçamentos no formato do Invoice Fly', () => {
  it('mostra o resumo dos três meses com o valor exato para leitor de tela', async () => {
    await open();
    const months = within(screen.getByRole('list', { name: 'Orçado por mês' }));
    const cards = months.getAllByRole('button');
    const text = (card) => card.textContent.replace(/\u00a0/g, ' ');
    expect(cards).toHaveLength(3);
    expect(text(cards[0])).toContain('dez 2026');
    expect(text(cards[0])).toContain('R$ 1.250');
    expect(text(cards[0])).toContain('Dezembro de 2026: R$ 1.250,00 orçados');
    expect(text(cards[0])).toContain('2 orçamentos');
    expect(text(cards[0])).toContain('aprovados');
    expect(text(cards[2])).toContain('0 orçamentos');
  });

  it('o cartão do mês filtra a lista e um segundo toque desfaz', async () => {
    await open();
    const nov = within(screen.getByRole('list', { name: 'Orçado por mês' })).getAllByRole('button')[1];
    fireEvent.click(nov);
    expect(nov.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('combobox', { name: 'Data de criação' }).value).toBe('custom');
    expect(screen.getByLabelText('De').value).toBe('2026-11-01');
    expect(screen.getByLabelText('Até').value).toBe('2026-11-30');
    expect(table().getByText('Cliente novembro')).toBeTruthy();
    expect(table().queryByText('Cliente dezembro A')).toBeNull();
    fireEvent.click(nov);
    expect(nov.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('combobox', { name: 'Data de criação' }).value).toBe('all');
    expect(table().getByText('Cliente dezembro A')).toBeTruthy();
  });

  it('botão Novo orçamento sai do cabeçalho, com o nome inteiro em qualquer largura', async () => {
    await open();
    const novo = screen.getByRole('link', { name: 'Novo orçamento' });
    expect(novo.getAttribute('href')).toBe('/budgets/new');
    expect(novo.closest('header')).toBeNull();
    expect(novo.closest('.budget-list-overview')).toBeTruthy();
    expect(novo.querySelector('.budget-list-new-short')).toBeNull();
  });

  it('o botão Novo aparece mesmo sem nenhum orçamento, e o resumo não', async () => {
    api.get.mockResolvedValueOnce({ data: [] });
    render(<MemoryRouter><Budgets /></MemoryRouter>);
    expect(await screen.findByText('Nenhum orçamento cadastrado ainda.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Novo orçamento' })).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Orçado por mês' })).toBeNull();
  });

  it('separa a lista por mês quando a ordem é por data, e não quando é por valor', async () => {
    await open();
    const headers = () => table().queryAllByRole('columnheader').filter((th) => th.getAttribute('scope') === 'colgroup');
    const labels = () => headers().map((h) => h.querySelector('.budget-list-month-row-label').textContent);
    expect(labels()).toEqual(['Dezembro de 2026', 'Novembro de 2026', 'Agosto de 2026']);
    // Redesenho 05/12: o total do mes fica no titulo do grupo (rascunho nao soma).
    expect(headers().map((h) => h.querySelector('.budget-list-month-row-total').textContent.replace(/\s/g, ' '))).toEqual(['R$ 1.250,00', 'R$ 1.250,00', 'R$ 9.999,00']);
    fireEvent.change(screen.getByRole('combobox', { name: 'Ordenar orçamentos' }), { target: { value: 'highest' } });
    expect(headers()).toHaveLength(0);
    fireEvent.change(screen.getByRole('combobox', { name: 'Ordenar orçamentos' }), { target: { value: 'oldest' } });
    expect(labels()).toEqual(['Agosto de 2026', 'Novembro de 2026', 'Dezembro de 2026']);
  });

  it('o link dourado da lista tem texto preto (texto branco no ouro reprova no contraste)', () => {
    const css = readFileSync(path.resolve(__dirname, 'Budgets.css'), 'utf8');
    expect(css).not.toMatch(/a\.is-primary\s*\{\s*color:\s*#fff/);
    expect(css).toMatch(/a\.is-primary\s*\{\s*color:\s*var\(--ip-preto\)/);
  });

  it('no celular, "Cadastro incompleto" não fica por cima do número e da data (linha de altura fixa)', () => {
    const css = readFileSync(path.resolve(__dirname, 'Budgets.css'), 'utf8');
    expect(css).not.toMatch(/grid-template-rows:\s*1\.25rem 1\.25rem/);
    expect(css).toMatch(/budget-list-month-row > th \{[^}]*width: auto/);
  });
});

describe('redesenho 05/12: a lista não pula e os filtros ficam recolhidos', () => {
  it('reserva o espaço do resumo por mês enquanto carrega (era o salto de 123 px)', async () => {
    let release;
    api.get.mockReset().mockReturnValue(new Promise((resolve) => { release = resolve; }));
    const { container } = render(<MemoryRouter><Budgets /></MemoryRouter>);
    const skeleton = container.querySelector('.budget-list-months.is-skeleton');
    expect(skeleton).toBeTruthy();
    expect(skeleton.getAttribute('aria-hidden')).toBe('true');
    expect(skeleton.children).toHaveLength(3);
    release({ data: records });
    await screen.findByRole('table');
    expect(container.querySelector('.budget-list-months.is-skeleton')).toBeNull();
    expect(container.querySelectorAll('.budget-list-month-card')).toHaveLength(3);
    const css = readFileSync(path.resolve(__dirname, '../../styles/redesenho.css'), 'utf8');
    // O esqueleto e o resumo real ocupam a mesma altura.
    expect(css).toMatch(/\.budget-list-months[^{]*\{[^}]*min-height: var\(--rd-meses-altura\)/);
    expect(css).toMatch(/\.budget-list-month-card[^{]*\{[^}]*height: var\(--rd-meses-altura\)/);
  });

  it('período e ordenação ficam atrás de "Filtrar e ordenar", que mostra quantos filtros estão ativos', async () => {
    await open();
    const toggle = screen.getByRole('button', { name: /Filtrar e ordenar/ });
    const tools = toggle.closest('.budget-list-tools');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(tools.dataset.filters).toBe('closed');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(tools.dataset.filters).toBe('open');
    fireEvent.change(screen.getByRole('combobox', { name: 'Ordenar orçamentos' }), { target: { value: 'highest' } });
    fireEvent.click(toggle);
    // Com filtro ativo o painel não some: o usuário vê o que está filtrando.
    expect(tools.dataset.filters).toBe('open');
    expect(toggle.textContent).toContain('1');
  });
});
