import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeIdTokenClaims } from "../../../../src/google/auth/sign-in/google-id-token.ts";
import { unsignedIdTokenWithClaims } from "../fakes.ts";

describe("decodeIdTokenClaims", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW_SECONDS * 1000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads sub and email from a valid Google token", () => {
    expect(decode(VALID_CLAIMS)).toEqual({
      sub: "123",
      email: "ada@example.com",
    });
  });

  it("accepts the issuer without https", () => {
    expect(decode({ ...VALID_CLAIMS, iss: "accounts.google.com" }).sub).toBe(
      "123",
    );
  });

  it("tolerates a slightly slow device clock", () => {
    const expiredOneMinuteAgo = NOW_SECONDS - 60;
    expect(decode({ ...VALID_CLAIMS, exp: expiredOneMinuteAgo }).sub).toBe(
      "123",
    );
  });

  it.each([
    ["an empty token", ""],
    ["a token without JSON", "a.b.c"],
    ["a numeric sub", unsignedIdTokenWithClaims({ ...VALID_CLAIMS, sub: 1 })],
  ])("rejects %s", (_name, idToken) => {
    expect(() =>
      decodeIdTokenClaims({
        idToken: idToken,
        expectedGoogleClientId: CLIENT_ID,
      }),
    ).toThrow("invalid_id_token");
  });

  it.each([
    ["another issuer", { iss: "https://evil.example" }, "issuer isn't Google"],
    ["another client", { aud: "other-client" }, "issued for another client"],
    ["an expired token", { exp: NOW_SECONDS - 3600 }, "ID token expired"],
    ["a missing expiry", { exp: undefined }, "expiry is missing"],
    [
      "a missing email",
      { email: undefined },
      "missing the account id or email",
    ],
  ])("rejects %s", (_name, override, message) => {
    expect(() => decode({ ...VALID_CLAIMS, ...override })).toThrow(message);
  });
});

function decode(claims: Record<string, unknown>) {
  return decodeIdTokenClaims({
    idToken: unsignedIdTokenWithClaims(claims),
    expectedGoogleClientId: CLIENT_ID,
  });
}

const CLIENT_ID = "client-id";
const NOW_SECONDS = 1_800_000_000;
const VALID_CLAIMS = {
  sub: "123",
  email: "ada@example.com",
  iss: "https://accounts.google.com",
  aud: CLIENT_ID,
  exp: NOW_SECONDS + 3600,
};
