import { supabase } from "@/integrations/supabase/client";

/** The free and paid plan, as the team set it in Admin. The page never decides a limit: the database enforces it. */
export type PlanSettings = { free_items: number; paid_items: number; full_report: "paid" | "free" };
export const PLAN_DEFAULT: PlanSettings = { free_items: 15, paid_items: 60, full_report: "paid" };

const clean = (d: unknown): PlanSettings => {
  const o = (d ?? {}) as Record<string, unknown>;
  const n = (v: unknown, f: number) => (typeof v === "number" && v >= 1 ? Math.floor(v) : f);
  return { free_items: n(o.free_items, PLAN_DEFAULT.free_items), paid_items: n(o.paid_items, PLAN_DEFAULT.paid_items), full_report: o.full_report === "free" ? "free" : "paid" };
};

export async function fetchPlan(): Promise<PlanSettings> {
  try {
    const { data, error } = await (supabase as unknown as { rpc: (f: string, a?: unknown) => Promise<{ data: unknown; error: unknown }> }).rpc("plan_settings_get");
    if (error) return PLAN_DEFAULT;
    return clean(data);
  } catch { return PLAN_DEFAULT; }
}

export async function savePlan(p: PlanSettings): Promise<{ ok: true; plan: PlanSettings } | { ok: false; message: string }> {
  try {
    const { data, error } = await (supabase as unknown as { rpc: (f: string, a?: unknown) => Promise<{ data: unknown; error: { message?: string } | null }> })
      .rpc("plan_settings_set", { p_free: p.free_items, p_paid: p.paid_items, p_full_report: p.full_report });
    if (error) {
      const m = String(error.message || "");
      return { ok: false, message: /^[A-Z][^{}<>]{3,180}$/.test(m) ? m : "That did not save. Please try again." };
    }
    return { ok: true, plan: clean(data) };
  } catch { return { ok: false, message: "That did not save. Please try again." }; }
}
