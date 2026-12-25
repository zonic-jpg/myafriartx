import { useCallback, useEffect, useMemo, useState } from "react";
import {
  clockText, fromLocalInput, localDateTime, pmAdminHeatAction, pmAdminHeatRooms, pmAdminPublishHeat, pmAdminReopen, pmAdminSaveHeat, pmAdminSitterChoice, pmAdminVotesSetAside,
  pmUploadImage, toLocalInput,
  type PmAdminSeason, type PmHeatFields, type PmRoomHeat, type PmRooms,
} from "@/lib/portraitmasters";

const card = "space-y-4 rounded-lg border border-border bg-card p-5";
const input = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm";
const btn = "inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60";
const btnGhost = "inline-flex min-h-10 items-center justify-center rounded-md border border-border px-3 py-2 text-sm font-medium disabled:opacity-60";
const PHASE = { before: "Not started", live: "On the clock", judging: "Judging", published: "Result published" } as const;

const fieldsOf = (h: PmRoomHeat): PmHeatFields => ({
  sitter: { name: h.sitter?.name ?? "", about: h.sitter?.about ?? "", image_url: h.sitter?.image_url ?? "", brand_name: h.sitter?.brand_name ?? "", brand_link: h.sitter?.brand_link ?? "" },
  reference_photos: [0, 1, 2].map((i) => h.reference_photos?.[i] ?? ""), scheduled_at: h.scheduled_at, stream_on: h.stream_on, stream_url: h.stream_url ?? "", replay_url: h.replay_url ?? "", proof_word: h.proof_word ?? "",
});

/** Admin → Competitions: the control room. One card per heat, from setting the sitter to publishing the result. */
export function PortraitMastersHeatsAdmin({ season }: { season: PmAdminSeason }) {
  const [rooms, setRooms] = useState<PmRooms | null>(null);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  const load = useCallback(async () => { try { setRooms(await pmAdminHeatRooms(season.id)); setErr(""); } catch (e) { setErr((e as Error).message); } }, [season.id]);
  useEffect(() => { setRooms(null); void load(); }, [load]);
  const busyHeat = (rooms?.heats ?? []).some((h) => h.clock.phase === "live" || h.clock.phase === "judging");
  useEffect(() => { if (!busyHeat) return; const t = setInterval(() => void load(), 20_000); return () => clearInterval(t); }, [busyHeat, load]);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const offset = useMemo(() => (rooms?.now ? new Date(rooms.now).getTime() - Date.now() : 0), [rooms?.now]);
  void tick;

  if (err && !rooms) return <div className={card}><p className="text-sm text-destructive" role="alert">{err}</p></div>;
  if (!rooms) return <div className={card}><p className="text-sm text-muted-foreground">Loading the heats…</p></div>;
  if (!rooms.ready) return null;
  return (
    <div className="space-y-5" data-pm-heats-admin>
      <div className={card}>
        <h4 className="font-display text-base">4. Heat day: the control room</h4>
        <p className="text-sm text-muted-foreground">For each heat: set the sitter and the time, announce, then press Start on the day. The site's clock is the official time. After the bell the judges score, you record the sitter's choice, and you publish the result.</p>
      </div>
      {rooms.heats.map((h) => <HeatCard key={h.id} h={h} season={season} now={Date.now() + offset} votingOn={rooms.voting_on !== false} seasonStreaming={rooms.season_streaming !== false} reload={load} />)}
    </div>
  );
}

