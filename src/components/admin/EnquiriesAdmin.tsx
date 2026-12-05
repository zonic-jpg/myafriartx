/**
 * Admin > Enquiries: questions buyers send about "price on request" works.
 * The team gets the artist's answer (the artist's contact is shown here, to admins only)
 * and writes the reply the buyer sees on the artwork page.
 */
import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { callAdminBridge, type PriceEnquiry } from "@/lib/admin-bridge";
import { publicMessage } from "@/lib/public-message";

type Filter = "new" | "answered" | "closed" | "all";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "new", label: "Waiting for a reply" },
  { id: "answered", label: "Answered" },
  { id: "closed", label: "Closed" },
  { id: "all", label: "All" },
];

const when = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

export function EnquiriesAdmin() {
  const [filter, setFilter] = useState<Filter>("new");
  const [items, setItems] = useState<PriceEnquiry[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [replies, setReplies] = useState<Record<string, string>>({});

  const load = useCallback(async (status: Filter, spinner = true) => {
    if (spinner) setLoading(true);
    try {
      const res = await callAdminBridge<{ enquiries: PriceEnquiry[] }>("enquiries.list", { status });
      setItems(res.enquiries ?? []);
      setNotice(null);
    } catch (e) {
      setItems([]);
      setNotice(publicMessage(e, "The enquiries could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  const answer = async (item: PriceEnquiry, close: boolean) => {
    const reply = (replies[item.id] ?? "").trim();
    if (!close && reply.length < 2) return toast.error("Write the reply the buyer will see.");
    setBusyId(item.id);
    try {
      await callAdminBridge("enquiries.answer", { id: item.id, reply, status: close ? "closed" : "answered" });
      toast.success(close ? "Closed." : "Reply saved. The buyer sees it on the artwork page.");
      setReplies((r) => ({ ...r, [item.id]: "" }));
    } catch (e) {
      toast.error(publicMessage(e, "That could not be saved."));
    } finally {
      setBusyId(null);
      await load(filter, false);
    }
  };

  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl">Price enquiries</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Buyers ask here about works with no public price. Get the artist's answer, then write the reply. The buyer
            sees your reply on the artwork page when signed in. Email is not switched on yet, so nothing is emailed.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(filter)}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Refresh
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`rounded-full border px-3 py-1 text-xs ${filter === f.id ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted"}`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {notice && <p className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{notice}</p>}

      {loading ? (
        <div className="mt-4 space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : items.length === 0 && !notice ? (
        <p className="mt-6 text-sm text-muted-foreground">Nothing here.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map((item) => (
            <li key={item.id} className="rounded-xl border border-border bg-background p-4 text-sm" data-enquiry={item.id}>
              <div className="flex gap-3">
                {item.artwork?.image_url && (
                  <img src={item.artwork.image_url} alt="" className="h-16 w-16 shrink-0 rounded-md bg-muted object-cover" loading="lazy" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {item.artwork?.short_code ? (
                      <a href={`/piece/${item.artwork.short_code}`} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                        {item.artwork.title}
                      </a>
                    ) : (
                      (item.artwork?.title ?? "Artwork no longer listed")
                    )}
                    {item.artist_name ? <span className="font-normal text-muted-foreground"> · {item.artist_name}</span> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    From {item.buyer_email ?? "a signed-in member"} · {when(item.created_at)}
                  </p>
                  <p className="mt-2 whitespace-pre-line break-words">{item.message}</p>
                  <p className="mt-2 break-all text-xs text-muted-foreground">
                    Artist contact: {item.artist_contact ?? "no email on file for this artist"}
                    {item.artist_website ? ` · ${item.artist_website}` : ""}
                  </p>
                </div>
              </div>

              {item.status === "new" ? (
                <div className="mt-3 space-y-2">
                  <label htmlFor={`reply-${item.id}`} className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Reply the buyer will see
                  </label>
                  <textarea
                    id={`reply-${item.id}`}
                    className="min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={replies[item.id] ?? ""}
                    onChange={(e) => setReplies((r) => ({ ...r, [item.id]: e.target.value }))}
                    maxLength={2000}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void answer(item, false)}
                      className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50"
                    >
                      Send reply
                    </button>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void answer(item, true)}
                      className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-50"
                    >
                      Close without a reply
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 rounded-lg bg-muted/50 p-3">
                  <p className="text-xs text-muted-foreground">
                    {item.status === "answered" ? "Answered" : "Closed"}
                    {item.answered_by ? ` by ${item.answered_by}` : ""}
                    {item.answered_at ? ` · ${when(item.answered_at)}` : ""}
                  </p>
                  {item.reply && <p className="mt-1 whitespace-pre-line break-words">{item.reply}</p>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
