import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { recordEntryClick } from "@/lib/entry-clicks.functions";
import { pmLiveSeason } from "@/lib/portraitmasters";

/** The PortraitMasters link appears only while a season is published. Asked once per page load. */
export function usePmLive(): boolean {
  const [live, setLive] = useState(false);
  useEffect(() => {
    let alive = true;
    void pmLiveSeason().then((s) => alive && setLive(!!s));
    return () => { alive = false; };
  }, []);
  return live;
}

/** Count clicks on the two entry points the Analytics tab reports, from the site menu too. */
function trackNavClick(to: string, where: "site_nav" | "site_menu") {
  const entry = to === "/studio" ? "stage_virtually" : to === "/submit" ? "submit_your_work" : null;
  if (!entry || typeof window === "undefined") return;
  try {
    const KEY = "myafriart_session_id";
    let id = localStorage.getItem(KEY);
    if (!id) {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      localStorage.setItem(KEY, id);
    }
    void Promise.resolve(recordEntryClick({ data: { entry_point: entry, location: where, session_id: id } })).catch(() => undefined);
  } catch {
    /* analytics must never block navigation */
  }
}

/**
 * Shared site navigation.
 * - md and up: logo + inline links.
 * - below md: logo + a menu button that opens a slide-in sidebar with every destination,
 *   so nothing is ever cut off on a phone.
 */
export const NAV_LINKS: { to: string; label: string }[] = [
  { to: "/", label: "Discover" },
  { to: "/lounge", label: "Art Lounge" },
  { to: "/events", label: "Live events" },
  { to: "/auction", label: "Auctions" },
  { to: "/studio", label: "Stage a room" },
  { to: "/submit", label: "Submit work" },
  { to: "/artist-account", label: "My artist profile" },
  { to: "/notify", label: "NotifyMe" },
  { to: "/renders", label: "My renders" },
  { to: "/buyback", label: "Sell with buyback" },
  { to: "/verification", label: "My identity (KYC)" },
  { to: "/disputes", label: "Disputes" },
];

export function useAuthed() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    supabase.auth
      .getSession()
      .then(({ data }) => alive && setAuthed(!!data.session))
      .catch(() => alive && setAuthed(false));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setAuthed(!!s));
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);
  return authed;
}

export function signOutAndLeave() {
  void supabase.auth.signOut().catch(() => undefined);
  window.location.href = "/login";
}

/** Slide-in sidebar used by every page (and by the catalogue page, which adds its filters to it). */
export function NavDrawer({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children?: ReactNode;
}) {
  const authed = useAuthed();
  const pmLive = usePmLive();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  return (
    <div className={`fixed inset-0 z-[70] ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div
        onClick={onClose}
        className={`absolute inset-0 bg-black/50 transition-opacity duration-200 ${open ? "opacity-100" : "opacity-0"}`}
      />
      <aside
        role="dialog"
        aria-label="Site menu"
        className={`absolute inset-y-0 left-0 flex w-[86%] max-w-xs flex-col overflow-y-auto bg-zinc-950 text-zinc-100 shadow-2xl transition-transform duration-200 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <span className="font-display text-lg">MyAfriArt</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="rounded-none px-2 py-1 text-2xl leading-none text-zinc-300 hover:text-white"
          >
            ×
          </button>
        </div>
        <nav className="flex flex-col py-2">
          {NAV_LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              onClick={() => {
                onClose();
                trackNavClick(l.to, "site_menu");
                if (l.to === "/" && typeof window !== "undefined" && window.location.pathname === "/") {
                  setTimeout(() => document.getElementById("catalogue")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
                }
              }}
              className="px-5 py-3 text-[15px] text-zinc-200 hover:bg-white/10 hover:text-white"
              activeProps={{ className: "bg-white/10 text-white" }}
              activeOptions={{ exact: l.to === "/" }}
            >
              {l.label}
            </Link>
          ))}
          {pmLive ? (
            <Link to="/portraitmasters" onClick={onClose} data-nav-pm className="px-5 py-3 text-[15px] text-zinc-200 hover:bg-white/10 hover:text-white" activeProps={{ className: "bg-white/10 text-white" }}>
              PortraitMasters
            </Link>
          ) : null}
        </nav>
        <div className="mt-auto border-t border-white/10 p-4">
          {authed ? (
            <button
              type="button"
              onClick={signOutAndLeave}
              className="w-full rounded-none border border-white/20 px-4 py-2.5 text-sm text-zinc-100 hover:bg-white/10"
            >
              Sign out
            </button>
          ) : (
            <div className="space-y-2">
              <Link
                to="/login"
                search={{ mode: "signup" } as never}
                onClick={onClose}
                data-menu-signup
                className="block w-full rounded-none bg-white px-4 py-2.5 text-center text-sm font-medium text-zinc-900"
              >
                Sign up
              </Link>
              <Link
                to="/login"
                onClick={onClose}
                className="block w-full rounded-none border border-white/25 px-4 py-2.5 text-center text-sm font-medium text-zinc-100 hover:bg-white/10"
              >
                Sign in
              </Link>
            </div>
          )}
        </div>
        {children}
      </aside>
    </div>
  );
}

export function MenuButton({ onClick, light = false }: { onClick: () => void; light?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Open menu"
      className={`flex h-10 w-10 items-center justify-center rounded-md md:hidden ${
        light ? "text-white hover:bg-white/15" : "text-foreground hover:bg-muted"
      }`}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M4 7h16M4 12h16M4 17h16" />
      </svg>
    </button>
  );
}

