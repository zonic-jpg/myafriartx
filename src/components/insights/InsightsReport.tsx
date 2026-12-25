/**
 * InsightsReport: one report screen, reusable across the ZonicMe apps.
 *
 * It has no dependencies beyond React and draws its own charts, so the same file is copied into each app
 * unchanged. Each app supplies a small `config` (labels, which numbers to show, how to fetch) and a data
 * source that answers in the shape below. Everything else lives here: period filter, comparison with the
 * period before, coloured trend chart, journey funnel, drill-down several levels deep with a trail to step
 * back, heat grid, "what stands out" notes, spreadsheet and PDF download, and the free view.
 *
 * Data shape returned by config.fetch({ from, to, filters }):
 *   {
 *     brand?: { id, name }, from: "YYYY-MM-DD", to: "YYYY-MM-DD", days: number, access?: "basic" | "full",
 *     filters?: { [key]: value, [key + "_name"]?: string },
 *     current:  { people: {stepKey: n}, stopped?: {key: n}, ...anyNumbers },
 *     previous: { same keys as current } | null,
 *     series: [{ d: "YYYY-MM-DD", metricKey: n, ... }],
 *     [breakdownKey]: [{ ...row }]            // one array per config.breakdowns entry
 *   }
 *
 * Colours: the eight chart colours below are a tested set (told apart by colour-blind readers, readable on
 * white). A colour belongs to a thing (a journey step, a figure), never to its rank, so it stays put when
 * the report is filtered. Words are always in ink; only marks carry colour.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";

type Row = Record<string, any>;
export type InsightsBreakdown = {
  key: string;
  label: string;
  nameKey?: string;
  imageKey?: string;
  idKey?: string;
  filterKey?: string;
  filterLabel?: string;
  labels?: Record<string, string>;
  barKey?: string;
  /** table: sortable rows. bars: one bar per row. heat: a grid, rows of { r, c, n }. */
  kind?: "table" | "bars" | "heat";
  heatRows?: Record<string, string>;
  heatCols?: Record<string, string>;
  heatUnit?: string;
  columns: { key: string; label: string }[];
};
export type InsightsConfig = {
  title: string;
  subtitle?: string;
  fileName?: string;
  accent?: string;
  privacyNote?: string;
  emptyText?: string;
  /** Colour for a step, figure or column, by its key. Anything not named takes the next colour of the set. */
  colors?: Record<string, string>;
  fetch: (q: { from: string; to: string; filters: Row }) => Promise<Row | null>;
  /**
   * The free view. When the data source answers `access: "basic"`, only the tiles named here and the journey are
   * shown; periods, the graph, breakdowns and downloads sit behind a panel that says how to unlock them.
   */
  locked?: { tiles?: string[]; periods?: string[]; title?: string; text?: string; points?: string[]; button?: string; onUnlock?: () => void };
  /** Words for the line that says how far back the report can look. {days} is replaced by the answer's history_days. */
  historyNote?: { basic?: string; full?: string };
  steps: { key: string; label: string }[];
  /** Tapping a journey step opens this breakdown, sorted by that step. */
  stepDrill?: string;
  stopped?: { key: string; label: string; color?: string }[];
  stoppedTitle?: string;
  tiles: { key: string; label: string; value: (cur: Row) => number; format?: "n" | "ngn" | "pct"; hint?: string; metric?: string; color?: string }[];
  seriesMetrics: { key: string; label: string }[];
  /** Tapping a day on the graph opens that day on its own. */
  dayDrill?: boolean;
  /** The word for the people counted, for the notes: "shoppers", "viewers", "planners". */
  peopleWord?: string;
  breakdowns: InsightsBreakdown[];
};

export const INSIGHTS_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const HEAT = ["#f1f1f1", "#cce3fd", "#9dc8f7", "#519ced", "#2370cd", "#0f4a96"];
const INK = "#191919", INK2 = "#666666", GRID = "#e7e7e7", AXIS = "#c2c2c2", UP = "#006c10", DOWN = "#b42318";

