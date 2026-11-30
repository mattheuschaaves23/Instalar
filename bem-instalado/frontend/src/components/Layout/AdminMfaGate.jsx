import { useEffect, useRef, useState } from 'react';
import api from '../../services/api';
import './AdminMfaGate.css';

export default function AdminMfaGate({ children }) {
  const [status, setStatus] = useState(null);
  const [reload, setReload] = useState(0);
  const [skip, setSkip] = useState(false);
  const [setup, setSetup] = useState(null);
  const [recovery, setRecovery] = useState(null);
  const [usingRecovery, setUsingRecovery] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const field = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    api.get('/auth/admin-mfa', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setStatus(data);
    }).catch((failure) => {
      if (!controller.signal.aborted) setStatus({ failure: failure.response?.data?.error || 'Não foi possível conferir o 2FA do ADM.' });
    });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    if (!status?.verifiedUntil) return undefined;
    const expiry = setTimeout(() => {
      setStatus((current) => ({ ...current, verifiedUntil: 0 }));
    }, Math.max(0, status.verifiedUntil - Date.now()));
    return () => clearTimeout(expiry);
  }, [status?.verifiedUntil]);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      if (status.enabled) {
        const { data } = await api.post('/auth/admin-mfa/verify', {
          code: usingRecovery ? input.trim() : input.replace(/\s/g, ''),
        });
        setStatus((old) => ({ ...old, verifiedUntil: data.verifiedUntil }));
      } else if (setup) {
        const { data } = await api.post('/auth/admin-mfa/confirm', { setup: setup.setup, code: input.replace(/\s/g, '') });
        setSetup(null);
        setRecovery(data.recovery);
        setStatus((old) => ({ ...old, enabled: true, canEnroll: false, verifiedUntil: data.verifiedUntil }));
      } else {
        const { data } = await api.post('/auth/admin-mfa/start', { invite: input.trim() });
        setSetup(data);
      }
      setInput('');
    } catch (failure) {
      if (failure.response?.data?.code === 'ADMIN_MFA_SETUP_EXPIRED') setSetup(null);
      setError(failure.response?.data?.error || 'Não foi possível concluir a verificação. Tente de novo.');
      field.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  if (!recovery && status && !status.failure && (status.verifiedUntil > Date.now() || (!status.enabled && !status.required && (!status.canEnroll || skip)))) {
    return children;
  }

  let title = 'Segurança do ADM';
  let content;
  if (!status) {
    content = <p role="status">Conferindo a sessão administrativa…</p>;
  } else if (status.failure) {
    content = <><p role="alert">{status.failure}</p>
      <button className="ghost-button" type="button" onClick={() => { setStatus(null); setReload((value) => value + 1); }}>Tentar novamente</button></>;
  } else if (recovery) {
    title = 'Guarde seus códigos de recuperação';
    content = <><p>O 2FA foi ativado. Salve estes códigos em um gerenciador de senhas. Cada código pode ser usado uma vez e não será exibido de novo.</p>
      <ul className="admin-mfa-recovery">{recovery.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
      <button className="gold-button" type="button" onClick={() => setRecovery(null)}>Já guardei os códigos</button></>;
  } else if (status.browserRequired) {
    content = <p>Para verificar o segundo fator, entre no site oficial pelo navegador. O painel não pode ser liberado com a sessão do aplicativo.</p>;
  } else if (status.enabled && !status.ready) {
    content = <p role="alert">O segundo fator está ativo, mas o serviço não está disponível. Fale com o responsável pelo InstalarPro.</p>;
  } else if (!status.enabled && !status.canEnroll) {
    content = <p role="alert">O segundo fator é obrigatório. Peça ao responsável pelo InstalarPro para liberar a ativação da sua conta.</p>;
  } else {
    title = status.enabled ? 'Confirme seu acesso ao ADM' : 'Ative a autenticação em dois fatores';
    const numeric = Boolean(setup || (status.enabled && !usingRecovery));
    const label = numeric ? 'Código do autenticador' : status.enabled ? 'Código de recuperação' : 'Código de ativação';
    const hint = numeric ? 'Digite os seis dígitos que aparecem no seu autenticador.'
      : status.enabled ? 'Digite um código de recuperação que ainda não foi usado.'
        : 'Use o código de ativação entregue de forma privada pelo responsável pelo sistema.';
    content = <>
      {setup && <div className="admin-mfa-qr">
        <p>Escaneie este QR no seu aplicativo autenticador ou adicione a chave manualmente.</p>
        {setup.qr?.startsWith('data:image/png;base64,') && <img width="190" height="190" src={setup.qr} alt="QR para vincular o aplicativo autenticador" />}
        <details><summary>Mostrar chave manual</summary><code>{setup.secret}</code></details>
      </div>}
      <form className="admin-mfa-form" onSubmit={submit}>
        <label htmlFor="admin-mfa-code">{label}</label>
        <p id="admin-mfa-hint">{hint}</p>
        <input ref={field} id="admin-mfa-code" type={numeric ? 'text' : 'password'} inputMode={numeric ? 'numeric' : 'text'}
          autoComplete={numeric ? 'one-time-code' : 'off'} autoCapitalize="none" spellCheck={false} required
          aria-invalid={Boolean(error)} aria-describedby={error ? 'admin-mfa-hint admin-mfa-error' : 'admin-mfa-hint'}
          value={input} onChange={(event) => { setInput(event.target.value); setError(''); }} />
        {error && <p id="admin-mfa-error" role="alert">{error}</p>}
        <button className="gold-button" type="submit" disabled={busy}>{busy ? 'Verificando…' : status.enabled ? 'Liberar painel' : setup ? 'Confirmar ativação' : 'Vincular autenticador'}</button>
      </form>
      {status.enabled ? <button className="ghost-button" type="button" disabled={busy} onClick={() => { setUsingRecovery(!usingRecovery); setInput(''); setError(''); }}>
        {usingRecovery ? 'Usar aplicativo autenticador' : 'Usar código de recuperação'}
      </button> : !status.required && <button className="ghost-button" type="button" disabled={busy} onClick={() => { setSetup(null); setInput(''); setSkip(true); }}>Configurar depois</button>}
    </>;
  }

  return <main className="oauth-callback-page">
    <section className="oauth-callback-card admin-mfa-card" aria-labelledby="admin-mfa-title">
      <h1 id="admin-mfa-title">{title}</h1>
      {content}
    </section>
  </main>;
}
