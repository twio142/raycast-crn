import {
  Action,
  ActionPanel,
  Form,
  Icon,
  Toast,
  closeMainWindow,
  showHUD,
  showToast,
} from "@raycast/api";
import { useEffect, useState } from "react";
import { loadFolders } from "./lib/notes.ts";
import { createNote, textToNoteHtml } from "./lib/osascript.ts";
import { errorMessage, showError } from "./shared.tsx";

const DEFAULT_FOLDER = "Notes";

export default function Command() {
  const [folders, setFolders] = useState<string[]>([DEFAULT_FOLDER]);
  const [folder, setFolder] = useState(DEFAULT_FOLDER);
  const [text, setText] = useState("");
  const [textError, setTextError] = useState<string>();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadFolders()
      .then((loaded) => {
        if (loaded.length === 0) return;
        setFolders(loaded);
        setFolder((current) =>
          loaded.includes(current) ? current : loaded[0],
        );
      })
      .catch((e) => void showError(e, "Could not load folders"))
      .finally(() => setLoading(false));
  }, []);

  const submit = async () => {
    if (!text.trim()) {
      setTextError("Type the note first");
      return;
    }
    const toast = await showToast({
      style: Toast.Style.Animated,
      title: "Creating note…",
    });
    try {
      await createNote(textToNoteHtml(text), folder);
    } catch (e) {
      // The form keeps its contents.
      toast.style = Toast.Style.Failure;
      toast.title = "Could not create the note";
      toast.message = errorMessage(e);
      return;
    }
    await toast.hide();
    await closeMainWindow();
    await showHUD("Note created");
  };

  return (
    <Form
      isLoading={loading}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Create Note"
            icon={Icon.Plus}
            onSubmit={() => void submit()}
          />
        </ActionPanel>
      }
    >
      <Form.TextArea
        id="note"
        title="Note"
        placeholder="The first line becomes the title"
        value={text}
        error={textError}
        onChange={(value) => {
          setText(value);
          if (textError && value.trim()) setTextError(undefined);
        }}
      />
      <Form.Dropdown
        id="folder"
        title="Folder"
        value={folder}
        onChange={setFolder}
      >
        {folders.map((name) => (
          <Form.Dropdown.Item key={name} value={name} title={name} />
        ))}
      </Form.Dropdown>
    </Form>
  );
}
