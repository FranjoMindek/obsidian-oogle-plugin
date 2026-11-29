import { describe, expect, it } from "vitest";
import {
  buildGoogleConsentScreenUrl,
  type GoogleConsentScreenUrlOptions,
} from "../../../../src/google/auth/sign-in/google-consent-screen-url.ts";

describe("buildGoogleConsentScreenUrl", () => {
  it("requests an offline, incremental code with PKCE", () => {
    const url = new URL(buildGoogleConsentScreenUrl(OPTIONS));
    expect(url.origin + url.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "client-id",
      redirect_uri: "https://auth.example/callback",
      response_type: "code",
      scope: "openid email",
      state: "state",
      code_challenge: "challenge",
      code_challenge_method: "S256",
      access_type: "offline",
      include_granted_scopes: "true",
      prompt: "consent select_account",
    });
  });

  it("skips the account chooser for a known account", () => {
    const url = new URL(
      buildGoogleConsentScreenUrl({
        ...OPTIONS,
        loginHintEmail: "ada@example.com",
      }),
    );
    expect(url.searchParams.get("login_hint")).toBe("ada@example.com");
    expect(url.searchParams.get("prompt")).toBe("consent");
  });
});

const OPTIONS: GoogleConsentScreenUrlOptions = {
  googleAuthorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
  googleClientId: "client-id",
  authWorkerCallbackUrl: "https://auth.example/callback",
  requestedScopes: ["openid", "email"],
  state: "state",
  codeChallenge: "challenge",
};
