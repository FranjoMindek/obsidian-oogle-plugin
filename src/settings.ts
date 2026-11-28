import type { GoogleAccount } from "./google/accounts/google-account.ts";

export interface OogleSettings {
  accounts: GoogleAccount[];
}

export const DEFAULT_SETTINGS: OogleSettings = {
  accounts: [],
};

export function parseSettings(data: unknown): OogleSettings {
  const stored = (data ?? {}) as Partial<OogleSettings>;
  return { ...structuredClone(DEFAULT_SETTINGS), ...stored };
}
