import { CATEGORIAS } from "./config.js";
import { api } from "./api.js";
import { $, $$, esc, money, safeImg, toast, comprimirImagem, limpar, soDigitos, normalizar, fmtTel, precoFinal, temPromo, STATUS_PEDIDO, STATUS_ENCOMENDA, PAGAMENTOS, dataBR } from "./utils.js";

const S = { produtos: [], banners: [], pedidos: [], encomendas: [], clientes: [], filtroRes: "novo", filtroEnc: "abertas", conhecidos: new Set(), timer: null, encPendente: false };
const ROTAS = { produtos: "/api/produtos?todos=1", banners: "/api/banners?todos=1", pedidos: "/api/pedidos?todos=1", encomendas: "/api/encomendas?todos=1", clientes: "/api/clientes" };
const arred = (v) => Math.round(Number(String(v).replace(",", ".")) * 100) / 100;
const linkZap = (tel, txt) => `https://wa.me/55${soDigitos(tel)}?text=${encodeURIComponent(txt)}`;

/* ===== SESSÃO ===== */
async function chamar(caminho, op) {
  try { return await api(caminho, op); }
  catch (e) {
    if (e.status === 401 || e.status === 403) mostrarLogin("Sua sessão expirou. Entre novamente.");
    throw e;
  }
}

async function verificarSessao() {
  try {
    const { usuario } = await api("/api/auth");
    if (usuario?.papel === "admin") return entrar(usuario);
    if (usuario) { await api("/api/auth?acao=sair", { metodo: "POST" }); return mostrarLogin("Esta conta não tem acesso ao painel."); }
  } catch {}
  mostrarLogin();
}

$("#form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const erro = $("#login-erro"), btn = $("#btn-entrar");
  erro.textContent = "";
  btn.disabled = true; btn.textContent = "Entrando...";
  try {
    const { usuario } = await api("/api/auth?acao=login", { metodo: "POST", dados: { email: $("#login-email").value.trim(), senha: $("#login-senha").value } });
    if (usuario.papel !== "admin") {
      await api("/api/auth?acao=sair", { metodo: "POST" });
      erro.textContent = "Esta conta não tem acesso ao painel.";
    } else entrar(usuario);
  } catch (err) { erro.textContent = err.message; }
  finally { btn.disabled = false; btn.textContent = "Entrar"; $("#login-senha").value = ""; }
});

function mostrarLogin(msg = "") {
  clearInterval(S.timer);
  clearTimeout(timerInativo);
  $("#app").hidden = true;
  $("#tela-login").hidden = false;
  $("#login-erro").textContent = msg;
}
async function entrar(u) {
  $("#adm-email").textContent = u.email;
  $("#tela-login").hidden = true;
  $("#app").hidden = false;
  resetInativo();
  try { await recarregar(...Object.keys(ROTAS)); } catch (e) { toast(e.message, "erro"); }
  S.conhecidos = new Set([...S.pedidos, ...S.encomendas].map((x) => x.codigo));
  clearInterval(S.timer);
  S.timer = setInterval(verificarNovos, 30000);
}
$("#sair").addEventListener("click", async () => {
  try { await api("/api/auth?acao=sair", { metodo: "POST" }); } catch {}
  mostrarLogin();
});

let timerInativo;
function resetInativo() {
  clearTimeout(timerInativo);
  if ($("#app").hidden) return;
  timerInativo = setTimeout(async () => {
    try { await api("/api/auth?acao=sair", { metodo: "POST" }); } catch {}
    mostrarLogin("Sessão encerrada por inatividade.");
  }, 30 * 60000);
}
["click", "keydown", "touchstart"].forEach((ev) => addEventListener(ev, resetInativo, { passive: true }));

