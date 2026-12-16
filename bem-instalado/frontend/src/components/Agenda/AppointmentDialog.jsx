import { useEffect, useId, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { formatStatusLabel } from '../../utils/formatters';
import Icone from '../Layout/Icone';
import './Agenda.css';

export function locationLabel(destination) {
  return [destination?.city, destination?.state].filter(Boolean).join(', ') || destination?.neighborhood || '';
}

export function addressLabel(destination) {
  if (!destination) return '';
  return destination.full_address || destination.route_query ||
    [[destination.street, destination.house_number].filter(Boolean).join(', '), locationLabel(destination)].filter(Boolean).join(' · ');
}

async function copyAddress(address) {
  try {
    await navigator.clipboard.writeText(address);
    toast.success('Endereço copiado.');
  } catch {
    toast.error('Não foi possível copiar o endereço.');
  }
}

// Compromisso da agenda em dialogo nativo (foco preso, Esc fecha e o foco volta para o botao que abriu).
// "summary" mostra o resumo da instalacao; "address" mostra so o endereco.
export default function AppointmentDialog({ item, when, initialView = 'summary', loading = false, error = '', onRetry, onClose, children }) {
  const dialog = useRef(null);
  const heading = useRef(null);
  const titleId = useId();
  const [view, setView] = useState(initialView);
  const address = addressLabel(item.destination);
  const { google_maps: googleMaps, waze } = item.route_links || {};
  const close = () => dialog.current?.close();

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  function changeView(next) {
    setView(next);
    heading.current?.focus();
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby={titleId} className="agenda-board-dialog">
      <header>
        <div>
          <h2 id={titleId} ref={heading} tabIndex={-1}>{view === 'address' ? 'Endereço da instalação' : item.client_name || 'Cliente não informado'}</h2>
          {view === 'summary' && <p>{when}</p>}
        </div>
        <button className="agenda-board-control" aria-label="Fechar" type="button" onClick={close}><Icone nome="fechar" tamanho={20} /></button>
      </header>
      {view === 'address' ? (
        <>
          <div className="agenda-board-dialog-address">
            <p>{address}</p>
            {item.destination?.reference && <p>Referência: {item.destination.reference}</p>}
          </div>
          <div className="agenda-board-dialog-actions" aria-label="Ações de endereço" role="group">
            {googleMaps && <a href={googleMaps} rel="noopener noreferrer" target="_blank">Abrir no Google Maps</a>}
            {waze && <a href={waze} rel="noopener noreferrer" target="_blank">Abrir no Waze</a>}
            <button type="button" onClick={() => copyAddress(address)}>Copiar endereço</button>
            {initialView === 'summary' && <button type="button" onClick={() => changeView('summary')}>Voltar ao resumo</button>}
          </div>
        </>
      ) : loading ? <p className="agenda-board-dialog-address" role="status">Carregando o resumo…</p>
        : error ? (
          <div className="agenda-board-dialog-address">
            <p role="alert">{error}</p>
            <div className="agenda-board-dialog-actions"><button type="button" onClick={onRetry}>Tentar novamente</button></div>
          </div>
        ) : (
          <>
            <dl>
              <div><dt>Serviço</dt><dd>{item.title || 'Instalação de papel de parede'}</dd></div>
              <div><dt>Situação</dt><dd>{item.status === 'in_progress' ? 'Em andamento' : formatStatusLabel(item.status)}</dd></div>
              <div><dt>Local</dt><dd>{locationLabel(item.destination) || (address ? 'Veja o endereço' : 'Endereço não informado')}</dd></div>
            </dl>
            {address && (
              <div className="agenda-board-dialog-actions">
                <button type="button" onClick={() => changeView('address')}>Ver endereço</button>
              </div>
            )}
            {children?.(close)}
          </>
        )}
    </dialog>
  );
}
