import { createFileRoute, Link } from "@tanstack/react-router";
import { ArtistSaves } from "@/components/later/ArtistSaves";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { SiteNav } from "@/components/SiteNav";
import { publicMessage } from "@/lib/public-message";
import { AFRICA, africanCountry } from "@/lib/countries";
import { MEDIA } from "@/lib/mediums";
import { claimJoin } from "@/lib/artist-loader";
import { fetchPlan } from "@/lib/plan-settings";
import { fetchMyArtistProfile, saveMyArtistProfile, saveMyArtistPage, uploadMyPortrait, type ArtistProfile } from "@/lib/artist-account";
import { InsightsReport } from "@/components/insights/InsightsReport";
import { PlanCompare } from "@/components/insights/PlanCompare";
import { artistReportConfig, artistPlanCompare } from "@/lib/artist-report";
import { artistListBanks, artistCheckPayoutAccount, artistSavePayoutAccount } from "@/lib/subaccounts.functions";

const ARTIST_REPORT = artistReportConfig();

export const Route = createFileRoute("/artist-account")({
  head: () => ({ meta: [{ title: "My artist profile — MyAfriArt" }] }),
  component: ArtistAccountPage,
});

const input = "mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const label = "block text-sm font-medium";
const card = "mt-6 rounded-lg border border-border bg-card p-5";
const solid = "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50";
const ghost = "inline-flex min-h-11 items-center justify-center rounded-md border border-border px-5 text-sm hover:bg-muted disabled:opacity-50";

const STATUS: Record<string, string> = { pending: "Waiting for review", approved: "Approved, on the site", rejected: "Not accepted" };
const day = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};
// The site's own wording for errors: a dropped connection or an expired sign-in reads the same in every browser.
const errText = (e: unknown, fallback: string) => publicMessage(e, fallback);

function ArtistAccountPage() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [meta, setMeta] = useState<{ name: string; country: string; claim: string }>({ name: "", country: "", claim: "" });
  useEffect(() => {
    let on = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!on) return;
      setAuthed(!!data.session);
      const m = (data.session?.user?.user_metadata ?? {}) as Record<string, unknown>;
      setMeta({
        name: typeof m.artist_name === "string" ? m.artist_name : "",
        country: typeof m.artist_country === "string" ? m.artist_country : "",
        claim: typeof m.claim_token === "string" && /^[0-9a-f]{64}$/.test(m.claim_token) ? m.claim_token : "",
      });
    });
    return () => {
      on = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <SiteNav tone="plain" />
      <main className="mx-auto max-w-2xl px-6 py-10" data-artist-account>
        <h1 className="font-display text-3xl">My artist profile</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your details are kept once here and used on every piece you upload, so you never type them again.
        </p>
        {authed === null ? <p className="mt-6 text-sm text-muted-foreground">Loading…</p> : null}
        {authed === false ? (
          <section className={card} data-artist-signin>
            <p className="font-medium">Sign in to set up your artist profile.</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link to="/login" search={{ redirect: "/artist-account" }} className={solid}>Sign in</Link>
              <Link to="/login" search={{ redirect: "/artist-account", mode: "signup" }} className={ghost}>Create an account</Link>
            </div>
          </section>
        ) : null}
        {authed ? <Inner seed={meta} /> : null}
      </main>
    </div>
  );
}

