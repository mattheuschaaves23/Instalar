import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import api from '../../services/api';
import './Moderation.css';

export const reportTargetLabels = {
  profile: 'Perfil',
  service_request: 'Pedido',
  review: 'Avaliação',
};

export const reportReasonLabels = {
  abuse: 'Assédio ou ofensa',
  spam: 'Spam ou divulgação indevida',
  fraud: 'Fraude ou golpe',
  inappropriate: 'Conteúdo impróprio',
  privacy: 'Exposição de dados pessoais',
  other: 'Outro motivo',
};

export function moderationError(error, fallback) {
  if (error?.response?.data?.code === 'BLOCK_TARGET_UNAVAILABLE') {
    return 'Não há uma conta que possa ser bloqueada. Ainda é possível denunciar este conteúdo.';
  }
  if (error?.response?.status === 401) return 'Entre novamente na sua conta para continuar.';
  if (error?.response?.status === 429) return 'Muitas tentativas. Aguarde um pouco e tente novamente.';
  return error?.response?.data?.error || fallback;
}

export function ModerationDialog({ title, onClose, busy, initialFocusRef, returnFocusRef, children }) {
  const id = useId();
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    const previous = returnFocusRef?.current || document.activeElement;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    (initialFocusRef?.current || dialog).focus({ preventScroll: true });
    return () => {
      if (dialog.open && typeof dialog.close === 'function') dialog.close();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [initialFocusRef, returnFocusRef]);

  return (
    <dialog className="ip-ms-dialog" ref={ref} aria-labelledby={id} aria-modal="true" tabIndex={-1}
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); if (!busy) onClose(); }}>
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}

