import { useEffect, useState } from "react";
import { laterCounts, type LaterCounts } from "@/lib/later";

// For the artist: how many people parked their works to come back to. Counts only, never who.
export function ArtistSaves() {
  const [c, setC] = useState<LaterCounts | null>(null);
  useEffect(() => { let off = false; laterCounts().then((x) => { if (!off) setC(x); }); return () => { off = true; }; }, []);
  if (!c?.linked) return null;
  const tiles: [string, number, string][] = [
    ["Saved for later", c.saved ?? 0, "People who parked one of your works to come back to"],
    ["Reminders set", c.reminders ?? 0, "People who chose a time to look again"],
    ["Came back", c.came_back ?? 0, "People who returned to a work from their Saved list"],
  ];
  return (
    <section data-artist-saves className="mt-6 border border-border bg-card p-5">
      <p className="font-medium">Collectors who saved your works</p>
      <p className="mt-1 text-sm text-muted-foreground">A visitor who likes a work can park it and return to decide. These are counts only.</p>
      <div className="mt-4 grid grid-cols-3 border border-border text-center">
        {tiles.map(([label, value, hint]) => (
          <div key={label} title={hint} className="border-r border-border p-3 last:border-r-0">
            <p className="text-2xl font-semibold tabular-nums" data-artist-saves-value>{Number(value).toLocaleString()}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>
      {(c.works?.length ?? 0) > 0 && (
        <ul className="mt-3 text-sm" data-artist-saves-works>
          {c.works!.slice(0, 5).map((w) => (
            <li key={w.code} className="flex justify-between border-b border-border py-1.5 last:border-b-0">
              <span className="min-w-0 break-words pr-3">{w.title}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{w.saved} saved · {w.came_back} came back</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
