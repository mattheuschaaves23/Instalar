const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const generateBudgetPDF = require('../utils/generatePDF');
const { renderedPdfText } = require('./helpers/pdfText');

const products = [
  { product_id: 1, name: 'Rolo decorativo', quantity: 3, unit_price: 12.35 },
  { product_id: 2, name: 'Aplicação', quantity: 2, unit_price: 40 },
];
const quote = {
  id: 41, pricing_mode: 'fixed', status: 'pending', created_at: '2026-11-23',
  product_items: products, subtotal_rolls: 117.05, total_amount: 117.05,
};

async function pdfPages(template, options = {}, budget = quote) {
  const file = await generateBudgetPDF({ budget, isPro: template !== 'basic', branding: { template, ...options } });
  try { return renderedPdfText(await fs.readFile(file)); } finally { await fs.unlink(file); }
}

for (const template of ['basic', 'studio', 'classic', 'compact']) {
  test(`${template}: discrimina os valores dos produtos sem mostrar medidas nem subtotal de serviço`, async () => {
    const document = (await pdfPages(template)).join('\n');
    assert.match(document, /Produtos\b/);
    assert.match(document, /^Valor unitário$/m);
    assert.match(document, /^Qtd\.$/m);
    assert.match(document, /Rolo decorativo\n3\nR\$ 12,35\nR\$ 37,05/);
    assert.match(document, /Aplicação\n2\nR\$ 40,00\nR\$ 80,00/);
    assert.match(document, /Subtotal dos produtos\nR\$ 117,05/);
    assert.match(document, /Total do orçamento\nR\$ 117,05/);
    assert.doesNotMatch(document, /Ambientes|Serviço a valor fechado|Subtotal do serviço|medidas aprovadas/i);
  });
}

test('a opção de ocultar valores individuais mantém produtos, quantidades e total', async () => {
  const document = (await pdfPages('studio', { show_environment_prices: false })).join('\n');
  assert.match(document, /Rolo decorativo\n3/);
  assert.match(document, /Total do orçamento\nR\$ 117,05/);
  assert.doesNotMatch(document, /Valor unitário|R\$ 12,35|R\$ 37,05|R\$ 40,00|R\$ 80,00/);
});

test('um catálogo longo repete o cabeçalho da tabela e conserva todos os itens', async () => {
  const budget = { ...quote, product_items: Array.from({ length: 30 }, (_, index) => ({
    product_id: index + 1,
    name: `Item ${String(index + 1).padStart(2, '0')} - produto com descrição longa que ocupa mais de uma linha na proposta impressa`,
    unit_price: 12, quantity: 3,
  })), subtotal_rolls: 1080, total_amount: 1080 };
  const pages = await pdfPages('studio', { density: 'spacious' }, budget);
  const itemPages = pages.filter(text => /Item \d{2}/.test(text));
  assert.ok(itemPages.length >= 2);
  assert.deepEqual(itemPages.join('\n').match(/Item \d{2}/g), Array.from({ length: 30 }, (_, i) => `Item ${String(i + 1).padStart(2, '0')}`));
  for (const page of itemPages) assert.match(page, /Qtd\.\nValor unitário\nSubtotal/);
});
