/**
 * PortraitMasters Africa: the season's settings, entries and gallery.
 * Every rule (dates, eligibility, required details, one entry per account, numbers that add up)
 * is enforced by the database functions called here; the page only shows what they answer.
 */
import { supabase } from "@/integrations/supabase/client";
import { fileToDownscaledDataUrl } from "@/components/image-dropzone";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type FieldMode = "required" | "optional" | "off";
export type RegistrationKey = "artist_name" | "statement" | "phone" | "city" | "social" | "heard_from";
export type Sponsor = { name: string; logo_url: string | null; link: string | null } | null;
export type Criterion = { key?: string; label: string; weight: number };
export type Prize = { label: string; value: string };

export type PmSettings = {
  name: string;
  tagline: string;
  entry_opens_at: string | null;
  entry_closes_at: string | null;
  landing: { headline: string; intro: string; dates_text: string; rules: string; hero_image_url: string | null; prizes: Prize[] };
  eligibility: { countries: "all_africa" | "list"; country_list: string[]; diaspora: boolean; min_age: number };
  entry: { works_required: number; max_image_mb: number };
  registration: Record<RegistrationKey, FieldMode>;
  structure: { heats: number; painters_per_heat: number; sitters_per_heat: number; reserves_per_heat: number; max_per_country: number | null };
  heat_day: { painting_minutes: number; break_every_minutes: number; break_minutes: number; photo_interval_minutes: number };
  advancing: { winners_per_heat: number; wildcards: number; semi_final: boolean; finalists: number };
  judging: { judges: number; names_hidden: boolean; criteria: Criterion[] };
  voting: { on: boolean; opens_after_start_minutes: number; closes_after_bell_minutes: number; votes_per_member_per_heat: number };
  streaming: { on: boolean };
  auction: { auto_lots: boolean; starting_bid_ngn: number | null; days_open: number };
  wall: { on: boolean; moderated: boolean };
  gallery: { on: boolean; show_names: boolean };
  sponsors: { title: Sponsor; peoples_choice: Sponsor };
  derived?: { shortlist: number; reserves: number; semi_final_size: number | null; finalists: number; painters_per_sitter: number };
};

export type PmSeasonState = "not_open" | "open" | "closed";
export type PmPublicSeason = {
  id: string;
  slug: string;
  status: "draft" | "published" | "closed";
  preview: boolean;
  settings: PmSettings;
  now: string;
  state: PmSeasonState;
  can_enter: boolean;
  is_admin: boolean;
  signed_in: boolean;
  email_confirmed: boolean;
  my_entry_status: string | null;
  my_entry_no: number | null;
  entries: number;
  countries: number;
  africa: string[];
};

export type PmWork = { image_url: string; title: string; medium: string; size: string; year: string };
export type PmEntryFields = {
  full_name: string;
  artist_name: string;
  country: string;
  heritage_country: string;
  city: string;
  phone: string;
  social: string;
  heard_from: string;
  statement: string;
  age_confirmed: boolean;
  declarations: { own_work: boolean; rules: boolean; shown: boolean; auction: boolean };
  self_portrait_url: string;
  works: PmWork[];
};
export type PmEntry = PmEntryFields & { id: string; status: "draft" | "submitted" | "withdrawn" | "ineligible"; entry_no: number | null; is_test: boolean; submitted_at: string | null };
export type PmGalleryItem = { no: number; name: string | null; country: string | null; image: string };

export type PmAdminSeason = { id: string; slug: string; status: "draft" | "published" | "closed"; settings: PmSettings; updated_at: string; shortlist_published: boolean; entries: number; drafts: number; test_entries: number };
export type PmAdminEntry = PmEntry & { email: string | null; admin_note: string | null; created_at: string };

export const REGISTRATION_LABELS: Record<RegistrationKey, string> = {
  artist_name: "Artist name",
  statement: "Statement (up to 150 words)",
  phone: "Phone or WhatsApp",
  city: "City",
  social: "Social media link",
  heard_from: "How they heard of the contest",
};

export const DECLARATIONS: { key: keyof PmEntryFields["declarations"]; text: string }[] = [
  { key: "own_work", text: "Every work I enter is my own, made by hand, without photography, digital tools or AI." },
  { key: "rules", text: "I have read and accept the competition rules." },
  { key: "shown", text: "MyAfriArt may show and stream my works and me as part of the competition." },
  { key: "auction", text: "If I paint in a heat, my heat portrait may be auctioned on the published terms." },
];

export const blankEntry = (): PmEntryFields => ({
  full_name: "", artist_name: "", country: "", heritage_country: "", city: "", phone: "", social: "", heard_from: "", statement: "",
  age_confirmed: false, declarations: { own_work: false, rules: false, shown: false, auction: false }, self_portrait_url: "", works: [],
});

