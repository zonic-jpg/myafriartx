import { createFileRoute, Link } from "@tanstack/react-router";
import { waShare } from "@/lib/wa-share";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { SiteNav } from "@/components/SiteNav";
import { supabase } from "@/integrations/supabase/client";
import {
  DECLARATIONS, blankEntry, entryToFields, localDateTime, pmGallery, pmLiveSeasons, pmMyEntry, pmPath, pmPublicSeason, pmSaveEntry, pmUploadImage,
  pmWithdrawEntry, wordCount, clockText, pmJudgeHeatQueue, pmJudgeHeatScore, pmJudgeHeats, pmPublicHeat, pmPublicHeats, pmUploadPhoto, pmVote, youtubeEmbed, pmConfirmPlace, pmJudgeOverview, pmJudgeQueue, pmJudgeScore, pmMyPlace, pmPublicShortlist,
  type PmJudgeItem, type PmJudgeSeason, type PmPublicHeat, type PmWindow,
  type FieldMode, type PmEntry, type PmEntryFields, type PmPublicSeason, type PmSettings, type PmWork, type RegistrationKey, type Sponsor,
} from "@/lib/portraitmasters";

export const Route = createFileRoute("/portraitmasters")({
  component: PortraitMastersPage,
  validateSearch: (s: Record<string, unknown>): { c?: string; enter?: boolean; judge?: boolean; heat?: number } => ({
    // Which competition: its web name. Left out, the newest published competition is shown.
    c: typeof s.c === "string" && /^[a-z0-9-]{3,60}$/.test(s.c) ? s.c : undefined,
    heat: Number.isInteger(Number(s.heat)) && Number(s.heat) >= 1 && Number(s.heat) <= 12 ? Number(s.heat) : undefined,
    enter: s.enter === true || s.enter === "true" || s.enter === "1" || s.enter === 1 ? true : undefined,
    judge: s.judge === true || s.judge === "true" || s.judge === "1" || s.judge === 1 ? true : undefined,
  }),
  head: () => ({
    meta: [
      { title: "PortraitMasters Africa — MyAfriArt" },
      { name: "description", content: "Africa's portrait painters, painting the same sitter live from their own studios. Enter, watch and vote on MyAfriArt." },
    ],
  }),
});

const btn = "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60";
const btnGhost = "inline-flex min-h-11 items-center justify-center rounded-md border border-border px-5 py-2.5 text-sm font-semibold disabled:opacity-60";
const input = "w-full rounded-md border border-border bg-background px-3 py-2.5 text-base";
const label = "block text-sm font-medium";
const OUTSIDE = "__outside__";

function hours(mins: number): string {
  const h = mins / 60;
  return Number.isInteger(h) ? `${h} hour${h === 1 ? "" : "s"}` : `${mins} minutes`;
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function PortraitMastersPage() {
  const { enter, judge, heat, c } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: season, isLoading, isError, refetch } = useQuery({ queryKey: ["pm", "season", c ?? ""], queryFn: () => pmPublicSeason(c ?? null), staleTime: 30_000 });
  // Every move inside the page keeps the visitor in the same competition.
  const go = (extra: { enter?: boolean; judge?: boolean; heat?: number }) => navigate({ search: c ? { c, ...extra } : extra });

  return (
    <div className="min-h-screen bg-background text-foreground" data-pm-page>
      <SiteNav tone="plain" />
      {judge ? (
        <JudgeRoom onBack={() => go({})} />
      ) : isLoading ? (
        <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6"><p className="text-sm text-muted-foreground">Loading…</p></main>
      ) : isError ? (
        <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6" data-pm-load-error>
          <p className="text-sm">The competition page could not be loaded. Please check your connection.</p>
          <button type="button" className={`${btnGhost} mt-4`} onClick={() => refetch()}>Try again</button>
        </main>
      ) : !season ? (
        <main className="mx-auto max-w-3xl px-4 py-16 sm:px-6" data-pm-none>
          <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">MyAfriArt</p>
          <h1 className="mt-2 font-display text-4xl">PortraitMasters Africa</h1>
          <p className="mt-4 text-muted-foreground">No season is open at the moment. Please come back soon.</p>
          <Link to="/" className={`${btnGhost} mt-6`}>Back to MyAfriArt</Link>
        </main>
      ) : heat ? (
        <HeatPage season={season} heatNo={heat} onBack={() => go({})} />
      ) : enter ? (
        <EntryForm season={season} onBack={() => go({})} onChanged={() => refetch()} />
      ) : (
        <Landing season={season} onEnter={() => go({ enter: true })} onJudge={() => go({ judge: true })} onHeat={(n) => go({ heat: n })} />
      )}
    </div>
  );
}

