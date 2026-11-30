import { describe, expect, it } from "vitest";
import type { GoogleAccountManager } from "../../../src/google/accounts/google-account-manager.ts";
import { tasksAccountForNote } from "../../../src/google/tasks/google-tasks-accounts.ts";
import { DEFAULT_GOOGLE_TASKS_SETTINGS } from "../../../src/google/tasks/google-tasks-settings.ts";
import { GOOGLE_FEATURE_SCOPES } from "../../../src/google/google-features.ts";

describe("tasksAccountForNote", () => {
  it("uses the note's account, ignoring case", () => {
    expect(
      tasksAccountForNote({
        googleAccountManager: accountManager(ADA, BOB),
        settings: DEFAULT_GOOGLE_TASKS_SETTINGS,
        accountEmail: "BOB@example.com",
      })?.id,
    ).toBe("bob");
  });

  it("falls back to the default account", () => {
    expect(
      tasksAccountForNote({
        googleAccountManager: accountManager(ADA, BOB),
        settings: {
          ...DEFAULT_GOOGLE_TASKS_SETTINGS,
          tasksDefaultAccountEmail: "ada@example.com",
        },
        accountEmail: undefined,
      })?.id,
    ).toBe("ada");
  });

  it("uses the only account with Tasks, and none when it's ambiguous", () => {
    const withoutAccount = (manager: GoogleAccountManager) =>
      tasksAccountForNote({
        googleAccountManager: manager,
        settings: DEFAULT_GOOGLE_TASKS_SETTINGS,
        accountEmail: "",
      });
    expect(withoutAccount(accountManager(ADA, CAROL))?.id).toBe("ada");
    expect(withoutAccount(accountManager(ADA, BOB))).toBeUndefined();
  });

  it("skips accounts without Tasks access or not signed in here", () => {
    expect(
      tasksAccountForNote({
        googleAccountManager: accountManager(ADA, CAROL),
        settings: DEFAULT_GOOGLE_TASKS_SETTINGS,
        accountEmail: "carol@example.com",
      }),
    ).toBeUndefined();
    expect(
      tasksAccountForNote({
        googleAccountManager: accountManager(ADA, { ...BOB, signedIn: false }),
        settings: DEFAULT_GOOGLE_TASKS_SETTINGS,
        accountEmail: "bob@example.com",
      }),
    ).toBeUndefined();
  });
});

interface FakeAccount {
  id: string;
  email: string;
  grantedScopes: string[];
  signedIn: boolean;
}

/** Only what the account lookup reads. */
function accountManager(...accounts: FakeAccount[]): GoogleAccountManager {
  return {
    connectedAccounts: accounts,
    isSignedInOnThisDevice: (accountId: string) =>
      accounts.find(({ id }) => id === accountId)?.signedIn ?? false,
  } as unknown as GoogleAccountManager;
}

const TASKS_SCOPES = [...GOOGLE_FEATURE_SCOPES.tasks];
const ADA = {
  id: "ada",
  email: "ada@example.com",
  grantedScopes: TASKS_SCOPES,
  signedIn: true,
};
const BOB = {
  id: "bob",
  email: "bob@example.com",
  grantedScopes: TASKS_SCOPES,
  signedIn: true,
};
const CAROL = {
  id: "carol",
  email: "carol@example.com",
  grantedScopes: [],
  signedIn: true,
};
