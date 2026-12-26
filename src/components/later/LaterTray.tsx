import { useEffect, useState } from "react";
import { laterList, removeLater, remindLater, openedLater, dueCount, LATER_EVENT, type LaterItem } from "@/lib/later";
import RemindMe from "./RemindMe";

// The Saved list, reachable from any page once something is saved. Works the visitor parked, reminders first.
export function LaterTray() {
  const [items, setItems] = useState<LaterItem[]>([]);
  const [open, setOpen] = useState(false);
  const [due, setDue] = useState(0);
  useEffect(() => {
    const sync = () => { setItems(laterList()); setDue(dueCount()); };
    sync();
    window.addEventListener(LATER_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(LATER_EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  if (items.length === 0) return null;
  const sorted = [...items].sort((a, b) => Number(!!b.remindAt && new Date(b.remindAt) <= new Date()) - Number(!!a.remindAt && new Date(a.remindAt) <= new Date()));
  return (
    <>
      <button type="button" data-later-tab aria-expanded={open} onClick={() => setOpen(!open)}
        className="fixed bottom-4 left-4 z-40 inline-flex min-h-11 items-center gap-2 border border-zinc-900 bg-zinc-900 px-4 text-sm font-medium text-white shadow-lg">
        Saved <span data-later-count className="bg-white px-1.5 text-xs font-semibold text-zinc-900">{items.length}</span>
        {due > 0 && <span data-later-due className="bg-amber-300 px-1.5 text-xs font-semibold text-zinc-900">{due} due</span>}
      </button>
      {open && (
        <div data-later-panel role="dialog" aria-label="Saved for later" className="fixed inset-x-0 bottom-0 z-50 max-h-[80vh] overflow-y-auto border-t border-zinc-300 bg-white text-zinc-900 shadow-2xl sm:inset-x-auto sm:bottom-4 sm:left-4 sm:w-[26rem] sm:border">
          <div className="sticky top-0 flex items-center justify-between border-b border-zinc-200 bg-white px-4 py-3">
            <div>
              <p className="text-base font-semibold">Saved for later</p>
              <p className="text-xs text-zinc-600">Works you parked. Look at them properly when it suits you.</p>
            </div>
            <button type="button" data-later-close onClick={() => setOpen(false)} className="min-h-10 border border-zinc-300 px-3 text-sm">Close</button>
          </div>
          {due > 0 && <p role="status" data-later-due-note className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900">You asked to be reminded about {due} of these. Now is the time you chose.</p>}
          <ul className="divide-y divide-zinc-200">
            {sorted.map((it) => (
              <li key={it.id} data-later-item={it.id} className="flex gap-3 px-4 py-3">
                <a href={`/piece/${it.code}`} onClick={() => openedLater(it.id)} className="block h-20 w-20 shrink-0 overflow-hidden bg-zinc-100">
                  {it.image ? <img src={it.image} alt="" loading="lazy" className="h-full w-full object-cover" /> : null}
                </a>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold break-words">{it.title}</p>
                  {it.artist && <p className="text-xs text-zinc-600">{it.artist}</p>}
                  <div className="mt-2 flex flex-wrap items-start gap-2">
                    <a data-later-open href={`/piece/${it.code}`} onClick={() => openedLater(it.id)} className="inline-flex min-h-10 items-center bg-zinc-900 px-3 text-sm font-medium text-white">Open</a>
                    <RemindMe title={`Look again at "${it.title}" on MyAfriArt`} details={it.artist ? `By ${it.artist}` : undefined} url={`https://myafriart.com/piece/${it.code}`} current={it.remindAt} fileName="myafriart-reminder" onPick={(at) => remindLater(it.id, at)} />
                    <button type="button" data-later-remove onClick={() => removeLater(it.id)} className="min-h-10 border border-zinc-300 bg-white px-3 text-sm">Remove</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
