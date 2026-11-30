import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import api from './api';
import { PushNotifications } from '@capacitor/push-notifications';
import { registerNativePushNotifications, resetNativePushRegistration, unregisterNativePushNotifications } from './pushNotifications';

vi.mock('./api', () => ({
  default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: () => true },
}));
vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    addListener: vi.fn(), checkPermissions: vi.fn(), requestPermissions: vi.fn(),
    register: vi.fn(), unregister: vi.fn(), removeAllDeliveredNotifications: vi.fn(),
  },
}));

let listeners;
const remove = vi.fn(async () => {});

beforeEach(() => {
  vi.resetAllMocks();
  listeners = {};
  api.get.mockResolvedValue({ data: { native_push_configured: true } });
  api.post.mockResolvedValue({ data: { device: { id: 42 } } });
  api.delete.mockResolvedValue({});
  PushNotifications.addListener.mockImplementation(async (event, callback) => {
    listeners[event] = callback;
    return { remove };
  });
  PushNotifications.checkPermissions.mockResolvedValue({ receive: 'granted' });
});

afterEach(resetNativePushRegistration);

it('não solicita permissão se apenas o canal web estiver configurado; permite tentar de novo depois', async () => {
  api.get.mockResolvedValueOnce({ data: { push_configured: true, native_push_configured: false } });
  await registerNativePushNotifications();
  expect(PushNotifications.checkPermissions).not.toHaveBeenCalled();
  await registerNativePushNotifications();
  expect(PushNotifications.register).toHaveBeenCalledOnce();
});

it('pede a permissão do Android antes de registrar e desativa o dispositivo ao sair', async () => {
  PushNotifications.checkPermissions.mockResolvedValue({ receive: 'prompt' });
  PushNotifications.requestPermissions.mockResolvedValue({ receive: 'granted' });
  await registerNativePushNotifications();
  expect(PushNotifications.requestPermissions).toHaveBeenCalledOnce();
  expect(PushNotifications.register).toHaveBeenCalledOnce();
  listeners.registration({ value: 'token-de-teste-firebase' });
  await unregisterNativePushNotifications();
  expect(api.post).toHaveBeenCalledWith('/notifications/devices', {
    platform: 'android', token: 'token-de-teste-firebase',
  }, expect.objectContaining({ handleSessionError: true }));
  expect(api.delete).toHaveBeenCalledWith('/notifications/devices/42', expect.any(Object));
  expect(PushNotifications.unregister).toHaveBeenCalledOnce();
  expect(PushNotifications.removeAllDeliveredNotifications).toHaveBeenCalledOnce();
  listeners.registration({ value: 'token-antigo-depois-do-logout' });
  expect(api.post).toHaveBeenCalledOnce();
});

it('respeita a permissão negada e aceita nova verificação ao voltar ao app', async () => {
  PushNotifications.checkPermissions.mockResolvedValueOnce({ receive: 'denied' });
  await registerNativePushNotifications();
  expect(PushNotifications.register).not.toHaveBeenCalled();
  await registerNativePushNotifications();
  expect(PushNotifications.register).toHaveBeenCalledOnce();
});
