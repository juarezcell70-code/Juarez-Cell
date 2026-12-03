import { LOJA } from "./config.js";
import { api } from "./api.js";
import {
  $, $$, esc, money, safeImg, safeLink, limpar, soDigitos, normalizar, mascaraTel, toast,
  precoFinal, temPromo, desconto, STATUS_PEDIDO, STATUS_ENCOMENDA, dataBR,
} from "./utils.js";

const ICONE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/></svg>`;
const ETAPAS_P = ["novo", "confirmado", "separado", "concluido"];
const ETAPAS_E = ["novo", "cotacao", "pedido_feito", "chegou", "concluido"];

let produtos = [];
let categorias = [];
let usuario = null;
let aposLogin = null;
let cupom = null; // { codigo, desconto } — o valor vem sempre do servidor
const filtro = { cat: "Todos", busca: "", ordem: "relevancia" };

/* ===== ARMAZENAMENTO LOCAL ===== */
const ler = (k, p) => { try { return JSON.parse(localStorage.getItem(k)) ?? p; } catch { return p; } };
const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };

let sacola = ler("jc_sacola", []);
if (!Array.isArray(sacola)) sacola = [];
sacola = sacola
  .filter((i) => i && /^\d{1,12}$/.test(String(i.id)) && Number.isInteger(i.qtd) && i.qtd > 0)
  .map((i) => ({
    id: String(i.id),
    variacao: Number.isInteger(i.variacao) && i.variacao > 0 ? i.variacao : null,
    qtd: Math.min(99, i.qtd),
  }))
  .slice(0, 30);
const salvarSacola = () => gravar("jc_sacola", sacola);
const chaveItem = (id, variacao) => `${id}:${variacao ?? ""}`;

/* ===== UTILIDADES ===== */
const temVariacoes = (p) => Array.isArray(p.variacoes) && p.variacoes.length > 0;
const corValida = (c) => /^#[0-9a-fA-F]{6}$/.test(String(c || ""));
function pintarCores(raiz = document) {
  // As cores são aplicadas via JavaScript (a política de segurança bloqueia estilos no HTML)
  $$("[data-cor]", raiz).forEach((el) => {
    if (corValida(el.dataset.cor)) el.style.background = el.dataset.cor;
    else el.classList.add("sem-cor");
  });
}

/* ===== ENTRADA ===== */
function intro() {
  const el = $("#intro");
  const liberar = () => document.body.classList.remove("travado");
  let visto = false;
  try { visto = sessionStorage.getItem("jc_intro") === "1"; } catch { }
  if (!el) return liberar();
  if (visto || matchMedia("(prefers-reduced-motion: reduce)").matches) { el.remove(); return liberar(); }
  try { sessionStorage.setItem("jc_intro", "1"); } catch { }
  setTimeout(() => {
    el.classList.add("sair");
    liberar();
    setTimeout(() => el.remove(), 1100);
  }, 2700);
}

function preencherLoja() {
  const zap = `https://wa.me/${soDigitos(LOJA.whatsapp)}`;
  $$("[data-zap]").forEach((a) => { a.href = zap; a.target = "_blank"; a.rel = "noopener"; });
  $$("[data-info]").forEach((el) => { el.textContent = LOJA[el.dataset.info] || ""; });
  const ig = $("[data-insta]");
  if (ig) {
    ig.href = `https://instagram.com/${encodeURIComponent(LOJA.instagram)}`;
    ig.textContent = "@" + LOJA.instagram;
  }
  $("#ano").textContent = new Date().getFullYear();
}

/* ===== DADOS ===== */
async function carregar() {
  $("#grade").innerHTML = Array(8).fill('<div class="card esqueleto"></div>').join("");
  const [p, b, c] = await Promise.allSettled([api("/api/produtos"), api("/api/banners"), api("/api/categorias")]);
  if (p.status === "fulfilled") produtos = p.value;
  else toast("Não foi possível carregar a vitrine agora.", "erro");
  if (c.status === "fulfilled") categorias = c.value;
  montarBanners(b.status === "fulfilled" ? b.value : []);
  montarCategorias();
  montarTrilhos();
  renderCatalogo();
  renderSacola();
}

/* ===== BANNERS ===== */
const BANNERS_PADRAO = [
  { etiqueta: "Lançamentos", titulo: "Os smartphones que você procura", subtitulo: "Modelos novos, garantia e o atendimento que você já conhece.", botaoTexto: "Ver produtos", link: "#catalogo" },
  { etiqueta: "Acessórios", titulo: "Proteja e turbine seu celular", subtitulo: "Capinhas, películas, carregadores, fones e muito mais.", botaoTexto: "Ver categorias", link: "#categorias" },
  { etiqueta: "Não achou?", titulo: "A gente encomenda para você", subtitulo: "Peça pelo site e acompanhe tudo pela sua conta.", botaoTexto: "Fazer encomenda", link: "#encomenda" },
];
let carIdx = 0;
let carTimer = null;

