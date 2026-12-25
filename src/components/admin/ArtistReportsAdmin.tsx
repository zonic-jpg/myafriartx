import { useCallback, useEffect, useMemo, useState } from "react";
import { InsightsReport } from "@/components/insights/InsightsReport";
import { artistReportConfig, reportRpc } from "@/lib/artist-report";

type Line = { id: string; name: string; code: string | null; level: string; works: number };
const WORDS: Record<string, string> = { basic: "Free view", gift: "Full report: given by the team", paid: "Full report: paid" };
const btn = "inline-flex min-h-10 items-center justify-center rounded-md border px-3 text-sm font-medium disabled:opacity-50";

/**
 * Admin > Artists: which report each artist sees, the gift of the full report to promoted artists,
 * and the team's own look at any artist's report.
 */
export function ArtistReportsAdmin() {
  const [rows, setRows] = useState<Line[] | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [reportFor, setReportFor] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [find, setFind] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await reportRpc("artist_report_levels");
    setRows(error ? null : ((data as Line[] | null) ?? []));
  }, []);
  useEffect(() => { if (open && rows === undefined) void load(); }, [open, rows, load]);

  const gift = async (id: string, on: boolean) => {
    setBusy(id);
    setMsg(null);
    const { error } = await reportRpc("artist_report_gift", { p_artist: id, p_on: on });
    setBusy(null);
    if (error) { setMsg("That could not be changed. Please try again."); return; }
    setMsg(on ? "Full report opened for this artist." : "Full report taken back.");
    void load();
  };
  const shown = useMemo(() => { const q = find.trim().toLowerCase(); return (rows ?? []).filter((r) => !q || r.name.toLowerCase().includes(q)); }, [rows, find]);
  const report = useMemo(() => (reportFor ? artistReportConfig({ artistId: reportFor }) : null), [reportFor]);

  return (
    <section className="mb-6 rounded-xl border bg-card p-4" data-artist-reports>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-medium">Artist reports</p>
          <p className="text-sm text-muted-foreground">Every artist has the free view. Give the full report to promoted artists, or open any artist's report.</p>
        </div>
        <button type="button" className={btn} onClick={() => setOpen((v) => !v)} data-ar-toggle aria-expanded={open}>{open ? "Hide" : "Show artists"}</button>
      </div>
      {open ? (
        <div className="mt-4">
          {rows === undefined ? <p className="text-sm text-muted-foreground">Loading…</p> : rows === null ? <p className="text-sm text-destructive" role="alert">The list could not be loaded. Please try again.</p> : (
            <>
              <input className="mb-3 h-10 w-full max-w-sm rounded-md border bg-background px-3 text-sm" placeholder="Find an artist" value={find} onChange={(e) => setFind(e.target.value)} data-ar-find aria-label="Find an artist" />
              {msg ? <p className="mb-2 text-sm" role="status" data-ar-msg>{msg}</p> : null}
              <ul className="divide-y">
                {shown.map((r) => (
                  <li key={r.id} className="py-3" data-ar-row={r.id} data-ar-level={r.level}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{r.name}</p>
                        <p className="text-xs text-muted-foreground">{r.works} work{r.works === 1 ? "" : "s"} on show · {WORDS[r.level] ?? r.level}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {r.level === "basic" ? <button type="button" className={btn} disabled={busy === r.id} onClick={() => void gift(r.id, true)} data-ar-gift="give">Give the full report</button> : null}
                        {r.level === "gift" ? <button type="button" className={btn} disabled={busy === r.id} onClick={() => void gift(r.id, false)} data-ar-gift="take">Take it back</button> : null}
                        <button type="button" className={btn} onClick={() => setReportFor((cur) => (cur === r.id ? null : r.id))} data-ar-open>{reportFor === r.id ? "Close report" : "Open report"}</button>
                      </div>
                    </div>
                    {reportFor === r.id && report ? (
                      <div className="mt-3 rounded-lg border bg-white p-3 text-black" data-ar-report>
                        <InsightsReport config={report} />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
              {shown.length === 0 ? <p className="text-sm text-muted-foreground">No artist matches.</p> : null}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
