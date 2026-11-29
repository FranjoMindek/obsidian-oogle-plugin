import { decodeBase64Url } from "../../../shared/base64url.ts";
import { GoogleAuthError } from "../google-auth-error.ts";

export interface GoogleIdTokenClaims {
  /** Stable Google account id. */
  sub: string;
  email: string;
}

// TODO: Consider verifying the signature against Google's JWKS keys.
/**
 * Reads the claims and checks that the token was issued by Google, for our
 * client, and hasn't expired.
 */
export function decodeIdTokenClaims({
  idToken: idToken,
  expectedGoogleClientId,
}: {
  idToken: string;
  expectedGoogleClientId: string;
}): GoogleIdTokenClaims {
  // ID token is a JWT token.
  const [_header, payload, _signature] = idToken.split(".");
  const claims = decodeIdTokenPayload(payload);

  assertIssuedByGoogle({ claims });
  assertIssuedForClient({ claims, expectedGoogleClientId });
  assertNotExpired({ claims });

  return parseAccountClaims({ claims });
}

function decodeIdTokenPayload(
  idTokenPayload: string | undefined,
): Record<string, unknown> {
  if (!idTokenPayload) {
    throw invalidIdTokenError("ID token payload is missing.");
  }
  try {
    const claims: unknown = JSON.parse(
      new TextDecoder().decode(decodeBase64Url(idTokenPayload)),
    );
    if (typeof claims !== "object" || claims === null) throw new Error();
    return claims as Record<string, unknown>;
  } catch {
    throw invalidIdTokenError("Can't decode the ID token payload.");
  }
}

function assertIssuedByGoogle({
  claims,
}: {
  claims: Record<string, unknown>;
}): void {
  const { iss } = claims;
  if (typeof iss !== "string" || !GOOGLE_ISSUERS.includes(iss)) {
    throw invalidIdTokenError("ID token issuer isn't Google.");
  }
}

function assertIssuedForClient({
  claims,
  expectedGoogleClientId,
}: {
  claims: Record<string, unknown>;
  expectedGoogleClientId: string;
}): void {
  if (claims["aud"] !== expectedGoogleClientId) {
    throw invalidIdTokenError("ID token was issued for another client.");
  }
}

function assertNotExpired({
  claims,
}: {
  claims: Record<string, unknown>;
}): void {
  const { exp: expiresAtEpochSeconds } = claims;
  if (typeof expiresAtEpochSeconds !== "number") {
    throw invalidIdTokenError("ID token expiry is missing.");
  }
  const expiresAtEpochMs = expiresAtEpochSeconds * 1000;
  if (expiresAtEpochMs + CLOCK_SKEW_ALLOWANCE_MS < Date.now()) {
    throw invalidIdTokenError("ID token expired.");
  }
}

function parseAccountClaims({
  claims,
}: {
  claims: Record<string, unknown>;
}): GoogleIdTokenClaims {
  const { sub, email } = claims;
  if (typeof sub !== "string" || typeof email !== "string") {
    throw invalidIdTokenError("ID token is missing the account id or email.");
  }
  return { sub, email };
}

function invalidIdTokenError(description: string): GoogleAuthError {
  return new GoogleAuthError("invalid_id_token", description);
}

/** Google documents both forms. */
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
/** 5 minute tolerance. */
const CLOCK_SKEW_ALLOWANCE_MS = 5 * 60 * 1_000;
