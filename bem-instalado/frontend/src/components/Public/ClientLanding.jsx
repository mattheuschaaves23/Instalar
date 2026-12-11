// Pagina inicial (lote "pagina inicial", 10/12/2026). Estrutura derivada das paginas iniciais publicas capturadas em
// 10/12 (para-anexar/polimento-home-2026-12-10/referencias): GetNinjas (fila de categorias com icone, busca grande,
// foto com cartao do profissional, passos, numeros, bloco do profissional, rodape em colunas), 99freelas (chamada
// para os dois lados, numeros, "como funciona", depoimentos, rodape em colunas) e Triider (busca e categorias,
// "acompanha seu pedido", avaliacoes com nota, cidades, perguntas frequentes). Nada deles foi copiado alem da
// estrutura: icones, textos e fotos sao nossos. So aparece o que tem dado real: avaliacoes, instaladores, cidades e
// lojas vem da API; numero pequeno nao vira prova (montarResumo); nenhum depoimento inventado.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import api from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import './ClientLanding.css';
import PageMetadata from './PageMetadata';
import BrandImage from '../Layout/BrandImage';
import Icone from '../Layout/Icone';

const REQUEST_PATH = '/cliente';
const CLIENT_LOGIN_PATH = '/cliente/entrar';
const INSTALLER_LOGIN_PATH = '/instalador/entrar';
const INSTALLER_REGISTER_PATH = '/instalador/cadastro';
const STORE_CONTACT_URL =
  'https://api.whatsapp.com/send?phone=5548999816000&text=Ol%C3%A1%2C%20quero%20anunciar%20minha%20loja%20na%20InstalarPro.';
const CONTACT_EMAIL = 'instalaproo@gmail.com';

// Os mesmos ambientes e tipos de papel do pedido (Home.jsx: ROOM_OPTIONS e PAPER_TYPE_OPTIONS).
export const AMBIENTES = [
  { nome: 'Sala', icone: 'sofa' },
  { nome: 'Quarto', icone: 'cama' },
  { nome: 'Cozinha', icone: 'cozinha' },
  { nome: 'Banheiro', icone: 'banheiro' },
  { nome: 'Corredor', icone: 'porta' },
  { nome: 'Comercial', icone: 'loja' },
  { nome: 'Outro ambiente', icone: 'casa' },
];
export const TIPOS_DE_PAPEL = [
  { valor: 'vinyl', nome: 'Vinílico', icone: 'rolo' },
  { valor: 'textured', nome: 'Texturizado', icone: 'textura' },
  { valor: 'adhesive', nome: 'Adesivo', icone: 'adesivo' },
  { valor: 'all', nome: 'Ainda não sei', icone: 'ajuda' },
];
const MAIS_PEDIDOS = [
  { rotulo: 'Sala', ambiente: 'Sala' },
  { rotulo: 'Quarto', ambiente: 'Quarto' },
  { rotulo: 'Comercial', ambiente: 'Comercial' },
  { rotulo: 'Papel vinílico', papel: 'vinyl' },
];

const PASSOS = {
  cliente: [
    { icone: 'pedido', titulo: 'Conte o que precisa', texto: 'Ambiente, medidas e local da instalação. Leva poucos minutos e não pede cadastro.' },
    { icone: 'grupo', titulo: 'Receba interessados', texto: 'Instaladores da sua região veem o pedido e demonstram interesse.' },
    { icone: 'certoCirculo', titulo: 'Escolha com quem falar', texto: 'Compare perfis, trabalhos e avaliações antes de escolher o instalador.' },
  ],
  instalador: [
    { icone: 'pessoa', titulo: 'Crie seu perfil', texto: 'Conta grátis, com foto, região atendida e trabalhos feitos.' },
    { icone: 'local', titulo: 'Veja os pedidos da sua região', texto: 'Demonstre interesse nos pedidos que fizerem sentido para você.' },
    { icone: 'documento', titulo: 'Mande o orçamento e agende', texto: 'Orçamento em PDF pelo painel e a instalação direto na sua agenda.' },
  ],
};

