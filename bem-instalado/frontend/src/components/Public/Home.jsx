import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import toast from 'react-hot-toast';
import api from '../../services/api';
import conditionLabels from '../../../../shared/proposalConditions.json';
import legalDocs from '../../../../shared/legalDocuments.json';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { useConfirm } from '../../contexts/ConfirmContext';
import {
  buildClientRequestTrackingHash,
  clearPublishedClientRequest,
  remembersPublishedRequest,
  readClientRequestTrackingHash,
  readPublishedClientRequest,
  writePublishedClientRequest,
  writeStoredClientRequest,
} from '../../utils/clientRequest';
import { getClientRequestProgress } from '../../utils/clientRequestProgress';
import BrandWordmark from '../Layout/BrandWordmark';
import PaginationControls from '../Layout/PaginationControls';
import Turnstile, { isTurnstileEnabled } from '../Security/Turnstile';
import './Home.css';
import './RequestComposer.css';
import PageMetadata from './PageMetadata';
import { RequestDetails, RequestReview } from './RequestStages';
import { prepareWalls } from '../../../../shared/requestWalls.mjs';
import quoteLimits from '../../../../shared/directQuoteDetails.json';
import RequestLocationMap from './RequestLocationMap';
import ApprovedRequestIcon from './RequestIcon';
import RequestManualAddress from './RequestManualAddress';
import { ADDRESS_LOOKUP_TIMEOUT, EMPTY_MANUAL_ADDRESS, addressSearchKey, isPostalQuery, manualAddressFromLocation, manualAddressFromQuery, buildManualLocation, postalDigits, validateManualAddress } from '../../utils/requestAddress';
import { getPreciseBrowserPosition, describeGpsAddress, manualAddressFromGps } from '../../utils/requestGeolocation';
import { installerRating } from '../../utils/installerRating';
import { BlockedAccounts, ModerationActions } from '../Moderation/Moderation';

const INSTALLERS_PER_PAGE = 6;
const MAX_REQUEST_PHOTOS = 4;
const MAX_REQUEST_PHOTO_SIZE = 4 * 1024 * 1024;
const SHOW_PUBLIC_INSTALLER_DIRECTORY = false;
const INITIAL_FILTERS = { search: '', city: '', state: '' };

const CATEGORY_OPTIONS = [
  { value: 'all', label: 'Todos', keywords: [] },
  { value: 'residential', label: 'Residencial', keywords: ['residential', 'residencial', 'casa', 'apartamento', 'sala', 'quarto'] },
  { value: 'commercial', label: 'Comercial', keywords: ['comercial', 'empresa', 'escritorio', 'escritório', 'loja'] },
  { value: 'textured', label: 'Texturizados', keywords: ['textured', 'textura', 'texturizado', 'texturizados'] },
  { value: 'vinyl', label: 'Vinilicos', keywords: ['vinil', 'vinílico', 'vinilico', 'vinilicos', 'vinílicos'] },
  { value: 'adhesive', label: 'Adesivos', keywords: ['adesivo', 'adesivos', 'autocolante', 'adesivacao'] },
];

const QUICK_FILTER_OPTIONS = [
  { value: 'all', label: 'Todos' },
  { value: 'verified', label: 'Verificados' },
  { value: 'available', label: 'Disponíveis' },
  { value: 'featured', label: 'Destaques' },
];

const PLACE_TYPE_OPTIONS = [
  {
    value: 'residential',
    title: 'Casa ou apartamento',
    description: 'Residência e áreas internas',
    icon: 'home',
  },
  {
    value: 'commercial',
    title: 'Empresa ou loja',
    description: 'Espaços comerciais',
    icon: 'building',
  },
  {
    value: 'other',
    title: 'Outro local',
    description: 'Outros ambientes',
    icon: 'map-pin',
  },
];

const PAPER_TYPE_OPTIONS = [
  {
    value: 'vinyl',
    title: 'Papel vinílico',
    description: 'Lavável e resistente',
    icon: 'roller',
  },
  {
    value: 'textured',
    title: 'Personalizado',
    description: 'Relevo e acabamento',
    icon: 'texture',
  },
  {
    value: 'adhesive',
    title: 'Adesivo',
    description: 'Autocolante decorativo',
    icon: 'sticker',
  },
  {
    value: 'all',
    title: 'Ainda não sei',
    description: 'Quero orientação',
    icon: 'question',
  },
];

const ROOM_OPTIONS = ['Sala', 'Quarto', 'Cozinha', 'Banheiro', 'Corredor', 'Comercial', 'Outro ambiente'];
const MATERIAL_STATUS_OPTIONS = [
  { value: 'bought', label: 'Já comprei o papel' },
  { value: 'need-help', label: 'Preciso de ajuda para comprar' },
  { value: 'not-sure', label: 'Ainda não sei o material' },
];
const MEASUREMENT_OPTIONS = [
  {
    value: 'unknown',
    label: 'Não sei as medidas',
    description: 'O profissional confirma antes do orçamento.',
  },
  {
    value: 'known',
    label: 'Tenho as medidas',
    description: 'Informe tamanho da parede ou quantidade de rolos.',
  },
  {
    value: 'visit',
    label: 'Quero visita técnica',
    description: 'O instalador confirma as medidas no local.',
  },
];
const URGENCY_OPTIONS = [
  { value: 'urgent', label: 'Urgente', description: 'Preciso resolver o quanto antes.' },
  { value: 'week', label: 'Esta semana', description: 'Quero tentar agendar ainda nesta semana.' },
  { value: 'days', label: 'Próximos dias', description: 'Tenho alguma flexibilidade de data.' },
  { value: 'quote', label: 'Ainda estou orçando', description: 'Quero comparar antes de escolher.' },
];
const CONTACT_PREFERENCE_OPTIONS = [
  { value: 'whatsapp', label: 'WhatsApp', description: 'Mais rápido para combinar fotos e detalhes.' },
  { value: 'phone', label: 'Ligação', description: 'Prefiro conversar por chamada.' },
  { value: 'any', label: 'Qualquer contato', description: 'Pode ser WhatsApp ou ligação.' },
];
const REQUEST_STEPS = [
  { value: 'service', label: 'Serviço' },
  { value: 'details', label: 'Detalhes' },
  { value: 'location', label: 'Localização' },
  { value: 'review', label: 'Confirmar' },
];
const INITIAL_SERVICE_REQUEST = {
  placeType: '',
  service: '',
  room: '',
  rooms: [],
  materialStatus: '',
  measurementStatus: '',
  walls: [],
  urgency: '',
  contactPreference: '',
  zipCode: '',
  neighborhood: '',
  addressReference: '',
  city: '',
  state: '',
  details: '',
  photos: [],
};
const INITIAL_REQUEST_CONTACT = {
  name: '',
  phone: '',
  email: '',
};
const LAST_REQUEST_STEP = REQUEST_STEPS.length - 1;

function RequestIcon(props) {
  return <ApprovedRequestIcon {...props} Fallback={AppIcon} />;
}

function AppIcon({ name, className = '' }) {
  const commonProps = {
    className,
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    strokeWidth: 1.8,
    viewBox: '0 0 24 24',
  };

  switch (name) {
    case 'bell':
      return (
        <svg {...commonProps}>
          <path d="M6 9a6 6 0 0 1 12 0v4.2l1.6 2.4a1 1 0 0 1-.83 1.55H5.23a1 1 0 0 1-.83-1.55L6 13.2V9Z" />
          <path d="M10 18a2 2 0 0 0 4 0" />
        </svg>
      );
    case 'map-pin':
      return (
        <svg {...commonProps}>
          <path d="M12 21s6-5.33 6-11a6 6 0 1 0-12 0c0 5.67 6 11 6 11Z" />
          <circle cx="12" cy="10" r="2.4" />
        </svg>
      );
    case 'target':
      return (
        <svg {...commonProps}>
          <circle cx="12" cy="12" r="7.5" />
          <circle cx="12" cy="12" r="3.2" />
          <path d="M12 2v2.2M12 19.8V22M2 12h2.2M19.8 12H22" />
        </svg>
      );
    case 'search':
      return (
        <svg {...commonProps}>
          <circle cx="11" cy="11" r="6.8" />
          <path d="m20 20-3.7-3.7" />
        </svg>
      );
    case 'filter':
      return (
        <svg {...commonProps}>
          <path d="M4 6h16l-6.4 7.1v4.9l-3.2-1.8v-3.1L4 6Z" />
        </svg>
      );
    case 'sort':
      return (
        <svg {...commonProps}>
          <path d="M8 6v12" />
          <path d="m5 9 3-3 3 3" />
          <path d="M16 18V6" />
          <path d="m13 15 3 3 3-3" />
        </svg>
      );
    case 'users':
      return (
        <svg {...commonProps}>
          <path d="M16 21v-1.3A4.7 4.7 0 0 0 11.3 15H7.7A4.7 4.7 0 0 0 3 19.7V21" />
          <circle cx="9.5" cy="8" r="3.2" />
          <path d="M21 21v-1.3a4.3 4.3 0 0 0-3.1-4.15" />
          <path d="M15.8 4.9a3.2 3.2 0 0 1 0 6.2" />
        </svg>
      );
    case 'home':
      return (
        <svg {...commonProps}>
          <path d="m3 10.6 9-7 9 7" />
          <path d="M5.5 9.8V20h13V9.8" />
        </svg>
      );
    case 'building':
      return (
        <svg {...commonProps}>
          <path d="M4 21V6.5A1.5 1.5 0 0 1 5.5 5H14v16" />
          <path d="M14 21V3.5A1.5 1.5 0 0 1 15.5 2H19a1 1 0 0 1 1 1V21" />
          <path d="M8 9h2M8 13h2M8 17h2M16 9h1.5M16 13h1.5M16 17h1.5" />
        </svg>
      );
    case 'texture':
      return (
        <svg {...commonProps}>
          <path d="M3 6c3-5 4 5 7 0s4 5 7 0 4 0 4 0M3 12c3-5 4 5 7 0s4 5 7 0 4 0 4 0M3 18c3-5 4 5 7 0s4 5 7 0 4 0 4 0" />
        </svg>
      );
    case 'roller':
      return (
        <svg {...commonProps}>
          <path d="m4 13 9-9a5 5 0 0 1 7 7l-9 9" />
          <ellipse cx="7" cy="17" rx="5" ry="4.5" transform="rotate(45 7 17)" />
          <circle cx="7" cy="17" r="1.4" />
        </svg>
      );
    case 'sticker':
      return (
        <svg {...commonProps}>
          <path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H18a1 1 0 0 1 1 1v10.5A6.5 6.5 0 0 1 12.5 21h-5A2.5 2.5 0 0 1 5 18.5v-13Z" />
          <path d="M12 21v-4.5A2.5 2.5 0 0 1 14.5 14H19" />
        </svg>
      );
    case 'question':
      return (
        <svg {...commonProps}>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9a2.5 2.5 0 0 1 5 .5c0 1.8-2.5 2-2.5 4M12 17h.01" />
        </svg>
      );
    case 'arrow-right':
      return <svg {...commonProps}><path d="M4 12h16m-6-6 6 6-6 6" /></svg>;
    case 'chevron-down':
      return <svg {...commonProps}><path d="m6 9 6 6 6-6" /></svg>;
    case 'check':
      return <svg {...commonProps}><path d="m5 12 4 4L19 6" /></svg>;
    case 'plus':
      return <svg {...commonProps}><circle cx="12" cy="12" r="9" /><path d="M7 12h10M12 7v10" /></svg>;
    case 'sofa':
      return <svg {...commonProps}><path d="M6 12V7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5M6 12a2 2 0 0 0-4 0v6h20v-6a2 2 0 0 0-4 0v3H6v-3ZM5 18v3m14-3v3" /></svg>;
    case 'bed':
      return <svg {...commonProps}><path d="M3 18V6h18v12M3 14h18M3 18v3m18-3v3M7 10h3v4H7Zm7 0h3v4h-3Z" /></svg>;
    case 'utensils':
      return <svg {...commonProps}><path d="M4 3v5a3 3 0 0 0 6 0V3M7 3v18M19 3c-3 3-4 6-4 10h4M19 3v18" /></svg>;
    case 'shower':
      return <svg {...commonProps}><path d="M8 9V7a4 4 0 0 1 8 0v2M6 11h12M8 15v1m4-1v1m4-1v1M6 19v1m6-1v1m6-1v1" /></svg>;
    case 'door':
      return <svg {...commonProps}><path d="M5 21V3h14v18M2 21h20M15 12h.01" /></svg>;
    case 'store':
      return <svg {...commonProps}><path d="M4 10v11h16V10M3 10l2-7h14l2 7M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M9 3v7m6-7v7M9 21v-6h6v6" /></svg>;
    case 'dots':
      return <svg {...commonProps}><circle cx="4" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="20" cy="12" r="1" /></svg>;
    case 'cart':
      return <svg {...commonProps}><path d="M2 3h3l3 13h11l3-10H6M10 21h.01M18 21h.01" /><circle cx="10" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></svg>;
    case 'ruler':
      return <svg {...commonProps}><path d="m3 16 13-13 5 5L8 21 3 16ZM13 6l2 2m-5 1 2 2m-5 1 2 2m-5 1 2 2" /></svg>;
    case 'pencil-ruler':
      return <svg {...commonProps}><path d="m4 3 17 17-4 1L3 7l1-4Zm12 0 5 5-7 7-5-5 7-7ZM8 14l-5 7 7-5M15 6l2 2M11 10l2 2" /></svg>;
    case 'worker':
      return <svg {...commonProps}><path d="M6 8a6 6 0 0 1 12 0M4 8h16M7 8v3a5 5 0 0 0 10 0V8M3 21v-2a5 5 0 0 1 5-5l4 4 4-4a5 5 0 0 1 5 5v2H3Zm5-3v3m8-3v3" /></svg>;
    case 'bolt':
      return <svg {...commonProps}><path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z" /></svg>;
    case 'calendar':
      return <svg {...commonProps}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M7 2v6m10-6v6" /></svg>;
    case 'clock':
      return <svg {...commonProps}><circle cx="12" cy="12" r="9" /><path d="M12 6v6h5" /></svg>;
    case 'phone':
      return <svg {...commonProps}><path d="m8 3 3 5-3 2c2 3 3 4 6 6l2-3 5 3c1 1-1 5-3 5C11 21 3 13 3 6c0-2 4-4 5-3Z" /></svg>;
    case 'whatsapp':
      return <svg {...commonProps}><path d="M5 19 2 22l1-6a9 9 0 1 1 2 3Z" /><path d="m9 7 1 3-1 1 4 4 1-1 3 1c0 3-3 3-6 1s-5-6-3-8l1-1Z" /></svg>;
    case 'mail':
      return <svg {...commonProps}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 6 9 7 9-7" /></svg>;
    case 'box':
      return <svg {...commonProps}><path d="m12 2 9 5v10l-9 5-9-5V7l9-5Zm0 20V12M3 7l9 5 9-5" /></svg>;
    case 'smile':
      return (
        <svg {...commonProps}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M9 10h.01M15 10h.01" />
          <path d="M8.5 14a5 5 0 0 0 7 0" />
        </svg>
      );
    case 'shield':
      return (
        <svg {...commonProps}>
          <path d="M12 3.2 5.4 5.9v5.2c0 4.2 2.8 8 6.6 9.7 3.8-1.7 6.6-5.5 6.6-9.7V5.9L12 3.2Z" />
          <path d="m9.5 12 1.7 1.8 3.4-3.8" />
        </svg>
      );
    case 'star':
      return (
        <svg {...commonProps}>
          <path d="m12 3.8 2.45 4.96 5.48.8-3.97 3.86.94 5.46L12 16.5l-4.9 2.58.94-5.46-3.97-3.86 5.48-.8L12 3.8Z" />
        </svg>
      );
    case 'heart':
      return (
        <svg {...commonProps}>
          <path d="m12 20.5-1.2-1.08C5.8 14.95 3 12.4 3 9.26A4.26 4.26 0 0 1 7.35 5a4.7 4.7 0 0 1 4.65 2.82A4.7 4.7 0 0 1 16.65 5 4.26 4.26 0 0 1 21 9.26c0 3.14-2.8 5.69-7.8 10.16L12 20.5Z" />
        </svg>
      );
    case 'message':
      return (
        <svg {...commonProps}>
          <path d="M5 6.5h14A1.5 1.5 0 0 1 20.5 8v8A1.5 1.5 0 0 1 19 17.5H9L4.5 20v-4A1.5 1.5 0 0 1 3.5 14.5V8A1.5 1.5 0 0 1 5 6.5Z" />
        </svg>
      );
    case 'profile':
      return (
        <svg {...commonProps}>
          <circle cx="12" cy="8.1" r="3.2" />
          <path d="M5 20a7 7 0 0 1 14 0" />
        </svg>
      );
    case 'logout':
      return (
        <svg {...commonProps}>
          <path d="M9 21H5.8A1.8 1.8 0 0 1 4 19.2V4.8A1.8 1.8 0 0 1 5.8 3H9" />
          <path d="M15.5 8.5 19 12l-3.5 3.5" />
          <path d="M19 12H9" />
        </svg>
      );
    case 'check-badge':
      return (
        <svg {...commonProps}>
          <path d="M12 3.4 14.7 5l3.08-.11.87 2.95L21 10l-1.35 2.16.52 3.02-2.8 1.22L15.9 19l-2.9-.64L10.1 19l-1.47-2.6-2.8-1.22.52-3.02L3 10l2.35-2.16.87-2.95L9.3 5 12 3.4Z" />
          <path d="m9.3 12 1.8 1.8 3.7-4" />
        </svg>
      );
    default:
      return (
        <svg {...commonProps}>
          <circle cx="12" cy="12" r="8" />
        </svg>
      );
  }
}