export function entryToFields(e: Partial<PmEntry> | null | undefined): PmEntryFields {
  const b = blankEntry();
  if (!e) return b;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    full_name: s(e.full_name), artist_name: s(e.artist_name), country: s(e.country), heritage_country: s(e.heritage_country), city: s(e.city),
    phone: s(e.phone), social: s(e.social), heard_from: s(e.heard_from), statement: s(e.statement), age_confirmed: !!e.age_confirmed,
    declarations: { ...b.declarations, ...(e.declarations ?? {}) },
    self_portrait_url: s(e.self_portrait_url),
    works: Array.isArray(e.works) ? e.works.map((w) => ({ image_url: s(w?.image_url), title: s(w?.title), medium: s(w?.medium), size: s(w?.size), year: s(w?.year) })) : [],
  };
}

export const wordCount = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

/** A date the viewer reads in their own time zone, e.g. "Mon 1 Feb 2027, 09:00". */
export function localDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** For <input type="datetime-local">: the stored instant shown in the admin's own time zone, and back. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message || "That did not go through. Please try again.");
  return data as T;
}

export const pmPublicSeason = (slug?: string | null) => rpc<PmPublicSeason | null>("pm_public_season", { p_slug: slug || null });
// A list is always answered as a list, so a page never has to cope with "nothing".
export const pmGallery = async (seasonId: string, limit = 60, offset = 0) => (await rpc<PmGalleryItem[] | null>("pm_gallery", { p_season: seasonId, p_limit: limit, p_offset: offset })) ?? [];
export const pmMyEntry = (seasonId: string) => rpc<PmEntry | null>("pm_my_entry", { p_season: seasonId });
export const pmSaveEntry = (seasonId: string, fields: PmEntryFields, submit: boolean) => rpc<PmEntry>("pm_save_entry", { p_season: seasonId, p_fields: fields, p_submit: submit });
export const pmWithdrawEntry = (seasonId: string) => rpc<{ ok: boolean }>("pm_withdraw_entry", { p_season: seasonId });

export const pmAdminSeasons = () => rpc<{ seasons: PmAdminSeason[]; defaults: PmSettings; africa: string[] }>("pm_admin_seasons");
export const pmAdminSaveSeason = (id: string | null, slug: string | null, settings: PmSettings) =>
  rpc<{ id: string; slug: string; status: string; settings: PmSettings }>("pm_admin_save_season", { p_id: id, p_slug: slug, p_settings: settings });
export const pmAdminSetStatus = (id: string, status: "draft" | "published" | "closed") => rpc<{ id: string; status: string }>("pm_admin_set_status", { p_id: id, p_status: status });
export const pmAdminEntries = async (seasonId: string) => (await rpc<PmAdminEntry[] | null>("pm_admin_entries", { p_season: seasonId })) ?? [];
export const pmAdminSetEntry = (entryId: string, status: "submitted" | "ineligible", note: string | null) => rpc<{ ok: boolean }>("pm_admin_set_entry", { p_entry: entryId, p_status: status, p_note: note });
export const pmAdminClearTest = (seasonId: string) => rpc<{ cleared: number }>("pm_admin_clear_test", { p_season: seasonId });

/**
 * Uploads one picture into the signed-in artist's own folder and returns its public address.
 * The picture is reduced in the browser first, so a phone photo uploads quickly on a weak connection.
 */
