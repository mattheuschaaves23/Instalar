// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import api from '../../services/api';
import ClientLanding from './ClientLanding';
import legalDocuments from '../../../../shared/legalDocuments.json';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));

HTMLDialogElement.prototype.showModal ??= function showModal() { this.open = true; };
HTMLDialogElement.prototype.close ??= function close() {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};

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

  it('abre cada Reel na própria página e remove o player ao fechar o vídeo', () => {
    const { container } = abrir();
    const galeria = within(container.querySelector('#instalacoes'));
    const videos = galeria.getAllByRole('button', { name: /^Assistir:/ });
    expect(galeria.queryByRole('link')).toBeNull();
    expect(document.querySelector('iframe')).toBeNull();
    expect(new Set(videos.map((video) => video.querySelector('img').src)).size).toBe(videos.length);
    for (const video of videos) {
      expect(video.getAttribute('aria-haspopup')).toBe('dialog');
      const capa = video.querySelector('img');
      const [, id] = capa.getAttribute('src').match(/^\/landing\/reels\/([\w-]+)\.webp$/);
      expect(capa.getAttribute('loading')).toBe('lazy');
      fireEvent.click(video);
      const dialog = screen.getByRole('dialog');
      const player = dialog.querySelector('iframe');
      expect(player.src).toBe(`https://www.instagram.com/reel/${id}/embed/`);
      const permissoes = player.getAttribute('sandbox');
      expect(permissoes.split(/\s+/)).toEqual(expect.arrayContaining(['allow-scripts', 'allow-same-origin']));
      expect(permissoes).not.toMatch(/allow-popups|allow-top-navigation/);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar vídeo' }));
      expect(document.querySelector('dialog, iframe')).toBeNull();
    }
  });

  it('mantém a navegação circular pelo teclado mesmo com movimento reduzido', () => {
    document.documentElement.dataset.siteMotion = 'reduced';
    abrir();
    const videos = screen.getAllByRole('button', { name: /^Assistir:/ });
    const primeiro = videos[0];
    const ultimo = videos.at(-1);
    const atalhos = primeiro.getAttribute('aria-keyshortcuts').split(/\s+/);
    expect(atalhos).toEqual(expect.arrayContaining(['ArrowLeft', 'ArrowRight']));
    expect(videos.filter((video) => video.tabIndex === 0)).toEqual([primeiro]);
    fireEvent.keyDown(primeiro, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(ultimo);
    expect(ultimo.tabIndex).toBe(0);
    fireEvent.keyDown(ultimo, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(primeiro);
    expect(primeiro.tabIndex).toBe(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('permite pausar e retomar o carrossel de instalações sem exibir botões de seta', () => {
    abrir();
    expect(screen.queryAllByRole('button', { name: /Vídeo anterior|Próximo vídeo/i })).toHaveLength(0);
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
      expect(screen.getAllByRole('button', { name: /^Assistir:/ }).length).toBeGreaterThan(1);
      expect(rAF).not.toHaveBeenCalled();
    } finally {
      rAF.mockRestore();
    }
  });
});
