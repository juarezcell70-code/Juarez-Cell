import { ok } from "node:assert";
import { sql, apagarImagemInterna } from "./_lib/db.js";
import { rota, responder, falha, exigirAdmin, usuarioAtual, txt, txtLongo, urlImagem } from "./_lib/seguranca.js";

const idDe = (req) => {
  const n = Number(req.query.id);
  return Number.isInteger(n) && n > 0 ? n : null;
};

// Cores / opções do produto: [{ id?, nome, cor, estoque }]
function validaVariacoes(lista) {
  if (lista === undefined || lista === null) return [];
  if (!Array.isArray(lista)) return "Lista de cores inválida.";
  if (lista.length > 30) return "Máximo de 30 cores/opções por produto.";
  const nomes = new Set();
  const saida = [];
  for (const [i, v] of lista.entries()) {
    const nome = txt(v?.nome, 30);
    if (!nome) return `Dê um nome para a cor/opção ${i + 1}.`;
    const chave = nome.toLowerCase();
    if (nomes.has(chave)) return `A cor/opção “${nome}” está repetida.`;
    nomes.add(chave);
    const cor = /^#[0-9a-fA-F]{6}$/.test(String(v?.cor || "")) ? String(v.cor).toLowerCase() : "";
    const estoque = Number(v?.estoque);
    if (!Number.isInteger(estoque) || estoque < 0 || estoque > 100000) return `Estoque inválido em “${nome}”.`;
    const id = Number(v?.id);
    saida.push({ id: Number.isInteger(id) && id > 0 ? id : null, nome, cor, estoque, ordem: i });
  }
  return saida;
}

function valida(b) {
  const nome = txt(b.nome, 120);
  if (nome.length < 2) return "Informe o nome do produto.";
  const preco = Number(b.preco);
  const promo = Number(b.precoPromo || 0);
  if (!Number.isFinite(preco) || preco < 0 || preco > 999999) return "Preço inválido.";
  if (!Number.isFinite(promo) || promo < 0 || (promo > 0 && promo >= preco)) return "O preço promocional deve ser menor que o preço normal.";
  const variacoes = validaVariacoes(b.variacoes);
  if (typeof variacoes === "string") return variacoes;
  const estoque = variacoes.length ? 0 : Number(b.estoque);
  if (!Number.isInteger(estoque) || estoque < 0 || estoque > 100000) return "Estoque inválido.";
  const imagem = urlImagem(b.imagem);
  if (imagem === null) return "Imagem inválida.";

  // Lançamento exclusivo: data opcional (AAAA-MM-DD) para liberar a todos, à meia-noite de Belém
  const lancamento = b.lancamento === true;
  const dataLib = /^\d{4}-\d{2}-\d{2}$/.test(String(b.lancamentoAte || "")) ? b.lancamentoAte : null;
  const lancamentoAte = lancamento && dataLib ? `${dataLib}T00:00:00-03:00` : null;

  return {
    nome,
    marca: txt(b.marca, 40),
    categoria: txt(b.categoria, 40),
    descricao: txtLongo(b.descricao, 1500),
    preco: Math.round(preco * 100) / 100,
    promo: Math.round(promo * 100) / 100,
    estoque,
    destaque: b.destaque === true,
    ativo: b.ativo !== false,
    imagem,
    variacoes,
    lancamento,
    lancamentoAte,
  };
}

