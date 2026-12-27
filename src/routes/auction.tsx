import { EnlargeableImage } from "@/components/EnlargeableImage";
import { bidderKey } from "@/lib/bidder-key";
import { ServiceGate } from "@/components/ServiceGate";
import { SiteNav } from "@/components/SiteNav";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  listAuctionLots,
  listLotBids,
  placeAuctionBid,
  getAuctionWinCheckout,
  setAuctionMaxBid,
  clearAuctionMaxBid,
} from "@/lib/auction.functions";
import { useAuctionRoom, outbidSignal, readLeads, writeLeads, myMaxBids, saleName, niceBidError } from "@/lib/auction-live";
import { initializePayment } from "@/lib/payments.functions";
import { BidderLimit } from "@/components/BidderLimit";
import { AuctionGuide } from "@/components/AuctionGuide";
import { dueAfterDeposit, fetchStanding, settleFromDeposit, type Standing } from "@/lib/auction-standing";
import { localImageForKey } from "@/lib/local-image-assets";
import {
  type Lot,
  type Bid,
  money,
  minNextBid,
  increment,
  reserveMet,
  buyersPremium,
  countdown,
  BUYERS_PREMIUM,
} from "@/lib/auction-engine";

export const Route = createFileRoute("/auction")({
  component: AuctionFloor,
  head: () => ({
    meta: [{ title: "Live Auction — MyAfriArt" }],
  }),
});

type LotRow = Lot & { reserveMet?: boolean; paid?: boolean; paymentDueAt?: number | null };

/** A lot this member won and has not paid for yet. */
// myKey: this bidder's own stand-in key for the lot (bidders are never shown by name or account).
const owesPayment = (l: LotRow, myKey: string | null | undefined) =>
  !!myKey && l.status === "sold" && l.leadingBidderId === myKey && !l.paid;

