import { api } from "./api.js";
import {
  $, $$, esc, money, safeImg, toast, comprimirImagem, limpar, soDigitos, normalizar, fmtTel, mascaraTel,
  precoFinal, temPromo, STATUS_PEDIDO, STATUS_ENCOMENDA, PAGAMENTOS, dataBR,
} from "./utils.js";

const S = {
  produtos: [], categorias: [], cupons: [], banners: [], pedidos: [], encomendas: [], clientes: [],
  loja: { lojas: [], contatos: [] },
  filtroRes: "novo", filtroEnc: "abertas", conhecidos: new Set(), timer: null, encPendente: false,
  vars: [],                                  // cores do produto aberto no formulário
  rel: null, relDias: 30, relMetrica: "vendas",
};
const ROTAS = {
  produtos: "/api/produtos?todos=1",
  categorias: "/api/categorias?todos=1",
  cupons: "/api/cupons",
  banners: "/api/banners?todos=1",
  pedidos: "/api/pedidos?todos=1",
  encomendas: "/api/encomendas?todos=1",
  clientes: "/api/clientes",
  loja: "/api/loja?todos=1",
};
const arred = (v) => Math.round(Number(String(v).replace(",", ".")) * 100) / 100;
const linkZap = (tel, txt) => {
  let d = soDigitos(tel);
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(txt)}`;
};
const telBonito = (v) => {
  let d = soDigitos(v);
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  return fmtTel(d);
};
const corValida = (c) => /^#[0-9a-fA-F]{6}$/.test(String(c || ""));
const dataCurta = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
const temVar = (p) => Array.isArray(p.variacoes) && p.variacoes.length > 0;

function pintarCores(raiz = document) {
  $$("[data-cor]", raiz).forEach((el) => {
    if (corValida(el.dataset.cor)) el.style.background = el.dataset.cor;
    else el.classList.add("sem-cor");
  });
}

/* ===== SESSÃO ===== */
// Sem permissão ou sessão expirada: volta para a loja com o login aberto
function mostrarLogin() {
  clearInterval(S.timer);
  clearTimeout(timerInativo);
  location.replace("/?entrar=1");
}

async function chamar(caminho, op) {
  try {
    return await api(caminho, op);
  } catch (e) {
    if (e.status === 401 || e.status === 403) mostrarLogin();
    throw e;
  }
}

async function verificarSessao() {
  try {
    const { usuario } = await api("/api/auth");
    if (usuario?.papel === "admin") return entrar(usuario);
  } catch {}
  mostrarLogin();
}

async function entrar(u) {
  $("#adm-email").textContent = u.email;
  $("#carregando").hidden = true;
  $("#app").hidden = false;
  resetInativo();
  try {
    await recarregar(...Object.keys(ROTAS));
  } catch (e) {
    toast(e.message, "erro");
  }
  carregarRelatorio();
  S.conhecidos = new Set([...S.pedidos, ...S.encomendas].map((x) => x.codigo));
  clearInterval(S.timer);
  S.timer = setInterval(verificarNovos, 30000);
}

// Voltar: retorna à página anterior da loja (ou abre a loja, se veio direto)
function voltar() {
  let mesmoSite = false;
  try { mesmoSite = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch {}
  if (mesmoSite && history.length > 1) history.back();
  else location.href = "/";
}
$$("[data-voltar]").forEach((b) => b.addEventListener("click", voltar));

$("#sair").addEventListener("click", async () => {
  try { await api("/api/auth?acao=sair", { metodo: "POST" }); } catch {}
  clearInterval(S.timer);
  location.replace("/");
});

let timerInativo;
function resetInativo() {
  clearTimeout(timerInativo);
  if ($("#app").hidden) return;
  timerInativo = setTimeout(async () => {
    try { await api("/api/auth?acao=sair", { metodo: "POST" }); } catch {}
    mostrarLogin();
  }, 30 * 60000);
}
["click", "keydown", "touchstart"].forEach((ev) => addEventListener(ev, resetInativo, { passive: true }));

/* ===== DADOS ===== */
async function recarregar(...chaves) {
  const r = await Promise.all(chaves.map((k) => chamar(ROTAS[k])));
  chaves.forEach((k, i) => { S[k] = r[i]; });
  preencherCategorias();
  renderProdutos();
  renderCategorias();
  renderCupons();
  renderBanners();
  renderReservas();
  renderEncomendas();
  renderClientes();
  renderLojaAdm();
  renderPainel();
}

async function verificarNovos() {
  try {
    await recarregar("pedidos", "encomendas");
    let houve = false;
    [...S.pedidos, ...S.encomendas].forEach((x) => {
      if (!S.conhecidos.has(x.codigo)) {
        S.conhecidos.add(x.codigo);
        houve = true;
        avisar(`${x.codigo.startsWith("JC") ? "Nova reserva" : "Nova encomenda"}: ${x.codigo}`);
      }
    });
    if (houve) carregarRelatorio();
  } catch {}
}

function avisar(msg) {
  toast(msg);
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    g.connect(ctx.destination);
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.15, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    o.start();
    o.stop(ctx.currentTime + 0.6);
  } catch {}
}

$("#btn-atualizar").addEventListener("click", async () => {
  try {
    await recarregar(...Object.keys(ROTAS));
    carregarRelatorio();
    toast("Dados atualizados.");
  } catch (e) {
    toast(e.message, "erro");
  }
});

/* ===== NAVEGAÇÃO ENTRE ABAS ===== */
const TITULOS = {
  painel: "Painel", produtos: "Produtos", categorias: "Categorias", cupons: "Cupons de desconto",
  banners: "Banners da vitrine", reservas: "Reservas", encomendas: "Encomendas", clientes: "Clientes",
  loja: "Lojas e contatos",
};
function irParaAba(nome) {
  $$(".lateral nav button").forEach((x) => x.classList.toggle("ativo", x.dataset.view === nome));
  $$(".view").forEach((v) => v.classList.toggle("ativo", v.id === "v-" + nome));
  $("#titulo-view").textContent = TITULOS[nome];
  $("#lateral").classList.remove("aberta");
  if (nome === "painel") desenharGrafico();
}
$$(".lateral nav button").forEach((b) => b.addEventListener("click", () => irParaAba(b.dataset.view)));
$("#adm-menu").addEventListener("click", () => $("#lateral").classList.toggle("aberta"));
$$("[data-fechar]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));

/* ===== PAINEL ===== */
function renderPainel() {
  const ativos = S.produtos.filter((p) => p.ativo);
  const baixo = [];
  ativos.forEach((p) => {
    if (temVar(p)) p.variacoes.forEach((v) => { if (v.estoque <= 2) baixo.push({ nome: `${p.nome} (${v.nome})`, estoque: v.estoque }); });
    else if ((p.estoque || 0) <= 2) baixo.push({ nome: p.nome, estoque: p.estoque || 0 });
  });
  baixo.sort((a, b) => a.estoque - b.estoque);

  const novos = S.pedidos.filter((p) => p.status === "novo").length;
  const encNovas = S.encomendas.filter((e) => e.status === "novo").length;
  const encAbertas = S.encomendas.filter((e) => !["concluido", "cancelado"].includes(e.status)).length;
  const exclusivos = S.produtos.filter((p) => p.exclusivo).length;

  $("#stats").innerHTML = [
    ["Reservas novas", novos, novos ? "dest" : ""],
    ["Encomendas em aberto", encAbertas],
    ["Clientes cadastrados", S.clientes.filter((c) => c.papel === "cliente").length],
    ["Produtos na vitrine", ativos.length],
    ["Lançamentos exclusivos", exclusivos],
    ["Cupons ativos", S.cupons.filter((c) => c.ativo).length],
  ].map(([t, v, c]) => `<div class="stat ${c || ""}"><small>${t}</small><strong>${v}</strong></div>`).join("");

  $("#lista-baixo").innerHTML = baixo.slice(0, 8)
    .map((p) => `<div class="lin"><span>${esc(p.nome)}</span><b class="${p.estoque ? "amb" : "verm"}">${Number(p.estoque) || 0} un.</b></div>`)
    .join("") || `<p class="vazio-adm">Estoque em dia 👍</p>`;

  $("#lista-ultimas").innerHTML = S.pedidos.slice(0, 6)
    .map((p) => `<div class="lin"><span><b>${esc(p.codigo)}</b> · ${esc(p.clienteNome || "")}</span><span>${money(p.total)} · ${esc(STATUS_PEDIDO[p.status] || "")}</span></div>`)
    .join("") || `<p class="vazio-adm">Nenhuma reserva ainda.</p>`;

  $("#badge-res").textContent = novos || "";
  $("#badge-enc").textContent = encNovas || "";
  document.title = (novos + encNovas ? `(${novos + encNovas}) ` : "") + "Painel · Juarez Cell";
}

/* ===== DESEMPENHO (gráfico) ===== */
async function carregarRelatorio() {
  try {
    S.rel = await chamar(`/api/relatorio?dias=${S.relDias}`);
  } catch (e) {
    S.rel = null;
    $("#grafico").innerHTML = `<p class="vazio-adm">Não foi possível carregar o desempenho.</p>`;
    return;
  }
  renderDesempenho();
}

function renderDesempenho() {
  const r = S.rel;
  if (!r) return;
  const t = r.totais;
  $("#des-sub").textContent = `Últimos ${r.dias} dias · horário de Belém`;
  $("#des-kpis").innerHTML = [
    ["Vendas concluídas", money(t.vendas), "dest"],
    ["Valor reservado", money(t.reservado)],
    ["Reservas recebidas", t.reservas],
    ["Ticket médio", money(t.ticketMedio)],
    ["Novos clientes", t.novosClientes],
    ["Descontos em cupons", money(t.descontos)],
  ].map(([n, v, c]) => `<div class="kpi ${c || ""}"><small>${n}</small><strong>${v}</strong></div>`).join("");

  $("#lista-top").innerHTML = r.top.length
    ? r.top.map((p, i) => `<div class="lin"><span><b class="pos">${i + 1}</b> ${esc(p.nome)}</span><span>${p.qtd} un. · ${money(p.valor)}</span></div>`).join("")
    : `<p class="vazio-adm">Sem reservas no período.</p>`;

  desenharGrafico();
}

// Teto "redondo" para o eixo vertical
function tetoBonito(max, ehDinheiro) {
  if (max <= 0) return ehDinheiro ? 100 : 4;
  if (!ehDinheiro) return Math.max(4, Math.ceil(max / 4) * 4);
  const pot = Math.pow(10, Math.floor(Math.log10(max)));
  const n = max / pot;
  const passo = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return passo * pot;
}

function rotuloY(v, ehDinheiro) {
  if (!ehDinheiro) return String(Math.round(v));
  if (v >= 1000) return `R$ ${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
}

