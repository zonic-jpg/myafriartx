import { useEffect, useState } from "react";
import { fetchPlan, savePlan, PLAN_DEFAULT, type PlanSettings } from "@/lib/plan-settings";

/**
 * Admin > Pricing: the free and paid plan in one place. Type a number or pick from the list, then save.
 * The database applies it at once: the artist's link, the works they can add and the report they see all follow it.
 */
const input = "mt-1 w-full border border-border bg-background px-3 py-2 text-sm";
const label = "block text-sm font-medium";

export function PlanSettingsAdmin() {
  const [live, setLive] = useState<PlanSettings | null>(null);
  const [f, setF] = useState({ free: String(PLAN_DEFAULT.free_items), paid: String(PLAN_DEFAULT.paid_items), report: PLAN_DEFAULT.full_report as "paid" | "free" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let on = true;
    fetchPlan().then((p) => { if (!on) return; setLive(p); setF({ free: String(p.free_items), paid: String(p.paid_items), report: p.full_report }); });
    return () => { on = false; };
  }, []);

  const free = Number(f.free), paid = Number(f.paid);
  const changed = !!live && (free !== live.free_items || paid !== live.paid_items || f.report !== live.full_report);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!Number.isInteger(free) || free < 1 || free > 200) return setMsg({ ok: false, text: "The free limit must be a whole number from 1 to 200." });
    if (!Number.isInteger(paid) || paid < free || paid > 500) return setMsg({ ok: false, text: "The paid limit must be at least the free limit, and no more than 500." });
    setBusy(true);
    const r = await savePlan({ free_items: free, paid_items: paid, full_report: f.report });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.message });
    setLive(r.plan);
    setF({ free: String(r.plan.free_items), paid: String(r.plan.paid_items), report: r.plan.full_report });
    setMsg({ ok: true, text: "Saved. It applies from now." });
  };

  return (
    <form onSubmit={save} noValidate className="mb-6 border border-border bg-card p-4 sm:p-5" data-plan-admin>
      <h2 className="font-display text-xl">Free and paid plan</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
        What every artist gets free, and what the paid plan adds. An artist is on the paid plan when the team switches on their full report under Artist reports.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div>
          <label className={label} htmlFor="plan-free">Works shown free</label>
          <input id="plan-free" className={input} inputMode="numeric" maxLength={3} data-plan-free value={f.free} onChange={(e) => setF({ ...f, free: e.target.value.replace(/\D/g, "") })} />
          <p className="mt-1 text-xs text-muted-foreground">Per artist, on the free plan.</p>
        </div>
        <div>
          <label className={label} htmlFor="plan-paid">Works on the paid plan</label>
          <input id="plan-paid" className={input} inputMode="numeric" maxLength={3} data-plan-paid value={f.paid} onChange={(e) => setF({ ...f, paid: e.target.value.replace(/\D/g, "") })} />
          <p className="mt-1 text-xs text-muted-foreground">Per artist, once on the paid plan.</p>
        </div>
        <div>
          <label className={label} htmlFor="plan-report">Full report with drill-down</label>
          <select id="plan-report" className={input} data-plan-report value={f.report} onChange={(e) => setF({ ...f, report: e.target.value === "free" ? "free" : "paid" })}>
            <option value="paid">Paid plan only</option>
            <option value="free">Free for everyone</option>
          </select>
          <p className="mt-1 text-xs text-muted-foreground">Everyone always gets the free view.</p>
        </div>
      </div>
      {msg ? <p className={`mt-3 text-sm ${msg.ok ? "" : "text-destructive"}`} role={msg.ok ? "status" : "alert"} data-plan-msg>{msg.text}</p> : null}
      <button type="submit" className="mt-4 inline-flex min-h-11 items-center justify-center bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50" disabled={busy || !changed} data-plan-save>
        {busy ? "Saving…" : "Save the plan"}
      </button>
      <p className="mt-3 text-xs text-muted-foreground">Prices of the paid services are in the table below.</p>
    </form>
  );
}
