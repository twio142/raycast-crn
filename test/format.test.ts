import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatPattern,
  setFormats,
  timeIn,
  zoneCity,
  zoneTime,
  chineseDate,
  dueText,
  fromAppleEpoch,
  headerSubtitle,
  headerTitle,
  noteDate,
  relativeDay,
  timeRange,
  utcDateAsLocal,
} from "../src/lib/format.ts";

// Tuesday, 8 December 2026, 10:30 local time.
const NOW = new Date(2026, 11, 8, 10, 30);

describe("relativeDay", () => {
  it("names today, tomorrow and yesterday", () => {
    assert.equal(relativeDay(new Date(2026, 11, 8, 23, 59), NOW), "Today");
    assert.equal(relativeDay(new Date(2026, 11, 8, 0, 0), NOW), "Today");
    assert.equal(relativeDay(new Date(2026, 11, 9, 0, 0), NOW), "Tomorrow");
    assert.equal(relativeDay(new Date(2026, 11, 7, 23, 0), NOW), "Yesterday");
  });

  it("uses the weekday and DD.MM. otherwise", () => {
    assert.equal(
      relativeDay(new Date(2026, 11, 10, 9), NOW),
      "Thursday 10.12.",
    );
    assert.equal(relativeDay(new Date(2026, 11, 6, 9), NOW), "Sunday 06.12.");
    assert.equal(relativeDay(new Date(2027, 0, 1, 9), NOW), "Friday 01.01.");
  });

  it("crosses month and year boundaries", () => {
    const newYearsEve = new Date(2026, 11, 31, 22);
    assert.equal(relativeDay(new Date(2027, 0, 1, 1), newYearsEve), "Tomorrow");
    assert.equal(
      relativeDay(new Date(2026, 11, 30, 1), newYearsEve),
      "Yesterday",
    );
  });
});

describe("timeRange", () => {
  it("formats a same-day event", () => {
    assert.equal(
      timeRange(
        new Date(2026, 11, 8, 9, 5),
        new Date(2026, 11, 8, 10, 0),
        false,
        NOW,
      ),
      "09:05 – 10:00, Today",
    );
  });

  it("formats an event across days", () => {
    assert.equal(
      timeRange(
        new Date(2026, 11, 8, 22, 0),
        new Date(2026, 11, 9, 1, 30),
        false,
        NOW,
      ),
      "22:00, Today – 01:30, Tomorrow",
    );
  });

  it("formats all-day events by day", () => {
    assert.equal(
      timeRange(
        new Date(2026, 11, 9),
        new Date(2026, 11, 9, 23, 59, 59),
        true,
        NOW,
      ),
      "Tomorrow",
    );
    assert.equal(
      timeRange(new Date(2026, 11, 9), new Date(2026, 11, 10), true, NOW),
      "Tomorrow",
    );
    assert.equal(
      timeRange(
        new Date(2026, 11, 9),
        new Date(2026, 11, 10, 23, 59, 59),
        true,
        NOW,
      ),
      "Tomorrow – Thursday 10.12.",
    );
  });
});

describe("dueText", () => {
  it("shows the time for timed reminders only", () => {
    assert.equal(
      dueText(new Date(2026, 11, 8, 18, 0), false, NOW),
      "18:00, Today",
    );
    assert.equal(dueText(new Date(2026, 11, 9), true, NOW), "Tomorrow");
  });
});

describe("noteDate", () => {
  it("shows the time today and the date otherwise", () => {
    assert.equal(noteDate(new Date(2026, 11, 8, 8, 0), NOW), "08:00");
    assert.equal(noteDate(new Date(2026, 11, 7, 8, 0), NOW), "Yesterday");
    assert.equal(noteDate(new Date(2025, 2, 4, 8, 0), NOW), "04.03.2025");
  });
});

