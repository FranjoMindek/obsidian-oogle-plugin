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
  private readonly secretStorage: ObsidianSecretStorage;

  constructor(secrets: ObsidianSecretStorage) {
    this.secretStorage = secrets;
  }

  getRefreshToken(accountId: string): string | null {
    return (
      this.secretStorage.getSecret(refreshTokenSecretId(accountId)) || null
    );
  }

  saveRefreshToken(accountId: string, refreshToken: string): void {
    this.secretStorage.setSecret(refreshTokenSecretId(accountId), refreshToken);
  }

  /** Secret storage has no delete, so the secret is blanked. */
  clearRefreshToken(accountId: string): void {
    this.secretStorage.setSecret(refreshTokenSecretId(accountId), "");
  }
}

export function refreshTokenSecretId(accountId: string): string {
  const safeId = accountId.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  return `oogle-google-refresh-${safeId}`;
}
