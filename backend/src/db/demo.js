/**
 * Dados de demonstração para apresentações (pedidos, clientes, restaurantes, vendas,
 * estoque e financeiro), criados pelas mesmas regras da API para manter os totais coerentes.
 *
 *   node src/db/demo.js           cria os dados (recusa se já existirem)
 *   node src/db/demo.js --limpar  apaga somente o que foi criado aqui e devolve o estoque
 *
 * Tudo o que o script cria fica anotado em demo_registros; a limpeza usa essa lista.
 */
const { pool } = require('./pool');
const pedidoService = require('../services/pedidoService');
const estoqueService = require('../services/estoqueService');
const restauranteService = require('../services/restauranteService');
const vendaService = require('../services/vendaRestauranteService');
const financeiroService = require('../services/financeiroService');

// Tabelas que recebem registros, na ordem segura para apagar (dependentes primeiro).
const TABELAS = [
  'financeiro_entradas', 'estoque_movimentacoes', 'vendas_restaurantes', 'restaurantes',
  'pedidos', 'clientes', 'financeiro_saidas',
];

// Gerador determinístico: a mesma execução sempre produz a mesma demonstração.
let semente = 20261129;
const aleatorio = () => ((semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648);
const escolher = (lista) => lista[Math.floor(aleatorio() * lista.length)];
const entre = (min, max) => min + Math.floor(aleatorio() * (max - min + 1));

const CLIENTES = [
  ['Mariana Alves', '(85) 98123-4501'], ['Rafael Souza', '(85) 97456-1102'],
  ['Juliana Costa', '(85) 99812-7703'], ['Bruno Oliveira', '(85) 98765-2204'],
  ['Camila Ferreira', '(85) 96543-8805'], ['Lucas Martins', '(85) 99231-4406'],
  ['Fernanda Lima', '(85) 98002-1507'], ['Gabriel Rocha', '(85) 97311-6608'],
  ['Patrícia Gomes', '(85) 99678-2309'], ['Thiago Ribeiro', '(85) 98455-9010'],
  ['Aline Carvalho', '(85) 97120-3411'], ['Diego Almeida', '(85) 99904-5612'],
  ['Larissa Mendes', '(85) 98377-7813'], ['Renata Barbosa', '(85) 96688-0914'],
];
const OBSERVACOES = [
  'Para o aniversário de 7 anos da minha filha.', 'Retirada às 15h, por favor.',
  'Pode caprichar no granulado!', 'Entrega no período da tarde.', 'Embalar para presente.',
  'Festa da empresa na sexta.', null, null, null, null,
];
const FORMAS = ['pix', 'pix', 'pix', 'dinheiro', 'cartão'];
const RESTAURANTES = [
  ['Café Grão Dourado', '(85) 3456-7801'], ['Padaria Pão Quente', '(85) 3221-4402'],
  ['Bistrô Sabor da Vila', '(85) 3987-1203'],
];
const SAIDAS = [
  [20, 'Chocolate em pó e granulado', 'Insumos', 286.4], [19, 'Forminhas e caixas de presente', 'Embalagens', 148.9],
  [15, 'Leite condensado (2 caixas)', 'Insumos', 352.0], [13, 'Botijão de gás', 'Operação', 125.0],
  [9, 'Entregas por motoboy', 'Entregas', 96.0], [6, 'Coco ralado e leite em pó', 'Insumos', 174.5],
  [3, 'Conta de energia', 'Operação', 158.3], [1, 'Potes e etiquetas', 'Embalagens', 89.9],
];

/** Quantidade típica de cada doce num pedido. */
function quantidade(nome) {
  if (/brownie/i.test(nome)) return escolher([4, 6, 8, 10, 12]);
  if (/pote/i.test(nome)) return escolher([2, 3, 4, 6]);
  return escolher([10, 20, 25, 30, 50]);
}

/** Status final pela idade do pedido: antigos já foram entregues, recentes ainda andam. */
function statusFinal(dias, i) {
  if (i % 9 === 4) return dias > 1 ? 'cancelado' : 'solicitado';
  if (dias >= 4) return 'entregue';
  if (dias === 3) return escolher(['entregue', 'pronto']);
  if (dias === 2) return escolher(['pronto', 'em_producao']);
  if (dias === 1) return escolher(['em_producao', 'confirmado']);
  return escolher(['solicitado', 'solicitado', 'confirmado']);
}
const CAMINHO = ['confirmado', 'em_producao', 'pronto', 'entregue'];

async function maxIds(db) {
  const ids = {};
  for (const tabela of TABELAS) {
    ids[tabela] = (await db.query(`SELECT COALESCE(max(id), 0)::int AS id FROM ${tabela}`)).rows[0].id;
  }
  return ids;
}

/** Data/hora no passado: `dias` atrás, às `hora` (fuso da conexão). */
const momento = (dias, hora) => `date_trunc('day', now()) - interval '${dias} days' + interval '${hora} hours'`;

async function criar() {
  await pool.query('CREATE TABLE IF NOT EXISTS demo_registros (tabela TEXT NOT NULL, id INTEGER NOT NULL, PRIMARY KEY (tabela, id))');
  if ((await pool.query('SELECT 1 FROM demo_registros LIMIT 1')).rowCount) {
    throw new Error('Já existem dados de demonstração. Rode "node src/db/demo.js --limpar" antes de criar de novo.');
  }
  const produtos = (await pool.query('SELECT id, nome, preco FROM produtos WHERE ativo ORDER BY id')).rows;
  if (!produtos.length) throw new Error('Cadastre ao menos um produto ativo antes de gerar a demonstração.');
  const admin = (await pool.query('SELECT id FROM usuarios_admin ORDER BY id LIMIT 1')).rows[0];
  const antes = await maxIds(pool);

  try {
    // Produção: duas fornadas por produto, com folga para todos os pedidos e vendas.
    for (const [dias, fator] of [[21, 1], [10, 0.6]]) {
      for (const p of produtos) {
        const qtd = Math.round((/brownie/i.test(p.nome) ? 220 : /pote/i.test(p.nome) ? 120 : 700) * fator);
        const mov = await estoqueService.registrarMovimentacao({
          produto_id: p.id, tipo: 'entrada', quantidade: qtd, motivo: 'Produção da semana',
        });
        await pool.query(`UPDATE estoque_movimentacoes SET criado_em = ${momento(dias, 8)} WHERE id = $1`, [mov.id]);
      }
    }

    // Pedidos espalhados pelas últimas três semanas.
    const datas = [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 8, 7, 6, 6, 5, 4, 4, 3, 3, 2, 2, 1, 1, 0, 0];
    for (const [i, dias] of datas.entries()) {
      const [nome, contato] = CLIENTES[i % CLIENTES.length];
      const itens = [...new Set(Array.from({ length: entre(1, 3) }, () => escolher(produtos)))]
        .map((p) => ({ produto_id: p.id, quantidade: quantidade(p.nome) }));
      const novo = await pedidoService.criar({ cliente: { nome, contato }, itens, observacoes: escolher(OBSERVACOES) });
      const { id } = (await pool.query('SELECT id FROM pedidos WHERE numero_pedido = $1', [novo.numero_pedido])).rows[0];

      const alvo = statusFinal(dias, i);
      const passos = alvo === 'cancelado'
        ? (i % 2 ? ['cancelado'] : ['confirmado', 'cancelado'])
        : CAMINHO.slice(0, CAMINHO.indexOf(alvo) + 1);
      for (const status of passos) await pedidoService.alterarStatus(id, { status }, admin?.id);

      // Pedido entregue foi pago na entrega.
      const entrega = dias > 0 ? dias - 1 : 0;
      const entrada = (await pool.query('SELECT id FROM financeiro_entradas WHERE pedido_id = $1', [id])).rows[0];
      if (entrada && alvo === 'entregue') {
        await financeiroService.atualizarStatusEntrada(entrada.id, { status: 'recebido', forma: escolher(FORMAS) });
      }

      // Datas reais da história do pedido (criação, cada mudança de status, pagamento).
      const hora = entre(9, 17);
      await pool.query(`UPDATE pedidos SET criado_em = ${momento(dias, hora)}, atualizado_em = ${momento(entrega, hora + 3)} WHERE id = $1`, [id]);
      await pool.query(
        `UPDATE pedido_status_historico h SET criado_em = ${momento(dias, hora)} + (n.ordem - 1) * ((${momento(entrega, hora + 3)}) - (${momento(dias, hora)})) / GREATEST(n.total - 1, 1)
           FROM (SELECT id, row_number() OVER (ORDER BY id) AS ordem, count(*) OVER () AS total
                   FROM pedido_status_historico WHERE pedido_id = $1) n
          WHERE h.id = n.id`, [id]);
      await pool.query(`UPDATE estoque_movimentacoes SET criado_em = ${momento(dias, hora + 1)} WHERE pedido_id = $1`, [id]);
      await pool.query(
        `UPDATE financeiro_entradas SET criado_em = ${momento(dias, hora + 1)},
                data = CASE WHEN status = 'recebido' THEN (${momento(entrega, hora + 3)})::date ELSE (${momento(dias, hora + 1)})::date END
          WHERE pedido_id = $1`, [id]);
    }

    // Restaurantes parceiros e vendas a eles.
    const parceiros = [];
    for (const [nome, contato] of RESTAURANTES) parceiros.push(await restauranteService.criar({ nome, contato }));
    for (const [k, dias] of [18, 15, 12, 9, 7, 4, 2].entries()) {
      const produto = escolher(produtos);
      const venda = await vendaService.registrar({
        restaurante_id: parceiros[k % parceiros.length].id, produto_id: produto.id,
        quantidade: /brownie|pote/i.test(produto.nome) ? entre(10, 24) : escolher([40, 50, 60, 80]),
      });
      const pago = dias > 5;
      if (pago) await vendaService.atualizarPagamento(venda.id, { status_pagamento: 'recebido', forma: 'pix' });
      await pool.query(`UPDATE vendas_restaurantes SET criado_em = ${momento(dias, 10)} WHERE id = $1`, [venda.id]);
      await pool.query(`UPDATE estoque_movimentacoes SET criado_em = ${momento(dias, 10)} WHERE venda_restaurante_id = $1`, [venda.id]);
      await pool.query(
        `UPDATE financeiro_entradas SET criado_em = ${momento(dias, 10)}, data = (${momento(pago ? dias - 3 : dias, 10)})::date
          WHERE venda_restaurante_id = $1`, [venda.id]);
    }

    // Despesas do mês.
    for (const [dias, descricao, categoria, valor] of SAIDAS) {
      const saida = await financeiroService.criarSaida({ descricao, categoria, valor });
      await pool.query(`UPDATE financeiro_saidas SET data = (${momento(dias, 12)})::date, criado_em = ${momento(dias, 12)} WHERE id = $1`, [saida.id]);
    }
  } finally {
    // Anota tudo o que foi criado, mesmo se algo falhar no meio, para a limpeza funcionar.
    for (const tabela of TABELAS) {
      await pool.query(
        `INSERT INTO demo_registros (tabela, id) SELECT $1, id FROM ${tabela} WHERE id > $2 ON CONFLICT DO NOTHING`,
        [tabela, antes[tabela]],
      );
    }
  }
  const total = (await pool.query("SELECT count(*)::int AS n FROM demo_registros WHERE tabela = 'pedidos'")).rows[0].n;
  console.log(`Demonstração criada: ${total} pedidos, ${RESTAURANTES.length} restaurantes, vendas, estoque e financeiro.`);
}

async function limpar() {
  const existe = (await pool.query("SELECT to_regclass('demo_registros') IS NOT NULL AS ok")).rows[0].ok;
  if (!existe) return console.log('Não há dados de demonstração para apagar.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ids = async (tabela) =>
      (await client.query('SELECT id FROM demo_registros WHERE tabela = $1', [tabela])).rows.map((r) => r.id);
    // Devolve ao estoque o efeito líquido das movimentações da demonstração.
    await client.query(
      `UPDATE produtos p SET quantidade_disponivel = GREATEST(p.quantidade_disponivel - d.liquido, 0), atualizado_em = now()
         FROM (SELECT produto_id, sum(CASE tipo WHEN 'entrada' THEN quantidade WHEN 'saida' THEN -quantidade ELSE 0 END) AS liquido
                 FROM estoque_movimentacoes WHERE id = ANY($1::int[]) GROUP BY produto_id) d
        WHERE p.id = d.produto_id`, [await ids('estoque_movimentacoes')]);
    for (const tabela of TABELAS) {
      await client.query(`DELETE FROM ${tabela} WHERE id = ANY($1::int[])`, [await ids(tabela)]);
    }
    await client.query('DROP TABLE demo_registros');
    await client.query('COMMIT');
    console.log('Dados de demonstração apagados e estoque devolvido.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  (process.argv.includes('--limpar') ? limpar() : criar())
    .then(() => pool.end())
    .catch(async (error) => {
      console.error(error.message);
      await pool.end().catch(() => {});
      process.exit(1);
    });
}

module.exports = { criar, limpar };