function montarBanners(lista) {
  const dados = lista.length ? lista : BANNERS_PADRAO;
  $("#slides").innerHTML = dados.map((b, i) => {
    const img = safeImg(b.imagem);
    const temTexto = b.titulo || b.subtitulo || b.botaoTexto;
    return `<div class="slide ${temTexto ? "" : "so-img"}" aria-label="${i + 1} de ${dados.length}">
      ${img
        ? `<img class="slide-img" src="${esc(img)}" alt="${esc(b.titulo || "Banner Juarez Cell")}" ${i ? 'loading="lazy"' : ""}>`
        : `<div class="slide-arte"><span></span><span></span><span></span><i></i></div>`}
      ${temTexto ? `<div class="slide-txt">
        ${b.etiqueta ? `<span class="eyebrow">${esc(b.etiqueta)}</span>` : ""}
        ${b.titulo ? `<h2>${esc(b.titulo)}</h2>` : ""}
        ${b.subtitulo ? `<p>${esc(b.subtitulo)}</p>` : ""}
        ${b.botaoTexto ? `<a class="btn btn-teal" href="${esc(safeLink(b.link))}">${esc(b.botaoTexto)} →</a>` : ""}
      </div>` : ""}
    </div>`;
  }).join("");
  $("#dots").innerHTML = dados.map((_, i) => `<button data-i="${i}" aria-label="Banner ${i + 1}"></button>`).join("");
  $("#car-prev").hidden = dados.length < 2;
  $("#car-next").hidden = dados.length < 2;
  irPara(0);
}

function irPara(i) {
  const s = $$("#slides .slide");
  const d = $$("#dots button");
  if (!s.length) return;
  carIdx = (i + s.length) % s.length;
  s.forEach((el, k) => el.classList.toggle("ativo", k === carIdx));
  d.forEach((el, k) => el.classList.toggle("ativo", k === carIdx));
  clearTimeout(carTimer);
  if (s.length > 1) carTimer = setTimeout(() => irPara(carIdx + 1), 6000);
}

function ligarCarrossel() {
  const c = $("#carrossel");
  $("#car-prev").addEventListener("click", () => irPara(carIdx - 1));
  $("#car-next").addEventListener("click", () => irPara(carIdx + 1));
  $("#dots").addEventListener("click", (e) => {
    const b = e.target.closest("[data-i]");
    if (b) irPara(Number(b.dataset.i));
  });
  c.addEventListener("mouseenter", () => clearTimeout(carTimer));
  c.addEventListener("mouseleave", () => irPara(carIdx));
  let x0 = null;
  c.addEventListener("pointerdown", (e) => { x0 = e.clientX; });
  c.addEventListener("pointerup", (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 50) irPara(carIdx + (dx < 0 ? 1 : -1));
  });
}

/* ===== VITRINE ===== */
function montarCategorias() {
  const nomes = categorias.map((c) => c.nome);
  if (filtro.cat !== "Todos" && !nomes.includes(filtro.cat)) filtro.cat = "Todos";
  const cont = (c) => (c === "Todos" ? produtos.length : produtos.filter((p) => p.categoria === c).length);
  const lista = ["Todos", ...nomes];
  $("#chips").innerHTML = lista.map((c) => {
    const n = cont(c);
    return `<button class="chip ${filtro.cat === c ? "ativo" : ""}" data-cat="${esc(c)}"><strong>${esc(c)}</strong><small>${n} ${n === 1 ? "produto" : "produtos"}</small></button>`;
  }).join("");
  $("#filtro-cat").innerHTML = lista
    .map((c) => `<option value="${esc(c)}" ${filtro.cat === c ? "selected" : ""}>${c === "Todos" ? "Todas as categorias" : esc(c)}</option>`)
    .join("");
}

function card(p) {
  const img = safeImg(p.imagem);
  const est = Number(p.estoque) || 0;
  const cores = temVariacoes(p)
    ? `<div class="mini-cores">${p.variacoes.slice(0, 6).map((v) => `<i data-cor="${esc(v.cor)}" title="${esc(v.nome)}"></i>`).join("")}${p.variacoes.length > 6 ? `<em>+${p.variacoes.length - 6}</em>` : ""}</div>`
    : "";
  return `<article class="card reveal" data-id="${esc(p.id)}">
    <button class="card-img" data-acao="ver" aria-label="Ver ${esc(p.nome)}">
      ${img ? `<img src="${esc(img)}" alt="${esc(p.nome)}" loading="lazy">` : `<span class="ph">${ICONE}</span>`}
      ${temPromo(p) ? `<span class="tag tag-promo">-${desconto(p)}%</span>` : ""}
      ${est <= 0 ? `<span class="tag tag-esg">Sob encomenda</span>` : est <= 2 ? `<span class="tag tag-ult">Últimas unidades</span>` : ""}
    </button>
    <div class="card-body">
      <small>${esc(p.marca || p.categoria || "")}</small>
      <h3>${esc(p.nome)}</h3>
      ${cores}
      <div class="preco">${temPromo(p) ? `<s>${money(p.preco)}</s>` : ""}<strong>${money(precoFinal(p))}</strong></div>
      ${est <= 0
      ? `<button class="btn btn-line" data-acao="encomendar">Encomendar</button>`
      : `<button class="btn btn-teal" data-acao="add">${temVariacoes(p) ? "Escolher cor" : "Reservar"}</button>`}
    </div>
  </article>`;
}

function montarTrilhos() {
  const dest = produtos.filter((p) => p.destaque);
  const ofer = produtos.filter(temPromo);
  $("#destaques").innerHTML = dest.map(card).join("");
  $("#lista-ofertas").innerHTML = ofer.map(card).join("");
  $("#destaques-sec").hidden = !dest.length;
  $("#ofertas").hidden = !ofer.length;
  pintarCores($("#destaques"));
  pintarCores($("#lista-ofertas"));
  observar();
}

