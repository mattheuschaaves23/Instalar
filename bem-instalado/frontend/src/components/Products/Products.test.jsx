// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Products from './Products';
import api from '../../services/api';
import limits from '../../../../shared/quoteProducts.json';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), delete: vi.fn() } }));
vi.mock('../../contexts/ConfirmContext', () => ({ useConfirm: () => async () => true }));

const jpeg = 'data:image/jpeg;base64,AA==';
const product = (id, name) => ({ id, name, price: 10, photo_version: 1 });
let catalog;
beforeEach(() => {
  api.get.mockReset().mockImplementation(async (path, options) => {
    if (path === limits.catalogPath) return { data: catalog };
    if (path === `${limits.catalogPath}/photos`) {
      return { data: Object.fromEntries(options.params.ids.split(',').map((id) => [id, jpeg])) };
    }
    throw new Error('Rota inesperada');
  });
  api.delete.mockReset().mockResolvedValue({});
});
afterEach(cleanup);

const open = () => render(<MemoryRouter><Products /></MemoryRouter>);
const search = () => screen.getByRole('searchbox', { name: 'Buscar produto' });

it('busca no catálogo inteiro e carrega a foto do resultado de outra página', async () => {
  catalog = [...Array.from({ length: limits.catalogPageSize }, (_, index) => product(index + 1, `Adesivo ${index + 1}`)), product(50, 'Vinílico azul')];
  open();
  await screen.findByRole('button', { name: 'Editar Adesivo 1' });
  expect(screen.queryByRole('button', { name: 'Editar Vinílico azul' })).toBeNull();
  fireEvent.change(search(), { target: { value: 'vinílico' } });
  const row = await screen.findByRole('button', { name: 'Editar Vinílico azul' });
  await waitFor(() => expect(row.querySelector('img')?.getAttribute('src')).toBe(jpeg));
  expect(within(screen.getByRole('list', { name: 'Catálogo de produtos' })).getAllByRole('listitem')).toHaveLength(1);
});

it('mantém a busca acessível depois de arquivar um item com filtro ativo', async () => {
  catalog = [product(1, 'Papel azul'), product(2, 'Papel branco'), product(3, 'Areia'), product(4, 'Bronze'), product(5, 'Cobre'), product(6, 'Damasco')];
  open();
  await screen.findByRole('button', { name: 'Editar Papel azul' });
  fireEvent.change(search(), { target: { value: 'Papel' } });
  fireEvent.click(screen.getByRole('button', { name: 'Editar Papel azul' }));
  fireEvent.click(screen.getByRole('button', { name: 'Arquivar produto' }));
  expect(await screen.findByRole('button', { name: 'Editar Papel branco' })).toBeTruthy();
  fireEvent.change(search(), { target: { value: '' } });
  expect(screen.getByRole('button', { name: 'Editar Damasco' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Editar Papel azul' })).toBeNull();
});
