import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  conferenceUrl,
  parseEventQuery,
  searchEvents,
  type Occurrence,
} from "../src/lib/events.ts";

describe("conferenceUrl", () => {
  const empty = { url: "", location: "", notes: "" };

  it("finds Zoom, Teams, Meet and Webex links", () => {
    assert.equal(
      conferenceUrl({
        ...empty,
        url: "https://example.zoom.us/j/123456789?pwd=abc",
      }),
      "https://example.zoom.us/j/123456789?pwd=abc",
    );
    assert.equal(
      conferenceUrl({
        ...empty,
        notes:
          "Join: https://teams.microsoft.com/l/meetup-join/abc%40thread/0 thanks",
      }),
      "https://teams.microsoft.com/l/meetup-join/abc%40thread/0",
    );
    assert.equal(
      conferenceUrl({
        ...empty,
        location: "https://meet.google.com/abc-defg-hij",
      }),
      "https://meet.google.com/abc-defg-hij",
    );
    assert.equal(
      conferenceUrl({
        ...empty,
        notes: "<https://company.webex.com/meet/someone>",
      }),
      "https://company.webex.com/meet/someone",
    );
  });

  it("checks url, then location, then notes", () => {
    assert.equal(
      conferenceUrl({
        url: "https://example.com/agenda",
        location: "https://zoom.us/j/111",
        notes: "https://meet.google.com/xyz-abcd-efg",
      }),
      "https://zoom.us/j/111",
    );
  });

  it("skips other hosts, look-alikes and plain http", () => {
    assert.equal(
      conferenceUrl({ ...empty, url: "https://example.com/zoom.us" }),
      undefined,
    );
    assert.equal(
      conferenceUrl({ ...empty, notes: "https://notzoom.us/j/1" }),
      undefined,
    );
    assert.equal(
      conferenceUrl({ ...empty, notes: "http://zoom.us/j/1" }),
      undefined,
    );
    assert.equal(
      conferenceUrl({
        ...empty,
        notes: "see https://example.org, then https://zoom.us/j/2.",
      }),
      "https://zoom.us/j/2",
    );
  });
});

function occurrence(
  partial: Partial<Occurrence> & { id: string; start: Date },
): Occurrence {
  return {
    end: new Date(partial.start.getTime() + 3600_000),
    allDay: false,
    title: "Event",
    location: "",
    url: "",
    notes: "",
    calendar: "Work",
    color: "#FF0000",
    birthday: false,
    ...partial,
  };
}

describe("searchEvents", () => {
  const now = new Date(2026, 5, 15, 12);
  const day = (d: number, h = 9) => new Date(2026, 5, d, h);

  const events = [
    occurrence({ id: "weekly", title: "Team Sync", start: day(8) }),
    occurrence({ id: "weekly", title: "Team Sync", start: day(15, 11) }),
    occurrence({ id: "weekly", title: "Team Sync", start: day(22) }),
    occurrence({
      id: "past",
      title: "Old team dinner",
      start: day(1),
      calendar: "Home",
    }),
    occurrence({ id: "older", title: "Team offsite", start: day(2) }),
    occurrence({
      id: "future",
      title: "Team party",
      start: day(20),
      calendar: "Home",
    }),
    occurrence({ id: "other", title: "Dentist", start: day(16) }),
  ];

  it("groups to one row per id, upcoming first, then past newest first", () => {
    const rows = searchEvents(events, "team", now);
    assert.deepEqual(
      rows.map((r) => r.id),
      ["weekly", "future", "older", "past"],
    );
    // The ongoing occurrence (11:00–12:00 today, ends at now) counts as the next one.
    assert.equal(rows[0].start.getTime(), day(15, 11).getTime());
  });

  it("shows the last past occurrence when none is upcoming", () => {
    const rows = searchEvents(
      [
        occurrence({ id: "x", title: "Retro", start: day(1) }),
        occurrence({ id: "x", title: "Retro", start: day(8) }),
      ],
      "retro",
      now,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].start.getTime(), day(8).getTime());
  });

  it("filters by a leading /calendar prefix", () => {
    assert.deepEqual(
      searchEvents(events, "/ho team", now).map((r) => r.id),
      ["future", "past"],
    );
    assert.deepEqual(
      searchEvents(events, "/home", now).map((r) => r.id),
      ["future", "past"],
    );
  });

  it("parses the query", () => {
    assert.deepEqual(parseEventQuery("/work  team sync "), {
      calendar: "work",
      text: "team sync",
    });
    assert.deepEqual(parseEventQuery(" dinner"), { text: "dinner" });
  });
});
