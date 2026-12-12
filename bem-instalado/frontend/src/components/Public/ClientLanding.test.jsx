// @vitest-environment jsdom
// Pagina inicial refeita na rodada 5 (07/12/2026) e ampliada no lote "pagina inicial" (10/12/2026):
// categorias, duas abas do como funciona, faixa de confianca, cidades, perguntas frequentes e rodape em colunas.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import api from '../../services/api';
import ClientLanding, {
  AMBIENTES, PERGUNTAS, TIPOS_DE_PAPEL, atalhoDaConta, cidadesAtendidas, destinoDaCategoria, destinoDoPedido, escolherAvaliacoes, montarConfianca, montarResumo,
} from './ClientLanding';
import { requestFromQuery } from './Home';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('./PageMetadata', () => ({ default: () => null }));
const conta = vi.hoisted(() => ({ user: null }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: conta.user }) }));

const ler = (caminho) => readFileSync(resolve(process.cwd(), 'src', caminho), 'utf8');
const avaliacao = (id, installer_id, comment, rating = 5) => ({ id, installer_id, comment, rating, reviewer_name: `Cliente ${id}`, reviewer_region: 'Palhoça/SC', installer_name: `Instalador ${installer_id}` });
const instalador = (id, display_name, city, state = 'SC', extra = {}) => ({ id, display_name, city, state, ...extra });

function responder({ lojas = [], instaladores = [], avaliacoes = [], stats = {} } = {}) {
  api.get.mockImplementation((rota) => Promise.resolve({
    data: rota === '/public/recommended-stores' ? { stores: lojas } : { installers: instaladores, reviews: avaliacoes, stats },
  }));
}

function Destino() {
  const local = useLocation();
  return <p>destino: {local.pathname}{local.search}</p>;
}

const abrir = () => render(
  <MemoryRouter initialEntries={['/']}>
    <Routes><Route element={<ClientLanding />} path="/" /><Route element={<Destino />} path="/cliente" /></Routes>
  </MemoryRouter>,
);

beforeEach(() => responder());
afterEach(() => { cleanup(); vi.clearAllMocks(); conta.user = null; });

