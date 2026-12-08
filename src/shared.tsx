import {
  Action,
  ActionPanel,
  Alert,
  Color,
  Icon,
  Keyboard,
  LocalStorage,
  List,
  Toast,
  confirmAlert,
  getPreferenceValues,
  open,
  showToast,
} from "@raycast/api";
import { conferenceUrl, type Occurrence } from "./lib/events.ts";
import {
  GLYPH,
  dueText,
  setFormats,
  type DateFormats,
  joinSubtitle,
  oneLine,
  timeRange,
} from "./lib/format.ts";
import {
  HelperError,
  completeReminder,
  deleteReminder,
  fetchFormats,
  type CalendarInfo,
  type ReminderList,
} from "./lib/helper.ts";
import type { NoteSort } from "./lib/notes.ts";
import { runProcess } from "./lib/process.ts";
import {
  reminderSubtitle,
  reminderTitle,
  type Reminder,
} from "./lib/reminders.ts";
import { SqliteError } from "./lib/sqlite.ts";
import { useEffect, useState } from "react";

export interface Preferences {
  searchNoteBodies: boolean;
  sortNotesBy: NoteSort;
  defaultReminderList: string;
  secondTimeZone: string;
  showChineseDate: boolean;
}

export function preferences(): Preferences {
  const prefs = getPreferenceValues<Partial<Preferences>>();
  return {
    searchNoteBodies: prefs.searchNoteBodies === true,
    sortNotesBy: prefs.sortNotesBy === "title" ? "title" : "modified",
    defaultReminderList: prefs.defaultReminderList ?? "",
    secondTimeZone:
      prefs.secondTimeZone === "none" ? "" : (prefs.secondTimeZone ?? ""),
    showChineseDate: prefs.showChineseDate === true,
  };
}

// MARK: Date formats

const FORMATS_KEY = "dateFormats";

/**
 * Applies the system date and time formats: the cached copy first, then a fresh one from
 * `crn formats` (cached for the next run). Returns a counter that changes when they do, so the
 * command re-renders its dates.
 */
