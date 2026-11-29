import type {
  GoogleSignInFlow,
  SignInCallbackParams,
  SignInStartRequest,
} from "../auth/sign-in/google-sign-in-flow.ts";
import type { GoogleAuthTokenManager } from "../auth/tokens/google-auth-token-manager.ts";
import {
  type GoogleFeature,
  featuresFullyGrantedByScopes,
} from "../google-features.ts";
import type { GoogleAccount, GoogleAccountSettings } from "./google-account.ts";
import { signInErrorNotice, signInSuccessNotice } from "./sign-in-notices.ts";

/**
 * Connected Google accounts and their tokens. Features ask it for access
 * tokens, the settings tab drives connecting and disconnecting.
 */
export class GoogleAccountManager {
  private readonly settings: GoogleAccountSettings;
  private readonly signInFlow: GoogleSignInFlow;
  private readonly authTokenManager: GoogleAuthTokenManager;

  private readonly accountsChangedListeners = new Set<() => void>();

  private readonly saveSettings: () => Promise<void>;
  private readonly showNotice: (message: string) => void;

  constructor({
    settings,
    signInFlow,
    authTokenManager,
    saveSettings,
    showNotice,
  }: {
    settings: GoogleAccountSettings;
    signInFlow: GoogleSignInFlow;
    authTokenManager: GoogleAuthTokenManager;
    saveSettings: () => Promise<void>;
    showNotice: (message: string) => void;
  }) {
    this.settings = settings;
    this.signInFlow = signInFlow;
    this.authTokenManager = authTokenManager;
    this.saveSettings = saveSettings;
    this.showNotice = showNotice;
    this.authTokenManager.onRefreshTokenRevoked((accountId) =>
      this.notifyRefreshTokenRevoked(accountId),
    );
  }

  get connectedAccounts(): readonly GoogleAccount[] {
    return this.settings.accounts;
  }

  public getValidAccessToken(accountId: string): Promise<string> {
    return this.authTokenManager.getValidAccessToken(accountId);
  }

  public isSignedInOnThisDevice(accountId: string): boolean {
    return this.authTokenManager.hasRefreshTokenOnThisDevice(accountId);
  }

  public connectNewAccount(
    requestedFeatures: readonly GoogleFeature[],
  ): Promise<void> {
    return this.openGoogleSignIn({ requestedFeatures });
  }

  public signInAgain(account: GoogleAccount): Promise<void> {
    return this.openGoogleSignIn({
      requestedFeatures: featuresFullyGrantedByScopes(account.grantedScopes),
      loginHintEmail: account.email,
    });
  }

  /** Google keeps the scopes granted before. */
  public requestFeatureAccess(
    account: GoogleAccount,
    feature: GoogleFeature,
  ): Promise<void> {
    return this.openGoogleSignIn({
      requestedFeatures: [feature],
      loginHintEmail: account.email,
    });
  }

  public async completeSignInFromCallback(
    callback: SignInCallbackParams,
  ): Promise<void> {
    try {
      const result = await this.signInFlow.completeSignInFromCallback(callback);
      const previous = this.connectedAccounts.find(
        ({ id }) => id === result.accountId,
      );
      this.authTokenManager.storeTokensFromSignIn(
        result.accountId,
        result.tokens,
      );
      await this.saveAccount({
        id: result.accountId,
        email: result.email,
        grantedScopes: result.tokens.grantedScopes,
      });
      this.showNotice(
        signInSuccessNotice({
          email: result.email,
          isNewAccount: previous === undefined,
          deniedFeatures: result.deniedFeatures,
        }),
      );
    } catch (error) {
      console.error("Oogle: Google sign in failed", error);
      this.showNotice(signInErrorNotice(error));
    }
  }

  public async disconnectAccount(accountId: string): Promise<void> {
    await this.revokeAccessAndNotifyOnFailure(accountId);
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

  private async revokeAccessAndNotifyOnFailure(
    accountId: string,
  ): Promise<void> {
    try {
      await this.authTokenManager.revokeAtGoogleAndDeleteTokensOnThisDevice(
        accountId,
      );
    } catch {
      // Tokens are already gone locally. Access can be removed in the Google account.
      this.showNotice(
        "Couldn't reach Google. Remove Oogle's access in your Google account settings.",
      );
    }
  }

  private async openGoogleSignIn(request: SignInStartRequest): Promise<void> {
    try {
      await this.signInFlow.openGoogleConsentScreen(request);
    } catch (error) {
      console.error("Oogle: couldn't start Google sign in", error);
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
