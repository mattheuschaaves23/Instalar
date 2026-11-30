import { useCallback, useRef } from 'react';
import api from '../../services/api';
import { useConfirm } from '../../contexts/ConfirmContext';

export function useUgcTerms() {
  const confirm = useConfirm();
  const pending = useRef(null);

  return useCallback(() => {
    if (pending.current) return pending.current;
    const check = async () => {
      const { data } = await api.get('/moderation/terms');
      const version = data?.version;
      if (typeof version !== 'string' || !version || typeof data.accepted !== 'boolean') {
        throw new Error('Não foi possível verificar os Termos de Uso.');
      }
      if (data.accepted) return true;
      if (!(await confirm({
        title: 'Termos para publicar conteúdo',
        message: <>Leia os <a href="/termos" target="_blank" rel="noopener noreferrer">Termos de Uso (abre em outra aba)</a>. Não publique conteúdo ofensivo, fraudulento ou que exponha dados de terceiros. Você pode denunciar conteúdo e bloquear contatos.</>,
        confirmText: 'Aceitar e continuar',
        cancelText: 'Agora não',
      }))) return false;
      const { data: saved } = await api.put('/moderation/terms', { version });
      if (saved?.version !== version || saved.accepted !== true) {
        throw new Error('Não foi possível confirmar o aceite dos Termos de Uso.');
      }
      return true;
    };
    pending.current = check().finally(() => { pending.current = null; });
    return pending.current;
  }, [confirm]);
}
