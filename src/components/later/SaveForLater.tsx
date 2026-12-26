import { useEffect, useState } from "react";
import { isSavedForLater, toggleLater, remindLater, laterList, LATER_EVENT } from "@/lib/later";
import RemindMe from "./RemindMe";

// One tap parks this work for later. Nothing opens and nothing is interrupted: the visitor carries on browsing.
export function SaveForLater({ id, code, title, artist, image }: { id: string; code: string; title: string; artist?: string | null; image?: string | null }) {
  const [saved, setSaved] = useState(false);
  const [remindAt, setRemindAt] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => { setSaved(isSavedForLater(id)); setRemindAt(laterList().find((x) => x.id === id)?.remindAt ?? null); };
    sync();
    window.addEventListener(LATER_EVENT, sync);
    return () => window.removeEventListener(LATER_EVENT, sync);
  }, [id]);
  return (
    <div data-save-later={id} data-saved={saved ? "yes" : "no"} className="border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" data-save-later-btn aria-pressed={saved} onClick={() => setSaved(toggleLater({ id, code, title, artist, image }))}
          className={`inline-flex min-h-11 items-center px-4 text-sm font-medium ${saved ? "border border-emerald-700 bg-emerald-50 text-emerald-900" : "bg-primary text-primary-foreground hover:opacity-90"}`}>
          {saved ? "Saved for later ✓" : "Save for later"}
        </button>
        {saved && (
          <RemindMe title={`Look again at "${title}" on MyAfriArt`} details={artist ? `By ${artist}` : undefined} url={`https://myafriart.com/piece/${code}`} current={remindAt} fileName="myafriart-reminder"
            onPick={(at) => { remindLater(id, at); setRemindAt(at.toISOString()); }} />
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {saved ? "It is on your Saved list. Keep browsing; come back to it when it suits you." : "Like it but not ready to decide? Park it and keep browsing. Nothing opens now."}
      </p>
    </div>
  );
}
