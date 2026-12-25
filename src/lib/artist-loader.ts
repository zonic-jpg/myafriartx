/**
 * Artist loading tool: an invitation link, the artist's consent, a person's approval, then publish.
 * Every rule (consent first, admin-only review, daily limits, test artists never published) is enforced
 * in the database functions; this file only calls them and prepares photos.
 */
import { supabase } from "@/integrations/supabase/client";
import { MEDIA } from "@/lib/mediums";

export const SITE = "https://myafriart.com";
export const MAX_WORKS = 15;
export const CURRENCIES = ["NGN", "USD", "GBP", "EUR", "ZAR", "GHS", "KES"];
export const LOADER_MEDIA: { value: string; label: string }[] = MEDIA.map((m: any) => ({ value: String(m.value), label: String(m.label ?? m.value) }));
export const mediumLabel = (v: string | null | undefined) => LOADER_MEDIA.find((m) => m.value === v)?.label ?? (v || "");

export type ClaimItem = { id: number; title: string | null; medium: string | null; year: string | null; price: number | null; currency: string; image_url: string; status: string; reject_reason: string | null };
export type ClaimView = { artist: string; represented_by: string | null; city: string | null; country: string | null; status: string; consented: boolean; items: ClaimItem[] };
export type LoaderClaim = {
  id: number; token: string; artist: string; represented_by: string | null; country: string | null; city: string | null; contact: string | null; source: string | null;
  status: string; consent_method: string | null; consent_at: string | null; consent_name: string | null; consent_detail: string | null;
  artist_id: string | null; artist_code: string | null; is_demo: boolean; created_at: string;
};
export type LoaderDraft = {
  id: number; claim_id: number; title: string | null; medium: string | null; year: string | null; width_cm: number | null; height_cm: number | null;
  price: number | null; currency: string; description: string | null; image_url: string; width: number | null; height: number | null; flags: string[]; status: string; reject_reason: string | null;
};
export type LoaderOverview = {
  is_owner: boolean; settings: { paused: boolean; daily_publish_cap: number; daily_invite_cap: number };
  published_today: number; invited_today: number; claims: LoaderClaim[]; drafts: LoaderDraft[];
};

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await (supabase as any).rpc(fn, args);
  if (error) throw new Error(/^[A-Z][^{}<>]{3,180}$/.test(error.message || "") ? error.message : "That did not go through. Please try again.");
  return data as T;
}

// The claim page (no sign-in: the private link is the key)
export const claimView = (token: string) => rpc<ClaimView | null>("aclaim_view", { p_token: token });
export const claimSubmit = (token: string, name: string, items: unknown[], agree: boolean) =>
  rpc<{ ok: boolean; drafts: number }>("aclaim_submit", { p_token: token, p_name: name, p_items: items, p_agree: agree });
export const claimOptOut = (token: string) => rpc<{ ok: boolean }>("aclaim_opt_out", { p_token: token });
// The same link also opens the artist's own profile, the agreement, and their sign-in.
export type ClaimPage = {
  artist: string; represented_by: string | null; city: string | null; country: string | null; status: string;
  consented: boolean; consent_name: string | null; consent_at: string | null;
  has_page: boolean; account: boolean; mine: boolean; profile: Record<string, unknown> | null; works: number; limit?: number;
};
export const claimPage = (token: string) => rpc<ClaimPage | null>("aclaim_page", { p_token: token });
export const claimAccept = (token: string, name: string) => rpc<{ ok: boolean }>("aclaim_accept", { p_token: token, p_name: name });
export const claimJoin = (token: string) =>
  rpc<{ ok: boolean; linked: boolean; waiting?: boolean; artist_code?: string | null }>("aclaim_link", { p_token: token });

// The admin screen
export const loaderOverview = () => rpc<LoaderOverview>("aloader_overview");
export const loaderInvite = (b: { artist: string; country?: string; city?: string; contact?: string; source?: string; represented_by?: string; artist_id?: string | null; demo?: boolean }) =>
  rpc<{ id?: number; token?: string; duplicate?: boolean; blocked?: boolean }>("aloader_invite", {
    p_artist: b.artist, p_country: b.country || null, p_city: b.city || null, p_contact: b.contact || null, p_source: b.source || null,
    p_represented_by: b.represented_by || null, p_artist_id: b.artist_id || null, p_demo: !!b.demo,
  });
export const loaderBulkInvite = (rows: unknown[]) => rpc<{ added: number; duplicates: number; blocked: number; skipped: number }>("aloader_bulk_invite", { p_rows: rows });
export const loaderRecordConsent = (claimId: number, f: { who: string; how: string; note?: string }) =>
  rpc<{ ok: boolean }>("aloader_record_consent", { p_claim: claimId, p_who: f.who, p_how: f.how, p_when: new Date().toISOString(), p_note: f.note || null });
