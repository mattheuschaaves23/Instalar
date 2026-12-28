import { useEffect, useRef, useState } from 'react';
import { safeLocalStorage } from '../../utils/safeStorage';
import { useReelTrack } from './useReelTrack';
import './InstallationReels.css';

const glidePreference = 'instalar-reels-glide';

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

function ReelPlayer({ reel: [id, title], onClose }) {
  const dialog = useRef(null);

  useEffect(() => {
    const player = dialog.current;
    player.showModal();
    return () => player.close();
  }, []);

  return (
    <dialog
      className="lp6-reel-player"
      ref={dialog}
      aria-labelledby="lp6-video-title"
      onClose={(event) => { if (!event.currentTarget.open) onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current.close(); }}
    >
      <div className="lp6-video-header">
        <h3 id="lp6-video-title">{title}</h3>
        <button type="button" aria-label="Fechar vídeo" onClick={() => dialog.current.close()}>×</button>
      </div>
      <iframe
        title={title}
        src={`https://www.instagram.com/reel/${id}/embed/`}
        sandbox="allow-scripts allow-same-origin allow-presentation"
        allow="fullscreen; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
      />
    </dialog>
  );
}

export default function InstallationReels() {
  const [video, setVideo] = useState(null);
  const [paused, setPaused] = useState(false);
  const [glideEnabled, setGlideEnabled] = useState(() => safeLocalStorage.getItem(glidePreference) === '1');
  const reduced = useReducedMotion();
  const { center, navigate, trackProps } = useReelTrack(reels.length, {
    reduced, allowGlide: !reduced || glideEnabled, paused: paused || !!video, setPaused,
  });

  function toggleGlide() {
    if (glideEnabled) safeLocalStorage.removeItem(glidePreference);
    else safeLocalStorage.setItem(glidePreference, '1');
    setGlideEnabled(!glideEnabled);
  }

  return (
    <section className="lp6-reels" id="instalacoes" aria-labelledby="lp6-reels-title" aria-roledescription="carrossel">
      <h2 id="lp6-reels-title">Instalações <em>de perto.</em></h2>
      <div className="lp6-reels-track" {...trackProps}>
        {reels.map(([id, title], index) => {
          const slot = index >= reels.length / 2 ? index - reels.length : index;
          return (
            <button
              type="button"
              key={id}
              className="lp6-reel"
              style={{ '--slot': slot }}
              aria-label={`Assistir: ${title} (${index + 1} de ${reels.length})`}
              aria-haspopup="dialog"
              aria-keyshortcuts="ArrowLeft ArrowRight"
              tabIndex={index === center ? 0 : -1}
              onClick={() => setVideo(reels[index])}
              onKeyDown={(event) => navigate(event, index)}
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
            </button>
          );
        })}
      </div>
      {reduced ? (
        <button className="lp6-reels-toggle lp6-reels-glide" type="button" onClick={toggleGlide}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={glideEnabled ? 'M4 12l5 5L20 6' : 'M3 12h18m-6-6 6 6-6 6M6 7h4m-4 10h4'} />
          </svg>
          {glideEnabled ? 'Desativar deslize suave' : 'Ativar deslize suave'}
        </button>
      ) : (
        <button className="lp6-reels-toggle" type="button" aria-label={paused ? 'Reproduzir carrossel' : 'Pausar carrossel'} onClick={() => setPaused(!paused)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={paused ? 'M7 4l12 8-12 8Z' : 'M8 5v14m8-14v14'} />
          </svg>
        </button>
      )}
      {video && <ReelPlayer reel={video} onClose={() => setVideo(null)} />}
    </section>
  );
}