/* ===== DADOS ===== */
async function recarregar(...chaves) {
  const r = await Promise.all(chaves.map((k) => chamar(ROTAS[k])));
  chaves.forEach((k, i) => { S[k] = r[i]; });
  renderProdutos(); renderBanners(); renderReservas(); renderEncomendas(); renderClientes(); renderPainel();
}
async function verificarNovos() {
  try {
    await recarregar("pedidos", "encomendas");
    [...S.pedidos, ...S.encomendas].forEach((x) => {
      if (!S.conhecidos.has(x.codigo)) {
        S.conhecidos.add(x.codigo);
        avisar(`${x.codigo.startsWith("JC") ? "Nova reserva" : "Nova encomenda"}: ${x.codigo}`);
      }
    });
  } catch {}
}
function avisar(msg) {
  toast(msg);
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.15, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    o.start(); o.stop(ctx.currentTime + 0.6);
  } catch {}
}
$("#btn-atualizar").addEventListener("click", async () => {
  try { await recarregar(...Object.keys(ROTAS)); toast("Dados atualizados."); } catch (e) { toast(e.message, "erro"); }
});

/* ===== NAVEGAÇÃO ===== */
const TITULOS = { painel: "Painel", produtos: "Produtos", banners: "Banners da vitrine", reservas: "Reservas", encomendas: "Encomendas", clientes: "Clientes" };
$$(".lateral nav button").forEach((b) => b.addEventListener("click", () => {
  $$(".lateral nav button").forEach((x) => x.classList.toggle("ativo", x === b));
  $$(".view").forEach((v) => v.classList.toggle("ativo", v.id === "v-" + b.dataset.view));
  $("#titulo-view").textContent = TITULOS[b.dataset.view];
  $("#lateral").classList.remove("aberta");
}));
$("#adm-menu").addEventListener("click", () => $("#lateral").classList.toggle("aberta"));
$$("[data-fechar]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));

/* ===== PAINEL ===== */
function renderPainel() {
  const ativos = S.produtos.filter((p) => p.ativo);
  const baixo = ativos.filter((p) => (p.estoque || 0) <= 2).sort((a, b) => a.estoque - b.estoque);
  const novos = S.pedidos.filter((p) => p.status === "novo").length;
  const encNovas = S.encomendas.filter((e) => e.status === "novo").length;
  const encAbertas = S.encomendas.filter((e) => !["concluido", "cancelado"].includes(e.status)).length;
  const agora = new Date();
  const vendas = S.pedidos.filter((p) => {
    const d = new Date(p.criadoEm);
    return p.status === "concluido" && d.getMonth() === agora.getMonth() && d.getFullYear() === agora.getFullYear();
  }).reduce((s, p) => s + (Number(p.total) || 0), 0);
  const valorEstoque = S.produtos.reduce((s, p) => s + precoFinal(p) * (Number(p.estoque) || 0), 0);

  $("#stats").innerHTML = [
    ["Vendas concluídas no mês", money(vendas), "dest"],
    ["Reservas novas", novos],
    ["Encomendas em aberto", encAbertas],
    ["Clientes cadastrados", S.clientes.filter((c) => c.papel === "cliente").length],
    ["Produtos na vitrine", ativos.length],
    ["Estoque baixo", baixo.length],
    ["Valor em estoque", money(valorEstoque)],
  ].map(([t, v, c]) => `<div class="stat ${c || ""}"><small>${t}</small><strong>${v}</strong></div>`).join("");

  $("#lista-baixo").innerHTML = baixo.slice(0, 8).map((p) => `<div class="lin"><span>${esc(p.nome)}</span><b class="${p.estoque ? "amb" : "verm"}">${Number(p.estoque) || 0} un.</b></div>`).join("")
    || `<p class="vazio-adm">Estoque em dia 👍</p>`;
  $("#lista-ultimas").innerHTML = S.pedidos.slice(0, 6).map((p) => `<div class="lin"><span><b>${esc(p.codigo)}</b> · ${esc(p.clienteNome || "")}</span><span>${money(p.total)} · ${esc(STATUS_PEDIDO[p.status] || "")}</span></div>`).join("")
    || `<p class="vazio-adm">Nenhuma reserva ainda.</p>`;
  $("#badge-res").textContent = novos || "";
  $("#badge-enc").textContent = encNovas || "";
  document.title = (novos + encNovas ? `(${novos + encNovas}) ` : "") + "Painel · Juarez Cell";
}

/* ===== IMAGENS ===== */
function ligarImagem(pref, max) {
  const hid = $(`#${pref}-imagem`), prev = $(`#${pref}-preview`);
  const mostrar = () => { const s = safeImg(hid.value); prev.innerHTML = s ? `<img src="${esc(s)}" alt="">` : "Sem imagem"; };
  $(`#${pref}-arquivo`).addEventListener("change", async (e) => {
    const file = e.target.files[0]; if (!file) return;
    prev.textContent = "Processando...";
    try { hid.value = await comprimirImagem(file, max); $(`#${pref}-url`).value = ""; }
    catch (err) { toast(err.message, "erro"); }
    mostrar(); e.target.value = "";
  });
  $(`#${pref}-url`).addEventListener("input", (e) => { hid.value = e.target.value.trim(); mostrar(); });
  $(`#${pref}-remover`).addEventListener("click", () => { hid.value = ""; $(`#${pref}-url`).value = ""; mostrar(); });
  return mostrar;
}
const mostrarImgProduto = ligarImagem("p", 1000);
const mostrarImgBanner = ligarImagem("b", 1800);

async function resolverImagem(valor) {
  if (!valor.startsWith("data:")) return valor;
  const r = await chamar("/api/imagens", { metodo: "POST", dados: { dataUrl: valor } });
  return r.url;
}

/* ===== PRODUTOS ===== */
$("#p-categoria").innerHTML = CATEGORIAS.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
$("#filtro-prod-cat").innerHTML = `<option value="">Todas as categorias</option>` + CATEGORIAS.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
$("#busca-prod").addEventListener("input", renderProdutos);
$("#filtro-prod-cat").addEventListener("change", renderProdutos);
$("#novo-produto").addEventListener("click", () => abrirProdutoForm());

function renderProdutos() {
  const b = normalizar($("#busca-prod").value), c = $("#filtro-prod-cat").value;
  const lista = S.produtos.filter((p) => (!c || p.categoria === c) && (!b || normalizar(`${p.nome} ${p.marca}`).includes(b)));
  $("#tb-produtos").innerHTML = lista.map((p) => { const img = safeImg(p.imagem), est = Number(p.estoque) || 0;
    return `<tr data-id="${esc(p.id)}">
      <td><div class="thumb">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ""}</div></td>
      <td><strong>${esc(p.nome)}</strong><small>${esc(p.marca || "")}${p.destaque ? ` · <b class="mini">Destaque</b>` : ""}</small></td>
      <td>${esc(p.categoria || "—")}</td>
      <td>${temPromo(p) ? `<s>${money(p.preco)}</s><br>` : ""}<b>${money(precoFinal(p))}</b></td>
      <td><div class="estq ${est <= 2 ? "baixo" : ""}"><button data-a="menos" aria-label="Diminuir">−</button><span>${est}</span><button data-a="mais" aria-label="Aumentar">+</button></div></td>
      <td><button class="pill ${p.ativo ? "on" : ""}" data-a="ativo">${p.ativo ? "Na vitrine" : "Oculto"}</button></td>
      <td class="acoes"><button data-a="editar">Editar</button><button data-a="excluir" class="perigo">Excluir</button></td>
    </tr>`; }).join("") || `<tr><td colspan="7" class="vazio-adm">Nenhum produto. Clique em “+ Novo produto”.</td></tr>`;
}

$("#tb-produtos").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a]"); if (!b) return;
  const p = S.produtos.find((x) => x.id === b.closest("tr")?.dataset.id); if (!p) return;
  const url = `/api/produtos?id=${encodeURIComponent(p.id)}`;
  try {
    switch (b.dataset.a) {
      case "mais": await chamar(url, { metodo: "PATCH", dados: { estoqueDelta: 1 } }); break;
      case "menos": if (p.estoque > 0) await chamar(url, { metodo: "PATCH", dados: { estoqueDelta: -1 } }); break;
      case "ativo": await chamar(url, { metodo: "PATCH", dados: { ativo: !p.ativo } }); break;
      case "editar": return abrirProdutoForm(p);
      case "excluir":
        if (!confirm(`Excluir “${p.nome}”? Essa ação não pode ser desfeita.`)) return;
        await chamar(url, { metodo: "DELETE" }); toast("Produto excluído."); break;
    }
    await recarregar("produtos");
  } catch (err) { toast(err.message, "erro"); }
});

