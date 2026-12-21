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
let liveSeasonPromise: Promise<PmPublicSeason | null> | null = null;
/** The published season, or null. Asked once per page load: the site menu and the home page banner share the answer. */
export const pmLiveSeason = (): Promise<PmPublicSeason | null> => {
  if (!liveSeasonPromise) liveSeasonPromise = pmPublicSeason(null).then((s) => (s && !s.preview ? s : null)).catch(() => null);
  return liveSeasonPromise;
};
/** One line about a published competition: enough for the home page banner and the list of competitions. */
export type PmSeasonCard = {
  id: string; slug: string; name: string | null; tagline: string | null; headline: string | null;
  entry_opens_at: string | null; entry_closes_at: string | null; voting_on: boolean;
  state: "open" | "not_open" | "closed"; my_entry_status: string | null;
};
let liveSeasonsPromise: Promise<PmSeasonCard[]> | null = null;
/** Every published competition, newest first. Several can run at the same time. Asked once per page load. */
export const pmLiveSeasons = (): Promise<PmSeasonCard[]> => {
  if (!liveSeasonsPromise) liveSeasonsPromise = rpc<PmSeasonCard[] | null>("pm_public_seasons").then((x) => x ?? []).catch(() => []);
  return liveSeasonsPromise;
};
/** The address of one competition's page, with anything extra (a heat, the entry form) added. */
export const pmPath = (slug: string | null | undefined, extra = ""): string => {
  const parts = [slug ? `c=${encodeURIComponent(slug)}` : "", extra].filter(Boolean);
  return `/portraitmasters${parts.length ? `?${parts.join("&")}` : ""}`;
};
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

export type PmJudgeSeason = { kind?: "heat"; season_id: string; name: string; scoring_open: boolean; locked: boolean; is_chair: boolean; display_name: string; criteria: Criterion[]; names_hidden: boolean; total: number; done: number };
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

// ───────── Phase C: the heat day ─────────

export type PmSitter = { name: string | null; about: string | null; image_url: string | null; brand_name: string | null; brand_link: string | null };
export type PmHeatPhoto = { kind: "canvas" | "progress" | "final"; slot: number; url: string; at: string };
export type PmHeatPhase = "before" | "live" | "judging" | "published";
export type PmHeatResult = { winners: string[]; judges_three: string[]; sitter_choice: string | null; peoples_choice: string[]; votes: { entry_id: string; votes: number }[]; total_votes: number; not_judged: string[] };
export type PmWindow = { kind: "canvas" | "progress" | "final"; slot: number; label: string; opens_at: string | null; closes_at: string | null; reopened_until: string | null; open: boolean; uploaded: string | null };
export type PmPublicHeat = {
  heat_id: string; heat_no: number; heats: number; season_name: string; status: string; phase: PmHeatPhase; now: string;
  scheduled_at: string | null; started_at: string | null; bell_at: string | null; painting_minutes: number; break_every: number; break_minutes: number;
  sitter: PmSitter; reference_photos: string[]; stream: { on: boolean; url: string | null; replay_url: string | null };
  painters: { entry_id: string; no: number; name: string; country: string; image: string; photos: PmHeatPhoto[] }[];
  voting: { on: boolean; opens_at: string | null; closes_at: string | null; open: boolean; my_vote: string | null; signed_in: boolean };
  result: PmHeatResult | null;
  me: { entry_id: string; entry_no: number; proof_word: string | null; windows: PmWindow[] } | null;
};
export type PmHeatListItem = { heat_no: number; status: string; phase: PmHeatPhase; scheduled_at: string | null; sitter_name: string | null; sitter_image: string | null };
export type PmRoomPainter = { entry_id: string; entry_no: number; name: string; confirmed: boolean; photos: PmHeatPhoto[]; reopened: string[]; votes: number; set_aside: number; new_account_votes: number };
export type PmRoomHeat = {
  id: string; heat_no: number; status: "draft" | "announced" | "live" | "published"; sitter: PmSitter; reference_photos: string[]; scheduled_at: string | null; started_at: string | null;
  stream_on: boolean; stream_url: string | null; replay_url: string | null; proof_word: string | null; sitter_choice: string | null; result: PmHeatResult | null;
  clock: { phase: PmHeatPhase; bell_at: string | null; final_closes_at: string | null; vote_opens_at: string | null; vote_closes_at: string | null; slots: number; painting_minutes: number; photo_interval: number };
  painters: PmRoomPainter[]; judges: { name: string; done: number }[];
  ranking: { entry_id: string; entry_no: number; total: number | null; first: number | null; scored: number; pos: number; tied: boolean }[] | null;
};
export type PmRooms = { ready: boolean; now?: string; season_streaming?: boolean; voting_on?: boolean; heats: PmRoomHeat[] };
export type PmHeatFields = { sitter: PmSitter; reference_photos: string[]; scheduled_at: string | null; stream_on: boolean; stream_url: string | null; replay_url: string | null; proof_word: string | null };

