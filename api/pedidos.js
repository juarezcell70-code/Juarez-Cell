import { sql } from "./_lib/db.js";
import { rota, responder, falha, exigirLogin, exigirAdmin, limitar, txt, gerarCodigo, codigoValido } from "./_lib/seguranca.js";

const STATUS = ["novo", "confirmado", "separado", "concluido", "cancelado"];

// Mensagens do banco que podem ser mostradas ao usuário
const msgBanco = (e) => {
  const m = String(e?.message || "");
  return /^(Estoque insuficiente|Nenhum produto|Quantidade inválida|Reserva não encontrada|Escolha a cor|Cupom)/.test(m) ? m : null;
};

export default rota({
  GET: async (req, res) => {
    // Admin: todas as reservas
    if (req.query.todos === "1") {
      if (!(await exigirAdmin(req, res))) return;
      const r = await sql`SELECT p.codigo, p.entrega, p.endereco, p.pagamento, p.obs,
          p.subtotal::float8 AS subtotal, p.desconto::float8 AS desconto, p.cupom, p.total::float8 AS total,
          p.status, p.estoque_baixado AS "estoqueBaixado", p.criado_em AS "criadoEm",
          u.nome AS "clienteNome", u.telefone AS "clienteTelefone", u.email AS "clienteEmail",
          COALESCE((SELECT json_agg(json_build_object(
                      'produtoId', i.produto_id::text, 'variacaoId', i.variacao_id, 'variacao', i.variacao_nome,
                      'nome', i.nome, 'qtd', i.qtd, 'preco', i.preco::float8) ORDER BY i.id)
                    FROM pedido_itens i WHERE i.pedido_codigo = p.codigo), '[]'::json) AS itens
        FROM pedidos p LEFT JOIN usuarios u ON u.id = p.usuario_id
        ORDER BY p.criado_em DESC LIMIT 300`;
      return responder(res, 200, r);
    }

    // Cliente: só as reservas dele
    const u = await exigirLogin(req, res);
    if (!u) return;
    const r = await sql`SELECT p.codigo, p.entrega, p.pagamento,
        p.subtotal::float8 AS subtotal, p.desconto::float8 AS desconto, p.cupom, p.total::float8 AS total,
        p.status, p.criado_em AS "criadoEm",
        COALESCE((SELECT json_agg(json_build_object('nome', i.nome, 'variacao', i.variacao_nome, 'qtd', i.qtd, 'preco', i.preco::float8) ORDER BY i.id)
                  FROM pedido_itens i WHERE i.pedido_codigo = p.codigo), '[]'::json) AS itens
      FROM pedidos p WHERE p.usuario_id = ${u.id}
      ORDER BY p.criado_em DESC LIMIT 50`;
    responder(res, 200, r);
  },

  // Cliente: criar reserva (preços, estoque e cupom conferidos no banco)
  POST: async (req, res) => {
    const u = await exigirLogin(req, res);
    if (!u) return;
    const b = req.body || {};

    // Junta itens repetidos (mesmo produto + mesma cor)
    const mapa = new Map();
    for (const i of Array.isArray(b.itens) ? b.itens.slice(0, 30) : []) {
      const id = Number(i?.id);
      const q = Number(i?.qtd);
      const variacao = i?.variacao === null || i?.variacao === undefined || i?.variacao === "" ? null : Number(i.variacao);
      if (!Number.isInteger(id) || id < 1 || !Number.isInteger(q) || q < 1 || q > 99) continue;
      if (variacao !== null && (!Number.isInteger(variacao) || variacao < 1)) continue;
      const chave = `${id}:${variacao ?? ""}`;
      const atual = mapa.get(chave);
      mapa.set(chave, { id, variacao, qtd: Math.min(99, (atual?.qtd || 0) + q) });
    }
    if (!mapa.size) return falha(res, 400, "Sua sacola está vazia.");

    const entrega = b.entrega === "entrega" ? "entrega" : "retirada";
    const endereco = entrega === "entrega" ? txt(b.endereco, 200) : "";
    if (entrega === "entrega" && endereco.length < 8) return falha(res, 400, "Informe o endereço de entrega.");
    const pagamento = ["pix", "cartao", "dinheiro"].includes(b.pagamento) ? b.pagamento : "pix";
    const obs = txt(b.obs, 500);
    const cupom = String(b.cupom || "").trim().toUpperCase();
    if (cupom && !/^[A-Z0-9_-]{3,20}$/.test(cupom)) return falha(res, 400, "Cupom inválido");

    if (!(await limitar(`reserva:${u.id}`, 5, 10))) return falha(res, 429, "Muitas reservas seguidas. Aguarde alguns minutos.");

    const codigo = gerarCodigo("JC");
    const itens = JSON.stringify([...mapa.values()]);
    try {
      const r = await sql`SELECT criar_reserva(${codigo}, ${u.id}, ${itens}::jsonb, ${entrega}, ${endereco}, ${pagamento}, ${obs}, ${cupom})::float8 AS total`;
      responder(res, 201, { codigo, total: r[0].total });
    } catch (e) {
      const m = msgBanco(e);
      if (m) return falha(res, 409, m);
      throw e;
    }
  },

  // Admin: mudar status (baixa/devolve estoque automaticamente)
  PATCH: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const codigo = String(req.query.codigo || "");
    const status = req.body?.status;
    if (!codigoValido(codigo, "JC") || !STATUS.includes(status)) return falha(res, 400, "Dados inválidos.");
    try {
      await sql`SELECT mudar_status_pedido(${codigo}, ${status})`;
      responder(res, 200, { ok: true });
    } catch (e) {
      const m = msgBanco(e);
      if (m) return falha(res, 409, m);
      throw e;
    }
  },

  // Admin: excluir reserva
  DELETE: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const codigo = String(req.query.codigo || "");
    if (!codigoValido(codigo, "JC")) return falha(res, 400, "Código inválido.");
    await sql`DELETE FROM pedidos WHERE codigo = ${codigo}`;
    responder(res, 200, { ok: true });
  },
});