function abrirProdutoForm(p = null) {
  $("#dlg-produto-titulo").textContent = p ? "Editar produto" : "Novo produto";
  $("#p-id").value = p?.id || "";
  $("#p-nome").value = p?.nome || "";
  $("#p-marca").value = p?.marca || "";
  $("#p-categoria").value = CATEGORIAS.includes(p?.categoria) ? p.categoria : CATEGORIAS[0];
  $("#p-preco").value = p?.preco ?? "";
  $("#p-promo").value = p?.precoPromo || "";
  $("#p-estoque").value = p?.estoque ?? 1;
  $("#p-desc").value = p?.descricao || "";
  $("#p-destaque").checked = !!p?.destaque;
  $("#p-ativo").checked = p ? !!p.ativo : true;
  const img = p?.imagem || "";
  $("#p-imagem").value = img;
  $("#p-url").value = img.startsWith("https:") ? img : "";
  mostrarImgProduto();
  $("#dlg-produto").showModal();
}

$("#form-produto").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = $("#p-id").value, precoTxt = $("#p-preco").value;
  const nome = limpar($("#p-nome").value, 120), preco = arred(precoTxt);
  const promo = $("#p-promo").value ? arred($("#p-promo").value) : 0;
  const estoque = Number($("#p-estoque").value);
  if (nome.length < 2) return toast("Informe o nome do produto.", "erro");
  if (precoTxt === "" || !(preco >= 0)) return toast("Preço inválido.", "erro");
  if (promo > 0 && promo >= preco) return toast("O preço promocional deve ser menor que o preço normal.", "erro");
  if (!Number.isInteger(estoque) || estoque < 0) return toast("Estoque deve ser um número inteiro.", "erro");
  const btn = $("#p-salvar"); btn.disabled = true; btn.textContent = "Salvando...";
  try {
    const imagem = await resolverImagem($("#p-imagem").value.trim());
    const dados = {
      nome, marca: limpar($("#p-marca").value, 40), categoria: $("#p-categoria").value,
      descricao: String($("#p-desc").value).trim().slice(0, 1500), preco, precoPromo: promo, estoque,
      destaque: $("#p-destaque").checked, ativo: $("#p-ativo").checked, imagem,
    };
    if (id) await chamar(`/api/produtos?id=${encodeURIComponent(id)}`, { metodo: "PUT", dados });
    else await chamar("/api/produtos", { metodo: "POST", dados });
    $("#dlg-produto").close(); toast("Produto salvo!");
    await recarregar("produtos");
  } catch (err) { toast(err.message, "erro"); }
  finally { btn.disabled = false; btn.textContent = "Salvar produto"; }
});

