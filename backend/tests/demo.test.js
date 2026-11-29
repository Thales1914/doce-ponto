const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');

let ctx;
before(async () => {
  ctx = await setup();
});
after(() => ctx.teardown());

const um = async (sql, params) => (await ctx.pool.query(sql, params)).rows[0];

test('demonstração cria dados coerentes e a limpeza devolve o banco ao estado anterior', async () => {
  const auth = { token: ctx.token };
  for (const [nome, preco] of [['Brigadeiro tradicional', 3.5], ['Beijinho', 3.5], ['Brownie tradicional', 9], ['Bolo de pote de chocolate', 12]]) {
    assert.equal((await ctx.api('POST', '/produtos', { ...auth, body: { nome, preco, quantidade_disponivel: 5 } })).status, 201);
  }
  // Registro real anterior à demonstração: não pode ser apagado pela limpeza.
  const real = await ctx.api('POST', '/pedidos', {
    body: { cliente: { nome: 'Cliente Real', contato: '11911112222' }, itens: [{ produto_id: 1, quantidade: 2 }] },
  });
  assert.equal(real.status, 201);
  const estoqueAntes = (await ctx.pool.query('SELECT id, quantidade_disponivel FROM produtos ORDER BY id')).rows;

  const demo = require('../src/db/demo');
  await demo.criar();
  await assert.rejects(demo.criar(), /Já existem dados de demonstração/);

  assert.ok((await um('SELECT count(*)::int AS n FROM pedidos')).n >= 20);
  const status = (await ctx.pool.query('SELECT DISTINCT status FROM pedidos')).rows.map((r) => r.status);
  for (const s of ['solicitado', 'confirmado', 'em_producao', 'pronto', 'entregue', 'cancelado']) assert.ok(status.includes(s), s);
  // Saldo de cada produto bate com o histórico de movimentações.
  const divergentes = await um(`SELECT count(*)::int AS n FROM produtos p
    WHERE p.quantidade_disponivel <> COALESCE((SELECT sum(CASE tipo WHEN 'entrada' THEN quantidade ELSE -quantidade END)
      FROM estoque_movimentacoes m WHERE m.produto_id = p.id), 0)`);
  assert.equal(divergentes.n, 0);
  // Pedidos entregues estão pagos; cancelados não deixam valor a receber.
  assert.equal((await um(`SELECT count(*)::int AS n FROM pedidos p JOIN financeiro_entradas e ON e.pedido_id = p.id
    WHERE p.status = 'entregue' AND e.status <> 'recebido'`)).n, 0);
  assert.equal((await um(`SELECT count(*)::int AS n FROM pedidos p JOIN financeiro_entradas e ON e.pedido_id = p.id
    WHERE p.status = 'cancelado' AND e.status <> 'cancelado'`)).n, 0);
  // Datas espalhadas no passado e nada no futuro.
  assert.ok((await um("SELECT count(DISTINCT criado_em::date)::int AS n FROM pedidos")).n >= 10);
  assert.equal((await um('SELECT count(*)::int AS n FROM pedidos WHERE criado_em > now()')).n, 0);
  const resumo = await ctx.api('GET', '/dashboard/resumo', auth);
  assert.equal(resumo.status, 200);
  assert.ok(resumo.body.vendas.total > 0);
  assert.ok(resumo.body.despesas.valor > 0);

  await demo.limpar();
  assert.equal((await um("SELECT to_regclass('demo_registros') AS t")).t, null);
  assert.deepEqual((await ctx.pool.query('SELECT numero_pedido FROM pedidos')).rows, [{ numero_pedido: real.body.numero_pedido }]);
  assert.deepEqual((await ctx.pool.query('SELECT id, quantidade_disponivel FROM produtos ORDER BY id')).rows, estoqueAntes);
  for (const tabela of ['restaurantes', 'vendas_restaurantes', 'financeiro_entradas', 'financeiro_saidas']) {
    assert.equal((await um(`SELECT count(*)::int AS n FROM ${tabela}`)).n, 0, tabela);
  }
  assert.equal((await um('SELECT count(*)::int AS n FROM clientes')).n, 1);
});
