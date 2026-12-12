// @vitest-environment jsdom
// Suporte do instalador refeito em 07/12/2026 (central de ajuda): o que nao pode voltar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import api from '../../services/api';
import SupportChat from './SupportChat';
import { ASSUNTOS, PERGUNTAS, quando } from './SupportCentral';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 7, is_admin: false } }) }));
vi.mock('../../contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const conversa = { id: 3, status: 'open' };
const responder = ({ messages = [], ideas = [] } = {}) => {
  api.get.mockImplementation((url) => Promise.resolve({
    data: url === '/support/me' ? { conversation: conversa, messages } : { ideas },
  }));
  api.post.mockResolvedValue({ data: {} });
};
const abrir = (rota = '/support') => render(<MemoryRouter initialEntries={[rota]}><SupportChat /></MemoryRouter>);

beforeEach(() => { vi.resetAllMocks(); responder(); });
afterEach(cleanup);

describe('Suporte: central de ajuda', () => {
  it('a resposta do orçamento não diz que o PDF só existe depois de aprovado (a lista oferece o PDF também no pendente)', () => {
    const resposta = PERGUNTAS.find((item) => item.id === 'orcamento').resposta;
    expect(resposta).not.toMatch(/depois de aprovado/i);
    expect(resposta).toMatch(/Baixar PDF/);
  });

  it('abre com busca, assuntos, perguntas em acordeão e o contato no fim, sem o chat aberto na cara', async () => {
    const { container } = abrir();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/support/me', expect.anything()));
    expect(screen.getByRole('heading', { level: 1, name: 'Como podemos ajudar?' })).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Buscar ajuda' })).toBeTruthy();
    expect(container.querySelectorAll('.sp-assunto')).toHaveLength(ASSUNTOS.length);
    expect(container.querySelectorAll('details.tl-acordeao')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: /Ver todas as perguntas/ }));
    expect(container.querySelectorAll('details.tl-acordeao')).toHaveLength(PERGUNTAS.length);
    expect(container.querySelector('textarea')).toBeNull();
    const secoes = [...container.querySelectorAll('h2')].map((h) => h.textContent);
    expect(secoes.at(-1)).toBe('Ainda precisa de ajuda?');
    expect(container.querySelector('.page-shell, .lux-panel, .metric-card, .gold-button')).toBeNull();
  });

  it('a busca filtra as perguntas sem depender de acento e oferece o suporte quando não acha', async () => {
    const { container } = abrir();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'orcamento' } });
    const achadas = [...container.querySelectorAll('details summary')].map((s) => s.textContent);
    expect(achadas.length).toBeGreaterThan(0);
    expect(achadas).toContain('Como crio e envio um orçamento?');
    expect(achadas).not.toContain('Esqueci minha senha. Como recupero o acesso?');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'xyzxyz' } });
    expect(screen.getByText('Nada encontrado')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Falar com o suporte' })).toBeTruthy();
  });

  it('o assunto escolhido mostra só as perguntas dele', async () => {
    const { container } = abrir();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Agenda' }));
    expect(container.querySelectorAll('details.tl-acordeao')).toHaveLength(PERGUNTAS.filter((p) => p.assunto === 'agenda').length);
    fireEvent.click(screen.getByRole('button', { name: 'Ver todas' }));
    expect(container.querySelectorAll('details.tl-acordeao')).toHaveLength(5);
  });

  it('a hora da mensagem sai curta: Hoje, Ontem ou a data completa', () => {
    const agora = new Date(2026, 11, 7, 15, 0);
    expect(quando(new Date(2026, 11, 7, 13, 31), agora)).toBe('Hoje, 13:31');
    expect(quando(new Date(2026, 11, 6, 9, 5), agora)).toBe('Ontem, 09:05');
    expect(quando(new Date(2026, 11, 1, 9, 5), agora)).toContain('2026');
    expect(quando('nada', agora)).toBe('');
  });

  it('todo assunto tem pergunta e toda pergunta aponta para um assunto que existe', () => {
    const ids = ASSUNTOS.map((a) => a.id);
    for (const pergunta of PERGUNTAS) expect(ids).toContain(pergunta.assunto);
    for (const id of ids) expect(PERGUNTAS.some((p) => p.assunto === id)).toBe(true);
  });

  it('atendimento em andamento aparece no início com o estado e a última mensagem', async () => {
    responder({ messages: [
      { id: 1, body: 'Não consigo baixar o PDF.', is_from_admin: false, created_at: '2026-12-07T12:00:00Z' },
      { id: 2, body: 'Já corrigimos, tente de novo.', is_from_admin: true, created_at: '2026-12-07T13:00:00Z' },
    ] });
    abrir();
    const cartao = await screen.findByRole('button', { name: /Abrir conversa/ });
    expect(cartao.textContent).toContain('Respondida');
    expect(cartao.textContent).toContain('Já corrigimos, tente de novo.');
  });

  it('"Falar com o suporte" abre a conversa com o campo de escrever, e enviar chama a API', async () => {
    abrir();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Falar com o suporte/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'Conversa com o suporte' })).toBeTruthy();
    const campo = screen.getByLabelText('Mensagem para o suporte');
    const enviar = screen.getByRole('button', { name: 'Enviar mensagem' });
    expect(enviar.disabled).toBe(true);
    fireEvent.change(campo, { target: { value: 'Preciso de ajuda com a agenda' } });
    await waitFor(() => expect(enviar.disabled).toBe(false));
    api.post.mockResolvedValue({ data: { conversation: conversa, message: { id: 9, body: 'Preciso de ajuda com a agenda', is_from_admin: false, created_at: '2026-12-07T14:00:00Z' } } });
    fireEvent.click(enviar);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/support/messages', { body: 'Preciso de ajuda com a agenda' }));
    expect(await screen.findByText('Preciso de ajuda com a agenda')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Suporte' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Como podemos ajudar?' })).toBeTruthy();
  });

  it('erro ao carregar a conversa vira estado de erro com "Tentar novamente"', async () => {
    api.get.mockImplementation((url) => url === '/support/me'
      ? Promise.reject({ response: { data: { error: 'Falha de rede.' } } }) : Promise.resolve({ data: { ideas: [] } }));
    abrir('/support?ver=conversa');
    const alerta = await screen.findByRole('alert');
    expect(alerta.textContent).toContain('Falha de rede.');
    expect(within(alerta).getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
  });

  it('sugestões: formulário com rótulo ligado ao campo, lista com o andamento e a resposta da equipe', async () => {
    responder({ ideas: [{ id: 5, title: 'Lembrete de visita', description: 'Avisar o cliente um dia antes.', category: 'feature', status: 'planned', admin_note: 'Entra na próxima versão.', created_at: '2026-12-01T12:00:00Z' }] });
    abrir('/support?ver=ideias');
    expect(screen.getByRole('heading', { level: 1, name: 'Sugerir melhoria' })).toBeTruthy();
    expect(screen.getByLabelText('Título')).toBeTruthy();
    expect(screen.getByLabelText('Assunto')).toBeTruthy();
    expect(screen.getByLabelText('Como isso ajudaria')).toBeTruthy();
    const item = (await screen.findByText('Lembrete de visita')).closest('li');
    expect(item.textContent).toContain('Planejada');
    expect(item.textContent).toContain('Entra na próxima versão.');
  });
});
