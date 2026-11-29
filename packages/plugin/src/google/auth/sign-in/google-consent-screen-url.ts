import { GOOGLE_AUTHORIZE_URL } from "../../google-urls";

export interface GoogleConsentScreenUrlOptions {
  googleClientId: string;
  oauthRedirectUrl: string;
  requestedScopes: readonly string[];
  state: string;
  codeChallenge: string;
  /** Email of an account being signed in again. */
  loginHintEmail?: string | undefined;
}

export function buildGoogleConsentScreenUrl(
  options: GoogleConsentScreenUrlOptions,
): string {
  const searchParams = new URLSearchParams({
    client_id: options.googleClientId,
    redirect_uri: options.oauthRedirectUrl,
    response_type: "code",
    scope: options.requestedScopes.join(" "),
    state: options.state,
    code_challenge: options.codeChallenge,
    code_challenge_method: "S256",
    access_type: "offline",
    include_granted_scopes: "true",
    // Consent makes Google return a refresh token on every sign in.
    prompt: options.loginHintEmail ? "consent" : "consent select_account",
  });

  if (options.loginHintEmail) {
    searchParams.set("login_hint", options.loginHintEmail);
  }

  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.search = searchParams.toString();
  return url.toString();
}
