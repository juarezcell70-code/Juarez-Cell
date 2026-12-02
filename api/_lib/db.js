import { neon } from "@neondatabase/serverless";

if (!process.env.DATABASE_URL) throw new Error("Variável DATABASE_URL não configurada.");
export const sql = neon(process.env.DATABASE_URL);

export async function apagarImagemInterna(url) {
  const m = /^\/api\/imagens\?id=(\d{1,12})$/.exec(String(url || ""));
  if (m) await sql`DELETE FROM imagens WHERE id = ${Number(m[1])}`;
}