# Raycast Calendar, Reminders & Notes: Specification

A Raycast extension for searching calendar events, reminders and notes, ported from the Alfred workflow in `../alfred-calendar-reminders-notes`. The primary host is **Tinycast**, so every feature must work there; Raycast compatibility comes from staying within the shared API surface.

Evidence behind these decisions is in [RESEARCH.md](RESEARCH.md).

## Goals

- Search calendar events: the next 7 days by default, titles over −2 … +2 years when typing.
- A Today view: date header with the Chinese date, plus events and reminders for the next 3 days.
- Search reminders with the Alfred query syntax, complete and delete them.
- Search notes, read a note's body as formatted Markdown, create and delete notes.
- Add typed text to Notes or Reminders through Apple's share window.

## Non-goals

- **New Reminder** (`rmn`) with its token parser: deferred to a later version.
- Alfred's Universal Actions and File Actions; "Add to Notes" and "Add to Reminders" become commands that take typed text.
- Weather and the `com.twio142.tianqi` hand-offs (Alfred-only).
- Quick Look previews: `Action.ToggleQuickLook` does nothing in Tinycast (RESEARCH §5 Q5).
- Generated icons: ImageMagick weekday glyphs and the redrawn workflow icon are replaced by static icons.
- Sounds and `terminal-notifier`; toasts and HUDs replace them.
- Editing events, or editing reminders beyond complete and delete.
- Publishing to the Raycast Store.

## Platform rules

- Pure TypeScript + React with `@raycast/api` only; no `@raycast/utils`.
- Only APIs in Tinycast's supported list (AR §1).
- Every external tool is called by absolute path: `/usr/bin/sqlite3`, `/usr/bin/osascript`, `/usr/bin/open`, and the bundled helper via `environment.assetsPath`.
- Every dependency must bundle with `esbuild --platform=neutral`. Dependencies: `node-html-markdown`. No `dayjs`, no `lunar-lite`, no `better-sqlite3`, no `ical.js`.
- No state is expected to survive between runs except `LocalStorage` and files under `environment.supportPath`.

## Preferences

Per command:

- **Today**
  - **Second time zone** (`dropdown`: None, then every IANA zone from `Intl.supportedValuesOf("timeZone")`, default None): its time is shown in the Today header.
  - **Chinese date** (`checkbox`, default off): the Chinese (nongli) date in the Today header.
- **Search Reminders**
  - **Default reminder list** (`textfield`, default empty): undated reminders from this list appear in the default Reminders view.
- **Search Notes**
  - **Search note bodies** (`checkbox`, default off): Notes search also matches body text.
  - **Sort notes by** (`dropdown`: Modified / Title, default Modified).

## Permissions

- **Calendars and Reminders** (EventKit): prompted by macOS in Tinycast's name on the helper's first run; granted from then on (RESEARCH §5 Q2). On denial, a failure toast with an action opening `x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars` (or `Privacy_Reminders`).
- **Full Disk Access** for the Reminders and Notes Group Container DBs. Failure toast "Full Disk Access required" with an action opening `…?Privacy_AllFiles`, as in `../raycast-messages`.
- **Automation → Notes** for note bodies, create and delete; prompted on first use.

## Data sources

| Data | Read | Write |
| --- | --- | --- |
| Events | EventKit (helper) | none |
| Reminder lists | EventKit (helper) | none |
| Reminders | SQLite | EventKit (helper): complete, delete |
| Notes list and search | SQLite | none |
| Note body | AppleScript `body of note id` → `node-html-markdown` | AppleScript: create, delete |
| Add to Notes / Reminders | n/a | helper (`NSSharingService`) |

Events come from EventKit because it returns expanded occurrences, honours exception dates, and handles birthdays and lunar dates itself (RESEARCH §2); this removes the `ical.js` bugs (RESEARCH §1). Reminders stay on SQLite because EventKit lacks flagged, tags, subtasks and images (RESEARCH §2).

### Swift helper `crn`