function caminhoBarra(x, yTopo, w, h) {
  if (h <= 0.5) return "";
  const r = Math.min(4, w / 2, h);
  return `M${x},${yTopo + h} V${yTopo + r} Q${x},${yTopo} ${x + r},${yTopo} H${x + w - r} Q${x + w},${yTopo} ${x + w},${yTopo + r} V${yTopo + h} Z`;
}

function desenharGrafico() {
  const box = $("#grafico");
  const r = S.rel;
  if (!r) { box.innerHTML = `<p class="vazio-adm">Carregando...</p>`; return; }
  if (!box.clientWidth) return; // aba escondida: desenha quando abrir

  const ehDinheiro = S.relMetrica === "vendas";
  const dados = r.serie.map((d) => ({ ...d, v: ehDinheiro ? d.vendas : d.reservas }));
  const W = Math.max(320, box.clientWidth);
  const H = 260;
  const ml = 70, mr = 10, mt = 12, mb = 30;
  const pw = W - ml - mr;
  const ph = H - mt - mb;
  const teto = tetoBonito(Math.max(...dados.map((d) => d.v), 0), ehDinheiro);
  const banda = pw / dados.length;
  const larg = Math.max(2, banda - 2); // 2px de espaço entre as barras
  const y = (v) => mt + ph - (v / teto) * ph;

  // Grade e eixo Y (4 divisões)
  let grade = "";
  for (let i = 0; i <= 4; i++) {
    const v = (teto / 4) * i;
    const yy = y(v);
    grade += `<line x1="${ml}" x2="${W - mr}" y1="${yy}" y2="${yy}" class="${i === 0 ? "eixo" : "grade"}"/>`;
    grade += `<text x="${ml - 8}" y="${yy + 4}" class="rot-y">${esc(rotuloY(v, ehDinheiro))}</text>`;
  }

  // Barras + áreas de toque (maiores que a barra)
  let barras = "";
  let toques = "";
  const passoRot = Math.ceil(dados.length / 7);
  let rotX = "";
  dados.forEach((d, i) => {
    const x = ml + i * banda + (banda - larg) / 2;
    const yt = y(d.v);
    barras += `<path class="barra" data-i="${i}" d="${caminhoBarra(x, yt, larg, mt + ph - yt)}"/>`;
    toques += `<rect class="toque" data-i="${i}" x="${ml + i * banda}" y="${mt}" width="${banda}" height="${ph}"/>`;
    if ((dados.length - 1 - i) % passoRot === 0) {
      rotX += `<text x="${ml + i * banda + banda / 2}" y="${H - 10}" class="rot-x">${esc(dataCurta(d.dia).slice(0, 5))}</text>`;
    }
  });

  const titulo = ehDinheiro ? "Vendas concluídas por dia (R$)" : "Reservas recebidas por dia";
  const tabela = dados.map((d) => `<tr><td>${esc(dataCurta(d.dia))}</td><td>${d.reservas}</td><td>${money(d.vendas)}</td><td>${money(d.reservado)}</td></tr>`).join("");

  box.innerHTML = `
    <p class="graf-titulo">${titulo}</p>
    <div class="graf-area">
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="${esc(titulo)} nos últimos ${r.dias} dias">
        ${grade}${barras}${rotX}${toques}
      </svg>
      <div class="graf-dica" id="graf-dica" hidden></div>
    </div>
    <details class="graf-tabela"><summary>Ver dados em tabela</summary>
      <div class="tabela-wrap"><table class="tabela mini"><thead><tr><th>Dia</th><th>Reservas</th><th>Vendas concluídas</th><th>Valor reservado</th></tr></thead><tbody>${tabela}</tbody></table></div>
    </details>`;

  const svg = $("svg", box);
  const dica = $("#graf-dica");
  const mostrar = (i) => {
    const d = dados[i];
    if (!d) return;
    $$(".barra", svg).forEach((b) => b.classList.toggle("on", Number(b.dataset.i) === i));
    dica.innerHTML = `<b>${esc(dataCurta(d.dia))}</b>
      <span>Vendas concluídas: <strong>${money(d.vendas)}</strong></span>
      <span>Reservas: <strong>${d.reservas}</strong></span>
      <span>Valor reservado: <strong>${money(d.reservado)}</strong></span>`;
    dica.hidden = false;
    const escala = svg.clientWidth / W;
    const cx = (ml + i * banda + banda / 2) * escala;
    const larguraDica = dica.offsetWidth;
    dica.style.left = `${Math.max(0, Math.min(svg.clientWidth - larguraDica, cx - larguraDica / 2))}px`;
  };
  const esconder = () => {
    dica.hidden = true;
    $$(".barra", svg).forEach((b) => b.classList.remove("on"));
  };
  svg.addEventListener("pointermove", (e) => {
    const t = e.target.closest(".toque");
    if (t) mostrar(Number(t.dataset.i));
  });
  svg.addEventListener("pointerleave", esconder);
}

