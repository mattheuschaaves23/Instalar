import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const origin = 'https://instalarpro.com.br';
const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

function worker() {
  const handlers = {};
  const saved = new Map();
  const href = (request) => new URL(request.url || request, origin).href;
  const cache = {
    match: vi.fn(async (request) => saved.get(href(request))?.clone()),
    put: vi.fn(async (request, response) => { saved.set(href(request), response.clone()); }),
    keys: vi.fn(async () => [...saved.keys()].map((url) => ({ url }))),
    delete: vi.fn(async (request) => saved.delete(href(request))),
  };
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => ['instalarpro-papelperto-v6', 'instalarpro-papelperto-v7', 'other-site-cache']),
    delete: vi.fn(async () => true),
    match: cache.match,
  };
  const self = {
    location: { origin },
    clients: { claim: vi.fn(async () => {}) },
    addEventListener(name, handler) { handlers[name] = handler; },
  };
  const network = vi.fn(async () => new Response('build-js'));
  runInNewContext(source, { self, caches, fetch: network, URL, Response });
  function request(path, { mode = 'cors', method = 'GET', destination = 'script', headers = new Headers() } = {}) {
    const jobs = [];
    let response;
    handlers.fetch({
      request: { url: href(path), mode, method, destination, headers },
      respondWith(value) { response = value; },
      waitUntil(value) { jobs.push(value); },
    });
    return { response, finished: Promise.all(jobs) };
  }
  return { self, request, network, caches, cache, handlers };
}

it('serve arquivos versionados de qualquer página sem baixar o mesmo arquivo de novo', async () => {
  const { request, network } = worker();
  const first = request('/assets/Notifications-A1b2C3d4.js');
  expect(await (await first.response).text()).toBe('build-js');
  await first.finished;
  const second = request('/assets/Notifications-A1b2C3d4.js');
  expect(await (await second.response).text()).toBe('build-js');
  await second.finished;
  expect(network).toHaveBeenCalledTimes(1);
});

it('não intercepta API, requisições mutáveis nem lookups personalizados', () => {
  const { request, network, cache } = worker();
  for (const [path, options] of [
    ['/api/users/profile', {}],
    ['/api/subscriptions', {}],
    ['/assets/page-Ab12Cd34.js', { method: 'POST' }],
    ['/assets/page-Ab12Cd34.js?token=local', {}],
    ['/uploads/photo.jpg', { destination: 'image' }],
  ]) expect(request(path, options).response).toBeUndefined();
  expect(network).not.toHaveBeenCalled();
  expect(cache.put).not.toHaveBeenCalled();
});

it('não grava respostas privadas ou redirecionamentos no cache dos arquivos', async () => {
  const { request, network, cache } = worker();
  network.mockResolvedValueOnce(new Response('private data', { headers: { 'Cache-Control': 'private, no-store' } }));
  const asset = request('/assets/Preview-Ab12Cd34.js');
  await asset.response;
  await asset.finished;
  expect(cache.put).not.toHaveBeenCalled();
  const callback = request('/auth/social/callback?code=local', { mode: 'navigate' });
  await callback.response;
  await callback.finished;
  expect(cache.put).not.toHaveBeenCalled();
});

it('limpa somente versões antigas do cache deste site', async () => {
  const { handlers, caches, self } = worker();
  let activation;
  handlers.activate({ waitUntil(value) { activation = value; } });
  await activation;
  expect(caches.delete.mock.calls).toEqual([['instalarpro-papelperto-v6']]);
  expect(self.clients.claim).toHaveBeenCalledOnce();
});
