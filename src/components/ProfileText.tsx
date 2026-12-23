import type { ReactNode } from "react";

// A profile written as plain text with light structure: a blank line starts a new block,
// "## " makes a sub-heading, "- " makes a list item and [label](https://…) makes a link.
function inline(text: string, key: string): ReactNode[] {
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

export function ProfileText({ text }: { text: string }) {
  const blocks = String(text || "")
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  return (
    <div className="max-w-prose space-y-3 text-sm leading-relaxed" data-profile-text>
      {blocks.map((b, i) => {
        const lines = b
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length === 1 && lines[0].startsWith("## ")) {
          return (
            <h2 key={i} className="pt-2 font-display text-lg">
              {lines[0].slice(3)}
            </h2>
          );
        }
        if (lines.every((l) => l.startsWith("- "))) {
          return (
            <ul key={i} className="list-disc space-y-1.5 pl-5">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.slice(2), `${i}-${j}`)}</li>
              ))}
            </ul>
          );
        }
        return <p key={i}>{inline(lines.join(" "), String(i))}</p>;
      })}
    </div>
  );
}
