import { sql } from "./_lib/db.js";
import { rota, responder, falha, exigirAdmin } from "./_lib/seguranca.js";

function assinaturaOk(tipo, b) {
  if (tipo === "image/png") return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (tipo === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (tipo === "image/webp") return b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP";
  return false;
}

export default rota({
  GET: async (req, res) => {
    const id = Number(req.query.id);
    if (!Number.isInteger(id) || id < 1) return falha(res, 400, "Imagem inválida.");
    const r = await sql`SELECT tipo, dados FROM imagens WHERE id = ${id}`;
    if (!r.length) return falha(res, 404, "Imagem não encontrada.");
    const buf = Buffer.from(r[0].dados, "base64");
    res.setHeader("Content-Type", r[0].tipo);
    res.setHeader("Content-Length", buf.length);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.status(200).end(buf);
  },

  POST: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const m = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.dataUrl || ""));
    if (!m) return falha(res, 400, "Formato de imagem inválido.");
    const buf = Buffer.from(m[2], "base64");
    if (buf.length > 1_500_000) return falha(res, 413, "Imagem muito grande.");
    if (!assinaturaOk(m[1], buf)) return falha(res, 400, "O arquivo não é uma imagem válida.");
    const r = await sql`INSERT INTO imagens (tipo, dados) VALUES (${m[1]}, ${buf.toString("base64")}) RETURNING id`;
    responder(res, 201, { url: `/api/imagens?id=${r[0].id}` });
  },
});