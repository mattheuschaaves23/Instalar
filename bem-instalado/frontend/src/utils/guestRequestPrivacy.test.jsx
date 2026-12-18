// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { clearPublishedClientRequest, readPublishedClientRequest, remembersPublishedRequest,
  writePublishedClientRequest, CLIENT_PUBLISHED_REQUEST_KEY as key, CLIENT_REQUEST_SESSION_KEY as draft } from './clientRequest';

const guest = { id: 14, client_access_token: 'a'.repeat(48) };
afterEach(() => { clearPublishedClientRequest(); vi.useRealTimers(); });

it('não recupera acesso legado sem permissão e guarda novos pedidos apenas na aba', () => {
  localStorage.setItem(key, JSON.stringify(guest));
  expect(readPublishedClientRequest()).toBeNull();
  expect(writePublishedClientRequest(guest)).toBe(true);
  expect(readPublishedClientRequest()).toMatchObject(guest);
  expect(localStorage.getItem(key)).toBeNull();
  sessionStorage.clear();
  expect(readPublishedClientRequest()).toBeNull();
});

it('não mantém a permissão para outro pedido nem ao esquecer o aparelho', () => {
  writePublishedClientRequest(guest, true);
  sessionStorage.clear();
  expect(readPublishedClientRequest()).toMatchObject(guest);
  expect(remembersPublishedRequest(guest)).toBe(true);
  writePublishedClientRequest({ ...guest, id: 15 });
  expect(localStorage.getItem(key)).toBeNull();
  sessionStorage.setItem(draft, 'teste');
  clearPublishedClientRequest();
  expect(sessionStorage.getItem(draft)).toBeNull();
  expect(readPublishedClientRequest()).toBeNull();
});

it('não renova os 45 dias ao atualizar o status e respeita a retirada da permissão', () => {
  vi.useFakeTimers();
  const now = Date.now();
  writePublishedClientRequest(guest, true);
  vi.setSystemTime(now + 30 * 86400000);
  writePublishedClientRequest({ ...guest, status: 'selected' });
  vi.setSystemTime(now + 45 * 86400000);
  expect(readPublishedClientRequest()).toBeNull();
  writePublishedClientRequest(guest, true);
  writePublishedClientRequest(guest, false);
  expect(localStorage.getItem(key)).toBeNull();
  expect(readPublishedClientRequest()).toMatchObject(guest);
});
