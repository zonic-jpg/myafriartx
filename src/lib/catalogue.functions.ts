// Public landing-page catalogue queries (read-only, anon-allowed).
// Honors the admin `mock_catalogue_enabled` setting to switch between
// mock and live content sources. For Studio (logged-in render workflow)
// catalogue helpers, see `studio-catalog.functions.ts`.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// De-Lovabled build: server-only deps loaded lazily so they never enter the
// client bundle (TanStack Start import-protection). Handlers still run server-side.
const __get_admin = () =>
  import("@/integrations/supabase/client.server").then((m) => m.supabaseAdmin);
const assertAdmin = async (...__a: any[]): Promise<any> =>
  ((await import("./auth-helpers.server")).assertAdmin as any)(...__a);

const __gate = () => import("./service-gate.server");
const CATALOGUE_CAP = 40;

// Seeded shuffle: the sample is stable across refreshes and only rotates every 6 hours,
// so the catalogue no longer reshuffles on every page load.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(arr: T[]): T[] {
  const rand = mulberry32(Math.floor(Date.now() / (6 * 3600 * 1000)));
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Given allocations (country -> percent) and a pool of items keyed by country,
// return up to CATALOGUE_CAP items, distributed proportionally. Countries with
// no available items have their share reproportioned across the rest.
function applyAllocation<T>(
  pool: Record<string, T[]>,
  allocations: { country: string; percent: number }[],
  cap: number,
): T[] {
  const present = allocations.filter((a) => (pool[a.country]?.length ?? 0) > 0 && a.percent > 0);
  const totalPct = present.reduce((sum, a) => sum + a.percent, 0);

  // No allocations configured (or none of them match content): use everything.
  // Return the full, stably ordered list (newest first): sampling here made the
  // artist/piece counts change every 6 hours (e.g. 62 one day, 61 the next).
  if (!present.length || totalPct === 0) {
    const all = Object.values(pool).flat() as Array<T & { created_at?: string | null; id?: string }>;
    return all
      .sort((a, b) => {
        const byDate = String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""));
        return byDate !== 0 ? byDate : String(a.id ?? "").localeCompare(String(b.id ?? ""));
      })
      .slice(0, Math.max(cap, 500)) as T[];
  }

  // Compute quota per country, then take from each pool.
  const quotas = present.map((a) => ({
    country: a.country,
    quota: Math.floor((a.percent / totalPct) * cap),
  }));

  // Distribute remainder by largest fractional share.
  const used = quotas.reduce((s, q) => s + q.quota, 0);
  let remainder = cap - used;
  const remainders = present
    .map((a, i) => ({ i, frac: (a.percent / totalPct) * cap - quotas[i].quota }))
    .sort((x, y) => y.frac - x.frac);
  for (let k = 0; k < remainders.length && remainder > 0; k++) {
    quotas[remainders[k].i].quota += 1;
    remainder--;
  }

  const out: T[] = [];
  const leftovers: T[] = [];
  for (const q of quotas) {
    const bucket = shuffle(pool[q.country] ?? []);
    out.push(...bucket.slice(0, q.quota));
    leftovers.push(...bucket.slice(q.quota));
  }
  // Top up if some country's pool was smaller than its quota.
  if (out.length < cap) {
    out.push(...shuffle(leftovers).slice(0, cap - out.length));
  }
  return out.slice(0, cap);
}

