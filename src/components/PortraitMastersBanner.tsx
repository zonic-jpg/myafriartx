import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { localDateTime, pmLiveSeason, type PmPublicSeason } from "@/lib/portraitmasters";

const solid = "inline-flex min-h-11 items-center justify-center rounded-md bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900";
const outline = "inline-flex min-h-11 items-center justify-center rounded-md border border-white/70 px-5 py-2.5 text-sm font-semibold text-white";

/** Home page notice for the competition. It appears only while a season is published, and says what a visitor can do today. */
export function PortraitMastersBanner() {
  const [season, setSeason] = useState<PmPublicSeason | null>(null);
  useEffect(() => {
    let on = true;
    void pmLiveSeason().then((s) => { if (on) setSeason(s); });
    return () => { on = false; };
  }, []);
  if (!season) return null;
  const s = season.settings;
  const entered = season.my_entry_status === "submitted";
  const line =
    season.state === "open"
      ? `${s.entry_closes_at ? `Entries are open until ${localDateTime(s.entry_closes_at)}.` : "Entries are open."} It is free to enter.`
      : season.state === "not_open"
        ? s.entry_opens_at ? `Entries open ${localDateTime(s.entry_opens_at)}.` : "Entries open soon."
        : s.voting.on ? "Entries are closed. Follow the heats and vote for the People's Choice." : "Entries are closed. Follow the heats and the results.";
  return (
    <aside data-pm-home-banner data-pm-home-state={season.state} aria-label={s.name} className="mb-5 overflow-hidden rounded-xl bg-gradient-to-r from-purple-700 to-red-600 text-white sm:mb-6">
      <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6">
        <div className="min-w-0">
          {/* The "Competition" label shares the first line with the name, to keep the banner short. */}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 sm:gap-x-3">
            <p className="text-[10px] uppercase tracking-[0.14em] text-white/85 sm:text-xs sm:tracking-[0.2em]">Competition</p>
            <h2 className="font-display text-xl leading-tight sm:text-2xl" data-pm-home-name>{s.name}</h2>
          </div>
          <p className="mt-1 text-sm text-white/90">
            {s.landing.headline ? <span>{s.landing.headline}{/[.!?]$/.test(s.landing.headline.trim()) ? "" : "."} </span> : null}
            <span className="font-medium text-white" data-pm-home-line>{line}</span>
          </p>
        </div>
        <div className="flex flex-shrink-0 flex-wrap gap-2">
          {season.state === "open" && !entered ? (
            <>
              <Link to="/portraitmasters" search={{ enter: true }} className={solid} data-pm-home-cta="enter">Enter now</Link>
              <Link to="/portraitmasters" className={outline} data-pm-home-cta="about">How it works</Link>
            </>
          ) : (
            <Link to="/portraitmasters" className={solid} data-pm-home-cta="see">{entered ? "See my entry and the competition" : "See the competition"}</Link>
          )}
        </div>
      </div>
    </aside>
  );
}
