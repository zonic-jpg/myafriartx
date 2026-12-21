/**
 * Netlify Function — owner/admin bridge for MyAfriArt.
 * POST /api/admin-bridge  { action, ... }
 *
 * Privileged reads and writes go through this one serverless door using the
 * service role key.
 *
 * Authorisation (server-side only — never trust client-supplied email headers):
 *   Bearer Supabase JWT whose user has the 'admin' role in user_roles, or is the
 *   founding owner: OWNER_EMAIL with a VERIFIED (confirmed) email address.
 *   There is NO shared/admin password path. Role allocation (who becomes an
 *   admin) is owner-only and lives in the approvals RPCs, not here.
 *
 * Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (required),
 *      SUPABASE_PUBLISHABLE_KEY (JWT verification),
 *      RESEND_API_KEY + LETTERS_FROM (letters.send).
 */
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

// Node 20 (this function's runtime — see netlify.toml) has no native WebSocket,
// and @supabase/supabase-js 2.106 always tries to construct a RealtimeClient
// on createClient(), even when nothing here ever subscribes to anything. Every
// call was crashing before it ran ("Node.js 20 detected without native
// WebSocket support"), which is why every admin action was returning a bare
// 502 with no application-level error at all. This function never uses
// realtime; the ws polyfill just satisfies the constructor.
const SUPABASE_CLIENT_OPTS = { realtime: { transport: ws } };

const OWNER_EMAIL = "oadeagbo@gmail.com";
const AUTH_FAIL_LIMIT = 20;
const AUTH_FAIL_WINDOW_MS = 15 * 60 * 1000;
const authFailBuckets = new Map();
const MEDIA_ENUM = [
  "oil",
  "watercolor",
  "pastel",
  "sculpture",
  "photograph",
  "print",
  "mixed_media",
  "acrylic",
  "drawing",
  "ink",
  "painting",
  "digital",
  "ceramic",
  "textile",
  "mosaic",
  "installation",
  "performance",
];

// A page about the artist, typed by the artist on the submission form. Only a plain web address is ever
// copied to the public artist profile: never an email address, never anything that is not http(s).
function safeArtistLink(value) {
  const text = String(value || "").trim();
  return text.length <= 300 && /^https?:\/\/[^\s/@]+\.[^\s/@]+(\/\S*)?$/i.test(text) ? text : null;
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey",
  "Content-Type": "application/json",
};

function respond(status, body) {
  return { statusCode: status, headers: cors, body: JSON.stringify(body) };
}

function env(...keys) {
  for (const k of keys) {
    const v = process.env[k];
    if (v && String(v).trim()) return String(v).trim();
  }
  return "";
}

function header(event, name) {
  const h = event.headers || {};
  return h[name] || h[name.toLowerCase()] || h[name.toUpperCase()] || "";
}

const norm = (v) => String(v ?? "").trim().toLowerCase();

function clientIp(event) {
  const fwd = header(event, "x-forwarded-for");
  if (fwd) return String(fwd).split(",")[0].trim();
  return header(event, "client-ip") || "unknown";
}

function authRateLimited(ip) {
  const now = Date.now();
  const bucket = authFailBuckets.get(ip);
  if (!bucket || now - bucket.startedAt > AUTH_FAIL_WINDOW_MS) {
    authFailBuckets.set(ip, { count: 0, startedAt: now });
    return false;
  }
  return bucket.count >= AUTH_FAIL_LIMIT;
}

function recordAuthFailure(ip) {
  const now = Date.now();
  const bucket = authFailBuckets.get(ip);
  if (!bucket || now - bucket.startedAt > AUTH_FAIL_WINDOW_MS) {
    authFailBuckets.set(ip, { count: 1, startedAt: now });
    return;
  }
  bucket.count += 1;
}

