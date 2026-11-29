import { decodeBase64Url } from "../../../shared/base64url.ts";
import { GoogleAuthError } from "../google-auth-error.ts";

export interface GoogleIdTokenClaims {
  /** Stable Google account id. */
  sub: string;
  email: string;
}

/**
 * Reads the claims without checking the signature. That is fine for a token
 * received straight from the token endpoint over TLS (OpenID Connect 3.1.3.7).
 */
export function decodeIdTokenClaimsWithoutVerifyingSignature(
  idToken: string,
): GoogleIdTokenClaims {
  const payload = idToken.split(".")[1];
  if (!payload) throw invalidIdTokenError();
  let claims: unknown;
  try {
    claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload)));
  } catch {
    throw invalidIdTokenError();
  }
  const { sub, email } = (claims ?? {}) as Record<string, unknown>;
  if (typeof sub !== "string" || typeof email !== "string") {
    throw invalidIdTokenError();
  }
  return { sub, email };
}

function invalidIdTokenError(): GoogleAuthError {
  return new GoogleAuthError("invalid_id_token", "Can't read the account.");
}
