import Icone from '../Layout/Icone';
import '../../styles/telas.css';
import './Aplicativo.css';

const PLAY_STORE = 'https://play.google.com/store/apps/details?id=br.com.instalapro.instaladores';

export default function AppDownload() {
  return (
    <section className="tl-pagina ap-pagina">
      <header className="tl-cabecalho">
        <div>
          <h1 className="tl-titulo">Aplicativo</h1>
          <p className="tl-sub">O mesmo painel no celular, com a mesma conta do site.</p>
        </div>
      </header>

      <section aria-labelledby="ap-android" className="tl-cartao ap-sistema">
        <div className="ap-sistema-topo">
          <span aria-hidden="true" className="ap-sistema-icone"><Icone nome="celular" tamanho={22} /></span>
          <div>
            <h2 className="tl-bloco-titulo" id="ap-android">Android</h2>
            <p className="tl-apoio">Versão oficial na Google Play</p>
          </div>
          <span className="tl-etiqueta" data-tom="bom">Disponível</span>
        </div>
        <a className="tl-botao tl-botao--primario tl-botao--bloco" href={PLAY_STORE} rel="noreferrer" target="_blank">
          <Icone nome="baixar" tamanho={18} />Abrir na Google Play
        </a>
        <p className="tl-apoio">Confira a compatibilidade e as atualizações do aplicativo na loja do seu celular.</p>
      </section>

      <section aria-labelledby="ap-iphone" className="tl-cartao ap-sistema">
        <div className="ap-sistema-topo">
          <span aria-hidden="true" className="ap-sistema-icone"><Icone nome="celular" tamanho={22} /></span>
          <div>
            <h2 className="tl-bloco-titulo" id="ap-iphone">iPhone</h2>
            <p className="tl-apoio">iOS 16.4 ou mais novo</p>
          </div>
          <span className="tl-etiqueta">Em preparação</span>
        </div>
        <p className="tl-apoio">A versão para iPhone sai depois dos testes e da aprovação na App Store.</p>
      </section>

      <p className="ap-conta"><Icone nome="conta" tamanho={18} />O mesmo login de instalador funciona no site, no Android e no iPhone.</p>
    </section>
  );
}
