import { requestUrl } from "obsidian";
import type { PostUrlEncodedForm } from "../shared/types.ts";

/** Posts through `requestUrl`, which skips CORS on desktop and mobile. */
export const postUrlEncodedForm: PostUrlEncodedForm = async (url, body) => {
  const response = await requestUrl({
    url,
    method: "POST",
    contentType: "application/x-www-form-urlencoded",
    body: body.toString(),
    throw: false,
  });
  return {
    status: response.status,
    json: parseJsonOrUndefined(response.text),
  };
};

function parseJsonOrUndefined(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
