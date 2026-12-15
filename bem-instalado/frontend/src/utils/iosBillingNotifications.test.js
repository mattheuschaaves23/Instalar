// iPhone: todo aviso de pagamento ou assinatura que o backend grava some do app.
// O teste le os controllers do backend, entao um titulo novo de cobranca que nao
// entre no filtro quebra aqui, antes de chegar ao iPhone.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isPlanNotification } from './storePlanCopy';

const controllers = new URL('../../../backend/controllers/', import.meta.url);

function billingTitlesFromBackend() {
  const titles = new Set();
  for (const file of readdirSync(controllers).filter((name) => name.endsWith('.js'))) {
    const lines = readFileSync(new URL(file, controllers), 'utf8').split('\n');
    lines.forEach((line, index) => {
      if (!line.includes('INSERT INTO notifications')) return;
      for (const near of lines.slice(index, index + 14)) {
        for (const [, literal] of near.matchAll(/'([^'\n]{3,80})'/g)) {
          if (/^(Pagamento|Assinatura|Plano|Cobrança)\b/.test(literal)) titles.add(literal);
        }
      }
    });
  }
  return [...titles];
}

describe('iPhone: avisos de cobrança gravados pelo backend', () => {
  const titles = billingTitlesFromBackend();

  it('acha os avisos de pagamento e assinatura do backend', () => {
    expect(titles).toEqual(expect.arrayContaining([
      'Pagamento confirmado',
      'Pagamento revertido',
      'Assinatura atualizada pelo administrador',
      'Pagamento confirmado pelo administrador',
      'Pagamento atualizado pelo administrador',
    ]));
  });

  it.each(titles)('"%s" não aparece no iPhone', (title) => {
    expect(isPlanNotification({ title, message: '', type: 'warning' })).toBe(true);
  });

  it('pagamento recusado pelo ADM, com a frase real do backend, some', () => {
    expect(isPlanNotification({
      title: 'Pagamento atualizado pelo administrador',
      message: 'Seu pagamento foi marcado como falho e o plano voltou para o Grátis.',
      type: 'warning',
    })).toBe(true);
  });

  it('aviso do trabalho com palavra parecida continua aparecendo', () => {
    expect(isPlanNotification({ title: 'Pagamento da instalação', message: 'Confira a forma de pagamento do serviço.', type: 'info' })).toBe(false);
    expect(isPlanNotification({ title: 'Plano de manutenção', message: 'O suporte fará uma atualização hoje.', type: 'info' })).toBe(false);
  });
});
