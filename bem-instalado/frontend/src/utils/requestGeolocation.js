export const GPS_TARGET_ACCURACY = 30;
export const GPS_TIMEOUT = 6000;

export function getPreciseBrowserPosition(signal, { geolocation = globalThis.navigator?.geolocation,
  timeout = GPS_TIMEOUT, targetAccuracy = GPS_TARGET_ACCURACY } = {}) {
  return new Promise((resolve, reject) => {
    if (!geolocation) { reject(new Error('Localização automática indisponível.')); return; }
    let bestPosition = null;
    let watchId = null;
    let timer = null;
    let fallbackTimer = null;
    let fallbackStarted = false;
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      if (watchId !== null) geolocation.clearWatch?.(watchId);
      if (timer !== null) clearTimeout(timer);
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
      signal?.removeEventListener('abort', onAbort);
      callback(value);
    };
    const onAbort = () => finish(reject, new DOMException('Busca cancelada', 'AbortError'));
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener('abort', onAbort, { once: true });
    const accuracyOf = ({ accuracy } = {}) => Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : Infinity;
    const receive = (position) => {
      const coords = position?.coords;
      if (settled || !Number.isFinite(coords?.latitude) || !Number.isFinite(coords?.longitude) ||
        Math.abs(coords.latitude) > 90 || Math.abs(coords.longitude) > 180) return;
      if (!bestPosition || accuracyOf(coords) < accuracyOf(bestPosition.coords)) bestPosition = position;
      if (accuracyOf(coords) <= targetAccuracy || !geolocation.watchPosition) finish(resolve, bestPosition);
    };
    // Some mobile browsers only return a network position indoors.
    const fallback = () => {
      if (settled || fallbackStarted || bestPosition || !geolocation.getCurrentPosition) return;
      fallbackStarted = true;
      const fail = (error) => {
        if (!geolocation.watchPosition || error?.code === 1) finish(reject, error);
      };
      try {
        geolocation.getCurrentPosition(receive, fail, { enableHighAccuracy: false, timeout, maximumAge: 30000 });
      } catch (error) { fail(error); }
    };
    timer = setTimeout(() => bestPosition
      ? finish(resolve, bestPosition)
      : finish(reject, new Error('LOCATION_TIMEOUT')), timeout);
    if (!geolocation.watchPosition) { fallback(); return; }
    if (geolocation.getCurrentPosition) fallbackTimer = setTimeout(fallback, timeout / 2);
    const onError = (error) => {
      if (error?.code === 1) finish(reject, error);
      else fallback();
    };
    try {
      watchId = geolocation.watchPosition(receive, onError, { enableHighAccuracy: true, timeout, maximumAge: 0 });
      if (settled) geolocation.clearWatch?.(watchId);
    } catch (error) { onError(error); }
  });
}

export function describeGpsAddress(address, accuracy) {
  if (!String(address.street || '').trim()) {
    return 'Encontramos sua região, mas a rua não está cadastrada no mapa. Informe a rua ou uma referência para continuar.';
  }
  const precise = typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0;
  if (!precise || accuracy > 100) {
    const distance = accuracy >= 1000
      ? `${(accuracy / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`
      : `${Math.round(accuracy).toLocaleString('pt-BR')} m`;
    const range = precise ? ` (margem aproximada de ${distance})` : '';
    return `GPS com baixa precisão${range}. A rua sugerida pode estar incorreta. Confira o endereço ou use o CEP.`;
  }
  return 'Rua encontrada pelo GPS. Confira o endereço e informe o número.';
}

export function manualAddressFromGps(location) {
  return { zipCode: location.zipCode || '', street: location.street || '', number: '', complement: '',
    neighborhood: location.neighborhood || '', city: location.city || '', state: location.state || '' };
}