$("#des-metrica").addEventListener("click", (e) => {
  const b = e.target.closest("[data-m]");
  if (!b) return;
  S.relMetrica = b.dataset.m;
  $$("#des-metrica button").forEach((x) => x.classList.toggle("ativo", x === b));
  desenharGrafico();
});
$("#des-dias").addEventListener("click", (e) => {
  const b = e.target.closest("[data-d]");
  if (!b) return;
  S.relDias = Number(b.dataset.d);
  $$("#des-dias button").forEach((x) => x.classList.toggle("ativo", x === b));
  carregarRelatorio();
});
let redimTimer;
addEventListener("resize", () => {
  clearTimeout(redimTimer);
  redimTimer = setTimeout(desenharGrafico, 200);
});

/* ===== IMAGENS ===== */
function ligarImagem(pref, max) {
  const hid = $(`#${pref}-imagem`);
  const prev = $(`#${pref}-preview`);
  const mostrar = () => {
    const s = safeImg(hid.value);
    prev.innerHTML = s ? `<img src="${esc(s)}" alt="">` : "Sem imagem";
  };
  $(`#${pref}-arquivo`).addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    prev.textContent = "Processando...";
    try {
      hid.value = await comprimirImagem(file, max);
      $(`#${pref}-url`).value = "";
    } catch (err) {
      toast(err.message, "erro");
    }
    mostrar();
    e.target.value = "";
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

/* ===== CATEGORIAS ===== */
function preencherCategorias() {
  const nomes = S.categorias.map((c) => c.nome);
  const selProd = $("#p-categoria");
  const atual = selProd.value;
  selProd.innerHTML = `<option value="">Sem categoria</option>` + nomes.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("");
  if (nomes.includes(atual)) selProd.value = atual;

  const filtro = $("#filtro-prod-cat");
  const f = filtro.value;
  filtro.innerHTML = `<option value="">Todas as categorias</option>` + nomes.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("");
  if (nomes.includes(f)) filtro.value = f;
}

function renderCategorias() {
  $("#tb-categorias").innerHTML = S.categorias.map((c) => {
    const n = S.produtos.filter((p) => p.categoria === c.nome).length;
    return `<tr data-id="${esc(c.id)}">
      <td><input class="inp-tab" data-k="nome" maxlength="40" value="${esc(c.nome)}" aria-label="Nome"></td>
      <td><input class="inp-tab curto" data-k="ordem" type="number" step="1" value="${Number(c.ordem) || 0}" aria-label="Ordem"></td>
      <td>${n} ${n === 1 ? "produto" : "produtos"}</td>
      <td class="acoes"><button data-a="salvar-cat">Salvar</button><button data-a="excluir-cat" class="perigo">Excluir</button></td>
    </tr>`;
  }).join("") || `<tr><td colspan="4" class="vazio-adm">Nenhuma categoria. Crie a primeira acima.</td></tr>`;
}

$("#form-categoria").addEventListener("submit", async (e) => {
  e.preventDefault();
  const nome = limpar($("#cat-nome").value, 40);
  if (nome.length < 2) return toast("Digite o nome da categoria.", "erro");
  try {
    await chamar("/api/categorias", { metodo: "POST", dados: { nome, ordem: Math.trunc(Number($("#cat-ordem").value) || 0) } });
    $("#cat-nome").value = "";
    toast(`Categoria “${nome}” criada.`);
    await recarregar("categorias");
  } catch (err) {
    toast(err.message, "erro");
  }
});

$("#tb-categorias").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const tr = b.closest("tr");
  const c = S.categorias.find((x) => x.id === tr.dataset.id);
  if (!c) return;
  const url = `/api/categorias?id=${encodeURIComponent(c.id)}`;
  try {
    if (b.dataset.a === "salvar-cat") {
      const nome = limpar(tr.querySelector("[data-k=nome]").value, 40);
      const ordem = Math.trunc(Number(tr.querySelector("[data-k=ordem]").value) || 0);
      if (nome.length < 2) return toast("O nome precisa ter pelo menos 2 letras.", "erro");
      await chamar(url, { metodo: "PUT", dados: { nome, ordem } });
      toast("Categoria salva.");
      await recarregar("categorias", "produtos");
    }
    if (b.dataset.a === "excluir-cat") {
      const n = S.produtos.filter((p) => p.categoria === c.nome).length;
      const aviso = n ? `\n\n${n} produto(s) ficarão "sem categoria" (não serão apagados).` : "";
      if (!confirm(`Excluir a categoria “${c.nome}”?${aviso}`)) return;
      await chamar(url, { metodo: "DELETE" });
      toast("Categoria excluída.");
      await recarregar("categorias", "produtos");
    }
  } catch (err) {
    toast(err.message, "erro");
  }
});

$("#p-nova-cat").addEventListener("click", async () => {
  const nome = limpar(prompt("Nome da nova categoria (ex.: Perfumaria):") || "", 40);
  if (!nome) return;
  if (nome.length < 2) return toast("O nome precisa ter pelo menos 2 letras.", "erro");
  try {
    await chamar("/api/categorias", { metodo: "POST", dados: { nome, ordem: S.categorias.length + 1 } });
    await recarregar("categorias");
    $("#p-categoria").value = nome;
    toast(`Categoria “${nome}” criada.`);
  } catch (err) {
    toast(err.message, "erro");
  }
});

/* ===== PRODUTOS ===== */
$("#busca-prod").addEventListener("input", renderProdutos);
$("#filtro-prod-cat").addEventListener("change", renderProdutos);
$("#novo-produto").addEventListener("click", () => abrirProdutoForm());
$("#p-lancamento").addEventListener("change", (e) => { $("#p-lanc-data-campo").hidden = !e.target.checked; });

