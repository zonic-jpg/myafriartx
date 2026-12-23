import { createFileRoute, Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { waShare } from "@/lib/wa-share";
import { useServerFn } from "@tanstack/react-start";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { getArtistDetail, bumpView } from "@/lib/catalogue.functions";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { localImageForKey } from "@/lib/local-image-assets";
import { outreachWebsiteHref } from "@/lib/outreach-artists";
import { ProfileText, isRichProfile } from "@/components/ProfileText";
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
  const [portraitFailed, setPortraitFailed] = useState(false);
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

      <main className={`mx-auto space-y-8 px-4 py-8 sm:px-6 ${rich ? "max-w-6xl" : "max-w-5xl"}`}>
        {rich ? (
          <ArtistFocusProfile
            artist={a}
            focusLabel={focusLabel}
            website={website}
            editorialNote={!isOutreach && a.outreach_status === "seed" && works.length === 0}
            adminLine={isAdmin ? `${a.short_code} · UUID ${a.id}` : null}
          />
        ) : (
        <section className="grid gap-6 md:grid-cols-[200px_1fr]">
          <div className="aspect-square overflow-hidden rounded-lg border border-border bg-muted">
            {a.portrait_url && !portraitFailed ? (
              <img
                src={a.portrait_url}
                alt={a.name}
                onError={() => setPortraitFailed(true)}
                className="h-full w-full object-contain"
              />
            ) : (
              // No portrait supplied: show the artist's initials, never a stand-in photo of someone else.
              <div
                aria-label={a.name}
                className="flex h-full w-full items-center justify-center bg-gradient-to-br from-purple-600 to-red-500 font-display text-5xl text-white"
              >
                {String(a.name || "?")
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((w: string) => w.charAt(0).toUpperCase())
                  .join("")}
              </div>
            )}
          </div>
          <div className="space-y-2">
            {isAdmin && (
              <p className="text-xs uppercase tracking-wider text-muted-foreground">
                {a.short_code} · UUID {a.id}
              </p>
            )}
            {focusLabel && (
              <p
                data-artist-focus
                className="w-fit rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary"
              >
                {focusLabel}
              </p>
            )}
            <h1 className="font-display text-3xl">{a.name}</h1>
            <p className="text-sm text-muted-foreground">
              {[a.primary_medium, a.country, a.domicile_city].filter(Boolean).join(" · ")}
              {a.date_of_birth ? ` · b. ${new Date(a.date_of_birth).getFullYear()}` : ""}
            </p>
            {a.short_code && (
              <a
                data-wa-share
                href={waShare(`${a.name} on MyAfriArt: https://myafriart.com/artist/${a.short_code}`)}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-fit text-sm underline underline-offset-2"
              >
                Share on WhatsApp
              </a>
            )}
            {a.bio && <ProfileText text={a.bio} />}
            {!isOutreach && a.outreach_status === "seed" && a.bio && works.length === 0 && (
              <p
                data-editorial-note
                className="max-w-prose rounded-md border border-dashed border-border bg-muted/40 p-3 text-xs text-muted-foreground"
              >
                Editorial profile written by MyAfriArt from published sources. {a.name} has not yet
                joined MyAfriArt, and works will appear here only with the artist's agreement.
              </p>
            )}
            {website && (
              <a
                href={website}
                target="_blank"
                rel="noreferrer noopener nofollow ugc"
                className="inline-block break-all text-sm underline underline-offset-4"
              >
                {a.website}
              </a>
            )}
            {isOutreach && (
              <div className="rounded-md border border-dashed border-border bg-muted/40 p-3 text-sm">
                <p className="font-medium">Unclaimed artist profile</p>
                <p className="mt-1 text-muted-foreground">
                  MyAfriArt created this listing from public information so the artist can be found
                  and invited. {a.name} has not claimed it and is not a MyAfriArt member. Only the
                  details shown here are on record.
                </p>
                {a.outreach_note && (
                  <p className="mt-2 text-muted-foreground">
                    <span className="text-foreground">Curator note:</span> {a.outreach_note}
                  </p>
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground">Views: {a.view_count ?? 0}</p>
          </div>
        </section>
        )}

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
                          className="h-full w-full object-contain transition group-hover:opacity-90"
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
