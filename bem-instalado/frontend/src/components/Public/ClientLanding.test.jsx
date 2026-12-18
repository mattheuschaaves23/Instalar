// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

beforeEach(() => {
  api.get.mockResolvedValue({ data: { stores: [] } });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  delete document.documentElement.dataset.siteTheme;
  delete document.documentElement.dataset.siteMotion;
});

describe('landing preta e dourada', () => {
  it('mostra a foto panorâmica, a vitrine de lojas e o passo a passo', async () => {
    abrir();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Encontre instaladores.*papel de parede.*sua região/);
    expect(screen.getByRole('img', { name: /instalador finalizando/i }).getAttribute('src'))
      .toBe('/landing/hero-home-panoramico-v2.jpg');
    expect(screen.getByRole('heading', { level: 2, name: /espaço para lojas/i })).toBeTruthy();
    expect(screen.queryByText('Sua loja aqui')).toBeNull();
    expect(screen.getByRole('heading', { name: /do pedido.*à parede/i })).toBeTruthy();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/public/recommended-stores'));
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

  it('usa a logo de fundo escuro mesmo quando o painel está no modo claro', async () => {
    document.documentElement.dataset.siteTheme = 'light';
    abrir();
    const logos = screen.getAllByRole('img', { name: 'Logo InstalarPro' });
    expect(logos).toHaveLength(2);
    expect(logos.every((logo) => logo.dataset.brandSurface === 'dark')).toBe(true);
    expect(document.querySelector('meta[name="description"]').content).not.toMatch(/verificados|certificados/i);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
  });

  it('carrega lojas ativas reais e oculta as cópias do carrossel da navegação por teclado', async () => {
    api.get.mockResolvedValue({ data: { stores: [
      { id: 1, name: 'Casa do Papel', link_url: 'https://example.com/loja', is_active: true },
      { id: 2, name: 'Loja desativada', is_active: false },
    ] } });
    const { container } = abrir();
    const region = await screen.findByRole('region', { name: /carrossel/i });
    const links = await within(region).findAllByRole('link', { name: /casa do papel/i });
    expect(links.every((link) => link.getAttribute('href') === 'https://example.com/loja')).toBe(true);
    expect(region.textContent).not.toContain('Loja desativada');
    expect(container.querySelector('.lp6-store-group[aria-hidden="true"] a').tabIndex).toBe(-1);
  });

  it('mantém a página funcional quando a vitrine está indisponível', async () => {
    api.get.mockRejectedValue(new Error('Sem conexão'));
    abrir();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.getByRole('link', { name: /encontrar instaladores/i })).toBeTruthy();
    expect(screen.queryByRole('region', { name: /carrossel/i })).toBeNull();
    expect(screen.getByRole('link', { name: /anunciar minha loja/i })).toBeTruthy();
  });

  it('não força animação quando a pessoa reduziu o movimento', async () => {
    document.documentElement.dataset.siteMotion = 'reduced';
    const rAF = vi.spyOn(window, 'requestAnimationFrame');
    try {
      const { container } = abrir();
      await waitFor(() => expect(api.get).toHaveBeenCalled());
      expect(document.documentElement.dataset.siteMotion).toBe('reduced');
      expect(container.querySelectorAll('[data-reveal]:not(.is-visible)')).toHaveLength(0);
      expect(rAF).not.toHaveBeenCalled();
    } finally {
      rAF.mockRestore();
    }
  });
});
