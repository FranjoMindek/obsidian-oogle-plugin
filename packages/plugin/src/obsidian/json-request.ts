import { requestUrl } from "obsidian";
import type { JsonHttpResponse } from "../shared/types.ts";

/** Calls a JSON API with a bearer token through `requestUrl`, which skips CORS. */
export async function requestJsonWithAccessToken({
  url,
  accessToken,
  method = "GET",
  jsonBody,
}: {
  url: string;
  accessToken: string;
  method?: "GET" | "POST" | "PATCH" | "DELETE" | undefined;
  jsonBody?: unknown;
}): Promise<JsonHttpResponse> {
  const response = await requestUrl({
    url,
    method,
    headers: { Authorization: `Bearer ${accessToken}` },
    ...(jsonBody === undefined
      ? {}
      : { contentType: "application/json", body: JSON.stringify(jsonBody) }),
    throw: false,
  });
  return {
    status: response.status,
    json: parseJsonOrUndefined(response.text),
  };
}

function parseJsonOrUndefined(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
