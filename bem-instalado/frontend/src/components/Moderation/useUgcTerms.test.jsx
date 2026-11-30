// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useUgcTerms } from './useUgcTerms';
import api from '../../services/api';
import { useConfirm } from '../../contexts/ConfirmContext';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock('../../contexts/ConfirmContext', () => ({ useConfirm: vi.fn() }));

it('só salva o aceite da versão do servidor depois de confirmação explícita', async () => {
  const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  useConfirm.mockReturnValue(confirm);
  api.get.mockResolvedValue({ data: { version: 'v2', accepted: false } });
  api.put.mockResolvedValue({ data: { version: 'v2', accepted: true } });
  const { result } = renderHook(() => useUgcTerms());
  await act(async () => { expect(await result.current()).toBe(false); });
  expect(api.put).not.toHaveBeenCalled();
  await act(async () => { expect(await result.current()).toBe(true); });
  expect(api.put).toHaveBeenCalledExactlyOnceWith('/moderation/terms', { version: 'v2' });
});

it('não solicita novo aceite quando o servidor já o confirmou e bloqueia respostas inválidas', async () => {
  const confirm = vi.fn();
  useConfirm.mockReturnValue(confirm);
  api.get.mockResolvedValueOnce({ data: { accepted: true, version: 'v2' } })
    .mockResolvedValueOnce({ data: { accepted: true } });
  const { result } = renderHook(() => useUgcTerms());
  expect(await result.current()).toBe(true);
  expect(confirm).not.toHaveBeenCalled();
  await expect(result.current()).rejects.toThrow('Termos de Uso');
});
