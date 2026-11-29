import { afterEach, describe, expect, it, vi } from "vitest";
import type { GoogleOAuthConfig } from "../../../../src/google/auth/google-oauth-config.ts";
import { GoogleSignInFlow } from "../../../../src/google/auth/sign-in/google-sign-in-flow.ts";
import { s256CodeChallengeForVerifier } from "../../../../src/google/auth/sign-in/pkce.ts";
import { GoogleTokenClient } from "../../../../src/google/auth/tokens/google-token-client.ts";
import { GOOGLE_FEATURE_SCOPES } from "../../../../src/google/google-features.ts";
import {
  answerPostsWith,
  unsignedIdTokenWithClaims,
  urlsOpenedInSystemBrowser,
} from "../fakes.ts";

vi.mock("../../../../src/obsidian/url-encoded-form.ts");
vi.mock("../../../../src/obsidian/system-browser.ts");

describe("GoogleSignInFlow", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens Google and completes with the matching verifier", async () => {
    const { sent } = answerPostsWith({
      status: 200,
      json: {
        access_token: "a1",
        expires_in: 3600,
        refresh_token: "r1",
        scope: ["openid", "email", ...GOOGLE_FEATURE_SCOPES.tasks].join(" "),
        id_token: unsignedIdTokenWithClaims({
          sub: "123",
          email: "ada@example.com",
          iss: "https://accounts.google.com",
          aud: CONFIG.googleClientId,
          exp: Math.floor(Date.now() / 1000) + 3600,
        }),
      },
    });
    const { signIn } = setup();

    await signIn.openConsentScreen({
      requestedFeatures: ["tasks", "calendar"],
    });
    const authorizeUrl = new URL(urlsOpenedInSystemBrowser()[0] ?? "");
    const state = authorizeUrl.searchParams.get("state") ?? "";
    const result = await signIn.exchangeCallbackForTokens({
      code: "c1",
      state,
    });

    expect(result).toMatchObject({
      accountId: "123",
      email: "ada@example.com",
      deniedFeatures: ["calendar"],
    });
    const verifier = sent[0]?.body["code_verifier"] ?? "";
    expect(await s256CodeChallengeForVerifier(verifier)).toBe(
      authorizeUrl.searchParams.get("code_challenge"),
    );
    expect(sent[0]?.body["redirect_uri"]).toBe("https://auth.example/callback");
  });

  it("accepts a state only once", async () => {
    const { signIn } = setup();
    await signIn.openConsentScreen({ requestedFeatures: [] });
    const state =
      new URL(urlsOpenedInSystemBrowser()[0] ?? "").searchParams.get("state") ??
      "";

    await expect(
      signIn.exchangeCallbackForTokens({ error: "access_denied", state }),
    ).rejects.toThrow("access_denied");
    await expect(
      signIn.exchangeCallbackForTokens({ code: "c1", state }),
    ).rejects.toThrow("unknown_state");
  });

  it("rejects an expired sign in", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(0);
    const { signIn } = setup();
    await signIn.openConsentScreen({ requestedFeatures: [] });
    const state =
      new URL(urlsOpenedInSystemBrowser()[0] ?? "").searchParams.get("state") ??
      "";

    vi.setSystemTime(11 * 60_000);
    await expect(
      signIn.exchangeCallbackForTokens({ code: "c1", state }),
    ).rejects.toThrow("unknown_state");
  });

  it("refuses to start without a client id", async () => {
    const signIn = new GoogleSignInFlow({
      oauthConfig: { ...CONFIG, googleClientId: "" },
      tokenClient: new GoogleTokenClient({
        tokenEndpointUrl: TOKEN_ENDPOINT_URL,
      }),
    });
    await expect(
      signIn.openConsentScreen({ requestedFeatures: [] }),
    ).rejects.toThrow("not_configured");
  });
});

function setup() {
  const signIn = new GoogleSignInFlow({
    oauthConfig: CONFIG,
    tokenClient: new GoogleTokenClient({
      tokenEndpointUrl: TOKEN_ENDPOINT_URL,
    }),
  });
  return { signIn };
}

const CONFIG: GoogleOAuthConfig = {
  googleClientId: "client-id",
  oauthClientUrl: "https://auth.example",
};
const TOKEN_ENDPOINT_URL = "https://auth.example/token";
