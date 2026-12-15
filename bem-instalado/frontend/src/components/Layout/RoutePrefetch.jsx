import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { useAuth } from '../../contexts/AuthContext';
import { canPrefetch, getInternalLinkPath, getRouteModules, preloadRoute } from '../../utils/routeModules';
import { warmDashboardOverview } from '../Dashboard/dashboardOverviewResource';
import { panelListScope } from '../../utils/panelListCache';
import { canWarmInBackground, duringIdle } from '../../utils/prefetchScheduling';
import PanelDataPrefetch from './PanelDataPrefetch';

const PANEL_SHORTCUTS = ['/dashboard', '/budgets', '/agenda', '/clients', '/opportunities', '/products',
  '/notifications', '/reviews', '/pdf-profissional', '/profile', '/settings', '/support', '/download-app'];

export default function RoutePrefetch() {
  const { pathname } = useLocation();
  const { user, loading } = useAuth();
  const warmed = useRef(new Set());
  const inPanel = getRouteModules(pathname).includes('Layout');
  const installer = !loading && user?.id != null && user?.account_type === 'installer';
  const scope = inPanel && installer && user.email_verified === true ? panelListScope(user) : null;

  useEffect(() => {
    if (!canPrefetch(navigator.connection)) return undefined;
    const warmOverview = (path) => {
      if (path === '/dashboard' && installer && user.email_verified === true && navigator.onLine !== false) {
        void warmDashboardOverview(user).catch(() => null);
      }
    };
    // Start shell and page imports together on a direct panel visit, avoiding
    // the sequential shell -> page download. Auth guards still check access.
    void preloadRoute(pathname).catch(() => null);
    if (inPanel) warmOverview(pathname);

    const onIntent = (event) => {
      const anchor = event.target?.closest?.('a[href]');
      if (!anchor || anchor.hasAttribute('download') || anchor.target === '_blank') return;
      const path = getInternalLinkPath(anchor.getAttribute('href'), window.location.origin);
      if (!path || path === pathname) return;
      void preloadRoute(path).catch(() => null);
      if (inPanel) warmOverview(path);
    };
    const events = ['pointerover', 'focusin', 'touchstart'];
    events.forEach((name) => document.addEventListener(name, onIntent, { passive: true }));

    let cancelled = false;
    let cancelIdle;
    if (inPanel && installer && canWarmInBackground()) {
      const nextPaths = PANEL_SHORTCUTS.filter((path) => path !== pathname && !warmed.current.has(path));
      const warmNext = () => {
        if (cancelled || !nextPaths.length || !canWarmInBackground()) return;
        cancelIdle = duringIdle(() => {
          if (cancelled || !canWarmInBackground()) return;
          const nextPath = nextPaths.shift();
          warmOverview(nextPath);
          void preloadRoute(nextPath)
            .then(() => { warmed.current.add(nextPath); })
            .catch(() => null)
            .finally(warmNext);
        });
      };
      warmNext();
    }

    return () => {
      cancelled = true;
      cancelIdle?.();
      events.forEach((name) => document.removeEventListener(name, onIntent));
    };
  }, [pathname, user, inPanel, installer]);

  return <PanelDataPrefetch scope={scope} />;
}
