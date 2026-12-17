import { afterEach, expect, it, vi } from 'vitest';
import { getAuthSessionVersion, clearAuthToken } from './safeStorage';
import { invalidatePanelListsForWrite, loadPanelList, loadPanelResource, panelListScope, readPanelList } from './panelListCache';

const scopeOf = (id) => panelListScope({ id });
const list = (id, data = []) => ({ data, headers: { 'x-panel-owner': String(id) } });
const write = (url, method = 'put') => ({ url, method, authSessionVersion: getAuthSessionVersion() });
const deferred = () => {
  let resolve;
  const promise = new Promise((finish) => { resolve = finish; });
  return { promise, resolve };
};

afterEach(() => vi.restoreAllMocks());

it('atualiza o total em Meus interesses logo depois de salvar a prévia', async () => {
  const scope = scopeOf(8210);
  await loadPanelList('/budgets', scope, () => list(8210, [{ id: 1 }]));
  await loadPanelResource('/opportunities', scope, () => list(8210, { opportunities: [{ id: 42 }] }), { variant: 'interested' });
  expect(readPanelList('/opportunities', scope, 'interested')).toBeTruthy();
  invalidatePanelListsForWrite(write('/budgets/opportunity/42'));
  expect(readPanelList('/opportunities', scope, 'interested')).toBeNull();
  expect(readPanelList('/budgets', scope)).toEqual([{ id: 1 }]);
});

it('reaproveita até uma lista vazia e compartilha uma única consulta simultânea', async () => {
  const scope = scopeOf(8201);
  const wait = deferred();
  const read = vi.fn(() => wait.promise);
  const first = loadPanelList('/clients', scope, read);
  const second = loadPanelList('/clients', scope, read);
  wait.resolve(list(8201));
  expect(await Promise.all([first, second])).toEqual([[], []]);
  expect(await loadPanelList('/clients', scope, read)).toEqual([]);
  expect(read).toHaveBeenCalledTimes(1);
});

it('mantém dados recentes enquanto uma atualização falha, mas descarta dados velhos', async () => {
  const scope = scopeOf(8202);
  const rows = [{ id: 1 }];
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  const read = vi.fn().mockResolvedValueOnce(list(8202, rows)).mockRejectedValueOnce(new Error('offline'));
  await loadPanelList('/products', scope, read);
  clock.mockReturnValue(now + 60_000);
  expect(readPanelList('/products', scope)).toBe(rows);
  await expect(loadPanelList('/products', scope, read)).rejects.toThrow('offline');
  expect(readPanelList('/products', scope)).toBe(rows);
  clock.mockReturnValue(now + 300_000);
  expect(readPanelList('/products', scope)).toBeNull();
});

it('atualiza sob demanda mesmo quando os dados são recentes', async () => {
  const scope = scopeOf(8203);
  const read = vi.fn().mockResolvedValueOnce(list(8203)).mockResolvedValueOnce(list(8203, [{ id: 3 }]));
  await loadPanelList('/clients', scope, read);
  expect(await loadPanelList('/clients', scope, read, true)).toEqual([{ id: 3 }]);
  expect(read).toHaveBeenCalledTimes(2);
});

it('a tela que abre enquanto aquece compartilha o mesmo pedido ao servidor', async () => {
  const scope = scopeOf(8210);
  const wait = deferred();
  const background = vi.fn(() => wait.promise);
  const foreground = vi.fn();
  const prefetch = loadPanelResource('/clients', scope, background, { background: true });
  const opening = loadPanelList('/clients', scope, foreground);
  wait.resolve(list(8210, [{ id: 91 }]));
  expect(await prefetch).toEqual([{ id: 91 }]);
  expect(await opening).toEqual([{ id: 91 }]);
  expect(background).toHaveBeenCalledOnce();
  expect(foreground).not.toHaveBeenCalled();
});

it('usa a consulta normal da tela quando a antecipada falha', async () => {
  const scope = scopeOf(8211);
  const wait = deferred();
  const foreground = vi.fn(async () => list(8211, [{ id: 92 }]));
  const prefetch = loadPanelResource('/clients', scope, () => wait.promise, { background: true });
  const opening = loadPanelList('/clients', scope, foreground);
  const rejected = expect(prefetch).rejects.toThrow('Tempo de carregamento');
  wait.resolve(Promise.reject(new Error('Tempo de carregamento')));
  await rejected;
  expect(await opening).toEqual([{ id: 92 }]);
  expect(foreground).toHaveBeenCalledOnce();
});

