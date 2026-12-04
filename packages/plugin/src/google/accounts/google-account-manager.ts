import type { GoogleAuth } from "../auth/google-auth.ts";
import type {
  SignInCallbackParams,
  SignInStartRequest,
} from "../auth/sign-in/google-sign-in-flow.ts";
import {
  type GoogleFeature,
  featuresFullyGrantedByScopes,
} from "../google-features.ts";
import type { GoogleAccount, GoogleAccountSettings } from "./google-account.ts";
import { signInErrorNotice, signInSuccessNotice } from "./sign-in-notices.ts";
import { reportFailure } from "../../obsidian/report-failure.ts";

/**
 * Connected Google accounts. Features ask it for access tokens, the settings
 * tab drives connecting and disconnecting. OAuth is left to `GoogleAuth`.
 */
export class GoogleAccountManager {
  private readonly settings: GoogleAccountSettings;
  private readonly googleAuth: GoogleAuth;

  private readonly accountsChangedListeners = new Set<() => void>();

  private readonly saveSettings: () => Promise<void>;
  private readonly showNotice: (message: string) => void;

  constructor({
    settings,
    googleAuth,
    saveSettings,
    showNotice,
  }: {
    settings: GoogleAccountSettings;
    googleAuth: GoogleAuth;
    saveSettings: () => Promise<void>;
    showNotice: (message: string) => void;
  }) {
    this.settings = settings;
    this.googleAuth = googleAuth;
    this.saveSettings = saveSettings;
    this.showNotice = showNotice;
    this.googleAuth.onRefreshTokenRevoked((accountId) =>
      this.notifyRefreshTokenRevoked(accountId),
    );
  }

  get connectedAccounts(): readonly GoogleAccount[] {
    return this.settings.accounts;
  }

  public getValidAccessToken(accountId: string): Promise<string> {
    return this.googleAuth.getValidAccessToken(accountId);
  }

  public isSignedInOnThisDevice(accountId: string): boolean {
    return this.googleAuth.isSignedInOnThisDevice(accountId);
  }

  public connectNewAccount(
    requestedFeatures: readonly GoogleFeature[],
  ): Promise<void> {
    return this.startSignInAndNotifyOnFailure({ requestedFeatures });
  }

  public signInAgain(account: GoogleAccount): Promise<void> {
    return this.startSignInAndNotifyOnFailure({
      requestedFeatures: featuresFullyGrantedByScopes(account.grantedScopes),
      loginHintEmail: account.email,
    });
  }

  /** Google keeps the scopes granted before. */
  public requestFeatureAccess(
    account: GoogleAccount,
    feature: GoogleFeature,
  ): Promise<void> {
    return this.startSignInAndNotifyOnFailure({
      requestedFeatures: [feature],
      loginHintEmail: account.email,
    });
  }

  public async handleSignInCallback(
    callback: SignInCallbackParams,
  ): Promise<void> {
    try {
      const result = await this.googleAuth.finishSignIn(callback);
      const previous = this.connectedAccounts.find(
        ({ id }) => id === result.accountId,
      );
      await this.saveAccount({
        id: result.accountId,
        email: result.email,
        grantedScopes: result.grantedScopes,
      });
      this.showNotice(
        signInSuccessNotice({
          email: result.email,
          isNewAccount: previous === undefined,
          deniedFeatures: result.deniedFeatures,
        }),
      );
    } catch (error) {
      reportFailure(error, { action: "Google sign in" });
      this.showNotice(signInErrorNotice(error));
    }
  }

  public async disconnectAccount(accountId: string): Promise<void> {
    await this.signOutAndNotifyOnFailure(accountId);
    await this.removeAccount(accountId);
  }

  public onAccountsChanged(listener: () => void): () => void {
    this.accountsChangedListeners.add(listener);
    return () => this.accountsChangedListeners.delete(listener);
  }

  /** Adds a new account at the end, or replaces a known one in place. */
  private async saveAccount(account: GoogleAccount): Promise<void> {
    const accounts = this.settings.accounts;
    const index = accounts.findIndex(({ id }) => id === account.id);
    this.settings.accounts =
      index === -1
        ? [...accounts, account]
        : accounts.map((existing, i) => (i === index ? account : existing));
    await this.saveSettings();
    this.notifyAccountsChangedListeners();
  }

  private async removeAccount(accountId: string): Promise<void> {
    this.settings.accounts = this.settings.accounts.filter(
      ({ id }) => id !== accountId,
    );
    await this.saveSettings();
    this.notifyAccountsChangedListeners();
  }

  private async signOutAndNotifyOnFailure(accountId: string): Promise<void> {
    try {
      await this.googleAuth.signOut(accountId);
    } catch {
      // Tokens are already gone locally. Access can be removed in the Google account.
      this.showNotice(
        "Couldn't reach Google. Remove Oogle's access in your Google account settings.",
      );
    }
  }

  private async startSignInAndNotifyOnFailure(
    request: SignInStartRequest,
  ): Promise<void> {
    try {
      await this.googleAuth.startSignIn(request);
    } catch (error) {
      reportFailure(error, { action: "starting Google sign in" });
      this.showNotice(signInErrorNotice(error));
    }
  }

  private notifyRefreshTokenRevoked(accountId: string): void {
    const account = this.connectedAccounts.find(({ id }) => id === accountId);
    if (account) {
      this.showNotice(
        `Google access for ${account.email} ended. Sign in again in Oogle settings.`,
      );
    }
    this.notifyAccountsChangedListeners();
  }

  private notifyAccountsChangedListeners(): void {
    for (const listener of this.accountsChangedListeners) listener();
  }
}
