// Suporte do instalador (rodada 3, 07/12/2026): central de ajuda em tres niveis.
// Inicio: busca, conversa em andamento, assuntos, perguntas frequentes, ideias e o contato humano no fim.
// Conversa e Ideias abrem como telas de segundo nivel (?ver=conversa | ?ver=ideias), com Voltar.
// Os dados e as chamadas continuam no SupportChat.jsx; aqui e so a apresentacao.
import { EstadoCarregando, EstadoErro, EstadoVazio } from '../Layout/Estado';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { formatDateTime } from '../../utils/formatters';
import { hidesPlans, planLinkLabel } from '../../utils/storePlanCopy';
import Icone from '../Layout/Icone';
import './Suporte.css';

export const ASSUNTOS = [
  { id: 'conta', nome: 'Conta e acesso', icone: 'conta' },
  { id: 'pedidos', nome: 'Oportunidades e pedidos', icone: 'pedido' },
  { id: 'orcamentos', nome: 'Orçamentos e PDF', icone: 'documento' },
  { id: 'agenda', nome: 'Agenda', icone: 'agenda' },
  { id: 'perfil', nome: 'Perfil e avaliações', icone: 'estrela' },
  { id: 'plano', nome: 'Plano e limites', icone: 'cartao' },
];

// Cada resposta descreve o que a tela citada faz hoje. Mudou a tela, muda a resposta.
export const PERGUNTAS = [
  { id: 'senha', assunto: 'conta', pergunta: 'Esqueci minha senha. Como recupero o acesso?',
    resposta: 'Na tela de entrada, toque em “Esqueceu sua senha?” e informe o e-mail do cadastro. Você recebe um link para criar uma senha nova.' },
  { id: 'excluir', assunto: 'conta', pergunta: 'Como vejo meus dados ou excluo minha conta?',
    resposta: 'Em Configurações, no bloco “Privacidade da conta”, ficam “Meus dados” e “Exclusão da conta”.', para: '/settings', rotulo: 'Abrir Configurações' },
  { id: 'interesse', assunto: 'pedidos', pergunta: 'Como recebo pedidos de clientes?',
    resposta: 'Abra o pedido em Oportunidades. Se o cliente autorizou o contato, escolha “Chamar no WhatsApp” ou “Criar orçamento para WhatsApp”. As duas mensagens incluem seu perfil. Sem essa permissão, toque em “Tenho interesse”. Quando o cliente escolher você, o aviso “Você foi escolhido” abrirá o pedido para combinar os detalhes.', para: '/opportunities', rotulo: 'Abrir Oportunidades' },
  { id: 'orcamento', assunto: 'orcamentos', pergunta: 'Como crio e envio um orçamento?',
    resposta: 'Em Orçamentos, toque em “Novo orçamento” e siga as quatro etapas: cliente, cálculo, resumo e salvar. Na lista, “Baixar PDF” gera o arquivo para enviar ao cliente (em “Mais ações”, enquanto o orçamento está pendente).', para: '/budgets', rotulo: 'Abrir Orçamentos' },
  { id: 'agendar', assunto: 'agenda', pergunta: 'Como uma instalação entra na agenda?',
    resposta: 'Na lista de Orçamentos, use “Aprovar e agendar” no orçamento pendente. A instalação aprovada passa a aparecer na Agenda, no dia marcado.', para: '/agenda', rotulo: 'Abrir Agenda' },
  { id: 'perfil', assunto: 'perfil', pergunta: 'Como o cliente vê o meu perfil?',
    resposta: 'Em Meu perfil você vê a sua apresentação do jeito que o cliente vê. Para mudar foto, descrição e portfólio, toque em “Editar perfil”.', para: '/profile', rotulo: 'Abrir Meu perfil' },
  { id: 'avaliacao', assunto: 'perfil', pergunta: 'Recebi uma avaliação ofensiva. O que faço?',
    resposta: 'Em Avaliações, toque nos três pontos do comentário para denunciar. Se continuar com dúvida, fale com o suporte aqui embaixo.', para: '/reviews', rotulo: 'Abrir Avaliações' },
  { id: 'limites', assunto: 'plano', pergunta: 'Onde vejo os limites do meu plano?',
    resposta: 'Em Assinatura aparece o seu plano e quanto você já usou neste mês. Interesses e orçamentos são renovados no primeiro dia de cada mês.', para: '/subscription', rotuloPlano: true },
];