/* ===== BANNERS ===== */
$("#novo-banner").addEventListener("click", () => abrirBannerForm());

function renderBanners() {
  $("#lista-banners").innerHTML = S.banners.map((b) => { const img = safeImg(b.imagem);
    return `<article class="ban" data-id="${esc(b.id)}">
      <div class="ban-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : "Sem imagem (arte padrão)"}</div>
      <div class="ban-c"><div><strong>${esc(b.titulo || "(sem título)")}</strong><small> · ordem ${Number(b.ordem) || 0}</small></div>
        <div class="ban-acoes"><button class="pill ${b.ativo ? "on" : ""}" data-a="ativo">${b.ativo ? "Ativo" : "Inativo"}</button><button data-a="editar">Editar</button><button data-a="excluir" class="perigo">Excluir</button></div>
      </div></article>`; }).join("") || `<p class="vazio-adm">Nenhum banner. Enquanto isso, a loja mostra os banners padrão.</p>`;
}

$("#lista-banners").addEventListener("click", async (e) => {
  const a = e.target.closest("[data-a]"); if (!a) return;
  const b = S.banners.find((x) => x.id === a.closest("[data-id]")?.dataset.id); if (!b) return;
  const url = `/api/banners?id=${encodeURIComponent(b.id)}`;
  try {
    if (a.dataset.a === "editar") return abrirBannerForm(b);
    if (a.dataset.a === "ativo") await chamar(url, { metodo: "PATCH", dados: { ativo: !b.ativo } });
    if (a.dataset.a === "excluir") {
      if (!confirm("Excluir este banner?")) return;
      await chamar(url, { metodo: "DELETE" }); toast("Banner excluído.");
    }
    await recarregar("banners");
  } catch (err) { toast(err.message, "erro"); }
});

