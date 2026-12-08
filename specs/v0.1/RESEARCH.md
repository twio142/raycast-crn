# Research

Findings behind [SPEC.md](SPEC.md), gathered on 2026-12-08. General Tinycast and Raycast findings live in `../alfred-to-tinycast/RESEARCH.md` (cited as **AR §n**). This file only adds what is specific to Calendar, Reminders and Notes.

Tags as in AR: **[verified]** observed on this Mac, **[docs]**, **[source]** read in code but not run, **[open]**.

## 1. The Alfred workflow (`../alfred-calendar-reminders-notes`)

### Features

- **Calendar** (`kal`, `calendars.js`): empty query lists events in the next 7 days, recurring ones expanded. A query searches titles over all events; `/cal` filters by calendar name prefix; results sort upcoming first, then past. Return opens Fantastical mini (`x-fantastical3://show/mini`) or the event URL. ⌥ searches the location (external trigger `map` into `com.twio142.tianqi`), ⇧ opens the URL or joins the conference, ⌃ hands off to the weather workflow. Birthdays show the age ("'s 33rd Birthday"); lunar birthdays are mapped to this year. Titles, subtitles and Large Type use SF Symbols private-use glyphs (`􀉉`, `􀎫`, `􀉣`, `􀍉`, `􀉢`).
- **Today** (`td`, `today.js`): a header row (weekday, local time, Beijing time, Chinese date with 干支 year and lunar date) plus calendar events and reminders for the next 3 days, merged and sorted by start.
- **Reminders** (`rmd`, `reminders.js`): empty query lists up to 10 open reminders due within 2 days, plus undated ones in the list `Daily To-Dos`. Query syntax: `.d` completed, `.o` overdue, `.f` flagged, `!`/`!!`/`!!!` priority, `/list` (list or parent list prefix), `#tag`, the rest a substring of title or parent title. Title shows priority marks, 🚩, `parent > title`, overdue and completed glyphs; subtitle shows list, tag, due, location, URL, image. Return shows it in Reminders.app (JXA, with a UI-scripting fallback that types the title into the search field); ⌘ complete; ⌃ delete; ⌥ map search; ⇧ open URL.
- **New Reminder** (`rmn`, `reminder_new.js`): parses `/list`, `today`/`td`, `tomorrow`/`tmr`, `DD.MM[.YY]`, weekday names, `HH:mm`/`H.`, `!`–`!!!`, `"note"`, `scheme:url`. Each recognised token becomes a row whose autocomplete rewrites it into an SF-Symbol-prefixed token; a final row creates the reminder. ⌘ sends the title to the system share sheet instead.
- **Notes** (`ns`, `notes.js`): all notes, filtered by Alfred on folder + title (+ body when `searchBody` is set), sorted by modification date or title (`sortByDate`). Locked notes are marked and their body hidden. Return shows the note; ⌥ deletes it; ⇧ shows the body in a text view.
- **Note Folders** (`nf`): pick a folder, then `ns` scoped to it, with a "Go Back" row.
- **New Note** (`nn`): creates a note titled with the query in the folder "Notes" and shows it; ⌘ takes the title from the clipboard.
- **Universal and file actions** "Add to Notes" and "Add a Reminder": text, URLs and images go to `~/.local/bin/Sharing -s notes|reminders`, a Swift CLI over `NSSharingService` that shows the system share UI. [verified: `Sharing --help`]

### How it works

