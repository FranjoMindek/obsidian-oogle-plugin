export interface GoogleOAuthConfig {
  googleClientId: string;
  googleAuthorizeUrl: string;
  googleRevokeUrl: string;
  /** Oogle's auth worker. Serves the callback page and the token proxy. */
  authWorkerUrl: string;
}

export function isGoogleOAuthConfigured(config: GoogleOAuthConfig): boolean {
  return config.googleClientId !== "" && config.authWorkerUrl !== "";
}

export function authWorkerCallbackUrl(config: GoogleOAuthConfig): string {
  return `${config.authWorkerUrl}/callback`;
}

export function authWorkerTokenUrl(config: GoogleOAuthConfig): string {
  return `${config.authWorkerUrl}/token`;
}

/** Deployment values come from `.env` or the environment at build time. */
export function parseGoogleOAuthConfig(env: ImportMetaEnv): GoogleOAuthConfig {
  return {
    googleClientId: env.VITE_GOOGLE_CLIENT_ID ?? "",
    googleAuthorizeUrl: GOOGLE_AUTHORIZE_URL,
    googleRevokeUrl: GOOGLE_REVOKE_URL,
    authWorkerUrl: (env.VITE_AUTH_WORKER_URL ?? "").replace(/\/+$/, ""),
  };
}

const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
