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
export type ArtistProfile = {
  artist_name: string;
  country: string | null;
  city: string | null;
  medium: string | null;
  website: string | null;
  /** True once the team has approved a piece and the profile is joined to a public artist page. */
  linked: boolean;
  artist_code: string | null;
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