async function resolveActor(event, supabaseUrl, serviceKey) {
  const ip = clientIp(event);
  if (authRateLimited(ip)) {
    return { ok: false, reason: "Too many failed admin sign-in attempts. Try again later." };
  }

  const anonKey = env("SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_PUBLISHABLE_KEY", "VITE_SUPABASE_ANON_KEY");
  const token = String(header(event, "authorization")).replace(/^Bearer\s+/i, "").trim();

  if (token && anonKey) {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
      ...SUPABASE_CLIENT_OPTS,
    });
    const { data } = await userClient.auth.getUser();
    const user = data?.user;
    if (user) {
      const email = norm(user.email);
      // The founding owner is recognised by a VERIFIED email only.
      if (email === OWNER_EMAIL && user.email_confirmed_at) {
        return { ok: true, email, userId: user.id, via: "jwt-owner" };
      }
      const admin = createClient(supabaseUrl, serviceKey, SUPABASE_CLIENT_OPTS);
      const { data: role } = await admin
        .from("user_roles")
        .select("id")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle();
      if (role) return { ok: true, email: email || OWNER_EMAIL, userId: user.id, via: "jwt" };
    }
  }

  if (token) recordAuthFailure(ip);

  return {
    ok: false,
    reason: "Sign in with an admin account to use this action.",
  };
}

async function hostInboxImage(admin, dataUrl) {
  const match = String(dataUrl || "").match(/^data:(image\/[a-z+]+);base64,(.+)$/i);
  if (!match) return null;
  const ext = match[1] === "image/png" ? "png" : match[1] === "image/webp" ? "webp" : "jpg";
  const path = `inbox/${crypto.randomUUID()}.${ext}`;
  const buffer = Buffer.from(match[2], "base64");
  const { error } = await admin.storage
    .from("submissions")
    .upload(path, buffer, { contentType: match[1], upsert: false });
  if (error && !/already exists/i.test(error.message)) return null;
  const { data } = admin.storage.from("submissions").getPublicUrl(path);
  return data?.publicUrl || null;
}

