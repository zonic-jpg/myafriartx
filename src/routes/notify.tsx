import { createFileRoute, Link, Outlet, useChildMatches, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  getNotifyPreferences,
  upsertNotifyPreferences,
  generateMyReelNow,
} from "@/lib/notify.functions";
import { SiteNav } from "@/components/SiteNav";
import { MEDIA as SHARED_MEDIA } from "@/lib/mediums";

export const Route = createFileRoute("/notify")({
  head: () => ({ meta: [{ title: "NotifyMe — MyAfriArt" }] }),
  component: NotifyRoute,
});

/** /notify/inbox and /notify/reel/<id> sit under this route, so their pages are drawn here in place of the settings. */
function NotifyRoute() {
  const inner = useChildMatches();
  return inner.length ? <Outlet /> : <NotifyPage />;
}

// Every medium the site offers, with the same names used everywhere else.
const MEDIA = SHARED_MEDIA;
const GENDERS = ["male", "female", "other"] as const;

function NotifyPage() {
  const navigate = useNavigate();
  const [authed, setAuthed] = useState<boolean | null>(null);
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setAuthed(!!s));
    supabase.auth.getSession().then(({ data }) => setAuthed(!!data.session));
    return () => sub.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (authed === false) navigate({ to: "/login" });
  }, [authed, navigate]);

  if (authed === null)
    return (
      <div className="flex min-h-screen items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );
  if (!authed) return null;
  return <NotifyInner />;
}

