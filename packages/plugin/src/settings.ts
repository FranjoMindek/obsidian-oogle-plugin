import {
  DEFAULT_GOOGLE_ACCOUNT_SETTINGS,
  type GoogleAccountSettings,
  parseGoogleAccountSettings,
} from "./google/accounts/google-account.ts";
import {
  DEFAULT_GOOGLE_TASKS_SETTINGS,
  type GoogleTasksSettings,
  parseGoogleTasksSettings,
} from "./google/tasks/google-tasks-settings.ts";

export type OogleSettings = GoogleAccountSettings & GoogleTasksSettings;

export const DEFAULT_SETTINGS: OogleSettings = {
  ...DEFAULT_GOOGLE_ACCOUNT_SETTINGS,
  ...DEFAULT_GOOGLE_TASKS_SETTINGS,
};

export function parseSettings(data: unknown): OogleSettings {
  const stored = (data ?? {}) as Partial<Record<keyof OogleSettings, unknown>>;
  return {
    ...structuredClone(DEFAULT_SETTINGS),
    ...parseGoogleAccountSettings(stored),
    ...parseGoogleTasksSettings(stored),
  };
}