function renderCatalogo() {
  const b = normalizar(filtro.busca);
  const lista = produtos.filter((p) =>
    (filtro.cat === "Todos" || p.categoria === filtro.cat) &&
    (!b || normalizar(`${p.nome} ${p.marca || ""} ${p.categoria || ""} ${(p.variacoes || []).map((v) => v.nome).join(" ")}`).includes(b)));
  const ord = {
    menor: (x, y) => precoFinal(x) - precoFinal(y),
    maior: (x, y) => precoFinal(y) - precoFinal(x),
    nome: (x, y) => String(x.nome).localeCompare(String(y.nome)),
    relevancia: (x, y) => ((y.estoque > 0) - (x.estoque > 0)) || ((y.destaque === true) - (x.destaque === true)),
  };
  lista.sort(ord[filtro.ordem] || ord.relevancia);
  $("#grade").innerHTML = lista.map(card).join("");
  $("#vazio").hidden = lista.length > 0;
  $("#contagem").textContent = `${lista.length} ${lista.length === 1 ? "produto" : "produtos"}`;
  pintarCores($("#grade"));
  observar();
}

/* ===== JANELA DO PRODUTO (com escolha de cor) ===== */
function abrirProduto(p) {
  const img = safeImg(p.imagem);
  const vars = temVariacoes(p) ? p.variacoes : [];
  let escolhida = vars.find((v) => v.estoque > 0) || null;
  let q = 1;

  const estoqueAtual = () => (vars.length ? (escolhida ? escolhida.estoque : 0) : Number(p.estoque) || 0);
  const totalEst = Number(p.estoque) || 0;

  $("#dlg-produto-corpo").innerHTML = `<div class="prod-det">
    <div class="foto">${img ? `<img src="${esc(img)}" alt="${esc(p.nome)}">` : `<span class="ph grande">${ICONE}</span>`}
      ${temPromo(p) ? `<span class="tag tag-promo">-${desconto(p)}%</span>` : ""}</div>
    <div class="info">
      <button class="fechar" data-fechar-dlg aria-label="Fechar">×</button>
      <span class="eyebrow">${esc(p.marca || p.categoria || "Juarez Cell")}</span>
      <h2>${esc(p.nome)}</h2>
      <div class="preco">${temPromo(p) ? `<s>${money(p.preco)}</s>` : ""}<strong>${money(precoFinal(p))}</strong></div>
      <span class="estoque-info" id="dlg-estoque"></span>
      ${vars.length ? `<div class="cores-escolha">
        <p class="cores-titulo">Cor / opção: <b id="dlg-cor-nome">—</b></p>
        <div class="cores-lista">${vars.map((v) => `<button class="cor-opcao" data-var="${v.id}" ${v.estoque <= 0 ? "disabled" : ""}>
          <i data-cor="${esc(v.cor)}"></i><span>${esc(v.nome)}</span><small>${v.estoque > 0 ? `${v.estoque} un.` : "esgotado"}</small>
        </button>`).join("")}</div>
      </div>` : ""}
      ${p.descricao ? `<p class="desc">${esc(p.descricao)}</p>` : ""}
      <div class="comprar">${totalEst > 0
      ? `<div class="qtd"><button data-q="-1" aria-label="Diminuir">−</button><span id="dlg-qtd">1</span><button data-q="1" aria-label="Aumentar">+</button></div><button class="btn btn-teal" id="dlg-add">Reservar agora</button>`
      : `<button class="btn btn-ink" id="dlg-enc">Encomendar este produto</button>`}</div>
      <ul class="selos"><li>Retire na loja</li><li>Garantia</li><li>Atendimento no WhatsApp</li></ul>
    </div></div>`;

  const dlg = $("#dlg-produto");
  pintarCores(dlg);

  const atualizar = () => {
    const est = estoqueAtual();
    q = Math.max(1, Math.min(q, est || 1));
    if ($("#dlg-qtd")) $("#dlg-qtd").textContent = q;
    if ($("#dlg-cor-nome")) $("#dlg-cor-nome").textContent = escolhida ? escolhida.nome : "escolha abaixo";
    $$(".cor-opcao", dlg).forEach((b) => b.classList.toggle("ativo", escolhida && Number(b.dataset.var) === escolhida.id));
    const info = $("#dlg-estoque");
    if (totalEst <= 0) { info.className = "estoque-info zero"; info.textContent = "Sem estoque no momento — encomendamos para você"; }
    else if (vars.length && !escolhida) { info.className = "estoque-info pouco"; info.textContent = "Escolha uma cor para ver a disponibilidade"; }
    else if (est <= 2) { info.className = "estoque-info pouco"; info.textContent = `Restam apenas ${est} unidade${est > 1 ? "s" : ""}`; }
    else { info.className = "estoque-info ok"; info.textContent = "Disponível na loja"; }
    if ($("#dlg-add")) $("#dlg-add").disabled = vars.length > 0 && !escolhida;
  };

  $$(".cor-opcao", dlg).forEach((b) => b.addEventListener("click", () => {
    escolhida = vars.find((v) => v.id === Number(b.dataset.var)) || null;
    atualizar();
  }));
  $$("[data-q]", dlg).forEach((b) => b.addEventListener("click", () => {
    q = Math.max(1, Math.min(estoqueAtual() || 1, q + Number(b.dataset.q)));
    atualizar();
  }));
  $("#dlg-add")?.addEventListener("click", () => {
    if (adicionar(p, q, escolhida ? escolhida.id : null)) dlg.close();
  });
  $("#dlg-enc")?.addEventListener("click", () => { dlg.close(); encomendarProduto(p); });

  atualizar();
  dlg.showModal();
}

