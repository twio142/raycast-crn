// Date formatting and subtitle helpers. Pure functions: every one takes `now` where it matters,
// so tests can pin it.

export const GLYPH = {
  date: "􀉉",
  location: "􀎫",
  link: "􀉣",
  video: "􀍉",
  list: "􀋲",
  tag: "􀋡",
  overdue: "􀇾",
  completed: "􀃲",
  image: "🖼",
  flag: "\u{1002CA}", // flag.fill
} as const;

export const SEPARATOR = "  ∙  ";

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const DAY_MS = 24 * 3600 * 1000;

/** Apple-epoch seconds (2001-01-01 UTC) to a `Date`. */
export function fromAppleEpoch(seconds: number): Date {
  return new Date((seconds + 978307200) * 1000);
}

/**
 * All-day dates are stored at UTC midnight; this gives local midnight of the same calendar date,
 * so the day doesn't shift in time zones west of UTC.
 */
export function utcDateAsLocal(date: Date): Date {
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  const out = new Date(date);
  out.setDate(out.getDate() + days);
  return out;
}

/** Whole local calendar days from `now`'s day to `date`'s day (negative for the past). */
export function dayOffset(date: Date, now: Date): number {
  return Math.round(
    (startOfDay(date).getTime() - startOfDay(now).getTime()) / DAY_MS,
  );
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** `HH:mm` in local time. */
export function formatTime(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `Today`, `Tomorrow`, `Yesterday`, else `<Weekday> DD.MM.` */
export function relativeDay(date: Date, now: Date): string {
  switch (dayOffset(date, now)) {
    case 0:
      return "Today";
    case 1:
      return "Tomorrow";
    case -1:
      return "Yesterday";
  }
  return `${WEEKDAYS[date.getDay()]} ${pad(date.getDate())}.${pad(date.getMonth() + 1)}.`;
}

/**
 * An event's time range: `HH:mm – HH:mm, <day>` on one day, `HH:mm, <day> – HH:mm, <day>` across
 * days; all-day events show the day, or `<day> – <day>` when they span several.
 */
export function timeRange(
  start: Date,
  end: Date,
  allDay: boolean,
  now: Date,
): string {
  if (allDay) {
    // EventKit's all-day end is the last instant of the last day (or midnight after it).
    const last = new Date(Math.max(start.getTime(), end.getTime() - 1));
    return dayOffset(last, start) <= 0
      ? relativeDay(start, now)
      : `${relativeDay(start, now)} – ${relativeDay(last, now)}`;
  }
  if (dayOffset(end, start) === 0) {
    return `${formatTime(start)} – ${formatTime(end)}, ${relativeDay(start, now)}`;
  }
  return `${formatTime(start)}, ${relativeDay(start, now)} – ${formatTime(end)}, ${relativeDay(end, now)}`;
}

/** A reminder's due date: the day for all-day reminders, else `HH:mm, <day>`. */
export function dueText(due: Date, allDay: boolean, now: Date): string {
  return allDay
    ? relativeDay(due, now)
    : `${formatTime(due)}, ${relativeDay(due, now)}`;
}

/** A note's modification date: `HH:mm` today, `Yesterday`, else `DD.MM.YYYY`. */
export function noteDate(date: Date, now: Date): string {
  const offset = dayOffset(date, now);
  if (offset === 0) return formatTime(date);
  if (offset === -1) return "Yesterday";
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}

/** Joins the non-empty parts with ` ∙ `. */
export function joinSubtitle(parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(SEPARATOR);
}

/** Collapses a multi-line address to one line. */
export function oneLine(text: string): string {
  return text
    .split(/\s*\n+\s*/)
    .filter(Boolean)
    .join(", ");
}

/** Today header title: `<Weekday>, HH:mm`. */
export function headerTitle(now: Date): string {
  return `${WEEKDAYS[now.getDay()]}, ${formatTime(now)}`;
}

/** `HH:mm` in Beijing. */
export function beijingTime(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("hour")}:${get("minute")}`;
}

/**
 * The Chinese calendar date without the Gregorian year, e.g. `丙午年十月三十`. `dateStyle: "long"`
 * gives `2026丙午年十月三十` in both Node and JavaScriptCore.
 */
export function chineseDate(now: Date): string {
  return new Intl.DateTimeFormat("zh-CN-u-ca-chinese", { dateStyle: "long" })
    .format(now)
    .replace(/^\d+/, "");
}

/** Today header subtitle: `北京 HH:mm ∙ <Chinese date>`. */
export function headerSubtitle(now: Date): string {
  return joinSubtitle([`北京 ${beijingTime(now)}`, chineseDate(now)]);
}
