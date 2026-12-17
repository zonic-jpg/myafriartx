import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { SiteNav } from "@/components/SiteNav";
import { supabase } from "@/integrations/supabase/client";
import {
  DECLARATIONS, blankEntry, entryToFields, localDateTime, pmGallery, pmMyEntry, pmPublicSeason, pmSaveEntry, pmUploadImage,
  pmWithdrawEntry, wordCount, pmConfirmPlace, pmJudgeOverview, pmJudgeQueue, pmJudgeScore, pmMyPlace, pmPublicShortlist,
  type PmJudgeItem, type PmJudgeSeason,
  type FieldMode, type PmEntry, type PmEntryFields, type PmPublicSeason, type PmSettings, type PmWork, type RegistrationKey,
} from "@/lib/portraitmasters";

export const Route = createFileRoute("/portraitmasters")({
  component: PortraitMastersPage,
  validateSearch: (s: Record<string, unknown>): { enter?: boolean; judge?: boolean } => ({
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
  const { enter, judge } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: season, isLoading, isError, refetch } = useQuery({ queryKey: ["pm", "season"], queryFn: () => pmPublicSeason(null), staleTime: 30_000 });

  return (
    <div className="min-h-screen bg-background text-foreground" data-pm-page>
      <SiteNav tone="plain" />
      {judge ? (
        <JudgeRoom onBack={() => navigate({ search: {} })} />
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
      ) : enter ? (
        <EntryForm season={season} onBack={() => navigate({ search: {} })} onChanged={() => refetch()} />
      ) : (
        <Landing season={season} onEnter={() => navigate({ search: { enter: true } })} onJudge={() => navigate({ search: { judge: true } })} />
      )}
    </div>
  );
}

function PreviewNote({ season }: { season: PmPublicSeason }) {
  if (!season.preview) return null;
  return (
    <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900" data-pm-preview role="status">
      Draft preview. Only admins can see this page. Any entry made now is a test entry and is cleared when the season is published.
    </div>
  );
}

function whoCanEnter(s: PmSettings, africa: string[]): string {
  const where = s.eligibility.countries === "list" ? s.eligibility.country_list.join(", ") : `any of the ${africa.length} African countries`;
  const dia = s.eligibility.diaspora ? " Artists living elsewhere can enter if they have heritage in one of those countries." : "";
  return `Painters aged ${s.eligibility.min_age} or over who live in ${where}.${dia} One entry per artist. Entry is free.`;
}

function Landing({ season, onEnter, onJudge }: { season: PmPublicSeason; onEnter: () => void; onJudge: () => void }) {
  const s = season.settings;
  const d = s.derived;
  const { data: shortlist } = useQuery({ queryKey: ["pm", "shortlist", season.id], queryFn: () => pmPublicShortlist(season.id) });
  const { data: judging = [] } = useQuery({ queryKey: ["pm", "judging"], queryFn: () => pmJudgeOverview(), enabled: season.signed_in });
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
        {judging.length ? (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-sm" data-pm-judge-link>
            <span>You are on the judging panel{judging[0].scoring_open ? `: ${judging[0].done} of ${judging[0].total} entries scored.` : "."}</span>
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
      pmJudgeOverview().then((p) => { if (!alive) return; setPanels(p); setPanel(p.find((x) => x.scoring_open) ?? p[0] ?? null); }).catch((e) => alive && setErr((e as Error).message));
    }).catch(() => alive && setSignedIn(false));
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    let alive = true;
    setItems(null); setErr("");
    if (!panel || !panel.scoring_open) return;
    pmJudgeQueue(panel.season_id).then((q) => { if (!alive) return; setItems(q); const first = q.findIndex((x) => !x.scores && !x.conflict); setAt(first < 0 ? 0 : first); }).catch((e) => alive && setErr((e as Error).message));
    return () => { alive = false; };
  }, [panel]);
  const cur = items?.[at] ?? null;
  useEffect(() => { setDraft(cur?.scores && !cur.conflict ? { ...cur.scores } : {}); setSaved(""); setErr(""); }, [cur?.entry_id]); // eslint-disable-line react-hooks/exhaustive-deps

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
      await pmJudgeScore(cur.entry_id, conflict ? {} : draft, conflict);
      const next = items.map((x, i) => (i === at ? { ...x, scores: conflict ? {} : { ...draft }, conflict } : x));
      setItems(next);
      const todo = next.findIndex((x, i) => i > at && !x.scores && !x.conflict);
      const anyTodo = todo >= 0 ? todo : next.findIndex((x) => !x.scores && !x.conflict);
      if (anyTodo >= 0) { setAt(anyTodo); try { window.scrollTo({ top: 0 }); } catch { /* not essential */ } } else setSaved("Saved. You have scored every entry. You can still change a score until the shortlist is published.");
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
            className={`min-h-9 min-w-9 rounded border px-2 text-xs ${i === at ? "border-primary bg-primary text-primary-foreground" : x.conflict ? "border-amber-400 bg-amber-50" : x.scores ? "border-emerald-400 bg-emerald-50" : "border-border"}`}>{x.entry_no}</button>
        ))}
      </div>

      <section className="mt-6 space-y-4" data-pm-judge-entry={cur.entry_no}>
        <h2 className="font-display text-2xl">Entry No. {cur.entry_no}{cur.name ? ` · ${cur.name}` : ""}{cur.country ? ` · ${cur.country}` : ""}</h2>
        <a href={cur.self_portrait_url} target="_blank" rel="noreferrer"><img src={cur.self_portrait_url} alt={`Self-portrait, entry ${cur.entry_no}`} className="max-h-[70vh] w-full rounded-lg border border-border object-contain" /></a>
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

        {cur.mine ? <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-pm-judge-own>This is your own entry. Mark it as a conflict; the other judges score it.</p> : (
          <div className="space-y-4" data-pm-judge-criteria>
            {panel.criteria.map((c, i) => {
              const key = c.key ?? `c${i + 1}`;
              return (
                <fieldset key={key} className="space-y-2">
                  <legend className="text-sm font-medium">{c.label} <span className="text-muted-foreground">({c.weight}%)</span></legend>
                  <div className="flex flex-wrap gap-1">
                    {Array.from({ length: 10 }, (_, n) => n + 1).map((n) => (
                      <button key={n} type="button" aria-pressed={draft[key] === n} data-pm-score={`${key}-${n}`} disabled={busy} onClick={() => setDraft({ ...draft, [key]: n })}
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

function ShareButton({ no, name, title }: { no: number; name: string | null; title: string }) {
  const [done, setDone] = useState(false);
  const share = async () => {
    const url = `${window.location.origin}/portraitmasters#entry-${no}`;
    const text = `${name ? `${name} has` : `Entry No. ${no} has`} entered ${title} on MyAfriArt.`;
    try {
      if (navigator.share) { await navigator.share({ title, text, url }); return; }
      await navigator.clipboard.writeText(`${text} ${url}`);
      setDone(true);
      setTimeout(() => setDone(false), 2500);
    } catch { /* the person closed the share sheet */ }
  };
  return <button type="button" className="text-xs font-medium underline underline-offset-2" data-pm-share onClick={share}>{done ? "Link copied" : "Share"}</button>;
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
              <Link to="/login" search={{ redirect: "/portraitmasters?enter=true" }} className={btn}>Sign in to enter</Link>
              <Link to="/login" search={{ redirect: "/portraitmasters?enter=true", mode: "signup" }} className={btnGhost}>Create an account</Link>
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
          <p className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-pm-confirm-email>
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
