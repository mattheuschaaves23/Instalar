import { useEffect, useRef, useState } from 'react';
import './InstallationReels.css';

const instagram = 'https://www.instagram.com/beminstaladohd';
const reels = [
  ['DPxGBuqjO0r', 'Aplicação de papel geométrico no alto da parede'],
  ['DbRAmtNTx1W', 'Lavabo verde com painel de garças'],
  ['DZ54rD3tPqt', 'Mapa-múndi no quarto do bebê'],
  ['DTYLnpIjhNx', 'Acabamento do papel de parede com iluminação indireta'],
  ['DTeTx0cDL6N', 'Painel com fundo do mar e prancha de surfe'],
  ['Dg0mnpHS8Ro', 'Jardim em aquarela no quarto infantil'],
  ['DTnXLFkjk_N', 'Mural de esportes'],
  ['DbEOQ9PqGqG', 'Quarto de bebê com estampa floral'],
  ['Dg_N_mAN1fx', 'Instalação de um painel de floresta'],
  ['DTdRGJyjhGj', 'Árvore com pássaros na parede'],
  ['DXNlnkZkeQ0', 'Lavabo com garças em tons de terracota'],
  ['CyG3nX0A9HT', 'Quarto infantil com animais e balões'],
  ['DfpPhW5IoFT', 'Escritório com estampa de cidade em preto e branco'],
];

const wrap = (index) => (index + reels.length) % reels.length;
const edge = Math.floor(reels.length / 2);

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(document.documentElement.dataset.siteMotion === 'reduced' || !!query?.matches);
    update();
    query?.addEventListener?.('change', update);
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-site-motion'] });
    return () => {
      observer.disconnect();
      query?.removeEventListener?.('change', update);
    };
  }, []);
  return reduced;
}

export default function InstallationReels() {
  const track = useRef(null);
  const touch = useRef(null);
  const [center, setCenter] = useState(0);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(false);
  const [hovered, setHovered] = useState(false);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!window.IntersectionObserver) {
      setVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(track.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || reduced || paused || hovered) return undefined;
    const timer = window.setInterval(() => {
      if (!document.hidden && !touch.current) setCenter((index) => wrap(index + 1));
    }, 3800);
    return () => window.clearInterval(timer);
  }, [visible, reduced, paused, hovered]);

  function step(direction) {
    setPaused(true);
    setCenter((index) => wrap(index + direction));
  }

  function navigate(event, index) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = wrap(index + (event.key === 'ArrowRight' ? 1 : -1));
    setCenter(next);
    track.current.children[next].focus({ preventScroll: true });
  }

  function onTouchEnd(event) {
    if (!touch.current) return;
    const { clientX, clientY } = event.changedTouches[0];
    const dx = clientX - touch.current.clientX;
    const dy = clientY - touch.current.clientY;
    touch.current = null;
    if (Math.abs(dx) > Math.max(32, Math.abs(dy))) step(dx < 0 ? 1 : -1);
  }

  return (
    <section className="lp6-reels" id="instalacoes" aria-labelledby="lp6-reels-title" aria-roledescription="carrossel">
      <h2 id="lp6-reels-title">Instalações <em>de perto.</em></h2>
      <div
        className="lp6-reels-track"
        ref={track}
        onFocus={() => setPaused(true)}
        onTouchStart={(event) => { touch.current = event.touches.length === 1 ? event.touches[0] : null; }}
        onTouchCancel={() => { touch.current = null; }}
        onTouchEnd={onTouchEnd}
      >
        {reels.map(([id, title], index) => {
          // Swap the two outermost positions beyond the viewport, without flying across the row.
          const slot = wrap(index - center + edge) - edge;
          return (
            <a
              key={id}
              className="lp6-reel"
              data-edge={Math.abs(slot) === edge || undefined}
              style={{ '--slot': slot, '--bend': slot ** 2 }}
              href={instagram + '/reel/' + id + '/'}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Assistir no Instagram: ${title} (${index + 1} de ${reels.length}, nova aba)`}
              tabIndex={slot === 0 ? 0 : -1}
              onKeyDown={(event) => navigate(event, index)}
              onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHovered(true); }}
              onPointerLeave={() => setHovered(false)}
            >
              <span className="lp6-reel-screen">
                <span className="lp6-reel-caption">{title}</span>
                <img
                  alt=""
                  loading="lazy"
                  decoding="async"
                  fetchPriority="low"
                  draggable="false"
                  src={`/landing/reels/${id}.webp`}
                  onError={(event) => { event.currentTarget.hidden = true; }}
                />
                <span className="lp6-reel-play" aria-hidden="true">
                  <svg viewBox="0 0 20 20" fill="currentColor"><path d="M6 3L17 10 6 17Z" /></svg>
                </span>
              </span>
            </a>
          );
        })}
      </div>
      <div className="lp6-reels-controls">
        <button type="button" aria-label="Vídeo anterior" onClick={() => step(-1)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7" /></svg>
        </button>
        {!reduced && (
          <button type="button" aria-label={paused ? 'Reproduzir carrossel' : 'Pausar carrossel'} onClick={() => setPaused(!paused)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {paused ? <path d="M7 4L20 12 7 20Z" fill="currentColor" /> : <path d="M9 6v12M15 6v12" strokeWidth="3" />}
            </svg>
          </button>
        )}
        <button type="button" aria-label="Próximo vídeo" onClick={() => step(1)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7" /></svg>
        </button>
      </div>
    </section>
  );
}
