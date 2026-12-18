// @vitest-environment jsdom
// Rodada 3, lote 2 (07/12/2026): Perfil, Aplicativo, Entrar, Cadastro, Recuperar senha e PDF.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import api from '../services/api';
import ProfileReadiness from '../components/Profile/ProfileReadiness';
import AppDownload from '../components/AppDownload/AppDownload';

vi.mock('../services/api', () => ({ default: { get: vi.fn() } }));

const ler = (arquivo) => fs.readFileSync(path.resolve(__dirname, '..', arquivo), 'utf8');
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const pronto = { name: 'Ana', phone: '48999990000', city: 'Florianópolis', state: 'SC', email: 'ana@example.test', email_verified: true };

describe('Meu perfil', () => {
  it('quem já está pronto vê uma linha só, com os cinco dados dentro de um bloco que abre', () => {
    const { container } = render(<ProfileReadiness profile={pronto} />);
    const bloco = screen.getByRole('region', { name: 'Requisitos para aceitar pedidos' });
    expect(within(bloco).getByText('Pronto para aceitar pedidos')).toBeTruthy();
    expect(container.querySelectorAll('details .pf-requisitos li')).toHaveLength(5);
    expect(within(bloco).queryByRole('button', { name: 'Completar dados' })).toBeNull();
  });

  it('quem ainda não está pronto vê o que falta e o botão de completar', () => {
    const onEdit = vi.fn();
    const { container } = render(<ProfileReadiness profile={{ name: 'Ana' }} onEdit={onEdit} />);
    expect(screen.getByRole('heading', { name: 'Falta pouco para aceitar pedidos' })).toBeTruthy();
    expect(container.querySelectorAll('.pf-requisitos li[data-complete="false"]').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Completar dados' })).toBeTruthy();
    expect(container.textContent).not.toMatch(/[✓○]/);
  });

  it('o link para clientes vem antes da prévia e a ação de editar usa a cor do tema', () => {
    const jsx = ler('components/Profile/Profile.jsx');
    expect(jsx.indexOf('<ClientProfileLink')).toBeGreaterThan(-1);
    expect(jsx.indexOf('<ClientProfileLink')).toBeLessThan(jsx.indexOf('<InstallerProfile ownerPreview'));
    const css = ler('components/Profile/MeuPerfil.css');
    expect(css).toMatch(/\.ig-profile-hero-actions \.ig-profile-primary-action \{[^}]*background: var\(--rd-accent\) !important/);
    expect(css).toMatch(/\.ig-profile-store \{[^}]*background: var\(--rd-surface-2/);
  });
});

describe('Aplicativo', () => {
  it('um bloco por sistema: Android com o botão de baixar, iPhone em preparação sem botão', async () => {
    api.get.mockResolvedValue({ data: { downloadUrl: 'https://exemplo.test/app.apk', version: '1.0.35', size: 34707865 } });
    render(<AppDownload />);
    expect(screen.getByRole('heading', { level: 1, name: 'Aplicativo' })).toBeTruthy();
    const android = within(screen.getByRole('region', { name: 'Android' }));
    const baixar = await android.findByRole('link', { name: 'Abrir na Google Play' });
    expect(baixar.getAttribute('href')).toBe('https://play.google.com/store/apps/details?id=br.com.instalapro.instaladores');
    expect(api.get).not.toHaveBeenCalledWith('/public/installer-app-release');
    const iphone = within(screen.getByRole('region', { name: 'iPhone' }));
    expect(iphone.getByText('Em preparação')).toBeTruthy();
    expect(iphone.queryByRole('link')).toBeNull();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});

describe('Entrar, Cadastro e Recuperar senha no celular', () => {
  const css = ler('styles/entrada.css');

  it('cadastro deixa claro que a conta não ativa o teste nem autoriza cobrança', () => {
    const jsx = ler('components/Auth/Register.jsx');
    expect(jsx).toContain('não inicia um teste nem autoriza cobranças');
    expect(jsx).not.toMatch(/permanente|sem prazo para acabar/i);
  });

  it('a lista do plano no cadastro fica recolhida e o rótulo é E-mail', () => {
    const jsx = ler('components/Auth/Register.jsx');
    // No iPhone o resumo nao cita plano (hidesPlans, App Store 3.1.1); no Android e no site segue o mesmo texto.
    expect(jsx).toMatch(/<details className="auth-plan-detalhe">\s*<summary>\{hidesPlans\(\) \? 'O que vem na sua conta' : 'O que vem no plano Grátis'\}<\/summary>\s*<ul className="auth-plan-list">/);
    // QA 10/12: o rotulo continua "E-mail"; o asterisco de obrigatorio e um span a parte dentro dele.
    expect(jsx).toMatch(/<span className="field-label">E-mail(<span[^>]*className="field-obrigatorio"[^>]*> \*<\/span>)?<\/span>/);
  });

  it('no celular o Entrar mostra só o formulário (sem o bloco escuro de propaganda nem a faixa de três itens)', () => {
    expect(css).toMatch(/@media \(max-width: 899px\) \{[\s\S]*\.auth-web-login \.installer-login-left,\s*html\[data-site-theme\] body \.auth-web-login \.installer-login-trust-bar \{\s*display: none !important/);
  });

  it('uma fonte só: os títulos das telas de entrada usam a fonte do painel, não a serifada', () => {
    expect(css).toMatch(/\.auth-shell-wrap :is\(\.hero-title, \.page-title, \.auth-visual-title\) \{\s*font-family: var\(--fonte-ui\) !important/);
  });
});

describe('PDF profissional', () => {
  it('a moldura da tela usa as cores do painel (o azul era da moldura, não do documento)', () => {
    const css = ler('components/PdfBranding/PdfBranding.css');
    expect(css).toMatch(/html:root body \.quote-studio \{[^}]*--studio-accent: var\(--rd-accent-text\);[^}]*--studio-action: var\(--rd-accent\)/);
  });
});
