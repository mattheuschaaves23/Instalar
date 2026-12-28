import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import './ClientLanding.css';
import PageMetadata from './PageMetadata';
import InstallationReels from './InstallationReels';
import BrandImage from '../Layout/BrandImage';
import legalDocuments from '../../../../shared/legalDocuments.json';

const REQUEST_PATH = '/cliente';
const CLIENT_LOGIN_PATH = '/cliente/entrar';
const INSTALLER_LOGIN_PATH = '/instalador/entrar';

const prefersReducedMotion = () => document.documentElement.dataset.siteMotion === 'reduced'
  || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

function Header() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 24);
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <header className={`lp6-header${scrolled ? ' is-scrolled' : ''}`}>
      <Link aria-label="InstalarPro — página inicial" className="lp6-brand" to="/">
        <BrandImage fetchPriority="high" surface="dark" variant="wordmark" />
      </Link>

      <nav aria-label="Navegação principal" className="lp6-nav">
        <a href="#como-funciona">Como funciona</a>
        <Link to={INSTALLER_LOGIN_PATH}>Sou instalador</Link>
      </nav>

      <div className="lp6-header-actions">
        <Link className="lp6-login" to={CLIENT_LOGIN_PATH}>
          Entrar <span aria-hidden="true">↗</span>
        </Link>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section aria-labelledby="lp6-hero-title" className="lp6-hero">
      <div className="lp6-hero-media">
        <img
          alt="Instalador finalizando uma parede elegante com papel de parede escuro"
          fetchPriority="high"
          src="/landing/hero-home-panoramico-v2.jpg"
        />
      </div>
      <div className="lp6-hero-gradient" aria-hidden="true" />
      <div className="lp6-hero-grain" aria-hidden="true" />
      <div className="lp6-hero-light" aria-hidden="true" />

      <div className="lp6-hero-content">
        <p className="lp6-eyebrow"><span /> Instalação de papel de parede</p>
        <h1 id="lp6-hero-title">
          <span>Encontre <em>instaladores</em></span>
          <span>de papel de parede</span>
          <span>na <em>sua região</em></span>
        </h1>
        <p className="lp6-hero-summary">
          Conte o que você precisa, compare os perfis dos instaladores e escolha
          quem vai atender seu pedido. Publicar é grátis.
        </p>
        <div className="lp6-hero-actions">
          <Link className="lp6-primary-cta" to={REQUEST_PATH}>
            Encontrar instaladores <span aria-hidden="true">→</span>
          </Link>
          <a className="lp6-secondary-cta" href="#como-funciona">
            Ver como funciona
          </a>
        </div>
      </div>
    </section>
  );
}

const processSteps = [
  {
    number: '01',
    title: 'Conte o que precisa.',
    text: 'Crie seu pedido com localização, medidas e detalhes do ambiente.',
  },
  {
    number: '02',
    title: 'Receba interessados.',
    text: 'Instaladores próximos encontram o projeto e demonstram interesse.',
  },
  {
    number: '03',
    title: 'Escolha quem chamar.',
    text: 'Compare os profissionais disponíveis e decida com quem conversar.',
  },
];

function Process() {
  return (
    <section aria-labelledby="lp6-process-title" className="lp6-process" id="como-funciona">
      <div className="lp6-process-intro" data-reveal="left">
        <p>Simples do início ao fim</p>
        <h2 id="lp6-process-title">
          Do pedido
          <em>à parede.</em>
        </h2>
      </div>

      <ol className="lp6-process-list">
        {processSteps.map((step) => (
          <li
            data-reveal="rise"
            key={step.number}
            style={{ '--lp6-reveal-delay': `${Number(step.number) * 110}ms` }}
          >
            <span>{step.number}</span>
            <div>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="lp6-final-cta" data-reveal="left">
        <p>Seu projeto pode começar agora.</p>
        <Link to={REQUEST_PATH}>
          Publicar meu pedido <span aria-hidden="true">→</span>
        </Link>
      </div>

      <footer className="lp6-footer" data-reveal="rise">
        <BrandImage surface="dark" variant="wordmark" />
        <p>Conecta quem precisa com quem sabe instalar.</p>
        <nav aria-label="Links institucionais">
          <Link to="/privacidade">Privacidade</Link>
          <Link to="/termos">Termos</Link>
          <Link to="/excluir-conta">Excluir conta</Link>
          <a href="mailto:instalaproo@gmail.com">Contato</a>
        </nav>
        <span>
          © {new Date().getFullYear()} InstalarPro
          <small>Grupo Bem Instalado · CNPJ {legalDocuments.controller.cnpj}</small>
        </span>
      </footer>
    </section>
  );
}

export default function ClientLanding() {
  const landingRef = useRef(null);

  useEffect(() => {
    const page = landingRef.current;
    if (!page) return undefined;

    const revealElements = Array.from(page.querySelectorAll('[data-reveal]'));
    let observer;

    if (!prefersReducedMotion() && window.IntersectionObserver) {
      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          });
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.12 }
      );
      revealElements.forEach((element) => observer.observe(element));
    } else {
      revealElements.forEach((element) => element.classList.add('is-visible'));
    }

    const hero = page.querySelector('.lp6-hero');
    const finePointer = window.matchMedia?.('(min-width: 821px) and (pointer: fine)');

    const handlePointerMove = (event) => {
      if (!hero || !finePointer?.matches || prefersReducedMotion()) return;
      const bounds = hero.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
      const y = Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height));
      hero.style.setProperty('--lp6-shift-x', `${(0.5 - x) * 12}px`);
      hero.style.setProperty('--lp6-shift-y', `${(0.5 - y) * 8}px`);
      hero.style.setProperty('--lp6-light-x', `${x * 100}%`);
      hero.style.setProperty('--lp6-light-y', `${y * 100}%`);
    };

    const resetPointer = () => {
      if (!hero) return;
      hero.style.setProperty('--lp6-shift-x', '0px');
      hero.style.setProperty('--lp6-shift-y', '0px');
      hero.style.setProperty('--lp6-light-x', '68%');
      hero.style.setProperty('--lp6-light-y', '40%');
    };

    hero?.addEventListener('pointermove', handlePointerMove, { passive: true });
    hero?.addEventListener('pointerleave', resetPointer);

    return () => {
      observer?.disconnect();
      hero?.removeEventListener('pointermove', handlePointerMove);
      hero?.removeEventListener('pointerleave', resetPointer);
    };
  }, []);

  return (
    <div className="lp6-page" ref={landingRef}>
      <PageMetadata
        canonicalPath="/"
        description="Encontre instaladores de papel de parede da sua região, envie seu pedido e acompanhe proposta e agendamento em um só lugar."
        title="InstalarPro | Encontre instaladores de papel de parede"
      />
      <a className="lp6-skip-link" href="#conteudo">Pular para o conteúdo</a>
      <Header />
      <main id="conteudo">
        <Hero />
        <InstallationReels />
        <Process />
      </main>
    </div>
  );
}
