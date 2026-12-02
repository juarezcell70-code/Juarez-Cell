import { db, auth, CATEGORIAS } from "./firebase-config.js";
import { signInWithEmailAndPassword, onAuthStateChanged, signOut, setPersistence, browserSessionPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, getDoc, addDoc, updateDoc, deleteDoc, onSnapshot, serverTimestamp, runTransaction, query, orderBy, limit, increment } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { $, $$, esc, money, safeImg, toast, comprimirImagem, limpar, soDigitos, precoFinal, temPromo, STATUS_PEDIDO, STATUS_ENCOMENDA, PAGAMENTOS, dataBR } from "./utils.js";

const S = { produtos: [], banners: [], pedidos: [], encomendas: [], subs: [], filtroRes: "novo", filtroEnc: "abertas", primeira: {}, encPendente: false };
const arred = (v) => Math.round(Number(String(v).replace(",", ".")) * 100) / 100;
const amigavel = (m) => Object.assign(new Error(m), { amigavel: true });

/* ===== LOGIN ===== */
const TENT = "jc_adm_tent";
function minutosBloqueio() {
  try { const d = JSON.parse(localStorage.getItem(TENT) || "{}"); if (d.ate && Date.now() < d.ate) return Math.ceil((d.ate - Date.now()) / 60000); } catch {}
  return 0;
}
function registrarFalha() {
  try {
    const d = JSON.parse(localStorage.getItem(TENT) || "{}");
    d.n = (d.n || 0) + 1;
    if (d.n >= 5) { d.ate = Date.now() + 10 * 60000; d.n = 0; }
    localStorage.setItem(TENT, JSON.stringify(d));
  } catch {}
}

$("#form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const erro = $("#login-erro"); erro.textContent = "";
  const min = minutosBloqueio();
  if (min) { erro.textContent = `Muitas tentativas. Aguarde ${min} min.`; return; }
  const btn = $("#btn-entrar"); btn.disabled = true; btn.textContent = "Entrando...";
  try {
    await setPersistence(auth, browserSessionPersistence);
    await signInWithEmailAndPassword(auth, $("#login-email").value.trim(), $("#login-senha").value);
    try { localStorage.removeItem(TENT); } catch {}
  } catch {
    registrarFalha();
    erro.textContent = "E-mail ou senha inválidos.";
  } finally { btn.disabled = false; btn.textContent = "Entrar"; $("#login-senha").value = ""; }
});

onAuthStateChanged(auth, async (user) => {
  if (!user) return mostrarLogin();
  try {
    const adm = await getDoc(doc(db, "admins", user.uid));
    if (!adm.exists()) throw new Error();
    $("#adm-email").textContent = user.email || "";
    mostrarApp();
  } catch {
    await signOut(auth);
    mostrarLogin("Esta conta não tem acesso ao painel.");
  }
});

function mostrarLogin(msg = "") {
  parar();
  Object.assign(S, { produtos: [], banners: [], pedidos: [], encomendas: [] });
  $("#app").hidden = true;
  $("#tela-login").hidden = false;
  if (msg) $("#login-erro").textContent = msg;
  clearTimeout(timerInativo);
}
function mostrarApp() {
  $("#tela-login").hidden = true;
  $("#app").hidden = false;
  iniciar();
  resetInativo();
}
$("#sair").addEventListener("click", () => signOut(auth));

/* Saída automática após 30 min sem uso */
let timerInativo;
function resetInativo() {
  clearTimeout(timerInativo);
  if (!auth.currentUser) return;
  timerInativo = setTimeout(() => { signOut(auth); toast("Sessão encerrada por inatividade.", "erro"); }, 30 * 60000);
}
["click", "keydown", "touchstart", "scroll"].forEach((ev) => addEventListener(ev, resetInativo, { passive: true }));

/* ===== TEMPO REAL ===== */
function parar() { S.subs.forEach((u) => u()); S.subs = []; }
function erroSnap(e) { console.error(e); toast("Erro de permissão ao carregar dados.", "erro"); }

