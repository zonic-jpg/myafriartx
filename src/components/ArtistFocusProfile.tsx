import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  parseProfile,
  profileInline,
  type ProfileBlock,
  type ProfilePicture,
} from "@/components/ProfileText";
import { waShare } from "@/lib/wa-share";

// The profile page for every artist. A write-up with sections ("## " headings) fills every part;
// an artist with a plain write-up, or none yet, gets the same frame filled from the details on record.
// Conventions the write-up can use, all optional:
//   "At a glance" + a list of "Label: value" lines  -> the fact tiles beside the portrait
//   a section with three or more pictures           -> a gallery
//   a section with one or two pictures              -> text beside the pictures
//   a list of "Label: text" lines                   -> a timeline
//   a section whose title starts with "Why"         -> the highlighted statement
//   "Sources"                                       -> the small list of links at the foot
type Section = { title: string; blocks: ProfileBlock[] };

const LABELLED = /^([^:]{2,40}):\s+(.+)$/;

function splitSections(blocks: ProfileBlock[]): { intro: ProfileBlock[]; sections: Section[] } {
  const intro: ProfileBlock[] = [];
  const sections: Section[] = [];
  for (const b of blocks) {
    if (b.kind === "heading") sections.push({ title: b.text, blocks: [] });
    else if (sections.length) sections[sections.length - 1].blocks.push(b);
    else intro.push(b);
  }
  return { intro, sections };
}

function picturesOf(blocks: ProfileBlock[]): ProfilePicture[] {
  return blocks.flatMap((b) => (b.kind === "pictures" ? b.pictures : []));
}

// Two columns of pictures on a phone, three on a wider screen.
function useGalleryColumns() {
  const [n, setN] = useState(2);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const apply = () => setN(mq.matches ? 3 : 2);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  return n;
}

// Each picture goes to the shortest column so far, so the columns end close to level.
function intoColumns(pictures: ProfilePicture[], count: number): ProfilePicture[][] {
  const columns: ProfilePicture[][] = Array.from({ length: count }, () => []);
  const heights = new Array<number>(count).fill(0);
  for (const p of pictures) {
    let k = 0;
    for (let c = 1; c < count; c++) if (heights[c] < heights[k] - 0.001) k = c;
    columns[k].push(p);
    heights[k] += (p.width && p.height ? p.height / p.width : 1.25) + 0.14;
  }
  return columns;
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <div>
      <span className="block h-1 w-10 rounded-none bg-primary" />
      <h2 className="mt-3 font-display text-2xl leading-tight sm:text-[28px]">{children}</h2>
    </div>
  );
}

function Blocks({ blocks, id }: { blocks: ProfileBlock[]; id: string }) {
  return (
    <div className="space-y-4">
      {blocks.map((b, i) => {
        if (b.kind === "text") {
          return (
            <p key={i} className="text-[15px] leading-relaxed text-foreground/90">
              {profileInline(b.text, `${id}-${i}`)}
            </p>
          );
        }
        if (b.kind === "list") {
          const labelled = b.items.every((l) => LABELLED.test(l));
          if (labelled) {
            return (
              <ol key={i} data-focus-timeline className="relative space-y-5 border-l border-border pl-5">
                {b.items.map((l, j) => {
                  const m = LABELLED.exec(l)!;
                  return (
                    <li key={j} className="relative">
                      <span className="absolute -left-[25.5px] top-1 h-2.5 w-2.5 rounded-full bg-primary ring-4 ring-background" />
                      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
                        {m[1]}
                      </p>
                      <p className="mt-1 text-[15px] leading-relaxed text-foreground/90">
                        {profileInline(m[2].charAt(0).toUpperCase() + m[2].slice(1), `${id}-${i}-${j}`)}
                      </p>
                    </li>
                  );
                })}
              </ol>
            );
          }
          return (
            <ul key={i} className="list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed">
              {b.items.map((l, j) => (
                <li key={j}>{profileInline(l, `${id}-${i}-${j}`)}</li>
              ))}
            </ul>
          );
        }
        return null;
      })}
    </div>
  );
}

