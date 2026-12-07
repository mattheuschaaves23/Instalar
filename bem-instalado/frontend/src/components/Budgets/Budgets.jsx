import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Capacitor } from '@capacitor/core';
import toast from 'react-hot-toast';
import api from '../../services/api';
import PaginationControls from '../Layout/PaginationControls';
import { notifyPanelBadgeCountsChanged } from '../Layout/panelBadgeCounts';
import { formatCurrency, formatDateTime, formatStatusLabel } from '../../utils/formatters';
import { useSubscription } from '../../contexts/SubscriptionContext';
import { installmentInfo, installmentAmountLabel, installmentConditionsLabel } from '../../../../shared/installmentTerms.mjs';
import {
  BUDGET_DATE_PERIODS, BUDGET_FILTERS, canCompleteBudget, formatBudgetDate, formatShortCurrency, getBudgetCounts,
  getBudgetDateRange, getMonthlySummary, getVisibleBudgets, groupBudgetsByMonth,
} from './budgetListView';
import { planLinkLabel } from '../../utils/storePlanCopy';
import { exportErrorMessage, exportFile } from '../../utils/exportFile';
import { openBudgetWhatsApp } from '../../utils/budgetWhatsApp';
import { isNativeStoreApp } from '../../utils/nativePlatform';
import Icone from '../Layout/Icone';
import './Budgets.css';
import './Lista.css';

const BUDGETS_PER_PAGE = 6;
const DEFAULT_DATE_FILTER = { period: 'all', from: '', to: '' };
const SORT_LABELS = { newest: 'Mais recentes', oldest: 'Mais antigos', highest: 'Maior valor', lowest: 'Menor valor' };