/* ===== SACOLA ===== */
function adicionar(p, q, variacao = null) {
  if ((Number(p.estoque) || 0) <= 0) { encomendarProduto(p); return false; }
  let est = Number(p.estoque) || 0;
  let nomeVar = "";
  if (temVariacoes(p)) {
    const v = p.variacoes.find((x) => x.id === variacao);
    if (!v) { abrirProduto(p); return false; }
    est = v.estoque;
    nomeVar = ` (${v.nome})`;
  } else variacao = null;

  const item = sacola.find((i) => chaveItem(i.id, i.variacao) === chaveItem(p.id, variacao));
  const atual = item ? item.qtd : 0;
  const nova = Math.min(est, atual + q, 99);
  if (nova === atual) { toast(`Só temos ${est} unidade(s) de ${p.nome}${nomeVar}.`, "erro"); return false; }
  if (item) item.qtd = nova;
  else {
    if (sacola.length >= 30) { toast("Limite de itens atingido.", "erro"); return false; }
    sacola.push({ id: p.id, variacao, qtd: nova });
  }
  sacolaMudou();
  toast(`${p.nome}${nomeVar} adicionado à sacola`);
  const b = $("#abrir-sacola");
  b.classList.remove("pulsar");
  void b.offsetWidth;
  b.classList.add("pulsar");
  return true;
}

function linhasSacola() {
  return sacola.map((i) => {
    const p = produtos.find((x) => x.id === i.id);
    if (!p) return null;
    let est = Number(p.estoque) || 0;
    let v = null;
    if (temVariacoes(p)) {
      v = p.variacoes.find((x) => x.id === i.variacao);
      if (!v) return null;
      est = v.estoque;
    } else if (i.variacao) return null;
    if (est <= 0) return null;
    return { ...i, p, v, qtd: Math.min(i.qtd, est), est };
  }).filter(Boolean);
}

function calcularTotais() {
  const linhas = linhasSacola();
  const subtotal = linhas.reduce((s, l) => s + precoFinal(l.p) * l.qtd, 0);
  const desc = cupom ? Math.min(cupom.desconto, subtotal) : 0;
  return { linhas, subtotal, desc, total: Math.max(0, subtotal - desc) };
}

function renderSacola() {
  const { linhas, subtotal, desc, total } = calcularTotais();
  $("#qtd-sacola").textContent = linhas.reduce((s, l) => s + l.qtd, 0);
  $("#sacola-itens").innerHTML = linhas.length
    ? linhas.map((l) => {
      const img = safeImg(l.p.imagem);
      return `<div class="item-s" data-sid="${esc(chaveItem(l.id, l.variacao))}">
          <div class="thumb">${img ? `<img src="${esc(img)}" alt="">` : ICONE}</div>
          <div><h4>${esc(l.p.nome)}</h4>
            ${l.v ? `<span class="var-tag"><i data-cor="${esc(l.v.cor)}"></i>${esc(l.v.nome)}</span>` : ""}
            <small>${money(precoFinal(l.p))} cada</small>
            <div class="qtd"><button data-sq="-1" aria-label="Diminuir">−</button><span>${l.qtd}</span><button data-sq="1" aria-label="Aumentar">+</button></div></div>
          <div class="item-dir"><strong>${money(precoFinal(l.p) * l.qtd)}</strong><button class="remover" data-srem>Remover</button></div>
        </div>`;
    }).join("")
    : `<div class="sacola-vazia"><span class="ph">${ICONE}</span><p>Sua sacola está vazia.</p><a href="#catalogo" class="btn btn-line" data-fechar-sacola>Ver produtos</a></div>`;
  pintarCores($("#sacola-itens"));

  $("#sacola-subtotal").textContent = money(subtotal);
  $("#linha-desconto").hidden = !desc;
  $("#sacola-desconto").textContent = `- ${money(desc)}`;
  $("#sacola-total").textContent = money(total);
  $("#cupom-form").hidden = !!cupom;
  $("#cupom-ok").hidden = !cupom;
  $("#cupom-nome").textContent = cupom ? cupom.codigo : "";
  $("#sacola-rodape").hidden = !linhas.length;
}

// Sempre que a sacola muda: salva, redesenha e confere o cupom de novo no servidor
let revalidarTimer = null;
function sacolaMudou() {
  salvarSacola();
  renderSacola();
  if (!cupom) return;
  clearTimeout(revalidarTimer);
  revalidarTimer = setTimeout(() => validarCupom(cupom.codigo, true), 400);
}

/* ===== CUPOM ===== */
async function validarCupom(codigo, silencioso = false) {
  const { linhas } = calcularTotais();
  if (!linhas.length) { cupom = null; renderSacola(); return; }
  try {
    const r = await api("/api/cupons?acao=validar", {
      metodo: "POST",
      dados: { codigo, itens: linhas.map((l) => ({ id: Number(l.p.id), qtd: l.qtd })) },
    });
    cupom = { codigo: r.codigo, desconto: r.desconto };
    renderSacola();
    if (!silencioso) toast(`Cupom aplicado: -${money(r.desconto)}`);
  } catch (err) {
    const tinha = !!cupom;
    cupom = null;
    renderSacola();
    if (!silencioso || tinha) toast(err.message, "erro");
  }
}

async function aplicarCupom() {
  const inp = $("#cupom-codigo");
  const codigo = inp.value.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,20}$/.test(codigo)) return erroCampo(inp, "Digite um código de cupom válido.");
  const btn = $("#cupom-aplicar");
  btn.disabled = true;
  btn.textContent = "...";
  await validarCupom(codigo);
  btn.disabled = false;
  btn.textContent = "Aplicar";
  if (cupom) inp.value = "";
}

