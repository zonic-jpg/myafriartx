import { supabase } from "@/integrations/supabase/client";

// "Save for later": a visitor parks a work with one tap, carries on browsing, and returns to decide.
// The list lives on this device (no sign-in needed). The server only keeps counts for the artist.
export type LaterItem = { id: string; code: string; title: string; artist?: string | null; image?: string | null; savedAt: string; remindAt?: string | null };

const KEY = "myafriart_later_v1";
const DEVICE = "myafriart_device_v1";
export const LATER_EVENT = "myafriart:later";

function read(): LaterItem[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => x && x.id && x.code) : [];
  } catch { return []; }
}
function write(list: LaterItem[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 200))); } catch { /* private browsing: lasts for this visit */ }
  try { window.dispatchEvent(new CustomEvent(LATER_EVENT)); } catch { /* no window */ }
}
function device(): string {
  try {
    let d = localStorage.getItem(DEVICE);
    if (!d || !/^[A-Za-z0-9_-]{16,64}$/.test(d)) {
      d = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "");
      localStorage.setItem(DEVICE, d);
    }
    return d;
  } catch { return ""; }
}
function tell(fn: string, args: Record<string, unknown>) {
  const d = device();
  if (!d) return;
  try { void (supabase as any).rpc(fn, { p_device: d, ...args }).then(() => {}, () => {}); } catch { /* counts only; the list still works */ }
}

export function laterList(): LaterItem[] { return read(); }
export function isSavedForLater(id: string): boolean { return read().some((x) => x.id === id); }

/** Save or remove. Returns true when the work is now on the list. */
export function toggleLater(item: Omit<LaterItem, "savedAt">): boolean {
  const list = read();
  const has = list.some((x) => x.id === item.id);
  if (has) { write(list.filter((x) => x.id !== item.id)); tell("later_save", { p_artwork: item.id, p_on: false }); return false; }
  write([{ ...item, savedAt: new Date().toISOString() }, ...list]);
  tell("later_save", { p_artwork: item.id, p_on: true });
  return true;
}
export function removeLater(id: string) { write(read().filter((x) => x.id !== id)); tell("later_save", { p_artwork: id, p_on: false }); }
export function remindLater(id: string, at: Date) {
  write(read().map((x) => (x.id === id ? { ...x, remindAt: at.toISOString() } : x)));
  tell("later_save", { p_artwork: id, p_on: true, p_remind: at.toISOString() });
}
export function openedLater(id: string) { tell("later_opened", { p_artwork: id }); }
export function dueCount(now: Date = new Date()): number { return read().filter((x) => x.remindAt && new Date(x.remindAt) <= now).length; }

export type LaterCounts = { linked: boolean; saved?: number; reminders?: number; came_back?: number; works?: { title: string; code: string; saved: number; came_back: number }[] };
export async function laterCounts(): Promise<LaterCounts> {
  try {
    const { data, error } = await (supabase as any).rpc("later_counts");
    if (error || !data) return { linked: false };
    return data as LaterCounts;
  } catch { return { linked: false }; }
}
