export interface GoogleConsentScreenUrlOptions {
  googleAuthorizeUrl: string;
  googleClientId: string;
  authWorkerCallbackUrl: string;
  requestedScopes: readonly string[];
  state: string;
  codeChallenge: string;
  /** Email of an account being signed in again. */
  loginHintEmail?: string | undefined;
}

export function buildGoogleConsentScreenUrl(
  options: GoogleConsentScreenUrlOptions,
): string {
  const params = new URLSearchParams({
    client_id: options.googleClientId,
    redirect_uri: options.authWorkerCallbackUrl,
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
  if (options.loginHintEmail) params.set("login_hint", options.loginHintEmail);
  return `${options.googleAuthorizeUrl}?${params.toString()}`;
}
