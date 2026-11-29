export interface GoogleOAuthConfig {
  googleClientId: string;
  oauthClientUrl: string;
}

export function isGoogleOAuthConfigured(config: GoogleOAuthConfig): boolean {
  return config.googleClientId !== "" && config.oauthClientUrl !== "";
}

export function oauthRedirectUrl(config: GoogleOAuthConfig): string {
  return `${config.oauthClientUrl}/callback`;
}

export function tokenEndpointUrl(config: GoogleOAuthConfig): string {
  return `${config.oauthClientUrl}/token`;
}

/** Deployment values come from `.env` or the environment at build time. */
export function parseGoogleOAuthConfig(env: ImportMetaEnv): GoogleOAuthConfig {
  return {
    googleClientId: env.VITE_GOOGLE_CLIENT_ID ?? "",
    oauthClientUrl: (env.VITE_OAUTH_CLIENT_URL ?? "").replace(/\/+$/, ""),
  };
}