// ============================================================
// Public: Catalogue pieces
// ============================================================
export const getCataloguePieces = createServerFn({ method: "GET" }).handler(async () => {
  if (!(await (await __gate()).serviceAllowed("catalogue"))) return { pieces: [], totalAvailable: 0, gated: true as const };
  const { data: settings } = await (await __get_admin())
    .from("app_settings")
    .select("value")
    .eq("key", "mock_catalogue_enabled")
    .maybeSingle();
  const source = (typeof settings?.value === "boolean" ? settings.value : true) ? "mock" : "live";

  const [{ data: alloc }, { data: rows }] = await Promise.all([
    (await __get_admin()).from("catalogue_allocations_pieces").select("country, percent"),
    (await __get_admin())
      .from("artworks")
      .select(
        "id, short_code, title, medium, year, image_url, price, currency, lifecycle_status, view_count, content_source, created_at, artist:artists!inner(id, short_code, name, country, gender, domicile_city, date_of_birth)",
      )
      .eq("is_active", true)
      .in("lifecycle_status", ["in_catalogue", "sold"])
      .in("content_source", source === "mock" ? ["mock", "live"] : ["live"])
      .order("created_at", { ascending: false })
      .limit(500),
  ]);

  const items = (rows ?? []) as any[];
  const pool: Record<string, any[]> = {};
  for (const item of items) {
    const country = item.artist?.country ?? "Unknown";
    (pool[country] ??= []).push(item);
  }
  return {
    pieces: applyAllocation(pool, alloc ?? [], CATALOGUE_CAP),
    totalAvailable: items.length,
  };
});

// ============================================================
// Public: Catalogue artists
// ============================================================
const ARTIST_BASE_COLS =
  "id, short_code, name, country, gender, domicile_city, date_of_birth, portrait_url, view_count, content_source, created_at";
// Added by the outreach-profiles migration. Selected separately so the
// catalogue still renders if the app deploys before the migration lands.
const ARTIST_OUTREACH_COLS =
  "primary_medium, website, profile_status, outreach_note, outreach_source, outreach_status";

export const getCatalogueArtists = createServerFn({ method: "GET" }).handler(async () => {
  if (!(await (await __gate()).serviceAllowed("catalogue"))) return { artists: [], totalAvailable: 0, gated: true as const };
  const { data: settings } = await (await __get_admin())
    .from("app_settings")
    .select("value")
    .eq("key", "mock_catalogue_enabled")
    .maybeSingle();
  const source = (typeof settings?.value === "boolean" ? settings.value : true) ? "mock" : "live";

  const curated = async (cols: string) =>
    (await __get_admin())
      .from("artists")
      .select(cols)
      .in("content_source", source === "mock" ? ["mock", "live"] : ["live"])
      .order("created_at", { ascending: false })
      .limit(500);

  const [{ data: alloc }, curatedResult, { data: outreachRows }] = await Promise.all([
    (await __get_admin()).from("catalogue_allocations_artists").select("country, percent"),
    curated(`${ARTIST_BASE_COLS}, ${ARTIST_OUTREACH_COLS}`),
    (await __get_admin())
      .from("artists")
      .select(`${ARTIST_BASE_COLS}, ${ARTIST_OUTREACH_COLS}`)
      .eq("profile_status", "unclaimed_outreach")
      .order("name")
      .limit(500),
  ]);

  const rows = curatedResult.data ?? (await curated(ARTIST_BASE_COLS)).data;
  const items = (rows ?? []) as any[];
  const pool: Record<string, any[]> = {};
  for (const item of items) {
    const country = item.country ?? "Unknown";
    (pool[country] ??= []).push(item);
  }

  // Outreach profiles sit outside the country allocation (they are unclaimed
  // records, not curated inventory) but must stay browsable and searchable, so
  // they are appended in full rather than sampled.
  const allocated = applyAllocation(pool, alloc ?? [], CATALOGUE_CAP);
  const seen = new Set(allocated.map((a: any) => a.id));
  const outreach = ((outreachRows ?? []) as any[]).filter((a) => !seen.has(a.id));

  return {
    artists: [...allocated, ...outreach],
    totalAvailable: items.length + outreach.length,
  };
});

// ============================================================
// Public: Detail by short_code or UUID
// ============================================================
const idSchema = z.object({ idOrCode: z.string().min(1).max(64) });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const matchKey = (s: string) => (UUID_RE.test(s) ? "id" : "short_code");

