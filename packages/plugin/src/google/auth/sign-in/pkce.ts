import { encodeBase64Url } from "../../../shared/base64url.ts";

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
}

/** RFC 7636 verifier and S256 challenge. */
export async function createPkcePair(): Promise<PkcePair> {
  const codeVerifier = randomBase64UrlString(32);
  return {
    codeVerifier,
    codeChallenge: await s256CodeChallengeForVerifier(codeVerifier),
  };
}

export async function s256CodeChallengeForVerifier(
  verifier: string,
): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return encodeBase64Url(new Uint8Array(digest));
}

export function randomBase64UrlString(byteLength: number): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}