function Lightbox({
  pictures,
  index,
  onClose,
  onMove,
}: {
  pictures: ProfilePicture[];
  index: number;
  onClose: () => void;
  onMove: (step: number) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onMove(1);
      if (e.key === "ArrowLeft") onMove(-1);
    };
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose, onMove]);
  const p = pictures[index];
  if (!p) return null;
  const many = pictures.length > 1;
  const round =
    "flex h-11 w-11 items-center justify-center rounded-none bg-white/15 text-xl text-white backdrop-blur transition hover:bg-white/25";
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Picture viewer"
      data-focus-lightbox
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-black/90 p-4"
      onClick={onClose}
    >
      <button type="button" aria-label="Close" onClick={onClose} className={`absolute right-3 top-3 ${round}`}>
        ×
      </button>
      <img
        src={p.src}
        alt={p.caption}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[76vh] max-w-full rounded-lg object-contain"
      />
      <p className="mt-3 max-w-2xl text-center text-sm leading-snug text-white/90">{p.caption}</p>
      {many && (
        <div className="mt-4 flex items-center gap-4" onClick={(e) => e.stopPropagation()}>
          <button type="button" aria-label="Previous picture" onClick={() => onMove(-1)} className={round}>
            ‹
          </button>
          <span className="text-xs tabular-nums text-white/70">
            {index + 1} / {pictures.length}
          </span>
          <button type="button" aria-label="Next picture" onClick={() => onMove(1)} className={round}>
            ›
          </button>
        </div>
      )}
    </div>
  );
}

