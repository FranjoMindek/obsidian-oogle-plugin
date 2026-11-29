import {
  DEFAULT_GOOGLE_ACCOUNT_SETTINGS,
  type GoogleAccountSettings,
  parseGoogleAccountSettings,
} from "./google/accounts/google-account.ts";

export type OogleSettings = GoogleAccountSettings;

export const DEFAULT_SETTINGS: OogleSettings = {
  ...DEFAULT_GOOGLE_ACCOUNT_SETTINGS,
};

export function parseSettings(data: unknown): OogleSettings {
  const stored = (data ?? {}) as Partial<Record<keyof OogleSettings, unknown>>;
  return {
    ...structuredClone(DEFAULT_SETTINGS),
    ...parseGoogleAccountSettings(stored),
  };
}
