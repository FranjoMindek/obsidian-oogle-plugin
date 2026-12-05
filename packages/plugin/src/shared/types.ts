/**
 * Sends one HTTP request and parses the JSON answer. Injected so tests can
 * answer without a network.
 */
export type HttpClient = (request: HttpRequest) => Promise<HttpResponse>;

export interface HttpRequest {
  url: string;
  /** `GET` when missing. */
  method?: HttpMethod | undefined;
  /** Sent as a bearer token. */
  accessToken?: string | undefined;
  body?: HttpRequestBody | undefined;
}

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

/** A JSON body, or an `application/x-www-form-urlencoded` one. */
export type HttpRequestBody = { json: unknown } | { form: URLSearchParams };

export interface HttpResponse {
  status: number;
  /** `undefined` when the body isn't JSON. */
  json: unknown;
}
