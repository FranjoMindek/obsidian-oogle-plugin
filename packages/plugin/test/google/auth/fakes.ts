import { vi } from "vitest";
import { openUrlInSystemBrowser } from "../../../src/obsidian/browser.ts";
import { encodeBase64Url } from "../../../src/shared/base64url.ts";

export function unsignedIdTokenWithClaims(
  claims: Record<string, unknown>,
): string {
  const encode = (value: unknown) =>
    encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  return `${encode({ alg: "none" })}.${encode(claims)}.`;
}

/**
 * URLs passed to `openUrlInSystemBrowser`, oldest first. The test file must
 * `vi.mock` `src/obsidian/browser.ts`.
 */
export function urlsOpenedInSystemBrowser(): string[] {
  return vi.mocked(openUrlInSystemBrowser).mock.calls.map(([url]) => url);
}

export class InMemorySecretStorage {
  readonly secrets = new Map<string, string>();

  getSecret(id: string): string | null {
    return this.secrets.get(id) ?? null;
  }

  setSecret(id: string, secret: string): void {
    this.secrets.set(id, secret);
  }
}
