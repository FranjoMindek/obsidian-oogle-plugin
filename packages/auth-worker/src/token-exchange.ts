export interface GoogleCredentials {
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
}

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export interface TokenExchangeOptions {
  redirectUri: string;
}

/**
 * Adds the client credentials to a token request and forwards it to Google.
 * Only the fields Google needs are forwarded. Nothing is stored or logged.
 */
export async function exchangeToken(
  request: Request,
  credentials: GoogleCredentials,
  options: TokenExchangeOptions,
): Promise<Response> {
  if (!credentials.GOOGLE_CLIENT_ID || !credentials.GOOGLE_CLIENT_SECRET) {
    return oauthError(500, "server_error", "Sign in is not configured.");
  }
  if (!isFormRequest(request)) {
    return oauthError(400, "invalid_request", "Expected a form body.");
  }
  const contentLength = Number(request.headers.get("Content-Length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) {
    return oauthError(413, "invalid_request", "Body too large.");
  }

  const body = new URLSearchParams(await request.text());
  const googleBody = googleTokenRequestBody(
    body,
    credentials,
    options.redirectUri,
  );
  if (googleBody instanceof Response) return googleBody;

  const upstream = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": FORM_CONTENT_TYPE },
    body: googleBody,
  });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "Content-Type":
        upstream.headers.get("Content-Type") ?? "application/json",
      "Cache-Control": "no-store",
    },
  });
}

export function googleTokenRequestBody(
  body: URLSearchParams,
  credentials: GoogleCredentials,
  redirectUri: string,
): URLSearchParams | Response {
  const grantType = body.get("grant_type");
  const fields = grantType ? GRANT_FIELDS[grantType] : undefined;
  if (!grantType || !fields) {
    return oauthError(400, "unsupported_grant_type", "Unsupported grant.");
  }

  const googleBody = new URLSearchParams({
    grant_type: grantType,
    client_id: credentials.GOOGLE_CLIENT_ID,
    client_secret: credentials.GOOGLE_CLIENT_SECRET,
  });
  for (const field of fields) {
    const value = body.get(field);
    if (!value) {
      return oauthError(400, "invalid_request", `Missing ${field}.`);
    }
    googleBody.set(field, value);
  }
  // The redirect URI is always this worker's callback, never client supplied.
  if (grantType === "authorization_code") {
    googleBody.set("redirect_uri", redirectUri);
  }
  return googleBody;
}

function isFormRequest(request: Request): boolean {
  const contentType = request.headers.get("Content-Type") ?? "";
  return contentType.startsWith(FORM_CONTENT_TYPE);
}

function oauthError(
  status: number,
  error: string,
  description: string,
): Response {
  return Response.json(
    { error, error_description: description },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

const FORM_CONTENT_TYPE = "application/x-www-form-urlencoded";
const MAX_BODY_BYTES = 8 * 1024;
const GRANT_FIELDS: Partial<Record<string, readonly string[]>> = {
  authorization_code: ["code", "code_verifier"],
  refresh_token: ["refresh_token"],
};
