// Video "walkout" de las compras del Mercado abierto y del Fast Track (ver supabase/sql/2026-11-15-walkout-video.sql)
// y video de resumen al cerrar el Mercado (kind "recap", ver supabase/sql/2026-12-16-walkout-plantilla-y-resumen.sql).
// La llama el workflow walkout.yml de GitHub Actions con ?job=<id>&token=<token>:
//   GET            → datos de la compra para grabar el video
//   POST video/mp4 → guarda el video y lo manda al grupo de WhatsApp
//   POST &fail=1   → plan B (también lo usa pg_cron): el mensaje de antes, texto + foto, solo WhatsApp
// Se despliega sin verificación de JWT: la autorización es el token de un solo uso del job.
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const IS_TEST = (Deno.env.get("SUPABASE_URL") || "").includes("bcvzgwnwjtcmtbhwruhi");
const SITE = IS_TEST ? "https://vickrdzdev.github.io/torneofifa-pruebas/" : "https://torneofifa.com/";
const PHOTO_BASE = "https://cdn3.futbin.com/content/fifa27/img/players/";  // igual que en index.html
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

async function purchaseInfo(purchaseId: string) {
  const { data: job } = await sb.from("walkout_jobs").select("note").eq("purchase_id", purchaseId).maybeSingle();
  const { data: pu } = await sb.from("team_purchases").select("id, season_id, player_id, card_id, card_name, pos, rat, wf, sm, price, created_at").eq("id", purchaseId).maybeSingle();
  if (!pu) return null;
  const { data: pl } = await sb.from("players").select("name").eq("id", pu.player_id).maybeSingle();
  const buyer = pl?.name || "Alguien";
  return {
    ...pu, buyer,
    // En el video no se dice a quién compró: la sorpresa está en el video. El plan B (foto) sí lo dice.
    title: "💸 " + buyer + " hizo una compra",
    titleFull: "💸 " + buyer + " compró a " + pu.card_name,
    // Mercado abierto: solo el título. Fast Track: + quién sigue de turno.
    body: job?.note || "",
  };
}

// Cambia el job de "pending" al estado dado; solo uno gana (video o plan B).
async function claim(jobId: string, status: string) {
  const { data } = await sb.from("walkout_jobs").update({ status, done_at: new Date().toISOString() })
    .eq("id", jobId).eq("status", "pending").select("id").maybeSingle();
  return !!data;
}
async function setResult(jobId: string, result: string) {
  await sb.from("walkout_jobs").update({ result }).eq("id", jobId);
}

// Plan B: el aviso de antes, pero solo al grupo (kind "wa_only": sin push). El resumen: solo el texto.
type Job = { id: string; purchase_id: string | null; season_id: string | null; kind: string; payload: Record<string, string> | null };
async function fallback(job: Job, why: string) {
  if (job.kind === "recap") {
    const r = await recapInfo(job);
    await sb.from("notifications").upsert({
      season_id: job.season_id, key: "recapwa:" + job.id, kind: "wa_only", title: r.title, body: r.body,
      url: "./?m=transacciones", whatsapp: true, send_at: new Date().toISOString(),
    }, { onConflict: "key", ignoreDuplicates: true });
    await setResult(job.id, "plan B: " + why);
    try {
      await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/notify", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") }, body: "{}",
      });
    } catch (_) { /* lo toma pg_cron */ }
    return;
  }
  const info = await purchaseInfo(job.purchase_id!);
  if (!info) { await setResult(job.id, "compra borrada"); return; }
  let photo: string | null = null;
  try {
    const mk = await (await fetch(SITE + "market.json")).json();
    const row = mk.rows.find((r: unknown[]) => r[0] === info.card_id);
    const p = row ? row[mk.cols.indexOf("photo")] : null;
    if (p) photo = PHOTO_BASE + p;
  } catch (_) { /* sin foto: solo texto */ }
  await sb.from("notifications").upsert({
    season_id: info.season_id, key: "buywa:" + info.id, kind: "wa_only", title: info.titleFull, body: info.body,
    url: "./?m=transacciones", whatsapp: true, wa_photo: photo, send_at: new Date().toISOString(),
  }, { onConflict: "key", ignoreDuplicates: true });
  await setResult(job.id, "plan B: " + why);
  // Que notify lo mande ya (si no, pg_cron lo toma en menos de un minuto).
  try {
    await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/notify", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") }, body: "{}",
    });
  } catch (_) { /* lo toma pg_cron */ }
}

