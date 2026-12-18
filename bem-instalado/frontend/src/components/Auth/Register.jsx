import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import toast from 'react-hot-toast';
import { useAuth } from '../../contexts/AuthContext';
import AuthShell from '../Layout/AuthShell';
import PasswordField from './PasswordField';
import Turnstile, { isTurnstileEnabled } from '../Security/Turnstile';
import AccountTerms, { accountTerms } from './AccountTerms';
import { hidesPlans } from '../../utils/storePlanCopy';

const highlights = [
  {
    kicker: 'Perfil público',
    title: 'Mostre seu trabalho',
    copy: 'Fotos, regiões atendidas, estilo de instalação e prova social no mesmo perfil.',
  },
  {
    kicker: 'Comercial',
    title: 'Feche mais serviços',
    copy: 'Orçamentos em PDF para enviar ao cliente e acompanhar o status.',
  },
  {
    kicker: 'Operação',
    title: 'Rotina organizada',
    copy: 'Agenda por dia, clientes, notificações e suporte direto no painel.',
  },
];

const IS_INSTALLER_APP = process.env.REACT_APP_INSTALLER_APP === 'true';
const planBenefits = [
  'Dashboard com os números essenciais do mês.',
  'Agenda visual por dia para não perder instalação.',
  'Orçamentos com PDF pronto para compartilhar.',
  'Perfil público para atrair novos clientes.',
  'Suporte interno com chat para dúvidas e melhorias.',
];

function focusField(name) {
  if (!name || typeof document === 'undefined') return;
  const field = document.querySelector(`[name="${name}"]`);
  if (field && typeof field.focus === 'function') field.focus();
}

function FieldError({ id, message }) {
  if (!message) return null;
  return <p className="field-error" id={id} role="alert">{message}</p>;
}