export const getPieceDetail = createServerFn({ method: "GET" })
  .inputValidator((d) => idSchema.parse(d))
  .handler(async ({ data }) => {
    const { getMockPiece, isMockCatalogueCode } = await import("@/lib/mock-catalogue");
    if (isMockCatalogueCode(data.idOrCode)) {
      const mock = getMockPiece(data.idOrCode);
      if (mock) return { piece: mock };
    }
    try {
      const key = matchKey(data.idOrCode);
      const { data: piece } = await (await __get_admin())
        .from("artworks")
        .select(
          "id, short_code, title, medium, year, image_url, price, currency, lifecycle_status, view_count, description, dominant_palette, default_frame, content_source, is_active, is_pledged, created_at, updated_at, artist:artists(id, short_code, name, country, gender, domicile_city, date_of_birth, portrait_url, bio)",
        )
        .eq(key, data.idOrCode)
        .maybeSingle();
      if (piece) return { piece };
    } catch {
      // Fall through to mock when Supabase is unavailable.
    }
    const mock = getMockPiece(data.idOrCode);
    return { piece: mock };
  });

export const getArtistDetail = createServerFn({ method: "GET" })
  .inputValidator((d) => idSchema.parse(d))
  .handler(async ({ data }) => {
    const { getMockArtist, isMockCatalogueCode } = await import("@/lib/mock-catalogue");
    if (isMockCatalogueCode(data.idOrCode)) {
      const mock = getMockArtist(data.idOrCode);
      if (mock) return mock;
    }
    try {
      const key = matchKey(data.idOrCode);
      const detailCols =
        "id, short_code, name, country, gender, domicile_city, date_of_birth, portrait_url, bio, era, alma_mater, view_count, created_at, updated_at";
      const load = (cols: string) =>
        __get_admin().then((admin) =>
          admin.from("artists").select(cols).eq(key, data.idOrCode).maybeSingle(),
        );
      const withOutreach = await load(`${detailCols}, ${ARTIST_OUTREACH_COLS}`);
      let artist = (withOutreach.data ?? (await load(detailCols)).data) as any;
      if (artist) {
        // A profile the loader made, later taken off the site at the artist's request, is no longer shown.
        try {
          const { data: closed } = await ((await __get_admin()) as any)
            .from("artist_claims").select("id").eq("artist_id", artist.id).eq("artist_made", true).in("status", ["opted_out", "removed"]).limit(1);
          const { data: open } = await ((await __get_admin()) as any)
            .from("artist_claims").select("id").eq("artist_id", artist.id).in("status", ["claimed", "live"]).limit(1);
          if (closed?.length && !open?.length) artist = null;
        } catch { /* the loader tables are optional */ }
      }
      if (artist) {
        const isOutreach = artist.profile_status === "unclaimed_outreach";
        if (isOutreach) {
          const { data: outreachWorks } = await (await __get_admin())
            .from("outreach_works")
            .select("id, slot, title, image_url, source_url")
            .eq("artist_short_code", artist.short_code)
            .order("slot", { ascending: true });
          const works = (outreachWorks ?? []).map((w: any) => ({
            id: w.id,
            short_code: `${artist.short_code}-W${w.slot}`,
            title: w.title ?? "Untitled",
            medium: artist.primary_medium,
            year: null,
            image_url: w.image_url,
            price: null,
            currency: null,
            lifecycle_status: "outreach_discover",
            view_count: 0,
            created_at: null,
            source_url: w.source_url,
          }));
          return { artist, works };
        }
        const { data: works } = await (await __get_admin())
          .from("artworks")
          .select(
            "id, short_code, title, medium, year, image_url, price, currency, lifecycle_status, view_count, created_at",
          )
          .eq("artist_id", artist.id)
          .order("created_at", { ascending: false });
        return { artist, works: works ?? [] };
      }
    } catch {
      // Fall through to mock when Supabase is unavailable.
    }
    const mock = getMockArtist(data.idOrCode);
    return mock ?? { artist: null, works: [] };
  });

// ============================================================
// Public: Bump view counter
// ============================================================
export const bumpView = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ target: z.enum(["artworks", "artists"]), id: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data }) => {
    const { error } = await (
      await __get_admin()
    ).rpc("increment_view", {
      target_table: data.target,
      target_id: data.id,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ============================================================
// Admin: allocations
// ============================================================
const scopeSchema = z.enum(["pieces", "artists"]);
const tableFor = (scope: "pieces" | "artists") =>
  scope === "pieces" ? "catalogue_allocations_pieces" : "catalogue_allocations_artists";

export const getAllocations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ scope: scopeSchema }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const { data: rows, error } = await (await __get_admin())
      .from(tableFor(data.scope))
      .select("country, percent")
      .order("country");
    if (error) throw new Error(error.message);
    return { rows: rows ?? [] };
  });

