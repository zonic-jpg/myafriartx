/**
 * The artist's own details, kept once on their account and reused on every upload.
 * Read and saved through two database functions that only ever act on the signed-in member's own row.
 */
import { supabase } from "@/integrations/supabase/client";

export type ArtistPayout = {
  set: boolean;
  bank_code: string | null;
  last4: string | null;
  verified_name: string | null;
  updated_at: string | null;
};
export type ArtistUpload = { title: string; status: string; note: string | null; at: string };
/** The artist's public page as it stands, and any change of theirs that is waiting for the team. */
export type ArtistPage = {
  bio: string | null;
  portrait_url: string | null;
  pending_bio: string | null;
  pending_portrait_url: string | null;
  pending_at: string | null;
  pending_status: "waiting" | "applied" | "declined" | null;
  pending_note: string | null;
};
export type ArtistProfile = {
  artist_name: string;
  country: string | null;
  city: string | null;
  medium: string | null;
  website: string | null;
  /** True once the team has approved a piece and the profile is joined to a public artist page. */
  linked: boolean;
  artist_code: string | null;
  page?: ArtistPage | null;
  payout: ArtistPayout | null;
  uploads: ArtistUpload[];
};

export async function fetchMyArtistProfile(): Promise<ArtistProfile | null> {
  const { data, error } = await (supabase as any).rpc("my_artist_profile");
  if (error) throw new Error(error.message);
  return (data as ArtistProfile | null) ?? null;
}

export type SaveArtistProfileResult = { ok: boolean; message?: string; name_locked?: boolean; artist_name?: string };

export async function saveMyArtistProfile(p: {
  name: string;
  country: string;
  city?: string | null;
  medium?: string | null;
  website?: string | null;
}): Promise<SaveArtistProfileResult> {
  const { data, error } = await (supabase as any).rpc("save_my_artist_profile", {
    p_name: p.name,
    p_country: p.country,
    p_city: p.city ?? null,
    p_medium: p.medium ?? null,
    p_website: p.website ?? null,
  });
  if (error) return { ok: false, message: "Your details could not be saved. Please try again." };
  return (data as SaveArtistProfileResult) ?? { ok: false };
}

/** Uploads a new portrait into the artist's own folder and returns its address. It shows on the page only after review. */
export async function uploadMyPortrait(file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Please choose a JPG, PNG or WebP picture.");
  if (file.size > 8 * 1024 * 1024) throw new Error("That picture is over 8 MB. Please choose a smaller one.");
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error("Please sign in first.");
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${uid}/portrait-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from("listings").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error("The picture did not upload. Please check your connection and try again.");
  const { data } = supabase.storage.from("listings").getPublicUrl(path);
  if (!data?.publicUrl) throw new Error("The picture uploaded but its address could not be read. Please try again.");
  return data.publicUrl;
}

/** Sends the artist's own About text and portrait to the team. Empty text means "leave the text as it is". */
export async function saveMyArtistPage(bio: string, portrait: string | null): Promise<{ ok: boolean; message?: string }> {
  const { data, error } = await (supabase as any).rpc("save_my_artist_page", { p_bio: bio, p_portrait: portrait });
  if (error) return { ok: false, message: "Your change could not be sent. Please try again." };
  return (data as { ok: boolean; message?: string }) ?? { ok: false };
}
