import { describe, expect, it, vi } from "vitest";
import {
  GoogleAccessTokenProvider,
  GoogleSignInRequiredError,
} from "../../../../src/google/auth/tokens/google-access-token-provider.ts";
import { GoogleTokenClient } from "../../../../src/google/auth/tokens/google-token-client.ts";
import { GoogleRefreshTokenStore } from "../../../../src/google/auth/tokens/refresh-token-store.ts";
import type { JsonHttpResponse } from "../../../../src/shared/types.ts";
import { fakePostUrlEncodedForm, InMemorySecretStorage } from "../fakes.ts";

describe("GoogleAccessTokenProvider", () => {
  it("reuses a fresh token", async () => {
    const { provider, sent } = setup();
    provider.storeTokensFromGoogle("ada", {
      accessToken: "a1",
      accessTokenExpiresAtEpochMs: 600_000,
      grantedScopes: [],
    });

    expect(await provider.getValidAccessToken("ada")).toBe("a1");
    expect(sent).toEqual([]);
  });

  it("refreshes a token close to expiry once for concurrent callers", async () => {
    const { provider, sent, clock } = setup(tokenResponse("a2"));
    provider.storeTokensFromGoogle("ada", {
      accessToken: "a1",
      accessTokenExpiresAtEpochMs: 30_000,
      refreshToken: "r1",
      grantedScopes: [],
    });
    clock.now = 0;

    const tokens = await Promise.all([
      provider.getValidAccessToken("ada"),
      provider.getValidAccessToken("ada"),
    ]);

    expect(tokens).toEqual(["a2", "a2"]);
    expect(sent).toHaveLength(1);
  });

  it("asks to sign in when there is no refresh token", async () => {
    const { provider } = setup();
    await expect(provider.getValidAccessToken("ada")).rejects.toBeInstanceOf(
      GoogleSignInRequiredError,
    );
  });

  it("forgets a revoked account and reports it", async () => {
    const { provider, secrets, onRefreshTokenRevoked } = setup({
      status: 400,
      json: { error: "invalid_grant" },
    });
    provider.storeTokensFromGoogle("ada", {
      accessToken: "a1",
      accessTokenExpiresAtEpochMs: 0,
      refreshToken: "r1",
      grantedScopes: [],
    });

    await expect(provider.getValidAccessToken("ada")).rejects.toBeInstanceOf(
      GoogleSignInRequiredError,
    );
    expect(onRefreshTokenRevoked).toHaveBeenCalledWith("ada");
    expect(provider.hasRefreshTokenOnThisDevice("ada")).toBe(false);
    expect([...secrets.secrets.values()]).toEqual([""]);
  });

  it("keeps the account on other errors", async () => {
    const { provider } = setup({ status: 503, json: undefined });
    provider.storeTokensFromGoogle("ada", {
      accessToken: "a1",
      accessTokenExpiresAtEpochMs: 0,
      refreshToken: "r1",
      grantedScopes: [],
    });

    await expect(provider.getValidAccessToken("ada")).rejects.toThrow(
      "http_503",
    );
    expect(provider.hasRefreshTokenOnThisDevice("ada")).toBe(true);
  });
});

function setup(...responses: JsonHttpResponse[]) {
  const clock = { now: 0 };
  const { post, sent } = fakePostUrlEncodedForm(...responses);
  const secrets = new InMemorySecretStorage();
  const onRefreshTokenRevoked = vi.fn();
  const provider = new GoogleAccessTokenProvider({
    tokenClient: new GoogleTokenClient({
      urls: TOKEN_CLIENT_URLS,
      postUrlEncodedForm: post,
      nowEpochMs: () => clock.now,
    }),
    refreshTokenStore: new GoogleRefreshTokenStore(secrets),
    onRefreshTokenRevoked,
    nowEpochMs: () => clock.now,
  });
  return { provider, sent, secrets, clock, onRefreshTokenRevoked };
}

function tokenResponse(accessToken: string): JsonHttpResponse {
  return { status: 200, json: { access_token: accessToken, expires_in: 3600 } };
}

const TOKEN_CLIENT_URLS = {
  authWorkerTokenUrl: "https://auth.example/token",
  googleRevokeUrl: "",
};
