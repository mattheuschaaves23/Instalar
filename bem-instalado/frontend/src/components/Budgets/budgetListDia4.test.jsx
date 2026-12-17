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
const table = () => within(screen.getByRole('region', { name: 'Lista de orçamentos' }));
const open = async () => {
  render(<MemoryRouter><Budgets /></MemoryRouter>);
  await screen.findByRole('region', { name: 'Lista de orçamentos' });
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
    expect(novo.closest('.ol-resumo')).toBeTruthy();
    expect(novo.textContent).toBe('Novo orçamento');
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
    const headers = () => table().queryAllByRole('heading', { level: 2 });
    const labels = () => headers().map((h) => h.querySelector('.ol-grupo-mes').textContent);
    expect(labels()).toEqual(['Dezembro de 2026', 'Novembro de 2026', 'Agosto de 2026']);
    // Redesenho 05/12: o total do mes fica no titulo do grupo (rascunho nao soma).
    expect(headers().map((h) => h.querySelector('.ol-grupo-total').textContent.replace(/\s/g, ' '))).toEqual(['R$ 1.250,00', 'R$ 1.250,00', 'R$ 9.999,00']);
    fireEvent.change(screen.getByRole('combobox', { name: 'Ordenar orçamentos' }), { target: { value: 'highest' } });
    expect(headers()).toHaveLength(0);
    fireEvent.change(screen.getByRole('combobox', { name: 'Ordenar orçamentos' }), { target: { value: 'oldest' } });
    expect(labels()).toEqual(['Agosto de 2026', 'Novembro de 2026', 'Dezembro de 2026']);
  });

  it('o botão dourado usa o texto escuro do token (texto branco no ouro reprova no contraste)', () => {
    const css = readFileSync(path.resolve(__dirname, '../../styles/telas.css'), 'utf8');
    expect(css).toMatch(/\.tl-botao--primario \{[^}]*background: var\(--rd-accent\);[^}]*color: var\(--rd-on-accent\)/);
  });

  it('destaca cadastro incompleto no cartão e oferece um atalho para completar', async () => {
    api.get.mockResolvedValueOnce({ data: [{ ...records[0], client_id: 7, client_profile_complete: false }] });
    await open();
    expect(table().getByText('Cadastro incompleto')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações do orçamento #2001' }));
    const link = screen.getByRole('link', { name: /Completar cadastro/ });
    expect(link.getAttribute('href')).toBe('/clients?editar=7&origem=orcamentos');
  });

  it('recolhe os filtros de um mês selecionado e preserva a seleção', async () => {
    await open();
    const toggle = screen.getByRole('button', { name: /^Filtrar/ });
    const nov = within(screen.getByRole('list', { name: 'Orçado por mês' })).getAllByRole('button')[1];
    fireEvent.click(nov);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(nov.getAttribute('aria-pressed')).toBe('true');
    expect(table().getByText('Cliente novembro')).toBeTruthy();
  });
});

describe('redesenho 05/12: a lista não pula e os filtros ficam recolhidos', () => {
  it('reserva o espaço do resumo por mês enquanto carrega (era o salto de 123 px)', async () => {
    let release;
    api.get.mockReset().mockReturnValue(new Promise((resolve) => { release = resolve; }));
    const { container } = render(<MemoryRouter><Budgets /></MemoryRouter>);
    const skeleton = container.querySelector('.ol-meses.is-skeleton');
    expect(skeleton).toBeTruthy();
    expect(skeleton.getAttribute('aria-hidden')).toBe('true');
    expect(skeleton.children).toHaveLength(3);
    release({ data: records });
    await screen.findByRole('region', { name: 'Lista de orçamentos' });
    expect(container.querySelector('.ol-meses.is-skeleton')).toBeNull();
    expect(container.querySelectorAll('.ol-mes')).toHaveLength(3);
    const css = readFileSync(path.resolve(__dirname, 'Lista.css'), 'utf8');
    // O esqueleto e o resumo real ocupam a mesma altura minima (mesma classe, mesmo cartao).
    expect(css).toMatch(/\.ol-meses \{[^}]*min-height: 88px/);
  });

  it('situação e período ficam atrás de "Filtrar", que mostra quantos filtros estão ativos; "Ordenar" fica ao lado', async () => {
    await open();
    const toggle = screen.getByRole('button', { name: /^Filtrar/ });
    const tools = toggle.closest('.ol-ferramentas');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(tools.dataset.filters).toBe('closed');
    // As situações não ficam mais em abas soltas: estão dentro do painel de filtros.
    expect(screen.getByRole('group', { name: 'Filtrar orçamentos por status' }).closest('.ol-filtros')).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(tools.dataset.filters).toBe('open');
    fireEvent.click(screen.getByRole('button', { name: /Pendentes/ }));
    fireEvent.click(toggle);
    // Recolhido com filtro ativo: o botão mostra a contagem e a linha diz o que está filtrado, com "Limpar".
    expect(tools.dataset.filters).toBe('closed');
    expect(toggle.textContent).toContain('1');
    expect(within(tools).getByText('Pendentes', { selector: '.ol-ativos span' })).toBeTruthy();
    fireEvent.click(within(tools).getByRole('button', { name: 'Limpar' }));
    expect(toggle.textContent).not.toContain('1');
    // Ordenar é um controle à parte, sempre à mão.
    expect(screen.getByRole('combobox', { name: 'Ordenar orçamentos' }).closest('.ol-ferramentas-botoes')).toBeTruthy();
  });

  it('exibe o WhatsApp ao lado da ação principal, exceto nos rascunhos', async () => {
    await open();
    const itens = table().getAllByRole('listitem');
    const acoes = (nome) => {
      const item = itens.find((li) => li.textContent.includes(nome));
      return [...item.querySelectorAll('.ol-item-acoes > :is(a, button)')].map((el) => el.textContent);
    };
    expect(acoes('Cliente dezembro A')).toEqual(['Baixar PDF', 'WhatsApp']);
    expect(acoes('Cliente dezembro B')).toEqual(['Aprovar e agendar', 'WhatsApp']);
    expect(acoes('Rascunho dezembro')).toEqual(['Completar orçamento']);
    // Rejeitado: a próxima etapa é editar; o item sai do menu para não aparecer duas vezes.
    expect(acoes('Cliente novembro')).toEqual(['Editar orçamento', 'WhatsApp']);
    fireEvent.click(screen.getByRole('button', { name: 'Mais ações do orçamento #1990' }));
    expect(screen.getAllByRole('link', { name: 'Editar orçamento' })).toHaveLength(1);
  });

  it('a situação é uma linha de texto com ícone, e o rascunho não mostra valor', async () => {
    await open();
    const item = (nome) => table().getAllByRole('listitem').find((li) => li.textContent.includes(nome));
    const status = item('Cliente dezembro B').querySelector('.tl-status');
    expect(status.textContent).toBe('Pendente');
    expect(status.querySelector('svg')).toBeTruthy();
    expect(status.dataset.tom).toBe('atencao');
    expect(item('Rascunho dezembro').querySelector('.ol-valor')).toBeNull();
  });
});
