import { sql } from "./_lib/db.js";
import { rota, responder, falha, exigirAdmin } from "./_lib/seguranca.js";

const celula = (v) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};

export default rota({
  GET: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const r = await sql`SELECT u.id, u.nome, u.email, u.telefone, u.novidades, u.papel, u.ativo, u.criado_em AS "criadoEm",
        (SELECT count(*) FROM pedidos p WHERE p.usuario_id = u.id)::int AS pedidos
      FROM usuarios u ORDER BY u.criado_em DESC LIMIT 5000`;
    if (req.query.csv === "1") {
      const linhas = r.filter((c) => c.novidades && c.ativo).map((c) => [c.nome, c.email, c.telefone].map(celula).join(";"));
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="clientes-novidades.csv"');
      return res.status(200).send("\uFEFFNome;E-mail;WhatsApp\n" + linhas.join("\n"));
    }
    responder(res, 200, r);
  },

  PATCH: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = Number(req.query.id);
    if (!Number.isInteger(id) || id < 1 || typeof req.body?.ativo !== "boolean") return falha(res, 400, "Dados inválidos.");
    await sql`UPDATE usuarios SET ativo = ${req.body.ativo} WHERE id = ${id} AND papel = 'cliente'`;
    if (!req.body.ativo) await sql`DELETE FROM sessoes WHERE usuario_id = ${id}`;
    responder(res, 200, { ok: true });
  },
});