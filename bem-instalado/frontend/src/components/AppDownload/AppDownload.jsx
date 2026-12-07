import { useEffect, useState } from 'react';
import api from '../../services/api';
import Icone from '../Layout/Icone';
import '../../styles/telas.css';
import './Aplicativo.css';

const FALLBACK_DOWNLOAD_URL = 'https://github.com/mattheuschaaves23/Instalar/releases/latest/download/InstalaPro-Instaladores.apk';
const FALLBACK_VERSION = '1.0.29';

function formatFileSize(value) {
  const bytes = Number(value || 0);

  if (!bytes) {
    return null;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export default function AppDownload() {
  const [release, setRelease] = useState({
    downloadUrl: FALLBACK_DOWNLOAD_URL,
    size: null,
    version: FALLBACK_VERSION,
  });

  useEffect(() => {
    let active = true;

    api.get('/public/installer-app-release')
      .then(({ data }) => {
        if (!active) return;

        setRelease({
          downloadUrl: data.downloadUrl || FALLBACK_DOWNLOAD_URL,
          size: formatFileSize(data.size),
          version: data.version || FALLBACK_VERSION,
        });
      })
      .catch(() => {
        // O link permanente continua disponível se a consulta da versão falhar.
      });

    return () => {
      active = false;
    };
  }, []);

  const detalhes = ['Android 7 ou mais novo', `Versão ${release.version}`, release.size].filter(Boolean).join(' · ');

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
            <p className="tl-apoio">{detalhes}</p>
          </div>
          <span className="tl-etiqueta" data-tom="bom">Disponível</span>
        </div>
        <a className="tl-botao tl-botao--primario tl-botao--bloco" href={release.downloadUrl} rel="noreferrer" target="_blank">
          <Icone nome="baixar" tamanho={18} />Baixar para Android
        </a>
        <p className="tl-apoio">Baixe o arquivo oficial. As próximas atualizações chegam pelo próprio aplicativo.</p>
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
