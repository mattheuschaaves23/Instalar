// @vitest-environment jsdom
// Dia 2 do polimento visual: entrar, cadastro, recuperar senha e boas-vindas. Seguram o que foi
// limpo na revisao visual: cartao dentro de cartao, campo de senha de outra altura, setas em texto,
// marcadores "•" digitados, "Esqueceu sua senha?" fora de lugar e logo duplicado.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import fs from 'node:fs';
import path from 'node:path';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ loading: false, user: null, login: vi.fn(), logout: vi.fn(), register: vi.fn(), registerClient: vi.fn() }),
}));
vi.mock('../../hooks/useAuthCapabilities', () => ({
  default: () => ({ password_reset: true, oauth: { google: false } }),
}));
vi.mock('../../services/auth', () => ({
  startSocialLogin: vi.fn(),
  forgotPasswordRequest: vi.fn(),
  resetPasswordRequest: vi.fn(),
}));

import Login from './Login';
import ClientLogin from './ClientLogin';
import Register from './Register';
import PasswordRecovery from './PasswordRecovery';
import PasswordField from './PasswordField';
import AuthShell from '../Layout/AuthShell';

const SRC = path.resolve(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.resolve(SRC, file), 'utf8');
const AUTH_FILES = [
  'components/Auth/Login.jsx',
  'components/Auth/ClientLogin.jsx',
  'components/Auth/Register.jsx',
  'components/Auth/PasswordRecovery.jsx',
  'components/Auth/InstallerOnboarding.jsx',
  'components/Auth/PasswordField.jsx',
  'components/Layout/AuthShell.jsx',
];

const inRouter = (ui, path = '/') => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

afterEach(cleanup);

