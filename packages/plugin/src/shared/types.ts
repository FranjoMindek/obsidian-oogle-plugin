/**
 * Posts an `application/x-www-form-urlencoded` body and parses the JSON
 * answer. Injected so tests can answer without a network.
 */
export type PostUrlEncodedForm = (
  url: string,
  body: URLSearchParams,
) => Promise<JsonHttpResponse>;

export interface JsonHttpResponse {
  status: number;
  /** `undefined` when the body isn't JSON. */
  json: unknown;
}
