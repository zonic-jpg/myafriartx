// "Save for later, decide at the right time": the small shared kit behind it.
// Pure helpers only (reminder times, a calendar file, a calendar link), so every ZonicMe app uses the same ones.

export type LaterChoice = { key: string; label: string; at: Date };

function at(base: Date, addDays: number, hour: number) {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + addDays, hour, 0, 0, 0);
  return d;
}

/** The times offered when someone asks to be reminded. Always in the future, always in their own time zone. */
export function reminderChoices(now: Date = new Date()): LaterChoice[] {
  const out: LaterChoice[] = [];
  if (now.getHours() < 18) out.push({ key: "evening", label: "This evening, 7 pm", at: at(now, 0, 19) });
  out.push({ key: "tomorrow", label: "Tomorrow, 10 am", at: at(now, 1, 10) });
  const toSat = (6 - now.getDay() + 7) % 7 || 7;
  if (toSat > 1) out.push({ key: "saturday", label: "Saturday, 10 am", at: at(now, toSat, 10) });
  out.push({ key: "week", label: "In a week", at: at(now, 7, 10) });
  return out;
}

export function whenLabel(d: Date | string | null | undefined): string {
  if (!d) return "";
  const x = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(x.getTime())) return "";
  return x.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
const esc = (s: string) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

export type LaterEvent = { title: string; details?: string; url?: string; at: Date; minutes?: number; uid?: string };

/** A calendar file (.ics) for the reminder, with an alert at the chosen time. */
export function icsText(e: LaterEvent): string {
  const end = new Date(e.at.getTime() + (e.minutes ?? 15) * 60_000);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ZonicMe//Save for later//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${esc(e.uid ?? `${e.at.getTime()}-${Math.random().toString(36).slice(2)}@zonicme`)}`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(e.at)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(e.title)}`,
    `DESCRIPTION:${esc([e.details, e.url].filter(Boolean).join("\n"))}`,
    ...(e.url ? [`URL:${e.url}`] : []),
    "BEGIN:VALARM",
    "TRIGGER:PT0M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(e.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}

export function icsHref(e: LaterEvent): string {
  return "data:text/calendar;charset=utf-8," + encodeURIComponent(icsText(e));
}

export function googleCalendarUrl(e: LaterEvent): string {
  const end = new Date(e.at.getTime() + (e.minutes ?? 15) * 60_000);
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: `${stamp(e.at)}/${stamp(end)}`,
    details: [e.details, e.url].filter(Boolean).join("\n"),
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

export function safeHttps(url: string | null | undefined): string | null {
  const u = String(url ?? "").trim();
  return /^https:\/\/[^\s]+$/i.test(u) ? u : null;
}