export default function Register() {
  const navigate = useNavigate();
  const { register } = useAuth();
  const [form, setForm] = useState({
    name: '',
    business_name: '',
    email: '',
    password: '',
    confirmPassword: '',
    phone: '',
  });
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [fieldErrors, setFieldErrors] = useState({});

  const handleChange = (event) => {
    const { name } = event.target;
    setFieldErrors((current) => (current[name] ? { ...current, [name]: '' } : current));
    setForm((current) => ({ ...current, [name]: event.target.value }));
  };

  const validate = () => {
    const errors = {};
    if (!form.name.trim()) errors.name = 'Informe seu nome.';
    if (!form.email.trim()) errors.email = 'Informe seu e-mail.';
    else if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) errors.email = 'Confira o e-mail digitado.';
    if (!form.password) errors.password = 'Crie uma senha.';
    else if (form.password.length < 10 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) {
      errors.password = 'Use pelo menos 10 caracteres, com letras e números.';
    }
    if (form.password && form.password !== form.confirmPassword) errors.confirmPassword = 'A confirmação de senha não confere.';
    return errors;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    const errors = validate();
    setFieldErrors(errors);

    if (errors.name || (errors.email && !form.email) || (errors.password && !form.password)) {
      toast.error('Preencha nome, e-mail e senha.');
      focusField(Object.keys(errors)[0]);
      return;
    }

    if (errors.email) {
      toast.error(errors.email);
      focusField('email');
      return;
    }

    if (errors.password) {
      toast.error('Use pelo menos 10 caracteres, com letras e números.');
      focusField('password');
      return;
    }

    if (errors.confirmPassword) {
      toast.error('A confirmação de senha não confere.');
      focusField('confirmPassword');
      return;
    }

    if (!event.currentTarget.elements.acceptTerms.checked) {
      toast.error('Leia e aceite os Termos de Uso para criar sua conta.');
      focusField('acceptTerms');
      return;
    }
    if (isTurnstileEnabled() && !turnstileToken) {
      toast.error('Conclua a verificação de segurança antes de criar sua conta.');
      return;
    }

    try {
      await register({
        name: form.name,
        business_name: form.business_name,
        email: form.email,
        password: form.password,
        phone: form.phone,
        account_type: 'installer',
        legal_acceptance: accountTerms,
        turnstile_token: turnstileToken,
      });

      toast.success('Conta criada. Confira seu e-mail para confirmar o cadastro.');
      navigate('/dashboard');
    } catch (error) {
      setTurnstileToken('');
      setTurnstileResetKey((current) => current + 1);
      toast.error(error.response?.data?.error || 'Não foi possível criar a conta.');
    }
  };

  return (
    <AuthShell
      asideCopy="Criar conta"
      asideTitle="Cadastro"
      description="Cadastre seus dados profissionais para acessar pedidos, agenda e orçamentos."
      eyebrow="InstalarPro"
      highlights={highlights}
      title="Crie sua conta de instalador."
    >
      <form className="space-y-4" noValidate onSubmit={handleSubmit}>
        <label className="block">
          <span className="field-label">Nome<span aria-hidden="true" className="field-obrigatorio"> *</span></span>
          <input aria-describedby={fieldErrors.name ? 'name-erro' : undefined} aria-invalid={fieldErrors.name ? true : undefined} autoComplete="name" className="field-input" name="name" onChange={handleChange} placeholder="Seu nome" value={form.name} />
          <FieldError id="name-erro" message={fieldErrors.name} />
        </label>

        <label className="block">
          <span className="field-label">Nome da empresa</span>
          <input
            className="field-input"
            name="business_name"
            onChange={handleChange}
            placeholder="Nome da sua marca"
            value={form.business_name}
          />
        </label>

        <label className="block">
          <span className="field-label">E-mail<span aria-hidden="true" className="field-obrigatorio"> *</span></span>
          <input
            aria-describedby={fieldErrors.email ? 'email-erro' : undefined}
            aria-invalid={fieldErrors.email ? true : undefined}
            autoCapitalize="none"
            autoComplete="email"
            className="field-input"
            inputMode="email"
            name="email"
            onChange={handleChange}
            placeholder="seu@email.com"
            type="email"
            value={form.email}
          />
          <FieldError id="email-erro" message={fieldErrors.email} />
        </label>

        <PasswordField
          autoComplete="new-password"
          error={fieldErrors.password}
          hint="Pelo menos 10 caracteres, com letras e números."
          label="Senha"
          name="password"
          onChange={handleChange}
          placeholder="Crie uma senha"
          required
          value={form.password}
        />

        <PasswordField
          autoComplete="new-password"
          error={fieldErrors.confirmPassword}
          label="Confirmar senha"
          name="confirmPassword"
          onChange={handleChange}
          placeholder="Repita sua senha"
          required
          value={form.confirmPassword}
        />

        <label className="block">
          <span className="field-label">Telefone</span>
          <input
            className="field-input"
            name="phone"
            onChange={handleChange}
            autoComplete="tel"
            inputMode="tel"
            placeholder="(00) 00000-0000"
            type="tel"
            value={form.phone}
          />
        </label>

        <section className="auth-plan-box">
          {hidesPlans() ? null : <>
          <p className="field-label">Plano do instalador</p>
          <p className="mt-1 text-lg font-semibold text-[var(--gold-strong)]">Cadastro sem cobrança</p>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Criar a conta não inicia um teste nem autoriza cobranças automáticas.
          </p>
          </>}
          <details className="auth-plan-detalhe">
            <summary>{hidesPlans() ? 'O que vem na sua conta' : 'O que vem no plano Grátis'}</summary>
            <ul className="auth-plan-list">
              {planBenefits.map((benefit) => (
                <li key={benefit}>{benefit}</li>
              ))}
            </ul>
          </details>
        </section>

        <AccountTerms registration />
        <Turnstile
          action="installer_register"
          onExpire={() => setTurnstileToken('')}
          onVerify={setTurnstileToken}
          resetKey={turnstileResetKey}
        />

        <button className="gold-button w-full" disabled={isTurnstileEnabled() && !turnstileToken} type="submit">
          Criar conta
        </button>
      </form>

      <div className="auth-helper-card mt-5">
        <p className="text-sm text-[var(--muted)]">
          Já tem conta?{' '}
          <Link className="font-semibold text-[var(--gold-strong)]" to="/instalador/entrar">
            Entrar no painel
          </Link>
        </p>
        {!IS_INSTALLER_APP && (
          <p className="mt-2 text-sm text-[var(--muted)]">
            É cliente e quer buscar profissionais?{' '}
            <Link className="font-semibold text-[var(--gold-strong)]" to="/cliente">
              Ir para área do cliente
            </Link>
          </p>
        )}
      </div>
    </AuthShell>
  );
}