function iniciar() {
  parar();
  S.primeira = { pedidos: true, encomendas: true };
  S.subs.push(onSnapshot(collection(db, "produtos"), (s) => {
    S.produtos = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
    renderProdutos(); renderPainel(); renderReservas();
  }, erroSnap));
  S.subs.push(onSnapshot(collection(db, "banners"), (s) => {
    S.banners = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
    renderBanners();
  }, erroSnap));
  S.subs.push(onSnapshot(query(collection(db, "pedidos"), orderBy("criadoEm", "desc"), limit(300)), (s) => {
    if (!S.primeira.pedidos) s.docChanges().forEach((c) => c.type === "added" && avisar(`Nova reserva: ${c.doc.id}`));
    S.primeira.pedidos = false;
    S.pedidos = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderReservas(); renderPainel();
  }, erroSnap));
  S.subs.push(onSnapshot(query(collection(db, "encomendas"), orderBy("criadoEm", "desc"), limit(300)), (s) => {
    if (!S.primeira.encomendas) s.docChanges().forEach((c) => c.type === "added" && avisar(`Nova encomenda: ${c.doc.id}`));
    S.primeira.encomendas = false;
    S.encomendas = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderEncomendas(); renderPainel();
  }, erroSnap));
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

/* ===== NAVEGAÇÃO ===== */
const TITULOS = { painel: "Painel", produtos: "Produtos", banners: "Banners da vitrine", reservas: "Reservas", encomendas: "Encomendas" };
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
  const baixo = S.produtos.filter((p) => p.ativo && (p.estoque || 0) <= 2).sort((a, b) => (a.estoque || 0) - (b.estoque || 0));
  const novos = S.pedidos.filter((p) => p.status === "novo").length;
  const encNovas = S.encomendas.filter((e) => e.status === "novo").length;
  const encAbertas = S.encomendas.filter((e) => !["concluido", "cancelado"].includes(e.status)).length;
  const agora = new Date();
  const vendas = S.pedidos.filter((p) => {
    if (p.status !== "concluido" || !p.criadoEm?.toDate) return false;
    const d = p.criadoEm.toDate();
    return d.getMonth() === agora.getMonth() && d.getFullYear() === agora.getFullYear();
  }).reduce((s, p) => s + (Number(p.total) || 0), 0);
  const valorEstoque = S.produtos.reduce((s, p) => s + precoFinal(p) * (Number(p.estoque) || 0), 0);

  $("#stats").innerHTML = [
    ["Vendas concluídas no mês", money(vendas), "dest"],
    ["Reservas novas", novos],
    ["Encomendas em aberto", encAbertas],
    ["Produtos na vitrine", ativos.length],
    ["Estoque baixo", baixo.length],
    ["Valor em estoque", money(valorEstoque)],
  ].map(([t, v, c]) => `<div class="stat ${c || ""}"><small>${t}</small><strong>${v}</strong></div>`).join("");

  $("#lista-baixo").innerHTML = baixo.slice(0, 8).map((p) => `<div class="lin"><span>${esc(p.nome)}</span><b class="${p.estoque ? "amb" : "verm"}">${Number(p.estoque) || 0} un.</b></div>`).join("")
    || `<p class="vazio-adm">Estoque em dia 👍</p>`;
  $("#lista-ultimas").innerHTML = S.pedidos.slice(0, 6).map((p) => `<div class="lin"><span><b>${esc(p.id)}</b> · ${esc(p.cliente?.nome || "")}</span><span>${money(p.total)} · ${esc(STATUS_PEDIDO[p.status] || "")}</span></div>`).join("")
    || `<p class="vazio-adm">Nenhuma reserva ainda.</p>`;
  $("#badge-res").textContent = novos || "";
  $("#badge-enc").textContent = encNovas || "";
  document.title = (novos + encNovas ? `(${novos + encNovas}) ` : "") + "Painel · Juarez Cell";
}

/* ===== IMAGENS (upload comprimido ou link) ===== */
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

