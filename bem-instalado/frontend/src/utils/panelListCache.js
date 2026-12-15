import { getAuthSessionVersion } from './safeStorage';

const FRESH_MS = 25_000;
const MAX_AGE_MS = 5 * 60_000;
const entries = new Map();
let activeScope = null;

export function panelListScope(user) {
  return user?.id && user.email_verified !== false ? `${getAuthSessionVersion()}:${user.id}` : null;
}

export function readPanelList(path, scope) {
  if (!scope || scope !== activeScope || !isCurrentVersion(scope)) return null;
  const entry = entries.get(path);
  return entry?.data && Date.now() - entry.time < MAX_AGE_MS ? entry.data : null;
}

function isCurrentVersion(scope) {
  return scope.startsWith(`${getAuthSessionVersion()}:`);
}

function scopeError() {
  return Object.assign(new Error('Panel list session changed'), { code: 'PANEL_LIST_SESSION_CHANGED' });
}

function validatedList({ data }) {
  if (!Array.isArray(data)) throw new Error('Invalid panel list response');
  return data;
}

export function isPanelAccessError(error) {
  return error?.code === 'PANEL_LIST_SESSION_CHANGED' || [401, 402, 403].includes(error?.response?.status);
}

export async function loadPanelList(path, scope, request, force = false) {
  if (!scope) return validatedList(await request());
  if (!isCurrentVersion(scope)) throw scopeError();
  if (activeScope !== scope) {
    entries.clear();
    activeScope = scope;
  }

  let entry = entries.get(path);
  if (entry?.pending) return entry.pending;
  if (!force && entry?.data && Date.now() - entry.time < FRESH_MS) return entry.data;
  if (!entry) {
    entry = { data: null, time: 0, pending: null };
    entries.set(path, entry);
  }

  const currentEntry = entry;
  currentEntry.pending = Promise.resolve().then(request).then((response) => {
    if (activeScope !== scope || !isCurrentVersion(scope)) throw scopeError();
    const owner = response.headers?.['x-panel-owner'];
    if (owner !== undefined && String(owner) !== scope.split(':')[1]) throw scopeError();
    if (entries.get(path) !== currentEntry) return loadPanelList(path, scope, request);
    const data = validatedList(response);
    // Compatible with an older backend, but never keep an unbound response in memory.
    if (owner !== undefined) {
      currentEntry.data = data;
      currentEntry.time = Date.now();
    }
    return data;
  }).catch((error) => {
    if (activeScope === scope && entries.get(path) === currentEntry && isPanelAccessError(error)) entries.delete(path);
    throw error;
  }).finally(() => { currentEntry.pending = null; });
  return currentEntry.pending;
}

const writeImpact = {
  '/clients': ['/clients', '/budgets', '/schedules'],
  '/budgets': ['/budgets', '/schedules'],
  '/schedules': ['/schedules', '/budgets'],
  '/products': ['/products'],
  '/opportunities': ['/budgets', '/schedules', '/clients'],
};

export function invalidatePanelListsForWrite(config) {
  if (!activeScope || !isCurrentVersion(activeScope)
    || config?.authSessionVersion !== getAuthSessionVersion()
    || !/^(post|put|patch|delete)$/i.test(config.method)) return;
  const route = config.url?.match(/^\/[^/?#]+/)?.[0];
  for (const path of writeImpact[route] || []) entries.delete(path);
}
