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

export function parseGoogleAccountSettings(
  stored: Partial<Record<keyof GoogleAccountSettings, unknown>>,
): GoogleAccountSettings {
  const accounts = Array.isArray(stored.accounts) ? stored.accounts : [];
  return { accounts: accounts.flatMap(parseStoredAccountOrSkip) };
}

function parseStoredAccountOrSkip(value: unknown): GoogleAccount[] {
  if (typeof value !== "object" || value === null) {
    return [];
  }

  const { id, email, grantedScopes } = value as Record<string, unknown>;

  if (typeof id !== "string" || typeof email !== "string") {
    return [];
  }

  const scopes = Array.isArray(grantedScopes)
    ? grantedScopes.filter((scope) => typeof scope === "string")
    : [];

  return [{ id, email, grantedScopes: scopes }];
}
