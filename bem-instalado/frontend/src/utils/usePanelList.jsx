import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import api from '../services/api';
import { isPanelAccessError, loadPanelList, panelListScope, readPanelList } from './panelListCache';

const emptyList = [];

export function usePanelList(path, errorMessage) {
  const scope = panelListScope(useAuth()?.user);
  const key = `${path}|${scope ?? ''}`;
  const requestId = useRef(0);
  const [state, setState] = useState(null);
  const snapshot = state?.key === key ? state : { key, data: readPanelList(path, scope), loading: true };

  const load = useCallback(async (force) => {
    const id = ++requestId.current;
    const useCached = (prior) => prior?.key === key ? prior.data : readPanelList(path, scope);
    setState((prior) => ({ key, data: useCached(prior), loading: true }));
    try {
      const data = await loadPanelList(path, scope, () => path === '/budgets'
        ? api.get(path, { params: { include_drafts: true } })
        : api.get(path), force);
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
  }, [errorMessage, key, path, scope]);

  useEffect(() => {
    void load(false);
    return () => { requestId.current += 1; };
  }, [load]);

  const refresh = useCallback(() => load(true), [load]);
  const setData = useCallback((update) => setState((prior) => (
    prior?.key === key ? { ...prior, data: update(prior.data ?? emptyList) } : prior
  )), [key]);

  return {
    data: snapshot.data ?? emptyList,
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