describe('campo de senha (cadastro e recuperar senha)', () => {
  it('usa o mesmo campo dos outros (field-input, 48 px) e o olho e um icone com rotulo', () => {
    render(<PasswordField label="Senha" name="password" onChange={() => {}} value="" />);
    const input = screen.getByLabelText(/^Senha$/, { selector: 'input' });
    expect(input.className).toContain('field-input');

    const eye = screen.getByRole('button', { name: 'Mostrar senha' });
    expect(eye.querySelector('svg')).not.toBeNull();
    expect(eye.textContent.trim()).toBe(''); // sem a pilula "Ver senha" em texto

    fireEvent.click(eye);
    expect(input.type).toBe('text');
    expect(screen.getByRole('button', { name: 'Ocultar senha' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('o CSS do Dia 2 deixa o campo de senha com a altura do campo da base e o olho com 44 px', () => {
    const css = read('styles/entrada.css');
    expect(css).toMatch(/\.field-with-action \.field-input-with-action \{[^}]*height: var\(--altura-campo\)/);
    expect(css).toMatch(/\.field-with-action \.field-action \{[^}]*width: var\(--toque-minimo\)[^}]*height: var\(--toque-minimo\)/s);
    // e os demais campos do cadastro tem exatamente a mesma altura (antes a senha era mais baixa/alta que o resto)
    expect(css).toMatch(/auth-shell-wrap \.field-input \{[^}]*height: var\(--altura-campo\)/);
    expect(read('index.jsx')).toContain("./styles/entrada.css");
  });
});

describe('um cartao so e um logo so', () => {
  it('o cartao interno de entrar perde borda, fundo e sombra (o quadro da tela e o cartao)', () => {
    const css = read('styles/entrada.css');
    const block = css.match(/auth-web-login :is\(\.installer-login-card, \.client-login-card\) \{([^}]*)\}/);
    expect(block).not.toBeNull();
    expect(block[1]).toMatch(/border: 0/);
    expect(block[1]).toMatch(/background: none/);
    expect(block[1]).toMatch(/box-shadow: none/);
  });

  it('o input de entrar nao tem retangulo proprio dentro do contorno com icone', () => {
    const css = read('styles/entrada.css');
    const block = css.match(/\.client-login-input-wrap\) > input \{([^}]*)\}/);
    expect(block).not.toBeNull();
    expect(block[1]).toMatch(/border: 0/);
    expect(block[1]).toMatch(/box-shadow: none/);
  });

  it('o cadastro nao desenha cartao para o plano nem digita marcador, e usa lista de verdade', () => {
    const { container } = inRouter(<Register />);
    expect(container.querySelector('.auth-plan-box')).not.toBeNull();
    expect(container.querySelectorAll('ul.auth-plan-list > li').length).toBeGreaterThanOrEqual(3);
    expect(container.textContent).not.toContain('•');
    expect(read('components/Auth/Register.jsx')).not.toMatch(/rounded-\[18px\] border/);
  });

  it('o AuthShell marca o logo do formulario para o CSS esconder quando o painel grande aparece', () => {
    const { container } = inRouter(<AuthShell asideCopy="a" asideTitle="b" description="c" eyebrow="d" title="e"><p>x</p></AuthShell>);
    expect(container.querySelector('.auth-shell-wrap').getAttribute('data-compact')).toBe('false');
    expect(container.querySelectorAll('.auth-form-logo').length).toBe(1);
    const css = read('styles/entrada.css');
    expect(css).toMatch(/\[data-compact='false'\] \.auth-form-logo \{\s*display: none/);
  });

  it('rotulos do cadastro num estilo so: sem caixa alta espacada', () => {
    const css = read('styles/entrada.css');
    expect(css).toMatch(/auth-shell-wrap \.field-label \{[^}]*letter-spacing: 0;[^}]*text-transform: none/s);
  });
});

describe('sem seta em texto nas telas de entrada', () => {
  it.each(AUTH_FILES)('%s nao usa as setas em texto', (file) => {
    expect(read(file)).not.toMatch(/[←→↗↑↓]/);
  });
});

describe('"Esqueceu sua senha?" nas duas telas de entrar', () => {
  it('instalador: link para a recuperacao do instalador', () => {
    inRouter(<Login />, '/instalador/entrar');
    expect(screen.getByRole('link', { name: 'Esqueceu sua senha?' }).getAttribute('href')).toBe('/instalador/recuperar-senha');
  });

  it('cliente: link para a recuperacao do cliente', () => {
    inRouter(<ClientLogin />, '/cliente/entrar');
    expect(screen.getByRole('link', { name: 'Esqueceu sua senha?' }).getAttribute('href')).toBe('/cliente/recuperar-senha');
  });

  it('o CSS mantem "Lembrar de mim" e "Esqueceu" na mesma linha e com 44 px de toque em qualquer tela', () => {
    const css = read('styles/entrada.css');
    expect(css).toMatch(/\.installer-login-options \{[^}]*flex-direction: row/);
    expect(css).toMatch(/\.installer-login-forgot, \.client-login-forgot\) \{[^}]*min-height: var\(--toque-minimo\)/s);
    expect(css).toMatch(/\.installer-login-remember \{[^}]*min-height: var\(--toque-minimo\)/s);
  });
});

describe('recuperar senha', () => {
  it('renderiza o campo de senha novo com olho em icone', () => {
    inRouter(<PasswordRecovery />, '/instalador/recuperar-senha?token=abc');
    expect(screen.getAllByRole('button', { name: 'Mostrar senha' })).toHaveLength(2);
  });
});

describe('botao primario das telas de entrada', () => {
  it('Entrar e onboarding sao ouro com texto preto, sem degrade', () => {
    const css = read('styles/entrada.css');
    const block = css.match(/\.installer-onboarding-continue\) \{([^}]*)\}/);
    expect(block).not.toBeNull();
    expect(block[1]).toMatch(/background: var\(--ip-ouro\)/);
    expect(block[1]).toMatch(/color: var\(--ip-preto\)/);
    expect(block[1]).not.toMatch(/gradient/);
  });
});
