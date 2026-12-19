/**
 * Admin > Panes: what members said when they asked for fewer reel emails or stopped them.
 * The answers carry no name or email. They are here so the team can see what to fix.
 */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type Row = { id: number; created_at: string; reason: string; detail: string | null; outcome: string; pace_before: string | null };
const REASON: Record<string, string> = {
  too_many: "Too many emails",
  not_my_taste: "The art was not to their taste",
  app_only: "Wants reels on the site only",
  not_me: "Did not ask for the emails",
  other: "Something else",
};
const PACE: Record<string, string> = { several_a_week: "more than one a week", weekly: "about one a week", monthly: "about one a month" };

export function ReelLeaversAdmin() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    let on = true;
    (async () => {
      const { data, error } = await (supabase as any).rpc("admin_notify_email_feedback");
      if (!on) return;
      if (error) setBad(true);
      setRows(Array.isArray(data) ? (data as Row[]) : []);
    })();
    return () => {
      on = false;
    };
  }, []);

  const list = rows ?? [];
  const stopped = list.filter((r) => r.outcome === "stopped").length;
  const kept = list.filter((r) => r.outcome === "kept_slower").length;
  return (
    <section className="mt-8 rounded-lg border border-border p-4" data-reel-leavers>
      <p className="font-medium">Why members stop reel emails</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Every "Stop these emails" link asks for a reason and offers fewer emails first.
        {rows ? ` So far ${kept} stayed on fewer emails and ${stopped} stopped.` : ""}
      </p>
      {bad ? <p className="mt-2 text-sm text-destructive">This list could not be loaded.</p> : null}
      {rows && list.length === 0 && !bad ? <p className="mt-2 text-sm text-muted-foreground">Nobody has used the link yet.</p> : null}
      {list.length > 0 ? (
        <ul className="mt-3 divide-y divide-border text-sm">
          {list.slice(0, 100).map((r) => (
            <li key={r.id} className="py-2" data-reel-leaver={r.outcome}>
              <span className="font-medium">{REASON[r.reason] ?? r.reason}</span>
              <span className="text-muted-foreground">
                {" · "}
                {r.outcome === "stopped" ? "stopped" : "stayed on fewer emails"}
                {r.pace_before ? ` (was getting ${PACE[r.pace_before] ?? r.pace_before})` : ""}
                {" · "}
                {new Date(r.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
              </span>
              {r.detail ? <p className="mt-1 break-words text-muted-foreground">“{r.detail}”</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
