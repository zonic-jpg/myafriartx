import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { PortraitMastersJudgingAdmin } from "@/components/admin/portraitmasters-judging-admin";
import { PortraitMastersHeatsAdmin } from "@/components/admin/portraitmasters-heats-admin";
import { PictureUpload } from "@/components/admin/PictureUpload";
import {
  REGISTRATION_LABELS, fromLocalInput, localDateTime, pmAdminClearTest, pmAdminEntries, pmAdminSaveSeason, pmAdminSeasons, pmAdminSetEntry, pmAdminSetStatus, toLocalInput,
  type FieldMode, type PmAdminEntry, type PmAdminSeason, type PmSettings, type RegistrationKey, type Sponsor,
} from "@/lib/portraitmasters";

const card = "space-y-4 rounded-lg border border-border bg-card p-5";
const input = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm";
const btn = "inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60";
const btnGhost = "inline-flex min-h-10 items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium disabled:opacity-60";
const STATUS_WORDS = { draft: "Draft: only admins can see it", published: "Published: the public can see it", closed: "Closed" } as const;

type Msg = { ok: boolean; text: string } | null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function getPath(o: Any, path: string): Any {
  return path.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
}
function withPath<T>(o: T, path: string, value: Any): T {
  const copy: Any = structuredClone(o);
  const keys = path.split(".");
  let at = copy;
  for (let i = 0; i < keys.length - 1; i++) { if (at[keys[i]] == null || typeof at[keys[i]] !== "object") at[keys[i]] = {}; at = at[keys[i]]; }
  at[keys[keys.length - 1]] = value;
  return copy;
}

// The field helpers live outside the page component on purpose: defined inside it they would be
// re-created on every keystroke and the box being typed in would lose its place.
const FormCtx = createContext<{ draft: PmSettings; set: (path: string, value: Any) => void } | null>(null);
function useForm() {
  const c = useContext(FormCtx);
  if (!c) throw new Error("Form field used outside the settings form");
  return c;
}

function Num({ path, label, min, max, hint, blankMeans }: { path: string; label: string; min: number; max: number; hint?: string; blankMeans?: string }) {
  const { draft, set } = useForm();
  const v = getPath(draft, path);
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <input className={`${input} mt-1`} inputMode="numeric" data-pm-set={path} value={v == null ? "" : String(v)} placeholder={blankMeans}
        onChange={(e) => { const t = e.target.value.replace(/[^\d]/g, ""); set(path, t === "" ? null : Number(t)); }} />
      <span className="mt-1 block text-xs text-muted-foreground">{hint ?? `${min} to ${max}`}</span>
    </label>
  );
}
function Txt({ path, label, max, area, hint }: { path: string; label: string; max: number; area?: boolean; hint?: string }) {
  const { draft, set } = useForm();
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      {area ? <textarea className={`${input} mt-1 min-h-28`} maxLength={max} data-pm-set={path} value={getPath(draft, path) ?? ""} onChange={(e) => set(path, e.target.value)} />
        : <input className={`${input} mt-1`} maxLength={max} data-pm-set={path} value={getPath(draft, path) ?? ""} onChange={(e) => set(path, e.target.value)} />}
      {hint ? <span className="mt-1 block text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}
function Toggle({ path, label, hint }: { path: string; label: string; hint?: string }) {
  const { draft, set } = useForm();
  return (
    <label className="flex items-start gap-3 text-sm">
      <input type="checkbox" className="mt-0.5 h-5 w-5 flex-none" data-pm-set={path} checked={!!getPath(draft, path)} onChange={(e) => set(path, e.target.checked)} />
      <span><span className="font-medium">{label}</span>{hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}</span>
    </label>
  );
}
function When({ path, label }: { path: string; label: string }) {
  const { draft, set } = useForm();
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <input type="datetime-local" className={`${input} mt-1`} data-pm-set={path} value={toLocalInput(getPath(draft, path))} onChange={(e) => set(path, fromLocalInput(e.target.value))} />
      <span className="mt-1 block text-xs text-muted-foreground">In your own time zone. Each visitor sees it in theirs.</span>
    </label>
  );
}
function PictureField({ path, label, hint }: { path: string; label: string; hint: string }) {
  const { draft, set } = useForm();
  const value: string = getPath(draft, path) ?? "";
  return (
    <div className="space-y-2 text-sm">
      <label className="block">
        <span className="font-medium">{label}</span>
        <input className={`${input} mt-1`} maxLength={500} placeholder="https://…" data-pm-set={path} value={value} onChange={(e) => set(path, e.target.value)} />
      </label>
      <PictureUpload value={value} onChange={(u) => set(path, u)} name={path} wide />
      <span className="block text-xs text-muted-foreground">{hint}</span>
    </div>
  );
}
function SponsorBox({ k, label }: { k: "title" | "peoples_choice"; label: string }) {
  const { draft, set } = useForm();
  const sp: Sponsor = draft.sponsors[k];
  const upd = (patch: Partial<NonNullable<Sponsor>>) => set(`sponsors.${k}`, { name: sp?.name ?? "", logo_url: sp?.logo_url ?? null, link: sp?.link ?? null, ...patch });
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      <input className={input} placeholder="Name (leave empty for none)" maxLength={80} data-pm-set={`sponsors.${k}.name`} value={sp?.name ?? ""} onChange={(e) => upd({ name: e.target.value })} />
      <input className={input} placeholder="Logo address (https://…), or choose a picture below" maxLength={500} value={sp?.logo_url ?? ""} onChange={(e) => upd({ logo_url: e.target.value })} />
      <PictureUpload value={sp?.logo_url ?? ""} onChange={(u) => upd({ logo_url: u || null })} name={`sponsors.${k}.logo_url`} />
      <input className={input} placeholder="Link (https://…)" maxLength={500} value={sp?.link ?? ""} onChange={(e) => upd({ link: e.target.value })} />
    </div>
  );
}

