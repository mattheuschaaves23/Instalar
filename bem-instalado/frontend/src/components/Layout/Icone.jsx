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
  conversa: <path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 5 12.5z" />,
  ideia: <><path d="M9 17.5h6M10 20.5h4" /><path d="M8.2 14.5a6 6 0 1 1 7.6 0c-.6.5-.8 1-.8 1.5v1.500H9V16c0-.5-.2-1-.8-1.5Z" /></>,
  enviar: <><path d="M20 4 10.5 13.500" /><path d="M20 4 14 20l-3.500-6.500L4 10z" /></>,
  cartao: <><rect x="3.5" y="6" width="17" height="12.5" rx="2.500" /><path d="M3.500 10.500h17M7 15h3" /></>,
  conta: <><circle cx="12" cy="12" r="8.250" /><circle cx="12" cy="10" r="2.750" /><path d="M6.800 18c1-2 2.900-3 5.200-3s4.200 1 5.200 3" /></>,
  ajuda: <><circle cx="12" cy="12" r="8.250" /><path d="M9.700 9.700a2.400 2.400 0 1 1 3.500 2.100c-.8.400-1.200.9-1.200 1.700M12 16.600v.2" /></>,
  sino: <><path d="M6.500 16.500V11a5.500 5.500 0 0 1 11 0v5.500l1.500 1.500H5z" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
  engrenagem: <><circle cx="12" cy="12" r="2.750" /><path d="M12 3.750v2.500M12 17.750v2.500M3.750 12h2.500M17.750 12h2.500M6.200 6.200l1.750 1.750M16.050 16.050l1.750 1.750M17.800 6.200l-1.750 1.750M7.950 16.050 6.200 17.800" /></>,
  foto: <><rect x="3.500" y="5.500" width="17" height="13.500" rx="2.500" /><circle cx="9" cy="10.500" r="1.500" /><path d="m5 17 4.500-4 3.500 3 2.500-2 3.500 3" /></>,
  local: <><path d="M12 20.500s6-5.300 6-10a6 6 0 0 0-12 0c0 4.700 6 10 6 10Z" /><circle cx="12" cy="10.500" r="2.250" /></>,
  escudo: <><path d="M12 3.750 5.500 6v5.500c0 4.200 2.700 7.300 6.500 8.750 3.800-1.450 6.500-4.550 6.500-8.750V6z" /><path d="m9.200 12 2 2 3.600-3.800" /></>,
  celular: <><rect x="7" y="3.500" width="10" height="17" rx="2.250" /><path d="M11 17.500h2" /></>,
  fechar: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
  cadeado: <><rect x="5.5" y="10.5" width="13" height="9.5" rx="2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></>,
  // Pagina inicial (10/12/2026): ambientes e tipos de papel do pedido, desenhados aqui, no mesmo traco.
  sofa: <><path d="M6 11V8.5A2.5 2.5 0 0 1 8.5 6h7A2.5 2.5 0 0 1 18 8.5V11" /><path d="M4 13.75a1.75 1.75 0 0 1 3.5 0V15h9v-1.25a1.75 1.75 0 0 1 3.5 0V18H4z" /><path d="M6 18v1.5M18 18v1.5" /></>,
  cama: <><path d="M4 18.5V7.5" /><path d="M4 12.5h16v6" /><path d="M4 15.5h16" /><path d="M7 12.5V10h5v2.5" /></>,
  cozinha: <><path d="M5 10.5h14v5.5a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z" /><path d="M3 10.5h18" /><path d="M9.5 7.5c0-1.2 1-1.5 1-2.75M14 7.5c0-1.2 1-1.5 1-2.75" /></>,
  banheiro: <><path d="M5 20V7.5a3 3 0 0 1 3-3h1" /><path d="M9 4.5a4 4 0 0 1 4 4v.5" /><path d="M9 9h8" /><path d="M10.5 12v1M13 12v1M15.5 12v1M11.75 15.5v1M14.25 15.5v1" /></>,
  porta: <><rect x="6" y="3.5" width="12" height="17" rx="1.5" /><path d="M5 20.5h14M14.5 12.25h.2" /></>,
  loja: <><path d="M4 9.5 5.5 5h13L20 9.5" /><path d="M4 9.5a2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0" /><path d="M5.5 11.5V19h13v-7.5" /><path d="M10 19v-4.5h4V19" /></>,
  rolo: <><ellipse cx="8" cy="6" rx="3" ry="2" /><path d="M5 6v12c0 1.1 1.3 2 3 2s3-.9 3-2V6" /><path d="M11 8h8l-2 3 2 3h-8" /></>,
  textura: <><rect x="4" y="4" width="16" height="16" rx="2.5" /><path d="M4 9.5c2-1.5 4-1.5 6 0s4 1.5 6 0 2.6-1.1 4 0M4 14.5c2-1.5 4-1.5 6 0s4 1.5 6 0 2.6-1.1 4 0" /></>,
  adesivo: <><path d="M5 4.5h14v9l-5 5H5z" /><path d="M14 18.5v-5h5" /></>,
  casa: <><path d="m4 11 8-6.5 8 6.5" /><path d="M6 9.5v10h12v-10" /><path d="M10 19.5v-5h4v5" /></>,
  grupo: <><circle cx="9" cy="8.5" r="3" /><path d="M3.5 19c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5" /><path d="M15.5 5.8a3 3 0 0 1 0 5.4" /><path d="M17 14.6c2 .5 3.2 1.9 3.5 4.4" /></>,
  aspas: <path d="M7 7.5C5 8 4.5 9.5 4.5 11.5V16H9v-4.5H6.8c0-1 .5-1.8 1.5-2.2zM16 7.5c-2 .5-2.5 2-2.5 4V16H18v-4.5h-2.2c0-1 .5-1.8 1.5-2.2z" />,
};

export default function Icone({ nome, tamanho = 20, cheio = false, className }) {
  return (
    <svg aria-hidden="true" className={className ? `tl-icone ${className}` : 'tl-icone'} fill={cheio ? 'currentColor' : 'none'} height={tamanho}
      stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" viewBox="0 0 24 24" width={tamanho}>
      {TRACOS[nome] || null}
    </svg>
  );
}
