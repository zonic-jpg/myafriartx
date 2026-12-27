import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// The auction room, live. The database announces every bid to the room the moment it lands (only the lot's id
// is sent), and each bidder's own screen announces its bid as well, so one path covers for the other.
// The screen still re-reads on a timer underneath, so a dropped connection never leaves a bidder blind.

/** Joins the room. Calls onChange when any bid lands; reports how many screens are in the room. */
export function useAuctionRoom(onChange: (lotId: string | null) => void): { watching: number; connected: boolean; announce: (lotId: string) => void } {
  const cb = useRef(onChange);
  cb.current = onChange;
  const chRef = useRef<any>(null);
  const [watching, setWatching] = useState(0);
  // False while the live line is not up. The room then re-reads every few seconds instead.
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let ch: any = null;
    let last = 0;
    try {
      const key = `v-${Math.random().toString(36).slice(2, 10)}`;
      ch = (supabase as any).channel("auction-room", { config: { broadcast: { self: false }, presence: { key } } });
      ch.on("broadcast", { event: "change" }, (m: any) => {
        const now = Date.now();
        if (now - last < 250) return; // the two announcements of one bid arrive together: act once
        last = now;
        cb.current(typeof m?.payload?.lot === "string" ? m.payload.lot : null);
      });
      ch.on("presence", { event: "sync" }, () => {
        try { setWatching(Object.keys(ch.presenceState()).length); } catch { /* count stays as it was */ }
      });
      ch.subscribe((status: string) => {
        setConnected(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") { try { void ch.track({ t: Date.now() }); } catch { /* not counted */ } }
      });
      chRef.current = ch;
    } catch { /* the timer underneath still refreshes the room */ }
    return () => {
      try { if (ch) void (supabase as any).removeChannel(ch); } catch { /* already gone */ }
      chRef.current = null;
    };
  }, []);

  const announce = (lotId: string) => {
    try { void chRef.current?.send({ type: "broadcast", event: "change", payload: { lot: lotId } }); } catch { /* the database announces it too */ }
  };
  return { watching, connected, announce };
}

/** A short two-note sound and, on phones that allow it, a buzz. Never throws. */
export function outbidSignal(): void {
  try { (navigator as any).vibrate?.([140, 70, 140]); } catch { /* no buzz on this device */ }
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const note = (freq: number, at: number) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = "sine"; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.22);
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.25);
    };
    note(880, 0); note(660, 0.26);
    window.setTimeout(() => { try { void ctx.close(); } catch { /* closed */ } }, 900);
  } catch { /* sound is a courtesy; the banner is the alert */ }
}

// Lots this bidder was leading when their screen last looked, kept on the device so that an outbid that
// happened while they were away is still called out when they come back.
const LEAD_KEY = "myafriart_auction_lead_v1";
export function readLeads(): Record<string, boolean> {
  try { const v = JSON.parse(localStorage.getItem(LEAD_KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}
export function writeLeads(v: Record<string, boolean>): void {
  try { localStorage.setItem(LEAD_KEY, JSON.stringify(v)); } catch { /* this visit only */ }
}

/** This bidder's own standing maximums, by lot. Private: the database shows a bidder only their own. */
export async function myMaxBids(): Promise<Record<string, number>> {
  try {
    const { data, error } = await (supabase as any).from("auction_max_bids").select("lot_id, max_amount").eq("is_on", true);
    if (error || !Array.isArray(data)) return {};
    return Object.fromEntries(data.map((r: { lot_id: string; max_amount: number }) => [r.lot_id, Number(r.max_amount)]));
  } catch { return {}; }
}

export async function saleName(): Promise<string> {
  try {
    const { data, error } = await (supabase as any).rpc("auction_sale_name");
    return !error && typeof data === "string" && data.trim() ? data : "Friday Evening Sale";
  } catch { return "Friday Evening Sale"; }
}

export async function setSaleName(name: string): Promise<{ ok: boolean; name?: string; message?: string }> {
  try {
    const { data, error } = await (supabase as any).rpc("auction_sale_name_set", { p_name: name });
    if (error) return { ok: false, message: error.message };
    return { ok: true, name: String(data ?? name) };
  } catch (e) { return { ok: false, message: e instanceof Error ? e.message : "That did not save." }; }
}

/** The database states amounts as plain numbers; show them as money. */
export function niceBidError(message: string, money: (n: number) => string): string {
  const m = String(message || "").replace(/\b(\d{4,})\b/g, (n) => money(Number(n)));
  if (/sign in required/i.test(m)) return "Sign in to bid.";
  if (/Already highest bidder/i.test(m)) return "You are already the highest bidder.";
  if (/Bid below minimum/i.test(m)) return m.replace(/Bid below minimum/i, "Someone has just bid. The next bid must be at least");
  return m;
}
