/**
 * Admin > Payouts: artists who have set up a profile on their own account.
 * A profile joins its artist page by itself when the first piece is approved and the page is plainly theirs.
 * Where the page already existed (for example an artist we listed before they signed up), the team joins it here.
 * Joining is what lets the artist enter their own payout account.
 */
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { callAdminBridge } from "@/lib/admin-bridge";
import { publicMessage } from "@/lib/public-message";

type Suggestion = { id: string; name: string; country: string | null; short_code: string | null };
type Account = {
  user_id: string;
  email: string | null;
  artist_name: string;
  country: string | null;
  city: string | null;
  created_at: string;
  joined: { id: string; name: string; short_code: string | null } | null;
  suggestions: Suggestion[];
};

export function ArtistAccountsAdmin() {
  const [rows, setRows] = useState<Account[] | null>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await callAdminBridge<{ accounts: Account[] }>("artistAccounts.list");
      setRows(res.accounts ?? []);
    } catch (e) {
      setRows([]);
      toast.error(publicMessage(e, "Artist accounts could not be loaded."));
    }
  }, []);
  useEffect(() => {
    (() => {
      void load();
    })();
  }, [load]);

  const join = async (a: Account, artistId: string | null, say: string) => {
    if (!artistId && !window.confirm(`Take ${a.artist_name}'s account off this artist page? They will no longer be able to set its payout account.`)) return;
    setBusy(a.user_id);
    try {
      await callAdminBridge("artistAccounts.join", { userId: a.user_id, artistId });
      toast.success(say);
      await load();
    } catch (e) {
      toast.error(publicMessage(e, "That could not be saved."));
    } finally {
      setBusy("");
    }
  };

  const list = rows ?? [];
  return (
    <section className="mt-8 rounded-lg border border-border p-4" data-artist-accounts>
      <p className="font-medium">Artist accounts</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Artists who set up their own profile. Once an account is joined to its artist page, the artist enters their own
        payout account under "My artist profile", and every piece they upload goes to that same page.
      </p>
      {rows === null ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p> : null}
      {rows && list.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No artist has set up a profile yet.</p> : null}
      <ul className="mt-3 divide-y divide-border text-sm">
        {list.map((a) => (
          <li key={a.user_id} className="py-3" data-artist-account-row={a.joined ? "joined" : "waiting"}>
            <p className="break-words">
              <span className="font-medium">{a.artist_name}</span>
              <span className="text-muted-foreground">
                {a.country ? ` · ${a.country}` : ""}
                {a.email ? ` · ${a.email}` : ""}
              </span>
            </p>
            {a.joined ? (
              <p className="mt-1 text-muted-foreground">
                Joined to {a.joined.name}
                {a.joined.short_code ? ` (${a.joined.short_code})` : ""}.{" "}
                <button type="button" className="underline underline-offset-2" disabled={busy === a.user_id} onClick={() => void join(a, null, "The account was taken off that page.")}>
                  Undo
                </button>
              </p>
            ) : a.suggestions.length ? (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">A page with this name already exists:</span>
                {a.suggestions.map((s) => (
                  <button key={s.id} type="button" className="rounded-md border border-border px-3 py-1.5 hover:bg-muted" disabled={busy === a.user_id}
                    data-artist-account-join onClick={() => void join(a, s.id, `${a.artist_name} now holds that artist page.`)}>
                    Join to {s.name}{s.short_code ? ` (${s.short_code})` : ""}{s.country ? `, ${s.country}` : ""}
                  </button>
                ))}
                <span className="w-full text-xs text-muted-foreground">Join only when you are sure this account belongs to that artist.</span>
              </div>
            ) : (
              <p className="mt-1 text-muted-foreground">No page yet. It is made and joined when you approve their first piece.</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
