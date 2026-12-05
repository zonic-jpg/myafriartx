/**
 * "Price on request" works: lets a signed-in buyer ask about the price.
 *
 * The question goes to the MyAfriArt team (Admin > Enquiries), who get the
 * artist's answer and reply here. Buyer and artist contact details are never
 * shown to each other or to the public. All rules (signed in, one open
 * question per work, daily limit, message length) are enforced by the
 * database functions ask_about_price and my_price_enquiries.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { publicMessage } from "@/lib/public-message";

type Mine = { id: string; message: string; status: string; reply: string | null; created_at: string; answered_at: string | null };

const day = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

export function PriceEnquiry({ artworkId, title, returnTo }: { artworkId: string; title: string; returnTo: string }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [mine, setMine] = useState<Mine[]>([]);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);

  const load = useCallback(async () => {
    const { data: sess } = await supabase.auth.getSession();
    const inNow = !!sess.session;
    setSignedIn(inNow);
    if (!inNow) return setMine([]);
    const { data, error } = await (supabase as any).rpc("my_price_enquiries", { p_artwork: artworkId });
    if (!error && Array.isArray(data)) setMine(data as Mine[]);
  }, [artworkId]);

  useEffect(() => {
    void load();
  }, [load]);

  const waiting = mine.some((m) => m.status === "new");

  const start = () => {
    setNote(null);
    if (!text) setText(`I am interested in "${title}". What is the price?`);
    setOpen(true);
  };

  const send = async () => {
    const message = text.trim();
    if (message.length < 10) return setNote({ kind: "bad", text: "Please write a little more, at least 10 characters." });
    setBusy(true);
    setNote(null);
    try {
      const { error } = await (supabase as any).rpc("ask_about_price", { p_artwork: artworkId, p_message: message });
      if (error) throw error;
      setOpen(false);
      setText("");
      setNote({ kind: "ok", text: "Sent. The reply will appear on this page when you are signed in." });
      await load();
    } catch (e) {
      setNote({ kind: "bad", text: publicMessage(e, "Your question could not be sent. Please try again.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-border p-4" data-price-enquiry>
      <div>
        <p className="text-sm font-medium">Price on request</p>
        <p className="mt-1 text-sm text-muted-foreground">
          The artist has not set a public price for this work. Ask, and the MyAfriArt team will get the artist's answer for you.
        </p>
      </div>

      {mine.map((m) => (
        <div key={m.id} className="rounded-lg bg-muted/50 p-3 text-sm">
          <p className="text-xs text-muted-foreground">You asked on {day(m.created_at)}</p>
          <p className="mt-1 whitespace-pre-line break-words">{m.message}</p>
          {m.reply ? (
            <div className="mt-2 border-t border-border pt-2">
              <p className="text-xs text-muted-foreground">Reply from MyAfriArt{m.answered_at ? ` on ${day(m.answered_at)}` : ""}</p>
              <p className="mt-1 whitespace-pre-line break-words">{m.reply}</p>
            </div>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">
              {m.status === "new" ? "Waiting for a reply. It will appear here." : "This question has been closed."}
            </p>
          )}
        </div>
      ))}

      {signedIn === false && (
        <div className="space-y-2">
          <p className="text-sm">Sign in to ask about the price, so we know where to send the answer.</p>
          <Link
            to="/login"
            search={{ redirect: returnTo }}
            className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground"
          >
            Sign in to ask about the price
          </Link>
        </div>
      )}

      {signedIn && !waiting && !open && (
        <button
          type="button"
          onClick={start}
          className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground"
        >
          {mine.length ? "Ask another question" : "Ask about the price"}
        </button>
      )}

      {signedIn && open && (
        <div className="space-y-2">
          <label htmlFor="priceEnquiryText" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Your question
          </label>
          <textarea
            id="priceEnquiryText"
            className="min-h-28 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={1000}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void send()}
              className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
            >
              {busy ? "Sending…" : "Send question"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setOpen(false)}
              className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted"
            >
              Cancel
            </button>
            <span className="text-xs text-muted-foreground">{text.length}/1000</span>
          </div>
        </div>
      )}

      {note && (
        <p role="status" className={`text-sm ${note.kind === "ok" ? "text-foreground" : "text-destructive"}`}>
          {note.text}
        </p>
      )}
    </div>
  );
}
