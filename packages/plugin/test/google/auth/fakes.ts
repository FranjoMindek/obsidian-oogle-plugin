import { vi } from "vitest";
import { openUrlInSystemBrowser } from "../../../src/obsidian/browser.ts";
import { postUrlEncodedForm } from "../../../src/obsidian/url-encoded-form.ts";
import { encodeBase64Url } from "../../../src/shared/base64url.ts";
import type {
  JsonHttpResponse,
  PostUrlEncodedForm,
} from "../../../src/shared/types.ts";

export function unsignedIdTokenWithClaims(
  claims: Record<string, unknown>,
): string {
  const encode = (value: unknown) =>
    encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  return `${encode({ alg: "none" })}.${encode(claims)}.`;
}

export interface RecordedPost {
  url: string;
  body: Record<string, string>;
}

/**
 * Answers `postUrlEncodedForm` with queued responses and records what was
 * sent. The test file must `vi.mock` `src/obsidian/url-encoded-form.ts`.
 */
export function answerPostsWith(...responses: JsonHttpResponse[]): {
  sent: RecordedPost[];
} {
  const sent: RecordedPost[] = [];
  answerPostsUsing((url, body) => {
    sent.push({ url, body: Object.fromEntries(body) });
    const response = responses.shift();
    if (!response) throw new Error(`Unexpected post to ${url}`);
    return Promise.resolve(response);
  });
  return { sent };
}

/** The test file must `vi.mock` `src/obsidian/url-encoded-form.ts`. */
export function answerPostsUsing(post: PostUrlEncodedForm): void {
  vi.mocked(postUrlEncodedForm).mockImplementation(post);
}

/**
 * URLs passed to `openUrlInSystemBrowser`, oldest first. The test file must
 * `vi.mock` `src/obsidian/system-browser.ts`.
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
