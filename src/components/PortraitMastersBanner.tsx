import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { localDateTime, pmLiveSeason, pmLiveSeasons, type PmSeasonCard } from "@/lib/portraitmasters";

const solid = "inline-flex min-h-11 items-center justify-center rounded-md bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900";
const outline = "inline-flex min-h-11 items-center justify-center rounded-md border border-white/70 px-5 py-2.5 text-sm font-semibold text-white";

/**
 * Home page notice for the competitions. One short banner for each published competition (several can run at
 * the same time), each saying what a visitor can do today and leading to that competition's own page.
 */
export function PortraitMastersBanner() {
  const [cards, setCards] = useState<PmSeasonCard[] | null>(null);
  useEffect(() => {
    let on = true;
    void (async () => {
      const list = await pmLiveSeasons();
      if (list.length) { if (on) setCards(list); return; }
      // Nothing published: fall back to the single season the site already knows about (for example one that has just closed).
      const one = await pmLiveSeason();
      if (!on) return;
      setCards(one ? [{
        id: one.id, slug: one.slug, name: one.settings.name, tagline: one.settings.tagline ?? null, headline: one.settings.landing.headline ?? null,
        entry_opens_at: one.settings.entry_opens_at ?? null, entry_closes_at: one.settings.entry_closes_at ?? null, voting_on: !!one.settings.voting.on,
        state: one.state, my_entry_status: one.my_entry_status ?? null,
      }] : []);
    })();
    return () => { on = false; };
  }, []);
  if (!cards?.length) return null;
  return (
    <div className="mb-5 space-y-2 sm:mb-6" data-pm-home-banners={cards.length}>
      {cards.map((c) => <OneBanner key={c.id} c={c} />)}
    </div>
  );
}

function OneBanner({ c }: { c: PmSeasonCard }) {
  const entered = c.my_entry_status === "submitted";
  const line =
    c.state === "open"
      ? `${c.entry_closes_at ? `Entries are open until ${localDateTime(c.entry_closes_at)}.` : "Entries are open."} It is free to enter.`
      : c.state === "not_open"
        ? c.entry_opens_at ? `Entries open ${localDateTime(c.entry_opens_at)}.` : "Entries open soon."
        : c.voting_on ? "Entries are closed. Follow the heats and vote for the People's Choice." : "Entries are closed. Follow the heats and the results.";
  const headline = (c.headline ?? "").trim();
  return (
    <aside data-pm-home-banner data-pm-home-state={c.state} data-pm-home-slug={c.slug} aria-label={c.name ?? "Competition"} className="overflow-hidden rounded-xl bg-gradient-to-r from-purple-700 to-red-600 text-white">
      <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6">
        <div className="min-w-0">
          {/* The "Competition" label shares the first line with the name, to keep the banner short. */}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 sm:gap-x-3">
            <p className="text-[10px] uppercase tracking-[0.14em] text-white/85 sm:text-xs sm:tracking-[0.2em]">Competition</p>
            <h2 className="font-display text-xl leading-tight sm:text-2xl" data-pm-home-name>{c.name}</h2>
          </div>
          <p className="mt-1 text-sm text-white/90">
            {headline ? <span>{headline}{/[.!?]$/.test(headline) ? "" : "."} </span> : null}
            <span className="font-medium text-white" data-pm-home-line>{line}</span>
          </p>
        </div>
        <div className="flex flex-shrink-0 flex-wrap gap-2">
          {c.state === "open" && !entered ? (
            <>
              <Link to="/portraitmasters" search={{ c: c.slug, enter: true }} className={solid} data-pm-home-cta="enter">Enter now</Link>
              <Link to="/portraitmasters" search={{ c: c.slug }} className={outline} data-pm-home-cta="about">How it works</Link>
            </>
          ) : (
            <Link to="/portraitmasters" search={{ c: c.slug }} className={solid} data-pm-home-cta="see">{entered ? "See my entry and the competition" : "See the competition"}</Link>
          )}
        </div>
      </div>
    </aside>
  );
}
