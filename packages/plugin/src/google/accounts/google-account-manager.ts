import { GoogleAuthError } from "../auth/google-auth-error.ts";
import type {
  GoogleSignInFlow,
  SignInCallbackParams,
  SignInStartRequest,
} from "../auth/sign-in/google-sign-in-flow.ts";
import { GoogleAccessTokenProvider } from "../auth/tokens/google-access-token-provider.ts";
import { type GoogleTokenClient } from "../auth/tokens/google-token-client.ts";
import type { GoogleRefreshTokenStore } from "../auth/tokens/refresh-token-store.ts";
import {
  type GoogleFeature,
  featuresFullyGrantedByScopes,
} from "../google-features.ts";
import type { GoogleAccount, GoogleAccountSettings } from "./google-account.ts";
import { signInErrorNotice, signInSuccessNotice } from "./sign-in-notices.ts";

export interface GoogleAccountManagerDependencies {
  settings: GoogleAccountSettings;
  signInFlow: GoogleSignInFlow;
  tokenClient: GoogleTokenClient;
  refreshTokenStore: GoogleRefreshTokenStore;
  saveSettings: () => Promise<void>;
  showNotice: (message: string) => void;
}

/**
 * Connected Google accounts and their tokens. Features ask it for access
 * tokens, the settings tab drives connecting and disconnecting.
 */
export class GoogleAccountManager {
  private readonly accountsChangedListeners = new Set<() => void>();
  private readonly dependencies: GoogleAccountManagerDependencies;
  private readonly accessTokens: GoogleAccessTokenProvider;

  constructor(deps: GoogleAccountManagerDependencies) {
    this.dependencies = deps;
    this.accessTokens = new GoogleAccessTokenProvider({
      tokenClient: deps.tokenClient,
      refreshTokenStore: deps.refreshTokenStore,
      onRefreshTokenRevoked: (accountId) =>
        this.notifyRefreshTokenRevoked(accountId),
    });
  }

  get connectedAccounts(): readonly GoogleAccount[] {
    return this.dependencies.settings.accounts;
  }

  getValidAccessToken(accountId: string): Promise<string> {
    return this.accessTokens.getValidAccessToken(accountId);
  }

  isSignedInOnThisDevice(accountId: string): boolean {
    return this.accessTokens.hasRefreshTokenOnThisDevice(accountId);
  }

  connectNewAccount(
    requestedFeatures: readonly GoogleFeature[],
  ): Promise<void> {
    return this.openGoogleSignIn({ requestedFeatures });
  }

  signInAgain(account: GoogleAccount): Promise<void> {
    return this.openGoogleSignIn({
      requestedFeatures: featuresFullyGrantedByScopes(account.grantedScopes),
      loginHintEmail: account.email,
    });
  }

  /** Google keeps the scopes granted before. */
  requestFeatureAccess(
    account: GoogleAccount,
    feature: GoogleFeature,
  ): Promise<void> {
    return this.openGoogleSignIn({
      requestedFeatures: [feature],
      loginHintEmail: account.email,
    });
  }

  async completeSignInFromCallback(
    callback: SignInCallbackParams,
  ): Promise<void> {
    try {
      const result =
        await this.dependencies.signInFlow.completeSignInFromCallback(callback);
      const previous = this.connectedAccounts.find(
        ({ id }) => id === result.accountId,
      );
      if (
        !result.tokens.refreshToken &&
        !this.accessTokens.hasRefreshTokenOnThisDevice(result.accountId)
      ) {
        throw new GoogleAuthError("missing_refresh_token");
      }
      this.accessTokens.storeTokensFromGoogle(result.accountId, result.tokens);
      await this.saveAccount({
        id: result.accountId,
        email: result.email,
        grantedScopes: result.tokens.grantedScopes,
      });
      this.dependencies.showNotice(
        signInSuccessNotice({
          email: result.email,
          isNewAccount: previous === undefined,
          deniedFeatures: result.deniedFeatures,
        }),
      );
    } catch (error) {
      console.error("Oogle: Google sign in failed", error);
      this.dependencies.showNotice(signInErrorNotice(error));
    }
  }

  async disconnectAccount(accountId: string): Promise<void> {
    await this.revokeAtGoogleAndDeleteTokensOnThisDevice(accountId);
    await this.removeAccount(accountId);
  }

  onAccountsChanged(listener: () => void): () => void {
    this.accountsChangedListeners.add(listener);
    return () => this.accountsChangedListeners.delete(listener);
  }

  /** Adds a new account at the end, or replaces a known one in place. */
  private async saveAccount(account: GoogleAccount): Promise<void> {
    const accounts = this.dependencies.settings.accounts;
    const index = accounts.findIndex(({ id }) => id === account.id);
    this.dependencies.settings.accounts =
      index === -1
        ? [...accounts, account]
        : accounts.map((existing, i) => (i === index ? account : existing));
    await this.dependencies.saveSettings();
    this.notifyAccountsChangedListeners();
  }

  private async removeAccount(accountId: string): Promise<void> {
    this.dependencies.settings.accounts =
      this.dependencies.settings.accounts.filter(({ id }) => id !== accountId);
    await this.dependencies.saveSettings();
    this.notifyAccountsChangedListeners();
  }

  private async revokeAtGoogleAndDeleteTokensOnThisDevice(
    accountId: string,
  ): Promise<void> {
    const refreshToken =
      this.dependencies.refreshTokenStore.getRefreshToken(accountId);
    if (refreshToken) {
      try {
        await this.dependencies.tokenClient.revokeRefreshToken(refreshToken);
      } catch {
        // Still remove it locally. Access can be removed in the Google account.
        this.dependencies.showNotice(
          "Couldn't reach Google. Remove Oogle's access in your Google account settings.",
        );
      }
    }
    this.accessTokens.deleteTokensOnThisDevice(accountId);
  }

  private async openGoogleSignIn(request: SignInStartRequest): Promise<void> {
    try {
      await this.dependencies.signInFlow.openGoogleConsentScreen(request);
    } catch (error) {
      console.error("Oogle: couldn't start Google sign in", error);
      this.dependencies.showNotice(signInErrorNotice(error));
    }
  }

  private notifyRefreshTokenRevoked(accountId: string): void {
    const account = this.connectedAccounts.find(({ id }) => id === accountId);
    if (account) {
      this.dependencies.showNotice(
        `Google access for ${account.email} ended. Sign in again in Oogle settings.`,
      );
    }
    this.notifyAccountsChangedListeners();
  }

  private notifyAccountsChangedListeners(): void {
    for (const listener of this.accountsChangedListeners) listener();
  }
}
