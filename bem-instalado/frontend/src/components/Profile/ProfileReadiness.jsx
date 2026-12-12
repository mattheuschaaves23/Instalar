import { getInstallerRequirements } from '../../utils/installerRequirements';
import Icone from '../Layout/Icone';

// Rodada 3: quem ja esta pronto ve uma linha so; a lista dos cinco dados abre no toque.
// Quem ainda nao esta ve o que falta e o botao para completar.
export default function ProfileReadiness({ profile, onEdit }) {
  const requirements = getInstallerRequirements(profile);
  const complete = requirements.filter((item) => item.complete).length;
  const ready = complete === requirements.length;
  const lista = (
    <ul className="pf-requisitos">{requirements.map(({ field, label, complete: done }) => (
      <li data-complete={done} key={field}>
        <Icone nome={done ? 'certo' : 'relogio'} tamanho={18} /><span>{label}</span><small>{done ? 'Concluído' : 'Pendente'}</small>
      </li>
    ))}</ul>
  );
  const nota = <p className="tl-apoio">Foto, certificado e portfólio são opcionais e não bloqueiam o aceite de pedidos.</p>;
  if (ready) {
    return (
      <section aria-label="Requisitos para aceitar pedidos" className="profile-readiness is-ready">
        <details className="tl-acordeao pf-pronto">
          <summary><span className="tl-status" data-tom="bom"><Icone nome="certo" tamanho={18} />Pronto para aceitar pedidos</span><Icone nome="baixo" tamanho={18} /></summary>
          <div className="tl-acordeao-corpo">{lista}{nota}</div>
        </details>
      </section>
    );
  }
  return (
    <section aria-label="Requisitos para aceitar pedidos" className="profile-readiness tl-cartao pf-falta">
      <div>
        <h2 className="tl-bloco-titulo">Falta pouco para aceitar pedidos</h2>
        <p className="tl-apoio">{complete} de 5 requisitos concluídos nos dados salvos.</p>
      </div>
      <div aria-hidden="true" className="pf-progresso"><span style={{ width: `${(complete / requirements.length) * 100}%` }} /></div>
      {lista}
      {onEdit ? <button className="tl-botao tl-botao--primario tl-botao--bloco" onClick={onEdit} type="button">Completar dados</button> : null}
      {nota}
    </section>
  );
}
