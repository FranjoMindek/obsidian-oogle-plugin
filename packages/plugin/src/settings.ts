import * as v from "valibot";
import {
  DEFAULT_GOOGLE_ACCOUNT_SETTINGS,
  GOOGLE_ACCOUNT_SETTINGS_ENTRIES,
  type GoogleAccountSettings,
} from "./google/accounts/google-account.ts";
import {
  DEFAULT_GOOGLE_TASKS_SETTINGS,
  GOOGLE_TASKS_SETTINGS_ENTRIES,
  type GoogleTasksSettings,
} from "./google/tasks/google-tasks-settings.ts";
import { parseWithFallbacks } from "./shared/valibot.ts";

export type OogleSettings = GoogleAccountSettings & GoogleTasksSettings;

export const DEFAULT_SETTINGS: OogleSettings = {
  ...DEFAULT_GOOGLE_ACCOUNT_SETTINGS,
  ...DEFAULT_GOOGLE_TASKS_SETTINGS,
};

const SETTINGS_SCHEMA = v.object({
  ...GOOGLE_ACCOUNT_SETTINGS_ENTRIES,
  ...GOOGLE_TASKS_SETTINGS_ENTRIES,
});

/** `data.json` as settings; anything invalid falls back to the defaults. */
export function parseSettings(data: unknown): OogleSettings {
  return parseWithFallbacks(SETTINGS_SCHEMA, data);
}
