import { sql } from "./_lib/db.js";
import { rota, responder, falha, exigirAdmin, limitar, ip } from "./_lib/seguranca.js";

const idDe = (req) => {
  const n = Number(req.query.id);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const msgCupom = (e) => {
  const m = String(e?.message || "");
  return /^Cupom/.test(m) ? m : null;
};
const duplicado = (e) => e?.code === "23505" || /duplicate key/i.test(String(e?.message || ""));
const semProduto = (e) => e?.code === "23503" || /foreign key/i.test(String(e?.message || ""));

function valida(b) {
  const codigo = String(b.codigo || "").trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,20}$/.test(codigo)) return "Código inválido: use de 3 a 20 letras, números, - ou _ (sem espaço).";
  const tipo = b.tipo === "valor" ? "valor" : "percentual";
  const valor = Math.round(Number(b.valor) * 100) / 100;
  if (!Number.isFinite(valor) || valor <= 0) return "Informe o valor do desconto.";
  if (tipo === "percentual" && valor > 100) return "O desconto em % não pode passar de 100.";
  if (tipo === "valor" && valor > 999999) return "Valor de desconto inválido.";

  const produtoId = b.produtoId === null || b.produtoId === "" || b.produtoId === undefined ? null : Number(b.produtoId);
  if (produtoId !== null && (!Number.isInteger(produtoId) || produtoId < 1)) return "Produto inválido.";

  const minimo = Math.round(Number(b.minimo || 0) * 100) / 100;
  if (!Number.isFinite(minimo) || minimo < 0) return "Valor mínimo inválido.";

  const validade = /^\d{4}-\d{2}-\d{2}$/.test(String(b.validade || "")) ? b.validade : null;
  const usosMax = b.usosMax === null || b.usosMax === "" || b.usosMax === undefined ? null : Number(b.usosMax);
  if (usosMax !== null && (!Number.isInteger(usosMax) || usosMax < 1 || usosMax > 1000000)) return "Limite de usos inválido.";

  return { codigo, tipo, valor, produtoId, minimo, validade, usosMax, ativo: b.ativo !== false };
}

export default rota({
  // Admin: lista de cupons
  GET: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const r = await sql`SELECT c.id::text AS id, c.codigo, c.tipo, c.valor::float8 AS valor,
        c.produto_id::text AS "produtoId", p.nome AS "produtoNome", c.minimo::float8 AS minimo,
        to_char(c.validade, 'YYYY-MM-DD') AS validade, c.usos_max AS "usosMax", c.usos, c.ativo
      FROM cupons c LEFT JOIN produtos p ON p.id = c.produto_id
      ORDER BY c.criado_em DESC`;
    responder(res, 200, r);
  },

  POST: async (req, res) => {
    const b = req.body || {};

    // Público: o cliente testa o cupom na sacola (o desconto é calculado no banco)
    if (req.query.acao === "validar") {
      if (!(await limitar(`cupom:${ip(req)}`, 20, 10))) return falha(res, 429, "Muitas tentativas. Aguarde alguns minutos.");
      const codigo = String(b.codigo || "").trim().toUpperCase();
      if (!/^[A-Z0-9_-]{3,20}$/.test(codigo)) return falha(res, 400, "Cupom inválido");
      const itens = (Array.isArray(b.itens) ? b.itens.slice(0, 30) : [])
        .map((i) => ({ id: Number(i?.id), qtd: Number(i?.qtd) }))
        .filter((i) => Number.isInteger(i.id) && i.id > 0 && Number.isInteger(i.qtd) && i.qtd >= 1 && i.qtd <= 99);
      if (!itens.length) return falha(res, 400, "Sua sacola está vazia.");
      try {
        const r = await sql`SELECT desconto::float8 AS desconto, subtotal::float8 AS subtotal
          FROM calcular_cupom(${codigo}, ${JSON.stringify(itens)}::jsonb)`;
        return responder(res, 200, { codigo, desconto: r[0].desconto, subtotal: r[0].subtotal });
      } catch (e) {
        const m = msgCupom(e);
        if (m) return falha(res, 400, m);
        throw e;
      }
    }

    // Admin: criar cupom
    if (!(await exigirAdmin(req, res))) return;
    const d = valida(b);
    if (typeof d === "string") return falha(res, 400, d);
    try {
      const r = await sql`INSERT INTO cupons (codigo, tipo, valor, produto_id, minimo, validade, usos_max, ativo)
        VALUES (${d.codigo}, ${d.tipo}, ${d.valor}, ${d.produtoId}, ${d.minimo}, ${d.validade}::date, ${d.usosMax}, ${d.ativo})
        RETURNING id::text AS id`;
      responder(res, 201, r[0]);
    } catch (e) {
      if (duplicado(e)) return falha(res, 409, "Já existe um cupom com esse código.");
      if (semProduto(e)) return falha(res, 400, "O produto escolhido não existe mais.");
      throw e;
    }
  },

  // Admin: editar cupom
  PUT: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req);
    if (!id) return falha(res, 400, "Cupom inválido.");
    const d = valida(req.body || {});
    if (typeof d === "string") return falha(res, 400, d);
    try {
      const r = await sql`UPDATE cupons SET codigo = ${d.codigo}, tipo = ${d.tipo}, valor = ${d.valor},
          produto_id = ${d.produtoId}, minimo = ${d.minimo}, validade = ${d.validade}::date,
          usos_max = ${d.usosMax}, ativo = ${d.ativo}
        WHERE id = ${id} RETURNING id`;
      if (!r.length) return falha(res, 404, "Cupom não encontrado.");
      responder(res, 200, { ok: true });
    } catch (e) {
      if (duplicado(e)) return falha(res, 409, "Já existe um cupom com esse código.");
      if (semProduto(e)) return falha(res, 400, "O produto escolhido não existe mais.");
      throw e;
    }
  },

  // Admin: ativar / desativar
  PATCH: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req);
    if (!id || typeof req.body?.ativo !== "boolean") return falha(res, 400, "Dados inválidos.");
    await sql`UPDATE cupons SET ativo = ${req.body.ativo} WHERE id = ${id}`;
    responder(res, 200, { ok: true });
  },

  // Admin: excluir
  DELETE: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req);
    if (!id) return falha(res, 400, "Cupom inválido.");
    await sql`DELETE FROM cupons WHERE id = ${id}`;
    responder(res, 200, { ok: true });
  },
});