function getInitials(name) {
  return (name || 'IL')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function installerTextBlob(installer) {
  const serviceParts = [
    installer.services,
    installer.serviceCategories,
    installer.service_categories,
    installer.specialties,
    installer.tags,
  ].flatMap((value) => (Array.isArray(value) ? value : [value]));

  return normalizeText([
    installer.name,
    installer.display_name,
    installer.displayName,
    installer.businessName,
    installer.business_name,
    installer.company_name,
    installer.bio,
    installer.installation_method,
    installer.service_region,
    installer.city,
    installer.state,
    ...serviceParts,
  ].join(' '));
}

function matchesCategory(installer, categoryValue) {
  if (categoryValue === 'all') {
    return true;
  }

  const category = CATEGORY_OPTIONS.find((item) => item.value === categoryValue);
  if (!category) {
    return true;
  }

  const text = installerTextBlob(installer);
  if (text.includes(normalizeText(category.value))) {
    return true;
  }

  return category.keywords.some((keyword) => text.includes(normalizeText(keyword)));
}

function optionLabel(options, value, fallback = '') {
  return options.find((item) => item.value === value)?.label || fallback;
}

function getRequestRooms(request) {
  if (Array.isArray(request.rooms) && request.rooms.length > 0) {
    return request.rooms;
  }

  return request.room ? [request.room] : [];
}

function buildClientRequestSnapshot(request) {
  const placeOption = getPlaceTypeOption(request.placeType);
  const serviceOption = getServiceRequestOption(request.service);
  const regionState = String(request.state || '').trim().toUpperCase();
  const rooms = getRequestRooms(request);
  const measurementStatus = request.measurementStatus || 'unknown';
  const measured = measurementStatus === 'known' ? prepareWalls(request.walls, rooms, quoteLimits) : null;

  return {
    placeType: request.placeType,
    placeLabel: placeOption?.title || '',
    service: request.service,
    serviceLabel: serviceOption?.title || '',
    room: rooms.join(', '),
    urgency: request.urgency,
    urgencyLabel: optionLabel(URGENCY_OPTIONS, request.urgency, 'Prazo flexivel'),
    zipCode: String(request.zipCode || '').trim(),
    neighborhood: String(request.neighborhood || '').trim(),
    addressReference: String(request.addressReference || '').trim(),
    city: String(request.city || '').trim(),
    state: regionState,
    materialStatus: request.materialStatus,
    materialLabel: optionLabel(MATERIAL_STATUS_OPTIONS, request.materialStatus, 'Material não informado'),
    measurementStatus,
    measurementLabel: optionLabel(MEASUREMENT_OPTIONS, measurementStatus, 'Medidas a confirmar'),
    wallError: measured?.error,
    measurementDetail: measured?.lines?.join('\n') || (measurementStatus === 'visit'
      ? 'Visita técnica solicitada' : 'Medidas a confirmar pelo profissional'),
    contactPreference: request.contactPreference,
    contactPreferenceLabel: optionLabel(CONTACT_PREFERENCE_OPTIONS, request.contactPreference, 'WhatsApp'),
    details: String(request.details || '').trim(),
    photoCount: request.photos?.length || 0,
    photoNames: (request.photos || []).map((photo) => photo.name).filter(Boolean),
  };
}


function formatClientRequestDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('pt-BR');
}

function getInstallerMatchScore(installer, request) {
  if (!request?.service) {
    return 0;
  }

  const hasAvailability = Boolean((installer.availability_slots || []).length || (installer.available_dates || []).length);
  const isVerified = Boolean(installer.certificate_verified);
  const sameCity =
    request.city &&
    installer.city &&
    normalizeText(installer.city) === normalizeText(request.city);
  const sameState =
    request.state &&
    installer.state &&
    normalizeText(installer.state) === normalizeText(request.state);

  let score = 52;

  if (request.service === 'all' || matchesCategory(installer, request.service)) {
    score += 18;
  }

  if (sameCity) {
    score += 14;
  } else if (sameState) {
    score += 9;
  }

  if (hasAvailability) {
    score += request.urgency === 'urgent' ? 10 : 7;
  }

  if (isVerified) {
    score += 5;
  }

  if (Number(installer.average_rating || 0) >= 4.7) {
    score += 4;
  } else if (Number(installer.average_rating || 0) >= 4.2) {
    score += 2;
  }

  return Math.min(98, score);
}

function InstallerRatingLine({ installer }) {
  const rating = installerRating(installer);
  return (
    <div className="client-app-rating-line">
      <AppIcon name="star" />
      <strong>{rating.formatted}</strong>
      <span>{rating.isInitial ? 'Nota inicial · ' : ''}{rating.reviewsLabel}</span>
    </div>
  );
}

function InstallerInterestRating({ interest }) {
  const rating = installerRating(interest);
  return <small>{rating.formatted} estrelas · {rating.isInitial ? 'Nota inicial · ' : ''}{rating.reviewsLabel}</small>;
}

function getInstallerMatchReasons(installer, request) {
  const reasons = [];

  if (request?.service && (request.service === 'all' || matchesCategory(installer, request.service))) {
    reasons.push('Serviço compatível');
  }

  if (
    request?.city &&
    installer.city &&
    normalizeText(installer.city) === normalizeText(request.city)
  ) {
    reasons.push('Atende sua cidade');
  } else if (
    request?.state &&
    installer.state &&
    normalizeText(installer.state) === normalizeText(request.state)
  ) {
    reasons.push('Mesmo estado');
  }

  if ((installer.availability_slots || []).length || (installer.available_dates || []).length) {
    reasons.push('Agenda disponível');
  }

  if (installer.certificate_verified) {
    reasons.push('Perfil verificado');
  }

  return reasons.slice(0, 3);
}

function deriveInstallerTags(installer) {
  const matched = CATEGORY_OPTIONS.filter((item) => item.value !== 'all' && matchesCategory(installer, item.value)).map(
    (item) => item.label
  );

  if (matched.length > 0) {
    return matched.slice(0, 3);
  }

  if (installer.installation_method) {
    return [installer.installation_method.split(',')[0].trim().slice(0, 28)];
  }

  return ['Papel de parede'];
}

function getAvailabilityState(installer) {
  if ((installer.availability_slots || []).length > 0 || installer.availableToday) {
    return { label: 'Disponível', tone: 'available' };
  }

  if ((installer.available_dates || []).length > 0 || installer.nextAvailability) {
    return { label: 'Agenda aberta', tone: 'scheduled' };
  }

  return { label: 'Agenda cheia', tone: 'busy' };
}

function sortInstallers(items, sortBy, request) {
  const nextItems = [...items];

  nextItems.sort((left, right) => {
    if (sortBy === 'match') {
      return getInstallerMatchScore(right, request) - getInstallerMatchScore(left, request);
    }

    if (sortBy === 'reviews') {
      return Number(right.review_count || 0) - Number(left.review_count || 0);
    }

    if (sortBy === 'available') {
      return (right.availability_slots || []).length - (left.availability_slots || []).length;
    }

    if (sortBy === 'name') {
      return String(left.display_name || '').localeCompare(String(right.display_name || ''), 'pt-BR');
    }

    const leftScore = Number(left.average_rating || 0) * 100 + Number(left.review_count || 0);
    const rightScore = Number(right.average_rating || 0) * 100 + Number(right.review_count || 0);
    return rightScore - leftScore;
  });

  return nextItems;
}

function getRegionLabel(installer) {
  return [installer.city, installer.state].filter(Boolean).join(', ') || installer.service_region || 'Região não informada';
}

function getServiceRequestOption(value) {
  return PAPER_TYPE_OPTIONS.find((item) => item.value === value) || null;
}

// A pagina inicial manda o ambiente (?ambiente=Sala) ou o tipo de papel (?papel=vinyl) escolhido nas categorias:
// o pedido ja abre com essa opcao marcada. Valor que nao existe no pedido e ignorado.
export function requestFromQuery(search) {
  const params = new URLSearchParams(search || '');
  const ambiente = String(params.get('ambiente') || '').trim().toLocaleLowerCase('pt-BR');
  const room = ROOM_OPTIONS.find((option) => option.toLocaleLowerCase('pt-BR') === ambiente) || '';
  const paper = getServiceRequestOption(params.get('papel'))?.value || '';
  return { ...INITIAL_SERVICE_REQUEST, rooms: room ? [room] : [], room, service: paper };
}

function getPlaceTypeOption(value) {
  return PLACE_TYPE_OPTIONS.find((item) => item.value === value) || null;
}

export default function Home() {
  const { user } = useAuth();
  const [reset, setReset] = useState(0);
  return <ClientHome key={`${user?.id || 'guest'}:${reset}`} onForget={() => setReset((n) => n + 1)} />;
}

