import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { initializePayment } from "@/lib/payments.functions";
import { money } from "@/lib/auction-engine";
import { DEPOSIT_WORDS, releaseDeposit, type Standing } from "@/lib/auction-standing";

/**
 * The bidder's limit. Shown only while the team has deposits switched on.
 * A refundable deposit sets how far a bidder's open bids may go; the database enforces it on every bid.
 */
const box = "mx-auto mb-4 max-w-5xl border border-border bg-card px-4 py-3 text-sm text-foreground";
const solid = "inline-flex min-h-11 items-center justify-center bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50";
const ghost = "inline-flex min-h-11 items-center justify-center border border-border px-4 text-sm font-medium hover:bg-muted disabled:opacity-50";

export function BidderLimit({ standing, onChanged }: { standing: Standing | null | undefined; onChanged: () => void }) {
  const payFn = useServerFn(initializePayment);
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!standing || !standing.deposits_on) return null;
  const threshold = standing.threshold_ngn || 0;
  const pct = standing.deposit_pct || 10;
  const n = Number(limit);
  const valid = Number.isInteger(n) && n >= Math.max(threshold, 1000) && n <= 10_000_000_000;
  const deposit = valid ? Math.max(Math.ceil((n * pct) / 100), 100) : 0;

  const pay = async () => {
    setMsg(null);
    if (!valid) return setMsg({ ok: false, text: `Enter a bidding limit of at least ${money(Math.max(threshold, 1000))}.` });
    setBusy(true);
    try {
      const r = await payFn({ data: { purpose: "auction_deposit", amountNgn: deposit, metadata: { limit_ngn: String(n) } } });
      if (r.authorizationUrl) window.location.href = r.authorizationUrl;
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error && /^[A-Z][^{}<>]{3,240}$/.test(e.message) ? e.message : "The deposit could not be started. Please try again." });
    } finally { setBusy(false); }
  };
  const release = async () => {
    setMsg(null); setBusy(true);
    const r = await releaseDeposit();
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.message });
    setMsg({ ok: true, text: "Your deposit is released. Our team will send it back to you." });
    onChanged();
  };

  const state = !standing.signed_in ? "signed-out" : standing.blocked ? "blocked" : "ready";
  return (
    <section className={box} data-bid-limit data-bl-state={state}>
      <p className="font-semibold">Bidding limit</p>
      <p className="mt-1 text-muted-foreground" data-bl-rule>
        Bids that take your open bids to {money(threshold)} or more need a refundable deposit of {pct}% of the limit you choose.
        If you win, the deposit counts towards what you pay. If you do not win, it is returned.
      </p>
      {state === "signed-out" && (
        <p className="mt-2"><Link to="/login" search={{ redirect: "/auction" }} className="underline">Sign in</Link> to set your limit.</p>
      )}
      {state === "blocked" && (
        <p className="mt-2 border border-destructive/40 bg-destructive/5 px-3 py-2" role="alert" data-bl-blocked>
          You cannot bid because an earlier winning bid was not paid. Please write to info@zonicme.com.ng.
        </p>
      )}
      {state === "ready" && (
        <>
          <p className="mt-2" data-bl-figures>
            Your limit: <b data-bl-limit-now>{money(standing.limit_ngn ?? 0)}</b> · Open bids: <b data-bl-open>{money(standing.open_bids_ngn ?? 0)}</b>
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" className={solid} data-bl-open-form onClick={() => { setOpen((v) => !v); setMsg(null); }}>
              {(standing.limit_ngn ?? 0) > 0 ? "Raise my limit" : "Set my bidding limit"}
            </button>
            {standing.can_release ? <button type="button" className={ghost} data-bl-release disabled={busy} onClick={release}>Release my deposit</button> : null}
          </div>
          {open && (
            <div className="mt-3 border border-border p-3" data-bl-form>
              <label className="block text-sm font-medium" htmlFor="bl-limit">The most you want your open bids to reach (₦)</label>
              <input id="bl-limit" className="mt-1 w-full max-w-xs border border-border bg-background px-3 py-2 text-sm" inputMode="numeric" maxLength={11}
                data-bl-limit value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, ""))} placeholder={String(Math.max(threshold, 1000))} />
              <p className="mt-2" data-bl-deposit>{valid ? <>Deposit to pay now: <b>{money(deposit)}</b></> : `At least ${money(Math.max(threshold, 1000))}.`}</p>
              <button type="button" className={`${solid} mt-3`} data-bl-pay disabled={busy || !valid} onClick={pay}>{busy ? "Opening payment…" : valid ? `Pay deposit of ${money(deposit)}` : "Pay deposit"}</button>
            </div>
          )}
          {(standing.deposits ?? []).length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-muted-foreground" data-bl-deposits>
              {(standing.deposits ?? []).slice(0, 6).map((d) => (
                <li key={d.id} data-bl-deposit-row={d.status}>
                  {money(d.amount_ngn)} · {DEPOSIT_WORDS[d.status] ?? d.status}
                  {d.status === "refund_due" && d.refund_ngn > 0 && d.refund_ngn < d.amount_ngn ? ` (${money(d.refund_ngn)} coming back)` : ""}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {msg ? <p className={`mt-3 ${msg.ok ? "" : "text-destructive"}`} role={msg.ok ? "status" : "alert"} data-bl-msg>{msg.text}</p> : null}
    </section>
  );
}
