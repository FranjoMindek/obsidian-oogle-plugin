import { getJsonWithAccessToken } from "../../obsidian/json-request.ts";

export interface GoogleTaskList {
  id: string;
  title: string;
}

export interface GoogleTask {
  id: string;
  title: string;
  /** Plain text description. */
  notes?: string | undefined;
  status: "needsAction" | "completed";
  /** RFC 3339, but only the date is meaningful. */
  due?: string | undefined;
  /** RFC 3339. */
  completedAt?: string | undefined;
  /** RFC 3339. */
  updated: string;
  /** Parent task id. Google nests one level deep. */
  parent?: string | undefined;
  deleted: boolean;
  links: GoogleTaskLink[];
  /** The task in the Google Tasks web app. */
  webViewLink?: string | undefined;
}

export interface GoogleTaskLink {
  type: string;
  description: string;
  link: string;
}

export class GoogleTasksApiError extends Error {
  readonly status: number;

  constructor(status: number, description: string) {
    super(`Google Tasks answered ${status}: ${description}`);
    this.name = "GoogleTasksApiError";
    this.status = status;
  }
}

/** Reads one account's task lists and tasks. */
export class GoogleTasksClient {
  private readonly getValidAccessToken: () => Promise<string>;

  constructor({
    getValidAccessToken,
  }: {
    getValidAccessToken: () => Promise<string>;
  }) {
    this.getValidAccessToken = getValidAccessToken;
  }

  public listTaskLists(): Promise<GoogleTaskList[]> {
    return this.getAllPages({
      url: new URL(`${GOOGLE_TASKS_API_URL}/users/@me/lists`),
      parseItem: parseGoogleTaskList,
    });
  }

  /** Includes completed and hidden tasks, and deleted ones when filtering by `updatedMin`. */
  public listTasks({
    taskListId,
    updatedMin,
  }: {
    taskListId: string;
    /** RFC 3339. Only tasks changed since then. */
    updatedMin?: string | undefined;
  }): Promise<GoogleTask[]> {
    const url = new URL(
      `${GOOGLE_TASKS_API_URL}/lists/${encodeURIComponent(taskListId)}/tasks`,
    );
    url.searchParams.set("showCompleted", "true");
    url.searchParams.set("showHidden", "true");
    if (updatedMin) {
      url.searchParams.set("updatedMin", updatedMin);
      url.searchParams.set("showDeleted", "true");
    }
    return this.getAllPages({ url, parseItem: parseGoogleTask });
  }

  private async getAllPages<T>({
    url,
    parseItem,
  }: {
    url: URL;
    parseItem: (item: unknown) => T | undefined;
  }): Promise<T[]> {
    const items: T[] = [];
    url.searchParams.set("maxResults", "100");
    let pageToken: string | undefined;
    do {
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const page = await this.getJson(url.href);
      for (const item of Array.isArray(page["items"]) ? page["items"] : []) {
        const parsed = parseItem(item);
        if (parsed) items.push(parsed);
      }
      pageToken = optionalString(page["nextPageToken"]);
    } while (pageToken);
    return items;
  }

  private async getJson(url: string): Promise<Record<string, unknown>> {
    const response = await getJsonWithAccessToken({
      url,
      accessToken: await this.getValidAccessToken(),
    });
    if (response.status < 200 || response.status >= 300) {
      throw new GoogleTasksApiError(
        response.status,
        googleErrorMessage(response.json),
      );
    }
    return isRecord(response.json) ? response.json : {};
  }
}

function parseGoogleTaskList(item: unknown): GoogleTaskList | undefined {
  if (!isRecord(item)) return undefined;
  const { id, title } = item;
  if (typeof id !== "string") return undefined;
  return { id, title: typeof title === "string" ? title : "" };
}

/** Skips items without the fields every task has. */
function parseGoogleTask(item: unknown): GoogleTask | undefined {
  if (!isRecord(item)) return undefined;
  const { id, updated } = item;
  if (typeof id !== "string" || typeof updated !== "string") return undefined;
  return {
    id,
    title: optionalString(item["title"]) ?? "",
    notes: optionalString(item["notes"]),
    status: item["status"] === "completed" ? "completed" : "needsAction",
    due: optionalString(item["due"]),
    completedAt: optionalString(item["completed"]),
    updated,
    parent: optionalString(item["parent"]),
    deleted: item["deleted"] === true,
    links: Array.isArray(item["links"])
      ? item["links"].flatMap(parseGoogleTaskLinkOrSkip)
      : [],
    webViewLink: optionalString(item["webViewLink"]),
  };
}

function parseGoogleTaskLinkOrSkip(item: unknown): GoogleTaskLink[] {
  if (!isRecord(item) || typeof item["link"] !== "string") return [];
  return [
    {
      type: optionalString(item["type"]) ?? "",
      description: optionalString(item["description"]) ?? "",
      link: item["link"],
    },
  ];
}

function googleErrorMessage(json: unknown): string {
  if (isRecord(json) && isRecord(json["error"])) {
    return optionalString(json["error"]["message"]) ?? "unknown error";
  }
  return "unknown error";
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const GOOGLE_TASKS_API_URL = "https://tasks.googleapis.com/tasks/v1";
