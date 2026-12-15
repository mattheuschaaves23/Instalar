// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import api from '../../services/api';
import PdfBranding from './PdfBranding';

const subscription = vi.hoisted(() => ({ isPro: true, loading: false }));
vi.mock('../../contexts/SubscriptionContext', () => ({ useSubscription: () => subscription }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));

beforeEach(() => {
  subscription.isPro = true;
  api.get.mockReset().mockResolvedValue({ data: { branding: { brand_name: 'Teste' }, profile: { name: 'Ana', email: 'ana@example.test' } } });
  api.put.mockReset().mockImplementation(async (_url, branding) => ({ data: { branding } }));
  api.post.mockReset();
});
afterEach(cleanup);

async function open() {
  render(<MemoryRouter><PdfBranding /></MemoryRouter>);
  await screen.findByRole('article', { name: 'Prévia ilustrativa do orçamento' });
}

it('atualiza a prévia e salva apenas opções da aparência', async () => {
  await open();
  fireEvent.click(screen.getByRole('radio', { name: 'Clássico' }));
  fireEvent.change(screen.getByLabelText('Subtítulo'), { target: { value: 'Revestimento decorativo' } });
  fireEvent.change(screen.getByLabelText('Fonte dos títulos'), { target: { value: 'mono' } });
  fireEvent.change(screen.getByLabelText('Espaçamento'), { target: { value: 'dense' } });
  fireEvent.change(screen.getByLabelText('Texto do rodapé'), { target: { value: 'Ateliê de teste' } });
  fireEvent.click(screen.getByLabelText('Meu telefone e e-mail'));
  fireEvent.change(screen.getByLabelText('Validade a partir da emissão'), { target: { value: '7' } });
  fireEvent.change(screen.getByLabelText('Código hexadecimal da cor'), { target: { value: '#abc' } });
  const save = screen.getByRole('button', { name: 'Salvar modelo' });
  expect(save.disabled).toBe(true);
  expect(screen.queryByText('ana@example.test')).toBeNull();
  expect(screen.getByText(/Validade: 30\/11\/2026/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Código hexadecimal da cor'), { target: { value: '#236328' } });
  fireEvent.click(save);
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/users/pdf-branding', expect.objectContaining({
    template: 'classic', accent_color: '#236328', show_contact: false, validity_days: 7,
    document_subtitle: 'Revestimento decorativo', heading_font: 'mono', density: 'dense', footer_text: 'Ateliê de teste',
  })));
  await waitFor(() => expect(save.disabled).toBe(true));
});

it('deixa o plano gratuito testar a aparência sem poder aplicar aos orçamentos', async () => {
  subscription.isPro = false;
  await open();
  expect(screen.getAllByRole('radio').map(radio => radio.value)).toEqual(['studio', 'classic', 'compact']);
  expect(screen.getByRole('radio', { name: 'Estúdio' }).checked).toBe(true);
  expect(screen.queryByRole('radio', { name: /gratuito|básico/i })).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'Técnico' }));
  expect(screen.getByRole('article').getAttribute('data-template')).toBe('compact');
  expect(screen.getByRole('button', { name: 'Salvar modelo' }).disabled).toBe(true);
  expect(screen.getByRole('button', { name: 'Baixar PDF de teste' }).disabled).toBe(false);
  expect(api.put).not.toHaveBeenCalled();
});

it('abre preferências do modelo antigo no Estúdio sem salvar automaticamente', async () => {
  api.get.mockResolvedValue({ data: { branding: { template: 'basic', brand_name: 'Minha marca' } } });
  await open();
  expect(screen.getByRole('radio', { name: 'Estúdio' }).checked).toBe(true);
  expect(screen.getByRole('article').getAttribute('data-template')).toBe('studio');
  expect(screen.getByLabelText('Nome da marca').value).toBe('Minha marca');
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Salvar modelo' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/users/pdf-branding', expect.objectContaining({
    template: 'studio', brand_name: 'Minha marca',
  })));
});

it('usa estruturas distintas e permite ocultar valores individuais sem retirar o total', async () => {
  await open();
  const preview = within(screen.getByRole('article'));
  expect(preview.getByRole('list')).toBeTruthy();
  expect(preview.queryByRole('table')).toBeNull();
  expect(preview.getByText('Total do orçamento').closest('header')).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: 'Clássico' }));
  expect(preview.getByText('Total do orçamento').closest('.quote-paper-editorial-close')).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: 'Técnico' }));
  expect(preview.getByRole('columnheader', { name: 'Nº' })).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Valores por item'));
  expect(preview.queryByRole('columnheader', { name: 'Valor' })).toBeNull();
  expect(preview.getByText('Total do orçamento')).toBeTruthy();
});

it('permite visualizar e baixar o exemplo com produtos, sem medidas de ambientes', async () => {
  api.post.mockRejectedValue(new Error('Teste sem transferência de arquivo'));
  await open();
  fireEvent.change(screen.getByLabelText('Tipo de orçamento na prévia'), { target: { value: 'products' } });
  const preview = within(screen.getByRole('article'));
  const products = within(preview.getByRole('table', { name: 'Produtos' }));
  const product = within(products.getByRole('row', { name: /Papel de parede linho/ }));
  expect(product.getAllByRole('cell').map(cell => cell.textContent.replace(/\s+/g, ' ')))
    .toEqual(['2', 'R$ 180,00', 'R$ 360,00']);
  expect(preview.queryByText('Sala de estar')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Baixar PDF de teste' }));
  await screen.findByRole('alert');
  expect(api.post).toHaveBeenCalledWith('/users/pdf-branding/preview', expect.objectContaining({ sample_type: 'products' }), { responseType: 'blob' });
  fireEvent.click(screen.getByLabelText('Valores por item'));
  expect(products.queryByRole('columnheader', { name: 'Valor unitário' })).toBeNull();
  expect(preview.getByText('Total do orçamento')).toBeTruthy();
});
