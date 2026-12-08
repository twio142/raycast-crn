# Calendar, Reminders & Notes

Search and manage your Apple Calendar events, Reminders and Notes from Raycast.

## Commands

| Command              | What it does                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------- |
| **Search Calendar**  | Lists events in the next 7 days. Type to search event titles over the past and next 2 years. |
| **Today**            | Shows today's date, plus events and reminders for the next 3 days.                           |
| **Search Reminders** | Lists reminders due soon. Type to search, then complete or delete them.                      |
| **Search Notes**     | Searches your notes. Read a note as Markdown, open it in Notes or delete it.                 |
| **New Note**         | Creates a note in a folder of your choice.                                                   |
| **Add to Notes**     | Opens Apple's Add to Notes window with the text you typed.                                   |
| **Add to Reminders** | Opens Apple's Add to Reminders window with the text you typed.                               |

### Search Calendar

- Type part of an event title to find it. Upcoming events come first, then past ones, newest first.
- Start the search with `/name` to limit it to calendars whose name starts with `name`, e.g. `/work standup`.
- Use the dropdown to show a single calendar.

### Search Reminders

With an empty search, you see open reminders due within the next 2 days (overdue ones included), followed by the undated reminders from your default list (see Preferences).

Type to search. Words match the reminder's title or its parent's title, and these filters can be combined:

| Filter         | Matches                                                                         |
| -------------- | ------------------------------------------------------------------------------- |
| `!` `!!` `!!!` | Low, medium or high priority                                                    |
| `/name`        | Lists (or parent lists) whose name starts with `name`                           |
| `#tag`         | Reminders with a tag starting with `tag`; `#` alone matches any tagged reminder |

Use the dropdown to switch between **Upcoming**, **Incomplete**, **Overdue** and **Completed** reminders.

### Search Notes

Use the dropdown to show a single folder. Press Enter to read the note as Markdown, from where you can copy it.

## Actions and shortcuts

| Shortcut | Action                                                         |
| -------- | -------------------------------------------------------------- |
| `⌘ O`    | Open in Calendar, Reminders or Notes, or open a reminder's URL |
| `⌘ ↵`    | Mark a reminder complete                                       |
| `⌘ L`    | Search the location in Maps                                    |
| `⌘ I`    | Open a reminder's image                                        |
| `⌘ D`    | Toggle the details panel                                       |
| `⌘ R`    | Refresh                                                        |
| `⌘ ⇧ C`  | Copy the title (or, in a note, copy it as Markdown)            |
| `⌃ X`    | Delete the reminder or note (asks first)                       |

## Preferences

Open Raycast Settings → Extensions → Calendar, Reminders & Notes to change these.

| Command          | Preference                                                                                           | Default  |
| ---------------- | ---------------------------------------------------------------------------------------------------- | -------- |
| Today            | **Second Time Zone**: also show the current time in this zone in the header                          | None     |
| Today            | **Chinese Date**: show the Chinese calendar date in the header                                       | Off      |
| Search Reminders | **Default Reminder List**: undated reminders from this list appear when the search is empty          | None     |
| Search Notes     | **Search Note Bodies**: also match the text inside each note, not only its title, folder and snippet | Off      |
| Search Notes     | **Sort Notes By**: order notes by last modified or by title                                          | Modified |

Dates and times follow your macOS date and time formats.

## Permissions

The first time you use a command, macOS may ask for access. If something is missing, the command shows an error with a button that opens the right System Settings page. You can also grant access yourself in System Settings → Privacy & Security:

- **Calendars** for Search Calendar and Today.
- **Reminders** for completing and deleting reminders.
- **Full Disk Access** for Raycast, which reads your Reminders and Notes databases directly (read-only) to keep searching fast.

## Installing from source

You need macOS, [Raycast](https://www.raycast.com), Node.js and the Xcode Command Line Tools (for `swiftc`).

```sh
npm install
npm run build   # compiles the Swift helper and builds the extension
npm run dev     # or: load it into Raycast in development mode
```
