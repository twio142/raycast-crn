// Runs the bundled Swift helper `assets/crn` (one process per call, JSON on stdout).

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { environment } from "@raycast/api";
import type { Occurrence, RawOccurrence } from "./events.ts";
import { parseOccurrences } from "./events.ts";
import type { DateFormats } from "./format.ts";
import { firstLine, runProcess } from "./process.ts";

/** Error codes printed by `crn`, plus `missing` when the binary isn't there. */
export type HelperErrorCode =
  | "calendars-denied"
  | "reminders-denied"
  | "not-found"
  | "usage"
  | "failed"
  | "missing";

export class HelperError extends Error {
  readonly code: HelperErrorCode;

  constructor(code: HelperErrorCode, message: string) {
    super(message);
    this.name = "HelperError";
    this.code = code;
  }
}

/** An event calendar or a reminder list, from `crn calendars` / `crn lists`. */
export interface CalendarInfo {
  id: string;
  title: string;
  color: string;
}

/** A first run waits on the permission prompt. */
const TIMEOUT = 60_000;

let checked = false;

/** The helper's path, with its executable bit restored if a host dropped it. */
function helperPath(): string {
  const bin = path.join(environment.assetsPath, "crn");
  if (checked) return bin;
  if (!fs.existsSync(bin)) {
    throw new HelperError(
      "missing",
      "The crn helper is missing; rebuild the extension with npm run build",
    );
  }
  try {
    fs.accessSync(bin, fs.constants.X_OK);
  } catch {
    fs.chmodSync(bin, 0o755);
  }
  checked = true;
  return bin;
}

function parseError(
  stdout: string,
  stderr: string,
  code: number | null,
): HelperError {
  try {
    const parsed = JSON.parse(stdout.trim()) as {
      error?: string;
      message?: string;
    };
    if (parsed.error) {
      return new HelperError(
        parsed.error as HelperErrorCode,
        parsed.message || parsed.error,
      );
    }
  } catch {
    // not JSON
  }
  return new HelperError(
    "failed",
    firstLine(stderr) || firstLine(stdout) || `crn exited with code ${code}`,
  );
}

async function run<T>(args: string[]): Promise<T> {
  const bin = helperPath();
  let result;
  try {
    result = await runProcess(bin, args, { timeout: TIMEOUT });
  } catch (error) {
    throw new HelperError(
      "failed",
      error instanceof Error ? error.message : String(error),
    );
  }
  if (result.code !== 0)
    throw parseError(result.stdout, result.stderr, result.code);
  try {
    return JSON.parse(result.stdout) as T;
  } catch {
    throw new HelperError("failed", "Could not parse the helper's output");
  }
}

export async function fetchEvents(from: Date, to: Date): Promise<Occurrence[]> {
  const raw = await run<RawOccurrence[]>([
    "events",
    from.toISOString(),
    to.toISOString(),
  ]);
  return parseOccurrences(raw);
}

export type ReminderList = CalendarInfo;

export function fetchFormats(): Promise<Partial<DateFormats>> {
  return run<Partial<DateFormats>>(["formats"]);
}

export function fetchCalendars(): Promise<CalendarInfo[]> {
  return run<CalendarInfo[]>(["calendars"]);
}

export function fetchLists(): Promise<ReminderList[]> {
  return run<ReminderList[]>(["lists"]);
}

export async function completeReminder(id: string): Promise<void> {
  await run(["complete", id]);
}

export async function deleteReminder(id: string): Promise<void> {
  await run(["delete", id]);
}

/**
 * Starts `crn share <kind> <text>` and returns without waiting: the helper shows Apple's share
 * window and exits on its own when it closes.
 */
export function shareText(kind: "notes" | "reminders", text: string): void {
  const child = spawn(helperPath(), ["share", kind, text], {
    detached: true,
    stdio: "ignore",
  });
  child.on("error", () => {
    // Nobody is listening any more; the window simply doesn't appear.
  });
  child.unref?.();
}
