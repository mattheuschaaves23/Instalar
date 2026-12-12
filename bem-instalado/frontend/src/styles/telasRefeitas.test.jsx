// @vitest-environment jsdom
// Telas refeitas em 07/12/2026 (Avaliacoes, Assinatura, Orcamentos, Inicio): o que nao pode voltar.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import api from '../services/api';
import { useSubscription } from '../contexts/SubscriptionContext';
import ReviewsDashboard from '../components/Reviews/ReviewsDashboard';
import Subscription from '../components/Subscription/Subscription';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('../contexts/SubscriptionContext', () => ({ useSubscription: vi.fn() }));
vi.mock('../contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn() }));
vi.mock('../components/Moderation/Moderation', () => ({ ModerationActions: () => <button type="button">Denunciar</button> }));

const SRC = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.resolve(SRC, file), 'utf8');
const semComentarios = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const painel = {
  summary: { average_rating: 4.8, review_count: 2, last_review_at: '2026-12-03T12:00:00Z', current_month_count: 2, monthly_delta: 100, recent_3_count: 1, comment_rate: 50, commented_count: 1 },
  rating_distribution: [5, 4, 3, 2, 1].map((rating) => ({ rating, review_count: rating === 5 ? 2 : 0, percentage: rating === 5 ? 100 : 0 })),
  monthly_series: [{ month: '2026-11', review_count: 0 }, { month: '2026-12', review_count: 2 }],
  profile: { id: 9 },
  reviews: [
    { id: 1, reviewer_name: 'Juliana M.', reviewer_region: 'Florianópolis/SC', rating: 5, comment: 'Serviço impecável.', created_at: '2026-12-03T12:00:00Z' },
    { id: 2, reviewer_name: 'Ricardo P.', reviewer_region: '', rating: 4, comment: '', created_at: '2026-12-02T12:00:00Z' },
  ],
};
const plano = (isPro) => vi.mocked(useSubscription).mockReturnValue({
  isPro,
  subscription: { pricing: { amount: 49.9, period: 'mês' }, access_mode: isPro ? 'pro' : 'free' },
  planAccess: {
    usage: { monthly_interests: 0, clients: 4, monthly_budgets: 1, portfolio_photos: 4, availability_slots: 0 },
    limits: { monthly_interests: 5, clients: 15, monthly_budgets: 5, portfolio_photos: 3, availability_slots: 3 },
  },
  refreshSubscription: vi.fn().mockResolvedValue(undefined),
});
const abrir = (tela) => render(<MemoryRouter>{tela}</MemoryRouter>);

beforeEach(() => {
  vi.resetAllMocks();
  plano(false);
});
afterEach(cleanup);