function abrirSacola() {
  $("#sacola-ok").hidden = true;
  $("#sacola-corpo").hidden = false;
  renderSacola();
  $("#sacola").classList.add("aberta");
  $("#sacola").setAttribute("aria-hidden", "false");
  document.body.classList.add("sem-rolar");
}

function fecharSacola() {
  $("#sacola").classList.remove("aberta");
  $("#sacola").setAttribute("aria-hidden", "true");
  document.body.classList.remove("sem-rolar");
}

/* ===== CONTA DO CLIENTE ===== */
async function carregarUsuario() {
  try { usuario = (await api("/api/auth")).usuario; } catch { usuario = null; }
  atualizarConta();
}

function atualizarConta() {
  // Botão do painel: só aparece se o SERVIDOR confirmar que é administrador
  $("#btn-admin").hidden = usuario?.papel !== "admin";
  $("#btn-conta span").textContent = usuario ? usuario.nome.split(" ")[0] : "Entrar";
  $("#btn-conta").classList.toggle("logado", !!usuario);
  const msg = usuario
    ? `Pedido em nome de <b>${esc(usuario.nome)}</b> · ${esc(usuario.email)}`
    : `Para concluir, entre ou crie sua conta (leva menos de 1 minuto).`;
  $("#reserva-quem").innerHTML = msg;
  $("#enc-quem").innerHTML = msg;
}

function exigirConta(acao) {
  if (usuario) return true;
  aposLogin = acao;
  abrirConta("login");
  toast("Entre ou crie sua conta para continuar.");
  return false;
}

const formLogin = `<form class="conta-form" id="f-login" novalidate>
  <label class="campo">E-mail<input name="email" type="email" autocomplete="email" maxlength="254" required></label>
  <label class="campo">Senha<input name="senha" type="password" autocomplete="current-password" maxlength="100" required></label>
  <button class="btn btn-teal full" type="submit">Entrar</button>
</form>`;

const formCadastro = `<form class="conta-form" id="f-cadastro" novalidate>
  <label class="campo">Nome completo<input name="nome" maxlength="80" autocomplete="name" required></label>
  <label class="campo">E-mail<input name="email" type="email" autocomplete="email" maxlength="254" required></label>
  <label class="campo">WhatsApp<input name="telefone" type="tel" placeholder="(91) 99999-9999" autocomplete="tel" required></label>
  <label class="campo">Senha (mínimo 8 caracteres)<input name="senha" type="password" autocomplete="new-password" minlength="8" maxlength="100" required></label>
  <label class="check-linha"><input type="checkbox" name="novidades" checked> Quero receber novidades, ofertas e cupons da Juarez Cell</label>
  <button class="btn btn-teal full" type="submit">Criar minha conta</button>
  <p class="nota">Seus dados são usados apenas para seus pedidos e contato da loja.</p>
</form>`;

function abrirConta(aba = "login") {
  const c = $("#conta-corpo");
  if (!usuario) {
    c.innerHTML = `<div class="conta">
      <button class="fechar" data-fechar-conta aria-label="Fechar">×</button>
      <div><span class="eyebrow">Juarez Cell</span><h2>${aba === "cadastro" ? "Crie sua conta" : "Bem-vindo de volta"}</h2></div>
      <div class="conta-abas">
        <button data-aba="login" class="${aba === "login" ? "ativo" : ""}">Entrar</button>
        <button data-aba="cadastro" class="${aba === "cadastro" ? "ativo" : ""}">Criar conta</button>
      </div>
      ${aba === "cadastro" ? formCadastro : formLogin}
    </div>`;
  } else {
    c.innerHTML = `<div class="conta">
      <button class="fechar" data-fechar-conta aria-label="Fechar">×</button>
      <div><span class="eyebrow">Minha conta</span><h2>Olá, ${esc(usuario.nome.split(" ")[0])}!</h2><small>${esc(usuario.email)}</small></div>
      ${usuario.papel === "admin" ? `<a class="btn btn-teal full" href="admin.html">🛡 Acessar painel administrativo</a>` : ""}
      <div class="conta-abas">
        <button data-aba-conta="pedidos" class="ativo">Meus pedidos</button>
        <button data-aba-conta="dados">Meus dados</button>
      </div>
      <div id="conta-pedidos" class="conta-lista"><p class="aviso">Carregando...</p></div>
      <div id="conta-dados" hidden>
        <form class="conta-form" id="f-perfil" novalidate>
          <label class="campo">Nome<input name="nome" maxlength="80" value="${esc(usuario.nome)}" required></label>
          <label class="campo">WhatsApp<input name="telefone" type="tel" value="${esc(usuario.telefone)}" required></label>
          <label class="check-linha"><input type="checkbox" name="novidades" ${usuario.novidades ? "checked" : ""}> Receber novidades, ofertas e cupons</label>
          <button class="btn btn-ink full" type="submit">Salvar dados</button>
        </form>
        <form class="conta-form" id="f-senha" novalidate>
          <h4>Alterar senha</h4>
          <label class="campo">Senha atual<input name="atual" type="password" autocomplete="current-password" maxlength="100" required></label>
          <label class="campo">Nova senha<input name="nova" type="password" autocomplete="new-password" minlength="8" maxlength="100" required></label>
          <button class="btn btn-line full" type="submit">Alterar senha</button>
        </form>
      </div>
      <button class="btn btn-line full" data-sair>Sair da conta</button>
    </div>`;
    carregarMeusPedidos();
  }
  $$("#conta-corpo input[type=tel]").forEach(mascaraTel);
  const dlg = $("#dlg-conta");
  if (!dlg.open) dlg.showModal();
}