function formatToDatetimeLocal(date) {
  const safe = date instanceof Date ? date : new Date(date);
  const year = safe.getFullYear();
  const month = String(safe.getMonth() + 1).padStart(2, '0');
  const day = String(safe.getDate()).padStart(2, '0');
  const hours = String(safe.getHours()).padStart(2, '0');
  const minutes = String(safe.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

const STATUS_VIEW = {
  draft: { icone: 'rascunho', tom: undefined },
  pending: { icone: 'relogio', tom: 'atencao' },
  approved: { icone: 'certoCirculo', tom: 'bom' },
  rejected: { icone: 'recusado', tom: 'ruim' },
};

function BudgetActions({ budget, busy, onApprove, onReject, onDownload, onWhatsApp }) {
  const [expanded, setExpanded] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const menuId = useId();

  useLayoutEffect(() => {
    if (!expanded) return undefined;
    const root = rootRef.current;
    const panel = panelRef.current;
    const trigger = triggerRef.current;
    const dock = root.closest('.ref-panel-main')?.querySelector('.ref-panel-bottom-nav');
    const fitMenu = () => {
      const anchor = trigger.getBoundingClientRect();
      const dockBox = dock?.getBoundingClientRect();
      const bottom = dockBox?.height ? Math.min(window.innerHeight, dockBox.top) : window.innerHeight;
      const below = Math.max(0, bottom - anchor.bottom - 8);
      const above = Math.max(0, anchor.top - 8);
      const openUp = panel.scrollHeight > below && above > below;
      panel.dataset.openUp = String(openUp);
      panel.style.setProperty('--budget-menu-max-height', `${openUp ? above : below}px`);
    };
    fitMenu();
    root.addEventListener('toggle', fitMenu, true);
    window.addEventListener('resize', fitMenu);
    return () => {
      root.removeEventListener('toggle', fitMenu, true);
      window.removeEventListener('resize', fitMenu);
    };
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return undefined;
    const dismissOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) setExpanded(false);
    };
    const dismissEscape = (event) => {
      if (event.key === 'Escape') {
        setExpanded(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('keydown', dismissEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
      document.removeEventListener('keydown', dismissEscape);
    };
  }, [expanded]);

  if (budget.status === 'draft') return canCompleteBudget(budget)
    ? <Link className="tl-botao tl-botao--bloco" to={`/budgets/${budget.id}/complete`}>Completar orçamento</Link>
    : <span className="tl-apoio ol-encerrado">Pedido encerrado</span>;

  const runAction = (action) => {
    setExpanded(false);
    triggerRef.current?.focus();
    action(budget.id);
  };
  // Uma acao visivel por orcamento (a proxima etapa); o resto fica no menu.
  const canEdit = !budget.source_service_request_id && ['pending', 'rejected'].includes(budget.status);
  const editIsMain = budget.status === 'rejected' && canEdit;

  return <>
    {budget.status === 'pending' ? (
      <button className="tl-botao" disabled={busy} onClick={() => onApprove(budget.id)} type="button">
        Aprovar e agendar
      </button>
    ) : null}
    {budget.status === 'approved' ? <button className="tl-botao" onClick={() => onDownload(budget.id)} type="button"><Icone nome="baixar" tamanho={18} />Baixar PDF</button> : null}
    {editIsMain ? <Link className="tl-botao" to={`/budgets/${budget.id}/edit`}>Editar orçamento</Link> : null}
    <div className="ol-mais" ref={rootRef}>
      <button className="tl-botao tl-botao--quieto tl-botao--icone" type="button" aria-label={`Mais ações do orçamento #${budget.id}`}
        aria-expanded={expanded} aria-controls={expanded ? menuId : undefined} ref={triggerRef} onClick={() => setExpanded(!expanded)}>
        <Icone nome="pontos" />
      </button>
      {expanded ? (
        <div id={menuId} className="ol-menu" ref={panelRef}>
          <details className="ol-menu-detalhes">
            <summary>Ver detalhes</summary>
            <div>
              <p className="ol-menu-cliente">{budget.client_name || 'Cliente não informado'}</p>
              <p>Criado em {formatDateTime(budget.created_at)}</p>
              {budget.source_service_request_id ? <p>Pedido do InstalarPro #{budget.source_service_request_id}</p> : null}
              <p>{installmentAmountLabel(installmentInfo(budget))}</p>
              {budget.installment_enabled ? <p>{installmentConditionsLabel(installmentInfo(budget))}</p> : null}
            </div>
          </details>
          {budget.client_id ? (
            <Link to={`/clients?editar=${budget.client_id}&origem=orcamentos`}>
              {budget.client_profile_complete === false ? <><span>Completar cadastro</span><span className="tl-apoio ol-menu-nota">Cadastro incompleto</span></> : 'Editar cadastro'}
            </Link>
          ) : null}
          {canEdit && !editIsMain ? <Link to={`/budgets/${budget.id}/edit`}>Editar orçamento</Link> : null}
          {budget.status !== 'approved' ? <button onClick={() => runAction(onDownload)} type="button">Baixar PDF</button> : null}
          <button onClick={() => runAction(onWhatsApp)} type="button">Enviar no WhatsApp</button>
          {budget.status === 'pending' ? <button disabled={busy} onClick={() => runAction(onReject)} type="button">Rejeitar</button> : null}
        </div>
      ) : null}
    </div>
  </>;
}

// Soma do grupo como aparece na pagina (rascunho nao tem valor).
const groupTotal = (group) => group.budgets.reduce((sum, budget) => sum + (budget.status === 'draft' ? 0 : Number(budget.total_amount) || 0), 0);

export default function Budgets() {
  const [params] = useSearchParams();
  const requestedBudget = params.get('orcamento');
  const initialQuery = /^[1-9]\d{0,9}$/.test(requestedBudget || '') ? '#' + requestedBudget : '';
  const [budgets, setBudgets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState(initialQuery);
  const [sort, setSort] = useState('newest');
  const [dateFilter, setDateFilter] = useState(DEFAULT_DATE_FILTER);
  const dateErrorId = useId();
  const filtersId = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [approvalDraft, setApprovalDraft] = useState({ budgetId: null, scheduleDate: '' });
  const [mutatingBudgetId, setMutatingBudgetId] = useState(null);
  const pdfExporting = useRef(false);
  const { isPro, planAccess } = useSubscription();

  const loadBudgets = async () => {
    try {
      const response = await api.get('/budgets', { params: { include_drafts: true } });
      setBudgets(response.data);
      setLoadError('');
    } catch (error) {
      setLoadError(error.response?.data?.error || 'Não foi possível carregar orçamentos.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBudgets();
  }, []);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
      setStatus('all');
      setDateFilter(DEFAULT_DATE_FILTER);
      setCurrentPage(1);
    }
  }, [initialQuery]);

  const openApprovalModal = (budgetId) => {
    const suggestedDate = new Date();
    suggestedDate.setDate(suggestedDate.getDate() + 1);
    suggestedDate.setHours(9, 0, 0, 0);

    setApprovalDraft({
      budgetId,
      scheduleDate: formatToDatetimeLocal(suggestedDate),
    });
  };

  const closeApprovalModal = () => {
    setApprovalDraft({ budgetId: null, scheduleDate: '' });
  };

  const approveBudget = async () => {
    if (mutatingBudgetId) return;
    if (!approvalDraft.budgetId || !approvalDraft.scheduleDate) {
      toast.error('Escolha a data e a hora da instalação.');
      return;
    }

    setMutatingBudgetId(approvalDraft.budgetId);
    try {
      await api.put(`/budgets/${approvalDraft.budgetId}/approve`, {
        schedule_date: `${approvalDraft.scheduleDate.replace('T', ' ')}:00`,
      });
      toast.success('Orçamento aprovado e enviado para agenda.');
      setCurrentPage(1);
      closeApprovalModal();
      await loadBudgets();
      notifyPanelBadgeCountsChanged();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Não foi possível aprovar o orçamento.');
    } finally {
      setMutatingBudgetId(null);
    }
  };

  const rejectBudget = async (budgetId) => {
    if (mutatingBudgetId) return;
    setMutatingBudgetId(budgetId);
    try {
      await api.put(`/budgets/${budgetId}/reject`);
      toast.success('Orçamento rejeitado.');
      await loadBudgets();
      notifyPanelBadgeCountsChanged();
    } catch (error) {
      toast.error(error.response?.data?.error || 'Não foi possível rejeitar o orçamento.');
    } finally {
      setMutatingBudgetId(null);
    }
  };

  const openWhatsapp = async (budgetId) => {
    const tab = Capacitor.isNativePlatform() ? null : window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    try {
      const response = await api.get(`/budgets/${budgetId}/whatsapp`);
      await openBudgetWhatsApp(response.data.link, tab);
    } catch (error) {
      tab?.close();
      toast.error(error.response?.data?.error || 'Não foi possível abrir o WhatsApp.');
    }
  };

  const downloadPdf = async (budgetId) => {
    if (pdfExporting.current) return;
    pdfExporting.current = true;
    try {
      const response = await api.get(`/budgets/${budgetId}/pdf`, { responseType: 'blob' });
      const { saved } = await exportFile(response.data, `orcamento-${budgetId}.pdf`, 'application/pdf');
      if (saved && isNativeStoreApp()) toast.success('PDF salvo no local escolhido.');
    } catch (error) {
      toast.error(await exportErrorMessage(error, 'Não foi possível baixar o PDF. Tente novamente.'));
    } finally {
      pdfExporting.current = false;
    }
  };

  const counts = useMemo(() => getBudgetCounts(budgets), [budgets]);
  const exactId = initialQuery && query.trim() === initialQuery ? requestedBudget : null;
  const { from: dateFrom, to: dateTo, invalid: invalidDateRange } = getBudgetDateRange(dateFilter);
  const visibleBudgets = useMemo(
    () => getVisibleBudgets(budgets, { status, query, sort, exactId, dateFrom, dateTo }),
    [budgets, status, query, sort, exactId, dateFrom, dateTo],
  );
  const totalPages = Math.max(1, Math.ceil(visibleBudgets.length / BUDGETS_PER_PAGE));
  const normalizedPage = Math.min(currentPage, totalPages);
  const start = (normalizedPage - 1) * BUDGETS_PER_PAGE;
  const paginatedBudgets = visibleBudgets.slice(start, start + BUDGETS_PER_PAGE);
  const monthlySummary = useMemo(() => getMonthlySummary(budgets), [budgets]);
  const pageGroups = sort === 'newest' || sort === 'oldest'
    ? groupBudgetsByMonth(paginatedBudgets)
    : [{ key: 'todos', label: null, budgets: paginatedBudgets }];
  const budgetLimit = planAccess?.limits?.monthly_budgets;
  const budgetsUsed = Number(planAccess?.usage?.monthly_budgets || 0);

  const changeStatus = (value) => {
    setStatus(value);
    setCurrentPage(1);
  };

  const changeDateFilter = (change) => {
    setDateFilter((current) => ({ ...current, ...change }));
    setCurrentPage(1);
  };

  const toggleMonth = (month, active) => {
    setDateFilter(active ? DEFAULT_DATE_FILTER : { period: 'custom', from: month.from, to: month.to });
    setCurrentPage(1);
  };

  const clearFilters = () => {
    setQuery('');
    setDateFilter(DEFAULT_DATE_FILTER);
    changeStatus('all');
  };

  const statusLabel = BUDGET_FILTERS.find((filter) => filter.value === status)?.label;
  const activeFilters = (status !== 'all' ? 1 : 0) + (dateFilter.period !== DEFAULT_DATE_FILTER.period ? 1 : 0);
  const filtersVisible = filtersOpen || dateFilter.period === 'custom';

  return (
    <section className="tl-pagina ol-pagina" aria-labelledby="budget-list-title">
      <header className="tl-cabecalho ol-cabecalho">
        <div><h1 className="tl-titulo" id="budget-list-title">Orçamentos</h1></div>
        <div className="tl-acoes">
          <Link aria-label="Ver agenda" className="tl-botao tl-botao--quieto tl-botao--pequeno" to="/agenda">
            <Icone nome="agenda" tamanho={18} /><span aria-hidden="true">Agenda</span>
          </Link>
        </div>
      </header>

      <div className="ol-resumo">
        <Link className="tl-botao tl-botao--primario tl-botao--bloco ol-novo" to="/budgets/new">
          <Icone nome="mais" />
          <span>Novo orçamento</span>
        </Link>
        {loading ? (
          <div aria-hidden="true" className="tl-cartao ol-meses is-skeleton"><span className="tl-osso" /><span className="tl-osso" /><span className="tl-osso" /></div>
        ) : null}
        {!loading && !loadError && budgets.length ? (
          <ul aria-label="Orçado por mês" className="tl-cartao ol-meses">
            {monthlySummary.map((month) => {
              const active = dateFilter.period === 'custom' && dateFilter.from === month.from && dateFilter.to === month.to;
              return (
                <li key={month.key}>
                  <button aria-pressed={active} className="ol-mes" onClick={() => toggleMonth(month, active)} type="button">
                    <span className="ol-mes-nome">{month.label}</span>
                    <strong className="ol-mes-total" title={formatCurrency(month.total)}>
                      <span aria-hidden="true">{formatShortCurrency(month.total)}</span>
                      <span className="tl-so-leitor">{month.longLabel}: {formatCurrency(month.total)} orçados</span>
                    </strong>
                    <span className="ol-mes-detalhe">
                      {month.count} {month.count === 1 ? 'orçamento' : 'orçamentos'}
                      {month.approvedTotal ? <span className="ol-mes-aprovado"> <span aria-hidden="true">·</span> {formatShortCurrency(month.approvedTotal)}<span className="tl-so-leitor"> ({formatCurrency(month.approvedTotal)})</span> aprovados</span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      <div className="ol-ferramentas" data-filters={filtersVisible ? 'open' : 'closed'}>
        <label className="ol-busca">
          <Icone nome="busca" />
          <span className="tl-so-leitor">Buscar por cliente ou número</span>
          <input placeholder="Buscar por cliente ou número" type="search" value={query}
            onChange={(event) => { setQuery(event.target.value); setCurrentPage(1); }} />
        </label>
        <div className="ol-ferramentas-botoes">
          <button aria-controls={filtersId} aria-expanded={filtersVisible} className="tl-botao tl-botao--pequeno" onClick={() => setFiltersOpen(!filtersOpen)} type="button">
            <Icone nome="filtro" tamanho={18} /><span>Filtrar</span>{activeFilters ? <span className="ol-contador">{activeFilters}</span> : null}
          </button>
          <label className="tl-botao tl-botao--pequeno ol-ordenar">
            <Icone nome="ordenar" tamanho={18} />
            <span aria-hidden="true">{sort === 'newest' ? 'Ordenar' : SORT_LABELS[sort]}</span>
            <select aria-label="Ordenar orçamentos" value={sort} onChange={(event) => { setSort(event.target.value); setCurrentPage(1); }}>
              {Object.entries(SORT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        <div className="tl-cartao ol-filtros" id={filtersId}>
          <div className="ol-filtro">
            <span className="ol-filtro-rotulo" id={`${filtersId}-status`}>Situação</span>
            <div aria-label="Filtrar orçamentos por status" className="ol-situacoes" role="group">
              {BUDGET_FILTERS.map((filter) => (
                <button aria-pressed={status === filter.value} className="tl-botao tl-botao--pequeno" key={filter.value} onClick={() => changeStatus(filter.value)} type="button">
                  <span>{filter.label}</span><span className="ol-situacao-total">{counts[filter.value]}</span>
                </button>
              ))}
            </div>
          </div>
          <label className="ol-filtro">
            <span className="ol-filtro-rotulo">Data de criação</span>
            <span className="ol-select">
              <select value={dateFilter.period} onChange={(event) => changeDateFilter({ period: event.target.value })}>
                {BUDGET_DATE_PERIODS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
              <Icone nome="baixo" tamanho={18} />
            </span>
          </label>
          {dateFilter.period === 'custom' ? (
            <fieldset className="ol-periodo">
              <legend className="tl-so-leitor">Período personalizado</legend>
              <label className="ol-filtro">
                <span className="ol-filtro-rotulo">De</span>
                <input type="date" value={dateFilter.from} onChange={(event) => changeDateFilter({ from: event.target.value })} />
              </label>
              <label className="ol-filtro">
                <span className="ol-filtro-rotulo">Até</span>
                <input aria-describedby={invalidDateRange ? dateErrorId : undefined} aria-invalid={invalidDateRange}
                  type="date" value={dateFilter.to} onChange={(event) => changeDateFilter({ to: event.target.value })} />
              </label>
              {invalidDateRange ? <p className="ol-periodo-erro" id={dateErrorId} role="status">A data final não pode ser anterior à inicial.</p> : null}
            </fieldset>
          ) : null}
        </div>
        {!filtersVisible && activeFilters ? (
          <p className="ol-ativos">
            <span>{[status !== 'all' ? statusLabel : null, dateFilter.period !== 'all' ? BUDGET_DATE_PERIODS.find((item) => item.value === dateFilter.period)?.label : null].filter(Boolean).join(' · ')}</span>
            <button className="ol-limpar" onClick={clearFilters} type="button">Limpar</button>
          </p>
        ) : null}
      </div>

      <div className="ol-corpo">
      {loading ? (
        <div className="ol-lista" role="status">
          <span className="tl-so-leitor">Carregando orçamentos…</span>
          {[0, 1, 2].map((item) => (
            <div aria-hidden="true" className="tl-cartao ol-item" key={item}>
              <span className="tl-osso" style={{ width: '60%', height: 24 }} />
              <span className="tl-osso" style={{ width: '40%', height: 18 }} />
              <span className="tl-osso" style={{ width: 160, height: 44, borderRadius: 999 }} />
            </div>
          ))}
        </div>
      ) : null}
      {loadError ? (
        <div className="tl-estado" data-estado="erro" role="alert">
          <Icone nome="aviso" tamanho={32} />
          <strong>Não deu para carregar</strong>
          <p>{loadError}</p>
          <button className="tl-botao" onClick={loadBudgets} type="button">Tentar novamente</button>
        </div>
      ) : null}

      {paginatedBudgets.length ? (
        <div aria-label="Lista de orçamentos" className="ol-grupos" role="region">
          {pageGroups.map((group) => (
            <section className="ol-grupo" key={group.key}>
              {group.label ? (
                <h2 className="ol-grupo-titulo">
                  <span className="ol-grupo-mes">{group.label}</span>
                  {groupTotal(group) > 0 ? <span className="ol-grupo-total">{formatCurrency(groupTotal(group))}</span> : null}
                </h2>
              ) : null}
              <ul className="ol-lista">
                {group.budgets.map((budget) => {
                  const view = STATUS_VIEW[budget.status] || STATUS_VIEW.draft;
                  const semValor = budget.status === 'draft' || budget.total_amount == null;
                  return (
                    <li className="tl-cartao ol-item" data-status={budget.status} key={budget.id}>
                      <div className="ol-item-topo">
                        <strong className="ol-cliente">{budget.client_name || 'Cliente não informado'}</strong>
                        {semValor ? null : <strong className="ol-valor">{formatCurrency(budget.total_amount)}</strong>}
                      </div>
                      <div className="ol-item-meta">
                        <span className="tl-apoio">Nº {budget.id} <span aria-hidden="true">·</span> {formatBudgetDate(budget.created_at)}</span>
                        <span className="tl-status" data-tom={view.tom}><Icone nome={view.icone} tamanho={16} />{formatStatusLabel(budget.status)}</span>
                      </div>
                      <div className="ol-item-acoes">
                        <BudgetActions budget={budget} busy={Boolean(mutatingBudgetId)}
                          onApprove={openApprovalModal} onReject={rejectBudget} onDownload={downloadPdf} onWhatsApp={openWhatsapp} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : (!loading && !loadError ? (
        <div className="tl-estado" data-estado="vazio">
          <Icone nome="documento" tamanho={32} />
          {budgets.length ? <>
            <strong>Nenhum orçamento encontrado.</strong>
            <p>Nenhum orçamento combina com a busca e os filtros de agora.</p>
            <button className="tl-botao" onClick={clearFilters} type="button">Limpar filtros</button>
          </> : <>
            <strong>Nenhum orçamento cadastrado ainda.</strong>
            <p>Crie o primeiro em poucos passos: cliente, cálculo e envio.</p>
          </>}
        </div>
      ) : null)}

      {!loading && !loadError ? (
        <footer className="tl-plano-linha ol-rodape">
          <p aria-live="polite">{visibleBudgets.length} {visibleBudgets.length === 1 ? 'orçamento' : 'orçamentos'}</p>
          {!isPro && budgetLimit != null ? (
            <p>Plano Grátis: {budgetsUsed} de {budgetLimit} usados neste mês · <Link to="/subscription">{planLinkLabel('Conhecer o Pro')}</Link></p>
          ) : null}
        </footer>
      ) : null}

      <PaginationControls currentPage={normalizedPage} onPageChange={setCurrentPage} totalPages={totalPages} />
      </div>

      {approvalDraft.budgetId ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(4,4,4,0.72)] px-4 backdrop-blur-md">
          <div aria-labelledby="budget-approval-title" aria-modal="true" role="dialog" className="lux-panel w-full max-w-lg p-6 sm:p-7">
            <p className="eyebrow">Aprovação guiada</p>
            <h2 id="budget-approval-title" className="mt-3 text-2xl font-semibold text-[var(--text)]">Agendar instalação</h2>
            <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
              Defina a data e a hora para a instalação antes de aprovar o orçamento.
            </p>

            <label className="mt-6 block">
              <span className="field-label">Data e hora</span>
              <input
                className="field-input"
                disabled={Boolean(mutatingBudgetId)}
                onChange={(event) =>
                  setApprovalDraft((current) => ({ ...current, scheduleDate: event.target.value }))
                }
                type="datetime-local"
                value={approvalDraft.scheduleDate}
              />
            </label>

            <div className="mt-6 flex flex-wrap gap-3">
              <button disabled={Boolean(mutatingBudgetId)} className="gold-button w-full sm:w-auto" onClick={approveBudget} type="button">
                {mutatingBudgetId ? 'Aprovando...' : 'Confirmar aprovação'}
              </button>
              <button disabled={Boolean(mutatingBudgetId)} className="ghost-button w-full sm:w-auto" onClick={closeApprovalModal} type="button">
                Cancelar
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
