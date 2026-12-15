import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { isPanelAccessError, normalizePanelList, panelListScope, readPanelList } from './panelListCache';
import { loadPanelRead } from './panelReads';

const emptyList = [];
export function usePanelList(path, errorMessage, options) {
  const resource = usePanelResource(path, errorMessage, { ...options, normalize: normalizePanelList });
  return { ...resource, data: resource.data ?? emptyList };
}

export function usePanelResource(path, errorMessage, { enabled = true, normalize, freshMs } = {}) {
  const scope = panelListScope(useAuth()?.user);
  const key = `${path}|${scope ?? ''}`;
  const requestId = useRef(0);
  const [state, setState] = useState(null);
  const snapshot = state?.key === key ? state : { key, data: readPanelList(path, scope), loading: true };

  const load = useCallback(async (force) => {
    if (!enabled) return;
    const id = ++requestId.current;
    const useCached = (prior) => prior?.key === key ? prior.data : readPanelList(path, scope);
    setState((prior) => ({ key, data: useCached(prior), loading: true }));
    try {
      const data = await loadPanelRead(path, scope, { force, normalize, freshMs });
      if (requestId.current === id) setState({ key, data, loading: false });
    } catch (error) {
      if (requestId.current !== id) return;
      setState((prior) => ({
        key,
        data: isPanelAccessError(error) ? null : useCached(prior),
        loading: false,
        error: error?.response?.data?.error || errorMessage,
      }));
    }
  }, [enabled, errorMessage, freshMs, key, normalize, path, scope]);

  useEffect(() => {
    void load(false);
    return () => { requestId.current += 1; };
  }, [load]);

  const refresh = useCallback(() => load(true), [load]);
  const setData = useCallback((update) => setState((prior) => (
    prior?.key === key ? { ...prior, data: update(prior.data ?? emptyList) } : prior
  )), [key]);

  return {
    key,
    data: enabled ? snapshot.data : null,
    loaded: snapshot.data != null,
    loading: snapshot.data == null && snapshot.loading,
    error: snapshot.data == null ? snapshot.error : '',
    refreshError: snapshot.data != null ? snapshot.error : '',
    refresh,
    setData,
  };
}

export function PanelListNotice({ error, onRetry }) {
  if (!error) return null;
  return (
    <p role="status">
      Não foi possível atualizar. Mostrando os últimos dados.{' '}
      <button className="ghost-button" onClick={onRetry} type="button">Tentar atualizar</button>
    </p>
  );
}
