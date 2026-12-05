import { type RequestUrlParam, requestUrl } from "obsidian";
import type { HttpClient, HttpRequestBody } from "../shared/types.ts";

/** Sends through `requestUrl`, which skips CORS on desktop and mobile. */
export const requestUrlHttpClient: HttpClient = async ({
  url,
  method = "GET",
  accessToken,
  body,
}) => {
  const response = await requestUrl({
    url,
    method,
    ...(accessToken === undefined
      ? {}
      : { headers: { Authorization: `Bearer ${accessToken}` } }),
    ...requestUrlBody(body),
    throw: false,
  });
  return {
    status: response.status,
    json: parseJsonOrUndefined(response.text),
  };
};

function requestUrlBody(
  body: HttpRequestBody | undefined,
): Pick<RequestUrlParam, "contentType" | "body"> {
  if (body === undefined) return {};
  if ("form" in body) {
    return {
      contentType: "application/x-www-form-urlencoded",
      body: body.form.toString(),
    };
  }
  return { contentType: "application/json", body: JSON.stringify(body.json) };
}

function parseJsonOrUndefined(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