// iPhone (diretrizes 3.1.1 e 3.1.3 da App Store): sem o assunto "Plano e limites" nem a pergunta
// que leva a Assinatura, tela que o iPhone nao abre.
export function assuntosVisiveis(ios = hidesPlans()) {
  return ios ? ASSUNTOS.filter((item) => item.id !== 'plano') : ASSUNTOS;
}

export function perguntasVisiveis(ios = hidesPlans()) {
  return ios ? PERGUNTAS.filter((item) => item.assunto !== 'plano') : PERGUNTAS;
}

const PRIMEIRAS = 5;
const IDEIA_TOM = { done: 'bom', rejected: 'ruim', planned: 'marca' };

function semAcento(texto) {
  return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');
}

function estadoDaConversa(conversation, messages) {
  if (conversation?.status === 'closed') return { rotulo: 'Encerrada', tom: undefined };
  const ultima = messages.at(-1);
  if (ultima?.is_from_admin) return { rotulo: 'Respondida', tom: 'bom' };
  return { rotulo: 'Aguardando resposta', tom: 'atencao' };
}

// "Hoje, 13:31" e "Ontem, 09:10" leem mais rapido que a data inteira; mais antigo que isso, a data completa.
export function quando(valor, agora = new Date()) {
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return '';
  const dia = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diferenca = Math.round((dia(agora) - dia(data)) / 86400000);
  const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(data);
  if (diferenca === 0) return `Hoje, ${hora}`;
  if (diferenca === 1) return `Ontem, ${hora}`;
  return formatDateTime(valor);
}

function Voltar({ onClick }) {
  return (
    <button className="tl-botao tl-botao--quieto tl-voltar" onClick={onClick} type="button">
      <Icone nome="seta" tamanho={18} />Suporte
    </button>
  );
}

