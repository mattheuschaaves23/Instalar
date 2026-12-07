import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { formatShortDate } from '../../utils/formatters';
import { formatStarRating, installerRating, starFillPercent } from '../../utils/installerRating';
import Icone from '../Layout/Icone';
import { useSubscription } from '../../contexts/SubscriptionContext';
import { planLinkLabel } from '../../utils/storePlanCopy';
import './Reviews.css';
import { ModerationActions } from '../Moderation/Moderation';

const ratingFilters = ['all', 5, 4, 3, 2, 1];
const REVIEWS_REFRESH_INTERVAL = 30000;
const EMPTY_LIST = [];

function RatingStars({ value, tamanho = 16 }) {
  const star = 'm12 3.8 2.45 4.95 5.47.8-3.96 3.86.94 5.45L12 16.28l-4.9 2.58.94-5.45L4.08 9.55l5.47-.8z';
  return (
    <span className="av-estrelas" aria-label={`${formatStarRating(value)} de 5 estrelas`} role="img">
      {Array.from({ length: 5 }, (_, index) => {
        const fill = starFillPercent(value, index);
        return (
          <svg aria-hidden="true" height={tamanho} key={index} viewBox="0 0 24 24" width={tamanho}>
            <path className="av-estrela-fundo" d={star} />
            {fill > 0 ? <path className="av-estrela-cheia" d={star} style={fill < 100 ? { clipPath: `inset(0 ${100 - fill}% 0 0)` } : undefined} /> : null}
          </svg>
        );
      })}
    </span>
  );
}

function iniciais(nome) {
  const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] || '') + (partes.length > 1 ? partes.at(-1)[0] : '')).toLocaleUpperCase('pt-BR') || 'C';
}

function formatPercent(value) {
  const amount = Number(value || 0);
  return `${amount > 0 ? '+' : ''}${amount}%`;
}

function formatMonthLabel(monthKey) {
  const date = new Date(`${monthKey || ''}-02T12:00:00`);

  if (Number.isNaN(date.getTime())) {
    return monthKey || '-';
  }

  return new Intl.DateTimeFormat('pt-BR', { month: 'short' }).format(date).replace('.', '');
}

