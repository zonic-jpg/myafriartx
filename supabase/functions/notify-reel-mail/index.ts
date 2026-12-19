// MyAfriArt NotifyMe by email. The database's own scheduler calls this once an hour and presents a key kept in
// notify_secrets. An email goes only to members who ticked "email me" and are due one (notify_email_due).
// Every email carries a signed link to stop them, which the site answers at /stop-emails.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SITE = (Deno.env.get("PUBLIC_APP_URL") ?? "https://myafriart.com").replace(/\/+$/, "");
const FROM = "MyAfriArt <noreply@zonicme.com.ng>";
const REPLY_TO = "info@zonicme.com.ng";
const MAX_PER_RUN = 50;
const FONT = "-apple-system,BlinkMacSystemFont,'SF Pro Text','Helvetica Neue',Helvetica,Arial,sans-serif";

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const norm = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function secret(name: string): Promise<string> {
  const { data } = await admin.from("notify_secrets").select("value").eq("name", name).maybeSingle();
  return String(data?.value ?? "");
}

function same(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function hmacHex(key: string, msg: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type Piece = { title: string; image_url: string; medium: string | null; short_code: string | null; artist: { name: string | null } | null };

let catalogue: Piece[] | null = null;
async function picksFor(categories: string[]): Promise<Piece[]> {
  if (!catalogue) {
    const { data } = await admin
      .from("artworks")
      .select("title, image_url, medium, short_code, artist:artists(name)")
      .eq("is_active", true)
      .eq("lifecycle_status", "in_catalogue")
      .eq("content_source", "live")
      .like("image_url", "https://%")
      .order("created_at", { ascending: false })
      .limit(80);
    catalogue = (data ?? []) as unknown as Piece[];
  }
  const cats = (categories ?? []).map(norm).filter(Boolean);
  const pool = cats.length ? catalogue.filter((a) => !a.medium || cats.includes(norm(a.medium))) : [...catalogue];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3);
}

function emailHtml(pieces: Piece[], stopUrl: string): string {
  const cards = pieces
    .map((p) => {
      const href = p.short_code ? `${SITE}/piece/${encodeURIComponent(p.short_code)}` : `${SITE}/notify/inbox`;
      return `<tr><td style="padding:0 0 18px">
        <a href="${esc(href)}" style="text-decoration:none;color:#1c1917">
          <img src="${esc(p.image_url)}" alt="${esc(p.title)}" width="512" style="display:block;width:100%;max-width:512px;height:auto;border-radius:6px;border:0">
          <div style="padding-top:8px;font-size:15px;font-weight:600">${esc(p.title)}</div>
          ${p.artist?.name ? `<div style="font-size:13px;color:#57534e">${esc(p.artist.name)}</div>` : ""}
        </a></td></tr>`;
    })
    .join("");
  return `<div style="background:#faf8f5;padding:24px 12px;font-family:${FONT};color:#1c1917">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:10px">
    <tr><td style="padding:24px 24px 8px">
      <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#a8522a">MyAfriArt · NotifyMe</div>
      <h1 style="margin:8px 0 6px;font-size:22px;line-height:1.25">Your reel is ready</h1>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#44403c">A few pieces chosen from what you asked to see. Open your reel for the full set.</p>
    </td></tr>
    <tr><td style="padding:0 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${cards}</table></td></tr>
    <tr><td style="padding:4px 24px 24px">
      <a href="${SITE}/notify/inbox" style="display:inline-block;background:#a8522a;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-size:15px;font-weight:600">Open my reel</a>
    </td></tr>
    <tr><td style="padding:16px 24px 22px;border-top:1px solid #e7e5e4;font-size:12px;line-height:1.5;color:#78716c">
      You are getting this because you asked MyAfriArt to email you when a reel is ready.
      <a href="${esc(stopUrl)}" style="color:#78716c;text-decoration:underline">Stop these emails</a>.
      Please do not reply to this address. Write to ${REPLY_TO} instead.<br>
      ZonicMe Hub, M2, Transcorp Hilton, 1 Aguiyi Ironsi Road, Abuja.
    </td></tr>
  </table></div>`;
}

async function sendOne(userId: string, categories: string[], key: string, apiKey: string) {
  const { data: u } = await admin.auth.admin.getUserById(userId);
  const to = String(u?.user?.email ?? "").trim();
  if (!/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(to)) return { ok: false, why: "no_email" };
  const pieces = await picksFor(categories);
  if (!pieces.length) return { ok: false, why: "nothing_to_show" };
  const stopUrl = `${SITE}/stop-emails?u=${userId}&t=${await hmacHex(key, userId)}`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: FROM,
      to: [to],
      reply_to: REPLY_TO,
      subject: "Your MyAfriArt reel is ready",
      html: emailHtml(pieces, stopUrl),
      headers: { "List-Unsubscribe": `<${stopUrl}>` },
    }),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok || !out?.id) return { ok: false, why: `mail_${r.status}` };
  return { ok: true, why: "sent" };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  const cronKey = await secret("cron_key");
  if (!same(cronKey, (req.headers.get("x-cron-key") || "").trim())) return json({ ok: false, error: "not allowed" }, 403);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_) { /* empty body is fine */ }

  const key = await secret("unsubscribe_key");
  const apiKey = Deno.env.get("RESEND_API_KEY") || "";
  if (!key) return json({ ok: false, error: "no signing key" }, 500);

  // One sample to one named member, for checking the email itself. Does not count as their reel email.
  if (typeof body.sample_for === "string" && /^[0-9a-f-]{36}$/i.test(body.sample_for)) {
    if (!apiKey) return json({ ok: false, error: "Email sending is not set up." });
    const { data: p } = await admin.from("notify_preferences").select("categories").eq("user_id", body.sample_for).maybeSingle();
    const res = await sendOne(body.sample_for, ((p?.categories ?? []) as string[]), key, apiKey);
    return json({ ok: res.ok, result: res.why });
  }

  const { data: due, error } = await admin.rpc("notify_email_due");
  if (error) return json({ ok: false, error: "could not read who is due" }, 500);
  const rows = ((due ?? []) as { user_id: string; categories: string[] | null }[]).slice(0, MAX_PER_RUN);
  if (body.dry === true) return json({ ok: true, dry: true, due: rows.length, mail_ready: !!apiKey });
  if (!apiKey) return json({ ok: false, error: "Email sending is not set up.", due: rows.length });

  const tally: Record<string, number> = {};
  for (const row of rows) {
    let res = { ok: false, why: "error" };
    try { res = await sendOne(row.user_id, row.categories ?? [], key, apiKey); } catch (_) { /* counted as error */ }
    tally[res.why] = (tally[res.why] ?? 0) + 1;
    // Stamp the time even when there was nothing to show, so one member is not retried every hour.
    if (res.ok || res.why === "nothing_to_show" || res.why === "no_email") {
      await admin.from("notify_preferences").update({ email_last_sent_at: new Date().toISOString() }).eq("user_id", row.user_id);
    }
  }
  return json({ ok: true, due: rows.length, tally });
});
