import { beforeEach, expect, it, vi } from 'vitest';
import api from './api';
import { loginRequest } from './auth';
import { refreshCsrfToken } from './csrf';
import { getNativeStorePlatform } from '../utils/nativePlatform';

vi.mock('./api', () => ({ default: { post: vi.fn() } }));
vi.mock('./csrf', () => ({ refreshCsrfToken: vi.fn() }));
vi.mock('../utils/nativePlatform', () => ({ getNativeStorePlatform: vi.fn(() => 'web') }));

const input = { email: 'instalador@example.test', password: 'senha-ficticia', account_type: 'installer' };
const session = { user: { id: 1, account_type: 'installer' } };
const expiredProtection = { response: { status: 403, data: { code: 'CSRF_INVALID' } } };

beforeEach(() => {
  vi.resetAllMocks();
  getNativeStorePlatform.mockReturnValue('web');
});

it('renova a proteção e reenviar uma única vez quando o servidor recusa a proteção anterior', async () => {
  api.post.mockRejectedValueOnce(expiredProtection).mockResolvedValueOnce({ data: session });
  refreshCsrfToken.mockResolvedValue('csrf-de-teste');
  await expect(loginRequest(input)).resolves.toEqual(session);
  expect(refreshCsrfToken).toHaveBeenCalledOnce();
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(api.post.mock.calls[1]).toEqual(api.post.mock.calls[0]);
});

it('não insiste se a proteção não renovar, ou se a senha foi recusada', async () => {
  api.post.mockRejectedValueOnce(expiredProtection);
  refreshCsrfToken.mockResolvedValue(null);
  await expect(loginRequest(input)).rejects.toBe(expiredProtection);
  expect(api.post).toHaveBeenCalledOnce();
  expect(refreshCsrfToken).toHaveBeenCalledOnce();
  const invalidPassword = { response: { status: 401, data: { error: 'Credenciais inválidas.' } } };
  api.post.mockRejectedValueOnce(invalidPassword);
  await expect(loginRequest(input)).rejects.toBe(invalidPassword);
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(refreshCsrfToken).toHaveBeenCalledOnce();
});

it('não trata uma página HTML do provedor de hospedagem como sessão criada', async () => {
  api.post.mockResolvedValue({ data: '<html><title>Entrar</title></html>' });
  await expect(loginRequest(input)).rejects.toMatchObject({ code: 'AUTH_UNEXPECTED_RESPONSE' });
  expect(refreshCsrfToken).not.toHaveBeenCalled();
});