// Denunciar e bloquear ficam atras de "..." no canto do cartao: a avaliacao e o conteudo, a moderacao e excecao.
function ReviewMenu({ nome, children }) {
  const [aberto, setAberto] = useState(false);
  const raizRef = useRef(null);
  const botaoRef = useRef(null);

  useEffect(() => {
    if (!aberto) return undefined;
    const fora = (event) => {
      if (!raizRef.current?.contains(event.target)) setAberto(false);
    };
    const esc = (event) => {
      if (event.key === 'Escape' && !raizRef.current?.querySelector('dialog[open]')) {
        setAberto(false);
        botaoRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [aberto]);

  return (
    <div className="av-mais" ref={raizRef}>
      <button aria-expanded={aberto} aria-label={`Mais ações da avaliação de ${nome}`} className="tl-botao tl-botao--quieto tl-botao--icone"
        onClick={() => setAberto(!aberto)} ref={botaoRef} type="button">
        <Icone nome="pontos" />
      </button>
      <div className="av-menu" hidden={!aberto}>{children}</div>
    </div>
  );
}

function ReviewsLoadingState() {
  return (
    <section aria-busy="true" className="tl-pagina av-pagina">
      <header className="tl-cabecalho">
        <div><h1 className="tl-titulo">Avaliações</h1></div>
      </header>
      <p className="tl-so-leitor" role="status">Carregando avaliações…</p>
      <div aria-hidden="true" className="tl-cartao av-resumo">
        <div className="av-nota"><span className="tl-osso" style={{ width: 84, height: 48 }} /><span className="tl-osso" style={{ width: 140, height: 16 }} /></div>
      </div>
      <div aria-hidden="true" className="av-lista">
        {[0, 1, 2].map((item) => (
          <div className="tl-cartao av-item" key={item}>
            <span className="tl-osso" style={{ width: '45%', height: 20 }} />
            <span className="tl-osso" style={{ width: 96, height: 16 }} />
            <span className="tl-osso" style={{ width: '100%', height: 40 }} />
          </div>
        ))}
      </div>
    </section>
  );
}

export default function ReviewsDashboard() {
  const { isPro } = useSubscription();
  const isReviewsMountedRef = useRef(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterRating, setFilterRating] = useState('all');

  const loadReviews = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
    }

    try {
      const response = await api.get('/users/reviews-dashboard');

      if (isReviewsMountedRef.current) {
        setData(response.data);
        setLoadError('');
      }
    } catch (error) {
      if (!silent && isReviewsMountedRef.current) {
        setLoadError(error.response?.data?.error || 'Não foi possível carregar as avaliações.');
      }
    } finally {
      if (!silent && isReviewsMountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let lastAttentionRefreshAt = 0;
    isReviewsMountedRef.current = true;
    loadReviews();

    const refreshSilently = () => loadReviews({ silent: true });
    const refreshAfterAttentionReturn = () => {
      const now = Date.now();

      if (document.hidden || now - lastAttentionRefreshAt < 5000) {
        return;
      }

      lastAttentionRefreshAt = now;
      refreshSilently();
    };
    const refreshWhenVisible = () => {
      if (!document.hidden) {
        refreshAfterAttentionReturn();
      }
    };
    const interval = setInterval(() => {
      if (!document.hidden) {
        refreshSilently();
      }
    }, REVIEWS_REFRESH_INTERVAL);

    window.addEventListener('focus', refreshAfterAttentionReturn);
    document.addEventListener('visibilitychange', refreshWhenVisible);

    return () => {
      isReviewsMountedRef.current = false;
      clearInterval(interval);
      window.removeEventListener('focus', refreshAfterAttentionReturn);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [loadReviews]);

  const summary = data?.summary || {};
  const reviews = data?.reviews || EMPTY_LIST;
  const distribution = data?.rating_distribution || EMPTY_LIST;
  const monthlySeries = data?.monthly_series || EMPTY_LIST;
  const maxMonthlyCount = useMemo(
    () => Math.max(1, ...monthlySeries.map((item) => Number(item.review_count || 0))),
    [monthlySeries]
  );
  const filteredReviews = useMemo(() => {
    if (filterRating === 'all') {
      return reviews;
    }

    return reviews.filter((review) => Number(review.rating || 0) === Number(filterRating));
  }, [filterRating, reviews]);

  if (loading) {
    return <ReviewsLoadingState />;
  }

  if (loadError && !data) {
    return (
      <section className="tl-pagina av-pagina">
        <header className="tl-cabecalho">
          <div><h1 className="tl-titulo">Avaliações</h1></div>
        </header>
        <div className="tl-estado" data-estado="erro" role="alert">
          <Icone nome="aviso" tamanho={32} />
          <strong>Não deu para carregar</strong>
          <p>{loadError}</p>
          <button className="tl-botao" onClick={() => loadReviews()} type="button">Tentar de novo</button>
        </div>
      </section>
    );
  }

  const rating = data?.summary ? installerRating(summary) : null;
  const semAvaliacoes = !reviews.length;
  const resumoLinhas = [
    summary.last_review_at ? `Última avaliação em ${formatShortDate(summary.last_review_at)}` : null,
    isPro && summary.review_count ? `${summary.current_month_count || 0} neste mês (${formatPercent(summary.monthly_delta)} vs. mês anterior)` : null,
    isPro && summary.review_count ? `${summary.recent_3_count || 0} nos últimos 3 dias` : null,
    isPro && summary.review_count ? `${summary.comment_rate || 0}% com comentário (${summary.commented_count || 0} relatos escritos)` : null,
  ].filter(Boolean);

  return (
    <section className="tl-pagina av-pagina">
      <header className="tl-cabecalho">
        <div>
          <h1 className="tl-titulo">Avaliações</h1>
          <p className="tl-sub">O que os clientes dizem do seu trabalho no perfil público.</p>
        </div>
        <div className="tl-acoes">
          <button aria-label="Atualizar" className="tl-botao tl-botao--quieto tl-botao--icone" onClick={() => loadReviews()} title="Atualizar" type="button">
            <Icone nome="atualizar" />
          </button>
        </div>
      </header>

      <div className="av-topo">
        <section aria-label="Resumo das avaliações" className="tl-cartao av-resumo">
          <div className="av-nota">
            <p className="av-nota-valor"><strong>{rating?.formatted ?? '—'}</strong>{rating ? <span aria-hidden="true"> / 5</span> : null}</p>
            <div className="av-nota-lado">
              {rating ? <RatingStars tamanho={22} value={rating.value} /> : null}
              <span className="av-nota-rotulo">
                {rating ? `${rating.isInitial ? 'Nota inicial' : 'Nota média'} · ${rating.reviewsLabel}` : 'Nota indisponível'}
              </span>
            </div>
          </div>

          {isPro && distribution.length ? (
            <dl aria-label="Notas recebidas" className="av-barras">
              {distribution.map((item) => (
                <div className="av-barra" key={item.rating}>
                  <dt>{item.rating}<span className="tl-so-leitor"> estrelas</span></dt>
                  <dd>
                    <span aria-hidden="true" className="av-barra-trilho"><i style={{ width: `${item.percentage || 0}%` }} /></span>
                    <span className="av-barra-total">{item.review_count || 0}</span>
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}

          {resumoLinhas.length ? (
            <ul className="av-resumo-linhas">
              {resumoLinhas.map((linha) => <li key={linha}>{linha}</li>)}
            </ul>
          ) : null}

          {data?.profile?.id ? (
            <Link className="tl-linha av-perfil" to={`/installers/${data.profile.id}`}>
              <Icone className="av-perfil-icone" nome="pessoa" />
              <span className="tl-linha-texto"><strong>Ver perfil público</strong><span className="tl-apoio">É onde os clientes leem estas avaliações</span></span>
              <Icone className="tl-seta" nome="seta" tamanho={18} />
            </Link>
          ) : null}
        </section>

        {isPro && monthlySeries.length ? (
          <section className="tl-cartao av-meses">
            <h2 className="tl-bloco-titulo">Avaliações por mês</h2>
            <p className="tl-apoio">Últimos 6 meses</p>
            <div className="av-meses-grafico">
              {monthlySeries.map((item) => {
                const height = Math.max(4, (Number(item.review_count || 0) / maxMonthlyCount) * 100);
                return (
                  <div className="av-mes" key={item.month}>
                    <strong>{item.review_count || 0}</strong>
                    <span aria-hidden="true" className="av-mes-trilho"><i style={{ height: `${height}%` }} /></span>
                    <small>{formatMonthLabel(item.month)}</small>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
      </div>

      <section aria-labelledby="av-lista-titulo" className="av-historico">
        <div className="av-historico-topo">
          <h2 className="tl-bloco-titulo" id="av-lista-titulo">{semAvaliacoes ? 'Comentários dos clientes' : `Comentários (${reviews.length})`}</h2>
          {isPro && !semAvaliacoes ? (
            <button aria-controls="av-filtros" aria-expanded={filtersOpen} className="tl-botao tl-botao--pequeno" onClick={() => setFiltersOpen(!filtersOpen)} type="button">
              <Icone nome="filtro" tamanho={18} />
              {filterRating === 'all' ? 'Filtrar' : `Nota ${filterRating}`}
            </button>
          ) : null}
        </div>

        {isPro && filtersOpen && !semAvaliacoes ? (
          <div aria-label="Filtrar por nota" className="av-filtros" id="av-filtros" role="group">
            {ratingFilters.map((item) => (
              <button aria-pressed={filterRating === item} className="tl-botao tl-botao--pequeno" key={item} onClick={() => setFilterRating(item)} type="button">
                {item === 'all' ? 'Todas' : `${item} ${item === 1 ? 'estrela' : 'estrelas'}`}
              </button>
            ))}
          </div>
        ) : null}

        {filteredReviews.length ? (
          <ul className="tl-cartao av-lista">
            {filteredReviews.map((review) => {
              const nome = review.reviewer_name || 'Cliente verificado';
              return (
                <li className="av-item" key={review.id || `${review.reviewer_name}-${review.created_at}`}>
                  <div className="av-item-topo">
                    <span aria-hidden="true" className="tl-avatar">{iniciais(nome)}</span>
                    <div className="av-item-quem">
                      <strong className="av-item-nome">{nome}</strong>
                      <span className="tl-apoio">{review.reviewer_region || 'Região não informada'}</span>
                    </div>
                    <ReviewMenu nome={nome}>
                      <ModerationActions targetType="review" targetId={review.id} authenticated
                        canBlock={Boolean(review.can_block_author)} onBlocked={() => { toast.success('Conta bloqueada.'); void loadReviews({ silent: true }); }} />
                    </ReviewMenu>
                  </div>
                  <p className="av-item-nota">
                    <RatingStars tamanho={16} value={review.rating} />
                    <time className="tl-apoio" dateTime={review.created_at}>{formatShortDate(review.created_at)}</time>
                  </p>
                  <p className={review.comment ? 'av-item-texto' : 'av-item-texto is-vazio'}>{review.comment || 'Avaliação enviada sem comentário adicional.'}</p>
                </li>
              );
            })}
          </ul>
        ) : semAvaliacoes ? (
          <div className="tl-estado" data-estado="vazio">
            <Icone nome="estrela" tamanho={32} />
            <strong>Você ainda não recebeu avaliações</strong>
            <p>Quando um cliente avaliar um serviço concluído, a nota e o comentário aparecem aqui.</p>
          </div>
        ) : (
          <div className="tl-estado" data-estado="vazio">
            <Icone nome="filtro" tamanho={32} />
            <strong>Nenhuma avaliação nesse filtro</strong>
            <p>Não há avaliações com essa nota.</p>
            <button className="tl-botao" onClick={() => setFilterRating('all')} type="button">Ver todas</button>
          </div>
        )}
      </section>

      {!isPro ? (
        <p className="tl-plano-linha">
          <span>O plano Pro libera evolução dos últimos 6 meses, comparação mensal, distribuição de notas e estatísticas de comentários.</span>
          <Link to="/subscription">{planLinkLabel('Ver plano Pro')}</Link>
        </p>
      ) : null}
    </section>
  );
}