/* ===== PRODUTOS ===== */
$("#p-categoria").innerHTML = CATEGORIAS.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
$("#filtro-prod-cat").innerHTML = `<option value="">Todas as categorias</option>` + CATEGORIAS.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
$("#busca-prod").addEventListener("input", renderProdutos);
$("#filtro-prod-cat").addEventListener("change", renderProdutos);
$("#novo-produto").addEventListener("click", () => abrirProdutoForm());

function renderProdutos() {
  const b = $("#busca-prod").value.trim().toLowerCase(), c = $("#filtro-prod-cat").value;
  const lista = S.produtos.filter((p) => (!c || p.categoria === c) && (!b || `${p.nome} ${p.marca || ""}`.toLowerCase().includes(b)));
  $("#tb-produtos").innerHTML = lista.map((p) => { const img = safeImg(p.imagem), est = Number(p.estoque) || 0;
    return `<tr data-id="${esc(p.id)}">
      <td><div class="thumb">${img ? `<img src="${esc(img)}" alt="">` : ""}</div></td>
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
  const ref = doc(db, "produtos", p.id);
  try {
    switch (b.dataset.a) {
      case "mais": await updateDoc(ref, { estoque: increment(1), atualizadoEm: serverTimestamp() }); break;
      case "menos": if ((p.estoque || 0) > 0) await updateDoc(ref, { estoque: increment(-1), atualizadoEm: serverTimestamp() }); break;
      case "ativo": await updateDoc(ref, { ativo: !p.ativo, atualizadoEm: serverTimestamp() }); break;
      case "editar": abrirProdutoForm(p); break;
      case "excluir":
        if (confirm(`Excluir “${p.nome}”? Essa ação não pode ser desfeita.`)) { await deleteDoc(ref); toast("Produto excluído."); }
        break;
    }
  } catch (err) { console.error(err); toast("Não foi possível concluir a ação.", "erro"); }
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
  const id = $("#p-id").value;
  const nome = limpar($("#p-nome").value, 120);
  const precoTxt = $("#p-preco").value;
  const preco = arred(precoTxt);
  const promo = $("#p-promo").value ? arred($("#p-promo").value) : 0;
  const estoque = Number($("#p-estoque").value);
  const imagem = $("#p-imagem").value.trim();
  if (nome.length < 2) return toast("Informe o nome do produto.", "erro");
  if (precoTxt === "" || !(preco >= 0)) return toast("Preço inválido.", "erro");
  if (!(promo >= 0) || (promo > 0 && promo >= preco)) return toast("O preço promocional deve ser menor que o preço normal.", "erro");
  if (!Number.isInteger(estoque) || estoque < 0) return toast("Estoque deve ser um número inteiro.", "erro");
  if (imagem && !safeImg(imagem)) return toast("Link de imagem inválido (use https://).", "erro");
  if (imagem.length > 900000) return toast("Imagem muito pesada.", "erro");

  const dados = {
    nome, marca: limpar($("#p-marca").value, 40),
    categoria: CATEGORIAS.includes($("#p-categoria").value) ? $("#p-categoria").value : CATEGORIAS[0],
    descricao: String($("#p-desc").value).trim().slice(0, 1500),
    preco, precoPromo: promo, estoque,
    destaque: $("#p-destaque").checked, ativo: $("#p-ativo").checked,
    imagem, atualizadoEm: serverTimestamp(),
  };
  const btn = $("#p-salvar"); btn.disabled = true;
  try {
    if (id) await updateDoc(doc(db, "produtos", id), dados);
    else await addDoc(collection(db, "produtos"), { ...dados, criadoEm: serverTimestamp() });
    $("#dlg-produto").close(); toast("Produto salvo!");
  } catch (err) { console.error(err); toast("Erro ao salvar o produto.", "erro"); }
  finally { btn.disabled = false; }
});

/* ===== BANNERS ===== */
$("#novo-banner").addEventListener("click", () => abrirBannerForm());

function renderBanners() {
  $("#lista-banners").innerHTML = S.banners.map((b) => { const img = safeImg(b.imagem);
    return `<article class="ban" data-id="${esc(b.id)}">
      <div class="ban-img">${img ? `<img src="${esc(img)}" alt="">` : "Arte padrão (sem imagem)"}</div>
      <div class="ban-c"><div><strong>${esc(b.titulo || "(sem título)")}</strong><small> · ordem ${Number(b.ordem) || 0}</small></div>
        <div class="ban-acoes"><button class="pill ${b.ativo ? "on" : ""}" data-a="ativo">${b.ativo ? "Ativo" : "Inativo"}</button><button data-a="editar">Editar</button><button data-a="excluir" class="perigo">Excluir</button></div>
      </div></article>`; }).join("") || `<p class="vazio-adm">Nenhum banner. Enquanto isso, a loja mostra os banners padrão.</p>`;
}

$("#lista-banners").addEventListener("click", async (e) => {
  const a = e.target.closest("[data-a]"); if (!a) return;
  const b = S.banners.find((x) => x.id === a.closest("[data-id]")?.dataset.id); if (!b) return;
  const ref = doc(db, "banners", b.id);
  try {
    if (a.dataset.a === "ativo") await updateDoc(ref, { ativo: !b.ativo, atualizadoEm: serverTimestamp() });
    if (a.dataset.a === "editar") abrirBannerForm(b);
    if (a.dataset.a === "excluir" && confirm("Excluir este banner?")) { await deleteDoc(ref); toast("Banner excluído."); }
  } catch (err) { console.error(err); toast("Não foi possível concluir a ação.", "erro"); }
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
  const id = $("#b-id").value, imagem = $("#b-imagem").value.trim();
  const titulo = limpar($("#b-titulo").value, 80);
  const ordem = Math.trunc(Number($("#b-ordem").value) || 0);
  if (!imagem && !titulo) return toast("Coloque uma imagem ou um título.", "erro");
  if (imagem && !safeImg(imagem)) return toast("Link de imagem inválido (use https://).", "erro");
  const dados = {
    titulo, subtitulo: limpar($("#b-subtitulo").value, 160), etiqueta: limpar($("#b-etiqueta").value, 30),
    botaoTexto: limpar($("#b-botao").value, 30), link: limpar($("#b-link").value, 300),
    ordem, ativo: $("#b-ativo").checked, imagem, atualizadoEm: serverTimestamp(),
  };
  const btn = $("#b-salvar"); btn.disabled = true;
  try {
    if (id) await updateDoc(doc(db, "banners", id), dados);
    else await addDoc(collection(db, "banners"), { ...dados, criadoEm: serverTimestamp() });
    $("#dlg-banner").close(); toast("Banner salvo!");
  } catch (err) { console.error(err); toast("Erro ao salvar o banner.", "erro"); }
  finally { btn.disabled = false; }
});

/* ===== RESERVAS ===== */
const FLUXO_P = ["novo", "confirmado", "separado", "concluido", "cancelado"];
const BAIXA_ESTOQUE = ["confirmado", "separado", "concluido"];

function linkZap(tel, texto) { return `https://wa.me/55${soDigitos(tel)}?text=${encodeURIComponent(texto)}`; }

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
  const itens = Array.isArray(p.itens) ? p.itens : [];
  let totalReal = 0;
  const linhas = itens.map((i) => {
    const prod = S.produtos.find((x) => x.id === i.id);
    const q = Number(i.qtd) || 0, pago = Number(i.preco) || 0;
    const atual = prod ? precoFinal(prod) : pago;
    totalReal += atual * q;
    const alerta = !prod ? `<em class="alerta">produto removido</em>` : Math.abs(atual - pago) > 0.009 ? `<em class="alerta">preço atual ${money(atual)}</em>` : "";
    return `<li><span>${q}× ${esc(i.nome)}</span><span>${money(pago * q)}${alerta}</span></li>`;
  }).join("");
  const divergente = Math.abs(totalReal - (Number(p.total) || 0)) > 0.009;
  const nome = p.cliente?.nome || "";
  return `<article class="ped st-${esc(p.status)}" data-id="${esc(p.id)}">
    <header><div><strong>${esc(p.id)}</strong><small>${esc(dataBR(p.criadoEm))}</small></div><span class="st">${esc(STATUS_PEDIDO[p.status] || p.status)}</span></header>
    <div class="ped-cli"><b>${esc(nome)}</b><a href="${esc(linkZap(p.cliente?.telefone, `Olá, ${nome.split(" ")[0]}! Aqui é da Juarez Cell, sobre sua reserva ${p.id}: `))}" target="_blank" rel="noopener">WhatsApp ↗</a></div>
    <p class="ped-info">${p.entrega === "entrega" ? `Entrega: ${esc(p.endereco || "")}` : "Retirada na loja"} · ${esc(PAGAMENTOS[p.pagamento] || "")}</p>
    ${p.obs ? `<p class="ped-obs">“${esc(p.obs)}”</p>` : ""}
    <ul class="ped-itens">${linhas}</ul>
    <div class="ped-total"><span>Total</span><strong>${money(p.total)}</strong>${divergente ? `<em class="alerta">Total pelos preços atuais: ${money(totalReal)}</em>` : ""}</div>
    <footer>
      <select data-a="status" aria-label="Status">${FLUXO_P.map((s) => `<option value="${s}" ${s === p.status ? "selected" : ""}>${STATUS_PEDIDO[s]}</option>`).join("")}</select>
      <button data-a="excluir" class="perigo">Excluir</button>
    </footer>
  </article>`;
}

$("#filtro-res").addEventListener("click", (e) => { const b = e.target.closest("[data-f]"); if (b) { S.filtroRes = b.dataset.f; renderReservas(); } });

$("#lista-reservas").addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-a=status]"); if (!sel) return;
  const id = sel.closest("[data-id]").dataset.id;
  sel.disabled = true;
  try { await mudarStatusPedido(id, sel.value); toast(`Reserva ${id}: ${STATUS_PEDIDO[sel.value]}`); }
  catch (err) { console.error(err); toast(err.amigavel ? err.message : "Não foi possível atualizar.", "erro"); renderReservas(); }
  finally { sel.disabled = false; }
});

