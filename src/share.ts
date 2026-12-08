import { Toast, closeMainWindow, showToast } from "@raycast/api";
import { shareText } from "./lib/helper.ts";

/**
 * Closes the window, then starts `crn share` without waiting: Apple's "Add to Notes" / "Add to
 * Reminders" window takes it from there. An empty text opens the window empty.
 */
export async function shareFromCommand(
  kind: "notes" | "reminders",
  text: string | undefined,
): Promise<void> {
  await closeMainWindow();
  try {
    shareText(kind, text ?? "");
  } catch (error) {
    await showToast({
      style: Toast.Style.Failure,
      title: `Could not open Add to ${kind === "notes" ? "Notes" : "Reminders"}`,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}
