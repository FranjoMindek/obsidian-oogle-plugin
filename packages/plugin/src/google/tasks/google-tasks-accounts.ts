import type { GoogleAccountManager } from "../accounts/google-account-manager.ts";
import type { GoogleAccount } from "../accounts/google-account.ts";
import { featuresFullyGrantedByScopes } from "../google-features.ts";
import { GoogleTasksClient } from "./google-tasks-client.ts";
import type { GoogleTasksSettings } from "./google-tasks-settings.ts";

/** Connected accounts that allowed Tasks and are signed in on this device. */
export function accountsWithTasksOnThisDevice(
  googleAccountManager: GoogleAccountManager,
): GoogleAccount[] {
  return googleAccountManager.connectedAccounts.filter(
    (account) =>
      featuresFullyGrantedByScopes(account.grantedScopes).includes("tasks") &&
      googleAccountManager.isSignedInOnThisDevice(account.id),
  );
}

/**
 * The account a note's task belongs to: its `google-account`, else for new
 * tasks the default account, else the only account with Tasks access.
 */
export function tasksAccountForNote({
  googleAccountManager,
  settings,
  accountEmail,
}: {
  googleAccountManager: GoogleAccountManager;
  settings: GoogleTasksSettings;
  /** The note's `google-account`, if any. */
  accountEmail: string | undefined;
}): GoogleAccount | undefined {
  const accounts = accountsWithTasksOnThisDevice(googleAccountManager);
  const wantedEmail = accountEmail?.trim() || settings.tasksDefaultAccountEmail;
  if (wantedEmail) {
    return accounts.find(
      ({ email }) => email.toLowerCase() === wantedEmail.toLowerCase(),
    );
  }
  return accounts.length === 1 ? accounts[0] : undefined;
}

export function googleTasksClientForAccount({
  googleAccountManager,
  account,
}: {
  googleAccountManager: GoogleAccountManager;
  account: GoogleAccount;
}): GoogleTasksClient {
  return new GoogleTasksClient({
    getValidAccessToken: () =>
      googleAccountManager.getValidAccessToken(account.id),
  });
}
