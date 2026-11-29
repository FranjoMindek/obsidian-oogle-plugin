import { callbackPage } from "./callback-page.ts";
import { exchangeToken, type GoogleCredentials } from "./token-exchange.ts";

export type Env = GoogleCredentials;

export async function handleRequest(
  request: Request,
  env: Env,
): Promise<Response> {
  const url = new URL(request.url);
  switch (url.pathname) {
    case CALLBACK_PATH:
      if (request.method !== "GET") return methodNotAllowed("GET");
      return callbackPage(url);
    case "/token":
      if (request.method !== "POST") return methodNotAllowed("POST");
      return exchangeToken(request, env, {
        redirectUri: `${url.origin}${CALLBACK_PATH}`,
      });
    default:
      return new Response("Not found", { status: 404 });
  }
}

function methodNotAllowed(allowed: string): Response {
  return new Response("Method not allowed", {
    status: 405,
    headers: { Allow: allowed },
  });
}

const CALLBACK_PATH = "/callback";
