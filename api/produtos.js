import { sql, apagarImagemInterna } from "./_lib/db.js";
import { rota, responder, falha, exigirAdmin, txt, txtLongo, urlImagem } from "./_lib/seguranca.js";

const idDe = (req) => { const n = Number(req.query.id); return Number.isInteger(n) && n > 0 ? n : null; };

function valida(b) {
  const nome = txt(b.nome, 120);
  if (nome.length < 2) return "Informe o nome do produto.";
  const preco = Number(b.preco), promo = Number(b.precoPromo || 0), estoque = Number(b.estoque);
  if (!Number.isFinite(preco) || preco < 0 || preco > 999999) return "Preço inválido.";
  if (!Number.isFinite(promo) || promo < 0 || (promo > 0 && promo >= preco)) return "O preço promocional deve ser menor que o preço normal.";
  if (!Number.isInteger(estoque) || estoque < 0 || estoque > 100000) return "Estoque inválido.";
  const imagem = urlImagem(b.imagem);
  if (imagem === null) return "Imagem inválida.";
  return {
    nome, marca: txt(b.marca, 40), categoria: txt(b.categoria, 40), descricao: txtLongo(b.descricao, 1500),
    preco: Math.round(preco * 100) / 100, promo: Math.round(promo * 100) / 100, estoque,
    destaque: b.destaque === true, ativo: b.ativo !== false, imagem,
  };
}

export default rota({
  GET: async (req, res) => {
    if (req.query.todos === "1") {
      if (!(await exigirAdmin(req, res))) return;
      const r = await sql`SELECT id::text AS id, nome, marca, categoria, descricao, preco::float8 AS preco,
        preco_promo::float8 AS "precoPromo", estoque, destaque, ativo, imagem FROM produtos ORDER BY nome`;
      return responder(res, 200, r);
    }
    const r = await sql`SELECT id::text AS id, nome, marca, categoria, descricao, preco::float8 AS preco,
      preco_promo::float8 AS "precoPromo", estoque, destaque, imagem FROM produtos WHERE ativo ORDER BY nome`;
    res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=60");
    responder(res, 200, r);
  },

  POST: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const d = valida(req.body || {});
    if (typeof d === "string") return falha(res, 400, d);
    const r = await sql`INSERT INTO produtos (nome, marca, categoria, descricao, preco, preco_promo, estoque, destaque, ativo, imagem)
      VALUES (${d.nome}, ${d.marca}, ${d.categoria}, ${d.descricao}, ${d.preco}, ${d.promo}, ${d.estoque}, ${d.destaque}, ${d.ativo}, ${d.imagem})
      RETURNING id::text AS id`;
    responder(res, 201, r[0]);
  },

  PUT: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req); if (!id) return falha(res, 400, "Produto inválido.");
    const d = valida(req.body || {});
    if (typeof d === "string") return falha(res, 400, d);
    const ant = await sql`SELECT imagem FROM produtos WHERE id = ${id}`;
    if (!ant.length) return falha(res, 404, "Produto não encontrado.");
    await sql`UPDATE produtos SET nome = ${d.nome}, marca = ${d.marca}, categoria = ${d.categoria}, descricao = ${d.descricao},
      preco = ${d.preco}, preco_promo = ${d.promo}, estoque = ${d.estoque}, destaque = ${d.destaque}, ativo = ${d.ativo},
      imagem = ${d.imagem}, atualizado_em = now() WHERE id = ${id}`;
    if (ant[0].imagem !== d.imagem) await apagarImagemInterna(ant[0].imagem);
    responder(res, 200, { ok: true });
  },

  PATCH: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req); if (!id) return falha(res, 400, "Produto inválido.");
    const b = req.body || {};
    if (Number.isInteger(b.estoqueDelta) && Math.abs(b.estoqueDelta) <= 1000)
      await sql`UPDATE produtos SET estoque = GREATEST(0, estoque + ${b.estoqueDelta}), atualizado_em = now() WHERE id = ${id}`;
    else if (typeof b.ativo === "boolean")
      await sql`UPDATE produtos SET ativo = ${b.ativo}, atualizado_em = now() WHERE id = ${id}`;
    else return falha(res, 400, "Alteração inválida.");
    responder(res, 200, { ok: true });
  },

  DELETE: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req); if (!id) return falha(res, 400, "Produto inválido.");
    const r = await sql`DELETE FROM produtos WHERE id = ${id} RETURNING imagem`;
    if (r[0]) await apagarImagemInterna(r[0].imagem);
    responder(res, 200, { ok: true });
  },
});