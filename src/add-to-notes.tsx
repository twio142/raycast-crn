import { shareFromCommand } from "./share.ts";

export default async function Command(props: { arguments: { text?: string } }) {
  await shareFromCommand("notes", props.arguments.text);
}
