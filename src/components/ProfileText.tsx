import type { ReactNode } from "react";

// A profile is written as plain text with light structure:
//   a blank line starts a new block,
//   "## " makes a sub-heading,
//   "- " makes a list item,
//   [label](https://…) makes a link,
//   a block made only of ![caption](https://…) lines is a set of pictures.
// A picture address may end with its size, "#1200x1600", so the page can lay pictures out before they load.
export type ProfilePicture = { caption: string; src: string; width?: number; height?: number };
export type ProfileBlock =
  | { kind: "heading"; text: string }
  | { kind: "text"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "pictures"; pictures: ProfilePicture[] };

const PICTURE = /^!\[([^\]]*)\]\((https:\/\/[^\s)#]+)(?:#(\d{2,5})x(\d{2,5}))?\)$/;

export function parseProfile(text: string): ProfileBlock[] {
  const out: ProfileBlock[] = [];
  const chunks = String(text || "")
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  for (const chunk of chunks) {
    const lines = chunk
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 1 && lines[0].startsWith("## ")) {
      out.push({ kind: "heading", text: lines[0].slice(3).trim() });
    } else if (lines.every((l) => PICTURE.test(l))) {
      out.push({
        kind: "pictures",
        pictures: lines.map((l) => {
          const m = PICTURE.exec(l)!;
          return m[3] && m[4]
            ? { caption: m[1], src: m[2], width: Number(m[3]), height: Number(m[4]) }
            : { caption: m[1], src: m[2] };
        }),
      });
    } else if (lines.every((l) => l.startsWith("- "))) {
      out.push({ kind: "list", items: lines.map((l) => l.slice(2).trim()) });
    } else {
      out.push({ kind: "text", text: lines.join(" ") });
    }
  }
  return out;
}

export function isRichProfile(text: string | null | undefined): boolean {
  return /(^|\n)## \S/.test(String(text || ""));
}

export function profileInline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g;
  let last = 0;
  let n = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(
      <a
        key={`${key}-${n++}`}
        href={m[2]}
        target="_blank"
        rel="noreferrer noopener nofollow"
        className="underline underline-offset-4"
      >
        {m[1]}
      </a>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

// The simple, single-column rendering, used where a profile has no sections.
export function ProfileText({ text }: { text: string }) {
  const blocks = parseProfile(text);
  return (
    <div className="max-w-prose space-y-3 text-sm leading-relaxed" data-profile-text>
      {blocks.map((b, i) => {
        if (b.kind === "heading") {
          return (
            <h2 key={i} className="pt-2 font-display text-lg">
              {b.text}
            </h2>
          );
        }
        if (b.kind === "pictures") {
          return (
            <div
              key={i}
              data-profile-pictures
              className={b.pictures.length === 1 ? "max-w-md" : "columns-2 gap-3"}
            >
              {b.pictures.map((p, j) => (
                <figure key={j} className="mb-3 break-inside-avoid">
                  <a href={p.src} target="_blank" rel="noreferrer noopener">
                    <img
                      src={p.src}
                      alt={p.caption}
                      loading="lazy"
                      decoding="async"
                      className="h-auto w-full rounded-md border border-border bg-muted"
                    />
                  </a>
                  {p.caption && (
                    <figcaption className="mt-1 text-xs leading-snug text-muted-foreground">
                      {p.caption}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
          );
        }
        if (b.kind === "list") {
          return (
            <ul key={i} className="list-disc space-y-1.5 pl-5">
              {b.items.map((l, j) => (
                <li key={j}>{profileInline(l, `${i}-${j}`)}</li>
              ))}
            </ul>
          );
        }
        return <p key={i}>{profileInline(b.text, String(i))}</p>;
      })}
    </div>
  );
}
