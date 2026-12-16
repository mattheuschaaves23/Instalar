// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import api from '../../services/api';
import Agenda from './Agenda';
import { useConfirm } from '../../contexts/ConfirmContext';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('../../contexts/ConfirmContext', () => ({ useConfirm: vi.fn() }));
vi.mock('../Layout/panelBadgeCounts', () => ({ notifyPanelBadgeCountsChanged: vi.fn() }));

HTMLDialogElement.prototype.showModal ??= function showModal() { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function close() {
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
};

const today = new Date(2026, 10, 23, 18);
const makeItem = (id, name, date, fields = {}) => ({
  id, client_name: name, date: date.toISOString(), title: 'Instalação de papel de parede',
  status: 'scheduled', source: 'manual', ...fields,
});
const appointments = [
  makeItem(1, 'Rafael Costa', new Date(2026, 10, 23, 14, 30)),
  makeItem(2, 'Ana Ribeiro', new Date(2026, 10, 23, 9), {
    destination: { city: 'São José', state: 'SC', full_address: 'Rua de Teste, 15', reference: 'Portão azul' },
    route_links: { google_maps: 'https://www.google.com/maps/dir/?api=1&destination=teste', waze: 'https://waze.com/ul?q=teste' },
  }),
  makeItem(3, 'Instalação cancelada', new Date(2026, 10, 24, 9), { status: 'canceled' }),
  makeItem(4, 'João de Teste', new Date(2026, 11, 1, 10), { source: 'marketplace', service_request_id: 42 }),
];

const open = () => render(<MemoryRouter initialEntries={['/agenda']}><Agenda /></MemoryRouter>);
const day = (name) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(today);
  vi.resetAllMocks();
  vi.mocked(useConfirm).mockReturnValue(vi.fn().mockResolvedValue(false));
  api.get.mockResolvedValue({ data: appointments });
  api.put.mockResolvedValue({ data: {} });
  api.delete.mockResolvedValue({ data: {} });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('seleciona hoje e exibe as instalações por horário', async () => {
  open();
  const list = await screen.findByRole('list', { name: 'Instalações do dia' });
  expect(screen.getByRole('heading', { name: 'Segunda-feira, 23 de novembro' })).toBeTruthy();
  expect(within(list).getAllByRole('heading').map((node) => node.textContent)).toEqual(['Ana Ribeiro', 'Rafael Costa']);
  const selected = day(/23 de novembro de 2026/);
  expect(selected.getAttribute('aria-current')).toBe('date');
  expect(selected.getAttribute('aria-pressed')).toBe('true');
  expect(selected.getAttribute('aria-label')).toContain('2 instalações');
  expect(screen.getByRole('link', { name: 'Criar orçamento' }).getAttribute('href')).toBe('/budgets/new');
});

it('abre o próximo compromisso no mês correto e permite voltar a hoje', async () => {
  open();
  fireEvent.click(await screen.findByRole('button', { name: /Próximo compromisso.*10:00/ }));
  expect(screen.getByRole('heading', { name: 'Dezembro de 2026' })).toBeTruthy();
  const detail = within(screen.getByRole('dialog', { name: 'João de Teste' }));
  expect(detail.getByRole('link', { name: 'Abrir pedido' }).getAttribute('href')).toBe('/opportunities?pedido=42');
  fireEvent.click(detail.getByRole('button', { name: 'Fechar' }));
  fireEvent.click(day('Hoje'));
  fireEvent.click(day('Mês anterior'));
  expect(screen.getByRole('heading', { name: 'Outubro de 2026' })).toBeTruthy();
  fireEvent.click(day('Próximo mês'));
  expect(screen.getByRole('heading', { name: 'Novembro de 2026' })).toBeTruthy();
  fireEvent.click(day(/25 de novembro de 2026/));
  expect(screen.getByText(/Nenhuma instalação neste dia/)).toBeTruthy();
});

it('mantém endereço, rotas e conclusão no resumo do agendamento', async () => {
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Ver resumo de Ana Ribeiro' }));
  const dialog = screen.getByRole('dialog', { name: 'Ana Ribeiro' });
  expect(dialog.textContent).toContain('Instalação de papel de parede');
  expect(dialog.textContent).toContain('às 09:00');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Ver endereço' }));
  expect(within(dialog).getByText('Referência: Portão azul')).toBeTruthy();
  expect(within(dialog).getByRole('link', { name: 'Abrir no Waze' }).getAttribute('href')).toContain('waze.com');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Voltar ao resumo' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Concluir' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/schedules/2/status', { status: 'completed' }));
  expect(await screen.findByText('Concluído')).toBeTruthy();
});

it('mantém o diálogo aberto em caso de conflito e permite salvar outra data', async () => {
  api.patch.mockRejectedValueOnce({ response: { data: { error: 'Esse horário já está ocupado.' } } })
    .mockResolvedValueOnce({ data: { id: 2, date: new Date(2026, 10, 25, 10).toISOString() } });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Ver resumo de Ana Ribeiro' }));
  const detail = within(screen.getByRole('dialog', { name: 'Ana Ribeiro' }));
  fireEvent.click(detail.getByRole('button', { name: 'Alterar data e horário' }));
  fireEvent.change(detail.getByLabelText(/Nova data e horário/), { target: { value: '2026-11-25T10:00' } });
  fireEvent.click(detail.getByRole('button', { name: 'Salvar nova data' }));
  expect(await detail.findByRole('alert')).toBeTruthy();
  fireEvent.click(detail.getByRole('button', { name: 'Salvar nova data' }));
  await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith('/schedules/2/date', { schedule_date: '2026-11-25T10:00' }));
  expect(await screen.findByRole('heading', { name: 'Quarta-feira, 25 de novembro' })).toBeTruthy();
});

