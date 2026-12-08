import { List } from "@raycast/api";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchLists, type ReminderList } from "./lib/helper.ts";
import {
  defaultReminders,
  loadReminders,
  searchReminders,
  type Reminder,
  type ReminderStatus,
} from "./lib/reminders.ts";
import {
  ErrorView,
  ReminderItem,
  preferences,
  showError,
  useDateFormats,
} from "./shared.tsx";

const STATUSES: [ReminderStatus, string][] = [
  ["upcoming", "Upcoming"],
  ["incomplete", "Incomplete"],
  ["overdue", "Overdue"],
  ["completed", "Completed"],
];

interface State {
  now: Date;
  reminders: Reminder[];
  lists: ReminderList[];
}

export default function Command() {
  useDateFormats();
  const { defaultReminderList } = preferences();
  const [searchText, setSearchText] = useState("");
  const [state, setState] = useState<State>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const [showDetail, setShowDetail] = useState(false);
  const toggleDetail = () => setShowDetail((v) => !v);
  const [status, setStatus] = useState<ReminderStatus>("upcoming");

  const load = useCallback(async () => {
    const gen = ++generation.current;
    setLoading(true);
    const [reminders, lists] = await Promise.allSettled([
      loadReminders(),
      fetchLists(),
    ]);
    if (gen !== generation.current) return;
    setLoading(false);
    if (reminders.status === "rejected") {
      setError(reminders.reason);
      void showError(reminders.reason, "Could not load reminders");
      return;
    }
    // Without lists, rows are grey; complete and delete report their own errors.
    if (lists.status === "rejected")
      void showError(lists.reason, "Could not load lists");
    setError(undefined);
    setState({
      now: new Date(),
      reminders: reminders.value,
      lists: lists.status === "fulfilled" ? lists.value : [],
    });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = () => void load();

  const searching = searchText.trim() !== "";
  const rows = state
    ? status === "upcoming" && !searching
      ? defaultReminders(state.reminders, defaultReminderList.trim(), state.now)
      : searchReminders(
          state.reminders,
          searchText,
          state.now,
          status === "upcoming" ? "incomplete" : status,
        )
    : [];

  return (
    <List
      isShowingDetail={showDetail}
      filtering={false}
      isLoading={loading}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder="Search reminders: ! /list #tag"
      searchBarAccessory={
        <List.Dropdown
          tooltip="Status"
          value={status}
          onChange={(v) => setStatus(v as ReminderStatus)}
        >
          {STATUSES.map(([value, title]) => (
            <List.Dropdown.Item key={value} title={title} value={value} />
          ))}
        </List.Dropdown>
      }
    >
      {error ? (
        <ErrorView error={error} />
      ) : (
        <List.EmptyView
          icon="reminders.png"
          title={
            searching
              ? "No matching reminders"
              : status === "upcoming"
                ? "Nothing due"
                : `No ${STATUSES.find(([v]) => v === status)?.[1].toLowerCase()} reminders`
          }
        />
      )}
      {state &&
        rows.map((reminder) => (
          <ReminderItem
            key={reminder.id}
            reminder={reminder}
            lists={state.lists}
            now={state.now}
            onRefresh={refresh}
            onToggleDetail={toggleDetail}
          />
        ))}
    </List>
  );
}