function ChangePassword() {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (a.length < 8) return setMsg({ ok: false, text: "Choose a password of at least 8 characters." });
    if (a !== b) return setMsg({ ok: false, text: "The two passwords do not match." });
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: a });
      if (error) throw error;
      setA(""); setB("");
      setMsg({ ok: true, text: "Your password is changed." });
    } catch (x) {
      setMsg({ ok: false, text: errText(x, "Your password could not be changed. Please try again.") });
    } finally { setBusy(false); }
  };
  return (
    <form className={card} onSubmit={save} data-artist-password noValidate>
      <p className="font-medium">Change my password</p>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor="aa-pw">New password</label>
          <input id="aa-pw" className={input} type="password" autoComplete="new-password" minLength={8} maxLength={72} data-pw-new value={a} onChange={(e) => setA(e.target.value)} />
        </div>
        <div>
          <label className={label} htmlFor="aa-pw2">New password again</label>
          <input id="aa-pw2" className={input} type="password" autoComplete="new-password" minLength={8} maxLength={72} data-pw-again value={b} onChange={(e) => setB(e.target.value)} />
        </div>
      </div>
      {msg ? <p className={`mt-3 text-sm ${msg.ok ? "" : "text-destructive"}`} role={msg.ok ? "status" : "alert"} data-pw-msg>{msg.text}</p> : null}
      <button type="submit" className={`${solid} mt-4`} disabled={busy || !a} data-pw-save>{busy ? "Saving…" : "Change password"}</button>
    </form>
  );
}

