import { useCallback, useEffect, useState } from "react";
import {
  localDateTime, pmAdminAddJudge, pmAdminBreakTie, pmAdminDraw, pmAdminHeats, pmAdminJudges, pmAdminPublishDraw, pmAdminPublishShortlist, pmAdminRanking, pmAdminRemoveJudge,
  pmAdminReplace, pmAdminReplaceOverdue, pmAdminSetScoring, pmAdminSwap,
  type PmAdminJudge, type PmAdminSeason, type PmHeats, type PmRanking,
} from "@/lib/portraitmasters";

const card = "space-y-4 rounded-lg border border-border bg-card p-5";
const input = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm";
const btn = "inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60";
const btnGhost = "inline-flex min-h-10 items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium disabled:opacity-60";
const OUTCOME = { shortlisted: "Shortlist", reserve: "Reserve", not_selected: "Not selected", unscored: "No score yet" } as const;

/**
 * Admin → Competitions, below the season set-up: the judging panel, the ranking that becomes the shortlist,
 * the heat draw and the confirmation of places. The database works out every number; this screen only shows it.
 */
export function PortraitMastersJudgingAdmin({ season, onChanged }: { season: PmAdminSeason; onChanged: () => void }) {
  const [judges, setJudges] = useState<PmAdminJudge[] | null>(null);
  const [rank, setRank] = useState<PmRanking | null>(null);
  const [heats, setHeats] = useState<PmHeats | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [j, setJ] = useState({ email: "", name: "", chair: false });
  const [tie, setTie] = useState<{ nos: number[]; order: number[]; reason: string } | null>(null);
  const [swap, setSwap] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [a, b, c] = await Promise.all([pmAdminJudges(season.id), pmAdminRanking(season.id), pmAdminHeats(season.id)]);
      setJudges(a); setRank(b); setHeats(c);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }, [season.id]);
  useEffect(() => { setJudges(null); setRank(null); setHeats(null); setMsg(null); setTie(null); setSwap(null); void load(); }, [load]);

  const run = async (label: string, fn: () => Promise<unknown>, done: string | ((r: unknown) => string), confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(label); setMsg(null);
    try { const r = await fn(); await load(); setMsg({ ok: true, text: typeof done === "function" ? done(r) : done }); onChanged(); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    finally { setBusy(""); }
  };

  if (!judges || !rank || !heats) return <div className={card}><p className="text-sm text-muted-foreground">{msg ? msg.text : "Loading judging…"}</p></div>;

  const active = judges.filter((x) => x.active);
  const needJudges = season.settings.judging.judges;
  const crit = season.settings.judging.criteria;
  const overdue = heats.painters.filter((p) => p.overdue).length;
  const unconfirmed = heats.painters.filter((p) => !p.confirmed_at).length;
  const drawn = heats.painters.length > 0 && heats.painters.every((p) => p.heat_no != null);

  return (
    <div className="space-y-5" data-pm-judging-admin>
      {msg ? <p className={`rounded-md border px-3 py-2 text-sm ${msg.ok ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-destructive/40 bg-destructive/10 text-destructive"}`} role={msg.ok ? "status" : "alert"} data-pm-judging-msg={msg.ok ? "ok" : "error"}>{msg.text}</p> : null}

      <div className={card} data-pm-judges>
        <h4 className="font-display text-base">1. Judges and scoring</h4>
        <p className="text-sm text-muted-foreground">The set-up asks for {needJudges} judges; {active.length} {active.length === 1 ? "is" : "are"} named. A judge needs a free MyAfriArt account first, and scores at <span className="font-medium">myafriart.com/portraitmasters?judge=true</span>.</p>
        {judges.length ? (
          <ul className="space-y-2">
            {judges.map((x) => (
              <li key={x.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-sm" data-pm-judge={x.display_name} data-pm-judge-active={x.active ? "yes" : "no"}>
                <span><b>{x.display_name}</b>{x.is_chair ? " (chair)" : ""} · {x.email}{x.active ? "" : " · removed, scores not counted"}</span>
                <span className="flex items-center gap-3">
                  {x.active ? <span data-pm-judge-progress>{x.done} of {x.total} scored{x.conflicts ? `, ${x.conflicts} conflict${x.conflicts === 1 ? "" : "s"}` : ""}</span> : null}
                  {x.active && !rank.published ? <button type="button" className={btnGhost} data-pm-judge-remove disabled={!!busy} onClick={() => run("judge", () => pmAdminRemoveJudge(season.id, x.user_id), `${x.display_name} removed. Their scores are no longer counted.`, `Remove ${x.display_name} from the panel? Their scores will no longer be counted.`)}>Remove</button> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {!rank.published ? (
          <>
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-center">
              <input className={input} type="email" placeholder="Judge's account email" data-pm-judge-email value={j.email} onChange={(e) => setJ({ ...j, email: e.target.value })} />
              <input className={input} placeholder="Name as it should appear" maxLength={80} data-pm-judge-name value={j.name} onChange={(e) => setJ({ ...j, name: e.target.value })} />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" data-pm-judge-chair checked={j.chair} onChange={(e) => setJ({ ...j, chair: e.target.checked })} />Chair</label>
              <button type="button" className={btnGhost} data-pm-judge-add disabled={!!busy || !j.email.trim() || j.name.trim().length < 2} onClick={() => run("judge", async () => { await pmAdminAddJudge(season.id, j.email.trim(), j.name.trim(), j.chair); setJ({ email: "", name: "", chair: false }); }, "Judge added.")}>Add judge</button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-full border border-border px-3 py-1 text-xs" data-pm-scoring={rank.scoring_open ? "open" : "closed"}>{rank.scoring_open ? "Scoring is open" : "Scoring is closed"}</span>
              {rank.scoring_open
                ? <button type="button" className={btnGhost} data-pm-scoring-close disabled={!!busy} onClick={() => run("scoring", () => pmAdminSetScoring(season.id, false), "Scoring closed. Judges can no longer change scores until you open it again.")}>Close scoring</button>
                : <button type="button" className={btn} data-pm-scoring-open disabled={!!busy} onClick={() => run("scoring", () => pmAdminSetScoring(season.id, true), "Scoring is open. Tell the judges they can start.")}>Open scoring</button>}
            </div>
          </>
        ) : <p className="text-sm" data-pm-scores-locked>The shortlist has been published. The panel and every score are locked.</p>}
      </div>

      <div className={card} data-pm-ranking>
        <h4 className="font-display text-base">2. Ranking and shortlist</h4>
        <p className="text-sm text-muted-foreground">
          {rank.eligible} eligible entr{rank.eligible === 1 ? "y" : "ies"}. The top {rank.shortlist_size} go through, then {rank.reserve_size} reserve{rank.reserve_size === 1 ? "" : "s"} in order
          {season.settings.structure.max_per_country ? `, with no more than ${season.settings.structure.max_per_country} from one country` : ""}. Order: weighted score, then “{crit[0]?.label}”, then the chair's recorded decision.
        </p>
        {rank.gaps ? <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-pm-gaps>Scoring is not finished: {rank.gaps}.</p> : null}
        {!rank.published && rank.ties.length ? (
          <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-pm-ties>
            <p className="font-medium">A tie decides who gets a place. Record the panel chair's decision.</p>
            {rank.ties.map((nos) => (
              <div key={nos.join("-")} className="flex flex-wrap items-center gap-2">
                <span>Entries No. {nos.join(" and No. ")} are level.</span>
                <button type="button" className={btnGhost} data-pm-tie-open={nos.join("-")} onClick={() => setTie({ nos, order: [...nos], reason: "" })}>Record the decision</button>
              </div>
            ))}
            {tie ? (
              <div className="space-y-2 rounded-md border border-border bg-background p-3 text-foreground" data-pm-tie-form>
                <p className="text-sm font-medium">Chair's order, best first</p>
                {tie.order.map((no, i) => (
                  <div key={no} className="flex items-center gap-2 text-sm">
                    <span className="w-6">{i + 1}.</span><span className="flex-1">Entry No. {no}</span>
                    <button type="button" className={btnGhost} aria-label={`Move entry ${no} up`} data-pm-tie-up={no} disabled={i === 0} onClick={() => { const o = [...tie.order]; [o[i - 1], o[i]] = [o[i], o[i - 1]]; setTie({ ...tie, order: o }); }}>↑</button>
                  </div>
                ))}
                <input className={input} placeholder="The chair's reason (kept on record)" maxLength={300} data-pm-tie-reason value={tie.reason} onChange={(e) => setTie({ ...tie, reason: e.target.value })} />
                <div className="flex gap-2">
                  <button type="button" className={btn} data-pm-tie-save disabled={!!busy || tie.reason.trim().length < 5}
                    onClick={() => run("tie", async () => { const ids = tie.order.map((no) => rank.rows.find((r) => r.entry_no === no)?.entry_id).filter(Boolean) as string[]; await pmAdminBreakTie(season.id, ids, tie.reason.trim()); setTie(null); }, "Decision recorded.")}>Save the decision</button>
                  <button type="button" className={btnGhost} onClick={() => setTie(null)}>Cancel</button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        {rank.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm" data-pm-rank-table>
              <thead className="text-xs uppercase text-muted-foreground"><tr><th className="py-2 pr-2">#</th><th className="pr-2">Entry</th><th className="pr-2">Country</th><th className="pr-2">Score</th>{crit.map((c, i) => <th key={c.label} className="pr-2" title={c.label}>C{i + 1}</th>)}<th className="pr-2">Judges</th><th>{rank.published ? "Result" : "Would be"}</th></tr></thead>
              <tbody>
                {rank.rows.map((r) => (
                  <tr key={r.entry_id} className="border-t border-border" data-pm-rank-row={r.entry_no} data-pm-rank-outcome={r.outcome}>
                    <td className="py-2 pr-2">{r.pos}</td>
                    <td className="pr-2">No. {r.entry_no} · {r.name}</td>
                    <td className="pr-2">{r.rep}</td>
                    <td className="pr-2 font-semibold">{r.total == null ? "–" : Number(r.total).toFixed(2)}{r.tied ? " =" : ""}</td>
                    {crit.map((c, i) => <td key={c.label} className="pr-2">{r.by_crit?.[c.key ?? `c${i + 1}`] ?? "–"}</td>)}
                    <td className="pr-2">{r.counted}{r.conflicts ? ` (+${r.conflicts} conflict)` : ""}</td>
                    <td>{OUTCOME[r.outcome]}{r.capped ? " (country limit)" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted-foreground">{crit.map((c, i) => `C${i + 1}: ${c.label} (${c.weight}%)`).join(" · ")}. “=” marks a level score.</p>
          </div>
        ) : <p className="text-sm text-muted-foreground">No eligible entries yet.</p>}
        {rank.published
          ? <p className="text-sm font-medium" data-pm-shortlist-published>Shortlist published.</p>
          : <button type="button" className={btn} data-pm-publish-shortlist disabled={!!busy || rank.eligible === 0} onClick={() => run("shortlist", () => pmAdminPublishShortlist(season.id), (r) => { const x = r as { shortlisted: number; reserves: number }; return `Shortlist published: ${x.shortlisted} painters and ${x.reserves} reserves. Scores are now locked.`; }, "Publish the shortlist? The public will see the shortlisted painters, every artist will see their result, and scores can no longer change.")}>Publish the shortlist</button>}
      </div>

      {rank.published ? (
        <div className={card} data-pm-heats>
          <h4 className="font-display text-base">3. Heat draw and places</h4>
          <p className="text-sm text-muted-foreground">The draw spreads painters from the same country across the heats. You can swap two painters before publishing. Once published, each painter has 72 hours to confirm, and a place changes only when a reserve takes it.</p>
          {!heats.draw_published ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={drawn ? btnGhost : btn} data-pm-draw disabled={!!busy} onClick={() => run("draw", () => pmAdminDraw(season.id), "Heats drawn. Check them, swap if needed, then publish.")}>{drawn ? "Draw again" : "Draw the heats"}</button>
              {drawn ? <button type="button" className={btn} data-pm-publish-draw disabled={!!busy} onClick={() => run("draw", () => pmAdminPublishDraw(season.id), "Heat draw published. Painters now have 72 hours to confirm.", "Publish the heat draw? Painters will see their heat and have 72 hours to confirm. The draw cannot be changed after this.")}>Publish the draw</button> : null}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span data-pm-confirm-count>{heats.painters.length - unconfirmed} of {heats.painters.length} confirmed · {overdue} past the deadline · {heats.reserves.length} reserve{heats.reserves.length === 1 ? "" : "s"} waiting</span>
              {overdue ? <button type="button" className={btnGhost} data-pm-replace-overdue disabled={!!busy} onClick={() => run("places", () => pmAdminReplaceOverdue(season.id), (r) => { const x = r as { replaced: number; kept: number }; return `${x.replaced} place${x.replaced === 1 ? "" : "s"} given to reserves.${x.kept ? ` ${x.kept} painter${x.kept === 1 ? " was" : "s were"} kept because no reserve can step in.` : ""}`; }, "Give every place that is past its deadline to the next reserve? A painter is only replaced when a reserve can step in.")}>Give overdue places to reserves</button> : null}
            </div>
          )}
          {swap ? <p className="text-sm" data-pm-swap-note>Now choose the painter to swap with, in another heat. <button type="button" className="underline" onClick={() => setSwap(null)}>Cancel</button></p> : null}
          <div className="grid gap-4 md:grid-cols-2">
            {Array.from({ length: heats.heats }, (_, i) => i + 1).map((no) => {
              const list = heats.painters.filter((p) => p.heat_no === no);
              if (!drawn) return null;
              return (
                <div key={no} className="rounded-md border border-border p-3" data-pm-heat={no}>
                  <p className="text-sm font-semibold">Heat {no} · {list.length} painter{list.length === 1 ? "" : "s"}</p>
                  <ul className="mt-2 space-y-2 text-sm">
                    {list.map((p) => (
                      <li key={p.entry_id} className="flex flex-wrap items-center justify-between gap-2" data-pm-heat-painter={p.entry_no}>
                        <span>No. {p.entry_no} · {p.name} · {p.country}{p.promoted ? " · from reserves" : ""}
                          {heats.draw_published ? <span className="block text-xs text-muted-foreground">{p.confirmed_at ? "Confirmed" : p.overdue ? `Not confirmed. Deadline passed ${localDateTime(p.confirm_by)}` : `To confirm by ${localDateTime(p.confirm_by)}`}{p.email ? ` · ${p.email}` : ""}{p.phone ? ` · ${p.phone}` : ""}</span> : null}
                        </span>
                        {!heats.draw_published ? (
                          <button type="button" className={btnGhost} data-pm-swap={p.entry_no} disabled={!!busy || swap === p.entry_id}
                            onClick={() => { if (!swap) { setSwap(p.entry_id); return; } const a = swap; setSwap(null); void run("swap", () => pmAdminSwap(a, p.entry_id), "Swapped."); }}>{swap === p.entry_id ? "Chosen" : swap ? "Swap with this one" : "Swap"}</button>
                        ) : !p.confirmed_at ? (
                          <button type="button" className={btnGhost} data-pm-replace={p.entry_no} disabled={!!busy} onClick={() => { const why = window.prompt(`Why is No. ${p.entry_no} giving up the place? The reason is kept on record.`); if (!why) return; void run("places", () => pmAdminReplace(p.entry_id, why), (r) => { const x = r as { promoted: number | null }; return x.promoted ? `Reserve No. ${x.promoted} now has the place and 72 hours to confirm.` : "The place is empty: no reserve can step in."; }); }}>Give place to a reserve</button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          {heats.reserves.length ? <p className="text-sm" data-pm-reserves>Reserves, in order: {heats.reserves.map((r) => `No. ${r.entry_no} ${r.name} (${r.country})`).join(", ")}.</p> : <p className="text-sm text-muted-foreground" data-pm-reserves>No reserves waiting.</p>}
        </div>
      ) : null}
    </div>
  );
}
