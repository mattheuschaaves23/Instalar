import { describe, it, expect } from 'vitest';
import { EMPTY_MANUAL_ADDRESS, addressSearchKey, isPostalQuery, postalDigits, buildManualLocation, manualAddressFromLocation, manualAddressFromQuery, validateManualAddress } from './requestAddress';

describe('endereço de instalação', () => {
  const address = { ...EMPTY_MANUAL_ADDRESS, street: 'Rua Turquesa', number: 'S/N', neighborhood: 'Centro', zipCode: '88137620', city: 'Palhoça', state: 'SC' };
  it('separa o cache por cidade e estado e conserva texto livre para preenchimento manual', () => {
    expect(addressSearchKey(' Rua Turquesa ')).toBe('rua turquesa||');
    expect(addressSearchKey('Rua Turquesa', { city: 'Palhoça', state: 'SC' })).toBe('rua turquesa|Palhoça|SC');
    expect(manualAddressFromQuery('Estrada sem cadastro', { city: 'Palhoça', state: 'SC' }))
      .toMatchObject({ street: 'Estrada sem cadastro', city: 'Palhoça', state: 'SC' });
  });
  it('reconhece CEP inteiro, com máscara ou prefixo', () => {
    expect(isPostalQuery('88137620')).toBe(true);
    expect(isPostalQuery('CEP: 88137-620')).toBe(true);
    expect(isPostalQuery('88137')).toBe(false);
    expect(isPostalQuery('Rua 88137620')).toBe(false);
    expect(postalDigits('88137-620')).toBe('88137620');
  });
  it('permite endereço completo fora do mapa sem inventar coordenadas', () => {
    expect(buildManualLocation(address)).toMatchObject({ latitude: null, longitude: null, source: 'manual', zipCode: '88137-620', houseNumber: 'S/N', city: 'Palhoça', state: 'SC' });
    expect(buildManualLocation({ ...address, street: 'Estrada sem cadastro' }).label).toBe('Estrada sem cadastro, S/N');
  });
  it('preserva rua, número e complemento ao voltar para editar', () => {
    const complete = { ...address, number: '120', complement: 'Bloco A', neighborhood: 'Bela Vista', zipCode: '88137620' };
    const location = buildManualLocation(complete);
    expect(location.addressReference).toBe('Rua Turquesa, 120, Bloco A');
    expect(location.zipCode).toBe('88137-620');
    expect(manualAddressFromLocation(location)).toEqual({ ...complete, zipCode: '88137-620' });
  });
  it('exige endereço completo, inclusive número, bairro e CEP', () => {
    expect(validateManualAddress(address)).toBe('');
    expect(() => buildManualLocation({ ...address, number: ' ' })).toThrow(/número/);
    expect(() => buildManualLocation({ ...address, neighborhood: '' })).toThrow(/bairro/);
    expect(() => buildManualLocation({ ...address, zipCode: '' })).toThrow(/CEP/);
    expect(() => buildManualLocation({ ...address, street: '' })).toThrow(/rua/);
    expect(() => buildManualLocation({ ...address, city: '' })).toThrow(/cidade/);
    expect(() => buildManualLocation({ ...address, state: 'XX' })).toThrow(/estado/);
    expect(() => buildManualLocation({ ...address, zipCode: '88137' })).toThrow(/CEP/);
  });
  it('reaproveita o endereço digitado sem trocar a cidade pela região anterior', () => {
    expect(manualAddressFromQuery('Rua Flores, 120, Curitiba, PR', { city: 'Palhoça', state: 'SC' }))
      .toMatchObject({ street: 'Rua Flores', number: '120', city: 'Curitiba', state: 'PR' });
    expect(manualAddressFromQuery('88137620')).toMatchObject({ zipCode: '88137620', street: '' });
  });
  const point = { source: 'gps', street: 'Rua Turquesa', city: 'Palhoça', state: 'SC', latitude: -27.645, longitude: -48.668 };
  it('mantém o ponto do GPS ao confirmar apenas número e complemento', () => {
    expect(buildManualLocation({ ...address, number: '120', complement: 'Bloco A' }, point))
      .toMatchObject({ latitude: point.latitude, longitude: point.longitude, source: 'gps', addressReference: 'Rua Turquesa, 120, Bloco A' });
  });
  it.each([
    { street: 'Outra rua' }, { city: 'Outra cidade' }, { state: 'PR' },
  ])('não reutiliza o GPS de um endereço alterado: %j', (change) => {
    expect(buildManualLocation({ ...address, ...change }, point)).toMatchObject({ latitude: null, longitude: null, source: 'manual' });
  });
  it.each([
    { latitude: null }, { longitude: '' }, { latitude: 91 }, { longitude: 181 },
    { latitude: true }, { longitude: [] }, { source: 'manual' }, { street: '' },
  ])('descarta pontos ausentes, inválidos ou sem vínculo com a rua: %j', (change) => {
    expect(buildManualLocation(address, { ...point, ...change })).toMatchObject({ latitude: null, longitude: null, source: 'manual' });
  });
});
