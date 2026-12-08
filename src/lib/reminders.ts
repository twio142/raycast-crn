// Reminders: the SQLite query, the Alfred query syntax, filtering and row text.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  GLYPH,
  addDays,
  dueText,
  fromAppleEpoch,
  joinSubtitle,
  oneLine,
  startOfDay,
  utcDateAsLocal,
} from "./format.ts";
import { SqliteError, isPermissionMessage, query } from "./sqlite.ts";

function home(): string {
  return process.env.HOME || os.homedir();
}

const STORES =
  "Library/Group Containers/group.com.apple.reminders/Container_v1/Stores";
const FILES = "Library/Reminders/Container_v1/Files";

/** The largest `*.sqlite` in the Reminders store folder. */
export function remindersDatabase(): string {
  const dir = path.join(home(), STORES);
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".sqlite"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SqliteError(
      message,
      isPermissionMessage(message) || /EPERM|EACCES/.test(message),
    );
  }
  const sized = files
    .map((f) => ({
      file: path.join(dir, f),
      size: fs.statSync(path.join(dir, f)).size,
    }))
    .sort((a, b) => b.size - a.size);
  if (!sized[0]) throw new SqliteError("No Reminders database found", false);
  return sized[0].file;
}

// One row per reminder × tag × attachment; rows are merged by id in `mergeRows`.
export const REMINDERS_SQL = `
SELECT A.ZCKIDENTIFIER AS id,
  A.ZTITLE AS title,
  A.ZNOTES AS notes,
  A.ZCOMPLETED AS completed,
  A.ZCOMPLETIONDATE AS completionDate,
  A.ZDUEDATE AS due,
  A.ZALLDAY AS allDay,
  IFNULL(A.ZPRIORITY, 0) AS priority,
  A.ZFLAGGED AS flagged,
  A.ZCREATIONDATE AS created,
  C.ZNAME AS list,
  H.ZNAME AS parentList,
  B.ZTITLE AS parent,
  B.ZCOMPLETED AS parentCompleted,
  I.ZNAME1 AS tag,
  D.ZURL AS url,
  'Account-' || E.ZCKIDENTIFIER || '/Attachment-' || D.ZCKIDENTIFIER || '/' || D.ZFILENAME AS image,
  G.ZADDRESS AS address
FROM ZREMCDREMINDER A
  LEFT OUTER JOIN ZREMCDREMINDER B ON A.ZPARENTREMINDER = B.Z_PK
  LEFT OUTER JOIN ZREMCDBASELIST C ON C.Z_PK = A.ZLIST
  LEFT OUTER JOIN ZREMCDOBJECT D ON (D.ZREMINDER1 = A.Z_PK OR D.ZREMINDER2 = A.Z_PK) AND D.ZUTI NOT NULL
  LEFT OUTER JOIN ZREMCDOBJECT E ON D.ZACCOUNT = E.Z_PK
  LEFT OUTER JOIN ZREMCDOBJECT F ON F.ZREMINDER = A.Z_PK
  LEFT OUTER JOIN ZREMCDOBJECT G ON G.Z_PK = F.ZTRIGGER
  LEFT OUTER JOIN ZREMCDBASELIST H ON H.Z_PK = C.ZPARENTLIST
  LEFT OUTER JOIN ZREMCDOBJECT I ON I.ZREMINDER3 = A.Z_PK
WHERE A.ZMARKEDFORDELETION = 0 AND A.ZCKIDENTIFIER IS NOT NULL AND A.ZTITLE IS NOT NULL
`;

export interface ReminderRow {
  id: string;
  title: string;
  notes: string | null;
  completed: number | null;
  completionDate: number | null;
  due: number | null;
  allDay: number | null;
  priority: number;
  flagged: number | null;
  created: number | null;
  list: string | null;
  parentList: string | null;
  parent: string | null;
  parentCompleted: number | null;
  tag: string | null;
  url: string | null;
  image: string | null;
  address: string | null;
}

