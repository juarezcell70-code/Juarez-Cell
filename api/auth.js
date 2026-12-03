import { sql } from "./_lib/db.js";
import {
  rota, responder, falha, hashSenha, conferirSenha, criarSessao, encerrarSessao,
  usuarioAtual, exigirLogin, limitar, ip, txt, digitos, emailValido, ehAdmin,
} from "./_lib/seguranca.js";

// O papel "admin" só é informado ao navegador se o usuário passar nas DUAS travas
const publico = (u) => ({
  nome: u.nome,
  email: u.email,
  telefone: u.telefone,
  papel: ehAdmin(u) ? "admin" : "cliente",
  novidades: u.novidades,
});

export default rota({
  GET: async (req, res) => {
    const u = await usuarioAtual(req);
    responder(res, 200, { usuario: u ? publico(u) : null });
  },

  POST: async (req, res) => {
    const b = req.body || {};
    switch (req.query.acao) {
      case "cadastro": return cadastro(req, res, b);
      case "login": return login(req, res, b);
      case "sair":
        await encerrarSessao(req, res);
        return responder(res, 200, { ok: true });
      case "perfil": return perfil(req, res, b);
      case "senha": return trocarSenha(req, res, b);
      default: return falha(res, 400, "Ação inválida.");
    }
  },
});

async function cadastro(req, res, b) {
  const nome = txt(b.nome, 80);
  const email = txt(b.email, 254).toLowerCase();
  const telefone = digitos(b.telefone);
  const senha = String(b.senha || "");

  if (nome.length < 2) return falha(res, 400, "Informe seu nome.");
  if (!emailValido(email)) return falha(res, 400, "E-mail inválido.");
  if (telefone.length < 10 || telefone.length > 11) return falha(res, 400, "WhatsApp inválido (use DDD + número).");
  if (senha.length < 8 || senha.length > 100) return falha(res, 400, "A senha precisa ter de 8 a 100 caracteres.");
  if (!(await limitar(`cad:${ip(req)}`, 5, 60))) return falha(res, 429, "Muitos cadastros seguidos. Tente mais tarde.");

  const hash = await hashSenha(senha);
  const r = await sql`INSERT INTO usuarios (nome, email, telefone, senha_hash, novidades)
    VALUES (${nome}, ${email}, ${telefone}, ${hash}, ${b.novidades !== false})
    ON CONFLICT (email) DO NOTHING
    RETURNING id, nome, email, telefone, papel, novidades`;

  if (!r.length) return falha(res, 409, "Este e-mail já está cadastrado. Faça login.");
  await criarSessao(res, r[0].id);
  responder(res, 201, { usuario: publico(r[0]) });
}

async function login(req, res, b) {
  const email = txt(b.email, 254).toLowerCase();
  const senha = String(b.senha || "").slice(0, 100);

  if (!(await limitar(`login:${ip(req)}`, 10, 15)) || !(await limitar(`login:${email}`, 8, 15)))
    return falha(res, 429, "Muitas tentativas. Aguarde 15 minutos.");

  const r = await sql`SELECT id, nome, email, telefone, papel, novidades, senha_hash, ativo
    FROM usuarios WHERE email = ${email}`;
  const u = r[0];
  const ok = await conferirSenha(senha, u?.senha_hash);
  if (!u || !ok || !u.ativo) return falha(res, 401, "E-mail ou senha incorretos.");

  await sql`DELETE FROM sessoes WHERE usuario_id = ${u.id} AND expira_em < now()`;
  await criarSessao(res, u.id);
  responder(res, 200, { usuario: publico(u) });
}

async function perfil(req, res, b) {
  const u = await exigirLogin(req, res);
  if (!u) return;
  const nome = txt(b.nome, 80);
  const telefone = digitos(b.telefone);
  if (nome.length < 2) return falha(res, 400, "Informe seu nome.");
  if (telefone.length < 10 || telefone.length > 11) return falha(res, 400, "WhatsApp inválido.");

  const r = await sql`UPDATE usuarios SET nome = ${nome}, telefone = ${telefone}, novidades = ${b.novidades === true}
    WHERE id = ${u.id} RETURNING id, nome, email, telefone, papel, novidades`;
  responder(res, 200, { usuario: publico(r[0]) });
}

async function trocarSenha(req, res, b) {
  const u = await exigirLogin(req, res);
  if (!u) return;
  if (!(await limitar(`senha:${u.id}`, 5, 15))) return falha(res, 429, "Muitas tentativas. Aguarde.");

  const nova = String(b.nova || "");
  if (nova.length < 8 || nova.length > 100) return falha(res, 400, "A nova senha precisa ter de 8 a 100 caracteres.");

  const r = await sql`SELECT senha_hash FROM usuarios WHERE id = ${u.id}`;
  if (!(await conferirSenha(String(b.atual || ""), r[0]?.senha_hash)))
    return falha(res, 400, "Senha atual incorreta.");

  await sql`UPDATE usuarios SET senha_hash = ${await hashSenha(nova)} WHERE id = ${u.id}`;
  await sql`DELETE FROM sessoes WHERE usuario_id = ${u.id}`;
  await criarSessao(res, u.id);
  responder(res, 200, { ok: true });
}