import { sql } from "./_lib/db.js";
import { rota, responder, falha, exigirLogin, exigirAdmin, limitar, txt, gerarCodigo, codigoValido } from "./_lib/seguranca.js";

const STATUS = ["novo", "cotacao", "pedido_feito", "chegou", "concluido", "cancelado"];

export default rota({
  GET: async (req, res) => {
    if (req.query.todos === "1") {
      if (!(await exigirAdmin(req, res))) return;
      const r = await sql`SELECT e.codigo, e.produto, e.detalhes, e.qtd, e.obs, e.status, e.valor_orcado::float8 AS "valorOrcado",
          to_char(e.previsao, 'YYYY-MM-DD') AS previsao, e.mensagem_cliente AS "mensagemCliente", e.criado_em AS "criadoEm",
          u.nome AS "clienteNome", u.telefone AS "clienteTelefone", u.email AS "clienteEmail"
        FROM encomendas e LEFT JOIN usuarios u ON u.id = e.usuario_id
        ORDER BY e.criado_em DESC LIMIT 300`;
      return responder(res, 200, r);
    }
    const u = await exigirLogin(req, res); if (!u) return;
    const r = await sql`SELECT codigo, produto, detalhes, qtd, status, valor_orcado::float8 AS "valorOrcado",
        to_char(previsao, 'YYYY-MM-DD') AS previsao, mensagem_cliente AS "mensagemCliente", criado_em AS "criadoEm"
      FROM encomendas WHERE usuario_id = ${u.id} ORDER BY criado_em DESC LIMIT 50`;
    responder(res, 200, r);
  },

  POST: async (req, res) => {
    const u = await exigirLogin(req, res); if (!u) return;
    const b = req.body || {};
    const produto = txt(b.produto, 120), detalhes = txt(b.detalhes, 200), qtd = Number(b.qtd), obs = txt(b.obs, 500);
    if (produto.length < 2) return falha(res, 400, "Informe o produto desejado.");
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 50) return falha(res, 400, "Quantidade entre 1 e 50.");
    if (!(await limitar(`enc:${u.id}`, 5, 10))) return falha(res, 429, "Muitas encomendas seguidas. Aguarde alguns minutos.");
    const codigo = gerarCodigo("EN");
    await sql`INSERT INTO encomendas (codigo, usuario_id, produto, detalhes, qtd, obs) VALUES (${codigo}, ${u.id}, ${produto}, ${detalhes}, ${qtd}, ${obs})`;
    responder(res, 201, { codigo });
  },

  PATCH: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const codigo = String(req.query.codigo || ""), b = req.body || {};
    if (!codigoValido(codigo, "EN") || !STATUS.includes(b.status)) return falha(res, 400, "Dados inválidos.");
    const valor = Number(b.valorOrcado || 0);
    if (!Number.isFinite(valor) || valor < 0 || valor > 999999) return falha(res, 400, "Valor inválido.");
    const previsao = /^\d{4}-\d{2}-\d{2}$/.test(String(b.previsao || "")) ? b.previsao : null;
    await sql`UPDATE encomendas SET status = ${b.status}, valor_orcado = ${Math.round(valor * 100) / 100},
      previsao = ${previsao}::date, mensagem_cliente = ${txt(b.mensagemCliente, 200)}, atualizado_em = now()
      WHERE codigo = ${codigo}`;
    responder(res, 200, { ok: true });
  },

  DELETE: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const codigo = String(req.query.codigo || "");
    if (!codigoValido(codigo, "EN")) return falha(res, 400, "Código inválido.");
    await sql`DELETE FROM encomendas WHERE codigo = ${codigo}`;
    responder(res, 200, { ok: true });
  },
});