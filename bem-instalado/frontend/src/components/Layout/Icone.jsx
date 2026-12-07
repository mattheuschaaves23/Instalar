// Icones de traco do painel: um desenho so (24 px, traco 1.75, pontas redondas) para as telas refeitas em 07/12/2026.
const TRACOS = {
  mais: <path d="M12 5v14M5 12h14" />,
  seta: <path d="m9 6 6 6-6 6" />,
  baixo: <path d="m6 9 6 6 6-6" />,
  externo: <><path d="M8 16 16.5 7.5" /><path d="M9.5 7.5h7v7" /></>,
  atualizar: <><path d="M20 11a8 8 0 0 0-14.3-4.2L4 8.5" /><path d="M4 4.5v4h4" /><path d="M4 13a8 8 0 0 0 14.3 4.2l1.7-1.7" /><path d="M20 19.5v-4h-4" /></>,
  estrela: <path d="m12 3.8 2.45 4.95 5.47.8-3.96 3.86.94 5.45L12 16.28l-4.9 2.58.94-5.45L4.08 9.55l5.47-.8z" />,
  agenda: <><rect x="4" y="5.5" width="16" height="14.5" rx="2.5" /><path d="M8 3.5v4M16 3.5v4M4 10.5h16" /></>,
  relogio: <><circle cx="12" cy="12" r="8.25" /><path d="M12 7.5V12l3 2" /></>,
  certo: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  certoCirculo: <><circle cx="12" cy="12" r="8.25" /><path d="m8.5 12.2 2.4 2.4 4.6-4.9" /></>,
  recusado: <><circle cx="12" cy="12" r="8.25" /><path d="m9.2 9.2 5.6 5.6M14.8 9.2l-5.6 5.6" /></>,
  rascunho: <><path d="M5 19h3.5L19 8.5 15.5 5 5 15.5z" /><path d="m13.5 7 3.5 3.5" /></>,
  documento: <><path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9.5A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5Z" /><path d="M14 3.5v4h4M9 12.5h6M9 16h4" /></>,
  baixar: <><path d="M12 4.5v10" /><path d="m7.5 10.5 4.5 4.5 4.5-4.5" /><path d="M5 19.5h14" /></>,
  filtro: <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>,
  ordenar: <><path d="M8 5v14" /><path d="m4.5 8.5 3.5-3.5 3.5 3.5" /><path d="M16 19V5" /><path d="m12.5 15.5 3.5 3.5 3.5-3.5" /></>,
  busca: <><circle cx="10.75" cy="10.75" r="6.25" /><path d="m15.5 15.5 4.5 4.5" /></>,
  pontos: <><circle cx="5.5" cy="12" r="1.1" /><circle cx="12" cy="12" r="1.1" /><circle cx="18.5" cy="12" r="1.1" /></>,
  pedido: <><rect x="4" y="7" width="16" height="12.5" rx="2.5" /><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M4 12.5h16" /></>,
  aviso: <><path d="M12 4.5 3.5 19h17z" /><path d="M12 10v4.5M12 17v.2" /></>,
  pessoa: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 19.5c.8-3.3 3.6-5 7-5s6.2 1.7 7 5" /></>,
  fechar: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
  cadeado: <><rect x="5.5" y="10.5" width="13" height="9.5" rx="2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></>,
};

export default function Icone({ nome, tamanho = 20, cheio = false, className }) {
  return (
    <svg aria-hidden="true" className={className ? `tl-icone ${className}` : 'tl-icone'} fill={cheio ? 'currentColor' : 'none'} height={tamanho}
      stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24" width={tamanho}>
      {TRACOS[nome] || null}
    </svg>
  );
}