function renderProdutos() {
  const b = normalizar($("#busca-prod").value);
  const c = $("#filtro-prod-cat").value;
  const lista = S.produtos.filter((p) => (!c || p.categoria === c) && (!b || normalizar(`${p.nome} ${p.marca}`).includes(b)));
  $("#tb-produtos").innerHTML = lista.map((p) => {
    const img = safeImg(p.imagem);
    const est = Number(p.estoque) || 0;
    const estoqueHtml = temVar(p)
      ? `<div class="estq-var ${est <= 2 ? "baixo" : ""}"><b>${est} un.</b>
           <span class="bolinhas">${p.variacoes.map((v) => `<i data-cor="${esc(v.cor)}" title="${esc(v.nome)}: ${v.estoque} un."></i>`).join("")}</span>
           <small>${p.variacoes.length} ${p.variacoes.length === 1 ? "cor" : "cores"}</small></div>`
      : `<div class="estq ${est <= 2 ? "baixo" : ""}"><button data-a="menos" aria-label="Diminuir">−</button><span>${est}</span><button data-a="mais" aria-label="Aumentar">+</button></div>`;
    const selo = p.exclusivo
      ? ` · <b class="selo-exc">🔓 Exclusivo${p.lancamentoAte ? ` até ${esc(dataCurta(p.lancamentoAte))}` : ""}</b>`
      : p.lancamento ? ` · <b class="mini">Lançamento liberado</b>` : "";
    return `<tr data-id="${esc(p.id)}">
      <td><div class="thumb">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ""}</div></td>
      <td><strong>${esc(p.nome)}</strong><small>${esc(p.marca || "")}${p.destaque ? ` · <b class="mini">Destaque</b>` : ""}${selo}</small></td>
      <td>${esc(p.categoria || "—")}</td>
      <td>${temPromo(p) ? `<s>${money(p.preco)}</s><br>` : ""}<b>${money(precoFinal(p))}</b></td>
      <td>${estoqueHtml}</td>
      <td><button class="pill ${p.ativo ? "on" : ""}" data-a="ativo">${p.ativo ? "Na vitrine" : "Oculto"}</button></td>
      <td class="acoes"><button data-a="editar">Editar</button><button data-a="excluir" class="perigo">Excluir</button></td>
    </tr>`;
  }).join("") || `<tr><td colspan="7" class="vazio-adm">Nenhum produto. Clique em “+ Novo produto”.</td></tr>`;
  pintarCores($("#tb-produtos"));
}

$("#tb-produtos").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const p = S.produtos.find((x) => x.id === b.closest("tr")?.dataset.id);
  if (!p) return;
  const url = `/api/produtos?id=${encodeURIComponent(p.id)}`;
  try {
    switch (b.dataset.a) {
      case "mais": await chamar(url, { metodo: "PATCH", dados: { estoqueDelta: 1 } }); break;
      case "menos": if (p.estoque > 0) await chamar(url, { metodo: "PATCH", dados: { estoqueDelta: -1 } }); break;
      case "ativo": await chamar(url, { metodo: "PATCH", dados: { ativo: !p.ativo } }); break;
      case "editar": return abrirProdutoForm(p);
      case "excluir":
        if (!confirm(`Excluir “${p.nome}”? Essa ação não pode ser desfeita.`)) return;
        await chamar(url, { metodo: "DELETE" });
        toast("Produto excluído.");
        break;
    }
    await recarregar("produtos");
  } catch (err) {
    toast(err.message, "erro");
  }
});

/* ----- Cores / opções no formulário ----- */
function renderVars() {
  $("#var-lista").innerHTML = S.vars.map((v, i) => `<div class="var-linha" data-i="${i}">
      <input type="color" data-k="cor" value="${corValida(v.cor) ? v.cor : "#18c1c7"}" aria-label="Cor" ${v.cor ? "" : "disabled"}>
      <input data-k="nome" maxlength="30" placeholder="Nome (ex.: Preta, 128GB)" value="${esc(v.nome)}" aria-label="Nome da cor/opção">
      <input data-k="estoque" type="number" min="0" step="1" value="${Number(v.estoque) || 0}" aria-label="Quantidade">
      <label class="sem-cor-check"><input type="checkbox" data-k="semcor" ${v.cor ? "" : "checked"}> sem cor</label>
      <button type="button" class="var-rem" data-rem aria-label="Remover">×</button>
    </div>`).join("");
  atualizarTotalVar();
}

function atualizarTotalVar() {
  const tem = S.vars.length > 0;
  const total = S.vars.reduce((s, v) => s + (Number(v.estoque) || 0), 0);
  const est = $("#p-estoque");
  est.disabled = tem;
  if (tem) est.value = total;
  $("#var-total").hidden = !tem;
  $("#var-total").textContent = `Estoque total: ${total} un. (soma das cores)`;
}

$("#var-add").addEventListener("click", () => {
  if (S.vars.length >= 30) return toast("Máximo de 30 cores/opções.", "erro");
  S.vars.push({ id: null, nome: "", cor: "#18c1c7", estoque: 1 });
  renderVars();
  $$("#var-lista [data-k=nome]").pop()?.focus();
});

$("#var-lista").addEventListener("input", (e) => {
  const linha = e.target.closest("[data-i]");
  if (!linha) return;
  const v = S.vars[Number(linha.dataset.i)];
  const k = e.target.dataset.k;
  if (k === "nome") v.nome = e.target.value;
  if (k === "cor") v.cor = e.target.value;
  if (k === "estoque") v.estoque = e.target.value === "" ? 0 : Number(e.target.value);
  atualizarTotalVar();
});

$("#var-lista").addEventListener("change", (e) => {
  if (e.target.dataset.k !== "semcor") return;
  const linha = e.target.closest("[data-i]");
  const v = S.vars[Number(linha.dataset.i)];
  const corInp = linha.querySelector("[data-k=cor]");
  v.cor = e.target.checked ? "" : corInp.value;
  corInp.disabled = e.target.checked;
});

$("#var-lista").addEventListener("click", (e) => {
  if (!e.target.closest("[data-rem]")) return;
  S.vars.splice(Number(e.target.closest("[data-i]").dataset.i), 1);
  renderVars();
});

function abrirProdutoForm(p = null) {
  $("#dlg-produto-titulo").textContent = p ? "Editar produto" : "Novo produto";
  $("#p-id").value = p?.id || "";
  $("#p-nome").value = p?.nome || "";
  $("#p-marca").value = p?.marca || "";
  preencherCategorias();
  const nomes = S.categorias.map((c) => c.nome);
  $("#p-categoria").value = p && nomes.includes(p.categoria) ? p.categoria : "";
  $("#p-preco").value = p?.preco ?? "";
  $("#p-promo").value = p?.precoPromo || "";
  $("#p-estoque").value = p?.estoque ?? 1;
  $("#p-desc").value = p?.descricao || "";
  $("#p-destaque").checked = !!p?.destaque;
  $("#p-ativo").checked = p ? !!p.ativo : true;
  $("#p-lancamento").checked = !!p?.lancamento;
  $("#p-lancamento-ate").value = p?.lancamentoAte || "";
  $("#p-lanc-data-campo").hidden = !p?.lancamento;
  S.vars = (p?.variacoes || []).map((v) => ({ id: v.id, nome: v.nome, cor: v.cor || "", estoque: v.estoque }));
  renderVars();
  const img = p?.imagem || "";
  $("#p-imagem").value = img;
  $("#p-url").value = img.startsWith("https:") ? img : "";
  mostrarImgProduto();
  $("#dlg-produto").showModal();
}

