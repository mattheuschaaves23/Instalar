// Push nativo no iPhone: o backend envia pelo Firebase, que não aceita o token APNs cru que
// o plugin entrega no iOS, e o app iOS ainda não tem o direito aps-environment nem o SDK do
// Firebase Messaging. Sem a trava, o iPhone pedia permissão de notificação para um aviso que
// nunca chega. O Android continua como estava.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ platform: 'android' }));
const push = vi.hoisted(() => ({
  checkPermissions: vi.fn(),
  requestPermissions: vi.fn(),
  addListener: vi.fn(),
  register: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    getPlatform: () => native.platform,
    isNativePlatform: () => native.platform !== 'web',
    isPluginAvailable: () => true,
  },
}));
vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: push }));
vi.mock('./api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

import api from './api';
import { registerNativePushNotifications, resetNativePushRegistration } from './pushNotifications';

function backendPush(configured) {
  api.get.mockResolvedValue({ data: { push_configured: configured, web_push_configured: false } });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetNativePushRegistration();
  native.platform = 'android';
  push.checkPermissions.mockResolvedValue({ receive: 'prompt' });
  push.requestPermissions.mockResolvedValue({ receive: 'granted' });
  push.addListener.mockResolvedValue({ remove: vi.fn(async () => undefined) });
  push.register.mockResolvedValue(undefined);
  api.post.mockResolvedValue({ data: {} });
});

afterEach(() => {
  resetNativePushRegistration();
  vi.unstubAllEnvs();
});

describe('push nativo por plataforma', () => {
  it('iPhone não pede permissão de notificação enquanto o build não ligar REACT_APP_IOS_PUSH', async () => {
    native.platform = 'ios';
    backendPush(true);
    await registerNativePushNotifications();
    expect(push.requestPermissions).not.toHaveBeenCalled();
    expect(push.register).not.toHaveBeenCalled();
  });

  it('iPhone com REACT_APP_IOS_PUSH=true segue o mesmo fluxo do Android', async () => {
    native.platform = 'ios';
    vi.stubEnv('REACT_APP_IOS_PUSH', 'true');
    backendPush(true);
    await registerNativePushNotifications();
    expect(push.requestPermissions).toHaveBeenCalledTimes(1);
    expect(push.register).toHaveBeenCalledTimes(1);
  });

  it('Android com push configurado no backend continua pedindo permissão e enviando o token', async () => {
    backendPush(true);
    await registerNativePushNotifications();
    expect(push.requestPermissions).toHaveBeenCalledTimes(1);
    expect(push.register).toHaveBeenCalledTimes(1);
    const onRegistration = push.addListener.mock.calls.find(([event]) => event === 'registration')[1];
    await onRegistration({ value: 'token-de-teste' });
    expect(api.post).toHaveBeenCalledWith(
      '/notifications/devices',
      { platform: 'android', token: 'token-de-teste' },
      { handleSessionError: true },
    );
  });

  it('sem push configurado no backend nenhuma plataforma pede permissão', async () => {
    backendPush(false);
    await registerNativePushNotifications();
    native.platform = 'ios';
    resetNativePushRegistration();
    await registerNativePushNotifications();
    expect(push.requestPermissions).not.toHaveBeenCalled();
  });
});