export function ArtistFocusProfile({
  artist: a,
  focusLabel,
  website,
  editorialNote,
  adminLine,
  unclaimedNote,
}: {
  artist: any;
  focusLabel: string | null;
  website: string | null;
  editorialNote: boolean;
  adminLine?: string | null;
  /** Set (even to "") for a listing made from public information that the artist has not claimed. */
  unclaimedNote?: string | null;
}) {
  const { intro, sections } = useMemo(() => {
    const parts = splitSections(parseProfile(a.bio || ""));
    // A plain write-up: the opening stays beside the portrait and the rest becomes one section below.
    const texts = parts.intro.filter((b) => b.kind === "text");
    if (parts.sections.length === 0 && texts.length > 2) {
      const first = String(a.name || "").trim().split(/\s+/)[0] || "the artist";
      const lead: ProfileBlock[] = texts.slice(0, 2);
      return {
        intro: lead,
        sections: [{ title: `About ${first}`, blocks: parts.intro.filter((b) => !lead.includes(b)) }],
      };
    }
    return parts;
  }, [a.bio, a.name]);
  const [portraitFailed, setPortraitFailed] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const galleryColumns = useGalleryColumns();

  const glance = sections.find((s) => s.title.toLowerCase() === "at a glance") ?? null;
  const written = (glance?.blocks ?? [])
    .flatMap((b) => (b.kind === "list" ? b.items : []))
    .map((l) => LABELLED.exec(l))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ label: m[1], value: m[2] }));
  // No "At a glance" in the write-up: the tiles come from the details on record, so every page has them.
  const plain = (v: unknown) => {
    const t = String(v ?? "").replace(/_/g, " ").trim();
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
  };
  const onRecord = [
    { label: "Medium", value: plain(a.primary_medium) },
    { label: "Country", value: plain(a.country) },
    { label: "Based in", value: plain(a.domicile_city) },
    { label: "Era", value: plain(a.era) },
    { label: "Studied at", value: plain(a.alma_mater) },
    { label: "Born", value: a.date_of_birth ? String(new Date(a.date_of_birth).getFullYear()) : "" },
  ].filter((f) => f.value && f.value !== "NaN");
  const facts = written.length ? written : onRecord;
  const body = sections.filter((s) => s !== glance);
  const allPictures = useMemo(() => body.flatMap((s) => picturesOf(s.blocks)), [body]);
  const move = (step: number) =>
    setOpen((i) => (i == null ? i : (i + step + allPictures.length) % allPictures.length));

  const kindOf = (s: Section) => {
    const t = s.title.toLowerCase();
    const n = picturesOf(s.blocks).length;
    if (t === "sources") return "sources";
    if (t.startsWith("why ")) return "statement";
    if (n >= 3) return "gallery";
    if (n >= 1) return "split";
    return "text";
  };

  // Text-only sections that follow one another sit side by side on wide screens.
  const groups: Section[][] = [];
  for (const s of body) {
    const last = groups[groups.length - 1];
    if (last && kindOf(s) === "text" && kindOf(last[0]) === "text" && last.length < 2) last.push(s);
    else groups.push([s]);
  }

  const picture = (p: ProfilePicture, key: number) => (
    <figure
      key={key}
      data-focus-picture
      className="break-inside-avoid overflow-hidden rounded-xl border border-border bg-card"
    >
      <button
        type="button"
        onClick={() => setOpen(allPictures.indexOf(p))}
        aria-label={`Open picture: ${p.caption || a.name}`}
        className="block w-full overflow-hidden bg-muted"
      >
        <img
          src={p.src}
          alt={p.caption}
          loading="lazy"
          decoding="async"
          style={p.width && p.height ? { aspectRatio: `${p.width} / ${p.height}` } : undefined}
          className="h-auto w-full transition duration-300 hover:scale-[1.02]"
        />
      </button>
      {p.caption && (
        <figcaption className="px-3 py-2 text-xs leading-snug text-muted-foreground">{p.caption}</figcaption>
      )}
    </figure>
  );

  const initials = String(a.name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w: string) => w.charAt(0).toUpperCase())
    .join("");
  const meta = [plain(a.primary_medium), a.country, a.domicile_city].filter(Boolean).join(" · ");
  const born = a.date_of_birth ? `b. ${new Date(a.date_of_birth).getFullYear()}` : "";

  return (
    <div className="space-y-10 sm:space-y-12" data-focus-profile>
      <header
        data-focus-hero
        className="overflow-hidden rounded-none border border-border bg-card shadow-sm"
      >
        <div className="grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="bg-muted">
            {a.portrait_url && !portraitFailed ? (
              <img
                src={a.portrait_url}
                alt={a.name}
                onError={() => setPortraitFailed(true)}
                className="aspect-[4/5] w-full object-cover object-bottom md:aspect-auto md:h-full md:object-center"
              />
            ) : (
              <div
                aria-label={a.name}
                data-focus-initials
                className="flex aspect-[4/3] w-full items-center justify-center bg-zinc-900 font-display text-6xl tracking-wide text-white md:aspect-auto md:h-full md:min-h-[360px]"
              >
                {initials}
              </div>
            )}
          </div>
          <div className="flex flex-col justify-center gap-4 p-5 sm:p-8 lg:p-10">
            {adminLine && (
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{adminLine}</p>
            )}
            {focusLabel && (
              <p
                data-artist-focus
                className="w-fit rounded-none border border-primary/40 bg-primary/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary"
              >
                {focusLabel}
              </p>
            )}
            <div>
              <h1 className="font-display text-4xl leading-[1.05] sm:text-5xl">{a.name}</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {[meta, born].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="space-y-3" data-focus-intro>
              {intro.map((b, i) =>
                b.kind === "text" ? (
                  <p
                    key={i}
                    className={
                      i === 0
                        ? "text-base leading-relaxed sm:text-lg sm:leading-relaxed"
                        : "text-[15px] leading-relaxed text-foreground/85"
                    }
                  >
                    {profileInline(b.text, `intro-${i}`)}
                  </p>
                ) : null,
              )}
              {intro.length === 0 && unclaimedNote == null && (
                <p data-focus-empty className="text-[15px] leading-relaxed text-muted-foreground">
                  {a.name} is listed on MyAfriArt. The details on record are shown here, and works appear
                  below as they are added.
                </p>
              )}
              {unclaimedNote != null && (
                <div data-focus-unclaimed className="border border-dashed border-border bg-muted/40 p-3 text-sm">
                  <p className="font-medium">Unclaimed artist profile</p>
                  <p className="mt-1 text-muted-foreground">
                    MyAfriArt created this listing from public information so the artist can be found and
                    invited. {a.name} has not claimed it and is not a MyAfriArt member. Only the details
                    shown here are on record.
                  </p>
                  {unclaimedNote && (
                    <p className="mt-2 text-muted-foreground">
                      <span className="text-foreground">Curator note:</span> {unclaimedNote}
                    </p>
                  )}
                </div>
              )}
            </div>
            {facts.length > 0 && (
              <dl data-focus-facts className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {facts.map((f, i) => (
                  <div key={i} className="rounded-xl border border-border bg-background px-3 py-2.5">
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      {f.label}
                    </dt>
                    <dd className="mt-0.5 text-sm font-medium leading-snug">{f.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              {a.short_code && (
                <a
                  data-wa-share
                  href={waShare(`${a.name} on MyAfriArt: https://myafriart.com/artist/${a.short_code}`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-none bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:opacity-90"
                >
                  Share on WhatsApp
                </a>
              )}
              {website && (
                <a
                  href={website}
                  target="_blank"
                  rel="noreferrer noopener nofollow ugc"
                  className="rounded-none border border-border px-4 py-2 text-sm font-medium transition hover:bg-accent"
                >
                  Visit the artist's website
                </a>
              )}
            </div>
          </div>
        </div>
      </header>

      {groups.map((group, gi) => {
        const first = group[0];
        const kind = kindOf(first);

        if (kind === "gallery") {
          const pics = picturesOf(first.blocks);
          const rest = first.blocks.filter((b) => b.kind !== "pictures");
          return (
            <section key={gi} data-focus-section="gallery">
              <SectionTitle>{first.title}</SectionTitle>
              <div className="mt-5 flex items-start gap-3" data-focus-gallery>
                {intoColumns(pics, galleryColumns).map((column, c) => (
                  <div key={c} className="flex min-w-0 flex-1 flex-col gap-3">
                    {column.map((p) => picture(p, allPictures.indexOf(p)))}
                  </div>
                ))}
              </div>
              {rest.length > 0 && (
                <div className="mt-3 text-xs text-muted-foreground [&_p]:text-xs [&_p]:text-muted-foreground">
                  <Blocks blocks={rest} id={`g${gi}`} />
                </div>
              )}
            </section>
          );
        }

        if (kind === "split") {
          const pics = picturesOf(first.blocks);
          const rest = first.blocks.filter((b) => b.kind !== "pictures");
          return (
            <section
              key={gi}
              data-focus-section="split"
              className="grid gap-6 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:gap-8"
            >
              <div className="rounded-2xl border border-border bg-card p-5 sm:p-7">
                <SectionTitle>{first.title}</SectionTitle>
                <div className="mt-5">
                  <Blocks blocks={rest} id={`s${gi}`} />
                </div>
              </div>
              <div className="space-y-3">
                {pics.map((p, i) => picture(p, i))}
              </div>
            </section>
          );
        }

        if (kind === "statement") {
          return (
            <section
              key={gi}
              data-focus-section="statement"
              className="rounded-none border border-primary/20 bg-gradient-to-br from-primary/10 via-background to-primary/5 px-5 py-8 text-center sm:px-10 sm:py-12"
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
                {first.title}
              </p>
              {first.blocks.map((b, i) =>
                b.kind === "text" ? (
                  <p
                    key={i}
                    className="mx-auto mt-3 max-w-3xl font-display text-xl leading-snug sm:text-2xl sm:leading-snug"
                  >
                    {profileInline(b.text, `w${gi}-${i}`)}
                  </p>
                ) : null,
              )}
            </section>
          );
        }

        if (kind === "sources") {
          const items = first.blocks.flatMap((b) => (b.kind === "list" ? b.items : []));
          return (
            <section key={gi} data-focus-section="sources" className="border-t border-border pt-5">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                {first.title}
              </h2>
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                {items.map((l, i) => (
                  <span key={i}>{profileInline(l, `src${gi}-${i}`)}</span>
                ))}
              </p>
            </section>
          );
        }

        return (
          <div
            key={gi}
            data-focus-section="text"
            className={`grid gap-6 ${group.length > 1 ? "md:grid-cols-2" : ""}`}
          >
            {group.map((s, si) => (
              <section
                key={si}
                className={`rounded-2xl border border-border bg-card p-5 sm:p-7 ${
                  group.length === 1 ? "md:grid md:grid-cols-[minmax(0,3fr)_minmax(0,9fr)] md:gap-8" : ""
                }`}
              >
                <SectionTitle>{s.title}</SectionTitle>
                <div className={group.length === 1 ? "mt-5 md:mt-1" : "mt-5"}>
                  <Blocks blocks={s.blocks} id={`t${gi}-${si}`} />
                </div>
              </section>
            ))}
          </div>
        );
      })}

      {editorialNote && (
        <p
          data-editorial-note
          className="rounded-xl border border-dashed border-border bg-muted/40 p-3 text-xs text-muted-foreground"
        >
          Editorial profile written by MyAfriArt from published sources. {a.name} has not yet joined
          MyAfriArt, and works will be offered here only with the artist's agreement.
        </p>
      )}
      <p className="text-xs text-muted-foreground">Views: {a.view_count ?? 0}</p>

      {open != null && (
        <Lightbox pictures={allPictures} index={open} onClose={() => setOpen(null)} onMove={move} />
      )}
    </div>
  );
}
