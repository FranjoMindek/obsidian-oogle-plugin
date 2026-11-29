import {
  type GoogleTokenClient,
  type GoogleTokenResponse,
} from "./google-token-client.ts";
import type { GoogleRefreshTokenStore } from "./refresh-token-store.ts";
import { GoogleAuthError } from "../google-auth-error.ts";

export class GoogleSignInRequiredError extends Error {
  readonly accountId: string;

  constructor(accountId: string) {
    super(`Account ${accountId} needs to sign in on this device.`);
    this.name = "SignInRequiredError";
    this.accountId = accountId;
  }
}

/**
 * Hands out access tokens per account. Tokens live in memory and are
 * refreshed shortly before they expire. Concurrent callers share a refresh.
 */
export interface GoogleAccessTokenProviderDependencies {
  tokenClient: GoogleTokenClient;
  refreshTokenStore: GoogleRefreshTokenStore;
  /** Google rejected the stored refresh token, so the user must sign in again. */
  onRefreshTokenRevoked: (accountId: string) => void;
  nowEpochMs?: (() => number) | undefined;
}

export class GoogleAccessTokenProvider {
  private readonly cachedAccessTokensByAccountId = new Map<
    string,
    CachedAccessToken
  >();
  private readonly inFlightRefreshesByAccountId = new Map<
    string,
    Promise<string>
  >();

  private readonly tokenClient: GoogleTokenClient;
  private readonly refreshTokenStore: GoogleRefreshTokenStore;
  private readonly onRefreshTokenRevoked: (accountId: string) => void;
  private readonly nowEpochMs: () => number;

  constructor(dependencies: GoogleAccessTokenProviderDependencies) {
    this.tokenClient = dependencies.tokenClient;
    this.refreshTokenStore = dependencies.refreshTokenStore;
    this.onRefreshTokenRevoked = dependencies.onRefreshTokenRevoked;
    this.nowEpochMs = dependencies.nowEpochMs ?? Date.now;
  }

  async getValidAccessToken(accountId: string): Promise<string> {
    const cached = this.cachedAccessTokensByAccountId.get(accountId);
    if (
      cached &&
      cached.expiresAtEpochMs - REFRESH_ACCESS_TOKEN_BEFORE_EXPIRY_MS >
        this.nowEpochMs()
    ) {
      return cached.accessToken;
    }
    const pending = this.inFlightRefreshesByAccountId.get(accountId);
    if (pending) return pending;

    const refresh = this.refreshAccessTokenWithStoredRefreshToken(
      accountId,
    ).finally(() => this.inFlightRefreshesByAccountId.delete(accountId));
    this.inFlightRefreshesByAccountId.set(accountId, refresh);
    return refresh;
  }

  hasRefreshTokenOnThisDevice(accountId: string): boolean {
    return this.refreshTokenStore.getRefreshToken(accountId) !== null;
  }

  storeTokensFromGoogle(
    accountId: string,
    tokenResponse: GoogleTokenResponse,
  ): void {
    if (tokenResponse.refreshToken)
      this.refreshTokenStore.saveRefreshToken(
        accountId,
        tokenResponse.refreshToken,
      );
    this.cachedAccessTokensByAccountId.set(accountId, {
      accessToken: tokenResponse.accessToken,
      expiresAtEpochMs: tokenResponse.accessTokenExpiresAtEpochMs,
    });
  }

  deleteTokensOnThisDevice(accountId: string): void {
    this.cachedAccessTokensByAccountId.delete(accountId);
    this.refreshTokenStore.clearRefreshToken(accountId);
  }

  private async refreshAccessTokenWithStoredRefreshToken(
    accountId: string,
  ): Promise<string> {
    const refreshToken = this.refreshTokenStore.getRefreshToken(accountId);
    if (!refreshToken) throw new GoogleSignInRequiredError(accountId);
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
        this.onRefreshTokenRevoked(accountId);
        throw new GoogleSignInRequiredError(accountId);
      }
      throw error;
    }
  }
}

interface CachedAccessToken {
  accessToken: string;
  expiresAtEpochMs: number;
}

const REFRESH_ACCESS_TOKEN_BEFORE_EXPIRY_MS = 60_000;
