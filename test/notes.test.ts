import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { describe, it } from "node:test";
import { deflateRawSync, gzipSync } from "node:zlib";
import {
  extractBodyText,
  postProcessMarkdown,
  searchNotes,
  type Note,
} from "../src/lib/notes.ts";
import { textToNoteHtml } from "../src/lib/osascript.ts";

describe("postProcessMarkdown", () => {
  it("turns hard breaks into paragraph breaks and drops whitespace-only lines", () => {
    assert.equal(
      postProcessMarkdown("First  \nSecond  \n  \n  \nThird\n\n\n\nFourth"),
      "First\n\nSecond\n\nThird\n\nFourth",
    );
  });

  it("moves an image out of a heading onto its own line", () => {
    assert.equal(
      postProcessMarkdown("## ![](data:image/png;base64,AAAA)\n\nText"),
      "![](data:image/png;base64,AAAA)\n\nText",
    );
  });

  it("moves links out of a heading and keeps the heading text", () => {
    assert.equal(
      postProcessMarkdown("# Trip <https://example.com/a>\nNext"),
      "# Trip\n\n<https://example.com/a>\n\nNext",
    );
    assert.equal(
      postProcessMarkdown("# [Docs](https://example.com) for later"),
      "# for later\n\n[Docs](https://example.com)",
    );
  });

  it("flattens nested lists", () => {
    assert.equal(
      postProcessMarkdown("* a  \n   * nested\n      1. deeper\n* b"),
      "* a\n* nested\n1. deeper\n* b",
    );
  });

  it("turns task-list items into ☐ / ☑ lines", () => {
    assert.equal(
      postProcessMarkdown(
        "- [ ] open item\n- [x] done item\n  - [X] nested done",
      ),
      "☐ open item\n\n☑ done item\n\n☑ nested done",
    );
  });

  it("passes tables through", () => {
    const table = "| A | B |\n| - | - |\n| 1 | 2 |";
    assert.equal(postProcessMarkdown(`Intro\n\n${table}`), `Intro\n\n${table}`);
  });

  it("leaves fenced code blocks alone", () => {
    const code = "```\n  indented  \n- [ ] literal\n\n\n\nend\n```";
    assert.equal(
      postProcessMarkdown(`Before  \n${code}\nAfter`),
      `Before\n\n${code}\n\nAfter`,
    );
  });
});

/** Protobuf varint. */
function varint(n: number): number[] {
  const out: number[] = [];
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
  return out;
}

/**
 * A synthetic NoteStoreProto: field 2 (document) { 08 00 10 00, field 3 (note) { field 2 (text),
 * field 3 (attribute run…) } }, the shape Apple Notes stores in ZICNOTEDATA.ZDATA.
 */
function syntheticNote(text: string): Buffer {
  const textBytes = [...Buffer.from(text, "utf8")];
  const note = [
    0x12,
    ...varint(textBytes.length),
    ...textBytes,
    0x1a,
    0x10,
    ...Array(16).fill(0x08),
  ];
  const doc = [0x08, 0x00, 0x10, 0x00, 0x1a, ...varint(note.length), ...note];
  return Buffer.from([0x12, ...varint(doc.length), ...doc]);
}

describe("extractBodyText", () => {
  it("reads the text from a gzipped protobuf", () => {
    const text = "Groceries\nMilk, eggs ✓\nTwo lines￼";
    assert.equal(
      extractBodyText(gzipSync(syntheticNote(text))),
      "Groceries\nMilk, eggs ✓\nTwo lines",
    );
  });

  it("reads long text (multi-byte length varints)", () => {
    const text = `Long note\n${"Lorem ipsum dolor sit amet. ".repeat(40)}`;
    assert.equal(extractBodyText(gzipSync(syntheticNote(text))), text.trim());
  });

  it("also accepts raw deflate", () => {
    assert.equal(
      extractBodyText(deflateRawSync(syntheticNote("Raw\nbody"))),
      "Raw\nbody",
    );
  });

  it("rejects data that isn't a note", () => {
    assert.throws(() => extractBodyText(gzipSync(Buffer.from("not a note"))));
    assert.throws(() => extractBodyText(Buffer.from("not compressed")));
  });
});

function note(partial: Partial<Note> & { id: string }): Note {
  return {
    uuid: partial.id,
    title: partial.id,
    snippet: "",
    folder: "Notes",
    modified: new Date(2026, 0, 1),
    locked: false,
    ...partial,
  };
}

describe("searchNotes", () => {
  const notes = [
    note({
      id: "a",
      title: "Recipe ideas",
      folder: "Cooking",
      snippet: "pasta",
    }),
    note({
      id: "b",
      title: "Trip plan",
      folder: "Travel",
      snippet: "Rome",
      body: "Trip plan\nVisit the pasta place",
    }),
    note({ id: "c", title: "Shopping", folder: "Notes", snippet: "eggs" }),
  ];

  it("matches title, folder, snippet and loaded body", () => {
    assert.deepEqual(
      searchNotes(notes, "PASTA").map((n) => n.id),
      ["a", "b"],
    );
    assert.deepEqual(
      searchNotes(notes, "travel").map((n) => n.id),
      ["b"],
    );
  });

  it("filters by folder", () => {
    assert.deepEqual(
      searchNotes(notes, "", "Cooking").map((n) => n.id),
      ["a"],
    );
    assert.deepEqual(
      searchNotes(notes, "eggs", "Notes").map((n) => n.id),
      ["c"],
    );
    assert.deepEqual(searchNotes(notes, "pasta", "Notes"), []);
  });
});

describe("textToNoteHtml", () => {
  it("wraps each line in an escaped <div>", () => {
    assert.equal(
      textToNoteHtml("Title & <more>\n\nBody"),
      "<div>Title &amp; &lt;more&gt;</div><div><br></div><div>Body</div>",
    );
  });
});
