import { readClientRequestTrackingHash } from './clientRequest';
import linkContract from '../../../shared/installerClientLink.json';

export const PROFILE_SECTIONS = [
  { id: 'projetos', label: 'Projetos', icon: 'grid' },
  { id: 'agenda', label: 'Agenda', icon: 'calendar' },
  { id: 'avaliacoes', label: 'Avaliações', icon: 'star' },
  { id: 'informacoes', label: 'Informações', icon: 'document' },
];

export const REVIEW_FORM_ANCHOR = 'avaliar-instalador';

function isSection(value) {
  return value === REVIEW_FORM_ANCHOR || PROFILE_SECTIONS.some(({ id }) => id === value);
}

const linkTokenPattern = new RegExp(linkContract.tokenPattern);
export function readInstallerLinkTokenFromHash(hash) {
  const token = new URLSearchParams(String(hash || '').replace(/^#/, '')).get(linkContract.fragmentKey) || '';
  return linkTokenPattern.test(token) ? token : '';
}

export function readChoiceFromHash(hash) {
  const value = new URLSearchParams(String(hash || '').replace(/^#/, '')).get('escolha') || '';
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : '';
}

export function readProfileSection(hash) {
  const fragment = String(hash || '').replace(/^#/, '');
  const section = readClientRequestTrackingHash(hash) || readInstallerLinkTokenFromHash(hash) || readChoiceFromHash(hash)
    ? new URLSearchParams(fragment).get('secao')
    : fragment;
  return isSection(section) ? section : '';
}

export function buildProfileSectionHash(section, hash = '') {
  const target = isSection(section) ? section : PROFILE_SECTIONS[0].id;
  const invite = readInstallerLinkTokenFromHash(hash);
  if (invite) return `#${new URLSearchParams({ [linkContract.fragmentKey]: invite, secao: target })}`;
  const tracking = readClientRequestTrackingHash(hash);
  const choice = readChoiceFromHash(hash);
  if (choice && !tracking) return `#${new URLSearchParams({ escolha: choice, secao: target })}`;
  if (!tracking) return `#${target}`;
  return `#${new URLSearchParams({
    pedido: String(tracking.id),
    acesso: tracking.client_access_token,
    secao: target,
  })}`;
}
