import { Notice } from "obsidian";

/**
 * Logs a failure to the developer console, as `Oogle: <action> failed`, and
 * when given a `notice`, tells the user in a short sentence.
 */
export function reportFailure(
  error: unknown,
  { action, notice }: { action: string; notice?: string },
): void {
  console.error(`Oogle: ${action} failed`, error);
  if (notice) new Notice(notice);
}