describe('página inicial', () => {
  it('usa a logo de fundo escuro no topo e no rodapé independentemente do tema do painel', () => {
    const anterior = document.documentElement.getAttribute('data-site-theme');
    document.documentElement.setAttribute('data-site-theme', 'light');
    try {
      render(<MemoryRouter><ClientLanding /></MemoryRouter>);
      const logos = screen.getAllByRole('img', { name: 'Logo InstalarPro' });
      expect(logos).toHaveLength(2);
      expect(logos.every((logo) => logo.dataset.brandSurface === 'dark')).toBe(true);
    } finally {
      if (anterior === null) document.documentElement.removeAttribute('data-site-theme');
      else document.documentElement.setAttribute('data-site-theme', anterior);
    }
  });
  it('explica que o telefone só é compartilhado antes da escolha se o cliente autorizar', () => {
    const faq = PERGUNTAS.find(({ pergunta }) => pergunta === 'Quem vê meu contato?');
    expect(faq?.resposta).toMatch(/se você autorizar.*instaladores interessados/i);
    const { container } = abrir();
    expect(container.textContent).not.toMatch(/seu contato só vai para quem você escolher|o contato só vai para o instalador que você escolher/i);
  });

  it('a ação principal está no primeiro bloco e leva o local digitado para o pedido', async () => {
    abrir();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Instalador de papel de parede/);
    fireEvent.change(screen.getByLabelText('Onde será a instalação?'), { target: { value: ' 88036-000 ' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Pedir instalador' })[0]);
    expect(await screen.findByText('destino: /cliente?onde=88036-000')).toBeTruthy();
  });

  it('sem local digitado, vai para o pedido do mesmo jeito', () => {
    expect(destinoDoPedido('')).toBe('/cliente');
    expect(destinoDoPedido('São José')).toBe('/cliente?onde=S%C3%A3o%20Jos%C3%A9');
  });

  it('a área do cliente lê o local que veio da página inicial', () => {
    expect(ler('components/Public/Home.jsx')).toMatch(/useState\(\(\) => new URLSearchParams\(location\.search\)\.get\('onde'\)/);
  });

  it('não promete certificado conferido para todo perfil: o selo é só de quem tem', async () => {
    responder({ instaladores: [instalador(8, 'Sem Selo', 'Palhoça', 'SC', { certificate_verified: false })] });
    abrir();
    expect(await screen.findByRole('heading', { name: 'Quem atende pela InstalarPro' })).toBeTruthy();
    expect(screen.queryByText(/com certificado conferido/i)).toBeNull();
    expect(screen.queryByText('Certificado')).toBeNull();
  });

  it('sem lojas, sem avaliações e sem instaladores, não mostra cartão de enchimento nem depoimento inventado', async () => {
    const { container } = abrir();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/public/recommended-stores'));
    expect(screen.queryByText(/Sua loja aqui|Vitrine InstalarPro|Seleção InstalarPro/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Lojas parceiras' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'O que dizem os clientes' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Quem atende pela InstalarPro' })).toBeNull();
    expect(screen.queryByLabelText('Instalador em destaque')).toBeNull();
    expect(container.querySelectorAll('blockquote')).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'Como funciona' })).toBeTruthy();
    const criar = screen.getAllByRole('link', { name: 'Criar conta de instalador' });
    expect(criar.length).toBeGreaterThan(0);
    criar.forEach((link) => expect(link.getAttribute('href')).toBe('/instalador/cadastro'));
  });

  it('com conteúdo real, mostra lojas, avaliações, instaladores e o cartão sobre a foto', async () => {
    responder({
      lojas: [{ id: 1, name: 'Casa do Papel', description: 'Papéis importados.', link_url: 'https://exemplo.test' }, { id: 2, name: 'Inativa', is_active: false }],
      instaladores: [instalador(7, 'Costa Wall Design', 'Palhoça', 'SC', { average_rating: 4.75, review_count: 4, certificate_verified: true })],
      avaliacoes: [avaliacao(1, 7, 'Chegou no horário.')],
      stats: { installers: 12, cities: 6, reviews: 16, average_rating: 4.69 },
    });
    abrir();
    expect(await screen.findByRole('heading', { name: 'Lojas parceiras' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Casa do Papel/ }).getAttribute('href')).toBe('https://exemplo.test');
    expect(screen.queryByText('Inativa')).toBeNull();
    expect(screen.getByText('Chegou no horário.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Costa Wall Design' })).toBeTruthy();
    expect(screen.getAllByText(/em 16 avaliações/).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Instalador em destaque').textContent).toMatch(/Costa Wall Design/);
  });

  it('o cliente não escolhe instalador antes de publicar: os instaladores da vitrine não são links', async () => {
    responder({ instaladores: [instalador(7, 'Costa Wall Design', 'Palhoça')] });
    abrir();
    const nome = await screen.findByRole('heading', { name: 'Costa Wall Design' });
    expect(nome.closest('a')).toBeNull();
  });

  it('avaliações: só boas e com texto, sem repetir frase, de instaladores diferentes primeiro', () => {
    const escolhidas = escolherAvaliacoes([
      avaliacao(1, 1, 'Chegou no horário.'), avaliacao(2, 1, 'Ótimo acabamento.'), avaliacao(3, 2, 'Chegou no horário.'),
      avaliacao(4, 2, 'Recomendo.'), avaliacao(5, 3, 'Ruim.', 2), avaliacao(6, 3, '   '),
    ]);
    expect(escolhidas.map((item) => item.id)).toEqual([1, 4, 2]);
  });

  it('número pequeno não vira prova', () => {
    expect(montarResumo({ reviews: 3, cities: 2, average_rating: 5 }, 4)).toBeNull();
    expect(montarResumo({ reviews: 16, cities: 4, average_rating: 4.69 }, 4)).toEqual({ avaliacoes: 16, media: 4.69, instaladores: 0, cidades: 0 });
  });

  it('um sistema só: sem degradê, sem carrossel e sem letra serifada; tamanhos da escala', () => {
    const css = ler('components/Public/ClientLanding.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/gradient|(?<!sans-)serif|lp6-|translate3d|@keyframes/);
    const tamanhos = [...new Set([...css.matchAll(/font-size: (\d+)px/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
    expect(tamanhos).toEqual([13, 15, 16, 17, 24, 32, 44]);
    expect(css).toMatch(/\.vt-botao \{[^}]*min-height: 48px/);
  });
});

describe('página inicial: lote de 10/12/2026', () => {
  it('as categorias levam ao pedido já com o ambiente ou o tipo de papel marcado', async () => {
    abrir();
    expect(AMBIENTES.map((item) => item.nome)).toEqual(['Sala', 'Quarto', 'Cozinha', 'Banheiro', 'Corredor', 'Comercial', 'Outro ambiente']);
    expect(TIPOS_DE_PAPEL.map((item) => item.valor)).toEqual(['vinyl', 'textured', 'adhesive', 'all']);
    screen.getAllByRole('link', { name: 'Sala' }).forEach((link) => expect(link.getAttribute('href')).toBe('/cliente?ambiente=Sala'));
    expect(screen.getByRole('link', { name: 'Outro ambiente' }).getAttribute('href')).toBe('/cliente?ambiente=Outro+ambiente');
    expect(screen.getByRole('link', { name: 'Vinílico' }).getAttribute('href')).toBe('/cliente?papel=vinyl');
    expect(screen.getByRole('link', { name: 'Papel vinílico' }).getAttribute('href')).toBe('/cliente?papel=vinyl');
    expect(destinoDaCategoria()).toBe('/cliente');
  });

  it('o pedido lê o ambiente e o tipo de papel da página inicial e ignora valor que não existe', () => {
    expect(requestFromQuery('?ambiente=sala&papel=vinyl')).toMatchObject({ rooms: ['Sala'], room: 'Sala', service: 'vinyl' });
    expect(requestFromQuery('?ambiente=Outro+ambiente')).toMatchObject({ rooms: ['Outro ambiente'], service: '' });
    expect(requestFromQuery('?ambiente=Garagem&papel=ouro')).toMatchObject({ rooms: [], room: '', service: '' });
    expect(requestFromQuery('')).toMatchObject({ rooms: [], service: '', placeType: '' });
  });

  it('como funciona tem os dois lados: a aba do instalador troca os passos e a ação', () => {
    abrir();
    expect(screen.getByRole('tab', { name: 'Para quem contrata' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Conte o que precisa' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Para o instalador' }));
    expect(screen.getByRole('tab', { name: 'Para o instalador' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Crie seu perfil' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Conte o que precisa' })).toBeNull();
    const painel = screen.getByRole('tabpanel');
    expect(painel.querySelectorAll('li')).toHaveLength(3);
  });

  it('faixa de confiança sempre com quatro itens: números reais primeiro, depois fatos do produto', () => {
    expect(montarConfianca(null).map((item) => item.valor)).toEqual(['Só papel de parede', 'Pedido grátis', 'Você escolhe', 'Orçamento pelo painel']);
    const comNumeros = montarConfianca({ avaliacoes: 16, media: 4.69, instaladores: 12, cidades: 0 });
    expect(comNumeros).toHaveLength(4);
    expect(comNumeros[0]).toMatchObject({ valor: '4,7', icone: 'estrela', texto: 'de 5 em 16 avaliações' });
    expect(comNumeros[1].valor).toBe('12');
    expect(comNumeros[2].valor).toBe('Só papel de parede');
  });

  it('cidades só como lista, com três ou mais, sem repetir e levando ao pedido com a cidade', async () => {
    expect(cidadesAtendidas([instalador(1, 'A', 'Palhoça'), instalador(2, 'B', 'palhoça'), instalador(3, 'C', 'Curitiba', 'PR')])).toEqual([]);
    responder({ instaladores: [instalador(1, 'A', 'Palhoça'), instalador(2, 'B', 'Curitiba', 'PR'), instalador(3, 'C', 'São José'), instalador(4, 'D', '')] });
    abrir();
    expect(await screen.findByRole('heading', { name: 'Onde já tem instalador' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Curitiba, PR' }).getAttribute('href')).toBe('/cliente?onde=Curitiba');
    expect(screen.queryByRole('link', { name: /^, / })).toBeNull();
  });

  it('perguntas frequentes em acordeão nativo, uma resposta por pergunta', () => {
    const { container } = abrir();
    const perguntas = container.querySelectorAll('details.vt-pergunta');
    expect(perguntas).toHaveLength(PERGUNTAS.length);
    expect(PERGUNTAS.length).toBeGreaterThanOrEqual(6);
    perguntas.forEach((item) => {
      expect(item.querySelector('summary').textContent).toMatch(/\?$/);
      expect(item.querySelector('p').textContent.length).toBeGreaterThan(30);
    });
  });

  it('abertura chama os dois lados e o rodapé tem as três colunas de navegação', () => {
    abrir();
    expect(screen.getByRole('link', { name: 'Veja como receber pedidos da sua região' }).getAttribute('href')).toBe('#para-instaladores');
    expect(screen.getByRole('navigation', { name: 'Para clientes' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Para instaladores' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'InstalarPro' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Excluir conta' }).getAttribute('href')).toBe('/excluir-conta');
  });

  it('quem já entrou vê o atalho da própria área, e o instalador logado não é convidado a pedir nem a criar conta', () => {
    expect(atalhoDaConta(null)).toBeNull();
    expect(atalhoDaConta({ account_type: 'client' })).toEqual({ to: '/cliente/pedidos', rotulo: 'Meus pedidos' });
    conta.user = { id: 1, name: 'Matheus', account_type: 'installer' };
    abrir();
    expect(screen.getByRole('link', { name: 'Meu painel' }).getAttribute('href')).toBe('/dashboard');
    expect(screen.queryByRole('link', { name: 'Entrar' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Sou instalador' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Criar conta de instalador' })).toBeNull();
    screen.getAllByRole('link', { name: 'Ir para o painel' }).forEach((link) => expect(link.getAttribute('href')).toBe('/dashboard'));
    expect(screen.getAllByRole('link', { name: 'Ir para o painel' })).toHaveLength(2);
    expect(screen.getByRole('navigation', { name: 'Navegação principal' }).querySelectorAll('a[href="/cliente"]')).toHaveLength(0);
  });

  it('textos nossos: sem travessão, sem emoji e sem marca das referências', () => {
    const fonte = ler('components/Public/ClientLanding.jsx').split('\n').filter((linha) => !linha.trim().startsWith('//')).join('\n');
    expect(fonte).not.toMatch(/[—–]/);
    expect(fonte).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    expect(fonte).not.toMatch(/GetNinjas|99freelas|99Freelas|Triider|Workana|Habitissimo|Parafuzo|Thumbtack|ninja/i);
  });

  it('botão do topo só em tela larga: a regra ganha de .vt-botao e o chip tem 44 px no celular', () => {
    const css = ler('components/Public/ClientLanding.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const escondido = css.search(/html:root body \.vt-pagina \.vt-so-largo \{\s*display: none;/);
    const botao = css.search(/html:root body \.vt-botao \{/);
    expect(escondido).toBeGreaterThan(botao);
    expect(css).toMatch(/@media \(min-width: 720px\) \{[\s\S]*html:root body \.vt-pagina \.vt-so-largo \{\s*display: inline-flex;/);
    expect(css).toMatch(/html:root body \.vt-chip \{[^}]*min-height: 44px/);
  });
});
