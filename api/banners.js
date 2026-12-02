import { sql, apagarImagemInterna } from "./_lib/db.js";
import { rota, responder, falha, exigirAdmin, txt, urlImagem, linkSeguro } from "./_lib/seguranca.js";

const idDe = (req) => { const n = Number(req.query.id); return Number.isInteger(n) && n > 0 ? n : null; };

function valida(b) {
  const imagem = urlImagem(b.imagem);
  if (imagem === null) return "Imagem inválida.";
  const link = linkSeguro(b.link);
  if (link === null) return "Link inválido (use #secao ou https://...).";
  const titulo = txt(b.titulo, 80);
  if (!imagem && !titulo) return "Coloque uma imagem ou um título.";
  const ordem = Number(b.ordem);
  return {
    titulo, subtitulo: txt(b.subtitulo, 160), etiqueta: txt(b.etiqueta, 30), botao: txt(b.botaoTexto, 30), link,
    ordem: Number.isInteger(ordem) ? Math.max(-999, Math.min(999, ordem)) : 0, ativo: b.ativo !== false, imagem,
  };
}

export default rota({
  GET: async (req, res) => {
    if (req.query.todos === "1") {
      if (!(await exigirAdmin(req, res))) return;
      const r = await sql`SELECT id::text AS id, titulo, subtitulo, etiqueta, botao_texto AS "botaoTexto", link, ordem, ativo, imagem
        FROM banners ORDER BY ordem, id`;
      return responder(res, 200, r);
    }
    const r = await sql`SELECT id::text AS id, titulo, subtitulo, etiqueta, botao_texto AS "botaoTexto", link, imagem
      FROM banners WHERE ativo ORDER BY ordem, id`;
    res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=120");
    responder(res, 200, r);
  },

  POST: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const d = valida(req.body || {});
    if (typeof d === "string") return falha(res, 400, d);
    const r = await sql`INSERT INTO banners (titulo, subtitulo, etiqueta, botao_texto, link, ordem, ativo, imagem)
      VALUES (${d.titulo}, ${d.subtitulo}, ${d.etiqueta}, ${d.botao}, ${d.link}, ${d.ordem}, ${d.ativo}, ${d.imagem}) RETURNING id::text AS id`;
    responder(res, 201, r[0]);
  },

  PUT: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req); if (!id) return falha(res, 400, "Banner inválido.");
    const d = valida(req.body || {});
    if (typeof d === "string") return falha(res, 400, d);
    const ant = await sql`SELECT imagem FROM banners WHERE id = ${id}`;
    if (!ant.length) return falha(res, 404, "Banner não encontrado.");
    await sql`UPDATE banners SET titulo = ${d.titulo}, subtitulo = ${d.subtitulo}, etiqueta = ${d.etiqueta}, botao_texto = ${d.botao},
      link = ${d.link}, ordem = ${d.ordem}, ativo = ${d.ativo}, imagem = ${d.imagem}, atualizado_em = now() WHERE id = ${id}`;
    if (ant[0].imagem !== d.imagem) await apagarImagemInterna(ant[0].imagem);
    responder(res, 200, { ok: true });
  },

  PATCH: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req); if (!id) return falha(res, 400, "Banner inválido.");
    if (typeof req.body?.ativo !== "boolean") return falha(res, 400, "Alteração inválida.");
    await sql`UPDATE banners SET ativo = ${req.body.ativo}, atualizado_em = now() WHERE id = ${id}`;
    responder(res, 200, { ok: true });
  },

  DELETE: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req); if (!id) return falha(res, 400, "Banner inválido.");
    const r = await sql`DELETE FROM banners WHERE id = ${id} RETURNING imagem`;
    if (r[0]) await apagarImagemInterna(r[0].imagem);
    responder(res, 200, { ok: true });
  },
});