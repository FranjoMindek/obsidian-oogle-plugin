/** Google returned an OAuth error, e.g. `invalid_grant` for a revoked token. */
export class GoogleAuthError extends Error {
  readonly oauthErrorCode: string;

  constructor(code: string, description?: string) {
    super(description ? `${code}: ${description}` : code);
    this.name = "GoogleAuthError";
    this.oauthErrorCode = code;
  }

  get isRefreshTokenRevokedOrExpired(): boolean {
    return this.oauthErrorCode === "invalid_grant";
  }
}
