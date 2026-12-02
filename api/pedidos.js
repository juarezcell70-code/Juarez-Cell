import { sql } from "./_lib/db.js";
import { rota, responder, falha, exigirLogin, exigirAdmin, limitar, txt, gerarCodigo, codigoValido } from "./_lib/seguranca.js";

const STATUS = ["novo", "confirmado", "separado", "concluido", "cancelado"];
const msgBanco = (e) => {
  const m = String(e?.message || "");
  return /^(Estoque insuficiente|Nenhum produto|Quantidade inválida|Reserva não encontrada)/.test(m) ? m : null;
};

export default rota({
  GET: async (req, res) => {
    if (req.query.todos === "1") {
      if (!(await exigirAdmin(req, res))) return;
      const r = await sql`SELECT p.codigo, p.entrega, p.endereco, p.pagamento, p.obs, p.total::float8 AS total, p.status,
          p.estoque_baixado AS "estoqueBaixado", p.criado_em AS "criadoEm",
          u.nome AS "clienteNome", u.telefone AS "clienteTelefone", u.email AS "clienteEmail",
          COALESCE((SELECT json_agg(json_build_object('produtoId', i.produto_id::text, 'nome', i.nome, 'qtd', i.qtd, 'preco', i.preco::float8) ORDER BY i.id)
                    FROM pedido_itens i WHERE i.pedido_codigo = p.codigo), '[]'::json) AS itens
        FROM pedidos p LEFT JOIN usuarios u ON u.id = p.usuario_id
        ORDER BY p.criado_em DESC LIMIT 300`;
      return responder(res, 200, r);
    }
    const u = await exigirLogin(req, res); if (!u) return;
    const r = await sql`SELECT p.codigo, p.entrega, p.pagamento, p.total::float8 AS total, p.status, p.criado_em AS "criadoEm",
        COALESCE((SELECT json_agg(json_build_object('nome', i.nome, 'qtd', i.qtd, 'preco', i.preco::float8) ORDER BY i.id)
                  FROM pedido_itens i WHERE i.pedido_codigo = p.codigo), '[]'::json) AS itens
      FROM pedidos p WHERE p.usuario_id = ${u.id} ORDER BY p.criado_em DESC LIMIT 50`;
    responder(res, 200, r);
  },

  POST: async (req, res) => {
    const u = await exigirLogin(req, res); if (!u) return;
    const b = req.body || {};
    const mapa = new Map();
    for (const i of Array.isArray(b.itens) ? b.itens.slice(0, 30) : []) {
      const id = Number(i?.id), q = Number(i?.qtd);
      if (Number.isInteger(id) && id > 0 && Number.isInteger(q) && q >= 1 && q <= 99) mapa.set(id, Math.min(99, (mapa.get(id) || 0) + q));
    }
    if (!mapa.size) return falha(res, 400, "Sua sacola está vazia.");
    const entrega = b.entrega === "entrega" ? "entrega" : "retirada";
    const endereco = entrega === "entrega" ? txt(b.endereco, 200) : "";
    if (entrega === "entrega" && endereco.length < 8) return falha(res, 400, "Informe o endereço de entrega.");
    const pagamento = ["pix", "cartao", "dinheiro"].includes(b.pagamento) ? b.pagamento : "pix";
    const obs = txt(b.obs, 500);
    if (!(await limitar(`reserva:${u.id}`, 5, 10))) return falha(res, 429, "Muitas reservas seguidas. Aguarde alguns minutos.");

    const codigo = gerarCodigo("JC");
    const itens = JSON.stringify([...mapa].map(([id, qtd]) => ({ id, qtd })));
    try {
      const r = await sql`SELECT criar_reserva(${codigo}, ${u.id}, ${itens}::jsonb, ${entrega}, ${endereco}, ${pagamento}, ${obs})::float8 AS total`;
      responder(res, 201, { codigo, total: r[0].total });
    } catch (e) {
      const m = msgBanco(e); if (m) return falha(res, 409, m);
      throw e;
    }
  },

  PATCH: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const codigo = String(req.query.codigo || "");
    const status = req.body?.status;
    if (!codigoValido(codigo, "JC") || !STATUS.includes(status)) return falha(res, 400, "Dados inválidos.");
    try {
      await sql`SELECT mudar_status_pedido(${codigo}, ${status})`;
      responder(res, 200, { ok: true });
    } catch (e) {
      const m = msgBanco(e); if (m) return falha(res, 409, m);
      throw e;
    }
  },

  DELETE: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const codigo = String(req.query.codigo || "");
    if (!codigoValido(codigo, "JC")) return falha(res, 400, "Código inválido.");
    await sql`DELETE FROM pedidos WHERE codigo = ${codigo}`;
    responder(res, 200, { ok: true });
  },
});