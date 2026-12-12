// @vitest-environment jsdom
// QA visual de 10/12/2026 (docs/qa-visual-2026-12-10.md): segura os consertos da revisao que o Fellipe pediu
// depois de reprovar a demo ("coisa colada na parte do entrar"). Cada teste falha no codigo anterior (b11dd1d).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import fs from 'node:fs';
import path from 'node:path';

const loginMock = vi.fn();
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ loading: false, user: null, login: loginMock, logout: vi.fn(), register: vi.fn(), registerClient: vi.fn() }),
}));
vi.mock('../hooks/useAuthCapabilities', () => ({
  default: () => ({ password_reset: true, oauth: { google: false } }),
}));
vi.mock('../services/auth', () => ({
  startSocialLogin: vi.fn(),
  forgotPasswordRequest: vi.fn(),
  resetPasswordRequest: vi.fn(),
}));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));

import Login from '../components/Auth/Login';
import Register from '../components/Auth/Register';
import PasswordRecovery from '../components/Auth/PasswordRecovery';
import AuthShell from '../components/Layout/AuthShell';

const SRC = path.resolve(__dirname, '..');
const ler = (arquivo) => fs.readFileSync(path.resolve(SRC, arquivo), 'utf8').replace(/\r\n/g, '\n');
const semComentarios = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const bloco = (css, inicio) => {
  const i = css.indexOf(inicio);
  if (i < 0) return '';
  return css.slice(i, css.indexOf('}', i));
};
const noRouter = (ui, rota = '/') => render(<MemoryRouter initialEntries={[rota]}>{ui}</MemoryRouter>);

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Entrar: erro escrito na tela', () => {
  it('senha errada mostra o erro junto do formulario e marca os dois campos', async () => {
    loginMock.mockRejectedValueOnce({ response: { status: 401, data: { error: 'Credenciais inválidas.' } } });
    noRouter(<Login />);
    fireEvent.change(screen.getByPlaceholderText('seu@email.com'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByPlaceholderText('Digite sua senha'), { target: { value: 'errada' } });
    fireEvent.click(screen.getByRole('button', { name: /^Entrar/ }));
    const alerta = await screen.findByRole('alert');
    expect(alerta.textContent).toContain('Credenciais inválidas.');
    expect(document.querySelectorAll('.installer-login-input-wrap[data-invalid="true"]').length).toBe(2);
    fireEvent.change(screen.getByPlaceholderText('Digite sua senha'), { target: { value: 'outra' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('"e-mail" nao parte na quebra de linha (faixa de confianca e subtitulo)', () => {
    expect(ler('components/Auth/Login.jsx')).toMatch(/<span className="nao-quebra">e-mail<\/span>/);
    expect(ler('styles/marca.css')).toMatch(/\.nao-quebra \{\s*white-space: nowrap;/);
  });
});

describe('Cadastro: erro embaixo de cada campo', () => {
  it('enviar vazio marca nome, e-mail e senha com mensagem propria e aria-invalid', async () => {
    noRouter(<Register />);
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    await waitFor(() => expect(document.querySelectorAll('.field-error').length).toBe(3));
    for (const nome of ['name', 'email', 'password']) {
      const campo = document.querySelector(`[name="${nome}"]`);
      expect(campo.getAttribute('aria-invalid'), nome).toBe('true');
      expect(campo.getAttribute('aria-describedby'), nome).toContain('-erro');
    }
    expect(document.querySelector('[name="name"]')).toBe(document.activeElement);
    fireEvent.change(document.querySelector('[name="name"]'), { target: { value: 'Ana' } });
    expect(document.querySelectorAll('.field-error').length).toBe(2);
  });

  it('senha fraca e confirmacao diferente tem mensagens embaixo dos campos certos', async () => {
    noRouter(<Register />);
    fireEvent.change(document.querySelector('[name="name"]'), { target: { value: 'Ana' } });
    fireEvent.change(document.querySelector('[name="email"]'), { target: { value: 'ana@exemplo.com' } });
    fireEvent.change(document.querySelector('[name="password"]'), { target: { value: 'curta1' } });
    fireEvent.change(document.querySelector('[name="confirmPassword"]'), { target: { value: 'curta1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect((await screen.findByText('Use pelo menos 10 caracteres, com letras e números.')).className).toContain('field-error');
    fireEvent.change(document.querySelector('[name="password"]'), { target: { value: 'senhaforte123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect((await screen.findByText('A confirmação de senha não confere.')).id).toBe('confirmPassword-erro');
  });

  it('obrigatorios marcados, telefone com teclado numerico e regra da senha como ajuda (nao como placeholder longo)', () => {
    noRouter(<Register />);
    expect(document.querySelectorAll('.field-obrigatorio').length).toBe(4);
    expect(document.querySelector('[name="phone"]').getAttribute('type')).toBe('tel');
    expect(document.querySelector('[name="password"]').getAttribute('placeholder')).toBe('Crie uma senha');
    expect(screen.getByText('Pelo menos 10 caracteres, com letras e números.').className).toContain('field-ajuda');
  });
});

describe('Cadastro e Recuperar senha: Voltar e o quadro da tela larga', () => {
  it('o AuthShell tem o Voltar (para o login do instalador por padrao; da recuperacao do cliente vai ao login do cliente)', () => {
    noRouter(<AuthShell eyebrow="x" title="t" description="d" asideTitle="a" asideCopy="b"><p>f</p></AuthShell>);
    expect(screen.getByRole('link', { name: 'Voltar' }).getAttribute('href')).toBe('/instalador/entrar');
    cleanup();
    noRouter(<PasswordRecovery />, '/cliente/recuperar-senha');
    expect(screen.getByRole('link', { name: 'Voltar' }).getAttribute('href')).toBe('/cliente/entrar');
  });

  it('o painel da esquerda tem um logo para o fundo claro (celular) e um para o painel escuro (tela larga)', () => {
    noRouter(<AuthShell eyebrow="x" title="t" description="d" asideTitle="a" asideCopy="b"><p>f</p></AuthShell>);
    expect(document.querySelector('.auth-visual-logo--claro img').getAttribute('data-brand-surface')).toBe('light');
    expect(document.querySelector('.auth-visual-logo--escuro img').getAttribute('data-brand-surface')).toBe('dark');
  });

  it('na tela larga as duas colunas tem a mesma altura, a faixa de confianca e rodape do quadro e os beneficios ficam em uma coluna', () => {
    const css = semComentarios(ler('styles/entrada.css'));
    const largo = css.slice(css.indexOf('@media (min-width: 900px)'));
    expect(bloco(largo, '.auth-shell-wrap .auth-shell-grid {')).toMatch(/align-items: stretch !important/);
    expect(bloco(largo, '.installer-login-trust-bar {')).toMatch(/position: static !important/);
    expect(bloco(largo, '.installer-login-trust-bar {')).toMatch(/grid-column: 1 \/ -1/);
    expect(bloco(largo, '.installer-login-benefits {\n    grid-template-columns')).toMatch(/minmax\(0, 1fr\) !important/);
    expect(bloco(largo, '.installer-login-avatar {')).toMatch(/display: none !important/);
    expect(bloco(largo, '.auth-login-back {')).toMatch(/background: none !important/);
  });

  it('erro de campo em vermelho e ajuda em cinza, nas duas telas', () => {
    const css = ler('styles/entrada.css');
    expect(css).toMatch(/\.field-error \{[^}]*color: var\(--rd-danger\) !important/);
    expect(css).toMatch(/\.field-ajuda \{[^}]*color: var\(--rd-muted\) !important/);
  });
});

describe('Painel', () => {
  it('menu lateral: itens de 40 px e esmaecido no fim em vez do item cortado', () => {
    const css = ler('styles/painel.css');
    expect(css).toMatch(/\.ref-panel-nav \{[^}]*mask-image: linear-gradient/);
    expect(css).toMatch(/\.ref-panel-nav-link \{\s*min-height: 40px !important/);
  });

  it('selos numericos (sino, menu do celular e menu lateral) com 12 px numa caixa de 20 px', () => {
    const css = ler('styles/painel.css');
    expect(css).toMatch(/:is\(\.ref-panel-bell, \.ref-panel-mobile-header nav a, \.ref-panel-nav-link\) em \{[^}]*font-size: 12px !important/);
  });

  it('Produtos: o botao Novo produto fica dentro do cabecalho (tl-acoes), nao solto em bloco', () => {
    const jsx = ler('components/Products/Products.jsx');
    expect(jsx).toMatch(/<header className="tl-cabecalho">[\s\S]*?<div className="tl-acoes">\s*<button className="tl-botao tl-botao--primario tl-botao--bloco"[\s\S]*?Novo produto[\s\S]*?<\/div>\s*<\/header>/);
    const css = ler('styles/telas.css');
    expect(css).toMatch(/\.tl-cabecalho \.tl-acoes \.tl-botao--bloco \{\s*width: auto;/);
  });

  it('Orcamentos: o dialogo Aprovar e agendar usa as pecas do sistema, sem lux-panel nem botao em degrade', () => {
    const jsx = ler('components/Budgets/Budgets.jsx');
    expect(jsx).not.toMatch(/lux-panel|gold-button|ghost-button|Aprovação guiada/);
    expect(jsx).toMatch(/className="tl-dialogo-fundo"/);
    expect(jsx).toMatch(/role="dialog" className="tl-dialogo"/);
    expect(jsx).toMatch(/className="tl-botao tl-botao--primario"[^>]*>\s*\{mutatingBudgetId \? 'Aprovando\.\.\.' : 'Confirmar aprovação'\}/);
    const css = ler('styles/telas.css');
    expect(css).toMatch(/\.tl-dialogo-fundo \{[^}]*position: fixed/);
    expect(css).toMatch(/\.tl-dialogo \{[^}]*width: min\(100%, 440px\)/);
  });

  it('Oportunidades: Tenho interesse com texto escuro sobre o dourado (era branco, 2,39:1)', () => {
    const css = ler('components/Opportunities/Opportunities.css');
    const regras = css.split('\n').filter((linha) => linha.includes('.opp-primary {') || linha.includes('.opp-primary { color'));
    expect(regras.length).toBeGreaterThan(0);
    for (const regra of regras) expect(regra).not.toMatch(/color: #fff/);
    expect(css).toMatch(/\.opp-action-note \{[^}]*font-size: 12px/);
  });

  it('Notificacoes: titulo do aviso de 15 px e "Marcar todas como lidas" na linha dos filtros', () => {
    const css = ler('styles/telas.css');
    expect(css).toMatch(/\.notifications-copy h3 \{[^}]*font-size: 15px !important/);
    expect(css).toMatch(/@media \(min-width: 761px\) \{\s*html:root body \.notifications-inbox \.notifications-toolbar \{\s*grid-template-columns: minmax\(0, 1fr\) auto auto;/);
  });

  it('Clientes: a fila de abas que rola no celular tem esmaecido na borda', () => {
    expect(ler('styles/telas.css')).toMatch(/\.clients-directory-tabs \{[^}]*mask-image: linear-gradient\(90deg/);
  });

  it('PDF: selo Pro dos modelos com 12 px, sempre embaixo do nome', () => {
    const css = ler('components/PdfBranding/PdfBranding.css');
    expect(css).toMatch(/\.quote-template-label \{[^}]*flex-direction: column/);
    expect(css).toMatch(/\.quote-template-label small \{[^}]*font-size: 12px/);
  });

  it('Perfil: nome nao encolhe no flex; dourado com contraste AA; numeros do cabecalho com 44 px no celular', () => {
    const meu = ler('components/Profile/MeuPerfil.css');
    expect(meu).toMatch(/\.ig-profile-name-row h1 \{[^}]*flex: 1 1 auto;[^}]*overflow-wrap: break-word !important/);
    expect(meu).toMatch(/\.ig-profile-stats a \{[^}]*min-height: 44px/);
    expect(ler('components/Profile/Profile.css')).toMatch(/--profile-accent: #7a5a16;/);
  });

  it('Inicio (Pro) e admin no celular: legenda com 12 px; Voltar ao painel nao cobre a marca', () => {
    expect(ler('components/Dashboard/Dashboard.css')).toMatch(/\.do-proposal-legend li, \.do-proposal-legend li span \{ font-size: 12px/);
    const admin = ler('components/Admin/AdminWorkspace.css');
    expect(admin).toMatch(/\.ip-admin-brand \{ padding-right: 150px; \}/);
    expect(admin).toMatch(/\.ip-admin-back \{ top: 6px; right: 8px; min-height: 44px/);
  });
});
