// Notes: the SQLite queries, body text extraction for search, and Markdown post-processing of
// the HTML body that Notes.app returns.

import { Buffer } from "node:buffer";
import os from "node:os";
import path from "node:path";
import { gunzipSync, inflateRawSync } from "node:zlib";
import { fromAppleEpoch } from "./format.ts";
import { query } from "./sqlite.ts";

export function notesDatabase(): string {
  return path.join(
    process.env.HOME || os.homedir(),
    "Library/Group Containers/group.com.apple.notes/NoteStore.sqlite",
  );
}

const NOTES_SELECT = `
SELECT 'x-coredata://' || zmd.z_uuid || '/ICNote/p' || note.z_pk AS id,
       note.z_pk AS pk, note.zidentifier AS uuid, note.ztitle1 AS title,
       note.zsnippet AS snippet, folder.ztitle2 AS folder,
       note.zmodificationdate1 AS modified, note.zispasswordprotected = 1 AS locked`;

const NOTES_FROM = `
FROM ziccloudsyncingobject AS note
JOIN ziccloudsyncingobject AS folder ON note.zfolder = folder.z_pk
LEFT JOIN z_metadata AS zmd ON 1 = 1`;

const NOTES_WHERE = `
WHERE note.ztitle1 IS NOT NULL AND note.zmodificationdate1 IS NOT NULL
  AND note.zmarkedfordeletion != 1 AND folder.zmarkedfordeletion != 1`;

export const NOTES_SQL = `${NOTES_SELECT}${NOTES_FROM}${NOTES_WHERE}`;

/** The same, plus the compressed body as hex (for body search). */
export const NOTES_WITH_DATA_SQL = `${NOTES_SELECT}, hex(data.zdata) AS data${NOTES_FROM}
LEFT JOIN zicnotedata AS data ON note.znotedata = data.z_pk${NOTES_WHERE}`;

export const FOLDERS_SQL = `
SELECT DISTINCT folder.ztitle2 AS title
FROM ziccloudsyncingobject AS folder
WHERE folder.ztitle2 IS NOT NULL AND folder.zmarkedfordeletion != 1
ORDER BY folder.ztitle2`;

const RECENTLY_DELETED = "Recently Deleted";

interface NoteRow {
  id: string;
  pk: number;
  uuid: string;
  title: string;
  snippet: string | null;
  folder: string;
  modified: number;
  locked: number;
  data?: string | null;
}

export interface Note {
  /** `x-coredata://…/ICNote/p<pk>`, the id AppleScript takes. */
  id: string;
  /** `ZIDENTIFIER`, for `applenotes://showNote?identifier=`. */
  uuid: string;
  title: string;
  snippet: string;
  folder: string;
  modified: Date;
  locked: boolean;
  /** Plain body text, only when body search is on. */
  body?: string;
}

export type NoteSort = "modified" | "title";

export async function loadNotes(
  withBodies: boolean,
  sort: NoteSort,
): Promise<Note[]> {
  const rows = await query<NoteRow>(
    notesDatabase(),
    withBodies ? NOTES_WITH_DATA_SQL : NOTES_SQL,
  );
  const notes = rows
    .filter((row) => row.folder !== RECENTLY_DELETED)
    .map((row): Note => ({
      id: row.id,
      uuid: row.uuid,
      title: row.title,
      snippet: row.snippet ?? "",
      folder: row.folder,
      modified: fromAppleEpoch(row.modified),
      locked: row.locked === 1,
      body:
        withBodies && row.data && row.locked !== 1
          ? safeBodyText(Buffer.from(row.data, "hex"))
          : undefined,
    }));
  return sortNotes(notes, sort);
}

export function sortNotes(notes: Note[], sort: NoteSort): Note[] {
  return [...notes].sort((a, b) =>
    sort === "title"
      ? a.title.localeCompare(b.title)
      : b.modified.getTime() - a.modified.getTime(),
  );
}

export async function loadFolders(): Promise<string[]> {
  const rows = await query<{ title: string }>(notesDatabase(), FOLDERS_SQL);
  return rows.map((r) => r.title).filter((t) => t !== RECENTLY_DELETED);
}

/** Case-insensitive substring on title, folder and snippet (and body when loaded), within `folder` when given. */
export function searchNotes(
  notes: Note[],
  input: string,
  folder?: string,
): Note[] {
  const needle = input.trim().toLowerCase();
  return notes.filter((note) => {
    if (folder && note.folder !== folder) return false;
    if (!needle) return true;
    return [note.title, note.folder, note.snippet, note.body ?? ""].some(
      (field) => field.toLowerCase().includes(needle),
    );
  });
}

// MARK: Body text from ZICNOTEDATA.ZDATA