async function carregarMeusPedidos() {
  const box = $("#conta-pedidos");
  if (!box) return;
  try {
    const [ps, es] = await Promise.all([api("/api/pedidos"), api("/api/encomendas")]);
    const todos = [
      ...ps.map((p) => ({ ...p, tipo: "pedido" })),
      ...es.map((e) => ({ ...e, tipo: "encomenda" })),
    ].sort((a, b) => new Date(b.criadoEm) - new Date(a.criadoEm));
    box.innerHTML = todos.map(miniPedido).join("") || `<p class="aviso">Você ainda não fez pedidos.</p>`;
    requestAnimationFrame(() => $$("[data-prog]", box).forEach((el) => { el.style.width = el.dataset.prog + "%"; }));
  } catch (e) {
    box.innerHTML = `<p class="aviso">${esc(e.message)}</p>`;
  }
}

function miniPedido(x) {
  const ehPedido = x.tipo === "pedido";
  const mapa = ehPedido ? STATUS_PEDIDO : STATUS_ENCOMENDA;
  const etapas = ehPedido ? ETAPAS_P : ETAPAS_E;
  const prog = x.status === "cancelado" ? 0 : Math.round(((etapas.indexOf(x.status) + 1) / etapas.length) * 100);
  const desc = ehPedido
    ? (x.itens || []).map((i) => `${Number(i.qtd)}× ${esc(i.nome)}${i.variacao ? ` (${esc(i.variacao)})` : ""}`).join(", ")
    : `${Number(x.qtd)}× ${esc(x.produto)}${x.detalhes ? ` (${esc(x.detalhes)})` : ""}`;
  return `<article class="mini-ped">
    <header><div><strong>${esc(x.codigo)}</strong><small> · ${ehPedido ? "Reserva" : "Encomenda"} · ${esc(dataBR(x.criadoEm))}</small></div>
      <span class="selo-st ${esc(x.status)}">${esc(mapa[x.status] || x.status)}</span></header>
    <p>${desc}</p>
    ${ehPedido
      ? `<b>${money(x.total)}</b>${Number(x.desconto) > 0 ? ` <small>(cupom ${esc(x.cupom)}: -${money(x.desconto)})</small>` : ""}`
      : Number(x.valorOrcado) > 0 ? `<b>Valor: ${money(x.valorOrcado)}</b>` : ""}
    ${!ehPedido && x.previsao ? `<small>Previsão de chegada: ${esc(String(x.previsao).split("-").reverse().join("/"))}</small>` : ""}
    ${x.mensagemCliente ? `<p class="res-msg">💬 ${esc(x.mensagemCliente)}</p>` : ""}
    <div class="barra-prog"><i data-prog="${prog}"></i></div>
  </article>`;
}

function aoEntrar(msg) {
  atualizarConta();
  $("#dlg-conta").close();
  if (usuario.papel === "admin") toast("Bem-vindo! Use o botão “Painel” no topo para administrar a loja.");
  else toast(msg || `Olá, ${usuario.nome.split(" ")[0]}!`);
  const acao = aposLogin;
  aposLogin = null;
  if (acao) acao();
}

async function enviarFormConta(e) {
  e.preventDefault();
  const f = e.target;
  const d = Object.fromEntries(new FormData(f));
  const btn = f.querySelector("[type=submit]");
  btn.disabled = true;
  try {
    if (f.id === "f-login") {
      usuario = (await api("/api/auth?acao=login", { metodo: "POST", dados: { email: d.email, senha: d.senha } })).usuario;
      aoEntrar();
    } else if (f.id === "f-cadastro") {
      if (String(d.senha).length < 8) throw new Error("A senha precisa ter pelo menos 8 caracteres.");
      usuario = (await api("/api/auth?acao=cadastro", {
        metodo: "POST",
        dados: { nome: d.nome, email: d.email, telefone: d.telefone, senha: d.senha, novidades: f.elements.novidades.checked },
      })).usuario;
      aoEntrar("Conta criada! Bem-vindo(a) à Juarez Cell.");
    } else if (f.id === "f-perfil") {
      usuario = (await api("/api/auth?acao=perfil", {
        metodo: "POST",
        dados: { nome: d.nome, telefone: d.telefone, novidades: f.elements.novidades.checked },
      })).usuario;
      atualizarConta();
      toast("Dados atualizados.");
    } else if (f.id === "f-senha") {
      await api("/api/auth?acao=senha", { metodo: "POST", dados: { atual: d.atual, nova: d.nova } });
      f.reset();
      toast("Senha alterada com sucesso.");
    }
  } catch (err) {
    toast(err.message, "erro");
  } finally {
    btn.disabled = false;
  }
}

/* ===== RESERVA E ENCOMENDA ===== */
function erroCampo(el, msg) {
  el.classList.add("invalido");
  el.focus();
  toast(msg, "erro");
  el.addEventListener("input", () => el.classList.remove("invalido"), { once: true });
}

const linkZapLoja = (msg) => `https://wa.me/${soDigitos(LOJA.whatsapp)}?text=${encodeURIComponent(msg)}`;

