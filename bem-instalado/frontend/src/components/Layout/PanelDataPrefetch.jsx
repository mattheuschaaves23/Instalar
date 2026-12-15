import { useEffect, useRef } from 'react';
import { useSubscription } from '../../contexts/SubscriptionContext';
import { defaultPanelReads, loadPanelRead } from '../../utils/panelReads';
import { canWarmInBackground, duringIdle } from '../../utils/prefetchScheduling';
import { hidesPlans } from '../../utils/storePlanCopy';

const WARMUP_DELAY_MS = 600;
const PARALLEL_READS = 2;

export default function PanelDataPrefetch({ scope }) {
  const { subscription, planAccess, isPro } = useSubscription();
  const allowed = Boolean(scope && subscription && planAccess?.can_use_app !== false);
  const includePdf = !hidesPlans() || isPro;
  const warmed = useRef(null);

  useEffect(() => {
    if (!allowed) return undefined;
    if (warmed.current?.scope !== scope) warmed.current = { scope, started: new Set() };
    const { started } = warmed.current;
    const queue = defaultPanelReads(scope, includePdf).filter(({ path }) => !started.has(path));
    if (!queue.length) return undefined;
    const connection = navigator.connection;
    let cancelled = false;
    let ready = false;
    let running = 0;
    let cancelIdle;

    function drain() {
      if (!ready || cancelled || cancelIdle || !queue.length || running >= PARALLEL_READS || !canWarmInBackground()) return;
      cancelIdle = duringIdle(() => {
        cancelIdle = undefined;
        if (cancelled || !canWarmInBackground()) return;
        while (queue.length && running < PARALLEL_READS) {
          const { path, ...options } = queue.shift();
          started.add(path);
          running += 1;
          void loadPanelRead(path, scope, { ...options, background: true })
            .catch(() => null)
            .finally(() => { running -= 1; drain(); });
        }
      });
    }

    const timer = window.setTimeout(() => { ready = true; drain(); }, WARMUP_DELAY_MS);
    document.addEventListener('visibilitychange', drain);
    window.addEventListener('online', drain);
    connection?.addEventListener?.('change', drain);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      cancelIdle?.();
      document.removeEventListener('visibilitychange', drain);
      window.removeEventListener('online', drain);
      connection?.removeEventListener?.('change', drain);
    };
  }, [allowed, includePdf, scope]);

  return null;
}