function Inner({ seed }: { seed: { name: string; country: string; claim: string } }) {
  const [profile, setProfile] = useState<ArtistProfile | null | undefined>(undefined);
  const [f, setF] = useState({ name: "", country: "", city: "", medium: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // The free-and-paid table follows the plan the team set in Admin.
  const [plans, setPlans] = useState(() => artistPlanCompare());
  useEffect(() => { let on = true; fetchPlan().then((p) => on && setPlans(artistPlanCompare(p))); return () => { on = false; }; }, []);

  const load = useCallback(async () => {
    try {
      let p = await fetchMyArtistProfile();
      // A sign-in created from the artist's private link joins their page the first time they arrive here.
      if (!p?.linked && seed.claim) {
        try {
          const r = await claimJoin(seed.claim);
          if (r.linked) { p = await fetchMyArtistProfile(); toast.success("Your sign-in now manages your page."); }
        } catch { /* the link may be closed or the page already has an owner: the account still works */ }
      }
      setProfile(p);
      if (p) setF({ name: p.artist_name, country: africanCountry(p.country) ?? "", city: p.city ?? "", medium: p.medium ?? "", website: p.website ?? "" });
      else setF((cur) => ({ ...cur, name: cur.name || seed.name, country: cur.country || (africanCountry(seed.country) ?? "") }));
    } catch {
      setProfile(null);
      setProblem("Your profile could not be loaded. Please refresh the page.");
    }
  }, [seed.name, seed.country, seed.claim]);
  useEffect(() => {
    (() => {
      void load();
    })();
  }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setProblem("");
    if (f.name.trim().length < 2) return setProblem("Enter the name you sign your work with.");
    if (!f.country) return setProblem("Choose your country.");
    setBusy(true);
    const r = await saveMyArtistProfile({ name: f.name, country: f.country, city: f.city, medium: f.medium || null, website: f.website || null });
    setBusy(false);
    if (!r.ok) return setProblem(r.message || "Your details could not be saved. Please try again.");
    toast.success(r.name_locked ? "Saved. Your artist name stays as it is on your public page." : "Your artist details are saved.");
    await load();
  };

  if (profile === undefined) return <p className="mt-6 text-sm text-muted-foreground">Loading…</p>;
  const locked = !!profile?.linked;

  return (
    <>
      <form className={card} onSubmit={save} data-artist-form>
        <p className="font-medium">Your details</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={label} htmlFor="aa-name">Artist name</label>
            <input id="aa-name" className={input} data-artist-name value={f.name} disabled={locked} maxLength={160}
              onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="The name you sign your work with" />
            {locked ? (
              <p className="mt-1 text-xs text-muted-foreground" data-artist-name-locked>
                This is the name on your public page. To change it, write to info@zonicme.com.ng.
              </p>
            ) : null}
          </div>
          <div>
            <label className={label} htmlFor="aa-country">Country</label>
            <select id="aa-country" className={input} data-artist-country value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}>
              <option value="">Choose a country</option>
              {AFRICA.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="aa-city">City <span className="font-normal text-muted-foreground">(optional)</span></label>
            <input id="aa-city" className={input} data-artist-city value={f.city} maxLength={120} onChange={(e) => setF({ ...f, city: e.target.value })} />
          </div>
          <div>
            <label className={label} htmlFor="aa-medium">What you mostly work in <span className="font-normal text-muted-foreground">(optional)</span></label>
            <select id="aa-medium" className={input} data-artist-medium value={f.medium} onChange={(e) => setF({ ...f, medium: e.target.value })}>
              <option value="">Choose one</option>
              {MEDIA.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="aa-site">A page about you <span className="font-normal text-muted-foreground">(optional)</span></label>
            <input id="aa-site" className={input} data-artist-website value={f.website} maxLength={300} inputMode="url"
              onChange={(e) => setF({ ...f, website: e.target.value })} placeholder="https://" />
          </div>
        </div>
        {problem ? <p className="mt-3 text-sm text-destructive" role="alert" data-artist-problem>{problem}</p> : null}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="submit" className={solid} disabled={busy} data-artist-save>{busy ? "Saving…" : profile ? "Save changes" : "Save my details"}</button>
          {profile ? <Link to="/submit" className={ghost}>Upload a piece</Link> : null}
          {profile?.artist_code ? <Link to="/artist/$code" params={{ code: profile.artist_code }} className="text-sm underline underline-offset-2">See my public page</Link> : null}
        </div>
      </form>

      {profile?.linked ? (
        <section className={card} data-artist-report>
          <div className="rounded-lg bg-white p-2 text-black sm:p-3"><InsightsReport config={ARTIST_REPORT} /></div>
        </section>
      ) : null}
      {profile?.linked ? <ArtistSaves /> : null}
      <section className={card} data-artist-plans id="plans">
        <div className="rounded-lg bg-white p-2 text-black sm:p-3"><PlanCompare config={plans} /></div>
      </section>
      {profile?.linked && profile.page ? <PublicPage key={`${profile.page.pending_status}-${profile.page.pending_at}`} profile={profile} onSaved={load} /> : null}
      {profile ? <Uploads profile={profile} /> : null}
      {profile ? <Payout profile={profile} onSaved={load} /> : null}
      <section className={card} data-artist-alerts>
        <p className="font-medium">Events and opportunities</p>
        <p className="mt-1 text-sm text-muted-foreground">Choose what you want to hear about: exhibitions, open calls, auctions and sales.</p>
        <Link to="/notify" className={`${ghost} mt-4`} data-artist-alerts-go>Choose my alerts</Link>
      </section>
      <ChangePassword />
    </>
  );
}

/** The artist's own public page: About text and portrait. A change goes to the team first, then shows on the page. */
function PublicPage({ profile, onSaved }: { profile: ArtistProfile; onSaved: () => void }) {
  const page = profile.page!;
  const open = page.pending_status === "waiting" || page.pending_status === "declined";
  const [bio, setBio] = useState<string>((open ? page.pending_bio : null) ?? page.bio ?? "");
  const [pic, setPic] = useState<string | null>(open ? page.pending_portrait_url : null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const textChanged = bio.trim() !== (page.bio ?? "").trim();
  const changed = textChanged || !!pic;

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setMsg({ ok: true, text: "Uploading your picture…" });
    try {
      setPic(await uploadMyPortrait(file));
      setMsg({ ok: true, text: "Picture uploaded. Press Send for review to ask for it on your page." });
    } catch (x) {
      setMsg({ ok: false, text: errText(x, "The picture did not upload. Please try again.") });
    }
    setBusy(false);
  };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bio.length > 4000) return setMsg({ ok: false, text: "The About text can be up to 4,000 characters." });
    setBusy(true);
    setMsg(null);
    const r = await saveMyArtistPage(textChanged ? bio : "", pic);
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: r.message || "Your change could not be sent. Please try again." });
    setMsg({ ok: true, text: "Sent. The team looks at every change before it shows on your page." });
    onSaved();
  };

  return (
    <form className={card} onSubmit={send} data-artist-page>
      <p className="font-medium">Your public page</p>
      <p className="mt-1 text-sm text-muted-foreground">Change what visitors read about you, and your portrait. The team looks at every change before it shows.</p>
      {page.pending_status === "waiting" ? <p className="mt-3 rounded-md bg-muted px-3 py-2 text-sm" data-artist-page-status="waiting">Sent {day(page.pending_at)}. Waiting for the team. You can still change it and send again.</p> : null}
      {page.pending_status === "declined" ? <p className="mt-3 rounded-md bg-destructive/10 px-3 py-2 text-sm" data-artist-page-status="declined">Not used{page.pending_note ? `: ${page.pending_note}` : "."} Change it below and send again.</p> : null}
      {page.pending_status === "applied" ? <p className="mt-3 rounded-md bg-muted px-3 py-2 text-sm" data-artist-page-status="applied">Your last change is on your page.</p> : null}
      <div className="mt-4 flex flex-wrap items-start gap-4">
        <div className="h-32 w-32 flex-none overflow-hidden rounded-md border border-border bg-muted" data-artist-portrait>
          {pic || page.portrait_url ? <img src={pic || page.portrait_url || ""} alt="" className="h-full w-full object-cover" /> : null}
        </div>
        <div className="min-w-0 flex-1 basis-60">
          <label className={`${ghost} cursor-pointer`}>
            {page.portrait_url || pic ? "Change my portrait" : "Add a portrait"}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pick} disabled={busy} data-artist-portrait-file />
          </label>
          <p className="mt-2 text-xs text-muted-foreground">One picture of you or your work, JPG, PNG or WebP, up to 8 MB. It fills its frame.</p>
        </div>
      </div>
      <label className={`${label} mt-4`} htmlFor="aa-bio">About you and your work</label>
      <textarea id="aa-bio" className={`${input} min-h-40`} value={bio} maxLength={4000} onChange={(e) => setBio(e.target.value)} data-artist-bio
        placeholder="Where you trained, what you make, where you have shown." />
      <p className="mt-1 text-xs text-muted-foreground">{bio.length.toLocaleString()} of 4,000 characters</p>
      {msg ? <p className={`mt-3 text-sm ${msg.ok ? "" : "text-destructive"}`} role={msg.ok ? "status" : "alert"} data-artist-page-msg>{msg.text}</p> : null}
      <div className="mt-4">
        <button type="submit" className={solid} disabled={busy || !changed} data-artist-page-send>{busy ? "Sending…" : "Send for review"}</button>
      </div>
    </form>
  );
}

