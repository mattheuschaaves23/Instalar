// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import api from '../../services/api';
import ClientLanding from './ClientLanding';
import legalDocuments from '../../../../shared/legalDocuments.json';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));

function abrir() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<ClientLanding />} path="/" />
        <Route element={<h1>Pedido do cliente</h1>} path="/cliente" />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  delete document.documentElement.dataset.siteTheme;
  delete document.documentElement.dataset.siteMotion;
});

describe('landing preta e dourada', () => {
  it('mostra a foto panorâmica e o passo a passo', () => {
    abrir();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Encontre instaladores.*papel de parede.*sua região/);
    expect(screen.getByRole('img', { name: /instalador finalizando/i }).getAttribute('src'))
      .toBe('/landing/hero-home-panoramico-v2.jpg');
    expect(screen.getByRole('heading', { name: /do pedido.*à parede/i })).toBeTruthy();
  });

  it('mantém o pedido e o login de cliente e instalador nos seus destinos atuais', async () => {
    abrir();
    expect(screen.getByRole('link', { name: 'Sou instalador' }).getAttribute('href')).toBe('/instalador/entrar');
    expect(screen.getByRole('link', { name: 'Entrar' }).getAttribute('href')).toBe('/cliente/entrar');
    expect(screen.getByRole('link', { name: 'Privacidade' }).getAttribute('href')).toBe('/privacidade');
    expect(screen.getByRole('link', { name: 'Termos' }).getAttribute('href')).toBe('/termos');
    expect(screen.getByRole('link', { name: 'Excluir conta' }).getAttribute('href')).toBe('/excluir-conta');
    expect(screen.getByText(`Grupo Bem Instalado · CNPJ ${legalDocuments.controller.cnpj}`).closest('footer')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: /encontrar instaladores/i }));
    expect(await screen.findByRole('heading', { name: 'Pedido do cliente' })).toBeTruthy();
  });

  it('usa a logo de fundo escuro mesmo quando o painel está no modo claro', () => {
    document.documentElement.dataset.siteTheme = 'light';
    abrir();
    const logos = screen.getAllByRole('img', { name: 'Logo InstalarPro' });
    expect(logos).toHaveLength(2);
    expect(logos.every((logo) => logo.dataset.brandSurface === 'dark')).toBe(true);
    expect(document.querySelector('meta[name="description"]').content).not.toMatch(/verificados|certificados/i);
  });

  it('não exibe nem consulta as lojas recomendadas na página inicial', () => {
    const { container } = abrir();
    expect(container.querySelector('#lojas, a[href="#lojas"]')).toBeNull();
    expect(screen.queryByRole('link', { name: /anunciar minha loja/i })).toBeNull();
    expect(container.textContent).not.toMatch(/\blojas?\b/i);
    expect(api.get).not.toHaveBeenCalled();
  });

  it('liga cada capa local ao Reel correspondente da Bem Instalado em uma nova aba', () => {
    const { container } = abrir();
    const galeria = within(container.querySelector('#instalacoes'));
    const links = galeria.getAllByRole('link', { name: /^Assistir/i });
    expect(galeria.getAllByRole('link')).toHaveLength(links.length);
    expect(galeria.queryByText(/@beminstaladohd/i)).toBeNull();
    expect(new Set(links.map((link) => link.href)).size).toBeGreaterThan(1);
    for (const link of links) {
      const reel = link.href.match(/^https:\/\/www\.instagram\.com\/beminstaladohd\/reel\/([\w-]+)\/$/);
      expect(reel).toBeTruthy();
      expect(link.target).toBe('_blank');
      expect([...link.relList]).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
      const capa = link.querySelector('img');
      expect(capa.getAttribute('src')).toBe(`/landing/reels/${reel[1]}.webp`);
      expect(capa.getAttribute('loading')).toBe('lazy');
    }
  });

  it('permite pausar e retomar o carrossel de instalações', () => {
    abrir();
    fireEvent.click(screen.getByRole('button', { name: 'Pausar carrossel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reproduzir carrossel' }));
    expect(screen.getByRole('button', { name: 'Pausar carrossel' })).toBeTruthy();
  });

  it('mantém os dois atalhos para a seção Como funciona', () => {
    const { container } = abrir();
    expect(container.querySelector('#como-funciona')).toBeTruthy();
    const links = screen.getAllByRole('link', { name: /como funciona/i });
    expect(links).toHaveLength(2);
    expect(links.every((link) => link.getAttribute('href') === '#como-funciona')).toBe(true);
  });

  it('não força animação quando a pessoa reduziu o movimento', () => {
    document.documentElement.dataset.siteMotion = 'reduced';
    const rAF = vi.spyOn(window, 'requestAnimationFrame');
    try {
      const { container } = abrir();
      expect(document.documentElement.dataset.siteMotion).toBe('reduced');
      expect(container.querySelectorAll('[data-reveal]:not(.is-visible)')).toHaveLength(0);
      expect(screen.queryByRole('button', { name: /^(Pausar|Reproduzir) carrossel$/i })).toBeNull();
      expect(screen.getAllByRole('link', { name: /^Assistir/i }).length).toBeGreaterThan(1);
      expect(rAF).not.toHaveBeenCalled();
    } finally {
      rAF.mockRestore();
    }
  });
});