$("#form-produto").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = $("#p-id").value;
  const precoTxt = $("#p-preco").value;
  const nome = limpar($("#p-nome").value, 120);
  const preco = arred(precoTxt);
  const promo = $("#p-promo").value ? arred($("#p-promo").value) : 0;
  const estoque = Number($("#p-estoque").value);
  if (nome.length < 2) return toast("Informe o nome do produto.", "erro");
  if (precoTxt === "" || !(preco >= 0)) return toast("Preço inválido.", "erro");
  if (promo > 0 && promo >= preco) return toast("O preço promocional deve ser menor que o preço normal.", "erro");

  const variacoes = S.vars.map((v) => ({
    id: v.id || null,
    nome: limpar(v.nome, 30),
    cor: corValida(v.cor) ? v.cor : "",
    estoque: Number(v.estoque),
  }));
  for (const [i, v] of variacoes.entries()) {
    if (!v.nome) return toast(`Dê um nome para a cor/opção ${i + 1}.`, "erro");
    if (!Number.isInteger(v.estoque) || v.estoque < 0) return toast(`Quantidade inválida em “${v.nome}”.`, "erro");
  }
  if (!variacoes.length && (!Number.isInteger(estoque) || estoque < 0)) return toast("Estoque deve ser um número inteiro.", "erro");

  const lancamento = $("#p-lancamento").checked;
  const lancamentoAte = lancamento ? $("#p-lancamento-ate").value || null : null;
  if (lancamentoAte && lancamentoAte <= new Date().toISOString().slice(0, 10)) {
    return toast("A data de liberação precisa ser no futuro (ou deixe em branco).", "erro");
  }

  const btn = $("#p-salvar");
  btn.disabled = true;
  btn.textContent = "Salvando...";
  try {
    const imagem = await resolverImagem($("#p-imagem").value.trim());
    const dados = {
      nome,
      marca: limpar($("#p-marca").value, 40),
      categoria: $("#p-categoria").value,
      descricao: String($("#p-desc").value).trim().slice(0, 1500),
      preco, precoPromo: promo,
      estoque: variacoes.length ? 0 : estoque,
      destaque: $("#p-destaque").checked,
      ativo: $("#p-ativo").checked,
      imagem,
      variacoes,
      lancamento,
      lancamentoAte,
    };
    if (id) await chamar(`/api/produtos?id=${encodeURIComponent(id)}`, { metodo: "PUT", dados });
    else await chamar("/api/produtos", { metodo: "POST", dados });
    $("#dlg-produto").close();
    toast(lancamento ? "Produto salvo como lançamento exclusivo do clube!" : "Produto salvo!");
    await recarregar("produtos", "categorias");
  } catch (err) {
    toast(err.message, "erro");
  } finally {
    btn.disabled = false;
    btn.textContent = "Salvar produto";
  }
});

/* ===== CUPONS ===== */
$("#novo-cupom").addEventListener("click", () => abrirCupomForm());
$("#c-tipo").addEventListener("change", ajustarRotuloCupom);
$("#c-codigo").addEventListener("input", (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "");
});

function ajustarRotuloCupom() {
  $("#c-valor-rotulo").textContent = $("#c-tipo").value === "valor" ? "Desconto (R$) *" : "Desconto (%) *";
}

const textoDesconto = (c) => (c.tipo === "percentual" ? `${String(c.valor).replace(".", ",")}%` : money(c.valor));

function renderCupons() {
  const hoje = new Date().toISOString().slice(0, 10);
  $("#tb-cupons").innerHTML = S.cupons.map((c) => {
    const vencido = c.validade && c.validade < hoje;
    const esgotado = c.usosMax && c.usos >= c.usosMax;
    return `<tr data-id="${esc(c.id)}">
      <td><span class="codigo-cupom">${esc(c.codigo)}</span></td>
      <td><b>${textoDesconto(c)}</b></td>
      <td>${c.produtoId ? esc(c.produtoNome || "Produto removido") : "Loja toda"}</td>
      <td>${Number(c.minimo) > 0 ? money(c.minimo) : "—"}</td>
      <td class="${vencido ? "verm" : ""}">${dataCurta(c.validade)}${vencido ? " (vencido)" : ""}</td>
      <td class="${esgotado ? "verm" : ""}">${c.usos}${c.usosMax ? ` / ${c.usosMax}` : ""}</td>
      <td><button class="pill ${c.ativo ? "on" : ""}" data-a="ativo-cupom">${c.ativo ? "Ativo" : "Pausado"}</button></td>
      <td class="acoes"><button data-a="editar-cupom">Editar</button><button data-a="excluir-cupom" class="perigo">Excluir</button></td>
    </tr>`;
  }).join("") || `<tr><td colspan="8" class="vazio-adm">Nenhum cupom. Clique em “+ Novo cupom”.</td></tr>`;
}

function abrirCupomForm(c = null) {
  $("#dlg-cupom-titulo").textContent = c ? "Editar cupom" : "Novo cupom";
  $("#c-id").value = c?.id || "";
  $("#c-codigo").value = c?.codigo || "";
  $("#c-tipo").value = c?.tipo || "percentual";
  $("#c-valor").value = c?.valor ?? "";
  $("#c-produto").innerHTML = `<option value="">Loja toda (todos os produtos)</option>` +
    S.produtos.map((p) => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join("");
  $("#c-produto").value = c?.produtoId || "";
  $("#c-minimo").value = Number(c?.minimo) > 0 ? c.minimo : "";
  $("#c-validade").value = c?.validade || "";
  $("#c-usos").value = c?.usosMax || "";
  $("#c-ativo").checked = c ? !!c.ativo : true;
  ajustarRotuloCupom();
  $("#dlg-cupom").showModal();
}

$("#form-cupom").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = $("#c-id").value;
  const codigo = $("#c-codigo").value.trim().toUpperCase();
  const tipo = $("#c-tipo").value;
  const valor = arred($("#c-valor").value);
  if (!/^[A-Z0-9_-]{3,20}$/.test(codigo)) return toast("Código: de 3 a 20 letras ou números, sem espaço.", "erro");
  if (!(valor > 0)) return toast("Informe o valor do desconto.", "erro");
  if (tipo === "percentual" && valor > 100) return toast("O desconto em % não pode passar de 100.", "erro");

  const dados = {
    codigo, tipo, valor,
    produtoId: $("#c-produto").value || null,
    minimo: $("#c-minimo").value ? arred($("#c-minimo").value) : 0,
    validade: $("#c-validade").value || null,
    usosMax: $("#c-usos").value ? Math.trunc(Number($("#c-usos").value)) : null,
    ativo: $("#c-ativo").checked,
  };
  const btn = $("#c-salvar");
  btn.disabled = true;
  try {
    if (id) await chamar(`/api/cupons?id=${encodeURIComponent(id)}`, { metodo: "PUT", dados });
    else await chamar("/api/cupons", { metodo: "POST", dados });
    $("#dlg-cupom").close();
    toast(`Cupom ${codigo} salvo!`);
    await recarregar("cupons");
  } catch (err) {
    toast(err.message, "erro");
  } finally {
    btn.disabled = false;
  }
});

