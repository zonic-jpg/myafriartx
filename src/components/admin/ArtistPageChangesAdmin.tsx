import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { publicMessage } from "@/lib/public-message";

type Change = { user_id: string; artist_id: string; name: string; code: string | null; bio_now: string | null; portrait_now: string | null; bio_new: string | null; portrait_new: string | null; at: string | null };
const day = (iso: string | null) => { if (!iso) return ""; const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); };
const btn = "inline-flex min-h-10 items-center justify-center rounded-md px-4 text-sm font-medium disabled:opacity-50";

/**
 * Admin > Artists: changes an artist has asked for on their own public page (About text, portrait).
 * Nothing shows on the page until the team applies it here. The team can still edit any artist directly below.
 */
export function ArtistPageChangesAdmin({ onChange }: { onChange?: () => void }) {
  const [rows, setRows] = useState<Change[] | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await (supabase as any).rpc("artist_page_changes");
    setRows(error ? null : ((data as Change[]) ?? []));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const decide = async (c: Change, apply: boolean) => {
    setBusy(c.user_id);
    setMsg(null);
    const { data, error } = await (supabase as any).rpc("decide_artist_page_change", { p_user: c.user_id, p_apply: apply, p_note: notes[c.user_id] ?? null });
    setBusy(null);
    if (error || !data?.ok) return setMsg({ ok: false, text: data?.message || publicMessage(error, "That did not go through. Please try again.") });
    setMsg({ ok: true, text: apply ? `${c.name}'s page now shows the change.` : `${c.name} has been told why the change was not used.` });
    await load();
    onChange?.();
  };

  if (!rows || rows.length === 0) return msg ? <p role="status" data-apc-msg className="mb-4 rounded-md bg-muted px-3 py-2 text-sm">{msg.text}</p> : null;
  return (
    <section data-artist-page-changes className="mb-6 rounded-lg border border-zinc-300 bg-zinc-50 p-4">
      <p className="font-medium">Page changes from artists ({rows.length})</p>
      <p className="mt-1 text-sm text-muted-foreground">An artist has asked to change their own page. It shows on the site only after you apply it.</p>
      {msg ? <p role={msg.ok ? "status" : "alert"} data-apc-msg className={`mt-3 rounded-md px-3 py-2 text-sm ${msg.ok ? "bg-muted" : "bg-destructive/10 text-destructive"}`}>{msg.text}</p> : null}
      <ul className="mt-3 space-y-4">
        {rows.map((c) => (
          <li key={c.user_id} data-apc-row={c.user_id} className="rounded-md border border-border bg-card p-4">
            <p className="text-sm font-medium">{c.name} <span className="font-normal text-muted-foreground">· {c.code} · sent {day(c.at)}</span></p>
            {c.bio_new ? (
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">On the page now</p><p className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-none bg-muted/50 p-2 text-sm" data-apc-now>{c.bio_now || "Nothing yet"}</p></div>
                <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Asked for</p><p className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-none bg-background p-2 text-sm ring-1 ring-border" data-apc-new>{c.bio_new}</p></div>
              </div>
            ) : null}
            {c.portrait_new ? (
              <div className="mt-3 flex flex-wrap items-end gap-4">
                <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Portrait now</p><div className="mt-1 h-28 w-28 overflow-hidden rounded-none bg-muted">{c.portrait_now ? <img src={c.portrait_now} alt="" className="h-full w-full object-cover" /> : null}</div></div>
                <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Asked for</p><div className="mt-1 h-28 w-28 overflow-hidden rounded-none bg-muted ring-1 ring-border"><img src={c.portrait_new} alt="" className="h-full w-full object-cover" data-apc-portrait /></div></div>
              </div>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className={`${btn} bg-primary text-primary-foreground hover:opacity-90`} disabled={busy === c.user_id} onClick={() => void decide(c, true)} data-apc-apply>Apply to the page</button>
              <input className="min-h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm" placeholder="If not using it, say why" maxLength={600}
                value={notes[c.user_id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [c.user_id]: e.target.value }))} data-apc-note aria-label={`Why ${c.name}'s change is not being used`} />
              <button type="button" className={`${btn} border border-border hover:bg-muted`} disabled={busy === c.user_id} onClick={() => void decide(c, false)} data-apc-decline>Do not use</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
