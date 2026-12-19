import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { SiteNav } from "@/components/SiteNav";

export const Route = createFileRoute("/stop-emails")({
  head: () => ({ meta: [{ title: "Reel emails — MyAfriArt" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (s: Record<string, unknown>): { u?: string; t?: string } => ({
    u: typeof s.u === "string" ? s.u : undefined,
    t: typeof s.t === "string" ? s.t : undefined,
  }),
  component: StopEmailsPage,
});

const REASONS = [
  { id: "too_many", label: "I get too many emails" },
  { id: "not_my_taste", label: "The art is not to my taste" },
  { id: "app_only", label: "I would rather see reels on the site only" },
  { id: "not_me", label: "I did not ask for these emails" },
  { id: "other", label: "Something else" },
] as const;

const OFFER: Record<string, string> = { weekly: "one email a week at most", monthly: "about one email a month" };
const NOW: Record<string, string> = { several_a_week: "more than one email a week", weekly: "about one email a week", monthly: "about one email a month" };

async function call(fn: string, args: Record<string, unknown>): Promise<any> {
  try {
    const { data, error } = await (supabase as any).rpc(fn, args);
    return error ? null : data;
  } catch {
    return null;
  }
}

type State = "loading" | "ask" | "offer" | "confirm" | "busy" | "kept" | "done" | "already" | "bad";

/**
 * Opened from "Stop these emails" in a reel email. No sign-in is needed: the link carries a signature only that
 * email holds. Nothing changes until a button is pressed, so a mail scanner that merely opens links cannot stop
 * anyone's emails. The member says why, is offered fewer emails where that could settle it, and can still stop.
 */
function StopEmailsPage() {
  const { u = "", t = "" } = Route.useSearch();
  const okLink = /^[0-9a-f-]{36}$/i.test(u) && /^[0-9a-f]{64}$/i.test(t);
  const [state, setState] = useState<State>(okLink ? "loading" : "bad");
  const [pace, setPace] = useState("");
  const [offer, setOffer] = useState("");
  const [reason, setReason] = useState("");
  const [detail, setDetail] = useState("");
  const [need, setNeed] = useState("");

  useEffect(() => {
    if (!okLink) return;
    let on = true;
    void call("notify_email_stop_options", { p_user: u, p_token: t }).then((d) => {
      if (!on) return;
      if (!d?.ok) return setState("bad");
      setPace(d.pace || "");
      setOffer(d.offer || "");
      setState(d.email_on === false ? "already" : "ask");
    });
    return () => {
      on = false;
    };
  }, [okLink, u, t]);

  const why = () => {
    if (!reason) {
      setNeed("Please choose a reason first. It takes one tap and tells us what to fix.");
      return false;
    }
    if (reason === "other" && detail.trim().length < 3) {
      setNeed("Please tell us in a few words what the reason is.");
      return false;
    }
    setNeed("");
    return true;
  };
  const next = () => {
    if (why()) setState(offer && reason !== "not_me" ? "offer" : "confirm");
  };
  const keep = async () => {
    setState("busy");
    const d = await call("notify_email_keep", { p_user: u, p_token: t, p_reason: reason, p_detail: detail.trim() || null });
    if (d?.ok) {
      setPace(d.pace || pace);
      setState("kept");
    } else setState("bad");
  };
  const stop = async () => {
    if (!why()) return setState("ask");
    setState("busy");
    const d = await call("notify_email_stop", { p_user: u, p_token: t, p_reason: reason, p_detail: detail.trim() || null });
    setState(d?.ok ? "done" : "bad");
  };

  const btn = "inline-flex min-h-12 items-center justify-center rounded-md px-5 text-sm font-medium";
  const solid = `${btn} bg-primary text-primary-foreground hover:opacity-90`;
  const ghost = `${btn} border border-border bg-card hover:bg-muted`;

  return (
    <div className="min-h-screen bg-background">
      <SiteNav tone="plain" />
      <main className="mx-auto max-w-xl px-6 py-10" data-stop-emails={state}>
        <h1 className="font-display text-3xl">Reel emails</h1>

        {state === "loading" || state === "busy" ? <p className="mt-4 text-sm text-muted-foreground">One moment…</p> : null}

        {state === "ask" ? (
          <section className="mt-6 rounded-lg border border-border bg-card p-5">
            <p className="font-medium">Before you go, what is the reason?</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {NOW[pace] ? `You get ${NOW[pace]} from us at the moment. ` : ""}Your answer goes to the team and nowhere else.
            </p>
            <div className="mt-4 space-y-2" role="radiogroup" aria-label="Reason">
              {REASONS.map((r) => (
                <label key={r.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-border px-3 py-2 text-sm">
                  <input
                    type="radio"
                    name="stop-reason"
                    className="h-4 w-4 accent-primary"
                    data-stop-reason={r.id}
                    checked={reason === r.id}
                    onChange={() => {
                      setReason(r.id);
                      setNeed("");
                    }}
                  />
                  <span>{r.label}</span>
                </label>
              ))}
            </div>
            <label className="mt-4 block text-sm">
              <span className="text-muted-foreground">{reason === "other" ? "Tell us in a few words" : "Anything you would like to add (optional)"}</span>
              <textarea
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                rows={3}
                maxLength={300}
                data-stop-detail
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
              />
            </label>
            {need ? <p className="mt-2 text-sm text-destructive" role="alert" data-stop-need>{need}</p> : null}
            <button type="button" className={`${solid} mt-4 w-full`} data-stop-next onClick={next}>
              Continue
            </button>
          </section>
        ) : null}

        {state === "offer" ? (
          <section className="mt-6 rounded-lg border border-border bg-card p-5" data-stop-offer>
            <p className="font-medium">Would fewer emails settle it?</p>
            <p className="mt-1 text-sm text-muted-foreground">
              We can drop you to {OFFER[offer] ?? "fewer emails"} instead. Your reels on the site stay as they are, and you
              can still stop every email from the next one you receive.
            </p>
            <button type="button" className={`${solid} mt-4 w-full`} data-stop-keep onClick={keep}>
              Yes, send me {OFFER[offer] ?? "fewer emails"}
            </button>
            <button type="button" className={`${ghost} mt-3 w-full`} data-stop-anyway onClick={stop}>
              No, stop all reel emails
            </button>
          </section>
        ) : null}

        {state === "confirm" ? (
          <section className="mt-6 rounded-lg border border-border bg-card p-5">
            <p className="font-medium">Stop all reel emails?</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Your reels stay waiting for you on the site. Only the emails stop.
            </p>
            <button type="button" className={`${solid} mt-4 w-full`} data-stop-confirm onClick={stop}>
              Stop my reel emails
            </button>
            <button type="button" className={`${ghost} mt-3 w-full`} onClick={() => setState("ask")}>
              Go back
            </button>
          </section>
        ) : null}

        {state === "kept" ? (
          <section className="mt-6 rounded-lg border border-border bg-card p-5" data-stop-kept>
            <p className="font-medium">Done. Thank you for staying.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              From now on you will get {NOW[pace] ?? "fewer emails"} from us. Thank you for telling us why.
            </p>
            <Link to="/" className={`${solid} mt-4`}>See what is new</Link>
          </section>
        ) : null}

        {state === "done" ? (
          <section className="mt-6 rounded-lg border border-border bg-card p-5" data-stop-done>
            <p className="font-medium">Your reel emails have stopped.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              We will miss you, and we hope you come back. Your reels are still on the site whenever you want them, and
              you can turn the emails on again under NotifyMe.
            </p>
            <Link to="/" className={`${ghost} mt-4`}>Back to MyAfriArt</Link>
          </section>
        ) : null}

        {state === "already" ? (
          <section className="mt-6 rounded-lg border border-border bg-card p-5" data-stop-already>
            <p className="font-medium">Your reel emails are already off.</p>
            <p className="mt-1 text-sm text-muted-foreground">Nothing more will be sent. You can turn them on again under NotifyMe.</p>
            <Link to="/" className={`${ghost} mt-4`}>Back to MyAfriArt</Link>
          </section>
        ) : null}

        {state === "bad" ? (
          <section className="mt-6 rounded-lg border border-border bg-card p-5" data-stop-bad>
            <p className="font-medium">This link did not work.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Open the link from your most recent reel email, or sign in and switch the emails off under NotifyMe.
            </p>
            <Link to="/notify" className={`${ghost} mt-4`}>Open NotifyMe</Link>
          </section>
        ) : null}
      </main>
    </div>
  );
}