function numeric(value) {
  const parsed = Number(String(value ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function sizeText(item) {
  const parts = [numeric(item.widthCm), numeric(item.heightCm), numeric(item.depthCm)].filter(Boolean);
  if (parts.length < 2) return null;
  return `${parts.join(" × ")} cm`;
}

async function submitBatchItem(admin, artistName, item) {
  const imageUrl = (await hostInboxImage(admin, item.imageDataUrl)) || item.imageDataUrl;
  const { data, error } = await admin
    .from("artwork_submissions")
    .insert({
      artist_name: artistName,
      submitter_name: artistName,
      title: String(item.title || "").trim(),
      medium: item.medium || null,
      width_cm: numeric(item.widthCm),
      height_cm: numeric(item.heightCm),
      depth_cm: numeric(item.depthCm),
      size_text: sizeText(item),
      year_created: String(item.yearCreated || "").trim() || null,
      country_of_origin: String(item.countryOfOrigin || "").trim() || null,
      price_amount: numeric(item.priceAmount),
      price_currency: item.priceCurrency || "USD",
      context: String(item.context || "").trim(),
      image_url: imageUrl,
      status: "pending",
    })
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.id ?? null;
}

/** Storage-backed https URL with an image extension — what `artworks` requires. */
async function ensureHostedImage(admin, submission) {
  const url = String(submission.image_url || "");
  if (/^https:\/\//i.test(url) && /\.(jpg|jpeg|png|webp)([?#]|$)/i.test(url)) return url;

  const match = url.match(/^data:(image\/[a-z+]+);base64,(.+)$/i);
  if (!match) return null;

  const ext = match[1] === "image/png" ? "png" : match[1] === "image/webp" ? "webp" : "jpg";
  const path = `approved/${submission.id}.${ext}`;
  const buffer = Buffer.from(match[2], "base64");
  const { error } = await admin.storage
    .from("submissions")
    .upload(path, buffer, { contentType: match[1], upsert: true });
  if (error && !/already exists/i.test(error.message)) return null;

  const { data } = admin.storage.from("submissions").getPublicUrl(path);
  return data?.publicUrl || null;
}

async function approveSubmission(admin, submission, actorEmail, note) {
  const imageUrl = await ensureHostedImage(admin, submission);
  if (!imageUrl) {
    throw new Error(
      "This submission has no publicly hosted image yet, so it cannot be published to the board.",
    );
  }

  const artistName = String(submission.artist_name || "").trim() || "Unattributed artist";
  let artistId = null;
  let createdArtistNow = false;
  // The uploader's own artist profile, when the piece was uploaded from their account under their own name.
  const sameName = (x, y) => String(x || "").trim().toLowerCase() === String(y || "").trim().toLowerCase();
  let uploaderProfile = null;
  if (submission.submitted_by) {
    const { data: prof } = await admin
      .from("artist_profiles")
      .select("user_id, artist_name, artist_id")
      .eq("user_id", submission.submitted_by)
      .maybeSingle();
    if (prof && sameName(prof.artist_name, artistName)) uploaderProfile = prof;
  }
  // A profile already joined to an artist page goes to that page. No matching by name, so no second page.
  if (uploaderProfile?.artist_id) {
    const { data: own } = await admin.from("artists").select("id").eq("id", uploaderProfile.artist_id).maybeSingle();
    if (own) artistId = own.id;
  }
  const artistLink = safeArtistLink(submission.artist_link);
  // Match the name exactly (any letter case). % and _ are escaped so a name made of wildcards cannot match another artist.
  // (* is a wildcard in this query language and cannot be escaped, so a name containing it is never matched to an existing artist.)
  const { data: existingArtist } = artistId || artistName.includes("*")
    ? { data: null }
    : await admin
        .from("artists")
        .select("id, website")
        .ilike("name", artistName.replace(/[\\%_]/g, "\\$&"))
        .limit(1)
        .maybeSingle();

  if (artistId) {
    /* the uploader's own artist page, found above */
  } else if (existingArtist) {
    artistId = existingArtist.id;
    // Fill an empty link only. A link already on the profile is never replaced from a submission.
    if (artistLink && !String(existingArtist.website || "").trim()) {
      await admin.from("artists").update({ website: artistLink }).eq("id", artistId);
    }
  } else {
    const { data: createdArtist } = await admin
      .from("artists")
      .insert({
        name: artistName,
        country: submission.country_of_origin || null,
        website: artistLink,
        content_source: "live",
      })
      .select("id")
      .maybeSingle();
    artistId = createdArtist?.id ?? null;
    createdArtistNow = !!artistId;
  }

  const medium = MEDIA_ENUM.includes(String(submission.medium)) ? submission.medium : "mixed_media";
  const { data: artwork, error: artworkError } = await admin
    .from("artworks")
    .insert({
      artist_id: artistId,
      title: submission.title,
      medium,
      year: submission.year_created || null,
      image_url: imageUrl,
      description: submission.context || null,
      price: submission.price_amount ?? null,
      currency: submission.price_currency || "USD",
      width_cm: submission.width_cm ?? null,
      height_cm: submission.height_cm ?? null,
      depth_cm: submission.depth_cm ?? null,
      size_text: submission.size_text || null,
      submission_id: submission.id,
      content_source: "live",
      is_active: true,
    })
    .select("id, short_code")
    .maybeSingle();
  if (artworkError) throw new Error(artworkError.message);

  const { error: updateError } = await admin
    .from("artwork_submissions")
    .update({
      status: "approved",
      review_note: note || null,
      reviewed_at: new Date().toISOString(),
      reviewed_by: actorEmail,
      artwork_id: artwork?.id ?? null,
      image_url: imageUrl,
    })
    .eq("id", submission.id);
  if (updateError) throw new Error(updateError.message);

  // Join the uploader's profile to the artist page, so later uploads and their payout account follow it.
  // Automatic only when the page is plainly theirs: it was made by this approval, or nobody holds it and
  // every piece on it came from this same account. Anything else is left for the team to join by hand.
  if (uploaderProfile && !uploaderProfile.artist_id && artistId) {
    try {
      let mayJoin = createdArtistNow;
      if (!mayJoin) {
        const { data: holder } = await admin.from("artist_profiles").select("user_id").eq("artist_id", artistId).maybeSingle();
        if (!holder) {
          const { data: works } = await admin.from("artworks").select("id, submission_id").eq("artist_id", artistId).limit(500);
          const list = works ?? [];
          const subIds = list.map((w) => w.submission_id).filter(Boolean);
          if (list.length && subIds.length === list.length) {
            const { data: subs } = await admin.from("artwork_submissions").select("id, submitted_by").in("id", subIds);
            mayJoin = (subs ?? []).length === subIds.length && (subs ?? []).every((x) => x.submitted_by === submission.submitted_by);
          }
        }
      }
      if (mayJoin) {
        await admin.from("artist_profiles").update({ artist_id: artistId }).eq("user_id", uploaderProfile.user_id).is("artist_id", null);
      }
    } catch {
      /* joining is a convenience: the approval itself has already gone through */
    }
  }

  return { artworkId: artwork?.id ?? null, shortCode: artwork?.short_code ?? null };
}

async function sendLetter(admin, body, actorEmail) {
  const key = env("RESEND_API_KEY");
  const from = env("LETTERS_FROM") || env("EMAIL_FROM") || "MyAfriArt <noreply@zonicme.com.ng>";
  const base = {
    sent_by_email: actorEmail,
    audience: body.audience,
    recipient_brand: String(body.recipientBrand || "").slice(0, 200),
    recipient_email: body.to,
    subject: String(body.subject || "").slice(0, 300),
    body_html: String(body.html || "").slice(0, 100000),
  };

  if (!key) {
    // No key on the site: send through the project's send-letter function, which holds the key server-side.
    let viaId = null;
    let viaFailure = null;
    try {
      const { data: lh } = await admin.from("app_settings").select("value").eq("key", "letterhead").maybeSingle();
      const replyTo = typeof lh?.value?.email === "string" ? lh.value.email : undefined;
      const { data: out, error } = await admin.functions.invoke("send-letter", {
        body: { to: body.to, subject: base.subject, html: base.body_html, reply_to: replyTo },
      });
      if (!error && out?.ok === true && out?.id) viaId = out.id;
      else viaFailure = out?.error || "The email could not be sent. Please try again.";
    } catch (e) {
      viaFailure = "The email could not be sent. Please try again.";
    }
    const { data: viaRow } = await admin
      .from("letters_sent")
      .insert({ ...base, provider_id: viaId, status: viaFailure ? "failed" : "sent", error_message: viaFailure })
      .select("id, created_at")
      .maybeSingle();
    if (viaFailure) return { ok: false, status: "failed", reason: viaFailure, id: viaRow?.id ?? null };
    return { ok: true, status: "sent", id: viaRow?.id ?? null, providerId: viaId, sentAt: viaRow?.created_at ?? new Date().toISOString() };
  }

  let providerId = null;
  let failure = null;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: body.to, subject: base.subject, html: base.body_html }),
    });
    const payload = await res.json().catch(() => ({}));
    if (res.ok && !payload?.error) providerId = payload?.id ?? null;
    else failure = payload?.error?.message || `Email provider rejected the letter (${res.status}).`;
  } catch (e) {
    failure = e?.message || "Could not reach the email provider.";
  }

  const { data: row } = await admin
    .from("letters_sent")
    .insert({
      ...base,
      provider_id: providerId,
      status: failure ? "failed" : "sent",
      error_message: failure,
    })
    .select("id, created_at")
    .maybeSingle();

  if (failure) return { ok: false, status: "failed", reason: failure, id: row?.id ?? null };
  return {
    ok: true,
    status: "sent",
    id: row?.id ?? null,
    providerId,
    sentAt: row?.created_at ?? new Date().toISOString(),
  };
}