async function enviarReserva(e) {
  e.preventDefault();
  const f = e.currentTarget;
  const el = f.elements;
  const { linhas } = calcularTotais();
  if (!linhas.length) return;
  const entrega = el.entrega.value === "entrega" ? "entrega" : "retirada";
  const endereco = limpar(el.endereco.value, 200);
  if (entrega === "entrega" && endereco.length < 8) return erroCampo(el.endereco, "Informe o endereço de entrega.");
  if (!exigirConta(() => f.requestSubmit())) return;

  const btn = f.querySelector("[type=submit]");
  btn.disabled = true;
  btn.textContent = "Enviando...";
  try {
    const r = await api("/api/pedidos", {
      metodo: "POST",
      dados: {
        itens: linhas.map((l) => ({ id: Number(l.p.id), variacao: l.variacao, qtd: l.qtd })),
        entrega, endereco, pagamento: el.pagamento.value, obs: limpar(el.obs.value, 500),
        cupom: cupom ? cupom.codigo : "",
      },
    });
    const usado = cupom;
    sacola = [];
    cupom = null;
    salvarSacola();
    f.reset();
    $("#campo-endereco").hidden = true;
    renderSacola();
    const msg = `Olá, Juarez Cell! Fiz a reserva *${r.codigo}* pelo site:\n` +
      linhas.map((l) => `• ${l.qtd}x ${l.p.nome}${l.v ? ` (${l.v.nome})` : ""}`).join("\n") +
      (usado ? `\nCupom: ${usado.codigo}` : "") +
      `\nTotal: ${money(r.total)}\nNome: ${usuario.nome}`;
    $("#sacola-ok").innerHTML = `<div class="ok-icone">✓</div><h3>Reserva enviada!</h3>
      <p>Total: <b>${money(r.total)}</b>. Acompanhe em <b>Minha conta → Meus pedidos</b>.</p>
      <div class="codigo-grande">${esc(r.codigo)}</div>
      <a class="btn btn-teal full" target="_blank" rel="noopener" href="${esc(linkZapLoja(msg))}">Avisar a loja no WhatsApp</a>
      <button class="btn btn-line full" data-fechar-sacola>Continuar comprando</button>`;
    $("#sacola-corpo").hidden = true;
    $("#sacola-ok").hidden = false;
  } catch (err) {
    if (err.status === 401) {
      usuario = null;
      atualizarConta();
      exigirConta(() => f.requestSubmit());
    } else {
      if (/^Cupom/.test(err.message)) { cupom = null; renderSacola(); }
      toast(err.message, "erro");
      if (err.status === 409 && !/^Cupom/.test(err.message)) carregar();
    }
  } finally {
    btn.disabled = false;
    btn.textContent = "Confirmar reserva";
  }
}

function encomendarProduto(p) {
  const f = $("#form-encomenda");
  f.hidden = false;
  $("#enc-ok").hidden = true;
  f.elements.produto.value = String(p.nome).slice(0, 120);
  f.elements.detalhes.value = p.marca ? String(p.marca).slice(0, 200) : "";
  fecharSacola();
  $("#encomenda").scrollIntoView({ behavior: "smooth" });
}

async function enviarEncomenda(e) {
  e.preventDefault();
  const f = e.currentTarget;
  const el = f.elements;
  const produto = limpar(el.produto.value, 120);
  const detalhes = limpar(el.detalhes.value, 200);
  const qtd = Number(el.qtd.value);
  const obs = limpar(el.obs.value, 500);
  if (produto.length < 2) return erroCampo(el.produto, "Informe o produto desejado.");
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > 50) return erroCampo(el.qtd, "Quantidade entre 1 e 50.");
  if (!exigirConta(() => f.requestSubmit())) return;

  const btn = f.querySelector("[type=submit]");
  btn.disabled = true;
  btn.textContent = "Enviando...";
  try {
    const r = await api("/api/encomendas", { metodo: "POST", dados: { produto, detalhes, qtd, obs } });
    f.reset();
    const msg = `Olá, Juarez Cell! Fiz a encomenda *${r.codigo}*: ${qtd}x ${produto}${detalhes ? ` (${detalhes})` : ""}. Nome: ${usuario.nome}`;
    $("#enc-ok").innerHTML = `<div class="ok-icone">✓</div><h3>Encomenda enviada!</h3>
      <p>A loja vai cotar e te responder. Acompanhe em <b>Minha conta</b>.</p>
      <div class="codigo-grande">${esc(r.codigo)}</div>
      <a class="btn btn-teal full" target="_blank" rel="noopener" href="${esc(linkZapLoja(msg))}">Avisar a loja no WhatsApp</a>
      <button class="btn btn-line full" id="nova-enc" type="button">Fazer outra encomenda</button>`;
    f.hidden = true;
    $("#enc-ok").hidden = false;
    $("#nova-enc").addEventListener("click", () => { $("#enc-ok").hidden = true; f.hidden = false; });
  } catch (err) {
    if (err.status === 401) {
      usuario = null;
      atualizarConta();
      exigirConta(() => f.requestSubmit());
    } else toast(err.message, "erro");
  } finally {
    btn.disabled = false;
    btn.textContent = "Enviar pedido de encomenda";
  }
}

/* ===== ANIMAÇÃO AO ROLAR ===== */
const io = "IntersectionObserver" in window
  ? new IntersectionObserver((ents) => ents.forEach((en) => {
    if (en.isIntersecting) { en.target.classList.add("visto"); io.unobserve(en.target); }
  }), { threshold: 0.1 })
  : null;

function observar() {
  $$(".reveal:not(.visto)").forEach((el) => (io ? io.observe(el) : el.classList.add("visto")));
}

