// Pagina inicial (rodada 5, 07/12/2026). Refeita na linguagem clara do painel, seguindo as paginas iniciais de
// marketplaces de servico (Thumbtack: promessa + caixa de pedido no primeiro bloco e linha de numeros;
// TaskRabbit: "como funciona" em tres passos numerados e avaliacoes com estrelas; GetNinjas: chamada ao profissional).
// So aparece o que tem conteudo real: avaliacoes, instaladores e lojas vem da API; sem cartao de enchimento.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import api from '../../services/api';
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

const PASSOS = [
  { titulo: 'Conte o que precisa', texto: 'Local, medidas e detalhes do ambiente. Leva poucos minutos.' },
  { titulo: 'Receba interessados', texto: 'Instaladores da sua região veem o pedido e demonstram interesse.' },
  { titulo: 'Escolha com quem falar', texto: 'Compare perfil, trabalhos e avaliações antes de decidir.' },
];

const nota = (valor) => Number(valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const plural = (quantidade, um, varios) => `${quantidade} ${quantidade === 1 ? um : varios}`;

export function destinoDoPedido(onde) {
  const texto = String(onde || '').trim();
  return texto ? `${REQUEST_PATH}?onde=${encodeURIComponent(texto)}` : REQUEST_PATH;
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

function Estrelas({ valor }) {
  const cheias = Math.round(Number(valor) || 0);
  return (
    <span aria-label={`${cheias} de 5 estrelas`} className="vt-estrelas" role="img">
      {[1, 2, 3, 4, 5].map((n) => <Icone cheio={n <= cheias} key={n} nome="estrela" tamanho={16} />)}
    </span>
  );
}

function Cabecalho() {
  return (
    <header className="vt-topo">
      <Link aria-label="InstalarPro, página inicial" className="vt-marca" to="/">
        <BrandImage fetchPriority="high" surface="auto" variant="wordmark" />
      </Link>
      <nav aria-label="Navegação principal" className="vt-topo-nav">
        <a className="vt-topo-link vt-so-largo" href="#como-funciona">Como funciona</a>
        <Link className="vt-topo-link" to={INSTALLER_LOGIN_PATH}>Sou instalador</Link>
        <Link className="vt-botao vt-botao--contorno vt-botao--curto" to={CLIENT_LOGIN_PATH}>Entrar</Link>
      </nav>
    </header>
  );
}

function Abertura({ resumo }) {
  const navigate = useNavigate();
  const [onde, setOnde] = useState('');
  const enviar = (event) => {
    event.preventDefault();
    navigate(destinoDoPedido(onde));
  };

  return (
    <section aria-labelledby="vt-titulo" className="vt-abertura">
      <div className="vt-abertura-texto">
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
        <p className="vt-garantia"><Icone nome="escudo" tamanho={18} />Sem cadastro para pedir. Você decide quem recebe seu contato.</p>
        {resumo ? (
          <dl className="vt-numeros">
            {resumo.avaliacoes > 0 ? <div><dt><Icone cheio nome="estrela" tamanho={16} />{nota(resumo.media)}</dt><dd>em {plural(resumo.avaliacoes, 'avaliação', 'avaliações')}</dd></div> : null}
            {resumo.instaladores > 0 ? <div><dt>{resumo.instaladores}</dt><dd>instaladores</dd></div> : null}
            {resumo.cidades > 0 ? <div><dt>{resumo.cidades}</dt><dd>cidades</dd></div> : null}
          </dl>
        ) : null}
      </div>
      <div className="vt-abertura-foto">
        <img alt="Sala com papel de parede tropical instalado atrás do sofá" fetchPriority="high" src="/landing/carousel-room-tropical.jpg" />
      </div>
    </section>
  );
}

function ComoFunciona() {
  return (
    <section aria-labelledby="vt-como" className="vt-secao" id="como-funciona">
      <h2 id="vt-como">Como funciona</h2>
      <ol className="vt-passos">
        {PASSOS.map((passo, indice) => (
          <li key={passo.titulo}>
            <span aria-hidden="true" className="vt-passo-numero">{indice + 1}</span>
            <div><h3>{passo.titulo}</h3><p>{passo.texto}</p></div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Avaliacoes({ avaliacoes }) {
  if (!avaliacoes.length) return null;
  return (
    <section aria-labelledby="vt-avaliacoes" className="vt-secao">
      <h2 id="vt-avaliacoes">O que dizem os clientes</h2>
      <ul className="vt-avaliacoes">
        {avaliacoes.map((avaliacao) => (
          <li key={avaliacao.id}>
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

function Instaladores({ instaladores }) {
  if (!instaladores.length) return null;
  return (
    <section aria-labelledby="vt-instaladores" className="vt-secao">
      <h2 id="vt-instaladores">Quem atende pela InstalarPro</h2>
      <p className="vt-apoio">Veja o perfil, as avaliações de clientes e o selo de certificado quando houver.</p>
      <ul className="vt-instaladores">
        {instaladores.map((instalador) => (
          <li key={instalador.id}>
            <span aria-hidden="true" className="vt-instalador-foto">
              <Icone nome="pessoa" />
              {instalador.installer_photo ? <img alt="" loading="lazy" onError={(event) => event.currentTarget.remove()} src={instalador.installer_photo} /> : null}
            </span>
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
      <Link className="vt-botao vt-botao--contorno" to={REQUEST_PATH}>Pedir instalador</Link>
    </section>
  );
}

function Lojas({ lojas }) {
  if (!lojas.length) return null;
  return (
    <section aria-labelledby="vt-lojas" className="vt-secao" id="lojas">
      <h2 id="vt-lojas">Lojas parceiras</h2>
      <p className="vt-apoio">Onde escolher o papel antes de chamar o instalador.</p>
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

function ParaInstalador() {
  return (
    <section aria-labelledby="vt-pro" className="vt-pro">
      <div>
        <h2 id="vt-pro">É instalador? Receba pedidos da sua região</h2>
        <p>Crie seu perfil, veja os pedidos perto de você e mande orçamentos pelo painel. Começar é grátis.</p>
      </div>
      <div className="vt-pro-acoes">
        <Link className="vt-botao vt-botao--primario" to={INSTALLER_REGISTER_PATH}>Criar conta de instalador</Link>
        <Link className="vt-botao vt-botao--claro" to={INSTALLER_LOGIN_PATH}>Já tenho conta</Link>
      </div>
    </section>
  );
}

function Rodape() {
  return (
    <footer className="vt-rodape">
      <BrandImage surface="auto" variant="wordmark" />
      <nav aria-label="Links institucionais">
        <Link to="/privacidade">Privacidade</Link>
        <Link to="/termos">Termos</Link>
        <a href="mailto:instalaproo@gmail.com">Contato</a>
        <a href={STORE_CONTACT_URL} rel="noreferrer" target="_blank">Anunciar minha loja</a>
      </nav>
      <p>© {new Date().getFullYear()} InstalarPro</p>
    </footer>
  );
}

export default function ClientLanding() {
  const [vitrine, setVitrine] = useState({ instaladores: [], avaliacoes: [], resumo: null });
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
        description="Encontre instaladores de papel de parede verificados, envie seu pedido e acompanhe proposta e agendamento em um só lugar."
        title="InstalarPro | Encontre instaladores de papel de parede"
      />
      <a className="vt-pular" href="#conteudo">Pular para o conteúdo</a>
      <Cabecalho />
      <main id="conteudo">
        <Abertura resumo={vitrine.resumo} />
        <ComoFunciona />
        <Avaliacoes avaliacoes={vitrine.avaliacoes} />
        <Instaladores instaladores={vitrine.instaladores} />
        <Lojas lojas={lojas} />
        <ParaInstalador />
      </main>
      <Rodape />
    </div>
  );
}