const DIFERENCIAIS = [
  { icone: 'rolo', titulo: 'Só papel de parede', texto: 'Todo instalador daqui trabalha com papel de parede. Nenhum perfil genérico de faz-tudo.' },
  { icone: 'escudo', titulo: 'Pedido grátis e sem cadastro', texto: 'Você descreve a instalação e publica. Não paga nada por isso.' },
  { icone: 'grupo', titulo: 'Você escolhe', texto: 'Compare perfis, trabalhos e avaliações. Você decide com quem seguir.' },
  { icone: 'agenda', titulo: 'Orçamento e agenda no mesmo lugar', texto: 'O instalador manda o orçamento pelo painel e marca a data com você.' },
];

const VANTAGENS_INSTALADOR = [
  'Pedidos de clientes perto de você',
  'Sem pagar por contato',
  'Orçamento em PDF com a sua marca',
  'Agenda, clientes e produtos no painel',
  'Começar é grátis',
];

export const PERGUNTAS = [
  { pergunta: 'Pedir instalador é grátis?', resposta: 'Sim. Publicar o pedido e receber instaladores interessados não custa nada para o cliente.' },
  { pergunta: 'Preciso me cadastrar para pedir?', resposta: 'Não. Você descreve a instalação, informa o local e como quer ser contatado. O pedido fica visível para os instaladores que atendem a sua região.' },
  { pergunta: 'Quem vê meu contato?', resposta: 'Seu telefone fica reservado até você escolher um instalador. Se você autorizar no pedido, os instaladores interessados também poderão falar com você pelo WhatsApp antes da escolha.' },
  { pergunta: 'Como escolho o instalador?', resposta: 'Compare o perfil, os trabalhos, as avaliações de clientes e o selo de certificado, quando houver. Depois escolha com quem falar.' },
  { pergunta: 'Como funciona o orçamento?', resposta: 'Depois de escolhido, o instalador manda o orçamento pelo painel. Você aceita ou recusa, e a instalação entra na agenda dele.' },
  { pergunta: 'Em quais cidades a InstalarPro funciona?', resposta: 'Em qualquer cidade onde houver instalador cadastrado. O pedido fica visível para quem atende a sua região.' },
  { pergunta: 'Sou instalador. Quanto custa usar?', resposta: 'Começar é grátis: perfil, pedidos da região e orçamentos pelo painel. Você não paga por contato. Os limites da conta e as opções para ampliá-los ficam explicados dentro do painel.' },
];

