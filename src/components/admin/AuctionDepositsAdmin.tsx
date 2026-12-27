import { useCallback, useEffect, useState } from "react";
import { money } from "@/lib/auction-engine";
import { fetchAuctionAdmin, markDeposit, saveAuctionSettings, setBidderBlock, type AuctionAdmin } from "@/lib/auction-standing";
import { saleName, setSaleName } from "@/lib/auction-live";

/**
 * Admin > Auctions: cash-backed bidding. Switch deposits on or off, set where they start and how large they are,
 * see every deposit, and decide what happens when a winner does not pay.
 */
const input = "mt-1 w-full border border-border bg-background px-3 py-2 text-sm";
const label = "block text-sm font-medium";
const btn = "inline-flex min-h-9 items-center justify-center border border-border px-3 text-xs font-medium hover:bg-muted disabled:opacity-50";
const WORDS: Record<string, string> = {
  held: "Held", refund_due: "To refund", refunded: "Refunded", applied: "Counted towards a lot", review: "Winner did not pay: decide", forfeited: "Kept",
};
const day = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); };

export function AuctionDepositsAdmin() {
  const [data, setData] = useState<AuctionAdmin | null | undefined>(undefined);
  const [f, setF] = useState({ on: false, threshold: "500000", pct: "10" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async (keepForm = false) => {
    const d = await fetchAuctionAdmin();
    setData(d);
    if (d && !keepForm) setF({ on: !!d.settings.deposits_on, threshold: String(d.settings.threshold_ngn), pct: String(d.settings.deposit_pct) });
  }, []);
  useEffect(() => { void load(); }, [load]);

  const threshold = Number(f.threshold), pct = Number(f.pct);
  const changed = !!data && (f.on !== !!data.settings.deposits_on || threshold !== data.settings.threshold_ngn || pct !== data.settings.deposit_pct);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!Number.isInteger(threshold) || threshold < 0) return setMsg({ ok: false, text: "Enter the amount in naira from which a deposit is needed." });
    if (!Number.isInteger(pct) || pct < 1 || pct > 100) return setMsg({ ok: false, text: "The deposit must be a whole number from 1 to 100 percent." });
    setBusy(true);
    const r = await saveAuctionSettings(f.on, threshold, pct);
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.message });
    setMsg({ ok: true, text: f.on ? "Saved. Deposits are on from now." : "Saved. Deposits are off." });
    await load();
  };
  const act = async (fn: () => Promise<{ ok: true } | { ok: false; message: string }>, done: string) => {
    setMsg(null); setBusy(true);
    const r = await fn();
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.message });
    if (r.ok) await load(true);
  };

  if (data === undefined) return <p className="mt-6 text-sm text-muted-foreground">Loading deposits…</p>;
  if (data === null) return <p className="mt-6 text-sm text-destructive" data-auction-deposits="failed">The deposit settings could not be loaded. Please refresh.</p>;

  return (
    <>
    <SaleNameAdmin />
    <section className="mt-8 border border-border bg-card p-4 sm:p-5" data-auction-deposits>
      <h2 className="font-display text-xl">Cash-backed bidding</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
        With deposits on, a bidder pays a refundable deposit that sets a bidding limit. Bids past the starting amount must sit inside that limit.
        A winner&apos;s deposit counts towards the payment. A winner who does not pay is blocked from bidding.
      </p>
      <form onSubmit={save} noValidate className="mt-4 grid gap-4 sm:grid-cols-3" data-ad-form>
        <div>
          <span className={label}>Deposits</span>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4" data-ad-on checked={f.on} onChange={(e) => setF({ ...f, on: e.target.checked })} />
            Bidders need a deposit
          </label>
        </div>
        <div>
          <label className={label} htmlFor="ad-threshold">Needed from (₦)</label>
          <input id="ad-threshold" className={input} inputMode="numeric" maxLength={11} data-ad-threshold value={f.threshold} onChange={(e) => setF({ ...f, threshold: e.target.value.replace(/\D/g, "") })} />
          <p className="mt-1 text-xs text-muted-foreground">Open bids below this need no deposit.</p>
        </div>
        <div>
          <label className={label} htmlFor="ad-pct">Deposit (% of the limit)</label>
          <input id="ad-pct" className={input} inputMode="numeric" maxLength={3} data-ad-pct value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value.replace(/\D/g, "") })} />
          <p className="mt-1 text-xs text-muted-foreground">10 means ₦100,000 backs bids up to ₦1,000,000.</p>
        </div>
        <div className="sm:col-span-3">
          <button type="submit" className="inline-flex min-h-11 items-center justify-center bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50" disabled={busy || !changed} data-ad-save>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
      {msg ? <p className={`mt-3 text-sm ${msg.ok ? "" : "text-destructive"}`} role={msg.ok ? "status" : "alert"} data-ad-msg>{msg.text}</p> : null}

      <h3 className="mt-6 text-sm font-semibold">Deposits ({data.deposits.length})</h3>
      <p className="mt-1 text-xs text-muted-foreground">A refund is sent by the team through the payment provider. Mark it here once it has been sent.</p>
      {data.deposits.length === 0 ? <p className="mt-2 text-sm text-muted-foreground" data-ad-none>No deposits yet.</p> : (
        <ul className="mt-2 divide-y divide-border border border-border" data-ad-list>
          {data.deposits.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm" data-ad-row={d.status}>
              <span className="min-w-0 break-words">
                <b>{money(d.amount_ngn)}</b> · limit {money(d.limit_ngn)} · {d.email ?? "bidder"} · {day(d.at)}
                <span className="block text-xs text-muted-foreground">
                  {WORDS[d.status] ?? d.status}
                  {d.applied_ngn > 0 ? ` · ${money(d.applied_ngn)} counted` : ""}
                  {d.status === "refund_due" ? ` · ${money(d.refund_ngn)} to send back` : ""}
                  {d.note ? ` · ${d.note}` : ""}
                </span>
              </span>
              <span className="flex flex-wrap gap-2">
                {d.status === "refund_due" && <button type="button" className={btn} data-ad-refunded disabled={busy} onClick={() => act(() => markDeposit(d.id, "refunded"), "Marked as refunded.")}>Mark refunded</button>}
                {d.status === "review" && <button type="button" className={btn} data-ad-return disabled={busy} onClick={() => act(() => markDeposit(d.id, "refund_due"), "Set to refund.")}>Return it</button>}
                {d.status === "review" && <button type="button" className={btn} data-ad-keep disabled={busy} onClick={() => act(() => markDeposit(d.id, "forfeited"), "Deposit kept.")}>Keep it</button>}
                {d.status === "held" && <button type="button" className={btn} data-ad-release disabled={busy} onClick={() => act(() => markDeposit(d.id, "refund_due"), "Set to refund.")}>Release</button>}
              </span>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-6 text-sm font-semibold">Blocked bidders ({data.blocks.length})</h3>
      {data.blocks.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No one is blocked.</p> : (
        <ul className="mt-2 divide-y divide-border border border-border" data-ad-blocks>
          {data.blocks.map((b) => (
            <li key={b.user_id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm" data-ad-block>
              <span className="min-w-0 break-words">{b.email ?? "bidder"}<span className="block text-xs text-muted-foreground">{b.reason ?? ""} · {day(b.at)}</span></span>
              <button type="button" className={btn} data-ad-unblock disabled={busy} onClick={() => act(() => setBidderBlock(b.user_id, false), "Block cleared.")}>Clear block</button>
            </li>
          ))}
        </ul>
      )}
    </section>
    </>
  );
}

/** The name shown at the top of the auction room. The team sets it for each sale. */
function SaleNameAdmin() {
  const [name, setName] = useState("");
  const [saved, setSaved] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { let off = false; saleName().then((n) => { if (!off) { setName(n); setSaved(n); } }); return () => { off = true; }; }, []);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 3) { setMsg("Give the sale a name of at least 3 letters."); return; }
    setBusy(true); setMsg(null);
    const r = await setSaleName(name);
    setBusy(false);
    if (!r.ok) { setMsg(r.message ?? "That did not save."); return; }
    setSaved(r.name ?? name); setName(r.name ?? name); setMsg("Saved. The auction room now shows this name.");
  };
  return (
    <section className="mt-8 border border-border bg-card p-4 sm:p-5" data-auction-sale>
      <h2 className="font-display text-xl">Name of the sale</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Shown as the heading of the auction room, for example &ldquo;New Year Evening Sale&rdquo;.</p>
      <form onSubmit={save} noValidate className="mt-3 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor="sale-name" className={label}>Sale name</label>
          <input id="sale-name" data-sale-name maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={input} />
        </div>
        <button type="submit" data-sale-save disabled={busy || name.trim() === saved.trim()} className={btn + " min-h-10"}>{busy ? "Saving…" : "Save name"}</button>
      </form>
      {msg && <p role="status" data-sale-msg className="mt-2 text-sm">{msg}</p>}
    </section>
  );
}
