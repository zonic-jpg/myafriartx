import { useEffect, useState } from "react";

// The auction explained in plain words, step by step, for whoever is reading: someone who wants to bid,
// someone just looking, someone who has won, or an artist. No auction-house terms without an explanation.
type Who = "bid" | "look" | "won" | "artist";
const TABS: { key: Who; label: string }[] = [
  { key: "bid", label: "I want to bid" },
  { key: "look", label: "I am just looking" },
  { key: "won", label: "I have won" },
  { key: "artist", label: "I am an artist" },
];

const STEPS: Record<Who, [string, string][]> = {
  bid: [
    ["Sign in", "Looking is open to everyone. To bid you need an account, so we know whose bid it is."],
    ["Open a lot", "A lot is one work for sale. You see its picture, the highest bid so far and the time left."],
    ["Choose your bid", "Use − and + to set the amount. Bids go up in fixed steps, so the amount is always a valid one."],
    ["Press Place bid", "You are now the highest bidder, until someone bids more. A bid is a promise to buy and cannot be taken back."],
    ["If someone bids more", "We tell you at once, with a sound and one button to bid again."],
    ["Cannot stay to the end?", "Leave a maximum. We bid for you, only as much as needed and never above it. Nobody else sees your maximum."],
    ["Late bids add time", "A bid in the last two minutes adds two minutes to the clock. Nobody loses to a last-second bid."],
    ["When the clock stops", "The highest bidder wins, as long as the bid reached the seller's minimum price."],
  ],
  look: [
    ["You can watch freely", "No account is needed to look around the room and follow the bidding."],
    ["What each lot shows", "The picture, the expected price, the highest bid so far and the time left."],
    ["What the labels mean", "Live: bidding is open. Sold: someone won it. No sale: bidding ended below the seller's minimum price."],
    ["Who is bidding", "Bidders appear as numbers such as Bidder 6FEA, never by name. The number is different on every lot."],
    ["Ready to join in?", "Sign in, open a lot and place a bid. You can read the steps under I want to bid."],
  ],
  won: [
    ["You will see it at once", "The lot says You won this lot, and the room shows a green notice with the amount."],
    ["What you pay", "Your winning bid plus the 20% auction fee. The full amount is on the Pay for painting button."],
    ["Pay within 3 days", "You have 72 hours from the end of the lot. The pay-by date and time are shown beside the button."],
    ["If you do not pay in time", "The work is released and is no longer held for you."],
    ["After you pay", "The lot shows as paid and the work is yours. We contact you about delivery."],
  ],
  artist: [
    ["Who chooses the works", "The MyAfriArt team selects the works for each sale."],
    ["How a lot is set up", "Each lot has a starting bid and an expected price. It can also have a minimum price that buyers never see."],
    ["If bidding stays below the minimum", "There is no sale and the work remains yours."],
    ["If it sells", "The winner has 3 days to pay. If they do not, the work is released."],
    ["To put a work forward", "Use Contact us at the foot of this page and tell us which work you have in mind."],
  ],
};

const BID_STEPS: [string, string][] = [
  ["Below ₦100,000", "₦5,000"],
  ["₦100,000 to ₦500,000", "₦10,000"],
  ["₦500,000 to ₦1,000,000", "₦25,000"],
  ["₦1,000,000 to ₦5,000,000", "₦50,000"],
  ["₦5,000,000 to ₦20,000,000", "₦100,000"],
  ["Above ₦20,000,000", "₦250,000"],
];

const SEEN = "myafriart_auction_guide_v1";

export function AuctionGuide({ signedIn, hasWon }: { signedIn: boolean; hasWon: boolean }) {
  const [open, setOpen] = useState(true);
  const [who, setWho] = useState<Who>("bid");
  useEffect(() => {
    try { if (localStorage.getItem(SEEN) === "closed") setOpen(false); } catch { /* shown */ }
  }, []);
  useEffect(() => { if (hasWon) { setWho("won"); setOpen(true); } }, [hasWon]);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try { localStorage.setItem(SEEN, next ? "open" : "closed"); } catch { /* this visit only */ }
  };

  return (
    <section data-auction-guide data-guide-open={open ? "yes" : "no"} className="mx-auto mb-6 max-w-5xl border border-zinc-300 bg-white text-zinc-900">
      <button type="button" data-guide-toggle aria-expanded={open} onClick={toggle}
        className="flex min-h-12 w-full items-center justify-between gap-3 bg-[#4c1d95] px-4 text-left text-sm font-semibold text-white">
        <span>How this auction works, step by step</span>
        <span aria-hidden>{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <div className="p-4">
          <p className="text-sm text-zinc-700">Choose what you are here for.</p>
          <div role="tablist" aria-label="What are you here for?" className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {TABS.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={who === t.key} data-guide-tab={t.key} onClick={() => setWho(t.key)}
                className={`min-h-11 border px-2 text-sm font-semibold ${who === t.key ? "border-[#4c1d95] bg-[#4c1d95] text-white" : "border-zinc-300 bg-white text-zinc-800"}`}>
                {t.label}
              </button>
            ))}
          </div>

          <ol data-guide-steps={who} className="mt-4 border border-zinc-200">
            {STEPS[who].map(([head, body], i) => (
              <li key={head} data-guide-step className="flex gap-3 border-b border-zinc-200 p-3 last:border-b-0">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center bg-[#a8432a] text-sm font-bold text-white">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{head}</span>
                  <span className="block text-sm text-zinc-700">{body}</span>
                </span>
              </li>
            ))}
          </ol>

          {(who === "bid" || who === "won") && (
            <div data-guide-pay className="mt-4 border border-zinc-200 bg-zinc-50 p-3 text-sm">
              <p className="font-semibold">What you pay if you win</p>
              <p className="mt-1 text-zinc-700">Your winning bid, plus an auction fee of 20% of that bid. Nothing else is added in the room.</p>
              <p className="mt-2 bg-[#4c1d95] px-3 py-2 font-semibold text-white" data-guide-example>
                Example: a winning bid of ₦500,000 + fee ₦100,000 = ₦600,000 to pay.
              </p>
              <p className="mt-2 text-zinc-700">Before you bid, the purple bar on each lot shows the full amount for the bid you are about to place.</p>
            </div>
          )}

          {who === "bid" && (
            <details data-guide-increments className="mt-3 border border-zinc-200 p-3 text-sm">
              <summary className="cursor-pointer font-semibold">How much does each bid go up by?</summary>
              <table className="mt-2 w-full text-left text-sm">
                <thead><tr><th className="border-b border-zinc-200 py-1.5 font-semibold">When the highest bid is</th><th className="border-b border-zinc-200 py-1.5 text-right font-semibold">The next bid adds</th></tr></thead>
                <tbody>
                  {BID_STEPS.map(([a, b]) => (<tr key={a}><td className="border-b border-zinc-100 py-1.5">{a}</td><td className="border-b border-zinc-100 py-1.5 text-right tabular-nums">{b}</td></tr>))}
                </tbody>
              </table>
            </details>
          )}

          {!signedIn && who !== "artist" && (
            <p className="mt-3 text-sm"><a href="/login" data-guide-signin className="font-semibold underline">Sign in</a> to place a bid.</p>
          )}
        </div>
      )}
    </section>
  );
}