$("#tb-cupons").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const c = S.cupons.find((x) => x.id === b.closest("tr")?.dataset.id);
  if (!c) return;
  const url = `/api/cupons?id=${encodeURIComponent(c.id)}`;
  try {
    if (b.dataset.a === "editar-cupom") return abrirCupomForm(c);
    if (b.dataset.a === "ativo-cupom") await chamar(url, { metodo: "PATCH", dados: { ativo: !c.ativo } });
    if (b.dataset.a === "excluir-cupom") {
      if (!confirm(`Excluir o cupom ${c.codigo}?`)) return;
      await chamar(url, { metodo: "DELETE" });
      toast("Cupom excluído.");
    }
    await recarregar("cupons");
  } catch (err) {
    toast(err.message, "erro");
  }
});

/* ===== LOJAS E CONTATOS ===== */
const NOMES_TIPO = { whatsapp: "WhatsApp", telefone: "Telefone", email: "E-mail", instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook", site: "Site" };
const ICONES_TIPO = { whatsapp: "💬", telefone: "📞", email: "✉️", instagram: "📷", tiktok: "🎵", facebook: "👍", site: "🌐" };
const CAMPO_TIPO = {
  whatsapp: ["Número do WhatsApp *", "(91) 99999-9999"],
  telefone: ["Número de telefone *", "(91) 3333-4444"],
  email: ["E-mail *", "contato@juarezcell.com"],
  instagram: ["Usuário do Instagram *", "juarezcelloficial"],
  tiktok: ["Usuário do TikTok *", "juarezcell"],
  facebook: ["Link da página *", "https://facebook.com/..."],
  site: ["Endereço do site *", "https://..."],
};

function valorContatoBonito(c) {
  if (c.tipo === "whatsapp" || c.tipo === "telefone") return telBonito(c.valor);
  if (c.tipo === "instagram" || c.tipo === "tiktok") return "@" + c.valor;
  return c.valor;
}

function renderLojaAdm() {
  const { lojas, contatos } = S.loja;
  $("#lista-lojas").innerHTML = lojas.map((l) => `<article class="loja-adm ${l.ativo ? "" : "off"}" data-id="${esc(l.id)}">
      <div class="loja-adm-topo"><h4>📍 ${esc(l.nome)}</h4><button class="pill ${l.ativo ? "on" : ""}" data-a="ativo-loja">${l.ativo ? "No site" : "Oculta"}</button></div>
      <p>${esc(l.endereco)}</p>
      ${l.horario ? `<p class="dica">🕒 ${esc(l.horario)}</p>` : ""}
      ${l.whatsapp ? `<p class="dica">💬 ${esc(telBonito(l.whatsapp))}</p>` : ""}
      <div class="acoes"><button data-a="editar-loja">Editar</button><button data-a="excluir-loja" class="perigo">Excluir</button></div>
    </article>`).join("") || `<p class="vazio-adm">Nenhuma loja cadastrada.</p>`;

  $("#tb-contatos").innerHTML = contatos.map((c) => `<tr data-id="${esc(c.id)}">
      <td>${ICONES_TIPO[c.tipo] || ""} ${esc(NOMES_TIPO[c.tipo] || c.tipo)}</td>
      <td><strong>${esc(c.rotulo)}</strong></td>
      <td>${esc(valorContatoBonito(c))}</td>
      <td>${Number(c.ordem) || 0}</td>
      <td><button class="pill ${c.ativo ? "on" : ""}" data-a="ativo-contato">${c.ativo ? "No site" : "Oculto"}</button></td>
      <td class="acoes"><button data-a="editar-contato">Editar</button><button data-a="excluir-contato" class="perigo">Excluir</button></td>
    </tr>`).join("") || `<tr><td colspan="6" class="vazio-adm">Nenhum contato cadastrado.</td></tr>`;
}

$("#nova-loja").addEventListener("click", () => abrirLojaForm());
$("#novo-contato").addEventListener("click", () => abrirContatoForm());
mascaraTel($("#l-whatsapp"));

function abrirLojaForm(l = null) {
  $("#dlg-loja-titulo").textContent = l ? "Editar loja" : "Nova loja";
  $("#l-id").value = l?.id || "";
  $("#l-nome").value = l?.nome || "";
  $("#l-ordem").value = l?.ordem ?? S.loja.lojas.length + 1;
  $("#l-endereco").value = l?.endereco || "";
  $("#l-horario").value = l?.horario || "";
  $("#l-whatsapp").value = l?.whatsapp ? telBonito(l.whatsapp) : "";
  $("#l-ativo").checked = l ? !!l.ativo : true;
  $("#dlg-loja").showModal();
}

function ajustarCampoContato() {
  const [rot, ph] = CAMPO_TIPO[$("#ct-tipo").value] || ["Contato *", ""];
  $("#ct-valor-rotulo").textContent = rot;
  $("#ct-valor").placeholder = ph;
}
$("#ct-tipo").addEventListener("change", ajustarCampoContato);

function abrirContatoForm(c = null) {
  $("#dlg-contato-titulo").textContent = c ? "Editar contato" : "Novo contato";
  $("#ct-id").value = c?.id || "";
  $("#ct-tipo").value = c?.tipo || "whatsapp";
  $("#ct-rotulo").value = c?.rotulo || "";
  $("#ct-valor").value = c ? (c.tipo === "whatsapp" || c.tipo === "telefone" ? telBonito(c.valor) : c.valor) : "";
  $("#ct-ordem").value = c?.ordem ?? S.loja.contatos.length + 1;
  $("#ct-ativo").checked = c ? !!c.ativo : true;
  ajustarCampoContato();
  $("#dlg-contato").showModal();
}

$("#form-loja").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = $("#l-id").value;
  const dados = {
    nome: limpar($("#l-nome").value, 40),
    endereco: limpar($("#l-endereco").value, 200),
    horario: limpar($("#l-horario").value, 120),
    whatsapp: soDigitos($("#l-whatsapp").value),
    ordem: Math.trunc(Number($("#l-ordem").value) || 0),
    ativo: $("#l-ativo").checked,
  };
  if (dados.nome.length < 2) return toast("Informe o nome da loja.", "erro");
  if (dados.endereco.length < 5) return toast("Informe o endereço completo.", "erro");
  const btn = $("#l-salvar");
  btn.disabled = true;
  try {
    if (id) await chamar(`/api/loja?tipo=loja&id=${encodeURIComponent(id)}`, { metodo: "PUT", dados });
    else await chamar("/api/loja?tipo=loja", { metodo: "POST", dados });
    $("#dlg-loja").close();
    toast("Loja salva!");
    await recarregar("loja");
  } catch (err) {
    toast(err.message, "erro");
  } finally {
    btn.disabled = false;
  }
});

