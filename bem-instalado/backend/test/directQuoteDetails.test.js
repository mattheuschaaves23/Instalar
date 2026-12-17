const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeDirectQuoteDetails } = require('../utils/directQuoteDetails');

const details = {
  street: ' Rua de teste ', house_number: 'S/N', neighborhood: 'Centro', zip_code: '80010000',
  place_type: 'residential', material_type: 'unknown',
  environments: [{ name: ' Sala ', removal: 'unknown' }],
};

test('exige o endereço e mantém campos desconhecidos em branco', () => {
  assert.ok(normalizeDirectQuoteDetails(undefined).error);
  const { value } = normalizeDirectQuoteDetails(details);
  assert.equal(value.clientEmail, null);
  assert.equal(value.privateDetails.street, 'Rua de teste');
  assert.deepEqual(value.privateDetails.environments, [{ name: 'Sala', width: null, height: null, rolls: null, removal: 'unknown' }]);
});

test('rejeita endereço incompleto e valida os dados adicionais', () => {
  for (const invalid of [
    null, [], { ...details, client_email: 'inválido' }, { ...details, zip_code: '123' }, { ...details, zip_code: '' },
    { ...details, street: '' }, { ...details, place_type: 'unknown' }, { ...details, place_type: { toString: null } },
    { ...details, environments: [{ ...details.environments[0], width: -2 }] },
    { ...details, environments: [{ ...details.environments[0], width: 0.001 }] },
    { ...details, environments: [{ ...details.environments[0], rolls: 1.5 }] },
    { ...details, environments: Array(9).fill(details.environments[0]) },
  ]) assert.ok(normalizeDirectQuoteDetails(invalid).error);
});
