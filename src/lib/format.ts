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

// MARK: System date formats

/** The user's patterns and names, from `crn formats` (Unicode/ICU date patterns). */
export interface DateFormats {
  time: string;
  /** Weekday with day and month, no year. */
  weekdayDate: string;
  /** Numeric date with year. */
  date: string;
  /** The long date for the Today header. */
  fullDate: string;
  weekdays: string[];
  shortWeekdays: string[];
  months: string[];
  shortMonths: string[];
  am: string;
  pm: string;
}

export const DEFAULT_FORMATS: DateFormats = {
  time: "HH:mm",
  weekdayDate: "EEEE dd.MM.",
  date: "dd.MM.yyyy",
  fullDate: "EEEE dd.MM.yyyy",
  weekdays: WEEKDAYS,
  shortWeekdays: WEEKDAYS.map((d) => d.slice(0, 3)),
  months: [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ],
  shortMonths: [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ],
  am: "AM",
  pm: "PM",
};

let formats = DEFAULT_FORMATS;

/** Sets the patterns every formatter below uses; missing or malformed fields keep the default. */
export function setFormats(next: Partial<DateFormats> | undefined): void {
  const out = { ...DEFAULT_FORMATS };
  if (next) {
    for (const key of [
      "time",
      "weekdayDate",
      "date",
      "fullDate",
      "am",
      "pm",
    ] as const) {
      const v = next[key];
      if (typeof v === "string" && v) out[key] = v;
    }
    for (const key of ["weekdays", "shortWeekdays"] as const) {
      const v = next[key];
      if (Array.isArray(v) && v.length === 7) out[key] = v.map(String);
    }
    for (const key of ["months", "shortMonths"] as const) {
      const v = next[key];
      if (Array.isArray(v) && v.length === 12) out[key] = v.map(String);
    }
  }
  formats = out;
}

/** Calendar fields of a moment, so a pattern can be applied to any time zone. */
export interface DateFields {
  year: number;
  /** 0–11 */
  month: number;
  day: number;
  /** 0 = Sunday */
  weekday: number;
  hour: number;
  minute: number;
  second: number;
}

function localFields(date: Date): DateFields {
  return {
    year: date.getFullYear(),
    month: date.getMonth(),
    day: date.getDate(),
    weekday: date.getDay(),
    hour: date.getHours(),
    minute: date.getMinutes(),
    second: date.getSeconds(),
  };
}

function field(token: string, f: DateFields, names: DateFormats): string {
  const n = token.length;
  const num = (v: number) => (n >= 2 ? pad(v) : String(v));
  const hour12 = f.hour % 12 === 0 ? 12 : f.hour % 12;
  switch (token[0]) {
    case "y":
    case "u":
      return n === 2 ? pad(f.year % 100) : String(f.year);
    case "M":
    case "L":
      if (n >= 4) return names.months[f.month];
      if (n === 3) return names.shortMonths[f.month];
      return num(f.month + 1);
    case "d":
      return num(f.day);
    case "E":
    case "c":
    case "e":
      if (n >= 4) return names.weekdays[f.weekday];
      if (token[0] !== "E" && n <= 2) return String(f.weekday || 7);
      return names.shortWeekdays[f.weekday];
    case "H":
      return num(f.hour);
    case "k":
      return num(f.hour || 24);
    case "h":
      return num(hour12);
    case "K":
      return num(f.hour % 12);
    case "m":
      return num(f.minute);
    case "s":
      return num(f.second);
    case "a":
    case "b":
    case "B":
      return f.hour < 12 ? names.am : names.pm;
    default:
      // Eras, time zones and the rest aren't shown.
      return "";
  }
}

/** Formats calendar fields with a Unicode date pattern (`EEEE, d. MMMM y`, `h:mm a`, …). */
export function formatPattern(
  fields: DateFields,
  pattern: string,
  names: DateFormats = formats,
): string {
  let out = "";
  for (let i = 0; i < pattern.length;) {
    const ch = pattern[i];
    if (ch === "'") {
      if (pattern[i + 1] === "'") {
        out += "'";
        i += 2;
        continue;
      }
      // A quoted literal; `''` inside it is a quote.
      i++;
      while (i < pattern.length) {
        if (pattern[i] === "'") {
          if (pattern[i + 1] !== "'") break;
          out += "'";
          i += 2;
        } else out += pattern[i++];
      }
      i++;
      continue;
    }
    if (/[A-Za-z]/.test(ch)) {
      let j = i;
      while (pattern[j] === ch) j++;
      out += field(pattern.slice(i, j), fields, names);
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

export function formatDate(date: Date, pattern: string): string {
  return formatPattern(localFields(date), pattern);
}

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

/** The time in the system's short time format. */
export function formatTime(date: Date): string {
  return formatDate(date, formats.time);
}

/** `Today`, `Tomorrow`, `Yesterday`, else the weekday with day and month in the system format. */
export function relativeDay(date: Date, now: Date): string {
  switch (dayOffset(date, now)) {
    case 0:
      return "Today";
    case 1:
      return "Tomorrow";
    case -1:
      return "Yesterday";
  }
  return formatDate(date, formats.weekdayDate);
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

/** A note's modification date: the time today, `Yesterday`, else the numeric date. */
export function noteDate(date: Date, now: Date): string {
  const offset = dayOffset(date, now);
  if (offset === 0) return formatTime(date);
  if (offset === -1) return "Yesterday";
  return formatDate(date, formats.date);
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

/** The time in an IANA time zone, in the system's time format; undefined when the zone is unknown. */
export function timeIn(timeZone: string, now: Date): string | undefined {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const get = (type: string) =>
      Number(parts.find((p) => p.type === type)?.value ?? 0);
    return formatPattern(
      { ...localFields(now), hour: get("hour"), minute: get("minute") },
      formats.time,
    );
  } catch {
    return undefined;
  }
}

/** A time zone's city: `Asia/Shanghai` → `Shanghai`, `America/New_York` → `New York`. */
export function zoneCity(timeZone: string): string {
  return (timeZone.split("/").pop() ?? timeZone).replace(/_/g, " ");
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

/** Today header title: the long date in the system format. */
export function headerTitle(now: Date): string {
  return formatDate(now, formats.fullDate);
}

/** Today header subtitle: the Chinese date when enabled, else empty. */
export function headerSubtitle(now: Date, showChineseDate = false): string {
  return showChineseDate ? chineseDate(now) : "";
}

/** `<City> <time>` in a second time zone; undefined when none is set or it's unknown. */
export function zoneTime(now: Date, timeZone = ""): string | undefined {
  const zone = timeZone.trim();
  const time = zone ? timeIn(zone, now) : undefined;
  return time && `${zoneCity(zone)} ${time}`;
}
