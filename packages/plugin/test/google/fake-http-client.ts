import type {
  HttpMethod,
  HttpClient,
  HttpRequest,
  HttpResponse,
} from "../../src/shared/types.ts";

/**
 * Stands in for the network. Answers queued with `respond` match on method
 * and path exactly, and on the query params they name, oldest first. Anything
 * else goes to the `handle` fallback, or fails the request.
 */
export class FakeHttpClient {
  /** Every request sent, oldest first. */
  readonly requests: HttpRequest[] = [];

  private readonly queuedAnswers: QueuedAnswer[] = [];
  private fallback: HttpClient | undefined;

  /** The port to inject. */
  readonly http: HttpClient = (request) => this.answer(request);

  get(url: string, response: HttpResponse): this {
    return this.respond("GET", url, response);
  }

  respond(method: HttpMethod, url: string, response: HttpResponse): this {
    this.queuedAnswers.push({ method, url: new URL(url), response });
    return this;
  }

  /** Answers requests no queued answer matches, for stateful fakes. */
  handle(fallback: HttpClient): this {
    this.fallback = fallback;
    return this;
  }

  private async answer(request: HttpRequest): Promise<HttpResponse> {
    this.requests.push(request);
    const index = this.queuedAnswers.findIndex((queued) =>
      queuedAnswerMatches(queued, request),
    );
    if (index !== -1) {
      const [queued] = this.queuedAnswers.splice(index, 1);
      if (queued) return queued.response;
    }
    if (this.fallback) return this.fallback(request);
    throw new Error(`Unexpected ${request.method ?? "GET"} ${request.url}`);
  }
}

/** The fields of a form body, for comparing in assertions. */
export function formFieldsOf(
  request: HttpRequest | undefined,
): Record<string, string> | undefined {
  const body = request?.body;
  return body && "form" in body ? Object.fromEntries(body.form) : undefined;
}

interface QueuedAnswer {
  method: HttpMethod;
  url: URL;
  response: HttpResponse;
}

function queuedAnswerMatches(
  { method, url }: QueuedAnswer,
  request: HttpRequest,
): boolean {
  const requestUrl = new URL(request.url);
  if ((request.method ?? "GET") !== method) return false;
  if (requestUrl.origin + requestUrl.pathname !== url.origin + url.pathname) {
    return false;
  }
  return [...url.searchParams].every(
    ([name, value]) => requestUrl.searchParams.get(name) === value,
  );
}
