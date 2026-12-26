import React, { useState } from "react";
import { reminderChoices, whenLabel, icsHref, googleCalendarUrl, type LaterEvent } from "@/lib/laterKit";

// "Remind me": pick a time, and take it to your own calendar if you like. Used wherever something is saved for later.
export default function RemindMe({ title, details, url, current, onPick, fileName = "reminder" }: {
  title: string; details?: string; url?: string; current?: string | null; fileName?: string;
  onPick: (at: Date) => Promise<void> | void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Date | null>(current ? new Date(current) : null);
  const [error, setError] = useState<string | null>(null);

  async function choose(at: Date) {
    setBusy(true); setError(null);
    try { await onPick(at); setPicked(at); setOpen(false); }
    catch (e) { setError(e instanceof Error ? e.message : "That did not save. Please try again."); }
    finally { setBusy(false); }
  }

  const ev: LaterEvent | null = picked ? { title, details, url, at: picked } : null;

  return (
    <div data-remind className="text-sm">
      <button type="button" data-remind-open onClick={() => setOpen(!open)} aria-expanded={open}
        className="min-h-10 border border-zinc-300 bg-white px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50">
        {picked ? `Reminder: ${whenLabel(picked)}` : "Remind me"}
      </button>
      {open && (
        <div data-remind-choices className="mt-2 flex flex-wrap gap-2">
          {reminderChoices().map((c) => (
            <button key={c.key} type="button" data-remind-choice={c.key} disabled={busy} onClick={() => choose(c.at)}
              className="min-h-10 border border-zinc-300 bg-zinc-50 px-3 text-sm text-zinc-900 hover:bg-zinc-100 disabled:opacity-60">
              {c.label}
            </button>
          ))}
        </div>
      )}
      {ev && !open && (
        <p data-remind-calendar className="mt-1 text-xs text-zinc-600">
          Put it in your calendar:{" "}
          <a data-remind-ics href={icsHref(ev)} download={`${fileName}.ics`} className="font-medium text-zinc-900 underline">Calendar file</a>
          {" · "}
          <a data-remind-google href={googleCalendarUrl(ev)} target="_blank" rel="noopener noreferrer" className="font-medium text-zinc-900 underline">Google Calendar</a>
        </p>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  );
}
