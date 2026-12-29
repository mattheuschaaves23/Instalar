import { useCallback, useEffect, useRef, useState } from 'react';
import { useReelTrack } from './useReelTrack';
import './InstallationReels.css';

// Only use posts whose embedded player can play here, without an Instagram redirect.
const reels = [
  ['DPxGBuqjO0r', 'Aplicação de papel geométrico no alto da parede'],
  ['DTYLnpIjhNx', 'Acabamento do papel de parede com iluminação indireta'],
  ['Dg0mnpHS8Ro', 'Jardim em aquarela no quarto infantil'],
  ['DTnXLFkjk_N', 'Mural de esportes'],
  ['DbEOQ9PqGqG', 'Quarto de bebê com estampa floral'],
  ['Dg_N_mAN1fx', 'Instalação de um painel de floresta'],
  ['CyG3nX0A9HT', 'Quarto infantil com animais e balões'],
  ['DfpPhW5IoFT', 'Escritório com estampa de cidade em preto e branco'],
];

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

function Reel({ reel: [id, title], index, center, navigate, onActivate, revision, active }) {
  const screen = useRef(null);
  const [mounted, setMounted] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const slot = index >= reels.length / 2 ? index - reels.length : index;

  useEffect(() => {
    if (!window.IntersectionObserver) {
      setMounted(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setMounted(true);
      observer.disconnect();
    });
    observer.observe(screen.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setLoaded(false);
  }, [revision]);

  return (
    <div className="lp6-reel" style={{ '--slot': slot }}>
      <div className="lp6-reel-screen" data-active={active || undefined} ref={screen}>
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
        {mounted && (
          <iframe
            key={revision}
            data-index={index}
            title={title}
            className={loaded ? 'is-loaded' : ''}
            src={`https://www.instagram.com/reel/${id}/embed/`}
            sandbox="allow-scripts allow-same-origin allow-presentation"
            referrerPolicy="strict-origin-when-cross-origin"
            tabIndex={index === center ? 0 : -1}
            onLoad={() => setLoaded(true)}
            onFocus={() => onActivate(index)}
          />
        )}
        <button
          className="lp6-reel-handle"
          type="button"
          aria-label={`Selecionar: ${title} (${index + 1} de ${reels.length})`}
          aria-keyshortcuts="ArrowLeft ArrowRight"
          tabIndex={index === center ? 0 : -1}
          onKeyDown={(event) => navigate(event, index)}
          onClick={() => screen.current.querySelector('iframe')?.focus()}
        />
      </div>
    </div>
  );
}

export default function InstallationReels() {
  const [active, setActive] = useState(null);
  const [revisions, setRevisions] = useState({});
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const stopped = paused || active !== null;
  const { visible, center, navigate, trackProps } = useReelTrack(reels.length, {
    reduced, paused: stopped, setPaused,
  });

  // The embedded player is cross-origin. Unmount the previous player to stop its audio.
  const activate = useCallback((index) => {
    if (active === index) return;
    if (active !== null) {
      setRevisions((current) => ({ ...current, [active]: (current[active] || 0) + 1 }));
    }
    setActive(index);
  }, [active]);

  useEffect(() => {
    if (!visible) activate(null);
  }, [visible, activate]);

  useEffect(() => {
    // Moving directly between two frames doesn't fire a second window blur.
    const checkFocus = () => {
      const frame = document.activeElement;
      if (frame?.matches('.lp6-reel-screen iframe')) activate(Number(frame.dataset.index));
    };
    window.addEventListener('blur', checkFocus);
    const timer = active === null ? null : window.setInterval(checkFocus, 150);
    return () => {
      window.removeEventListener('blur', checkFocus);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [active, activate]);

  return (
    <section className="lp6-reels" id="instalacoes" aria-labelledby="lp6-reels-title" aria-roledescription="carrossel">
      <h2 id="lp6-reels-title">Instalações <em>de perto.</em></h2>
      <div
        className="lp6-reels-track"
        {...trackProps}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') activate(null);
        }}
        onPointerMove={(event) => {
          trackProps.onPointerMove(event);
          if (event.currentTarget.dataset.dragging) activate(null);
        }}
      >
        {reels.map((reel, index) => (
          <Reel
            key={reel[0]}
            reel={reel}
            index={index}
            center={center}
            navigate={navigate}
            onActivate={activate}
            revision={revisions[index] || 0}
            active={active === index}
          />
        ))}
      </div>
      {!reduced && (
        <button
          className="lp6-reels-toggle"
          type="button"
          aria-label={stopped ? 'Reproduzir carrossel' : 'Pausar carrossel'}
          onClick={() => {
            activate(null);
            setPaused(!stopped);
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={stopped ? 'M7 4l12 8-12 8Z' : 'M8 5v14m8-14v14'} />
          </svg>
        </button>
      )}
    </section>
  );
}
