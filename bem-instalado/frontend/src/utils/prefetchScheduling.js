import { canPrefetch } from './routeModules';

export function duringIdle(callback) {
  if (typeof window.requestIdleCallback === 'function' && typeof window.cancelIdleCallback === 'function') {
    const id = window.requestIdleCallback(callback, { timeout: 1800 });
    return () => window.cancelIdleCallback(id);
  }
  const timer = window.setTimeout(callback, 350);
  return () => window.clearTimeout(timer);
}

export function canWarmInBackground() {
  const connection = navigator.connection;
  return !document.hidden && navigator.onLine !== false && canPrefetch(connection)
    && (!connection?.effectiveType || connection.effectiveType === '4g');
}
