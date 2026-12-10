// Estados de tela do painel (rodada 4, 07/12/2026): um desenho so para vazio, carregando e erro.
// Antes havia cinco (painel-estado, tl-estado, opp-empty, clients-directory-empty e paragrafos soltos).
import Icone from './Icone';
import '../../styles/telas.css';

function Casca({ estado, embutido, role, className, children, ...resto }) {
  return (
    <div className={`tl-estado${className ? ` ${className}` : ''}`} data-embutido={embutido ? 'sim' : undefined} data-estado={estado} role={role} {...resto}>
      {children}
    </div>
  );
}

// Ilustracao propria do estado vazio (rodada 7): uma parede com papel listrado e um rolo no canto, em tracos simples.
// Desenhada aqui, nao copiada; so usa as cores do sistema (cor do traco, fundo e realce vem do CSS).
function IlustracaoVazio() {
  return (
    <svg aria-hidden="true" className="tl-ilustracao" fill="none" focusable="false" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" viewBox="0 0 112 80">
      <rect className="tl-ilustracao-fundo" height="56" rx="10" width="92" x="10" y="8" />
      <path d="M33 16v40M56 16v40M79 16v40" strokeDasharray="4 6" />
      <path d="M4 70h104" />
      <path d="M22 70v-4M90 70v-4" />
      <rect className="tl-ilustracao-realce" height="9" rx="4.5" width="26" x="74" y="55" />
      <circle className="tl-ilustracao-realce" cx="74" cy="59.5" r="4.5" />
    </svg>
  );
}

export function EstadoVazio({ icone = 'documento', titulo, children, acao, embutido = false, role, className, tituloComo: Titulo = 'strong' }) {
  return (
    <Casca className={className} embutido={embutido} estado="vazio" role={role}>
      <span className="tl-estado-ilustracao">
        <IlustracaoVazio />
        <Icone nome={icone} tamanho={24} />
      </span>
      {titulo ? <Titulo className="tl-estado-titulo">{titulo}</Titulo> : null}
      {children ? <p>{children}</p> : null}
      {acao || null}
    </Casca>
  );
}

export function EstadoErro({ titulo = 'Não deu para carregar', children, onTentar, rotuloTentar = 'Tentar novamente', acao, embutido = false, className, tituloComo: Titulo = 'strong' }) {
  return (
    <Casca className={className} embutido={embutido} estado="erro" role="alert">
      <Icone nome="aviso" tamanho={28} />
      <Titulo className="tl-estado-titulo">{titulo}</Titulo>
      {children ? <p>{children}</p> : null}
      {acao || (onTentar ? <button className="tl-botao" onClick={onTentar} type="button">{rotuloTentar}</button> : null)}
    </Casca>
  );
}

// O texto vai para o leitor de tela; quem enxerga ve linhas do tamanho do conteudo, e a tela nao pula quando os dados chegam.
export function EstadoCarregando({ children = 'Carregando…', linhas = 3, embutido = false, className, esqueleto }) {
  return (
    <Casca aria-busy="true" className={className} embutido={embutido} estado="carregando" role="status">
      <span className="tl-so-leitor">{children}</span>
      {esqueleto || Array.from({ length: linhas }, (_, indice) => (
        <span aria-hidden="true" className="tl-estado-linha" key={indice}>
          <span className="tl-osso" style={{ width: 40, height: 40, borderRadius: 999 }} />
          <span className="tl-estado-linha-texto">
            <span className="tl-osso" style={{ width: indice % 2 ? '45%' : '60%', height: 16 }} />
            <span className="tl-osso" style={{ width: indice % 2 ? '70%' : '35%', height: 12 }} />
          </span>
        </span>
      ))}
    </Casca>
  );
}