export function useDateFormats(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const cached = await LocalStorage.getItem<string>(FORMATS_KEY);
      if (cached && !cancelled) {
        try {
          setFormats(JSON.parse(cached) as Partial<DateFormats>);
          setVersion((v) => v + 1);
        } catch {
          // A broken cache is replaced below.
        }
      }
      try {
        const fresh = await fetchFormats();
        const json = JSON.stringify(fresh);
        if (json === cached) return;
        await LocalStorage.setItem(FORMATS_KEY, json);
        if (cancelled) return;
        setFormats(fresh);
        setVersion((v) => v + 1);
      } catch {
        // Keep the cached or default formats.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return version;
}

// MARK: Errors

const PRIVACY = "x-apple.systempreferences:com.apple.preference.security?";
export const FULL_DISK_ACCESS_URL = `${PRIVACY}Privacy_AllFiles`;
const CALENDARS_URL = `${PRIVACY}Privacy_Calendars`;
const REMINDERS_URL = `${PRIVACY}Privacy_Reminders`;

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface PermissionProblem {
  title: string;
  message: string;
  url: string;
}

function permissionProblem(error: unknown): PermissionProblem | undefined {
  if (error instanceof SqliteError && error.permission) {
    return {
      title: "Full Disk Access required",
      message:
        "Grant it in System Settings → Privacy & Security → Full Disk Access.",
      url: FULL_DISK_ACCESS_URL,
    };
  }
  if (error instanceof HelperError && error.code === "calendars-denied") {
    return {
      title: "Calendars access required",
      message: "Grant it in System Settings → Privacy & Security → Calendars.",
      url: CALENDARS_URL,
    };
  }
  if (error instanceof HelperError && error.code === "reminders-denied") {
    return {
      title: "Reminders access required",
      message: "Grant it in System Settings → Privacy & Security → Reminders.",
      url: REMINDERS_URL,
    };
  }
  return undefined;
}

/** The text shown in an empty view for a load error. */
export function errorTitle(error: unknown): string {
  return permissionProblem(error)?.title ?? errorMessage(error);
}

/** Failure toast; permission problems get an action that opens the right settings pane. */
export async function showError(
  error: unknown,
  title = "Something went wrong",
): Promise<void> {
  const problem = permissionProblem(error);
  if (problem) {
    await showToast({
      style: Toast.Style.Failure,
      title: problem.title,
      message: problem.message,
      primaryAction: {
        title: "Open Privacy Settings",
        onAction: () => {
          void open(problem.url);
        },
      },
    });
    return;
  }
  await showToast({
    style: Toast.Style.Failure,
    title,
    message: errorMessage(error),
  });
}

export function ErrorView({ error }: { error: unknown }) {
  return (
    <List.EmptyView
      icon={{ source: Icon.Warning, tintColor: Color.Red }}
      title={errorTitle(error)}
      description={permissionProblem(error)?.message}
    />
  );
}

// MARK: Shortcuts

export const SHORTCUT = {
  open: { modifiers: ["cmd"], key: "o" },
  secondary: { modifiers: ["cmd"], key: "return" },
  maps: { modifiers: ["cmd"], key: "l" },
  image: { modifiers: ["cmd"], key: "i" },
  copy: { modifiers: ["cmd", "shift"], key: "c" },
  delete: { modifiers: ["ctrl"], key: "x" },
  refresh: { modifiers: ["cmd"], key: "r" },
  detail: { modifiers: ["cmd"], key: "d" },
} satisfies Record<string, Keyboard.Shortcut>;

export function RefreshAction({ onRefresh }: { onRefresh: () => void }) {
  return (
    <Action
      title="Refresh"
      icon={Icon.ArrowClockwise}
      shortcut={SHORTCUT.refresh}
      onAction={onRefresh}
    />
  );
}

function mapsUrl(location: string): string {
  return `maps://?q=${encodeURIComponent(oneLine(location))}`;
}

// MARK: Calendar / list dropdown

/** Dropdown value meaning "no filter". */
export const ALL = "__all__";

/** A search bar dropdown of calendars or lists (by title, de-duplicated), "All …" first. */
export function CalendarDropdown({
  allTitle,
  tooltip,
  calendars,
  value,
  onChange,
}: {
  allTitle: string;
  tooltip: string;
  calendars: CalendarInfo[];
  value: string;
  onChange: (value: string) => void;
}) {
  const seen = new Set<string>();
  const unique = calendars
    .filter((c) => !seen.has(c.title) && seen.add(c.title))
    .sort((a, b) => a.title.localeCompare(b.title));
  return (
    <List.Dropdown tooltip={tooltip} value={value} onChange={onChange}>
      <List.Dropdown.Item title={allTitle} value={ALL} />
      <List.Dropdown.Section>
        {unique.map((c) => (
          <List.Dropdown.Item
            key={c.title}
            title={c.title}
            value={c.title}
            icon={{ source: Icon.Circle, tintColor: c.color }}
          />
        ))}
      </List.Dropdown.Section>
    </List.Dropdown>
  );
}

// MARK: Detail panels

/** Escapes Markdown and gives each line its own paragraph (Tinycast has no hard breaks). */
function notesMarkdown(text: string | undefined): string {
  if (!text?.trim()) return "";
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/([\\`*_[\]#<>|~])/g, "\\$1"))
    .join("\n\n");
}

/** The title as a heading, then the notes. */
function detailMarkdown(title: string, notes: string | undefined): string {
  const heading = `## ${notesMarkdown(oneLine(title))}`;
  const body = notesMarkdown(notes);
  return body ? `${heading}\n\n${body}` : heading;
}

export function ToggleDetailAction({ onToggle }: { onToggle: () => void }) {
  return (
    <Action
      title="Toggle Details"
      icon={Icon.Sidebar}
      shortcut={SHORTCUT.detail}
      onAction={onToggle}
    />
  );
}

const PRIORITY_NAME: Record<number, string> = {
  1: "High",
  5: "Medium",
  9: "Low",
};

function EventDetail({
  event,
  now,
  conference,
}: {
  event: Occurrence;
  now: Date;
  conference?: string;
}) {
  const M = List.Item.Detail.Metadata;
  return (
    <List.Item.Detail
      markdown={detailMarkdown(event.title || "Untitled", event.notes)}
      metadata={
        <M>
          <M.TagList title="Calendar">
            <M.TagList.Item text={event.calendar} color={event.color} />
          </M.TagList>
          <M.Label
            title="When"
            text={timeRange(event.start, event.end, event.allDay, now)}
          />
          {event.location && (
            <M.Label title="Location" text={oneLine(event.location)} />
          )}
          {conference && (
            <M.Link title="Meeting" text={conference} target={conference} />
          )}
          {event.url && event.url !== conference && (
            <M.Link title="URL" text={event.url} target={event.url} />
          )}
        </M>
      }
    />
  );
}

function ReminderDetail({
  reminder,
  color,
  now,
}: {
  reminder: Reminder;
  color: Color.ColorLike;
  now: Date;
}) {
  const M = List.Item.Detail.Metadata;
  const list = reminder.parentList
    ? `${reminder.parentList} › ${reminder.list}`
    : reminder.list;
  return (
    <List.Item.Detail
      markdown={detailMarkdown(reminder.title, reminder.notes)}
      metadata={
        <M>
          {reminder.parent && <M.Label title="Parent" text={reminder.parent} />}
          <M.TagList title="List">
            <M.TagList.Item text={list} color={color} />
          </M.TagList>
          {reminder.due && (
            <M.Label
              title="Due"
              text={dueText(reminder.due, reminder.allDay, now)}
            />
          )}
          {PRIORITY_NAME[reminder.priority] && (
            <M.Label title="Priority" text={PRIORITY_NAME[reminder.priority]} />
          )}
          {reminder.flagged && (
            <M.Label
              title="Flagged"
              icon={{ source: Icon.Flag, tintColor: Color.Orange }}
              text="Yes"
            />
          )}
          {reminder.tags.length > 0 && (
            <M.TagList title="Tags">
              {reminder.tags.map((tag) => (
                <M.TagList.Item key={tag} text={`#${tag}`} />
              ))}
            </M.TagList>
          )}
          {reminder.address && (
            <M.Label title="Location" text={oneLine(reminder.address)} />
          )}
          {reminder.url && (
            <M.Link title="URL" text={reminder.url} target={reminder.url} />
          )}
          {reminder.image && (
            <M.Label
              title="Image"
              icon={Icon.Image}
              text={reminder.image.split("/").pop() ?? ""}
            />
          )}
          {reminder.completed && (
            <M.Label
              title="Completed"
              text={
                reminder.completionDate
                  ? dueText(reminder.completionDate, false, now)
                  : "Yes"
              }
            />
          )}
        </M>
      }
    />
  );
}

// MARK: Events

export function eventUrl(id: string): string {
  return `ical://ekevent/${encodeURIComponent(id)}?method=show&options=more`;
}

export function EventItem({
  event,
  now,
  onRefresh,
  onToggleDetail,
}: {
  event: Occurrence;
  now: Date;
  onRefresh: () => void;
  /** Shows or hides the list's detail panel. */
  onToggleDetail: () => void;
}) {
  const conference = conferenceUrl(event);
  const link = conference ?? (event.url || undefined);
  const subtitle = joinSubtitle([
    `${GLYPH.date} ${timeRange(event.start, event.end, event.allDay, now)}`,
    event.location && `${GLYPH.location} ${oneLine(event.location)}`,
    conference ? GLYPH.video : event.url && GLYPH.link,
  ]);
  return (
    <List.Item
      id={`event:${event.id}:${event.start.getTime()}`}
      title={event.title || "Untitled"}
      subtitle={subtitle}
      icon={{ source: Icon.Calendar, tintColor: event.color }}
      accessories={[{ text: event.calendar }]}
      detail={<EventDetail event={event} now={now} conference={conference} />}
      actions={
        <ActionPanel>
          <Action
            title="Show in Calendar"
            icon={Icon.Calendar}
            onAction={() => {
              void open(eventUrl(event.id));
            }}
          />
          {link && (
            <Action.OpenInBrowser
              title={conference ? "Join Meeting" : "Open URL"}
              icon={conference ? Icon.Video : Icon.Link}
              url={link}
              shortcut={SHORTCUT.open}
            />
          )}
          {event.location && (
            <Action.OpenInBrowser
              title="Search Location in Maps"
              icon={Icon.Map}
              url={mapsUrl(event.location)}
              shortcut={SHORTCUT.maps}
            />
          )}
          <Action.CopyToClipboard
            title="Copy Title"
            content={event.title}
            shortcut={SHORTCUT.copy}
          />
          <ToggleDetailAction onToggle={onToggleDetail} />
          <RefreshAction onRefresh={onRefresh} />
        </ActionPanel>
      }
    />
  );
}

// MARK: Reminders

export function reminderUrl(id: string): string {
  return `x-apple-reminderkit://REMCDReminder/${id}`;
}

/** List colour by title; grey when the list is missing from `crn lists`. */
export function listColor(
  lists: ReminderList[],
  title: string,
): Color.ColorLike {
  return lists.find((l) => l.title === title)?.color ?? Color.SecondaryText;
}

async function markComplete(reminder: Reminder, onChanged: () => void) {
  const toast = await showToast({
    style: Toast.Style.Animated,
    title: "Completing…",
  });
  try {
    await completeReminder(reminder.id);
    toast.style = Toast.Style.Success;
    toast.title = "Completed";
    toast.message = reminder.title;
    onChanged();
  } catch (error) {
    await toast.hide();
    await showError(error, "Could not complete the reminder");
  }
}

async function remove(reminder: Reminder, onChanged: () => void) {
  const confirmed = await confirmAlert({
    title: "Delete Reminder?",
    message: reminder.title,
    icon: { source: Icon.Trash, tintColor: Color.Red },
    primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
  });
  if (!confirmed) return;
  const toast = await showToast({
    style: Toast.Style.Animated,
    title: "Deleting…",
  });
  try {
    await deleteReminder(reminder.id);
    toast.style = Toast.Style.Success;
    toast.title = "Deleted";
    toast.message = reminder.title;
    onChanged();
  } catch (error) {
    await toast.hide();
    await showError(error, "Could not delete the reminder");
  }
}

async function openImage(file: string) {
  try {
    const result = await runProcess("/usr/bin/open", [file]);
    if (result.code !== 0)
      throw new Error(result.stderr.trim() || "open failed");
  } catch (error) {
    await showError(error, "Could not open the image");
  }
}

export function ReminderItem({
  reminder,
  lists,
  now,
  onRefresh,
  onToggleDetail,
}: {
  reminder: Reminder;
  lists: ReminderList[];
  now: Date;
  /** Reloads the data; also called after completing or deleting. */
  onRefresh: () => void;
  /** Shows or hides the list's detail panel. */
  onToggleDetail: () => void;
}) {
  const color = listColor(lists, reminder.list);
  return (
    <List.Item
      id={`reminder:${reminder.id}`}
      title={reminderTitle(reminder, now)}
      subtitle={reminderSubtitle(reminder, now)}
      icon={{ source: Icon.Circle, tintColor: color }}
      detail={<ReminderDetail reminder={reminder} color={color} now={now} />}
      actions={
        <ActionPanel>
          <Action
            title="Show in Reminders"
            icon={Icon.Eye}
            onAction={() => {
              void open(reminderUrl(reminder.id));
            }}
          />
          {!reminder.completed && (
            <Action
              title="Mark Complete"
              icon={Icon.CheckCircle}
              shortcut={SHORTCUT.secondary}
              onAction={() => void markComplete(reminder, onRefresh)}
            />
          )}
          {reminder.url && (
            <Action.OpenInBrowser
              title="Open URL"
              icon={Icon.Link}
              url={reminder.url}
              shortcut={SHORTCUT.open}
            />
          )}
          {reminder.image && (
            <Action
              title="Open Image"
              icon={Icon.Image}
              shortcut={SHORTCUT.image}
              onAction={() => void openImage(reminder.image as string)}
            />
          )}
          {reminder.address && (
            <Action.OpenInBrowser
              title="Search Location in Maps"
              icon={Icon.Map}
              url={mapsUrl(reminder.address)}
              shortcut={SHORTCUT.maps}
            />
          )}
          <Action.CopyToClipboard
            title="Copy Title"
            content={reminder.title}
            shortcut={SHORTCUT.copy}
          />
          <Action
            title="Delete"
            icon={Icon.Trash}
            style={Action.Style.Destructive}
            shortcut={SHORTCUT.delete}
            onAction={() => void remove(reminder, onRefresh)}
          />
          <ToggleDetailAction onToggle={onToggleDetail} />
          <RefreshAction onRefresh={onRefresh} />
        </ActionPanel>
      }
    />
  );
}
