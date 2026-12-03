import { sql } from "./_lib/db.js";
import { rota, responder, exigirAdmin } from "./_lib/seguranca.js";

// Relatório de desempenho do painel (dias: 7, 30 ou 90), sempre no horário de Belém
export default rota({
  GET: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const pedido = Number(req.query.dias);
    const dias = [7, 30, 90].includes(pedido) ? pedido : 30;

    const [serie, totais, top, clientes, encomendas] = await Promise.all([
      // Um ponto por dia (dias sem pedido aparecem com zero)
      sql`SELECT to_char(d, 'YYYY-MM-DD') AS dia,
            count(p.codigo)::int AS reservas,
            COALESCE(sum(p.total) FILTER (WHERE p.status = 'concluido'), 0)::float8 AS vendas,
            COALESCE(sum(p.total) FILTER (WHERE p.status <> 'cancelado'), 0)::float8 AS reservado
          FROM generate_series(
                 (now() AT TIME ZONE 'America/Belem')::date - (${dias}::int - 1),
                 (now() AT TIME ZONE 'America/Belem')::date,
                 interval '1 day') AS d
          LEFT JOIN pedidos p ON (p.criado_em AT TIME ZONE 'America/Belem')::date = d::date
          GROUP BY d ORDER BY d`,

      // Totais do período
      sql`SELECT count(*)::int AS reservas,
            count(*) FILTER (WHERE status = 'concluido')::int AS concluidas,
            count(*) FILTER (WHERE status = 'cancelado')::int AS canceladas,
            COALESCE(sum(total) FILTER (WHERE status = 'concluido'), 0)::float8 AS vendas,
            COALESCE(sum(total) FILTER (WHERE status <> 'cancelado'), 0)::float8 AS reservado,
            COALESCE(sum(desconto) FILTER (WHERE status <> 'cancelado'), 0)::float8 AS descontos
          FROM pedidos
          WHERE criado_em >= ((now() AT TIME ZONE 'America/Belem')::date - (${dias}::int - 1)) AT TIME ZONE 'America/Belem'`,

      // Produtos mais reservados no período
      sql`SELECT i.nome, sum(i.qtd)::int AS qtd, sum(i.qtd * i.preco)::float8 AS valor
          FROM pedido_itens i JOIN pedidos p ON p.codigo = i.pedido_codigo
          WHERE p.status <> 'cancelado'
            AND p.criado_em >= ((now() AT TIME ZONE 'America/Belem')::date - (${dias}::int - 1)) AT TIME ZONE 'America/Belem'
          GROUP BY i.nome ORDER BY qtd DESC, valor DESC LIMIT 5`,

      // Novos clientes no período
      sql`SELECT count(*)::int AS n FROM usuarios
          WHERE papel = 'cliente'
            AND criado_em >= ((now() AT TIME ZONE 'America/Belem')::date - (${dias}::int - 1)) AT TIME ZONE 'America/Belem'`,

      // Encomendas no período
      sql`SELECT count(*)::int AS n FROM encomendas
          WHERE criado_em >= ((now() AT TIME ZONE 'America/Belem')::date - (${dias}::int - 1)) AT TIME ZONE 'America/Belem'`,
    ]);

    const t = totais[0];
    responder(res, 200, {
      dias,
      serie,
      totais: {
        ...t,
        ticketMedio: t.concluidas ? Math.round((t.vendas / t.concluidas) * 100) / 100 : 0,
        novosClientes: clientes[0].n,
        encomendas: encomendas[0].n,
      },
      top,
    });
  },
});