function Uploads({ profile }: { profile: ArtistProfile }) {
  return (
    <section className={card} data-artist-uploads>
      <p className="font-medium">Pieces you have uploaded</p>
      {profile.uploads.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">Nothing yet. Pieces you upload while signed in are listed here with the team's decision.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border text-sm">
          {profile.uploads.map((u, i) => (
            <li key={`${u.at}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2" data-artist-upload={u.status}>
              <span className="min-w-0 break-words font-medium">{u.title}</span>
              <span className="text-muted-foreground">{STATUS[u.status] ?? u.status} · {day(u.at)}</span>
              {u.status === "rejected" && u.note ? <span className="w-full text-xs text-muted-foreground">Note from the team: {u.note}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Payout({ profile, onSaved }: { profile: ArtistProfile; onSaved: () => Promise<void> | void }) {
  const listBanks = useServerFn(artistListBanks);
  const check = useServerFn(artistCheckPayoutAccount);
  const saveFn = useServerFn(artistSavePayoutAccount);
  const [open, setOpen] = useState(false);
  const [banks, setBanks] = useState<{ code: string; name: string }[] | null>(null);
  const [bank, setBank] = useState("");
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");

  const start = async () => {
    setOpen(true);
    setProblem("");
    if (banks) return;
    try {
      setBanks((await listBanks()).banks);
    } catch (e) {
      setBanks([]);
      setProblem(errText(e, "Payout set-up is not open yet. Please try again later."));
    }
  };
  const doCheck = async () => {
    setProblem("");
    setName("");
    if (!bank) return setProblem("Choose your bank.");
    if (!/^\d{10}$/.test(number)) return setProblem("Enter the 10 digits of your account number.");
    setBusy("check");
    try {
      setName((await check({ data: { account_bank: bank, account_number: number } })).account_name);
    } catch (e) {
      setProblem(errText(e, "That account could not be confirmed. Check the bank and the number, then try again."));
    } finally {
      setBusy("");
    }
  };
  const doSave = async () => {
    setBusy("save");
    setProblem("");
    try {
      await saveFn({ data: { account_bank: bank, account_number: number } });
      setNumber("");
      setName("");
      setOpen(false);
      toast.success("Your payout account is set.");
      await onSaved();
    } catch (e) {
      setProblem(errText(e, "Your payout account could not be set up just now. Please try again later."));
    } finally {
      setBusy("");
    }
  };

  const p = profile.payout;
  return (
    <section className={card} data-artist-payout={!profile.linked ? "waiting" : p?.set ? "set" : "empty"}>
      <p className="font-medium">Where your sales are paid</p>
      {!profile.linked ? (
        <p className="mt-1 text-sm text-muted-foreground">
          This opens once your first piece has been approved. You will enter your bank account yourself, here.
        </p>
      ) : (
        <>
          {p?.set ? (
            <p className="mt-1 text-sm" data-artist-payout-current>
              {p.verified_name} · account ending {p.last4}
              <span className="text-muted-foreground"> · set {day(p.updated_at)}</span>
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">No payout account yet.</p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            Your account number goes straight to Flutterwave, our payment company, and is not kept by MyAfriArt. We keep
            only your bank, the last four digits and the name on the account.
          </p>
          {!open ? (
            <button type="button" className={`${ghost} mt-4`} onClick={start} data-artist-payout-open>
              {p?.set ? "Change my payout account" : "Add my payout account"}
            </button>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2" data-artist-payout-form>
              <div>
                <label className={label} htmlFor="aa-bank">Bank</label>
                <select id="aa-bank" className={input} data-artist-bank value={bank} disabled={!banks?.length}
                  onChange={(e) => { setBank(e.target.value); setName(""); }}>
                  <option value="">{banks === null ? "Loading banks…" : "Choose your bank"}</option>
                  {(banks ?? []).map((b) => <option key={`${b.code}-${b.name}`} value={b.code}>{b.name}</option>)}
                </select>
              </div>
              <div>
                <label className={label} htmlFor="aa-acct">Account number</label>
                <input id="aa-acct" className={input} data-artist-acct inputMode="numeric" autoComplete="off" maxLength={10} value={number}
                  onChange={(e) => { setNumber(e.target.value.replace(/\D/g, "").slice(0, 10)); setName(""); }} />
              </div>
              {name ? (
                <p className="text-sm sm:col-span-2" data-artist-payout-name>
                  The name on this account is <span className="font-medium">{name}</span>. Is that you?
                </p>
              ) : null}
              <div className="flex flex-wrap gap-3 sm:col-span-2">
                {name ? (
                  <button type="button" className={solid} disabled={!!busy} onClick={doSave} data-artist-payout-save>
                    {busy === "save" ? "Saving…" : "Yes, use this account"}
                  </button>
                ) : (
                  <button type="button" className={solid} disabled={!!busy || !banks?.length} onClick={doCheck} data-artist-payout-check>
                    {busy === "check" ? "Checking…" : "Check this account"}
                  </button>
                )}
                <button type="button" className={ghost} disabled={!!busy} onClick={() => { setOpen(false); setNumber(""); setName(""); setProblem(""); }}>
                  Cancel
                </button>
              </div>
            </div>
          )}
          {problem ? <p className="mt-3 text-sm text-destructive" role="alert" data-artist-payout-problem>{problem}</p> : null}
        </>
      )}
    </section>
  );
}