export const saveAllocations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        scope: scopeSchema,
        rows: z
          .array(
            z.object({
              country: z.string().min(1).max(64),
              percent: z.number().min(0).max(100),
            }),
          )
          .max(80),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const total = data.rows.reduce((s, r) => s + r.percent, 0);
    if (data.rows.length > 0 && Math.round(total) !== 100) {
      throw new Error(`Allocations must sum to 100% (got ${total.toFixed(1)}%).`);
    }
    const table = tableFor(data.scope);
    const wanted = data.rows.map((r) => ({ country: r.country.trim(), percent: r.percent }));
    const names = wanted.map((r) => r.country);
    if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) {
      throw new Error("Each country can only appear once.");
    }
    const admin = await __get_admin();
    // Save the new allocations first and only then clear the ones that were
    // taken out, so a failed save can never leave the table empty.
    const { data: before, error: readError } = await admin.from(table).select("country");
    if (readError) throw new Error(readError.message);
    if (wanted.length > 0) {
      const { error } = await admin.from(table).upsert(wanted, { onConflict: "country" });
      if (error) throw new Error(error.message);
    }
    const stale = ((before ?? []) as { country: string }[])
      .map((r) => r.country)
      .filter((c) => !names.includes(c));
    if (stale.length > 0) {
      const { error } = await admin.from(table).delete().in("country", stale);
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });

// ============================================================
// Admin: ID lookup (UUID or short_code; auto-detect type)
// ============================================================
export const lookupById = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ query: z.string().min(1).max(64) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const q = data.query.trim();
    const isUuid = UUID_RE.test(q);
    const prefix = q.slice(0, 4).toUpperCase();

    // Try by short code prefix first
    if (!isUuid && (prefix === "ART-" || prefix === "PCE-" || prefix === "TXN-")) {
      if (prefix === "ART-") return { kind: "artist", payload: await loadArtist(q) };
      if (prefix === "PCE-") return { kind: "piece", payload: await loadPiece(q) };
      if (prefix === "TXN-") return { kind: "transaction", payload: await loadTxn(q) };
    }
    // Try UUID across all three tables.
    if (isUuid) {
      const [a, p, t] = await Promise.all([loadArtist(q), loadPiece(q), loadTxn(q)]);
      if (a) return { kind: "artist", payload: a };
      if (p) return { kind: "piece", payload: p };
      if (t) return { kind: "transaction", payload: t };
    }
    return { kind: "not_found", payload: null };
  });

async function loadArtist(idOrCode: string) {
  const key = matchKey(idOrCode);
  const { data: artist } = await (await __get_admin())
    .from("artists")
    .select("*")
    .eq(key, idOrCode)
    .maybeSingle();
  if (!artist) return null;
  const { data: works } = await (await __get_admin())
    .from("artworks")
    .select("id, short_code, title, lifecycle_status, view_count, price, currency, created_at")
    .eq("artist_id", artist.id)
    .order("created_at", { ascending: false });
  return { artist, works: works ?? [] };
}

async function loadPiece(idOrCode: string) {
  const key = matchKey(idOrCode);
  const { data: piece } = await (await __get_admin())
    .from("artworks")
    .select("*, artist:artists(id, short_code, name, country)")
    .eq(key, idOrCode)
    .maybeSingle();
  return piece ?? null;
}

async function loadTxn(idOrCode: string) {
  const key = matchKey(idOrCode);
  const { data: txn } = await (await __get_admin())
    .from("admin_transactions")
    .select("*")
    .eq(key, idOrCode)
    .maybeSingle();
  return txn ?? null;
}

// ============================================================
// Admin: transactions list (for the admin tab)
// ============================================================
export const listTransactions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);
    const { data, error } = await (await __get_admin())
      .from("admin_transactions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return { rows: data ?? [] };
  });
