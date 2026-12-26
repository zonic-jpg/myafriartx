import { supabase } from "@/integrations/supabase/client";

/**
 * Cash-backed bidding: the bidder's limit and deposits, and the team's controls.
 * Every rule lives in the database; this only asks and shows the answer.
 */
type Rpc = (f: string, a?: unknown) => Promise<{ data: unknown; error: { message?: string } | null }>;
const rpc = (f: string, a?: unknown) => (supabase as unknown as { rpc: Rpc }).rpc(f, a);
const say = (e: { message?: string } | null, fallback: string) => {
  const t = String(e?.message || "");
  return /^[A-Z][^{}<>]{3,240}$/.test(t) ? t : fallback;
};
type Done = { ok: true } | { ok: false; message: string };

export type Deposit = { id: string; amount_ngn: number; limit_ngn: number; status: string; applied_ngn: number; refund_ngn: number; at: string };
export type Standing = {
  signed_in: boolean; deposits_on: boolean; threshold_ngn: number; deposit_pct: number;
  limit_ngn?: number; open_bids_ngn?: number; held_ngn?: number; blocked?: boolean; can_release?: boolean; deposits?: Deposit[];
};

export async function fetchStanding(): Promise<Standing | null> {
  try {
    const { data, error } = await rpc("my_auction_standing");
    if (error || !data) return null;
    return data as Standing;
  } catch { return null; }
}

export async function releaseDeposit(): Promise<Done> {
  try {
    const { error } = await rpc("auction_deposit_release");
    return error ? { ok: false, message: say(error, "That did not go through. Please try again.") } : { ok: true };
  } catch { return { ok: false, message: "That did not go through. Please try again." }; }
}

export async function settleFromDeposit(lotId: string): Promise<Done> {
  try {
    const { error } = await rpc("auction_settle_from_deposit", { p_lot: lotId });
    return error ? { ok: false, message: say(error, "That did not go through. Please try again.") } : { ok: true };
  } catch { return { ok: false, message: "That did not go through. Please try again." }; }
}

/** What a winner still has to pay once the deposit they hold is counted. Under ₦100 counts as nothing. */
export function dueAfterDeposit(total: number, held: number | undefined): { deposit: number; due: number } {
  const h = Math.max(0, Math.floor(held ?? 0));
  const due = Math.max(total - h, 0);
  return { deposit: Math.min(h, total), due: due < 100 ? 0 : due };
}

export const DEPOSIT_WORDS: Record<string, string> = {
  held: "Held", refund_due: "Refund on its way", refunded: "Refunded", applied: "Counted towards a lot you won",
  review: "With our team", forfeited: "Kept after a missed payment",
};

// ── the team's side ──
export type AdminDeposit = Deposit & { email: string | null; note: string | null; updated_at: string };
export type AuctionAdmin = {
  settings: { deposits_on: boolean; threshold_ngn: number; deposit_pct: number; premium_pct: number };
  deposits: AdminDeposit[];
  blocks: { user_id: string; email: string | null; reason: string | null; at: string }[];
};

export async function fetchAuctionAdmin(): Promise<AuctionAdmin | null> {
  try {
    const { data, error } = await rpc("auction_admin_deposits");
    if (error || !data) return null;
    return data as AuctionAdmin;
  } catch { return null; }
}
export async function saveAuctionSettings(on: boolean, threshold: number, pct: number): Promise<Done> {
  try {
    const { error } = await rpc("auction_settings_set", { p_on: on, p_threshold: threshold, p_pct: pct });
    return error ? { ok: false, message: say(error, "That did not save. Please try again.") } : { ok: true };
  } catch { return { ok: false, message: "That did not save. Please try again." }; }
}
export async function markDeposit(id: string, action: "refunded" | "refund_due" | "forfeited"): Promise<Done> {
  try {
    const { error } = await rpc("auction_admin_deposit_mark", { p_id: id, p_action: action });
    return error ? { ok: false, message: say(error, "That did not save. Please try again.") } : { ok: true };
  } catch { return { ok: false, message: "That did not save. Please try again." }; }
}
export async function setBidderBlock(userId: string, on: boolean): Promise<Done> {
  try {
    const { error } = await rpc("auction_admin_block_set", { p_user: userId, p_on: on });
    return error ? { ok: false, message: say(error, "That did not save. Please try again.") } : { ok: true };
  } catch { return { ok: false, message: "That did not save. Please try again." }; }
}
