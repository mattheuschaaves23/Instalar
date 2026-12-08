// @vitest-environment jsdom
// Pagina inicial refeita na rodada 5 (07/12/2026).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import api from '../../services/api';
import ClientLanding, { destinoDoPedido, escolherAvaliacoes, montarResumo } from './ClientLanding';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('./PageMetadata', () => ({ default: () => null }));

const ler = (caminho) => readFileSync(resolve(process.cwd(), 'src', caminho), 'utf8');
const avaliacao = (id, installer_id, comment, rating = 5) => ({ id, installer_id, comment, rating, reviewer_name: `Cliente ${id}`, reviewer_region: 'Palhoça/SC', installer_name: `Instalador ${installer_id}` });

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
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('página inicial', () => {
  it('a ação principal está no primeiro bloco e leva o local digitado para o pedido', async () => {
    abrir();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Instalador de papel de parede/);
    fireEvent.change(screen.getByLabelText('Onde será a instalação?'), { target: { value: ' 88036-000 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pedir instalador' }));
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
    responder({
      instaladores: [{ id: 8, display_name: 'Sem Selo', city: 'Palhoça', state: 'SC', certificate_verified: false }],
    });
    abrir();
    expect(await screen.findByRole('heading', { name: 'Quem atende pela InstalarPro' })).toBeTruthy();
    expect(screen.queryByText(/com certificado conferido/i)).toBeNull();
    expect(screen.queryByText('Certificado')).toBeNull();
  });

  it('sem lojas, sem avaliações e sem instaladores, não mostra cartão de enchimento', async () => {
    abrir();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/public/recommended-stores'));
    expect(screen.queryByText(/Sua loja aqui|Vitrine InstalarPro|Seleção InstalarPro/)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Lojas parceiras' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'O que dizem os clientes' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Quem atende pela InstalarPro' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Como funciona' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Criar conta de instalador' }).getAttribute('href')).toBe('/instalador/cadastro');
  });

  it('com conteúdo real, mostra lojas, avaliações e instaladores', async () => {
    responder({
      lojas: [{ id: 1, name: 'Casa do Papel', description: 'Papéis importados.', link_url: 'https://exemplo.test' }, { id: 2, name: 'Inativa', is_active: false }],
      instaladores: [{ id: 7, display_name: 'Costa Wall Design', city: 'Palhoça', state: 'SC', average_rating: 4.75, review_count: 4, certificate_verified: true }],
      avaliacoes: [avaliacao(1, 7, 'Chegou no horário.')],
      stats: { installers: 12, cities: 6, reviews: 16, average_rating: 4.69 },
    });
    abrir();
    expect(await screen.findByRole('heading', { name: 'Lojas parceiras' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Casa do Papel/ }).getAttribute('href')).toBe('https://exemplo.test');
    expect(screen.queryByText('Inativa')).toBeNull();
    expect(screen.getByText('Chegou no horário.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Costa Wall Design' })).toBeTruthy();
    expect(screen.getByText('em 16 avaliações')).toBeTruthy();
  });

  it('o cliente não escolhe instalador antes de publicar: os instaladores da vitrine não são links', async () => {
    responder({ instaladores: [{ id: 7, display_name: 'Costa Wall Design', city: 'Palhoça', state: 'SC' }] });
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
