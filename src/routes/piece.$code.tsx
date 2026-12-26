import { createFileRoute, Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { SaveForLater } from "@/components/later/SaveForLater";
import { useServerFn } from "@tanstack/react-start";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { getPieceDetail, bumpView } from "@/lib/catalogue.functions";
import { initializePayment } from "@/lib/payments.functions";
import { supabase } from "@/integrations/supabase/client";
import { generativeArtworkUri } from "@/lib/local-image-assets";
import { EnlargeableImage } from "@/components/EnlargeableImage";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { SiteNav } from "@/components/SiteNav";
import { priceWithEquivalent, useLiveUsdToNgn } from "@/lib/currency";
import { mediumLabel } from "@/lib/mediums";
import { PriceEnquiry } from "@/components/PriceEnquiry";
import { waShare } from "@/lib/wa-share";

const pieceQuery = (code: string) =>
  queryOptions({
    queryKey: ["piece", code],
    queryFn: () => getPieceDetail({ data: { idOrCode: code } }),
  });

export const Route = createFileRoute("/piece/$code")({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(pieceQuery(params.code)),
  component: PieceDetailPage,
  errorComponent: PieceErrorComponent,
  notFoundComponent: () => (
    <div className="p-8 text-center text-muted-foreground">Piece not found.</div>
  ),
});

function PieceErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-2xl p-8">
      <p className="text-sm text-destructive">Could not load piece: {error.message}</p>
      <button
        className="mt-3 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground"
        onClick={() => {
          reset();
          router.invalidate();
        }}
      >
        Retry
      </button>
    </div>
  );
}

