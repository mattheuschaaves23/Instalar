import { LAST_KNOWN_KEY, getAuthSessionVersion, safeLocalStorage } from './safeStorage';

const FRESH_MS = 25_000;
const MAX_AGE_MS = 5 * 60_000;
const MAX_SNAPSHOTS = 32;
const entries = new Map();
let activeScope = null;

export function panelListScope(user) {
  return user?.id && user.email_verified !== false ? `${getAuthSessionVersion()}:${user.id}` : null;
}

const resourceKey = (path, variant) => variant ? `${path}?${variant}` : path;

export function readPanelList(path, scope, variant) {
  if (!scope || scope !== activeScope || !isCurrentVersion(scope)) return null;
  const entry = entries.get(resourceKey(path, variant));
  return entry?.data && Date.now() - entry.time < MAX_AGE_MS ? entry.data : null;
}

const ownerOf = (scope) => scope.split(':')[1];

// Ultimo estado confirmado pelo servidor, guardado no aparelho para a tela nao abrir sem resposta
// depois de recarregar. Serve so para exibir: permissao e cota continuam decididas na API.
// Um registro por aparelho, com o dono; sair ou entrar em outra conta apaga (safeStorage.jsx).
export function readLastKnown(path, scope) {
  if (!scope || !isCurrentVersion(scope)) return null;
  try {
    const saved = JSON.parse(safeLocalStorage.getItem(LAST_KNOWN_KEY));
    if (!saved) return null;
    const age = Date.now() - saved.time;
    if (!Number.isFinite(saved.time) || age < 0 || age >= MAX_AGE_MS) {
      safeLocalStorage.removeItem(LAST_KNOWN_KEY);
      return null;
    }
    return saved?.path === path && saved.owner === ownerOf(scope) && saved.data ? saved.data : null;
  } catch (_error) {
    return null;
  }
}

function isCurrentVersion(scope) {
  return scope.startsWith(`${getAuthSessionVersion()}:`);
}

function scopeError() {
  return Object.assign(new Error('Panel list session changed'), { code: 'PANEL_LIST_SESSION_CHANGED' });
}

function trimSnapshots(keepKey) {
  while (entries.size > MAX_SNAPSHOTS) {
    const oldest = [...entries].find(([key, entry]) => key !== keepKey && !entry.pending)?.[0];
    if (!oldest) break;
    entries.delete(oldest);
  }
}

export function normalizePanelList({ data }) {
  if (!Array.isArray(data)) throw new Error('Invalid panel list response');
  return data;
}

export function isPanelAccessError(error) {
  return error?.code === 'PANEL_LIST_SESSION_CHANGED' || [401, 402, 403].includes(error?.response?.status);
}

export function loadPanelList(path, scope, request, force = false) {
  return loadPanelResource(path, scope, request, { force, normalize: normalizePanelList });
}

export async function loadPanelResource(path, scope, request, {
  force = false, normalize = ({ data }) => data, variant, freshMs = FRESH_MS, background = false, remember,
} = {}) {
  if (!scope) return normalize(await request());
  if (!isCurrentVersion(scope)) throw scopeError();
  if (activeScope !== scope) {
    entries.clear();
    activeScope = scope;
  }

  const key = resourceKey(path, variant);
  let entry = entries.get(key);
  if (entry?.pending) {
    if (!background && entry.background) {
      // If a warm request fails, an opened screen still gets its own normal
      // request (with its normal timeout and authentication handling).
      try { return await entry.pending; }
      catch (error) {
        if (activeScope !== scope || !isCurrentVersion(scope) || error?.code === 'PANEL_LIST_SESSION_CHANGED') throw error;
        return loadPanelResource(path, scope, request, { force, normalize, variant, freshMs, remember });
      }
    }
    return entry.pending;
  }
  if (!force && entry?.data && Date.now() - entry.time < freshMs) {
    entries.delete(key);
    entries.set(key, entry);
    return entry.data;
  }
  if (!entry) {
    entry = { data: null, time: 0, pending: null };
    entries.set(key, entry);
    trimSnapshots(key);
  }

  const currentEntry = entry;
  currentEntry.background = background;
  currentEntry.pending = Promise.resolve().then(() => {
    if (activeScope !== scope || !isCurrentVersion(scope)) throw scopeError();
    return request();
  }).then((response) => {
    if (activeScope !== scope || !isCurrentVersion(scope)) throw scopeError();
    const owner = response.headers?.['x-panel-owner'];
    if (owner !== undefined && String(owner) !== ownerOf(scope)) throw scopeError();
    if (entries.get(key) !== currentEntry) {
      if (background) throw new Error('Panel prefetch invalidated by a write');
      return loadPanelResource(path, scope, request, { normalize, variant, freshMs, remember });
    }
    const data = normalize(response);
    // Compatible with an older backend, but never keep an unbound response in memory.
    if (owner !== undefined) {
      // O resumo permitido para a próxima visita também vale para a cópia em memória.
      currentEntry.data = remember ? remember(data) : data;
      currentEntry.time = Date.now();
      if (remember) safeLocalStorage.setItem(LAST_KNOWN_KEY, JSON.stringify({
        path, time: currentEntry.time, owner: ownerOf(scope), data: currentEntry.data,
      }));
    }
    return data;
  }).catch((error) => {
    if (activeScope === scope && entries.get(key) === currentEntry && isPanelAccessError(error)) {
      entries.delete(key);
      if (remember) safeLocalStorage.removeItem(LAST_KNOWN_KEY);
    }
    throw error;
  }).finally(() => {
    currentEntry.pending = null;
    // Requests in flight may briefly exceed the limit but are trimmed on settlement.
    if (activeScope === scope) trimSnapshots(key);
  });
  return currentEntry.pending;
}

const writeImpact = {
  '/subscriptions': ['/subscriptions'],
  '/clients': ['/clients', '/budgets', '/schedules', '/subscriptions'],
  '/budgets': ['/budgets', '/schedules', '/subscriptions'],
  '/budgets/opportunity': ['/opportunities'],
  '/schedules': ['/schedules', '/budgets'],
  '/products': ['/products'],
  '/opportunities': ['/opportunities', '/budgets', '/schedules', '/clients', '/notifications', '/subscriptions'],
  '/notifications': ['/notifications'],
  '/users': ['/users/pdf-branding', '/users/reviews-dashboard', '/opportunities', '/subscriptions'],
  '/moderation': ['/opportunities', '/users/reviews-dashboard', '/notifications'],
};

export function invalidatePanelListsForWrite(config) {
  if (!activeScope || !isCurrentVersion(activeScope)
    || config?.authSessionVersion !== getAuthSessionVersion()
    || !/^(post|put|patch|delete)$/i.test(config.method)) return;
  const route = config.url?.startsWith('/budgets/opportunity/') ? '/budgets/opportunity' : config.url?.match(/^\/[^/?#]+/)?.[0];
  for (const path of writeImpact[route] || []) {
    if (path === '/subscriptions') safeLocalStorage.removeItem(LAST_KNOWN_KEY);
    for (const key of entries.keys()) {
      if (key === path || key.startsWith(`${path}?`)) entries.delete(key);
    }
  }
}