function abrirBannerForm(b = null) {
  $("#dlg-banner-titulo").textContent = b ? "Editar banner" : "Novo banner";
  $("#b-id").value = b?.id || "";
  $("#b-titulo").value = b?.titulo || "";
  $("#b-subtitulo").value = b?.subtitulo || "";
  $("#b-etiqueta").value = b?.etiqueta || "";
  $("#b-botao").value = b?.botaoTexto || "";
  $("#b-link").value = b?.link || "";
  $("#b-ordem").value = b?.ordem ?? S.banners.length + 1;
  $("#b-ativo").checked = b ? !!b.ativo : true;
  const img = b?.imagem || "";
  $("#b-imagem").value = img;
  $("#b-url").value = img.startsWith("https:") ? img : "";
  mostrarImgBanner();
  $("#dlg-banner").showModal();
}

$("#form-banner").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = $("#b-id").value;
  if (!$("#b-imagem").value.trim() && !$("#b-titulo").value.trim()) return toast("Coloque uma imagem ou um título.", "erro");
  const btn = $("#b-salvar"); btn.disabled = true; btn.textContent = "Salvando...";
  try {
    const imagem = await resolverImagem($("#b-imagem").value.trim());
    const dados = {
      titulo: limpar($("#b-titulo").value, 80), subtitulo: limpar($("#b-subtitulo").value, 160),
      etiqueta: limpar($("#b-etiqueta").value, 30), botaoTexto: limpar($("#b-botao").value, 30),
      link: limpar($("#b-link").value, 300), ordem: Math.trunc(Number($("#b-ordem").value) || 0),
      ativo: $("#b-ativo").checked, imagem,
    };
    if (id) await chamar(`/api/banners?id=${encodeURIComponent(id)}`, { metodo: "PUT", dados });
    else await chamar("/api/banners", { metodo: "POST", dados });
    $("#dlg-banner").close(); toast("Banner salvo!");
    await recarregar("banners");
  } catch (err) { toast(err.message, "erro"); }
  finally { btn.disabled = false; btn.textContent = "Salvar banner"; }
});

/* ===== RESERVAS ===== */
const FLUXO_P = ["novo", "confirmado", "separado", "concluido", "cancelado"];

function renderReservas() {
  const f = S.filtroRes;
  $("#filtro-res").innerHTML = [...FLUXO_P, "todos"].map((s) => {
    const n = s === "todos" ? S.pedidos.length : S.pedidos.filter((p) => p.status === s).length;
    return `<button data-f="${s}" class="${s === f ? "ativo" : ""}">${s === "todos" ? "Todas" : STATUS_PEDIDO[s]}<em>${n}</em></button>`;
  }).join("");
  const lista = S.pedidos.filter((p) => f === "todos" || p.status === f);
  $("#lista-reservas").innerHTML = lista.map(cardPedido).join("") || `<p class="vazio-adm">Nenhuma reserva aqui.</p>`;
}

