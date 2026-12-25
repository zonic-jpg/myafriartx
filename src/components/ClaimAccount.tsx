import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { claimJoin, type ClaimPage } from "@/lib/artist-loader";

// The last step on the artist's private link: a sign-in of their own, joined to their page.
// The artist chooses the password here. Nobody at MyAfriArt ever sees or sends one.
const input = "mt-1 w-full border border-border bg-background px-3 py-2 text-sm";
const solid = "inline-flex min-h-11 items-center justify-center bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60";
const ghost = "inline-flex min-h-11 items-center justify-center border border-border px-5 text-sm font-medium hover:bg-muted";

export function ClaimAccount({ token, page, onChanged, onAgreement }: { token: string; page: ClaimPage; onChanged: () => void | Promise<void>; onAgreement: () => void }) {
  const [who, setWho] = useState<{ email: string } | null | undefined>(undefined);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    let on = true;
    supabase.auth.getSession().then(({ data }) => on && setWho(data.session ? { email: data.session.user.email ?? "" } : null)).catch(() => on && setWho(null));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => on && setWho(s ? { email: s.user.email ?? "" } : null));
    return () => { on = false; sub.subscription.unsubscribe(); };
  }, []);

  const join = async () => {
    setErr(""); setNote(""); setBusy(true);
    try {
      const r = await claimJoin(token);
      if (r.linked) await onChanged();
      else setNote("Your sign-in is ready. It joins your page as soon as the page is live, and you will see it in your account.");
    } catch (e) { setErr((e as Error).message || "That did not go through. Please try again."); }
    finally { setBusy(false); }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setNote("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setErr("Enter your email address.");
    if (password.length < 8) return setErr("Choose a password of at least 8 characters.");
    if (password !== again) return setErr("The two passwords do not match.");
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(), password,
        options: { emailRedirectTo: `${window.location.origin}/login`, data: { artist_name: page.artist, artist_country: page.country ?? "", claim_token: token } },
      });
      if (error) throw error;
      setPassword(""); setAgain("");
      if (data.session) { await join(); return; }
      setSent(true);
    } catch (x) {
      const m = String((x as Error)?.message || "");
      setErr(/already|registered|exists/i.test(m) ? "That email already has a sign-in. Use Sign in below." : /password/i.test(m) ? "Please choose a stronger password." : "Your sign-in could not be created. Please try again.");
    } finally { setBusy(false); }
  };

  const state = !page.consented ? "agree-first" : page.mine ? "mine" : page.account ? "taken" : who === undefined ? "loading" : sent ? "sent" : who ? "signed-in" : "new";

  return (
    <section className="mt-5 border border-border p-4 sm:p-5" data-claim-account data-account-state={state}>
      <h2 className="font-display text-2xl">Your account</h2>
      {state === "agree-first" && (
        <>
          <p className="mt-2 text-sm leading-relaxed">Accept the agreement first. Your sign-in comes straight after.</p>
          <button type="button" className={`${solid} mt-4`} data-account-to-agreement onClick={onAgreement}>Read the agreement</button>
        </>
      )}
      {state === "loading" && <p className="mt-2 text-sm text-muted-foreground">Checking…</p>}
      {state === "mine" && (
        <>
          <p className="mt-2 text-sm leading-relaxed" data-account-mine>Your sign-in manages this page. From your account you can:</p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
            <li>Change your write-up and portrait, and add works.</li>
            <li>See what is free and what is paid, side by side.</li>
            <li>Read how many people open your page.</li>
            <li>Get alerts for events and opportunities.</li>
          </ul>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link to="/artist-account" className={solid} data-account-manage>Manage my page</Link>
            <Link to="/artist-account" hash="plans" className={ghost} data-account-plans>Free and paid options</Link>
            <Link to="/notify" className={ghost} data-account-alerts>Event and opportunity alerts</Link>
          </div>
        </>
      )}
      {state === "taken" && (
        <>
          <p className="mt-2 text-sm leading-relaxed" data-account-taken>This page already has a sign-in. Sign in with it to manage the page. If that was not you, write to info@zonicme.com.ng.</p>
          <Link to="/login" search={{ redirect: "/artist-account" }} className={`${solid} mt-4`} data-account-signin>Sign in</Link>
        </>
      )}
      {state === "signed-in" && who && (
        <>
          <p className="mt-2 text-sm leading-relaxed">You are signed in as <span className="font-medium" data-account-email>{who.email}</span>. Use this sign-in to manage {page.artist}?</p>
          <button type="button" className={`${solid} mt-4`} data-account-join disabled={busy} onClick={join}>{busy ? "Joining…" : "Yes, use this sign-in for my page"}</button>
        </>
      )}
      {state === "sent" && (
        <>
          <p className="mt-2 text-sm leading-relaxed" data-account-sent>Almost there. We sent a message to your email: open it and tap the link to confirm. Then sign in, and your page will be waiting in your account.</p>
          <Link to="/login" search={{ redirect: "/artist-account" }} className={`${solid} mt-4`} data-account-signin>Sign in</Link>
        </>
      )}
      {state === "new" && (
        <form onSubmit={create} className="mt-2" data-account-form noValidate>
          <p className="text-sm leading-relaxed">Create the sign-in for your page. You choose the password, and you can change it at any time.</p>
          <label className="mt-4 block text-sm font-medium" htmlFor="ca-email">Email</label>
          <input id="ca-email" className={input} type="email" autoComplete="email" inputMode="email" maxLength={200} data-account-new-email value={email} onChange={(e) => setEmail(e.target.value)} />
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium" htmlFor="ca-pw">Password</label>
              <input id="ca-pw" className={input} type="password" autoComplete="new-password" minLength={8} maxLength={72} data-account-new-password value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium" htmlFor="ca-pw2">Password again</label>
              <input id="ca-pw2" className={input} type="password" autoComplete="new-password" minLength={8} maxLength={72} data-account-new-again value={again} onChange={(e) => setAgain(e.target.value)} />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <button type="submit" className={solid} data-account-create disabled={busy}>{busy ? "Creating…" : "Create my sign-in"}</button>
            <Link to="/login" search={{ redirect: `/claim?t=${token}&tab=account` }} className="text-sm underline underline-offset-2" data-account-have>I already have a sign-in</Link>
          </div>
        </form>
      )}
      {err ? <p className="mt-3 border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm" role="alert" data-account-error>{err}</p> : null}
      {note ? <p className="mt-3 bg-muted px-3 py-2 text-sm" role="status" data-account-note>{note}</p> : null}
    </section>
  );
}