describe('base das telas refeitas (styles/telas.css)', () => {
  const css = semComentarios(read('styles/telas.css'));

  it('entra depois do redesenho.css', () => {
    const entry = read('index.jsx');
    expect(entry.indexOf("import './styles/telas.css'")).toBeGreaterThan(entry.indexOf("import './styles/redesenho.css'"));
  });

  it('o invólucro da tela não pinta fundo próprio (era o retângulo cinza atrás da Assinatura e das Avaliações)', () => {
    const regra = css.match(/:is\(([^)]*\.subscription-v3[^)]*)\)\s*\{([^}]*)\}/);
    expect(regra).toBeTruthy();
    for (const classe of ['.page-shell', '.reviews-dashboard-shell', '.subscription-v3', '.settings-page', '.tl-pagina']) expect(regra[1]).toContain(classe);
    expect(regra[2]).toMatch(/background: transparent !important/);
  });

  it('as telas novas ficam fora das regras antigas que forçam a cor do texto nos dois temas', () => {
    const base = read('index.css');
    expect(base).toMatch(/:not\(:where\(\.settings-v2 \*, \.dashboard-overview \*, \.tl-pagina \*\)\) \{\s*color: var\(--text\) !important/);
    expect(base).toMatch(/:not\(:where\(\.dashboard-overview \*, \.tl-pagina \*\)\) \{\s*color: #f5f5f5 !important/);
  });

  it('botões com 44 px de toque e só tokens de cor do redesenho', () => {
    expect(css).toMatch(/\.tl-botao \{[^}]*min-height: 44px/);
    for (const arquivo of ['styles/telas.css', 'components/Reviews/Reviews.css', 'components/Subscription/Planos.css', 'components/Budgets/Lista.css', 'components/Dashboard/Inicio.css']) {
      // QA 10/12/2026: mask-image (esmaecido na fila de abas que rola) nao e degrade visual.
      const folha = semComentarios(read(arquivo)).replace(/(?:-webkit-)?mask-image:[^;]*;/g, '');
      expect(folha, arquivo).not.toMatch(/gradient\(/);
      expect(folha, arquivo).not.toMatch(/font-size:\s*(\d|1[01])px/);
    }
  });

  it.each([
    ['components/Reviews/ReviewsDashboard.jsx'],
    ['components/Subscription/Subscription.jsx'],
    ['components/Budgets/Budgets.jsx'],
    ['components/Dashboard/Dashboard.jsx'],
  ])('%s usa a página base', (arquivo) => {
    expect(read(arquivo)).toMatch(/className="tl-pagina [a-z]+-pagina"/);
  });

  it('no celular a barra inferior dá a cada item a largura do próprio nome ("Oportunidades" encostava em "Agenda" de 320 a 414 px)', () => {
    expect(css).toMatch(/@media \(max-width: 1023px\) \{\s*html:root body \.dashboard-reference-layout\.aqua-panel-theme \.ref-panel-bottom-nav,\s*html:root body \.dashboard-reference-layout \.ref-panel-bottom-nav \{[^}]*grid-template-columns: repeat\(5, auto\) !important;[^}]*justify-content: space-between/);
    expect(css).not.toMatch(/@media \(max-width: 359px\)/);
    expect(css).toMatch(/\.ref-panel-bottom-nav \.ref-panel-bottom-tab \{\s*min-width: 48px/);
  });

  it('o estado vazio do painel usa o cinza de texto do redesenho (o antigo reprovava no contraste no Suporte)', () => {
    expect(css).toMatch(/\.dashboard-reference-layout \.empty-state \{\s*color: var\(--rd-muted\)/);
  });

  it('o resumo por mês não corta texto com reticências', () => {
    const lista = semComentarios(read('components/Budgets/Lista.css'));
    expect(lista.match(/\.ol-mes-detalhe \{[^}]*\}/)[0]).not.toMatch(/ellipsis|nowrap/);
  });

  it('o Início não se chama mais "Dashboard" na tela', () => {
    expect(read('components/Dashboard/Dashboard.jsx')).not.toMatch(/>Dashboard</);
  });
});

describe('teclado aberto no celular', () => {
  it('a barra inferior sai da frente quando a janela fica baixa (o campo em foco ficava atrás dela)', () => {
    const css = semComentarios(read('styles/telas.css'));
    const regra = css.match(/@media \(max-height: 520px\) and \(max-width: 1023px\)\s*\{[^}]*\.ref-panel-bottom-nav\s*\{([^}]*)\}/);
    expect(regra).toBeTruthy();
    expect(regra[1]).toContain('display: none');
  });

  it('o campo de escrever do suporte é fixo na janela no celular, acima da barra inferior', () => {
    const css = semComentarios(read('components/Support/Suporte.css'));
    const regra = css.match(/@media \(max-width: 1023px\)\s*\{[^}]*\.sp-escrever\s*\{([^}]*)\}/);
    expect(regra).toBeTruthy();
    expect(regra[1]).toContain('position: fixed');
    expect(regra[1]).toMatch(/bottom: calc\(80px/);
  });
});

describe('Avaliações', () => {
  it('falha ao carregar mostra o erro na tela com "Tentar novamente" (antes era só um aviso que sumia e a tela ficava zerada)', async () => {
    api.get.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ data: painel });
    abrir(<ReviewsDashboard />);
    const alerta = await screen.findByRole('alert');
    expect(alerta.textContent).toContain('Não foi possível carregar as avaliações.');
    expect(screen.queryByText('Nota indisponível')).toBeNull();
    fireEvent.click(within(alerta).getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Juliana M.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('enquanto carrega mostra o esqueleto da própria tela, com o título no lugar', () => {
    api.get.mockReturnValue(new Promise(() => {}));
    const { container } = abrir(<ReviewsDashboard />);
    expect(screen.getByRole('heading', { level: 1, name: 'Avaliações' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Carregando avaliações');
    expect(container.querySelectorAll('.tl-osso').length).toBeGreaterThan(3);
  });

  it('sem nenhuma avaliação mostra o estado vazio desenhado, sem filtro', async () => {
    api.get.mockResolvedValue({ data: { ...painel, summary: { review_count: 0 }, reviews: [] } });
    plano(true);
    abrir(<ReviewsDashboard />);
    expect(await screen.findByText('Você ainda não recebeu avaliações')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Filtrar/ })).toBeNull();
  });

  it('um cartão por avaliação: nome, estrelas e comentário; sem iniciais, nota repetida nem ação solta', async () => {
    api.get.mockResolvedValue({ data: painel });
    const { container } = abrir(<ReviewsDashboard />);
    await screen.findByText('Juliana M.');
    const itens = container.querySelectorAll('.av-lista > li');
    expect(itens).toHaveLength(2);
    expect(within(itens[0]).getByRole('img', { name: '5,0 de 5 estrelas' })).toBeTruthy();
    expect(itens[0].textContent).not.toContain('5/5');
    expect(itens[1].textContent).toContain('Avaliação enviada sem comentário adicional.');
    expect(itens[1].textContent).toContain('Região não informada');
    expect(within(itens[0]).queryByRole('button', { name: 'Denunciar' })).toBeNull();
  });

  it('denunciar fica atrás de "Mais ações" no canto do cartão e fecha com Escape, devolvendo o foco', async () => {
    api.get.mockResolvedValue({ data: painel });
    abrir(<ReviewsDashboard />);
    await screen.findByText('Juliana M.');
    const mais = screen.getByRole('button', { name: 'Mais ações da avaliação de Juliana M.' });
    expect(mais.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(mais);
    expect(mais.getAttribute('aria-expanded')).toBe('true');
    expect(within(mais.parentElement).getByRole('button', { name: 'Denunciar' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(mais.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(mais);
  });

  it('no Grátis não mostra a distribuição de notas nem o filtro (continuam recurso do Pro)', async () => {
    api.get.mockResolvedValue({ data: painel });
    abrir(<ReviewsDashboard />);
    await screen.findByText('Juliana M.');
    expect(screen.queryByLabelText('Notas recebidas')).toBeNull();
    expect(screen.queryByRole('button', { name: /Filtrar/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Ver plano Pro' }).getAttribute('href')).toBe('/subscription');
  });

  it('no Pro mostra as barras por nota e o filtro recolhido em um botão', async () => {
    api.get.mockResolvedValue({ data: painel });
    plano(true);
    abrir(<ReviewsDashboard />);
    await screen.findByText('Juliana M.');
    expect(screen.getByLabelText('Notas recebidas').querySelectorAll('.av-barra')).toHaveLength(5);
    const filtrar = screen.getByRole('button', { name: 'Filtrar' });
    expect(filtrar.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('group', { name: 'Filtrar por nota' })).toBeNull();
    fireEvent.click(filtrar);
    fireEvent.click(within(screen.getByRole('group', { name: 'Filtrar por nota' })).getByRole('button', { name: '4 estrelas' }));
    expect(screen.queryByText('Juliana M.')).toBeNull();
    expect(screen.getByText('Ricardo P.')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Filtrar por nota' })).getByRole('button', { name: '1 estrela' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ver todas' }));
    expect(screen.getByText('Juliana M.')).toBeTruthy();
  });
});

describe('Assinatura', () => {
  beforeEach(() => {
    api.get.mockResolvedValue({ data: { pricing: { amount: 49.9, period: 'mês' }, access_mode: 'free' } });
  });

  it('sem enfeite atrás do conteúdo: nada de órbita, brilho ou camada decorativa', async () => {
    const { container } = abrir(<Subscription />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/subscriptions'));
    expect(container.querySelector('[class*="orbit"], [class*="shine"], .subscription-v3-hero')).toBeNull();
    expect(container.querySelector('.page-shell')).toBeNull();
    expect(container.querySelectorAll('i[aria-hidden="true"]')).toHaveLength(0);
  });

  it('dois planos lado a lado no código: um único botão dourado, e o preço em destaque', async () => {
    const { container } = abrir(<Subscription />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/subscriptions'));
    const planos = within(screen.getByRole('region', { name: 'Comparação de planos' }));
    expect(planos.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Pro', 'Grátis']);
    expect(container.querySelectorAll('.tl-botao--primario')).toHaveLength(1);
    expect(planos.getByRole('button', { name: 'Ativar o Pro' })).toBeTruthy();
    expect(planos.getByText('Plano atual')).toBeTruthy();
    expect(container.querySelectorAll('.pl-preco strong')).toHaveLength(2);
  });

  it('o uso do plano avisa em texto quando o limite foi atingido (não só pela cor da barra)', async () => {
    abrir(<Subscription />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/subscriptions'));
    const uso = within(screen.getByRole('region', { name: 'Seu uso no plano Grátis' }));
    const linhas = uso.getAllByRole('listitem');
    expect(linhas).toHaveLength(5);
    const fotos = linhas.find((li) => li.textContent.includes('Fotos no portfólio'));
    expect(fotos.textContent).toContain('Acima do limite do plano');
    expect(fotos.textContent).toContain('não dá para adicionar');
    expect(linhas.find((li) => li.textContent.includes('Clientes ativos')).textContent).not.toContain('Limite');
  });

  it('no Pro, "Cancelar assinatura" fica visível no próprio cartão do plano', async () => {
    plano(true);
    api.get.mockResolvedValue({ data: { pricing: { amount: 49.9, period: 'mês' }, access_mode: 'pro' } });
    abrir(<Subscription />);
    expect(await screen.findByRole('button', { name: 'Cancelar assinatura' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ativar o Pro' })).toBeNull();
    expect(screen.getByText('Seu Pro está ativo')).toBeTruthy();
  });
});