it('pede confirmação antes de excluir um agendamento', async () => {
  open();
  const confirm = vi.mocked(useConfirm).getMockImplementation()();
  const action = await screen.findByRole('button', { name: 'Ver resumo de Rafael Costa' });
  const remove = () => {
    fireEvent.click(action);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Excluir' }));
  };
  remove();
  await waitFor(() => expect(confirm).toHaveBeenCalled());
  expect(api.delete).not.toHaveBeenCalled();
  confirm.mockResolvedValueOnce(true);
  remove();
  await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/schedules/1'));
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Rafael Costa' })).toBeNull());
});

it('distingue falha ao carregar de um dia sem compromissos e permite tentar novamente', async () => {
  api.get.mockRejectedValueOnce(new Error('offline'));
  open();
  expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível carregar a agenda.');
  expect(screen.queryByText(/Nenhuma instalação neste dia/)).toBeNull();
  fireEvent.click(day('Tentar novamente'));
  expect(await screen.findByRole('heading', { name: 'Ana Ribeiro' })).toBeTruthy();
});

it('"Ver endereço" mostra só o endereço, sem o resumo nem as ações do agendamento', async () => {
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Ver endereço de Ana Ribeiro' }));
  const dialog = screen.getByRole('dialog', { name: 'Endereço da instalação' });
  expect(within(dialog).getByText('Rua de Teste, 15')).toBeTruthy();
  expect(dialog.textContent).not.toMatch(/Situação|Instalação de papel de parede/);
  expect(within(dialog).queryByRole('button', { name: /Concluir|Excluir|Cancelar|Alterar|Voltar/ })).toBeNull();
  // Sem endereço cadastrado não há o que abrir.
  expect(screen.queryByRole('button', { name: 'Ver endereço de Rafael Costa' })).toBeNull();
});

it('sem compromisso, o dia e o próximo compromisso não viram botão', async () => {
  api.get.mockResolvedValue({ data: [] });
  open();
  await screen.findByText(/Nenhuma instalação neste dia/);
  expect(screen.queryByRole('button', { name: /Próximo compromisso|Ver resumo|Ver endereço/ })).toBeNull();
});

it('o resumo mostra rolos, metros quadrados, ambientes e valor do orçamento', async () => {
  api.get.mockResolvedValue({ data: [makeItem(8, 'Carla Dias', new Date(2026, 10, 23, 9), {
    budget_id: 12,
    budget_summary: {
      pricing_mode: 'roll', total_rolls: 5, total_area: 18.2, total_amount: 750, products: [],
      environments: [
        { name: 'Sala', width: 4, height: 2.6, area: 10.4, rolls: 4 },
        { name: 'Quarto', width: 0, height: 0, area: 0, rolls: 1 },
      ],
    },
  })] });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Ver resumo de Carla Dias' }));
  const text = screen.getByRole('dialog', { name: 'Carla Dias' }).textContent.replace(/\u00a0/g, ' ');
  expect(text).toContain('Rolos para instalar5');
  expect(text).toContain('Metros quadrados18,2 m²');
  expect(text).toContain('Sala: 4 m × 2,6 m · 10,4 m² · 4 rolos');
  expect(text).toContain('Quarto: 1 rolo');
  expect(text).toContain('Valor do orçamentoR$ 750,00');
});

it('orçamento por m² avisa que os rolos são estimativa e orçamento do catálogo lista os itens', async () => {
  api.get.mockResolvedValue({ data: [
    makeItem(8, 'Carla Dias', new Date(2026, 10, 23, 9), {
      budget_summary: { pricing_mode: 'square_meter', total_rolls: 5, total_area: 20, total_amount: 900, environments: [], products: [] },
    }),
    makeItem(9, 'Davi Lima', new Date(2026, 10, 23, 11), {
      budget_summary: { pricing_mode: 'roll', total_rolls: 0, total_area: 0, total_amount: 180, environments: [], products: [{ name: 'Papel liso', quantity: 2 }] },
    }),
  ] });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Ver resumo de Carla Dias' }));
  expect(screen.getByRole('dialog', { name: 'Carla Dias' }).textContent).toContain('Rolos para instalar5 (estimativa)');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Fechar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Ver resumo de Davi Lima' }));
  const catalog = screen.getByRole('dialog', { name: 'Davi Lima' }).textContent;
  expect(catalog).toContain('2 × Papel liso');
  expect(catalog).not.toMatch(/Rolos|Metros quadrados|Ambientes/);
});

it('pedido da plataforma mostra ambientes e medidas que o cliente informou; sem dado, nada aparece', async () => {
  api.get.mockResolvedValue({ data: [
    makeItem(8, 'Carla Dias', new Date(2026, 10, 23, 9), {
      source: 'marketplace', service_request_id: 7, budget_summary: null, rooms: ['Sala', 'Quarto'], wall_size: '4 m x 2,6 m', roll_count: '5',
    }),
    makeItem(9, 'Davi Lima', new Date(2026, 10, 23, 11)),
  ] });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Ver resumo de Carla Dias' }));
  const request = screen.getByRole('dialog', { name: 'Carla Dias' }).textContent;
  expect(request).toContain('Rolos para instalar5');
  expect(request).toContain('Medidas4 m x 2,6 m');
  expect(request).toContain('Sala, Quarto');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Fechar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Ver resumo de Davi Lima' }));
  expect(screen.getByRole('dialog', { name: 'Davi Lima' }).textContent).not.toMatch(/Rolos|Medidas|Ambientes|Valor/);
});
