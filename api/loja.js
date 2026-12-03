import { sql } from "./_lib/db.js";
import { rota, responder, falha, exigirAdmin, txt, digitos, emailValido } from "./_lib/seguranca.js";

const TIPOS = ["whatsapp", "telefone", "email", "instagram", "facebook", "tiktok", "site"];

const idDe = (req) => {
  const n = Number(req.query.id);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const ordemDe = (v) => {
  const n = Number(v);
  return Number.isInteger(n) ? Math.max(-999, Math.min(999, n)) : 0;
};

// WhatsApp: aceita "(91) 98888-7777" e guarda "5591988887777"
function normalizaZap(v) {
  let d = digitos(v);
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return d.length === 12 || d.length === 13 ? d : null;
}

// Converte o valor digitado para um formato seguro, conforme o tipo do contato
function normalizaContato(tipo, v) {
  const s = String(v || "").trim();
  switch (tipo) {
    case "whatsapp":
      return normalizaZap(s) ?? "WhatsApp inválido: use DDD + número.";
    case "telefone": {
      const d = digitos(s);
      return d.length >= 10 && d.length <= 13 ? d : "Telefone inválido: use DDD + número.";
    }
    case "email": {
      const e = s.toLowerCase();
      return emailValido(e) ? e : "E-mail inválido.";
    }
    case "instagram":
    case "tiktok": {
      const u = s.replace(/^https?:\/\/(www\.)?(instagram\.com|tiktok\.com)\/@?/i, "").replace(/^@/, "").replace(/\/.*$/, "");
      return /^[A-Za-z0-9._]{1,30}$/.test(u) ? u : "Usuário inválido (ex.: juarezcelloficial).";
    }
    case "facebook":
    case "site": {
      try {
        const url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
        if (url.protocol !== "https:" || url.href.length > 200) throw new Error();
        return url.href;
      } catch {
        return "Endereço inválido (use https://...).";
      }
    }
    default:
      return "Tipo de contato inválido.";
  }
}

function validaContato(b) {
  const tipo = TIPOS.includes(b.tipo) ? b.tipo : null;
  if (!tipo) return { erro: "Escolha o tipo de contato." };
  const rotulo = txt(b.rotulo, 40);
  if (rotulo.length < 2) return { erro: "Dê um nome ao contato (ex.: Suporte, Vendas)." };
  const valor = normalizaContato(tipo, b.valor);
  if (/inválid/i.test(valor)) return { erro: valor };
  return { tipo, rotulo, valor, ordem: ordemDe(b.ordem), ativo: b.ativo !== false };
}

function validaLoja(b) {
  const nome = txt(b.nome, 40);
  if (nome.length < 2) return { erro: "Informe o nome da loja (ex.: Matriz, Filial)." };
  const endereco = txt(b.endereco, 200);
  if (endereco.length < 5) return { erro: "Informe o endereço completo da loja." };
  let whatsapp = "";
  if (String(b.whatsapp || "").trim()) {
    whatsapp = normalizaZap(b.whatsapp);
    if (!whatsapp) return { erro: "WhatsApp da loja inválido: use DDD + número." };
  }
  return { nome, endereco, horario: txt(b.horario, 120), whatsapp, ordem: ordemDe(b.ordem), ativo: b.ativo !== false };
}

export default rota({
  // Público: lojas e contatos ativos (rodapé e seção "Nossas lojas")
  GET: async (req, res) => {
    if (req.query.todos === "1") {
      if (!(await exigirAdmin(req, res))) return;
      const [lojas, contatos] = await Promise.all([
        sql`SELECT id::text AS id, nome, endereco, horario, whatsapp, ordem, ativo FROM lojas ORDER BY ordem, id`,
        sql`SELECT id::text AS id, tipo, rotulo, valor, ordem, ativo FROM contatos ORDER BY ordem, id`,
      ]);
      return responder(res, 200, { lojas, contatos });
    }
    const [lojas, contatos] = await Promise.all([
      sql`SELECT id::text AS id, nome, endereco, horario, whatsapp FROM lojas WHERE ativo ORDER BY ordem, id`,
      sql`SELECT id::text AS id, tipo, rotulo, valor FROM contatos WHERE ativo ORDER BY ordem, id`,
    ]);
    res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=120");
    responder(res, 200, { lojas, contatos });
  },

  // Admin: criar (?tipo=loja ou ?tipo=contato)
  POST: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const b = req.body || {};
    if (req.query.tipo === "loja") {
      const d = validaLoja(b);
      if (d.erro) return falha(res, 400, d.erro);
      const r = await sql`INSERT INTO lojas (nome, endereco, horario, whatsapp, ordem, ativo)
        VALUES (${d.nome}, ${d.endereco}, ${d.horario}, ${d.whatsapp}, ${d.ordem}, ${d.ativo}) RETURNING id::text AS id`;
      return responder(res, 201, r[0]);
    }
    if (req.query.tipo === "contato") {
      const d = validaContato(b);
      if (d.erro) return falha(res, 400, d.erro);
      const r = await sql`INSERT INTO contatos (tipo, rotulo, valor, ordem, ativo)
        VALUES (${d.tipo}, ${d.rotulo}, ${d.valor}, ${d.ordem}, ${d.ativo}) RETURNING id::text AS id`;
      return responder(res, 201, r[0]);
    }
    falha(res, 400, "Tipo inválido.");
  },

  // Admin: editar
  PUT: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req);
    if (!id) return falha(res, 400, "Registro inválido.");
    const b = req.body || {};
    if (req.query.tipo === "loja") {
      const d = validaLoja(b);
      if (d.erro) return falha(res, 400, d.erro);
      const r = await sql`UPDATE lojas SET nome = ${d.nome}, endereco = ${d.endereco}, horario = ${d.horario},
          whatsapp = ${d.whatsapp}, ordem = ${d.ordem}, ativo = ${d.ativo}
        WHERE id = ${id} RETURNING id`;
      if (!r.length) return falha(res, 404, "Loja não encontrada.");
      return responder(res, 200, { ok: true });
    }
    if (req.query.tipo === "contato") {
      const d = validaContato(b);
      if (d.erro) return falha(res, 400, d.erro);
      const r = await sql`UPDATE contatos SET tipo = ${d.tipo}, rotulo = ${d.rotulo}, valor = ${d.valor},
          ordem = ${d.ordem}, ativo = ${d.ativo}
        WHERE id = ${id} RETURNING id`;
      if (!r.length) return falha(res, 404, "Contato não encontrado.");
      return responder(res, 200, { ok: true });
    }
    falha(res, 400, "Tipo inválido.");
  },

  // Admin: excluir
  DELETE: async (req, res) => {
    if (!(await exigirAdmin(req, res))) return;
    const id = idDe(req);
    if (!id) return falha(res, 400, "Registro inválido.");
    if (req.query.tipo === "loja") await sql`DELETE FROM lojas WHERE id = ${id}`;
    else if (req.query.tipo === "contato") await sql`DELETE FROM contatos WHERE id = ${id}`;
    else return falha(res, 400, "Tipo inválido.");
    responder(res, 200, { ok: true });
  },
});