function NotifyInner() {
  const qc = useQueryClient();
  const getPrefs = useServerFn(getNotifyPreferences);
  const savePrefs = useServerFn(upsertNotifyPreferences);
  const genNow = useServerFn(generateMyReelNow);

  const { data, isLoading } = useQuery({
    queryKey: ["notify", "prefs"],
    queryFn: () => getPrefs(),
  });
  const max = data?.maxFrequencyPerWeek ?? 3;
  const p = data?.preferences;

  const [enabled, setEnabled] = useState(true);
  const [emailOn, setEmailOn] = useState(false);
  const [freq, setFreq] = useState(1);
  const [categories, setCategories] = useState<string[]>([]);
  const [countries, setCountries] = useState<string>("");
  const [genders, setGenders] = useState<string[]>([]);
  const [ageMin, setAgeMin] = useState<string>("");
  const [ageMax, setAgeMax] = useState<string>("");
  const [priceMin, setPriceMin] = useState<string>("");
  const [priceMax, setPriceMax] = useState<string>("");
  const [currency, setCurrency] = useState("USD");

  useEffect(() => {
    if (!p) return;
    setEnabled(p.enabled);
    setEmailOn(Boolean((p as any).email_enabled));
    setFreq(Math.min(p.frequency_per_week, max));
    setCategories(p.categories ?? []);
    setCountries((p.countries ?? []).join(", "));
    setGenders(p.genders ?? []);
    setAgeMin(p.artist_age_min?.toString() ?? "");
    setAgeMax(p.artist_age_max?.toString() ?? "");
    setPriceMin(p.price_min?.toString() ?? "");
    setPriceMax(p.price_max?.toString() ?? "");
    setCurrency(p.currency ?? "USD");
  }, [p, max]);

  const save = useMutation({
    mutationFn: () =>
      savePrefs({
        data: {
          enabled,
          email_enabled: enabled && emailOn,
          frequency_per_week: freq,
          categories: categories as any,
          countries: countries
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          genders: genders as any,
          artist_age_min: ageMin ? parseInt(ageMin, 10) : null,
          artist_age_max: ageMax ? parseInt(ageMax, 10) : null,
          price_min: priceMin ? parseFloat(priceMin) : null,
          price_max: priceMax ? parseFloat(priceMax) : null,
          currency,
        },
      }),
    onSuccess: () => {
      toast.success("Preferences saved");
      qc.invalidateQueries({ queryKey: ["notify"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Save failed"),
  });

  const sample = useMutation({
    mutationFn: () => genNow(),
    onSuccess: (r: any) => {
      if (r.reelId) {
        toast.success("Sample reel ready");
        window.location.href = `/notify/reel/${r.reelId}`;
      } else toast.info("No artworks match your filters yet — try widening them.");
    },
    onError: (e: any) => toast.error(e.message ?? "Failed"),
  });

  if (isLoading)
    return (
      <div className="flex min-h-screen items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );

  const toggle = (arr: string[], setter: (x: string[]) => void, v: string) =>
    setter(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  return (
    <div className="min-h-screen bg-background">
      <SiteNav tone="plain" />
      <main className="mx-auto max-w-3xl px-6 py-10">
        <h1 className="font-display text-3xl">NotifyMe</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Get a curated reel of African art tuned to your taste, up to 12 pieces at a time. Your next reel is waiting
          in the app each time one is due, and by email too if you tick that below.
        </p>

        <section className="mt-8 space-y-6 rounded-lg border border-border bg-card p-6">
          <label className="flex items-center justify-between gap-4">
            <span className="font-medium">Enable NotifyMe</span>
            <input
              type="checkbox"
              className="h-5 w-5 accent-primary"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
          </label>

          <label className="flex items-start justify-between gap-4" data-notify-email>
            <span>
              <span className="font-medium">Also email me when a reel is ready</span>
              <span className="mt-1 block text-xs text-muted-foreground">
                Sent to the email address you sign in with, no more often than the pace you set below. Every email
                has a link to stop them.
              </span>
            </span>
            <input
              type="checkbox"
              className="mt-1 h-5 w-5 shrink-0 accent-primary"
              data-notify-email-tick
              checked={enabled && emailOn}
              disabled={!enabled}
              onChange={(e) => setEmailOn(e.target.checked)}
            />
          </label>

          <div>
            <div className="flex items-center justify-between">
              <label className="font-medium">Reels per week</label>
              <span className="text-sm text-muted-foreground">
                {freq} / {max} max
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={max}
              value={freq}
              onChange={(e) => setFreq(parseInt(e.target.value, 10))}
              className="mt-2 w-full"
            />
          </div>

          <div>
            <div className="font-medium">Categories</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {MEDIA.map(({ value: m, label: mLabel }) => (
                <button
                  key={m}
                  type="button"
                  data-notify-category={m}
                  onClick={() => toggle(categories, setCategories, m)}
                  className={`rounded-full border px-3 py-1 text-xs ${categories.includes(m) ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
                >
                  {mLabel}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="font-medium">Artist countries</label>
            <input
              value={countries}
              onChange={(e) => setCountries(e.target.value)}
              placeholder="Nigeria, Kenya, Senegal"
              className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Comma-separated. Leave blank for any country.
            </p>
          </div>

          <div>
            <div className="font-medium">Artist gender</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {GENDERS.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => toggle(genders, setGenders, g)}
                  className={`rounded-full border px-3 py-1 text-xs capitalize ${genders.includes(g) ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="font-medium">Artist age min</label>
              <input
                type="number"
                value={ageMin}
                onChange={(e) => setAgeMin(e.target.value)}
                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="font-medium">Artist age max</label>
              <input
                type="number"
                value={ageMax}
                onChange={(e) => setAgeMax(e.target.value)}
                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="font-medium">Price min</label>
              <input
                type="number"
                value={priceMin}
                onChange={(e) => setPriceMin(e.target.value)}
                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="font-medium">Price max</label>
              <input
                type="number"
                value={priceMax}
                onChange={(e) => setPriceMax(e.target.value)}
                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="font-medium">Currency</label>
              <input
                value={currency}
                maxLength={3}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="mt-2 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              onClick={() => save.mutate()}
              disabled={save.isPending}
              className="rounded-md bg-primary px-5 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {save.isPending ? "Saving…" : "Save preferences"}
            </button>
            <button
              onClick={() => sample.mutate()}
              disabled={sample.isPending}
              className="rounded-md border border-border px-5 py-2 text-sm hover:bg-accent disabled:opacity-50"
            >
              {sample.isPending ? "Building…" : "Send me a sample reel now"}
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
