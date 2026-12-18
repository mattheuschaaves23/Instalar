import { safeLocalStorage, safeSessionStorage } from './safeStorage';
import { CLIENT_PUBLISHED_REQUEST_KEY, clearStoredClientRequest } from './clientRequest';

// A change marker only. No user identifier, credentials or request data.
const key = 'instalar_session_change_v1';
let current = safeLocalStorage.getItem(key);

export function signalSessionChange() {
  const next = globalThis.crypto?.randomUUID?.() || String(Date.now());
  if (safeLocalStorage.setItem(key, next)) current = next;
}

export function watchSessionBoundary(reload = () => window.location.reload()) {
  let reloading = false;
  const reset = () => {
    if (reloading) return;
    reloading = true;
    safeSessionStorage.removeItem(CLIENT_PUBLISHED_REQUEST_KEY);
    clearStoredClientRequest();
    // Destroy the old in-memory panel cache and abort its outstanding requests.
    reload();
  };
  const check = () => {
    if (safeLocalStorage.getItem(key) !== current) reset();
  };
  const onStorage = event => {
    if (event.key === key || event.key === null) check();
    if (event.key === CLIENT_PUBLISHED_REQUEST_KEY && event.oldValue && !event.newValue &&
        safeSessionStorage.getItem(CLIENT_PUBLISHED_REQUEST_KEY)) reset();
  };
  const onShow = event => {
    if (event.persisted) check();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener('pageshow', onShow);
  document.addEventListener('visibilitychange', check);
  check();
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('pageshow', onShow);
    document.removeEventListener('visibilitychange', check);
  };
}