const pad = (n: number): string => String(n).padStart(2, "0");
const iso = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number): Date => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const num = (v: any): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const nice = (v: any): string => num(v).toLocaleString();
const shortDay = (s: string): string => { const d = new Date(s + "T00:00:00"); return d.toLocaleDateString(undefined, { day: "numeric", month: "short" }); };
const longDay = (s: string): string => { const d = new Date(s + "T00:00:00"); return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }); };
function show(v: number, format?: string): string {
  if (format === "ngn") return "₦" + Math.round(num(v)).toLocaleString();
  if (format === "pct") return (Math.round(num(v) * 10) / 10).toLocaleString() + "%";
  return nice(Math.round(num(v) * 10) / 10);
}
function change(cur: number, prev: number): { text: string; dir: number } {
  if (!prev && !cur) return { text: "no change", dir: 0 };
  if (!prev) return { text: "new", dir: 1 };
  const p = ((cur - prev) / prev) * 100;
  if (Math.abs(p) < 0.5) return { text: "no change", dir: 0 };
  return { text: `${p > 0 ? "+" : ""}${Math.round(p)}%`, dir: p > 0 ? 1 : -1 };
}
const csvCell = (v: any): string => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function roundUp(v: number): number {
  if (v <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 4, 5, 8, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

const PERIODS: { id: string; label: string; days?: number }[] = [
  { id: "7", label: "7 days", days: 7 },
  { id: "30", label: "30 days", days: 30 },
  { id: "90", label: "90 days", days: 90 },
  { id: "custom", label: "Custom" },
];

function Spark({ rows, metric, color }: { rows: Row[]; metric: string; color: string }) {
  if (rows.length < 3) return null;
  const top = Math.max(1, ...rows.map((r) => num(r[metric])));
  const pts = rows.map((r, i) => `${((i / (rows.length - 1)) * 100).toFixed(1)},${(24 - (num(r[metric]) / top) * 20).toFixed(1)}`).join(" ");
  return (
    <svg data-insights-spark viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true" style={{ display: "block", width: "100%", height: 26, marginTop: 6 }}>
      <polygon points={`0,26 ${pts} 100,26`} fill={color} opacity={0.12} />
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Trend({ rows, metrics, colorOf, onPick }: { rows: Row[]; metrics: { key: string; label: string }[]; colorOf: (k: string) => string; onPick?: (d: string) => void }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  // Drawn at the width it is shown at, so the lines and the small print stay readable on a phone.
  const [wide, setWide] = useState<number>(720);
  useEffect(() => {
    const fit = (): void => { const w = box.current?.clientWidth || 0; if (w > 0) setWide(Math.max(280, Math.round(w))); };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [rows.length]);
  const W = wide, H = wide < 520 ? 220 : 240, L = 40, R = 14, T = 14, B = 28;
  const top = roundUp(Math.max(1, ...rows.flatMap((r) => metrics.map((m) => num(r[m.key])))));
  const step = rows.length > 1 ? (W - L - R) / (rows.length - 1) : 0;
  const x = (i: number): number => (rows.length > 1 ? L + i * step : (L + W - R) / 2);
  const y = (v: number): number => T + (H - T - B) * (1 - v / top);
  const at = (e: React.PointerEvent | React.MouseEvent): number | null => {
    const b = box.current?.getBoundingClientRect();
    if (!b || !rows.length) return null;
    const px = ((e.clientX - b.left) / b.width) * W;
    return Math.max(0, Math.min(rows.length - 1, step ? Math.round((px - L) / step) : 0));
  };
  if (!rows.length) return <div style={{ color: INK2, padding: "24px 0" }}>No days to chart yet.</div>;
  const line = (k: string): string => rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(num(r[k])).toFixed(1)}`).join(" ");
  const first = metrics[0];
  const h = hover != null && rows[hover] ? hover : null;
  const marks = rows.length > 2 ? [0, Math.floor((rows.length - 1) / 2), rows.length - 1] : rows.map((_, i) => i);
  return (
    <div ref={box} data-insights-trend style={{ position: "relative", touchAction: "pan-y", cursor: onPick ? "pointer" : "default" }}
      onPointerMove={(e) => setHover(at(e))} onPointerDown={(e) => setHover(at(e))} onPointerLeave={() => setHover(null)}
      onClick={(e) => { const i = at(e); if (onPick && i != null && rows.length > 1) onPick(rows[i].d); }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${metrics.map((m) => m.label).join(", ")} per day`} style={{ display: "block", width: "100%", height: "auto" }}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={W - R} y1={y(top * f)} y2={y(top * f)} stroke={f ? GRID : AXIS} strokeWidth={1} />
            <text x={L - 6} y={y(top * f) + 4} textAnchor="end" fontSize={11} fill={INK2}>{nice(top * f)}</text>
          </g>
        ))}
        {first && rows.length > 1 && <path d={`${line(first.key)} L${x(rows.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`} fill={colorOf(first.key)} opacity={0.1} />}
        {metrics.map((m) => <path key={m.key} data-insights-line={m.key} d={line(m.key)} fill="none" stroke={colorOf(m.key)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
        {rows.length === 1 && metrics.map((m) => <circle key={m.key} cx={x(0)} cy={y(num(rows[0][m.key]))} r={5} fill={colorOf(m.key)} stroke="#fff" strokeWidth={2} />)}
        {h != null && (
          <g>
            <line x1={x(h)} x2={x(h)} y1={T} y2={H - B} stroke={AXIS} strokeWidth={1} />
            {metrics.map((m) => <circle key={m.key} cx={x(h)} cy={y(num(rows[h][m.key]))} r={5} fill={colorOf(m.key)} stroke="#fff" strokeWidth={2} />)}
          </g>
        )}
        {marks.map((i, n) => <text key={i} x={x(i)} y={H - 8} textAnchor={rows.length < 3 ? "middle" : n === 0 ? "start" : n === marks.length - 1 ? "end" : "middle"} fontSize={11} fill={INK2}>{shortDay(rows[i].d)}</text>)}
      </svg>
      {h != null && (
        <div data-insights-tip style={{ position: "absolute", top: 4, left: `${Math.min(62, Math.max(2, (x(h) / W) * 100 - 14))}%`, background: "#fff", color: INK, border: `1px solid ${AXIS}`, boxShadow: "0 6px 18px rgba(0,0,0,.12)", fontSize: 12, padding: "8px 10px", borderRadius: 10, pointerEvents: "none", minWidth: 150 }}>
          <div style={{ fontWeight: 800, marginBottom: 4 }}>{longDay(rows[h].d)}</div>
          {metrics.map((m) => (
            <div key={m.key} style={{ display: "flex", alignItems: "center", gap: 6, lineHeight: 1.5 }}>
              <span style={{ width: 9, height: 9, borderRadius: 3, background: colorOf(m.key), flex: "none" }} />
              <span style={{ color: INK2, flex: 1 }}>{m.label}</span>
              <b>{nice(rows[h][m.key])}</b>
            </div>
          ))}
          {onPick && rows.length > 1 && <div style={{ color: INK2, marginTop: 4 }}>Tap to open this day</div>}
        </div>
      )}
    </div>
  );
}

type Crumb = { key: string; value: any; label: string; text: string };

export function InsightsReport({ config }: { config: InsightsConfig }) {
  const accent = config.accent || "#850713";
  const [period, setPeriod] = useState<string>("30");
  const today = useMemo(() => new Date(), []);
  const [from, setFrom] = useState<string>(iso(addDays(today, -29)));
  const [to, setTo] = useState<string>(iso(today));
  const [trail, setTrail] = useState<Crumb[]>([]);
  const [data, setData] = useState<Row | null | undefined>(undefined);
  const [shown, setShown] = useState<string[]>(config.seriesMetrics.slice(0, 2).map((m) => m.key));
  const [tab, setTab] = useState<string>(config.breakdowns[0]?.key || "");
  const [sort, setSort] = useState<{ key: string; dir: number } | null>(null);
  const [menu, setMenu] = useState<boolean>(false);
  const [access, setAccess] = useState<string | null>(null);
  const [cell, setCell] = useState<string>("");
  const root = useRef<HTMLDivElement | null>(null);
  const bdBox = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (data) setAccess(data.access === "basic" ? "basic" : "full"); }, [data]);
  const locked = !!config.locked && access === "basic";
  const controls = !config.locked || access === "full"; // drill-down and downloads: only once the full report is known to be open
  // The free view keeps the period buttons it is allowed (for example 7, 30 and 90 days) and leaves out the rest.
  const periods = controls ? PERIODS : locked && config.locked?.periods ? PERIODS.filter((p) => config.locked!.periods!.includes(p.id)) : [];
  const tiles = locked && config.locked?.tiles ? config.tiles.filter((t) => config.locked!.tiles!.includes(t.key)) : config.tiles;

  // One colour per thing, fixed by its place in the config so it never changes when the report is filtered.
  const colorOf = useMemo(() => {
    const keys: string[] = [];
    for (const k of [...config.steps.map((s) => s.key), ...config.seriesMetrics.map((m) => m.key), ...config.tiles.map((t) => t.color || t.key)]) if (!keys.includes(k)) keys.push(k);
    return (k: string): string => config.colors?.[k] || INSIGHTS_COLORS[Math.max(0, keys.indexOf(k)) % INSIGHTS_COLORS.length];
  }, [config]);

  const day: string | undefined = trail.find((c) => c.key === "day")?.value;
  const filters: Row = useMemo(() => Object.fromEntries(trail.filter((c) => c.key !== "day").map((c) => [c.key, c.value])), [trail]);
  const qFrom = day || from, qTo = day || to;

  const pick = (id: string): void => {
    setPeriod(id);
    setTrail((t) => t.filter((c) => c.key !== "day"));
    const p = PERIODS.find((x) => x.id === id);
    if (p?.days) { setFrom(iso(addDays(today, -(p.days - 1)))); setTo(iso(today)); }
  };
  const drill = (c: Crumb): void => setTrail((t) => [...t.filter((x) => x.key !== c.key), c]);
  const drop = (key: string): void => setTrail((t) => t.filter((x) => x.key !== key));

  useEffect(() => {
    let live = true;
    setData(undefined);
    config.fetch({ from: qFrom, to: qTo, filters }).then((d) => live && setData(d)).catch(() => live && setData(null));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qFrom, qTo, JSON.stringify(filters)]);

  const cur: Row = data?.current || {};
  const prev: Row = data?.previous || {};
  const people: Row = cur.people || {};
  const series: Row[] = Array.isArray(data?.series) ? data!.series : [];
  const stepTop = Math.max(1, ...config.steps.map((s) => num(people[s.key])));
  const empty = !!data && config.steps.every((s) => !num(people[s.key])) && config.tiles.every((t) => !num(t.value(cur)));
  const bd = config.breakdowns.find((b) => b.key === tab) || config.breakdowns[0];
  const rowsRaw: Row[] = bd && Array.isArray(data?.[bd.key]) ? data![bd.key] : [];
  const rows = useMemo(() => {
    if (!sort) return rowsRaw;
    return [...rowsRaw].sort((a, b) => (typeof a[sort.key] === "string" ? String(a[sort.key]).localeCompare(String(b[sort.key])) : num(a[sort.key]) - num(b[sort.key])) * sort.dir);
  }, [rowsRaw, sort]);
  const nameOf = (b: InsightsBreakdown, r: Row): string => {
    const raw = r[b.nameKey || "key"];
    return String(b.labels?.[String(raw)] ?? raw ?? "");
  };
  const barKey = bd ? bd.barKey || bd.columns[0]?.key : "";
  const barTop = Math.max(1, ...rowsRaw.map((r) => num(r[barKey])));
  const barSum = rowsRaw.reduce((s, r) => s + num(r[barKey]), 0);
  const metricsOn = config.seriesMetrics.filter((m) => shown.includes(m.key));
  const canDrill = config.breakdowns.filter((b) => b.filterKey);
  const nextUp = canDrill.filter((b) => !trail.some((c) => c.key === b.filterKey));
  const canDay = !!config.dayDrill && !day && series.length > 1;

  const openRow = (b: InsightsBreakdown, r: Row): void => {
    if (!b.filterKey) return;
    drill({ key: b.filterKey, value: r[b.idKey || b.nameKey || "key"], label: b.filterLabel || b.label, text: nameOf(b, r) });
    // Go on to the next level that has not been opened yet, so each tap goes one step deeper.
    const next = canDrill.find((x) => x.key !== b.key && !trail.some((c) => c.key === x.filterKey));
    if (next) { setTab(next.key); setSort(null); }
  };
  const openStep = (key: string): void => {
    const b = config.breakdowns.find((x) => x.key === config.stepDrill);
    if (!b || locked || !b.columns.some((c) => c.key === key)) return;
    setTab(b.key);
    setSort({ key, dir: -1 });
    setTimeout(() => { try { bdBox.current?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch { /* older browsers */ } }, 30);
  };

  // What stands out: a few plain sentences worked out from the figures on screen.
  const notes: string[] = useMemo(() => {
    if (!data || locked || empty) return [];
    const out: string[] = [];
    const m0 = config.seriesMetrics[0];
    if (m0 && series.length > 2) {
      const best = series.reduce((a, r) => (num(r[m0.key]) > num(a[m0.key]) ? r : a), series[0]);
      if (num(best[m0.key]) > 0) out.push(`Busiest day: ${longDay(best.d)}, with ${nice(best[m0.key])} ${m0.label.toLowerCase()}.`);
    }
    const b0 = config.breakdowns.find((b) => (b.kind || "table") === "table");
    const list0: Row[] = b0 && Array.isArray(data[b0.key]) ? data[b0.key] : [];
    if (b0 && list0.length > 1) {
      const k = b0.barKey || b0.columns[0]?.key;
      const best = list0.reduce((a, r) => (num(r[k]) > num(a[k]) ? r : a), list0[0]);
      const sum = list0.reduce((s, r) => s + num(r[k]), 0);
      if (num(best[k]) > 0) out.push(`${nameOf(b0, best)} leads ${b0.label.toLowerCase().replace(/^by /, "among ")}s: ${Math.round((num(best[k]) / Math.max(1, sum)) * 100)}% of the total.`);
    }
    let worst: { a: string; b: string; lost: number } | null = null;
    for (let i = 1; i < config.steps.length; i++) {
      const a = num(people[config.steps[i - 1].key]), b = num(people[config.steps[i].key]);
      if (a > 0) { const lost = 1 - b / a; if (!worst || lost > worst.lost) worst = { a: config.steps[i - 1].label, b: config.steps[i].label, lost }; }
    }
    if (worst && worst.lost > 0) out.push(`Biggest drop: after "${worst.a}", ${Math.round(worst.lost * 100)}% of ${config.peopleWord || "people"} went no further.`);
    const heat = config.breakdowns.find((b) => b.kind === "heat");
    const hl: Row[] = heat && Array.isArray(data[heat.key]) ? data[heat.key] : [];
    if (heat && hl.length) {
      const best = hl.reduce((a, r) => (num(r.n) > num(a.n) ? r : a), hl[0]);
      if (num(best.n) > 0) out.push(`Busiest time: ${heat.heatRows?.[String(best.r)] ?? best.r}, around ${heat.heatCols?.[String(best.c)] ?? best.c}.`);
    }
    return out.slice(0, 4);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, locked, empty]);

  const download = (): void => {
    if (!data) return;
    const out: string[][] = [];
    out.push([config.title]);
    if (data.brand?.name) out.push(["For", data.brand.name]);
    out.push(["Period", `${data.from} to ${data.to}`]);
    for (const c of trail) if (c.key !== "day") out.push([c.label, c.text]);
    out.push([]);
    out.push(["Summary", "This period", "Period before"]);
    for (const t of config.tiles) out.push([t.label, String(Math.round(num(t.value(cur)) * 10) / 10), String(Math.round(num(t.value(prev)) * 10) / 10)]);
    out.push([]);
    out.push(["Journey", "People"]);
    for (const s of config.steps) out.push([s.label, String(num(people[s.key]))]);
    if (config.stopped) { out.push([]); out.push([config.stoppedTitle || "Where people stopped", "People"]); for (const s of config.stopped) out.push([s.label, String(num(cur.stopped?.[s.key]))]); }
    out.push([]);
    out.push(["Day", ...config.seriesMetrics.map((m) => m.label)]);
    for (const r of series) out.push([r.d, ...config.seriesMetrics.map((m) => String(num(r[m.key])))]);
    for (const b of config.breakdowns) {
      const list: Row[] = Array.isArray(data[b.key]) ? data[b.key] : [];
      out.push([]);
      if (b.kind === "heat") {
        out.push([b.label, "", b.heatUnit || "Count"]);
        for (const r of list) if (num(r.n)) out.push([String(b.heatRows?.[String(r.r)] ?? r.r), String(b.heatCols?.[String(r.c)] ?? r.c), String(num(r.n))]);
        continue;
      }
      out.push([b.label, ...b.columns.map((c) => c.label)]);
      for (const r of list) out.push([nameOf(b, r), ...b.columns.map((c) => String(num(r[c.key])))]);
    }
    const blob = new Blob(["\ufeff" + out.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${config.fileName || "report"}-${data.from}-to-${data.to}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  const card: React.CSSProperties = { background: "#fff", border: "1px solid #e9e2d6", borderRadius: 16, padding: 16, boxShadow: "0 1px 2px rgba(25,25,25,.04)" };
  const chip = (on: boolean): React.CSSProperties => ({ padding: "7px 12px", borderRadius: 999, border: `1px solid ${on ? accent : "#d9d0c2"}`, background: on ? accent : "#fff", color: on ? "#fff" : "#3a322b", fontSize: 13, fontWeight: 600, cursor: "pointer" });
  const h3: React.CSSProperties = { margin: "0 0 10px", fontSize: 15, fontWeight: 800, color: INK };
  const dot = (c: string): React.CSSProperties => ({ width: 10, height: 10, borderRadius: 3, background: c, flex: "none", display: "inline-block" });
  const stoppedTotal = (config.stopped || []).reduce((s, x) => s + num(cur.stopped?.[x.key]), 0);

  return (
    <div ref={root} data-insights-root style={{ color: INK, fontSize: 14 }}>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          [data-insights-root], [data-insights-root] * { visibility: visible !important; }
          [data-insights-root] { position: absolute; left: 0; top: 0; width: 100%; padding: 12px; }
          [data-insights-noprint] { display: none !important; }
          [data-insights-card] { break-inside: avoid; }
          [data-insights-root] * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
        [data-insights-row]:hover { background: #f6f9fe; }
        [data-insights-th] { cursor: pointer; user-select: none; }
        [data-insights-step][role="button"]:hover [data-insights-steplabel] { text-decoration: underline; }
        [data-insights-root] button:focus-visible { outline: 2px solid ${INSIGHTS_COLORS[0]}; outline-offset: 2px; }
      `}</style>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-start", justifyContent: "space-between", marginBottom: 12 }}>
        <div style={{ minWidth: 0 }}>
          <h2 data-insights-title style={{ margin: 0, fontSize: 22, lineHeight: 1.2 }}>{config.title}</h2>
          <div style={{ color: INK2, fontSize: 13, marginTop: 4 }}>
            {data?.brand?.name ? <b style={{ color: INK }}>{data.brand.name}</b> : null}
            {data?.brand?.name ? " · " : ""}
            {data ? (data.from === data.to ? longDay(data.from) : `${shortDay(data.from)} to ${shortDay(data.to)}`) : config.subtitle || ""}
            {locked ? <span data-insights-free> · free view</span> : null}
          </div>
        </div>
        <div data-insights-noprint style={{ position: "relative", display: controls ? undefined : "none" }}>
          <button type="button" data-insights-download onClick={() => setMenu((m) => !m)} disabled={!data} aria-expanded={menu} style={{ ...chip(false), borderRadius: 10, padding: "9px 14px" }}>Download ▾</button>
          {menu && (
            <div role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 5, background: "#fff", border: "1px solid #e9e2d6", borderRadius: 12, boxShadow: "0 10px 30px rgba(0,0,0,.14)", minWidth: 220, overflow: "hidden" }}>
              <button type="button" role="menuitem" data-insights-csv onClick={() => { setMenu(false); download(); }} style={{ display: "block", width: "100%", textAlign: "left", padding: "11px 14px", background: "none", border: 0, fontSize: 14, cursor: "pointer" }}>Spreadsheet file (opens in Excel)</button>
              <button type="button" role="menuitem" data-insights-print onClick={() => { setMenu(false); setTimeout(() => window.print(), 50); }} style={{ display: "block", width: "100%", textAlign: "left", padding: "11px 14px", background: "none", border: 0, borderTop: "1px solid #f0eadf", fontSize: 14, cursor: "pointer" }}>Print or save as PDF</button>
            </div>
          )}
        </div>
      </div>

      <div data-insights-noprint data-insights-periods style={{ display: periods.length ? "flex" : "none", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 12 }}>
        {periods.map((p) => <button key={p.id} type="button" data-insights-period={p.id} aria-pressed={period === p.id} onClick={() => pick(p.id)} style={chip(period === p.id)}>{p.label}</button>)}
        {period === "custom" && (
          <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <input type="date" aria-label="From" value={from} max={to} onChange={(e) => { if (e.target.value) { drop("day"); setFrom(e.target.value); } }} style={{ padding: "6px 8px", border: "1px solid #d9d0c2", borderRadius: 8, fontSize: 13 }} />
            <span>to</span>
            <input type="date" aria-label="To" value={to} min={from} max={iso(today)} onChange={(e) => { if (e.target.value) { drop("day"); setTo(e.target.value); } }} style={{ padding: "6px 8px", border: "1px solid #d9d0c2", borderRadius: 8, fontSize: 13 }} />
          </span>
        )}
      </div>

      {controls && (trail.length > 0 || canDrill.length > 0) && (
        <div data-insights-filters data-insights-trail style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 12, padding: "8px 10px", background: "#f7f9fc", border: "1px solid #e3e9f2", borderRadius: 12, fontSize: 13 }}>
          <span style={{ color: INK2, fontWeight: 600 }}>Looking at</span>
          <button type="button" data-insights-reset onClick={() => setTrail([])} disabled={!trail.length} style={{ background: "none", border: 0, padding: "2px 4px", fontWeight: 700, color: trail.length ? INSIGHTS_COLORS[0] : INK, cursor: trail.length ? "pointer" : "default", fontSize: 13 }}>Everything</button>
          {trail.map((c, i) => (
            <React.Fragment key={c.key}>
              <span aria-hidden="true" style={{ color: AXIS }}>›</span>
              <span data-insights-crumb={c.key} style={{ display: "inline-flex", alignItems: "center", gap: 2, background: "#fff", border: `1px solid ${AXIS}`, borderRadius: 999, padding: "2px 4px 2px 10px" }}>
                <button type="button" onClick={() => setTrail((t) => t.slice(0, i + 1))} title="Step back to here" style={{ background: "none", border: 0, padding: 0, fontSize: 13, cursor: "pointer", color: INK }}>
                  <span style={{ color: INK2 }}>{c.label}: </span><b>{c.text}</b>
                </button>
                <button type="button" data-insights-clear={c.key} data-insights-noprint aria-label={`Remove ${c.label}`} onClick={() => drop(c.key)} style={{ background: "none", border: 0, padding: "0 6px", fontSize: 15, lineHeight: 1, cursor: "pointer", color: INK2 }}>×</button>
              </span>
            </React.Fragment>
          ))}
          {(nextUp.length > 0 || canDay) && (
            <span data-insights-deeper data-insights-noprint style={{ color: INK2, marginLeft: 4 }}>
              {trail.length ? "· go deeper: tap " : "· tap "}
              {[...nextUp.map((b) => { const w = (b.filterLabel || b.label).toLowerCase(); return `${/^[aeiou]/.test(w) ? "an" : "a"} ${w}`; }), ...(canDay ? ["a day on the graph"] : [])].join(", ").replace(/, ([^,]*)$/, " or $1")}
            </span>
          )}
        </div>
      )}

      {data === undefined && <div style={{ ...card, color: INK2 }} data-insights-loading>Loading the report…</div>}
      {data === null && <div style={card} role="alert">The report could not be loaded just now. Please try again shortly.</div>}

      {data && (
        <>
          <div data-insights-tiles style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(170px, 46%), 1fr))", gap: 10, marginBottom: 12 }}>
            {tiles.map((t) => {
              const v = t.value(cur), pv = t.value(prev), c = change(v, pv), col = colorOf(t.color || t.key);
              return (
                <div key={t.key} data-insights-card data-insights-tile={t.key} data-color={col} style={{ ...card, padding: "12px 14px 10px", borderTop: `4px solid ${col}` }}>
                  <div style={{ fontSize: 12, color: INK2, fontWeight: 600, minHeight: 30 }}>{t.label}</div>
                  <div data-v style={{ fontSize: 26, fontWeight: 800, lineHeight: 1.15, marginTop: 2 }}>{show(v, t.format)}</div>
                  <div style={{ display: locked ? "none" : undefined, fontSize: 12, marginTop: 4, color: c.dir > 0 ? UP : c.dir < 0 ? DOWN : INK2, fontWeight: 700 }}>
                    {c.dir > 0 ? "▲ " : c.dir < 0 ? "▼ " : ""}{c.text} <span style={{ color: INK2, fontWeight: 500 }}>vs {data.days} {data.days === 1 ? "day" : "days"} before</span>
                  </div>
                  {!locked && t.metric ? <Spark rows={series} metric={t.metric} color={col} /> : null}
                </div>
              );
            })}
          </div>

          {empty && <div style={{ ...card, marginBottom: 12 }} data-insights-empty>{config.emptyText || "Nothing to show for this period yet."}</div>}

          {notes.length > 0 && (
            <div data-insights-card data-insights-notes style={{ ...card, marginBottom: 12, background: "#f7f9fc", borderColor: "#e3e9f2" }}>
              <h3 style={h3}>What stands out</h3>
              <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>{notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </div>
          )}

          <div data-insights-card data-insights-daily style={{ ...card, marginBottom: 12, display: locked ? "none" : undefined }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <h3 style={{ ...h3, margin: 0 }}>{day ? `On ${longDay(day)}` : "Day by day"}</h3>
              {canDay && <span data-insights-noprint style={{ color: INK2, fontSize: 12 }}>Tap a day to open it</span>}
            </div>
            <div data-insights-legend style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
              {config.seriesMetrics.map((m) => {
                const on = shown.includes(m.key);
                return (
                  <button key={m.key} type="button" data-insights-series={m.key} aria-pressed={on}
                    onClick={() => setShown((s) => (s.includes(m.key) ? (s.length > 1 ? s.filter((k) => k !== m.key) : s) : [...s, m.key]))}
                    style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 10px", borderRadius: 999, border: `1px solid ${on ? AXIS : GRID}`, background: on ? "#fff" : "#fafafa", color: on ? INK : INK2, fontSize: 12, fontWeight: 600, cursor: "pointer", opacity: on ? 1 : 0.75 }}>
                    <span style={{ ...dot(on ? colorOf(m.key) : AXIS) }} />{m.label}
                  </button>
                );
              })}
            </div>
            <Trend rows={series} metrics={metricsOn} colorOf={colorOf} onPick={canDay ? (d) => drill({ key: "day", value: d, label: "Day", text: longDay(d) }) : undefined} />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 12, marginBottom: 12 }}>
            <div data-insights-card data-insights-funnel style={card}>
              <h3 style={h3}>The journey</h3>
              {config.steps.map((s, i) => {
                const n = num(people[s.key]);
                const before = i > 0 ? num(people[config.steps[i - 1].key]) : 0;
                const can = !locked && !!config.stepDrill;
                return (
                  <div key={s.key} data-insights-step={s.key} role={can ? "button" : undefined} tabIndex={can ? 0 : undefined}
                    onClick={can ? () => openStep(s.key) : undefined} onKeyDown={can ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openStep(s.key); } } : undefined}
                    style={{ marginBottom: 12, cursor: can ? "pointer" : "default" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13, marginBottom: 4 }}>
                      <span data-insights-steplabel style={{ fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 6 }}><span style={dot(colorOf(s.key))} />{s.label}</span>
                      <span><b data-n>{nice(n)}</b>{i > 0 && before > 0 ? <span style={{ color: INK2 }}> · {Math.round((n / before) * 100)}% of the step before</span> : null}</span>
                    </div>
                    <div style={{ height: 14, background: "#f3f3f3", borderRadius: 4, overflow: "hidden" }}>
                      <div style={{ width: `${Math.max(n ? 2 : 0, (n / stepTop) * 100)}%`, height: "100%", background: colorOf(s.key), borderRadius: 4 }} />
                    </div>
                  </div>
                );
              })}
              {!locked && config.stepDrill && <div data-insights-noprint style={{ color: INK2, fontSize: 12 }}>Tap a step to see what drove it.</div>}
            </div>
            {config.stopped && !locked && (
              <div data-insights-card data-insights-stopped style={card}>
                <h3 style={h3}>{config.stoppedTitle || "Where people stopped"}</h3>
                <div aria-hidden="true" style={{ display: "flex", gap: 2, height: 18, marginBottom: 12, borderRadius: 4, overflow: "hidden", background: stoppedTotal ? "transparent" : "#f3f3f3" }}>
                  {config.stopped.map((s) => { const n = num(cur.stopped?.[s.key]); return n ? <div key={s.key} title={`${s.label}: ${nice(n)}`} style={{ flex: `${n} 0 0`, background: colorOf(s.color || s.key), borderRadius: 4 }} /> : null; })}
                </div>
                {config.stopped.map((s) => {
                  const n = num(cur.stopped?.[s.key]);
                  return (
                    <div key={s.key} data-insights-stop={s.key} style={{ display: "grid", gridTemplateColumns: "auto minmax(0,1fr) auto", gap: 8, alignItems: "center", padding: "7px 0", borderTop: `1px solid ${GRID}`, fontSize: 13 }}>
                      <span style={dot(colorOf(s.color || s.key))} />
                      <span>{s.label}</span>
                      <span><b>{nice(n)}</b><span style={{ color: INK2 }}> · {stoppedTotal ? Math.round((n / stoppedTotal) * 100) : 0}%</span></span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {locked && (
            <div data-insights-card data-insights-locked style={{ ...card, borderColor: accent, background: "#fffaf3", marginBottom: 12 }}>
              <h3 style={{ ...h3, fontSize: 17 }}>{config.locked!.title || "Unlock the full report"}</h3>
              {config.locked!.text && <p style={{ margin: "0 0 10px", color: "#3a322b", lineHeight: 1.5 }}>{config.locked!.text}</p>}
              {config.locked!.points && config.locked!.points.length > 0 && (
                <ul style={{ margin: "0 0 12px", paddingLeft: 18, color: "#3a322b", lineHeight: 1.6 }}>
                  {config.locked!.points.map((p) => <li key={p}>{p}</li>)}
                </ul>
              )}
              {config.locked!.onUnlock && (
                <button type="button" data-insights-unlock data-insights-noprint onClick={config.locked!.onUnlock} style={{ padding: "11px 18px", borderRadius: 10, border: 0, background: accent, color: "#fff", fontWeight: 700, fontSize: 14, cursor: "pointer" }}>
                  {config.locked!.button || "See how to unlock"}
                </button>
              )}
            </div>
          )}

          <div ref={bdBox} data-insights-card data-insights-breakdowns style={{ ...card, display: locked ? "none" : undefined, scrollMarginTop: 80 }}>
            <div data-insights-noprint style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
              {config.breakdowns.map((b) => {
                const used = !!b.filterKey && trail.some((c) => c.key === b.filterKey);
                return <button key={b.key} type="button" data-insights-tab={b.key} aria-pressed={tab === b.key} onClick={() => { setTab(b.key); setSort(null); }} style={chip(tab === b.key)}>{b.label}{used ? " ✓" : ""}</button>;
              })}
            </div>
            {bd && (
              <>
                <h3 style={h3}>{bd.label}{bd.filterKey && !trail.some((c) => c.key === bd.filterKey) ? <span data-insights-noprint style={{ fontWeight: 500, color: INK2, fontSize: 12 }}> · tap a row to open it on its own</span> : null}</h3>
                {rowsRaw.length === 0 ? <div style={{ color: INK2 }}>Nothing here for this period yet.</div> : bd.kind === "heat" ? (
                  (() => {
                    const rk = Object.keys(bd.heatRows || {}), ck = Object.keys(bd.heatCols || {});
                    const top = Math.max(1, ...rowsRaw.map((r) => num(r.n)));
                    const at = (r: string, c: string): number => num(rowsRaw.find((x) => String(x.r) === r && String(x.c) === c)?.n);
                    return (
                      <div data-insights-heat>
                        <div style={{ display: "grid", gridTemplateColumns: `34px repeat(${ck.length}, minmax(0, 1fr))`, gap: 2, alignItems: "center" }}>
                          {rk.map((r) => (
                            <React.Fragment key={r}>
                              <span style={{ fontSize: 11, color: INK2 }}>{bd.heatRows![r]}</span>
                              {ck.map((c) => { const n = at(r, c); const lvl = n ? Math.min(5, 1 + Math.floor((n / top) * 4.999)) : 0; const say = `${bd.heatRows![r]}, ${bd.heatCols![c] || c}: ${nice(n)} ${bd.heatUnit || ""}`.trim();
                                return <span key={c} data-insights-cell={`${r}-${c}`} data-n={n} title={say} onPointerEnter={() => setCell(say)} onClick={() => setCell(say)} style={{ height: 20, borderRadius: 3, background: HEAT[lvl] }} />; })}
                            </React.Fragment>
                          ))}
                          <span />
                          {ck.map((c, i) => <span key={c} style={{ fontSize: 10, color: INK2, textAlign: "center", overflow: "visible", whiteSpace: "nowrap" }}>{i % 6 === 0 ? bd.heatCols![c] : ""}</span>)}
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between", marginTop: 10, fontSize: 12, color: INK2 }}>
                          <span data-insights-heat-tip style={{ color: INK, fontWeight: 600, minHeight: 18 }}>{cell || "Point at a square to read it."}</span>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>Fewer {HEAT.slice(1).map((c) => <span key={c} style={{ width: 14, height: 10, borderRadius: 2, background: c }} />)} More</span>
                        </div>
                      </div>
                    );
                  })()
                ) : bd.kind === "bars" ? (
                  <div data-insights-bars style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 160, paddingTop: 8 }}>
                    {rowsRaw.map((r, i) => {
                      const v = num(r[barKey]);
                      return (
                        <div key={i} title={`${nameOf(bd, r) || r.key}: ${nice(v)}`} style={{ flex: 1, minWidth: 0, textAlign: "center", fontSize: 10, color: INK2 }}>
                          <div style={{ height: 124, display: "flex", alignItems: "flex-end" }}><div style={{ width: "100%", height: `${Math.max(v ? 3 : 0, (v / barTop) * 100)}%`, background: colorOf(barKey), borderRadius: "4px 4px 0 0" }} /></div>
                          <div style={{ marginTop: 4, whiteSpace: "nowrap", overflow: "hidden" }}>{nameOf(bd, r)}</div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ overflowX: "auto", width: 0, minWidth: "100%" }}>
                    <table data-insights-table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                      <thead>
                        <tr>
                          <th data-insights-th onClick={() => setSort((s) => ({ key: bd.nameKey || "key", dir: s?.key === (bd.nameKey || "key") ? -s.dir : 1 }))} style={{ textAlign: "left", padding: "8px 6px", borderBottom: `2px solid ${GRID}`, fontSize: 12, color: INK2 }}>{bd.filterLabel || "Name"}</th>
                          {bd.columns.map((c) => <th key={c.key} data-insights-th data-sort={c.key} aria-sort={sort?.key === c.key ? (sort.dir < 0 ? "descending" : "ascending") : undefined} onClick={() => setSort((s) => ({ key: c.key, dir: s?.key === c.key ? -s.dir : -1 }))} style={{ textAlign: "right", padding: "8px 6px", borderBottom: `2px solid ${GRID}`, fontSize: 12, color: INK2, whiteSpace: "nowrap" }}><span style={{ ...dot(colorOf(c.key)), width: 8, height: 8, marginRight: 5 }} />{c.label}{sort?.key === c.key ? (sort.dir < 0 ? " ↓" : " ↑") : ""}</th>)}
                          <th style={{ textAlign: "right", padding: "8px 6px", borderBottom: `2px solid ${GRID}`, fontSize: 12, color: INK2 }}>Share</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => {
                          const id = r[bd.idKey || bd.nameKey || "key"];
                          const open = !!bd.filterKey;
                          return (
                            <tr key={String(id)} data-insights-row={String(id)} onClick={open ? () => openRow(bd, r) : undefined} style={{ cursor: open ? "pointer" : "default" }}>
                              <td style={{ padding: "8px 6px", borderBottom: `1px solid ${GRID}` }}>
                                <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 140 }}>
                                  {bd.imageKey ? (r[bd.imageKey] ? <img src={r[bd.imageKey]} alt="" loading="lazy" style={{ width: 34, height: 34, objectFit: "cover", borderRadius: 6, flex: "none" }} /> : <span style={{ width: 34, height: 34, borderRadius: 6, background: "#f3f3f3", flex: "none" }} />) : null}
                                  <span style={{ fontWeight: 600 }}>{nameOf(bd, r)}</span>
                                  {open ? <span data-insights-noprint aria-hidden="true" style={{ color: AXIS, marginLeft: "auto" }}>›</span> : null}
                                </span>
                              </td>
                              {bd.columns.map((c) => (
                                <td key={c.key} style={{ padding: "8px 6px", borderBottom: `1px solid ${GRID}`, textAlign: "right", minWidth: 64 }}>
                                  {nice(r[c.key])}
                                  {c.key === barKey ? <div style={{ height: 4, background: "#f3f3f3", borderRadius: 2, marginTop: 4 }}><div style={{ height: 4, width: `${(num(r[c.key]) / barTop) * 100}%`, background: colorOf(c.key), borderRadius: 2, marginLeft: "auto" }} /></div> : null}
                                </td>
                              ))}
                              <td style={{ padding: "8px 6px", borderBottom: `1px solid ${GRID}`, textAlign: "right", color: INK2 }}>{barSum ? Math.round((num(r[barKey]) / barSum) * 100) : 0}%</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>

          {config.privacyNote && <p style={{ fontSize: 12, color: INK2, margin: "10px 2px 0" }}>{config.privacyNote}</p>}
          {config.historyNote && data.history_days ? (
            <p data-insights-history style={{ fontSize: 12, color: INK2, margin: "4px 2px 0" }}>
              {String((locked ? config.historyNote.basic : config.historyNote.full) || "").replace("{days}", String(data.history_days))}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

export default InsightsReport;