function cardPedido(p) {
  const nome = p.clienteNome || "Cliente removido";
  const itens = (p.itens || []).map((i) => {
    const prod = S.produtos.find((x) => x.id === i.produtoId);
    const alerta = !prod ? `<em class="alerta">produto removido</em>` : (prod.estoque < i.qtd && !p.estoqueBaixado) ? `<em class="alerta">estoque atual: ${prod.estoque}</em>` : "";
    return `<li><span>${Number(i.qtd)}× ${esc(i.nome)}</span><span>${money(i.preco * i.qtd)}${alerta}</span></li>`;
  }).join("");
  return `<article class="ped st-${esc(p.status)}" data-id="${esc(p.codigo)}">
    <header><div><strong>${esc(p.codigo)}</strong><small>${esc(dataBR(p.criadoEm))}</small></div><span class="st">${esc(STATUS_PEDIDO[p.status] || p.status)}</span></header>
    <div class="ped-cli"><b>${esc(nome)}</b>${p.clienteTelefone ? `<a href="${esc(linkZap(p.clienteTelefone, `Olá, ${nome.split(" ")[0]}! Aqui é da Juarez Cell, sobre sua reserva ${p.codigo}: `))}" target="_blank" rel="noopener">WhatsApp ${esc(fmtTel(p.clienteTelefone))} ↗</a>` : ""}</div>
    <p class="ped-info">${p.entrega === "entrega" ? `Entrega: ${esc(p.endereco)}` : "Retirada na loja"} · ${esc(PAGAMENTOS[p.pagamento] || "")}${p.clienteEmail ? ` · ${esc(p.clienteEmail)}` : ""}</p>
    ${p.obs ? `<p class="ped-obs">“${esc(p.obs)}”</p>` : ""}
    <ul class="ped-itens">${itens}</ul>
    <div class="ped-total"><span>Total (calculado pelo servidor)</span><strong>${money(p.total)}</strong></div>
    <footer>
      <select data-a="status" aria-label="Status">${FLUXO_P.map((s) => `<option value="${s}" ${s === p.status ? "selected" : ""}>${STATUS_PEDIDO[s]}</option>`).join("")}</select>
      <button data-a="excluir" class="perigo">Excluir</button>
    </footer>
  </article>`;
}

$("#filtro-res").addEventListener("click", (e) => { const b = e.target.closest("[data-f]"); if (b) { S.filtroRes = b.dataset.f; renderReservas(); } });

$("#lista-reservas").addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-a=status]"); if (!sel) return;
  const codigo = sel.closest("[data-id]").dataset.id;
  sel.disabled = true;
  try {
    await chamar(`/api/pedidos?codigo=${encodeURIComponent(codigo)}`, { metodo: "PATCH", dados: { status: sel.value } });
    toast(`Reserva ${codigo}: ${STATUS_PEDIDO[sel.value]}`);
    await recarregar("pedidos", "produtos");
  } catch (err) { toast(err.message, "erro"); renderReservas(); }
});

$("#lista-reservas").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a=excluir]"); if (!b) return;
  const p = S.pedidos.find((x) => x.codigo === b.closest("[data-id]").dataset.id); if (!p) return;
  const aviso = p.estoqueBaixado && p.status !== "concluido" ? "\n\nAtenção: o estoque NÃO será devolvido. Para devolver, mude o status para “Cancelada” antes." : "";
  if (!confirm(`Excluir a reserva ${p.codigo}?${aviso}`)) return;
  try { await chamar(`/api/pedidos?codigo=${encodeURIComponent(p.codigo)}`, { metodo: "DELETE" }); toast("Reserva excluída."); await recarregar("pedidos"); }
  catch (err) { toast(err.message, "erro"); }
});

/* ===== ENCOMENDAS ===== */
const FLUXO_E = ["novo", "cotacao", "pedido_feito", "chegou", "concluido", "cancelado"];
const abertas = (e) => !["concluido", "cancelado"].includes(e.status);