$("#form-contato").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = $("#ct-id").value;
  const dados = {
    tipo: $("#ct-tipo").value,
    rotulo: limpar($("#ct-rotulo").value, 40),
    valor: $("#ct-valor").value.trim().slice(0, 200),
    ordem: Math.trunc(Number($("#ct-ordem").value) || 0),
    ativo: $("#ct-ativo").checked,
  };
  if (dados.rotulo.length < 2) return toast("Dê um nome ao contato (ex.: Suporte).", "erro");
  if (!dados.valor) return toast("Preencha o contato.", "erro");
  const btn = $("#ct-salvar");
  btn.disabled = true;
  try {
    if (id) await chamar(`/api/loja?tipo=contato&id=${encodeURIComponent(id)}`, { metodo: "PUT", dados });
    else await chamar("/api/loja?tipo=contato", { metodo: "POST", dados });
    $("#dlg-contato").close();
    toast("Contato salvo!");
    await recarregar("loja");
  } catch (err) {
    toast(err.message, "erro");
  } finally {
    btn.disabled = false;
  }
});

$("#lista-lojas").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const l = S.loja.lojas.find((x) => x.id === b.closest("[data-id]")?.dataset.id);
  if (!l) return;
  const url = `/api/loja?tipo=loja&id=${encodeURIComponent(l.id)}`;
  try {
    if (b.dataset.a === "editar-loja") return abrirLojaForm(l);
    if (b.dataset.a === "ativo-loja") await chamar(url, { metodo: "PUT", dados: { ...l, ativo: !l.ativo } });
    if (b.dataset.a === "excluir-loja") {
      if (!confirm(`Excluir a loja “${l.nome}”?`)) return;
      await chamar(url, { metodo: "DELETE" });
      toast("Loja excluída.");
    }
    await recarregar("loja");
  } catch (err) {
    toast(err.message, "erro");
  }
});

$("#tb-contatos").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const c = S.loja.contatos.find((x) => x.id === b.closest("tr")?.dataset.id);
  if (!c) return;
  const url = `/api/loja?tipo=contato&id=${encodeURIComponent(c.id)}`;
  try {
    if (b.dataset.a === "editar-contato") return abrirContatoForm(c);
    if (b.dataset.a === "ativo-contato") await chamar(url, { metodo: "PUT", dados: { ...c, ativo: !c.ativo } });
    if (b.dataset.a === "excluir-contato") {
      if (!confirm(`Excluir o contato “${c.rotulo}”?`)) return;
      await chamar(url, { metodo: "DELETE" });
      toast("Contato excluído.");
    }
    await recarregar("loja");
  } catch (err) {
    toast(err.message, "erro");
  }
});

/* ===== BANNERS ===== */
$("#novo-banner").addEventListener("click", () => abrirBannerForm());

function renderBanners() {
  $("#lista-banners").innerHTML = S.banners.map((b) => {
    const img = safeImg(b.imagem);
    return `<article class="ban" data-id="${esc(b.id)}">
      <div class="ban-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : "Sem imagem (arte padrão)"}</div>
      <div class="ban-c"><div><strong>${esc(b.titulo || "(sem título)")}</strong><small> · ordem ${Number(b.ordem) || 0}</small></div>
        <div class="ban-acoes"><button class="pill ${b.ativo ? "on" : ""}" data-a="ativo">${b.ativo ? "Ativo" : "Inativo"}</button><button data-a="editar">Editar</button><button data-a="excluir" class="perigo">Excluir</button></div>
      </div></article>`;
  }).join("") || `<p class="vazio-adm">Nenhum banner. Enquanto isso, a loja mostra os banners padrão.</p>`;
}

$("#lista-banners").addEventListener("click", async (e) => {
  const a = e.target.closest("[data-a]");
  if (!a) return;
  const b = S.banners.find((x) => x.id === a.closest("[data-id]")?.dataset.id);
  if (!b) return;
  const url = `/api/banners?id=${encodeURIComponent(b.id)}`;
  try {
    if (a.dataset.a === "editar") return abrirBannerForm(b);
    if (a.dataset.a === "ativo") await chamar(url, { metodo: "PATCH", dados: { ativo: !b.ativo } });
    if (a.dataset.a === "excluir") {
      if (!confirm("Excluir este banner?")) return;
      await chamar(url, { metodo: "DELETE" });
      toast("Banner excluído.");
    }
    await recarregar("banners");
  } catch (err) {
    toast(err.message, "erro");
  }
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

  const btn = $("#b-salvar");
  btn.disabled = true;
  btn.textContent = "Salvando...";
  try {
    const imagem = await resolverImagem($("#b-imagem").value.trim());
    const dados = {
      titulo: limpar($("#b-titulo").value, 80),
      subtitulo: limpar($("#b-subtitulo").value, 160),
      etiqueta: limpar($("#b-etiqueta").value, 30),
      botaoTexto: limpar($("#b-botao").value, 30),
      link: limpar($("#b-link").value, 300),
      ordem: Math.trunc(Number($("#b-ordem").value) || 0),
      ativo: $("#b-ativo").checked,
      imagem,
    };
    if (id) await chamar(`/api/banners?id=${encodeURIComponent(id)}`, { metodo: "PUT", dados });
    else await chamar("/api/banners", { metodo: "POST", dados });
    $("#dlg-banner").close();
    toast("Banner salvo!");
    await recarregar("banners");
  } catch (err) {
    toast(err.message, "erro");
  } finally {
    btn.disabled = false;
    btn.textContent = "Salvar banner";
  }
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
    let estAtual = prod ? prod.estoque : null;
    if (prod && i.variacaoId && temVar(prod)) estAtual = prod.variacoes.find((v) => v.id === i.variacaoId)?.estoque ?? 0;
    const alerta = !prod
      ? `<em class="alerta">produto removido</em>`
      : (estAtual < i.qtd && !p.estoqueBaixado) ? `<em class="alerta">estoque atual: ${estAtual}</em>` : "";
    return `<li><span>${Number(i.qtd)}× ${esc(i.nome)}${i.variacao ? ` <b class="var-nome">${esc(i.variacao)}</b>` : ""}</span><span>${money(i.preco * i.qtd)}${alerta}</span></li>`;
  }).join("");
  const zap = p.clienteTelefone
    ? `<a href="${esc(linkZap(p.clienteTelefone, `Olá, ${nome.split(" ")[0]}! Aqui é da Juarez Cell, sobre sua reserva ${p.codigo}: `))}" target="_blank" rel="noopener">WhatsApp ${esc(telBonito(p.clienteTelefone))} ↗</a>`
    : "";
  const temDesc = Number(p.desconto) > 0;
  return `<article class="ped st-${esc(p.status)}" data-id="${esc(p.codigo)}">
    <header><div><strong>${esc(p.codigo)}</strong><small>${esc(dataBR(p.criadoEm))}</small></div><span class="st">${esc(STATUS_PEDIDO[p.status] || p.status)}</span></header>
    <div class="ped-cli"><b>${esc(nome)}</b>${zap}</div>
    <p class="ped-info">${p.entrega === "entrega" ? `Entrega: ${esc(p.endereco)}` : "Retirada na loja"} · ${esc(PAGAMENTOS[p.pagamento] || "")}${p.clienteEmail ? ` · ${esc(p.clienteEmail)}` : ""}</p>
    ${p.obs ? `<p class="ped-obs">“${esc(p.obs)}”</p>` : ""}
    <ul class="ped-itens">${itens}</ul>
    ${temDesc ? `<div class="ped-desc"><span>Subtotal ${money(p.subtotal)}</span><span>Cupom <b>${esc(p.cupom)}</b>: -${money(p.desconto)}</span></div>` : ""}
    <div class="ped-total"><span>Total (calculado pelo servidor)</span><strong>${money(p.total)}</strong></div>
    <footer>
      <select data-a="status" aria-label="Status">${FLUXO_P.map((s) => `<option value="${s}" ${s === p.status ? "selected" : ""}>${STATUS_PEDIDO[s]}</option>`).join("")}</select>
      <button data-a="excluir" class="perigo">Excluir</button>
    </footer>
  </article>`;
}

