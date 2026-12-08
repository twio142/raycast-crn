import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  defaultReminders,
  isOverdue,
  mergeRows,
  parseReminderQuery,
  reminderSubtitle,
  reminderTitle,
  searchReminders,
  type Reminder,
  type ReminderRow,
} from "../src/lib/reminders.ts";

describe("parseReminderQuery", () => {
  it("returns plain text for a plain query", () => {
    assert.deepEqual(parseReminderQuery("  buy  milk "), {
      lists: [],
      tags: [],
      text: "buy milk",
    });
  });

  it("recognises every token", () => {
    assert.deepEqual(parseReminderQuery("!! /Groc #home milk"), {
      priority: 5,
      lists: ["Groc"],
      tags: ["home"],
      text: "milk",
    });
  });

  it("maps ! / !! / !!! to low, medium, high priority", () => {
    assert.equal(parseReminderQuery("!").priority, 9);
    assert.equal(parseReminderQuery("!!").priority, 5);
    assert.equal(parseReminderQuery("!!!").priority, 1);
    assert.equal(parseReminderQuery("!!!!").priority, undefined);
    assert.equal(parseReminderQuery("!!!!").text, "!!!!");
  });

  it("keeps tokens that only look similar as text", () => {
    const q = parseReminderQuery("a/b x#y .done");
    assert.deepEqual(q.lists, []);
    assert.deepEqual(q.tags, []);
    assert.equal(q.text, "a/b x#y .done");
  });

  it("accepts a bare # as any tag", () => {
    assert.deepEqual(parseReminderQuery("#").tags, [""]);
  });
});

const NOW = new Date(2026, 11, 8, 12, 0);

function reminder(partial: Partial<Reminder> & { id: string }): Reminder {
  return {
    title: partial.id,
    completed: false,
    allDay: false,
    priority: 0,
    flagged: false,
    created: 0,
    list: "Inbox",
    parentCompleted: false,
    tags: [],
    ...partial,
  };
}

const DATA: Reminder[] = [
  reminder({
    id: "milk",
    title: "Buy milk",
    list: "Groceries",
    due: new Date(2026, 11, 8, 18),
  }),
  reminder({
    id: "late",
    title: "Pay invoice",
    due: new Date(2026, 11, 7, 9),
    flagged: true,
    priority: 1,
  }),
  reminder({
    id: "done",
    title: "Buy bread",
    list: "Groceries",
    completed: true,
  }),
  reminder({
    id: "child",
    title: "Eggs",
    parent: "Buy for party",
    list: "Shopping",
    parentList: "Household",
    tags: ["home", "weekend"],
  }),
  reminder({ id: "later", title: "Dentist", due: new Date(2026, 11, 20, 9) }),
  reminder({ id: "daily", title: "Stretch", list: "Daily To-Dos", created: 2 }),
  reminder({
    id: "daily2",
    title: "Water plants",
    list: "Daily To-Dos",
    created: 1,
  }),
  reminder({
    id: "today-allday",
    title: "Call mum",
    allDay: true,
    due: new Date(2026, 11, 8),
  }),
];

const ids = (rs: Reminder[]) => rs.map((r) => r.id);

describe("searchReminders", () => {
  it("matches title and parent title, case-insensitively", () => {
    assert.deepEqual(ids(searchReminders(DATA, "BUY", NOW)), ["milk", "child"]);
  });

  it("filters by status", () => {
    assert.deepEqual(ids(searchReminders(DATA, "", NOW, "completed")), [
      "done",
    ]);
    assert.deepEqual(ids(searchReminders(DATA, "", NOW, "overdue")), ["late"]);
    assert.deepEqual(ids(searchReminders(DATA, "buy", NOW, "completed")), [
      "done",
    ]);
  });

  it("filters by priority", () => {
    assert.deepEqual(ids(searchReminders(DATA, "!!!", NOW)), ["late"]);
    assert.deepEqual(ids(searchReminders(DATA, "!", NOW)), []);
  });

  it("filters by list or parent list prefix", () => {
    assert.deepEqual(ids(searchReminders(DATA, "/groc", NOW)), ["milk"]);
    assert.deepEqual(ids(searchReminders(DATA, "/house", NOW)), ["child"]);
  });

  it("filters by tag prefix", () => {
    assert.deepEqual(ids(searchReminders(DATA, "#week", NOW)), ["child"]);
    assert.deepEqual(ids(searchReminders(DATA, "#", NOW)), ["child"]);
    assert.deepEqual(ids(searchReminders(DATA, "#work", NOW)), []);
  });

  it("combines tokens with AND", () => {
    assert.deepEqual(
      ids(searchReminders(DATA, "/groc buy", NOW, "completed")),
      ["done"],
    );
    assert.deepEqual(
      ids(searchReminders(DATA, "/groc milk", NOW, "completed")),
      [],
    );
  });
});