export interface Reminder {
  id: string;
  title: string;
  notes?: string;
  completed: boolean;
  completionDate?: Date;
  due?: Date;
  allDay: boolean;
  /** EventKit priority: 0 none, 1 high, 5 medium, 9 low. */
  priority: number;
  flagged: boolean;
  created: number;
  list: string;
  parentList?: string;
  parent?: string;
  parentCompleted: boolean;
  tags: string[];
  url?: string;
  /** Absolute path of an image attachment. */
  image?: string;
  address?: string;
}

/** Merges the joined rows into one reminder per id (tags collected, first URL/image/address kept). */
export function mergeRows(rows: ReminderRow[], homeDir = home()): Reminder[] {
  const byId = new Map<string, Reminder>();
  for (const row of rows) {
    let r = byId.get(row.id);
    if (!r) {
      const allDay = row.allDay === 1;
      const rawDue = row.due == null ? undefined : fromAppleEpoch(row.due);
      r = {
        id: row.id,
        title: row.title,
        notes: row.notes || undefined,
        completed: row.completed === 1,
        completionDate:
          row.completionDate == null
            ? undefined
            : fromAppleEpoch(row.completionDate),
        due: rawDue && allDay ? utcDateAsLocal(rawDue) : rawDue,
        allDay,
        priority: row.priority ?? 0,
        flagged: row.flagged === 1,
        created: row.created ?? 0,
        list: row.list ?? "",
        parentList: row.parentList || undefined,
        parent: row.parent || undefined,
        parentCompleted: row.parentCompleted === 1,
        tags: [],
      };
      byId.set(row.id, r);
    }
    if (row.tag && !r.tags.includes(row.tag)) r.tags.push(row.tag);
    if (row.url && !r.url) r.url = row.url;
    if (row.image && !r.image) r.image = path.join(homeDir, FILES, row.image);
    if (row.address && !r.address) r.address = row.address;
  }
  return [...byId.values()];
}

export async function loadReminders(): Promise<Reminder[]> {
  const rows = await query<ReminderRow>(remindersDatabase(), REMINDERS_SQL);
  return mergeRows(rows);
}

/** Overdue: open, and due before now (all-day: before today). */
export function isOverdue(r: Reminder, now: Date): boolean {
  if (r.completed || !r.due) return false;
  return r.allDay ? r.due < startOfDay(now) : r.due <= now;
}

export interface ReminderQuery {
  /** EventKit priority value, from `!` (9, low), `!!` (5) or `!!!` (1, high). */
  priority?: number;
  lists: string[];
  tags: string[];
  text: string;
}

const PRIORITY_TOKENS: Record<string, number> = { "!": 9, "!!": 5, "!!!": 1 };

/**
 * `!`/`!!`/`!!!` priority, `/list` (list or parent list prefix), `#tag` (tag prefix; `#` alone:
 * any tag), the rest a substring of the title or parent title. Tokens combine with AND. Completed
 * and overdue come from the status dropdown instead of Alfred's `.d` / `.o`.
 */