function PieceDetailPage() {
  const { code } = Route.useParams();
  const { data } = useSuspenseQuery(pieceQuery(code));
  const isAdmin = useIsAdmin();
  const bump = useServerFn(bumpView);
  const payFn = useServerFn(initializePayment);
  const live = useLiveUsdToNgn();
  const [buyMsg, setBuyMsg] = useState("");
  const [buying, setBuying] = useState(false);

  useEffect(() => {
    if (data?.piece?.id) bump({ data: { target: "artworks", id: data.piece.id } }).catch(() => {});
  }, [data?.piece?.id]);

  const p = data?.piece;
  if (!p) {
    return (
      <div className="mx-auto max-w-2xl p-8 text-center">
        <p className="text-muted-foreground">No piece matches "{code}".</p>
        <Link to="/" className="mt-4 inline-block text-sm underline">
          Back to catalogue
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteNav tone="brand" />

      <main className="mx-auto grid max-w-5xl gap-8 px-4 py-8 sm:px-6 md:grid-cols-2">
        <div className="self-start overflow-hidden rounded-lg border border-border bg-muted" data-piece-frame>
          {p.image_url && (
            <EnlargeableImage
              src={p.image_url}
              alt={p.title}
              onError={(e) => {
                const fallback = generativeArtworkUri((p as any).id || (p as any).title);
                if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
              }}
              className="block h-auto w-full"
            />
          )}
        </div>
        <div className="space-y-4">
          <div>
            {isAdmin && (
              <p className="text-xs uppercase tracking-wider text-muted-foreground">
                {p.short_code} · UUID {p.id}
              </p>
            )}
            <h1 className="font-display text-3xl">{p.title}</h1>
            {p.artist && (
              <Link
                to="/artist/$code"
                params={{ code: p.artist.short_code ?? "" }}
                className="mt-1 inline-block text-sm text-primary underline"
              >
                by {p.artist.name} ({p.artist.country})
              </Link>
            )}
            <a
              data-wa-share
              href={waShare(`${p.title}${p.artist?.name ? ` by ${p.artist.name}` : ""} on MyAfriArt: https://myafriart.com/piece/${p.short_code ?? code}`)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 block w-fit text-sm underline underline-offset-2"
            >
              Share on WhatsApp
            </a>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Row label="Status" value={p.lifecycle_status === "sold" ? "Sold" : p.lifecycle_status === "in_catalogue" ? "Available" : String(p.lifecycle_status ?? "—").replace(/_/g, " ")} />
            <Row label="Medium" value={mediumLabel(p.medium) || "—"} />
            <Row label="Year" value={p.year ?? "—"} />
            <Row
              label="Price"
              value={p.price != null && Number(p.price) > 0 ? priceWithEquivalent(Number(p.price), p.currency, live.usdToNgn) : "On request"}
            />
            <Row label="Views" value={String(p.view_count ?? 0)} live />
            <Row
              label="Date loaded"
              value={plainDate(p.created_at)}
            />
            <Row
              label="Last updated"
              value={plainDate(p.updated_at)}
            />
            <Row label="Source" value={p.content_source} />
          </dl>
          {p.description && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Description
              </p>
              <p className="mt-1 text-sm leading-relaxed">{p.description}</p>
            </div>
          )}

          {p.is_pledged && (
            <div className="rounded-lg border border-zinc-300 bg-zinc-500/10 p-3 text-sm text-zinc-900">
              This work is pledged as collateral and cannot be purchased until the lien is released.
            </div>
          )}

          {p.content_source === "mock" && (
            <div className="rounded-xl border border-border bg-muted/40 p-4 text-sm">
              <p className="font-medium">Sample listing</p>
              <p className="mt-1 text-muted-foreground">
                This is a preview work shown while the catalogue fills with verified artists. It is
                not for sale yet. Browse the catalogue to find works you can acquire.
              </p>
              <Link to="/" className="mt-2 inline-block text-sm underline">
                Back to catalogue
              </Link>
            </div>
          )}

          {p.lifecycle_status === "sold" && (
            <div className="space-y-2 rounded-xl border border-border bg-muted/40 p-4" role="status">
              <p className="text-sm font-semibold">This work has been sold</p>
              <p className="text-sm text-muted-foreground">It is no longer available to buy or sell privately.</p>
              {p.artist?.short_code && (
                <Link
                  to="/artist/$code"
                  params={{ code: p.artist.short_code }}
                  className="inline-block rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted"
                >
                  See more by {p.artist.name}
                </Link>
              )}
            </div>
          )}

          {p.lifecycle_status !== "sold" && p.content_source !== "mock" && (
            <SaveForLater id={String(p.id)} code={String(p.short_code ?? code)} title={String(p.title ?? "this work")} artist={p.artist?.name ?? null} image={p.image_url ?? null} />
          )}

          {p.lifecycle_status !== "sold" && p.content_source !== "mock" && !(p.price != null && Number(p.price) > 0) && !p.is_pledged && (
            <PriceEnquiry artworkId={String(p.id)} title={String(p.title ?? "this work")} returnTo={`/piece/${p.short_code ?? code}`} />
          )}

          {p.lifecycle_status !== "sold" && p.content_source !== "mock" && p.price != null && Number(p.price) > 0 && !p.is_pledged && (
            <div className="space-y-2 rounded-xl border border-border p-4">
              <p className="text-sm font-medium">Acquire this work</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={buying}
                  className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
                  onClick={async () => {
                    const { data: sess } = await supabase.auth.getSession();
                    if (!sess.session) {
                      setBuyMsg("Sign in to purchase.");
                      return;
                    }
                    setBuying(true);
                    setBuyMsg("");
                    try {
                      const amount = Math.round(Number(p.price));
                      const res = await payFn({
                        data: {
                          purpose: "artwork_purchase",
                          amountNgn: amount,
                          metadata: {
                            artwork_id: p.id,
                            short_code: p.short_code ?? code,
                            title: p.title,
                          },
                        },
                      });
                      if (res.authorizationUrl) window.location.href = res.authorizationUrl;
                    } catch (e) {
                      setBuyMsg(e instanceof Error ? e.message : "Checkout failed");
                    } finally {
                      setBuying(false);
                    }
                  }}
                >
                  {buying
                    ? "Redirecting…"
                    : `Buy now · ${p.currency} ${Number(p.price).toLocaleString()}`}
                </button>
                <Link
                  to="/lounge"
                  search={{ tab: "sell" }}
                  className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted"
                >
                  Private sale via Lounge
                </Link>
                <Link
                  to="/buyback"
                  className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted"
                >
                  Sell with buyback option
                </Link>
              </div>
              {String(p.currency ?? "NGN").toUpperCase() !== "NGN" && (
                <p className="text-xs text-muted-foreground">Payment is taken in naira, converted from {p.currency} at the day's exchange rate. You will see the naira amount before you pay.</p>
              )}
              {buyMsg && <p className="text-xs text-destructive">{buyMsg}</p>}
            </div>
          )}
          {Array.isArray(p.dominant_palette) && p.dominant_palette.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Palette
              </p>
              <div className="mt-1 flex gap-1">
                {p.dominant_palette.map((c: string, i: number) => (
                  <span
                    key={i}
                    className="h-6 w-6 rounded-none border border-border"
                    style={{ backgroundColor: c }}
                    title={c}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

// `live` marks a value that can change between the page being prepared and being shown (the view count),
// so a one-view difference is accepted quietly instead of being treated as a page error.
function Row({ label, value, live }: { label: string; value: string; live?: boolean }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium" suppressHydrationWarning={live || undefined}>{value}</dd>
    </div>
  );
}

// One date format for every reader and every device ("18 Nov 2026"), so the page reads the same
// wherever it is prepared and the day never shifts with the reader's time zone.
function plainDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
