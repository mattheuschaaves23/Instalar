import { Capacitor } from '@capacitor/core';
import api from './api';

let activeRegistration;

function platformName() {
  const platform = Capacitor.getPlatform();
  return platform === 'ios' ? 'ios' : platform === 'android' ? 'android' : '';
}

export async function registerNativePushNotifications() {
  if (activeRegistration || !Capacitor.isNativePlatform()
    || !Capacitor.isPluginAvailable('PushNotifications')) return;
  const platform = platformName();
  if (!platform) return;
  const registration = { handles: [] };
  activeRegistration = registration;
  const isActive = () => activeRegistration === registration;
  const keepListener = async (listener) => {
    const handle = await listener;
    if (isActive()) registration.handles.push(handle);
    else await handle.remove();
  };

  try {
    const { data } = await api.get('/notifications/devices/capabilities', { handleSessionError: true, timeout: 5000 });
    if (!isActive()) return;
    if (!data?.native_push_configured) return resetNativePushRegistration();
    const { PushNotifications } = await import('@capacitor/push-notifications');
    if (!isActive()) return;
    let permission = await PushNotifications.checkPermissions();
    if (!isActive()) return;
    if (permission.receive === 'prompt') {
      permission = await PushNotifications.requestPermissions();
    }
    if (!isActive()) return;
    if (permission.receive !== 'granted') return resetNativePushRegistration();

    await keepListener(PushNotifications.addListener('registration', (token) => {
      if (!isActive() || !token?.value) return;
      registration.deviceWrite = api.post('/notifications/devices', { platform, token: token.value }, {
        handleSessionError: true,
        timeout: 4000,
      }).then(({ data: result }) => {
        registration.deviceId = result?.device?.id;
      }).catch(() => {
        if (isActive()) resetNativePushRegistration();
      });
    }));
    if (!isActive()) return;
    await keepListener(PushNotifications.addListener('registrationError', () => {
      if (isActive()) resetNativePushRegistration();
    }));
    if (isActive()) {
      registration.androidPlugin = platform === 'android' ? PushNotifications : null;
      await PushNotifications.register();
    }
  } catch (_error) {
    if (isActive()) resetNativePushRegistration();
  }
}

export function resetNativePushRegistration() {
  const previous = activeRegistration;
  activeRegistration = undefined;
  previous?.handles.forEach((handle) => { void handle.remove().catch(() => null); });
}

export async function unregisterNativePushNotifications() {
  const previous = activeRegistration;
  resetNativePushRegistration();
  if (!previous) return;
  const plugin = previous.androidPlugin;
  const removeFromDevice = plugin
    ? Promise.allSettled([plugin.unregister(), plugin.removeAllDeliveredNotifications()])
    : Promise.resolve();
  await previous.deviceWrite;
  await Promise.allSettled([
    removeFromDevice,
    previous.deviceId ? api.delete(`/notifications/devices/${previous.deviceId}`, {
      handleSessionError: true,
      timeout: 2500,
    }) : Promise.resolve(),
  ]);
}