- **Calendar** reads `~/Library/Group Containers/group.com.apple.calendar/Calendar.sqlitedb` with `better-sqlite3`, rebuilds an RRULE string from `Recurrence`, and expands occurrences in `ical.js` (lunar yearly recurrence via `lunar-lite`). Birthdays, colours (`symbolic_color_name`), location, URL, detected conference URL and attachment path all come from the same query.
- **Reminders** are read from the largest `*.sqlite` in `group.com.apple.reminders/Container_v1/Stores`: flagged, priority, tags, parent reminder, list and parent list, URL, image attachment, location-trigger address.
- **Reminder writes** go through `ReminderManager` (Swift, EventKit; built binary committed): `complete`, `remove`, `move` (unused), `new` (title, list, date, time, priority, notes, URL), and `lists` (title, id, hex colour). `reminders.js` spawns `lists` at import time to map list names to ids and colours.
- **Notes** reads `group.com.apple.notes/NoteStore.sqlite` read-only, decompresses `ZICNOTEDATA.ZDATA` (raw deflate, then gzip) and cuts the protobuf at magic bytes to get plain text; link attachments are appended as Markdown links. Show, delete and create go through JXA against Notes.app using `x-coredata://<uuid>/ICNote/p<pk>` ids.
- **Sharing** (`~/.local/bin/Sharing.swift`, run as a compiled binary): one Run Script, `Sharing -s ${service:-reminders} $@`, fed by the two Universal Actions, the two File Actions, and `rmn` ⌘↵. It starts an `NSApplication` with the `.accessory` policy, resolves `notes`/`reminders` to the share extensions `com.apple.Notes.SharingExtension` / `com.apple.reminders.sharingextension`, and calls `NSSharingService.perform(withItems:)`, which shows Apple's "Add to Notes" / "Add to Reminders" window. Each argument becomes a file URL if the path exists, a URL if it contains `://`, otherwise a string. It terminates on `didShareItems`, `didFailToShareItems` (printing `Error: …`), or when the last window closes; success and cancel both exit 0 with no output. It also supports `airdrop`, `messages`, `mail`, `photos`, `readingList` and `-r` recipients, which the workflow doesn't use. [source]
- **Icons**: per-colour PNGs in `icons/`; calendar icons get a weekday glyph (今/明/月…) drawn by ImageMagick (`picture.js`), and the workflow icon is redrawn with the date. Sounds via `afplay`, notifications via `terminal-notifier`.
- npm dependencies: `better-sqlite3` (native addon), `dayjs`, `lunar-lite`.

### Things not to carry over

- **`ical.js` never removes exception dates:** `this.exceptions.includes(due)` compares `Date` objects by reference, so it is always false; deleted occurrences still show. [source]
- **`ical.js` expansion is hand-rolled:** `BYSETPOS` is ignored, `#month_days` starts from "now" instead of the 1st, the lunar branch's `COUNT` handling is off. [source]
- **Ordinals:** `11st`, `12nd`, `13rd` birthdays (a `FIX` comment in the code).
- **`ReminderManager` doesn't wait for permission:** `requestFullAccessToReminders`'s callback is never awaited, so the first run proceeds before access is granted.
- **`ReminderManager` side effects are Alfred-specific:** `terminal-notifier` with Alfred's bundle id, relative `icons/` paths, `afplay` sounds.
- **`reminders.js` throws on an unknown list:** `LISTS[list].color` is undefined when a SQLite list name isn't among EventKit's lists.
- **Time zones:** calendar SQL converts with `'localtime'`; reminder due dates are read as UTC but compared against `'localtime'` in `SHOW`.
- **A real OpenWeather API key is in `info.plist`'s variables** (unused; the weather mod is commented out).
- `today.js` wraps synchronous results in `Promise.all`; `getDate`'s date regex has a stray `\}`.

## 2. EventKit on this Mac [verified]

Probe: a Swift CLI (`swiftc -O`) run from the terminal on 2026-12-08, after granting full Calendars and Reminders access.

### API facts [docs]

- **No title filter.** Events can only be queried by date range (`predicateForEvents(withStart:end:calendars:)`), at most 4 years per predicate; title search means fetching a range and filtering in Swift. Reminders: all, incomplete (optional due-date range), or completed (completion-date range); no title filter either.
- **Recurring events come back as one `EKEvent` per occurrence**, sharing `calendarItemIdentifier`; grouping by it gives one row per series.
- **`EKReminder` lacks** flagged, tags, parent reminder / subtasks, sections, and image attachments. Location exists only as an alarm's `structuredLocation`.
- **`EKEvent` lacks** attachments and the detected conference URL (`conference_url_detected` in the SQLite DB). It has `url`, `notes`, `location`, `structuredLocation`, and the calendar's real colour (`calendar.cgColor`).

### Timings

