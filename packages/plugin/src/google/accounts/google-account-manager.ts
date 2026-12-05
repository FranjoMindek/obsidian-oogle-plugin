import { reportFailure } from "../../obsidian/report-failure.ts";
import type { HttpClient } from "../../shared/types.ts";
import {
  type GoogleOAuthConfig,
  tokenEndpointUrl,
} from "../auth/google-oauth-config.ts";
import {
  GoogleSignInFlow,
  type SignInCallbackParams,
  type SignInStartRequest,
} from "../auth/sign-in/google-sign-in-flow.ts";
import { GoogleAuthTokenManager } from "../auth/tokens/google-auth-token-manager.ts";
import { GoogleTokenClient } from "../auth/tokens/google-token-client.ts";
import {
  GoogleRefreshTokenStore,
  type ObsidianSecretStorage,
} from "../auth/tokens/refresh-token-store.ts";
import { withAccessToken } from "../google-api.ts";
import {
  GOOGLE_FEATURES,
  type GoogleFeature,
  featuresFullyGrantedByScopes,
} from "../google-features.ts";
import type { GoogleAccount, GoogleAccountSettings } from "./google-account.ts";
import { signInErrorNotice, signInSuccessNotice } from "./sign-in-notices.ts";

export type { SignInCallbackParams };

/** An account a feature can call Google as, on this device. */
export interface AuthorizedGoogleAccount {
  id: string;
  email: string;
  /** Sends the account's access token, refreshed when needed. */
  http: HttpClient;
}

export type GoogleFeatureAccess = "ready" | "not-granted" | "sign-in-needed";

/** A connected account, with its sign in on this device and feature access. */
export interface ConnectedGoogleAccount {
  id: string;
  email: string;
  /** Each device signs in on its own; tokens stay in its secret storage. */
  signedInOnThisDevice: boolean;
  access: Record<GoogleFeature, GoogleFeatureAccess>;
}

/**
 * Manages connected Google accounts: sign in, tokens and feature access.
 * Features ask it for accounts they can use, the settings tab lists the
 * connected accounts and drives connecting and disconnecting.
 *
 * Accounts and their granted scopes sync with the vault. Refresh tokens stay
 * in this device's secret storage, so whether an account is signed in is
 * always read from there.
 */
export class GoogleAccountManager {
  private readonly settings: GoogleAccountSettings;
  private readonly http: HttpClient;
  private readonly signInFlow: GoogleSignInFlow;
  private readonly tokenManager: GoogleAuthTokenManager;
  private readonly saveSettings: () => Promise<void>;
  private readonly showNotice: (message: string) => void;
  private readonly changedListeners = new Set<() => void>();

  constructor({
    settings,
    http,
    oauthConfig,
    secretStorage,
    saveSettings,
    showNotice,
  }: {
    settings: GoogleAccountSettings;
    http: HttpClient;
    oauthConfig: GoogleOAuthConfig;
    secretStorage: ObsidianSecretStorage;
    saveSettings: () => Promise<void>;
    showNotice: (message: string) => void;
  }) {
    this.settings = settings;
    this.http = http;
    this.saveSettings = saveSettings;
    this.showNotice = showNotice;

    const tokenClient = new GoogleTokenClient({
      http,
      tokenEndpointUrl: tokenEndpointUrl(oauthConfig),
    });
    this.signInFlow = new GoogleSignInFlow({ oauthConfig, tokenClient });
    this.tokenManager = new GoogleAuthTokenManager({
      tokenClient,
      refreshTokenStore: new GoogleRefreshTokenStore(secretStorage),
    });
    this.tokenManager.onRefreshTokenRevoked((accountId) =>
      this.handleRefreshTokenRevoked(accountId),
    );
  }

  /** Accounts that granted the feature and are signed in on this device. */
  public accountsWithAccessTo(
    feature: GoogleFeature,
  ): AuthorizedGoogleAccount[] {
    return this.connectedAccounts
      .filter(({ access }) => access[feature] === "ready")
      .map(({ id, email }) => ({ id, email, http: this.httpFor(id) }));
  }

  public get connectedAccounts(): readonly ConnectedGoogleAccount[] {
    return this.settings.accounts.map((account) =>
      this.toConnectedAccount(account),
    );
  }

  /** Accounts were added, removed, changed, or lost their sign in. */
  public onAccountsChanged(listener: () => void): () => void {
    this.changedListeners.add(listener);
    return () => this.changedListeners.delete(listener);
  }