$("#filtro-res").addEventListener("click", (e) => {
  const b = e.target.closest("[data-f]");
  if (b) { S.filtroRes = b.dataset.f; renderReservas(); }
});

$("#lista-reservas").addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-a=status]");
  if (!sel) return;
  const codigo = sel.closest("[data-id]").dataset.id;
  sel.disabled = true;
  try {
    await chamar(`/api/pedidos?codigo=${encodeURIComponent(codigo)}`, { metodo: "PATCH", dados: { status: sel.value } });
    toast(`Reserva ${codigo}: ${STATUS_PEDIDO[sel.value]}`);
    await recarregar("pedidos", "produtos");
    carregarRelatorio();
  } catch (err) {
    toast(err.message, "erro");
    renderReservas();
  }
});

$("#lista-reservas").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a=excluir]");
  if (!b) return;
  const p = S.pedidos.find((x) => x.codigo === b.closest("[data-id]").dataset.id);
  if (!p) return;
  const aviso = p.estoqueBaixado && p.status !== "concluido"
    ? "\n\nAtenção: o estoque NÃO será devolvido. Para devolver, mude o status para “Cancelada” antes."
    : "";
  if (!confirm(`Excluir a reserva ${p.codigo}?${aviso}`)) return;
  try {
    await chamar(`/api/pedidos?codigo=${encodeURIComponent(p.codigo)}`, { metodo: "DELETE" });
    toast("Reserva excluída.");
    await recarregar("pedidos");
    carregarRelatorio();
  } catch (err) {
    toast(err.message, "erro");
  }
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
    const n = s === "todos" ? S.encomendas.length
      : s === "abertas" ? S.encomendas.filter(abertas).length
      : S.encomendas.filter((e) => e.status === s).length;
    const rot = s === "todos" ? "Todas" : s === "abertas" ? "Em aberto" : STATUS_ENCOMENDA[s];
    return `<button data-f="${s}" class="${s === f ? "ativo" : ""}">${rot}<em>${n}</em></button>`;
  }).join("");
  const itens = S.encomendas.filter((e) => f === "todos" || (f === "abertas" ? abertas(e) : e.status === f));
  lista.innerHTML = itens.map(cardEncomenda).join("") || `<p class="vazio-adm">Nenhuma encomenda aqui.</p>`;
}

function cardEncomenda(e) {
  const busca = `${e.produto} ${e.detalhes || ""}`.trim();
  const nome = e.clienteNome || "Cliente removido";
  const zap = e.clienteTelefone
    ? `<a href="${esc(linkZap(e.clienteTelefone, `Olá, ${nome.split(" ")[0]}! Aqui é da Juarez Cell, sobre sua encomenda ${e.codigo} (${e.produto}): `))}" target="_blank" rel="noopener">WhatsApp ${esc(telBonito(e.clienteTelefone))} ↗</a>`
    : "";
  return `<article class="ped st-${esc(e.status)}" data-id="${esc(e.codigo)}">
    <header><div><strong>${esc(e.codigo)}</strong><small>${esc(dataBR(e.criadoEm))}</small></div><span class="st">${esc(STATUS_ENCOMENDA[e.status] || e.status)}</span></header>
    <div class="ped-cli"><b>${esc(nome)}</b>${zap}</div>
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

$("#filtro-enc").addEventListener("click", (e) => {
  const b = e.target.closest("[data-f]");
  if (b) { S.filtroEnc = b.dataset.f; renderEncomendas(true); }
});

$("#lista-encomendas").addEventListener("focusout", () => setTimeout(() => {
  if (S.encPendente && !$("#lista-encomendas").contains(document.activeElement)) renderEncomendas();
}, 250));

$("#lista-encomendas").addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-a]");
  if (!b) return;
  const card = b.closest("[data-id]");
  const codigo = card.dataset.id;
  const url = `/api/encomendas?codigo=${encodeURIComponent(codigo)}`;
  const campo = (c) => card.querySelector(`[data-c=${c}]`).value;
  try {
    if (b.dataset.a === "salvar-enc") {
      b.disabled = true;
      await chamar(url, {
        metodo: "PATCH",
        dados: {
          status: campo("status"),
          valorOrcado: campo("valorOrcado") === "" ? 0 : arred(campo("valorOrcado")),
          previsao: campo("previsao"),
          mensagemCliente: limpar(campo("mensagemCliente"), 200),
        },
      });
      toast(`Encomenda ${codigo} atualizada.`);
      document.activeElement?.blur();
      await recarregar("encomendas");
      renderEncomendas(true);
    }
    if (b.dataset.a === "excluir-enc") {
      if (!confirm(`Excluir a encomenda ${codigo}?`)) return;
      await chamar(url, { metodo: "DELETE" });
      toast("Encomenda excluída.");
      await recarregar("encomendas");
    }
  } catch (err) {
    toast(err.message, "erro");
  } finally {
    b.disabled = false;
  }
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
    <td>${c.telefone ? `<a href="${esc(linkZap(c.telefone, `Olá, ${c.nome.split(" ")[0]}! Aqui é da Juarez Cell. `))}" target="_blank" rel="noopener">${esc(telBonito(c.telefone))}</a>` : "—"}</td>
    <td>${c.novidades ? `<span class="pill on">Sim</span>` : `<span class="pill">Não</span>`}</td>
    <td>${Number(c.pedidos) || 0}</td>
    <td>${esc(dataBR(c.criadoEm))}</td>
    <td class="acoes">${c.papel === "admin" ? "" : `<button data-a="bloquear" class="${c.ativo ? "perigo" : ""}">${c.ativo ? "Bloquear" : "Desbloquear"}</button>`}</td>
  </tr>`).join("") || `<tr><td colspan="7" class="vazio-adm">Nenhum cliente encontrado.</td></tr>`;
}

$("#tb-clientes").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-a=bloquear]");
  if (!b) return;
  const c = S.clientes.find((x) => x.id === Number(b.closest("tr").dataset.id));
  if (!c) return;
  if (!confirm(`${c.ativo ? "Bloquear" : "Desbloquear"} ${c.nome}?`)) return;
  try {
    await chamar(`/api/clientes?id=${c.id}`, { metodo: "PATCH", dados: { ativo: !c.ativo } });
    toast(c.ativo ? "Cliente bloqueado." : "Cliente desbloqueado.");
    await recarregar("clientes");
  } catch (err) {
    toast(err.message, "erro");
  }
});

/* ===== INÍCIO ===== */
verificarSessao();