export function ModerationActions({
  targetType, targetId, authenticated = false, loginHref = '/cliente/entrar',
  canBlock = true, isBlocked = false, onBlocked, headers, reopenLinkAfterLogin = false,
}) {
  const formId = useId();
  const triggerRef = useRef(null);
  const initialFocusRef = useRef(null);
  const inFlight = useRef(false);
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [blocked, setBlocked] = useState(false);
  const label = reportTargetLabels[targetType];
  if (!label || !Number.isSafeInteger(Number(targetId)) || Number(targetId) <= 0) return null;
  const showBlock = canBlock && !isBlocked && !blocked;

  function open(event, kind) {
    triggerRef.current = event.currentTarget;
    setFeedback(''); setError(''); setReason(''); setDetails(''); setAction(kind);
  }

  async function submit(event) {
    event.preventDefault();
    if (!authenticated || inFlight.current) return;
    if (action === 'report' && !Object.hasOwn(reportReasonLabels, reason)) {
      setError('Escolha um motivo para enviar a denúncia.');
      initialFocusRef.current?.focus();
      return;
    }
    inFlight.current = true;
    setBusy(true); setError('');
    const target = { targetType, targetId: Number(targetId) };
    try {
      if (action === 'report') {
        await api.post('/moderation/reports', { ...target, reason, details: details.trim() }, ...(headers ? [{ headers }] : []));
        setFeedback('Denúncia enviada para a moderação.');
        setAction(null);
      } else {
        const { data } = await api.put('/moderation/blocks', target, ...(headers ? [{ headers }] : []));
        setBlocked(true);
        setFeedback('Conta bloqueada.');
        // The block button disappears after success; restore focus to the report button.
        triggerRef.current = triggerRef.current?.parentElement?.querySelector('button');
        setAction(null);
        onBlocked?.(data);
      }
    } catch (requestError) {
      setError(moderationError(requestError, 'Não foi possível concluir. Tente novamente.'));
    } finally {
      inFlight.current = false; setBusy(false);
    }
  }

  return (
    <div className="ip-ms-actions">
      <div className="ip-ms-buttons">
        <button className="ip-ms-button ip-ms-button--quiet" type="button" aria-haspopup="dialog" onClick={(event) => open(event, 'report')}>Denunciar</button>
        {showBlock ? <button className="ip-ms-button ip-ms-button--quiet" type="button" aria-haspopup="dialog" onClick={(event) => open(event, 'block')}>Bloquear</button> : null}
      </div>
      {feedback ? <p className="ip-ms-feedback" role="status">{feedback}</p> : null}
      {action ? (
        <ModerationDialog title={action === 'report' ? 'Denunciar ' + label.toLowerCase() : 'Bloquear conta'}
          busy={busy} initialFocusRef={initialFocusRef} returnFocusRef={triggerRef} onClose={() => setAction(null)}>
          {!authenticated ? <>
            <p>Entre na sua conta para {action === 'report' ? 'enviar uma denúncia privada à equipe do InstalarPro' : 'bloquear esta conta'}.</p>
            {reopenLinkAfterLogin ? <p>Depois de entrar, abra novamente o link privado que você recebeu.</p> : null}
            <div className="ip-ms-dialog-buttons">
              <button className="ip-ms-button" type="button" onClick={() => setAction(null)}>Cancelar</button>
              <Link className="ip-ms-button ip-ms-button--primary" ref={initialFocusRef} to={loginHref}>Entrar na minha conta</Link>
            </div>
          </> : <form className="ip-ms-form" onSubmit={submit} aria-busy={busy || undefined} noValidate>
            {action === 'report' ? <>
              <p>Conte o que aconteceu. Apenas a equipe de moderação pode consultar sua denúncia. Não inclua senhas ou outros dados sensíveis.</p>
              <label htmlFor={formId + '-reason'}>Motivo
                <select id={formId + '-reason'} ref={initialFocusRef} value={reason} required disabled={busy}
                  aria-invalid={error && !reason ? true : undefined} aria-describedby={error ? formId + '-error' : undefined}
                  onChange={(event) => { setReason(event.target.value); setError(''); }}>
                  <option value="">Selecione um motivo</option>
                  {Object.entries(reportReasonLabels).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </select>
              </label>
              <label htmlFor={formId + '-details'}>Detalhes (opcional)
                <textarea id={formId + '-details'} rows={4} maxLength={1000} disabled={busy} value={details}
                  onChange={(event) => setDetails(event.target.value)} />
              </label>
            </> : (
              <p>O bloqueio impede novos contatos entre as duas contas no InstalarPro. O histórico fica salvo e os serviços já agendados não serão cancelados.</p>
            )}
            {error ? <p className="ip-ms-error" role="alert" id={formId + '-error'}>{error}</p> : null}
            <div className="ip-ms-dialog-buttons">
              <button className="ip-ms-button" type="button" ref={action === 'block' ? initialFocusRef : undefined} disabled={busy} onClick={() => setAction(null)}>Cancelar</button>
              <button className={'ip-ms-button ' + (action === 'block' ? 'ip-ms-button--danger' : 'ip-ms-button--primary')} type="submit" disabled={busy}>
                {busy ? 'Enviando…' : action === 'report' ? 'Enviar denúncia' : 'Confirmar bloqueio'}
              </button>
            </div>
          </form>}
        </ModerationDialog>
      ) : null}
    </div>
  );
}

export function BlockedAccounts({ heading = true }) {
  const headingId = useId();
  const headingRef = useRef(null);
  const cancelRef = useRef(null);
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [active, setActive] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const pending = useRef(false);

  useEffect(() => {
    const request = new AbortController();
    api.get('/moderation/blocks', { signal: request.signal })
      .then(({ data }) => {
        if (!request.signal.aborted) { setItems(Array.isArray(data?.items) ? data.items : []); setError(''); }
      })
      .catch((responseError) => {
        if (!request.signal.aborted) setError(moderationError(responseError, 'Não foi possível carregar suas contas bloqueadas.'));
      })
      .finally(() => { if (!request.signal.aborted) setBusy(false); });
    return () => request.abort();
  }, [loadAttempt]);

  async function unblock(event) {
    event.preventDefault();
    if (!active || pending.current) return;
    pending.current = true;
    setSaving(true); setDecisionError('');
    try {
      await api.delete('/moderation/blocks/' + encodeURIComponent(active.id));
      setItems((previous) => previous.filter((item) => item.id !== active.id));
      setActive(null); setFeedback('Conta desbloqueada.');
      headingRef.current?.focus({ preventScroll: true });
    } catch (responseError) {
      setDecisionError(moderationError(responseError, 'Não foi possível desbloquear. Tente novamente.'));
    } finally { pending.current = false; setSaving(false); }
  }

  return (
    <section className="ip-ms-blocked" aria-labelledby={headingId}>
      {heading ? <h2 id={headingId} ref={headingRef} tabIndex={-1}>Contas bloqueadas</h2>
        : <p id={headingId} ref={headingRef} tabIndex={-1}>Gerencie quem pode entrar em contato com você.</p>}
      <p>Gerencie quem não pode iniciar novos contatos com você. Esta lista é privada.</p>
      {busy ? <p role="status">Carregando contas bloqueadas…</p> : error ? (
        <div><p role="alert" className="ip-ms-error">{error}</p>
          <button className="ip-ms-button" type="button" onClick={() => { setBusy(true); setLoadAttempt((value) => value + 1); }}>Tentar novamente</button>
        </div>
      ) : items.length ? <ul className="ip-ms-block-list">
        {items.map((item) => <li key={item.id}><strong>{item.name || 'Conta sem nome'}</strong>
          <button className="ip-ms-button" type="button" aria-haspopup="dialog" aria-label={`Desbloquear ${item.name || 'conta sem nome'}`}
            onClick={() => { setActive(item); setFeedback(''); setDecisionError(''); }}>Desbloquear</button>
        </li>)}
      </ul> : <p>Nenhuma conta bloqueada.</p>}
      {feedback ? <p className="ip-ms-feedback" role="status">{feedback}</p> : null}
      {active ? <ModerationDialog title="Desbloquear conta" busy={saving} initialFocusRef={cancelRef} onClose={() => setActive(null)}>
        <form className="ip-ms-form" onSubmit={unblock} aria-busy={saving || undefined}>
          <p>Ao desbloquear, você remove o bloqueio que aplicou a {active.name || 'esta conta'}.</p>
          {decisionError ? <p className="ip-ms-error" role="alert">{decisionError}</p> : null}
          <div className="ip-ms-dialog-buttons">
            <button className="ip-ms-button" ref={cancelRef} type="button" disabled={saving} onClick={() => setActive(null)}>Cancelar</button>
            <button className="ip-ms-button ip-ms-button--primary" type="submit" disabled={saving}>
              {saving ? 'Desbloqueando…' : 'Confirmar desbloqueio'}
            </button>
          </div>
        </form>
      </ModerationDialog> : null}
    </section>
  );
}
