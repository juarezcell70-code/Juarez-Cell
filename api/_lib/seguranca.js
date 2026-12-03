import crypto from "node:crypto";
import { sql } from "./db.js";

const PROD = process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";
const COOKIE = "jc_sessao";
const DIAS = 7;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/* ---------- Lista de administradores (variável ADMIN_EMAILS na Vercel) ---------- */
const ADMINS = String(process.env.ADMIN_EMAILS || "")
  .toLowerCase()
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// Admin = papel 'admin' no banco E e-mail presente na lista ADMIN_EMAILS
export const ehAdmin = (u) =>
  !!u && u.papel === "admin" && ADMINS.includes(String(u.email || "").toLowerCase());

/* ---------- Respostas e proteção das rotas ---------- */
export const responder = (res, status, dados) => res.status(status).json(dados);
export const falha = (res, status, msg) => responder(res, status, { erro: msg });

export function rota(metodos) {
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const fn = metodos[req.method];
    if (!fn) return falha(res, 405, "Método não permitido.");
    if (req.method !== "GET") {
      if (!origemValida(req)) return falha(res, 403, "Origem não permitida.");
      if (!String(req.headers["content-type"] || "").startsWith("application/json")) return falha(res, 415, "Formato inválido.");
    }
    try {
      await fn(req, res);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) falha(res, 500, "Erro interno. Tente novamente.");
    }
  };
}

function origemValida(req) {
  const o = req.headers.origin;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (!o || !host) return false;
  try { return new URL(o).host === host; } catch { return false; }
}

export const ip = (req) =>
  String(req.headers["x-real-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0] || "0").trim();

/* ---------- Senhas (scrypt + sal) ---------- */
const scrypt = (s, sal) =>
  new Promise((ok, err) => crypto.scrypt(s, sal, 64, SCRYPT, (e, k) => (e ? err(e) : ok(k))));
const FALSO = "scrypt$" + "0".repeat(32) + "$" + "0".repeat(128);

export async function hashSenha(senha) {
  const sal = crypto.randomBytes(16);
  const h = await scrypt(senha, sal);
  return `scrypt$${sal.toString("hex")}$${h.toString("hex")}`;
}

export async function conferirSenha(senha, salvo) {
  const [alg, sal, h] = String(salvo || FALSO).split("$");
  if (alg !== "scrypt" || !sal || !h) return false;
  const calc = await scrypt(String(senha), Buffer.from(sal, "hex"));
  const ref = Buffer.from(h, "hex");
  return ref.length === calc.length && crypto.timingSafeEqual(ref, calc) && salvo !== undefined;
}

/* ---------- Sessões (cookie HttpOnly + token guardado com hash) ---------- */
const hashToken = (t) => crypto.createHash("sha256").update(t).digest("hex");
const cookie = (valor, idade) =>
  `${COOKIE}=${valor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${idade}${PROD ? "; Secure" : ""}`;

function lerToken(req) {
  const m = String(req.headers.cookie || "").match(/(?:^|;\s*)jc_sessao=([A-Za-z0-9_-]{30,})/);
  return m ? m[1] : null;
}

export async function criarSessao(res, usuarioId) {
  const token = crypto.randomBytes(32).toString("base64url");
  await sql`INSERT INTO sessoes (token_hash, usuario_id, expira_em)
    VALUES (${hashToken(token)}, ${usuarioId}, now() + make_interval(days => ${DIAS}))`;
  res.setHeader("Set-Cookie", cookie(token, DIAS * 86400));
}

export async function encerrarSessao(req, res) {
  const t = lerToken(req);
  if (t) await sql`DELETE FROM sessoes WHERE token_hash = ${hashToken(t)}`;
  res.setHeader("Set-Cookie", cookie("", 0));
}

export async function usuarioAtual(req) {
  const t = lerToken(req);
  if (!t) return null;
  const r = await sql`SELECT u.id, u.nome, u.email, u.telefone, u.papel, u.novidades
    FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
    WHERE s.token_hash = ${hashToken(t)} AND s.expira_em > now() AND u.ativo`;
  return r[0] || null;
}

export async function exigirLogin(req, res) {
  const u = await usuarioAtual(req);
  if (!u) { falha(res, 401, "Faça login para continuar."); return null; }
  return u;
}

export async function exigirAdmin(req, res) {
  const u = await usuarioAtual(req);
  if (!ehAdmin(u)) { falha(res, u ? 403 : 401, "Acesso negado."); return null; }
  return u;
}

/* ---------- Limite de tentativas ---------- */
export async function limitar(chave, max, minutos) {
  if (Math.random() < 0.02) await sql`DELETE FROM limites WHERE criado_em < now() - interval '1 day'`;
  const r = await sql`INSERT INTO limites (chave) VALUES (${chave})
    RETURNING (SELECT count(*) FROM limites
               WHERE chave = ${chave} AND criado_em > now() - make_interval(mins => ${minutos}))::int AS n`;
  return r[0].n < max;
}

/* ---------- Validação ---------- */
export const txt = (v, max) =>
  String(v ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
export const txtLongo = (v, max) =>
  String(v ?? "").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "").trim().slice(0, max);
export const digitos = (v) => String(v ?? "").replace(/\D/g, "");
export const emailValido = (e) => e.length <= 254 && /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e);

export function urlImagem(v) {
  const s = String(v || "").trim();
  if (!s) return "";
  if (/^\/api\/imagens\?id=\d{1,12}$/.test(s)) return s;
  try { const u = new URL(s); if (u.protocol === "https:" && s.length <= 500) return u.href; } catch {}
  return null;
}

export function linkSeguro(v) {
  const s = String(v || "").trim();
  if (!s) return "";
  if (/^#[\w-]{1,40}$/.test(s)) return s;
  try { const u = new URL(s); if (u.protocol === "https:" && s.length <= 300) return u.href; } catch {}
  return null;
}

export function gerarCodigo(prefixo) {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return `${prefixo}-${Array.from(crypto.randomBytes(8), (b) => a[b % 32]).join("")}`;
}

export const codigoValido = (c, prefixo) => new RegExp(`^${prefixo}-[A-Z0-9]{8}$`).test(String(c || ""));