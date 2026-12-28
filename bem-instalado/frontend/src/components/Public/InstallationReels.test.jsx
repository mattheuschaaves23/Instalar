// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import InstallationReels from './InstallationReels';

HTMLDialogElement.prototype.showModal ??= function showModal() { this.open = true; };
HTMLDialogElement.prototype.close ??= function close() { this.open = false; };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.removeItem('instalar-reels-glide');
  delete document.documentElement.dataset.siteMotion;
});

function carousel(pointerType = 'mouse') {
  const queue = new Map();
  let id = 0;
  vi.spyOn(window.performance, 'now').mockReturnValue(0);
  vi.stubGlobal('requestAnimationFrame', (cb) => { queue.set(++id, cb); return id; });
  vi.stubGlobal('cancelAnimationFrame', (key) => queue.delete(key));
  const { container } = render(<InstallationReels />);
  const track = container.querySelector('.lp6-reels-track');
  const buttons = Array.from(track.children);
  const first = buttons[0];
  Object.defineProperty(first, 'offsetWidth', { value: 160 });

  function pointer(type, x, time, y = 50) {
    const event = new PointerEvent(type, {
      pointerId: 1, pointerType, isPrimary: true, button: 0, clientX: x, clientY: y, bubbles: true,
    });
    Object.defineProperty(event, 'timeStamp', { value: 1000 + time });
    fireEvent(first, event);
  }

  function frame(time) {
    const jobs = [...queue.values()];
    queue.clear();
    jobs.forEach((cb) => cb(time));
  }

  return {
    first, pointer, frame, queue, buttons,
    slot: (index) => Number(buttons[index].style.getPropertyValue('--slot')),
  };
}