/* ===== EVENTOS ===== */
function ligarEventos() {
  document.addEventListener("click", async (e) => {
    const chip = e.target.closest("[data-cat]");
    if (chip) {
      filtro.cat = chip.dataset.cat;
      montarCategorias();
      renderCatalogo();
      $("#catalogo").scrollIntoView({ behavior: "smooth" });
      return;
    }

    const acao = e.target.closest("[data-acao]");
    if (acao) {
      const p = produtos.find((x) => x.id === acao.closest("[data-id]")?.dataset.id);
      if (!p) return;
      if (acao.dataset.acao === "ver") abrirProduto(p);
      else if (acao.dataset.acao === "add") temVariacoes(p) ? abrirProduto(p) : adicionar(p, 1);
      else if (acao.dataset.acao === "encomendar") encomendarProduto(p);
      return;
    }

    const rol = e.target.closest("[data-rolar]");
    if (rol) {
      const t = document.getElementById(rol.dataset.rolar);
      t?.scrollBy({ left: t.clientWidth * 0.8 * Number(rol.dataset.dir), behavior: "smooth" });
      return;
    }

    const conta = e.target.closest("[data-abrir-conta]");
    if (conta) {
      $("#menu").classList.remove("aberto");
      abrirConta(conta.dataset.abrirConta);
      return;
    }

    const aba = e.target.closest("[data-aba]");
    if (aba) { abrirConta(aba.dataset.aba); return; }

    const abaConta = e.target.closest("[data-aba-conta]");
    if (abaConta) {
      $$("[data-aba-conta]").forEach((b) => b.classList.toggle("ativo", b === abaConta));
      $("#conta-pedidos").hidden = abaConta.dataset.abaConta !== "pedidos";
      $("#conta-dados").hidden = abaConta.dataset.abaConta !== "dados";
      return;
    }

    if (e.target.closest("[data-sair]")) {
      try { await api("/api/auth?acao=sair", { metodo: "POST" }); } catch { }
      usuario = null;
      atualizarConta();
      $("#dlg-conta").close();
      toast("Você saiu da sua conta.");
      return;
    }

    if (e.target.closest("[data-fechar-conta]")) { aposLogin = null; $("#dlg-conta").close(); return; }
    if (e.target.closest("[data-fechar-sacola]")) { fecharSacola(); return; }
    if (e.target.closest("[data-fechar-dlg]")) { $("#dlg-produto").close(); }
  });

  $$("dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));
  $("#dlg-conta").addEventListener("submit", enviarFormConta);
  $("#abrir-sacola").addEventListener("click", abrirSacola);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharSacola(); });

  $("#sacola-itens").addEventListener("click", (e) => {
    const el = e.target.closest("[data-sid]");
    if (!el) return;
    const it = sacola.find((i) => chaveItem(i.id, i.variacao) === el.dataset.sid);
    if (!it) return;
    const linha = linhasSacola().find((l) => chaveItem(l.id, l.variacao) === el.dataset.sid);
    const q = e.target.closest("[data-sq]");
    if (e.target.closest("[data-srem]")) sacola = sacola.filter((i) => i !== it);
    else if (q) it.qtd = Math.max(1, Math.min(linha?.est || 1, it.qtd + Number(q.dataset.sq), 99));
    else return;
    sacolaMudou();
  });

  $("#cupom-aplicar").addEventListener("click", aplicarCupom);
  $("#cupom-codigo").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); aplicarCupom(); } });
  $("#cupom-remover").addEventListener("click", () => { cupom = null; renderSacola(); toast("Cupom removido."); });

  $("#form-reserva").addEventListener("submit", enviarReserva);
  $$("#form-reserva [name=entrega]").forEach((r) => r.addEventListener("change", () => {
    $("#campo-endereco").hidden = $("#form-reserva").elements.entrega.value !== "entrega";
  }));
  $("#form-encomenda").addEventListener("submit", enviarEncomenda);

  let t;
  const buscar = (v, origem) => {
    filtro.busca = v.slice(0, 60);
    (origem === "busca" ? $("#busca2") : $("#busca")).value = filtro.busca;
    clearTimeout(t);
    t = setTimeout(renderCatalogo, 150);
  };
  $("#busca").addEventListener("input", (e) => buscar(e.target.value, "busca"));
  $("#busca2").addEventListener("input", (e) => buscar(e.target.value, "busca2"));
  $("#busca").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#catalogo").scrollIntoView({ behavior: "smooth" }); });
  $("#filtro-cat").addEventListener("change", (e) => { filtro.cat = e.target.value; montarCategorias(); renderCatalogo(); });
  $("#ordem").addEventListener("change", (e) => { filtro.ordem = e.target.value; renderCatalogo(); });

  const menu = $("#menu");
  $("#btn-menu").addEventListener("click", () => menu.classList.toggle("aberto"));
  $$("#menu a").forEach((a) => a.addEventListener("click", () => menu.classList.remove("aberto")));
  addEventListener("scroll", () => $("#topo").classList.toggle("rolou", scrollY > 10), { passive: true });
}

/* ===== INÍCIO ===== */
intro();
preencherLoja();
ligarCarrossel();
ligarEventos();
observar();
carregarUsuario().then(() => {
  // Vindo do painel sem login (ou sessão expirada): abre a tela de login
  if (new URLSearchParams(location.search).has("entrar")) {
    history.replaceState(null, "", "/");
    if (!usuario) abrirConta("login");
  }
});
carregar();