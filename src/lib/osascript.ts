// AppleScript via `/usr/bin/osascript`: the script goes on stdin, values arrive as `on run argv`
// arguments, so nothing is ever interpolated into the script.

import { firstLine, runProcess } from "./process.ts";

const OSASCRIPT = "/usr/bin/osascript";

/** Notes.app may have to launch first. */
const TIMEOUT = 30_000;

export class AppleScriptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppleScriptError";
  }
}

/** Runs `script` with `args` as `argv` and resolves with its stdout (trailing newline removed). */
export async function runAppleScript(
  script: string,
  args: string[] = [],
): Promise<string> {
  let result;
  try {
    result = await runProcess(OSASCRIPT, ["-", ...args], {
      input: script,
      timeout: TIMEOUT,
    });
  } catch (error) {
    throw new AppleScriptError(
      error instanceof Error ? error.message : String(error),
    );
  }
  if (result.code !== 0) {
    const line =
      firstLine(result.stderr) ||
      firstLine(result.stdout) ||
      `osascript exited with code ${result.code}`;
    // "execution error: <message> (-1743)" → "<message> (-1743)"
    throw new AppleScriptError(line.replace(/^.*?execution error:\s*/, ""));
  }
  return result.stdout.replace(/\n$/, "");
}

const BODY_SCRIPT = `on run argv
  tell application "Notes" to return body of note id (item 1 of argv)
end run
`;

const DELETE_SCRIPT = `on run argv
  tell application "Notes" to delete note id (item 1 of argv)
end run
`;

const CREATE_SCRIPT = `on run argv
  tell application "Notes"
    set newNote to make new note at folder (item 2 of argv) with properties {body:(item 1 of argv)}
    show newNote
  end tell
  return "OK"
end run
`;

/** The note's body as HTML. */
export function noteBodyHtml(id: string): Promise<string> {
  return runAppleScript(BODY_SCRIPT, [id]);
}

export async function deleteNote(id: string): Promise<void> {
  await runAppleScript(DELETE_SCRIPT, [id]);
}

export async function createNote(
  bodyHtml: string,
  folder: string,
): Promise<void> {
  await runAppleScript(CREATE_SCRIPT, [bodyHtml, folder]);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Each line as an HTML-escaped `<div>`; empty lines as `<div><br></div>`, as Notes writes them. */
export function textToNoteHtml(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) =>
      line ? `<div>${escapeHtml(line)}</div>` : "<div><br></div>",
    )
    .join("");
}