`swift/crn.swift`, compiled into `assets/crn` by `npm run build` (not committed). One process per call, JSON on stdout, errors as `{"error": "<code>", "message": "…"}` with exit 1. It awaits the access request before doing anything (fixing `ReminderManager`'s race). A run takes 110–130 ms once access is granted (RESEARCH §5 Q1).

- `crn events <fromISO> <toISO>`: occurrences in the range, split into ≤ 4-year predicates. Per occurrence: `id` (`calendarItemIdentifier`), `start`, `end`, `allDay`, `title`, `location`, `url`, `notes`, `calendar` (title), `color` (hex from `calendar.cgColor`), `birthday` (calendar type is birthday).
- `crn calendars` / `crn lists`: event calendars / reminder lists: `id`, `title`, `color` (hex).
- `crn formats`: the user's `time`, `weekdayDate`, `date` and `fullDate` patterns and the localised weekday / month names and AM / PM symbols. Needs no EventKit access.
- `crn complete <id>` / `crn delete <id>`: `<id>` is the SQLite `ZCKIDENTIFIER`, looked up with `calendarItem(withIdentifier:)`; it equals EventKit's `calendarItemIdentifier` (RESEARCH §3). Prints `{"ok": true}`.
- `crn share <notes|reminders> <items…>`: as `~/.local/bin/Sharing.swift` (RESEARCH §1): `.accessory` `NSApplication`, each item a file URL if the path exists, a URL if it contains `://`, else a string; exits when the last window closes, on share or cancel (RESEARCH §5 Q6). The extension calls `closeMainWindow()` first and does not wait for it.

The TS side runs the helper with a 60 s watchdog (a first run waits on the permission prompt) and restores its executable bit with `chmod` before the first spawn (for Raycast installs).

### SQLite

All reads via `/usr/bin/sqlite3 -json -readonly <db> <query>` with a 5 s watchdog; user input never goes into SQL (filtering happens in TS). Dates are Apple-epoch seconds, converted in TS with `new Date((t + 978307200) * 1000)`; no `'localtime'` in SQL (fixes the time-zone mismatch in RESEARCH §1).

- **Reminders:** the largest `*.sqlite` in `~/Library/Group Containers/group.com.apple.reminders/Container_v1/Stores`, with the Alfred query's fields: `ZCKIDENTIFIER`, title, notes, completed, completion date, due date and all-day flag, priority, flagged, list and parent list, parent reminder, tags, URL, image path (`~/Library/Reminders/Container_v1/Files/Account-…/Attachment-…/<file>`), location-trigger address. A list name missing from `crn lists` gets a grey colour instead of throwing.
- **Notes:** `~/Library/Group Containers/group.com.apple.notes/NoteStore.sqlite` (verified with the probe):

  ```sql
  SELECT 'x-coredata://' || zmd.z_uuid || '/ICNote/p' || note.z_pk AS id,
         note.z_pk AS pk, note.zidentifier AS uuid, note.ztitle1 AS title,
         note.zsnippet AS snippet, folder.ztitle2 AS folder,
         note.zmodificationdate1 AS modified, note.zispasswordprotected = 1 AS locked
  FROM ziccloudsyncingobject AS note
  JOIN ziccloudsyncingobject AS folder ON note.zfolder = folder.z_pk
  LEFT JOIN z_metadata AS zmd ON 1 = 1
  WHERE note.ztitle1 IS NOT NULL AND note.zmodificationdate1 IS NOT NULL
    AND note.zmarkedfordeletion != 1 AND folder.zmarkedfordeletion != 1
  ```

  When **Search note bodies** is on, also `ZICNOTEDATA.ZDATA` as hex, decompressed with the `zlib` shim (`inflateRawSync`, falling back to `gunzipSync`, as `notes.js` does) and cut to plain text.

## Display conventions

- SF Symbols private-use glyphs in titles and subtitles as in Alfred (`􀉉` date, `􀎫` location, `􀉣` link, `􀍉` video call, `􀋲` list, `􀋡` tag); they render in Tinycast (RESEARCH §5 Q4).
- Icons are static: the Calendar, Reminders and Notes app icons (from the apps' `AppIcon.icns`) for the extension, the commands and every empty view; row icons are `Icon.Calendar` / `Icon.Circle` tinted with the calendar's or list's colour. No generated images.
- Dates and times follow the system formats (region and 12/24-hour settings), from `crn formats`: the short time style, the `EEEEddMM` and `ddMMyyyy` templates, and the full date style, applied in TS by a small Unicode-pattern formatter with the localised weekday and month names. They are cached in `LocalStorage` and refreshed on every run; the defaults (`HH:mm`, `EEEE dd.MM.`, `dd.MM.yyyy`) apply until the first answer. Relative days stay English: Today, Tomorrow, Yesterday.

## Commands

### Calendar

A `List`, `filtering={false}`, searching in TS.

- **Empty search:** occurrences in the next 7 days, sorted by start.
- **Typing:** `crn events` over −2 y … +2 y (fetched once per run, on first keystroke), case-insensitive substring on title, grouped to one row per `id` showing the next occurrence (or the last past one). Upcoming first by start, then past ones newest first. A leading `/name` filters by calendar title prefix. A **calendar dropdown** (`searchBarAccessory`, from `crn calendars`) narrows both views to one calendar; "All Calendars" is the default.
- **Row:** title; subtitle `􀉉 <time range>, <relative day>  ∙  􀎫 <location>  ∙  􀍉` (conference) or `􀉣` (URL); icon tinted with the calendar colour; accessory: the calendar title.
- **Detail panel**, hidden by default, toggled by Toggle Details (⌘D) for the run: Markdown is the title as a heading and the event's notes; metadata: calendar (tag in its colour), when, location, meeting link, URL.
- **Conference URL:** the first `https://` URL in `url`, `location` or `notes` whose host is Zoom, Teams, Meet or Webex (EventKit lacks the detected conference URL, RESEARCH §2).
- **Actions:** Show in Calendar (Return, `ical://ekevent/<id>?method=show&options=more`), Join Meeting / Open URL (⌘O, when present), Search Location in Maps (⌘L, `maps://?q=<location>`), Copy Title (⇧⌘C), Refresh (⌘R).

### Today

A `List`, no search.

- **Header row** (`Icon.Calendar`): title the full date in the system format; subtitle the Chinese date when **Chinese date** is on; accessories `Icon.Clock` + local time, then `Icon.Globe` + `<City> <time>` when **Second time zone** is set (the city from the zone's last path segment). The date and times update at the start of every minute while the command is open. The Chinese date is `Intl.DateTimeFormat("zh-CN-u-ca-chinese", { dateStyle: "long" })` without the leading Gregorian year (`丙午年十月三十`) (RESEARCH §3).
- **Rows:** events from `crn events` and open reminders with a due date in the next 3 days, merged and sorted by start / due; each row as in its own command, with that command's actions. The list shows the same detail panels.

### Reminders

A `List`, `filtering={false}`, data loaded once per run.

- **Empty search:** up to 10 open reminders due within 2 days (overdue included), plus undated open reminders from the **Default reminder list**.
- **Query syntax** as in Alfred minus `.d` / `.o` (now in the dropdown) and `.f` (dropped): `!` / `!!` / `!!!` priority, `/list` (list or parent list prefix), `#tag`, the rest a substring of title or parent title. Tokens combine with AND. A **status dropdown** (`searchBarAccessory`): Upcoming (default: the empty-search view above; a query searches all incomplete reminders), Incomplete, Overdue, Completed (newest completion first). The tokens combine with any status.
- **Row:** title with priority marks, `􀋊` (`flag.fill`) when flagged, `parent > title`, an overdue or completed glyph; subtitle `􀋲 <list>  ∙  􀋡 <tags>  ∙  􀉉 <due>  ∙  􀎫 <location>  ∙  􀉣` (URL)  `∙  🖼` (image); icon tinted with the list colour.
- **Detail panel**, hidden by default, toggled by Toggle Details (⌘D) for the run: Markdown is the title as a heading and the reminder's notes; metadata: parent, list (tag in its colour), due, priority, flagged, tags, location, URL, image file name, completion date.
- **Actions:** Show in Reminders (Return, `x-apple-reminderkit://REMCDReminder/<ZCKIDENTIFIER>`), Mark Complete (⌘↵), Open URL (⌘O, when present), Open Image (⌘I, when present, `/usr/bin/open`), Search Location in Maps (⌘L), Copy Title (⇧⌘C), Delete (⌃X, after `confirmAlert`), Refresh (⌘R). Complete and delete reload the list and show a toast.

### Notes

A `List`, `filtering={false}`, sorted by the **Sort notes by** preference.

- **Search:** case-insensitive substring on title, folder and snippet, plus body text when **Search note bodies** is on.
- **Folder dropdown** (`searchBarAccessory`): "All Folders" (default), then every folder of the loaded notes; replaces Alfred's `nf`.
- **Row:** title; subtitle `<folder>  ∙  <snippet>`; accessories: modified date, a lock icon for locked notes.
- **Actions:** Show Note (Return, pushes the body view; not offered for locked notes), Open in Notes (⌘O, `applenotes://showNote?identifier=<ZIDENTIFIER>`), Copy Title (⇧⌘C), Delete (⌃X, after `confirmAlert`, AppleScript `delete note id`), Refresh (⌘R).

#### Body view (pushed `Detail`)

1. `/usr/bin/osascript`, script on stdin, note id as an `on run argv` argument: `return body of note id (item 1 of argv)`, 30 s timeout (Notes.app may have to launch).
2. `new NodeHtmlMarkdown({ keepDataImages: true }).translate(html)`.
3. Post-processing for Tinycast's Markdown (RESEARCH §5 Q7, AR §2): strip trailing two-space hard breaks; drop whitespace-only lines and collapse blank runs; move an image or link that ended up in a heading (`# ![](…)`, `# <https://…>`) onto its own line; flatten nested lists to one level; turn `- [ ]` / `- [x]` into `☐` / `☑`. Tables pass through.
4. Metadata: folder, modified. Actions: Open in Notes (⌘O), Copy as Markdown (⌘⇧C).

### New Note

`view` command, no arguments: a `Form`.

- **Fields:** Note (`TextArea`, required; its first line becomes the title, as in Notes.app), Folder (`Dropdown` of the folders from `NoteStore.sqlite`, default `Notes`).
- **Submit** (⌘↵): TS builds the body HTML (each line as a `<div>`, HTML-escaped) and passes it and the folder as `argv`: `make new note at folder (item 2 of argv) with properties {body: (item 1 of argv)}`, then `show` the new note. `closeMainWindow()` and HUD "Note created"; on failure, a toast with the AppleScript error and the form keeps its contents.

### Add to Notes / Add to Reminders

Two `no-view` commands, each with one optional argument `text`; nothing is pre-filled from the selection or the clipboard. `closeMainWindow()`, then spawn `crn share notes|reminders <text>` detached (an empty `text` is passed as an empty string, and the user types into the share window); Apple's "Add to Notes" / "Add to Reminders" window takes it from there.

## Error handling

- Permission errors: the toasts above.
- Helper missing or failing: failure toast with its `message`; lists show an empty view with the same text.
- Other `sqlite3` failures: failure toast with stderr's first line.
- AppleScript failures: failure toast with the error; the body view shows it in place of the note.

## Project layout

```
package.json
assets/                  # static icons; crn (built, not committed)
swift/
  crn.swift              # EventKit + share helper
src/
  calendar.tsx
  today.tsx
  reminders.tsx
  notes.tsx              # list + pushed body view
  new-note.tsx           # form
  add-to-notes.tsx
  add-to-reminders.tsx
  lib/helper.ts          # spawn crn, JSON, errors, chmod
  lib/sqlite.ts          # spawn sqlite3, JSON, Full Disk Access error
  lib/osascript.ts       # osascript with argv
  lib/events.ts          # event fetch, search, conference URL
  lib/reminders.ts       # query, syntax parser, rows
  lib/notes.ts           # query, body text extraction, Markdown post-processing
  lib/format.ts          # relative days, glyph subtitles, Chinese date header
```

## Build and install

`build` = `swiftc -O -swift-version 5 -module-cache-path .swift-cache swift/crn.swift -o assets/crn && ray build -e dist` (run outside the sandbox: `ray build` writes to `~/.config/raycast/extensions`), `dev` = `ray develop`. Install in Tinycast via Settings → Extensions → Install from Raycast; reinstall after every build.

## Tests

Unit tests (synthetic data only) for: reminder query parsing, the Notes Markdown post-processing, protobuf body text extraction (a synthetic compressed blob), conference URL detection, relative-day formatting and the Chinese date header.