/**
 * Drop-in page header.
 *  tone="plain"  -> white/bordered (default)
 *  tone="brand"  -> purple-to-red gradient (artist / piece pages)
 */
export function SiteNav({
  tone = "plain",
  right,
}: {
  tone?: "plain" | "brand";
  /** optional extra controls shown on the right (e.g. notification bell) */
  right?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const authed = useAuthed();
  const pmLive = usePmLive();
  const brand = tone === "brand";
  const linkCls = brand ? "text-white/85 hover:text-white" : "text-muted-foreground hover:text-foreground";
  const inline = NAV_LINKS.filter((l) => ["/", "/auction", "/lounge", "/events", "/studio", "/submit"].includes(l.to));
  const account = NAV_LINKS.filter((l) => ["/artist-account", "/notify", "/renders", "/buyback", "/verification", "/disputes"].includes(l.to));

  return (
    <>
      <header
        className={`sticky top-0 z-40 border-b ${
          brand ? "border-border bg-gradient-to-r from-purple-600 to-red-500 text-white" : "border-border bg-background"
        }`}
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2 sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center gap-1">
            <MenuButton onClick={() => setOpen(true)} light={brand} />
            <Link to="/" className="truncate font-display text-lg sm:text-xl">
              MyAfriArt
            </Link>
          </div>
          <nav className="hidden items-center gap-5 text-sm md:flex">
            {inline.map((l) => (
              <Link key={l.to} to={l.to} className={linkCls} onClick={() => trackNavClick(l.to, "site_nav")}>
                {l.label}
              </Link>
            ))}
            {pmLive ? <Link to="/portraitmasters" className={linkCls} data-nav-pm>PortraitMasters</Link> : null}
            <details className="relative">
              <summary className={`cursor-pointer list-none ${linkCls}`}>My account ▾</summary>
              <div className="absolute right-0 z-50 mt-2 w-44 rounded-md border border-border bg-background py-1 text-sm text-foreground shadow-lg">
                {account.map((l) => (
                  <Link key={l.to} to={l.to} className="block px-3 py-2 hover:bg-muted">
                    {l.label}
                  </Link>
                ))}
              </div>
            </details>
            {right}
            {authed ? (
              <button type="button" onClick={signOutAndLeave} className={linkCls}>
                Sign out
              </button>
            ) : (
              <Link to="/login" className={linkCls}>
                Sign in
              </Link>
            )}
          </nav>
          <div className="flex items-center gap-2 md:hidden">{right}</div>
        </div>
      </header>
      <ArtBand />
      <NavDrawer open={open} onClose={() => setOpen(false)} />
    </>
  );
}

// A band of abstract shapes under the menu on every inner page: this is an art portal, and it should
// look like one. Drawn in code (no picture to load), it fills its strip at any width, and each part of
// the site gets its own colours. Decorative only, so screen readers skip it.
const ART_PALETTES: [string, string, string, string, string][] = [
  ["#1f1147", "#c2267d", "#f2a71b", "#1e8a7a", "#f6efe2"],
  ["#3b1d0f", "#d9572b", "#f2c14e", "#2b3a8c", "#f6efe2"],
  ["#0f2f2c", "#1e8a7a", "#e8452c", "#f2a71b", "#f6efe2"],
  ["#2a0f2e", "#7b2cbf", "#ff7a00", "#00a6a6", "#f6efe2"],
];

function ArtBand() {
  const path = useRouterState({ select: (st) => st.location.pathname });
  if (path === "/" || /^\/admin(\/|$)/.test(path)) return null;
  const seg = path.split("/")[1] || "";
  let n = 0;
  for (let i = 0; i < seg.length; i++) n = (n * 31 + seg.charCodeAt(i)) >>> 0;
  const [a, b, c, d, e] = ART_PALETTES[n % ART_PALETTES.length];
  return (
    <div className="art-band" aria-hidden="true" data-art-band>
      <svg viewBox="0 0 1200 64" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" focusable="false">
        <rect width="1200" height="64" fill={a} />
        <rect width="150" height="64" fill={b} />
        <circle cx="150" cy="64" r="46" fill={c} />
        <circle cx="150" cy="64" r="24" fill={a} />
        <path d="M230 64 L290 0 L350 64 Z" fill={d} />
        <rect x="350" width="90" height="64" fill={e} />
        <path d="M368 0V64M386 0V64M404 0V64M422 0V64" stroke={a} strokeWidth="6" />
        <circle cx="520" cy="0" r="50" fill={b} />
        <circle cx="520" cy="0" r="26" fill={c} />
        <rect x="600" width="120" height="64" fill={c} />
        <path d="M600 64 L660 8 L720 64 Z" fill={a} />
        <path d="M740 44 q20 -36 40 0 t40 0 t40 0 t40 0" fill="none" stroke={e} strokeWidth="6" strokeLinecap="round" />
        <rect x="930" width="70" height="64" fill={d} />
        <circle cx="965" cy="32" r="16" fill={e} />
        <path d="M1000 0 L1090 64 L1000 64 Z" fill={b} />
        <circle cx="1140" cy="64" r="44" fill={c} />
        <circle cx="1140" cy="64" r="20" fill={e} />
      </svg>
    </div>
  );
}
