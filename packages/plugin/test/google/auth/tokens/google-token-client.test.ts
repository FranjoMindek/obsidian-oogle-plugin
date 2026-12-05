import { afterEach, describe, expect, it, vi } from "vitest";
import { GoogleAuthError } from "../../../../src/google/auth/google-auth-error.ts";
import { GoogleTokenClient } from "../../../../src/google/auth/tokens/google-token-client.ts";
import { GOOGLE_REVOKE_URL } from "../../../../src/google/google-urls.ts";
import { FakeHttpClient, formFieldsOf } from "../../fake-http-client.ts";

describe("GoogleTokenClient", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("exchanges a code without client credentials", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_000);
    const fake = new FakeHttpClient().respond("POST", TOKEN_ENDPOINT_URL, {
      status: 200,
      json: {
        access_token: "a1",
        expires_in: 3600,
        refresh_token: "r1",
        scope: "openid email",
        id_token: "id",
      },
    });

    const tokenResponse = await client(fake).exchangeAuthorizationCodeForTokens(
      {
        code: "c",
        codeVerifier: "v",
        oauthRedirectUrl: "https://auth.example/callback",
      },
    );

    expect(tokenResponse).toEqual({
      accessToken: "a1",
      accessTokenExpiresAtEpochMs: 1_000 + 3_600_000,
      refreshToken: "r1",
      grantedScopes: ["openid", "email"],
      idToken: "id",
    });
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]?.accessToken).toBeUndefined();
    expect(formFieldsOf(fake.requests[0])).toEqual({
      grant_type: "authorization_code",
      code: "c",
      code_verifier: "v",
      redirect_uri: "https://auth.example/callback",
    });
  });

  it("turns OAuth errors into GoogleAuthError", async () => {
    const fake = new FakeHttpClient().respond("POST", TOKEN_ENDPOINT_URL, {
      status: 400,
      json: { error: "invalid_grant" },
    });
    const error = await client(fake)
      .refreshAccessToken("r1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GoogleAuthError);
    expect((error as GoogleAuthError).isRefreshTokenRevokedOrExpired).toBe(
      true,
    );
  });

  it("reports non JSON failures by status", async () => {
    const fake = new FakeHttpClient().respond("POST", TOKEN_ENDPOINT_URL, {
      status: 502,
      json: undefined,
    });
    await expect(client(fake).refreshAccessToken("r1")).rejects.toThrow(
      "http_502",
    );
  });

  it("rejects a response without an access token", async () => {
    const fake = new FakeHttpClient().respond("POST", TOKEN_ENDPOINT_URL, {
      status: 200,
      json: { expires_in: 1 },
    });
    await expect(client(fake).refreshAccessToken("r1")).rejects.toThrow(
      "invalid_response",
    );
  });

  it("revokes at Google and ignores already invalid tokens", async () => {
    const fake = new FakeHttpClient().respond("POST", GOOGLE_REVOKE_URL, {
      status: 400,
      json: {},
    });
    await client(fake).revokeRefreshToken("r1");
    expect(formFieldsOf(fake.requests[0])).toEqual({ token: "r1" });
  });
});

function client(fake: FakeHttpClient): GoogleTokenClient {
  return new GoogleTokenClient({
    http: fake.http,
    tokenEndpointUrl: TOKEN_ENDPOINT_URL,
  });
}

const TOKEN_ENDPOINT_URL = "https://auth.example/token";