function renderEncomendas(forcar = false) {
  const lista = $("#lista-encomendas");
  const foco = document.activeElement;
  if (!forcar && lista.contains(foco) && /INPUT|SELECT/.test(foco.tagName)) { S.encPendente = true; return; }
  S.encPendente = false;
  const f = S.filtroEnc;
  $("#filtro-enc").innerHTML = ["abertas", ...FLUXO_E, "todos"].map((s) => {
    const n = s === "todos" ? S.encomendas.length : s === "abertas" ? S.encomendas.filter(abertas).length : S.encomendas.filter((e) => e.status === s).length;
    const rot = s === "todos" ? "Todas" : s === "abertas" ? "Em aberto" : STATUS_ENCOMENDA[s];
    return `<button data-f="${s}" class="${s === f ? "ativo" : ""}">${rot}<em>${n}</em></button>`;
  }).join("");
  const itens = S.encomendas.filter((e) => f === "todos" || (f === "abertas" ? abertas(e) : e.status === f));
  lista.innerHTML = itens.map(cardEncomenda).join("") || `<p class="vazio-adm">Nenhuma encomenda aqui.</p>`;
}

function cardEncomenda(e) {
  const busca = `${e.produto} ${e.detalhes || ""}`.trim();
  const nome = e.clienteNome || "Cliente removido";
  return `<article class="ped st-${esc(e.status)}" data-id="${esc(e.codigo)}">
    <header><div><strong>${esc(e.codigo)}</strong><small>${esc(dataBR(e.criadoEm))}</small></div><span class="st">${esc(STATUS_ENCOMENDA[e.status] || e.status)}</span></header>
    <div class="ped-cli"><b>${esc(nome)}</b>${e.clienteTelefone ? `<a href="${esc(linkZap(e.clienteTelefone, `Olá, ${nome.split(" ")[0]}! Aqui é da Juarez Cell, sobre sua encomenda ${e.codigo} (${e.produto}): `))}" target="_blank" rel="noopener">WhatsApp ${esc(fmtTel(e.clienteTelefone))} ↗</a>` : ""}</div>
    <div class="enc-prod"><strong>${Number(e.qtd)}× ${esc(e.produto)}</strong>${e.detalhes ? `<p>${esc(e.detalhes)}</p>` : ""}</div>
    ${e.obs ? `<p class="ped-obs">“${esc(e.obs)}”</p>` : ""}
    <div class="enc-busca">
      <a href="${esc(`https://www.google.com/search?tbm=shop&q=${encodeURIComponent(busca)}`)}" target="_blank" rel="noopener noreferrer">Cotar no Google Shopping ↗</a>
      <a href="${esc(`https://lista.mercadolivre.com.br/${encodeURIComponent(busca)}`)}" target="_blank" rel="noopener noreferrer">Mercado Livre ↗</a>
    </div>
    <div class="enc-campos">
      <label>Valor ao cliente (R$)<input type="number" step="0.01" min="0" data-c="valorOrcado" value="${Number(e.valorOrcado) > 0 ? esc(e.valorOrcado) : ""}"></label>
      <label>Previsão de chegada<input type="date" data-c="previsao" value="${esc(e.previsao || "")}"></label>
      <label class="full">Mensagem ao cliente (ele vê em Minha conta)<input maxlength="200" data-c="mensagemCliente" value="${esc(e.mensagemCliente || "")}"></label>
    </div>
    <footer>
      <select data-c="status" aria-label="Status">${FLUXO_E.map((s) => `<option value="${s}" ${s === e.status ? "selected" : ""}>${STATUS_ENCOMENDA[s]}</option>`).join("")}</select>
      <button class="btn btn-teal sm" data-a="salvar-enc">Salvar</button>
      <button data-a="excluir-enc" class="perigo">Excluir</button>
    </footer>
  </article>`;
}

$("#filtro-enc").addEventListener("click", (e) => { const b = e.target.closest("[data-f]"); if (b) { S.filtroEnc = b.dataset.f; renderEncomendas(true); } });
$("#lista-encomendas").addEventListener("focusout", () => setTimeout(() => {
  if (S.encPendente && !$("#lista-encomendas").contains(document.activeElement)) renderEncomendas();
}, 250));

$("#lista-encomendas").addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-a]"); if (!b) return;
  const card = b.closest("[data-id]"), codigo = card.dataset.id;
  const url = `/api/encomendas?codigo=${encodeURIComponent(codigo)}`;
  const campo = (c) => card.querySelector(`[data-c=${c}]`).value;
  try {
    if (b.dataset.a === "salvar-enc") {
      b.disabled = true;
      await chamar(url, { metodo: "PATCH", dados: {
        status: campo("status"), valorOrcado: campo("valorOrcado") === "" ? 0 : arred(campo("valorOrcado")),
        previsao: campo("previsao"), mensagemCliente: limpar(campo("mensagemCliente"), 200),
      } });
      toast(`Encomenda ${codigo} atualizada.`);
      document.activeElement?.blur();
      await recarregar("encomendas");
      renderEncomendas(true);
    }
    if (b.dataset.a === "excluir-enc") {
      if (!confirm(`Excluir a encomenda ${codigo}?`)) return;
      await chamar(url, { metodo: "DELETE" }); toast("Encomenda excluída.");
      await recarregar("encomendas");
    }
  } catch (err) { toast(err.message, "erro"); }
  finally { b.disabled = false; }
});

/* ===== CLIENTES ===== */
$("#busca-cli").addEventListener("input", renderClientes);

function renderClientes() {
  const b = normalizar($("#busca-cli").value);
  const lista = S.clientes.filter((c) => !b || normalizar(`${c.nome} ${c.email} ${c.telefone}`).includes(b));
  $("#resumo-cli").textContent = `${S.clientes.length} cadastrados · ${S.clientes.filter((c) => c.novidades && c.ativo).length} aceitam novidades`;
  $("#tb-clientes").innerHTML = lista.map((c) => `<tr data-id="${Number(c.id)}">
    <td><strong>${esc(c.nome)}</strong><small>${c.papel === "admin" ? "Administrador" : c.ativo ? "Cliente" : "Bloqueado"}</small></td>
    <td>${esc(c.email)}</td>
    <td>${c.telefone ? `<a href="${esc(linkZap(c.telefone, `Olá, ${c.nome.split(" ")[0]}! Aqui é da Juarez Cell. `))}" target="_blank" rel="noopener">${esc(fmtTel(c.telefone))}</a>` : "—"}</td>
    <td>${c.novidades ? `<span class="pill on">Sim</span>` : `<span class="pill">Não</span>`}</td>
    <td>${Number(c.pedidos) || 0}</td>
    <td>${esc(dataBR(c.criadoEm))}</td>
    <td class="acoes">${c.papel === "admin" ? "" : `<button data-a="bloquear" class="${c.ativo ? "perigo" : ""}">${c.ativo ? "Bloquear" : "Desbloquear"}</button>`}</td>
  </tr>`).join("") || `<tr><td colspan="7" class="vazio-adm">Nenhum cliente encontrado.</td></tr>`;
}

$("#tb-clientes").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a=bloquear]"); if (!b) return;
  const c = S.clientes.find((x) => x.id === Number(b.closest("tr").dataset.id)); if (!c) return;
  if (!confirm(`${c.ativo ? "Bloquear" : "Desbloquear"} ${c.nome}?`)) return;
  try {
    await chamar(`/api/clientes?id=${c.id}`, { metodo: "PATCH", dados: { ativo: !c.ativo } });
    toast(c.ativo ? "Cliente bloqueado." : "Cliente desbloqueado.");
    await recarregar("clientes");
  } catch (err) { toast(err.message, "erro"); }
});

verificarSessao();