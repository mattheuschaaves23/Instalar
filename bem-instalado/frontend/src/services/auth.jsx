import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import api from './api';
import { refreshCsrfToken } from './csrf';
import { getNativeStorePlatform } from '../utils/nativePlatform';
import { hydrateAuthToken } from '../utils/safeStorage';

const IS_INSTALLER_APP = process.env.REACT_APP_INSTALLER_APP === 'true';

export async function loginRequest(payload) {
  const platform = getNativeStorePlatform();
  const submit = () => api.post('/auth/login', { ...payload, platform }, { timeout: 45000 });
  let response;
  try {
    response = await submit();
  } catch (error) {
    const sessionProtectionRejected = platform === 'web' &&
      error.response?.status === 403 && error.response?.data?.code === 'CSRF_INVALID';
    // O servidor recusou antes de validar as credenciais. Renova os tokens e repete uma vez.
    if (!sessionProtectionRejected || !await refreshCsrfToken()) throw error;
    response = await submit();
  }
  if (!response.data?.user || typeof response.data.user !== 'object' || Array.isArray(response.data.user)) {
    throw Object.assign(new Error('Resposta inesperada do serviço de login.'), { code: 'AUTH_UNEXPECTED_RESPONSE' });
  }
  return response.data;
}

export async function forgotPasswordRequest(payload) {
  const response = await api.post('/auth/forgot-password', payload);
  return response.data;
}

export async function resetPasswordRequest(payload) {
  const response = await api.post('/auth/reset-password', payload);
  return response.data;
}

export async function verifyEmailRequest(token) {
  if (getNativeStorePlatform() === 'web') {
    await refreshCsrfToken();
  } else {
    await hydrateAuthToken();
  }
  const response = await api.post('/auth/verify-email', { token });
  return response.data;
}

export async function resendEmailVerificationRequest() {
  const response = await api.post('/auth/resend-verification');
  return response.data;
}

export async function logoutRequest() {
  const response = await api.post('/auth/logout');
  return response.data;
}

function getSocialLoginBaseUrl() {
  return String(api.defaults.baseURL || '/api').replace(/\/+$/, '');
}

function sanitizeNextPath(value, fallback) {
  const nextPath = String(value || '').trim();
  return nextPath.startsWith('/') && !nextPath.startsWith('//') ? nextPath : fallback;
}

export function buildSocialLoginUrl(
  provider,
  { role = 'installer', next = '/dashboard', platform } = {}
) {
  const normalizedRole = role === 'client' ? 'client' : 'installer';
  const fallbackNext = normalizedRole === 'client' ? '/cliente' : '/dashboard';
  const url = new URL(`${getSocialLoginBaseUrl()}/auth/oauth/${provider}`, window.location.origin);
  const nativePlatform = getNativeStorePlatform();
  const targetPlatform = platform === 'android' || platform === 'ios'
    ? platform
    : normalizedRole === 'installer'
      ? nativePlatform
      : 'web';

  url.searchParams.set('role', normalizedRole);
  url.searchParams.set('next', sanitizeNextPath(next, fallbackNext));
  if (targetPlatform !== 'web') {
    url.searchParams.set('platform', targetPlatform);
  }

  return url.toString();
}

export async function startSocialLogin(provider, options) {
  const url = buildSocialLoginUrl(provider, options);

  if (IS_INSTALLER_APP && Capacitor.isNativePlatform()) {
    await Browser.open({
      url,
      toolbarColor: document.querySelector('meta[name="theme-color"]')?.content || '#ffffff',
      presentationStyle: 'fullscreen',
    });
    return;
  }

  window.location.assign(url);
}

export async function registerRequest(payload) {
  const response = await api.post('/auth/register', { ...payload, platform: getNativeStorePlatform() });
  return response.data;
}

export async function registerClientRequest(payload) {
  const response = await api.post('/auth/register/client', { ...payload, platform: getNativeStorePlatform() });
  return response.data;
}

export async function getProfileRequest() {
  const response = await api.get('/users/profile', { timeout: 12000, handleSessionError: true });
  return response.data;
}
