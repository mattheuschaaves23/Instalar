// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { instalarCampoAVista, precisaRolar, trazerCampoAVista } from './campoAVista';

afterEach(() => { document.body.innerHTML = ''; vi.useRealTimers(); });

function campoEm(topo, altura = 48) {
  const campo = document.createElement('input');
  document.body.append(campo);
  campo.getBoundingClientRect = () => ({ top: topo, bottom: topo + altura, left: 0, right: 300, width: 300, height: altura });
  campo.scrollIntoView = vi.fn();
  return campo;
}

describe('campo em foco com o teclado aberto', () => {
  it('campo 13 px cortado pela borda de baixo da janela visível pede rolagem (o caso de Entrar e Cadastro)', () => {
    // janela visivel de 508 px (844 menos o teclado); campo de 473 a 521: 13 px para fora
    expect(precisaRolar({ top: 473, bottom: 521 }, 508)).toBe(true);
    expect(precisaRolar({ top: 300, bottom: 348 }, 508)).toBe(false);
    // encostado na borda tambem rola: precisa de folga para o cursor e o rotulo
    expect(precisaRolar({ top: 452, bottom: 500 }, 508)).toBe(true);
  });

  it('usa a janela visível (visualViewport), não a de layout, que no iPhone não encolhe', () => {
    const campo = campoEm(473);
    expect(trazerCampoAVista(campo, { innerHeight: 844, visualViewport: { height: 508, offsetTop: 0 } })).toBe(true);
    expect(campo.scrollIntoView).toHaveBeenCalledWith({ block: 'center', inline: 'nearest' });
    const outro = campoEm(473);
    expect(trazerCampoAVista(outro, { innerHeight: 844, visualViewport: { height: 844, offsetTop: 0 } })).toBe(false);
    expect(outro.scrollIntoView).not.toHaveBeenCalled();
  });

  it('não mexe em caixa de seleção, botão ou arquivo', () => {
    const caixa = campoEm(473); caixa.type = 'checkbox';
    expect(trazerCampoAVista(caixa, { innerHeight: 508 })).toBe(false);
    const botao = document.createElement('button'); botao.scrollIntoView = vi.fn();
    expect(trazerCampoAVista(botao, { innerHeight: 508 })).toBe(false);
  });

  it('confere de novo quando o teclado termina de abrir (resize da janela visível) e se desliga ao sair', () => {
    vi.useFakeTimers();
    const ouvintes = {};
    const visualViewport = { height: 844, offsetTop: 0, addEventListener: (tipo, fn) => { ouvintes[tipo] = fn; }, removeEventListener: vi.fn() };
    const janela = { document, innerHeight: 844, visualViewport, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) };
    const desligar = instalarCampoAVista(janela);
    const campo = campoEm(473);
    campo.focus();
    vi.advanceTimersByTime(300);
    expect(campo.scrollIntoView).not.toHaveBeenCalled();
    visualViewport.height = 508;
    ouvintes.resize();
    vi.advanceTimersByTime(300);
    expect(campo.scrollIntoView).toHaveBeenCalledTimes(1);
    desligar();
    expect(visualViewport.removeEventListener).toHaveBeenCalledWith('resize', expect.any(Function));
  });
});
