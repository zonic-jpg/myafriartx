/**
 * Artist submission flow: upload → attributes → context → submit → approve → board.
 *
 * The insert runs from the browser against `public.artwork_submissions`, whose
 * RLS lets anyone create a row so long as it is 'pending'. Moderation and the
 * promotion into `artworks` happen server-side in /api/admin-bridge.
 */
import { africanCountry } from "@/lib/countries";
import { supabase } from "@/integrations/supabase/client";
import { publicMessage } from "@/lib/public-message";
import { MEDIA } from "@/lib/mediums";

/** The submission form offers the same mediums as the rest of the site. */
export const SUBMISSION_MEDIA = MEDIA;

export const SUBMISSION_CURRENCIES = ["USD", "NGN", "GBP", "EUR", "ZAR", "GHS", "KES"];

export type SubmissionDraft = {
  artistName: string;
  submitterEmail: string;
  title: string;
  /** Optional short caption shown beside the work (max 280 chars). */
  caption?: string;
  medium: string;
  widthCm: string;
  heightCm: string;
  depthCm: string;
  yearCreated: string;
  countryOfOrigin: string;
  /** Optional web page about the artist (Wikipedia, own website, portfolio). Shown on the artist profile once approved. */
  artistLink?: string;
  priceAmount: string;
  priceCurrency: string;
  context: string;
  /** optional hex colours (#rrggbb), auto-detected from the photo and editable */
  palette: string[];
};

const HEX = /^#[0-9a-f]{6}$/i;
export function cleanPalette(list: string[] | undefined): string[] | null {
  const out = Array.from(new Set((list ?? []).map((c) => String(c).trim().toLowerCase()).filter((c) => HEX.test(c)))).slice(0, 8);
  return out.length ? out : null;
}

/** Dominant colours of an image (data URL), via canvas downsample + bucket quantisation. Free, runs in the browser. */
export async function extractPalette(dataUrl: string, count = 5): Promise<string[]> {
  if (typeof document === "undefined") return [];
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("image"));
    i.src = dataUrl;
  });
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += r; e.g += g; e.b += b;
    buckets.set(key, e);
  }
  const cand = [...buckets.values()]
    .sort((a, b) => b.n - a.n)
    .map((e) => [Math.round(e.r / e.n), Math.round(e.g / e.n), Math.round(e.b / e.n)] as const);
  const picked: (readonly [number, number, number])[] = [];
  for (const c of cand) {
    if (picked.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > 48)) picked.push(c);
    if (picked.length >= count) break;
  }
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  return picked.map(([r, g, b]) => `#${hex(r)}${hex(g)}${hex(b)}`);
}

/**
 * Tidies what the artist typed into a full web address, or says why it cannot be used.
 * "www.example.com/me" becomes "https://www.example.com/me". An email address is refused:
 * this link is shown in public on the artist profile.
 */
export function cleanArtistLink(raw: string | null | undefined): { url: string | null; error?: string } {
  const text = String(raw ?? "").trim();
  if (!text) return { url: null };
  if (/^mailto:/i.test(text) || /^[^\s/:]+@[^\s/]+$/.test(text)) {
    return { url: null, error: "That is an email address. Add a web page instead, such as your website or Wikipedia page." };
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^https?:\/\//i.test(text)) {
    return { url: null, error: "Use a web address that starts with https://" };
  }
  const url = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  if (url.length > 300) return { url: null, error: "That link is too long. Use the short address of the page." };
  if (!/^https?:\/\/[^\s/@]+\.[^\s/@]+(\/\S*)?$/i.test(url)) {
    return { url: null, error: "That does not look like a web address. Example: https://en.wikipedia.org/wiki/Your_Name" };
  }
  return { url };
}