$("#lista-reservas").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a=excluir]"); if (!b) return;
  const p = S.pedidos.find((x) => x.id === b.closest("[data-id]").dataset.id); if (!p) return;
  const aviso = p.estoqueBaixado && p.status !== "concluido" ? "\n\nAtenção: o estoque desta reserva NÃO será devolvido. Para devolver, mude o status para “Cancelada” antes." : "";
  if (!confirm(`Excluir a reserva ${p.id}?${aviso}`)) return;
  try { await deleteDoc(doc(db, "pedidos", p.id)); toast("Reserva excluída."); }
  catch (err) { console.error(err); toast("Não foi possível excluir.", "erro"); }
});

// Baixa/devolve estoque automaticamente, de forma segura (transação)
async function mudarStatusPedido(id, novo) {
  if (!STATUS_PEDIDO[novo]) return;
  await runTransaction(db, async (t) => {
    const ref = doc(db, "pedidos", id);
    const snap = await t.get(ref);
    if (!snap.exists()) throw amigavel("Reserva não encontrada.");
    const ped = snap.data();
    const itens = Array.isArray(ped.itens) ? ped.itens : [];
    const ids = itens.map((i) => i.id);
    const valido = itens.every((i) => typeof i.id === "string" && /^[A-Za-z0-9]{1,40}$/.test(i.id) && Number.isInteger(i.qtd) && i.qtd >= 1 && i.qtd <= 99);
    if (!valido || new Set(ids).size !== ids.length) throw amigavel("Reserva com itens inválidos — confira com o cliente.");

    const baixado = !!ped.estoqueBaixado, precisa = BAIXA_ESTOQUE.includes(novo);
    const refs = ids.map((pid) => doc(db, "produtos", pid));
    const prods = precisa !== baixado ? await Promise.all(refs.map((r) => t.get(r))) : [];

    if (precisa && !baixado) {
      prods.forEach((ps, k) => { if (ps.exists() && (ps.data().estoque || 0) < itens[k].qtd) throw amigavel(`Estoque insuficiente: ${ps.data().nome}`); });
      prods.forEach((ps, k) => { if (ps.exists()) t.update(refs[k], { estoque: (ps.data().estoque || 0) - itens[k].qtd }); });
    } else if (!precisa && baixado) {
      prods.forEach((ps, k) => { if (ps.exists()) t.update(refs[k], { estoque: (ps.data().estoque || 0) + itens[k].qtd }); });
    }
    t.update(ref, { status: novo, estoqueBaixado: precisa, atualizadoEm: serverTimestamp() });
  });
}