function AuctionFloor() {
  const fetchLots = useServerFn(listAuctionLots);
  const [lineUp, setLineUp] = useState(false);
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["auction-lots"],
    queryFn: () => fetchLots(),
    // With the live line up this is only a safety net. Without it, re-read every five seconds.
    refetchInterval: lineUp ? 15_000 : 5_000,
  });

  const [openId, setOpenId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const qc = useQueryClient();
  // Live room: the moment any bid lands, every open screen re-reads the lots and the bid history.
  const { watching, connected, announce } = useAuctionRoom(() => {
    void refetch();
    void qc.invalidateQueries({ queryKey: ["auction-bids"] });
  });
  useEffect(() => setLineUp(connected), [connected]);
  const { data: sale } = useQuery({ queryKey: ["auction-sale-name"], queryFn: () => saleName(), staleTime: 60_000 });
  // This bidder's own standing maximums (private to them).
  const { data: myMax, refetch: refetchMax } = useQuery({
    queryKey: ["auction-my-max", userId],
    queryFn: () => (userId ? myMaxBids() : Promise.resolve({} as Record<string, number>)),
    refetchInterval: 60_000,
  });
  // The bidder's limit and deposits. Only shown, and only enforced, while the team has deposits switched on.
  const { data: standing, refetch: refetchStanding } = useQuery({
    queryKey: ["auction-standing", userId],
    queryFn: () => fetchStanding(),
    refetchInterval: 30_000,
  });
  const [displayName, setDisplayName] = useState("You");

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange(async (_e, s) => {
      setUserId(s?.user?.id ?? null);
      if (s?.user?.id) {
        const { data: prof } = await supabase
          .from("profiles")
          .select("display_name")
          .eq("id", s.user.id)
          .maybeSingle();
        setDisplayName(prof?.display_name ?? "You");
      }
    });
    supabase.auth.getSession().then(async ({ data: sess }) => {
      setUserId(sess.session?.user?.id ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const lots: LotRow[] = data?.lots ?? [];
  const open = lots.find((l) => l.id === openId) ?? null;
  const [myKeys, setMyKeys] = useState<Record<string, string>>({});
  const lotIds = lots.map((l) => l.id).join(",");
  useEffect(() => {
    let live = true;
    if (!userId || !lotIds) { setMyKeys({}); return; }
    const ids = lotIds.split(",");
    Promise.all(ids.map((id) => bidderKey(id, userId))).then((keys) => { if (live) setMyKeys(Object.fromEntries(ids.map((id, n) => [id, keys[n]]))); }).catch(() => { if (live) setMyKeys({}); });
    return () => { live = false; };
  }, [userId, lotIds]);
  const toPay = lots.filter((l) => owesPayment(l, myKeys[l.id]));

  // Outbid alert. The screen remembers which lots this bidder was leading; when one of them is taken by
  // someone else while it is still open, it says so at once, with a sound and one tap to bid again.
  const [outbid, setOutbid] = useState<{ lotId: string; code: string; title: string; current: number; next: number } | null>(null);
  const leadSig = lots.map((l) => `${l.id}:${l.leadingBidderId ?? ""}:${l.currentBid}:${l.status}`).join("|");
  const keySig = Object.values(myKeys).join(",");
  useEffect(() => {
    if (!userId || !keySig) return;
    const was = readLeads();
    const now: Record<string, boolean> = {};
    let hit: typeof outbid = null;
    for (const l of lots) {
      const k = myKeys[l.id];
      if (!k) continue;
      const leadingNow = l.leadingBidderId === k;
      const stillOpen = l.status === "live" && Date.now() < l.endsAt;
      if (was[l.id] && !leadingNow && stillOpen) hit = { lotId: l.id, code: l.code, title: l.title, current: l.currentBid, next: minNextBid(l) };
      if (leadingNow && stillOpen) now[l.id] = true;
    }
    writeLeads(now);
    if (hit) { setOutbid(hit); outbidSignal(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadSig, keySig, userId]);
  // Clear the alert once the bidder is back in front on that lot, or the lot has closed.
  useEffect(() => {
    if (!outbid) return;
    const l = lots.find((x) => x.id === outbid.lotId);
    if (!l || l.status !== "live" || Date.now() >= l.endsAt || l.leadingBidderId === myKeys[l.id]) setOutbid(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadSig, keySig]);
  useEffect(() => {
    if (!outbid || typeof document === "undefined") return;
    const before = document.title;
    document.title = `Outbid · ${before.replace(/^Outbid · /, "")}`;
    return () => { document.title = before.replace(/^Outbid · /, ""); };
  }, [outbid?.lotId]);

  return (
    <div className="auc">
      <SiteNav tone="plain" />
      <ServiceGate service="auctions">
      <header className="auc-top">
        <div className="auc-kicker">{lots.some((l) => l.status === "live") ? "Live auction" : "Auction results"}</div>
        <h1 data-auction-sale-name>{sale ?? "Friday Evening Sale"}</h1>
        <p data-auction-intro>
          Bid on original African art. Every lot has a clock, and the highest bid when the clock stops wins.
          You always see the full amount you would pay before you bid.
        </p>
        {watching > 1 && (
          <p className="mt-2 text-sm font-medium" data-auction-watching>
            <span aria-hidden className="mr-1.5 inline-block h-2 w-2 bg-emerald-600 align-middle" />
            {watching} people are in the room now
          </p>
        )}
        {!isLoading && lots.length > 0 && !lots.some((l) => l.status === "live") && (
          <p className="mt-2 text-sm font-medium">
            No lots are open for bidding right now. Results of the last sale are shown below; new lots appear here
            as soon as they open.
          </p>
        )}
        {!userId && (
          <p className="mt-2 text-sm">
            <Link to="/login" className="underline">
              Sign in
            </Link>{" "}
            to place bids.
          </p>
        )}
      </header>

      <AuctionGuide signedIn={!!userId} hasWon={toPay.length > 0} />
      {outbid && (
        <div role="alert" data-outbid={outbid.lotId} className="sticky top-0 z-30 mx-auto mb-4 flex max-w-5xl flex-wrap items-center justify-between gap-3 border border-red-700 bg-red-50 px-4 py-3 text-sm text-red-950 shadow-md">
          <span>
            <b>You have been outbid</b> on {outbid.code}, &ldquo;{outbid.title}&rdquo;. Current bid {money(outbid.current)}.
            {myMax?.[outbid.lotId] && myMax[outbid.lotId] < outbid.next ? ` Your maximum of ${money(myMax[outbid.lotId])} was passed.` : ""}
          </span>
          <span className="flex flex-wrap gap-2">
            <button type="button" data-outbid-bid className="min-h-10 bg-red-700 px-4 font-semibold text-white" onClick={() => { setOpenId(outbid.lotId); setOutbid(null); }}>
              Bid {money(outbid.next)}
            </button>
            <button type="button" data-outbid-close className="min-h-10 border border-red-700 px-3 font-medium" onClick={() => setOutbid(null)}>
              Not now
            </button>
          </span>
        </div>
      )}
      {isLoading ? (
        <p className="p-8 text-center text-muted-foreground">Loading lots…</p>
      ) : !open ? (
        <>
        <BidderLimit standing={standing} onChanged={() => refetchStanding()} />
        {toPay.map((l) => (
          <div
            key={`won-${l.id}`}
            data-auction-won={l.id}
            className="mx-auto mb-4 flex max-w-5xl flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-600/40 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"
          >
            <span>
              <b>You won &ldquo;{l.title}&rdquo;</b> at {money(l.currentBid)}.{" "}
              {l.paymentDueAt ? `Pay by ${payBy(l.paymentDueAt)} to keep it.` : "Pay now to keep it."}
            </span>
            <button
              type="button"
              className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white"
              onClick={() => setOpenId(l.id)}
            >
              Pay for painting
            </button>
          </div>
        ))}
        <div className="auc-grid">
          {lots.map((l) => (
            <button className={`lot ${l.status}`} key={l.id} onClick={() => setOpenId(l.id)}>
              <div className="lot-img">
                <img
                  src={l.image || localImageForKey(l.id || l.title)}
                  alt=""
                  onError={(e) => {
                    const fallback = localImageForKey(l.id || l.title);
                    if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
                  }}
                  className="h-full w-full object-cover"
                />
                <span className="lot-code">{l.code}</span>
                <span className={`lot-status s-${l.status}`}>
                  {l.status === "live"
                    ? "● Live"
                    : l.status === "passed"
                      ? "No sale"
                      : owesPayment(l, myKeys[l.id])
                        ? "You won · pay now"
                        : statusWord(l.status)}
                </span>
              </div>
              <div className="lot-body">
                <div className="lot-artist">{l.artist}</div>
                <div className="lot-title">{l.title}</div>
                <div className="lot-est">
                  Expected price {money(l.estimateLow)} – {money(l.estimateHigh)}
                </div>
                {l.status === "live" && myKeys[l.id] && l.leadingBidderId === myKeys[l.id] && (
                  <div className="mt-1 text-xs font-semibold text-emerald-700" data-lot-leading={l.id}>✓ You are leading{myMax?.[l.id] ? ` · maximum ${money(myMax[l.id])}` : ""}</div>
                )}
                <div className="lot-bid-row">
                  <div>
                    <small>{l.bidCount ? "Current bid" : "Starting bid"}</small>
                    <b>{money(l.bidCount ? l.currentBid : l.startingBid)}</b>
                  </div>
                  <div className="lot-time">
                    {l.status === "live" ? countdown(l.endsAt) : statusWord(l.status)}
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
        </>
      ) : (
        <LotDetail
          lot={open}
          userId={userId}
          displayName={displayName}
          onBack={() => setOpenId(null)}
          onRefresh={() => { refetch(); refetchStanding(); }}
          standing={standing ?? null}
          onStanding={() => refetchStanding()}
          myMax={myMax?.[open.id] ?? null}
          onMax={() => { void refetchMax(); }}
          announce={announce}
          lineUp={lineUp}
        />
      )}
      </ServiceGate>
    </div>
  );
}

/** Plain words for where a lot stands. */
const statusWord = (s: string) =>
  s === "sold" ? "Sold" : s === "passed" ? "No sale" : s === "upcoming" ? "Opens soon" : s === "live" ? "Live" : s;

const payBy = (ms: number) =>
  new Date(ms).toLocaleString("en-NG", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function LotDetail({
  lot,
  userId,
  displayName,
  onBack,
  onRefresh,
  standing,
  onStanding,
  myMax,
  onMax,
  announce,
  lineUp,
}: {
  lot: LotRow;
  userId: string | null;
  displayName: string;
  onBack: () => void;
  onRefresh: () => void;
  standing: Standing | null;
  onStanding: () => void;
  /** This bidder's standing maximum on this lot, if they left one. */
  myMax: number | null;
  onMax: () => void;
  announce: (lotId: string) => void;
  /** Whether the live line is up; without it the bid history re-reads more often. */
  lineUp: boolean;
}) {
  const qc = useQueryClient();
  const fetchBids = useServerFn(listLotBids);
  const bidFn = useServerFn(placeAuctionBid);
  const winCheckout = useServerFn(getAuctionWinCheckout);
  const payFn = useServerFn(initializePayment);
  const setMaxFn = useServerFn(setAuctionMaxBid);
  const clearMaxFn = useServerFn(clearAuctionMaxBid);
  const [maxOpen, setMaxOpen] = useState(false);
  const [maxValue, setMaxValue] = useState("");
  const [maxMsg, setMaxMsg] = useState<string | null>(null);
  const [maxBusy, setMaxBusy] = useState(false);

  const { data: bidData } = useQuery({
    queryKey: ["auction-bids", lot.id],
    queryFn: () => fetchBids({ data: { lotId: lot.id } }),
    refetchInterval: lineUp ? 10_000 : 5_000,
  });

  const min = minNextBid(lot);
  const [amount, setAmount] = useState(min);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => setAmount(minNextBid(lot)), [lot.currentBid, lot.bidCount, lot.id]);

  const [myKey, setMyKey] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!userId) { setMyKey(null); return; }
    bidderKey(lot.id, userId).then((k) => { if (live) setMyKey(k); }).catch(() => { if (live) setMyKey(null); });
    return () => { live = false; };
  }, [userId, lot.id]);
  const leading = !!myKey && lot.leadingBidderId === myKey;
  const met = reserveMet(lot);
  const closed = lot.status === "sold" || lot.status === "passed" || Date.now() >= lot.endsAt;
  // While bidding is open the bar shows what the bid about to be placed would cost in full; for the leader,
  // and once the lot has closed, it shows the cost at the bid that stands.
  const prem = buyersPremium(closed || leading ? lot.currentBid || lot.startingBid : amount);
  const bids: Bid[] = bidData ?? [];
  // The clock has run out but the result is not in yet: fetch it straight away (and again every few
  // seconds) so the winner sees "Pay for painting" at once instead of after a manual refresh.
  const settling = lot.status === "live" && Date.now() >= lot.endsAt;
  useEffect(() => {
    if (!settling) return;
    onRefresh();
    const t = setInterval(() => onRefresh(), 3000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settling, lot.id]);
  const won = lot.status === "sold" && !!leading;
  // What the winner still has to pay once the deposit they hold is counted.
  const owed = dueAfterDeposit(prem.total, standing?.deposits_on || (standing?.held_ngn ?? 0) > 0 ? standing?.held_ngn : 0);

  const submit = async () => {
    if (!userId) {
      setMsg("Sign in to bid.");
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await bidFn({ data: { lotId: lot.id, amount } });
      const ahead = !!myKey && res.lot.leadingBidderId === myKey;
      setMsg(
        !ahead
          ? `Your bid was placed, but another bidder had left a higher maximum. The bid now stands at ${money(res.lot.currentBid)}.`
          : res.extended
            ? "Bid placed. It came in the last two minutes, so two minutes were added to the clock."
            : "Bid placed. You are the highest bidder.",
      );
      announce(lot.id);
      onRefresh();
      onStanding();
      qc.invalidateQueries({ queryKey: ["auction-bids", lot.id] });
    } catch (e) {
      setMsg(niceBidError(e instanceof Error ? e.message : "Bid failed", money));
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  // Leave a maximum: the system bids for this member, one step at a time, only as far as needed.
  const saveMax = async () => {
    if (!userId) { setMaxMsg("Sign in to leave a maximum."); return; }
    const v = Math.round(Number(String(maxValue).replace(/[^0-9.]/g, "")));
    const floor = leading ? lot.currentBid + 1 : min;
    if (!Number.isFinite(v) || v < floor) { setMaxMsg(`Your maximum must be at least ${money(leading ? min : floor)}.`); return; }
    setMaxBusy(true); setMaxMsg(null);
    try {
      const r = await setMaxFn({ data: { lotId: lot.id, maxAmount: v } });
      setMaxOpen(false);
      setMaxMsg(r.leading
        ? `Maximum set at ${money(r.max)}. You are leading at ${money(r.currentBid)}.`
        : `Maximum set at ${money(r.max)}, but another bidder's maximum is higher. The bid now stands at ${money(r.currentBid)}.`);
      announce(lot.id); onMax(); onRefresh(); onStanding();
      qc.invalidateQueries({ queryKey: ["auction-bids", lot.id] });
    } catch (e) {
      setMaxMsg(niceBidError(e instanceof Error ? e.message : "That did not save.", money));
      onRefresh();
    } finally { setMaxBusy(false); }
  };
  const removeMax = async () => {
    setMaxBusy(true); setMaxMsg(null);
    try { await clearMaxFn({ data: { lotId: lot.id } }); setMaxMsg("Maximum removed. Your bids so far stand."); onMax(); }
    catch (e) { setMaxMsg(e instanceof Error ? e.message : "That did not save."); }
    finally { setMaxBusy(false); }
  };

  const payHammer = async () => {
    if (!userId) return;
    setBusy(true);
    try {
      const win = await winCheckout({ data: { lotId: lot.id } });
      // A deposit that covers the whole amount settles the lot with no second payment.
      if (win.due === 0) {
        const r = await settleFromDeposit(lot.id);
        if (!r.ok) throw new Error(r.message);
        setMsg("Paid from your deposit. This painting is yours.");
        onRefresh();
        return;
      }
      const pay = await payFn({
        data: {
          purpose: "auction_settlement",
          amountNgn: win.due,
          metadata: { lot_id: lot.id, title: win.title },
        },
      });
      if (pay.authorizationUrl) window.location.href = pay.authorizationUrl;
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Checkout failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lotdetail">
      <button className="auc-back" onClick={onBack}>
        ‹ All lots
      </button>
      <div className="ld-grid">
        <div className="ld-img">
          <EnlargeableImage
            src={lot.image || localImageForKey(lot.id || lot.title)}
            alt={lot.title}
            onError={(e) => {
              const fallback = localImageForKey(lot.id || lot.title);
              if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
            }}
            className="h-full w-full object-cover"
          />
          <span className="lot-code">{lot.code}</span>
        </div>
        <div className="ld-info">
          <div className="ld-artist">{lot.artist}</div>
          <h2>{lot.title}</h2>
          <div className="ld-medium">{lot.medium}</div>
          <p className="ld-desc">{lot.description}</p>

          <div className="ld-panel">
            <div className="ld-row">
              <span>{lot.bidCount ? "Current bid" : "Starting bid"}</span>
              <b>{money(lot.bidCount ? lot.currentBid : lot.startingBid)}</b>
            </div>
            <div className="ld-row sub">
              <span className={`reserve ${met ? "met" : ""}`}>
                {met ? "Seller's minimum price reached" : "Below the seller's minimum price"}
              </span>
              <b className={closed ? "" : "live-time"}>
                {closed ? "Closed" : countdown(lot.endsAt)}
              </b>
            </div>

            {!closed && lot.status === "live" && (
              <>
                {leading && <div className="ld-leading">✓ You are the highest bidder</div>}
                <div className="ld-bidbox">
                  <div className="ld-steppers">
                    <button
                      type="button"
                      onClick={() =>
                        setAmount((a) =>
                          Math.max(min, a - increment(lot.currentBid || lot.startingBid)),
                        )
                      }
                    >
                      −
                    </button>
                    <div className="ld-amt">{money(amount)}</div>
                    <button
                      type="button"
                      onClick={() =>
                        setAmount((a) => a + increment(lot.currentBid || lot.startingBid))
                      }
                    >
                      +
                    </button>
                  </div>
                  <button className="ld-place" disabled={leading || busy} onClick={submit}>
                    Place bid
                  </button>
                </div>
                <div className="mt-3 border border-border p-3 text-sm" data-max-bid data-max-state={myMax ? (leading ? "leading" : myMax >= min ? "set" : "passed") : "none"}>
                  {myMax ? (
                    <p data-max-now>
                      Your maximum: <b>{money(myMax)}</b>.{" "}
                      {leading ? "We bid for you, one step at a time, up to this." : myMax < min ? "The bidding has passed it." : "We will bid for you up to this."}
                    </p>
                  ) : (
                    <p>
                      <b>Cannot stay to the end?</b> Leave a maximum. We bid for you, only as much as needed, and never above it.
                    </p>
                  )}
                  {!maxOpen ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" data-max-open disabled={maxBusy}
                        onClick={() => { setMaxOpen(true); setMaxMsg(null); setMaxValue(String(Math.max(myMax ?? 0, min + increment(lot.currentBid || lot.startingBid)))); }}
                        className="inline-flex min-h-10 items-center border border-purple-700 bg-purple-50 px-3 text-sm font-semibold text-purple-900 disabled:opacity-60">
                        {myMax ? "Change my maximum" : "Set a maximum bid"}
                      </button>
                      {myMax ? (
                        <button type="button" data-max-clear disabled={maxBusy} onClick={removeMax} className="inline-flex min-h-10 items-center border border-red-700 bg-red-50 px-3 text-sm font-semibold text-red-800 disabled:opacity-60">
                          Remove
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="mt-2" data-max-form>
                      <label htmlFor={`max-${lot.id}`} className="block text-xs font-medium">Your maximum, in naira</label>
                      <input id={`max-${lot.id}`} data-max-input type="number" inputMode="numeric" min={min} step={increment(lot.currentBid || lot.startingBid)} value={maxValue}
                        onChange={(e) => setMaxValue(e.target.value)} className="mt-1 h-11 w-full border border-border bg-background px-3 text-base" />
                      <p className="mt-1 text-xs text-muted-foreground" data-max-total>
                        At this maximum the most you would pay is {money(buyersPremium(Math.round(Number(maxValue) || 0)).total)}, including the {Math.round(BUYERS_PREMIUM * 100)}% auction fee.
                        Nobody else sees your maximum, not other bidders and not our team.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" data-max-set disabled={maxBusy} onClick={saveMax} className="inline-flex min-h-10 items-center bg-purple-700 px-4 text-sm font-semibold text-white disabled:opacity-60">
                          {maxBusy ? "Saving…" : "Set maximum"}
                        </button>
                        <button type="button" data-max-cancel disabled={maxBusy} onClick={() => setMaxOpen(false)} className="inline-flex min-h-10 items-center border border-border px-3 text-sm">
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                  {maxMsg && <p role="status" data-max-msg className="mt-2 text-sm font-medium">{maxMsg}</p>}
                </div>
              </>
            )}

            {!closed && lot.status === "live" && (
              <div className="mt-4"><BidderLimit standing={standing} onChanged={onStanding} /></div>
            )}

            {settling && (
              <div className="ld-msg" data-auction-outcome="settling">
                Bidding has closed. Confirming the result…
              </div>
            )}

            {won && !lot.paid && (
              <div data-auction-outcome="won">
                <div className="ld-leading">✓ You won this lot</div>
                <button
                  className="ld-place mt-3"
                  type="button"
                  disabled={busy}
                  onClick={payHammer}
                  data-auction-pay
                >
                  {busy ? "Opening payment…" : owed.due === 0 ? "Settle from my deposit" : `Pay for painting (${money(owed.due)})`}
                </button>
                <p className="mt-2 text-xs opacity-80">
                  Winning bid {money(prem.hammer)} plus {Math.round(BUYERS_PREMIUM * 100)}% auction fee{" "}
                  {money(prem.premium)}.{" "}
                  {owed.deposit > 0 ? <span data-auction-deposit-used>Less your deposit of {money(owed.deposit)}. </span> : null}
                  {lot.paymentDueAt
                    ? `Please pay by ${payBy(lot.paymentDueAt)}. After that the work is no longer held for you.`
                    : ""}
                </p>
              </div>
            )}

            {won && lot.paid && (
              <div className="ld-leading" data-auction-outcome="paid">
                ✓ Paid. This painting is yours. We will contact you about delivery.
              </div>
            )}

            {lot.status === "sold" && !leading && (
              <div className="ld-msg" data-auction-outcome="sold-other">
                Sold{userId ? " to another bidder" : ""} at {money(lot.currentBid)}.
              </div>
            )}

            {lot.status === "passed" && (
              <div className="ld-msg" data-auction-outcome="no-sale">
                {leading
                  ? "Bidding ended below the seller's minimum price, so there was no sale. You have nothing to pay."
                  : "No sale. Bidding ended below the seller's minimum price."}
              </div>
            )}

            {msg && <div className="ld-msg">{msg}</div>}

            <div className="ld-premium">
              <div className="ld-row total">
                <span>{won ? "Total to pay" : closed ? "Total with the auction fee" : leading ? "You pay, if you win at this bid" : "You pay, if you win with this bid"}</span>
                <b>{money(prem.total)}</b>
              </div>
              <p className="mt-1 text-xs text-zinc-600" data-total-breakdown>
                Bid {money(prem.hammer)} + {Math.round(BUYERS_PREMIUM * 100)}% auction fee {money(prem.premium)}
              </p>
            </div>
          </div>

          {bids.length > 0 && (
            <div className="ld-history">
              <div className="ld-history-t">Bid history</div>
              {bids.map((b) => (
                <div className="ld-hist-row" key={b.id}>
                  <span data-bidder>{myKey && b.bidderId === myKey ? "You" : b.bidderName}</span>
                  <span>{money(b.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
