import { GoogleAuthError } from "../google-auth-error.ts";
import {
  type GoogleTokenClient,
  type GoogleTokenResponse,
} from "./google-token-client.ts";
import type { GoogleRefreshTokenStore } from "./refresh-token-store.ts";

export class GoogleSignInRequiredError extends Error {
  readonly accountId: string;

  constructor(accountId: string) {
    super(`Account ${accountId} needs to sign in on this device.`);
    this.name = "SignInRequiredError";
    this.accountId = accountId;
  }
}

/**
 * Manages auth tokens per account.
 *
 * Access tokens live in memory and are refreshed shortly before they expire.
 * Concurrent callers share a refresh.
 *
 * Refresh tokens live in Obsidian's secret storage. Only this class reads or
 * writes them.
 */
export class GoogleAuthTokenManager {
  private readonly cachedAccessTokensByAccountId = new Map<
    string,
    CachedAccessToken
  >();
  private readonly inFlightRefreshesByAccountId = new Map<
    string,
    Promise<string>
  >();

  private readonly refreshTokenRevokedListeners = new Set<
    (accountId: string) => void
  >();

  private readonly tokenClient: GoogleTokenClient;
  private readonly refreshTokenStore: GoogleRefreshTokenStore;

  constructor({
    tokenClient,
    refreshTokenStore,
  }: {
    tokenClient: GoogleTokenClient;
    refreshTokenStore: GoogleRefreshTokenStore;
  }) {
    this.tokenClient = tokenClient;
    this.refreshTokenStore = refreshTokenStore;
  }

  public async getValidAccessToken(accountId: string): Promise<string> {
    const cachedAccessToken = this.cachedAccessTokensByAccountId.get(accountId);
    if (
      cachedAccessToken &&
      cachedAccessToken.expiresAtEpochMs -
        REFRESH_ACCESS_TOKEN_BEFORE_EXPIRY_MS >
        Date.now()
    ) {
      return cachedAccessToken.accessToken;
    }

    const pendingAccessToken = this.inFlightRefreshesByAccountId.get(accountId);
    if (pendingAccessToken) {
      return pendingAccessToken;
    }

    const refreshedAccessToken = this.refreshAccessTokenWithStoredRefreshToken(
      accountId,
    ).finally(() => this.inFlightRefreshesByAccountId.delete(accountId));
    this.inFlightRefreshesByAccountId.set(accountId, refreshedAccessToken);

    return refreshedAccessToken;
  }

  public hasRefreshTokenOnThisDevice(accountId: string): boolean {
    return this.refreshTokenStore.getRefreshToken(accountId) !== null;
  }

  /**
   * Google only sends a refresh token on some sign ins, so one must either
   * come with the response or already be stored on this device.
   */
  public storeTokensFromSignIn(
    accountId: string,
    tokenResponse: GoogleTokenResponse,
  ): void {
    this.assertRefreshTokenAvailable(accountId, tokenResponse);
    this.storeTokensFromGoogle(accountId, tokenResponse);
  }

  /** Access stays revoked locally even when Google can't be reached. */
  public async revokeAtGoogleAndDeleteTokensOnThisDevice(
    accountId: string,
  ): Promise<void> {
    const refreshToken = this.refreshTokenStore.getRefreshToken(accountId);
    try {
      if (refreshToken) {
        await this.tokenClient.revokeRefreshToken(refreshToken);
      }
    } finally {
      this.deleteTokensOnThisDevice(accountId);
    }
  }

  /** Google rejected the stored refresh token, so the user must sign in again. */
  public onRefreshTokenRevoked(
    listener: (accountId: string) => void,
  ): () => void {
    this.refreshTokenRevokedListeners.add(listener);
    return () => this.refreshTokenRevokedListeners.delete(listener);
  }

  private assertRefreshTokenAvailable(
    accountId: string,
    tokenResponse: GoogleTokenResponse,
  ): void {
    if (
      !tokenResponse.refreshToken &&
      !this.hasRefreshTokenOnThisDevice(accountId)
    ) {
      throw new GoogleAuthError("missing_refresh_token");
    }
  }

  private storeTokensFromGoogle(
    accountId: string,
    {
      refreshToken,
      accessToken,
      accessTokenExpiresAtEpochMs,
    }: GoogleTokenResponse,
  ): void {
    if (refreshToken) {
      this.refreshTokenStore.saveRefreshToken(accountId, refreshToken);
    }

    this.cachedAccessTokensByAccountId.set(accountId, {
      accessToken: accessToken,
      expiresAtEpochMs: accessTokenExpiresAtEpochMs,
    });
  }

  private deleteTokensOnThisDevice(accountId: string): void {
    this.cachedAccessTokensByAccountId.delete(accountId);
    this.refreshTokenStore.clearRefreshToken(accountId);
  }

  private async refreshAccessTokenWithStoredRefreshToken(
    accountId: string,
  ): Promise<string> {
    const refreshToken = this.refreshTokenStore.getRefreshToken(accountId);
    if (!refreshToken) {
      throw new GoogleSignInRequiredError(accountId);
    }

    try {
      const tokenResponse =
        await this.tokenClient.refreshAccessToken(refreshToken);
      this.storeTokensFromGoogle(accountId, tokenResponse);

      return tokenResponse.accessToken;
    } catch (error) {
      if (
        error instanceof GoogleAuthError &&
        error.isRefreshTokenRevokedOrExpired
      ) {
        this.deleteTokensOnThisDevice(accountId);
        this.notifyRefreshTokenRevokedListeners(accountId);
        throw new GoogleSignInRequiredError(accountId);
      }
      throw error;
    }
  }

  private notifyRefreshTokenRevokedListeners(accountId: string): void {
    for (const listener of this.refreshTokenRevokedListeners) {
      listener(accountId);
    }
  }
}

interface CachedAccessToken {
  accessToken: string;
  expiresAtEpochMs: number;
}

const REFRESH_ACCESS_TOKEN_BEFORE_EXPIRY_MS = 60 * 1_000;