function decompress(data: Buffer): Buffer {
  try {
    return inflateRawSync(data);
  } catch {
    return gunzipSync(data);
  }
}

function readVarint(
  buf: Buffer,
  offset: number,
): { value: number; next: number } | undefined {
  let value = 0;
  let shift = 0;
  for (let i = offset; i < buf.length && shift < 35; i++) {
    const byte = buf[i];
    value += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) return { value, next: i + 1 };
    shift += 7;
  }
  return undefined;
}

const MAGIC = Buffer.from([0x08, 0x00, 0x10, 0x00, 0x1a]);

/**
 * The note's plain text from its compressed protobuf (`NoteStoreProto` → document → note →
 * field 2, `note_text`). Finds the `08 00 10 00 1A` marker as Alfred's `notes.js` does, then reads
 * the note message's length and the text field's length instead of cutting at magic bytes.
 * Attachment placeholders (U+FFFC) are removed.
 */
export function extractBodyText(compressed: Buffer): string {
  const buf = decompress(compressed);
  const marker = buf.indexOf(MAGIC);
  if (marker < 0) throw new Error("Unknown note format");
  let text: string | undefined;
  const noteLength = readVarint(buf, marker + MAGIC.length);
  if (noteLength && buf[noteLength.next] === 0x12) {
    const textLength = readVarint(buf, noteLength.next + 1);
    if (textLength && textLength.next + textLength.value <= buf.length) {
      text = buf
        .subarray(textLength.next, textLength.next + textLength.value)
        .toString("utf8");
    }
  }
  if (text === undefined) {
    // Fallback (as in notes.js): everything after the next 0x12, up to `1A 10`.
    const start = buf.indexOf(0x12, marker + MAGIC.length);
    if (start < 0) throw new Error("Unknown note format");
    const end = buf.indexOf(Buffer.from([0x1a, 0x10]), start);
    text = buf.subarray(start + 1, end < 0 ? undefined : end).toString("utf8");
  }
  return text.replace(/￼/g, "").trim();
}

function safeBodyText(compressed: Buffer): string | undefined {
  try {
    return extractBodyText(compressed);
  } catch {
    return undefined;
  }
}

// MARK: Markdown post-processing for Tinycast

const FENCED_BLOCK = /(^```[^\n]*\n[\s\S]*?^```[ \t]*$)/m;
const LIST_ITEM = /^\s+((?:[-*+]|\d+[.)])\s)/;
const CHECKBOX = /^\s*[-*+]\s+\[([ xX])\]\s?/;
const HEADING = /^(#{1,6})\s+(.*)$/;
// Images, Markdown links, and `<https://…>` autolinks.
const INLINE_MEDIA =
  /!\[[^\]]*\]\([^)]*\)|\[[^\]]*\]\([^)]*\)|<https?:\/\/[^>\s]+>/g;

function processLine(line: string): string[] {
  let out = line.replace(/\s+$/, "");
  if (!out) return [""];

  const box = CHECKBOX.exec(out);
  if (box) {
    // Each checklist item becomes its own paragraph.
    return [
      "",
      `${box[1] === " " ? "☐" : "☑"} ${out.slice(box[0].length)}`,
      "",
    ];
  }

  out = out.replace(LIST_ITEM, "$1");

  const heading = HEADING.exec(out);
  if (heading) {
    const media = heading[2].match(INLINE_MEDIA);
    if (media) {
      const rest = heading[2]
        .replace(INLINE_MEDIA, "")
        .replace(/\s+/g, " ")
        .trim();
      const lines = rest ? [`${heading[1]} ${rest}`] : [];
      for (const m of media) lines.push("", m);
      return ["", ...lines, ""];
    }
  }
  return [out];
}

function processProse(md: string): string {
  // A `<br>` from node-html-markdown is a trailing two-space hard break; Tinycast ignores those,
  // so each one becomes a paragraph break (except before a list item, which starts its own line).
  const text = md.replace(
    /[ \t]{2,}\n(?![ \t]*(?:[-*+]|\d+[.)])[ \t])/g,
    "\n\n",
  );
  return text.split("\n").flatMap(processLine).join("\n");
}

/**
 * Adapts node-html-markdown output to Tinycast's Markdown (outside fenced code blocks): hard breaks
 * become paragraph breaks, whitespace-only lines are dropped and blank runs collapsed, an image or
 * link inside a heading moves onto its own line, nested lists are flattened, and task-list items
 * become ☐ / ☑ lines. Tables pass through.
 */
export function postProcessMarkdown(md: string): string {
  return md
    .replace(/\r\n?/g, "\n")
    .split(FENCED_BLOCK)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : processProse(part)
            .replace(/\n{3,}/g, "\n\n")
            .trim(),
    )
    .filter(Boolean)
    .join("\n\n");
}
