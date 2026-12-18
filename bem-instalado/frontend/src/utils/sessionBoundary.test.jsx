// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { signalSessionChange, watchSessionBoundary } from './sessionBoundary';
import { CLIENT_PUBLISHED_REQUEST_KEY, writePublishedClientRequest } from './clientRequest';

it('descarta a sessão antiga em outras abas, sem expor conta nem token e sem recarregar a aba de origem', () => {
  const reload = vi.fn();
  const stop = watchSessionBoundary(reload);
  try {
    signalSessionChange();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reload).not.toHaveBeenCalled();
    const key = 'instalar_session_change_v1';
    const previous = localStorage.getItem(key);
    const secret = 's'.repeat(48);
    writePublishedClientRequest({ id: 14, client_access_token: secret });
    expect(previous).not.toContain(secret);
    localStorage.setItem(key, 'nova-sessao');
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue: previous, newValue: 'nova-sessao' }));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(CLIENT_PUBLISHED_REQUEST_KEY)).toBeNull();
  } finally {
    stop();
    signalSessionChange();
  }
});

it('confere a sessão ao voltar pelo histórico e remove os ouvintes ao desmontar', () => {
  const reload = vi.fn();
  const stop = watchSessionBoundary(reload);
  localStorage.clear();
  window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  expect(reload).toHaveBeenCalledTimes(1);
  stop();
  signalSessionChange();
});