// Escudo firmado y nombre del equipo de un player.
async function teamOf(p: { name: string; team_name: string | null; logo_path: string | null }) {
  const signed = p.logo_path ? (await sb.storage.from("logos").createSignedUrl(p.logo_path, 3600)).data : null;
  return { team: p.team_name || p.name, logo: signed ? signed.signedUrl : null };
}
// Resumen del cierre del Mercado: compras (sin el Draft inicial) y ventas de la ventana, por equipo.
async function recapInfo(job: Job) {
  const p = job.payload || {};
  const since = p.since ? Date.parse(p.since) : -Infinity, until = Date.parse(p.until);
  const inWin = (t: string | null) => !!t && Date.parse(t) > since && Date.parse(t) <= until;
  const { data: rows } = await sb.from("team_purchases").select("player_id, card_id, card_name, pos, rat, draft, created_at, sold_at")
    .eq("season_id", job.season_id).order("created_at");
  const { data: players } = await sb.from("players").select("id, name, team_name, logo_path, sort_order").eq("season_id", job.season_id).order("sort_order");
  const card = (r: { card_id: number; card_name: string; pos: string; rat: number }) => ({ card_id: r.card_id, card_name: r.card_name, pos: r.pos, rat: r.rat });
  const teams = [];
  for (const pl of players || []) {
    const mine = (rows || []).filter((r) => r.player_id === pl.id);
    const buys = mine.filter((r) => r.draft !== "initial" && inWin(r.created_at)).map(card);
    const sells = mine.filter((r) => inWin(r.sold_at)).sort((a, b) => Date.parse(a.sold_at!) - Date.parse(b.sold_at!)).map(card);
    if (!buys.length && !sells.length) continue;
    const t = await teamOf(pl);
    teams.push({ owner: pl.name, name: t.team, logo: t.logo, buys, sells });
  }
  const lines = teams.map((t) => "*" + t.owner + "*: " + [t.buys.length ? "➕ " + t.buys.map((b) => b.card_name).join(", ") : "", t.sells.length ? "➖ " + t.sells.map((b) => b.card_name).join(", ") : ""].filter(Boolean).join(" · "));
  // WhatsApp no acepta textos muy largos junto al video: si no cabe la lista, solo los conteos.
  const counts = teams.map((t) => "*" + t.owner + "*: " + [t.buys.length ? t.buys.length + (t.buys.length === 1 ? " compra" : " compras") : "",
    t.sells.length ? t.sells.length + (t.sells.length === 1 ? " venta" : " ventas") : ""].filter(Boolean).join(" · "));
  const body = lines.join("\n").length <= 800 ? lines.join("\n") : counts.join("\n");
  return { label: p.label, teams, title: "📊 Así quedó el Mercado rumbo a la " + p.label, body };
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const jobId = u.searchParams.get("job") || "", token = u.searchParams.get("token") || "";
  if (!/^[0-9a-f-]{36}$/.test(jobId) || !token) return json({ error: "falta job" }, 400);
  const { data: job } = await sb.from("walkout_jobs").select("id, purchase_id, season_id, kind, payload, token, status").eq("id", jobId).maybeSingle();
  if (!job || job.token !== token) return json({ error: "no autorizado" }, 403);
  if (job.status !== "pending") return json({ error: "ya procesado: " + job.status }, 409);

  if (req.method === "GET" && job.kind === "recap") {
    const r = await recapInfo(job);
    return json({ kind: "recap", label: r.label, teams: r.teams });
  }
  if (req.method === "GET") {
    const info = await purchaseInfo(job.purchase_id);
    if (!info) return json({ error: "compra borrada" }, 404);
    // Escudo del equipo de quien compra (destino de la transferencia; el origen es su club real).
    const { data: p } = await sb.from("players").select("name, team_name, logo_path").eq("id", info.player_id).maybeSingle();
    const signed = p && p.logo_path ? (await sb.storage.from("logos").createSignedUrl(p.logo_path, 3600)).data : null;
    // Plantilla del comprador antes de esta compra (en el video la tarjeta vuela al siguiente lugar).
    const { data: sq } = await sb.from("team_purchases").select("card_id, card_name, pos, rat").eq("player_id", info.player_id).eq("season_id", info.season_id)
      .is("sold_at", null).neq("id", info.id).lt("created_at", info.created_at).order("created_at");
    return json({ card_id: info.card_id, card_name: info.card_name, pos: info.pos, rat: info.rat, wf: info.wf, sm: info.sm, price: info.price, buyer: info.buyer,
      buyer_team: p ? (p.team_name || p.name) : null, buyer_logo: signed ? signed.signedUrl : null, squad: sq || [], squad_max: 14 });
  }
  if (req.method !== "POST") return json({ error: "método" }, 405);

  if (u.searchParams.get("fail")) {
    if (!(await claim(job.id, "fallback"))) return json({ error: "ya procesado" }, 409);
    await fallback(job, u.searchParams.get("why") || "sin video");
    return json({ ok: true, fallback: true });
  }

  const mp4 = new Uint8Array(await req.arrayBuffer());
  if (mp4.length < 10000 || mp4.length > 15 * 1024 * 1024) return json({ error: "video inválido" }, 400);
  if (!(await claim(job.id, "sent"))) return json({ error: "ya procesado" }, 409);
  const info = job.kind === "recap" ? await recapInfo(job) : await purchaseInfo(job.purchase_id);
  if (!info) { await setResult(job.id, "compra borrada"); return json({ error: "compra borrada" }, 404); }

  const { data: secrets } = await sb.from("app_secrets").select("name, value");
  const sec = Object.fromEntries((secrets || []).map((s) => [s.name, s.value]));
  try {
    const path = `walkout/${job.id}.mp4`;
    const up = await sb.storage.from("whatsapp").upload(path, mp4, { contentType: "video/mp4", upsert: true });
    if (up.error) throw new Error("storage " + up.error.message);
    const { data: signed } = await sb.storage.from("whatsapp").createSignedUrl(path, 3600);
    if (!signed) throw new Error("liga temporal");
    const caption = (IS_TEST ? "🧪 PRUEBAS\n" : "") + "*" + info.title + "*" + (info.body ? "\n" + info.body : "");
    const r = await fetch(`${sec.greenapi_url}/waInstance${sec.greenapi_instance}/sendFileByUrl/${sec.greenapi_token}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId: sec.whatsapp_group, urlFile: signed.signedUrl, fileName: "walkout.mp4", caption }),
    });
    const txt = (await r.text()).slice(0, 120);
    if (!r.ok) throw new Error("Green-API " + r.status + " " + txt);
    await setResult(job.id, "video enviado " + Math.round(mp4.length / 1024) + " KB · imágenes " + (u.searchParams.get("imgs") || "?") + " · " + txt);
    return json({ ok: true });
  } catch (e) {
    // El video no salió: el mensaje de antes para no perder la compra.
    await fallback(job, String((e as Error).message || e).slice(0, 120));
    return json({ ok: false, fallback: true, error: String(e) }, 502);
  }
});
