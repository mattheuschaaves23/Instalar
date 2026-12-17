export const BRAZIL_STATE_OPTIONS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
export const EMPTY_MANUAL_ADDRESS = { zipCode: '', street: '', number: '', complement: '', neighborhood: '', city: '', state: '' };
// ViaCEP and the fallback provider each have a 3 s timeout on the server.
export const ADDRESS_LOOKUP_TIMEOUT = 8500;

export function postalDigits(value) { return String(value || '').replace(/\D/g, ''); }
export function isPostalQuery(value) { return /^(?:cep\s*:?\s*)?\d{5}[\s-]?\d{3}$/i.test(String(value || '').trim()); }
export function addressSearchKey(query, region = {}) {
  return [query.trim().toLowerCase(), region.city || '', region.state || ''].join('|');
}

export function manualAddressFromLocation(location) {
  return { ...EMPTY_MANUAL_ADDRESS, zipCode: location.zipCode || '',
    street: location.street || location.addressReference || '', number: location.houseNumber || '', complement: location.complement || '',
    neighborhood: location.neighborhood || '', city: location.city || '', state: location.state || '' };
}

export function manualAddressFromQuery(query, region = {}) {
  const value = String(query || '').trim();
  const address = { ...EMPTY_MANUAL_ADDRESS, city: region.city || '', state: region.state || '' };
  if (/^(?:cep\s*:?\s*)?[\d\s-]+$/i.test(value)) {
    address.zipCode = postalDigits(value).slice(0, 8);
    return address;
  }
  const parts = value.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 3 && BRAZIL_STATE_OPTIONS.includes(parts.at(-1).toUpperCase())) {
    address.state = parts.pop().toUpperCase();
    address.city = parts.pop();
    if (parts.length > 1 && /^\d+[a-z]?$/i.test(parts.at(-1))) address.number = parts.pop();
    address.street = parts.join(', ');
  } else address.street = value;
  return address;
}

export function validateManualAddress(address) {
  if (String(address.street || '').trim().length < 3) return 'Informe a rua ou uma referência do local com pelo menos 3 caracteres.';
  if (String(address.city || '').trim().length < 2) return 'Informe a cidade da instalação.';
  if (!BRAZIL_STATE_OPTIONS.includes(address.state)) return 'Selecione o estado da instalação.';
  if (!String(address.number || '').trim()) return 'Informe o número da instalação ou use S/N se não houver número.';
  if (!String(address.neighborhood || '').trim()) return 'Informe o bairro da instalação.';
  if (!isPostalQuery(address.zipCode) || postalDigits(address.zipCode) === '00000000') return 'Informe o CEP da instalação com 8 números.';
  return '';
}

export function buildManualLocation(address, point = null) {
  const error = validateManualAddress(address);
  if (error) throw new Error(error);
  const street = address.street.trim();
  const city = address.city.trim();
  const neighborhood = String(address.neighborhood || '').trim();
  const reference = [street, String(address.number || '').trim(), String(address.complement || '').trim()].filter(Boolean).join(', ');
  const digits = postalDigits(address.zipCode);
  const zipCode = digits ? `${digits.slice(0, 5)}-${digits.slice(5)}` : '';
  // Number/complement edits do not move a verified point. A changed street or
  // city must never inherit coordinates from the previous installation.
  const sameText = (left, right) => String(left || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR')
    === String(right || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
  const validCoordinate = (value, limit) => ['number', 'string'].includes(typeof value)
    && String(value).trim() !== '' && Number.isFinite(Number(value)) && Math.abs(Number(value)) <= limit;
  const keepPoint = point && ['gps', 'search', 'photon'].includes(point.source)
    && point.street && sameText(street, point.street) && sameText(city, point.city) && address.state === point.state
    && validCoordinate(point.latitude, 90) && validCoordinate(point.longitude, 180);
  return { latitude: keepPoint ? Number(point.latitude) : null, longitude: keepPoint ? Number(point.longitude) : null,
    source: keepPoint ? point.source : 'manual', precision: keepPoint ? 'street' : 'manual',
    street, houseNumber: String(address.number || '').trim(), complement: String(address.complement || '').trim(), addressReference: reference, label: reference,
    city, state: address.state, neighborhood, zipCode,
    displayName: [reference, neighborhood, city, address.state, zipCode].filter(Boolean).join(', ') };
}