/**
 * Admin → Competitions. One form holds every parameter of a PortraitMasters season.
 * Nothing about a season is fixed in code; the database checks the numbers add up before it saves.
 */
export function PortraitMastersAdmin() {
  const [seasons, setSeasons] = useState<PmAdminSeason[] | null>(null);
  const [defaults, setDefaults] = useState<PmSettings | null>(null);
  const [africa, setAfrica] = useState<string[]>([]);
  const [sel, setSel] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<PmSettings | null>(null);
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [entries, setEntries] = useState<PmAdminEntry[] | null>(null);
  const [ver, setVer] = useState(0); // bumped when judging or the draw changes, so the control room below reloads

  const load = async (keep?: string | null) => {
    try {
      const r = await pmAdminSeasons();
      setSeasons(r.seasons); setDefaults(r.defaults); setAfrica(r.africa);
      const want = keep ?? sel;
      const pick = r.seasons.find((x) => x.id === want) ?? r.seasons[0] ?? null;
      if (pick) { setSel(pick.id); setDraft(structuredClone(pick.settings)); } else { setSel("new"); setDraft(structuredClone(r.defaults)); }
    } catch (e) { setSeasons([]); setMsg({ ok: false, text: (e as Error).message }); }
  };
  useEffect(() => { void load(); /* once */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const season = useMemo(() => (seasons ?? []).find((x) => x.id === sel) ?? null, [seasons, sel]);
  useEffect(() => {
    setEntries(null);
    if (!season) return;
    pmAdminEntries(season.id).then(setEntries).catch(() => setEntries([]));
  }, [season?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (path: string, value: Any) => setDraft((d) => (d ? withPath(d, path, value) : d));
  const choose = (id: string) => {
    setMsg(null);
    if (id === "new") { setSel("new"); setSlug(""); setDraft(defaults ? structuredClone(defaults) : null); return; }
    const s = (seasons ?? []).find((x) => x.id === id);
    if (s) { setSel(id); setDraft(structuredClone(s.settings)); }
  };

  const save = async () => {
    if (!draft) return;
    setBusy("save"); setMsg(null);
    try {
      const r = await pmAdminSaveSeason(sel === "new" ? null : sel, sel === "new" ? slug : null, draft);
      setMsg({ ok: true, text: sel === "new" ? "Season created as a draft. Only admins can see it until you publish." : "Saved. The public page shows the new settings straight away." });
      await load(r.id);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(""); }
  };
  const setStatus = async (status: "draft" | "published" | "closed") => {
    if (!season) return;
    const ask = status === "published" ? "Publish this season? The public will see the page, and artists can enter once the opening date arrives. Test entries are cleared."
      : status === "closed" ? "Close this season? Nobody will be able to enter or change an entry." : "Move this season back to draft? The public page will disappear.";
    if (!window.confirm(ask)) return;
    setBusy("status"); setMsg(null);
    try { await pmAdminSetStatus(season.id, status); setMsg({ ok: true, text: status === "published" ? "Published." : status === "closed" ? "Closed." : "Back in draft." }); await load(season.id); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(""); }
  };

  if (seasons === null) return <p className="text-sm text-muted-foreground">Loading competitions…</p>;
  if (!draft) return <p className="text-sm text-destructive">{msg?.text ?? "Competitions could not be loaded."}</p>;

  const heats = Number(getPath(draft, "structure.heats")) || 0, ppl = Number(getPath(draft, "structure.painters_per_heat")) || 0;
  const res = Number(getPath(draft, "structure.reserves_per_heat")) || 0, win = Number(getPath(draft, "advancing.winners_per_heat")) || 0, wild = Number(getPath(draft, "advancing.wildcards")) || 0;
  const pool = heats * win + wild;
  const weightSum = draft.judging.criteria.reduce((a, c) => a + (Number(c.weight) || 0), 0);

  return (
    <FormCtx.Provider value={{ draft, set }}>
    <div className="space-y-5" data-pm-admin>
      <div className={card}>
        <h3 className="font-display text-lg">Competitions: PortraitMasters</h3>
        <p className="text-sm text-muted-foreground">Every parameter of a season is set here. The system refuses numbers that do not add up, and a published season's entry terms can be relaxed but not tightened once artists have entered.</p>
        <p className="text-sm text-muted-foreground" data-pm-many-note>Several competitions can be published at the same time. Each one has its own page, its own entries, judges, heats and votes, and its own banner on the home page.</p>
        <div className="flex flex-wrap items-center gap-2">
          <select className={`${input} max-w-xs`} data-pm-season-select value={sel ?? ""} onChange={(e) => choose(e.target.value)}>
            {(seasons ?? []).map((s) => <option key={s.id} value={s.id}>{s.settings.name} ({s.status})</option>)}
            <option value="new">New season…</option>
          </select>
          {season ? <span className="rounded-none border border-border px-3 py-1 text-xs" data-pm-status={season.status}>{STATUS_WORDS[season.status]}</span> : null}
        </div>
        {sel === "new" ? (
          <label className="block max-w-sm text-sm">
            <span className="font-medium">Web name for the new season</span>
            <input className={`${input} mt-1`} data-pm-slug placeholder="portraitmasters-2027" maxLength={60} value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} />
            <span className="mt-1 block text-xs text-muted-foreground">Small letters, numbers and dashes. It cannot be changed later.</span>
          </label>
        ) : null}
        {season ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span data-pm-counts>{season.entries} entr{season.entries === 1 ? "y" : "ies"} received · {season.drafts} unfinished · {season.test_entries} test</span>
            <a href={`/portraitmasters?c=${encodeURIComponent(season.slug)}`} target="_blank" rel="noreferrer" className={btnGhost} data-pm-view-page>{season.status === "draft" ? "Preview the page" : "Open the public page"}</a>
            {season.status !== "published" ? <button type="button" className={btn} data-pm-publish disabled={!!busy} onClick={() => setStatus("published")}>Publish</button> : null}
            {season.status === "published" ? <button type="button" className={btnGhost} data-pm-close disabled={!!busy} onClick={() => setStatus("closed")}>Close the season</button> : null}
            {season.status !== "draft" ? <button type="button" className={btnGhost} data-pm-to-draft disabled={!!busy} onClick={() => setStatus("draft")}>Back to draft</button> : null}
          </div>
        ) : null}
        {msg ? <p className={`rounded-md border px-3 py-2 text-sm ${msg.ok ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-destructive/40 bg-destructive/10 text-destructive"}`} role={msg.ok ? "status" : "alert"} data-pm-admin-msg={msg.ok ? "ok" : "error"}>{msg.text}</p> : null}
      </div>

      <div className={card} data-pm-derived>
        <h4 className="font-display text-base">What these numbers produce</h4>
        <p className="text-sm">
          Shortlist: <b>{heats * ppl}</b> painters ({heats} × {ppl}). Reserves: <b>{heats * res}</b>.{" "}
          {draft.advancing.semi_final ? <>Semi-final: <b>{pool}</b> ({heats} × {win} winner{win === 1 ? "" : "s"} + {wild} wildcard{wild === 1 ? "" : "s"}). Finalists: <b>{draft.advancing.finalists ?? ""}</b>.</> : <>No semi-final. Final: <b>{pool}</b> painters.</>}
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className={card}>
          <h4 className="font-display text-base">Season</h4>
          <Txt path="name" label="Name" max={80} />
          <Txt path="tagline" label="Tagline" max={160} />
          <When path="entry_opens_at" label="Entries open" />
          <When path="entry_closes_at" label="Entries close" />
        </div>

        <div className={card}>
          <h4 className="font-display text-base">Landing page</h4>
          <Txt path="landing.headline" label="Headline" max={120} />
          <Txt path="landing.intro" label="Introduction" max={700} area />
          <Txt path="landing.dates_text" label="Dates line" max={200} hint="For example: Heats every Saturday in March 2027." />
          <PictureField path="landing.hero_image_url" label="Main picture" hint="Optional. Choose a picture from this device (JPG, PNG or WebP, up to 15 MB), or paste an address that starts with https://. Without it the page shows nine easels. Press Save afterwards." />
          <div className="space-y-2" data-pm-prizes-edit>
            <p className="text-sm font-medium">Prizes</p>
            {draft.landing.prizes.map((p, i) => (
              <div key={i} className="flex gap-2">
                <input className={input} placeholder="Prize, e.g. Winner" maxLength={80} value={p.label} onChange={(e) => set("landing.prizes", draft.landing.prizes.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <input className={input} placeholder="What they receive" maxLength={120} value={p.value} onChange={(e) => set("landing.prizes", draft.landing.prizes.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                <button type="button" className={btnGhost} aria-label="Remove prize" onClick={() => set("landing.prizes", draft.landing.prizes.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
            {draft.landing.prizes.length < 12 ? <button type="button" className={btnGhost} data-pm-add-prize onClick={() => set("landing.prizes", [...draft.landing.prizes, { label: "", value: "" }])}>Add a prize</button> : null}
          </div>
          <Txt path="landing.rules" label="Rules shown on the page" max={8000} area />
        </div>

        <div className={card}>
          <h4 className="font-display text-base">Who can enter</h4>
          <label className="flex items-center gap-3 text-sm"><input type="radio" name="pm-countries" className="h-5 w-5" data-pm-set="eligibility.countries.all" checked={draft.eligibility.countries === "all_africa"} onChange={() => set("eligibility.countries", "all_africa")} /><span>All {africa.length} African countries</span></label>
          <label className="flex items-center gap-3 text-sm"><input type="radio" name="pm-countries" className="h-5 w-5" data-pm-set="eligibility.countries.list" checked={draft.eligibility.countries === "list"} onChange={() => set("eligibility.countries", "list")} /><span>Only the countries I tick</span></label>
          {draft.eligibility.countries === "list" ? (
            <div className="grid max-h-64 grid-cols-2 gap-1 overflow-auto rounded-md border border-border p-3 text-sm" data-pm-country-list>
              {africa.map((c) => {
                const on = draft.eligibility.country_list.includes(c);
                return <label key={c} className="flex items-center gap-2"><input type="checkbox" checked={on} onChange={() => set("eligibility.country_list", on ? draft.eligibility.country_list.filter((x) => x !== c) : [...draft.eligibility.country_list, c])} />{c}</label>;
              })}
            </div>
          ) : null}
          <Toggle path="eligibility.diaspora" label="Diaspora artists may enter" hint="Artists living elsewhere, with heritage in an eligible country." />
          <Num path="eligibility.min_age" label="Minimum age" min={18} max={30} />
          <Num path="entry.works_required" label="Other works required besides the self-portrait" min={0} max={4} />
          <Num path="entry.max_image_mb" label="Largest picture, in MB" min={1} max={15} />
        </div>

        <div className={card} data-pm-registration>
          <h4 className="font-display text-base">Registration details</h4>
          <p className="text-xs text-muted-foreground">Always asked: full name, confirmed email, country, age confirmation, self-portrait and the four declarations. Fewer required details means more entries.</p>
          {(Object.keys(REGISTRATION_LABELS) as RegistrationKey[]).map((k) => (
            <label key={k} className="flex items-center justify-between gap-3 text-sm">
              <span>{REGISTRATION_LABELS[k]}</span>
              <select className={`${input} max-w-40`} data-pm-set={`registration.${k}`} value={draft.registration[k]} onChange={(e) => set(`registration.${k}`, e.target.value as FieldMode)}>
                <option value="required">Required</option><option value="optional">Optional</option><option value="off">Not asked</option>
              </select>
            </label>
          ))}
        </div>

        <div className={card}>
          <h4 className="font-display text-base">Structure</h4>
          <div className="grid gap-4 sm:grid-cols-2">
            <Num path="structure.heats" label="Number of heats" min={1} max={12} />
            <Num path="structure.painters_per_heat" label="Painters per heat" min={3} max={12} />
            <Num path="structure.sitters_per_heat" label="Sitters per heat" min={1} max={3} hint="1 to 3. Painters must split evenly between sitters." />
            <Num path="structure.reserves_per_heat" label="Reserves per heat" min={0} max={5} />
            <Num path="structure.max_per_country" label="Most painters from one country" min={1} max={144} hint="Leave empty for no limit." blankMeans="No limit" />
          </div>
        </div>

        <div className={card}>
          <h4 className="font-display text-base">Heat day</h4>
          <div className="grid gap-4 sm:grid-cols-2">
            <Num path="heat_day.painting_minutes" label="Painting time, in minutes" min={60} max={480} />
            <Num path="heat_day.break_every_minutes" label="Sitter rests every (minutes)" min={15} max={240} />
            <Num path="heat_day.break_minutes" label="Length of each rest (minutes)" min={0} max={30} />
            <Num path="heat_day.photo_interval_minutes" label="Progress photo every (minutes)" min={15} max={240} />
          </div>
          <Toggle path="streaming.on" label="Live streaming" hint="Off: heats run on the clock and progress photos alone. Each heat can also be switched separately later." />
        </div>

        <div className={card}>
          <h4 className="font-display text-base">Who goes through</h4>
          <div className="grid gap-4 sm:grid-cols-2">
            <Num path="advancing.winners_per_heat" label="Winners per heat" min={1} max={3} />
            <Num path="advancing.wildcards" label="Judges' wildcards" min={0} max={12} />
          </div>
          <Toggle path="advancing.semi_final" label="Hold a semi-final" hint="Off: all heat winners and wildcards go straight to the final." />
          {draft.advancing.semi_final ? <Num path="advancing.finalists" label="Finalists" min={2} max={12} hint={`Must be fewer than the semi-final field (${pool}).`} /> : null}
        </div>

        <div className={card} data-pm-judging>
          <h4 className="font-display text-base">Judging</h4>
          <Num path="judging.judges" label="Number of judges" min={3} max={7} />
          <Toggle path="judging.names_hidden" label="Hide names and countries from judges at the entry stage" />
          <p className="text-sm font-medium">Criteria and weights</p>
          {draft.judging.criteria.map((c, i) => (
            <div key={i} className="flex gap-2">
              <input className={input} maxLength={60} aria-label={`Criterion ${i + 1}`} data-pm-criterion-label value={c.label} onChange={(e) => set("judging.criteria", draft.judging.criteria.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input className={`${input} max-w-20`} inputMode="numeric" aria-label={`Weight of criterion ${i + 1}`} data-pm-criterion-weight value={String(c.weight ?? "")} onChange={(e) => set("judging.criteria", draft.judging.criteria.map((x, j) => (j === i ? { ...x, weight: Number(e.target.value.replace(/\D/g, "")) || 0 } : x)))} />
              <button type="button" className={btnGhost} aria-label="Remove criterion" disabled={draft.judging.criteria.length <= 2} onClick={() => set("judging.criteria", draft.judging.criteria.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
          <p className={`text-sm ${weightSum === 100 ? "text-muted-foreground" : "font-semibold text-destructive"}`} data-pm-weight-sum>The weights add up to {weightSum}. They must add up to 100.</p>
          {draft.judging.criteria.length < 6 ? <button type="button" className={btnGhost} onClick={() => set("judging.criteria", [...draft.judging.criteria, { label: "", weight: 0 }])}>Add a criterion</button> : null}
        </div>

        <div className={card}>
          <h4 className="font-display text-base">Votes, auction, wall and gallery</h4>
          <Toggle path="voting.on" label="People's Choice vote" hint="One vote per member per heat, counted by the database." />
          {draft.voting.on ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Num path="voting.opens_after_start_minutes" label="Voting opens (minutes after the start)" min={0} max={480} />
              <Num path="voting.closes_after_bell_minutes" label="Voting closes (minutes after the bell)" min={0} max={1440} />
            </div>
          ) : null}
          <Toggle path="auction.auto_lots" label="Create auction lots automatically after each heat" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Num path="auction.starting_bid_ngn" label="Starting bid, in ₦" min={0} max={1000000000} hint="Leave empty to set it per lot." blankMeans="Set per lot" />
            <Num path="auction.days_open" label="Days each lot stays open" min={1} max={30} />
          </div>
          <Toggle path="wall.on" label="Paint-along wall" />
          <Toggle path="wall.moderated" label="Check wall posts before they show" />
          <Toggle path="gallery.on" label="Show the entries gallery on the public page" />
          <Toggle path="gallery.show_names" label="Show artists' names in the gallery" hint="Off: entries appear by number only until the shortlist." />
        </div>

        <div className={card}>
          <h4 className="font-display text-base">Sponsors</h4>
          <SponsorBox k="title" label="Title sponsor" />
          <SponsorBox k="peoples_choice" label="People's Choice sponsor" />
          <p className="text-xs text-muted-foreground">Heat sponsors and the MyYanga brand dressing each sitter are set on each heat, in the next phase.</p>
        </div>
      </div>

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t border-border bg-background/95 py-3">
        <button type="button" className={btn} data-pm-save disabled={!!busy || (sel === "new" && slug.length < 3)} onClick={save}>{busy === "save" ? "Saving…" : sel === "new" ? "Create the season" : "Save settings"}</button>
        {msg && !msg.ok ? <span className="text-sm text-destructive">{msg.text}</span> : null}
      </div>

      {season ? (
        <div className={card} data-pm-entries>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display text-base">Entries received{entries ? ` (${entries.length})` : ""}</h4>
            {season.test_entries > 0 ? <button type="button" className={btnGhost} data-pm-clear-test disabled={!!busy} onClick={async () => { if (!window.confirm("Clear all test entries for this season? Real entries are not touched.")) return; setBusy("clear"); try { const r = await pmAdminClearTest(season.id); setMsg({ ok: true, text: `${r.cleared} test entr${r.cleared === 1 ? "y" : "ies"} cleared.` }); await load(season.id); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(""); } }}>Clear test entries</button> : null}
          </div>
          {entries === null ? <p className="text-sm text-muted-foreground">Loading entries…</p> : entries.length === 0 ? <p className="text-sm text-muted-foreground">No entries yet.</p> : (
            <div className="space-y-3">
              {entries.map((e) => (
                <div key={e.id} className="flex flex-wrap gap-3 rounded-md border border-border p-3 text-sm" data-pm-entry={e.entry_no ?? ""} data-pm-entry-status={e.status}>
                  <div className="flex gap-1">
                    {[e.self_portrait_url, ...e.works.map((w) => w.image_url)].filter(Boolean).map((u, i) => <a key={i} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" loading="lazy" className="h-20 w-16 rounded-none border border-border object-cover" /></a>)}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-medium">No. {e.entry_no} · {e.artist_name || e.full_name}{e.is_test ? " · TEST" : ""}</p>
                    <p className="text-xs text-muted-foreground">{[e.full_name, e.country, e.heritage_country ? `heritage ${e.heritage_country}` : null, e.city, e.email, e.phone].filter(Boolean).join(" · ")}</p>
                    <p className="text-xs text-muted-foreground">Sent {localDateTime(e.submitted_at)} · {e.status === "submitted" ? "Eligible" : e.status === "ineligible" ? `Not eligible: ${e.admin_note ?? ""}` : "Withdrawn by the artist"}</p>
                    {e.statement ? <p className="text-xs">{e.statement}</p> : null}
                  </div>
                  <div>
                    {e.status === "submitted" ? <button type="button" className={btnGhost} data-pm-entry-ineligible disabled={!!busy} onClick={async () => { const why = window.prompt("Why is this entry not eligible? The reason is kept on record."); if (!why) return; try { await pmAdminSetEntry(e.id, "ineligible", why); setEntries(await pmAdminEntries(season.id)); await load(season.id); } catch (x) { setMsg({ ok: false, text: (x as Error).message }); } }}>Mark not eligible</button> : null}
                    {e.status === "ineligible" ? <button type="button" className={btnGhost} data-pm-entry-restore disabled={!!busy} onClick={async () => { try { await pmAdminSetEntry(e.id, "submitted", null); setEntries(await pmAdminEntries(season.id)); await load(season.id); } catch (x) { setMsg({ ok: false, text: (x as Error).message }); } }}>Restore</button> : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
      {season ? <PortraitMastersJudgingAdmin season={season} onChanged={() => { setVer((v) => v + 1); void load(season.id); }} /> : null}
      {season ? <PortraitMastersHeatsAdmin key={`${season.id}:${ver}`} season={season} /> : null}
    </div>
    </FormCtx.Provider>
  );
}
