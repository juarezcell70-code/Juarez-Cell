export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const MAPA = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"'`]/g, (c) => MAPA[c]);

export const money = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const soDigitos = (v) => String(v ?? "").replace(/\D/g, "");
export const limpar = (v, max = 200) => String(v ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
export const normalizar = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export const temPromo = (p) => Number(p.precoPromo) > 0 && Number(p.precoPromo) < Number(p.preco);
export const precoFinal = (p) => (temPromo(p) ? Number(p.precoPromo) : Number(p.preco) || 0);
export const desconto = (p) => Math.round((1 - p.precoPromo / p.preco) * 100);

export function safeImg(u) {
  const s = String(u || "").trim();
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(s)) return s;
  try { const x = new URL(s); if (x.protocol === "https:") return x.href; } catch {}
  return "";
}

export function safeLink(u, padrao = "#catalogo") {
  const s = String(u || "").trim();
  if (/^#[\w-]{1,40}$/.test(s)) return s;
  try { const x = new URL(s); if (x.protocol === "https:") return x.href; } catch {}
  return padrao;
}

export function gerarCodigo(prefixo) {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const r = crypto.getRandomValues(new Uint8Array(8));
  return `${prefixo}-${Array.from(r, (b) => a[b % a.length]).join("")}`;
}

export function mascaraTel(el) {
  el.addEventListener("input", () => {
    const d = soDigitos(el.value).slice(0, 11);
    let r = d;
    if (d.length > 2) r = `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length > 6) r = `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
    el.value = r;
  });
}

export function toast(msg, tipo = "ok") {
  let box = $("#toasts");
  if (!box) { box = document.createElement("div"); box.id = "toasts"; box.className = "toasts"; document.body.append(box); }
  const t = document.createElement("div");
  t.className = `toast ${tipo}`;
  t.textContent = msg;
  box.append(t);
  requestAnimationFrame(() => t.classList.add("on"));
  setTimeout(() => { t.classList.remove("on"); setTimeout(() => t.remove(), 400); }, 3800);
}

export function dataBR(ts) {
  try { return ts?.toDate ? ts.toDate().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "agora"; }
  catch { return "—"; }
}

export function comprimirImagem(file, max = 1000, qualidade = 0.8) {
  return new Promise((ok, erro) => {
    if (!file || !/^image\/(png|jpe?g|webp)$/.test(file.type)) return erro(new Error("Use uma imagem JPG, PNG ou WEBP."));
    if (file.size > 15 * 1024 * 1024) return erro(new Error("Imagem muito grande (máx. 15 MB)."));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const f = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * f);
      c.height = Math.round(img.height * f);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let out = c.toDataURL("image/webp", qualidade);
      if (!out.startsWith("data:image/webp")) out = c.toDataURL("image/jpeg", qualidade);
      if (out.length > 850000) out = c.toDataURL("image/jpeg", 0.6);
      if (out.length > 850000) return erro(new Error("Imagem pesada demais mesmo após compressão."));
      ok(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); erro(new Error("Não foi possível ler a imagem.")); };
    img.src = url;
  });
}

export const STATUS_PEDIDO = { novo: "Recebida", confirmado: "Confirmada", separado: "Pronta p/ retirada", concluido: "Concluída", cancelado: "Cancelada" };
export const STATUS_ENCOMENDA = { novo: "Recebida", cotacao: "Em cotação", pedido_feito: "Pedido ao fornecedor", chegou: "Chegou na loja", concluido: "Concluída", cancelado: "Cancelada" };
export const PAGAMENTOS = { pix: "Pix", cartao: "Cartão", dinheiro: "Dinheiro" };