describe("isOverdue", () => {
  it("compares timed reminders with now and all-day ones with today", () => {
    assert.equal(
      isOverdue(reminder({ id: "a", due: new Date(2026, 11, 8, 11) }), NOW),
      true,
    );
    assert.equal(
      isOverdue(reminder({ id: "b", due: new Date(2026, 11, 8, 13) }), NOW),
      false,
    );
    assert.equal(
      isOverdue(
        reminder({ id: "c", allDay: true, due: new Date(2026, 11, 8) }),
        NOW,
      ),
      false,
    );
    assert.equal(
      isOverdue(
        reminder({ id: "d", allDay: true, due: new Date(2026, 11, 7) }),
        NOW,
      ),
      true,
    );
    assert.equal(
      isOverdue(
        reminder({ id: "e", completed: true, due: new Date(2026, 11, 1) }),
        NOW,
      ),
      false,
    );
  });
});

describe("defaultReminders", () => {
  it("lists reminders due within 2 days, then undated ones from the default list", () => {
    assert.deepEqual(ids(defaultReminders(DATA, "Daily To-Dos", NOW)), [
      "late",
      "today-allday",
      "milk",
      "daily2",
      "daily",
    ]);
  });

  it("caps dated reminders at 10", () => {
    const many = Array.from({ length: 15 }, (_, i) =>
      reminder({ id: `r${i}`, due: new Date(2026, 11, 8, 13, i) }),
    );
    assert.equal(defaultReminders(many, "Daily To-Dos", NOW).length, 10);
  });
});

describe("mergeRows", () => {
  const base: ReminderRow = {
    id: "A1",
    title: "Synthetic",
    notes: null,
    completed: 0,
    completionDate: null,
    due: 818467200, // 2026-12-09 00:00 UTC in Apple-epoch seconds
    allDay: 1,
    priority: 0,
    flagged: 0,
    created: 1,
    list: "Inbox",
    parentList: null,
    parent: null,
    parentCompleted: null,
    tag: "one",
    url: null,
    image: null,
    address: null,
  };

  it("merges tags, URL and image from joined rows", () => {
    const [r, ...rest] = mergeRows(
      [
        base,
        { ...base, tag: "two", url: "https://example.com" },
        { ...base, tag: "one", image: "Account-X/Attachment-Y/photo.jpeg" },
      ],
      "/home/test",
    );
    assert.equal(rest.length, 0);
    assert.deepEqual(r.tags, ["one", "two"]);
    assert.equal(r.url, "https://example.com");
    assert.equal(
      r.image,
      "/home/test/Library/Reminders/Container_v1/Files/Account-X/Attachment-Y/photo.jpeg",
    );
    // All-day due dates land on the same calendar day locally.
    assert.equal(r.due?.getDate(), 9);
    assert.equal(r.due?.getMonth(), 11);
  });
});

describe("row text", () => {
  it("builds the title with priority, flag, parent and overdue glyph", () => {
    const late = DATA.find((r) => r.id === "late") as Reminder;
    assert.equal(reminderTitle(late, NOW), "‼! \u{1002CA} Pay invoice 􀇾");
    const child = DATA.find((r) => r.id === "child") as Reminder;
    assert.equal(reminderTitle(child, NOW), "Buy for party > Eggs");
    const done = DATA.find((r) => r.id === "done") as Reminder;
    assert.equal(reminderTitle(done, NOW), "Buy bread 􀃲");
  });

  it("builds the subtitle", () => {
    const r = reminder({
      id: "s",
      list: "Errands",
      tags: ["a", "b"],
      due: new Date(2026, 11, 9, 8, 0),
      address: "1 Main St\nTown",
      url: "https://example.com",
      image: "/tmp/x.png",
    });
    assert.equal(
      reminderSubtitle(r, NOW),
      "􀋲 Errands  ∙  􀋡 a, b  ∙  􀉉 08:00, Tomorrow  ∙  􀎫 1 Main St, Town  ∙  􀉣  ∙  🖼",
    );
  });
});
