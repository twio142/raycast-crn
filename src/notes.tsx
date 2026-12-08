import {
  Action,
  ActionPanel,
  Alert,
  Color,
  Detail,
  Icon,
  List,
  Toast,
  confirmAlert,
  showToast,
} from "@raycast/api";
import { NodeHtmlMarkdown } from "node-html-markdown";
import { useCallback, useEffect, useRef, useState } from "react";
import { joinSubtitle, noteDate } from "./lib/format.ts";
import {
  loadNotes,
  postProcessMarkdown,
  searchNotes,
  type Note,
} from "./lib/notes.ts";
import { deleteNote, noteBodyHtml } from "./lib/osascript.ts";
import {
  ALL,
  ErrorView,
  RefreshAction,
  SHORTCUT,
  errorMessage,
  preferences,
  showError,
  useDateFormats,
} from "./shared.tsx";

function notesUrl(note: Note): string {
  return `applenotes://showNote?identifier=${encodeURIComponent(note.uuid)}`;
}

function OpenInNotesAction({ note }: { note: Note }) {
  return (
    <Action.OpenInBrowser
      title="Open in Notes"
      icon={Icon.Document}
      url={notesUrl(note)}
      shortcut={SHORTCUT.open}
    />
  );
}

export default function Command() {
  useDateFormats();
  const { searchNoteBodies, sortNotesBy } = preferences();
  const [searchText, setSearchText] = useState("");
  const [folder, setFolder] = useState(ALL);
  const [notes, setNotes] = useState<Note[]>();
  const [now, setNow] = useState(() => new Date());
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);

  const load = useCallback(async () => {
    const gen = ++generation.current;
    setLoading(true);
    try {
      const loaded = await loadNotes(searchNoteBodies, sortNotesBy);
      if (gen !== generation.current) return;
      setNotes(loaded);
      setNow(new Date());
      setError(undefined);
    } catch (e) {
      if (gen !== generation.current) return;
      setError(e);
      void showError(e, "Could not load notes");
    } finally {
      if (gen === generation.current) setLoading(false);
    }
  }, [searchNoteBodies, sortNotesBy]);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = () => void load();

  const remove = async (note: Note) => {
    const confirmed = await confirmAlert({
      title: "Delete Note?",
      message: note.title,
      icon: { source: Icon.Trash, tintColor: Color.Red },
      primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
    });
    if (!confirmed) return;
    const toast = await showToast({
      style: Toast.Style.Animated,
      title: "Deleting…",
    });
    try {
      await deleteNote(note.id);
      toast.style = Toast.Style.Success;
      toast.title = "Deleted";
      toast.message = note.title;
      void load();
    } catch (e) {
      await toast.hide();
      await showError(e, "Could not delete the note");
    }
  };

  const rows = notes
    ? searchNotes(notes, searchText, folder === ALL ? undefined : folder)
    : [];
  const folders = notes
    ? [...new Set(notes.map((n) => n.folder))].sort((a, b) =>
        a.localeCompare(b),
      )
    : [];

  return (
    <List
      filtering={false}
      isLoading={loading}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder="Search notes"
      searchBarAccessory={
        <List.Dropdown tooltip="Folder" value={folder} onChange={setFolder}>
          <List.Dropdown.Item title="All Folders" value={ALL} />
          <List.Dropdown.Section>
            {folders.map((f) => (
              <List.Dropdown.Item key={f} title={f} value={f} />
            ))}
          </List.Dropdown.Section>
        </List.Dropdown>
      }
    >
      {error ? (
        <ErrorView error={error} />
      ) : (
        <List.EmptyView icon="notes.png" title="No matching notes" />
      )}
      {rows.map((note) => (
        <List.Item
          key={note.id}
          id={note.id}
          title={note.title}
          subtitle={joinSubtitle([
            note.folder,
            note.locked ? "" : note.snippet,
          ])}
          icon={Icon.Document}
          accessories={[
            ...(note.locked ? [{ icon: Icon.Lock, tooltip: "Locked" }] : []),
            {
              text: noteDate(note.modified, now),
              tooltip: note.modified.toLocaleString(),
            },
          ]}
          actions={
            <ActionPanel>
              {!note.locked && (
                <Action.Push
                  title="Show Note"
                  icon={Icon.Eye}
                  target={<NoteBody note={note} now={now} />}
                />
              )}
              <OpenInNotesAction note={note} />
              <Action.CopyToClipboard
                title="Copy Title"
                content={note.title}
                shortcut={SHORTCUT.copy}
              />
              <Action
                title="Delete"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                shortcut={SHORTCUT.delete}
                onAction={() => void remove(note)}
              />
              <RefreshAction onRefresh={refresh} />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

const converter = new NodeHtmlMarkdown({ keepDataImages: true });

function NoteBody({ note, now }: { note: Note; now: Date }) {
  const [markdown, setMarkdown] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const html = await noteBodyHtml(note.id);
        if (!cancelled)
          setMarkdown(postProcessMarkdown(converter.translate(html)));
      } catch (e) {
        if (cancelled) return;
        setError(errorMessage(e));
        void showError(e, "Could not read the note");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [note.id]);

  const shown = error
    ? `**Could not read the note**\n\n${error}`
    : (markdown ?? "");

  return (
    <Detail
      isLoading={markdown === undefined && error === undefined}
      navigationTitle={note.title}
      markdown={shown}
      metadata={
        <Detail.Metadata>
          <Detail.Metadata.Label title="Folder" text={note.folder} />
          <Detail.Metadata.Label
            title="Modified"
            text={`${noteDate(note.modified, now)}`}
          />
        </Detail.Metadata>
      }
      actions={
        <ActionPanel>
          <OpenInNotesAction note={note} />
          {markdown !== undefined && (
            <Action.CopyToClipboard
              title="Copy as Markdown"
              content={markdown}
              shortcut={SHORTCUT.copy}
            />
          )}
        </ActionPanel>
      }
    />
  );
}