export async function pmUploadImage(file: File, maxMb: number): Promise<string> {
  if (!/^image\//.test(file.type)) throw new Error("Please choose a picture (JPG, PNG or WebP).");
  if (file.size > maxMb * 1024 * 1024) throw new Error(`That picture is larger than ${maxMb} MB. Please choose a smaller one.`);
  const { data: u } = await supabase.auth.getUser();
  const uid = u?.user?.id;
  if (!uid) throw new Error("Please sign in first.");
  const dataUrl = await fileToDownscaledDataUrl(file, 2000, 0.88);
  const blob = await (await fetch(dataUrl)).blob();
  const isJpeg = blob.type === "image/jpeg";
  if (!["image/jpeg", "image/png", "image/webp"].includes(blob.type)) throw new Error("Please choose a JPG, PNG or WebP picture.");
  const ext = isJpeg ? "jpg" : blob.type === "image/png" ? "png" : "webp";
  const path = `${uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from("portraitmasters").upload(path, blob, { contentType: blob.type, upsert: false });
  if (error) throw new Error("The picture could not be uploaded. Please try again.");
  return supabase.storage.from("portraitmasters").getPublicUrl(path).data.publicUrl;
}

// ───────── Phase B: judges, scoring, shortlist, heat draw, places ─────────

export type PmJudgeSeason = { season_id: string; name: string; scoring_open: boolean; locked: boolean; is_chair: boolean; display_name: string; criteria: Criterion[]; names_hidden: boolean; total: number; done: number };
export type PmJudgeItem = {
  entry_id: string; entry_no: number; self_portrait_url: string; works: PmWork[]; statement: string | null; name: string | null; country: string | null;
  mine: boolean; scores: Record<string, number> | null; conflict: boolean | null;
};
export type PmAdminJudge = { user_id: string; display_name: string; is_chair: boolean; active: boolean; email: string | null; total: number; done: number; conflicts: number };
export type PmRankRow = {
  entry_id: string; entry_no: number; name: string; country: string; rep: string; image: string | null; total: number | null; first: number | null; by_crit: Record<string, number | null> | null;
  counted: number; conflicts: number; pos: number; tied: boolean; tie_order: number | null; outcome: "shortlisted" | "reserve" | "not_selected" | "unscored"; capped: boolean; result: string | null;
};
export type PmRanking = { published: boolean; draw_published: boolean; scoring_open: boolean; eligible: number; shortlist_size: number; reserve_size: number; judges: number; gaps: string | null; ties: number[][]; rows: PmRankRow[] };
export type PmHeatPainter = { entry_id: string; entry_no: number; name: string; country: string; email: string | null; phone: string | null; heat_no: number | null; confirmed_at: string | null; confirm_by: string | null; overdue: boolean; promoted: boolean };
export type PmHeats = { shortlist_published: boolean; draw_published: boolean; heats: number; painters: PmHeatPainter[]; reserves: { entry_id: string; entry_no: number; name: string; country: string; reserve_rank: number }[]; stood_down: number };
export type PmShortlist = { published: boolean; draw_published: boolean; painters: { no: number; name: string; country: string; image: string; heat: number | null; confirmed: boolean }[] };
export type PmPlace = { result: "shortlisted" | "reserve" | "not_selected" | "stood_down"; entry_no: number; reserve_rank: number | null; draw_published: boolean; heat_no: number | null; confirm_by: string | null; confirmed_at: string | null };

export const pmJudgeOverview = async () => (await rpc<PmJudgeSeason[] | null>("pm_judge_overview")) ?? [];
export const pmJudgeQueue = async (seasonId: string) => (await rpc<PmJudgeItem[] | null>("pm_judge_queue", { p_season: seasonId })) ?? [];
export const pmJudgeScore = (entryId: string, scores: Record<string, number>, conflict: boolean) =>
  rpc<{ ok: boolean; conflict: boolean; done: number; total: number }>("pm_judge_score", { p_entry: entryId, p_scores: scores, p_conflict: conflict });

export const pmAdminJudges = async (seasonId: string) => (await rpc<PmAdminJudge[] | null>("pm_admin_judges", { p_season: seasonId })) ?? [];
export const pmAdminAddJudge = (seasonId: string, email: string, name: string, chair: boolean) => rpc<{ ok: boolean }>("pm_admin_add_judge", { p_season: seasonId, p_email: email, p_name: name, p_chair: chair });
export const pmAdminRemoveJudge = (seasonId: string, userId: string) => rpc<{ ok: boolean }>("pm_admin_remove_judge", { p_season: seasonId, p_user: userId });
export const pmAdminSetScoring = (seasonId: string, open: boolean) => rpc<{ ok: boolean; scoring_open: boolean }>("pm_admin_set_scoring", { p_season: seasonId, p_open: open });
export const pmAdminRanking = (seasonId: string) => rpc<PmRanking>("pm_admin_ranking", { p_season: seasonId });
export const pmAdminBreakTie = (seasonId: string, entryIds: string[], reason: string) => rpc<{ ok: boolean }>("pm_admin_break_tie", { p_season: seasonId, p_entries: entryIds, p_reason: reason });
export const pmAdminPublishShortlist = (seasonId: string) => rpc<{ ok: boolean; shortlisted: number; reserves: number }>("pm_admin_publish_shortlist", { p_season: seasonId });
export const pmAdminDraw = (seasonId: string) => rpc<{ ok: boolean }>("pm_admin_draw", { p_season: seasonId });
export const pmAdminSwap = (a: string, b: string) => rpc<{ ok: boolean }>("pm_admin_swap", { p_a: a, p_b: b });
export const pmAdminPublishDraw = (seasonId: string) => rpc<{ ok: boolean }>("pm_admin_publish_draw", { p_season: seasonId });
export const pmAdminReplace = (entryId: string, reason: string) => rpc<{ ok: boolean; promoted: number | null }>("pm_admin_replace", { p_entry: entryId, p_reason: reason });
export const pmAdminReplaceOverdue = (seasonId: string) => rpc<{ ok: boolean; replaced: number; kept: number }>("pm_admin_replace_overdue", { p_season: seasonId });
export const pmAdminHeats = (seasonId: string) => rpc<PmHeats>("pm_admin_heats", { p_season: seasonId });

export const pmPublicShortlist = async (seasonId: string) => (await rpc<PmShortlist | null>("pm_public_shortlist", { p_season: seasonId })) ?? { published: false, draw_published: false, painters: [] };
export const pmMyPlace = (seasonId: string) => rpc<PmPlace | null>("pm_my_place", { p_season: seasonId });
export const pmConfirmPlace = (seasonId: string, take: boolean) => rpc<{ ok: boolean; confirmed: boolean }>("pm_confirm_place", { p_season: seasonId, p_take: take });