function ClientHome({ onForget }) {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const location = useLocation();
  const { logout, user, loading: loadingSession } = useAuth();
  const { notifications, refreshNotifications } = useNotifications();
  const isTrackingRoute = location.pathname === '/cliente/pedido';
  const isAccountRequestsRoute = location.pathname === '/cliente/pedidos';
  const accountHomePath = user?.account_type === 'client' ? '/cliente/pedidos' : '/dashboard';
  const accountLinkLabel = user?.account_type === 'client' ? 'Minha conta' : 'Meu painel';
  const localRequestRestoreRef = useRef(false);
  const accountRequestRestoreRef = useRef(false);
  const previousInterestCountRef = useRef(null);
  const activeTrackingRef = useRef(null);
  const publishingRequestRef = useRef(false);
  const claimedRequestRef = useRef(null);
  const guidedAddressInputRef = useRef(null);
  const previousRequestStepRef = useRef(0);
  const locationCacheRef = useRef(new Map());
  const locationSearchRef = useRef(null);
  const locationOperationRef = useRef(null);
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [directory, setDirectory] = useState({ installers: [], ranking: [], reviews: [], marketplace: null });
  const [loading, setLoading] = useState(true);
  const [, setLocationState] = useState({
    status: 'idle',
    message: 'Ative sua localização para encontrar profissionais mais próximos.',
  });
  const [installersPage, setInstallersPage] = useState(1);
  const [category, setCategory] = useState('all');
  const [quickFilter, setQuickFilter] = useState('all');
  const [sortBy, setSortBy] = useState('rating');
  const [favorites, setFavorites] = useState({});
  const [requestStep, setRequestStep] = useState(0);
  const [checkWalls, setCheckWalls] = useState(false);
  const [serviceRequest, setServiceRequest] = useState(() => requestFromQuery(location.search));
  // A pagina inicial manda o que o cliente digitou em "CEP ou cidade" (?onde=); a etapa do endereco ja abre preenchida.
  const [locationQuery, setLocationQuery] = useState(() => new URLSearchParams(location.search).get('onde')?.slice(0, 120) || '');
  const [confirmedLocationQuery, setConfirmedLocationQuery] = useState('');
  const [locationOptions, setLocationOptions] = useState([]);
  const [locationSuggestionsOpen, setLocationSuggestionsOpen] = useState(false);
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [locationLoadError, setLocationLoadError] = useState('');
  const [guidedLocating, setGuidedLocating] = useState(false);
  const [guidedLocationResolving, setGuidedLocationResolving] = useState(false);
  const [guidedLocationTarget, setGuidedLocationTarget] = useState(null);
  const [guidedLocationAccuracy, setGuidedLocationAccuracy] = useState(null);
  const [manualLocation, setManualLocation] = useState(false);
  const [manualAddress, setManualAddress] = useState(EMPTY_MANUAL_ADDRESS);
  const [postalLookingUp, setPostalLookingUp] = useState(false);
  const [locationRegionHint, setLocationRegionHint] = useState({});
  const [locationSearchCompleted, setLocationSearchCompleted] = useState(false);
  const [activeLocationOption, setActiveLocationOption] = useState(-1);
  const [requestContact, setRequestContact] = useState(INITIAL_REQUEST_CONTACT);
  const [publishingRequest, setPublishingRequest] = useState(false);
  const [publishedRequest, setPublishedRequest] = useState(null);
  const [rememberRequest, setRememberRequest] = useState(false);
  const [showPublishForm, setShowPublishForm] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [requestInterests, setRequestInterests] = useState([]);
  const [loadingInterests, setLoadingInterests] = useState(false);
  const [selectingInterestId, setSelectingInterestId] = useState(null);
  const [serviceProposal, setServiceProposal] = useState(null);
  const [proposalLoadFailed, setProposalLoadFailed] = useState(false);
  const requestProgress = publishedRequest ? getClientRequestProgress(publishedRequest, serviceProposal) : null;
  const profileTrackingHash = publishedRequest && readPublishedClientRequest()?.id !== publishedRequest.id
    ? buildClientRequestTrackingHash(publishedRequest) : '';
  const [loadingProposal, setLoadingProposal] = useState(false);
  const [respondingProposal, setRespondingProposal] = useState(false);
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [whatsAppContactConsent, setWhatsAppContactConsent] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  );
  const [hasGuidedRequest, setHasGuidedRequest] = useState(false);
  const [trackingLookup, setTrackingLookup] = useState({ id: '', token: '' });
  const [trackingLookupLoading, setTrackingLookupLoading] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [accountRequests, setAccountRequests] = useState([]);
  const [loadingAccountRequests, setLoadingAccountRequests] = useState(false);
  const [updatingRequestStatus, setUpdatingRequestStatus] = useState(null);
  const selectedServiceRequest = useMemo(
    () => getServiceRequestOption(serviceRequest.service),
    [serviceRequest.service]
  );
  const requestSnapshot = useMemo(
    () => buildClientRequestSnapshot(serviceRequest),
    [serviceRequest]
  );
  const selectedRooms = useMemo(
    () => getRequestRooms(serviceRequest),
    [serviceRequest]
  );
  const selectedInterest = useMemo(
    () => requestInterests.find((interest) => interest.selected) || null,
    [requestInterests]
  );
  const unreadNotifications = notifications.filter((notification) => !notification.read);

  useEffect(() => {
    if (previousRequestStepRef.current === requestStep) return;
    previousRequestStepRef.current = requestStep;
    if (hasGuidedRequest || isTrackingRoute || isAccountRequestsRoute) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById('busca')?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start',
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [requestStep, hasGuidedRequest, isTrackingRoute, isAccountRequestsRoute]);

  const filteredInstallers = useMemo(() => {
    const categoryFiltered = directory.installers.filter((installer) => matchesCategory(installer, category));

    const quickFiltered = categoryFiltered.filter((installer) => {
      if (quickFilter === 'verified') {
        return Boolean(installer.certificate_verified);
      }

      if (quickFilter === 'available') {
        return Boolean((installer.availability_slots || []).length > 0 || (installer.available_dates || []).length > 0);
      }

      if (quickFilter === 'featured') {
        return Boolean(installer.featured_installer);
      }

      return true;
    });

    return sortInstallers(quickFiltered, sortBy, serviceRequest);
  }, [category, directory.installers, quickFilter, serviceRequest, sortBy]);

  const favoriteInstallers = useMemo(
    () => filteredInstallers.filter((installer) => favorites[installer.id]),
    [favorites, filteredInstallers]
  );

  const totalInstallersPages = Math.max(1, Math.ceil(filteredInstallers.length / INSTALLERS_PER_PAGE));
  const normalizedInstallersPage = Math.min(installersPage, totalInstallersPages);
  const installersStart = (normalizedInstallersPage - 1) * INSTALLERS_PER_PAGE;
  const paginatedInstallers = useMemo(
    () => filteredInstallers.slice(installersStart, installersStart + INSTALLERS_PER_PAGE),
    [filteredInstallers, installersStart]
  );

  const loadDirectory = useCallback(async (nextFilters = INITIAL_FILTERS) => {
    setLoading(true);

    try {
      const response = await api.get('/public/installers', { params: nextFilters });
      const payload = response.data && typeof response.data === 'object' ? response.data : {};
      setDirectory({
        installers: Array.isArray(payload.installers) ? payload.installers : [],
        ranking: Array.isArray(payload.ranking) ? payload.ranking : [],
        reviews: Array.isArray(payload.reviews) ? payload.reviews : [],
        marketplace: payload.marketplace || null,
      });
    } catch (error) {
      toast.error(error.response?.data?.error || 'Não foi possível carregar os instaladores.');
    } finally {
      setLoading(false);
    }
  }, []);

  const reverseLocation = useCallback(async (latitude, longitude, signal, detail = 'region') => {
    const response = await api.get('/public/location/reverse', {
      params: { lat: latitude, lon: longitude, detail },
      signal, timeout: detail === 'address' ? 8500 : 7500,
    });

    return response.data;
  }, []);

  const requestLocationSearch = useCallback(async () => {
    if (typeof window === 'undefined' || !navigator.geolocation?.getCurrentPosition) {
      setLocationState({
        status: 'unsupported',
        message: 'Seu navegador não oferece localização automática. Você pode buscar manualmente.',
      });
      return;
    }

    setLocationState({
      status: 'locating',
      message: 'Buscando sua região para filtrar os instaladores.',
    });

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const region = await reverseLocation(position.coords.latitude, position.coords.longitude);
          const nextFilters = {
            ...filters,
            city: region.city || '',
            state: region.state || '',
            search: region.city || filters.search,
          };

          setFilters(nextFilters);
          setInstallersPage(1);
          setLocationState({
            status: 'resolved',
            message: region.label
              ? `Mostrando profissionais próximos de ${region.label}.`
              : 'Mostrando profissionais da sua região.',
          });

          toast.success(region.label ? `Região encontrada: ${region.label}.` : 'Região encontrada.');

          await loadDirectory(nextFilters);
        } catch (error) {
          setLocationState({
            status: 'error',
            message: error.response?.data?.error || 'Não foi possível localizar sua região agora.',
          });

          toast.error(error.response?.data?.error || 'Não foi possível localizar sua região agora.');
        }
      },
      (error) => {
        const permissionDenied = error.code === 1;
        setLocationState({
          status: permissionDenied ? 'denied' : 'error',
          message: permissionDenied
            ? 'Permita a localização para mostrar primeiro os profissionais da sua região.'
            : 'Não foi possível usar sua localização no momento.',
        });
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 300000,
      }
    );
  }, [filters, loadDirectory, reverseLocation]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  useEffect(() => {
    if (!user) {
      return;
    }

    setRequestContact((current) => ({
      name: current.name || user.name || '',
      phone: current.phone || user.phone || '',
      email: current.email || user.email || '',
    }));
  }, [user]);

  useEffect(() => {
    setInstallersPage(1);
  }, [category, quickFilter, sortBy]);

  useEffect(() => {
    if (requestStep !== 2) {
      locationOperationRef.current?.abort();
      locationOperationRef.current = null;
      setGuidedLocating(false);
      setGuidedLocationResolving(false);
      setPostalLookingUp(false);
    }
    return () => locationOperationRef.current?.abort();
  }, [requestStep]);

  useEffect(() => {
    const query = locationQuery.trim();

    if (
      requestStep !== 2 ||
      manualLocation ||
      query.length < 3 ||
      (/^(?:cep\s*:?\s*)?[\d\s-]+$/i.test(query) && !isPostalQuery(query)) ||
      query === confirmedLocationQuery ||
      guidedLocating
    ) {
      setLocationSuggestionsOpen(false);
      setLoadingLocations(false);
      return undefined;
    }

    let cancelled = false;
    const controller = new AbortController();
    const key = addressSearchKey(query, locationRegionHint);
    const cached = locationCacheRef.current.get(key);
    if (cached && cached.expires > Date.now()) {
      setLocationOptions(cached.options);
      setLocationSuggestionsOpen(cached.options.length > 0);
      setLocationSearchCompleted(true);
      setLoadingLocations(false);
      return undefined;
    }
    const timer = window.setTimeout(async () => {
      if (locationOperationRef.current) return;
      setLoadingLocations(true);
      setLocationLoadError('');
      setLocationSuggestionsOpen(true);

      try {
        const search = api.get('/public/location/search', {
          params: { q: query, suggest: 1, city: locationRegionHint.city, state: locationRegionHint.state },
          signal: controller.signal, timeout: ADDRESS_LOOKUP_TIMEOUT,
        });
        locationSearchRef.current = { key, search };
        const response = await search;

        if (!cancelled) {
          const suggestions = response.data?.suggestions || [];
          setLocationOptions(suggestions);
          setLocationSuggestionsOpen(suggestions.length > 0);
          setLocationSearchCompleted(true);
          if (locationCacheRef.current.size >= 128) locationCacheRef.current.delete(locationCacheRef.current.keys().next().value);
          locationCacheRef.current.set(key, { options: suggestions, expires: Date.now() + (suggestions.length ? 60000 : 5000) });
        }
      } catch (error) {
        if (!cancelled && !controller.signal.aborted) {
          setLocationOptions([]);
          setLocationSuggestionsOpen(false);
          setLocationLoadError(
            error.response?.data?.error || 'Não foi possível buscar endereços agora.'
          );
        }
      } finally {
        if (locationSearchRef.current?.key === key && !cancelled) locationSearchRef.current = null;
        if (!cancelled) {
          setLoadingLocations(false);
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
      if (locationSearchRef.current?.key === key) locationSearchRef.current = null;
    };
  }, [
    confirmedLocationQuery,
    guidedLocating,
    manualLocation,
    locationRegionHint,
    locationQuery,
    requestStep,
  ]);

  const updateServiceRequest = (field, value) => {
    setServiceRequest((current) => ({ ...current, [field]: value }));
  };

  const updateRequestContact = (field, value) => {
    setRequestContact((current) => ({ ...current, [field]: value }));
  };

  const selectLocationOption = (location, { accuracy = null, confirmed = false } = {}) => {
    const state = String(location.state || '').toUpperCase();
    const gps = location.source === 'gps';
    const address = gps && !confirmed ? manualAddressFromGps(location) : manualAddressFromLocation(location);
    address.state = state;
    const addressError = validateManualAddress(address);
    const displayName = location.displayName ||
        [location.addressReference, location.neighborhood, location.city, state]
          .filter(Boolean)
          .join(', ');

    setServiceRequest((current) => ({
      ...current,
      city: location.city || '',
      state,
      neighborhood: location.neighborhood || '',
      zipCode: location.zipCode || '',
      addressReference: location.addressReference || location.street || '',
    }));
    setLocationQuery(displayName);
    setConfirmedLocationQuery(displayName);
    setGuidedLocationAccuracy(gps && typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null);
    setGuidedLocationTarget({
      latitude: location.latitude == null ? null : Number(location.latitude),
      longitude: location.longitude == null ? null : Number(location.longitude),
      label: location.label || displayName,
      city: location.city || '',
      street: location.street || '',
      zipCode: location.zipCode || '',
      state,
      neighborhood: location.neighborhood || '',
      source: location.source || 'search',
    });
    setLocationOptions([]);
    setLocationSuggestionsOpen(false);
    setLocationLoadError(addressError);
    setActiveLocationOption(-1);
    setLocationRegionHint({ city: location.city || '', state });
    setManualAddress(address);
    if (addressError) setManualLocation(true);
    return !addressError;
  };

  const resetTrackingDetails = useCallback((request) => {
    activeTrackingRef.current = request?.id && request.client_access_token
      ? { id: request.id, token: request.client_access_token, interests: 0, proposal: 0 }
      : null;
    previousInterestCountRef.current = null;
    setRequestInterests([]);
    setServiceProposal(null);
    setProposalLoadFailed(false);
    setLoadingInterests(false);
    setLoadingProposal(false);
  }, []);

  const loadRequestInterests = useCallback(async (request = publishedRequest) => {
    if (!request?.id || !request?.client_access_token) {
      setRequestInterests([]);
      return;
    }

    const tracking = activeTrackingRef.current;
    if (!tracking || tracking.id !== request.id || tracking.token !== request.client_access_token) return;
    const version = ++tracking.interests;
    const isCurrent = () => activeTrackingRef.current === tracking && tracking.interests === version;
    setLoadingInterests(true);

    try {
      const response = await api.get(`/public/service-requests/${request.id}/interests`, {
        headers: {
          'X-Client-Request-Token': request.client_access_token,
          ...(version === 1 && !request.is_direct ? { 'X-Guest-Choice': 'remember' } : {}),
        },
      });
      if (!isCurrent()) return;
      const nextInterests = response.data?.interests || [];
      const previousCount = previousInterestCountRef.current;

      setRequestInterests(nextInterests);

      if (previousCount !== null && nextInterests.length > previousCount) {
        const addedCount = nextInterests.length - previousCount;
        const isDirect = response.data?.request?.is_direct;
        const notificationMessage = isDirect ? 'O instalador aceitou preparar seu orçamento.' : `${addedCount} novo${addedCount === 1 ? '' : 's'} instalador${addedCount === 1 ? '' : 'es'} interessado${addedCount === 1 ? '' : 's'} no seu pedido.`;
        toast.success(notificationMessage);

        if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
          new Notification(isDirect ? 'Pedido direto aceito' : 'Novo interesse no seu pedido', { body: notificationMessage });
        }
      }

      previousInterestCountRef.current = nextInterests.length;
      if (response.data?.request) {
        setAccountRequests((current) => current.map((item) => item.id === request.id ? { ...item, ...response.data.request } : item));
        setPublishedRequest((current) => {
          if (current?.id !== request.id || !isCurrent()) return current;
          const nextRequest = { ...current, ...response.data.request };
          if (!user && nextRequest) writePublishedClientRequest(nextRequest);
          return nextRequest;
        });
      }
    } catch (error) {
      if (isCurrent()) toast.error(error.response?.data?.error || 'Não foi possível carregar instaladores interessados.');
    } finally {
      if (isCurrent()) setLoadingInterests(false);
    }
  }, [publishedRequest, user]);

  const loadServiceProposal = useCallback(async (request = publishedRequest) => {
    if (!request?.id || !request?.client_access_token) {
      setServiceProposal(null);
      return;
    }
    const tracking = activeTrackingRef.current;
    if (!tracking || tracking.id !== request.id || tracking.token !== request.client_access_token) return;
    const version = ++tracking.proposal;
    const isCurrent = () => activeTrackingRef.current === tracking && tracking.proposal === version;
    setLoadingProposal(true);
    try {
      const response = await api.get(`/public/service-requests/${request.id}/proposal`, {
        headers: { 'X-Client-Request-Token': request.client_access_token },
      });
      if (isCurrent()) {
        setServiceProposal(response.data?.proposal || null);
        setProposalLoadFailed(false);
      }
      // /interests owns request state; an in-flight proposal read must not overwrite it.
    } catch (_error) {
      // Preserve the last verified proposal during a transient connectivity failure.
      if (isCurrent()) setProposalLoadFailed(true);
    } finally {
      if (isCurrent()) setLoadingProposal(false);
    }
  }, [publishedRequest]);

  const restorePublishedRequest = useCallback(async (request) => {
    if (!request?.id || !request?.client_access_token) {
      return false;
    }

    resetTrackingDetails(request);
    if (!user) writePublishedClientRequest(request);
    setRememberRequest(!user && remembersPublishedRequest(request));
    setPublishedRequest(request);
    setHasGuidedRequest(true);
    setShowPublishForm(false);

    setServiceRequest((current) => ({
      ...current,
      service: request.service || current.service,
      city: request.city || current.city,
      state: request.state || current.state,
      neighborhood: request.neighborhood || current.neighborhood,
      zipCode: request.zip_code || current.zipCode,
    }));

    await Promise.all([loadRequestInterests(request), loadServiceProposal(request)]);
    return true;
  }, [loadRequestInterests, loadServiceProposal, resetTrackingDetails, user]);

  const handleTrackingLookup = async (event) => {
    event.preventDefault();
    const id = Number(trackingLookup.id);
    const token = trackingLookup.token.trim();

    if (!Number.isInteger(id) || id <= 0 || token.length < 32) {
      toast.error('Confira o número do pedido e o código de acesso.');
      return;
    }

    setTrackingLookupLoading(true);
    try {
      const response = await api.get(`/public/service-requests/${id}/interests`, {
        headers: { 'X-Client-Request-Token': token },
      });
      await restorePublishedRequest({ ...response.data?.request, id, client_access_token: token });
      toast.success('Pedido encontrado.');
    } catch (error) {
      toast.error(error.response?.data?.error || 'Pedido ou código de acesso inválido.');
    } finally {
      setTrackingLookupLoading(false);
    }
  };

  useEffect(() => {
    if (loadingSession || localRequestRestoreRef.current || typeof window === 'undefined') {
      return;
    }

    localRequestRestoreRef.current = true;
    const requestFromHash = readClientRequestTrackingHash(window.location.hash);
    const storedRequest = requestFromHash || (!user && readPublishedClientRequest());
    if (storedRequest) setRememberRequest(remembersPublishedRequest(storedRequest));

    if (requestFromHash) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }

    if (storedRequest) {
      restorePublishedRequest(storedRequest).catch(() => null);
    }
  }, [restorePublishedRequest, loadingSession, user]);

  useEffect(() => {
    if (accountRequestRestoreRef.current || user?.account_type !== 'client') {
      return;
    }

    accountRequestRestoreRef.current = true;

    setLoadingAccountRequests(true);
    api.get('/public/service-requests/mine', { params: { limit: 30 } })
      .then((response) => {
        const requests = response.data?.requests || [];
        setAccountRequests(requests);
        const latestRequest = requests[0];
        if (!activeTrackingRef.current && latestRequest) return restorePublishedRequest(latestRequest);
        return null;
      })
      .catch(() => setAccountRequests([]))
      .finally(() => setLoadingAccountRequests(false));
  }, [restorePublishedRequest, user?.account_type]);

  useEffect(() => {
    if (
      user?.account_type !== 'client' ||
      !publishedRequest?.id ||
      !publishedRequest?.client_access_token ||
      claimedRequestRef.current === publishedRequest.id
    ) {
      return;
    }

    claimedRequestRef.current = publishedRequest.id;
    const tracking = activeTrackingRef.current;
    api.post(
      `/public/service-requests/${publishedRequest.id}/claim`,
      {},
      { headers: { 'X-Client-Request-Token': publishedRequest.client_access_token } }
    )
      .then((response) => {
        const claimedRequest = response.data?.service_request || response.data?.request;
        if (!claimedRequest || activeTrackingRef.current !== tracking) return;
        // Associating the request to the account must not replace fresher status/quote data.
        setAccountRequests((current) => current.some((item) => item.id === claimedRequest.id)
          ? current : [{ ...claimedRequest, client_access_token: publishedRequest.client_access_token }, ...current]);
      })
      .catch(() => {
        if (activeTrackingRef.current === tracking) claimedRequestRef.current = null;
      });
  }, [publishedRequest, user?.account_type]);

  const openNotifications = async () => {
    setShowNotifications((current) => !current);
  };

  const markAllNotificationsRead = async () => {
    if (unreadNotifications.length === 0) return;

    try {
      await api.put('/notifications/read-all');
      await refreshNotifications();
    } catch (_error) {
      toast.error('Não foi possível atualizar os avisos.');
    }
  };

  const handleEnableRequestNotifications = async () => {
    if (typeof Notification === 'undefined') {
      toast('Avisos do navegador não estão disponíveis neste aparelho.');
      return;
    }

    const permission = await Notification.requestPermission();
    setNotificationPermission(permission);

    if (permission === 'granted') {
      toast.success('Avisos deste pedido ativados.');
    } else {
      toast('Os avisos continuam disponíveis nesta página.');
    }
  };

  const copyRequestTrackingLink = async () => {
    const trackingHash = buildClientRequestTrackingHash(publishedRequest);
    if (!trackingHash || typeof window === 'undefined') return;

    const trackingUrl = `${window.location.origin}/cliente/pedido${trackingHash}`;

    try {
      await navigator.clipboard.writeText(trackingUrl);
      toast.success('Link de acompanhamento copiado.');
    } catch (_error) {
      toast.error('Não foi possível copiar. Salve esta página nos favoritos.');
    }
  };

  const clearTrackedRequest = (cleared = true) => {
    setWhatsAppContactConsent(false);
    clearPublishedClientRequest();
    resetTrackingDetails(null);
    setPublishedRequest(null);
    setHasGuidedRequest(false);
    if (cleared) toast('Pedido removido deste aparelho. Ele continua salvo no sistema.');
  };

  const updateClientRequestStatus = async (request, status) => {
    if (!request?.id || updatingRequestStatus) return false;
    const actionLabel = status === 'closed' ? 'marcar este serviço como concluído' : 'cancelar este pedido';
    const confirmed = await confirm(`Deseja ${actionLabel}?`);
    if (!confirmed) return false;

    setUpdatingRequestStatus(request.id);
    try {
      const response = await api.patch(
        `/public/service-requests/${request.id}/status`,
        { status },
        request.client_access_token
          ? { headers: { 'X-Client-Request-Token': request.client_access_token } }
          : undefined
      );
      const updatedRequest = { ...request, ...response.data?.request };
      setAccountRequests((current) => current.map((item) => (item.id === request.id ? updatedRequest : item)));
      if (publishedRequest?.id === request.id) {
        setPublishedRequest(updatedRequest);
        if (!user) writePublishedClientRequest(updatedRequest);
      }
      toast.success(status === 'closed' ? 'Serviço concluído. Agora você pode avaliar o instalador.' : 'Pedido cancelado.');
      return true;
    } catch (error) {
      toast.error(error.response?.data?.error || 'Não foi possível atualizar o pedido.');
      return false;
    } finally {
      setUpdatingRequestStatus(null);
    }
  };

  const startAnotherRequest = async () => {
    if (publishedRequest && ['open', 'selected'].includes(publishedRequest.status)) {
      const canceled = await updateClientRequestStatus(publishedRequest, 'canceled');
      if (!canceled) return;
    }
    clearTrackedRequest();
    navigate('/cliente');
  };

  const openAccountRequest = (request) => {
    void restorePublishedRequest(request);
    navigate('/cliente/pedido');
  };

  const selectInterestedInstaller = async (interest) => {
    if (!publishedRequest?.id || !publishedRequest?.client_access_token || !interest?.id) {
      return;
    }

    if (selectingInterestId) return;
    setSelectingInterestId(interest.id);

    try {
      const response = await api.post(
        `/public/service-requests/${publishedRequest.id}/interests/${interest.id}/select`,
        {},
        { headers: { 'X-Client-Request-Token': publishedRequest.client_access_token } }
      );
      const selected = response.data?.selected_interest;

      setRequestInterests((current) =>
        current.map((item) => ({
          ...item,
          selected: selected?.id === item.id,
          status: selected?.id === item.id ? 'selected' : 'interested',
          whatsapp_url: selected?.id === item.id ? selected.whatsapp_url : null,
        }))
      );

      if (response.data?.request) {
        setPublishedRequest((current) => {
          const nextRequest = { ...current, ...response.data.request };
          if (!user) writePublishedClientRequest(nextRequest);
          return nextRequest;
        });
      }

      toast.success('Instalador escolhido. Agora vocês já podem conversar pelo WhatsApp.');
      await loadServiceProposal({ ...publishedRequest, ...response.data?.request });
    } catch (error) {
      toast.error(error.response?.data?.error || 'Não foi possível escolher o instalador.');
    } finally {
      setSelectingInterestId(null);
    }
  };

  const respondToServiceProposal = async (decision) => {
    if (!publishedRequest?.id || !publishedRequest?.client_access_token || !serviceProposal || respondingProposal || selectedInterest?.interaction_blocked) return;
    const tracking = activeTrackingRef.current;
    let message = '';
    if (decision === 'request_changes') {
      message = window.prompt('O que você gostaria de ajustar na proposta?') || '';
      if (!message.trim()) return;
    }
    if (decision === 'reject' && !await confirm('Deseja recusar esta proposta?')) return;
    if (decision === 'accept' && !await confirm('Confirmar esta proposta e reservar o horário?')) return;
    if (!tracking || activeTrackingRef.current !== tracking) return;
    setRespondingProposal(true);
    try {
      const response = await api.post(
        `/public/service-requests/${publishedRequest.id}/proposal/respond`,
        { decision, message, revision: serviceProposal.revision, terms_version: legalDocs.terms.version },
        { headers: { 'X-Client-Request-Token': publishedRequest.client_access_token } }
      );
      if (activeTrackingRef.current !== tracking) return;
      tracking.proposal++;
      tracking.interests++;
      setLoadingInterests(false);
      setLoadingProposal(false);
      setProposalLoadFailed(false);
      setServiceProposal(response.data?.proposal || serviceProposal);
      const nextRequest = { ...publishedRequest, status: response.data?.request_status || publishedRequest.status };
      setPublishedRequest(nextRequest);
      if (!user) writePublishedClientRequest(nextRequest);
      setAccountRequests((current) => current.map((item) => item.id === nextRequest.id
        ? { ...item, status: nextRequest.status, proposal_status: response.data?.proposal?.status } : item));
      toast.success(decision === 'accept' ? 'Proposta aceita. Seu horário está confirmado.' : decision === 'request_changes' ? 'Pedido de ajuste enviado.' : 'Proposta recusada.');
    } catch (error) {
      if (activeTrackingRef.current !== tracking) return;
      toast.error(error.response?.data?.error || 'Não foi possível responder à proposta.');
      if (error.response?.status === 409) {
        void loadRequestInterests();
        void loadServiceProposal();
      }
    } finally {
      setRespondingProposal(false);
    }
  };

  useEffect(() => {
    if (
      !publishedRequest?.id ||
      !publishedRequest?.client_access_token ||
      !['open', 'selected', 'proposal_sent', 'scheduled', 'in_progress'].includes(publishedRequest.status)
    ) {
      return undefined;
    }

    const interval = setInterval(() => {
      loadRequestInterests(publishedRequest);
      loadServiceProposal(publishedRequest);
    }, 15000);

    return () => clearInterval(interval);
  }, [loadRequestInterests, loadServiceProposal, publishedRequest]);

  const handlePublishServiceRequest = async () => {
    if (publishingRequestRef.current) return;
    const phoneDigits = requestContact.phone.replace(/\D/g, '');

    if (!requestContact.name.trim()) {
      toast.error('Informe seu nome para publicar a solicitação.');
      return;
    }

    if (phoneDigits.length < 10) {
      toast.error('Informe um WhatsApp válido para o instalador escolhido falar com você.');
      return;
    }

    if (
      requestContact.email.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requestContact.email.trim())
    ) {
      toast.error('Confira o e-mail informado ou deixe o campo vazio.');
      return;
    }

    if (requestSnapshot.wallError) {
      editGuidedRequest(1);
      toast.error(requestSnapshot.wallError);
      return;
    }

    if (!confirmedLocationQuery || manualLocation || validateManualAddress(manualAddress)) {
      editGuidedRequest(2);
      toast.error('Complete o endereço da instalação.');
      return;
    }

    if (!privacyConsent) {
      toast.error('Confirme os Termos de Uso e a Política de Privacidade.');
      return;
    }

    if (isTurnstileEnabled() && !turnstileToken) {
      toast.error('Conclua a verificação de segurança antes de publicar o pedido.');
      return;
    }

    publishingRequestRef.current = true;
    setPublishingRequest(true);

    try {
      const uploadedPhotos = [];
      for (const photo of serviceRequest.photos || []) {
        if (!photo.file) continue;
        const uploadPayload = new FormData();
        uploadPayload.append('file', photo.file);
        uploadPayload.append('privacy_consent', 'true');
        const uploadResponse = await api.post('/public/service-request-uploads', uploadPayload);
        uploadedPhotos.push(uploadResponse.data);
      }

      const response = await api.post('/public/service-requests', {
        client_name: requestContact.name,
        client_phone: requestContact.phone,
        client_email: requestContact.email,
        place_type: requestSnapshot.placeType,
        place_label: requestSnapshot.placeLabel,
        service: requestSnapshot.service,
        service_label: requestSnapshot.serviceLabel,
        rooms: selectedRooms,
        material_status: requestSnapshot.materialStatus,
        material_label: requestSnapshot.materialLabel,
        measurement_status: requestSnapshot.measurementStatus,
        measurement_label: requestSnapshot.measurementLabel,
        measurement_detail: requestSnapshot.measurementDetail,
        wall_measurements: serviceRequest.measurementStatus === 'known' ? serviceRequest.walls : undefined,
        urgency: requestSnapshot.urgency,
        urgency_label: requestSnapshot.urgencyLabel,
        contact_preference: requestSnapshot.contactPreference,
        contact_preference_label: requestSnapshot.contactPreferenceLabel,
        zip_code: requestSnapshot.zipCode,
        neighborhood: requestSnapshot.neighborhood,
        street: manualAddress.street.trim(),
        house_number: manualAddress.number.trim(),
        complement: manualAddress.complement.trim(),
        city: requestSnapshot.city,
        state: requestSnapshot.state,
        details: [requestSnapshot.placeLabel ? `Local: ${requestSnapshot.placeLabel}` : '', requestSnapshot.details]
          .filter(Boolean)
          .join(' | '),
        photo_count: uploadedPhotos.length,
        photo_names: uploadedPhotos.map((photo) => photo.original_name),
        photo_urls: uploadedPhotos.map((photo) => photo.url),
        latitude: guidedLocationTarget?.latitude,
        longitude: guidedLocationTarget?.longitude,
        privacy_consent: true,
        whatsapp_contact_consent: whatsAppContactConsent,
        turnstile_token: turnstileToken,
      });

      const nextRequest = response.data?.service_request || null;
      resetTrackingDetails(nextRequest);
      setPublishedRequest(nextRequest);
      if (nextRequest) {
        if (!user) writePublishedClientRequest(nextRequest);
        previousInterestCountRef.current = 0;
        loadRequestInterests(nextRequest);
      }
      toast.success('Pedido publicado. Avisaremos quando um instalador demonstrar interesse.');
    } catch (error) {
      setTurnstileToken('');
      setTurnstileResetKey((current) => current + 1);
      toast.error(error.response?.data?.error || 'Não foi possível publicar a solicitação.');
    } finally {
      publishingRequestRef.current = false;
      setPublishingRequest(false);
    }
  };

  const updateMeasurementStatus = (value) => {
    setCheckWalls(false);
    setServiceRequest((current) => ({
      ...current,
      measurementStatus: value,
      walls: value !== 'known' ? [] : current.measurementStatus === 'known'
        ? current.walls : getRequestRooms(current).map((room) => ({ room })),
    }));
  };

  const toggleRequestRoom = (room) => {
    setServiceRequest((current) => {
      const currentRooms = getRequestRooms(current);
      const removing = currentRooms.includes(room);
      if (!removing && current.measurementStatus === 'known' && current.walls.length >= quoteLimits.maxEnvironments) {
        return current;
      }
      const nextRooms = removing ? currentRooms.filter((item) => item !== room) : [...currentRooms, room];

      return {
        ...current,
        room: nextRooms.join(', '),
        rooms: nextRooms,
        walls: current.measurementStatus !== 'known' ? [] : removing
          ? current.walls.filter((wall) => wall.room !== room) : [...current.walls, { room }],
      };
    });
  };

  const handleRequestPhotos = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';

    if (!files.length) {
      return;
    }

    const availableSlots = MAX_REQUEST_PHOTOS - serviceRequest.photos.length;

    if (availableSlots <= 0) {
      toast.error(`Adicione no máximo ${MAX_REQUEST_PHOTOS} fotos.`);
      return;
    }

    const selectedFiles = files
      .filter((file) => {
        if (!file.type.startsWith('image/')) {
          toast.error(`${file.name} não parece ser uma imagem.`);
          return false;
        }

        if (file.size > MAX_REQUEST_PHOTO_SIZE) {
          toast.error(`${file.name} passa de 4 MB.`);
          return false;
        }

        return true;
      })
      .slice(0, availableSlots);

    if (files.length > availableSlots) {
      toast(`Vamos usar as primeiras ${availableSlots} fotos para manter o app leve.`);
    }

    selectedFiles.forEach((file) => {
      const reader = new FileReader();

      reader.onload = () => {
        setServiceRequest((current) => {
          if (current.photos.length >= MAX_REQUEST_PHOTOS) {
            return current;
          }

          return {
            ...current,
            photos: [
              ...current.photos,
              {
                id: `${Date.now()}-${file.name}-${current.photos.length}`,
                name: file.name,
                preview: String(reader.result || ''),
                file,
              },
            ],
          };
        });
      };

      reader.readAsDataURL(file);
    });
  };

  const removeRequestPhoto = (photoId) => {
    setServiceRequest((current) => ({
      ...current,
      photos: current.photos.filter((photo) => photo.id !== photoId),
    }));
  };

  const persistCurrentRequest = useCallback(() => {
    if (!hasGuidedRequest) {
      return;
    }

    writeStoredClientRequest(buildClientRequestSnapshot(serviceRequest));
  }, [hasGuidedRequest, serviceRequest]);

  const canAdvanceRequest = () => {
    if (requestStep === 0 && !serviceRequest.placeType) {
      toast.error('Escolha onde o serviço será feito para continuar.');
      return false;
    }

    if (requestStep === 0 && !serviceRequest.service) {
      toast.error('Escolha o tipo do papel para continuar.');
      return false;
    }

    if (requestStep === 1 && selectedRooms.length === 0) {
      toast.error('Escolha pelo menos um ambiente para continuar.');
      return false;
    }

    if (requestStep === 1 && !serviceRequest.materialStatus) {
      toast.error('Informe a situação do material para continuar.');
      return false;
    }

    if (requestStep === 1 && !serviceRequest.measurementStatus) {
      toast.error('Escolha se já sabe as medidas ou se prefere visita técnica.');
      return false;
    }

    if (requestStep === 1 && requestSnapshot.wallError) {
      setCheckWalls(true);
      return false;
    }

    if (requestStep === 2 && (!confirmedLocationQuery || manualLocation || validateManualAddress(manualAddress))) {
      toast.error('Complete o endereço da instalação.');
      return false;
    }

    return true;
  };

  const handleRequestNext = () => {
    if (!canAdvanceRequest()) {
      return;
    }

    setRequestStep((current) => Math.min(current + 1, LAST_REQUEST_STEP));
  };

  const handleRequestBack = () => {
    if (requestStep === 0) {
      navigate('/');
      return;
    }
    setRequestStep((current) => Math.max(current - 1, 0));
  };

  const cancelLocationOperation = () => {
    locationOperationRef.current?.abort();
    locationOperationRef.current = null;
    setGuidedLocating(false);
    setGuidedLocationResolving(false);
    setPostalLookingUp(false);
  };

  const updateGuidedLocationQuery = (value) => {
    cancelLocationOperation();
    setLocationQuery(value);
    setConfirmedLocationQuery('');
    setLocationOptions([]);
    setLocationSuggestionsOpen(false);
    setLocationLoadError('');
    setLocationSearchCompleted(false);
    setActiveLocationOption(-1);
    setGuidedLocationTarget(null);
    setGuidedLocationAccuracy(null);
    setManualAddress(EMPTY_MANUAL_ADDRESS);
    setServiceRequest((current) => ({
      ...current,
      city: '',
      state: '',
      neighborhood: '',
      zipCode: '',
      addressReference: '',
    }));
  };

  const openManualLocation = () => {
    cancelLocationOperation();
    if (!confirmedLocationQuery) {
      setManualAddress(manualAddressFromQuery(locationQuery, locationRegionHint));
    }
    setManualLocation(true);
    setLocationSuggestionsOpen(false);
    setLocationLoadError('');
  };

  const updateManualAddress = (field, value) => {
    cancelLocationOperation();
    if (['street', 'city', 'state'].includes(field) || (['zipCode', 'neighborhood'].includes(field) && guidedLocationTarget?.[field])) {
      setGuidedLocationAccuracy(null);
      setGuidedLocationTarget(null);
    }
    setConfirmedLocationQuery('');
    setManualAddress((current) => ({ ...current, [field]: value }));
    setLocationLoadError('');
  };

  const lookupManualPostal = async () => {
    cancelLocationOperation();
    setGuidedLocationAccuracy(null);
    setGuidedLocationTarget(null);
    const controller = new AbortController();
    locationOperationRef.current = controller;
    setPostalLookingUp(true);
    setLocationLoadError('');
    try {
      const response = await api.get('/public/location/search', {
        params: { q: postalDigits(manualAddress.zipCode) }, signal: controller.signal, timeout: ADDRESS_LOOKUP_TIMEOUT,
      });
      if (controller.signal.aborted) return;
      const address = manualAddressFromLocation(response.data);
      if (!address.city || postalDigits(address.zipCode) !== postalDigits(manualAddress.zipCode)) throw new Error('CEP divergente');
      setConfirmedLocationQuery('');
      setManualAddress((current) => ({
        ...current, ...address, street: address.street || current.street, neighborhood: address.neighborhood || current.neighborhood,
        number: current.number, complement: current.complement,
      }));
    } catch (error) {
      if (!controller.signal.aborted) setLocationLoadError(error.response?.data?.error || 'Não foi possível consultar o CEP. Você pode preencher o endereço manualmente.');
    } finally {
      if (locationOperationRef.current === controller) {
        locationOperationRef.current = null;
        setPostalLookingUp(false);
      }
    }
  };

  const requestGuidedLocation = async () => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      openManualLocation();
      setLocationLoadError('GPS indisponível neste navegador. Use o CEP ou preencha o endereço abaixo.');
      return;
    }

    cancelLocationOperation();
    const controller = new AbortController();
    locationOperationRef.current = controller;
    setGuidedLocating(true);
    setLocationLoadError('');
    setLocationOptions([]);
    setLocationSuggestionsOpen(false);
    setGuidedLocationAccuracy(null);

    try {
      const position = await getPreciseBrowserPosition(controller.signal);
      if (controller.signal.aborted) return;
      const address = await reverseLocation(position.coords.latitude, position.coords.longitude, controller.signal, 'address');
      if (controller.signal.aborted) return;
      selectLocationOption(address, { accuracy: position.coords.accuracy });
      setManualLocation(true);
      if (!address.street) {
        setConfirmedLocationQuery('');
        setLocationQuery('');
      }
      const accuracy = position.coords.accuracy;
      if (address.street && !(typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 100)) {
        toast('GPS aproximado. Confira o endereço ou use o CEP.');
      } else {
        toast.success(address.street ? 'Rua encontrada. Confira o endereço.' : 'Região encontrada. Complete a rua para continuar.');
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = error?.code === 1
          ? 'Permita a localização ou use o CEP ou endereço manual.'
          : error.response?.data?.error || 'Não foi possível encontrar sua rua pelo GPS. Use o CEP ou endereço manual.';
        openManualLocation();
        setLocationLoadError(message);
      }
    } finally {
      if (locationOperationRef.current === controller) {
        locationOperationRef.current = null;
        setGuidedLocating(false);
      }
    }
  };

  const handleGuidedLocationContinue = async () => {
    if (postalLookingUp || guidedLocating || guidedLocationResolving) return;
    if (manualLocation) {
      try {
        const address = buildManualLocation(manualAddress, guidedLocationTarget);
        cancelLocationOperation();
        selectLocationOption(address, { accuracy: guidedLocationAccuracy, confirmed: true });
        setManualLocation(false);
        setRequestStep((current) => Math.min(current + 1, LAST_REQUEST_STEP));
      } catch (error) {
        setLocationLoadError(error.message);
        document.querySelector('.request-manual-address :is(input, select):invalid')?.focus();
      }
      return;
    }
    if (
      confirmedLocationQuery &&
      serviceRequest.city.trim() && serviceRequest.state.trim()
    ) {
      const error = validateManualAddress(manualAddress);
      if (error) { setManualLocation(true); setLocationLoadError(error); return; }
      setRequestStep((current) => Math.min(current + 1, LAST_REQUEST_STEP));
      return;
    }

    const query = locationQuery.trim();
    if (query.length < 3) {
      setLocationLoadError('Use o CEP, busque a rua ou informe o endereço manualmente.');
      return;
    }

    setGuidedLocationResolving(true);
    setLocationLoadError('');
    const controller = new AbortController();
    locationOperationRef.current = controller;

    try {
      const key = addressSearchKey(query, locationRegionHint);
      const cached = locationCacheRef.current.get(key);
      const pending = locationSearchRef.current;
      const response = cached && cached.expires > Date.now()
        ? { data: { suggestions: cached.options } }
        : await (pending?.key === key ? pending.search : api.get('/public/location/search', {
          params: { q: query, suggest: 1, city: locationRegionHint.city, state: locationRegionHint.state },
          signal: controller.signal, timeout: ADDRESS_LOOKUP_TIMEOUT,
        }));
      if (controller.signal.aborted) return;
      const options = response.data?.suggestions || [];
      if (options.length === 1) {
        if (selectLocationOption(options[0])) setRequestStep((current) => Math.min(current + 1, LAST_REQUEST_STEP));
      } else {
        setLocationOptions(options);
        setLocationSuggestionsOpen(options.length > 0);
        setLocationLoadError(options.length
          ? 'Escolha um endereço da lista ou informe o endereço manualmente.'
          : 'Não encontramos esse endereço. Use o CEP ou informe o endereço manualmente.');
      }
    } catch (error) {
      if (!controller.signal.aborted) setLocationLoadError(error.response?.data?.error || 'Busca indisponível. Informe o endereço manualmente para continuar.');
    } finally {
      if (locationOperationRef.current === controller) {
        locationOperationRef.current = null;
        setGuidedLocationResolving(false);
      }
    }
  };

  const handleGuidedSearch = async (event) => {
    event.preventDefault();

    if (!serviceRequest.placeType) {
      setRequestStep(0);
      toast.error('Escolha onde o serviço será feito primeiro.');
      return;
    }

    if (!serviceRequest.service) {
      setRequestStep(0);
      toast.error('Escolha o tipo do papel primeiro.');
      return;
    }

    if (!selectedRooms.length || !serviceRequest.materialStatus || !serviceRequest.measurementStatus || requestSnapshot.wallError) {
      setRequestStep(1);
      toast.error(requestSnapshot.wallError || 'Complete os detalhes do serviço antes de continuar.');
      return;
    }

    if (!confirmedLocationQuery || manualLocation || validateManualAddress(manualAddress)) {
      setRequestStep(2);
      toast.error('Complete o endereço da instalação.');
      return;
    }

    const nextFilters = {
      search: '',
      city: serviceRequest.city.trim(),
      state: serviceRequest.state.trim().toUpperCase(),
    };

    setFilters(nextFilters);
    setCategory(serviceRequest.service || 'all');
    setQuickFilter('all');
    setSortBy('match');
    setInstallersPage(1);
    setHasGuidedRequest(true);
    setShowPublishForm(true);
    resetTrackingDetails(null);
    setPublishedRequest(null);
    writeStoredClientRequest(requestSnapshot);

    if (typeof document !== 'undefined') {
      window.requestAnimationFrame(() => {
        document.getElementById('publicar-pedido')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  };

  const editGuidedRequest = (step = 1) => {
    setHasGuidedRequest(false);
    setShowPublishForm(false);
    setRequestStep(step);

    if (typeof document !== 'undefined') {
      window.requestAnimationFrame(() => {
        document.getElementById('busca')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  };

  const toggleFavorite = (installerId) => {
    setFavorites((current) => ({
      ...current,
      [installerId]: !current[installerId],
    }));
  };

  const cycleQuickFilter = () => {
    const currentIndex = QUICK_FILTER_OPTIONS.findIndex((item) => item.value === quickFilter);
    const nextIndex = (currentIndex + 1) % QUICK_FILTER_OPTIONS.length;
    setQuickFilter(QUICK_FILTER_OPTIONS[nextIndex].value);
  };

  const handleLogout = () => {
    logout();
    toast.success('Você saiu da conta.');
    navigate('/cliente', { replace: true });
  };

  const isRequestComposer = !hasGuidedRequest && !isTrackingRoute && !isAccountRequestsRoute;

  return (
    <div className={`client-app-page${isRequestComposer ? ' client-request-redesign' : ''}`} id="top">
      <PageMetadata
        canonicalPath="/cliente"
        description="Publique seu pedido de instalação de papel de parede e acompanhe propostas e agendamentos com profissionais verificados."
        noIndex
        title="PapelPerto | Pedido de instalação de papel de parede"
      />
      <div className="client-app-shell">
        <header className="client-app-topbar fade-up">
          <div className="client-app-brand">
            {isRequestComposer ? (
              <Link aria-label="InstalarPro — página inicial" className="request-brand-wordmark" to="/">
                <BrandWordmark size="sm" />
              </Link>
            ) : <BrandWordmark className="client-app-brand-wordmark" size="sm" />}
          </div>

          <div className="client-app-top-actions">
            {user ? (
              <>
                <div className="client-app-notification-wrap">
                  <button
                    aria-expanded={showNotifications}
                    aria-label="Avisos da conta"
                    className="client-app-notification-button"
                    onClick={openNotifications}
                    type="button"
                  >
                    <AppIcon name="bell" />
                    {unreadNotifications.length > 0 ? <span>{unreadNotifications.length}</span> : null}
                  </button>
                  {showNotifications ? (
                    <div className="client-app-notification-menu">
                      <div className="client-app-notification-menu-head">
                        <strong>Avisos</strong>
                        {unreadNotifications.length > 0 ? (
                          <button onClick={markAllNotificationsRead} type="button">Marcar como lidos</button>
                        ) : null}
                      </div>
                      {notifications.length === 0 ? (
                        <p>Nenhum aviso novo.</p>
                      ) : (
                        notifications.map((notification) => (
                          <article key={notification.id}>
                            <strong>{notification.title}</strong>
                            <span>{notification.message}</span>
                            {/^\/installers\/\d+\?pedido=\d+$/.test(notification.action_path || '') ? (
                              <Link className="client-app-notification-action" to={notification.action_path}>Ver perfil e escolher</Link>
                            ) : null}
                          </article>
                        ))
                      )}
                    </div>
                  ) : null}
                </div>
                <Link className="client-app-chip-link" to={accountHomePath}>
                  {accountLinkLabel}
                  {isRequestComposer ? <AppIcon name="chevron-down" /> : null}
                </Link>
                <button className="client-app-chip-link client-app-logout-button" onClick={handleLogout} type="button">
                  Sair
                </button>
              </>
            ) : null}
          </div>
        </header>

        {isAccountRequestsRoute ? (
          <main className="client-app-account-requests fade-up">
            <div className="client-app-account-requests-head">
              <div>
                <p className="client-app-kicker">Minha conta</p>
                <h1>Meus pedidos</h1>
                <p>Acompanhe, conclua ou cancele suas solicitações sem perder o histórico.</p>
              </div>
              <Link className="gold-button" to="/cliente">Criar novo pedido</Link>
            </div>

            {loadingAccountRequests ? <div className="client-app-interest-empty">Carregando seus pedidos...</div> : null}
            {!loadingAccountRequests && accountRequests.length === 0 ? (
              <div className="client-app-interest-empty">
                <strong>Você ainda não publicou pedidos</strong>
                <span>Crie uma solicitação e ela ficará salva nesta página.</span>
              </div>
            ) : null}
            <div className="client-app-account-request-list">
              {accountRequests.map((request) => {
                const progress = getClientRequestProgress(request);
                return (
                <article key={request.id}>
                  <div>
                    <span className="status-pill" data-tone={progress.tone}>
                      {progress.label}
                    </span>
                    <strong>Pedido #{request.id} · {request.service_label || request.service}</strong>
                    <p>{[request.neighborhood, request.city, request.state].filter(Boolean).join(', ')}</p>
                    <p>{progress.hint}</p>
                    <small>
                      {formatClientRequestDate(request.created_at)} · {request.is_direct ? 'Pedido direto'
                        : `${request.interests_count || 0} ${Number(request.interests_count || 0) === 1 ? 'interessado' : 'interessados'}`}
                    </small>
                  </div>
                  <div className="client-app-account-request-actions">
                    <button className="client-app-ghost-button" onClick={() => openAccountRequest(request)} type="button">
                      Ver pedido
                    </button>
                    {request.status === 'open' ? (
                      <button disabled={updatingRequestStatus === request.id} onClick={() => updateClientRequestStatus(request, 'canceled')} type="button">
                        Cancelar
                      </button>
                    ) : null}
                    {['closed', 'completed'].includes(request.status) && request.selected_installer_id ? (
                      <Link className="gold-button" to={`/installers/${request.selected_installer_id}?pedido=${request.id}#avaliar-instalador`}>
                        Avaliar instalador
                      </Link>
                    ) : null}
                  </div>
                </article>
              ); })}
            </div>
            {user?.account_type === 'client' ? <details className="client-app-interest-empty">
              <summary>Contas bloqueadas</summary>
              <BlockedAccounts heading={false} />
            </details> : null}
          </main>
        ) : null}

        <main hidden={isAccountRequestsRoute}>

        {isTrackingRoute && !hasGuidedRequest ? (
          <section className="client-app-tracking-lookup fade-up">
            <span className="client-app-tracking-lookup-icon" aria-hidden="true">
              <AppIcon name="search" />
            </span>
            <div className="client-app-tracking-lookup-copy">
              <p className="client-app-kicker">Acompanhar pedido</p>
              <h1>Encontre seu pedido</h1>
              <p>Use o número e o código recebidos ao publicar.</p>
            </div>
            <form onSubmit={handleTrackingLookup}>
              <label>
                <span>Número do pedido</span>
                <input
                  inputMode="numeric"
                  onChange={(event) => setTrackingLookup((current) => ({ ...current, id: event.target.value }))}
                  placeholder="Ex.: 123"
                  required
                  value={trackingLookup.id}
                />
              </label>
              <label>
                <span>Código de acesso</span>
                <input
                  autoComplete="off"
                  onChange={(event) => setTrackingLookup((current) => ({ ...current, token: event.target.value }))}
                  placeholder="Cole o código do seu pedido"
                  required
                  value={trackingLookup.token}
                />
              </label>
              <button className="client-app-search-submit" disabled={trackingLookupLoading} type="submit">
                {trackingLookupLoading ? 'Procurando...' : 'Acompanhar pedido'}
              </button>
            </form>
            <div className="client-app-tracking-lookup-footer">
              <span>Não tem um pedido?</span>
              <Link to="/cliente">Criar novo pedido</Link>
              {!user ? <Link to="/cliente/entrar">Entrar na minha conta</Link> : null}
            </div>
          </section>
        ) : null}

        {!hasGuidedRequest && !isTrackingRoute ? (
        <section className="client-app-request-card fade-up" id="busca">
          <div className="client-app-request-head">
            <div>
              <h1>Encontre um instalador</h1>
              <p>Conte o que você precisa e compare os profissionais interessados.</p>
            </div>
            <span className="request-new-badge">Novo pedido</span>
          </div>

          <div className="client-app-request-side">
            <div className="client-app-request-progress" aria-label="Etapas do pedido">
              {REQUEST_STEPS.map((step, index) => (
                <button
                  aria-current={index === requestStep ? 'step' : undefined}
                  className={index === requestStep ? 'is-active' : index < requestStep ? 'is-done' : ''}
                  disabled={index > requestStep}
                  key={step.value}
                  onClick={() => setRequestStep(index)}
                  type="button"
                >
                  <span aria-hidden="true">{index < requestStep ? <RequestIcon name="check" /> : index + 1}</span>
                  {step.label}
                </button>
              ))}
            </div>
          </div>

          <form className="client-app-request-form" onSubmit={(event) => {
            if (requestStep === LAST_REQUEST_STEP) {
              handleGuidedSearch(event);
            } else {
              event.preventDefault();
              if (requestStep === 2) handleGuidedLocationContinue();
              else handleRequestNext();
            }
          }}>
            <span className="request-stage-label">Etapa {requestStep + 1} de {REQUEST_STEPS.length}</span>
            {requestStep === 0 ? (
              <div className="client-app-request-panel client-app-request-panel--service">
                <div className="client-app-simple-heading">
                  <div>
                    <h3>Qual serviço você precisa?</h3>
                    <p>Selecione uma opção em cada grupo.</p>
                  </div>
                </div>

                <section className="client-app-choice-section" aria-labelledby="place-type-heading">
                  <div className="client-app-choice-title">
                    <strong id="place-type-heading">Onde será instalado?</strong>
                  </div>
                  <div className="client-app-service-grid client-app-service-grid--place">
                    {PLACE_TYPE_OPTIONS.map((item) => (
                      <button
                        aria-pressed={serviceRequest.placeType === item.value}
                        className={serviceRequest.placeType === item.value ? 'is-selected' : ''}
                        key={item.value}
                        onClick={() => updateServiceRequest('placeType', item.value)}
                        type="button"
                      >
                        <span className="client-app-service-icon">
                          <RequestIcon name={item.icon} />
                        </span>
                        <strong>{item.title}</strong>
                        <span>{item.description}</span>
                        {serviceRequest.placeType === item.value ? <span aria-hidden="true" className="request-choice-check"><RequestIcon name="check" /></span> : null}
                      </button>
                    ))}
                  </div>
                </section>

                <section className="client-app-choice-section" aria-labelledby="paper-type-heading">
                  <div className="client-app-choice-title">
                    <strong id="paper-type-heading">Qual é o tipo de papel?</strong>
                  </div>
                  <div className="client-app-service-grid client-app-service-grid--paper">
                    {PAPER_TYPE_OPTIONS.map((item) => (
                      <button
                        aria-pressed={serviceRequest.service === item.value}
                        className={serviceRequest.service === item.value ? 'is-selected' : ''}
                        key={item.value}
                        onClick={() => updateServiceRequest('service', item.value)}
                        type="button"
                      >
                        <span className="client-app-service-icon">
                          <RequestIcon name={item.icon} />
                        </span>
                        <strong>{item.title}</strong>
                        <span>{item.description}</span>
                        {serviceRequest.service === item.value ? <span aria-hidden="true" className="request-choice-check"><RequestIcon name="check" /></span> : null}
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            ) : null}

            {requestStep === 1 ? (
              <RequestDetails request={serviceRequest} rooms={selectedRooms} roomOptions={ROOM_OPTIONS}
                materialOptions={MATERIAL_STATUS_OPTIONS} measurementOptions={MEASUREMENT_OPTIONS}
                onToggleRoom={toggleRequestRoom} onChange={updateServiceRequest}
                onMeasurementChange={updateMeasurementStatus} Icon={RequestIcon}
                wallError={checkWalls ? requestSnapshot.wallError : ''}>
                <details className="client-app-optional-details">
                  <summary>
                    <RequestIcon name="plus" />
                    <span>Adicionar observação ou fotos</span>
                    <small>Opcional</small>
                  </summary>
                  <div className="client-app-optional-details-body">
                    <label className="client-app-request-field client-app-request-field--line client-app-detail-note">
                      <span>Observação rápida</span>
                      <textarea
                        onChange={(event) => updateServiceRequest('details', event.target.value)}
                        placeholder="Ex.: parede lisa, material já comprado"
                        rows="3"
                        value={serviceRequest.details}
                      />
                    </label>

                    <div className="client-app-photo-uploader">
                      <label className="client-app-photo-drop client-app-photo-drop--compact">
                        <input accept="image/*" multiple onChange={handleRequestPhotos} type="file" />
                        <strong>Adicionar fotos</strong>
                        <span>{serviceRequest.photos.length}/{MAX_REQUEST_PHOTOS} adicionadas</span>
                      </label>
                      {serviceRequest.photos.length > 0 ? (
                        <div className="client-app-photo-grid">
                          {serviceRequest.photos.map((photo) => (
                            <figure key={photo.id}>
                              <img alt={`Referência ${photo.name}`} src={photo.preview} />
                              <figcaption>{photo.name}</figcaption>
                              <button
                                aria-label={`Remover ${photo.name}`}
                                onClick={() => removeRequestPhoto(photo.id)}
                                type="button"
                              >
                                Remover
                              </button>
                            </figure>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </details>
              </RequestDetails>
            ) : null}

            {requestStep === 2 ? (
              <div className="client-app-request-panel client-app-request-panel--location">
                <div className="client-app-simple-heading">
                  <div>
                    <h3>Onde será o serviço?</h3>
                    <p>Busque pelo CEP ou informe o endereço.</p>
                  </div>
                </div>

                {manualLocation ? (
                  <div>
                    {locationLoadError ? <p className="request-address-error" role="alert">{locationLoadError}</p> : null}
                    <RequestManualAddress address={manualAddress} onChange={updateManualAddress}
                      onLookupPostal={lookupManualPostal} lookingUp={postalLookingUp}
                      gps={guidedLocationTarget?.source === 'gps'} gpsAccuracy={guidedLocationAccuracy} />
                    {guidedLocationTarget?.source === 'gps' ? (
                      <details className="request-gps-map">
                        <summary>Ver localização aproximada no mapa</summary>
                        <RequestLocationMap target={guidedLocationTarget} />
                      </details>
                    ) : null}
                    <div className="request-address-alternative">
                      <button onClick={() => { updateGuidedLocationQuery(''); setManualLocation(false); }} type="button">Voltar à busca de endereços</button>
                    </div>
                  </div>
                ) : <>
                <div className="request-address-layout">
                    <div className="request-address-field request-editable-field">
                      <label htmlFor="guided-installation-address">
                        Endereço da instalação
                      </label>
                      <div className="request-address-input">
                      <RequestIcon name="search" />
                      <input
                        aria-autocomplete="list"
                        aria-controls="guided-location-suggestions"
                        aria-describedby="guided-location-feedback"
                        aria-expanded={locationSuggestionsOpen}
                        aria-activedescendant={activeLocationOption >= 0 && locationSuggestionsOpen ? `guided-location-option-${activeLocationOption}` : undefined}
                        autoComplete="off"
                        id="guided-installation-address"
                        ref={guidedAddressInputRef}
                        maxLength={180}
                        onBlur={() => window.setTimeout(() => setLocationSuggestionsOpen(false), 120)}
                        onChange={(event) => updateGuidedLocationQuery(event.target.value)}
                        onFocus={() => locationOptions.length > 0 && setLocationSuggestionsOpen(true)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') setLocationSuggestionsOpen(false);
                          if (['ArrowDown', 'ArrowUp'].includes(event.key) && locationOptions.length) {
                            event.preventDefault();
                            setLocationSuggestionsOpen(true);
                            setActiveLocationOption((current) => (current + (event.key === 'ArrowDown' ? 1 : -1) + locationOptions.length) % locationOptions.length);
                          }
                          if (event.key === 'Enter' && locationSuggestionsOpen && activeLocationOption >= 0) {
                            event.preventDefault();
                            cancelLocationOperation();
                            selectLocationOption(locationOptions[activeLocationOption]);
                          }
                        }}
                        placeholder="CEP, rua, bairro ou cidade"
                        role="combobox"
                        value={locationQuery}
                      />
                      </div>
                      <small
                        className={locationLoadError ? 'is-error' : ''}
                        id="guided-location-feedback"
                        role="status"
                        aria-live="polite"
                      >
                        {locationLoadError ||
                          (guidedLocating
                            ? 'Obtendo uma nova leitura do GPS...'
                            : guidedLocationResolving
                              ? 'Confirmando o endereço informado...'
                              : loadingLocations
                                ? 'Procurando endereços...'
                                : confirmedLocationQuery
                                  ? guidedLocationTarget?.source === 'gps'
                                    ? describeGpsAddress(manualAddress, guidedLocationAccuracy)
                                    : `Endereço confirmado — ${[serviceRequest.city, serviceRequest.state].filter(Boolean).join(', ')}`
                                  : locationSearchCompleted && !locationOptions.length
                                    ? 'Não apareceu? Use o CEP completo ou informe o endereço manualmente.'
                                    : 'Com o CEP, a rua, o bairro e a cidade são preenchidos mais rápido.')}
                      </small>

                      {locationSuggestionsOpen && locationOptions.length > 0 ? (
                        <ul
                          className="request-address-suggestions"
                          id="guided-location-suggestions"
                          role="listbox"
                        >
                          {locationOptions.map((location, index) => (
                            <li key={`${location.latitude}-${location.longitude}-${index}`}>
                              <button
                                id={`guided-location-option-${index}`}
                                onPointerDown={(event) => event.preventDefault()}
                                onClick={() => { cancelLocationOperation(); selectLocationOption(location); }}
                                aria-selected={activeLocationOption === index}
                                role="option"
                                type="button"
                              >
                                <span className="client-app-pertolar-suggestion-pin" aria-hidden="true">
                                  <RequestIcon name="address-pin" />
                                </span>
                                <span>
                                  <strong>{location.label || location.city}</strong>
                                  <small>{location.subtitle || [location.city, location.state].filter(Boolean).join(' - ')}</small>
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>

                      <button
                        className="request-locate-button"
                        disabled={guidedLocating || guidedLocationResolving}
                        onClick={requestGuidedLocation}
                        type="button"
                      >
                        <RequestIcon name="target" />
                        {guidedLocating ? 'Localizando...' : 'Minha localização'}
                      </button>
                </div>

                <div className="request-address-alternative">
                  <span>Seu endereço não aparece na busca?</span>
                  <button onClick={openManualLocation} type="button">Informar endereço manualmente</button>
                </div>

                {confirmedLocationQuery ? (
                  <div className="request-selected-address">
                    <span className="request-selected-address-pin" aria-hidden="true"><RequestIcon name="address-pin" /></span>
                    <div>
                      <strong>{guidedLocationTarget?.source === 'gps' ? 'Endereço pelo GPS' : guidedLocationTarget?.source === 'viacep' ? 'CEP encontrado' : 'Endereço selecionado'}</strong>
                      {serviceRequest.addressReference || serviceRequest.neighborhood ? (
                        <span>{[guidedLocationTarget?.label || serviceRequest.addressReference, serviceRequest.neighborhood].filter(Boolean).join(' · ')}</span>
                      ) : null}
                      <span>{[serviceRequest.city, serviceRequest.state].filter(Boolean).join(', ')}</span>
                      {serviceRequest.zipCode ? <span>CEP {serviceRequest.zipCode}</span> : null}
                    </div>
                    <span className="request-address-check" aria-hidden="true"><RequestIcon name="check" /></span>
                    <button onClick={openManualLocation} type="button">Editar endereço</button>
                  </div>
                ) : null}
                {Number.isFinite(guidedLocationTarget?.latitude) && Number.isFinite(guidedLocationTarget?.longitude)
                  ? <RequestLocationMap target={guidedLocationTarget} />
                  : confirmedLocationQuery ? <p className="request-address-map-note">Endereço confirmado. Você pode continuar sem o mapa.</p> : null}
                </>}
              </div>
            ) : null}

            {requestStep === 3 ? (
              <RequestReview request={serviceRequest} snapshot={requestSnapshot}
                locationLabel={guidedLocationTarget?.label}
                urgencyOptions={URGENCY_OPTIONS} contactOptions={CONTACT_PREFERENCE_OPTIONS}
                onChange={updateServiceRequest} onEdit={setRequestStep} Icon={RequestIcon} />
            ) : null}

            <div className="client-app-request-actions">
              <p className="request-contact-note">
                <RequestIcon name="shield" />
                Você escolhe com quem compartilhar seu contato.
              </p>
              <div className="request-action-buttons">
                <button
                  className="client-app-ghost-button"
                  onClick={handleRequestBack}
                  type="button"
                >
                  Voltar
                </button>
                {requestStep === 2 ? (
                  <button key="location-continue" className="client-app-search-submit" disabled={postalLookingUp || guidedLocating || guidedLocationResolving}
                    onClick={handleGuidedLocationContinue} type="button">
                    {guidedLocationResolving ? 'Confirmando...' : 'Continuar'} <RequestIcon name="arrow-right" />
                  </button>
                ) : requestStep < LAST_REQUEST_STEP ? (
                  <button key="step-continue" className="client-app-search-submit" onClick={handleRequestNext} type="button">
                    Continuar <RequestIcon name="arrow-right" />
                  </button>
                ) : (
                  <button key="review-submit" className="client-app-search-submit" type="submit">
                    Continuar para publicar
                    <RequestIcon name="arrow-right" />
                  </button>
                )}
              </div>
            </div>
          </form>
        </section>
        ) : null}

        {hasGuidedRequest ? (
          <>
            <section className="client-app-result-overview fade-up" id="resultados">
              <span className="client-app-result-overview-icon" aria-hidden="true">
                <AppIcon name={publishedRequest ? 'check-badge' : 'users'} />
              </span>
              <div>
                <p className="client-app-kicker">Seu pedido</p>
                <h2>
                  {publishedRequest?.is_direct ? 'Seu pedido direto foi enviado' : publishedRequest
                    ? 'Seu pedido está publicado'
                    : 'Tudo pronto para receber interessados'}
                </h2>
                <span>
                  {(publishedRequest?.is_direct
                    ? [publishedRequest.service_label, publishedRequest.city, publishedRequest.state]
                    : [requestSnapshot.serviceLabel, filters.city, filters.state]).filter(Boolean).join(' · ')}
                </span>
              </div>
              {!publishedRequest?.is_direct ? <button className="client-app-result-edit" onClick={() => editGuidedRequest(2)} type="button">
                Editar pedido
              </button> : null}
            </section>

            {SHOW_PUBLIC_INSTALLER_DIRECTORY ? (
              filteredInstallers.length > 0 ? (
                <details className="client-app-results-filters fade-up">
                  <summary>
                    <AppIcon name="filter" />
                    Ajustar resultados
                  </summary>
                  <div className="client-app-results-filters-body">
                <section className="client-app-category-row fade-up">
                  {CATEGORY_OPTIONS.map((item) => (
                    <button
                      className={`client-app-category ${category === item.value ? 'is-active' : ''}`}
                      key={item.value}
                      onClick={() => setCategory(item.value)}
                      type="button"
                    >
                      <span className="client-app-category-icon">
                        <AppIcon
                          name={
                            item.value === 'all'
                              ? 'users'
                              : item.value === 'residential'
                                ? 'home'
                                : item.value === 'commercial'
                                  ? 'building'
                                  : item.value === 'textured'
                                    ? 'texture'
                                    : item.value === 'vinyl'
                                      ? 'roller'
                                      : 'sticker'
                          }
                        />
                      </span>
                      <span>{item.label}</span>
                    </button>
                  ))}
                </section>

                <section className="client-app-toolbar fade-up">
                  <button className="client-app-toolbar-pill" onClick={() => requestLocationSearch()} type="button">
                    <AppIcon name="map-pin" />
                    <span>
                      {filters.city
                        ? `${filters.city}${filters.state ? `, ${filters.state}` : ''}`
                        : 'Minha localização'}
                    </span>
                  </button>

                  <div className="client-app-toolbar-actions">
                    <button className="client-app-toolbar-action" onClick={cycleQuickFilter} type="button">
                      <AppIcon name="filter" />
                      <span>{QUICK_FILTER_OPTIONS.find((item) => item.value === quickFilter)?.label || 'Filtro'}</span>
                    </button>

                    <label className="client-app-toolbar-select">
                      <AppIcon name="sort" />
                      <select onChange={(event) => setSortBy(event.target.value)} value={sortBy}>
                        <option value="match">Mais compatíveis</option>
                        <option value="rating">Melhor avaliados</option>
                        <option value="reviews">Mais avaliações</option>
                        <option value="available">Mais disponíveis</option>
                        <option value="name">Ordem alfabética</option>
                      </select>
                    </label>
                  </div>
                </section>
                  </div>
                </details>
              ) : null
            ) : null}
          </>
        ) : null}

        {SHOW_PUBLIC_INSTALLER_DIRECTORY &&
        hasGuidedRequest &&
        !loading &&
        filteredInstallers.length === 0 &&
        !showPublishForm &&
        !publishedRequest ? (
          <section className="client-app-empty client-app-empty--focused fade-up">
            <span className="client-app-empty-icon" aria-hidden="true">
              <AppIcon name="users" />
            </span>
            <strong>Nenhum profissional verificado neste filtro</strong>
            <p>Você pode publicar o pedido agora. Ele ficará disponível quando um profissional apto atender à sua região.</p>
            <div className="client-app-empty-actions">
              <button className="client-app-search-submit" onClick={() => setShowPublishForm(true)} type="button">
                Receber propostas
              </button>
              <button className="client-app-ghost-button" onClick={() => editGuidedRequest(2)} type="button">
                Alterar localização
              </button>
            </div>
          </section>
        ) : null}

        {SHOW_PUBLIC_INSTALLER_DIRECTORY && hasGuidedRequest && favoriteInstallers.length > 0 ? (
          <section className="client-app-favorites fade-up" id="favoritos">
            <div className="client-app-results-head client-app-results-head--small">
              <div>
                <h2>Favoritos</h2>
              </div>
              <span className="client-app-count-badge">{favoriteInstallers.length} salvos</span>
            </div>

            <div className="client-app-results-list">
              {favoriteInstallers.slice(0, 3).map((installer) => {
                const availability = getAvailabilityState(installer);
                const tags = deriveInstallerTags(installer);
                const isVerified = Boolean(installer.certificate_verified);
                const matchScore = getInstallerMatchScore(installer, serviceRequest);
                const matchReasons = getInstallerMatchReasons(installer, serviceRequest);

                return (
                  <article className="client-app-installer-card" key={`favorite-${installer.id}`}>
                    <div className="client-app-status-badge" data-tone={availability.tone}>
                      <span />
                      {availability.label}
                    </div>

                    <div className="client-app-installer-main">
                      <div className="client-app-installer-media">
                        {installer.installer_photo ? (
                          <img alt={`Foto de ${installer.display_name}`} decoding="async" loading="lazy" src={installer.installer_photo} />
                        ) : installer.logo ? (
                          <img alt={`Logo de ${installer.display_name}`} decoding="async" loading="lazy" src={installer.logo} />
                        ) : (
                          <div className="client-app-avatar-fallback">{getInitials(installer.display_name)}</div>
                        )}
                      </div>

                      <div className="client-app-installer-content">
                        <div className="client-app-installer-head">
                          <div>
                            <h3>{installer.display_name}</h3>
                            <p>{getRegionLabel(installer)}</p>
                          </div>
                          <button
                            className={`client-app-favorite-button ${favorites[installer.id] ? 'is-active' : ''}`}
                            onClick={() => toggleFavorite(installer.id)}
                            type="button"
                          >
                            <AppIcon name="heart" />
                          </button>
                        </div>

                        <InstallerRatingLine installer={installer} />

                        <div className="client-app-match-row">
                          <span className="client-app-match-pill">{matchScore}% compatível</span>
                          {matchReasons.map((reason) => (
                            <span key={`favorite-${installer.id}-${reason}`}>{reason}</span>
                          ))}
                        </div>

                        <div className="client-app-tag-row">
                          {tags.map((tag) => (
                            <span className="client-app-tag" key={`${installer.id}-${tag}`}>
                              {tag}
                            </span>
                          ))}
                        </div>

                        <div className="client-app-detail-line">
                          <AppIcon name="shield" />
                          <span>{isVerified ? 'Perfil verificado' : 'Dados profissionais disponíveis'}</span>
                          <span className="client-app-dot">•</span>
                          <span>{(installer.available_dates || []).length > 0 ? 'Datas disponíveis' : 'Perfil completo'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="client-app-installer-footer">
                      <Link className="client-app-primary-link" onClick={persistCurrentRequest} to={`/installers/${installer.id}`}>
                        Ver perfil
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        {SHOW_PUBLIC_INSTALLER_DIRECTORY && hasGuidedRequest && !loading && filteredInstallers.length > 0 ? (
          <section className="client-app-results-list fade-up">
            {paginatedInstallers.map((installer) => {
              const availability = getAvailabilityState(installer);
              const tags = deriveInstallerTags(installer);
              const isVerified = Boolean(installer.certificate_verified);
              const matchScore = getInstallerMatchScore(installer, serviceRequest);
              const matchReasons = getInstallerMatchReasons(installer, serviceRequest);

              return (
                <article className="client-app-installer-card" key={installer.id}>
                  <div className="client-app-status-badge" data-tone={availability.tone}>
                    <span />
                    {availability.label}
                  </div>

                  <div className="client-app-installer-main">
                    <div className="client-app-installer-media">
                      {installer.installer_photo ? (
                        <img alt={`Foto de ${installer.display_name}`} decoding="async" loading="lazy" src={installer.installer_photo} />
                      ) : installer.logo ? (
                        <img alt={`Logo de ${installer.display_name}`} decoding="async" loading="lazy" src={installer.logo} />
                      ) : (
                        <div className="client-app-avatar-fallback">{getInitials(installer.display_name)}</div>
                      )}
                    </div>

                    <div className="client-app-installer-content">
                      <div className="client-app-installer-head">
                        <div>
                          <h3>
                            {installer.display_name}
                            {isVerified ? (
                              <span className="client-app-verified-mark">
                                <AppIcon name="check-badge" />
                              </span>
                            ) : null}
                          </h3>
                          <p>{getRegionLabel(installer)}</p>
                        </div>

                        <button
                          className={`client-app-favorite-button ${favorites[installer.id] ? 'is-active' : ''}`}
                          onClick={() => toggleFavorite(installer.id)}
                          type="button"
                        >
                          <AppIcon name="heart" />
                        </button>
                      </div>

                      <InstallerRatingLine installer={installer} />

                      <div className="client-app-match-row">
                        <span className="client-app-match-pill">{matchScore}% compatível</span>
                        {matchReasons.map((reason) => (
                          <span key={`${installer.id}-${reason}`}>{reason}</span>
                        ))}
                      </div>

                      <div className="client-app-tag-row">
                        {tags.map((tag) => (
                          <span className="client-app-tag" key={`${installer.id}-${tag}`}>
                            {tag}
                          </span>
                        ))}
                      </div>

                      <div className="client-app-detail-line">
                        <AppIcon name="shield" />
                        <span>{isVerified ? 'Profissional verificado' : 'Perfil profissional disponível'}</span>
                        <span className="client-app-dot">•</span>
                        <span>
                          {(installer.availability_slots || []).length > 0 || (installer.available_dates || []).length > 0
                            ? 'Horários disponíveis'
                            : 'Agenda a confirmar'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="client-app-installer-footer">
                    <Link className="client-app-primary-link" onClick={persistCurrentRequest} to={`/installers/${installer.id}`}>
                      Ver perfil
                    </Link>
                  </div>
                </article>
              );
            })}
          </section>
        ) : null}

        {SHOW_PUBLIC_INSTALLER_DIRECTORY && hasGuidedRequest && !loading && filteredInstallers.length > 0 ? (
          <PaginationControls
            currentPage={normalizedInstallersPage}
            onPageChange={setInstallersPage}
            totalPages={totalInstallersPages}
          />
        ) : null}

        {hasGuidedRequest && (showPublishForm || publishedRequest) ? (
          <section className="client-app-opportunity-publish fade-up" id="publicar-pedido">
            <div className="client-app-opportunity-copy">
              <p className="client-app-kicker">{publishedRequest?.is_direct ? 'Pedido direto' : publishedRequest ? 'Pedido publicado' : 'Último passo'}</p>
              <h3>{requestProgress?.label || 'Publique para os instaladores da região'}</h3>
              {!publishedRequest && (
                <p className="mb-2 text-sm">
                  <strong>{!loading && filteredInstallers.length === 0
                    ? 'Não há profissional público confirmado para esta busca. '
                    : 'O atendimento depende da disponibilidade na sua região. '}</strong>
                  Publicar não garante resposta nem reserva um horário. Acompanhe o pedido pelo link que será gerado.
                </p>
              )}
              <span>
                {requestProgress?.hint || 'Você decide se aceita mensagens de instaladores pelo WhatsApp. Seu endereço completo fica reservado para quem você escolher.'}
              </span>
            </div>

            {publishedRequest ? (
              <div className="client-app-opportunity-success">
                <strong>{publishedRequest.is_direct ? `Pedido direto #${publishedRequest.id}` : `Pedido #${publishedRequest.id}`}</strong>
                {!user && (
                  <>
                    <label className="client-app-remember-request">
                      <input type="checkbox" checked={rememberRequest} onChange={(event) => {
                        const remember = event.target.checked;
                        const saved = writePublishedClientRequest(publishedRequest, remember);
                        setRememberRequest(saved && remember);
                        if (!saved) toast.error('Não foi possível guardar o pedido. Copie o link para acompanhar.');
                      }} />
                      Lembrar neste aparelho por até 45 dias
                    </label>
                    <span>{rememberRequest
                      ? 'Quem usar este navegador poderá acessar seu pedido.'
                      : 'O acompanhamento fica nesta aba. Guarde o link privado para voltar depois.'}</span>
                    <button className="client-app-ghost-button" type="button" onClick={async () => {
                      clearTrackedRequest(false);
                      onForget();
                      try {
                        await api.post('/public/service-requests/forget-choice', {}, { headers: { 'X-Guest-Choice': 'forget' } });
                        toast('Pedido removido deste aparelho. Ele continua salvo no sistema.');
                      } catch {
                        toast.error('Acompanhamento removido. Para apagar a sessão de escolha, limpe os cookies deste site.');
                      }
                    }}>Esquecer neste aparelho</button>
                  </>
                )}
                {!publishedRequest.is_direct && publishedRequest.status === 'open' && !user ? (
                  <span>Você pode escolher o instalador em outra aba deste navegador por até 24 horas. Não compartilhe o link privado.</span>
                ) : null}
                <div className="client-app-tracking-actions">
                  {user?.account_type === 'client' && ['closed', 'completed'].includes(publishedRequest.status) && publishedRequest.selected_installer_id ? (
                    <Link className="gold-button" to={`/installers/${publishedRequest.selected_installer_id}?pedido=${publishedRequest.id}#avaliar-instalador`}>Avaliar instalador</Link>
                  ) : null}
                  <button className="client-app-ghost-button" onClick={copyRequestTrackingLink} type="button">
                    Copiar link para acompanhar
                  </button>
                  {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' ? (
                    <button className="client-app-ghost-button" onClick={handleEnableRequestNotifications} type="button">
                      Ativar avisos
                    </button>
                  ) : null}
                  {publishedRequest.status === 'selected' ? (
                    <button className="client-app-ghost-button" disabled={updatingRequestStatus === publishedRequest.id} onClick={() => updateClientRequestStatus(publishedRequest, 'closed')} type="button">
                      Já fiz o serviço por fora
                    </button>
                  ) : null}
                  <button className="client-app-opportunity-cancel" onClick={startAnotherRequest} type="button">
                    {['open', 'selected'].includes(publishedRequest.status) ? 'Cancelar e fazer outro' : 'Fazer outro pedido'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="client-app-opportunity-form">
                <label className="client-app-request-field">
                  <span>Seu nome</span>
                  <input
                    onChange={(event) => updateRequestContact('name', event.target.value)}
                    placeholder="Ex.: Matheus Silva"
                    value={requestContact.name}
                  />
                </label>
                <label className="client-app-request-field">
                  <span>WhatsApp</span>
                  <input
                    inputMode="tel"
                    onChange={(event) => updateRequestContact('phone', event.target.value)}
                    placeholder="(11) 99999-9999"
                    value={requestContact.phone}
                  />
                </label>
                <label className="client-app-request-field">
                  <span>E-mail para avisos (opcional)</span>
                  <input
                    inputMode="email"
                    onChange={(event) => updateRequestContact('email', event.target.value)}
                    placeholder="voce@email.com"
                    type="email"
                    value={requestContact.email}
                  />
                </label>
                <label className="client-app-request-consent">
                  <input
                    checked={whatsAppContactConsent}
                    onChange={(event) => setWhatsAppContactConsent(event.target.checked)}
                    type="checkbox"
                  />
                  <span>Autorizo o compartilhamento do meu número com instaladores interessados para receber mensagens sobre este pedido pelo WhatsApp.</span>
                </label>
                <label className="client-app-request-consent">
                  <input
                    checked={privacyConsent}
                    onChange={(event) => setPrivacyConsent(event.target.checked)}
                    type="checkbox"
                  />
                  <span>
                    Concordo com os <Link to="/termos">Termos de Uso</Link> e a{' '}
                    <Link to="/privacidade">Política de Privacidade</Link>.
                  </span>
                </label>
                <Turnstile
                  action="publish_service_request"
                  onExpire={() => setTurnstileToken('')}
                  onVerify={setTurnstileToken}
                  resetKey={turnstileResetKey}
                />
                <div className="client-app-opportunity-actions">
                  <button
                    className="client-app-search-submit"
                    disabled={publishingRequest || (isTurnstileEnabled() && !turnstileToken)}
                    onClick={handlePublishServiceRequest}
                    type="button"
                  >
                    {publishingRequest ? 'Publicando...' : 'Publicar pedido'}
                  </button>
                  <button
                    className="client-app-opportunity-cancel"
                    onClick={() => setShowPublishForm(false)}
                    type="button"
                  >
                    Agora não
                  </button>
                </div>
              </div>
            )}

            {selectedInterest ? (
              <section className="client-app-interest-empty mt-4 text-left">
                <strong>{serviceProposal ? 'Proposta e agendamento' : loadingProposal ? 'Procurando proposta...' : proposalLoadFailed ? 'Não foi possível carregar a proposta' : 'Aguardando proposta do instalador'}</strong>
                {proposalLoadFailed ? <p role="status">Não foi possível confirmar as informações mais recentes. <button className="client-app-ghost-button" type="button" disabled={loadingProposal} onClick={() => loadServiceProposal()}>Atualizar proposta</button></p> : null}
                {serviceProposal ? (
                  <div className="mt-3 grid gap-2 text-sm">
                    <span><b>Valor:</b> {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(serviceProposal.amount || 0))}</span>
                    <span><b>Horário sugerido:</b> {new Date(serviceProposal.scheduled_start).toLocaleString('pt-BR')} até {new Date(serviceProposal.scheduled_end).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                    <span><b>Incluso:</b> {serviceProposal.scope}</span>
                    {serviceProposal.materials ? <span><b>Materiais:</b> {serviceProposal.materials}</span> : null}
                    {Object.entries(conditionLabels).map(([key, label]) => serviceProposal.conditions?.[key] &&
                      <span key={key} className="break-words"><b>{label}:</b> {serviceProposal.conditions[key]}</span>)}
                    {serviceProposal.notes ? <span><b>Observações:</b> {serviceProposal.notes}</span> : null}
                    {serviceProposal.status === 'sent' && publishedRequest.status === 'proposal_sent' && !proposalLoadFailed && !selectedInterest.interaction_blocked ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <p className="w-full">Ao aceitar, você concorda com a proposta acima e com os <Link className="underline" target="_blank" rel="noopener noreferrer" to="/termos">Termos de Uso</Link>.</p>
                        <button className="gold-button" disabled={respondingProposal} onClick={() => respondToServiceProposal('accept')} type="button">Aceitar e agendar</button>
                        <button className="client-app-ghost-button" disabled={respondingProposal} onClick={() => respondToServiceProposal('request_changes')} type="button">Pedir ajuste</button>
                        <button className="client-app-opportunity-cancel" disabled={respondingProposal} onClick={() => respondToServiceProposal('reject')} type="button">Recusar</button>
                      </div>
                    ) : serviceProposal.status === 'accepted' && ['scheduled', 'accepted'].includes(publishedRequest.status) ? <strong className="mt-2">Horário confirmado. Você receberá atualizações do serviço por aqui.</strong> : null}
                  </div>
                ) : !loadingProposal && !proposalLoadFailed ? <span>O profissional pode enviar a proposta por aqui, com valor, itens inclusos e horário.</span> : null}
              </section>
            ) : null}
          </section>
        ) : null}

        {publishedRequest ? (
          <section className="client-app-interest-board fade-up" id="interessados">
            <div className="client-app-interest-head">
              <div>
                <p className="client-app-kicker">{publishedRequest.is_direct ? 'Pedido direto' : 'Quem se interessou'}</p>
                <h3>{selectedInterest ? 'Contato liberado' : publishedRequest.is_direct ? 'Resposta do instalador' : 'Compare quem quer atender você'}</h3>
                <span>
                  {selectedInterest
                    ? 'Você e o profissional escolhido já podem conversar pelo WhatsApp.'
                    : publishedRequest.is_direct ? 'O pedido foi enviado somente ao profissional do link.' : 'A escolha é definitiva. O instalador escolhido receberá seu endereço e WhatsApp.'}
                </span>
              </div>
              <button className="client-app-ghost-button" disabled={loadingInterests || loadingProposal} onClick={() => { void loadRequestInterests(); void loadServiceProposal(); }} type="button">
                {loadingInterests || loadingProposal ? 'Atualizando...' : 'Atualizar'}
              </button>
            </div>

            {requestInterests.length === 0 ? (
              <div className="client-app-interest-empty">
                <strong>{loadingInterests ? 'Atualizando o pedido…' : requestProgress?.label}</strong>
                <span>{requestProgress?.hint}</span>
              </div>
            ) : (
              <div className="client-app-interest-list">
                {requestInterests.map((interest) => (
                  <article className={interest.selected ? 'is-selected' : ''} key={interest.id}>
                    <div className="client-app-interest-avatar">
                      {interest.installer_photo || interest.logo ? (
                        <img alt={`Foto de ${interest.display_name}`} decoding="async" loading="lazy" src={interest.installer_photo || interest.logo} />
                      ) : (
                        <span>{getInitials(interest.display_name)}</span>
                      )}
                    </div>
                    <div className="client-app-interest-copy">
                      <strong>{interest.display_name}</strong>
                      <span>{[interest.city, interest.state].filter(Boolean).join(', ') || 'Região informada no perfil'}</span>
                      <InstallerInterestRating interest={interest} />
                    </div>
                    <div className="client-app-interest-actions">
                      {!interest.interaction_blocked || interest.selected ? <Link
                        className="ghost-button"
                        to={`/installers/${interest.installer_id}?pedido=${publishedRequest.id}${profileTrackingHash}`}
                      >
                        Ver perfil
                      </Link> : null}
                      {interest.interaction_blocked ? (
                        <span>Novos contatos indisponíveis. O pedido continua no histórico.</span>
                      ) : interest.selected && interest.whatsapp_url ? (
                        <a className="gold-button" href={interest.whatsapp_url} rel="noreferrer" target="_blank">
                          Conversar no WhatsApp
                        </a>
                      ) : (
                        <button
                          className="gold-button"
                          disabled={Boolean(selectedInterest) || Boolean(selectingInterestId)}
                          onClick={() => selectInterestedInstaller(interest)}
                          type="button"
                        >
                          {selectingInterestId === interest.id ? 'Confirmando escolha…' : 'Escolher este instalador'}
                        </button>
                      )}
                      {user?.account_type === 'client' ? <ModerationActions targetType="profile" targetId={interest.installer_id}
                        authenticated isBlocked={interest.interaction_blocked}
                        onBlocked={() => { toast.success('Conta bloqueada.'); void loadRequestInterests(); }} /> : null}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {SHOW_PUBLIC_INSTALLER_DIRECTORY && hasGuidedRequest && filteredInstallers.length > 0 && !publishedRequest ? (
          <section className="client-app-trust-strip fade-up">
            <article>
              <AppIcon name="shield" />
              <div>
                <strong>Profissionais verificados</strong>
                <span>Todos passam por análise</span>
              </div>
            </article>
            <article>
              <AppIcon name="star" />
              <div>
                <strong>Avaliações reais</strong>
                <span>Baseadas em clientes</span>
              </div>
            </article>
            <article>
              <AppIcon name="shield" />
              <div>
                <strong>Contato protegido</strong>
                <span>Liberado só após sua escolha</span>
              </div>
            </article>
          </section>
        ) : null}
        </main>
      </div>

      {hasGuidedRequest || user ? (
        <nav className="client-app-mobile-dock">
          <Link to="/">
            <AppIcon name="home" />
            <span>Início</span>
          </Link>
          <Link to="/cliente">
            <AppIcon name="search" />
            <span>Buscar</span>
          </Link>
          {SHOW_PUBLIC_INSTALLER_DIRECTORY && hasGuidedRequest && favoriteInstallers.length > 0 ? <a href="#favoritos">
            <AppIcon name="heart" />
            <span>Favoritos</span>
          </a> : null}
          <a href="https://api.whatsapp.com/send?phone=5548999816000" rel="noreferrer" target="_blank">
            <AppIcon name="message" />
            <span>Ajuda</span>
          </a>
          {user ? (
            <>
              <Link to={accountHomePath}>
                <AppIcon name="profile" />
                <span>{user.account_type === 'client' ? 'Pedidos' : 'Perfil'}</span>
              </Link>
              <button onClick={handleLogout} type="button">
                <AppIcon name="logout" />
                <span>Sair</span>
              </button>
            </>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
