import { List } from "@raycast/api";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  searchEvents,
  searchWindow,
  sortByStart,
  upcomingWindow,
  type Occurrence,
} from "./lib/events.ts";
import {
  fetchCalendars,
  fetchEvents,
  type CalendarInfo,
} from "./lib/helper.ts";
import {
  ALL,
  CalendarDropdown,
  useDateFormats,
  ErrorView,
  EventItem,
  showError,
} from "./shared.tsx";

interface Loaded {
  events: Occurrence[];
  now: Date;
}

export default function Command() {
  useDateFormats();
  const [searchText, setSearchText] = useState("");
  const [upcoming, setUpcoming] = useState<Loaded>();
  const [all, setAll] = useState<Loaded>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(0);
  // Bumped by Refresh; responses from an older generation are dropped.
  const generation = useRef(0);
  const [showDetail, setShowDetail] = useState(false);
  const toggleDetail = () => setShowDetail((v) => !v);
  const allRequested = useRef(false);
  const [calendar, setCalendar] = useState(ALL);
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);

  useEffect(() => {
    fetchCalendars().then(setCalendars, () => undefined);
  }, []);

  const load = useCallback(async (window: "upcoming" | "all") => {
    const gen = generation.current;
    const now = new Date();
    const { from, to } =
      window === "all" ? searchWindow(now) : upcomingWindow(now);
    setLoading((n) => n + 1);
    try {
      const events = await fetchEvents(from, to);
      if (gen !== generation.current) return;
      if (window === "all") setAll({ events, now });
      else setUpcoming({ events: sortByStart(events), now });
      setError(undefined);
    } catch (e) {
      if (gen !== generation.current) return;
      setError(e);
      void showError(e, "Could not load events");
    } finally {
      setLoading((n) => n - 1);
    }
  }, []);

  useEffect(() => {
    void load("upcoming");
  }, [load]);

  const onSearchTextChange = (text: string) => {
    setSearchText(text);
    if (text.trim() && !allRequested.current) {
      allRequested.current = true;
      void load("all");
    }
  };

  const refresh = () => {
    generation.current += 1;
    setError(undefined);
    void load("upcoming");
    if (allRequested.current) void load("all");
  };

  const searching = searchText.trim() !== "";
  const data = searching ? all : upcoming;
  const inCalendar = (events: Occurrence[]) =>
    calendar === ALL ? events : events.filter((e) => e.calendar === calendar);
  const rows = data
    ? searching
      ? searchEvents(inCalendar(data.events), searchText, data.now)
      : inCalendar(data.events)
    : [];

  return (
    <List
      isShowingDetail={showDetail}
      filtering={false}
      isLoading={loading > 0}
      onSearchTextChange={onSearchTextChange}
      searchBarPlaceholder="Search event titles, /calendar to filter"
      searchBarAccessory={
        <CalendarDropdown
          allTitle="All Calendars"
          tooltip="Calendar"
          calendars={calendars}
          value={calendar}
          onChange={setCalendar}
        />
      }
    >
      {error && rows.length === 0 ? (
        <ErrorView error={error} />
      ) : (
        <List.EmptyView
          icon="calendar.png"
          title={
            searching ? "No matching events" : "No events in the next 7 days"
          }
        />
      )}
      {data &&
        rows.map((event) => (
          <EventItem
            key={`${event.id}:${event.start.getTime()}`}
            event={event}
            now={data.now}
            onRefresh={refresh}
            onToggleDetail={toggleDetail}
          />
        ))}
    </List>
  );
}
