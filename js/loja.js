import { db, LOJA, CATEGORIAS } from "./firebase-config.js";
import { collection, query, where, getDocs, doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { $, $$, esc, money, safeImg, safeLink, limpar, soDigitos, normalizar, mascaraTel, gerarCodigo, toast, precoFinal, temPromo, desconto, STATUS_PEDIDO, STATUS_ENCOMENDA, PAGAMENTOS, dataBR } from "./utils.js";

const ICONE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/></svg>`;
let produtos = [];
const filtro = { cat: "Todos", busca: "", ordem: "relevancia" };

const ler = (k, p) => { try { return JSON.parse(localStorage.getItem(k)) ?? p; } catch { return p; } };
const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
let sacola = ler("jc_sacola", []);
if (!Array.isArray(sacola)) sacola = [];
sacola = sacola.filter((i) => i && typeof i.id === "string" && /^[A-Za-z0-9]{1,40}$/.test(i.id) && Number.isInteger(i.qtd) && i.qtd > 0).slice(0, 30);
const salvarSacola = () => gravar("jc_sacola", sacola);

/* ===== ENTRADA ===== */
function intro() {
  const el = $("#intro");
  const liberar = () => document.body.classList.remove("travado");
  let visto = false;
  try { visto = sessionStorage.getItem("jc_intro") === "1"; } catch {}
  if (!el) return liberar();
  if (visto || matchMedia("(prefers-reduced-motion: reduce)").matches) { el.remove(); return liberar(); }
  try { sessionStorage.setItem("jc_intro", "1"); } catch {}
  setTimeout(() => { el.classList.add("sair"); liberar(); setTimeout(() => el.remove(), 1100); }, 2700);
}

/* ===== DADOS DA LOJA ===== */
function preencherLoja() {
  const zap = `https://wa.me/${soDigitos(LOJA.whatsapp)}`;
  $$("[data-zap]").forEach((a) => { a.href = zap; a.target = "_blank"; a.rel = "noopener"; });
  $$("[data-info]").forEach((el) => { el.textContent = LOJA[el.dataset.info] || ""; });
  const ig = $("[data-insta]");
  if (ig) { ig.href = `https://instagram.com/${encodeURIComponent(LOJA.instagram)}`; ig.textContent = "@" + LOJA.instagram; }
  $("#ano").textContent = new Date().getFullYear();
}

/* ===== CARREGAR ===== */
async function carregar() {
  $("#grade").innerHTML = Array(8).fill('<div class="card esqueleto"></div>').join("");
  let banners = [];
  try {
    const [ps, bs] = await Promise.all([
      getDocs(query(collection(db, "produtos"), where("ativo", "==", true))),
      getDocs(query(collection(db, "banners"), where("ativo", "==", true))),
    ]);
    produtos = ps.docs.map((d) => ({ id: d.id, ...d.data() }));
    banners = bs.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
  } catch (e) {
    console.error(e);
    toast("Não foi possível carregar a vitrine agora.", "erro");
  }
  montarBanners(banners);
  montarCategorias();
  montarTrilhos();
  renderCatalogo();
  renderSacola();
}

/* ===== BANNERS ===== */
const BANNERS_PADRAO = [
  { etiqueta: "Lançamentos", titulo: "Os smartphones que você procura", subtitulo: "Modelos novos, garantia e o atendimento que você já conhece.", botaoTexto: "Ver produtos", link: "#catalogo" },
  { etiqueta: "Acessórios", titulo: "Proteja e turbine seu celular", subtitulo: "Capinhas, películas, carregadores, fones e muito mais.", botaoTexto: "Ver categorias", link: "#categorias" },
  { etiqueta: "Não achou?", titulo: "A gente encomenda para você", subtitulo: "Peça pelo site e acompanhe tudo com seu código.", botaoTexto: "Fazer encomenda", link: "#encomenda" },
];
let carIdx = 0, carTimer = null;