it('invalida clientes, orçamentos e agenda após uma alteração de cliente, mas preserva produtos', async () => {
  const scope = scopeOf(8204);
  for (const path of ['/clients', '/budgets', '/schedules', '/products']) {
    await loadPanelList(path, scope, () => list(8204, [{ id: 4 }]));
  }
  invalidatePanelListsForWrite(write('/clients/4', 'get'));
  expect(readPanelList('/clients', scope)).toEqual([{ id: 4 }]);
  invalidatePanelListsForWrite(write('/clients/4', 'delete'));
  for (const path of ['/clients', '/budgets', '/schedules']) expect(readPanelList(path, scope)).toBeNull();
  expect(readPanelList('/products', scope)).toEqual([{ id: 4 }]);
});

it('não aplica uma consulta antiga que terminou depois de uma alteração', async () => {
  const scope = scopeOf(8205);
  const stale = deferred();
  const read = vi.fn().mockReturnValueOnce(stale.promise).mockResolvedValueOnce(list(8205, [{ id: 6, status: 'approved' }]));
  const reading = loadPanelList('/budgets', scope, read);
  invalidatePanelListsForWrite(write('/budgets/6/approve'));
  stale.resolve(list(8205, [{ id: 6, status: 'pending' }]));
  expect(await reading).toEqual([{ id: 6, status: 'approved' }]);
  expect(read).toHaveBeenCalledTimes(2);
});

it('não guarda resposta sem dono confirmado e descarta resposta de outra conta ou sessão', async () => {
  const scope = scopeOf(8206);
  expect(await loadPanelList('/clients', scope, () => ({ data: [] }))).toEqual([]);
  expect(readPanelList('/clients', scope)).toBeNull();
  await expect(loadPanelList('/clients', scope, () => list(9999, [{ id: 1 }]))).rejects.toMatchObject({ code: 'PANEL_LIST_SESSION_CHANGED' });
  expect(readPanelList('/clients', scope)).toBeNull();
  const wait = deferred();
  const old = loadPanelList('/clients', scope, () => wait.promise);
  await clearAuthToken();
  wait.resolve(list(8206, [{ id: 1 }]));
  await expect(old).rejects.toMatchObject({ code: 'PANEL_LIST_SESSION_CHANGED' });
  expect(readPanelList('/clients', scope)).toBeNull();
});

it('descarta o cache quando o servidor nega o acesso', async () => {
  const scope = scopeOf(8207);
  await loadPanelList('/schedules', scope, () => list(8207, [{ id: 7 }]));
  const forbidden = { response: { status: 403 } };
  await expect(loadPanelList('/schedules', scope, () => Promise.reject(forbidden), true)).rejects.toBe(forbidden);
  expect(readPanelList('/schedules', scope)).toBeNull();
});

it('separa os filtros consultados e os invalida após uma alteração na mesma seção', async () => {
  const scope = scopeOf(8208);
  const kitchen = { opportunities: [{ id: 1 }] };
  const bedroom = { opportunities: [{ id: 2 }] };
  await loadPanelResource('/opportunities', scope, () => list(8208, kitchen), { variant: 'cozinha' });
  await loadPanelResource('/opportunities', scope, () => list(8208, bedroom), { variant: 'quarto' });
  expect(readPanelList('/opportunities', scope, 'cozinha')).toEqual(kitchen);
  expect(readPanelList('/opportunities', scope, 'quarto')).toEqual(bedroom);
  invalidatePanelListsForWrite(write('/opportunities/2/interest', 'post'));
  expect(readPanelList('/opportunities', scope, 'cozinha')).toBeNull();
  expect(readPanelList('/opportunities', scope, 'quarto')).toBeNull();
});

it('limita a memória de listas filtradas para não crescer a cada busca', async () => {
  const scope = scopeOf(8209);
  for (let i = 0; i < 40; i += 1) {
    await loadPanelResource('/opportunities', scope, () => list(8209, { id: i }), { variant: String(i) });
  }
  expect(readPanelList('/opportunities', scope, '0')).toBeNull();
  expect(readPanelList('/opportunities', scope, '39')).toEqual({ id: 39 });
});
