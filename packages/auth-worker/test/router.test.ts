import { afterEach, describe, expect, it, vi } from "vitest";
import { type Env, handleRequest } from "../src/router.ts";
import { GOOGLE_TOKEN_URL } from "../src/token-exchange.ts";

describe("handleRequest", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("GET /callback", () => {
    it("forwards only code, state and error to Obsidian", async () => {
      const response = await handleRequest(
        new Request(
          `${ORIGIN}/callback?code=abc&state=xyz&scope=email&authuser=0`,
        ),
        ENV,
      );
      const html = await response.text();

      expect(response.status).toBe(200);
      expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
      expect(html).toContain(
        'href="obsidian://oogle-auth?code=abc&amp;state=xyz"',
      );
      expect(html).not.toContain("authuser");
    });

    it("escapes values in the page", async () => {
      const response = await handleRequest(
        new Request(`${ORIGIN}/callback?state=%22%3E%3Cscript%3E`),
        ENV,
      );
      expect(await response.text()).not.toContain("<script>");
    });

    it("tells the user when sign in failed", async () => {
      const response = await handleRequest(
        new Request(`${ORIGIN}/callback?error=access_denied&state=xyz`),
        ENV,
      );
      expect(await response.text()).toContain("didn't finish");
    });
  });

  describe("POST /token", () => {
    it("adds credentials and the redirect URI to a code exchange", async () => {
      const upstream = stubGoogle(
        Response.json({ access_token: "token" }, { status: 200 }),
      );

      const response = await postToken({
        grant_type: "authorization_code",
        code: "abc",
        code_verifier: "verifier",
        redirect_uri: "https://evil.example/callback",
        client_secret: "attacker",
      });

      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({ access_token: "token" });
      expect(upstream.url).toBe(GOOGLE_TOKEN_URL);
      expect(Object.fromEntries(upstream.body)).toEqual({
        grant_type: "authorization_code",
        client_id: "client-id",
        client_secret: "client-secret",
        code: "abc",
        code_verifier: "verifier",
        redirect_uri: `${ORIGIN}/callback`,
      });
    });

    it("forwards a refresh", async () => {
      const upstream = stubGoogle(Response.json({ access_token: "token" }));

      await postToken({ grant_type: "refresh_token", refresh_token: "r1" });

      expect(Object.fromEntries(upstream.body)).toEqual({
        grant_type: "refresh_token",
        client_id: "client-id",
        client_secret: "client-secret",
        refresh_token: "r1",
      });
    });

    it("passes Google errors through", async () => {
      stubGoogle(Response.json({ error: "invalid_grant" }, { status: 400 }));

      const response = await postToken({
        grant_type: "refresh_token",
        refresh_token: "revoked",
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_grant" });
    });

    it.each([
      [{ grant_type: "client_credentials" }, "unsupported_grant_type"],
      [{}, "unsupported_grant_type"],
      [{ grant_type: "authorization_code", code: "abc" }, "invalid_request"],
      [{ grant_type: "refresh_token" }, "invalid_request"],
    ])("rejects %o", async (body, error) => {
      const fetchSpy = vi.spyOn(globalThis, "fetch");

      const response = await postToken(body);

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("rejects non form bodies", async () => {
      const response = await handleRequest(
        new Request(`${ORIGIN}/token`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }),
        ENV,
      );
      expect(response.status).toBe(400);
    });

    it("fails when credentials are missing", async () => {
      const response = await postToken(
        { grant_type: "refresh_token", refresh_token: "r1" },
        { GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "" },
      );
      expect(response.status).toBe(500);
    });
  });

  it("rejects wrong methods", async () => {
    const response = await handleRequest(new Request(`${ORIGIN}/token`), ENV);
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("POST");
  });

  it("returns 404 for unknown paths", async () => {
    const response = await handleRequest(new Request(`${ORIGIN}/`), ENV);
    expect(response.status).toBe(404);
  });
});

function postToken(
  body: Record<string, string>,
  env: Env = ENV,
): Promise<Response> {
  return handleRequest(
    new Request(`${ORIGIN}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body),
    }),
    env,
  );
}

interface UpstreamRequest {
  url: string;
  body: URLSearchParams;
}

function stubGoogle(response: Response): UpstreamRequest {
  const upstream: UpstreamRequest = { url: "", body: new URLSearchParams() };
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    upstream.url = input as string;
    upstream.body = new URLSearchParams(init?.body as URLSearchParams);
    return Promise.resolve(response);
  });
  return upstream;
}

const ORIGIN = "https://auth.example";
const ENV: Env = {
  GOOGLE_CLIENT_ID: "client-id",
  GOOGLE_CLIENT_SECRET: "client-secret",
};