export async function handler(event) {
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors, body: "" };
  if (event.httpMethod !== "POST") return respond(405, { error: "POST JSON to /api/admin-bridge" });

  const supabaseUrl = env("SUPABASE_URL", "VITE_SUPABASE_URL");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return respond(501, {
      error:
        "Admin bridge is not configured — set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on Netlify, then redeploy.",
    });
  }

  let body = {};
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return respond(400, { error: "Invalid JSON" });
  }

  const action = String(body.action || "");
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...SUPABASE_CLIENT_OPTS,
  });

  // Public events calendar — no auth required, published rows only.
  // (The events page used TanStack createServerFn's listLiveEvents, but this
  // site ships as a static SPA with no server-fn runtime in production, so
  // that endpoint never existed at runtime — the calendar was silently dead,
  // same root cause as the catalogue bug above.)
  if (action === "events.public") {
    const from = typeof body.from === "string" ? body.from : null;
    let q = admin
      .from("live_events")
      .select(
        "id,title,description,detail_text,venue,city,country,starts_at,ends_at,image_url,detail_image_url,detail_video_url,ticket_url,category,tags,status",
      )
      .eq("status", "published")
      .order("starts_at", { ascending: true });
    if (from) q = q.gte("starts_at", from);
    const { data, error } = await q;
    if (error) return respond(500, { error: error.message });
    return respond(200, { events: data ?? [] });
  }

  const actor = await resolveActor(event, supabaseUrl, serviceKey);
  if (!actor.ok) return respond(403, { error: actor.reason });

  try {
    switch (action) {
      // Real artist/artwork data for the batch-upload picker.
      case "catalogue.ensureSourced": {
        const incoming = Array.isArray(body.artists) ? body.artists : [];
        if (!incoming.length) return respond(400, { error: "artists required" });
        const rows = incoming.slice(0, 200).map((a) => ({
          short_code: String(a.short_code || "").slice(0, 40),
          name: String(a.name || "").trim().slice(0, 200),
          country: String(a.country || "").trim().slice(0, 120) || null,
          domicile_city: String(a.domicile_city || "").trim().slice(0, 120) || null,
          primary_medium: String(a.primary_medium || "").trim().slice(0, 80) || null,
          website: String(a.website || "").trim().slice(0, 400) || null,
          outreach_source: String(a.outreach_source || a.website || "").trim().slice(0, 400) || null,
          outreach_note: String(a.outreach_note || "public source").trim().slice(0, 200) || null,
          outreach_status: "seed",
          profile_status: "active",
          content_source: "live",
          portrait_url: null,
        })).filter((a) => a.short_code && a.name);
        const { error: upsertErr } = await admin.from("artists").upsert(rows, { onConflict: "short_code" });
        if (upsertErr) throw new Error(upsertErr.message);
        const { data: fakeRows } = await admin
          .from("artists")
          .select("id, short_code, content_source")
          .or("content_source.eq.mock,content_source.eq.outreach,short_code.like.ART-M%,short_code.like.ART-OUT%,profile_status.eq.unclaimed_outreach");
        const retireIds = (fakeRows ?? [])
          .filter((r) => !String(r.short_code || "").startsWith("ART-SRC"))
          .map((r) => r.id);
        let retired = 0;
        if (retireIds.length) {
          // Recycle bin: best effort here, so going live is never held up.
          try {
            await admin.rpc("recycle_put", { p_table: "artists", p_ids: retireIds.map(String), p_actor: actor.userId || null });
          } catch { /* the removal below goes on as before */ }
          const { error: retireErr } = await admin.from("artists").delete().in("id", retireIds);
          if (!retireErr) retired = retireIds.length;
        }
        await admin.from("app_settings").upsert({
          key: "mock_catalogue_enabled",
          value: false,
          updated_at: new Date().toISOString(),
        });
        return respond(200, { ok: true, upserted: rows.length, retired, via: actor.via });
      }

      case "catalogue.list": {
        const [{ data: artists, error: artistsErr }, { data: artworks, error: artworksErr }] = await Promise.all([
          admin
            .from("artists")
            .select("id,name,country,portrait_url,content_source,exhibition_interest,exhibition_notes,website,outreach_source,short_code,primary_medium")
            .order("name", { ascending: true }),
          admin
            .from("artworks")
            .select("id,artist_id,title,image_url,medium,year,is_active")
            .order("created_at", { ascending: false })
            .limit(2000),
        ]);
        if (artistsErr) throw new Error(artistsErr.message);
        if (artworksErr) throw new Error(artworksErr.message);
        const visible = (artists ?? []).filter((a) => {
          const source = String(a.content_source || "").toLowerCase();
          const code = String(a.short_code || "").toUpperCase();
          if (source === "mock" || source === "outreach") return false;
          if (code.startsWith("ART-M") || code.startsWith("ART-OUT")) return false;
          return true;
        });
        return respond(200, { artists: visible, artworks: artworks ?? [] });
      }

      case "artists.update": {
        const id = String(body.id || "");
        if (!id) return respond(400, { error: "id required" });
        const patch = {};
        if (body.name !== undefined) patch.name = String(body.name).trim().slice(0, 300);
        if (body.country !== undefined) patch.country = String(body.country || "").trim().slice(0, 120) || null;
        if (body.portrait_url !== undefined) patch.portrait_url = String(body.portrait_url || "").trim() || null;
        if (body.exhibition_interest !== undefined) patch.exhibition_interest = !!body.exhibition_interest;
        if (body.exhibition_notes !== undefined) {
          patch.exhibition_notes = String(body.exhibition_notes || "").trim().slice(0, 1000) || null;
        }
        if (!Object.keys(patch).length) return respond(400, { error: "no fields to update" });
        const { data, error } = await admin.from("artists").update(patch).eq("id", id).select().maybeSingle();
        if (error) throw new Error(error.message);
        return respond(200, { artist: data });
      }

      // Admin-only aggregate for the artist exhibition cost-sharing opt-in
      // (src/components/admin/BatchUploadAdmin.tsx) — grouped by each
      // artist's free-text target so 2+ interested in the same show are
      // easy to spot. No public form.
      case "artists.exhibitionInterest": {
        const { data, error } = await admin
          .from("artists")
          .select("id,name,exhibition_notes")
          .eq("exhibition_interest", true)
          .order("name", { ascending: true });
        if (error) throw new Error(error.message);
        const groups = new Map();
        for (const a of data ?? []) {
          const key = (a.exhibition_notes || "").trim() || "Unspecified / general interest";
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push({ id: a.id, name: a.name });
        }
        return respond(200, {
          groups: [...groups.entries()].map(([notes, artists]) => ({ notes, artists })),
          total: (data ?? []).length,
        });
      }

      case "submissions.list": {
        let query = admin
          .from("artwork_submissions")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(200);
        if (body.status && body.status !== "all") query = query.eq("status", body.status);
        const { data, error } = await query;
        if (error) throw new Error(error.message);
        return respond(200, { submissions: data ?? [] });
      }

      case "submissions.decide": {
        const id = String(body.id || "");
        if (!id) return respond(400, { error: "id required" });
        const { data: submission, error } = await admin
          .from("artwork_submissions")
          .select("*")
          .eq("id", id)
          .maybeSingle();
        if (error || !submission) return respond(404, { error: "Submission not found" });

        if (body.decision === "approved") {
          const result = await approveSubmission(admin, submission, actor.email, body.note);
          return respond(200, { ok: true, status: "approved", ...result });
        }

        const { error: rejectError } = await admin
          .from("artwork_submissions")
          .update({
            status: "rejected",
            review_note: String(body.note || "").slice(0, 500) || null,
            reviewed_at: new Date().toISOString(),
            reviewed_by: actor.email,
          })
          .eq("id", id);
        if (rejectError) throw new Error(rejectError.message);
        return respond(200, { ok: true, status: "rejected" });
      }

      case "artistAccounts.list": {
        const { data: profiles, error } = await admin
          .from("artist_profiles")
          .select("user_id, artist_name, country, city, artist_id, created_at")
          .order("created_at", { ascending: false })
          .limit(300);
        if (error) throw new Error(error.message);
        const rows = profiles ?? [];
        const { data: artists } = await admin.from("artists").select("id, name, country, short_code").order("name").limit(2000);
        const all = artists ?? [];
        const held = new Set(rows.map((r) => r.artist_id).filter(Boolean));
        const out = [];
        for (const r of rows) {
          let email = null;
          try {
            email = (await admin.auth.admin.getUserById(r.user_id)).data?.user?.email ?? null;
          } catch {
            /* shown without the email */
          }
          const joined = r.artist_id ? all.find((a) => a.id === r.artist_id) : null;
          const sameNamed = r.artist_id
            ? []
            : all.filter((a) => !held.has(a.id) && String(a.name || "").trim().toLowerCase() === String(r.artist_name || "").trim().toLowerCase());
          out.push({
            user_id: r.user_id,
            email,
            artist_name: r.artist_name,
            country: r.country,
            city: r.city,
            created_at: r.created_at,
            joined: joined ? { id: joined.id, name: joined.name, short_code: joined.short_code } : null,
            suggestions: sameNamed.slice(0, 5).map((a) => ({ id: a.id, name: a.name, country: a.country, short_code: a.short_code })),
          });
        }
        return respond(200, { accounts: out });
      }

      case "artistAccounts.join": {
        const userId = String(body.userId || "");
        const artistId = body.artistId ? String(body.artistId) : null;
        if (!/^[0-9a-f-]{36}$/i.test(userId)) return respond(400, { error: "userId required" });
        const { data: prof } = await admin.from("artist_profiles").select("user_id, artist_id").eq("user_id", userId).maybeSingle();
        if (!prof) return respond(404, { error: "That artist account was not found." });
        if (artistId) {
          if (!/^[0-9a-f-]{36}$/i.test(artistId)) return respond(400, { error: "artistId is not valid" });
          const { data: artist } = await admin.from("artists").select("id").eq("id", artistId).maybeSingle();
          if (!artist) return respond(404, { error: "That artist page was not found." });
          const { data: holder } = await admin.from("artist_profiles").select("user_id").eq("artist_id", artistId).maybeSingle();
          if (holder && holder.user_id !== userId) return respond(409, { error: "Another account already holds that artist page." });
        }
        const { error } = await admin
          .from("artist_profiles")
          .update({ artist_id: artistId, updated_at: new Date().toISOString() })
          .eq("user_id", userId);
        if (error) throw new Error(error.message);
        return respond(200, { ok: true, joined: !!artistId });
      }

      case "enquiries.list": {
        let query = admin
          .from("price_enquiries")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(200);
        if (body.status && body.status !== "all") query = query.eq("status", String(body.status));
        const { data, error } = await query;
        if (error) throw new Error(error.message);
        const rows = data ?? [];
        const workIds = [...new Set(rows.map((r) => r.artwork_id).filter(Boolean))];
        const works = workIds.length
          ? ((await admin.from("artworks").select("id,title,short_code,image_url,submission_id,artist_id").in("id", workIds)).data ?? [])
          : [];
        const subIds = [...new Set(works.map((w) => w.submission_id).filter(Boolean))];
        const subs = subIds.length
          ? ((await admin.from("artwork_submissions").select("id,submitter_email,artist_name").in("id", subIds)).data ?? [])
          : [];
        const artistIds = [...new Set(works.map((w) => w.artist_id).filter(Boolean))];
        const artists = artistIds.length
          ? ((await admin.from("artists").select("id,name,website").in("id", artistIds)).data ?? [])
          : [];
        return respond(200, {
          enquiries: rows.map((r) => {
            const w = works.find((x) => x.id === r.artwork_id) || null;
            const s = w ? subs.find((x) => x.id === w.submission_id) : null;
            const a = w ? artists.find((x) => x.id === w.artist_id) : null;
            return {
              ...r,
              artwork: w ? { title: w.title, short_code: w.short_code, image_url: w.image_url } : null,
              artist_name: a?.name ?? s?.artist_name ?? null,
              artist_contact: s?.submitter_email ?? null,
              artist_website: a?.website ?? null,
            };
          }),
        });
      }

      case "enquiries.answer": {
        const id = String(body.id || "");
        if (!id) return respond(400, { error: "id required" });
        const close = body.status === "closed";
        const reply = String(body.reply || "").trim().slice(0, 2000);
        if (!close && reply.length < 2) return respond(400, { error: "Write the reply the buyer will see." });
        const patch = { status: close ? "closed" : "answered", answered_at: new Date().toISOString(), answered_by: actor.email };
        if (reply) patch.reply = reply;
        const { data: saved, error } = await admin.from("price_enquiries").update(patch).eq("id", id).select("id");
        if (error) throw new Error(error.message);
        if (!saved || !saved.length) return respond(404, { error: "That enquiry was not found." });
        return respond(200, { ok: true, status: patch.status });
      }

      case "batch.submit": {
        const artistName = String(body.artistName || "").trim();
        const items = Array.isArray(body.items) ? body.items : [];
        if (!artistName) return respond(400, { error: "artistName required" });
        if (!items.length) return respond(400, { error: "items required" });
        const results = [];
        for (const item of items.slice(0, 100)) {
          const clientId = String(item.clientId || "");
          try {
            const submissionId = await submitBatchItem(admin, artistName, item);
            results.push({ clientId, ok: true, submissionId });
          } catch (e) {
            results.push({ clientId, ok: false, error: e?.message || "Submit failed" });
          }
        }
        return respond(200, { results });
      }

      case "letters.send": {
        if (!body.to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(body.to))) {
          return respond(400, { error: "A valid recipient email is required." });
        }
        const result = await sendLetter(admin, body, actor.email);
        return respond(result.ok ? 200 : 502, result);
      }

      case "letters.list": {
        const { data, error } = await admin
          .from("letters_sent")
          .select("id, audience, recipient_brand, recipient_email, subject, status, error_message, created_at")
          .order("created_at", { ascending: false })
          .limit(100);
        if (error) throw new Error(error.message);
        return respond(200, { letters: data ?? [] });
      }

      case "letterhead.save": {
        const { error } = await admin.from("app_settings").upsert({
          key: "letterhead",
          value: body.letterhead ?? {},
          updated_at: new Date().toISOString(),
        });
        if (error) throw new Error(error.message);
        return respond(200, { ok: true });
      }

      // Admin events CRUD — same live_events table as events.public above.
      // Needs a real admin actor (admin JWT or verified owner), resolved above.
      case "events.list": {
        let q = admin.from("live_events").select("*").order("starts_at", { ascending: true });
        if (!body.includeDrafts) q = q.eq("status", "published");
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        return respond(200, { events: data ?? [], via: actor.via });
      }

      case "events.save": {
        const title = String(body.title || "").trim().slice(0, 300);
        if (!title) return respond(400, { error: "title required" });
        const startsAt = body.starts_at ? new Date(body.starts_at) : null;
        if (!startsAt || Number.isNaN(startsAt.getTime())) {
          return respond(400, { error: "starts_at (ISO date) required" });
        }
        const endsAt = body.ends_at ? new Date(body.ends_at) : null;
        const tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t).slice(0, 80)).slice(0, 20) : [];
        const status = ["draft", "published", "archived"].includes(body.status) ? body.status : "published";
        const patch = {
          title,
          description: body.description ? String(body.description).slice(0, 4000) : null,
          detail_text: body.detail_text ? String(body.detail_text).slice(0, 12000) : (body.description ? String(body.description).slice(0, 12000) : null),
          venue: body.venue ? String(body.venue).slice(0, 300) : null,
          city: body.city ? String(body.city).slice(0, 120) : null,
          country: body.country ? String(body.country).slice(0, 120) : null,
          starts_at: startsAt.toISOString(),
          ends_at: endsAt && !Number.isNaN(endsAt.getTime()) ? endsAt.toISOString() : null,
          image_url: body.image_url ? String(body.image_url).slice(0, 2000) : "/media/pane-event.jpg",
          detail_image_url: body.detail_image_url ? String(body.detail_image_url).slice(0, 2000) : null,
          detail_video_url: body.detail_video_url ? String(body.detail_video_url).slice(0, 2000) : null,
          ticket_url: body.ticket_url ? String(body.ticket_url).slice(0, 2000) : null,
          category: body.category ? String(body.category).slice(0, 120) : null,
          tags,
          status,
          updated_at: new Date().toISOString(),
        };
        const result = body.id
          ? await admin.from("live_events").update(patch).eq("id", body.id).select("*").single()
          : await admin.from("live_events").insert(patch).select("*").single();
        if (result.error) throw new Error(result.error.message);
        return respond(200, { event: result.data, via: actor.via });
      }

      case "events.delete": {
        if (!body.id) return respond(400, { error: "id required" });
        // Recycle bin: keep a copy for 30 days before the event is removed.
        {
          const kept = await admin.rpc("recycle_put", { p_table: "live_events", p_ids: [String(body.id)], p_actor: actor.userId || null });
          const answer = kept.data;
          if (kept.error || (answer && answer.ok === false && answer.message && !/not covered/i.test(answer.message))) {
            return respond(500, { error: "This could not be copied to the recycle bin, so nothing was removed. Please try again." });
          }
        }
        const { error } = await admin.from("live_events").delete().eq("id", body.id);
        if (error) throw new Error(error.message);
        return respond(200, { ok: true });
      }

      // Collaborators — sourced from `artists` (auto-seeded via content_source='live')
      // plus any admin-seeded rows (content_source='admin_seed'). Feeds the Letter
      // Studio multiselect so admins can pick who a letter batch goes to.
      case "collaborators.list": {
        const { data, error } = await admin
          .from("artists")
          .select("id,name,country,primary_medium,website,portrait_url,content_source,outreach_status,outreach_note")
          .order("name", { ascending: true })
          .limit(500);
        if (error) throw new Error(error.message);
        return respond(200, { collaborators: data ?? [], via: actor.via });
      }

      case "collaborators.add": {
        const name = String(body.name || "").trim().slice(0, 200);
        if (!name) return respond(400, { error: "name required" });
        const patch = {
          name,
          country: body.country ? String(body.country).slice(0, 120) : null,
          primary_medium: body.primary_medium ? String(body.primary_medium).slice(0, 120) : null,
          website: body.website ? String(body.website).slice(0, 500) : null,
          outreach_note: body.outreach_note ? String(body.outreach_note).slice(0, 2000) : null,
          content_source: "admin_seed",
          outreach_status: "admin_added",
          profile_status: "active",
          exhibition_interest: false,
          view_count: 0,
        };
        const { data, error } = await admin.from("artists").insert(patch).select("*").single();
        if (error) throw new Error(error.message);
        return respond(200, { collaborator: data, via: actor.via });
      }

      default:
        return respond(400, { error: `Unknown action: ${action || "(none)"}` });
    }
  } catch (e) {
    console.error("[admin-bridge]", action, e);
    return respond(500, { error: e?.message || "Admin bridge failed" });
  }
}
