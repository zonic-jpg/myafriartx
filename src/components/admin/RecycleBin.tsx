import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { recycleDate, recycleKind } from "@/lib/recycle";
import type { RecycleApi, RecycleItem, RecycleList } from "@/lib/recycle";

const box: CSSProperties = { border: "1px solid rgba(128,128,128,.35)", borderRadius: 12, padding: 14, marginTop: 10 };
const btn: CSSProperties = {
  minHeight: 42,
  padding: "8px 14px",
  borderRadius: 8,
  border: "1px solid rgba(128,128,128,.6)",
  background: "transparent",
  color: "inherit",
  font: "inherit",
  cursor: "pointer",
};
const primary: CSSProperties = { ...btn, border: "1px solid #1a7f4b", background: "#1a7f4b", color: "#fff", fontWeight: 600 };
const warn: CSSProperties = {
  border: "1px solid rgba(214,138,0,.6)",
  background: "rgba(214,138,0,.14)",
  borderRadius: 10,
  padding: "10px 12px",
  marginTop: 12,
};
// Room at the bottom, so the last buttons are never hidden behind a fixed bar on a phone.
const shell: CSSProperties = { paddingBottom: 96 };
const small: CSSProperties = { fontSize: "0.9em", opacity: 0.8, margin: "4px 0 0" };

/** Admin screen: what was removed in the last 30 days, with one-tap restore. */
export function RecycleBin({
  api,
  heading = "Recycle bin",
  hideWhenEmpty = false,
  onChanged,
}: {
  api: RecycleApi;
  heading?: string;
  /** Show nothing at all until something has been removed. */
  hideWhenEmpty?: boolean;
  /** Called after a record has been put back, so lists on the page can refresh. */
  onChanged?: () => void;
}) {
  const [data, setData] = useState<RecycleList | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [round, setRound] = useState(0);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const next = await api.list();
        if (live) {
          setData(next);
          setFailed(false);
        }
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [api, round]);

  // Pages that remove records announce it, so this list stays up to date.
  useEffect(() => {
    const again = () => setRound((n) => n + 1);
    window.addEventListener("recycle-bin-changed", again);
    return () => window.removeEventListener("recycle-bin-changed", again);
  }, []);

  const days = data?.retention_days ?? 30;
  const notice = data?.notice_days ?? 3;
  const items = data?.items ?? [];
  const dueCount = items.filter((i) => i.due).length;

  const act = async (item: RecycleItem, what: "restore" | "all" | "keep") => {
    if (busy !== null) return;
    setBusy(item.id);
    setNote("");
    try {
      const answer = what === "keep" ? await api.keep(item.id) : await api.restore(item.id, what === "all");
      if (!answer.ok) setNote(answer.message || "That did not work. Please try again.");
      else if (what === "keep") setNote(`Kept for ${answer.days ?? days} more days.`);
      else {
        setNote(`Restored. ${item.label || "The record"} is back where it was.`);
        onChanged?.();
      }
    } catch {
      setNote("That did not work. Please check your connection and try again.");
    }
    setBusy(null);
    setRound((n) => n + 1);
  };

  if (hideWhenEmpty && !note && (failed || !data?.ok || items.length === 0)) return null;

  return (
    <section data-recycle-bin aria-label={heading} style={shell}>
      <h2 style={{ margin: 0 }}>{heading}</h2>
      <p style={small}>
        Anything an admin removes is kept here for {days} days. Restore puts it back exactly as it was. The super admin
        gets a note {notice} days before anything leaves for good.
      </p>
      {dueCount > 0 && (
        <div style={warn} role="alert" data-recycle-due>
          {dueCount === 1 ? "1 item leaves" : `${dueCount} items leave`} the recycle bin for good within {notice} days.
          Restore or keep anything that is still needed.
        </div>
      )}
      {note && (
        <p role="status" data-recycle-note style={{ ...small, opacity: 1, fontWeight: 600, marginTop: 10 }}>
          {note}
        </p>
      )}
      {failed && (
        <div style={box}>
          <p style={{ margin: "0 0 8px" }}>The recycle bin could not be loaded.</p>
          <button type="button" style={btn} onClick={() => setRound((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}
      {!failed && data === null && <p style={small}>Loading…</p>}
      {!failed && data !== null && !data.ok && <p style={small}>Only an administrator can open the recycle bin.</p>}
      {!failed && data?.ok && items.length === 0 && (
        <p style={{ ...small, marginTop: 12 }} data-recycle-empty>
          Nothing has been removed in the last {days} days.
        </p>
      )}
      {!failed &&
        items.map((item) => (
          <div key={item.id} style={box} data-recycle-item={item.id}>
            <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{item.label || "Record"}</div>
            <p style={small}>
              {recycleKind(item.source_table)} · removed {recycleDate(item.removed_at)}
              {item.removed_by_email ? ` by ${item.removed_by_email}` : ""}
            </p>
            <p style={small}>
              {item.days_left > 0
                ? `${item.days_left} ${item.days_left === 1 ? "day" : "days"} left`
                : "Leaving soon, once the super admin has had the note"}
              {item.linked > 0
                ? ` · ${item.linked} linked ${item.linked === 1 ? "record comes" : "records come"} back with it`
                : ""}
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
              <button type="button" style={primary} disabled={busy !== null} onClick={() => act(item, "restore")}>
                {busy === item.id ? "Working…" : "Restore"}
              </button>
              {item.together > 0 && (
                <button type="button" style={btn} disabled={busy !== null} onClick={() => act(item, "all")}>
                  Restore all {item.together + 1} removed together
                </button>
              )}
              <button type="button" style={btn} disabled={busy !== null} onClick={() => act(item, "keep")}>
                Keep {days} more days
              </button>
            </div>
          </div>
        ))}
    </section>
  );
}

export default RecycleBin;