export function parseReminderQuery(input: string): ReminderQuery {
  const q: ReminderQuery = { lists: [], tags: [], text: "" };
  const rest: string[] = [];
  for (const token of input.trim().split(/\s+/).filter(Boolean)) {
    if (token in PRIORITY_TOKENS) q.priority = PRIORITY_TOKENS[token];
    else if (/^\/\S+$/.test(token)) q.lists.push(token.slice(1));
    else if (/^#\S*$/.test(token)) q.tags.push(token.slice(1));
    else rest.push(token);
  }
  q.text = rest.join(" ");
  return q;
}

export function matchesQuery(r: Reminder, q: ReminderQuery): boolean {
  if (q.priority !== undefined && r.priority !== q.priority) return false;
  for (const list of q.lists) {
    const prefix = list.toLowerCase();
    if (
      !r.list.toLowerCase().startsWith(prefix) &&
      !(r.parentList ?? "").toLowerCase().startsWith(prefix)
    )
      return false;
  }
  for (const tag of q.tags) {
    const prefix = tag.toLowerCase();
    if (!r.tags.some((t) => t.toLowerCase().startsWith(prefix))) return false;
  }
  if (q.text) {
    const needle = q.text.toLowerCase();
    if (
      !r.title.toLowerCase().includes(needle) &&
      !(r.parent ?? "").toLowerCase().includes(needle)
    )
      return false;
  }
  return true;
}

const NO_DUE = Number.MAX_SAFE_INTEGER;

function dueKey(r: Reminder): number {
  return r.due ? r.due.getTime() : NO_DUE;
}

/** The status dropdown: Upcoming is the empty-search default view; searching it covers Incomplete. */
export type ReminderStatus =
  "upcoming" | "incomplete" | "overdue" | "completed";

function hasStatus(r: Reminder, status: ReminderStatus, now: Date): boolean {
  switch (status) {
    case "completed":
      return r.completed;
    case "overdue":
      return isOpen(r) && isOverdue(r, now);
    default:
      return isOpen(r);
  }
}

/**
 * Reminders with `status` matching the query. Completed: newest completion first. Otherwise by due
 * date (undated last), then by creation.
 */
export function searchReminders(
  reminders: Reminder[],
  input: string,
  now: Date,
  status: ReminderStatus = "incomplete",
): Reminder[] {
  const q = parseReminderQuery(input);
  return reminders
    .filter((r) => hasStatus(r, status, now) && matchesQuery(r, q))
    .sort((a, b) =>
      status === "completed"
        ? (b.completionDate?.getTime() ?? 0) -
            (a.completionDate?.getTime() ?? 0) || b.created - a.created
        : dueKey(a) - dueKey(b) || a.created - b.created,
    );
}

function isOpen(r: Reminder): boolean {
  return !r.completed && !r.parentCompleted;
}

/** Open reminders with a due date up to `days` ahead (overdue included), by due date. */
export function dueWithin(
  reminders: Reminder[],
  days: number,
  now: Date,
): Reminder[] {
  const limit = addDays(now, days).getTime();
  return reminders
    .filter((r) => isOpen(r) && r.due && r.due.getTime() <= limit)
    .sort((a, b) => dueKey(a) - dueKey(b) || a.created - b.created);
}

/**
 * The empty-search view: up to 10 open reminders due within 2 days (overdue included), then the
 * undated open reminders from the default list.
 */
export function defaultReminders(
  reminders: Reminder[],
  defaultList: string,
  now: Date,
): Reminder[] {
  const dated = dueWithin(reminders, 2, now).slice(0, 10);
  const undated = reminders
    .filter((r) => isOpen(r) && !r.due && defaultList && r.list === defaultList)
    .sort((a, b) => a.created - b.created);
  return [...dated, ...undated];
}

const PRIORITY_MARKS: Record<number, string> = { 9: "!", 5: "‼", 1: "‼!" };

/** Title with priority marks, 🚩, `parent > title`, and the overdue or completed glyph. */
export function reminderTitle(r: Reminder, now: Date): string {
  const parts: string[] = [];
  if (PRIORITY_MARKS[r.priority]) parts.push(PRIORITY_MARKS[r.priority]);
  if (r.flagged) parts.push(GLYPH.flag);
  if (r.parent) parts.push(r.parent, ">");
  parts.push(r.title);
  if (isOverdue(r, now)) parts.push(GLYPH.overdue);
  if (r.completed) parts.push(GLYPH.completed);
  return parts.join(" ");
}

/** `􀋲 list ∙ 􀋡 tags ∙ 􀉉 due ∙ 􀎫 location ∙ 􀉣 ∙ 🖼` */
export function reminderSubtitle(r: Reminder, now: Date): string {
  return joinSubtitle([
    `${GLYPH.list} ${r.list}`,
    r.tags.length > 0 && `${GLYPH.tag} ${r.tags.join(", ")}`,
    r.due && `${GLYPH.date} ${dueText(r.due, r.allDay, now)}`,
    r.address && `${GLYPH.location} ${oneLine(r.address)}`,
    r.url && GLYPH.link,
    r.image && GLYPH.image,
  ]);
}