export default rota({
  GET: async (req, res) => {
    /* ---- Admin: todos os produtos ---- */
    if (req.query.todos === "1") {
      if (!(await exigirAdmin(req, res))) return;
      const r = await sql`SELECT p.id::text AS id, p.nome, p.marca, p.categoria, p.descricao,
          p.preco::float8 AS preco, p.preco_promo::float8 AS "precoPromo",
          CASE WHEN v.n > 0 THEN v.total ELSE p.estoque END AS estoque,
          p.destaque, p.ativo, p.imagem, COALESCE(v.lista, '[]'::json) AS variacoes,
          p.lancamento, to_char(p.lancamento_ate AT TIME ZONE 'America/Belem', 'YYYY-MM-DD') AS "lancamentoAte",
          (p.lancamento AND (p.lancamento_ate IS NULL OR p.lancamento_ate > now())) AS exclusivo
        FROM produtos p
        LEFT JOIN LATERAL (
          SELECT count(*)::int AS n, COALESCE(sum(estoque), 0)::int AS total,
                 json_agg(json_build_object('id', id, 'nome', nome, 'cor', cor, 'estoque', estoque) ORDER BY ordem, id) AS lista
            FROM produto_variacoes WHERE produto_id = p.id
        ) v ON true
        ORDER BY p.nome`;
      return responder(res, 200, r);
    }

    /* ---- Lançamentos exclusivos: só para quem está logado ---- */
    if (req.query.lancamentos === "1") {
      const u = await usuarioAtual(req);
      if (!u) {
        // Visitante: recebe apenas a QUANTIDADE, nunca os produtos
        const r = await sql`SELECT count(*)::int AS total FROM produtos
          WHERE ativo AND lancamento AND (lancamento_ate IS NULL OR lancamento_ate > now())`;
        return responder(res, 200, { membro: false, total: r[0].total, produtos: [] });
      }
      const r = await sql`SELECT p.id::text AS id, p.nome, p.marca, p.categoria, p.descricao,
          p.preco::float8 AS preco, p.preco_promo::float8 AS "precoPromo",
          CASE WHEN v.n > 0 THEN v.total ELSE p.estoque END AS estoque,
          p.destaque, p.imagem, COALESCE(v.lista, '[]'::json) AS variacoes,
          true AS exclusivo, to_char(p.lancamento_ate AT TIME ZONE 'America/Belem', 'YYYY-MM-DD') AS "lancamentoAte"
        FROM produtos p
        LEFT JOIN LATERAL (
          SELECT count(*)::int AS n, COALESCE(sum(estoque), 0)::int AS total,
                 json_agg(json_build_object('id', id, 'nome', nome, 'cor', cor, 'estoque', estoque) ORDER BY ordem, id) AS lista
            FROM produto_variacoes WHERE produto_id = p.id
        ) v ON true
        WHERE p.ativo AND p.lancamento AND (p.lancamento_ate IS NULL OR p.lancamento_ate > now())
        ORDER BY p.atualizado_em DESC`;
      return responder(res, 200, { membro: true, total: r.length, produtos: r });
    }

    /* ---- Público: vitrine normal (sem os exclusivos) ---- */
    const r = await sql`SELECT p.id::text AS id, p.nome, p.marca, p.categoria, p.descricao,
        p.preco::float8 AS preco, p.preco_promo::float8 AS "precoPromo",
        CASE WHEN v.n > 0 THEN v.total ELSE p.estoque END AS estoque,
        p.destaque, p.imagem, COALESCE(v.lista, '[]'::json) AS variacoes,
        p.lancamento AS novidade
      FROM produtos p
      LEFT JOIN LATERAL (
        SELECT count(*)::int AS n, COALESCE(sum(estoque), 0)::int AS total,
               json_agg(json_build_object('id', id, 'nome', nome, 'cor', cor, 'estoque', estoque) ORDER BY ordem, id) AS lista
          FROM produto_variacoes WHERE produto_id = p.id
      ) v ON true
      WHERE p.ativo AND NOT (p.lancamento AND (p.lancamento_ate IS NULL OR p.lancamento_ate > now()))
      ORDER BY p.nome`;
    res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=60");
    responder(res, 200, r);
  },

  /* ---- Admin: criar produto ---- */
  POST: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const d = valida(req.body || {});
    if (typeof d === "string") return falha(res, 400, d);

    const r = await sql`INSERT INTO produtos (nome, marca, categoria, descricao, preco, preco_promo, estoque,
        destaque, ativo, imagem, lancamento, lancamento_ate)
      VALUES (${d.nome}, ${d.marca}, ${d.categoria}, ${d.descricao}, ${d.preco}, ${d.promo}, ${d.estoque},
        ${d.destaque}, ${d.ativo}, ${d.imagem}, ${d.lancamento}, ${d.lancamentoAte}::timestamptz)
      RETURNING id`;
    const id = r[0].id;
    try {
      if (d.variacoes.length) {
        const novas = d.variacoes.map((v) => ({ ...v, id: null }));
        await sql`SELECT salvar_variacoes(${id}, ${JSON.stringify(novas)}::jsonb)`;
      }
    } catch (e) {
      await sql`DELETE FROM produtos WHERE id = ${id}`;
      throw e;
    }
    responder(res, 201, { id: String(id) });
  },

  /* ---- Admin: editar produto (inclusive cores e lançamento) ---- */
  PUT: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req);
    if (!id) return falha(res, 400, "Produto inválido.");
    const d = valida(req.body || {});
    if (typeof d === "string") return falha(res, 400, d);

    const ant = await sql`SELECT imagem FROM produtos WHERE id = ${id}`;
    if (!ant.length) return falha(res, 404, "Produto não encontrado.");

    await sql.transaction([
      sql`UPDATE produtos SET nome = ${d.nome}, marca = ${d.marca}, categoria = ${d.categoria}, descricao = ${d.descricao},
          preco = ${d.preco}, preco_promo = ${d.promo}, estoque = ${d.estoque}, destaque = ${d.destaque},
          ativo = ${d.ativo}, imagem = ${d.imagem}, lancamento = ${d.lancamento},
          lancamento_ate = ${d.lancamentoAte}::timestamptz, atualizado_em = now()
        WHERE id = ${id}`,
      sql`SELECT salvar_variacoes(${id}, ${JSON.stringify(d.variacoes)}::jsonb)`,
    ]);
    if (ant[0].imagem !== d.imagem) await apagarImagemInterna(ant[0].imagem);
    responder(res, 200, { ok: true });
  },

  /* ---- Admin: +1 / -1 no estoque (só sem cores) ou mostrar/ocultar ---- */
  PATCH: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req);
    if (!id) return falha(res, 400, "Produto inválido.");
    const b = req.body || {};
    if (Number.isInteger(b.estoqueDelta) && Math.abs(b.estoqueDelta) <= 1000) {
      const r = await sql`UPDATE produtos SET estoque = GREATEST(0, estoque + ${b.estoqueDelta}), atualizado_em = now()
        WHERE id = ${id} AND NOT EXISTS (SELECT 1 FROM produto_variacoes WHERE produto_id = ${id})
        RETURNING id`;
      if (!r.length) return falha(res, 400, "Este produto tem cores: ajuste o estoque de cada cor em “Editar”.");
    } else if (typeof b.ativo === "boolean") {
      await sql`UPDATE produtos SET ativo = ${b.ativo}, atualizado_em = now() WHERE id = ${id}`;
    } else {
      return falha(res, 400, "Alteração inválida.");
    }
    responder(res, 200, { ok: true });
  },

  /* ---- Admin: excluir ---- */
  DELETE: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req);
    if (!id) return falha(res, 400, "Produto inválido.");
    const r = await sql`DELETE FROM produtos WHERE id = ${id} RETURNING imagem`;
    if (r[0]) await apagarImagemInterna(r[0].imagem);
    responder(res, 200, { ok: true });
  },
});