| Query                                                                      | Result                                    | Time    |
| -------------------------------------------------------------------------- | ----------------------------------------- | ------- |
| Store + access request (first run, includes answering the prompts)         | granted                                   | 8556 ms |
| Events, next 7 days                                                        | 1 occurrence                              | 49 ms   |
| Events, −2 y … +2 y (four 1-year predicates)                               | 463 occurrences, 311 distinct items       | 81 ms   |
| Title search over that window, grouped to one row per item                 | 4 items                                   | 14 ms   |
| Reminders, incomplete                                                      | 5                                         | 45 ms   |
| Reminders, all                                                             | 431                                       | 149 ms  |

### Birthdays and lunar dates

- **The Birthdays calendar titles already include the age**, e.g. "<name>'s 33rd Birthday", or "'s Birthday" when the contact has no birth year.
- **Lunar birthdays come out converted:** the contact with a Chinese-calendar birthday appears as "<name>'s 70th Chinese Birthday" on 2027-06-28, which the user confirmed is correct.
- **The recurrence rule on birthday events is always Gregorian yearly** (`calendarIdentifier` `gregorian`, frequency `3` = yearly), including the Chinese birthday. The rule doesn't describe how the dates are computed; only the returned occurrence dates are reliable. Presumably macOS generates the Birthdays calendar from Contacts and attaches a generic rule. [inferred]
- **No non-Gregorian recurring events** exist in this Mac's calendars over −2 y … +2 y.
- Holiday calendars (e.g. "Deutsche Feiertage") store each year's occurrence as a separate, non-recurring event.

## 3. Tinycast and Raycast specifics