function montarBanners(lista) {
  const dados = lista.length ? lista : BANNERS_PADRAO;
  $("#slides").innerHTML = dados.map((b, i) => {
    const img = safeImg(b.imagem);
    const temTexto = b.titulo || b.subtitulo || b.botaoTexto;
    return `<div class="slide ${temTexto ? "" : "so-img"}" aria-label="${i + 1} de ${dados.length}">
      ${img ? `<img class="slide-img" src="${esc(img)}" alt="${esc(b.titulo || "Banner Juarez Cell")}" ${i ? 'loading="lazy"' : ""}>`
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
  const unico = dados.length < 2;
  $("#car-prev").hidden = unico;
  $("#car-next").hidden = unico;
  irPara(0);
}

function irPara(i) {
  const s = $$("#slides .slide"), d = $$("#dots button");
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
  $("#dots").addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) irPara(Number(b.dataset.i)); });
  c.addEventListener("mouseenter", () => clearTimeout(carTimer));
  c.addEventListener("mouseleave", () => irPara(carIdx));
  let x0 = null;
  c.addEventListener("pointerdown", (e) => { x0 = e.clientX; });
  c.addEventListener("pointerup", (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0; x0 = null;
    if (Math.abs(dx) > 50) irPara(carIdx + (dx < 0 ? 1 : -1));
  });
}

/* ===== CATEGORIAS / TRILHOS / CATÁLOGO ===== */
function montarCategorias() {
  const cont = (c) => (c === "Todos" ? produtos.length : produtos.filter((p) => p.categoria === c).length);
  const lista = ["Todos", ...CATEGORIAS];
  $("#chips").innerHTML = lista.map((c) => { const n = cont(c);
    return `<button class="chip ${filtro.cat === c ? "ativo" : ""}" data-cat="${esc(c)}"><strong>${esc(c)}</strong><small>${n} ${n === 1 ? "produto" : "produtos"}</small></button>`;
  }).join("");
  $("#filtro-cat").innerHTML = lista.map((c) => `<option value="${esc(c)}" ${filtro.cat === c ? "selected" : ""}>${c === "Todos" ? "Todas as categorias" : esc(c)}</option>`).join("");
}

function card(p) {
  const img = safeImg(p.imagem);
  const est = Number(p.estoque) || 0;
  return `<article class="card reveal" data-id="${esc(p.id)}">
    <button class="card-img" data-acao="ver" aria-label="Ver ${esc(p.nome)}">
      ${img ? `<img src="${esc(img)}" alt="${esc(p.nome)}" loading="lazy">` : `<span class="ph">${ICONE}</span>`}
      ${temPromo(p) ? `<span class="tag tag-promo">-${desconto(p)}%</span>` : ""}
      ${est <= 0 ? `<span class="tag tag-esg">Sob encomenda</span>` : est <= 2 ? `<span class="tag tag-ult">Últimas unidades</span>` : ""}
    </button>
    <div class="card-body">
      <small>${esc(p.marca || p.categoria || "")}</small>
      <h3>${esc(p.nome)}</h3>
      <div class="preco">${temPromo(p) ? `<s>${money(p.preco)}</s>` : ""}<strong>${money(precoFinal(p))}</strong></div>
      ${est <= 0 ? `<button class="btn btn-line" data-acao="encomendar">Encomendar</button>` : `<button class="btn btn-teal" data-acao="add">Reservar</button>`}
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
  observar();
}

function renderCatalogo() {
  const b = normalizar(filtro.busca);
  const lista = produtos.filter((p) =>
    (filtro.cat === "Todos" || p.categoria === filtro.cat) &&
    (!b || normalizar(`${p.nome} ${p.marca || ""} ${p.categoria || ""}`).includes(b)));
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
  observar();
}

/* ===== MODAL DO PRODUTO ===== */
function abrirProduto(p) {
  const img = safeImg(p.imagem), est = Number(p.estoque) || 0;
  const estTxt = est <= 0 ? `<span class="estoque-info zero">Sem estoque no momento — encomendamos para você</span>`
    : est <= 2 ? `<span class="estoque-info pouco">Restam apenas ${est} unidade${est > 1 ? "s" : ""}</span>`
    : `<span class="estoque-info ok">Disponível na loja</span>`;
  $("#dlg-produto-corpo").innerHTML = `<div class="prod-det">
    <div class="foto">${img ? `<img src="${esc(img)}" alt="${esc(p.nome)}">` : `<span class="ph grande">${ICONE}</span>`}
      ${temPromo(p) ? `<span class="tag tag-promo">-${desconto(p)}%</span>` : ""}</div>
    <div class="info">
      <button class="fechar" data-fechar-dlg aria-label="Fechar">×</button>
      <span class="eyebrow">${esc(p.marca || p.categoria || "Juarez Cell")}</span>
      <h2>${esc(p.nome)}</h2>
      <div class="preco">${temPromo(p) ? `<s>${money(p.preco)}</s>` : ""}<strong>${money(precoFinal(p))}</strong></div>
      ${estTxt}
      ${p.descricao ? `<p class="desc">${esc(p.descricao)}</p>` : ""}
      <div class="comprar">${est > 0
        ? `<div class="qtd"><button data-q="-1" aria-label="Diminuir">−</button><span id="dlg-qtd">1</span><button data-q="1" aria-label="Aumentar">+</button></div><button class="btn btn-teal" id="dlg-add">Reservar agora</button>`
        : `<button class="btn btn-ink" id="dlg-enc">Encomendar este produto</button>`}</div>
      <ul class="selos"><li>Retire na loja</li><li>Garantia</li><li>Atendimento no WhatsApp</li></ul>
    </div></div>`;
  const dlg = $("#dlg-produto");
  dlg.showModal();
  let q = 1;
  $$("[data-q]", dlg).forEach((b) => b.addEventListener("click", () => {
    q = Math.max(1, Math.min(est, q + Number(b.dataset.q)));
    $("#dlg-qtd").textContent = q;
  }));
  $("#dlg-add")?.addEventListener("click", () => { adicionar(p, q); dlg.close(); });
  $("#dlg-enc")?.addEventListener("click", () => { dlg.close(); encomendarProduto(p); });
}

/* ===== SACOLA ===== */
function adicionar(p, q) {
  const est = Number(p.estoque) || 0;
  if (est <= 0) return encomendarProduto(p);
  const item = sacola.find((i) => i.id === p.id);
  const atual = item ? item.qtd : 0;
  const nova = Math.min(est, atual + q);
  if (nova === atual) return toast(`Só temos ${est} unidade(s) de ${p.nome}.`, "erro");
  if (item) item.qtd = nova;
  else { if (sacola.length >= 30) return toast("Limite de itens atingido.", "erro"); sacola.push({ id: p.id, qtd: nova }); }
  salvarSacola(); renderSacola();
  toast(`${p.nome} adicionado à sacola`);
  const b = $("#abrir-sacola"); b.classList.remove("pulsar"); void b.offsetWidth; b.classList.add("pulsar");
}

function linhasSacola() {
  return sacola
    .map((i) => ({ ...i, p: produtos.find((p) => p.id === i.id) }))
    .filter((l) => l.p && l.p.estoque > 0)
    .map((l) => ({ ...l, qtd: Math.min(l.qtd, l.p.estoque) }));
}

function renderSacola() {
  const linhas = linhasSacola();
  const total = linhas.reduce((s, l) => s + precoFinal(l.p) * l.qtd, 0);
  $("#qtd-sacola").textContent = linhas.reduce((s, l) => s + l.qtd, 0);
  $("#sacola-itens").innerHTML = linhas.length ? linhas.map((l) => { const img = safeImg(l.p.imagem);
    return `<div class="item-s" data-sid="${esc(l.id)}">
      <div class="thumb">${img ? `<img src="${esc(img)}" alt="">` : ICONE}</div>
      <div><h4>${esc(l.p.nome)}</h4><small>${money(precoFinal(l.p))} cada</small>
        <div class="qtd"><button data-sq="-1" aria-label="Diminuir">−</button><span>${l.qtd}</span><button data-sq="1" aria-label="Aumentar">+</button></div></div>
      <div class="item-dir"><strong>${money(precoFinal(l.p) * l.qtd)}</strong><button class="remover" data-srem>Remover</button></div>
    </div>`; }).join("")
    : `<div class="sacola-vazia"><span class="ph">${ICONE}</span><p>Sua sacola está vazia.</p><a href="#catalogo" class="btn btn-line" data-fechar-sacola>Ver produtos</a></div>`;
  $("#sacola-total").textContent = money(total);
  $("#sacola-rodape").hidden = !linhas.length;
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

/* ===== FORMULÁRIOS ===== */
function erroCampo(el, msg) {
  el.classList.add("invalido"); el.focus(); toast(msg, "erro");
  el.addEventListener("input", () => el.classList.remove("invalido"), { once: true });
}
function podeEnviar(k) { try { return Date.now() - (Number(localStorage.getItem(k)) || 0) > 60000; } catch { return true; } }
function marcarEnvio(k) { try { localStorage.setItem(k, String(Date.now())); } catch {} }

function guardarCodigo(c) {
  const lista = ler("jc_codigos", []).filter((x) => typeof x === "string" && x !== c);
  gravar("jc_codigos", [c, ...lista].slice(0, 8));
  renderCodigos();
}
function renderCodigos() {
  const lista = ler("jc_codigos", []).filter((x) => /^(JC|EN)-[A-Z0-9]{8}$/.test(x));
  $("#meus-codigos").innerHTML = lista.length ? `<span>Seus pedidos:</span>` + lista.map((c) => `<button data-codigo="${esc(c)}">${esc(c)}</button>`).join("") : "";
}

async function enviarReserva(e) {
  e.preventDefault();
  const f = e.currentTarget, el = f.elements;
  if (el.site.value) return;
  const linhas = linhasSacola();
  if (!linhas.length) return;
  const nome = limpar(el.nome.value, 80), tel = soDigitos(el.telefone.value);
  const entrega = el.entrega.value === "entrega" ? "entrega" : "retirada";
  const endereco = limpar(el.endereco.value, 200);
  const pagamento = PAGAMENTOS[el.pagamento.value] ? el.pagamento.value : "pix";
  const obs = limpar(el.obs.value, 500);
  if (nome.length < 2) return erroCampo(el.nome, "Informe seu nome.");
  if (tel.length < 10 || tel.length > 11) return erroCampo(el.telefone, "Informe um WhatsApp válido com DDD.");
  if (entrega === "entrega" && endereco.length < 8) return erroCampo(el.endereco, "Informe o endereço de entrega.");
  if (!podeEnviar("jc_ult_reserva")) return toast("Aguarde 1 minuto antes de enviar outra reserva.", "erro");

  const itens = linhas.map((l) => ({ id: l.p.id, nome: String(l.p.nome).slice(0, 120), qtd: l.qtd, preco: precoFinal(l.p) }));
  const total = Math.round(itens.reduce((s, i) => s + i.preco * i.qtd, 0) * 100) / 100;
  const codigo = gerarCodigo("JC");
  const dados = { cliente: { nome, telefone: tel }, itens, total, entrega, pagamento, status: "novo", criadoEm: serverTimestamp() };
  if (obs) dados.obs = obs;
  if (entrega === "entrega") dados.endereco = endereco;

  const btn = f.querySelector("[type=submit]");
  btn.disabled = true; btn.textContent = "Enviando...";
  try {
    await setDoc(doc(db, "pedidos", codigo), dados);
    marcarEnvio("jc_ult_reserva"); guardarCodigo(codigo);
    sacola = []; salvarSacola(); f.reset(); $("#campo-endereco").hidden = true; renderSacola();
    sucessoReserva(codigo, itens, total, nome);
  } catch (err) {
    console.error(err);
    toast("Não foi possível enviar. Tente novamente.", "erro");
  } finally { btn.disabled = false; btn.textContent = "Confirmar reserva"; }
}

function sucessoReserva(codigo, itens, total, nome) {
  const msg = `Olá, Juarez Cell! Fiz a reserva *${codigo}* pelo site:\n${itens.map((i) => `• ${i.qtd}x ${i.nome}`).join("\n")}\nTotal: ${money(total)}\nNome: ${nome}`;
  const ok = $("#sacola-ok");
  ok.innerHTML = `<div class="ok-icone">✓</div><h3>Reserva enviada!</h3><p>Guarde seu código para acompanhar:</p>
    <div class="codigo-grande">${esc(codigo)}</div>
    <p class="nota">A loja vai confirmar sua reserva pelo WhatsApp.</p>
    <a class="btn btn-teal full" target="_blank" rel="noopener" href="${esc(`https://wa.me/${soDigitos(LOJA.whatsapp)}?text=${encodeURIComponent(msg)}`)}">Avisar a loja no WhatsApp</a>
    <button class="btn btn-line full" data-fechar-sacola>Continuar comprando</button>`;
  $("#sacola-corpo").hidden = true;
  ok.hidden = false;
}

function encomendarProduto(p) {
  const f = $("#form-encomenda");
  f.hidden = false; $("#enc-ok").hidden = true;
  f.elements.produto.value = String(p.nome).slice(0, 120);
  f.elements.detalhes.value = p.marca ? String(p.marca).slice(0, 200) : "";
  fecharSacola();
  $("#encomenda").scrollIntoView({ behavior: "smooth" });
  setTimeout(() => f.elements.nome.focus({ preventScroll: true }), 800);
}

async function enviarEncomenda(e) {
  e.preventDefault();
  const f = e.currentTarget, el = f.elements;
  if (el.site.value) return;
  const produto = limpar(el.produto.value, 120), detalhes = limpar(el.detalhes.value, 200);
  const qtd = Number(el.qtd.value), nome = limpar(el.nome.value, 80), tel = soDigitos(el.telefone.value), obs = limpar(el.obs.value, 500);
  if (produto.length < 2) return erroCampo(el.produto, "Informe o produto desejado.");
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > 50) return erroCampo(el.qtd, "Quantidade entre 1 e 50.");
  if (nome.length < 2) return erroCampo(el.nome, "Informe seu nome.");
  if (tel.length < 10 || tel.length > 11) return erroCampo(el.telefone, "Informe um WhatsApp válido com DDD.");
  if (!podeEnviar("jc_ult_enc")) return toast("Aguarde 1 minuto antes de enviar outra encomenda.", "erro");

  const codigo = gerarCodigo("EN");
  const dados = { produto, qtd, cliente: { nome, telefone: tel }, status: "novo", criadoEm: serverTimestamp() };
  if (detalhes) dados.detalhes = detalhes;
  if (obs) dados.obs = obs;
  const btn = f.querySelector("[type=submit]");
  btn.disabled = true; btn.textContent = "Enviando...";
  try {
    await setDoc(doc(db, "encomendas", codigo), dados);
    marcarEnvio("jc_ult_enc"); guardarCodigo(codigo); f.reset();
    const msg = `Olá, Juarez Cell! Fiz a encomenda *${codigo}*: ${qtd}x ${produto}${detalhes ? ` (${detalhes})` : ""}. Nome: ${nome}`;
    $("#enc-ok").innerHTML = `<div class="ok-icone">✓</div><h3>Encomenda enviada!</h3><p>A loja vai cotar e te responder no WhatsApp. Seu código:</p>
      <div class="codigo-grande">${esc(codigo)}</div>
      <a class="btn btn-teal full" target="_blank" rel="noopener" href="${esc(`https://wa.me/${soDigitos(LOJA.whatsapp)}?text=${encodeURIComponent(msg)}`)}">Avisar a loja no WhatsApp</a>
      <button class="btn btn-line full" id="nova-enc" type="button">Fazer outra encomenda</button>`;
    f.hidden = true; $("#enc-ok").hidden = false;
    $("#nova-enc").addEventListener("click", () => { $("#enc-ok").hidden = true; f.hidden = false; });
  } catch (err) {
    console.error(err);
    toast("Não foi possível enviar. Tente novamente.", "erro");
  } finally { btn.disabled = false; btn.textContent = "Enviar pedido de encomenda"; }
}

/* ===== ACOMPANHAR ===== */
const ETAPAS_P = ["novo", "confirmado", "separado", "concluido"];
const ETAPAS_E = ["novo", "cotacao", "pedido_feito", "chegou", "concluido"];

async function consultar(cod) {
  const c = String(cod || "").trim().toUpperCase();
  const res = $("#resultado");
  if (!/^(JC|EN)-[A-Z0-9]{8}$/.test(c)) { res.innerHTML = `<p class="aviso">Código inválido. Exemplo: JC-7KQ2M9XA</p>`; return; }
  res.innerHTML = `<p class="aviso">Consultando...</p>`;
  try {
    const tipo = c.startsWith("JC") ? "pedido" : "encomenda";
    const snap = await getDoc(doc(db, tipo === "pedido" ? "pedidos" : "encomendas", c));
    if (!snap.exists()) { res.innerHTML = `<p class="aviso">Não encontramos esse código. Confira e tente de novo.</p>`; return; }
    res.innerHTML = cardResultado(tipo, c, snap.data());
  } catch (e) {
    console.error(e);
    res.innerHTML = `<p class="aviso">Não foi possível consultar agora.</p>`;
  }
}

function cardResultado(tipo, codigo, d) {
  const mapa = tipo === "pedido" ? STATUS_PEDIDO : STATUS_ENCOMENDA;
  const etapas = tipo === "pedido" ? ETAPAS_P : ETAPAS_E;
  const cancel = d.status === "cancelado";
  const idx = etapas.indexOf(d.status);
  const passos = etapas.map((s, i) => `<li class="${!cancel && i <= idx ? "feito" : ""} ${!cancel && i === idx ? "atual" : ""}"><i></i>${esc(mapa[s])}</li>`).join("");
  const primeiroNome = esc(String(d.cliente?.nome || "").split(" ")[0]);
  let corpo = "";
  if (tipo === "pedido") {
    const itens = Array.isArray(d.itens) ? d.itens : [];
    corpo = `<ul class="res-itens">${itens.map((i) => `<li><span>${Number(i.qtd) || 0}× ${esc(i.nome)}</span><span>${money((Number(i.preco) || 0) * (Number(i.qtd) || 0))}</span></li>`).join("")}
      <li class="tot"><span>Total · ${d.entrega === "entrega" ? "Entrega" : "Retirada na loja"} · ${esc(PAGAMENTOS[d.pagamento] || "")}</span><span>${money(d.total)}</span></li></ul>`;
  } else {
    corpo = `<ul class="res-itens"><li><span>${Number(d.qtd) || 1}× ${esc(d.produto)}</span><span>${esc(d.detalhes || "")}</span></li>
      ${Number(d.valorOrcado) > 0 ? `<li class="tot"><span>Valor informado pela loja</span><span>${money(d.valorOrcado)}</span></li>` : ""}
      ${d.previsao ? `<li><span>Previsão de chegada</span><span>${esc(String(d.previsao).split("-").reverse().join("/"))}</span></li>` : ""}</ul>`;
  }
  return `<div class="res-card">
    <div class="res-topo"><div><span class="eyebrow">${tipo === "pedido" ? "Reserva" : "Encomenda"}</span><h3>${esc(codigo)}</h3><small>${primeiroNome ? `Olá, ${primeiroNome} · ` : ""}feito em ${esc(dataBR(d.criadoEm))}</small></div></div>
    ${cancel ? `<p class="cancelado-msg">Este pedido foi cancelado. Fale com a loja pelo WhatsApp se precisar.</p>` : `<ol class="linha-tempo">${passos}</ol>`}
    ${corpo}
    ${d.mensagemCliente ? `<p class="res-msg">💬 ${esc(d.mensagemCliente)}</p>` : ""}
  </div>`;
}

/* ===== ANIMAÇÃO AO ROLAR ===== */
const io = "IntersectionObserver" in window
  ? new IntersectionObserver((ents) => ents.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("visto"); io.unobserve(en.target); } }), { threshold: 0.1 })
  : null;
function observar() { $$(".reveal:not(.visto)").forEach((el) => (io ? io.observe(el) : el.classList.add("visto"))); }

/* ===== EVENTOS ===== */
function ligarEventos() {
  document.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-cat]");
    if (chip) { filtro.cat = chip.dataset.cat; montarCategorias(); renderCatalogo(); $("#catalogo").scrollIntoView({ behavior: "smooth" }); return; }

    const acao = e.target.closest("[data-acao]");
    if (acao) {
      const p = produtos.find((x) => x.id === acao.closest("[data-id]")?.dataset.id);
      if (!p) return;
      if (acao.dataset.acao === "ver") abrirProduto(p);
      else if (acao.dataset.acao === "add") adicionar(p, 1);
      else if (acao.dataset.acao === "encomendar") encomendarProduto(p);
      return;
    }
    const rol = e.target.closest("[data-rolar]");
    if (rol) { const t = document.getElementById(rol.dataset.rolar); t?.scrollBy({ left: t.clientWidth * 0.8 * Number(rol.dataset.dir), behavior: "smooth" }); return; }
    if (e.target.closest("[data-fechar-sacola]")) { fecharSacola(); return; }
    if (e.target.closest("[data-fechar-dlg]")) { $("#dlg-produto").close(); return; }
    const cod = e.target.closest("[data-codigo]");
    if (cod) { $("#codigo").value = cod.dataset.codigo; consultar(cod.dataset.codigo); }
  });

  $("#dlg-produto").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  $("#abrir-sacola").addEventListener("click", abrirSacola);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharSacola(); });

  $("#sacola-itens").addEventListener("click", (e) => {
    const el = e.target.closest("[data-sid]"); if (!el) return;
    const it = sacola.find((i) => i.id === el.dataset.sid); if (!it) return;
    const p = produtos.find((x) => x.id === it.id);
    const q = e.target.closest("[data-sq]");
    if (e.target.closest("[data-srem]")) sacola = sacola.filter((i) => i !== it);
    else if (q) it.qtd = Math.max(1, Math.min(Number(p?.estoque) || 1, it.qtd + Number(q.dataset.sq)));
    else return;
    salvarSacola(); renderSacola();
  });

  $("#form-reserva").addEventListener("submit", enviarReserva);
  $$("#form-reserva [name=entrega]").forEach((r) => r.addEventListener("change", () => { $("#campo-endereco").hidden = $("#form-reserva").elements.entrega.value !== "entrega"; }));
  $("#form-encomenda").addEventListener("submit", enviarEncomenda);
  $("#form-acompanhar").addEventListener("submit", (e) => { e.preventDefault(); consultar($("#codigo").value); });
  $$("input[type=tel]").forEach(mascaraTel);

  let t;
  const buscar = (v, origem) => {
    filtro.busca = v.slice(0, 60);
    (origem === "busca" ? $("#busca2") : $("#busca")).value = filtro.busca;
    clearTimeout(t); t = setTimeout(renderCatalogo, 150);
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
renderCodigos();
observar();
carregar();