/** A web address a visitor's browser may safely open or load: http or https only. */
const safeUrl = (u: string | null | undefined): string | null => (u && /^https?:\/\//i.test(u.trim()) ? u.trim() : null);

/** A sponsor as visitors see it: the logo when one is set, the name, and a link to the sponsor's own site. */
function SponsorMark({ sp, role, name }: { sp: Sponsor; role: string; name: string }) {
  const [logoFailed, setLogoFailed] = useState(false);
  if (!sp || !sp.name?.trim()) return null;
  const logo = safeUrl(sp.logo_url);
  const link = safeUrl(sp.link);
  const inner = (
    <>
      {logo && !logoFailed ? <img src={logo} alt="" loading="lazy" className="h-9 max-w-[140px] object-contain" data-pm-sponsor-logo onError={() => setLogoFailed(true)} /> : null}
      <span className="font-medium" data-pm-sponsor-name>{sp.name}</span>
    </>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-pm-sponsor={name}>
      <span className="text-xs uppercase tracking-[0.16em] text-muted-foreground">{role}</span>
      {link ? <a href={link} target="_blank" rel="noopener noreferrer sponsored" className="inline-flex items-center gap-2 underline-offset-2 hover:underline" data-pm-sponsor-link>{inner}</a> : <span className="inline-flex items-center gap-2">{inner}</span>}
    </div>
  );
}

function PreviewNote({ season }: { season: PmPublicSeason }) {
  if (!season.preview) return null;
  return (
    <div className="border-b border-zinc-300 bg-zinc-50 px-4 py-2 text-center text-sm text-zinc-900" data-pm-preview role="status">
      Draft preview. Only admins can see this page. Any entry made now is a test entry and is cleared when the season is published.
    </div>
  );
}

function whoCanEnter(s: PmSettings, africa: string[]): string {
  const where = s.eligibility.countries === "list" ? s.eligibility.country_list.join(", ") : `any of the ${africa.length} African countries`;
  const dia = s.eligibility.diaspora ? " Artists living elsewhere can enter if they have heritage in one of those countries." : "";
  return `Painters aged ${s.eligibility.min_age} or over who live in ${where}.${dia} One entry per artist. Entry is free.`;
}

function Landing({ season, onEnter, onJudge, onHeat }: { season: PmPublicSeason; onEnter: () => void; onJudge: () => void; onHeat: (n: number) => void }) {
  const s = season.settings;
  const d = s.derived;
  const { data: shortlist } = useQuery({ queryKey: ["pm", "shortlist", season.id], queryFn: () => pmPublicShortlist(season.id) });
  const { data: judging = [] } = useQuery({ queryKey: ["pm", "judging"], queryFn: () => pmJudgeOverview(), enabled: season.signed_in });
  const myPanel = judging.find((j) => j.season_id === season.id) ?? judging[0] ?? null;
  const { data: allSeasons = [] } = useQuery({ queryKey: ["pm", "seasons"], queryFn: () => pmLiveSeasons(), staleTime: 60_000 });
  const { data: heats = [] } = useQuery({ queryKey: ["pm", "heats", season.id], queryFn: () => pmPublicHeats(season.id), enabled: !!shortlist?.draw_published });
  const { data: gallery = [] } = useQuery({ queryKey: ["pm", "gallery", season.id], queryFn: () => pmGallery(season.id), enabled: s.gallery.on });
  const mine = season.my_entry_status;
  const daysLeft = s.entry_closes_at ? Math.ceil((new Date(s.entry_closes_at).getTime() - new Date(season.now).getTime()) / 86_400_000) : null;

  const steps = useMemo(() => {
    const out: { t: string; b: string }[] = [];
    out.push({ t: "Enter", b: `Send a self-portrait${s.entry.works_required ? ` and ${plural(s.entry.works_required, "other work")}` : ""}. It takes a few minutes and it is free.` });
    if (d) out.push({ t: "The shortlist", b: `${plural(s.judging.judges, "judge")} score every entry${s.judging.names_hidden ? " without seeing names or countries" : ""}. The top ${d.shortlist} go through${d.reserves ? `, with ${plural(d.reserves, "reserve")}` : ""}.` });
    out.push({ t: `${plural(s.structure.heats, "heat")}`, b: `In each heat ${plural(s.structure.painters_per_heat, "painter")} paint ${s.structure.sitters_per_heat === 1 ? "the same sitter" : `${s.structure.sitters_per_heat} sitters`} at the same time, each from their own studio, in ${hours(s.heat_day.painting_minutes)}.${s.streaming.on ? " Heats are streamed live." : " Progress photos appear through the heat."}` });
    out.push({ t: "Three choices", b: `The judges choose ${plural(s.advancing.winners_per_heat, "heat winner")}. The sitter chooses a favourite.${s.voting.on ? " Members vote for the People's Choice, one vote each." : ""}` });
    if (d) out.push({ t: "The final", b: `${s.advancing.wildcards ? `${plural(s.advancing.wildcards, "wildcard")} join the heat winners. ` : ""}${s.advancing.semi_final && d.semi_final_size ? `A semi-final of ${d.semi_final_size} leaves ${d.finalists} finalists` : `${d.finalists} painters reach the final`}, and one PortraitMaster.` });
    if (s.auction.auto_lots) out.push({ t: "The auction", b: "Heat portraits are offered at auction on MyAfriArt after each heat." });
    return out;
  }, [s, d]);

  const cta = () => {
    if (mine === "submitted") return <button type="button" className={btn} data-pm-cta="mine" onClick={onEnter}>View or change my entry{season.my_entry_no ? ` (No. ${season.my_entry_no})` : ""}</button>;
    if (mine === "ineligible") return <p className="text-sm" data-pm-cta="ineligible">Your entry was marked not eligible. Please contact MyAfriArt if you think that is wrong.</p>;
    if (season.can_enter) return <button type="button" className={btn} data-pm-cta="enter" onClick={onEnter}>{mine === "draft" ? "Finish my entry" : "Enter now. It is free"}</button>;
    if (season.state === "closed") return <p className="text-sm font-medium" data-pm-cta="closed">Entries are closed.</p>;
    return <p className="text-sm font-medium" data-pm-cta="not-open">{s.entry_opens_at ? `Entries open ${localDateTime(s.entry_opens_at)}.` : "Entries are not open yet."}</p>;
  };

  return (
    <>
      <PreviewNote season={season} />
      <main className="mx-auto max-w-5xl px-4 pb-16 sm:px-6" data-pm-landing data-pm-state={season.state}>
        {allSeasons.length > 1 ? (
          <nav aria-label="Competitions running now" className="mt-6 flex flex-wrap items-center gap-2 text-sm" data-pm-chooser>
            <span className="text-muted-foreground">Competitions running now:</span>
            {allSeasons.map((x) => {
              const twin = allSeasons.some((y) => y.id !== x.id && y.name === x.name);
              const on = x.id === season.id;
              return (
                <Link key={x.id} to="/portraitmasters" search={{ c: x.slug }} aria-current={on ? "page" : undefined} data-pm-chooser-item={x.slug}
                  className={`inline-flex min-h-10 items-center rounded-none border px-4 py-1.5 font-medium ${on ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent"}`}>
                  {x.name}{twin ? ` (${x.tagline || x.slug})` : ""}
                </Link>
              );
            })}
          </nav>
        ) : null}
        {myPanel ? (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-sm" data-pm-judge-link>
            <span>You are on the judging panel{myPanel.scoring_open ? `: ${myPanel.done} of ${myPanel.total} entries scored.` : "."}</span>
            <button type="button" className={btnGhost} onClick={onJudge}>Open the scoring room</button>
          </div>
        ) : null}
        {season.signed_in && shortlist?.published ? <MyPlace season={season} /> : null}
        <section className="grid gap-8 py-10 md:grid-cols-[1.1fr_0.9fr] md:items-center">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">MyAfriArt presents{s.sponsors.title ? ` with ${s.sponsors.title.name}` : ""}</p>
            <h1 className="mt-2 font-display text-4xl leading-tight sm:text-5xl" data-pm-name>{s.name}</h1>
            {s.tagline ? <p className="mt-2 text-lg font-medium" data-pm-tagline>{s.tagline}</p> : null}
            <p className="mt-5 font-display text-2xl leading-snug">{s.landing.headline}</p>
            <p className="mt-3 max-w-xl leading-relaxed text-muted-foreground">{s.landing.intro}</p>
            <div className="mt-6 flex flex-wrap items-center gap-3">{cta()}</div>
            {season.state === "open" && s.entry_closes_at ? (
              <p className="mt-3 text-sm text-muted-foreground" data-pm-closes>
                Entries close {localDateTime(s.entry_closes_at)} (your local time){daysLeft !== null && daysLeft > 0 ? `, ${plural(daysLeft, "day")} from now` : ""}.
              </p>
            ) : null}
            {s.landing.dates_text ? <p className="mt-2 text-sm text-muted-foreground" data-pm-dates>{s.landing.dates_text}</p> : null}
            {s.sponsors.title?.name?.trim() || s.sponsors.peoples_choice?.name?.trim() ? (
              <div className="mt-5 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-border pt-4" data-pm-sponsors>
                <SponsorMark sp={s.sponsors.title} role="Title sponsor" name="title" />
                <SponsorMark sp={s.sponsors.peoples_choice} role="People's Choice sponsor" name="peoples_choice" />
              </div>
            ) : null}
          </div>
          <div>
            {s.landing.hero_image_url ? (
              <img src={s.landing.hero_image_url} alt="" className="aspect-[4/5] w-full rounded-xl border border-border object-cover" />
            ) : (
              <div className="grid aspect-[4/5] w-full grid-cols-3 gap-2 rounded-xl border border-border bg-card p-3" aria-hidden data-pm-easels>
                {Array.from({ length: Math.min(s.structure.painters_per_heat, 9) }).map((_, i) => (
                  <div key={i} className="flex items-end justify-center rounded-md border border-border bg-background pb-2 text-xs text-muted-foreground">Easel {i + 1}</div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3 border-y border-border py-6 sm:grid-cols-4" data-pm-numbers>
          {[
            [String(s.structure.heats), s.structure.heats === 1 ? "heat" : "heats"],
            [String(s.structure.painters_per_heat), "painters in each heat"],
            [hours(s.heat_day.painting_minutes), "to paint the sitter"],
            [season.entries > 0 ? String(season.entries) : String(d?.shortlist ?? ""), season.entries > 0 ? `${season.entries === 1 ? "entry" : "entries"} so far${season.countries > 1 ? `, from ${season.countries} countries` : ""}` : "places on the shortlist"],
          ].map(([n, t]) => (
            <div key={t}><div className="font-display text-3xl">{n}</div><div className="text-sm text-muted-foreground">{t}</div></div>
          ))}
        </section>

        <section className="py-10">
          <h2 className="font-display text-3xl">How it works</h2>
          <ol className="mt-6 grid gap-4 md:grid-cols-2" data-pm-steps>
            {steps.map((st, i) => (
              <li key={st.t} className="rounded-xl border border-border bg-card p-5">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Step {i + 1}</p>
                <h3 className="mt-1 font-display text-xl">{st.t}</h3>
                <p className="mt-2 text-sm leading-relaxed">{st.b}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="grid gap-8 py-4 md:grid-cols-2">
          <div data-pm-criteria>
            <h2 className="font-display text-2xl">What the judges look for</h2>
            <ul className="mt-4 space-y-2">
              {s.judging.criteria.map((c) => (
                <li key={c.label} className="flex items-baseline justify-between gap-4 border-b border-border pb-2 text-sm"><span>{c.label}</span><span className="font-semibold">{c.weight}%</span></li>
              ))}
            </ul>
          </div>
          <div data-pm-eligibility>
            <h2 className="font-display text-2xl">Who can enter</h2>
            <p className="mt-4 text-sm leading-relaxed">{whoCanEnter(s, season.africa)}</p>
            {s.landing.prizes.length ? (
              <div className="mt-6" data-pm-prizes>
                <h2 className="font-display text-2xl">Prizes</h2>
                <ul className="mt-3 space-y-2">
                  {s.landing.prizes.map((p) => (
                    <li key={p.label} className="flex items-baseline justify-between gap-4 border-b border-border pb-2 text-sm"><span>{p.label}</span><span className="text-right font-semibold">{p.value}</span></li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </section>

        {s.voting.on ? (
          <section className="py-8" data-pm-voting>
            <h2 className="font-display text-3xl">Vote for the People's Choice</h2>
            {s.sponsors.peoples_choice?.name?.trim() ? <div className="mt-2"><SponsorMark sp={s.sponsors.peoples_choice} role="Sponsored by" name="peoples_choice_voting" /></div> : null}
            <p className="mt-3 max-w-2xl text-sm leading-relaxed">
              Voting happens on each heat's page on heat day. It opens {s.voting.opens_after_start_minutes > 0 ? `${plural(s.voting.opens_after_start_minutes, "minute")} after painting starts` : "when painting starts"} and
              closes {s.voting.closes_after_bell_minutes > 0 ? `${plural(s.voting.closes_after_bell_minutes, "minute")} after the final bell` : "at the final bell"}. Any signed-in MyAfriArt member has one vote in each heat and can move it until voting closes.
            </p>
            {heats.length ? (
              <div className="mt-4 flex flex-wrap gap-2" data-pm-voting-heats>
                {heats.map((h) => (
                  <button key={h.heat_no} type="button" className={h.phase === "live" ? btn : btnGhost} data-pm-voting-heat={h.heat_no} onClick={() => onHeat(h.heat_no)}>
                    {h.phase === "live" ? `Heat ${h.heat_no}: watch and vote now` : h.phase === "before" ? `Heat ${h.heat_no}: ${h.scheduled_at ? localDateTime(h.scheduled_at) : "date to be announced"}` : h.phase === "judging" ? `Heat ${h.heat_no}: with the judges` : `Heat ${h.heat_no}: see the result`}
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground" data-pm-voting-soon>There is nothing to vote on yet. The voting buttons appear here once the heats are announced.</p>
            )}
            {!season.signed_in ? (
              <div className="mt-4"><Link to="/login" search={{ redirect: pmPath(season.slug), mode: "signup" }} className={btnGhost} data-pm-voting-signup>Create a free account so you are ready to vote</Link></div>
            ) : null}
          </section>
        ) : null}

        {heats.length ? (
          <section className="py-8" data-pm-heats-list>
            <h2 className="font-display text-3xl">The heats</h2>
            <div className="mt-5 grid gap-3 sm:grid-cols-2 md:grid-cols-4">
              {heats.map((h) => (
                <button key={h.heat_no} type="button" onClick={() => onHeat(h.heat_no)} data-pm-heat-link={h.heat_no} className="overflow-hidden rounded-xl border border-border bg-card text-left">
                  {h.sitter_image ? <img src={h.sitter_image} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" /> : null}
                  <div className="space-y-1 p-4">
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">{h.phase === "live" ? "Live now" : h.phase === "judging" ? "Judging" : h.phase === "published" ? "Result" : "Coming up"}</p>
                    <p className="font-display text-xl">Heat {h.heat_no}</p>
                    {h.sitter_name ? <p className="text-sm">Sitter: {h.sitter_name}</p> : null}
                    {h.scheduled_at && h.phase === "before" ? <p className="text-xs text-muted-foreground">{localDateTime(h.scheduled_at)}</p> : null}
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {shortlist?.published && shortlist.painters.length ? (
          <section className="py-10" data-pm-shortlist>
            <h2 className="font-display text-3xl">The shortlist</h2>
            <p className="mt-2 text-sm text-muted-foreground">{plural(shortlist.painters.length, "painter")} chosen by the judges{shortlist.draw_published ? `, drawn into ${plural(s.structure.heats, "heat")}` : ". The heats will be announced soon"}.</p>
            {(shortlist.draw_published ? Array.from({ length: s.structure.heats }, (_, i) => i + 1) : [0]).map((heat) => {
              const list = shortlist.painters.filter((x) => (shortlist.draw_published ? x.heat === heat : true));
              if (!list.length) return null;
              return (
                <div key={heat} className="mt-6" data-pm-shortlist-heat={heat}>
                  {heat ? <h3 className="font-display text-xl">Heat {heat}</h3> : null}
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
                    {list.map((x) => (
                      <figure key={x.no} className="overflow-hidden rounded-lg border border-border bg-card" data-pm-shortlisted={x.no}>
                        <img src={x.image} alt={`Self-portrait by ${x.name}`} loading="lazy" className="aspect-[4/5] w-full object-cover" />
                        <figcaption className="p-3 text-sm"><div className="font-medium">{x.name}</div><div className="text-xs text-muted-foreground">{x.country}</div></figcaption>
                      </figure>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
        ) : null}

        {s.gallery.on && gallery.length ? (
          <section className="py-10" data-pm-gallery>
            <h2 className="font-display text-3xl">The entries so far</h2>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {gallery.map((g) => (
                <figure key={g.no} id={`entry-${g.no}`} className="overflow-hidden rounded-lg border border-border bg-card" data-pm-gallery-item={g.no}>
                  <img src={g.image} alt={g.name ? `Self-portrait by ${g.name}` : `Entry ${g.no}`} loading="lazy" className="aspect-[4/5] w-full object-cover" />
                  <figcaption className="space-y-1 p-3 text-sm">
                    <div className="font-medium">{g.name || `Entry No. ${g.no}`}</div>
                    <div className="text-xs text-muted-foreground">{[g.name ? `No. ${g.no}` : null, g.country].filter(Boolean).join(" · ")}</div>
                    <ShareButton no={g.no} name={g.name} title={s.name} />
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        ) : null}

        {s.landing.rules ? (
          <section className="py-8" data-pm-rules>
            <h2 className="font-display text-2xl">Rules</h2>
            <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed">{s.landing.rules}</p>
          </section>
        ) : null}

        <section className="mt-6 rounded-xl border border-border bg-card p-6 text-center">
          <h2 className="font-display text-2xl">{season.state === "closed" ? "Entries are closed" : "Ready to paint?"}</h2>
          <div className="mt-4 flex justify-center">{cta()}</div>
        </section>
      </main>
    </>
  );
}

/** What the signed-in artist's entry led to, with the one action it may need: confirming a heat place. */
function MyPlace({ season }: { season: PmPublicSeason }) {
  const qc = useQueryClient();
  const { data: place, refetch } = useQuery({ queryKey: ["pm", "place", season.id], queryFn: () => pmMyPlace(season.id) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!place) return null;
  const answer = async (take: boolean) => {
    if (!take && !window.confirm("Give up your place? It goes to the next reserve and cannot be taken back.")) return;
    setBusy(true); setErr("");
    try { await pmConfirmPlace(season.id, take); await refetch(); void qc.invalidateQueries({ queryKey: ["pm", "shortlist", season.id] }); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const box = "mt-6 rounded-xl border p-5";
  if (place.result === "shortlisted") {
    return (
      <div className={`${box} border-emerald-300 bg-emerald-50 text-emerald-950`} data-pm-place="shortlisted" role="status">
        <p className="font-display text-xl">You are on the shortlist{place.heat_no ? `, in Heat ${place.heat_no}` : ""}.</p>
        {!place.draw_published ? <p className="mt-1 text-sm">Your heat will be announced soon. You will confirm your place then.</p>
          : place.confirmed_at ? <p className="mt-1 text-sm" data-pm-place-confirmed>Your place is confirmed. We will send the heat-day details to you.</p>
          : (
            <>
              <p className="mt-1 text-sm">Please confirm your place by {localDateTime(place.confirm_by)} (your local time). After that it may go to a reserve.</p>
              <div className="mt-3 flex flex-wrap gap-3">
                <button type="button" className={btn} data-pm-place-confirm disabled={busy} onClick={() => answer(true)}>Confirm my place</button>
                <button type="button" className={btnGhost} data-pm-place-decline disabled={busy} onClick={() => answer(false)}>I cannot take part</button>
              </div>
            </>
          )}
        {err ? <p className="mt-2 text-sm text-destructive" role="alert">{err}</p> : null}
      </div>
    );
  }
  const text = place.result === "reserve" ? `You are reserve No. ${place.reserve_rank}. If a shortlisted painter cannot take part, the next reserve takes the place, and we will contact you.`
    : place.result === "stood_down" ? "You gave up your place on the shortlist. Thank you for letting us know."
    : "Thank you for entering. Your entry was not shortlisted this season. We hope you will enter again.";
  return <div className={`${box} border-border bg-card`} data-pm-place={place.result} role="status"><p className="text-sm">{text}</p></div>;
}

/** The judges' scoring room: one entry at a time, a score from 1 to 10 for each criterion, and a conflict button. */
function JudgeRoom({ onBack }: { onBack: () => void }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [panels, setPanels] = useState<PmJudgeSeason[] | null>(null);
  const [panel, setPanel] = useState<PmJudgeSeason | null>(null);
  const [items, setItems] = useState<PmJudgeItem[] | null>(null);
  const [at, setAt] = useState(0);
  const [draft, setDraft] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSignedIn(!!data.session);
      if (!data.session) return;
      Promise.all([pmJudgeOverview(), pmJudgeHeats()]).then(([p, hs]) => {
        if (!alive) return;
        // A heat waiting for scores is listed first: it is the work of the day.
        const heatTasks: PmJudgeSeason[] = hs.map((h) => ({ kind: "heat", season_id: h.heat_id, name: h.name, scoring_open: true, locked: false, is_chair: false, display_name: "", criteria: h.criteria, names_hidden: false, total: h.total, done: h.done }));
        const all = [...heatTasks, ...p];
        setPanels(all); setPanel(all.find((x) => x.scoring_open) ?? all[0] ?? null);
      }).catch((e) => alive && setErr((e as Error).message));
    }).catch(() => alive && setSignedIn(false));
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    let alive = true;
    setItems(null); setErr("");
    if (!panel || !panel.scoring_open) return;
    (panel.kind === "heat" ? pmJudgeHeatQueue(panel.season_id) : pmJudgeQueue(panel.season_id)).then((q) => { if (!alive) return; setItems(q); const first = q.findIndex((x) => !x.scores && !x.conflict); setAt(first < 0 ? 0 : first); }).catch((e) => alive && setErr((e as Error).message));
    return () => { alive = false; };
  }, [panel]);
  const cur = items?.[at] ?? null;
  // The scores on screen always belong to the entry on screen: they are reset in the same render that shows a new entry,
  // never a moment later, so a quick tap cannot be wiped or land on the wrong entry.
  const [draftFor, setDraftFor] = useState<string | null>(null);
  if (cur && draftFor !== cur.entry_id) {
    setDraftFor(cur.entry_id);
    setDraft(cur.scores && !cur.conflict ? { ...cur.scores } : {});
    setSaved(""); setErr("");
  }

  const wrap = (body: React.ReactNode) => (
    <main className="mx-auto max-w-3xl px-4 pb-20 pt-8 sm:px-6" data-pm-judge-room>
      <button type="button" className="text-sm underline underline-offset-2" onClick={onBack}>← Back to the competition page</button>
      <h1 className="mt-4 font-display text-3xl">Scoring room{panel ? `: ${panel.name}` : ""}</h1>
      {body}
    </main>
  );
  if (signedIn === null) return wrap(<p className="mt-6 text-sm text-muted-foreground">Loading…</p>);
  if (!signedIn) return wrap(
    <div className="mt-6 rounded-xl border border-border bg-card p-6" data-pm-judge-signin>
      <p>Please sign in with the account the organisers added to the judging panel.</p>
      <Link to="/login" search={{ redirect: "/portraitmasters?judge=true" }} className={`${btn} mt-4`}>Sign in</Link>
    </div>,
  );
  if (panels === null) return wrap(<p className="mt-6 text-sm text-muted-foreground" role={err ? "alert" : undefined}>{err || "Loading…"}</p>);
  if (!panel) return wrap(<p className="mt-6" data-pm-judge-none>This page is for the judges. Your account is not on a judging panel. If you are a judge, ask the organisers to add the email you signed in with.</p>);
  if (panel.locked) return wrap(<p className="mt-6" data-pm-judge-locked>The shortlist has been published, so scores are locked. Thank you for judging.</p>);
  if (!panel.scoring_open) return wrap(<p className="mt-6" data-pm-judge-closed>Scoring is not open yet. The organisers will tell you when to start.</p>);
  if (items === null) return wrap(<p className="mt-6 text-sm text-muted-foreground" role={err ? "alert" : undefined}>{err || "Loading the entries…"}</p>);
  if (!items.length || !cur) return wrap(<p className="mt-6">There are no entries to score.</p>);

  const done = items.filter((x) => x.scores || x.conflict).length;
  const complete = panel.criteria.every((c, i) => draft[c.key ?? `c${i + 1}`] != null);
  const save = async (conflict: boolean) => {
    setBusy(true); setErr(""); setSaved("");
    try {
      if (panel.kind === "heat") await pmJudgeHeatScore(panel.season_id, cur.entry_id, conflict ? {} : draft, conflict);
      else await pmJudgeScore(cur.entry_id, conflict ? {} : draft, conflict);
      const next = items.map((x, i) => (i === at ? { ...x, scores: conflict ? {} : { ...draft }, conflict } : x));
      setItems(next);
      const todo = next.findIndex((x, i) => i > at && !x.scores && !x.conflict);
      const anyTodo = todo >= 0 ? todo : next.findIndex((x) => !x.scores && !x.conflict);
      if (anyTodo >= 0) { setAt(anyTodo); try { window.scrollTo({ top: 0 }); } catch { /* not essential */ } } else setSaved(`Saved. You have scored every ${panel.kind === "heat" ? "portrait" : "entry"}. You can still change a score until the ${panel.kind === "heat" ? "result" : "shortlist"} is published.`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return wrap(
    <>
      {panels.length > 1 ? (
        <select className={`${input} mt-4 max-w-sm`} value={panel.season_id} onChange={(e) => setPanel(panels.find((x) => x.season_id === e.target.value) ?? panel)}>
          {panels.map((x) => <option key={x.season_id} value={x.season_id}>{x.name}</option>)}
        </select>
      ) : null}
      <p className="mt-3 text-sm text-muted-foreground" data-pm-judge-progress>{done} of {items.length} scored. {panel.names_hidden ? "Names and countries are hidden." : ""}</p>
      <div className="mt-3 flex flex-wrap gap-1" data-pm-judge-jump>
        {items.map((x, i) => (
          <button key={x.entry_id} type="button" aria-label={`Entry ${x.entry_no}`} aria-current={i === at} onClick={() => setAt(i)}
            className={`min-h-9 min-w-9 rounded-none border px-2 text-xs ${i === at ? "border-primary bg-primary text-primary-foreground" : x.conflict ? "border-zinc-300 bg-zinc-50" : x.scores ? "border-emerald-400 bg-emerald-50" : "border-border"}`}>{x.entry_no}</button>
        ))}
      </div>

      <section className="mt-6 space-y-4" data-pm-judge-entry={cur.entry_no}>
        <h2 className="font-display text-2xl">Entry No. {cur.entry_no}{cur.name ? ` · ${cur.name}` : ""}{cur.country ? ` · ${cur.country}` : ""}</h2>
        <a href={cur.self_portrait_url} target="_blank" rel="noreferrer"><img src={cur.self_portrait_url} alt={`${panel.kind === "heat" ? "Finished portrait" : "Self-portrait"}, entry ${cur.entry_no}`} className="h-[60vh] w-full rounded-lg border border-border bg-muted object-contain" /></a>
        {cur.works?.length ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {cur.works.map((w, i) => (
              <a key={i} href={w.image_url} target="_blank" rel="noreferrer" className="block text-xs">
                <img src={w.image_url} alt={w.title || `Work ${i + 1}`} loading="lazy" className="aspect-[4/5] w-full rounded-md border border-border object-cover" />
                <span className="mt-1 block font-medium">{w.title}</span><span className="block text-muted-foreground">{[w.medium, w.size, w.year].filter(Boolean).join(" · ")}</span>
              </a>
            ))}
          </div>
        ) : null}
        {cur.statement ? <p className="whitespace-pre-wrap rounded-md border border-border bg-card p-3 text-sm">{cur.statement}</p> : null}

        {cur.mine ? <p className="rounded-md border border-zinc-300 bg-zinc-50 px-3 py-2 text-sm text-zinc-900" data-pm-judge-own>This is your own entry. Mark it as a conflict; the other judges score it.</p> : (
          <div className="space-y-4" data-pm-judge-criteria>
            {panel.criteria.map((c, i) => {
              const key = c.key ?? `c${i + 1}`;
              return (
                <fieldset key={key} className="space-y-2">
                  <legend className="text-sm font-medium">{c.label} <span className="text-muted-foreground">({c.weight}%)</span></legend>
                  <div className="flex flex-wrap gap-1">
                    {Array.from({ length: 10 }, (_, n) => n + 1).map((n) => (
                      <button key={n} type="button" aria-pressed={draft[key] === n} data-pm-score={`${key}-${n}`} disabled={busy} onClick={() => setDraft((d) => ({ ...d, [key]: n }))}
                        className={`min-h-11 min-w-11 rounded-md border text-sm font-semibold ${draft[key] === n ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"}`}>{n}</button>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>
        )}
        {cur.conflict ? <p className="text-sm" data-pm-judge-conflict-note>You marked this entry as a conflict. Your score is left out. Scoring it instead removes the conflict.</p> : null}
        {err ? <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert" data-pm-judge-error>{err}</p> : null}
        {saved ? <p className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status" data-pm-judge-done>{saved}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          {!cur.mine ? <button type="button" className={btn} data-pm-judge-save disabled={busy || !complete} onClick={() => save(false)}>{busy ? "Saving…" : "Save and go to the next"}</button> : null}
          <button type="button" className={btnGhost} data-pm-judge-conflict disabled={busy} onClick={() => save(true)}>I know this artist (conflict)</button>
          <button type="button" className="text-sm underline" disabled={at === 0} onClick={() => setAt(at - 1)}>Previous</button>
          <button type="button" className="text-sm underline" disabled={at >= items.length - 1} onClick={() => setAt(at + 1)}>Next</button>
        </div>
        {!cur.mine && !complete ? <p className="text-xs text-muted-foreground">Give a score for every line to save.</p> : null}
      </section>
    </>,
  );
}


/** A painter's photo for one window: one large button, built to be pressed with paint on the hands. */
function WindowButton({ heatId, w, onSent }: { heatId: string; w: PmWindow; onSent: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const send = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setErr("");
    try { const url = await pmUploadImage(f, 15); await pmUploadPhoto(heatId, w.kind, w.slot, url); onSent(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); if (ref.current) ref.current.value = ""; }
  };
  const until = w.reopened_until && new Date(w.reopened_until).getTime() > Date.now() ? w.reopened_until : w.closes_at;
  return (
    <li className={`rounded-lg border p-4 ${w.open ? "border-primary bg-primary/5" : "border-border"}`} data-pm-window={`${w.kind}-${w.slot}`} data-pm-window-open={w.open ? "yes" : "no"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{w.label}</p>
          <p className="text-xs text-muted-foreground">
            {w.uploaded ? "Sent." : ""} {w.open ? `Open now${until ? ` until ${new Date(until).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}` : ""}.` : w.uploaded ? "" : w.opens_at && new Date(w.opens_at).getTime() > Date.now() ? `Opens ${localDateTime(w.opens_at)}.` : w.opens_at ? "Closed." : "Opens when the heat starts."}
          </p>
        </div>
        {w.uploaded ? <a href={w.uploaded} target="_blank" rel="noreferrer"><img src={w.uploaded} alt="" className="h-16 w-14 rounded-none border border-border object-cover" /></a> : null}
      </div>
      {w.open ? (
        <label className={`${btn} mt-3 w-full cursor-pointer py-4 text-base`}>
          {busy ? "Sending…" : w.uploaded ? "Send a better photo" : "Take or choose the photo"}
          <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} data-pm-window-file onChange={(e) => send(e.target.files?.[0])} />
        </label>
      ) : null}
      {err ? <p className="mt-2 text-sm text-destructive" role="alert" data-pm-window-error>{err}</p> : null}
    </li>
  );
}

/** One heat, in its three states: before (the sitter and the date), live (clock, photos, vote), after (the result). */
function HeatPage({ season, heatNo, onBack }: { season: PmPublicSeason; heatNo: number; onBack: () => void }) {
  const { data: heat, isLoading, refetch } = useQuery({
    queryKey: ["pm", "heat", season.id, heatNo], queryFn: () => pmPublicHeat(season.id, heatNo),
    refetchInterval: (q) => { const d = q.state.data as PmPublicHeat | null | undefined; return d && d.phase !== "published" && d.status !== "draft" ? 20_000 : false; },
  });
  const [tick, setTick] = useState(0);
  const [voteBusy, setVoteBusy] = useState("");
  const [voteErr, setVoteErr] = useState("");
  // The site's clock is the official time: the page keeps the difference between the server's clock and this device's.
  const offset = useMemo(() => (heat?.now ? new Date(heat.now).getTime() - Date.now() : 0), [heat?.now]);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  void tick; // re-renders once a second so the clock moves
  const now = Date.now() + offset;

  const head = (
    <div className="mx-auto max-w-5xl px-4 pt-8 sm:px-6">
      <button type="button" className="text-sm underline underline-offset-2" data-pm-heat-back onClick={onBack}>← Back to {season.settings.name}</button>
    </div>
  );
  if (isLoading) return <>{head}<main className="mx-auto max-w-5xl px-4 py-8 sm:px-6"><p className="text-sm text-muted-foreground">Loading the heat…</p></main></>;
  if (!heat) return <>{head}<main className="mx-auto max-w-5xl px-4 py-8 sm:px-6" data-pm-heat-none><h1 className="font-display text-3xl">Heat {heatNo}</h1><p className="mt-3 text-muted-foreground">This heat has not been announced yet.</p></main></>;

  const bell = heat.bell_at ? new Date(heat.bell_at).getTime() : 0;
  const left = bell - now;
  const res = heat.result;
  const nameOf = (id: string | null | undefined) => heat.painters.find((p) => p.entry_id === id)?.name ?? "";
  const embed = youtubeEmbed(heat.phase === "live" ? heat.stream.url : heat.stream.replay_url);
  const link = heat.phase === "live" ? heat.stream.url : heat.stream.replay_url;
  const vote = async (entryId: string) => {
    setVoteBusy(entryId); setVoteErr("");
    try { await pmVote(heat.heat_id, entryId); await refetch(); } catch (e) { setVoteErr((e as Error).message); } finally { setVoteBusy(""); }
  };
  const votesFor = (id: string) => res?.votes.find((v) => v.entry_id === id)?.votes ?? 0;

  return (
    <>
      <PreviewNote season={season} />
      {head}
      <main className="mx-auto max-w-5xl space-y-8 px-4 pb-20 pt-4 sm:px-6" data-pm-heat={heat.heat_no} data-pm-heat-phase={heat.phase}>
        <header>
          <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">{heat.season_name} · Heat {heat.heat_no} of {heat.heats}</p>
          <h1 className="mt-2 font-display text-4xl">{heat.phase === "before" ? `Heat ${heat.heat_no}` : heat.phase === "live" ? "Live: the painters are at work" : heat.phase === "judging" ? "The bell has gone" : `Heat ${heat.heat_no}: the result`}</h1>
          {heat.phase === "before" && heat.scheduled_at ? <p className="mt-2 text-lg" data-pm-heat-when>{localDateTime(heat.scheduled_at)} (your local time). {plural(heat.painters.length, "painter")}, {hours(heat.painting_minutes)} on the clock.</p> : null}
          {heat.phase === "judging" ? <p className="mt-2 text-muted-foreground">The judges are scoring the finished portraits and the sitter is choosing a favourite. The result will be published here.</p> : null}
        </header>

        {heat.me && heat.phase !== "published" ? (
          <section className="rounded-xl border-2 border-primary p-5" data-pm-painter-panel>
            <h2 className="font-display text-2xl">Your photos, No. {heat.me.entry_no}</h2>
            {heat.me.proof_word ? <p className="mt-1 text-sm">Today's proof word is <b data-pm-proof-word>{heat.me.proof_word}</b>. Write it on paper and place it beside your blank canvas for the first photo.</p> : <p className="mt-1 text-sm text-muted-foreground">The proof word appears here 30 minutes before the start.</p>}
            <ul className="mt-4 space-y-3">{heat.me.windows.map((w) => <WindowButton key={`${w.kind}-${w.slot}`} heatId={heat.heat_id} w={w} onSent={() => refetch()} />)}</ul>
            <p className="mt-3 text-xs text-muted-foreground">Each photo can be sent only while its window is open, and is stamped with the site's time. A missing final photo means the portrait is not judged. If you lose power or connection, tell the organisers at once.</p>
          </section>
        ) : null}

        {heat.phase === "live" ? (
          <section className="grid gap-4 md:grid-cols-[2fr_1fr]" data-pm-live>
            <div>
              {heat.stream.on && embed ? (
                <div className="aspect-video w-full overflow-hidden rounded-xl border border-border bg-black"><iframe title="Live stream" src={embed} className="h-full w-full" allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowFullScreen data-pm-stream-frame /></div>
              ) : heat.stream.on && link ? (
                <a href={link} target="_blank" rel="noreferrer" className={btn} data-pm-stream-link>Watch the live stream</a>
              ) : (
                <p className="rounded-xl border border-border bg-card p-4 text-sm" data-pm-stream-off>This heat is running on the clock and the painters' photos. There is no live video{heat.stream.on ? " yet" : ""}.</p>
              )}
            </div>
            <div className="rounded-xl border border-border bg-card p-5 text-center" data-pm-clock>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{left > 0 ? "Time left" : "The bell has gone"}</p>
              <p className="mt-1 font-display text-5xl tabular-nums" data-pm-clock-left>{clockText(left)}</p>
              <p className="mt-2 text-xs text-muted-foreground">The sitter rests {heat.break_minutes} minutes in every {heat.break_every}. The clock keeps running.</p>
            </div>
          </section>
        ) : null}
        {heat.phase !== "live" && link ? (embed ? <div className="aspect-video w-full overflow-hidden rounded-xl border border-border bg-black"><iframe title="Replay" src={embed} className="h-full w-full" allowFullScreen data-pm-replay-frame /></div> : <a href={link} target="_blank" rel="noreferrer" className={btnGhost} data-pm-replay-link>Watch the replay</a>) : null}

        {heat.sitter?.name ? (
          <section className="grid gap-5 rounded-xl border border-border bg-card p-5 sm:grid-cols-[160px_1fr]" data-pm-sitter>
            {heat.sitter.image_url ? <img src={heat.sitter.image_url} alt={heat.sitter.name} className="aspect-[4/5] w-full rounded-lg object-cover" /> : null}
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">The sitter</p>
              <h2 className="font-display text-2xl">{heat.sitter.name}</h2>
              {heat.sitter.about ? <p className="mt-2 text-sm leading-relaxed">{heat.sitter.about}</p> : null}
              {heat.sitter.brand_name ? (
                <p className="mt-3 text-sm" data-pm-sitter-brand>Dressed by <b>{heat.sitter.brand_name}</b>.{" "}
                  {heat.sitter.brand_link ? <a href={heat.sitter.brand_link} target="_blank" rel="noreferrer" className="underline underline-offset-2">Shop the sitter's look</a> : null}</p>
              ) : null}
              {heat.reference_photos.length ? (
                <div className="mt-3 flex gap-2" data-pm-reference>{heat.reference_photos.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="Reference photograph of the pose" className="h-20 w-16 rounded-none border border-border object-cover" /></a>)}</div>
              ) : null}
            </div>
          </section>
        ) : null}

        {res ? (
          <section className="rounded-xl border border-border bg-card p-5" data-pm-result>
            <h2 className="font-display text-2xl">Result</h2>
            <dl className="mt-3 grid gap-3 sm:grid-cols-2">
              <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">Heat winner{res.winners.length > 1 ? "s" : ""}</dt><dd className="font-display text-xl" data-pm-result-winner>{res.winners.map(nameOf).join(", ")}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">The judges' three</dt><dd data-pm-result-three>{res.judges_three.map(nameOf).join(", ")}</dd></div>
              <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">The sitter's choice</dt><dd data-pm-result-sitter>{nameOf(res.sitter_choice)}</dd></div>
              {heat.voting.on ? <div><dt className="text-xs uppercase tracking-wide text-muted-foreground">People's Choice{res.peoples_choice.length > 1 ? " (a tie)" : ""}</dt><dd data-pm-result-people>{res.peoples_choice.length ? res.peoples_choice.map(nameOf).join(" and ") : "No votes were cast"}{res.total_votes ? ` · ${res.total_votes} vote${res.total_votes === 1 ? "" : "s"} in all` : ""}</dd></div> : null}
            </dl>
          </section>
        ) : null}

        <section data-pm-heat-painters>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-2xl">{heat.phase === "before" ? "The painters" : "The easels"}</h2>
            {heat.voting.on && heat.started_at && !res ? (
              <p className="text-sm text-muted-foreground" data-pm-vote-status>
                {heat.voting.open ? `Vote for the People's Choice. One vote, and you can move it until ${heat.voting.closes_at ? new Date(heat.voting.closes_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "voting closes"}.`
                  : heat.voting.opens_at && new Date(heat.voting.opens_at).getTime() > now ? `Voting opens at ${new Date(heat.voting.opens_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}.` : "Voting has closed."}
              </p>
            ) : null}
          </div>
          {voteErr ? <p className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert" data-pm-vote-error>{voteErr}</p> : null}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {heat.painters.map((p) => {
              const latest = p.photos[p.photos.length - 1];
              const final = p.photos.find((x) => x.kind === "final");
              const show = (res || heat.phase === "judging" ? final : latest) ?? latest;
              const mine = heat.voting.my_vote === p.entry_id;
              return (
                <figure key={p.entry_id} className={`overflow-hidden rounded-lg border bg-card ${res?.winners.includes(p.entry_id) ? "border-primary" : "border-border"}`} data-pm-easel={p.no}>
                  <a href={(show?.url ?? p.image)} target="_blank" rel="noreferrer">
                    <img src={show?.url ?? p.image} alt={show ? `Portrait in progress by ${p.name}` : `Self-portrait by ${p.name}`} loading="lazy" className="aspect-[4/5] w-full object-cover" />
                  </a>
                  <figcaption className="space-y-1 p-3 text-sm">
                    <div className="font-medium">{p.name}</div>
                    <div className="text-xs text-muted-foreground">{p.country}{heat.phase === "before" ? "" : show ? ` · ${show.kind === "final" ? "final" : `photo ${show.slot}`}, ${new Date(show.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}` : " · no photo yet"}{res?.not_judged.includes(p.entry_id) ? " · no final photo, not judged" : ""}</div>
                    {res && heat.voting.on ? <div className="text-xs" data-pm-easel-votes>{votesFor(p.entry_id)} vote{votesFor(p.entry_id) === 1 ? "" : "s"}{res.total_votes ? ` (${Math.round((votesFor(p.entry_id) / res.total_votes) * 100)}%)` : ""}</div> : null}
                    {heat.voting.open ? (
                      heat.voting.signed_in ? (
                        heat.me?.entry_id === p.entry_id ? null :
                        <button type="button" className={mine ? btn : btnGhost} data-pm-vote={p.no} aria-pressed={mine} disabled={!!voteBusy || mine} onClick={() => vote(p.entry_id)}>{voteBusy === p.entry_id ? "Saving…" : mine ? "Your vote" : heat.voting.my_vote ? "Move my vote here" : "Vote"}</button>
                      ) : <Link to="/login" search={{ redirect: pmPath(season.slug, `heat=${heat.heat_no}`) }} className={btnGhost} data-pm-vote-signin>Sign in to vote</Link>
                    ) : null}
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </section>
      </main>
    </>
  );
}

function ShareButton({ no, name, title }: { no: number; name: string | null; title: string }) {
  const [done, setDone] = useState(false);
  const text = `${name ? `${name} has` : `Entry No. ${no} has`} entered ${title} on MyAfriArt.`;
  // The link keeps the competition being viewed, so a shared entry opens in the right competition.
  const entryUrl = () => `${window.location.origin}/portraitmasters${window.location.search}#entry-${no}`;
  const [wa, setWa] = useState("");
  useEffect(() => { setWa(waShare(`${text} Have a look and vote: ${entryUrl()}`)); }, [no, name, title]);
  const share = async () => {
    const url = entryUrl();
    try {
      if (navigator.share) { await navigator.share({ title, text, url }); return; }
      await navigator.clipboard.writeText(`${text} ${url}`);
      setDone(true);
      setTimeout(() => setDone(false), 2500);
    } catch { /* the person closed the share sheet */ }
  };
  return (
    <span className="inline-flex items-center gap-3">
      <button type="button" className="text-xs font-medium underline underline-offset-2" data-pm-share onClick={share}>{done ? "Link copied" : "Share"}</button>
      {wa ? <a className="text-xs font-medium underline underline-offset-2" data-pm-share-wa data-wa-share href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a> : null}
    </span>
  );
}

function Picture({ value, onChange, maxMb, name, disabled }: { value: string; onChange: (url: string) => void; maxMb: number; name: string; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setErr(""); setBusy(true);
    try { onChange(await pmUploadImage(f, maxMb)); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); if (ref.current) ref.current.value = ""; }
  };
  return (
    <div className="flex items-start gap-3" data-pm-picture={name}>
      {value ? <img src={value} alt="" className="h-28 w-24 flex-none rounded-md border border-border object-cover" /> : <div className="flex h-28 w-24 flex-none items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">No picture</div>}
      <div className="min-w-0 space-y-2">
        <label className={`${btnGhost} cursor-pointer`}>
          {busy ? "Uploading…" : value ? "Change picture" : "Choose picture"}
          <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy || disabled} onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        <p className="text-xs text-muted-foreground">JPG, PNG or WebP, up to {maxMb} MB. A clear, straight photo of the painting, with no frame or glare.</p>
        {err ? <p className="text-sm text-destructive" role="alert">{err}</p> : null}
      </div>
    </div>
  );
}

function EntryForm({ season, onBack, onChanged }: { season: PmPublicSeason; onBack: () => void; onChanged: () => void }) {
  const [acctEmail, setAcctEmail] = useState("");
  useEffect(() => { let on = true; supabase.auth.getSession().then(({ data }) => { if (on) setAcctEmail(data.session?.user?.email ?? ""); }).catch(() => {}); return () => { on = false; }; }, []);
  const s = season.settings;
  const qc = useQueryClient();
  const reg = s.registration;
  const eligible = s.eligibility.countries === "list" ? s.eligibility.country_list : season.africa;
  const [f, setF] = useState<PmEntryFields>(blankEntry());
  const [entry, setEntry] = useState<PmEntry | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [outside, setOutside] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const errRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let alive = true;
    if (!season.signed_in) { setLoaded(true); return; }
    pmMyEntry(season.id)
      .then((e) => {
        if (!alive) return;
        if (e) {
          const fields = entryToFields(e);
          while (fields.works.length < s.entry.works_required) fields.works.push({ image_url: "", title: "", medium: "", size: "", year: "" });
          setEntry(e); setF(fields); setOutside(!!fields.country && !season.africa.includes(fields.country));
        } else {
          const fields = blankEntry();
          for (let i = 0; i < s.entry.works_required; i++) fields.works.push({ image_url: "", title: "", medium: "", size: "", year: "" });
          setF(fields);
        }
      })
      .catch(() => undefined)
      .finally(() => alive && setLoaded(true));
    return () => { alive = false; };
    // Loaded once per season and sign-in. Re-loading on every refresh of the page data would overwrite what the artist is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [season.id, season.signed_in]);

  const set = <K extends keyof PmEntryFields>(k: K, v: PmEntryFields[K]) => setF((cur) => ({ ...cur, [k]: v }));
  const setWork = (i: number, patch: Partial<PmWork>) => setF((cur) => ({ ...cur, works: cur.works.map((w, j) => (j === i ? { ...w, ...patch } : w)) }));
  const words = wordCount(f.statement);
  const submitted = entry?.status === "submitted";
  const shown = (k: RegistrationKey): FieldMode => reg[k];
  const tag = (k: RegistrationKey) => (shown(k) === "required" ? "" : " (optional)");

  const save = async (submit: boolean) => {
    setErr(""); setNote(""); setBusy(submit ? "Sending your entry…" : "Saving…");
    try {
      const payload: PmEntryFields = { ...f, works: f.works.filter((w) => w.image_url || w.title) };
      const e = await pmSaveEntry(season.id, payload, submit);
      setEntry(e);
      setNote(e.status === "submitted" ? (submitted ? "Your changes are saved." : `Your entry is in. Your entry number is ${e.entry_no}.`) : "Saved. You can come back and finish it any time before entries close.");
      onChanged();
      void qc.invalidateQueries({ queryKey: ["pm", "gallery", season.id] });
      try { window.scrollTo({ top: 0 }); } catch { /* not essential */ }
    } catch (e) {
      setErr((e as Error).message);
      setTimeout(() => errRef.current?.scrollIntoView({ block: "center" }), 30);
    } finally { setBusy(""); }
  };

  const withdraw = async () => {
    if (!window.confirm("Withdraw your entry? You can enter again while entries are open.")) return;
    setErr(""); setBusy("Withdrawing…");
    try { await pmWithdrawEntry(season.id); setEntry(null); setNote("Your entry has been withdrawn."); onChanged(); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  };

  const head = (
    <>
      <PreviewNote season={season} />
      <div className="mx-auto max-w-2xl px-4 pt-8 sm:px-6">
        <button type="button" className="text-sm underline underline-offset-2" data-pm-back onClick={onBack}>← Back to {s.name}</button>
        <h1 className="mt-4 font-display text-3xl sm:text-4xl">{submitted ? "My entry" : `Enter ${s.name}`}</h1>
      </div>
    </>
  );

  if (!season.signed_in) {
    return (
      <>{head}
        <main className="mx-auto max-w-2xl px-4 pb-16 pt-6 sm:px-6" data-pm-signin>
          <div className="rounded-xl border border-border bg-card p-6">
            <p>Sign in, or create a free MyAfriArt account, to enter. Your entry is saved to your account so you can come back to it.</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link to="/login" search={{ redirect: pmPath(season.slug, "enter=true") }} className={btn}>Sign in to enter</Link>
              <Link to="/login" search={{ redirect: pmPath(season.slug, "enter=true"), mode: "signup" }} className={btnGhost}>Create an account</Link>
            </div>
          </div>
        </main>
      </>
    );
  }
  if (!loaded) return <>{head}<main className="mx-auto max-w-2xl px-4 py-8 sm:px-6"><p className="text-sm text-muted-foreground">Loading your entry…</p></main></>;
  if (entry?.status === "ineligible") {
    return <>{head}<main className="mx-auto max-w-2xl px-4 py-8 sm:px-6" data-pm-ineligible><p>Your entry was marked not eligible. Please contact MyAfriArt if you think that is wrong.</p></main></>;
  }
  if (!season.can_enter) {
    return (
      <>{head}
        <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6" data-pm-not-open>
          <p>{season.state === "closed" ? (submitted ? `Entries are closed. Your entry No. ${entry?.entry_no} is in and can no longer be changed.` : "Entries are closed.") : s.entry_opens_at ? `Entries open ${localDateTime(s.entry_opens_at)}.` : "Entries are not open yet."}</p>
        </main>
      </>
    );
  }

  return (
    <>{head}
      <main className="mx-auto max-w-2xl space-y-8 px-4 pb-20 pt-6 sm:px-6" data-pm-form>
        {note ? <p className="rounded-md border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status" data-pm-note>{note}</p> : null}
        {!season.email_confirmed ? (
          <p className="rounded-md border border-zinc-300 bg-zinc-50 px-4 py-3 text-sm text-zinc-900" data-pm-confirm-email>
            Your email address is not confirmed yet. You can fill in and save your entry now, and send it once you have used the link in the email we sent when you signed up.
          </p>
        ) : null}
        {submitted ? <p className="text-sm text-muted-foreground" data-pm-entry-no>Entry No. {entry?.entry_no}. You can change it until entries close{s.entry_closes_at ? ` on ${localDateTime(s.entry_closes_at)}` : ""}.</p> : (
          <p className="text-sm text-muted-foreground">{whoCanEnter(s, season.africa)}</p>
        )}

        <section className="space-y-4">
          <h2 className="font-display text-xl">About you</h2>
          <div><label className={label} htmlFor="pm-full">Full name</label><input id="pm-full" data-pm-field="full_name" className={`${input} mt-1`} maxLength={120} autoComplete="name" value={f.full_name} onChange={(e) => set("full_name", e.target.value)} /></div>
          {shown("artist_name") !== "off" ? <div><label className={label} htmlFor="pm-artist">Artist name{tag("artist_name")}</label><input id="pm-artist" data-pm-field="artist_name" className={`${input} mt-1`} maxLength={80} placeholder="The name you sign your work with" value={f.artist_name} onChange={(e) => set("artist_name", e.target.value)} /></div> : null}
          <div>
            <label className={label} htmlFor="pm-country">Country you live in</label>
            <select id="pm-country" data-pm-field="country" className={`${input} mt-1`} value={outside ? OUTSIDE : f.country}
              onChange={(e) => { if (e.target.value === OUTSIDE) { setOutside(true); set("country", ""); } else { setOutside(false); setF((cur) => ({ ...cur, country: e.target.value, heritage_country: "" })); } }}>
              <option value="">Choose a country</option>
              {eligible.map((c) => <option key={c} value={c}>{c}</option>)}
              {s.eligibility.diaspora ? <option value={OUTSIDE}>Another country (I have heritage in an eligible country)</option> : null}
            </select>
          </div>
          {outside ? (
            <>
              <div><label className={label} htmlFor="pm-country-other">Which country do you live in?</label><input id="pm-country-other" data-pm-field="country_other" className={`${input} mt-1`} maxLength={60} autoComplete="country-name" value={f.country} onChange={(e) => set("country", e.target.value)} /></div>
              <div>
                <label className={label} htmlFor="pm-heritage">Your African country of heritage</label>
                <select id="pm-heritage" data-pm-field="heritage_country" className={`${input} mt-1`} value={f.heritage_country} onChange={(e) => set("heritage_country", e.target.value)}>
                  <option value="">Choose a country</option>
                  {eligible.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </>
          ) : null}
          {shown("city") !== "off" ? <div><label className={label} htmlFor="pm-city">City{tag("city")}</label><input id="pm-city" data-pm-field="city" className={`${input} mt-1`} maxLength={80} value={f.city} onChange={(e) => set("city", e.target.value)} /></div> : null}
          {shown("phone") !== "off" ? <div><label className={label} htmlFor="pm-phone">Phone or WhatsApp{tag("phone")}</label><input id="pm-phone" data-pm-field="phone" type="tel" inputMode="tel" className={`${input} mt-1`} maxLength={30} autoComplete="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} /><p className="mt-1 text-xs text-muted-foreground">Used only to reach you about a heat. It is never shown.</p></div> : null}
          {acctEmail ? <div data-pm-account-email><span className={label}>Email</span><p className={`${input} mt-1 break-all bg-muted/40`}>{acctEmail}</p><p className="mt-1 text-xs text-muted-foreground">This is the email you signed in with, so there is nothing to type. We write to you here about your entry. It is never shown publicly.</p></div> : null}
          {shown("social") !== "off" ? <div><label className={label} htmlFor="pm-social">Instagram or other link{tag("social")}</label><input id="pm-social" data-pm-field="social" className={`${input} mt-1`} maxLength={200} value={f.social} onChange={(e) => set("social", e.target.value)} /></div> : null}
        </section>

        <section className="space-y-4">
          <h2 className="font-display text-xl">Your self-portrait</h2>
          <p className="text-sm text-muted-foreground">This is the work the judges score first. Paint or draw it by hand, in any medium.</p>
          <Picture name="self" value={f.self_portrait_url} onChange={(u) => set("self_portrait_url", u)} maxMb={s.entry.max_image_mb} disabled={!!busy} />
        </section>

        {s.entry.works_required > 0 || f.works.length > 0 ? (
          <section className="space-y-4" data-pm-works>
            <h2 className="font-display text-xl">{s.entry.works_required ? `${plural(s.entry.works_required, "other work")} of yours` : "Other works"}</h2>
            <p className="text-sm text-muted-foreground">Portraits are best, so the judges can see you are consistent.</p>
            {f.works.map((w, i) => (
              <div key={i} className="space-y-3 rounded-lg border border-border p-4" data-pm-work={i + 1}>
                <p className="text-sm font-medium">Work {i + 1}{i >= s.entry.works_required ? " (optional)" : ""}</p>
                <Picture name={`work-${i + 1}`} value={w.image_url} onChange={(u) => setWork(i, { image_url: u })} maxMb={s.entry.max_image_mb} disabled={!!busy} />
                <input aria-label={`Title of work ${i + 1}`} data-pm-work-title className={input} placeholder="Title" maxLength={120} value={w.title} onChange={(e) => setWork(i, { title: e.target.value })} />
                <div className="grid gap-3 sm:grid-cols-3">
                  <input aria-label={`Medium of work ${i + 1}`} className={input} placeholder="Medium, e.g. oil on canvas" maxLength={80} value={w.medium} onChange={(e) => setWork(i, { medium: e.target.value })} />
                  <input aria-label={`Size of work ${i + 1}`} className={input} placeholder="Size, e.g. 60 x 90 cm" maxLength={60} value={w.size} onChange={(e) => setWork(i, { size: e.target.value })} />
                  <input aria-label={`Year of work ${i + 1}`} className={input} placeholder="Year" inputMode="numeric" maxLength={4} value={w.year} onChange={(e) => setWork(i, { year: e.target.value.replace(/\D/g, "") })} />
                </div>
                {i >= s.entry.works_required ? <button type="button" className="text-xs underline" onClick={() => setF((cur) => ({ ...cur, works: cur.works.filter((_, j) => j !== i) }))}>Remove this work</button> : null}
              </div>
            ))}
            {f.works.length < 4 ? <button type="button" className={btnGhost} data-pm-add-work onClick={() => setF((cur) => ({ ...cur, works: [...cur.works, { image_url: "", title: "", medium: "", size: "", year: "" }] }))}>Add another work</button> : null}
          </section>
        ) : f.works.length < 4 ? (
          <section><button type="button" className={btnGhost} data-pm-add-work onClick={() => setF((cur) => ({ ...cur, works: [...cur.works, { image_url: "", title: "", medium: "", size: "", year: "" }] }))}>Add another work (optional)</button></section>
        ) : null}

        {shown("statement") !== "off" ? (
          <section className="space-y-2">
            <h2 className="font-display text-xl">About your work{tag("statement")}</h2>
            <textarea aria-label="Statement" data-pm-field="statement" className={`${input} min-h-36`} maxLength={1500} placeholder="Who you paint, and why. The judges read this, and it appears on your artist page." value={f.statement} onChange={(e) => set("statement", e.target.value)} />
            <p className={`text-xs ${words > 150 ? "font-semibold text-destructive" : "text-muted-foreground"}`} data-pm-words>{words} of 150 words</p>
          </section>
        ) : null}

        {shown("heard_from") !== "off" ? (
          <section><label className={label} htmlFor="pm-heard">How did you hear about {s.name}?{tag("heard_from")}</label><input id="pm-heard" data-pm-field="heard_from" className={`${input} mt-1`} maxLength={120} value={f.heard_from} onChange={(e) => set("heard_from", e.target.value)} /></section>
        ) : null}

        <section className="space-y-3" data-pm-declarations>
          <h2 className="font-display text-xl">Please confirm</h2>
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" data-pm-age className="mt-0.5 h-5 w-5 flex-none" checked={f.age_confirmed} onChange={(e) => set("age_confirmed", e.target.checked)} /><span>I am {s.eligibility.min_age} or over.</span></label>
          {DECLARATIONS.map((dcl) => (
            <label key={dcl.key} className="flex items-start gap-3 text-sm">
              <input type="checkbox" data-pm-declaration={dcl.key} className="mt-0.5 h-5 w-5 flex-none" checked={f.declarations[dcl.key]} onChange={(e) => set("declarations", { ...f.declarations, [dcl.key]: e.target.checked })} />
              <span>{dcl.text}</span>
            </label>
          ))}
        </section>

        {err ? <p ref={errRef} className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive" role="alert" data-pm-error>{err}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={btn} data-pm-submit disabled={!!busy} onClick={() => save(true)}>{busy || (submitted ? "Save my changes" : "Send my entry")}</button>
          {!submitted ? <button type="button" className={btnGhost} data-pm-save-draft disabled={!!busy} onClick={() => save(false)}>Save and finish later</button> : null}
          {entry && entry.status !== "withdrawn" ? <button type="button" className="text-sm underline underline-offset-2" data-pm-withdraw disabled={!!busy} onClick={withdraw}>Withdraw my entry</button> : null}
        </div>
        <p className="text-xs text-muted-foreground">Your phone number and email address are never shown publicly.</p>
      </main>
    </>
  );
}