- **Tinycast declares both EventKit permissions** (`/Applications/Tinycast.app/Contents/Info.plist`, 0.19.1) [verified]: `NSCalendarsFullAccessUsageDescription` ("…to show your schedule and let you join meetings") and `NSRemindersFullAccessUsageDescription` ("Tinycast lets extensions you run read and edit your reminders."). `Scripts/verify-signature.sh` requires the `com.apple.security.personal-information.calendars` entitlement for both [source]. Tinycast itself only calls `requestFullAccessToEvents()` (`Platform/Permissions.swift`) [source]; the Reminders string exists for extensions.
- **Raycast** should have the same: its built-in calendar ("My Schedule") needs Calendars access, and the store's Apple Reminders extension runs EventKit through Raycast's Swift bridge. [expected; Raycast isn't installed on this Mac]
- **`zlib` sync methods exist in Tinycast:** `Scripts/raycast-runtime/src/node-shims.js` exports `gunzipSync`, `inflateSync` and `inflateRawSync`, backed by `Tinycast/Platform/Compression/Zlib.swift`. [source]
- **SQLite access:** `better-sqlite3` and `executeSQL` don't work (AR §1, §3). `../raycast-messages` reads its DB with `/usr/bin/sqlite3 -json -readonly` (`src/lib/sqlite.ts`, `src/lib/process.ts`) and shows a Full Disk Access toast (`src/shared.ts`); the same applies to the three Group Containers here.
- **`dayjs` and `lunar-lite` bundle and run without Node built-ins** [verified 2026-12-08]: everything the Alfred code imports (`dayjs` with `isoWeek`, `isSameOrAfter`, `customParseFormat`; `lunar2solar`, `solar2lunar`, `getHeavenlyStemAndEarthlyBranchBySolarDate`) bundles with `esbuild --platform=neutral --main-fields=module,main` with no errors, and the bundle gives identical results in macOS's JavaScriptCore shell (`jsc`) and Node. Versions: `dayjs` 1.11.23, `lunar-lite` 0.2.9. Size: 545 KB unminified (347 KB minified), of which 509 KB is `lunar-typescript`, a CommonJS dependency of `lunar-lite` that esbuild can't tree-shake; `dayjs` with plugins is 21 KB. Loading and running the minified bundle in `jsc` takes about 20 ms (an empty script: under 10 ms).
- **`Intl` covers the lunar date and 干支 year without a library** [verified 2026-12-08, `jsc` and Node 24]: `new Intl.DateTimeFormat("zh-CN-u-ca-chinese", { dateStyle: "long" })` formats 2026-12-08 as `2026丙午年十月三十` in both; `formatToParts` gives `relatedYear` `2026`, `yearName` `丙午`, `month` `十月`, `day` `三十`. Leap months come out as `闰六月…`. With `{ year, month, day }` options instead of `dateStyle`, Node writes the day as digits (`30`) while `jsc` keeps `三十`, so use `dateStyle: "long"`. This matches `lunar-lite`'s output for the Today header (`丙午`, `十月三十`).
- **Building a Swift helper:** `../raycast-messages` compiles `swift/render-initials.swift` into `assets/` inside its `build` script. In the sandbox, `swiftc` needs `-module-cache-path` pointed at a writable directory. [verified]
- **Deep links work from Tinycast's `open()`** [verified 2026-12-08, probe `links`]: `ical://ekevent/<calendarItemIdentifier>?method=show&options=more` opens the event in Calendar.app; `x-apple-reminderkit://REMCDReminder/<ZCKIDENTIFIER>` (the SQLite id) opens the reminder in Reminders.app.
- **Reminders' SQLite `ZCKIDENTIFIER` equals EventKit's `calendarItemIdentifier`** [verified 2026-12-08, probe `links`: the same 5 ids from both].
- **`Icon` with `tintColor`** renders hex colours (from EventKit's `calendar.cgColor`) and `Color.*` constants in Tinycast list icons [verified 2026-12-08].

## 4. Prior art: Raycast's official Apple Notes extension

[`raycast/extensions/extensions/apple-notes`](https://github.com/raycast/extensions/tree/main/extensions/apple-notes) (`main`, read 2026-12-08). Dependencies: `@raycast/utils`, `node-html-markdown`, `date-fns`, `pinyin-pro`. [source]

- **The list comes from SQLite only** (`hooks/useNotes.ts`, via `useSQL` on `NoteStore.sqlite`): id (`x-coredata://<z_uuid>/ICNote/p<z_pk>`), `ZIDENTIFIER` (UUID), title, folder, account, modification date, `ZSNIPPET`, locked, pinned, has checklist / checklist in progress. Three more queries add share invitation links (`ZICINVITATION`, may not exist), inline links (`ZTYPEUTI1 = 'com.apple.notes.inlinetextattachment.link'`, text in `ZALTTEXT`, URL in `ZTOKENCONTENTIDENTIFIER`) and hashtags (`…inlinetextattachment.hashtag`). Backlinks are links whose URL contains another note's UUID. "Recently Deleted" is split out, pinned notes go first.
- **Search covers title and snippet only**, never the body (`api/getNotes.ts`): a SQL `LIKE` prefilter with Latin accents folded, then an exact check in JS with `normalize("NFD")` and diacritics stripped.
- **The body is fetched per note, only when the detail view opens** (`components/NoteDetail.tsx`): AppleScript `return body of note id "<x-coredata id>"` returns the note as HTML, converted with `new NodeHtmlMarkdown({ keepDataImages: true }).translate(html)` and cached with `useCachedPromise`. The AppleScript timeout is 30 s because Notes.app may have to launch first (comment in `api/applescript.ts`). Metadata shows account, folder, last update, locked, checklist state, tags, and links/backlinks as clickable tag items.
- **Opening a note uses a URL scheme**, no AppleScript (`helpers.ts`): `applenotes://showNote?identifier=<ZIDENTIFIER>` on macOS 14 and later, `notes://…` before. "Open in separate window" uses AppleScript (`show theNote with separately`).
- **All writes are AppleScript**: create (`make new note`, optional `body`), delete, restore (move to the account's default folder), move to folder, set/append `body` (HTML).
- **Not usable as is in Tinycast:** `useSQL`/`executeSQL` don't work there (AR §1). Its AppleScript calls can run as `/usr/bin/osascript` via `child_process`, as `../raycast-messages` does (Automation prompt on first use, messages RESEARCH §51).

Compared with the Alfred workflow: Alfred extracts plain text from the gzipped protobuf in the DB (no Notes.app, no formatting); the official extension gets formatted HTML from Notes.app (headings, lists, checklists, tables, inline images) at the cost of an Automation prompt and Notes.app launching. Tinycast's Markdown limits (AR §2: no nested lists, literal `[ ]` checklists, no raw HTML, no hard breaks, images only as `data:` or remote on their own line) apply to the converted output; pocketcasts already post-processes `node-html-markdown` output for them.

## 5. Open questions

Only answerable by running:

1. ~~**EventKit cold start without prompts**~~: answered 2026-12-08 by the probe extension in Tinycast. Without prompts, a fresh helper process runs in 110–130 ms wall time: store init 21–34 ms, access 37–57 ms, 4 years of events (463 occurrences) by 92–112 ms, 5 open reminders by 104–124 ms. The first run took 3.2 s, of which 2.7 s was the Reminders prompt.
2. ~~**TCC attribution**~~: answered 2026-12-08. The prompt for a helper spawned by Tinycast names Tinycast. Calendar was already `fullAccess` before the first run (Tinycast held it already), Reminders went from `notDetermined` to granted, and runs 2 and 3 saw `fullAccess` for both.
3. ~~**`dayjs` and `lunar-lite`** pass the `esbuild --platform=neutral` check (AR §3)~~: yes, checked 2026-12-08 (§3).
4. ~~**SF Symbols private-use glyphs**~~: answered 2026-12-08. They render in Tinycast in list titles, subtitles, text accessories, tags and detail Markdown.
5. ~~**`Action.ToggleQuickLook`** on local files in Tinycast~~: answered 2026-12-08. It does not work in Tinycast (tried on the probe's 8 items: a bundled PNG and calendar attachment PDFs from `Attachment` ⋈ `AttachmentFile` under `group.com.apple.calendar/`). The Alfred workflow's `quicklookurl` (reminder image or URL, event URL or attachment) has no Tinycast equivalent.
6. ~~**Share window from a helper spawned by Tinycast**~~: answered 2026-12-08. For Notes and Reminders, with or without `NSApp.activate`, and for text plus an image file, the share window appears. The helper becomes active 0.1–1.2 s after start. All six runs were cancelled (none actually shared): cancelling fired `applicationShouldTerminateAfterLastWindowClosed` and the helper terminated every time. After `closeMainWindow`, the extension did not always log the helper's later stdout or `close` (3 of 6 runs), so the helper must not rely on the extension still listening.
7. ~~**Notes HTML from AppleScript**~~: answered 2026-12-08. `body of note id` takes 200–324 ms in Tinycast, and conversion takes 0–36 ms. The notes tried contained only `div`, `br`, `h1`/`h2`, `a`, `font` and `img`. In the Markdown output:
    - Images come back as `data:image/jpeg;base64` `<img>` tags (4 in a 39 KB note), so `keepDataImages` holds (rendering looked right on a quick look, not checked closely).
    - Every `<br>` becomes a trailing two-space hard break, and empty `<div><br></div>` lines become lines with only spaces.
    - An image or link on a heading-styled line comes out inside the heading (`# ![](data:…)`, `# <https://…>`).
    - A bare URL becomes `<https://…>`.
    - Numbered lines typed as text are escaped to `1\.`, and literal backticks to `` \` ``.
    - Checklists and nested lists cannot render in Tinycast whatever the conversion gives (AR §2). Tables convert and render (checked 2026-12-08).

## Sources

- `../alfred-calendar-reminders-notes/` (`*.js`, `ReminderManager.swift`, `info.plist`)
- `../alfred-to-tinycast/RESEARCH.md`
- `../raycast-messages/specs/v0.1/RESEARCH.md`, `src/lib/sqlite.ts`, `src/lib/process.ts`, `package.json`
- `/Applications/Tinycast.app/Contents/Info.plist`
- Tinycast source: `Tinycast/Platform/Permissions.swift`, `Scripts/verify-signature.sh`, `Scripts/raycast-runtime/src/node-shims.js`
- [EventKit](https://developer.apple.com/documentation/eventkit): `EKEventStore`, `EKEvent`, `EKReminder`, `EKRecurrenceRule`
