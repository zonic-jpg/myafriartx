import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchPlan } from "@/lib/plan-settings";
import {
  CURRENCIES, LOADER_MEDIA, claimLink, isEmail, isPhone, loaderAddItems, loaderBulkInvite, loaderInvite, loaderOverview, loaderPublish,
  loaderRecordConsent, loaderRemove, loaderReview, loaderReviewAll, loaderSet, mailInvite, prepareImage, setInviteLimit, uploadIntake, waInvite,
  type LoaderClaim, type LoaderDraft, type LoaderOverview,
} from "@/lib/artist-loader";

const FLAG_WORDS: Record<string, string> = {
  no_title: "No title given", no_medium: "No medium given", no_price: "No price (shows as Price on request)", low_resolution: "Small picture",
  may_be_blurred: "May be blurred", size_unknown: "Picture size unknown", duplicate_title: "Same title as another work",
};
const STATUS_WORDS: Record<string, string> = { invited: "Invited", claimed: "Consent on record", live: "Live", opted_out: "Asked to be removed" };
const CONSENT_WORDS: Record<string, string> = { tap: "Approved by the artist on the claim page", reply: "Written reply, recorded by the owner", verbal: "Verbal yes, recorded by the owner" };
const HOW: [string, string][] = [["whatsapp_reply", "WhatsApp reply"], ["email_reply", "Email reply"], ["call", "Phone call"], ["in_person", "In person"]];
const REJECT_REASONS = [
  "The photo is blurred or too small to show the work well.",
  "This is not an artwork we can list.",
  "This work is already on your page.",
  "The work cannot be seen clearly in this photo.",
];
const input = "w-full min-w-0 rounded-md border border-border bg-background px-2 py-1.5 text-sm";
const btn = "inline-flex min-h-9 items-center rounded-md border border-border px-3 py-1.5 text-xs font-semibold disabled:opacity-50";
const btnPrimary = "inline-flex min-h-9 items-center rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50";
const chip = "mr-1 inline-block rounded-none border border-border bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide";
const when = (t: string | null) => (t ? new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

export function ArtistLoaderAdmin() {
  const [data, setData] = useState<LoaderOverview | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"queue" | "artists" | "controls">("queue");
  const [busy, setBusy] = useState(false);
  // The invitation quotes the free limit set under Pricing > Free and paid plan.
  const [, setQuoted] = useState(0);
  useEffect(() => { let on = true; fetchPlan().then((p) => { if (!on) return; setInviteLimit(p.free_items); setQuoted(p.free_items); }); return () => { on = false; }; }, []);
  const load = useCallback(async () => {
    try { setData(await loaderOverview()); setError(""); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const run = useCallback(async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try { await fn(); if (done) toast.success(done); await load(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }, [load]);
  const draftsBy = useMemo(() => {
    const m = new Map<number, LoaderDraft[]>();
    for (const d of data?.drafts ?? []) m.set(d.claim_id, [...(m.get(d.claim_id) ?? []), d]);
    return m;
  }, [data]);

  if (error) return <p className="text-sm text-muted-foreground" data-loader-error>{error}</p>;
  if (!data) return <p className="text-sm text-muted-foreground">Opening the loader…</p>;
  const queue = data.claims.filter((c) => (draftsBy.get(c.id) ?? []).some((d) => d.status === "draft" || d.status === "approved"));

  return (
    <section data-loader>
      <h2 className="font-display text-xl">Artist loader</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Invite an artist or gallery with a private link. They add their works and agree on their own page. A person here checks each work, then publishes. Nothing goes live without consent on record.</p>
      <div className="mt-4 flex flex-wrap gap-2" role="tablist">
        {([["queue", `Waiting for review (${queue.length})`], ["artists", `Artists (${data.claims.length})`], ["controls", "Limits and stop switch"]] as const).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} data-loader-tab={k} className={`${btn} ${tab === k ? "border-primary bg-primary text-primary-foreground" : ""}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <div className="mt-4">
        {tab === "queue" && (queue.length === 0
          ? <p className="text-sm text-muted-foreground" data-loader-empty>Nothing is waiting. Works appear here when an artist sends them from their link.</p>
          : queue.map((c) => <QueueClaim key={c.id} claim={c} drafts={draftsBy.get(c.id) ?? []} run={run} busy={busy} />))}
        {tab === "artists" && <Artists data={data} draftsBy={draftsBy} run={run} busy={busy} />}
        {tab === "controls" && <Controls data={data} run={run} busy={busy} />}
      </div>
    </section>
  );
}

type Run = (fn: () => Promise<unknown>, done?: string) => Promise<void>;

function QueueClaim({ claim, drafts, run, busy }: { claim: LoaderClaim; drafts: LoaderDraft[]; run: Run; busy: boolean }) {
  const open = drafts.filter((d) => d.status === "draft");
  const approved = drafts.filter((d) => d.status === "approved").length;
  const consented = !!claim.consent_at;
  return (
    <div className="mb-5 rounded-lg border border-border p-3" data-loader-claim={claim.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">{claim.artist}{claim.country ? `, ${claim.country}` : ""} <span className={chip}>{STATUS_WORDS[claim.status] ?? claim.status}</span>{claim.is_demo && <span className={chip}>Test</span>}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} data-loader-approve-all disabled={busy || open.length === 0} onClick={() => run(() => loaderReviewAll(claim.id), "Approved every work that has a title and a medium.")}>Approve all with a title and medium</button>
          <button type="button" className={btnPrimary} data-loader-publish disabled={busy || !consented || approved === 0 || claim.is_demo} onClick={() => run(() => loaderPublish(claim.id), "Published.")}>Publish approved ({approved})</button>
        </div>
      </div>
      {!consented && <p className="mt-1 text-xs text-muted-foreground" data-loader-no-consent>No consent on record yet, so these works cannot be published.</p>}
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {drafts.filter((d) => d.status === "draft" || d.status === "approved").map((d) => <DraftCard key={d.id} d={d} run={run} busy={busy} />)}
      </div>
    </div>
  );
}

function DraftCard({ d, run, busy }: { d: LoaderDraft; run: Run; busy: boolean }) {
  const [f, setF] = useState({ title: d.flags.includes("no_title") ? "" : d.title ?? "", medium: d.medium ?? "", year: d.year ?? "", width_cm: d.width_cm == null ? "" : String(d.width_cm), height_cm: d.height_cm == null ? "" : String(d.height_cm), price: d.price == null ? "" : String(d.price), currency: d.currency || "NGN" });
  const [reason, setReason] = useState(REJECT_REASONS[0]);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const fields = () => ({ ...f, title: f.title.trim() || (d.flags.includes("no_title") ? "" : d.title ?? "") });
  return (
    <div className="flex gap-3 rounded-md border border-border p-2" data-loader-draft={d.id} data-loader-draft-status={d.status}>
      <a href={d.image_url} target="_blank" rel="noreferrer" className="shrink-0"><img src={d.image_url} alt={d.title || "Draft work"} loading="lazy" className="h-28 w-24 rounded-none object-cover" /></a>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div>{d.status === "approved" && <span className={`${chip} border-primary`}>Approved</span>}{d.flags.map((x) => <span key={x} className={chip}>{FLAG_WORDS[x] ?? x}</span>)}</div>
        <input className={input} data-loader-draft-title aria-label="Title" placeholder={d.flags.includes("no_title") ? "Title (needed)" : "Title"} maxLength={160} value={f.title} onChange={(e) => set("title", e.target.value)} />
        <div className="grid grid-cols-2 gap-1.5">
          <select className={input} data-loader-draft-medium aria-label="Medium" value={f.medium} onChange={(e) => set("medium", e.target.value)}><option value="">Medium (needed)</option>{LOADER_MEDIA.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select>
          <input className={input} aria-label="Year" placeholder="Year" value={f.year} onChange={(e) => set("year", e.target.value)} />
          <input className={input} aria-label="Width in centimetres" placeholder="Width cm" value={f.width_cm} onChange={(e) => set("width_cm", e.target.value.replace(/[^\d.]/g, ""))} />
          <input className={input} aria-label="Height in centimetres" placeholder="Height cm" value={f.height_cm} onChange={(e) => set("height_cm", e.target.value.replace(/[^\d.]/g, ""))} />
          <input className={input} aria-label="Price" placeholder="Price (optional)" value={f.price} onChange={(e) => set("price", e.target.value.replace(/[^\d.]/g, ""))} />
          <select className={input} aria-label="Currency" value={f.currency} onChange={(e) => set("currency", e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={btnPrimary} data-loader-approve disabled={busy} onClick={() => run(() => loaderReview(d.id, "approve", fields()), "Approved.")}>Approve</button>
          <button type="button" className={btn} data-loader-save disabled={busy} onClick={() => run(() => loaderReview(d.id, "edit", fields()), "Saved.")}>Save</button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 overflow-hidden p-0.5">
          <select className={`${input} max-w-[14rem] overflow-hidden text-ellipsis`} aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)}>{REJECT_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
          <button type="button" className={btn} data-loader-reject disabled={busy} onClick={() => run(() => loaderReview(d.id, "reject", {}, reason), "Not accepted. The artist sees the reason on their page.")}>Do not accept</button>
        </div>
      </div>
    </div>
  );
}

function Artists({ data, draftsBy, run, busy }: { data: LoaderOverview; draftsBy: Map<number, LoaderDraft[]>; run: Run; busy: boolean }) {
  const [f, setF] = useState({ artist: "", represented_by: "", country: "", city: "", contact: "", source: "", demo: false });
  const [bulk, setBulk] = useState("");
  // A page already on the site (for example one we wrote up in advance) can be the page the link opens.
  type PageHit = { id: string; name: string; country: string | null; domicile_city: string | null; short_code: string | null };
  const [hits, setHits] = useState<PageHit[]>([]);
  const [page, setPage] = useState<PageHit | null>(null);
  useEffect(() => {
    const q = f.artist.trim().replace(/[%_,()]/g, " ");
    if (page || q.length < 3) { setHits([]); return; }
    let on = true;
    const timer = setTimeout(async () => {
      try {
        const { data } = await (supabase as any).from("artists").select("id,name,country,domicile_city,short_code").ilike("name", `%${q}%`).order("name").limit(5);
        if (on) setHits((data ?? []) as PageHit[]);
      } catch { if (on) setHits([]); }
    }, 350);
    return () => { on = false; clearTimeout(timer); };
  }, [f.artist, page]);
  const usePage = (h: PageHit) => { setPage(h); setHits([]); setF((cur) => ({ ...cur, artist: h.name, country: cur.country || h.country || "", city: cur.city || h.domicile_city || "" })); };
  const invite = () => run(async () => {
    const r = await loaderInvite({ ...f, artist_id: page?.id ?? null });
    if (r.blocked) throw new Error("That contact asked not to be contacted, so no invitation was made.");
    if (r.duplicate) throw new Error("That contact already has an invitation. It is in the list below.");
    setF({ artist: "", represented_by: "", country: "", city: "", contact: "", source: "", demo: false });
    setPage(null);
  }, "Invitation made. Send the link from the list below.");
  const bulkInvite = () => run(async () => {
    const rows = bulk.split(/\n+/).map((l) => l.split(",").map((x) => x.trim())).filter((p) => p[0] && p[0].length >= 2).map(([artist, country, city, contact]) => ({ artist, country, city, contact, source: "Pasted list" }));
    if (!rows.length) throw new Error("Paste one artist per line: name, country, city, contact.");
    const r = await loaderBulkInvite(rows);
    toast.success(`${r.added} added, ${r.duplicates} already invited, ${r.blocked} on the do-not-contact list, ${r.skipped} skipped.`);
    setBulk("");
  });
  return (
    <div>
      <div className="rounded-lg border border-border p-3" data-loader-invite>
        <p className="text-sm font-semibold">Invite an artist or gallery</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <input className={input} data-loader-invite-artist aria-label="Artist name" placeholder="Artist name (needed)" maxLength={120} value={f.artist} onChange={(e) => setF({ ...f, artist: e.target.value })} />
          <input className={input} aria-label="Represented by" placeholder="Gallery or agent (optional)" maxLength={120} value={f.represented_by} onChange={(e) => setF({ ...f, represented_by: e.target.value })} />
          <input className={input} data-loader-invite-contact aria-label="Contact" placeholder="WhatsApp number or email" maxLength={120} value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} />
          <input className={input} aria-label="Country" placeholder="Country" maxLength={60} value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} />
          <input className={input} aria-label="City" placeholder="City" maxLength={60} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
          <input className={input} aria-label="Where this lead came from" placeholder="Where this lead came from" maxLength={200} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />
        </div>
        {page ? (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs" data-loader-page-picked>
            <span className="border border-primary px-2 py-1 font-semibold">The link will open the page already on the site: {page.name}{page.short_code ? ` (${page.short_code})` : ""}</span>
            <button type="button" className="underline" data-loader-page-clear onClick={() => setPage(null)}>Not this page</button>
          </p>
        ) : hits.length > 0 ? (
          <div className="mt-2 text-xs" data-loader-page-hits>
            <p className="text-muted-foreground">Already on the site. Tap one so the link opens that page:</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {hits.map((h) => (
                <button key={h.id} type="button" className="border border-border px-2 py-1 hover:bg-muted" data-loader-page-pick onClick={() => usePage(h)}>
                  {h.name}{h.country ? ` · ${h.country}` : ""}{h.short_code ? ` (${h.short_code})` : ""}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button type="button" className={btnPrimary} data-loader-invite-go disabled={busy || f.artist.trim().length < 2} onClick={invite}>Make the invitation link</button>
          <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={f.demo} onChange={(e) => setF({ ...f, demo: e.target.checked })} /> This is a test (never published)</label>
        </div>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-xs font-semibold">Invite many at once</summary>
          <textarea className={`${input} mt-2 h-24`} data-loader-bulk aria-label="One artist per line" placeholder={"One artist per line: name, country, city, contact\nAda Obi, Nigeria, Lagos, 08031234567"} value={bulk} onChange={(e) => setBulk(e.target.value)} />
          <button type="button" className={`${btn} mt-2`} data-loader-bulk-go disabled={busy || !bulk.trim()} onClick={bulkInvite}>Make the links</button>
        </details>
      </div>
      <div className="mt-4 space-y-3">
        {data.claims.length === 0 && <p className="text-sm text-muted-foreground">No invitations yet.</p>}
        {data.claims.map((c) => <ClaimRow key={c.id} c={c} drafts={draftsBy.get(c.id) ?? []} isOwner={data.is_owner} run={run} busy={busy} />)}
      </div>
    </div>
  );
}

function ClaimRow({ c, drafts, isOwner, run, busy }: { c: LoaderClaim; drafts: LoaderDraft[]; isOwner: boolean; run: Run; busy: boolean }) {
  const [yes, setYes] = useState<{ who: string; how: string; note: string } | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const link = claimLink(c.token);
  const counts = { waiting: drafts.filter((d) => d.status === "draft").length, approved: drafts.filter((d) => d.status === "approved").length, live: drafts.filter((d) => d.status === "published").length };
  const copy = async () => { try { await navigator.clipboard.writeText(link); toast.success("Link copied."); } catch { toast.error("Your browser did not allow copying. Select the link and copy it."); } };
  const addWorks = (files: FileList | null) => run(async () => {
    if (!files?.length) return;
    const items: Record<string, unknown>[] = [];
    for (const file of Array.from(files).slice(0, 15)) {
      const p = await prepareImage(file); const url = await uploadIntake(c.token, p.blob); URL.revokeObjectURL(p.preview);
      items.push({ image_url: url, width: String(p.width), height: String(p.height), sharpness: p.sharpness == null ? "" : String(p.sharpness) });
    }
    const r = await loaderAddItems(c.id, items);
    if (fileRef.current) fileRef.current.value = "";
    toast.success(`${r.drafts} work(s) added to the review queue.`);
  });
  const active = c.status !== "opted_out";
  return (
    <div className="rounded-lg border border-border p-3 text-sm" data-loader-row={c.id} data-loader-row-status={c.status}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">{c.artist}{c.represented_by ? ` (${c.represented_by})` : ""} <span className={chip}>{STATUS_WORDS[c.status] ?? c.status}</span>{c.is_demo && <span className={chip}>Test</span>}</p>
        <p className="text-xs text-muted-foreground">{[c.city, c.country, c.contact, `invited ${when(c.created_at)}`].filter(Boolean).join(" · ")}</p>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {c.consent_at ? `${CONSENT_WORDS[c.consent_method ?? ""] ?? "Consent on record"}: ${c.consent_name ?? ""}, ${when(c.consent_at)}.` : "No consent on record yet."}{" "}
        {counts.waiting} waiting, {counts.approved} approved, {counts.live} live.{c.source ? ` Source: ${c.source}.` : ""}
        {c.artist_code ? <> <a className="underline" href={`/artist/${c.artist_code}`} target="_blank" rel="noreferrer">Open the artist page</a></> : null}
      </p>
      {active && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input className={`${input} max-w-xs text-xs`} readOnly aria-label="Private link" value={link} data-loader-link onFocus={(e) => e.currentTarget.select()} />
          <button type="button" className={btn} data-loader-copy onClick={copy}>Copy link</button>
          {isPhone(c.contact) && <a className={btn} data-loader-wa href={waInvite(c.contact!, c.artist, c.token)} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>}
          {isEmail(c.contact) && <a className={btn} data-loader-mail href={mailInvite(c.contact!, c.artist, c.token)}>Send by email</a>}
          {isOwner && !c.consent_at && <button type="button" className={btn} data-loader-consent-open onClick={() => setYes({ who: "", how: "whatsapp_reply", note: "" })}>Record a yes</button>}
          {c.consent_at && (
            <label className={`${btn} cursor-pointer`}>Add works for this artist
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" data-loader-add-works disabled={busy} onChange={(e) => addWorks(e.target.files)} />
            </label>
          )}
          <button type="button" className={`${btn} text-muted-foreground`} data-loader-remove-open onClick={() => setGone("")}>Take off the site</button>
        </div>
      )}
      {yes && (
        <div className="mt-2 grid gap-2 rounded-md border border-border p-2 sm:grid-cols-4" data-loader-consent>
          <input className={input} data-loader-consent-who aria-label="Who agreed" placeholder="Who agreed (needed)" maxLength={120} value={yes.who} onChange={(e) => setYes({ ...yes, who: e.target.value })} />
          <select className={input} aria-label="How they agreed" value={yes.how} onChange={(e) => setYes({ ...yes, how: e.target.value })}>{HOW.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <input className={input} aria-label="Note" placeholder="Note (optional)" maxLength={300} value={yes.note} onChange={(e) => setYes({ ...yes, note: e.target.value })} />
          <div className="flex gap-2">
            <button type="button" className={btnPrimary} data-loader-consent-save disabled={busy || yes.who.trim().length < 2} onClick={() => run(async () => { await loaderRecordConsent(c.id, yes); setYes(null); }, "Consent recorded.")}>Save</button>
            <button type="button" className={btn} onClick={() => setYes(null)}>Cancel</button>
          </div>
        </div>
      )}
      {gone !== null && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-border p-2" data-loader-remove>
          <span className="text-xs">This takes every work loaded through this link off the site and closes the link.</span>
          <input className={`${input} max-w-xs`} aria-label="Reason" placeholder="Reason (optional)" maxLength={300} value={gone} onChange={(e) => setGone(e.target.value)} />
          <button type="button" className={btn} data-loader-remove-go disabled={busy} onClick={() => run(async () => { await loaderRemove(c.id, gone); setGone(null); }, "Taken off the site.")}>Yes, take it off</button>
          <button type="button" className="text-xs underline" onClick={() => setGone(null)}>Cancel</button>
        </div>
      )}
    </div>
  );
}

function Controls({ data, run, busy }: { data: LoaderOverview; run: Run; busy: boolean }) {
  const s = data.settings;
  const [pub, setPub] = useState(String(s.daily_publish_cap));
  const [inv, setInv] = useState(String(s.daily_invite_cap));
  return (
    <div className="max-w-xl space-y-3 rounded-lg border border-border p-3 text-sm" data-loader-controls>
      <p><b>{data.published_today}</b> of {s.daily_publish_cap} works published today · <b>{data.invited_today}</b> of {s.daily_invite_cap} invitations made today.</p>
      <div className="flex flex-wrap items-center gap-3">
        <span className={chip} data-loader-paused={s.paused ? "yes" : "no"}>{s.paused ? "Loading is paused" : "Loading is running"}</span>
        <button type="button" className={btn} data-loader-pause disabled={busy} onClick={() => run(() => loaderSet({ paused: !s.paused }), s.paused ? "Loading is running again." : "Loading is paused.")}>{s.paused ? "Start again" : "Stop all loading"}</button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs">Works published a day<input className={`${input} mt-1`} inputMode="numeric" value={pub} onChange={(e) => setPub(e.target.value.replace(/\D/g, ""))} /></label>
        <label className="text-xs">Invitations a day<input className={`${input} mt-1`} inputMode="numeric" value={inv} onChange={(e) => setInv(e.target.value.replace(/\D/g, ""))} /></label>
      </div>
      <button type="button" className={btn} data-loader-limits disabled={busy || !pub || !inv} onClick={() => run(() => loaderSet({ publishCap: Number(pub), inviteCap: Number(inv) }), "Limits saved.")}>Save limits</button>
    </div>
  );
}
