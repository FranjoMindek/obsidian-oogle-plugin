import { describe, expect, it } from "vitest";
import { decodeIdTokenClaimsWithoutVerifyingSignature } from "../../../../src/google/auth/sign-in/google-id-token.ts";
import { unsignedIdTokenWithClaims } from "../fakes.ts";

describe("decodeIdTokenClaimsWithoutVerifyingSignature", () => {
  it("reads sub and email", () => {
    expect(
      decodeIdTokenClaimsWithoutVerifyingSignature(
        unsignedIdTokenWithClaims({ sub: "123", email: "ada@example.com" }),
      ),
    ).toEqual({ sub: "123", email: "ada@example.com" });
  });

  it.each(["", "a.b.c", unsignedIdTokenWithClaims({ sub: 1 })])(
    "rejects %s",
    (token) => {
      expect(() => decodeIdTokenClaimsWithoutVerifyingSignature(token)).toThrow(
        "invalid_id_token",
      );
    },
  );
});