export const loaderAddItems = (claimId: number, items: unknown[]) => rpc<{ drafts: number }>("aloader_add_items", { p_claim: claimId, p_items: items });
export const loaderReview = (draftId: number, action: "approve" | "reject" | "edit", fields: Record<string, unknown> = {}, reason: string | null = null) =>
  rpc<{ ok: boolean; status: string }>("aloader_review", { p_draft: draftId, p_action: action, p_fields: fields, p_reason: reason });
export const loaderReviewAll = (claimId: number) => rpc<{ approved: number; left: number }>("aloader_review_all", { p_claim: claimId });
export const loaderPublish = (claimId: number) => rpc<{ published: number; artist_code: string | null }>("aloader_publish", { p_claim: claimId });
export const loaderRemove = (claimId: number, reason: string) => rpc<{ ok: boolean }>("aloader_remove", { p_claim: claimId, p_reason: reason || null });
export const loaderSet = (s: { paused?: boolean; publishCap?: number; inviteCap?: number }) =>
  rpc<unknown>("aloader_set", { p_paused: s.paused ?? null, p_publish_cap: s.publishCap ?? null, p_invite_cap: s.inviteCap ?? null });

// The invitation quotes the free limit the team set in Admin.
let inviteLimit = MAX_WORKS;
export const setInviteLimit = (n: number) => { if (Number.isInteger(n) && n >= 1) inviteLimit = n; };
export const claimLink = (token: string) => `${SITE}/claim?t=${encodeURIComponent(token)}`;
export const inviteText = (artist: string, link: string) =>
  `Hello, this is MyAfriArt, where collectors discover African art and the artists behind it. We would like to show ${artist}. Your page is set up and waiting: see it, accept three simple terms, and manage it yourself. You can add up to ${inviteLimit} works. It takes a few minutes and costs nothing.\n${link}\nIf you would rather not hear from us, reply STOP.`;
export const isPhone = (contact: string | null | undefined) => !!contact && !/@/.test(contact) && contact.replace(/\D/g, "").length >= 10;
export const isEmail = (contact: string | null | undefined) => !!contact && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.trim());
export const waNumber = (contact: string | null | undefined) => { const d = String(contact || "").replace(/\D/g, ""); return d.startsWith("0") ? "234" + d.slice(1) : d; };
/** Tap-to-chat to one person: opens the sender's own WhatsApp with the invitation ready. Nothing is sent by the app. */
export const waInvite = (contact: string, artist: string, token: string) => `https://wa.me/${waNumber(contact)}?text=${encodeURIComponent(inviteText(artist, claimLink(token)))}`;
export const mailInvite = (contact: string, artist: string, token: string) =>
  `mailto:${contact.trim()}?subject=${encodeURIComponent("Your page on MyAfriArt")}&body=${encodeURIComponent(inviteText(artist, claimLink(token)))}`;

const MAX_SIDE = 1600;
function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That picture could not be opened. Please try another.")); };
    img.src = url;
  });
}
function sharpnessOf(ctx: CanvasRenderingContext2D, w: number, h: number): number | null {
  const side = Math.min(320, w, h);
  if (side < 16) return null;
  const x0 = Math.floor((w - side) / 2), y0 = Math.floor((h - side) / 2);
  const d = ctx.getImageData(x0, y0, side, side).data;
  const g = new Float32Array(side * side);
  for (let i = 0; i < side * side; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  let sum = 0, sumSq = 0, n = 0;
  for (let y = 1; y < side - 1; y++) for (let x = 1; x < side - 1; x++) {
    const i = y * side + x;
    const v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - side] - g[i + side];
    sum += v; sumSq += v * v; n++;
  }
  const mean = sum / n;
  return Math.round((sumSq / n - mean * mean) * 10) / 10;
}
/** Resize a chosen photo for the web and measure it. */
export async function prepareImage(file: File): Promise<{ blob: Blob; width: number; height: number; sharpness: number | null; preview: string }> {
  if (!file || !/^image\//.test(file.type || "")) throw new Error("Please choose a picture (JPG, PNG or WebP).");
  if (file.size > 40 * 1024 * 1024) throw new Error("That picture is over 40 MB. Please choose a smaller one.");
  const img = await loadImage(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("That picture could not be prepared. Please try another.");
  ctx.drawImage(img, 0, 0, w, h);
  let sharpness: number | null = null;
  try { sharpness = sharpnessOf(ctx, w, h); } catch { /* measuring is optional */ }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!blob) throw new Error("That picture could not be prepared. Please try another.");
  return { blob, width: img.naturalWidth, height: img.naturalHeight, sharpness, preview: URL.createObjectURL(blob) };
}
/** Upload one prepared photo into the artist's own folder. Returns its public link. */
export async function uploadIntake(token: string, blob: Blob): Promise<string> {
  const path = `${token}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await supabase.storage.from("artist-intake").upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw new Error("A photo did not upload. Please check your connection and try again.");
  const { data } = supabase.storage.from("artist-intake").getPublicUrl(path);
  if (!data?.publicUrl) throw new Error("A photo uploaded but its link could not be read. Please try again.");
  return data.publicUrl;
}
