import * as v from "valibot";
import type { HttpMethod, HttpClient } from "../shared/types.ts";
import { optionalText, parseWithFallbacks } from "../shared/valibot.ts";

/** Sends every request of `http` with a fresh access token. */
export function withAccessToken(
  http: HttpClient,
  getValidAccessToken: () => Promise<string>,
): HttpClient {
  return async (request) =>
    http({ ...request, accessToken: await getValidAccessToken() });
}

/** A failed call to a Google API, or an answer without the expected shape. */
export class GoogleApiError extends Error {
  readonly status: number;

  constructor({
    apiName,
    status,
    description,
  }: {
    apiName: string;
    status: number;
    description: string;
  }) {
    super(`${apiName} answered ${status}: ${description}`);
    this.name = "GoogleApiError";
    this.status = status;
  }

  /** What was asked for doesn't exist (anymore). */
  get isGone(): boolean {
    return this.status === 404 || this.status === 410;
  }
}

/**
 * One Google JSON API, called with an account's access token: requests,
 * paged lists, and errors as `GoogleApiError`.
 */
export class GoogleApi {
  private readonly apiName: string;
  private readonly http: HttpClient;
  private readonly pageSize: number;

  constructor({
    apiName,
    http,
    pageSize,
  }: {
    /** For error messages, like `Google Tasks`. */
    apiName: string;
    /** Already sends the account's access token, see `withAccessToken`. */
    http: HttpClient;
    /** The most items the API returns per page. */
    pageSize: number;
  }) {
    this.apiName = apiName;
    this.http = http;
    this.pageSize = pageSize;
  }

  /** The answer's JSON; throws `GoogleApiError` for error statuses. */
  public async requestJson({
    url,
    method,
    jsonBody,
  }: {
    url: string;
    method?: HttpMethod | undefined;
    jsonBody?: unknown;
  }): Promise<unknown> {
    const response = await this.http({
      url,
      method,
      body: jsonBody === undefined ? undefined : { json: jsonBody },
    });
    if (response.status < 200 || response.status >= 300) {
      throw new GoogleApiError({
        apiName: this.apiName,
        status: response.status,
        description:
          parseWithFallbacks(GOOGLE_API_ERROR_SCHEMA, response.json).error
            .message ?? "unknown error",
      });
    }
    return response.json;
  }

  /** Every page of a list; items `parseItem` rejects are skipped. */
  public async getAllPages<T>({
    url,
    parseItem,
  }: {
    url: URL;
    parseItem: (item: unknown) => T | undefined;
  }): Promise<T[]> {
    const items: T[] = [];
    url.searchParams.set("maxResults", String(this.pageSize));
    let pageToken: string | undefined;
    do {
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const page = parseWithFallbacks(
        GOOGLE_LIST_PAGE_SCHEMA,
        await this.requestJson({ url: url.href }),
      );
      for (const item of page.items) {
        const parsed = parseItem(item);
        if (parsed !== undefined) items.push(parsed);
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
    return items;
  }

  /** For an answer that isn't what the API promises, e.g. `the task`. */
  public malformedAnswer(what: string): GoogleApiError {
    return new GoogleApiError({
      apiName: this.apiName,
      status: 200,
      description: `${what} is malformed`,
    });
  }
}

/** A page of a Google list answer. */
const GOOGLE_LIST_PAGE_SCHEMA = v.object({
  items: v.fallback(v.array(v.unknown()), () => []),
  nextPageToken: optionalText,
});

/** Google's error answer: `{ error: { message } }`, possibly missing. */
const GOOGLE_API_ERROR_SCHEMA = v.object({
  error: v.fallback(v.object({ message: optionalText }), () => ({
    message: undefined,
  })),
});