export const pmPublicHeats = async (seasonId: string) => (await rpc<PmHeatListItem[] | null>("pm_public_heats", { p_season: seasonId })) ?? [];
export const pmPublicHeat = (seasonId: string, heatNo: number) => rpc<PmPublicHeat | null>("pm_public_heat", { p_season: seasonId, p_heat_no: heatNo });
export const pmVote = (heatId: string, entryId: string) => rpc<{ ok: boolean }>("pm_vote", { p_heat: heatId, p_entry: entryId });
export const pmUploadPhoto = (heatId: string, kind: string, slot: number, url: string) => rpc<{ ok: boolean }>("pm_upload_photo", { p_heat: heatId, p_kind: kind, p_slot: slot, p_url: url });
export const pmJudgeHeats = async () =>
  (await rpc<{ heat_id: string; season_id: string; name: string; heat_no: number; criteria: Criterion[]; total: number; done: number }[] | null>("pm_judge_heats")) ?? [];
export const pmJudgeHeatQueue = async (heatId: string) => (await rpc<PmJudgeItem[] | null>("pm_judge_heat_queue", { p_heat: heatId })) ?? [];
export const pmJudgeHeatScore = (heatId: string, entryId: string, scores: Record<string, number>, conflict: boolean) =>
  rpc<{ ok: boolean }>("pm_judge_heat_score", { p_heat: heatId, p_entry: entryId, p_scores: scores, p_conflict: conflict });

export const pmAdminHeatRooms = (seasonId: string) => rpc<PmRooms>("pm_admin_heat_rooms", { p_season: seasonId });
export const pmAdminSaveHeat = (heatId: string, fields: PmHeatFields) => rpc<{ ok: boolean }>("pm_admin_save_heat", { p_heat: heatId, p_fields: fields });
export const pmAdminHeatAction = (heatId: string, action: "announce" | "start" | "stream_on" | "stream_off") => rpc<{ ok: boolean }>("pm_admin_heat_action", { p_heat: heatId, p_action: action });
export const pmAdminReopen = (heatId: string, entryId: string, kind: string, slot: number, reason: string) => rpc<{ ok: boolean }>("pm_admin_reopen", { p_heat: heatId, p_entry: entryId, p_kind: kind, p_slot: slot, p_reason: reason });
export const pmAdminSitterChoice = (heatId: string, entryId: string) => rpc<{ ok: boolean }>("pm_admin_sitter_choice", { p_heat: heatId, p_entry: entryId });
export const pmAdminVotesSetAside = (heatId: string, entryId: string, aside: boolean, reason: string | null) => rpc<{ ok: boolean; changed: number }>("pm_admin_votes_set_aside", { p_heat: heatId, p_entry: entryId, p_aside: aside, p_reason: reason });
export const pmAdminPublishHeat = (heatId: string, order: string[] | null, reason: string | null) => rpc<{ ok: boolean }>("pm_admin_publish_heat", { p_heat: heatId, p_order: order, p_reason: reason });

/** A YouTube watch, live or short link as an address a page may show inside itself; null for anything else. */
export function youtubeEmbed(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|live\/|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,20})/.exec(url);
  return m ? `https://www.youtube.com/embed/${m[1]}` : null;
}

/** "3:59:07" from a number of milliseconds; never negative. */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}