describe("Apple epoch", () => {
  it("converts seconds since 2001-01-01 UTC", () => {
    assert.equal(fromAppleEpoch(0).toISOString(), "2001-01-01T00:00:00.000Z");
    assert.equal(
      fromAppleEpoch(86400).toISOString(),
      "2001-01-02T00:00:00.000Z",
    );
  });

  it("keeps the calendar date of all-day values stored at UTC midnight", () => {
    const local = utcDateAsLocal(new Date(Date.UTC(2026, 11, 9)));
    assert.equal(local.getFullYear(), 2026);
    assert.equal(local.getMonth(), 11);
    assert.equal(local.getDate(), 9);
    assert.equal(local.getHours(), 0);
  });
});

describe("Today header", () => {
  it("has the long date as title", () => {
    assert.equal(headerTitle(NOW), "Tuesday 08.12.2026");
  });

  it("gives the time in a time zone", () => {
    const t = new Date(Date.UTC(2026, 11, 8, 4, 5));
    assert.equal(timeIn("Asia/Tokyo", t), "13:05");
    assert.equal(timeIn("UTC", new Date(Date.UTC(2026, 11, 8, 0, 0))), "00:00");
    assert.equal(timeIn("Not/A_Zone", t), undefined);
    assert.equal(zoneCity("America/New_York"), "New York");
  });

  it("gives the Chinese date without the Gregorian year", () => {
    assert.equal(chineseDate(new Date(2026, 11, 8, 12)), "丙午年十月三十");
    assert.equal(chineseDate(new Date(2026, 1, 17, 12)), "丙午年正月初一");
    assert.equal(chineseDate(new Date(2026, 1, 16, 12)), "乙巳年腊月廿九");
  });

  it("puts the Chinese date in the subtitle when enabled", () => {
    const now = new Date(2026, 11, 8, 12);
    assert.equal(headerSubtitle(now), "");
    assert.equal(headerSubtitle(now, true), "丙午年十月三十");
  });

  it("gives the second zone's city and time", () => {
    const now = new Date(2026, 11, 8, 12);
    assert.equal(zoneTime(now), undefined);
    assert.equal(zoneTime(now, "Not/A_Zone"), undefined);
    assert.equal(
      zoneTime(now, "Europe/London"),
      `London ${timeIn("Europe/London", now)}`,
    );
  });
});

describe("formatPattern", () => {
  const fields = {
    year: 2026,
    month: 11,
    day: 8,
    weekday: 2,
    hour: 22,
    minute: 5,
    second: 9,
  };

  it("formats German-region patterns", () => {
    assert.equal(
      formatPattern(fields, "EEEE, d. MMMM y"),
      "Tuesday, 8. December 2026",
    );
    assert.equal(formatPattern(fields, "EEEE, dd.MM."), "Tuesday, 08.12.");
    assert.equal(formatPattern(fields, "dd.MM.yyyy"), "08.12.2026");
    assert.equal(formatPattern(fields, "HH:mm"), "22:05");
  });

  it("formats US-style patterns with 12-hour time", () => {
    assert.equal(formatPattern(fields, "EEE, MMM d"), "Tue, Dec 8");
    assert.equal(formatPattern(fields, "M/d/yy"), "12/8/26");
    assert.equal(formatPattern(fields, "h:mm a"), "10:05 PM");
    assert.equal(formatPattern({ ...fields, hour: 0 }, "h:mm a"), "12:05 AM");
  });

  it("keeps quoted literals and drops unsupported fields", () => {
    assert.equal(formatPattern(fields, "d 'de' MMMM"), "8 de December");
    assert.equal(formatPattern(fields, "HH 'o''clock'"), "22 o'clock");
    assert.equal(formatPattern(fields, "HH:mm zzzz"), "22:05");
  });

  it("uses the system names once set, and ignores malformed fields", () => {
    setFormats({
      weekdays: ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"],
      date: "",
      months: ["too", "short"],
    });
    try {
      assert.equal(formatPattern(fields, "EEEE dd.MM.yyyy"), "Di 08.12.2026");
      assert.equal(formatPattern(fields, "MMMM"), "December");
    } finally {
      setFormats(undefined);
    }
  });
});
