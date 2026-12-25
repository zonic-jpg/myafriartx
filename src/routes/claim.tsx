import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { SiteNav } from "@/components/SiteNav";
import {
  CURRENCIES, LOADER_MEDIA, MAX_WORKS, claimAccept, claimOptOut, claimPage, claimSubmit, claimView, mediumLabel, prepareImage, uploadIntake,
  type ClaimItem, type ClaimPage as ClaimPageData, type ClaimView,
} from "@/lib/artist-loader";
import { ArtistFocusProfile } from "@/components/ArtistFocusProfile";
import { ClaimAccount } from "@/components/ClaimAccount";

// The link walks the artist through four steps, one tab each.
type Tab = "profile" | "agreement" | "account" | "works";
const TABS: Tab[] = ["profile", "agreement", "account", "works"];
const TAB_WORDS: Record<Tab, string> = { profile: "Your profile", agreement: "Agreement", account: "Your account", works: "Add works" };

export const Route = createFileRoute("/claim")({
  head: () => ({ meta: [{ title: "Your page — MyAfriArt" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (s: Record<string, unknown>): { t?: string; tab?: Tab } => ({
    t: typeof s.t === "string" ? s.t : undefined,
    tab: TABS.includes(s.tab as Tab) ? (s.tab as Tab) : undefined,
  }),
  component: ClaimPage,
});

type Pick = { key: string; blob: Blob; preview: string; width: number; height: number; sharpness: number | null; title: string; medium: string; year: string; widthCm: string; heightCm: string; price: string; currency: string };
const STATEMENTS = [
  "I am the artist, or I am authorised to act for the artist.",
  "These works are the artist's own, and these photographs may be shown on MyAfriArt.",
  "I agree to MyAfriArt showing this page and these works. I can remove them at any time from this link.",
];
const STATUS_WORD: Record<string, string> = { draft: "With our team", approved: "Approved, going live soon", published: "Live on MyAfriArt", rejected: "Not accepted" };
const input = "w-full min-w-0 rounded-md border border-border bg-background px-3 py-2 text-sm";
const money = (i: ClaimItem) => (i.price ? `${i.currency} ${Number(i.price).toLocaleString()}` : "Price on request");

function ClaimPage() {
  const { t: token = "", tab: wanted } = Route.useSearch();
  const [page, setPage] = useState<ClaimPageData | null>(null);
  const [tab, setTab] = useState<Tab>("works");
  const [state, setState] = useState<"loading" | "missing" | "form" | "sent" | "gone">("loading");
  const [claim, setClaim] = useState<ClaimView | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);
  const [agree, setAgree] = useState<boolean[]>([false, false, false]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [confirmOut, setConfirmOut] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    if (!/^[0-9a-f]{64}$/.test(token)) { setState("missing"); return; }
    Promise.all([claimView(token), claimPage(token).catch(() => null)])
      .then(([c, p]) => {
        if (!alive) return;
        if (!c) return setState("missing");
        setClaim(c); setPage(p);
        if (c.status === "opted_out") return setState("gone");
        // A page set up in advance opens on the profile; a bare invitation opens on the works form, as before.
        setTab(p && wanted && (wanted !== "profile" || p.has_page) ? wanted : p?.has_page ? "profile" : "works");
        setState("form");
      })
      .catch(() => alive && setState("missing"));
    return () => { alive = false; };
  }, [token, wanted]);

  const refreshPage = async () => { try { setPage(await claimPage(token)); } catch { /* the page stays as it was */ } };
  const go = (t: Tab) => { setErr(""); setTab(t); try { window.scrollTo(0, 0); } catch { /* not essential */ } };
  const accept = async () => {
    setErr("");
    if (agree.some((a) => !a)) return setErr("Please confirm the three statements to continue.");
    if (name.trim().length < 2) return setErr("Please enter your name.");
    setBusy("Saving…");
    try { await claimAccept(token, name.trim()); await refreshPage(); go("account"); }
    catch (e) { setErr((e as Error).message || "That did not go through. Please try again."); }
    finally { setBusy(""); }
  };

  // How many works this artist may show: set by the team in Admin, and enforced by the database.
  const limit = typeof page?.limit === "number" && page.limit >= 1 ? page.limit : MAX_WORKS;
  const existing = (claim?.items ?? []).filter((i) => i.status !== "rejected");
  const rejected = (claim?.items ?? []).filter((i) => i.status === "rejected");
  const room = Math.max(0, limit - existing.length - picks.length);

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr(""); setBusy("Preparing your photos…");
    const next: Pick[] = [];
    let problem = "";
    for (const file of Array.from(files).slice(0, room)) {
      try {
        const p = await prepareImage(file);
        next.push({ key: Math.random().toString(36).slice(2, 9), blob: p.blob, preview: p.preview, width: p.width, height: p.height, sharpness: p.sharpness, title: "", medium: "", year: "", widthCm: "", heightCm: "", price: "", currency: "NGN" });
      } catch (e) { problem = (e as Error).message; }
    }
    if (files.length > room) problem = `You can show up to ${limit} works. The first ${room} were added.`;
    setPicks((p) => [...p, ...next]); setBusy(""); setErr(problem);
    if (fileRef.current) fileRef.current.value = "";
  };
  const setPick = (key: string, field: keyof Pick, value: string) => setPicks((ps) => ps.map((p) => (p.key === key ? { ...p, [field]: value } : p)));
  const dropPick = (key: string) => setPicks((ps) => ps.filter((p) => p.key !== key));

  const send = async () => {
    setErr("");
    if (!picks.length) return setErr("Add at least one photo of your work.");
    const bad = picks.findIndex((p) => p.title.trim().length < 2 || !p.medium);
    if (bad >= 0) return setErr(`Work ${bad + 1} needs a title and a medium.`);
    if (agree.some((a) => !a)) return setErr("Please confirm the three statements to continue.");
    if (name.trim().length < 2) return setErr("Please enter your name.");
    try {
      const items: Record<string, unknown>[] = [];
      for (let i = 0; i < picks.length; i++) {
        const p = picks[i];
        setBusy(`Sending photo ${i + 1} of ${picks.length}…`);
        const url = await uploadIntake(token, p.blob);
        items.push({ image_url: url, title: p.title.trim(), medium: p.medium, year: p.year.trim(), width_cm: p.widthCm.trim(), height_cm: p.heightCm.trim(), price: p.price.replace(/[^\d.]/g, ""), currency: p.currency, width: String(p.width), height: String(p.height), sharpness: p.sharpness == null ? "" : String(p.sharpness) });
      }
      setBusy("Finishing…");
      await claimSubmit(token, name.trim(), items, true);
      setPicks([]); setState("sent");
      try { window.scrollTo(0, 0); } catch { /* not essential */ }
    } catch (e) { setErr((e as Error).message || "That did not go through. Please try again."); }
    finally { setBusy(""); }
  };
  const optOut = async () => {
    setErr(""); setBusy("Removing your page…");
    try { await claimOptOut(token); setState("gone"); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); setConfirmOut(false); }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteNav tone="plain" />
      <main className={`mx-auto px-4 py-8 sm:px-6 ${state === "form" && tab === "profile" && page?.profile ? "max-w-6xl" : "max-w-2xl"}`} data-claim-state={state}>
        <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">MyAfriArt · your page</p>
        {state === "loading" && <p className="mt-4 text-sm text-muted-foreground">Opening your page…</p>}
        {state === "missing" && (<><h1 className="mt-2 font-display text-3xl">This link is not active</h1><p className="mt-3 text-sm text-muted-foreground">Please use the link exactly as it was sent to you, or ask the person who sent it for a new one.</p></>)}
        {state === "gone" && (<><h1 className="mt-2 font-display text-3xl">Your page has been removed</h1><p className="mt-3 text-sm text-muted-foreground">{claim?.artist ? `${claim.artist} is no longer shown on MyAfriArt through this link, and we will not contact you again.` : "We will not contact you again."}</p></>)}
        {state === "sent" && (<><h1 className="mt-2 font-display text-3xl">Thank you. Your works are with our team.</h1><p className="mt-3 text-sm leading-relaxed">A person on the MyAfriArt team checks every work before it is shown. Once that is done, {claim?.artist || "your page"} goes live. You can come back to this link at any time to add works or to remove your page.</p><a href={`/claim?t=${token}&tab=account`} className="mt-4 inline-flex min-h-11 items-center justify-center bg-primary px-5 text-sm font-semibold text-primary-foreground" data-claim-to-account>Set up my sign-in</a></>)}
        {state === "form" && claim && (
          <>
            <h1 className="mt-2 font-display text-3xl" data-claim-artist>{claim.artist}</h1>
            <p className="text-sm text-muted-foreground">{[claim.represented_by ? `Represented by ${claim.represented_by}` : null, claim.city, claim.country].filter(Boolean).join(" · ")}</p>
            {page && (
              <nav className="mt-5 flex flex-wrap gap-2 border-b border-border pb-3" aria-label="Steps" data-claim-tabs>
                {TABS.filter((t) => t !== "profile" || page.has_page).map((t, i) => (
                  <button key={t} type="button" data-claim-tab={t} aria-current={tab === t ? "step" : undefined} onClick={() => go(t)}
                    className={`min-h-10 border px-3 text-xs font-semibold uppercase tracking-wide ${tab === t ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted"}`}>
                    {i + 1}. {TAB_WORDS[t]}{t === "agreement" && page.consented ? " ✓" : ""}{t === "account" && page.mine ? " ✓" : ""}
                  </button>
                ))}
              </nav>
            )}

            {tab === "profile" && page?.profile && (
              <div className="mt-5" data-claim-panel="profile">
                <p className="mb-4 border border-border bg-muted/40 px-3 py-2 text-sm" data-claim-profile-note>
                  This is your page as collectors see it. {page.consented ? "You can change it from your account." : "If you are happy with it, the next step is the agreement."}
                </p>
                <ArtistFocusProfile artist={page.profile} focusLabel={null} website={null} editorialNote={false} />
                <button type="button" className="mt-6 inline-flex min-h-11 items-center justify-center bg-primary px-5 text-sm font-semibold text-primary-foreground" data-claim-next onClick={() => go(page.consented ? "account" : "agreement")}>
                  {page.consented ? "Go to my account" : "Read the agreement"}
                </button>
              </div>
            )}

            {tab === "agreement" && page && (
              <section className="mt-5 border border-border p-4 sm:p-5" data-claim-panel="agreement">
                <h2 className="font-display text-2xl">The agreement</h2>
                <p className="mt-2 text-sm leading-relaxed">Three simple terms. Your page is free, and you can remove it at any time.</p>
                {page.consented ? (
                  <>
                    <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm">{STATEMENTS.map((s) => <li key={s}>{s}</li>)}</ol>
                    <p className="mt-4 bg-muted px-3 py-2 text-sm" data-agree-done>
                      Accepted{page.consent_name ? ` by ${page.consent_name}` : ""}{page.consent_at ? ` on ${new Date(page.consent_at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}` : ""}.
                    </p>
                    <button type="button" className="mt-4 inline-flex min-h-11 items-center justify-center bg-primary px-5 text-sm font-semibold text-primary-foreground" data-agree-next onClick={() => go("account")}>Go to my account</button>
                  </>
                ) : (
                  <>
                    <div className="mt-3 space-y-2">
                      {STATEMENTS.map((s, i) => (
                        <label key={s} className="flex items-start gap-2 text-sm">
                          <input type="checkbox" className="mt-1 h-4 w-4" data-agree-tick={i + 1} checked={agree[i]} onChange={(e) => setAgree((a) => a.map((v, j) => (j === i ? e.target.checked : v)))} />
                          <span>{s}</span>
                        </label>
                      ))}
                    </div>
                    <input className={`${input} mt-4`} data-agree-name aria-label="Your name" placeholder="Your name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
                    {err ? <p className="mt-3 border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm" role="alert" data-agree-error>{err}</p> : null}
                    <button type="button" className="mt-3 min-h-11 w-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60 sm:w-auto" data-agree-accept disabled={!!busy} onClick={accept}>{busy || "I accept"}</button>
                  </>
                )}
              </section>
            )}

            {tab === "account" && page && (
              <ClaimAccount token={token} page={page} onChanged={refreshPage} onAgreement={() => go("agreement")} />
            )}

            {tab === "works" && (<div data-claim-panel="works">
            <p className="mt-3 text-sm leading-relaxed">Show up to {limit} works on MyAfriArt. It is free. Add photos, give each work a title and a medium, confirm they are yours, and approve. Our team checks and loads everything for you. Leave the price blank and buyers see "Price on request".</p>

            {existing.length > 0 && (
              <section className="mt-6 rounded-lg border border-border p-4">
                <h2 className="text-sm font-semibold">Already sent ({existing.length})</h2>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {existing.map((i) => (
                    <div key={i.id} className="text-xs" data-claim-item={i.id} data-claim-item-status={i.status}>
                      <img src={i.image_url} alt={i.title || "Your work"} loading="lazy" className="aspect-square w-full rounded-none border border-border object-cover" />
                      <p className="mt-1 font-medium [overflow-wrap:anywhere]">{i.title}</p>
                      <p className="text-muted-foreground">{[mediumLabel(i.medium), i.year, money(i)].filter(Boolean).join(" · ")}</p>
                      <p className="mt-0.5 font-medium">{STATUS_WORD[i.status] || i.status}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {rejected.length > 0 && (
              <section className="mt-4 rounded-lg border border-border p-4 text-sm" data-claim-rejected>
                <h2 className="text-sm font-semibold">Not accepted ({rejected.length})</h2>
                <ul className="mt-2 space-y-1 text-xs">{rejected.map((i) => <li key={i.id}><b>{i.title}</b>: {i.reject_reason || "Not suitable"}</li>)}</ul>
              </section>
            )}

            <section className="mt-6 rounded-lg border border-border p-4">
              <h2 className="text-sm font-semibold"><span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-none bg-primary text-xs text-primary-foreground">1</span>Add photos of your work</h2>
              <div className="mt-3 space-y-4">
                {picks.map((p, idx) => (
                  <div key={p.key} className="flex flex-col gap-3 rounded-md border border-border p-3 sm:flex-row" data-claim-pick={idx + 1}>
                    <img src={p.preview} alt={`Photo ${idx + 1}`} className="h-36 w-full rounded-none object-cover sm:w-32" />
                    <div className="grid flex-1 grid-cols-2 gap-2">
                      <input className={`${input} col-span-2`} data-claim-pick-title aria-label={`Title of work ${idx + 1}`} placeholder="Title of the work (needed)" maxLength={160} value={p.title} onChange={(e) => setPick(p.key, "title", e.target.value)} />
                      <select className={`${input} col-span-2`} data-claim-pick-medium aria-label={`Medium of work ${idx + 1}`} value={p.medium} onChange={(e) => setPick(p.key, "medium", e.target.value)}>
                        <option value="">Medium (needed)</option>
                        {LOADER_MEDIA.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                      </select>
                      <input className={input} aria-label="Year" placeholder="Year" maxLength={20} value={p.year} onChange={(e) => setPick(p.key, "year", e.target.value)} />
                      <div className="flex gap-2">
                        <input className={input} aria-label="Width in centimetres" placeholder="Width cm" inputMode="decimal" maxLength={8} value={p.widthCm} onChange={(e) => setPick(p.key, "widthCm", e.target.value.replace(/[^\d.]/g, ""))} />
                        <input className={input} aria-label="Height in centimetres" placeholder="Height cm" inputMode="decimal" maxLength={8} value={p.heightCm} onChange={(e) => setPick(p.key, "heightCm", e.target.value.replace(/[^\d.]/g, ""))} />
                      </div>
                      <input className={input} data-claim-pick-price aria-label="Price" placeholder="Price (optional)" inputMode="numeric" maxLength={14} value={p.price} onChange={(e) => setPick(p.key, "price", e.target.value.replace(/[^\d,.]/g, ""))} />
                      <select className={input} aria-label="Currency" value={p.currency} onChange={(e) => setPick(p.key, "currency", e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
                      <button type="button" className="col-span-2 w-fit text-xs underline" onClick={() => dropPick(p.key)}>Remove this photo</button>
                    </div>
                  </div>
                ))}
              </div>
              {room > 0 ? (
                <label className="mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-md border border-border px-4 py-2 text-sm font-medium">
                  {picks.length ? "Add more photos" : "Choose photos"}
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" data-claim-file disabled={!!busy} onChange={(e) => addFiles(e.target.files)} />
                </label>
              ) : <p className="mt-3 text-xs text-muted-foreground">You have reached {limit} works.</p>}
            </section>

            <section className="mt-4 rounded-lg border border-border p-4">
              <h2 className="text-sm font-semibold"><span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-none bg-primary text-xs text-primary-foreground">2</span>Confirm</h2>
              <div className="mt-3 space-y-2">
                {STATEMENTS.map((s, i) => (
                  <label key={i} className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1 h-4 w-4" data-claim-agree={i + 1} checked={agree[i]} onChange={(e) => setAgree((a) => a.map((v, j) => (j === i ? e.target.checked : v)))} />
                    <span>{s}</span>
                  </label>
                ))}
              </div>
            </section>

            <section className="mt-4 rounded-lg border border-border p-4">
              <h2 className="text-sm font-semibold"><span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-none bg-primary text-xs text-primary-foreground">3</span>Approve</h2>
              <input className={`${input} mt-3`} data-claim-name aria-label="Your name" placeholder="Your name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
              {err ? <p className="mt-3 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm" role="alert" data-claim-error>{err}</p> : null}
              <button type="button" className="mt-3 min-h-11 w-full rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60 sm:w-auto" data-claim-submit disabled={!!busy} onClick={send}>{busy || "Approve and send to MyAfriArt"}</button>
            </section>

            </div>)}

            <section className="mt-6 text-sm">
              {!confirmOut ? (
                <button type="button" className="text-xs text-muted-foreground underline" data-claim-optout onClick={() => setConfirmOut(true)}>Remove my page and do not contact me again</button>
              ) : (
                <div className="rounded-md border border-border p-3" data-claim-optout-box>
                  <p>This takes your page and every work loaded through this link off MyAfriArt, and we will not contact you again.</p>
                  <div className="mt-2 flex gap-3">
                    <button type="button" className="rounded-md border border-border px-3 py-1.5 text-sm font-medium" data-claim-optout-confirm disabled={!!busy} onClick={optOut}>Yes, remove my page</button>
                    <button type="button" className="text-sm underline" onClick={() => setConfirmOut(false)}>Keep my page</button>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
