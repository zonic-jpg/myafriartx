import { createFileRoute, Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { getArtistDetail, bumpView } from "@/lib/catalogue.functions";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { localImageForKey } from "@/lib/local-image-assets";
import { outreachWebsiteHref } from "@/lib/outreach-artists";
import { isRichProfile } from "@/components/ProfileText";
import { ArtistFocusProfile } from "@/components/ArtistFocusProfile";
import { getLandingPanes } from "@/lib/pane-views.functions";
import { SiteNav } from "@/components/SiteNav";

const artistQuery = (code: string) =>
  queryOptions({
    queryKey: ["artist", code],
    queryFn: () => getArtistDetail({ data: { idOrCode: code } }),
  });

export const Route = createFileRoute("/artist/$code")({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(artistQuery(params.code)),
  component: ArtistDetailPage,
  errorComponent: ArtistErrorComponent,
  notFoundComponent: () => (
    <div className="p-8 text-center text-muted-foreground">Artist not found.</div>
  ),
});

function ArtistErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-2xl p-8">
      <p className="text-sm text-destructive">Could not load artist: {error.message}</p>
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

function ArtistDetailPage() {
  const { code } = Route.useParams();
  const { data } = useSuspenseQuery(artistQuery(code));
  const isAdmin = useIsAdmin();
  const bump = useServerFn(bumpView);

  useEffect(() => {
    if (data?.artist?.id) bump({ data: { target: "artists", id: data.artist.id } }).catch(() => {});
  }, [data?.artist?.id]);

  const a = data?.artist as any;
  const works = data?.works ?? [];
  const isOutreach = a?.profile_status === "unclaimed_outreach";
  const website = outreachWebsiteHref(a?.website);
  // The home page's "Artist in focus" card names one artist; that artist's page carries the same label.
  const fetchPanes = useServerFn(getLandingPanes);
  const [focusLabel, setFocusLabel] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    setFocusLabel(null);
    const name = String(a?.name || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!name) return;
    fetchPanes()
      .then(({ panes }) => {
        const pane = (panes ?? []).find((x: any) => x.pane_id === "artist");
        const title = String(pane?.title || "").trim().toLowerCase().replace(/\s+/g, " ");
        if (!off && pane && title === name) setFocusLabel(pane.kicker || "Artist in focus");
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [a?.name]);
  if (!a) {
    return (
      <div className="mx-auto max-w-2xl p-8 text-center">
        <p className="text-muted-foreground">No artist matches "{code}".</p>
        <Link to="/" className="mt-4 inline-block text-sm underline">
          Back to catalogue
        </Link>
      </div>
    );
  }

  // A write-up with sections gets the full profile layout; a plain one keeps the simple layout.
  const rich = isRichProfile(a.bio);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteNav tone="brand" />

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
        <ArtistFocusProfile
          artist={a}
          focusLabel={focusLabel}
          website={website}
          editorialNote={!isOutreach && a.outreach_status === "seed" && !!a.bio && works.length === 0}
          adminLine={isAdmin ? `${a.short_code} · UUID ${a.id}` : null}
          unclaimedNote={isOutreach ? a.outreach_note || "" : null}
        />

        {!(rich && works.length === 0) && (
        <section>
          <h2 className="font-display text-2xl">Works ({works.length})</h2>
          {works.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              No works listed for this artist yet.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
              {works.map((w: any) => {
                const card = (
                  <>
                    <div className="aspect-[4/5] overflow-hidden rounded-md border border-border bg-muted">
                      {w.image_url ? (
                        <img
                          src={w.image_url}
                          alt={w.title}
                          onError={(e) => {
                            const fallback = localImageForKey(w.id || w.title);
                            if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
                          }}
                          className="h-full w-full object-cover transition group-hover:opacity-90"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center p-3 text-center text-xs text-muted-foreground">
                          Public image not on file
                        </div>
                      )}
                    </div>
                    <p className="mt-1 truncate text-sm font-medium">{w.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {isOutreach ? "Unclaimed reference" : isAdmin ? `${w.short_code} · ${w.lifecycle_status}` : ""}
                    </p>
                  </>
                );
                if (isOutreach && w.source_url) {
                  return (
                    <a
                      key={w.id}
                      href={w.source_url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="group block"
                    >
                      {card}
                    </a>
                  );
                }
                if (!isOutreach && w.short_code) {
                  return (
                    <Link
                      key={w.id}
                      to="/piece/$code"
                      params={{ code: w.short_code }}
                      className="group block"
                    >
                      {card}
                    </Link>
                  );
                }
                return (
                  <div key={w.id} className="group block">
                    {card}
                  </div>
                );
              })}
            </div>
          )}
        </section>
        )}
      </main>
    </div>
  );
}