describe('arraste das instalações', () => {
  it('acompanha o mouse, perde velocidade até alinhar e não abre vídeo no fim do arraste', () => {
    const { pointer, first, frame, slot, queue, buttons } = carousel();
    pointer('pointerdown', 400, 0);
    pointer('pointermove', 216, 90);
    expect(slot(1)).toBeCloseTo(0);
    pointer('pointerup', 216, 92);
    expect(fireEvent.click(first, { detail: 1 })).toBe(false);
    expect(document.querySelector('dialog')).toBeNull();
    frame(100);
    const a = slot(1);
    frame(200);
    const b = slot(1);
    expect(a).toBeLessThan(0);
    expect(b).toBeLessThan(a);
    expect(a - b).toBeLessThan(-a);
    frame(2200);
    const centered = buttons.findIndex((button) => button.tabIndex === 0);
    expect(centered).toBeGreaterThan(1);
    expect(slot(centered)).toBe(0);
    expect(queue.size).toBe(0);
  });

  for (const [device, direction] of [['mouse', 1], ['touch', -1]]) {
    it(`desacelera gradualmente após um impulso rápido e dá a volta com ${device}`, () => {
      const { pointer, frame, slot, buttons, queue } = carousel(device);
      pointer('pointerdown', 350, 0);
      pointer('pointermove', 350 - direction * 184, 20);
      pointer('pointerup', 350 - direction * 184, 22);

      let previous = slot(0);
      let speed = Infinity;
      let distance = 0;
      for (let time = 100; time <= 1400; time += 100) {
        frame(time);
        const delta = direction * (previous - slot(0));
        // Unwrap the loop to measure the distance per 100 ms, including the seam.
        const step = delta - buttons.length * Math.round(delta / buttons.length);
        expect(step).toBeGreaterThan(0);
        expect(step).toBeLessThan(speed);
        distance += step;
        speed = step;
        previous = slot(0);
      }
      expect(distance).toBeGreaterThan(buttons.length);
      frame(2200);
      expect(queue.size).toBe(0);
      expect(slot(buttons.findIndex((button) => button.tabIndex === 0))).toBe(0);
    });
  }

  it('usa o último trecho do gesto mesmo quando só chega ao soltar', () => {
    const { pointer, frame, slot } = carousel();
    pointer('pointerdown', 400, 0);
    pointer('pointermove', 354, 70);
    pointer('pointerup', 216, 88);
    expect(slot(1)).toBeCloseTo(0);
    frame(100);
    expect(slot(1)).toBeLessThan(0);
  });

  it('interrompe a inércia ao tocar de novo e não lança a faixa depois de segurar', () => {
    const { pointer, frame, slot, queue } = carousel('touch');
    pointer('pointerdown', 120, 0);
    pointer('pointermove', 304, 80);
    pointer('pointerup', 304, 90);
    frame(120);
    const held = slot(0);
    expect(held).toBeGreaterThan(1);
    pointer('pointerdown', 250, 210);
    expect(queue.size).toBe(0);
    pointer('pointermove', 66, 255);
    expect(slot(0)).toBeCloseTo(held - 1);
    pointer('pointerup', 66, 510);
    frame(320);
    expect(slot(0)).toBe(Math.round(held - 1));
    expect(queue.size).toBe(0);
  });

  it('mantém o impulso após segurar parado e arrastar em um único movimento', () => {
    const { pointer, frame, slot } = carousel('touch');
    pointer('pointerdown', 320, 0);
    pointer('pointermove', 136, 950);
    pointer('pointerup', 136, 955);
    frame(150);
    expect(slot(1)).toBeLessThan(0);
  });

  it('um toque durante a desaceleração só freia, o próximo abre o vídeo', () => {
    const { pointer, first, frame, queue } = carousel('touch');
    pointer('pointerdown', 320, 0);
    pointer('pointermove', 136, 40);
    pointer('pointerup', 136, 45);
    frame(200);
    expect(queue.size).toBe(1);
    pointer('pointerdown', 140, 245);
    pointer('pointerup', 140, 275);
    expect(fireEvent.click(first, { detail: 1 })).toBe(false);
    expect(document.querySelector('dialog')).toBeNull();
    frame(500);
    expect(queue.size).toBe(0);
    pointer('pointerdown', 140, 720);
    pointer('pointerup', 140, 760);
    fireEvent.click(first, { detail: 1 });
    expect(document.querySelector('dialog')?.open).toBe(true);
  });

  it('lembra o deslize manual neste navegador sem reativar o movimento automático do carrossel', () => {
    document.documentElement.dataset.siteMotion = 'smooth';
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const flick = ({ pointer }) => {
      pointer('pointerdown', 320, 0);
      pointer('pointermove', 136, 40);
      pointer('pointerup', 136, 45);
    };
    const initial = carousel();
    flick(initial);
    expect(initial.queue.size).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Ativar deslize suave' }));
    flick(initial);
    expect(initial.queue.size).toBe(1);
    cleanup();

    const interval = vi.spyOn(window, 'setInterval');
    const restored = carousel();
    expect(interval).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /carrossel/ })).toBeNull();
    fireEvent.keyDown(restored.first, { key: 'ArrowRight' });
    expect(restored.slot(1)).toBe(0);
    expect(restored.queue.size).toBe(0);
    flick(restored);
    restored.frame(120);
    expect(restored.slot(2)).toBeLessThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Desativar deslize suave' }));
    expect(restored.queue.size).toBe(0);
    cleanup();

    const disabled = carousel();
    flick(disabled);
    expect(disabled.queue.size).toBe(0);
    expect(document.documentElement.dataset.siteMotion).toBe('smooth');
  });

  it('mantém a rolagem vertical livre e aceita gestos para trás sem animar no modo reduzido', () => {
    document.documentElement.dataset.siteMotion = 'reduced';
    const { pointer, slot, queue, buttons } = carousel('touch');
    pointer('pointerdown', 120, 0);
    pointer('pointermove', 128, 40, 110);
    pointer('pointercancel', 128, 60, 120);
    expect(slot(0)).toBe(0);
    pointer('pointerdown', 110, 100);
    pointer('pointermove', 294, 145);
    pointer('pointerup', 294, 152);
    expect(slot(buttons.length - 1)).toBe(0);
    expect(queue.size).toBe(0);
  });
});