const nota = (valor) => Number(valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const plural = (quantidade, um, varios) => `${quantidade} ${quantidade === 1 ? um : varios}`;

export function destinoDoPedido(onde) {
  const texto = String(onde || '').trim();
  return texto ? `${REQUEST_PATH}?onde=${encodeURIComponent(texto)}` : REQUEST_PATH;
}

// Categoria da pagina inicial -> pedido ja com o ambiente ou o tipo de papel marcado (Home.jsx le os dois parametros).
export function destinoDaCategoria({ ambiente, papel } = {}) {
  const params = new URLSearchParams();
  if (ambiente) params.set('ambiente', ambiente);
  if (papel) params.set('papel', papel);
  const texto = params.toString();
  return texto ? `${REQUEST_PATH}?${texto}` : REQUEST_PATH;
}

// Ate tres avaliacoes boas com texto, de instaladores diferentes sempre que der.
export function escolherAvaliacoes(lista, quantas = 3) {
  const boas = (Array.isArray(lista) ? lista : []).filter((item) => String(item?.comment || '').trim() && Number(item?.rating) >= 4);
  const vistos = new Set();
  const textos = new Set();
  const semRepetir = boas.filter((item) => { const texto = item.comment.trim().toLowerCase(); return !textos.has(texto) && textos.add(texto); });
  const variadas = semRepetir.filter((item) => !vistos.has(item.installer_id) && vistos.add(item.installer_id));
  const resto = semRepetir.filter((item) => !variadas.includes(item));
  return [...variadas, ...resto].slice(0, quantas);
}

// Numero pequeno nao e prova: a nota so aparece com 5 avaliacoes ou mais, instaladores com 10, cidades com 5.
export function montarResumo(stats, totalInstaladores = 0) {
  const resumo = {
    avaliacoes: Number(stats?.reviews) >= 5 ? Number(stats.reviews) : 0,
    media: Number(stats?.average_rating) || 0,
    instaladores: totalInstaladores >= 10 ? totalInstaladores : 0,
    cidades: Number(stats?.cities) >= 5 ? Number(stats.cities) : 0,
  };
  return resumo.avaliacoes || resumo.instaladores || resumo.cidades ? resumo : null;
}

// Cidades com instalador, sem repetir, so quando ha pelo menos tres (lista, nao numero).
export function cidadesAtendidas(instaladores, minimo = 3) {
  const vistas = new Set();
  const cidades = (Array.isArray(instaladores) ? instaladores : [])
    .map((item) => [String(item?.city || '').trim(), String(item?.state || '').trim()])
    .filter(([cidade]) => cidade)
    .filter(([cidade, uf]) => { const chave = `${cidade}|${uf}`.toLowerCase(); return !vistas.has(chave) && vistas.add(chave); })
    .map(([cidade, uf]) => ({ cidade, uf }));
  return cidades.length >= minimo ? cidades.slice(0, 12) : [];
}

// Faixa de confianca: os numeros reais que passaram no corte primeiro, depois fatos do produto, sempre quatro.
export function montarConfianca(resumo) {
  const numeros = [];
  if (resumo?.avaliacoes) numeros.push({ valor: nota(resumo.media), icone: 'estrela', texto: `de 5 em ${plural(resumo.avaliacoes, 'avaliação', 'avaliações')}` });
  if (resumo?.instaladores) numeros.push({ valor: String(resumo.instaladores), texto: 'instaladores de papel de parede' });
  if (resumo?.cidades) numeros.push({ valor: String(resumo.cidades), texto: 'cidades com instalador' });
  const fatos = [
    { valor: 'Só papel de parede', texto: 'Instaladores do ramo, nenhum faz‑tudo' },
    { valor: 'Pedido grátis', texto: 'Sem cadastro e sem taxa para o cliente' },
    { valor: 'Você escolhe', texto: 'Compare os perfis e decida com quem seguir' },
    { valor: 'Orçamento pelo painel', texto: 'Proposta e agenda no mesmo lugar' },
  ];
  return [...numeros, ...fatos].slice(0, 4);
}

function Estrelas({ valor, tamanho = 16 }) {
  const cheias = Math.round(Number(valor) || 0);
  return (
    <span aria-label={`${cheias} de 5 estrelas`} className="vt-estrelas" role="img">
      {[1, 2, 3, 4, 5].map((n) => <Icone cheio={n <= cheias} key={n} nome="estrela" tamanho={tamanho} />)}
    </span>
  );
}

function FotoInstalador({ instalador, tamanho = 48 }) {
  return (
    <span aria-hidden="true" className="vt-instalador-foto" style={{ width: tamanho, height: tamanho }}>
      <Icone nome="pessoa" />
      {instalador.installer_photo ? <img alt="" loading="lazy" onError={(event) => event.currentTarget.remove()} src={instalador.installer_photo} /> : null}
    </span>
  );
}

// Quem ja entrou ve o atalho da propria area no lugar de "Entrar" (instalador: painel; cliente: pedidos).
export function atalhoDaConta(user) {
  if (!user) return null;
  return user.account_type === 'client'
    ? { to: '/cliente/pedidos', rotulo: 'Meus pedidos' }
    : { to: '/dashboard', rotulo: 'Meu painel' };
}

function Cabecalho({ user }) {
  const conta = atalhoDaConta(user);
  return (
    <header className="vt-topo">
      <Link aria-label="InstalarPro, página inicial" className="vt-marca" to="/">
        <BrandImage fetchPriority="high" surface="auto" variant="wordmark" />
      </Link>
      <nav aria-label="Navegação principal" className="vt-topo-nav">
        <a className="vt-topo-link vt-so-largo" href="#como-funciona">Como funciona</a>
        <a className="vt-topo-link vt-so-largo" href="#perguntas">Perguntas</a>
        {conta ? (
          <Link className="vt-botao vt-botao--contorno vt-botao--curto" to={conta.to}>{conta.rotulo}</Link>
        ) : (
          <>
            <Link className="vt-topo-link" to={INSTALLER_LOGIN_PATH}>Sou instalador</Link>
            <Link className="vt-botao vt-botao--contorno vt-botao--curto" to={CLIENT_LOGIN_PATH}>Entrar</Link>
          </>
        )}
        {user?.account_type === 'installer' ? null : (
          <Link className="vt-botao vt-botao--primario vt-botao--curto vt-so-largo" to={REQUEST_PATH}>Pedir instalador</Link>
        )}
      </nav>
    </header>
  );
}

function Abertura({ destaque }) {
  const navigate = useNavigate();
  const [onde, setOnde] = useState('');
  const enviar = (event) => {
    event.preventDefault();
    navigate(destinoDoPedido(onde));
  };

  return (
    <section aria-labelledby="vt-titulo" className="vt-abertura">
      <div className="vt-abertura-texto">
        <p className="vt-rotulo">Casa, apartamento e comércio</p>
        <h1 id="vt-titulo">Instalador de papel de parede perto de você</h1>
        <p className="vt-apoio">Conte o que precisa, receba instaladores interessados e escolha com quem falar. Pedir é grátis.</p>
        <form className="vt-pedido" onSubmit={enviar}>
          <label className="vt-pedido-campo">
            <span>Onde será a instalação?</span>
            <span className="vt-pedido-entrada">
              <Icone nome="local" />
              <input autoComplete="postal-code" enterKeyHint="go" inputMode="text" name="onde"
                onChange={(event) => setOnde(event.target.value)} placeholder="CEP ou cidade" value={onde} />
            </span>
          </label>
          <button className="vt-botao vt-botao--primario" type="submit">Pedir instalador</button>
        </form>
        <p className="vt-populares">
          <span>Mais pedidos:</span>
          {MAIS_PEDIDOS.map((item) => (
            <Link className="vt-chip" key={item.rotulo} to={destinoDaCategoria(item)}>{item.rotulo}</Link>
          ))}
        </p>
        <ul className="vt-garantias">
          <li><Icone nome="certoCirculo" tamanho={18} />Pedir é grátis</li>
          <li><Icone nome="certoCirculo" tamanho={18} />Sem cadastro para pedir</li>
          <li><Icone nome="certoCirculo" tamanho={18} />Você decide quem recebe seu contato</li>
        </ul>
        <p className="vt-abertura-instalador">É instalador? <a href="#para-instaladores">Veja como receber pedidos da sua região</a></p>
      </div>
      <div className="vt-abertura-foto">
        <img alt="Sala com papel de parede tropical instalado atrás do sofá" fetchPriority="high" src="/landing/carousel-room-tropical.jpg" />
        {destaque ? (
          <div aria-label="Instalador em destaque" className="vt-flutuante">
            <FotoInstalador instalador={destaque} tamanho={44} />
            <span className="vt-flutuante-texto">
              <strong>{destaque.display_name || destaque.name}</strong>
              <span>{[destaque.city, destaque.state].filter(Boolean).join(', ')}</span>
              {Number(destaque.review_count) > 0 ? (
                <span className="vt-flutuante-nota"><Estrelas tamanho={14} valor={destaque.average_rating} />{nota(destaque.average_rating)}</span>
              ) : null}
            </span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Confianca({ itens }) {
  return (
    <section aria-label="Por que confiar" className="vt-confianca-secao">
      <ul className="vt-confianca">
        {itens.map((item) => (
          <li key={item.valor}>
            <strong>{item.icone ? <Icone cheio nome={item.icone} tamanho={18} /> : null}{item.valor}</strong>
            <span>{item.texto}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Categorias() {
  return (
    <section aria-labelledby="vt-ambientes" className="vt-secao" id="ambientes">
      <div className="vt-secao-topo">
        <h2 id="vt-ambientes">Para onde é a instalação?</h2>
        <p className="vt-apoio">Escolha o ambiente e o pedido já começa preenchido.</p>
      </div>
      <ul className="vt-categorias">
        {AMBIENTES.map((item) => (
          <li key={item.nome}>
            <Link to={destinoDaCategoria({ ambiente: item.nome })}>
              <span aria-hidden="true" className="vt-categoria-icone"><Icone nome={item.icone} tamanho={28} /></span>
              <span>{item.nome}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="vt-tipos">
        <span>Tipo de papel:</span>
        {TIPOS_DE_PAPEL.map((item) => (
          <Link className="vt-chip" key={item.valor} to={destinoDaCategoria({ papel: item.valor })}>
            <Icone nome={item.icone} tamanho={16} />{item.nome}
          </Link>
        ))}
      </p>
    </section>
  );
}

function ComoFunciona() {
  const [lado, setLado] = useState('cliente');
  const abas = [['cliente', 'Para quem contrata'], ['instalador', 'Para o instalador']];
  const teclado = (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const proximo = lado === 'cliente' ? 'instalador' : 'cliente';
    setLado(proximo);
    document.getElementById(`vt-aba-${proximo}`)?.focus();
  };
  return (
    <section aria-labelledby="vt-como" className="vt-secao" id="como-funciona">
      <div className="vt-secao-topo">
        <h2 id="vt-como">Como funciona</h2>
        <p className="vt-apoio">Três passos para quem contrata e três para quem instala.</p>
      </div>
      <div aria-label="Como funciona para cada lado" className="vt-abas" role="tablist">
        {abas.map(([valor, rotulo]) => (
          <button aria-controls="vt-passos" aria-selected={lado === valor} className="vt-aba" id={`vt-aba-${valor}`} key={valor}
            onClick={() => setLado(valor)} onKeyDown={teclado} role="tab" tabIndex={lado === valor ? 0 : -1} type="button">{rotulo}</button>
        ))}
      </div>
      <ol aria-labelledby={`vt-aba-${lado}`} className="vt-passos" id="vt-passos" role="tabpanel">
        {PASSOS[lado].map((passo, indice) => (
          <li key={passo.titulo}>
            <span aria-hidden="true" className="vt-passo-icone"><Icone nome={passo.icone} tamanho={24} /></span>
            <span aria-hidden="true" className="vt-passo-numero">Passo {indice + 1}</span>
            <h3>{passo.titulo}</h3>
            <p>{passo.texto}</p>
          </li>
        ))}
      </ol>
      <div className="vt-passos-acao">
        {lado === 'cliente'
          ? <Link className="vt-botao vt-botao--primario" to={REQUEST_PATH}>Pedir instalador</Link>
          : <Link className="vt-botao vt-botao--primario" to={INSTALLER_REGISTER_PATH}>Criar conta de instalador</Link>}
      </div>
    </section>
  );
}

function PorQue() {
  return (
    <section aria-labelledby="vt-porque" className="vt-faixa" id="por-que">
      <div className="vt-interno">
        <div className="vt-secao-topo">
          <h2 id="vt-porque">Por que pedir pela InstalarPro</h2>
        </div>
        <ul className="vt-diferenciais">
          {DIFERENCIAIS.map((item) => (
            <li key={item.titulo}>
              <span aria-hidden="true" className="vt-diferencial-icone"><Icone nome={item.icone} tamanho={22} /></span>
              <h3>{item.titulo}</h3>
              <p>{item.texto}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Avaliacoes({ avaliacoes, resumo }) {
  if (!avaliacoes.length) return null;
  return (
    <section aria-labelledby="vt-avaliacoes" className="vt-secao">
      <div className="vt-secao-topo">
        <h2 id="vt-avaliacoes">O que dizem os clientes</h2>
        {resumo?.avaliacoes ? (
          <p className="vt-nota-geral"><Estrelas tamanho={18} valor={resumo.media} /><strong>{nota(resumo.media)}</strong> de 5 em {plural(resumo.avaliacoes, 'avaliação', 'avaliações')}</p>
        ) : <p className="vt-apoio">Avaliações deixadas por clientes depois da instalação.</p>}
      </div>
      <ul className="vt-avaliacoes">
        {avaliacoes.map((avaliacao) => (
          <li key={avaliacao.id}>
            <span aria-hidden="true" className="vt-aspas"><Icone cheio nome="aspas" tamanho={22} /></span>
            <Estrelas valor={avaliacao.rating} />
            <blockquote>{avaliacao.comment}</blockquote>
            <p className="vt-avaliacao-autor">
              <strong>{avaliacao.reviewer_name}</strong>
              {avaliacao.reviewer_region ? <span>{avaliacao.reviewer_region}</span> : null}
            </p>
            {avaliacao.installer_name ? <p className="vt-avaliacao-sobre">Sobre {avaliacao.installer_name}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Instaladores({ instaladores, cidades }) {
  if (!instaladores.length) return null;
  return (
    <section aria-labelledby="vt-instaladores" className="vt-secao">
      <div className="vt-secao-topo">
        <h2 id="vt-instaladores">Quem atende pela InstalarPro</h2>
        <p className="vt-apoio">Veja o perfil, as avaliações de clientes e o selo de certificado quando houver.</p>
      </div>
      <ul className="vt-instaladores">
        {instaladores.map((instalador) => (
          <li key={instalador.id}>
            <FotoInstalador instalador={instalador} tamanho={56} />
            <div>
              <h3>{instalador.display_name || instalador.name}</h3>
              <p>{[instalador.city, instalador.state].filter(Boolean).join(', ')}</p>
              {Number(instalador.review_count) > 0 ? (
                <p className="vt-instalador-nota"><Icone cheio nome="estrela" tamanho={16} /><strong>{nota(instalador.average_rating)}</strong> ({plural(Number(instalador.review_count), 'avaliação', 'avaliações')})</p>
              ) : null}
            </div>
            {instalador.certificate_verified ? <span className="vt-selo"><Icone nome="certoCirculo" tamanho={16} />Certificado</span> : null}
          </li>
        ))}
      </ul>
      {cidades.length ? (
        <div className="vt-cidades">
          <h3>Onde já tem instalador</h3>
          <p className="vt-cidades-lista">
            {cidades.map((item) => (
              <Link className="vt-chip" key={`${item.cidade}-${item.uf}`} to={destinoDoPedido(item.cidade)}>
                <Icone nome="local" tamanho={16} />{item.cidade}{item.uf ? `, ${item.uf}` : ''}
              </Link>
            ))}
          </p>
          <p className="vt-apoio">Não achou a sua cidade? Publique o pedido mesmo assim: ele fica visível para quem atende a sua região.</p>
        </div>
      ) : null}
      <div className="vt-passos-acao">
        <Link className="vt-botao vt-botao--contorno" to={REQUEST_PATH}>Pedir instalador</Link>
      </div>
    </section>
  );
}

function Lojas({ lojas }) {
  if (!lojas.length) return null;
  return (
    <section aria-labelledby="vt-lojas" className="vt-secao" id="lojas">
      <div className="vt-secao-topo">
        <h2 id="vt-lojas">Lojas parceiras</h2>
        <p className="vt-apoio">Onde escolher o papel antes de chamar o instalador.</p>
      </div>
      <ul className="vt-lojas">
        {lojas.map((loja) => (
          <li key={loja.id}>
            <a href={loja.link_url || STORE_CONTACT_URL} rel="noreferrer" target="_blank">
              {loja.image_url ? <img alt="" loading="lazy" onError={(event) => event.currentTarget.remove()} src={loja.image_url} /> : null}
              <div>
                <h3>{loja.name}</h3>
                {loja.description ? <p>{loja.description}</p> : null}
                <span className="vt-loja-acao">{loja.cta_label || 'Conhecer loja'}<Icone nome="externo" tamanho={16} /></span>
              </div>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ParaInstalador({ user }) {
  const instaladorLogado = user?.account_type === 'installer';
  return (
    <section aria-labelledby="vt-pro" className="vt-pro" id="para-instaladores">
      <div>
        <p className="vt-rotulo vt-rotulo--claro">Para instaladores</p>
        <h2 id="vt-pro">É instalador? Receba pedidos da sua região</h2>
        <p>Crie seu perfil, veja os pedidos perto de você e mande orçamentos pelo painel, no computador ou no celular.</p>
        <ul className="vt-pro-lista">
          {VANTAGENS_INSTALADOR.map((item) => <li key={item}><Icone nome="certo" tamanho={18} />{item}</li>)}
        </ul>
      </div>
      <div className="vt-pro-acoes">
        {instaladorLogado ? (
          <Link className="vt-botao vt-botao--primario" to="/dashboard">Ir para o painel</Link>
        ) : (
          <>
            <Link className="vt-botao vt-botao--primario" to={INSTALLER_REGISTER_PATH}>Criar conta de instalador</Link>
            <Link className="vt-botao vt-botao--claro" to={INSTALLER_LOGIN_PATH}>Já tenho conta</Link>
          </>
        )}
      </div>
    </section>
  );
}

function Perguntas() {
  return (
    <section aria-labelledby="vt-perguntas" className="vt-secao" id="perguntas">
      <div className="vt-secao-topo">
        <h2 id="vt-perguntas">Perguntas frequentes</h2>
        <p className="vt-apoio">O que mais perguntam antes de pedir. Outra dúvida? <a href={`mailto:${CONTACT_EMAIL}`}>Fale com a gente</a>.</p>
      </div>
      <div className="vt-perguntas">
        {PERGUNTAS.map((item) => (
          <details className="vt-pergunta" key={item.pergunta}>
            <summary><span>{item.pergunta}</span><Icone nome="baixo" tamanho={20} /></summary>
            <p>{item.resposta}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Rodape({ user }) {
  const instaladorLogado = user?.account_type === 'installer';
  return (
    <footer className="vt-rodape">
      <div className="vt-rodape-colunas">
        <div className="vt-rodape-marca">
          <BrandImage surface="auto" variant="wordmark" />
          <p>Clientes pedem a instalação de papel de parede, instaladores da região respondem.</p>
        </div>
        <nav aria-label="Para clientes">
          <h3>Para clientes</h3>
          <Link to={REQUEST_PATH}>Pedir instalador</Link>
          <a href="#como-funciona">Como funciona</a>
          <a href="#perguntas">Perguntas frequentes</a>
          <Link to={CLIENT_LOGIN_PATH}>Entrar como cliente</Link>
        </nav>
        <nav aria-label="Para instaladores">
          <h3>Para instaladores</h3>
          {instaladorLogado ? <Link to="/dashboard">Ir para o painel</Link> : (
            <>
              <Link to={INSTALLER_REGISTER_PATH}>Criar conta de instalador</Link>
              <Link to={INSTALLER_LOGIN_PATH}>Entrar no painel</Link>
            </>
          )}
          <a href="#para-instaladores">Vantagens para o instalador</a>
          <a href={STORE_CONTACT_URL} rel="noreferrer" target="_blank">Anunciar minha loja</a>
        </nav>
        <nav aria-label="InstalarPro">
          <h3>InstalarPro</h3>
          <Link to="/privacidade">Privacidade</Link>
          <Link to="/termos">Termos de uso</Link>
          <Link to="/excluir-conta">Excluir conta</Link>
          <a href={`mailto:${CONTACT_EMAIL}`}>Contato</a>
        </nav>
      </div>
      <div className="vt-rodape-base">
        <p>© {new Date().getFullYear()} InstalarPro</p>
        <p>Pedir é grátis. Você decide se quer receber contatos antecipados pelo WhatsApp.</p>
      </div>
    </footer>
  );
}

export default function ClientLanding() {
  const { user } = useAuth();
  const [vitrine, setVitrine] = useState({ instaladores: [], avaliacoes: [], resumo: null, cidades: [] });
  const [lojas, setLojas] = useState([]);

  useEffect(() => {
    let ativo = true;

    api.get('/public/installers')
      .then(({ data }) => {
        if (!ativo) return;
        const instaladores = Array.isArray(data?.installers) ? data.installers : [];
        const avaliacoes = escolherAvaliacoes(data?.reviews);
        const totalInstaladores = Number(data?.stats?.installers) || instaladores.length;
        setVitrine({
          instaladores: [...instaladores]
            .sort((a, b) => Number(b.featured_installer) - Number(a.featured_installer) || Number(b.average_rating) - Number(a.average_rating))
            .slice(0, 4),
          avaliacoes,
          resumo: montarResumo(data?.stats, totalInstaladores),
          cidades: cidadesAtendidas(instaladores),
        });
      })
      .catch(() => {});

    api.get('/public/recommended-stores')
      .then(({ data }) => {
        if (!ativo) return;
        setLojas(Array.isArray(data?.stores) ? data.stores.filter((loja) => loja?.is_active !== false && loja?.name).slice(0, 6) : []);
      })
      .catch(() => {});

    return () => { ativo = false; };
  }, []);

  return (
    <div className="vt-pagina">
      <PageMetadata
        canonicalPath="/"
        description="Encontre instaladores de papel de parede perto de você, publique seu pedido grátis e escolha com quem falar."
        title="InstalarPro | Encontre instaladores de papel de parede"
      />
      <a className="vt-pular" href="#conteudo">Pular para o conteúdo</a>
      <Cabecalho user={user} />
      <main id="conteudo">
        <Abertura destaque={vitrine.instaladores[0] || null} />
        <Confianca itens={montarConfianca(vitrine.resumo)} />
        <Categorias />
        <ComoFunciona />
        <PorQue />
        <Avaliacoes avaliacoes={vitrine.avaliacoes} resumo={vitrine.resumo} />
        <Instaladores cidades={vitrine.cidades} instaladores={vitrine.instaladores} />
        <Lojas lojas={lojas} />
        <ParaInstalador user={user} />
        <Perguntas />
      </main>
      <Rodape user={user} />
    </div>
  );
}
