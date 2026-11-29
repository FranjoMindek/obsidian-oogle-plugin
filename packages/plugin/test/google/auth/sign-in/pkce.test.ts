import { describe, expect, it } from "vitest";
import {
  s256CodeChallengeForVerifier,
  createPkcePair,
} from "../../../../src/google/auth/sign-in/pkce.ts";

describe("pkce", () => {
  it("matches the RFC 7636 example", async () => {
    expect(
      await s256CodeChallengeForVerifier(
        "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
      ),
    ).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("creates a valid verifier with its challenge", async () => {
    const pair = await createPkcePair();
    expect(pair.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pair.codeChallenge).toBe(
      await s256CodeChallengeForVerifier(pair.codeVerifier),
    );
  });
});
