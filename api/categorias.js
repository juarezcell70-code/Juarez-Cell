import { sql } from "./_lib/db.js";
import { rota, responder, falha, exigirAdmin, txt } from "./_lib/seguranca.js";

const idDe = (req) => {
  const n = Number(req.query.id);
  return Number.isInteger(n) && n > 0 ? n : null;
};

function valida(b) {
  const nome = txt(b.nome, 40);
  if (nome.length < 2) return "O nome da categoria precisa ter pelo menos 2 letras.";
  const ordem = Number(b.ordem);
  return { nome, ordem: Number.isInteger(ordem) ? Math.max(-999, Math.min(999, ordem)) : 0 };
}

const duplicado = (e) => e?.code === "23505" || /duplicate key/i.test(String(e?.message || ""));

export default rota({
  // Público: a loja usa para montar as categorias da vitrine
  GET: async (req, res) => {
    const r = await sql`SELECT c.id::text AS id, c.nome, c.ordem,
        (SELECT count(*) FROM produtos p WHERE p.categoria = c.nome AND p.ativo)::int AS produtos
      FROM categorias c ORDER BY c.ordem, c.nome`;
    if (req.query.todos !== "1") res.setHeader("Cache-Control", "public, s-maxage=20, stale-while-revalidate=60");
    responder(res, 200, r);
  },

  // Admin: criar categoria
  POST: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const d = valida(req.body || {});
    if (typeof d === "string") return falha(res, 400, d);
    try {
      const r = await sql`INSERT INTO categorias (nome, ordem) VALUES (${d.nome}, ${d.ordem}) RETURNING id::text AS id`;
      responder(res, 201, r[0]);
    } catch (e) {
      if (duplicado(e)) return falha(res, 409, "Já existe uma categoria com esse nome.");
      throw e;
    }
  },

  // Admin: renomear / mudar ordem (os produtos acompanham o novo nome)
  PUT: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req);
    if (!id) return falha(res, 400, "Categoria inválida.");
    const d = valida(req.body || {});
    if (typeof d === "string") return falha(res, 400, d);

    const ant = await sql`SELECT nome FROM categorias WHERE id = ${id}`;
    if (!ant.length) return falha(res, 404, "Categoria não encontrada.");
    try {
      await sql.transaction([
        sql`UPDATE categorias SET nome = ${d.nome}, ordem = ${d.ordem} WHERE id = ${id}`,
        sql`UPDATE produtos SET categoria = ${d.nome}, atualizado_em = now() WHERE categoria = ${ant[0].nome}`,
      ]);
      responder(res, 200, { ok: true });
    } catch (e) {
      if (duplicado(e)) return falha(res, 409, "Já existe uma categoria com esse nome.");
      throw e;
    }
  },

  // Admin: excluir (os produtos ficam "sem categoria", não são apagados)
  DELETE: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req);
    if (!id) return falha(res, 400, "Categoria inválida.");
    const ant = await sql`SELECT nome FROM categorias WHERE id = ${id}`;
    if (!ant.length) return falha(res, 404, "Categoria não encontrada.");
    await sql.transaction([
      sql`UPDATE produtos SET categoria = '', atualizado_em = now() WHERE categoria = ${ant[0].nome}`,
      sql`DELETE FROM categorias WHERE id = ${id}`,
    ]);
    responder(res, 200, { ok: true });
  },
});