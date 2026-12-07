// Teclado do celular (rodada 4, 07/12/2026): o campo em foco ficava cortado (cerca de 13 px) ou atras da barra fixa
// quando o teclado abria, porque no iPhone a janela de layout nao encolhe: so a "visualViewport" encolhe.
// Ao focar um campo e a cada mudanca de tamanho da janela visivel, o campo e trazido para dentro dela com folga.
const CAMPOS = 'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]), textarea, select, [contenteditable="true"]';
export const FOLGA_TECLADO = 16;

export function precisaRolar(retangulo, alturaVisivel, topoVisivel = 0, folga = FOLGA_TECLADO) {
  if (!retangulo || !alturaVisivel) return false;
  return retangulo.bottom > topoVisivel + alturaVisivel - folga || retangulo.top < topoVisivel + folga;
}

export function trazerCampoAVista(campo, janela = window) {
  if (!campo?.matches?.(CAMPOS)) return false;
  const visivel = janela.visualViewport;
  const altura = visivel?.height || janela.innerHeight;
  const topo = visivel?.offsetTop || 0;
  if (!precisaRolar(campo.getBoundingClientRect(), altura, topo)) return false;
  campo.scrollIntoView({ block: 'center', inline: 'nearest' });
  return true;
}

export function instalarCampoAVista(janela = window) {
  const documento = janela.document;
  let espera = 0;
  const conferir = () => {
    janela.clearTimeout(espera);
    // O teclado leva um instante para subir; confere depois da animacao.
    espera = janela.setTimeout(() => trazerCampoAVista(documento.activeElement, janela), 250);
  };
  documento.addEventListener('focusin', conferir);
  janela.visualViewport?.addEventListener('resize', conferir);
  return () => {
    janela.clearTimeout(espera);
    documento.removeEventListener('focusin', conferir);
    janela.visualViewport?.removeEventListener('resize', conferir);
  };
}
