import { requestUrl } from "obsidian";
import type { JsonHttpResponse } from "../shared/types.ts";

/** GETs JSON with a bearer token through `requestUrl`, which skips CORS. */
export async function getJsonWithAccessToken({
  url,
  accessToken,
}: {
  url: string;
  accessToken: string;
}): Promise<JsonHttpResponse> {
  const response = await requestUrl({
    url,
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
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
