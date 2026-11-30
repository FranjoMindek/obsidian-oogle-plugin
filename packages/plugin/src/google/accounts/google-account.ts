import * as v from "valibot";
import { arrayOfValid, parseWithFallbacks } from "../../shared/valibot.ts";

export interface GoogleAccount {
  /** Google's stable account id (`sub`). */
  id: string;
  email: string;
  /** Every scope granted so far, as Google reported it. */
  grantedScopes: string[];
}

export interface GoogleAccountSettings {
  accounts: GoogleAccount[];
}

export const DEFAULT_GOOGLE_ACCOUNT_SETTINGS: GoogleAccountSettings = {
  accounts: [],
};

/** Stored accounts; invalid ones are skipped. */
export const GOOGLE_ACCOUNT_SETTINGS_ENTRIES = {
  accounts: arrayOfValid(
    v.object({
      id: v.string(),
      email: v.string(),
      grantedScopes: arrayOfValid(v.string()),
    }),
  ),
};

export function parseGoogleAccountSettings(
  stored: unknown,
): GoogleAccountSettings {
  return parseWithFallbacks(v.object(GOOGLE_ACCOUNT_SETTINGS_ENTRIES), stored);
}
