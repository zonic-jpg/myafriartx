/** MyAfriArt's settings for the shared InsightsReport and PlanCompare: the interest an artist's works drew. */
import { supabase } from "@/integrations/supabase/client";
import type { InsightsConfig } from "@/components/insights/InsightsReport";
import type { PlanCompareConfig } from "@/components/insights/PlanCompare";

type Row = Record<string, unknown>;
type AnyRpc = (fn: string, a?: Row) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
/** The report functions are newer than the generated types, so they are called by name, on the client itself. */
export const reportRpc: AnyRpc = (fn, a) => (supabase as unknown as { rpc: AnyRpc }).rpc(fn, a);

const C = { blue: "#257de0", orange: "#f47230", aqua: "#00b894", yellow: "#f2a600", magenta: "#ee7fac", green: "#008a17", violet: "#6a4ce2", red: "#ec4647" };
const ACCENT = "#111111";
const DAYS: Record<string, string> = { 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun" };
const HOURS: Record<string, string> = Object.fromEntries(Array.from({ length: 24 }, (_, h) => [String(h), `${h % 12 || 12}${h < 12 ? "am" : "pm"}`]));
const n = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const people = (c: Row): Row => (c.people as Row) || {};

/** artistId = null: the signed-in artist's own report. An id: the team looking at that artist. */
export function artistReportConfig({ artistId = null }: { artistId?: string | null } = {}): InsightsConfig {
  return {
    title: "Works report",
    fileName: "myafriart-works-report",
    accent: ACCENT,
    colors: { opened: C.blue, staged: C.violet, asked: C.yellow, bid: C.green, works: C.aqua, alltime: C.orange },
    stepDrill: "works",
    dayDrill: true,
    peopleWord: "opens",
    privacyNote: "Counts are times, not people, and nobody is named. Opens are counted day by day from 25 December 2026; the all-time figure includes earlier opens. Figures are indicative, not audited accounts.",
    historyNote: {
      basic: "The free view looks back {days} days. The full report looks back 12 months.",
      full: "History available: 12 months.",
    },
    emptyText: "Nothing to show for this period yet. Numbers appear here as people open your works, stage them in a room, ask the price or bid.",
    locked: {
      tiles: ["opened", "staged", "asked", "bid"],
      periods: ["7", "30", "90"],
      title: "The full report is for promoted artists",
      text: "This is the free view: totals and the journey, for the last 7, 30 or 90 days. The MyAfriArt team opens the full report for promoted artists.",
      points: [
        "Any dates, back 12 months, including the months before you were promoted",
        "Each figure against the period before, a day-by-day graph, and notes on what stands out",
        "Drill down by work and by day",
        "A day-and-time grid of when people look at your works",
        "Download as a spreadsheet file, or print and save as PDF",
      ],
    },
    fetch: async ({ from, to, filters }) => {
      const args = { p_from: from, p_to: to, p_filters: { work: filters.work ?? null } };
      const { data, error } = artistId ? await reportRpc("artist_report", { p_artist: artistId, ...args }) : await reportRpc("my_artist_report", args);
      return error ? null : (data as Row);
    },
    steps: [
      { key: "opened", label: "Times your works were opened" },
      { key: "staged", label: "Times a work was staged in a room" },
      { key: "asked", label: "Price enquiries" },
      { key: "bid", label: "Bids at auction" },
    ],
    tiles: [
      { key: "opened", label: "Times your works were opened", value: (c) => n(people(c).opened), metric: "opened" },
      { key: "staged", label: "Times staged in a room", value: (c) => n(people(c).staged), metric: "staged" },
      { key: "asked", label: "Price enquiries", value: (c) => n(people(c).asked), metric: "asked" },
      { key: "bid", label: "Bids at auction", value: (c) => n(people(c).bid), metric: "bid" },
      { key: "works", label: "Works on show", value: (c) => n(c.works_live) },
      { key: "alltime", label: "Opens, all time", value: (c) => n(c.opens_all_time) },
    ],
    seriesMetrics: [
      { key: "opened", label: "Opened" },
      { key: "staged", label: "Staged in a room" },
      { key: "asked", label: "Price enquiries" },
      { key: "bid", label: "Bids" },
    ],
    breakdowns: [
      {
        key: "works", label: "By work", nameKey: "name", idKey: "id", imageKey: "image", filterKey: "work", filterLabel: "Work", barKey: "opened",
        columns: [{ key: "opened", label: "Opened" }, { key: "staged", label: "Staged" }, { key: "asked", label: "Enquiries" }, { key: "bid", label: "Bids" }, { key: "opens_all_time", label: "Opens, all time" }],
      },
      { key: "heat", label: "By day and time", kind: "heat", heatRows: DAYS, heatCols: HOURS, heatUnit: "actions", columns: [] },
    ],
  };
}

/** What every artist gets free and what a promoted artist gets: shown on the artist's own page from the day they join. */
export function artistPlanCompare(plan: { free_items: number; paid_items: number; full_report: "paid" | "free" } = { free_items: 15, paid_items: 60, full_report: "paid" }): PlanCompareConfig {
  return {
    title: "What you get as an artist on MyAfriArt",
    intro: plan.full_report === "free" ? "Joining is free. For now the full report is open to every artist." : "Joining is free. Promoted artists also get the full report.",
    accent: ACCENT,
    plans: [
      { name: "Free", tagline: "Every artist", price: "Free" },
      { name: "Promoted artist", tagline: "Chosen and opened by the MyAfriArt team", price: "Price to be announced" },
    ],
    groups: [
      { title: "You on MyAfriArt", rows: [
        { label: "Your public page and your works in the catalogue", cells: [true, true] },
        { label: "Works you can show", cells: [{ value: `Up to ${plan.free_items}` }, { value: `Up to ${plan.paid_items}` }] },
        { label: "Room staging, price enquiries and auctions for your works", cells: [true, true] },
      ] },
      { title: "Your report", rows: [
        { label: "Period", cells: [{ value: "7, 30 or 90 days" }, { value: "Any dates, back 12 months", note: "Including the months before you were promoted" }] },
        { label: "Works report", cells: [{ value: "Totals and the journey", note: "Opened, staged, enquiries, bids" }, { value: "Every figure", note: "By work and by day" }] },
        { label: "Each figure against the period before", cells: [false, true] },
        { label: "Day-by-day graph and what stands out", cells: [false, true] },
        { label: "Drill-down", cells: [false, { value: "Up to 2 levels", note: "Work, day" }] },
        { label: "Day-and-time grid", cells: [false, true] },
        { label: "Downloads", cells: [false, { value: "Spreadsheet and PDF" }] },
      ] },
    ],
    footnotes: [
      "Reports count times, not people, and never name anyone. They are indicative figures, not audited accounts.",
      "Reports look back up to 12 months. Day-by-day opens are counted from 25 December 2026.",
    ],
  };
}
