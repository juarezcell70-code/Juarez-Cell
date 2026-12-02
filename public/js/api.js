export async function api(caminho, { metodo = "GET", dados } = {}) {
  const opcoes = { method: metodo, credentials: "same-origin", headers: {} };
  if (metodo !== "GET") {
    opcoes.headers["Content-Type"] = "application/json";
    opcoes.body = JSON.stringify(dados ?? {});
  }
  let r;
  try { r = await fetch(caminho, opcoes); }
  catch { throw Object.assign(new Error("Sem conexão. Verifique sua internet."), { status: 0 }); }
  let json = null;
  try { json = await r.json(); } catch {}
  if (!r.ok) throw Object.assign(new Error(json?.erro || "Falha na comunicação com o servidor."), { status: r.status });
  return json;
}