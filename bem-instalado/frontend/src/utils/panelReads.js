import api from '../services/api';
import { loadPanelResource, normalizePanelList } from './panelListCache';
import { visibleNotifications } from './storePlanCopy';

const budgetListParams = { include_drafts: true };

export const defaultOpportunityFilters = {
  status: 'open', q: '', region: '', place: '', photos: false, sort: 'newest', offset: 0,
};
export const activeOpportunityTTL = 10_000;
export const notificationTTL = 10_000;

export function opportunityListKey(filters, linkedId, scope) {
  return JSON.stringify({ ...filters, linkedId, offset: 0, scope });
}

export function opportunityListParams(filters, linkedId = null) {
  if (linkedId) return { status: 'all', request_id: linkedId, limit: 1 };
  const [city, state] = filters.region.split('|');
  return {
    status: filters.status, q: filters.q, city, state, place: filters.place, photos: filters.photos ? 'true' : '',
    sort: filters.sort, offset: filters.offset, limit: 12,
  };
}

export const normalizeInbox = ({ data }) => visibleNotifications(Array.isArray(data) ? data : data?.notifications || []);

export function loadPanelRead(path, scope, { params, ...options } = {}) {
  const query = params ?? (path === '/budgets' ? budgetListParams : null);
  const config = {
    ...(query && { params: query }),
    ...(options.background && { backgroundPrefetch: true, handleSessionError: true, timeout: 7000 }),
  };
  return loadPanelResource(path, scope,
    () => Object.keys(config).length ? api.get(path, config) : api.get(path),
    options);
}

export function defaultPanelReads(scope, includePdf) {
  return [
    ...['/clients', '/budgets', '/schedules', '/products'].map((path) => ({ path, normalize: normalizePanelList })),
    { path: '/notifications', normalize: normalizeInbox, freshMs: notificationTTL },
    { path: '/opportunities', params: opportunityListParams(defaultOpportunityFilters),
      variant: opportunityListKey(defaultOpportunityFilters, null, scope), freshMs: activeOpportunityTTL },
    { path: '/users/reviews-dashboard' },
    ...(includePdf ? [{ path: '/users/pdf-branding' }] : []),
  ];
}
