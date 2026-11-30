import { useEffect, useId, useRef, useState } from 'react';
import api from '../../services/api';
import { AdminBadge, AdminButton, AdminDetail, AdminFacts, AdminTable, scrollAdminDetail } from '../Admin/AdminWorkspace';
import { ModerationDialog, moderationError, reportReasonLabels, reportTargetLabels } from './Moderation';

const pageSize = 20;
const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const dateLabel = (value) => value && Number.isFinite(Date.parse(value)) ? dateFormat.format(new Date(value)) : '—';
const statusLabels = { open: 'Aguardando análise', resolved: 'Tratada', dismissed: 'Arquivada' };
const actions = {
  dismiss: { title: 'Arquivar denúncia', details: 'O conteúdo continua como está. A nota fica no histórico de moderação.' },
  hide: { title: 'Ocultar conteúdo', details: 'O conteúdo deixa de aparecer para outros usuários. Os registros e o histórico do serviço são preservados.' },
  restore: { title: 'Restaurar visibilidade', details: 'O conteúdo volta a seguir as regras normais de visibilidade. Esta decisão não reativa contas ou pedidos encerrados.' },
};

export default function AdminReports() {
  const [status, setStatus] = useState('open');
  const [targetType, setTargetType] = useState('');
  const [offset, setOffset] = useState(0);
  const [reload, setReload] = useState(0);
  const [page, setPage] = useState(null);
  const [active, setActive] = useState(null);
  const [decision, setDecision] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [feedback, setFeedback] = useState('');
  const noteRef = useRef(null);
  const decisionTrigger = useRef(null);
  const detailsTrigger = useRef(null);
  const pending = useRef(false);
  const noteId = useId();
  const loadKey = JSON.stringify([status, targetType, offset, reload]);
  const current = page?.key === loadKey ? page : null;
  const loading = !current;
  const items = current?.items || [];
  const item = items.find((entry) => entry.id === active);

  useEffect(() => {
    const controller = new AbortController();
    api.get('/moderation/admin/reports', {
      params: { status, offset, limit: pageSize, ...(targetType ? { targetType } : {}) },
      signal: controller.signal,
    }).then(({ data }) => {
      if (!controller.signal.aborted) setPage({ key: loadKey, items: Array.isArray(data?.items) ? data.items : [], hasMore: data?.hasMore === true });
    }).catch((responseError) => {
      if (!controller.signal.aborted) setPage({ key: loadKey, error: moderationError(responseError, 'Não foi possível carregar as denúncias.') });
    });
    return () => controller.abort();
  }, [loadKey, status, targetType, offset]);

  function changeFilter(update, value) {
    update(value); setOffset(0); setActive(null); setFeedback('');
  }

  function openDecision(event, action) {
    decisionTrigger.current = event.currentTarget;
    setDecision({ action, reportId: item.id }); setNote(''); setDecisionError(''); setFeedback('');
  }

  async function saveDecision(event) {
    event.preventDefault();
    if (!decision || pending.current) return;
    if (!note.trim()) {
      setDecisionError('Registre o motivo da decisão.');
      noteRef.current?.focus();
      return;
    }
    pending.current = true;
    setBusy(true); setDecisionError('');
    try {
      await api.patch('/moderation/admin/reports/' + encodeURIComponent(decision.reportId), { action: decision.action, note: note.trim() });
      setDecision(null); setActive(null); setOffset(0);
      setFeedback('Decisão registrada.');
      setReload((value) => value + 1);
    } catch (responseError) {
      setDecisionError(moderationError(responseError, 'Não foi possível salvar a decisão.'));
    } finally { pending.current = false; setBusy(false); }
  }

  return (
    <div className="ip-ms-admin">
      <div className="ip-admin-card ip-ms-admin-filters" aria-label="Filtros das denúncias" role="group">
        <label>Situação
          <select aria-label="Situação" value={status} onChange={(event) => changeFilter(setStatus, event.target.value)}>
            {Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            <option value="all">Todas as situações</option>
          </select>
        </label>
        <label>Tipo de conteúdo
          <select aria-label="Tipo de conteúdo" value={targetType} onChange={(event) => changeFilter(setTargetType, event.target.value)}>
            <option value="">Todos os tipos</option>
            {Object.entries(reportTargetLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <AdminButton disabled={loading} onClick={() => setReload((value) => value + 1)}>Atualizar</AdminButton>
      </div>
      {feedback ? <p className="ip-ms-feedback" role="status">{feedback}</p> : null}
      <div className="ip-ms-admin-layout">
        <AdminTable label="Denúncias recebidas" columns={['Denúncia', 'Motivo', 'Situação']}
          rows={items.map((entry) => ({
            id: entry.id, title: 'Analisar denúncia #' + entry.id,
            cells: [<span className="ip-ms-report-label"><strong>{entry.targetLabel || (reportTargetLabels[entry.targetType] + ' #' + entry.targetId)}</strong>
              <small>{dateLabel(entry.createdAt)}</small></span>,
              reportReasonLabels[entry.reason] || 'Outro motivo',
              <AdminBadge status={entry.status}>{statusLabels[entry.status] || 'Desconhecida'}</AdminBadge>],
          }))}
          selected={active}
          onSelect={(id) => {
            detailsTrigger.current = document.activeElement;
            setActive(id);
            scrollAdminDetail('ip-ms-report-detail');
          }}
          loading={loading} error={current?.error} onRetry={() => setReload((value) => value + 1)}
          empty="Nenhuma denúncia nesses filtros."
          footer={offset > 0 || current?.hasMore ? (
            <div className="ip-ms-page-buttons">
              <AdminButton disabled={!offset || loading} onClick={() => { setActive(null); setOffset(Math.max(0, offset - pageSize)); }}>Voltar</AdminButton>
              <span>Página {Math.floor(offset / pageSize) + 1}</span>
              <AdminButton disabled={!current?.hasMore || loading} onClick={() => { setActive(null); setOffset(offset + pageSize); }}>Próxima</AdminButton>
            </div>
          ) : null}
        />
        {item ? <AdminDetail id="ip-ms-report-detail" title={'Denúncia #' + item.id} onClose={() => {
          setActive(null); detailsTrigger.current?.focus({ preventScroll: true });
        }}>
          <AdminFacts facts={[
            ['Conteúdo', item.targetLabel || (reportTargetLabels[item.targetType] + ' #' + item.targetId)],
            ['Tipo', reportTargetLabels[item.targetType]], ['Motivo', reportReasonLabels[item.reason]],
            ['Enviada em', dateLabel(item.createdAt)], ['Visibilidade', item.targetHidden ? 'Oculto pela moderação' : 'Sem ocultação pela moderação'],
            ['Situação', statusLabels[item.status]],
          ]} />
          {item.targetPreview ? <div className="ip-ms-admin-copy"><strong>Prévia do conteúdo</strong><p>{item.targetPreview}</p></div> : null}
          {item.targetExists === false ? <p className="ip-admin-muted">O conteúdo já não está disponível.</p> : null}
          <div className="ip-ms-admin-copy"><strong>Relato enviado</strong><p>{item.details || 'Nenhum detalhe adicional informado.'}</p></div>
          {item.decidedAt ? <p className="ip-admin-muted">Última decisão: {dateLabel(item.decidedAt)}{item.note ? ' · ' + item.note : ''}</p> : null}
          <div className="ip-ms-buttons ip-ms-admin-actions">
            {item.status === 'open' ? <AdminButton aria-haspopup="dialog" onClick={(event) => openDecision(event, 'dismiss')}>Arquivar denúncia</AdminButton> : null}
            {item.targetExists !== false && !item.targetHidden && item.status === 'open' ? <AdminButton tone="danger" aria-haspopup="dialog" onClick={(event) => openDecision(event, 'hide')}>Ocultar conteúdo</AdminButton> : null}
            {item.targetExists !== false && item.targetHidden && item.action === 'hide' ? <AdminButton aria-haspopup="dialog" onClick={(event) => openDecision(event, 'restore')}>Restaurar visibilidade</AdminButton> : null}
          </div>
        </AdminDetail> : <AdminDetail title="Análise da denúncia"><p className="ip-admin-muted">Selecione uma denúncia para conferir os detalhes antes de decidir.</p></AdminDetail>}
      </div>
      {decision ? <ModerationDialog title={actions[decision.action].title} initialFocusRef={noteRef} returnFocusRef={decisionTrigger} busy={busy}
        onClose={() => setDecision(null)}>
        <form className="ip-ms-form" onSubmit={saveDecision} aria-busy={busy || undefined} noValidate>
          <p>{actions[decision.action].details}</p>
          <label htmlFor={noteId}>Nota interna
            <textarea ref={noteRef} id={noteId} maxLength={500} rows={4} value={note} required disabled={busy}
              aria-invalid={decisionError && !note.trim() ? true : undefined} aria-describedby={decisionError ? noteId + '-error' : undefined}
              onChange={(event) => { setNote(event.target.value); setDecisionError(''); }} />
          </label>
          {decisionError ? <p className="ip-ms-error" role="alert" id={noteId + '-error'}>{decisionError}</p> : null}
          <div className="ip-ms-dialog-buttons">
            <button className="ip-ms-button" type="button" disabled={busy} onClick={() => setDecision(null)}>Cancelar</button>
            <button className="ip-ms-button ip-ms-button--primary" type="submit" disabled={busy}>
              {busy ? 'Salvando…' : 'Confirmar decisão'}
            </button>
          </div>
        </form>
      </ModerationDialog> : null}
    </div>
  );
}