function Conversa({ chat, voltar }) {
  const { loading, error, onRetry, messages, messagesEndRef, draft, setDraft, send, sending, canSend, conversation } = chat;
  const estado = messages.length ? estadoDaConversa(conversation, messages) : null;
  // Ao abrir e a cada mensagem nova, a ultima fica a vista (o campo de escrever e fixo embaixo).
  useEffect(() => {
    if (messages.length) messagesEndRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length, messagesEndRef]);
  // Teclado abrindo ou fechando muda a altura da janela: a ultima mensagem volta para a vista.
  useEffect(() => {
    const rolar = () => messagesEndRef.current?.scrollIntoView?.({ block: 'end' });
    const alvo = window.visualViewport || window;
    alvo.addEventListener('resize', rolar);
    return () => alvo.removeEventListener('resize', rolar);
  }, [messagesEndRef]);
  return (
    <section className="tl-pagina sp-pagina sp-pagina--conversa">
      <Voltar onClick={voltar} />
      <header className="tl-cabecalho">
        <div>
          <h1 className="tl-titulo">Conversa com o suporte</h1>
          <p className="tl-sub">Quem responde é a equipe do InstalarPro. A resposta chega aqui e nas notificações.</p>
          {estado ? <p className="sp-conversa-estado"><span className="tl-etiqueta" data-tom={estado.tom}>{estado.rotulo}</span></p> : null}
        </div>
      </header>

      {error ? (
        <EstadoErro onTentar={onRetry} titulo="Não deu para carregar a conversa">{error}</EstadoErro>
      ) : (
        <div aria-busy={loading || undefined} aria-label="Mensagens" className="sp-mensagens" role="log">
          {loading ? (
            <>
              <p className="tl-so-leitor" role="status">Carregando mensagens…</p>
              <span aria-hidden="true" className="tl-osso sp-osso sp-osso--eu" />
              <span aria-hidden="true" className="tl-osso sp-osso" />
            </>
          ) : messages.length === 0 ? (
            <div className="sp-conversa-vazia">
              <Icone nome="conversa" tamanho={32} />
              <strong>Escreva a sua dúvida</strong>
              <p>Conte o que aconteceu e em qual tela. Quanto mais detalhe, mais rápida a resposta.</p>
            </div>
          ) : (
            messages.map((message) => (
              <article className={message.is_from_admin ? 'sp-msg' : 'sp-msg sp-msg--eu'} key={message.id}>
                <p className={message.is_from_admin ? 'sp-msg-quem' : 'tl-so-leitor'}>{message.is_from_admin ? 'Suporte InstalarPro' : 'Você'}</p>
                <p className="sp-msg-texto">{message.body}</p>
                <time className="sp-msg-hora" dateTime={message.created_at}>{quando(message.created_at)}</time>
              </article>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>
      )}

      <form className="support-compose sp-escrever" onSubmit={send}>
        <label className="tl-so-leitor" htmlFor="sp-mensagem">Mensagem para o suporte</label>
        <textarea
          id="sp-mensagem"
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Escreva sua mensagem"
          rows={1}
          value={draft}
        />
        <button aria-label={sending ? 'Enviando' : 'Enviar mensagem'} className="tl-botao tl-botao--primario tl-botao--icone" disabled={sending || !canSend || !draft.trim()} type="submit">
          <Icone nome="enviar" />
        </button>
      </form>
    </section>
  );
}

function Ideias({ ideas, voltar }) {
  const { items, loading, error, onRefresh, form, setForm, onSubmit, sending, categoryLabels, statusLabels } = ideas;
  return (
    <section className="tl-pagina sp-pagina">
      <Voltar onClick={voltar} />
      <header className="tl-cabecalho">
        <div>
          <h1 className="tl-titulo">Sugerir melhoria</h1>
          <p className="tl-sub">Conte o que facilitaria o seu dia. A equipe lê, responde e marca o andamento.</p>
        </div>
      </header>

      <form className="tl-cartao sp-form" onSubmit={onSubmit}>
        <div className="tl-campo">
          <label htmlFor="sp-ideia-titulo">Título</label>
          <input id="sp-ideia-titulo" onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
            placeholder="Ex.: confirmar a visita pelo WhatsApp" type="text" value={form.title} />
        </div>
        <div className="tl-campo">
          <label htmlFor="sp-ideia-categoria">Assunto</label>
          <select id="sp-ideia-categoria" onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))} value={form.category}>
            {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="tl-campo">
          <label htmlFor="sp-ideia-descricao">Como isso ajudaria</label>
          <textarea id="sp-ideia-descricao" onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
            placeholder="Descreva a melhoria e em que momento do trabalho ela faz falta." rows={4} value={form.description} />
        </div>
        <button className="tl-botao tl-botao--primario tl-botao--bloco" disabled={sending} type="submit">
          {sending ? 'Enviando…' : 'Enviar sugestão'}
        </button>
      </form>

      <section aria-labelledby="sp-ideias-titulo" className="tl-secao">
        <div className="tl-secao-topo">
          <h2 className="tl-bloco-titulo" id="sp-ideias-titulo">Suas sugestões</h2>
          <button aria-label="Atualizar sugestões" className="tl-botao tl-botao--quieto tl-botao--icone" disabled={loading} onClick={onRefresh} title="Atualizar" type="button">
            <Icone nome="atualizar" />
          </button>
        </div>
        {loading ? (
          <div aria-busy="true" className="tl-cartao sp-ideia">
            <p className="tl-so-leitor" role="status">Carregando sugestões…</p>
            <span aria-hidden="true" className="tl-osso" style={{ width: '60%', height: 20 }} />
            <span aria-hidden="true" className="tl-osso" style={{ width: '100%', height: 40 }} />
          </div>
        ) : error ? (
          <EstadoErro onTentar={onRefresh} titulo="Não deu para carregar as sugestões">{error}</EstadoErro>
        ) : items.length === 0 ? (
          <EstadoVazio icone="ideia" titulo="Nenhuma sugestão enviada">O que você enviar aparece aqui, com o andamento e a resposta da equipe.</EstadoVazio>
        ) : (
          <ul className="sp-ideias">
            {items.map((idea) => (
              <li className="tl-cartao sp-ideia" key={idea.id}>
                <div className="sp-ideia-topo">
                  <strong>{idea.title}</strong>
                  <span className="tl-etiqueta" data-tom={IDEIA_TOM[idea.status]}>{statusLabels[idea.status] || idea.status}</span>
                </div>
                <p className="sp-ideia-texto">{idea.description}</p>
                <p className="tl-apoio">{categoryLabels[idea.category] || idea.category} <span aria-hidden="true">·</span> {formatDateTime(idea.created_at)}</p>
                {idea.admin_note ? (
                  <div className="sp-ideia-retorno">
                    <strong>Resposta da equipe</strong>
                    <p>{idea.admin_note}</p>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

export default function SupportCentral({ view, changeView, chat, ideas }) {
  const [busca, setBusca] = useState('');
  const [assunto, setAssunto] = useState('');
  const [todas, setTodas] = useState(false);
  const termo = semAcento(busca.trim());
  const assuntos = assuntosVisiveis();
  const perguntas = useMemo(() => perguntasVisiveis().filter((item) => {
    if (termo) return semAcento(`${item.pergunta} ${item.resposta}`).includes(termo);
    return !assunto || item.assunto === assunto;
  }), [termo, assunto]);

  if (view === 'conversa') return <Conversa chat={chat} voltar={() => changeView('')} />;
  if (view === 'ideias') return <Ideias ideas={ideas} voltar={() => changeView('')} />;

  const temConversa = !chat.loading && !chat.error && chat.messages.length > 0;
  const estado = temConversa ? estadoDaConversa(chat.conversation, chat.messages) : null;
  const ultima = temConversa ? chat.messages.at(-1) : null;
  const assuntoAtual = assuntos.find((item) => item.id === assunto);
  const recolhidas = !termo && !assunto && !todas && perguntas.length > PRIMEIRAS;
  const visiveis = recolhidas ? perguntas.slice(0, PRIMEIRAS) : perguntas;
  const ideiasAbertas = ideas.items.filter((item) => ['new', 'reviewing', 'planned'].includes(item.status)).length;

  return (
    <section className="tl-pagina sp-pagina">
      <header className="sp-topo">
        <h1 className="tl-titulo">Como podemos ajudar?</h1>
        <label className="tl-busca">
          <Icone nome="busca" />
          <span className="tl-so-leitor">Buscar ajuda</span>
          <input onChange={(event) => setBusca(event.target.value)} placeholder="Buscar ajuda" type="search" value={busca} />
        </label>
      </header>

      {temConversa && !termo ? (
        <section aria-labelledby="sp-andamento" className="tl-secao">
          <h2 className="tl-bloco-titulo" id="sp-andamento">Seu atendimento</h2>
          <button className="tl-cartao sp-atendimento" onClick={() => changeView('conversa')} type="button">
            <span className="sp-atendimento-topo">
              <span className="tl-etiqueta" data-tom={estado.tom}>{estado.rotulo}</span>
              <time className="tl-apoio" dateTime={ultima.created_at}>{quando(ultima.created_at)}</time>
            </span>
            <span className="sp-atendimento-texto"><b>{ultima.is_from_admin ? 'Suporte: ' : 'Você: '}</b>{ultima.body}</span>
            <span className="tl-link sp-atendimento-acao">Abrir conversa<Icone nome="seta" tamanho={18} /></span>
          </button>
        </section>
      ) : null}

      {!termo ? (
        <section aria-labelledby="sp-assuntos" className="tl-secao">
          <h2 className="tl-bloco-titulo" id="sp-assuntos">Escolha um assunto</h2>
          <div className="sp-assuntos">
            {assuntos.map((item) => (
              <button aria-pressed={assunto === item.id} className="sp-assunto" key={item.id}
                onClick={() => setAssunto(assunto === item.id ? '' : item.id)} type="button">
                <Icone nome={item.icone} tamanho={22} />
                <span>{item.nome}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="sp-perguntas" className="tl-secao">
        <div className="tl-secao-topo">
          <h2 className="tl-bloco-titulo" id="sp-perguntas">
            {termo ? `Resultados para “${busca.trim()}”` : assuntoAtual ? assuntoAtual.nome : 'Perguntas frequentes'}
          </h2>
          {assuntoAtual && !termo ? <button className="tl-link" onClick={() => setAssunto('')} type="button">Ver todas</button> : null}
        </div>
        {perguntas.length ? (
          <div className="tl-cartao tl-cartao--linhas">
            {visiveis.map((item) => (
              <details className="tl-acordeao" key={item.id}>
                <summary>{item.pergunta}<Icone nome="baixo" tamanho={18} /></summary>
                <div className="tl-acordeao-corpo">
                  <p>{item.resposta}</p>
                  {item.para ? <Link className="tl-link" to={item.para}>{item.rotuloPlano ? planLinkLabel('Abrir Assinatura') : item.rotulo}</Link> : null}
                </div>
              </details>
            ))}
            {recolhidas ? (
              <button className="tl-linha sp-ver-todas" onClick={() => setTodas(true)} type="button">
                <span className="tl-linha-texto"><strong>Ver todas as perguntas</strong></span>
                <span className="tl-apoio">{perguntas.length}</span>
                <Icone className="tl-seta" nome="baixo" tamanho={18} />
              </button>
            ) : null}
          </div>
        ) : (
          <EstadoVazio acao={<button className="tl-botao" onClick={() => changeView('conversa')} type="button">Falar com o suporte</button>} icone="busca" titulo="Nada encontrado">Tente outra palavra ou escreva a sua dúvida para o suporte.</EstadoVazio>
        )}
      </section>

      <section aria-labelledby="sp-contato" className="tl-secao">
        <h2 className="tl-bloco-titulo" id="sp-contato">Ainda precisa de ajuda?</h2>
        <div className="tl-cartao tl-cartao--linhas">
          <button className="tl-linha" onClick={() => changeView('conversa')} type="button">
            <span className="tl-linha-icone"><Icone nome="conversa" /></span>
            <span className="tl-linha-texto"><strong>Falar com o suporte</strong><span className="tl-apoio">Uma pessoa da equipe responde por aqui</span></span>
            <Icone className="tl-seta" nome="seta" tamanho={18} />
          </button>
          <button className="tl-linha" onClick={() => changeView('ideias')} type="button">
            <span className="tl-linha-icone"><Icone nome="ideia" /></span>
            <span className="tl-linha-texto"><strong>Sugerir melhoria</strong>
              <span className="tl-apoio">{ideas.loading || ideas.error ? 'Envie ideias e acompanhe a resposta'
                : ideas.items.length ? `${ideas.items.length} ${ideas.items.length === 1 ? 'enviada' : 'enviadas'}, ${ideiasAbertas} em andamento`
                  : 'Envie ideias e acompanhe a resposta'}</span></span>
            <Icone className="tl-seta" nome="seta" tamanho={18} />
          </button>
        </div>
      </section>
    </section>
  );
}