  public connectAccount(features: readonly GoogleFeature[]): Promise<void> {
    return this.startSignIn({ requestedFeatures: features });
  }

  /** Asks again for everything the account granted before. */
  public async signInAgain(accountId: string): Promise<void> {
    const account = this.requireAccount(accountId);
    await this.startSignIn({
      requestedFeatures: featuresFullyGrantedByScopes(account.grantedScopes),
      loginHintEmail: account.email,
    });
  }

  /** Google keeps the scopes granted before. */
  public async requestAdditionalFeature(
    accountId: string,
    feature: GoogleFeature,
  ): Promise<void> {
    const account = this.requireAccount(accountId);
    await this.startSignIn({
      requestedFeatures: [feature],
      loginHintEmail: account.email,
    });
  }

  /** Finishes a sign in, from the `obsidian://oogle-auth` callback. */
  public async handleSignInCallback(
    callback: SignInCallbackParams,
  ): Promise<void> {
    try {
      const { accountId, email, tokens, deniedFeatures } =
        await this.signInFlow.exchangeCallbackForTokens(callback);
      this.tokenManager.storeTokensFromSignIn(accountId, tokens);
      const isNewAccount = this.accountById(accountId) === undefined;
      await this.saveAccount({
        id: accountId,
        email,
        grantedScopes: tokens.grantedScopes,
      });
      this.showNotice(
        signInSuccessNotice({ email, isNewAccount, deniedFeatures }),
      );
    } catch (error) {
      reportFailure(error, { action: "Google sign in" });
      this.showNotice(signInErrorNotice(error));
    }
  }

  /** Tokens on this device are deleted even when Google can't be reached. */
  public async disconnectAccount(accountId: string): Promise<void> {
    this.requireAccount(accountId);
    try {
      await this.tokenManager.revokeAtGoogleAndDeleteTokensOnThisDevice(
        accountId,
      );
    } catch {
      this.showNotice(
        "Couldn't reach Google. Remove Oogle's access in your Google account settings.",
      );
    }
    await this.removeAccount(accountId);
  }

  private toConnectedAccount({ id, email, grantedScopes }: GoogleAccount) {
    const signedInOnThisDevice =
      this.tokenManager.hasRefreshTokenOnThisDevice(id);
    const granted = featuresFullyGrantedByScopes(grantedScopes);
    const accessTo = (feature: GoogleFeature): GoogleFeatureAccess => {
      if (!granted.includes(feature)) return "not-granted";
      return signedInOnThisDevice ? "ready" : "sign-in-needed";
    };
    return {
      id,
      email,
      signedInOnThisDevice,
      access: Object.fromEntries(
        GOOGLE_FEATURES.map((feature) => [feature, accessTo(feature)]),
      ) as Record<GoogleFeature, GoogleFeatureAccess>,
    } satisfies ConnectedGoogleAccount;
  }

  private httpFor(accountId: string): HttpClient {
    return withAccessToken(this.http, () =>
      this.tokenManager.getValidAccessToken(accountId),
    );
  }

  private accountById(accountId: string): GoogleAccount | undefined {
    return this.settings.accounts.find(({ id }) => id === accountId);
  }

  private requireAccount(accountId: string): GoogleAccount {
    const account = this.accountById(accountId);
    if (!account) throw new Error(`No Google account with id ${accountId}`);
    return account;
  }

  private async startSignIn(request: SignInStartRequest): Promise<void> {
    try {
      await this.signInFlow.openConsentScreen(request);
    } catch (error) {
      reportFailure(error, { action: "starting Google sign in" });
      this.showNotice(signInErrorNotice(error));
    }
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
    this.notifyChanged();
  }

  private async removeAccount(accountId: string): Promise<void> {
    this.settings.accounts = this.settings.accounts.filter(
      ({ id }) => id !== accountId,
    );
    await this.saveSettings();
    this.notifyChanged();
  }

  /** The token manager already deleted the token on this device. */
  private handleRefreshTokenRevoked(accountId: string): void {
    const account = this.accountById(accountId);
    if (account) {
      this.showNotice(
        `Google access for ${account.email} ended. Sign in again in Oogle settings.`,
      );
    }
    this.notifyChanged();
  }

  private notifyChanged(): void {
    for (const listener of this.changedListeners) listener();
  }
}
