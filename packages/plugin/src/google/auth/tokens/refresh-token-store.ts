/** The subset of Obsidian's `SecretStorage` this store needs. */
export interface ObsidianSecretStorage {
  getSecret(id: string): string | null;
  setSecret(id: string, secret: string): void;
}

/**
 * Keeps refresh tokens in Obsidian's secret storage.
 * It is per device, so each device signs in on its own.
 */
export class GoogleRefreshTokenStore {
  private readonly obsidianSecretStorage: ObsidianSecretStorage;

  constructor(obsidianSecretStorage: ObsidianSecretStorage) {
    this.obsidianSecretStorage = obsidianSecretStorage;
  }

  getRefreshToken(accountId: string): string | null {
    return (
      this.obsidianSecretStorage.getSecret(refreshTokenSecretId(accountId)) ||
      null
    );
  }

  saveRefreshToken(accountId: string, refreshToken: string): void {
    this.obsidianSecretStorage.setSecret(
      refreshTokenSecretId(accountId),
      refreshToken,
    );
  }

  /** Secret storage has no delete, so the secret is blanked. */
  clearRefreshToken(accountId: string): void {
    this.obsidianSecretStorage.setSecret(refreshTokenSecretId(accountId), "");
  }
}

export function refreshTokenSecretId(accountId: string): string {
  const safeId = accountId.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  return `oogle-google-refresh-${safeId}`;
}