/* ===== ENCOMENDAS ===== */
const FLUXO_E = ["novo", "cotacao", "pedido_feito", "chegou", "concluido", "cancelado"];
const abertas = (e) => !["concluido", "cancelado"].includes(e.status);

function renderEncomendas(forcar = false) {
  const lista = $("#lista-encomendas");
  const ativo = document.activeElement;
  if (!forcar && lista.contains(ativo) && /INPUT|SELECT/.test(ativo.tagName)) { S.encPendente = true; return; }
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
  const busca = `${e.produto || ""} ${e.detalhes || ""}`.trim();
  const nome = e.cliente?.nome || "";
  return `<article class="ped st-${esc(e.status)}" data-id="${esc(e.id)}">
    <header><div><strong>${esc(e.id)}</strong><small>${esc(dataBR(e.criadoEm))}</small></div><span class="st">${esc(STATUS_ENCOMENDA[e.status] || e.status)}</span></header>
    <div class="ped-cli"><b>${esc(nome)}</b><a href="${esc(linkZap(e.cliente?.telefone, `Olá, ${nome.split(" ")[0]}! Aqui é da Juarez Cell, sobre sua encomenda ${e.id} (${e.produto}): `))}" target="_blank" rel="noopener">WhatsApp ↗</a></div>
    <div class="enc-prod"><strong>${Number(e.qtd) || 1}× ${esc(e.produto)}</strong>${e.detalhes ? `<p>${esc(e.detalhes)}</p>` : ""}</div>
    ${e.obs ? `<p class="ped-obs">“${esc(e.obs)}”</p>` : ""}
    <div class="enc-busca">
      <a href="${esc(`https://www.google.com/search?tbm=shop&q=${encodeURIComponent(busca)}`)}" target="_blank" rel="noopener noreferrer">Cotar no Google Shopping ↗</a>
      <a href="${esc(`https://lista.mercadolivre.com.br/${encodeURIComponent(busca)}`)}" target="_blank" rel="noopener noreferrer">Mercado Livre ↗</a>
    </div>
    <div class="enc-campos">
      <label>Valor ao cliente (R$)<input type="number" step="0.01" min="0" data-c="valorOrcado" value="${Number(e.valorOrcado) > 0 ? esc(e.valorOrcado) : ""}"></label>
      <label>Previsão de chegada<input type="date" data-c="previsao" value="${esc(e.previsao || "")}"></label>
      <label class="full">Mensagem ao cliente (aparece no acompanhamento)<input maxlength="200" data-c="mensagemCliente" value="${esc(e.mensagemCliente || "")}"></label>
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
  const card = b.closest("[data-id]"), id = card.dataset.id, ref = doc(db, "encomendas", id);
  const campo = (c) => card.querySelector(`[data-c=${c}]`).value;
  try {
    if (b.dataset.a === "salvar-enc") {
      const status = campo("status");
      if (!STATUS_ENCOMENDA[status]) return;
      const valor = campo("valorOrcado");
      const previsao = /^\d{4}-\d{2}-\d{2}$/.test(campo("previsao")) ? campo("previsao") : "";
      b.disabled = true;
      await updateDoc(ref, { status, valorOrcado: valor === "" ? 0 : arred(valor), previsao, mensagemCliente: limpar(campo("mensagemCliente"), 200), atualizadoEm: serverTimestamp() });
      toast(`Encomenda ${id} atualizada.`);
      renderEncomendas(true);
    }
    if (b.dataset.a === "excluir-enc" && confirm(`Excluir a encomenda ${id}?`)) { await deleteDoc(ref); toast("Encomenda excluída."); }
  } catch (err) { console.error(err); toast("Não foi possível salvar.", "erro"); }
  finally { b.disabled = false; }
});