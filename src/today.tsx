import { ActionPanel, Icon, List } from "@raycast/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { sortByStart, upcomingWindow, type Occurrence } from "./lib/events.ts";
import {
  formatTime,
  headerSubtitle,
  headerTitle,
  zoneTime,
} from "./lib/format.ts";
import { fetchEvents, fetchLists, type ReminderList } from "./lib/helper.ts";
import { dueWithin, loadReminders, type Reminder } from "./lib/reminders.ts";
import {
  EventItem,
  RefreshAction,
  ReminderItem,
  preferences,
  showError,
  useDateFormats,
} from "./shared.tsx";

const DAYS = 3;

type Row =
  | { kind: "event"; at: number; event: Occurrence }
  | { kind: "reminder"; at: number; reminder: Reminder };

interface State {
  now: Date;
  events: Occurrence[];
  reminders: Reminder[];
  lists: ReminderList[];
  errors: unknown[];
}

export default function Command() {
  useDateFormats();
  const { secondTimeZone, showChineseDate } = preferences();
  const clock = useMinuteClock();
  const [state, setState] = useState<State>();
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const [showDetail, setShowDetail] = useState(false);
  const toggleDetail = () => setShowDetail((v) => !v);

  const load = useCallback(async () => {
    const gen = ++generation.current;
    setLoading(true);
    const now = new Date();
    const { from, to } = upcomingWindow(now, DAYS);
    const [events, reminders, lists] = await Promise.allSettled([
      fetchEvents(from, to),
      loadReminders(),
      fetchLists(),
    ]);
    if (gen !== generation.current) return;
    const errors = [events, reminders, lists]
      .filter((r): r is PromiseRejectedResult => r.status === "rejected")
      .map((r) => r.reason);
    setState({
      now,
      events: events.status === "fulfilled" ? sortByStart(events.value) : [],
      reminders:
        reminders.status === "fulfilled"
          ? dueWithin(reminders.value, DAYS, now)
          : [],
      lists: lists.status === "fulfilled" ? lists.value : [],
      errors,
    });
    setLoading(false);
    for (const error of errors)
      void showError(error, "Could not load everything");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = () => void load();

  const rows: Row[] = state
    ? [
        ...state.events.map((event): Row => ({
          kind: "event",
          at: event.start.getTime(),
          event,
        })),
        ...state.reminders.map((reminder): Row => ({
          kind: "reminder",
          at: reminder.due?.getTime() ?? 0,
          reminder,
        })),
      ].sort((a, b) => a.at - b.at)
    : [];

  const other = zoneTime(clock, secondTimeZone);

  return (
    <List filtering={false} isLoading={loading} isShowingDetail={showDetail}>
      <List.Item
        id="header"
        title={headerTitle(clock)}
        subtitle={headerSubtitle(clock, showChineseDate)}
        accessories={[
          { icon: Icon.Clock, text: formatTime(clock) },
          ...(other ? [{ icon: Icon.Globe, text: other }] : []),
        ]}
        icon={Icon.Calendar}
        actions={
          <ActionPanel>
            <RefreshAction onRefresh={refresh} />
          </ActionPanel>
        }
      />
      {state &&
        rows.map((row) =>
          row.kind === "event" ? (
            <EventItem
              key={`event:${row.event.id}:${row.at}`}
              event={row.event}
              now={state.now}
              onRefresh={refresh}
              onToggleDetail={toggleDetail}
            />
          ) : (
            <ReminderItem
              key={`reminder:${row.reminder.id}`}
              reminder={row.reminder}
              lists={state.lists}
              now={state.now}
              onRefresh={refresh}
              onToggleDetail={toggleDetail}
            />
          ),
        )}
    </List>
  );
}

/** The current time, updated at the start of every minute while the command is open. */
function useMinuteClock(): Date {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(
        () => {
          setClock(new Date());
          schedule();
        },
        60_000 - (Date.now() % 60_000),
      );
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);
  return clock;
}
