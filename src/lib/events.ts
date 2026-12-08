// Calendar events: parsing `crn events` output, the fetch windows, search and grouping, and
// conference URL detection. Pure; the helper call itself lives in `helper.ts`.

import { addDays } from "./format.ts";

/** One occurrence as printed by `crn events`. */
export interface RawOccurrence {
  id: string;
  start: string;
  end: string;
  allDay: boolean;
  title: string;
  location: string;
  url: string;
  notes: string;
  calendar: string;
  color: string;
  birthday: boolean;
}

export interface Occurrence extends Omit<RawOccurrence, "start" | "end"> {
  start: Date;
  end: Date;
}

export function parseOccurrences(raw: RawOccurrence[]): Occurrence[] {
  return raw.map((o) => ({
    ...o,
    start: new Date(o.start),
    end: new Date(o.end),
  }));
}

/** The default view: from now to 7 days ahead. */
export function upcomingWindow(now: Date, days = 7): { from: Date; to: Date } {
  return { from: now, to: addDays(now, days) };
}

/** The search window: 2 years back to 2 years ahead. */
export function searchWindow(now: Date): { from: Date; to: Date } {
  const from = new Date(now);
  from.setFullYear(from.getFullYear() - 2);
  const to = new Date(now);
  to.setFullYear(to.getFullYear() + 2);
  return { from, to };
}

export function sortByStart(occurrences: Occurrence[]): Occurrence[] {
  return [...occurrences].sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Splits a leading `/name` off the query: `{ calendar: "name", text: "rest" }`. */
export function parseEventQuery(query: string): {
  calendar?: string;
  text: string;
} {
  const trimmed = query.trim();
  const match = /^\/(\S*)\s*(.*)$/.exec(trimmed);
  if (match) return { calendar: match[1], text: match[2].trim() };
  return { text: trimmed };
}

/**
 * Title substring search (case-insensitive), optionally limited to calendars whose title starts
 * with the `/name` prefix. One row per event id, showing its next occurrence (ongoing counts as
 * next), else its last past one. Upcoming rows first by start, then past rows newest first.
 */
export function searchEvents(
  occurrences: Occurrence[],
  query: string,
  now: Date,
): Occurrence[] {
  const { calendar, text } = parseEventQuery(query);
  const needle = text.toLowerCase();
  const prefix = calendar?.toLowerCase();
  const t = now.getTime();

  const best = new Map<string, Occurrence>();
  for (const o of occurrences) {
    if (needle && !o.title.toLowerCase().includes(needle)) continue;
    if (prefix && !o.calendar.toLowerCase().startsWith(prefix)) continue;
    const current = best.get(o.id);
    if (!current || isBetter(o, current, t)) best.set(o.id, o);
  }

  const rows = [...best.values()];
  const upcoming = rows
    .filter((o) => o.end.getTime() >= t)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const past = rows
    .filter((o) => o.end.getTime() < t)
    .sort((a, b) => b.start.getTime() - a.start.getTime());
  return [...upcoming, ...past];
}

function isBetter(
  candidate: Occurrence,
  current: Occurrence,
  now: number,
): boolean {
  const candidateUpcoming = candidate.end.getTime() >= now;
  const currentUpcoming = current.end.getTime() >= now;
  if (candidateUpcoming !== currentUpcoming) return candidateUpcoming;
  return candidateUpcoming
    ? candidate.start < current.start
    : candidate.start > current.start;
}

const CONFERENCE_HOSTS = [
  /(^|\.)zoom\.us$/,
  /(^|\.)zoom\.com$/,
  /(^|\.)teams\.microsoft\.com$/,
  /(^|\.)teams\.live\.com$/,
  /^meet\.google\.com$/,
  /(^|\.)webex\.com$/,
];

/**
 * The first `https://` URL in `url`, `location` or `notes` (in that order) whose host is Zoom,
 * Teams, Meet or Webex.
 */
export function conferenceUrl(
  event: Pick<Occurrence, "url" | "location" | "notes">,
): string | undefined {
  for (const field of [event.url, event.location, event.notes]) {
    if (!field) continue;
    for (const match of field.matchAll(/https:\/\/[^\s<>"'()[\]]+/g)) {
      const candidate = match[0].replace(/[.,;:!?]+$/, "");
      const host = /^https:\/\/(?:[^@/?#]*@)?([^/?#:]+)/
        .exec(candidate)?.[1]
        ?.toLowerCase();
      if (host && CONFERENCE_HOSTS.some((re) => re.test(host)))
        return candidate;
    }
  }
  return undefined;
}