function HeatCard({ h, season, now, votingOn, seasonStreaming, reload }: { h: PmRoomHeat; season: PmAdminSeason; now: number; votingOn: boolean; seasonStreaming: boolean; reload: () => Promise<void> }) {
  const [f, setF] = useState<PmHeatFields>(() => fieldsOf(h));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tie, setTie] = useState<{ order: string[]; reason: string } | null>(null);
  // Fresh data from the server replaces the form only when the admin has nothing unsaved in it.
  useEffect(() => { if (!dirty) setF(fieldsOf(h)); }, [h, dirty]);
  const set = (patch: Partial<PmHeatFields>) => { setF((c) => ({ ...c, ...patch })); setDirty(true); };
  const setSitter = (patch: Partial<PmHeatFields["sitter"]>) => { setF((c) => ({ ...c, sitter: { ...c.sitter, ...patch } })); setDirty(true); };

  const run = async (label: string, fn: () => Promise<unknown>, done: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return false;
    setBusy(label); setMsg(null);
    // The screen is refreshed first, so the message never sits beside stale figures.
    try { await fn(); await reload(); setMsg({ ok: true, text: done }); return true; }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); return false; }
    finally { setBusy(""); }
  };
  const save = () => run("save", async () => { await pmAdminSaveHeat(h.id, { ...f, reference_photos: f.reference_photos.filter(Boolean) }); setDirty(false); }, "Saved.");
  const upload = async (file: File | undefined, put: (url: string) => void) => {
    if (!file) return;
    setBusy("upload"); setMsg(null);
    try { put(await pmUploadImage(file, 15)); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(""); }
  };

  const phase = h.clock.phase;
  const published = h.status === "published";
  const slots = Array.from({ length: h.clock.slots }, (_, i) => i + 1);
  const windows: { kind: "canvas" | "progress" | "final"; slot: number; label: string }[] = [{ kind: "canvas", slot: 0, label: "Canvas" }, ...slots.map((s) => ({ kind: "progress" as const, slot: s, label: `P${s}` })), { kind: "final", slot: 0, label: "Final" }];
  const left = h.clock.bell_at ? new Date(h.clock.bell_at).getTime() - now : 0;
  // A window can be reopened only once it has closed, so the single reopening is never spent on one still to come.
  const closedAt = (w: { kind: string; slot: number }): number | null => {
    if (!h.started_at) return null;
    const start = new Date(h.started_at).getTime();
    if (w.kind === "canvas") return start + 10 * 60_000;
    if (w.kind === "final") return h.clock.final_closes_at ? new Date(h.clock.final_closes_at).getTime() : null;
    return start + (w.slot * h.clock.photo_interval + 10) * 60_000;
  };
  const nameOf = (id: string | null | undefined) => h.painters.find((p) => p.entry_id === id)?.name ?? "";
  const winners = season.settings.advancing.winners_per_heat;
  const rank = h.ranking ?? [];
  const cut = rank.find((r) => r.pos === Math.min(winners, rank.length));
  const tiedAtCut = cut ? rank.filter((r) => r.total === cut.total && r.first === cut.first) : [];
  const tieDecides = tiedAtCut.length > 1 && tiedAtCut.some((r) => r.pos > winners);
  const judged = h.painters.filter((p) => p.photos.some((x) => x.kind === "final"));
  const voteClosed = !votingOn || (h.clock.vote_closes_at ? new Date(h.clock.vote_closes_at).getTime() <= now : false);

  return (
    <div className={card} data-pm-room={h.heat_no} data-pm-room-phase={phase} data-pm-room-status={h.status}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-display text-lg">Heat {h.heat_no}</h4>
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded-none border border-border px-3 py-1 text-xs" data-pm-room-state>{h.status === "draft" ? "Not announced" : h.status === "announced" ? "Sitter announced" : PHASE[phase]}</span>
          {phase === "live" ? <b className="tabular-nums" data-pm-room-clock>{clockText(left)} left</b> : null}
          {h.status !== "draft" ? <a className="underline" href={`/portraitmasters?heat=${h.heat_no}`} target="_blank" rel="noreferrer">Open the heat page</a> : null}
        </span>
      </div>
      {msg ? <p className={`rounded-md border px-3 py-2 text-sm ${msg.ok ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-destructive/40 bg-destructive/10 text-destructive"}`} role={msg.ok ? "status" : "alert"} data-pm-room-msg={msg.ok ? "ok" : "error"}>{msg.text}</p> : null}

      {!published ? (
        <div className="grid gap-3 md:grid-cols-2" data-pm-room-form>
          <label className="block text-sm"><span className="font-medium">Sitter's name</span><input className={`${input} mt-1`} maxLength={80} data-pm-room-set="sitter.name" value={f.sitter.name ?? ""} onChange={(e) => setSitter({ name: e.target.value })} /></label>
          <label className="block text-sm"><span className="font-medium">Heat date and time</span><input type="datetime-local" className={`${input} mt-1`} data-pm-room-set="scheduled_at" disabled={!!h.started_at} value={toLocalInput(f.scheduled_at)} onChange={(e) => set({ scheduled_at: fromLocalInput(e.target.value) })} /><span className="mt-1 block text-xs text-muted-foreground">In your own time zone.</span></label>
          <label className="block text-sm md:col-span-2"><span className="font-medium">About the sitter</span><textarea className={`${input} mt-1 min-h-20`} maxLength={400} value={f.sitter.about ?? ""} onChange={(e) => setSitter({ about: e.target.value })} /></label>
          <div className="text-sm">
            <span className="font-medium">Sitter's picture</span>
            <div className="mt-1 flex items-center gap-2">
              {f.sitter.image_url ? <img src={f.sitter.image_url} alt="" className="h-14 w-12 rounded-none border border-border object-cover" /> : null}
              <label className={`${btnGhost} cursor-pointer`}>{f.sitter.image_url ? "Change" : "Choose picture"}<input type="file" accept="image/*" className="sr-only" disabled={!!busy} onChange={(e) => upload(e.target.files?.[0], (u) => setSitter({ image_url: u }))} /></label>
            </div>
            <span className="mt-1 block text-xs text-muted-foreground">Only with the sitter's written agreement.</span>
          </div>
          <div className="text-sm">
            <span className="font-medium">Reference photographs of the pose (up to 3)</span>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {f.reference_photos.map((u, i) => (
                <label key={i} className={`${btnGhost} cursor-pointer`}>{u ? <img src={u} alt="" className="h-10 w-8 rounded-none object-cover" /> : `Photo ${i + 1}`}<input type="file" accept="image/*" className="sr-only" disabled={!!busy} onChange={(e) => upload(e.target.files?.[0], (url) => set({ reference_photos: f.reference_photos.map((x, j) => (j === i ? url : x)) }))} /></label>
              ))}
            </div>
            <span className="mt-1 block text-xs text-muted-foreground">Shown to everyone once the heat starts, for painters on a weak connection.</span>
          </div>
          <label className="block text-sm"><span className="font-medium">MyYanga brand dressing the sitter</span><input className={`${input} mt-1`} maxLength={80} data-pm-room-set="sitter.brand_name" value={f.sitter.brand_name ?? ""} onChange={(e) => setSitter({ brand_name: e.target.value })} /></label>
          <label className="block text-sm"><span className="font-medium">Link to the brand's pieces</span><input className={`${input} mt-1`} placeholder="https://myyanga.com/…" maxLength={500} value={f.sitter.brand_link ?? ""} onChange={(e) => setSitter({ brand_link: e.target.value })} /></label>
          <label className="block text-sm"><span className="font-medium">Proof word for the day</span><input className={`${input} mt-1`} maxLength={30} data-pm-room-set="proof_word" value={f.proof_word ?? ""} onChange={(e) => set({ proof_word: e.target.value })} /><span className="mt-1 block text-xs text-muted-foreground">Painters see it 30 minutes before the start and photograph it beside the blank canvas.</span></label>
          <div className="space-y-2 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" data-pm-room-set="stream_on" disabled={!seasonStreaming} checked={seasonStreaming && f.stream_on} onChange={(e) => set({ stream_on: e.target.checked })} /><span className="font-medium">Live video for this heat{seasonStreaming ? "" : " (switched off for the whole season)"}</span></label>
            <input className={input} placeholder="Live stream link (https://…)" maxLength={500} data-pm-room-set="stream_url" value={f.stream_url ?? ""} onChange={(e) => set({ stream_url: e.target.value })} />
            <input className={input} placeholder="Replay link, after the heat (https://…)" maxLength={500} data-pm-room-set="replay_url" value={f.replay_url ?? ""} onChange={(e) => set({ replay_url: e.target.value })} />
            <span className="block text-xs text-muted-foreground">A YouTube link plays inside the heat page. Any other link is shown as a button.</span>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <input className={`${input} max-w-md`} placeholder="Replay link (https://…)" maxLength={500} data-pm-room-set="replay_url" value={f.replay_url ?? ""} onChange={(e) => set({ replay_url: e.target.value })} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={dirty ? btn : btnGhost} data-pm-room-save disabled={!!busy || !dirty} onClick={save}>{busy === "save" ? "Saving…" : "Save"}</button>
        {h.status === "draft" ? <button type="button" className={btnGhost} data-pm-room-announce disabled={!!busy || dirty} onClick={() => run("act", () => pmAdminHeatAction(h.id, "announce"), "Announced. The public now sees the sitter, the date and the painters.", "Announce this heat? The public will see the sitter, the date and the painters.")}>Announce the sitter</button> : null}
        {h.status === "announced" ? <button type="button" className={btn} data-pm-room-start disabled={!!busy || dirty} onClick={() => run("act", () => pmAdminHeatAction(h.id, "start"), "The clock is running.", `Start Heat ${h.heat_no} now? The clock starts at once and cannot be restarted.`)}>Start the heat</button> : null}
        {phase === "live" ? <button type="button" className={btnGhost} data-pm-room-stream disabled={!!busy} onClick={() => run("act", () => pmAdminHeatAction(h.id, h.stream_on ? "stream_off" : "stream_on"), h.stream_on ? "Live video switched off. The heat carries on with the clock and photos." : "Live video switched on.")}>{h.stream_on ? "Switch live video off" : "Switch live video on"}</button> : null}
      </div>
      {dirty && h.status !== "published" ? <p className="text-xs text-muted-foreground">Save your changes before announcing or starting.</p> : null}

      {h.status !== "draft" ? (
        <div className="overflow-x-auto" data-pm-room-painters>
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs uppercase text-muted-foreground"><tr><th className="py-2 pr-2">Painter</th>{windows.map((w) => <th key={w.label} className="pr-2">{w.label}</th>)}{votingOn ? <th>Votes</th> : null}</tr></thead>
            <tbody>
              {h.painters.map((p) => (
                <tr key={p.entry_id} className="border-t border-border align-top" data-pm-room-painter={p.entry_no}>
                  <td className="py-2 pr-2">No. {p.entry_no} · {p.name}{p.confirmed ? "" : " · not confirmed"}</td>
                  {windows.map((w) => {
                    const ph = p.photos.find((x) => x.kind === w.kind && x.slot === w.slot);
                    const reopened = p.reopened.includes(`${w.kind}:${w.slot}`);
                    return (
                      <td key={w.label} className="pr-2" data-pm-room-cell={`${w.kind}-${w.slot}`}>
                        {ph ? <a href={ph.url} target="_blank" rel="noreferrer" className="underline">sent</a> : <span className="text-muted-foreground">–</span>}
                        {!ph && !published && !reopened && (closedAt(w) ?? Infinity) <= now ? (
                          <button type="button" className="ml-1 text-xs underline" data-pm-room-reopen disabled={!!busy} onClick={() => { const why = window.prompt(`Reopen this photo window for No. ${p.entry_no} for 10 minutes? Give the reason. It can be done once.`); if (!why) return; void run("reopen", () => pmAdminReopen(h.id, p.entry_id, w.kind, w.slot, why), `Window reopened for No. ${p.entry_no} for 10 minutes.`); }}>reopen</button>
                        ) : null}
                        {reopened && !ph ? <span className="ml-1 text-xs text-muted-foreground">reopened</span> : null}
                      </td>
                    );
                  })}
                  {votingOn ? (
                    <td data-pm-room-votes>
                      {p.votes}{p.set_aside ? ` (+${p.set_aside} set aside)` : ""}
                      {p.new_account_votes > 0 && !published ? <button type="button" className="ml-2 text-xs underline" data-pm-room-aside disabled={!!busy} onClick={() => { const why = window.prompt(`${p.new_account_votes} of these votes came from accounts made within the hour before voting. Set them aside? Give the reason.`); if (!why) return; void run("votes", () => pmAdminVotesSetAside(h.id, p.entry_id, true, why), "Votes set aside. They are kept on record, not counted."); }}>{p.new_account_votes} from new accounts</button> : null}
                      {p.set_aside > 0 && !published ? <button type="button" className="ml-2 text-xs underline" data-pm-room-restore disabled={!!busy} onClick={() => run("votes", () => pmAdminVotesSetAside(h.id, p.entry_id, false, null), "Votes restored.")}>restore</button> : null}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          {votingOn && !published ? <p className="mt-2 text-xs text-muted-foreground">Vote totals are visible to admins only until the result is published.</p> : null}
        </div>
      ) : null}

      {phase === "judging" ? (
        <div className="space-y-3 rounded-md border border-border p-4" data-pm-room-judging>
          <p className="text-sm font-medium">After the bell</p>
          <p className="text-sm" data-pm-room-judges>Judges: {h.judges.map((j) => `${j.name} ${j.done} of ${judged.length}`).join(" · ")}. {h.painters.length - judged.length > 0 ? `${h.painters.length - judged.length} painter(s) sent no final photo and are not judged.` : ""}</p>
          {rank.length ? <p className="text-sm" data-pm-room-ranking>Scores so far: {rank.map((r) => `No. ${r.entry_no} ${r.total == null ? "–" : Number(r.total).toFixed(2)}${r.tied ? " =" : ""}`).join(" · ")}</p> : null}
          <label className="block max-w-sm text-sm"><span className="font-medium">The sitter's choice</span>
            <select className={`${input} mt-1`} data-pm-room-sitter-choice value={h.sitter_choice ?? ""} disabled={!!busy} onChange={(e) => { if (e.target.value) void run("sitter", () => pmAdminSitterChoice(h.id, e.target.value), "Sitter's choice recorded."); }}>
              <option value="">Choose a painter</option>
              {judged.map((p) => <option key={p.entry_id} value={p.entry_id}>No. {p.entry_no} · {p.name}</option>)}
            </select>
          </label>
          {tieDecides ? (
            <div className="space-y-2 rounded-md border border-zinc-300 bg-zinc-50 p-3 text-sm text-zinc-900" data-pm-room-tie>
              <p className="font-medium">A tie decides the heat winner. Put the tied portraits in the chair's order, best first.</p>
              {(tie?.order ?? tiedAtCut.map((r) => r.entry_id)).map((id, i, arr) => (
                <div key={id} className="flex items-center gap-2"><span className="w-5">{i + 1}.</span><span className="flex-1">No. {rank.find((r) => r.entry_id === id)?.entry_no} · {nameOf(id)}</span>
                  <button type="button" className={btnGhost} data-pm-room-tie-up={rank.find((r) => r.entry_id === id)?.entry_no} disabled={i === 0} onClick={() => { const o = [...arr]; [o[i - 1], o[i]] = [o[i], o[i - 1]]; setTie({ order: o, reason: tie?.reason ?? "" }); }}>↑</button></div>
              ))}
              <input className={input} placeholder="The chair's reason (kept on record)" maxLength={300} data-pm-room-tie-reason value={tie?.reason ?? ""} onChange={(e) => setTie({ order: tie?.order ?? tiedAtCut.map((r) => r.entry_id), reason: e.target.value })} />
            </div>
          ) : null}
          {!voteClosed ? <p className="text-sm text-muted-foreground" data-pm-room-vote-wait>Voting closes {localDateTime(h.clock.vote_closes_at)}. The result can be published after that.</p> : null}
          <button type="button" className={btn} data-pm-room-publish disabled={!!busy || !voteClosed || !h.sitter_choice || (tieDecides && (tie?.reason ?? "").trim().length < 5)}
            onClick={() => run("publish", () => pmAdminPublishHeat(h.id, tieDecides ? (tie?.order ?? tiedAtCut.map((r) => r.entry_id)) : null, tieDecides ? (tie?.reason ?? "").trim() : null), "Result published.", `Publish the result of Heat ${h.heat_no}? The public will see the winner, the sitter's choice and the vote counts, and nothing can be changed afterwards.`)}>Publish the result</button>
        </div>
      ) : null}

      {published && h.result ? (
        <p className="text-sm" data-pm-room-result>Winner: <b>{h.result.winners.map(nameOf).join(", ")}</b>. Judges' three: {h.result.judges_three.map(nameOf).join(", ")}. Sitter's choice: {nameOf(h.result.sitter_choice)}.{votingOn ? ` People's Choice: ${h.result.peoples_choice.map(nameOf).join(" and ") || "no votes"} (${h.result.total_votes} votes in all).` : ""}</p>
      ) : null}
    </div>
  );
}
