import { s256CodeChallengeForVerifier } from "../../../src/google/auth/sign-in/pkce.ts";
import { unsignedIdTokenWithClaims } from "../auth/fakes.ts";

export interface ConsentChoice {
  email: string;
  /** Scopes the user unticks on the consent screen. */
  untick?: readonly string[] | undefined;
  deny?: boolean | undefined;
}

/** Test double for Google's consent screen, token and revoke endpoints. */
export class StubGoogle {
  private readonly grantedScopes = new Map<string, Set<string>>();
  private readonly codes = new Map<string, PendingCode>();
  private readonly refreshTokens = new Map<string, string>();
  private issued = 0;
  /** Google leaves the refresh token out on some sign ins. */
  issueRefreshTokens = true;

  /** Returns the URL Google redirects the browser to. */
  consent(authorizeUrl: URL, choice: ConsentChoice): URL {
    const params = authorizeUrl.searchParams;
    const redirect = new URL(params.get("redirect_uri") ?? "");
    redirect.searchParams.set("state", params.get("state") ?? "");
    if (choice.deny) {
      redirect.searchParams.set("error", "access_denied");
      return redirect;
    }
    const scopes = this.scopesOf(choice.email);
    for (const scope of params.get("scope")?.split(" ") ?? []) {
      if (!choice.untick?.includes(scope)) scopes.add(scope);
    }
    const code = this.issue("code");
    this.codes.set(code, {
      email: choice.email,
      codeChallenge: params.get("code_challenge") ?? "",
      redirectUri: redirect.toString().split("?")[0] ?? "",
    });
    redirect.searchParams.set("code", code);
    return redirect;
  }

  async token(body: URLSearchParams): Promise<Response> {
    if (body.get("client_secret") !== STUB_CLIENT_SECRET) {
      return oauthError("invalid_client", 401);
    }
    const email =
      body.get("grant_type") === "authorization_code"
        ? await this.redeemCode(body)
        : this.refreshTokens.get(body.get("refresh_token") ?? "");
    if (!email) return oauthError("invalid_grant", 400);

    const refreshToken = this.issue("refresh");
    this.refreshTokens.set(refreshToken, email);
    return Response.json({
      access_token: this.issue("access"),
      expires_in: 3600,
      token_type: "Bearer",
      scope: [...this.scopesOf(email)].join(" "),
      refresh_token: this.issueRefreshTokens ? refreshToken : undefined,
      id_token: unsignedIdTokenWithClaims({
        sub: `sub-${email}`,
        email,
        iss: "https://accounts.google.com",
        aud: body.get("client_id"),
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    });
  }

  /** Like Google, revoking one token ends all access for that user. */
  revoke(token: string): Response {
    const email = this.refreshTokens.get(token);
    if (email) {
      this.grantedScopes.delete(email);
      for (const [other, owner] of this.refreshTokens) {
        if (owner === email) this.refreshTokens.delete(other);
      }
    }
    return new Response(null, { status: 200 });
  }

  private async redeemCode(body: URLSearchParams): Promise<string | undefined> {
    const code = this.codes.get(body.get("code") ?? "");
    this.codes.delete(body.get("code") ?? "");
    if (!code || body.get("redirect_uri") !== code.redirectUri) return;
    const challenge = await s256CodeChallengeForVerifier(
      body.get("code_verifier") ?? "",
    );
    return challenge === code.codeChallenge ? code.email : undefined;
  }

  private scopesOf(email: string): Set<string> {
    const scopes = this.grantedScopes.get(email) ?? new Set<string>();
    this.grantedScopes.set(email, scopes);
    return scopes;
  }

  private issue(kind: string): string {
    this.issued += 1;
    return `${kind}-${this.issued}`;
  }
}

export const STUB_CLIENT_SECRET = "stub-client-secret";

interface PendingCode {
  email: string;
  codeChallenge: string;
  redirectUri: string;
}

function oauthError(error: string, status: number): Response {
  return Response.json({ error }, { status });
}