const numeric = (value: string) => {
  const parsed = Number(String(value ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

export function sizeText(draft: Pick<SubmissionDraft, "widthCm" | "heightCm" | "depthCm">): string | null {
  const parts = [numeric(draft.widthCm), numeric(draft.heightCm), numeric(draft.depthCm)].filter(
    (n): n is number => n !== null,
  );
  if (parts.length < 2) return null;
  return `${parts.join(" × ")} cm`;
}

/** Field-level messages keyed by draft field, so the form can show them inline. */
export function validateSubmission(draft: SubmissionDraft, image: string | null): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!image) errors.image = "Add a photo of the work.";
  if (!draft.artistName.trim()) errors.artistName = "Tell us who made this.";
  if (!draft.title.trim()) errors.title = "Give the work a title.";
  if (draft.submitterEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(draft.submitterEmail.trim())) {
    errors.submitterEmail = "That email address does not look right.";
  }
  if (!numeric(draft.widthCm) || !numeric(draft.heightCm)) {
    errors.size = "Width and height in centimetres are required.";
  }
  if (!draft.yearCreated.trim()) errors.yearCreated = "Add the year the work was made.";
  else if (!/^\d{4}$/.test(draft.yearCreated.trim())) errors.yearCreated = "Use a four-digit year.";
  else if (Number(draft.yearCreated) > new Date().getFullYear()) errors.yearCreated = "That year has not happened yet.";
  else if (Number(draft.yearCreated) < 1000) errors.yearCreated = "Check the year: it looks too early.";
  if (!draft.countryOfOrigin.trim()) errors.countryOfOrigin = "Add the country of origin.";
  else if (/\d/.test(draft.countryOfOrigin) || !/\p{L}{2,}/u.test(draft.countryOfOrigin)) errors.countryOfOrigin = "Type the country's name, for example Nigeria.";
  else if (!africanCountry(draft.countryOfOrigin)) errors.countryOfOrigin = "Choose an African country from the list.";
  const link = cleanArtistLink(draft.artistLink);
  if (link.error) errors.artistLink = link.error;
  if (draft.priceAmount.trim() && !numeric(draft.priceAmount)) {
    errors.priceAmount = "Enter a number, or leave price blank.";
  }
  if (draft.context.trim().length < 40) {
    errors.context = "Tell the story of this work — at least a couple of sentences.";
  }
  return errors;
}

/**
 * Storage keeps the file at a real https URL, which is what `artworks.image_url`
 * requires on approval. If the bucket is not reachable we keep the data URL and
 * the bridge re-hosts it at approval time, so a submission is never lost.
 */
async function hostImage(dataUrl: string): Promise<{ url: string; path: string | null }> {
  try {
    const response = await fetch(dataUrl);
    const blob = await response.blob();
    const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
    const path = `inbox/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage
      .from("submissions")
      .upload(path, blob, { contentType: blob.type || "image/jpeg", upsert: false });
    if (error) throw error;
    const { data } = supabase.storage.from("submissions").getPublicUrl(path);
    if (!data?.publicUrl) throw new Error("No public URL");
    return { url: data.publicUrl, path };
  } catch {
    return { url: dataUrl, path: null };
  }
}

export async function submitArtwork(draft: SubmissionDraft, imageDataUrl: string) {
  const hosted = await hostImage(imageDataUrl);
  // `artwork_submissions` postdates the generated Database types.
  // Generate the id client-side and do NOT ask for the row back: pending rows are
  // not readable by the submitter (RLS), so `.select()` after insert fails with
  // "row-level security" even though the insert itself succeeded.
  const id = crypto.randomUUID();
  const { error } = await (supabase as any)
    .from("artwork_submissions")
    .insert({
      id,
      submitter_email: draft.submitterEmail.trim().toLowerCase() || null,
      submitter_name: draft.artistName.trim(),
      artist_name: draft.artistName.trim(),
      title: draft.title.trim(),
      caption: (draft.caption ?? "").trim().slice(0, 280) || null,
      medium: draft.medium || null,
      width_cm: numeric(draft.widthCm),
      height_cm: numeric(draft.heightCm),
      depth_cm: numeric(draft.depthCm),
      size_text: sizeText(draft),
      year_created: draft.yearCreated.trim() || null,
      country_of_origin: draft.countryOfOrigin.trim() || null,
      artist_link: cleanArtistLink(draft.artistLink).url,
      price_amount: numeric(draft.priceAmount),
      price_currency: draft.priceCurrency || "USD",
      context: draft.context.trim(),
      image_url: hosted.url,
      image_path: hosted.path,
      dominant_palette: cleanPalette(draft.palette),
      status: "pending",
    });

  if (error) throw new Error(publicMessage(error, "Your submission could not be saved."));
  return { id: id as string | undefined, hostedInStorage: hosted.path !== null };
}
