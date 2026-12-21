// Tells the super admin, by email, that items in an app's recycle bin are about to be removed for good.
// Each app's database calls this from its hourly recycle-bin job and presents a key kept in notify_secrets.
// The recipient is fixed: the founding owner. Nothing is removed until this note has been delivered and three days have passed.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const OWNER = "oadeagbo@gmail.com";
const FROM = "ZonicMe <noreply@zonicme.com.ng>";
const REPLY_TO = "info@zonicme.com.ng";
const APPS = ["MyAfriArt", "MyYanga", "Owanbe", "MyRubba", "AdSpot", "Sydef", "ConfirmAhead", "ZonicMe"];
const HOSTS = ["myafriart.com", "myyanga.com", "myowanbe.com", "myrubba.com", "adspotng.com", "mysydef.com", "confirmahead.com", "zonicme.com.ng"];

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function same(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  const { data } = await admin.from("notify_secrets").select("value").eq("name", "recycle_notice_key").maybeSingle();
  if (!same(String(data?.value ?? ""), (req.headers.get("x-notice-key") || "").trim())) return json({ ok: false, error: "not allowed" }, 403);

  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch (_) { return json({ ok: false, error: "bad request" }, 400); }
  const app = String(b.app || "");
  const count = Number(b.count);
  const firstDate = String(b.first_date || "").slice(0, 20);
  let url = "";
  try {
    const u = new URL(String(b.admin_url || ""));
    if (u.protocol === "https:" && HOSTS.includes(u.hostname)) url = u.toString();
  } catch (_) { /* no link */ }
  if (!APPS.includes(app) || !Number.isInteger(count) || count < 1 || count > 100000 || !/^\d{1,2} [A-Za-z]{3} \d{4}$/.test(firstDate) || !url) {
    return json({ ok: false, error: "bad request" }, 400);
  }

  const apiKey = Deno.env.get("RESEND_API_KEY") || "";
  if (!apiKey) return json({ ok: false, error: "Email sending is not set up." });
  const items = count === 1 ? "1 removed item" : `${count} removed items`;
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Helvetica Neue',Helvetica,Arial,sans-serif;max-width:520px;color:#1c1917">
    <p style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#78716c;margin:0 0 6px">${esc(app)} · Recycle bin</p>
    <h2 style="margin:0 0 10px;font-size:20px">${esc(items)} will be removed for good from ${esc(firstDate)}</h2>
    <p style="font-size:14px;line-height:1.5">These were removed by an administrator about 30 days ago and are still held in the ${esc(app)} recycle bin. Nothing has been lost yet. From ${esc(firstDate)} they can no longer be brought back.</p>
    <p style="font-size:14px;line-height:1.5">To put any of them back, or to keep them for another 30 days, open the recycle bin.</p>
    <p><a href="${esc(url)}" style="display:inline-block;background:#1c1917;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-size:14px">Open the recycle bin</a></p>
    <p style="color:#78716c;font-size:12px;line-height:1.5">You are getting this because you are the super admin of ${esc(app)}. If you do nothing, the items are removed after the date above.</p></div>`;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [OWNER], reply_to: REPLY_TO, subject: `${app}: ${items} will leave the recycle bin from ${firstDate}`, html }),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok || !out?.id) return json({ ok: false, error: `mail ${r.status}` });
    return json({ ok: true });
  } catch (_) {
    return json({ ok: false, error: "mail unreachable" });
  }
});

