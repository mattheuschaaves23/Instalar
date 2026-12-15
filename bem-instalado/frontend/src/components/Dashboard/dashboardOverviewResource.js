import api from '../../services/api';
import { getAuthSessionVersion } from '../../utils/safeStorage';

const OVERVIEW_TTL_MS = 45_000;
let current;

function sessionEntry(user) {
  const owner = String(user?.id ?? '');
  if (!owner || user.email_verified === false) return null;

  const session = getAuthSessionVersion();
  if (current?.owner !== owner || current.session !== session) {
    current = { owner, session, overview: null, fetchedAt: 0, pending: null };
  }
  return current;
}

function freshOverview(entry) {
  return entry?.overview && Date.now() - entry.fetchedAt < OVERVIEW_TTL_MS ? entry.overview : null;
}

export function readDashboardOverview(user) {
  return freshOverview(sessionEntry(user));
}

export function requestDashboardOverview(user) {
  const entry = sessionEntry(user);
  if (entry?.pending) return entry.pending;

  const version = getAuthSessionVersion();
  const owner = String(user?.id ?? '');
  const pending = api.get('/users/dashboard-overview').then(({ data }) => {
    if (version !== getAuthSessionVersion() || (entry && entry !== current)) {
      throw new Error('Dashboard session changed');
    }
    if (!data?.month || !Array.isArray(data.months) || !Array.isArray(data.upcoming)) {
      throw new Error('Invalid dashboard data');
    }

    // An older API can still render its response, but only keep data in memory
    // when the server has confirmed it belongs to this authenticated account.
    if (data.owner_id !== undefined && String(data.owner_id) !== owner) {
      throw new Error('Unexpected dashboard owner');
    }
    if (entry && data.owner_id !== undefined) {
      entry.overview = data;
      entry.fetchedAt = Date.now();
    }
    return data;
  }).finally(() => {
    if (entry?.pending === pending) entry.pending = null;
  });
  if (entry) entry.pending = pending;
  return pending;
}

export async function warmDashboardOverview(user) {
  if (!user?.id || user.email_verified !== true) return;
  if (!readDashboardOverview(user)) await requestDashboardOverview(user);
}
