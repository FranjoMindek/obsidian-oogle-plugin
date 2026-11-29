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

/** Answers posts with queued responses and records what was sent. */
export function fakePostUrlEncodedForm(...responses: JsonHttpResponse[]): {
  post: PostUrlEncodedForm;
  sent: RecordedPost[];
} {
  const sent: RecordedPost[] = [];
  const post: PostUrlEncodedForm = (url, body) => {
    sent.push({ url, body: Object.fromEntries(body) });
    const response = responses.shift();
    if (!response) throw new Error(`Unexpected post to ${url}`);
    return Promise.resolve(response);
  };
  return { post, sent };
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
